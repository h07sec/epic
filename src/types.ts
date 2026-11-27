export const PRODUCT_CATEGORIES = [
  'Epic Walls',
  'Soho Wallpaper',
  'Iconic Wallpaper',
  '3D Panel',
  'Head Cushion',
] as const;

export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

export interface Product {
  id: string;
  name: string;
  category: ProductCategory;
  priceInr: number;
  weightKg: number;
  lengthCm: number;
  breadthCm: number;
  heightCm: number;
  rollCoverage: string;
  material: string;
  finish?: string;
  description: string;
  imageUrl: string;
  stockQty: number;
  inStock: boolean;
  featured: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CartItem {
  product: Product;
  quantity: number;
}

export interface ShippingCourierOption {
  courierCompanyId: number;
  courierName: string;
  rateInr: number;
  freightCharge: number;
  estimatedDeliveryDays: string;
  etd: string;
  rating: number;
  isRecommended: boolean;
}

export interface ShippingQuoteResponse {
  pickupPincode: string;
  deliveryPincode: string;
  totalQuantity: number;
  actualWeightKg: number;
  volumetricWeightKg: number;
  chargeableWeightKg: number;
  dimensionsCm: {
    length: number;
    breadth: number;
    height: number;
  };
  source: 'shiprocket_live' | 'estimated_rate_card';
  notice?: string;
  couriers: ShippingCourierOption[];
}

export interface StoreSettings {
  pickupPincode: string;
  upiId: string;
  merchantName: string;
  customQrImageUrl?: string;
  updatedAt?: unknown;
}

export type OrderStatus =
  | 'pending_verification'
  | 'payment_verified'
  | 'dispatched'
  | 'cancelled';

export interface OrderLineItem {
  productId: string;
  name: string;
  category: string;
  priceInr: number;
  weightKg: number;
  quantity: number;
  imageUrl: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  userId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  addressLine: string;
  city: string;
  state: string;
  pincode: string;
  items: OrderLineItem[];
  totalQuantity: number;
  totalWeightKg: number;
  subtotalInr: number;
  shippingInr: number;
  totalInr: number;
  courierName: string;
  shippingSource: 'shiprocket_live' | 'estimated_rate_card';
  utrReference?: string;
  paymentScreenshotUrl: string;
  status: OrderStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}
