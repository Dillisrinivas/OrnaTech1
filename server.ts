import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  Coupon,
  CraftStyle,
  DemoStore,
  Order,
  OrderItem,
  OrderStatus,
  Product,
  ProductCategory,
  SnsNotification,
} from './src/shared/types.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, 'instance');
const DATA_PATH = path.resolve(DATA_DIR, 'demo_data.json');
const AWS_POLICY_PATH = path.resolve(__dirname, 'aws', 'iam-policy.json');

const ALLOWED_CATEGORIES: ProductCategory[] = [
  'Haram & Necklaces',
  'Jhumkas',
  'Oddiyanam',
  'Headpieces',
  'Vanki & Bangles',
  'Bridal Sets',
];

const ALLOWED_CRAFT_STYLES: CraftStyle[] = [
  'Temple Nakshi',
  'Kemp Stone',
  '22K Antique Gold',
  'Kasu Coin Work',
];

const ALLOWED_ORDER_STATUSES: OrderStatus[] = [
  'Confirmed',
  'Quality Check',
  'Insured Dispatch',
  'Delivered',
];

const ALLOWED_PAYMENT_METHODS = [
  'Showroom Reserve & Insured UPI',
  'UPI / NetBanking',
  'Credit / Debit Card',
  'Cash on Insured Delivery',
];

// In-memory bearer sessions for Shop Manager actions (2-hour TTL)
const managerSessions = new Map<string, { username: string; expiresAt: number }>();

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readStore(): DemoStore {
  ensureDataDir();
  if (!fs.existsSync(DATA_PATH)) {
    const empty: DemoStore = {
      products: [],
      heritage: [],
      quizQuestions: [],
      coupons: [],
      wishlist: [],
      cart: [],
      orders: [],
      snsNotifications: [],
      managerCredential: null,
    };
    writeStore(empty);
    return empty;
  }
  const raw = fs.readFileSync(DATA_PATH, 'utf-8');
  return JSON.parse(raw) as DemoStore;
}

function writeStore(store: DemoStore): void {
  ensureDataDir();
  const tmpPath = `${DATA_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf-8');
  fs.renameSync(tmpPath, DATA_PATH);
}

function generateId(prefix: string): string {
  const num = crypto.randomInt(1000, 9999);
  const tail = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${prefix}-${num}-${tail}`;
}

function isSafeImageUrl(url: string | null | undefined): boolean {
  if (!url) return true;
  if (url.startsWith('/src/assets/')) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function getEnvPasscode(): string {
  return (process.env.MANAGER_PASSCODE ?? '').trim();
}

function hashPassword(password: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifySecretEqual(input: string, expected: string): boolean {
  const a = Buffer.from(input, 'utf-8');
  const b = Buffer.from(expected, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function verifyScryptPassword(password: string, salt: string, storedHashHex: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(storedHashHex, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

function getValidSession(req: Request): { username: string; expiresAt: number } | null {
  const token = extractBearerToken(req);
  if (!token) return null;
  const session = managerSessions.get(token);
  if (!session) return null;
  if (session.expiresAt < Date.now()) {
    managerSessions.delete(token);
    return null;
  }
  return session;
}

function requireManagerAuth(req: Request, res: Response, next: NextFunction): void {
  const session = getValidSession(req);
  if (!session) {
    res.status(401).json({ error: 'Manager authentication required.' });
    return;
  }
  next();
}

function pushSnsNotification(
  store: DemoStore,
  event: Omit<SnsNotification, 'notificationId' | 'topicArn' | 'deliveryMode' | 'createdAt'>
): SnsNotification {
  const region = process.env.AWS_REGION || 'ap-south-1';
  const configuredTopic = process.env.SNS_TOPIC_ARN || '';
  const isRealAws = process.env.ORNATECH_MODE === 'aws' && configuredTopic.startsWith('arn:aws:sns:');
  const notification: SnsNotification = {
    notificationId: generateId('SNS'),
    eventType: event.eventType,
    subject: event.subject.slice(0, 140),
    message: event.message.slice(0, 600),
    recipient: event.recipient.slice(0, 160),
    topicArn: isRealAws
      ? configuredTopic
      : `arn:aws:sns:${region}:LOCAL-DEMO:ornatech-order-events`,
    deliveryMode: isRealAws ? 'AWS_SNS' : 'LOCAL_SIMULATION',
    createdAt: new Date().toISOString(),
    orderId: event.orderId ?? null,
  };
  store.snsNotifications.unshift(notification);
  if (store.snsNotifications.length > 60) {
    store.snsNotifications = store.snsNotifications.slice(0, 60);
  }
  return notification;
}

function computeDiscount(subtotal: number, coupon: Coupon | undefined): { valid: boolean; reason?: string; discountInr: number } {
  if (!coupon) {
    return { valid: false, reason: 'Coupon code not found.', discountInr: 0 };
  }
  if (coupon.used) {
    return { valid: false, reason: 'This coupon has already been redeemed.', discountInr: 0 };
  }
  if (new Date(coupon.expiresAt).getTime() < Date.now()) {
    return { valid: false, reason: 'This coupon has expired.', discountInr: 0 };
  }
  if (subtotal < coupon.minOrderInr) {
    return {
      valid: false,
      reason: `Minimum order of ₹${coupon.minOrderInr.toLocaleString('en-IN')} required for ${coupon.code}.`,
      discountInr: 0,
    };
  }
  const rawDiscount = Math.round((subtotal * coupon.discountPercent) / 100);
  const capped = Math.min(rawDiscount, coupon.maxDiscountInr);
  return { valid: true, discountInr: capped };
}

function enrichCart(store: DemoStore) {
  const byId = new Map(store.products.map((p) => [p.productId, p]));
  const items = store.cart
    .map((entry) => {
      const product = byId.get(entry.productId);
      if (!product) return null;
      return {
        ...entry,
        product,
        lineTotalInr: product.priceInr * entry.quantity,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
  const subtotalInr = items.reduce((sum, item) => sum + item.lineTotalInr, 0);
  const totalCount = items.reduce((sum, item) => sum + item.quantity, 0);
  return { items, subtotalInr, totalCount };
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '512kb' }));
// Return JSON errors for malformed JSON payloads or oversized bodies
app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (err && typeof err === 'object') {
    const bodyErr = err as { type?: string; status?: number; statusCode?: number };
    if (bodyErr.type === 'entity.parse.failed' || bodyErr.status === 400 || bodyErr.statusCode === 400) {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    if (bodyErr.type === 'entity.too.large' || bodyErr.status === 413 || bodyErr.statusCode === 413) {
      res.status(413).json({ error: 'Request payload is too large.' });
      return;
    }
  }
  if (err instanceof SyntaxError) {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }
  next(err);
});
// Guarantee req.body is always a plain object
app.use((req: Request, _res: Response, next: NextFunction) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    req.body = {};
  }
  next();
});

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'OrnaTech Jewellery Shop',
    mode: process.env.ORNATECH_MODE === 'aws' ? 'aws' : 'local_demo',
    region: process.env.AWS_REGION || 'ap-south-1',
  });
});

