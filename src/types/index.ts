// Product types
export interface Product {
  id: string;
  name: string;
  brand: string;
  category: string;
  subcategory: string;
  weight: string;
  unit: string;
  sellingPrice: number;
  mrp: number;
  discount: number;
  image: string; // Legacy field, kept for backward compatibility
  imageUrl?: string;
  imageSource?: 'FIREBASE' | 'CLOUDINARY' | 'EXTERNAL_URL' | 'GENERATED' | 'CATEGORY';
  imageStatus?: 'REAL_IMAGE' | 'GENERATED_PLACEHOLDER' | 'CATEGORY_FALLBACK';
  imageUpdatedAt?: number;
  additionalImages?: string[];
  sellingMode?: 'PACKAGED' | 'LOOSE';
  stockStatus: 'in_stock' | 'low_stock' | 'out_of_stock';
  stockQuantity: number;
  description: string;
  searchKeywords: string[];
  isActive: boolean;
  slug: string;
}

export interface ProductGroup {
  id: string; // generated from slug
  name: string;
  brand: string;
  category: string;
  image: string; // Legacy field
  imageUrl?: string;
  imageSource?: 'FIREBASE' | 'CLOUDINARY' | 'EXTERNAL_URL' | 'GENERATED' | 'CATEGORY';
  imageStatus?: 'REAL_IMAGE' | 'GENERATED_PLACEHOLDER' | 'CATEGORY_FALLBACK';
  imageUpdatedAt?: number;
  additionalImages?: string[];
  sellingMode?: 'PACKAGED' | 'LOOSE';
  variants: Product[]; // The individual items (weights)
  minPrice: number; // For "Starts from ₹XX" display
  maxDiscount: number;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  icon: string;
  productCount: number;
  isActive: boolean;
  sortOrder: number;
}

// Cart types
export interface CartItem {
  product: Product;
  quantity: number;
}

export interface Cart {
  items: CartItem[];
  totalItems: number;
  subtotal: number;
  deliveryCharge: number;
  discount: number;
  grandTotal: number;
}

// Order types
export type OrderStatus = 'NEW' | 'CONFIRMED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';
export type PaymentStatus = 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED';
export type WhatsAppStatus = 'NOT_STARTED' | 'OPENED' | 'CUSTOMER_SENT' | 'FAILED';

export interface OrderItem {
  productId: string;
  productName: string;
  brand?: string;
  weight: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  mrp: number;
  subtotal: number;
}

export interface Order {
  id: string;                       // Firestore document ID
  orderId: string;                  // Human readable like PSK-20260918-0001
  orderNumber: number;              // Raw sequence number
  customerName: string;
  mobileNumber: string;
  address: string;
  pinCode: string;
  deliveryInstructions: string;
  items: OrderItem[];
  subtotal: number;
  deliveryCharge: number;
  discount: number;
  grandTotal: number;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  whatsappStatus: WhatsAppStatus;
  createdAt: string;                // ISO string (Firestore Timestamp converted)
  updatedAt: string;                // ISO string (Firestore Timestamp converted)
}

// Checkout types
export interface CheckoutFormData {
  customerName: string;
  mobileNumber: string;
  address: string;
  pinCode: string;
  deliveryInstructions: string;
}

export interface FormErrors {
  customerName?: string;
  mobileNumber?: string;
  address?: string;
  pinCode?: string;
}

// Inventory & Batch Cost Tracking types (Admin-only collections)
export type StockEntryType = 'RESTOCK' | 'OPENING_STOCK' | 'SHELF_COUNT' | 'OFFLINE_SALE' | 'DAMAGE';
export type StockTrackingMode = 'PACKAGED_VARIANT' | 'LOOSE_BULK';

export interface StockBatch {
  id: string;
  targetKey: string;              // "variant:<productId>" or "loose:<groupId>"
  trackingMode: StockTrackingMode;
  productId?: string;             // Set for PACKAGED_VARIANT
  groupId: string;                // Group ID from groupProductsByName
  productName: string;
  variantLabel: string;           // e.g. "1 L" or "Bulk (kg)"
  unit: string;                   // "pack", "kg", "L"
  entryType: StockEntryType;
  quantityAdded: number;          // +ve for restock/opening, 0 for shelf count, -ve for offline sale/damage
  costPrice: number | null;       // Private wholesale cost per unit/kg
  totalCost: number;              // quantityAdded * costPrice (0 for non-purchase entries)
  previousCostPrice: number | null;
  costChangeAmount: number | null;
  costChangePercent: number | null;
  expectedBefore: number;
  actualRemainingBefore: number;
  impliedOfflineSold: number;
  stockAfter: number;
  unloggedOnlineOrdersBefore?: number;
  supplierName?: string;
  notes?: string;
  createdBy?: string;
  createdAt: string;              // ISO string (Firestore Timestamp converted)
}

export interface ProductCostSummary {
  targetKey: string;
  trackingMode: StockTrackingMode;
  productId?: string;
  groupId: string;
  productName: string;
  variantLabel: string;
  unit: string;
  latestCostPrice: number | null;
  previousCostPrice: number | null;
  costChangeAmount: number | null;
  costChangePercent: number | null;
  lastRestockedAt: string;
  lastBatchId: string;
  updatedAt: string;
}

export type RestockOrderStatus = 'PENDING' | 'PARTIAL' | 'COMPLETED' | 'CANCELLED';
export type RestockOrderMode = 'SINGLE' | 'BOX';
export type StoreDepartment = 'KIRANAM' | 'GENERAL' | 'POOJA';

export interface RestockOrderItem {
  id: string;
  targetKey: string;
  trackingMode: StockTrackingMode;
  productId?: string;
  groupId: string;
  productName: string;
  variantLabel: string;
  unit: string;
  department?: StoreDepartment;
  mrp?: number | null;
  sellingPrice?: number | null;
  orderMode: RestockOrderMode;
  boxSize: number;                // 1 for SINGLE, >= 2 for BOX / SHEET
  orderedUnits: number;           // e.g. 2 boxes or 5 kg
  orderedBaseQty: number;         // e.g. 24 packs or 5 kg
  receivedBaseQty: number;        // total received so far in base units
  totalPaidAmount: number;        // cumulative spend logged via Receive Stock
  status: RestockOrderStatus;
  supplierName?: string;
  notes?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}
