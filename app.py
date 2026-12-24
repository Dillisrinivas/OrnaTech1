"""
OrnaTech Jewellery Shop — Single-file Flask Backend with AWS DynamoDB, IAM & SNS.

Runtime modes (controlled via non-secret environment variables):
  - local_demo (default): Persists all state in instance/demo_data.json and
    simulates Amazon SNS notifications locally.
  - aws: Uses Boto3 default credential provider chain (IAM Role / EC2 Instance
    Profile) to interact with Amazon DynamoDB and Amazon SNS.

Never hardcode AWS access keys or secret keys in this file.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import secrets
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from functools import wraps
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlparse

from flask import Flask, jsonify, render_template, request
from werkzeug.exceptions import HTTPException

try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    pass

try:
    import boto3
    from boto3.dynamodb.conditions import Key
    from botocore.exceptions import BotoCoreError, ClientError

    BOTO3_AVAILABLE = True
except ImportError:
    boto3 = None  # type: ignore[assignment]
    Key = None  # type: ignore[assignment]
    BotoCoreError = Exception  # type: ignore[assignment,misc]
    ClientError = Exception  # type: ignore[assignment,misc]
    BOTO3_AVAILABLE = False

BASE_DIR = Path(__file__).resolve().parent
INSTANCE_DIR = BASE_DIR / "instance"
DATA_FILE = INSTANCE_DIR / "demo_data.json"
AWS_POLICY_FILE = BASE_DIR / "aws" / "iam-policy.json"

ORNATECH_MODE = os.getenv("ORNATECH_MODE", "local_demo").strip().lower()
AWS_REGION = os.getenv("AWS_REGION", "ap-south-1").strip()
SNS_TOPIC_ARN = os.getenv("SNS_TOPIC_ARN", "").strip()

TABLES = {
    "products": os.getenv("DYNAMODB_PRODUCTS_TABLE", "ornatech_products"),
    "users": os.getenv("DYNAMODB_USERS_TABLE", "ornatech_users"),
    "wishlist": os.getenv("DYNAMODB_WISHLIST_TABLE", "ornatech_wishlist"),
    "cart": os.getenv("DYNAMODB_CART_TABLE", "ornatech_cart"),
    "coupons": os.getenv("DYNAMODB_COUPONS_TABLE", "ornatech_coupons"),
    "orders": os.getenv("DYNAMODB_ORDERS_TABLE", "ornatech_orders"),
    "notifications": os.getenv("DYNAMODB_NOTIFICATIONS_TABLE", "ornatech_sns_notifications"),
}

ALLOWED_CATEGORIES = [
    "Haram & Necklaces",
    "Jhumkas",
    "Oddiyanam",
    "Headpieces",
    "Vanki & Bangles",
    "Bridal Sets",
]
ALLOWED_CRAFTS = [
    "Temple Nakshi",
    "Kemp Stone",
    "22K Antique Gold",
    "Kasu Coin Work",
]
ALLOWED_ORDER_STATUSES = [
    "Confirmed",
    "Quality Check",
    "Insured Dispatch",
    "Delivered",
]
ALLOWED_PAYMENT_METHODS = [
    "Showroom Reserve & Insured UPI",
    "UPI / NetBanking",
    "Credit / Debit Card",
    "Cash on Insured Delivery",
]
DEFAULT_USER_ID = "guest-bride"
MANAGER_USER_ID = "manager-admin"

app = Flask(__name__, template_folder="templates", static_folder="static")
# Flask 3.x API (replaces deprecated JSON_SORT_KEYS config key)
app.json.sort_keys = False
app.config["MAX_CONTENT_LENGTH"] = 512 * 1024

# In-memory manager bearer sessions (2-hour TTL)
MANAGER_SESSIONS: dict[str, dict[str, Any]] = {}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _new_id(prefix: str) -> str:
    return f"{prefix}-{secrets.randbelow(8999) + 1000}-{secrets.token_hex(2).upper()}"


def _to_json_safe(obj: Any) -> Any:
    if isinstance(obj, Decimal):
        return int(obj) if obj % 1 == 0 else float(obj)
    if isinstance(obj, list):
        return [_to_json_safe(v) for v in obj]
    if isinstance(obj, dict):
        return {k: _to_json_safe(v) for k, v in obj.items()}
    return obj


def _to_ddb(obj: Any) -> Any:
    if isinstance(obj, float):
        return Decimal(str(obj))
    if isinstance(obj, list):
        return [_to_ddb(v) for v in obj]
    if isinstance(obj, dict):
        return {k: _to_ddb(v) for k, v in obj.items()}
    return obj


def _is_aws_mode() -> bool:
    return ORNATECH_MODE == "aws" and BOTO3_AVAILABLE


def _aws_clients() -> tuple[Any, Any] | tuple[None, None]:
    if not _is_aws_mode():
        return None, None
    # Uses default credential provider chain (EC2 IAM Role / Instance Profile)
    ddb = boto3.resource("dynamodb", region_name=AWS_REGION)
    sns = boto3.client("sns", region_name=AWS_REGION)
    return ddb, sns


def _load_demo_store() -> dict[str, Any]:
    INSTANCE_DIR.mkdir(parents=True, exist_ok=True)
    if not DATA_FILE.exists():
        initial: dict[str, Any] = {
            "products": [],
            "heritage": [],
            "quizQuestions": [],
            "coupons": [],
            "wishlist": [],
            "cart": [],
            "orders": [],
            "snsNotifications": [],
            "managerCredential": None,
        }
        _save_demo_store(initial)
        return initial
    with DATA_FILE.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def _save_demo_store(store: dict[str, Any]) -> None:
    INSTANCE_DIR.mkdir(parents=True, exist_ok=True)
    tmp_path = DATA_FILE.with_suffix(".json.tmp")
    with tmp_path.open("w", encoding="utf-8") as fh:
        json.dump(store, fh, indent=2)
    tmp_path.replace(DATA_FILE)


def _get_json_body() -> dict[str, Any]:
    body = request.get_json(silent=True)
    return body if isinstance(body, dict) else {}


def _sanitize_text(val: Any, max_len: int) -> str:
    if not isinstance(val, str):
        return ""
    return val.strip()[:max_len]


def _is_safe_image_url(url: str | None) -> bool:
    if not url:
        return True
    if url.startswith("/static/images/") or url.startswith("/src/assets/"):
        return True
    parsed = urlparse(url)
    return parsed.scheme in {"http", "https"} and bool(parsed.netloc)


def _resolve_flask_image(url: str | None) -> str | None:
    if not url:
        return None
    if url.startswith("/src/assets/images/"):
        filename = Path(url).name
        if (BASE_DIR / "static" / "images" / filename).exists():
            return f"/static/images/{filename}"
    return url


def _format_product_for_flask(product: dict[str, Any]) -> dict[str, Any]:
    out = dict(product)
    out["imageUrl"] = _resolve_flask_image(out.get("imageUrl"))
    return out


def _hash_password(password: str, salt_hex: str | None = None) -> tuple[str, str]:
    salt = salt_hex or secrets.token_hex(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt.encode("utf-8"),
        n=16384,
        r=8,
        p=1,
        dklen=64,
    ).hex()
    return salt, digest


def _verify_password(password: str, salt: str, stored_hex: str) -> bool:
    _, candidate = _hash_password(password, salt)
    return hmac.compare_digest(candidate, stored_hex)


def _extract_bearer_token() -> str | None:
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        return None
    token = auth_header[7:].strip()
    return token or None


def _get_manager_session() -> dict[str, Any] | None:
    token = _extract_bearer_token()
    if not token:
        return None
    session = MANAGER_SESSIONS.get(token)
    if not session:
        return None
    if session["expiresAt"] < datetime.now(timezone.utc):
        MANAGER_SESSIONS.pop(token, None)
        return None
    return session


def require_manager_auth(fn: Callable[..., Any]) -> Callable[..., Any]:
    @wraps(fn)
    def wrapper(*args: Any, **kwargs: Any) -> Any:
        if _get_manager_session() is None:
            return jsonify({"error": "Manager authentication required."}), 401
        return fn(*args, **kwargs)

    return wrapper


# ---------------------------------------------------------------------------
# JSON Error Handlers for API Routes
# ---------------------------------------------------------------------------
@app.errorhandler(HTTPException)
def handle_http_exception(exc: HTTPException) -> Any:
    if request.path.startswith("/api/"):
        return jsonify({"error": exc.description or exc.name}), exc.code or 500
    return exc


@app.errorhandler(Exception)
def handle_unexpected_exception(exc: Exception) -> Any:
    app.logger.exception("Unhandled error: %s", exc)
    if request.path.startswith("/api/"):
        return jsonify({"error": "Internal server error."}), 500
    return "Internal server error.", 500


# ---------------------------------------------------------------------------
# Data Helpers (AWS DynamoDB + Local Demo JSON Fallback)
# ---------------------------------------------------------------------------
def _publish_sns_event(
    event_type: str,
    subject: str,
    message: str,
    recipient: str,
    order_id: str | None = None,
    demo_store: dict[str, Any] | None = None,
) -> dict[str, Any]:
    topic = (
        SNS_TOPIC_ARN
        if (_is_aws_mode() and SNS_TOPIC_ARN.startswith("arn:aws:sns:"))
        else f"arn:aws:sns:{AWS_REGION}:LOCAL-DEMO:ornatech-order-events"
    )
    delivery_mode = "LOCAL_SIMULATION"
    record = {
        "notificationId": _new_id("SNS"),
        "eventType": event_type,
        "subject": subject[:140],
        "message": message[:600],
        "recipient": recipient[:160],
        "topicArn": topic,
        "deliveryMode": delivery_mode,
        "orderId": order_id,
        "createdAt": _now_iso(),
    }

    if _is_aws_mode():
        ddb, sns = _aws_clients()
        if sns is not None and SNS_TOPIC_ARN.startswith("arn:aws:sns:"):
            try:
                sns.publish(
                    TopicArn=SNS_TOPIC_ARN,
                    Subject=subject[:100],
                    Message=f"{message}\n\nRecipient: {recipient}",
                )
                record["deliveryMode"] = "AWS_SNS"
            except (BotoCoreError, ClientError) as exc:
                app.logger.warning("SNS publish failed, logging locally: %s", exc)
        if ddb is not None:
            try:
                ddb.Table(TABLES["notifications"]).put_item(Item=_to_ddb(record))
            except (BotoCoreError, ClientError) as exc:
                app.logger.warning("DynamoDB notification log failed: %s", exc)
        return record

    store = demo_store if demo_store is not None else _load_demo_store()
    store.setdefault("snsNotifications", []).insert(0, record)
    store["snsNotifications"] = store["snsNotifications"][:60]
    if demo_store is None:
        _save_demo_store(store)
    app.logger.info("[SNS LOCAL] %s | %s -> %s", event_type, subject, recipient)
    return record


def _list_products() -> list[dict[str, Any]]:
    if _is_aws_mode():
        ddb, _ = _aws_clients()
        if ddb is not None:
            resp = ddb.Table(TABLES["products"]).scan()
            items = _to_json_safe(resp.get("Items", []))
            return [_format_product_for_flask(p) for p in items]
    return [_format_product_for_flask(p) for p in _load_demo_store().get("products", [])]


def _get_product(product_id: str) -> dict[str, Any] | None:
    if _is_aws_mode():
        ddb, _ = _aws_clients()
        if ddb is not None:
            resp = ddb.Table(TABLES["products"]).get_item(Key={"productId": product_id})
            item = resp.get("Item")
            return _format_product_for_flask(_to_json_safe(item)) if item else None
    for prod in _load_demo_store().get("products", []):
        if prod.get("productId") == product_id:
            return _format_product_for_flask(prod)
    return None


def _list_coupons() -> list[dict[str, Any]]:
    if _is_aws_mode():
        ddb, _ = _aws_clients()
        if ddb is not None:
            resp = ddb.Table(TABLES["coupons"]).scan()
            return _to_json_safe(resp.get("Items", []))
    return _load_demo_store().get("coupons", [])


def _get_coupon(code: str) -> dict[str, Any] | None:
    upper = code.upper()
    if _is_aws_mode():
        ddb, _ = _aws_clients()
        if ddb is not None:
            resp = ddb.Table(TABLES["coupons"]).get_item(Key={"code": upper})
            item = resp.get("Item")
            return _to_json_safe(item) if item else None
    return next((c for c in _load_demo_store().get("coupons", []) if str(c.get("code", "")).upper() == upper), None)


def _get_wishlist_ids() -> list[str]:
    if _is_aws_mode():
        ddb, _ = _aws_clients()
        if ddb is not None and Key is not None:
            resp = ddb.Table(TABLES["wishlist"]).query(
                KeyConditionExpression=Key("userId").eq(DEFAULT_USER_ID)
            )
            return [str(i["productId"]) for i in resp.get("Items", [])]
    return list(_load_demo_store().get("wishlist", []))


def _get_cart_entries() -> list[dict[str, Any]]:
    if _is_aws_mode():
        ddb, _ = _aws_clients()
        if ddb is not None and Key is not None:
            resp = ddb.Table(TABLES["cart"]).query(
                KeyConditionExpression=Key("userId").eq(DEFAULT_USER_ID)
            )
            return _to_json_safe(resp.get("Items", []))
    return list(_load_demo_store().get("cart", []))


def _compute_discount(subtotal: int, coupon: dict[str, Any] | None) -> tuple[bool, str | None, int]:
    if not coupon:
        return False, "Coupon code not found.", 0
    if coupon.get("used"):
        return False, "This coupon has already been redeemed.", 0
    expires_raw = coupon.get("expiresAt", "")
    if expires_raw:
        try:
            exp = datetime.fromisoformat(str(expires_raw).replace("Z", "+00:00"))
            if exp < datetime.now(timezone.utc):
                return False, "This coupon has expired.", 0
        except ValueError:
            pass
    min_order = int(coupon.get("minOrderInr", 0))
    if subtotal < min_order:
        return False, f"Minimum order of Rs. {min_order:,} required for {coupon.get('code')}.", 0
    raw = round(subtotal * int(coupon.get("discountPercent", 0)) / 100)
    capped = min(raw, int(coupon.get("maxDiscountInr", raw)))
    return True, None, capped


def _enrich_cart(entries: list[dict[str, Any]], products: list[dict[str, Any]]) -> dict[str, Any]:
    by_id = {p["productId"]: p for p in products}
    items = []
    subtotal = 0
    total_count = 0
    for entry in entries:
        prod = by_id.get(entry.get("productId"))
        if not prod:
            continue
        qty = int(entry.get("quantity", 1))
        line_total = int(prod["priceInr"]) * qty
        subtotal += line_total
        total_count += qty
        items.append({**entry, "product": prod, "lineTotalInr": line_total})
    return {"items": items, "subtotalInr": subtotal, "totalCount": total_count}


def _get_manager_credential() -> dict[str, Any] | None:
    if _is_aws_mode():
        ddb, _ = _aws_clients()
        if ddb is not None:
            resp = ddb.Table(TABLES["users"]).get_item(Key={"userId": MANAGER_USER_ID})
            item = resp.get("Item")
            return _to_json_safe(item) if item else None
    return _load_demo_store().get("managerCredential")


def _save_manager_credential(cred: dict[str, Any]) -> None:
    if _is_aws_mode():
        ddb, _ = _aws_clients()
        if ddb is not None:
            ddb.Table(TABLES["users"]).put_item(Item=_to_ddb({"userId": MANAGER_USER_ID, **cred}))
            return
    store = _load_demo_store()
    store["managerCredential"] = cred
    _save_demo_store(store)


# ---------------------------------------------------------------------------
# Frontend HTML Page Routes (Jinja2 templates in templates/)
# ---------------------------------------------------------------------------
@app.route("/")
def page_home() -> str:
    return render_template("index.html", active_page="home", mode=ORNATECH_MODE)


@app.route("/heritage")
def page_heritage() -> str:
    return render_template("heritage.html", active_page="heritage", mode=ORNATECH_MODE)


@app.route("/quiz")
def page_quiz() -> str:
    return render_template("quiz.html", active_page="quiz", mode=ORNATECH_MODE)


@app.route("/wishlist")
def page_wishlist() -> str:
    return render_template("wishlist.html", active_page="wishlist", mode=ORNATECH_MODE)


@app.route("/cart")
def page_cart() -> str:
    return render_template("cart.html", active_page="cart", mode=ORNATECH_MODE)


@app.route("/orders")
def page_orders() -> str:
    return render_template("orders.html", active_page="orders", mode=ORNATECH_MODE)


@app.route("/admin")
def page_admin() -> str:
    return render_template("admin.html", active_page="admin", mode=ORNATECH_MODE)


@app.route("/architecture")
def page_architecture() -> str:
    return render_template("architecture.html", active_page="architecture", mode=ORNATECH_MODE)


# ---------------------------------------------------------------------------
# REST API Endpoints
# ---------------------------------------------------------------------------
@app.route("/api/health", methods=["GET"])
def api_health() -> Any:
    return jsonify(
        {
            "ok": True,
            "service": "OrnaTech Jewellery Shop (Flask)",
            "mode": "aws" if _is_aws_mode() else "local_demo",
            "region": AWS_REGION,
            "boto3Installed": BOTO3_AVAILABLE,
        }
    )


@app.route("/api/products", methods=["GET"])
def api_list_products() -> Any:
    try:
        items = _list_products()
        category = _sanitize_text(request.args.get("category"), 60)
        craft = _sanitize_text(request.args.get("craft"), 60)
        search = _sanitize_text(request.args.get("search"), 120).lower()
        sort = _sanitize_text(request.args.get("sort"), 40)

        if category and category != "All":
            items = [p for p in items if p.get("category") == category]
        if craft and craft != "All":
            items = [p for p in items if p.get("craftStyle") == craft]
        if search:
            items = [
                p
                for p in items
                if search in str(p.get("name", "")).lower()
                or search in str(p.get("subtitle", "")).lower()
                or search in str(p.get("category", "")).lower()
                or search in str(p.get("origin", "")).lower()
                or search in str(p.get("craftStyle", "")).lower()
            ]
        if sort == "price_asc":
            items.sort(key=lambda p: int(p.get("priceInr", 0)))
        elif sort == "price_desc":
            items.sort(key=lambda p: int(p.get("priceInr", 0)), reverse=True)
        elif sort == "weight_desc":
            items.sort(key=lambda p: float(p.get("weightGrams", 0)), reverse=True)
        else:
            items.sort(key=lambda p: bool(p.get("featured", False)), reverse=True)

        return jsonify({"products": items, "total": len(items)})
    except (BotoCoreError, ClientError) as exc:
        return jsonify({"error": f"AWS DynamoDB error: {exc}"}), 502


@app.route("/api/products/<product_id>", methods=["GET"])
def api_get_product(product_id: str) -> Any:
    try:
        product = _get_product(product_id)
        if not product:
            return jsonify({"error": "Jewelry piece not found."}), 404
        return jsonify({"product": product})
    except (BotoCoreError, ClientError) as exc:
        return jsonify({"error": f"AWS DynamoDB error: {exc}"}), 502


@app.route("/api/products", methods=["POST"])
@require_manager_auth
def api_create_product() -> Any:
    body = _get_json_body()
    name = _sanitize_text(body.get("name"), 90)
    category = _sanitize_text(body.get("category"), 40)
    craft_style = _sanitize_text(body.get("craftStyle"), 40)
    image_url_raw = _sanitize_text(body.get("imageUrl"), 300)
    image_url = image_url_raw or None

    if len(name) < 3:
        return jsonify({"error": "Product name must be at least 3 characters."}), 400
    if category not in ALLOWED_CATEGORIES:
        return jsonify({"error": "Invalid jewelry category."}), 400
    if craft_style not in ALLOWED_CRAFTS:
        return jsonify({"error": "Invalid craft style."}), 400
    if not _is_safe_image_url(image_url):
        return jsonify({"error": "Image URL must use http/https or a local asset path."}), 400
    try:
        weight = round(float(body.get("weightGrams", 0)), 1)
        price = round(float(body.get("priceInr", 0)))
        stock = round(float(body.get("stock", 0)))
    except (TypeError, ValueError):
        return jsonify({"error": "Weight, price, and stock must be valid numbers."}), 400
    if not (0 < weight <= 1000):
        return jsonify({"error": "Weight must be between 0.1 and 1000 grams."}), 400
    if not (1000 <= price <= 10000000):
        return jsonify({"error": "Price must be between Rs. 1,000 and Rs. 1,00,00,000."}), 400
    if not (0 <= stock <= 500):
        return jsonify({"error": "Stock must be between 0 and 500."}), 400

    product = {
        "productId": _new_id("ORN"),
        "name": name,
        "subtitle": _sanitize_text(body.get("subtitle"), 160) or f"{craft_style} piece in 22K BIS 916",
        "category": category,
        "craftStyle": craft_style,
        "purity": _sanitize_text(body.get("purity"), 30) or "22K BIS 916",
        "weightGrams": weight,
        "priceInr": int(price),
        "stock": int(stock),
        "origin": _sanitize_text(body.get("origin"), 80) or "Tamil Nadu Atelier",
        "description": _sanitize_text(body.get("description"), 800) or f"Handcrafted {name}.",
        "heritageStory": _sanitize_text(body.get("heritageStory"), 800) or "Traditional South Indian bridal artistry.",
        "stones": _sanitize_text(body.get("stones"), 120) or "Natural Kemp Rubies",
        "dimensions": _sanitize_text(body.get("dimensions"), 120) or "Made to bridal fit",
        "hallmarkId": f"BIS-916-{secrets.randbelow(8999) + 1000}",
        "imageUrl": image_url,
        "svgMotif": None if image_url else ("kada" if category == "Vanki & Bangles" else "choker" if category == "Bridal Sets" else "kasu"),
        "featured": bool(body.get("featured", False)),
        "createdAt": _now_iso(),
    }

    if _is_aws_mode():
        ddb, _ = _aws_clients()
        if ddb is not None:
            try:
                ddb.Table(TABLES["products"]).put_item(Item=_to_ddb(product))
            except (BotoCoreError, ClientError) as exc:
                return jsonify({"error": f"DynamoDB write failed: {exc}"}), 502
        _publish_sns_event(
            "INVENTORY_UPDATED",
            f"Catalog Piece Added — {product['name']}",
            f"Added {product['name']} ({product['productId']}) priced at Rs. {product['priceInr']:,}.",
            "catalog@ornatech.example.in",
        )
    else:
        store = _load_demo_store()
        store.setdefault("products", []).insert(0, product)
        _publish_sns_event(
            "INVENTORY_UPDATED",
            f"Catalog Piece Added — {product['name']}",
            f"Added {product['name']} ({product['productId']}) priced at Rs. {product['priceInr']:,}.",
            "catalog@ornatech.example.in",
            demo_store=store,
        )
        _save_demo_store(store)

    return jsonify({"product": _format_product_for_flask(product)}), 201


@app.route("/api/products/<product_id>", methods=["PUT"])
@require_manager_auth
def api_update_product(product_id: str) -> Any:
    body = _get_json_body()

    def _apply_updates(existing: dict[str, Any]) -> tuple[dict[str, Any] | None, str | None]:
        next_name = _sanitize_text(body.get("name"), 90) if "name" in body else existing["name"]
        next_cat = _sanitize_text(body.get("category"), 40) if "category" in body else existing["category"]
        if len(next_name) < 3:
            return None, "Invalid product name."
        if next_cat not in ALLOWED_CATEGORIES:
            return None, "Invalid category."
        try:
            next_price = round(float(body["priceInr"])) if "priceInr" in body else int(existing["priceInr"])
            next_stock = round(float(body["stock"])) if "stock" in body else int(existing["stock"])
        except (TypeError, ValueError):
            return None, "Price and stock must be valid numbers."
        if not (1000 <= next_price <= 10000000):
            return None, "Price must be between Rs. 1,000 and Rs. 1,00,00,000."
        if not (0 <= next_stock <= 500):
            return None, "Stock must be between 0 and 500."
        updated = dict(existing)
        updated["name"] = next_name
        updated["category"] = next_cat
        updated["priceInr"] = int(next_price)
        updated["stock"] = int(next_stock)
        if "subtitle" in body:
            updated["subtitle"] = _sanitize_text(body.get("subtitle"), 160)
        if "description" in body:
            updated["description"] = _sanitize_text(body.get("description"), 800)
        if "featured" in body:
            updated["featured"] = bool(body.get("featured"))
        return updated, None

    if _is_aws_mode():
        try:
            ddb, _ = _aws_clients()
            if ddb is None:
                return jsonify({"error": "AWS DynamoDB client unavailable."}), 502
            resp = ddb.Table(TABLES["products"]).get_item(Key={"productId": product_id})
            existing = _to_json_safe(resp.get("Item")) if resp.get("Item") else None
            if not existing:
                return jsonify({"error": "Jewelry piece not found."}), 404
            updated, err = _apply_updates(existing)
            if err or updated is None:
                return jsonify({"error": err or "Invalid update payload."}), 400
            ddb.Table(TABLES["products"]).put_item(Item=_to_ddb(updated))
            _publish_sns_event(
                "INVENTORY_UPDATED",
                f"Catalog Updated — {updated['name']}",
                f"Updated {updated['name']} stock={updated['stock']} price=Rs. {updated['priceInr']:,}.",
                "catalog@ornatech.example.in",
            )
            return jsonify({"product": _format_product_for_flask(updated)})
        except (BotoCoreError, ClientError) as exc:
            return jsonify({"error": f"DynamoDB update failed: {exc}"}), 502

    store = _load_demo_store()
    for idx, prod in enumerate(store.get("products", [])):
        if prod.get("productId") == product_id:
            updated, err = _apply_updates(prod)
            if err or updated is None:
                return jsonify({"error": err or "Invalid update payload."}), 400
            store["products"][idx] = updated
            _publish_sns_event(
                "INVENTORY_UPDATED",
                f"Catalog Updated — {updated['name']}",
                f"Updated {updated['name']} stock={updated['stock']} price=Rs. {updated['priceInr']:,}.",
                "catalog@ornatech.example.in",
                demo_store=store,
            )
            _save_demo_store(store)
            return jsonify({"product": _format_product_for_flask(updated)})
    return jsonify({"error": "Jewelry piece not found."}), 404


@app.route("/api/products/<product_id>", methods=["DELETE"])
@require_manager_auth
def api_delete_product(product_id: str) -> Any:
    if _is_aws_mode():
        try:
            ddb, _ = _aws_clients()
            if ddb is None:
                return jsonify({"error": "AWS DynamoDB client unavailable."}), 502
            ddb.Table(TABLES["products"]).delete_item(Key={"productId": product_id})
            _publish_sns_event(
                "INVENTORY_UPDATED",
                f"Catalog Removed — {product_id}",
                f"Product {product_id} was removed from the active catalog.",
                "catalog@ornatech.example.in",
            )
            return jsonify({"removedId": product_id})
        except (BotoCoreError, ClientError) as exc:
            return jsonify({"error": f"DynamoDB delete failed: {exc}"}), 502

    store = _load_demo_store()
    target = next((p for p in store.get("products", []) if p.get("productId") == product_id), None)
    if not target:
        return jsonify({"error": "Jewelry piece not found."}), 404
    store["products"] = [p for p in store.get("products", []) if p.get("productId") != product_id]
    store["wishlist"] = [w for w in store.get("wishlist", []) if w != product_id]
    store["cart"] = [c for c in store.get("cart", []) if c.get("productId") != product_id]
    _publish_sns_event(
        "INVENTORY_UPDATED",
        f"Catalog Removed — {target['name']}",
        f"{target['name']} ({product_id}) was removed from the active catalog.",
        "catalog@ornatech.example.in",
        demo_store=store,
    )
    _save_demo_store(store)
    return jsonify({"removedId": product_id})


@app.route("/api/heritage", methods=["GET"])
def api_heritage() -> Any:
    return jsonify({"chapters": _load_demo_store().get("heritage", [])})


@app.route("/api/quiz", methods=["GET"])
def api_quiz() -> Any:
    questions = _load_demo_store().get("quizQuestions", [])
    safe = [{k: v for k, v in q.items() if k != "correctIndex"} for q in questions]
    return jsonify({"questions": safe})


@app.route("/api/quiz/submit", methods=["POST"])
def api_quiz_submit() -> Any:
    body = _get_json_body()
    answers = body.get("answers")
    if not isinstance(answers, dict):
        return jsonify({"error": "Please answer all quiz questions."}), 400

    store = _load_demo_store()
    questions = store.get("quizQuestions", [])
    score = 0
    results = []
    for q in questions:
        raw_sel = answers.get(q["id"])
        try:
            selected = int(raw_sel)
        except (TypeError, ValueError):
            selected = -1
        correct = selected == int(q["correctIndex"])
        if correct:
            score += 1
        results.append(
            {
                "id": q["id"],
                "selectedIndex": selected,
                "correctIndex": q["correctIndex"],
                "isCorrect": correct,
                "explanation": q["explanation"],
            }
        )

    coupon = None
    total = len(questions)
    if score >= 2:
        pct = 20 if score == total else 15 if score >= 4 else 10 if score == 3 else 5
        prefix = "ROYAL20" if score == total else "LAKSHMI15" if score >= 4 else "TEMPLE10" if score == 3 else "KEMP5"
        max_disc = 120000 if score == total else 85000 if score >= 4 else 55000 if score == 3 else 30000
        code = f"{prefix}-{secrets.token_hex(2).upper()}"
        coupon = {
            "code": code,
            "discountPercent": pct,
            "maxDiscountInr": max_disc,
            "minOrderInr": 50000,
            "source": f"Heritage Quiz ({score}/{total})",
            "quizScore": score,
            "totalQuestions": total,
            "used": False,
            "usedOnOrderId": None,
            "createdAt": _now_iso(),
            "expiresAt": (datetime.now(timezone.utc) + timedelta(days=30)).isoformat().replace("+00:00", "Z"),
        }
        if _is_aws_mode():
            try:
                ddb, _ = _aws_clients()
                if ddb is not None:
                    ddb.Table(TABLES["coupons"]).put_item(Item=_to_ddb(coupon))
            except (BotoCoreError, ClientError) as exc:
                return jsonify({"error": f"DynamoDB coupon write failed: {exc}"}), 502
            _publish_sns_event(
                "COUPON_EARNED",
                f"OrnaTech Quiz Reward — {pct}% Off Unlocked",
                f"Scoring {score}/{total} unlocked coupon {code}.",
                "guest-bride@ornatech.example.in",
            )
        else:
            store.setdefault("coupons", []).insert(0, coupon)
            _publish_sns_event(
                "COUPON_EARNED",
                f"OrnaTech Quiz Reward — {pct}% Off Unlocked",
                f"Scoring {score}/{total} unlocked coupon {code}.",
                "guest-bride@ornatech.example.in",
                demo_store=store,
            )
            _save_demo_store(store)

    return jsonify(
        {
            "score": score,
            "total": total,
            "results": results,
            "coupon": coupon,
            "message": f"You scored {score}/{total}" + (f" and unlocked {coupon['code']}!" if coupon else "."),
        }
    )


@app.route("/api/coupons", methods=["GET"])
def api_coupons() -> Any:
    try:
        return jsonify({"coupons": _list_coupons()})
    except (BotoCoreError, ClientError) as exc:
        return jsonify({"error": f"DynamoDB error: {exc}"}), 502


@app.route("/api/coupons/validate", methods=["POST"])
def api_validate_coupon() -> Any:
    body = _get_json_body()
    code = _sanitize_text(body.get("code"), 40).upper()
    if not code:
        return jsonify({"error": "Enter a coupon code to apply."}), 400
    try:
        cart_info = _enrich_cart(_get_cart_entries(), _list_products())
        coupon = _get_coupon(code)
        ok, reason, discount = _compute_discount(cart_info["subtotalInr"], coupon)
        if not ok or coupon is None:
            return jsonify({"error": reason or "Invalid coupon code."}), 400
        return jsonify({"valid": True, "coupon": coupon, "discountInr": discount})
    except (BotoCoreError, ClientError) as exc:
        return jsonify({"error": f"DynamoDB error: {exc}"}), 502


@app.route("/api/wishlist", methods=["GET"])
def api_wishlist() -> Any:
    try:
        ids = _get_wishlist_ids()
        products = [p for p in _list_products() if p.get("productId") in ids]
        return jsonify({"ids": ids, "products": products})
    except (BotoCoreError, ClientError) as exc:
        return jsonify({"error": f"DynamoDB error: {exc}"}), 502


@app.route("/api/wishlist/toggle", methods=["POST"])
def api_wishlist_toggle() -> Any:
    body = _get_json_body()
    product_id = _sanitize_text(body.get("productId"), 40)
    if not _get_product(product_id):
        return jsonify({"error": "Jewelry piece not found."}), 404

    if _is_aws_mode():
        try:
            ddb, _ = _aws_clients()
            if ddb is None:
                return jsonify({"error": "AWS DynamoDB client unavailable."}), 502
            table = ddb.Table(TABLES["wishlist"])
            existing = table.get_item(Key={"userId": DEFAULT_USER_ID, "productId": product_id}).get("Item")
            if existing:
                table.delete_item(Key={"userId": DEFAULT_USER_ID, "productId": product_id})
                saved = False
            else:
                table.put_item(
                    Item={"userId": DEFAULT_USER_ID, "productId": product_id, "addedAt": _now_iso()}
                )
                saved = True
            ids = _get_wishlist_ids()
            products = [p for p in _list_products() if p.get("productId") in ids]
            return jsonify({"saved": saved, "ids": ids, "products": products})
        except (BotoCoreError, ClientError) as exc:
            return jsonify({"error": f"DynamoDB error: {exc}"}), 502

    store = _load_demo_store()
    ids = store.setdefault("wishlist", [])
    if product_id in ids:
        ids.remove(product_id)
        saved = False
    else:
        ids.insert(0, product_id)
        saved = True
    _save_demo_store(store)
    products = [_format_product_for_flask(p) for p in store.get("products", []) if p.get("productId") in ids]
    return jsonify({"saved": saved, "ids": ids, "products": products})


@app.route("/api/cart", methods=["GET", "POST", "DELETE"])
def api_cart() -> Any:
    if request.method == "GET":
        try:
            return jsonify(_enrich_cart(_get_cart_entries(), _list_products()))
        except (BotoCoreError, ClientError) as exc:
            return jsonify({"error": f"DynamoDB error: {exc}"}), 502

    if request.method == "DELETE":
        if _is_aws_mode():
            try:
                ddb, _ = _aws_clients()
                if ddb is not None:
                    table = ddb.Table(TABLES["cart"])
                    for entry in _get_cart_entries():
                        table.delete_item(Key={"userId": DEFAULT_USER_ID, "productId": entry["productId"]})
                return jsonify({"items": [], "subtotalInr": 0, "totalCount": 0})
            except (BotoCoreError, ClientError) as exc:
                return jsonify({"error": f"DynamoDB error: {exc}"}), 502
        store = _load_demo_store()
        store["cart"] = []
        _save_demo_store(store)
        return jsonify({"items": [], "subtotalInr": 0, "totalCount": 0})

    # POST: add item
    body = _get_json_body()
    product_id = _sanitize_text(body.get("productId"), 40)
    try:
        qty = int(body.get("quantity", 1))
    except (TypeError, ValueError):
        return jsonify({"error": "Quantity must be an integer."}), 400
    if qty < 1 or qty > 10:
        return jsonify({"error": "Quantity must be between 1 and 10."}), 400

    prod = _get_product(product_id)
    if not prod:
        return jsonify({"error": "Jewelry piece not found."}), 404
    if int(prod.get("stock", 0)) < 1:
        return jsonify({"error": "Item is currently out of stock."}), 400

    if _is_aws_mode():
        try:
            ddb, _ = _aws_clients()
            if ddb is None:
                return jsonify({"error": "AWS DynamoDB client unavailable."}), 502
            table = ddb.Table(TABLES["cart"])
            existing = table.get_item(Key={"userId": DEFAULT_USER_ID, "productId": product_id}).get("Item")
            next_qty = (int(existing["quantity"]) if existing else 0) + qty
            if next_qty > int(prod["stock"]):
                return jsonify({"error": f"Only {prod['stock']} available in vault."}), 400
            table.put_item(
                Item={
                    "userId": DEFAULT_USER_ID,
                    "productId": product_id,
                    "quantity": next_qty,
                    "addedAt": _now_iso(),
                }
            )
            return jsonify(_enrich_cart(_get_cart_entries(), _list_products()))
        except (BotoCoreError, ClientError) as exc:
            return jsonify({"error": f"DynamoDB error: {exc}"}), 502

    store = _load_demo_store()
    cart = store.setdefault("cart", [])
    existing = next((c for c in cart if c.get("productId") == product_id), None)
    if existing:
        if int(existing["quantity"]) + qty > int(prod["stock"]):
            return jsonify({"error": f"Only {prod['stock']} available in vault."}), 400
        existing["quantity"] = int(existing["quantity"]) + qty
    else:
        if qty > int(prod["stock"]):
            return jsonify({"error": f"Only {prod['stock']} available in vault."}), 400
        cart.append({"productId": product_id, "quantity": qty, "addedAt": _now_iso()})
    _save_demo_store(store)
    return jsonify(_enrich_cart(cart, [_format_product_for_flask(p) for p in store.get("products", [])]))


@app.route("/api/cart/<product_id>", methods=["PATCH", "DELETE"])
def api_modify_cart_item(product_id: str) -> Any:
    if _is_aws_mode():
        try:
            ddb, _ = _aws_clients()
            if ddb is None:
                return jsonify({"error": "AWS DynamoDB client unavailable."}), 502
            table = ddb.Table(TABLES["cart"])
            if request.method == "DELETE":
                table.delete_item(Key={"userId": DEFAULT_USER_ID, "productId": product_id})
                return jsonify(_enrich_cart(_get_cart_entries(), _list_products()))
            body = _get_json_body()
            try:
                qty = int(body.get("quantity", 0))
            except (TypeError, ValueError):
                return jsonify({"error": "Invalid quantity."}), 400
            if qty <= 0:
                table.delete_item(Key={"userId": DEFAULT_USER_ID, "productId": product_id})
            else:
                prod = _get_product(product_id)
                if not prod or qty > int(prod.get("stock", 0)):
                    return jsonify({"error": "Requested quantity exceeds available stock."}), 400
                table.put_item(
                    Item={"userId": DEFAULT_USER_ID, "productId": product_id, "quantity": qty, "addedAt": _now_iso()}
                )
            return jsonify(_enrich_cart(_get_cart_entries(), _list_products()))
        except (BotoCoreError, ClientError) as exc:
            return jsonify({"error": f"DynamoDB error: {exc}"}), 502

    store = _load_demo_store()
    cart = store.setdefault("cart", [])
    if request.method == "DELETE":
        store["cart"] = [c for c in cart if c.get("productId") != product_id]
        _save_demo_store(store)
        return jsonify(_enrich_cart(store["cart"], [_format_product_for_flask(p) for p in store.get("products", [])]))

    body = _get_json_body()
    try:
        qty = int(body.get("quantity", 0))
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid quantity."}), 400
    if qty <= 0:
        store["cart"] = [c for c in cart if c.get("productId") != product_id]
    else:
        prod = next((p for p in store.get("products", []) if p.get("productId") == product_id), None)
        if not prod or qty > int(prod.get("stock", 0)):
            return jsonify({"error": "Requested quantity exceeds available stock."}), 400
        for item in cart:
            if item.get("productId") == product_id:
                item["quantity"] = qty
                break
    _save_demo_store(store)
    return jsonify(_enrich_cart(store["cart"], [_format_product_for_flask(p) for p in store.get("products", [])]))


@app.route("/api/orders", methods=["GET", "POST"])
def api_orders() -> Any:
    if request.method == "GET":
        if _is_aws_mode():
            try:
                ddb, _ = _aws_clients()
                if ddb is not None:
                    items = _to_json_safe(ddb.Table(TABLES["orders"]).scan().get("Items", []))
                    items.sort(key=lambda o: str(o.get("createdAt", "")), reverse=True)
                    return jsonify({"orders": items})
            except (BotoCoreError, ClientError) as exc:
                return jsonify({"error": f"DynamoDB error: {exc}"}), 502
        return jsonify({"orders": _load_demo_store().get("orders", [])})

    body = _get_json_body()
    products = _list_products()
    cart_entries = _get_cart_entries()
    cart_info = _enrich_cart(cart_entries, products)
    if not cart_info["items"]:
        return jsonify({"error": "Your shopping bag is empty."}), 400

    customer_name = _sanitize_text(body.get("customerName"), 100)
    email = _sanitize_text(body.get("email"), 140)
    phone = _sanitize_text(body.get("phone"), 24)
    address = _sanitize_text(body.get("address"), 240)
    city = _sanitize_text(body.get("city"), 80)
    state = _sanitize_text(body.get("state"), 80) or "Tamil Nadu"
    postal_code = _sanitize_text(body.get("postalCode"), 16)
    payment_method = _sanitize_text(body.get("paymentMethod"), 60)
    notes = _sanitize_text(body.get("notes"), 300)
    coupon_code = _sanitize_text(body.get("couponCode"), 40).upper()

    if len(customer_name) < 2:
        return jsonify({"error": "Please enter the recipient full name."}), 400
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
        return jsonify({"error": "Please enter a valid email address for SNS order alerts."}), 400
    if len(re.sub(r"\D", "", phone)) < 8:
        return jsonify({"error": "Please enter a valid contact phone number."}), 400
    if len(address) < 6 or len(city) < 2 or len(postal_code) < 4:
        return jsonify({"error": "Please complete delivery address, city, and postal code."}), 400
    if payment_method not in ALLOWED_PAYMENT_METHODS:
        payment_method = ALLOWED_PAYMENT_METHODS[0]

    subtotal = cart_info["subtotalInr"]
    discount = 0
    applied_coupon = None
    if coupon_code:
        applied_coupon = _get_coupon(coupon_code)
        ok, reason, discount = _compute_discount(subtotal, applied_coupon)
        if not ok:
            return jsonify({"error": reason or "Invalid coupon code."}), 400

    taxable = max(0, subtotal - discount)
    gst = round(taxable * 0.03)
    shipping = 0 if taxable >= 50000 else 1500
    total = taxable + gst + shipping

    order_items = []
    for ci in cart_info["items"]:
        p = ci["product"]
        if int(p["stock"]) < int(ci["quantity"]):
            return jsonify({"error": f"Insufficient stock for {p['name']}."}), 400
        order_items.append(
            {
                "productId": p["productId"],
                "name": p["name"],
                "category": p["category"],
                "purity": p["purity"],
                "weightGrams": p["weightGrams"],
                "unitPriceInr": p["priceInr"],
                "quantity": ci["quantity"],
                "lineTotalInr": ci["lineTotalInr"],
            }
        )

    order_id = f"OT-{datetime.now(timezone.utc).year}-{secrets.randbelow(8900) + 1100}"
    now = _now_iso()
    order = {
        "orderId": order_id,
        "customerName": customer_name,
        "email": email,
        "phone": phone,
        "address": address,
        "city": city,
        "state": state,
        "postalCode": postal_code,
        "paymentMethod": payment_method,
        "items": order_items,
        "subtotalInr": subtotal,
        "couponCode": applied_coupon["code"] if applied_coupon else None,
        "discountInr": discount,
        "gstInr": gst,
        "shippingInr": shipping,
        "totalInr": total,
        "status": "Confirmed",
        "notes": notes,
        "createdAt": now,
        "updatedAt": now,
    }

    if _is_aws_mode():
        try:
            ddb, _ = _aws_clients()
            if ddb is None:
                return jsonify({"error": "AWS DynamoDB client unavailable."}), 502
            prod_table = ddb.Table(TABLES["products"])
            for oi in order_items:
                current = _get_product(oi["productId"])
                if current:
                    current["stock"] = max(0, int(current["stock"]) - int(oi["quantity"]))
                    prod_table.put_item(Item=_to_ddb(current))
            if applied_coupon:
                applied_coupon["used"] = True
                applied_coupon["usedOnOrderId"] = order_id
                ddb.Table(TABLES["coupons"]).put_item(Item=_to_ddb(applied_coupon))
            ddb.Table(TABLES["orders"]).put_item(Item=_to_ddb(order))
            cart_table = ddb.Table(TABLES["cart"])
            for entry in cart_entries:
                cart_table.delete_item(Key={"userId": DEFAULT_USER_ID, "productId": entry["productId"]})
            notification = _publish_sns_event(
                "ORDER_PLACED",
                f"OrnaTech Order Confirmed — {order_id}",
                f"Order {order_id} for Rs. {total:,} confirmed for delivery to {city}.",
                email,
                order_id=order_id,
            )
            return jsonify({"order": order, "notification": notification}), 201
        except (BotoCoreError, ClientError) as exc:
            return jsonify({"error": f"DynamoDB checkout error: {exc}"}), 502

    store = _load_demo_store()
    for oi in order_items:
        for prod in store.get("products", []):
            if prod["productId"] == oi["productId"]:
                prod["stock"] = max(0, int(prod["stock"]) - int(oi["quantity"]))
    if applied_coupon:
        for c in store.get("coupons", []):
            if str(c.get("code", "")).upper() == applied_coupon["code"].upper():
                c["used"] = True
                c["usedOnOrderId"] = order_id
                break
    store.setdefault("orders", []).insert(0, order)
    store["cart"] = []
    notification = _publish_sns_event(
        "ORDER_PLACED",
        f"OrnaTech Order Confirmed — {order_id}",
        f"Order {order_id} for Rs. {total:,} confirmed for delivery to {city}.",
        email,
        order_id=order_id,
        demo_store=store,
    )
    _save_demo_store(store)
    return jsonify({"order": order, "notification": notification}), 201


@app.route("/api/orders/<order_id>/status", methods=["PATCH"])
@require_manager_auth
def api_update_order_status(order_id: str) -> Any:
    body = _get_json_body()
    status = _sanitize_text(body.get("status"), 40)
    if status not in ALLOWED_ORDER_STATUSES:
        return jsonify({"error": "Invalid order status."}), 400

    if _is_aws_mode():
        try:
            ddb, _ = _aws_clients()
            if ddb is None:
                return jsonify({"error": "AWS DynamoDB client unavailable."}), 502
            table = ddb.Table(TABLES["orders"])
            existing = table.get_item(Key={"orderId": order_id}).get("Item")
            if not existing:
                return jsonify({"error": "Order not found."}), 404
            order = _to_json_safe(existing)
            order["status"] = status
            order["updatedAt"] = _now_iso()
            table.put_item(Item=_to_ddb(order))
            notification = _publish_sns_event(
                "ORDER_STATUS_UPDATED",
                f"OrnaTech Update — {order_id} {status}",
                f"Order {order_id} for {order['customerName']} moved to {status}.",
                order["email"],
                order_id=order_id,
            )
            return jsonify({"order": order, "notification": notification})
        except (BotoCoreError, ClientError) as exc:
            return jsonify({"error": f"DynamoDB error: {exc}"}), 502

    store = _load_demo_store()
    order = next((o for o in store.get("orders", []) if o.get("orderId") == order_id), None)
    if not order:
        return jsonify({"error": "Order not found."}), 404
    order["status"] = status
    order["updatedAt"] = _now_iso()
    notification = _publish_sns_event(
        "ORDER_STATUS_UPDATED",
        f"OrnaTech Update — {order_id} {status}",
        f"Order {order_id} for {order['customerName']} moved to {status}.",
        order["email"],
        order_id=order_id,
        demo_store=store,
    )
    _save_demo_store(store)
    return jsonify({"order": order, "notification": notification})


@app.route("/api/notifications", methods=["GET"])
def api_notifications() -> Any:
    if _is_aws_mode():
        try:
            ddb, _ = _aws_clients()
            if ddb is not None:
                items = _to_json_safe(ddb.Table(TABLES["notifications"]).scan().get("Items", []))
                items.sort(key=lambda n: str(n.get("createdAt", "")), reverse=True)
                return jsonify({"notifications": items[:60]})
        except (BotoCoreError, ClientError) as exc:
            return jsonify({"error": f"DynamoDB error: {exc}"}), 502
    return jsonify({"notifications": _load_demo_store().get("snsNotifications", [])})


@app.route("/api/manager/status", methods=["GET"])
def api_manager_status() -> Any:
    env_set = bool(os.getenv("MANAGER_PASSCODE", "").strip())
    claimed = _get_manager_credential() is not None
    sess = _get_manager_session()
    return jsonify(
        {
            "configured": env_set or claimed,
            "envConfigured": env_set,
            "claimed": claimed,
            "authenticated": sess is not None,
            "username": sess["username"] if sess else None,
        }
    )


@app.route("/api/manager/setup", methods=["POST"])
def api_manager_setup() -> Any:
    if os.getenv("MANAGER_PASSCODE", "").strip():
        return jsonify({"error": "Manager passcode already set in environment."}), 409
    if _get_manager_credential() is not None:
        return jsonify({"error": "Manager passcode already claimed."}), 409
    body = _get_json_body()
    password = _sanitize_text(body.get("password"), 128)
    username = _sanitize_text(body.get("username"), 60) or "Shop Manager"
    if len(password) < 6:
        return jsonify({"error": "Passcode must be at least 6 characters."}), 400
    salt, digest = _hash_password(password)
    _save_manager_credential(
        {
            "username": username,
            "salt": salt,
            "passwordHash": digest,
            "createdAt": _now_iso(),
        }
    )
    token = secrets.token_hex(32)
    MANAGER_SESSIONS[token] = {"username": username, "expiresAt": datetime.now(timezone.utc) + timedelta(hours=2)}
    return jsonify({"token": token, "username": username}), 201


@app.route("/api/manager/login", methods=["POST"])
def api_manager_login() -> Any:
    body = _get_json_body()
    password = _sanitize_text(body.get("password"), 128)
    if not password:
        return jsonify({"error": "Enter your manager passcode."}), 400
    env_pass = os.getenv("MANAGER_PASSCODE", "").strip()
    if env_pass:
        if not hmac.compare_digest(password, env_pass):
            return jsonify({"error": "Incorrect manager passcode."}), 401
        token = secrets.token_hex(32)
        MANAGER_SESSIONS[token] = {"username": "Shop Manager", "expiresAt": datetime.now(timezone.utc) + timedelta(hours=2)}
        return jsonify({"token": token, "username": "Shop Manager"})
    cred = _get_manager_credential()
    if not cred:
        return jsonify({"error": "Complete first-run manager setup first."}), 400
    if not _verify_password(password, cred["salt"], cred["passwordHash"]):
        return jsonify({"error": "Incorrect manager passcode."}), 401
    token = secrets.token_hex(32)
    MANAGER_SESSIONS[token] = {"username": cred["username"], "expiresAt": datetime.now(timezone.utc) + timedelta(hours=2)}
    return jsonify({"token": token, "username": cred["username"]})


@app.route("/api/manager/logout", methods=["POST"])
def api_manager_logout() -> Any:
    token = _extract_bearer_token()
    if token:
        MANAGER_SESSIONS.pop(token, None)
    return jsonify({"ok": True})


@app.route("/api/aws-blueprint", methods=["GET"])
def api_aws_blueprint() -> Any:
    policy: dict[str, Any] = {}
    if AWS_POLICY_FILE.exists():
        with AWS_POLICY_FILE.open("r", encoding="utf-8") as fh:
            policy = json.load(fh)
    return jsonify(
        {
            "mode": "AWS Live (DynamoDB + SNS)" if _is_aws_mode() else "Local Demo Mode (instance/demo_data.json)",
            "region": AWS_REGION,
            "snsTopicArn": SNS_TOPIC_ARN or f"arn:aws:sns:{AWS_REGION}:LOCAL-DEMO:ornatech-order-events",
            "authStrategy": "AWS IAM Role & EC2 Instance Profile (Boto3 default credential chain — zero hardcoded keys)",
            "tables": [
                {
                    "envVar": "DYNAMODB_PRODUCTS_TABLE",
                    "tableName": TABLES["products"],
                    "partitionKey": "productId (S)",
                    "purpose": "Bridal jewelry catalog, BIS hallmark IDs, weight, purity, craft story, and vault stock",
                    "billingMode": "PAY_PER_REQUEST",
                },
                {
                    "envVar": "DYNAMODB_USERS_TABLE",
                    "tableName": TABLES["users"],
                    "partitionKey": "userId (S)",
                    "purpose": "Customer profiles and scrypt-hashed manager access metadata",
                    "billingMode": "PAY_PER_REQUEST",
                },
                {
                    "envVar": "DYNAMODB_WISHLIST_TABLE",
                    "tableName": TABLES["wishlist"],
                    "partitionKey": "userId (S)",
                    "sortKey": "productId (S)",
                    "purpose": "Saved bridal jewellery favourites per customer",
                    "billingMode": "PAY_PER_REQUEST",
                },
                {
                    "envVar": "DYNAMODB_CART_TABLE",
                    "tableName": TABLES["cart"],
                    "partitionKey": "userId (S)",
                    "sortKey": "productId (S)",
                    "purpose": "Active shopping bag line items and quantities",
                    "billingMode": "PAY_PER_REQUEST",
                },
                {
                    "envVar": "DYNAMODB_COUPONS_TABLE",
                    "tableName": TABLES["coupons"],
                    "partitionKey": "code (S)",
                    "purpose": "Heritage quiz reward coupons, discount caps, expiry, and redemption flags",
                    "billingMode": "PAY_PER_REQUEST",
                },
                {
                    "envVar": "DYNAMODB_ORDERS_TABLE",
                    "tableName": TABLES["orders"],
                    "partitionKey": "orderId (S)",
                    "purpose": "Insured orders with server-verified pricing, GST, applied discount, and fulfillment status",
                    "billingMode": "PAY_PER_REQUEST",
                },
                {
                    "envVar": "DYNAMODB_NOTIFICATIONS_TABLE",
                    "tableName": TABLES["notifications"],
                    "partitionKey": "notificationId (S)",
                    "purpose": "Audit log of SNS alerts published for orders, quiz coupons, and inventory changes",
                    "billingMode": "PAY_PER_REQUEST",
                },
            ],
            "snsEvents": [
                {
                    "eventType": "ORDER_PLACED",
                    "trigger": "POST /api/orders after stock decrement & coupon redemption",
                    "sampleSubject": "OrnaTech Order Confirmed — OT-2026-1041",
                },
                {
                    "eventType": "ORDER_STATUS_UPDATED",
                    "trigger": "PATCH /api/orders/<order_id>/status by Shop Manager",
                    "sampleSubject": "OrnaTech Update — OT-2026-1041 Insured Dispatch",
                },
                {
                    "eventType": "COUPON_EARNED",
                    "trigger": "POST /api/quiz/submit when customer scores >= 2/5",
                    "sampleSubject": "OrnaTech Quiz Reward — 15% Off Unlocked",
                },
                {
                    "eventType": "INVENTORY_UPDATED",
                    "trigger": "POST / PUT / DELETE /api/products by Shop Manager",
                    "sampleSubject": "Catalog Piece Added — Gajalakshmi Temple Haram",
                },
            ],
            "iamPolicy": policy,
            "ec2Steps": [
                "Launch Amazon Linux 2023 EC2 instance (t3.small or t2.micro) with ports 22 (SSH) and 80/443 (HTTP/HTTPS) open.",
                "Create an IAM Role with aws/iam-policy.json attached and assign it as the EC2 Instance Profile (no access keys stored on disk).",
                "Run bash aws/setup-dynamodb.sh to provision the 7 DynamoDB tables and ornatech-order-events SNS topic.",
                "Clone the workspace, create Python venv (.venv), install requirements.txt, and set ORNATECH_MODE=aws, AWS_REGION, and SNS_TOPIC_ARN.",
                "Start app.py with Gunicorn behind Nginx systemd service on port 8000 proxied to port 80.",
            ],
        }
    )


if __name__ == "__main__":
    port = int(os.getenv("PORT", "5000"))
    app.run(host="127.0.0.1", port=port, debug=os.getenv("FLASK_DEBUG") == "1")