// ---------------- PRODUCTS ----------------
app.get('/api/products', (req, res) => {
  try {
    const store = readStore();
    const category = sanitizeText(req.query.category, 60);
    const craft = sanitizeText(req.query.craft, 60);
    const search = sanitizeText(req.query.search, 120).toLowerCase();
    const sort = sanitizeText(req.query.sort, 40);

    let list = [...store.products];

    if (category && category !== 'All') {
      list = list.filter((p) => p.category === category);
    }
    if (craft && craft !== 'All') {
      list = list.filter((p) => p.craftStyle === craft);
    }
    if (search) {
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(search) ||
          p.subtitle.toLowerCase().includes(search) ||
          p.category.toLowerCase().includes(search) ||
          p.craftStyle.toLowerCase().includes(search) ||
          p.origin.toLowerCase().includes(search)
      );
    }

    switch (sort) {
      case 'price_asc':
        list.sort((a, b) => a.priceInr - b.priceInr);
        break;
      case 'price_desc':
        list.sort((a, b) => b.priceInr - a.priceInr);
        break;
      case 'weight_desc':
        list.sort((a, b) => b.weightGrams - a.weightGrams);
        break;
      default:
        list.sort((a, b) => Number(b.featured) - Number(a.featured));
        break;
    }

    res.json({ products: list, total: list.length });
  } catch (err) {
    console.error('GET /api/products error:', err);
    res.status(500).json({ error: 'Unable to load jewelry catalog.' });
  }
});

app.get('/api/products/:productId', (req, res) => {
  const store = readStore();
  const product = store.products.find((p) => p.productId === req.params.productId);
  if (!product) {
    res.status(404).json({ error: 'Jewelry piece not found.' });
    return;
  }
  res.json({ product });
});

