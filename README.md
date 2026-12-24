# OrnaTech Jewellery Shop — South Indian Bridal Temple Gold

A full-stack South Indian bridal jewelry storefront featuring heirloom catalog browsing, traditional craft heritage stories, wishlist management, an interactive heritage quiz that mints checkout coupons, insured order checkout with GST & discount calculation, a Shop Manager portal, and **AWS DynamoDB, IAM, SNS, and EC2** architecture.

## Project Structure

This workspace contains **both**:
1. **Live Interactive Web Preview (React + Vite + Express on port 3000)** inside `src/` and `server.ts`, immediately previewable inside AI Studio.
2. **Deployable Flask + Boto3 AWS Application** inside `app.py`, `templates/`, `static/`, `requirements.txt`, and `aws/`, ready for Amazon EC2 deployment.

Both runtimes share the exact same persistent local demo datastore at `instance/demo_data.json` and identical REST API endpoints.

```
.
├── app.py                   # Single-file Flask backend (Boto3 DynamoDB + SNS + local demo mode)
├── requirements.txt         # Flask, boto3, python-dotenv, gunicorn
├── templates/               # Jinja2 HTML pages (index, heritage, quiz, wishlist, cart, orders, admin, architecture)
├── static/
│   ├── css/style.css
│   └── js/script.js
├── instance/
│   └── demo_data.json       # Persistent South Indian bridal jewelry demo store & SNS event log
├── aws/
│   ├── iam-policy.json      # Least-privilege EC2 IAM role policy for DynamoDB & SNS
│   └── setup-dynamodb.sh    # AWS CLI script to create all 7 DynamoDB tables & SNS topic
├── server.ts                # Express server for live preview on port 3000
├── src/                     # Luxury React storefront components
└── .env.example             # Non-secret configuration template
```

## Problem Statement

Customers seeking South Indian bridal jewelry often cannot browse complete collections online, save favourites, or learn about traditional motifs before purchasing. Small jewelry shops also struggle to keep customer data, wishlists, coupons, and orders secure and unified. OrnaTech delivers a unified boutique experience with quiz-driven customer engagement, server-verified discount checkout, and IAM-secured AWS cloud architecture.

## Key Features

- **Bridal Jewelry Vault**: Filter by category (`Haram & Necklaces`, `Jhumkas`, `Oddiyanam`, `Headpieces`, `Vanki & Bangles`, `Bridal Sets`), craft style (`Temple Nakshi`, `Kemp Stone`, `22K Antique Gold`, `Kasu Coin Work`), search, and sort.
- **Heritage Craft Archive**: Regional stories behind Nagercoil Temple Nakshi, Kemp rubies, Kasu coins, and ceremonial Oddiyanams.
- **Interactive Heritage Quiz & Coupon Vault**: 5-question server-graded quiz minting real persistent discount codes (5% to 20% off).
- **Wishlist & Insured Bag**: Persistent favourites, quantity steppers, live coupon validation, 3% GST calculation, and free insured shipping above ₹50,000.
- **Checkout & Amazon SNS Alerts**: Server-verified order creation, stock decrement, coupon redemption, and automatic SNS notification dispatch (local simulation in demo mode, live `sns:Publish` in AWS mode).
- **Shop Manager Portal**: Protected by `MANAGER_PASSCODE` or first-run inline scrypt-hashed setup; supports full catalog CRUD and order status transitions (`Confirmed → Quality Check → Insured Dispatch → Delivered`).

## DynamoDB Table Design

| Environment Variable | Table Name | Partition Key | Sort Key | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `DYNAMODB_PRODUCTS_TABLE` | `ornatech_products` | `productId (S)` | — | Catalog, weight, purity, hallmark ID, stock |
| `DYNAMODB_USERS_TABLE` | `ornatech_users` | `userId (S)` | — | Customer & manager profile records |
| `DYNAMODB_WISHLIST_TABLE` | `ornatech_wishlist` | `userId (S)` | `productId (S)` | Saved bridal favourites |
| `DYNAMODB_CART_TABLE` | `ornatech_cart` | `userId (S)` | `productId (S)` | Active shopping bag items |
| `DYNAMODB_COUPONS_TABLE` | `ornatech_coupons` | `code (S)` | — | Quiz reward coupons & redemption status |
| `DYNAMODB_ORDERS_TABLE` | `ornatech_orders` | `orderId (S)` | — | Verified orders, GST, discounts & status |
| `DYNAMODB_NOTIFICATIONS_TABLE` | `ornatech_sns_notifications` | `notificationId (S)` | — | SNS notification event audit log |

## Security & IAM

- **Zero hardcoded credentials**: Never store `AWS_ACCESS_KEY_ID` or `AWS_SECRET_ACCESS_KEY` in code, templates, or `.env`.
- **EC2 Instance Profile**: Attach `aws/iam-policy.json` to an IAM Role assigned to your EC2 instance so Boto3 authenticates automatically via the default credential provider chain.
- **Server-side verification**: Quiz grading, coupon discounts, 3% GST, shipping, and stock decrements execute exclusively on the server.
- **Manager access**: Protected routes require an in-memory Bearer session token verified via `scrypt` hash or `MANAGER_PASSCODE`.

## AWS Provisioning Commands

```bash
# 1. Create the 7 DynamoDB tables and SNS topic
AWS_REGION=ap-south-1 bash aws/setup-dynamodb.sh

# 2. Replace ACCOUNT_ID inside aws/iam-policy.json and attach it to your EC2 IAM Role
```

## Local Flask Installation & Run

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python3 app.py
# Open http://127.0.0.1:5000
```

## AWS EC2 Production Deployment (Amazon Linux 2023)

1. Launch a `t3.small` or `t2.micro` EC2 instance with HTTP (80) and HTTPS (443) open.
2. Attach the IAM Instance Profile containing `aws/iam-policy.json`.
3. Install Python, clone the repository, install dependencies in `.venv`.
4. Configure non-secret environment variables:
   ```bash
   export ORNATECH_MODE=aws
   export AWS_REGION=ap-south-1
   export SNS_TOPIC_ARN=arn:aws:sns:ap-south-1:ACCOUNT_ID:ornatech-order-events
   export MANAGER_PASSCODE=your-strong-passcode
   ```
5. Run with Gunicorn behind Nginx:
   ```bash
   .venv/bin/gunicorn --workers 2 --bind 127.0.0.1:8000 app:app
   ```

## Testing Notes

- The live React + Express application on port 3000 is tested in local demo mode against `instance/demo_data.json`.
- Real AWS DynamoDB and SNS calls require provisioning the tables and attaching the IAM role in your AWS account (`aws/setup-dynamodb.sh`).
