export type ProductCategory =
  | 'Haram & Necklaces'
  | 'Jhumkas'
  | 'Oddiyanam'
  | 'Headpieces'
  | 'Vanki & Bangles'
  | 'Bridal Sets';

export type CraftStyle =
  | 'Temple Nakshi'
  | 'Kemp Stone'
  | '22K Antique Gold'
  | 'Kasu Coin Work';

export type OrderStatus =
  | 'Confirmed'
  | 'Quality Check'
  | 'Insured Dispatch'
  | 'Delivered';

export type SvgMotifType = 'kasu' | 'kada' | 'choker';

export interface Product {
  productId: string;
  name: string;
  subtitle: string;
  category: ProductCategory;
  craftStyle: CraftStyle;
  purity: string;
  weightGrams: number;
  priceInr: number;
  stock: number;
  origin: string;
  description: string;
  heritageStory: string;
  stones: string;
  dimensions: string;
  hallmarkId: string;
  imageUrl: string | null;
  svgMotif?: SvgMotifType;
  featured: boolean;
  createdAt: string;
}

export interface HeritageChapter {
  id: string;
  indexLabel: string;
  title: string;
  region: string;
  motifName: string;
  summary: string;
  significance: string;
  pairingTip: string;
  relatedCategory: ProductCategory;
}

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex?: number;
  explanation: string;
  motifTag: string;
}

export interface Coupon {
  code: string;
  discountPercent: number;
  maxDiscountInr: number;
  minOrderInr: number;
  source: string;
  quizScore?: number;
  totalQuestions?: number;
  used: boolean;
  usedOnOrderId?: string | null;
  createdAt: string;
  expiresAt: string;
}

export interface CartItem {
  productId: string;
  quantity: number;
  addedAt: string;
}

export interface EnrichedCartItem extends CartItem {
  product: Product;
  lineTotalInr: number;
}

export interface OrderItem {
  productId: string;
  name: string;
  category: ProductCategory;
  purity: string;
  weightGrams: number;
  unitPriceInr: number;
  quantity: number;
  lineTotalInr: number;
}

export interface Order {
  orderId: string;
  customerName: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  postalCode: string;
  paymentMethod: string;
  items: OrderItem[];
  subtotalInr: number;
  couponCode: string | null;
  discountInr: number;
  gstInr: number;
  shippingInr: number;
  totalInr: number;
  status: OrderStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface SnsNotification {
  notificationId: string;
  eventType: 'ORDER_PLACED' | 'ORDER_STATUS_UPDATED' | 'COUPON_EARNED' | 'INVENTORY_UPDATED';
  subject: string;
  message: string;
  recipient: string;
  topicArn: string;
  deliveryMode: 'LOCAL_SIMULATION' | 'AWS_SNS';
  createdAt: string;
  orderId?: string | null;
}

export interface ManagerCredential {
  username: string;
  salt: string;
  passwordHash: string;
  createdAt: string;
}

export interface DemoStore {
  products: Product[];
  heritage: HeritageChapter[];
  quizQuestions: Array<Required<QuizQuestion>>;
  coupons: Coupon[];
  wishlist: string[];
  cart: CartItem[];
  orders: Order[];
  snsNotifications: SnsNotification[];
  managerCredential: ManagerCredential | null;
}

export interface AwsBlueprintResponse {
  mode: string;
  region: string;
  snsTopicArn: string;
  authStrategy: string;
  tables: Array<{
    envVar: string;
    tableName: string;
    partitionKey: string;
    sortKey?: string;
    purpose: string;
    billingMode: string;
  }>;
  snsEvents: Array<{
    eventType: string;
    trigger: string;
    sampleSubject: string;
  }>;
  iamPolicy: Record<string, unknown>;
  ec2Steps: string[];
}