app.post('/api/products', requireManagerAuth, (req, res) => {
  try {
    const store = readStore();
    const name = sanitizeText(req.body.name, 90);
    const subtitle = sanitizeText(req.body.subtitle, 160);
    const category = sanitizeText(req.body.category, 40) as ProductCategory;
    const craftStyle = sanitizeText(req.body.craftStyle, 40) as CraftStyle;
    const purity = sanitizeText(req.body.purity, 30) || '22K BIS 916';
    const origin = sanitizeText(req.body.origin, 80) || 'Tamil Nadu Atelier';
    const description = sanitizeText(req.body.description, 800);
    const heritageStory = sanitizeText(req.body.heritageStory, 800) || description;
    const stones = sanitizeText(req.body.stones, 120) || 'Natural Kemp Rubies';
    const dimensions = sanitizeText(req.body.dimensions, 120) || 'Made to bridal fit';
    const hallmarkId = sanitizeText(req.body.hallmarkId, 40) || `BIS-916-${crypto.randomInt(1000, 9999)}`;
    const imageUrlRaw = sanitizeText(req.body.imageUrl, 300);
    const imageUrl = imageUrlRaw ? imageUrlRaw : null;

    const weightGrams = Number(req.body.weightGrams);
    const priceInr = Math.round(Number(req.body.priceInr));
    const stock = Math.round(Number(req.body.stock));

    if (!name || name.length < 3) {
      res.status(400).json({ error: 'Product name must be at least 3 characters.' });
      return;
    }
    if (!ALLOWED_CATEGORIES.includes(category)) {
      res.status(400).json({ error: 'Invalid jewelry category.' });
      return;
    }
    if (!ALLOWED_CRAFT_STYLES.includes(craftStyle)) {
      res.status(400).json({ error: 'Invalid craft style.' });
      return;
    }
    if (!Number.isFinite(weightGrams) || weightGrams <= 0 || weightGrams > 1000) {
      res.status(400).json({ error: 'Weight must be between 0.1 and 1000 grams.' });
      return;
    }
    if (!Number.isFinite(priceInr) || priceInr < 1000 || priceInr > 10000000) {
      res.status(400).json({ error: 'Price must be between ₹1,000 and ₹1,00,00,000.' });
      return;
    }
    if (!Number.isFinite(stock) || stock < 0 || stock > 500) {
      res.status(400).json({ error: 'Stock must be between 0 and 500.' });
      return;
    }
    if (!isSafeImageUrl(imageUrl)) {
      res.status(400).json({ error: 'Image URL must use http/https or a local asset path.' });
      return;
    }

    const newProduct: Product = {
      productId: generateId('ORN'),
      name,
      subtitle: subtitle || `${craftStyle} heirloom piece in ${purity}`,
      category,
      craftStyle,
      purity,
      weightGrams: Number(weightGrams.toFixed(1)),
      priceInr,
      stock,
      origin,
      description: description || `${name} handcrafted by South Indian temple goldsmiths.`,
      heritageStory,
      stones,
      dimensions,
      hallmarkId,
      imageUrl,
      svgMotif: imageUrl ? undefined : category === 'Vanki & Bangles' ? 'kada' : category === 'Bridal Sets' ? 'choker' : 'kasu',
      featured: Boolean(req.body.featured),
      createdAt: new Date().toISOString(),
    };

    store.products.unshift(newProduct);
    pushSnsNotification(store, {
      eventType: 'INVENTORY_UPDATED',
      subject: `Catalog Piece Added — ${newProduct.name}`,
      message: `Shop Manager added ${newProduct.name} (${newProduct.productId}) priced at Rs. ${newProduct.priceInr.toLocaleString('en-IN')} with stock ${newProduct.stock}.`,
      recipient: 'catalog@ornatech.example.in',
    });
    writeStore(store);

    res.status(201).json({ product: newProduct });
  } catch (err) {
    console.error('POST /api/products error:', err);
    res.status(500).json({ error: 'Could not add jewelry piece.' });
  }
});

app.put('/api/products/:productId', requireManagerAuth, (req, res) => {
  try {
    const store = readStore();
    const index = store.products.findIndex((p) => p.productId === req.params.productId);
    if (index === -1) {
      res.status(404).json({ error: 'Jewelry piece not found.' });
      return;
    }
    const existing = store.products[index];
    const nextPrice = req.body.priceInr !== undefined ? Math.round(Number(req.body.priceInr)) : existing.priceInr;
    const nextStock = req.body.stock !== undefined ? Math.round(Number(req.body.stock)) : existing.stock;
    const nextName = req.body.name !== undefined ? sanitizeText(req.body.name, 90) : existing.name;
    const nextCategory =
      req.body.category !== undefined ? (sanitizeText(req.body.category, 40) as ProductCategory) : existing.category;

    if (!nextName || nextName.length < 3) {
      res.status(400).json({ error: 'Invalid product name.' });
      return;
    }
    if (!ALLOWED_CATEGORIES.includes(nextCategory)) {
      res.status(400).json({ error: 'Invalid category.' });
      return;
    }
    if (!Number.isFinite(nextPrice) || nextPrice < 1000 || nextPrice > 10000000) {
      res.status(400).json({ error: 'Price must be between ₹1,000 and ₹1,00,00,000.' });
      return;
    }
    if (!Number.isFinite(nextStock) || nextStock < 0 || nextStock > 500) {
      res.status(400).json({ error: 'Stock must be between 0 and 500.' });
      return;
    }

    const updated: Product = {
      ...existing,
      name: nextName,
      category: nextCategory,
      priceInr: nextPrice,
      stock: nextStock,
      subtitle: req.body.subtitle !== undefined ? sanitizeText(req.body.subtitle, 160) : existing.subtitle,
      description: req.body.description !== undefined ? sanitizeText(req.body.description, 800) : existing.description,
      featured: req.body.featured !== undefined ? Boolean(req.body.featured) : existing.featured,
    };

    store.products[index] = updated;
    pushSnsNotification(store, {
      eventType: 'INVENTORY_UPDATED',
      subject: `Catalog Updated — ${updated.name}`,
      message: `${updated.name} (${updated.productId}) updated to Rs. ${updated.priceInr.toLocaleString('en-IN')}, stock ${updated.stock}.`,
      recipient: 'catalog@ornatech.example.in',
    });
    writeStore(store);

    res.json({ product: updated });
  } catch (err) {
    console.error('PUT /api/products/:productId error:', err);
    res.status(500).json({ error: 'Could not update jewelry piece.' });
  }
});

