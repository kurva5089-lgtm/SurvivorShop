export type ShopTimestamp = number | { toDate: () => Date; toMillis: () => number };

export const STAR_PACKAGES = [50, 100, 250, 500, 1000, 5000] as const;

export const VALIDATION_PATTERNS = {
  username: /^@[a-zA-Z0-9_]{3,32}$/,
  optionalUsername: /^(@[a-zA-Z0-9_]{3,32})?$/,
  referralCode: /^[A-Z0-9]{6,12}$/,
  orderCode: /^[A-Z0-9-]{6,16}$/,
  cardNumber: /^[0-9 ]{16,23}$/,
  sha256: /^[a-f0-9]{64}$/,
} as const;

export const VALIDATION_LIMITS = {
  displayNameMax: 80,
  usernameMax: 33,
  receiptNoteMax: 240,
  adminNoteMax: 300,
  subjectMax: 100,
  messageMax: 800,
  broadcastTitleMax: 100,
  broadcastBodyMax: 600,
  reasonMax: 240,
  receiptPreviewMax: 850000,
} as const;

export interface VolumeDiscountTier {
  minStars: number;
  discountPercent: number;
}

export interface ShopSettings {
  pricePerStarUah: number;
  referralPercent: number;
  newUserMaxStars: number;
  orderTimeoutMinutes: number;
  supportUsername: string;
  volumeDiscounts: VolumeDiscountTier[];
  updatedAt?: ShopTimestamp;
}

export const DEFAULT_SHOP_SETTINGS: ShopSettings = {
  pricePerStarUah: 0.77,
  referralPercent: 2,
  newUserMaxStars: 1000,
  orderTimeoutMinutes: 30,
  supportUsername: '@SurvivorKlan',
  volumeDiscounts: [
    { minStars: 2500, discountPercent: 2 },
    { minStars: 5000, discountPercent: 3 },
  ],
};

export interface AdminEconomics {
  costPerStarUah: number;
  fragmentTonRateUah: number;
  updatedAt?: ShopTimestamp;
}

export const DEFAULT_ADMIN_ECONOMICS: AdminEconomics = {
  costPerStarUah: 0.64,
  fragmentTonRateUah: 215,
};

export interface PaymentCard {
  id: string;
  bankName: string;
  cardNumber: string;
  cardHolder: string;
  isActive: boolean;
  dailyLimitUah: number;
  createdAt?: ShopTimestamp;
  updatedAt?: ShopTimestamp;
}

export interface UserProfile {
  uid: string;
  role?: 'user' | 'admin';
  email: string;
  displayName: string;
  telegramUsername: string;
  referralCode: string;
  referredByUid: string;
  referredByCode: string;
  bonusBalanceUah: number;
  completedOrdersCount: number;
  totalSpentUah: number;
  totalReferralEarnedUah: number;
  isBlocked: boolean;
  blockReason: string;
  lastBonusOrderId: string;
  telegramChatId?: string;
  photoUrl?: string;
  lastPurchaseAtMs?: number;
  lastReminderSentAtMs?: number;
  createdAt?: ShopTimestamp;
  updatedAt?: ShopTimestamp;
}

export type OrderStatus =
  | 'awaiting_payment'
  | 'pending_review'
  | 'completed'
  | 'rejected'
  | 'expired'
  | 'cancelled';

export interface StarOrder {
  id: string;
  orderCode: string;
  userId: string;
  buyerEmail: string;
  buyerTelegramChatId?: string;
  itemType?: 'stars' | 'nft' | 'service';
  nftId?: string;
  nftTitle?: string;
  nftImageUrl?: string;
  nftUnitPriceUah?: number;
  serviceId?: string;
  serviceTitle?: string;
  serviceImageUrl?: string;
  serviceUnitPriceUah?: number;
  serviceTargetUrl?: string;
  quantity?: number;
  recipientMode: 'self' | 'gift';
  recipientUsername: string;
  starsAmount: number;
  pricePerStarUah: number;
  discountPercent: number;
  baseTotalUah: number;
  bonusUsedUah: number;
  uniqueKopecks: number;
  payableUah: number;
  cardId: string;
  cardBank: string;
  cardNumberMasked: string;
  status: OrderStatus;
  receiptHash: string;
  receiptFileName: string;
  receiptNote: string;
  bankVerifiedByAdmin: boolean;
  adminNote: string;
  referrerUid: string;
  referralBonusUah: number;
  expiresAtMs: number;
  createdAt?: ShopTimestamp;
  updatedAt?: ShopTimestamp;
}

export interface OrderReceipt {
  orderId: string;
  userId: string;
  receiptHash: string;
  previewDataUrl: string;
  createdAt?: ShopTimestamp;
}

export interface ReferralEarning {
  id: string;
  referrerUid: string;
  referredUserUid: string;
  referredUsername: string;
  orderId: string;
  orderCode: string;
  starsAmount: number;
  orderTotalUah: number;
  bonusUah: number;
  createdAt?: ShopTimestamp;
}

export interface BlacklistEntry {
  id: string;
  targetIdentifier: string;
  targetUid: string;
  reason: string;
  blockedBy: string;
  createdAt?: ShopTimestamp;
}

export interface BroadcastMessage {
  id: string;
  title: string;
  body: string;
  audience: 'all' | 'active_buyers';
  isPublished: boolean;
  createdBy: string;
  createdAt?: ShopTimestamp;
}

export interface SupportTicket {
  id: string;
  userId: string;
  telegramUsername: string;
  orderCode: string;
  subject: string;
  message: string;
  status: 'open' | 'answered' | 'closed';
  adminReply: string;
  createdAt?: ShopTimestamp;
  updatedAt?: ShopTimestamp;
}

export type AppScreen =
  | 'home'
  | 'buy'
  | 'nft'
  | 'services'
  | 'payment'
  | 'orders'
  | 'friends'
  | 'profile'
  | 'admin';

export const ORDER_STATUS_META: Record<OrderStatus, { label: string; tone: string }> = {
  awaiting_payment: { label: 'Ожидает оплату', tone: 'text-amber-300' },
  pending_review: { label: 'В ожидании на проверку', tone: 'text-amber-300' },
  completed: { label: 'Выполнен', tone: 'text-emerald-400' },
  rejected: { label: 'Отклонён', tone: 'text-rose-400' },
  expired: { label: 'Время истекло', tone: 'text-slate-400' },
  cancelled: { label: 'Отменён', tone: 'text-slate-400' },
};

export function formatOrderItemSummary(
  order: Pick<StarOrder, 'itemType' | 'nftTitle' | 'serviceTitle' | 'quantity' | 'starsAmount'>,
): string {
  const qty = order.quantity && order.quantity > 1 ? ` × ${order.quantity}` : '';
  if (order.itemType === 'nft' && order.nftTitle) {
    return `${order.nftTitle}${qty}`;
  }
  if (order.itemType === 'service' && order.serviceTitle) {
    return `${order.serviceTitle}${qty}`;
  }
  return `${order.starsAmount.toLocaleString('ru-RU')} ⭐`;
}