app.delete('/api/products/:productId', requireManagerAuth, (req, res) => {
  const store = readStore();
  const idx = store.products.findIndex((p) => p.productId === req.params.productId);
  if (idx === -1) {
    res.status(404).json({ error: 'Jewelry piece not found.' });
    return;
  }
  const [removed] = store.products.splice(idx, 1);
  store.wishlist = store.wishlist.filter((id) => id !== removed.productId);
  store.cart = store.cart.filter((item) => item.productId !== removed.productId);
  pushSnsNotification(store, {
    eventType: 'INVENTORY_UPDATED',
    subject: `Catalog Removed — ${removed.name}`,
    message: `${removed.name} (${removed.productId}) was removed from the active catalog.`,
    recipient: 'catalog@ornatech.example.in',
  });
  writeStore(store);
  res.json({ removedId: removed.productId });
});

// ---------------- HERITAGE ----------------
app.get('/api/heritage', (_req, res) => {
  const store = readStore();
  res.json({ chapters: store.heritage });
});

// ---------------- QUIZ & COUPONS ----------------
app.get('/api/quiz', (_req, res) => {
  const store = readStore();
  // Strip correctIndex so answers remain server-verified
  const questions = store.quizQuestions.map(({ correctIndex: _hidden, ...rest }) => rest);
  res.json({ questions });
});

app.post('/api/quiz/submit', (req, res) => {
  try {
    const store = readStore();
    const answers = req.body.answers;
    if (!answers || typeof answers !== 'object') {
      res.status(400).json({ error: 'Please answer all quiz questions.' });
      return;
    }

    let score = 0;
    const total = store.quizQuestions.length;
    const results = store.quizQuestions.map((q) => {
      const selected = Number((answers as Record<string, unknown>)[q.id]);
      const isCorrect = Number.isInteger(selected) && selected === q.correctIndex;
      if (isCorrect) score += 1;
      return {
        id: q.id,
        selectedIndex: Number.isInteger(selected) ? selected : -1,
        correctIndex: q.correctIndex,
        isCorrect,
        explanation: q.explanation,
      };
    });

    let coupon: Coupon | null = null;
    if (score >= 2) {
      const discountPercent = score === total ? 20 : score >= 4 ? 15 : score === 3 ? 10 : 5;
      const prefix = score === total ? 'ROYAL20' : score >= 4 ? 'LAKSHMI15' : score === 3 ? 'TEMPLE10' : 'KEMP5';
      const maxDiscountInr = score === total ? 120000 : score >= 4 ? 85000 : score === 3 ? 55000 : 30000;
      const code = `${prefix}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const expires = new Date();
      expires.setDate(expires.getDate() + 30);

      coupon = {
        code,
        discountPercent,
        maxDiscountInr,
        minOrderInr: 50000,
        source: `Heritage Quiz (${score}/${total})`,
        quizScore: score,
        totalQuestions: total,
        used: false,
        usedOnOrderId: null,
        createdAt: new Date().toISOString(),
        expiresAt: expires.toISOString(),
      };
      store.coupons.unshift(coupon);

      pushSnsNotification(store, {
        eventType: 'COUPON_EARNED',
        subject: `OrnaTech Quiz Reward — ${discountPercent}% Off Unlocked`,
        message: `Congratulations! Scoring ${score}/${total} on the South Indian Bridal Heritage Quiz unlocked coupon ${code} (up to Rs. ${maxDiscountInr.toLocaleString('en-IN')} off).`,
        recipient: 'guest-bride@ornatech.example.in',
      });
      writeStore(store);
    }

    res.json({
      score,
      total,
      results,
      coupon,
      message: coupon
        ? `You scored ${score}/${total} and earned ${coupon.discountPercent}% off with code ${coupon.code}.`
        : `You scored ${score}/${total}. Answer at least 2 correctly to unlock a bridal coupon.`,
    });
  } catch (err) {
    console.error('POST /api/quiz/submit error:', err);
    res.status(500).json({ error: 'Unable to grade heritage quiz.' });
  }
});

app.get('/api/coupons', (_req, res) => {
  const store = readStore();
  res.json({ coupons: store.coupons });
});

app.post('/api/coupons/validate', (req, res) => {
  const store = readStore();
  const code = sanitizeText(req.body.code, 40).toUpperCase();
  if (!code) {
    res.status(400).json({ error: 'Enter a coupon code to apply.' });
    return;
  }
  const cartInfo = enrichCart(store);
  const coupon = store.coupons.find((c) => c.code.toUpperCase() === code);
  const check = computeDiscount(cartInfo.subtotalInr, coupon);
  if (!check.valid || !coupon) {
    res.status(400).json({ error: check.reason || 'Invalid coupon code.' });
    return;
  }
  res.json({
    valid: true,
    coupon,
    discountInr: check.discountInr,
  });
});

// ---------------- WISHLIST ----------------
app.get('/api/wishlist', (_req, res) => {
  const store = readStore();
  const products = store.products.filter((p) => store.wishlist.includes(p.productId));
  res.json({ ids: store.wishlist, products });
});

app.post('/api/wishlist/toggle', (req, res) => {
  const store = readStore();
  const productId = sanitizeText(req.body.productId, 40);
  const exists = store.products.some((p) => p.productId === productId);
  if (!exists) {
    res.status(404).json({ error: 'Jewelry piece not found.' });
    return;
  }
  let saved: boolean;
  if (store.wishlist.includes(productId)) {
    store.wishlist = store.wishlist.filter((id) => id !== productId);
    saved = false;
  } else {
    store.wishlist.unshift(productId);
    saved = true;
  }
  writeStore(store);
  const products = store.products.filter((p) => store.wishlist.includes(p.productId));
  res.json({ saved, ids: store.wishlist, products });
});

// ---------------- CART ----------------
app.get('/api/cart', (_req, res) => {
  const store = readStore();
  res.json(enrichCart(store));
});

app.post('/api/cart', (req, res) => {
  const store = readStore();
  const productId = sanitizeText(req.body.productId, 40);
  const qtyRaw = req.body.quantity !== undefined ? Number(req.body.quantity) : 1;
  const quantity = Math.round(qtyRaw);

  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
    res.status(400).json({ error: 'Quantity must be between 1 and 10.' });
    return;
  }

  const product = store.products.find((p) => p.productId === productId);
  if (!product) {
    res.status(404).json({ error: 'Jewelry piece not found.' });
    return;
  }
  if (product.stock < 1) {
    res.status(400).json({ error: 'This piece is currently reserved / out of stock.' });
    return;
  }

  const existing = store.cart.find((c) => c.productId === productId);
  if (existing) {
    const nextQty = existing.quantity + quantity;
    if (nextQty > product.stock) {
      res.status(400).json({ error: `Only ${product.stock} piece(s) available in vault.` });
      return;
    }
    existing.quantity = nextQty;
  } else {
    if (quantity > product.stock) {
      res.status(400).json({ error: `Only ${product.stock} piece(s) available in vault.` });
      return;
    }
    store.cart.push({
      productId,
      quantity,
      addedAt: new Date().toISOString(),
    });
  }

  writeStore(store);
  res.json(enrichCart(store));
});

app.patch('/api/cart/:productId', (req, res) => {
  const store = readStore();
  const productId = sanitizeText(req.params.productId, 40);
  const quantity = Math.round(Number(req.body.quantity));

  const idx = store.cart.findIndex((c) => c.productId === productId);
  if (idx === -1) {
    res.status(404).json({ error: 'Item not found in bag.' });
    return;
  }

  if (quantity <= 0) {
    store.cart.splice(idx, 1);
  } else {
    const product = store.products.find((p) => p.productId === productId);
    if (!product || quantity > product.stock) {
      res.status(400).json({
        error: product ? `Only ${product.stock} piece(s) available in vault.` : 'Product unavailable.',
      });
      return;
    }
    store.cart[idx].quantity = quantity;
  }

  writeStore(store);
  res.json(enrichCart(store));
});

app.delete('/api/cart/:productId', (req, res) => {
  const store = readStore();
  const productId = sanitizeText(req.params.productId, 40);
  store.cart = store.cart.filter((c) => c.productId !== productId);
  writeStore(store);
  res.json(enrichCart(store));
});

app.delete('/api/cart', (_req, res) => {
  const store = readStore();
  store.cart = [];
  writeStore(store);
  res.json(enrichCart(store));
});

// ---------------- ORDERS & CHECKOUT ----------------
app.get('/api/orders', (_req, res) => {
  const store = readStore();
  res.json({ orders: store.orders });
});

app.post('/api/orders', (req, res) => {
  try {
    const store = readStore();
    const cartInfo = enrichCart(store);
    if (cartInfo.items.length === 0) {
      res.status(400).json({ error: 'Your shopping bag is empty.' });
      return;
    }

    const customerName = sanitizeText(req.body.customerName, 100);
    const email = sanitizeText(req.body.email, 140);
    const phone = sanitizeText(req.body.phone, 24);
    const address = sanitizeText(req.body.address, 240);
    const city = sanitizeText(req.body.city, 80);
    const state = sanitizeText(req.body.state, 80);
    const postalCode = sanitizeText(req.body.postalCode, 16);
    const paymentMethod = sanitizeText(req.body.paymentMethod, 60);
    const notes = sanitizeText(req.body.notes, 300);
    const couponCodeRaw = sanitizeText(req.body.couponCode, 40).toUpperCase();

    if (customerName.length < 2) {
      res.status(400).json({ error: 'Please enter the recipient full name.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address for SNS order alerts.' });
      return;
    }
    if (phone.replace(/\D/g, '').length < 8) {
      res.status(400).json({ error: 'Please enter a valid contact phone number.' });
      return;
    }
    if (address.length < 6 || city.length < 2 || postalCode.length < 4) {
      res.status(400).json({ error: 'Please complete the delivery street address, city, and postal code.' });
      return;
    }
    const resolvedPayment = ALLOWED_PAYMENT_METHODS.includes(paymentMethod)
      ? paymentMethod
      : ALLOWED_PAYMENT_METHODS[0];

    // Verify stock availability
    for (const item of cartInfo.items) {
      if (item.product.stock < item.quantity) {
        res.status(400).json({ error: `Insufficient vault stock for ${item.product.name}.` });
        return;
      }
    }

    // Recompute coupon discount strictly on server
    let appliedCoupon: Coupon | undefined;
    let discountInr = 0;
    if (couponCodeRaw) {
      const candidate = store.coupons.find((c) => c.code.toUpperCase() === couponCodeRaw);
      const check = computeDiscount(cartInfo.subtotalInr, candidate);
      if (!check.valid || !candidate) {
        res.status(400).json({ error: check.reason || 'Coupon code cannot be applied.' });
        return;
      }
      appliedCoupon = candidate;
      discountInr = check.discountInr;
    }

    const taxableAmount = Math.max(0, cartInfo.subtotalInr - discountInr);
    const gstInr = Math.round(taxableAmount * 0.03); // 3% standard GST on gold jewelry in India
    const shippingInr = taxableAmount >= 50000 ? 0 : 1500;
    const totalInr = taxableAmount + gstInr + shippingInr;

    const orderItems: OrderItem[] = cartInfo.items.map((item) => ({
      productId: item.product.productId,
      name: item.product.name,
      category: item.product.category,
      purity: item.product.purity,
      weightGrams: item.product.weightGrams,
      unitPriceInr: item.product.priceInr,
      quantity: item.quantity,
      lineTotalInr: item.lineTotalInr,
    }));

    const now = new Date().toISOString();
    const order: Order = {
      orderId: `OT-${new Date().getFullYear()}-${crypto.randomInt(1100, 9999)}`,
      customerName,
      email,
      phone,
      address,
      city,
      state: state || 'Tamil Nadu',
      postalCode,
      paymentMethod: resolvedPayment,
      items: orderItems,
      subtotalInr: cartInfo.subtotalInr,
      couponCode: appliedCoupon ? appliedCoupon.code : null,
      discountInr,
      gstInr,
      shippingInr,
      totalInr,
      status: 'Confirmed',
      notes,
      createdAt: now,
      updatedAt: now,
    };

    // Decrement vault stock
    for (const item of orderItems) {
      const p = store.products.find((prod) => prod.productId === item.productId);
      if (p) {
        p.stock = Math.max(0, p.stock - item.quantity);
      }
    }

    // Redeem coupon
    if (appliedCoupon) {
      appliedCoupon.used = true;
      appliedCoupon.usedOnOrderId = order.orderId;
    }

    // Save order and clear cart
    store.orders.unshift(order);
    store.cart = [];

    const notification = pushSnsNotification(store, {
      eventType: 'ORDER_PLACED',
      subject: `OrnaTech Order Confirmed — ${order.orderId}`,
      message: `Thank you ${order.customerName}. Order ${order.orderId} for Rs. ${order.totalInr.toLocaleString('en-IN')}${
        order.discountInr > 0 ? ` (saved Rs. ${order.discountInr.toLocaleString('en-IN')} with ${order.couponCode})` : ''
      } is confirmed for insured delivery to ${order.city}.`,
      recipient: order.email,
      orderId: order.orderId,
    });

    writeStore(store);
    res.status(201).json({ order, notification });
  } catch (err) {
    console.error('POST /api/orders error:', err);
    res.status(500).json({ error: 'Unable to complete checkout order.' });
  }
});

app.patch('/api/orders/:orderId/status', requireManagerAuth, (req, res) => {
  const store = readStore();
  const order = store.orders.find((o) => o.orderId === req.params.orderId);
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const status = sanitizeText(req.body.status, 40) as OrderStatus;
  if (!ALLOWED_ORDER_STATUSES.includes(status)) {
    res.status(400).json({ error: 'Invalid order status.' });
    return;
  }
  order.status = status;
  order.updatedAt = new Date().toISOString();

  const notification = pushSnsNotification(store, {
    eventType: 'ORDER_STATUS_UPDATED',
    subject: `OrnaTech Update — ${order.orderId} ${status}`,
    message: `Order ${order.orderId} for ${order.customerName} has moved to ${status}.`,
    recipient: order.email,
    orderId: order.orderId,
  });

  writeStore(store);
  res.json({ order, notification });
});

// ---------------- SNS NOTIFICATIONS ----------------
app.get('/api/notifications', (_req, res) => {
  const store = readStore();
  res.json({ notifications: store.snsNotifications });
});

// ---------------- MANAGER AUTH (Passcode env OR first-run claimed scrypt hash) ----------------
app.get('/api/manager/status', (req, res) => {
  const store = readStore();
  const envConfigured = getEnvPasscode().length > 0;
  const claimed = store.managerCredential !== null;
  const session = getValidSession(req);
  res.json({
    configured: envConfigured || claimed,
    envConfigured,
    claimed,
    authenticated: session !== null,
    username: session?.username ?? null,
  });
});

app.post('/api/manager/setup', (req, res) => {
  const envPasscode = getEnvPasscode();
  if (envPasscode.length > 0) {
    res.status(409).json({ error: 'Manager passcode is already configured via server environment.' });
    return;
  }
  const store = readStore();
  if (store.managerCredential !== null) {
    res.status(409).json({ error: 'Manager account has already been claimed. Please sign in.' });
    return;
  }
  const password = sanitizeText(req.body.password, 128);
  const username = sanitizeText(req.body.username, 60) || 'Shop Manager';
  if (password.length < 6) {
    res.status(400).json({ error: 'Choose a manager passcode of at least 6 characters.' });
    return;
  }
  const { salt, hash } = hashPassword(password);
  store.managerCredential = {
    username,
    salt,
    passwordHash: hash,
    createdAt: new Date().toISOString(),
  };
  writeStore(store);

  const token = crypto.randomBytes(32).toString('hex');
  managerSessions.set(token, {
    username,
    expiresAt: Date.now() + 2 * 60 * 60 * 1000,
  });
  res.status(201).json({ token, username });
});

app.post('/api/manager/login', (req, res) => {
  const password = sanitizeText(req.body.password, 128);
  if (!password) {
    res.status(400).json({ error: 'Enter your manager passcode.' });
    return;
  }
  const envPasscode = getEnvPasscode();
  if (envPasscode.length > 0) {
    if (!verifySecretEqual(password, envPasscode)) {
      res.status(401).json({ error: 'Incorrect manager passcode.' });
      return;
    }
    const token = crypto.randomBytes(32).toString('hex');
    managerSessions.set(token, {
      username: 'Shop Manager',
      expiresAt: Date.now() + 2 * 60 * 60 * 1000,
    });
    res.json({ token, username: 'Shop Manager' });
    return;
  }

  const store = readStore();
  if (!store.managerCredential) {
    res.status(400).json({ error: 'No manager passcode claimed yet. Complete first-run setup.' });
    return;
  }
  const ok = verifyScryptPassword(password, store.managerCredential.salt, store.managerCredential.passwordHash);
  if (!ok) {
    res.status(401).json({ error: 'Incorrect manager passcode.' });
    return;
  }
  const token = crypto.randomBytes(32).toString('hex');
  managerSessions.set(token, {
    username: store.managerCredential.username,
    expiresAt: Date.now() + 2 * 60 * 60 * 1000,
  });
  res.json({ token, username: store.managerCredential.username });
});

app.post('/api/manager/logout', (req, res) => {
  const token = extractBearerToken(req);
  if (token) managerSessions.delete(token);
  res.json({ ok: true });
});

// ---------------- AWS BLUEPRINT ----------------
app.get('/api/aws-blueprint', (_req, res) => {
  let iamPolicy: Record<string, unknown> = {};
  if (AWS_POLICY_PATH.startsWith(__dirname + path.sep) && fs.existsSync(AWS_POLICY_PATH)) {
    iamPolicy = JSON.parse(fs.readFileSync(AWS_POLICY_PATH, 'utf-8')) as Record<string, unknown>;
  }
  res.json({
    mode: process.env.ORNATECH_MODE === 'aws' ? 'AWS Live (DynamoDB + SNS)' : 'Local Demo Mode (instance/demo_data.json)',
    region: process.env.AWS_REGION || 'ap-south-1',
    snsTopicArn: process.env.SNS_TOPIC_ARN || 'arn:aws:sns:ap-south-1:LOCAL-DEMO:ornatech-order-events',
    authStrategy: 'AWS IAM Role & EC2 Instance Profile (Boto3 default credential chain — zero hardcoded keys)',
    tables: [
      {
        envVar: 'DYNAMODB_PRODUCTS_TABLE',
        tableName: process.env.DYNAMODB_PRODUCTS_TABLE || 'ornatech_products',
        partitionKey: 'productId (S)',
        purpose: 'Bridal jewelry catalog, BIS hallmark IDs, weight, purity, craft story, and vault stock',
        billingMode: 'PAY_PER_REQUEST',
      },
      {
        envVar: 'DYNAMODB_USERS_TABLE',
        tableName: process.env.DYNAMODB_USERS_TABLE || 'ornatech_users',
        partitionKey: 'userId (S)',
        purpose: 'Customer profiles and scrypt-hashed manager access metadata',
        billingMode: 'PAY_PER_REQUEST',
      },
      {
        envVar: 'DYNAMODB_WISHLIST_TABLE',
        tableName: process.env.DYNAMODB_WISHLIST_TABLE || 'ornatech_wishlist',
        partitionKey: 'userId (S)',
        sortKey: 'productId (S)',
        purpose: 'Saved bridal jewellery favourites per customer',
        billingMode: 'PAY_PER_REQUEST',
      },
      {
        envVar: 'DYNAMODB_CART_TABLE',
        tableName: process.env.DYNAMODB_CART_TABLE || 'ornatech_cart',
        partitionKey: 'userId (S)',
        sortKey: 'productId (S)',
        purpose: 'Active shopping bag line items and quantities',
        billingMode: 'PAY_PER_REQUEST',
      },
      {
        envVar: 'DYNAMODB_COUPONS_TABLE',
        tableName: process.env.DYNAMODB_COUPONS_TABLE || 'ornatech_coupons',
        partitionKey: 'code (S)',
        purpose: 'Heritage quiz reward coupons, discount caps, expiry, and redemption flags',
        billingMode: 'PAY_PER_REQUEST',
      },
      {
        envVar: 'DYNAMODB_ORDERS_TABLE',
        tableName: process.env.DYNAMODB_ORDERS_TABLE || 'ornatech_orders',
        partitionKey: 'orderId (S)',
        purpose: 'Insured orders with server-verified pricing, GST, applied discount, and fulfillment status',
        billingMode: 'PAY_PER_REQUEST',
      },
      {
        envVar: 'DYNAMODB_NOTIFICATIONS_TABLE',
        tableName: process.env.DYNAMODB_NOTIFICATIONS_TABLE || 'ornatech_sns_notifications',
        partitionKey: 'notificationId (S)',
        purpose: 'Audit log of SNS alerts published for orders, quiz coupons, and inventory changes',
        billingMode: 'PAY_PER_REQUEST',
      },
    ],
    snsEvents: [
      {
        eventType: 'ORDER_PLACED',
        trigger: 'POST /api/orders after stock decrement & coupon redemption',
        sampleSubject: 'OrnaTech Order Confirmed — OT-2026-1041',
      },
      {
        eventType: 'ORDER_STATUS_UPDATED',
        trigger: 'PATCH /api/orders/:orderId/status by Shop Manager',
        sampleSubject: 'OrnaTech Update — OT-2026-1041 Insured Dispatch',
      },
      {
        eventType: 'COUPON_EARNED',
        trigger: 'POST /api/quiz/submit when customer scores ≥ 2/5',
        sampleSubject: 'OrnaTech Quiz Reward — 15% Off Unlocked',
      },
      {
        eventType: 'INVENTORY_UPDATED',
        trigger: 'POST / PUT / DELETE /api/products by Shop Manager',
        sampleSubject: 'Catalog Piece Added — Gajalakshmi Temple Haram',
      },
    ],
    iamPolicy,
    ec2Steps: [
      'Launch Amazon Linux 2023 EC2 instance (t3.small or t2.micro) with ports 22 (SSH) and 80/443 (HTTP/HTTPS) open.',
      'Create an IAM Role with aws/iam-policy.json attached and assign it as the EC2 Instance Profile (no access keys stored on disk).',
      'Run bash aws/setup-dynamodb.sh to provision the 7 DynamoDB tables and ornatech-order-events SNS topic.',
      'Clone the workspace, create Python venv (.venv), install requirements.txt, and set ORNATECH_MODE=aws, AWS_REGION, and SNS_TOPIC_ARN.',
      'Start app.py with Gunicorn behind Nginx systemd service on port 8000 proxied to port 80.',
    ],
  });
});

// Unknown API routes return JSON 404
app.use('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API route not found.' });
});

async function startServer(): Promise<void> {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`OrnaTech full-stack server running at http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start OrnaTech server:', err);
  process.exit(1);
});
