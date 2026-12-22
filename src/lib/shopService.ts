import {
  DEFAULT_ADMIN_ECONOMICS,
  DEFAULT_SHOP_SETTINGS,
  type AdminEconomics,
  type BlacklistEntry,
  type BroadcastMessage,
  type OrderReceipt,
  type PaymentCard,
  type ReferralEarning,
  type ShopSettings,
  type StarOrder,
  type SupportTicket,
  type UserProfile,
} from '../types/shop';
import {
  ApiUnavailableError,
  apiRequest,
  clearSessionAuth,
  isBackendOfflineMode,
  setBackendOfflineMode,
  setSessionAuth,
} from './sessionClient';
import {
  computeVolumeDiscount,
  generateOrderCode,
  generateReferralCode,
  generateUniqueKopecks,
  maskCardNumber,
  normalizeUsername,
  round2,
} from './utils';

export interface SessionInitResult {
  token: string;
  role: 'user' | 'admin';
  profile: UserProfile;
  verifiedViaTelegram: boolean;
}

export interface WorkspaceSnapshot {
  profile: UserProfile;
  settings: ShopSettings;
  cards: PaymentCard[];
  orders: StarOrder[];
  earnings: ReferralEarning[];
  broadcasts: BroadcastMessage[];
  tickets: SupportTicket[];
}

export interface AdminOverviewData {
  orders: StarOrder[];
  users: UserProfile[];
  blacklist: BlacklistEntry[];
  economics: AdminEconomics;
  settings: ShopSettings;
  cards: PaymentCard[];
  broadcasts: BroadcastMessage[];
  tickets: SupportTicket[];
}

// Graceful local fallback store used ONLY when deployed on a static host without /api/* backend (e.g. Vercel static)
const ADMIN_TELEGRAM_ID = '8436287757';
const LOCAL_DEFAULT_CARDS: PaymentCard[] = [
  {
    id: 'card_mono_main',
    bankName: 'Monobank',
    cardNumber: '5375 4112 0000 4412',
    cardHolder: 'Survivor Shop UA',
    isActive: true,
    dailyLimitUah: 150000,
  },
  {
    id: 'card_privat_main',
    bankName: 'ПриватБанк',
    cardNumber: '5168 7450 0000 8821',
    cardHolder: 'Survivor Shop UA',
    isActive: true,
    dailyLimitUah: 150000,
  },
];

const LOCAL_ORDERS_STORAGE_KEY = 'survivor_shop_local_orders_v1';
const LOCAL_RECEIPTS_STORAGE_KEY = 'survivor_shop_local_receipts_v1';

function loadLocalFallbackOrders(): StarOrder[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_ORDERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StarOrder[]) : [];
  } catch {
    return [];
  }
}

function saveLocalFallbackOrders(orders: StarOrder[]): void {
  try {
    window.localStorage.setItem(LOCAL_ORDERS_STORAGE_KEY, JSON.stringify(orders.slice(0, 50)));
  } catch {
    // Ignore storage quota errors
  }
}

function loadLocalFallbackReceipts(): Record<string, OrderReceipt> {
  try {
    const raw = window.localStorage.getItem(LOCAL_RECEIPTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, OrderReceipt>) : {};
  } catch {
    return {};
  }
}

function saveLocalFallbackReceipts(receipts: Record<string, OrderReceipt>): void {
  try {
    const entries = Object.entries(receipts).slice(-12);
    window.localStorage.setItem(LOCAL_RECEIPTS_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota errors
  }
}

let fallbackProfile: UserProfile | null = null;
let fallbackOrders: StarOrder[] = typeof window !== 'undefined' ? loadLocalFallbackOrders() : [];
let fallbackReceipts: Record<string, OrderReceipt> =
  typeof window !== 'undefined' ? loadLocalFallbackReceipts() : {};
let fallbackTickets: SupportTicket[] = [];
let fallbackSettings: ShopSettings = { ...DEFAULT_SHOP_SETTINGS };
let fallbackCards: PaymentCard[] = [...LOCAL_DEFAULT_CARDS];

function buildFallbackSession(params: {
  telegramUsername?: string;
  displayName?: string;
  tgChatId?: string;
  photoUrl?: string;
  refCode?: string;
}): SessionInitResult {
  const safeChat = params.tgChatId && /^[0-9]{5,20}$/.test(params.tgChatId) ? params.tgChatId : '';
  const cleanTg = params.telegramUsername ? normalizeUsername(params.telegramUsername) : '';
  const uid = safeChat ? `tg_${safeChat}` : cleanTg ? `tguser_${cleanTg.slice(1).toLowerCase()}` : 'web_guest';
  const role: 'user' | 'admin' = safeChat === ADMIN_TELEGRAM_ID ? 'admin' : 'user';
  const now = Date.now();
  const refCode =
    fallbackProfile?.uid === uid && fallbackProfile.referralCode
      ? fallbackProfile.referralCode
      : generateReferralCode();

  fallbackProfile = {
    uid,
    role,
    email: cleanTg || (safeChat ? `tg_${safeChat}` : uid),
    displayName: (params.displayName || cleanTg.replace(/^@/, '') || 'Telegram User').slice(0, 80),
    telegramUsername: cleanTg || fallbackProfile?.telegramUsername || '',
    telegramChatId: safeChat || fallbackProfile?.telegramChatId || '',
    photoUrl: params.photoUrl || fallbackProfile?.photoUrl,
    referralCode: refCode,
    referredByUid: fallbackProfile?.referredByUid || '',
    referredByCode: fallbackProfile?.referredByCode || (params.refCode ? params.refCode.toUpperCase() : ''),
    bonusBalanceUah: fallbackProfile?.bonusBalanceUah || 0,
    completedOrdersCount: fallbackProfile?.completedOrdersCount || 0,
    totalSpentUah: fallbackProfile?.totalSpentUah || 0,
    totalReferralEarnedUah: fallbackProfile?.totalReferralEarnedUah || 0,
    isBlocked: false,
    blockReason: '',
    lastBonusOrderId: '',
    createdAt: fallbackProfile?.createdAt || now,
    updatedAt: now,
  };

  setBackendOfflineMode(true);
  setSessionAuth('local_tg_session', role, uid);
  return {
    token: 'local_tg_session',
    role,
    profile: fallbackProfile,
    verifiedViaTelegram: Boolean(safeChat),
  };
}

export async function initShopSession(params: {
  initData?: string;
  telegramUsername?: string;
  displayName?: string;
  tgChatId?: string;
  photoUrl?: string;
  refCode?: string;
  existingUid?: string;
}): Promise<SessionInitResult> {
  try {
    const res = await apiRequest<SessionInitResult>('/api/auth/session', {
      method: 'POST',
      body: params,
    });
    setBackendOfflineMode(false);
    setSessionAuth(res.token, res.role, res.profile.uid);
    return res;
  } catch (err) {
    if (err instanceof ApiUnavailableError) {
      return buildFallbackSession(params);
    }
    throw err;
  }
}

async function tryRecoverLiveSession(hint?: {
  telegramUsername?: string;
  displayName?: string;
  tgChatId?: string;
  photoUrl?: string;
}): Promise<boolean> {
  if (!isBackendOfflineMode()) return true;
  try {
    const tgWebApp = (
      window as unknown as {
        Telegram?: {
          WebApp?: {
            initData?: string;
            initDataUnsafe?: {
              user?: { id?: number; username?: string; first_name?: string; photo_url?: string };
            };
          };
        };
      }
    ).Telegram?.WebApp;
    const tgUser = tgWebApp?.initDataUnsafe?.user;
    await initShopSession({
      initData: tgWebApp?.initData || '',
      telegramUsername:
        hint?.telegramUsername ||
        fallbackProfile?.telegramUsername ||
        (tgUser?.username ? `@${tgUser.username}` : ''),
      displayName: hint?.displayName || tgUser?.first_name || fallbackProfile?.displayName,
      tgChatId: hint?.tgChatId || (tgUser?.id ? String(tgUser.id) : fallbackProfile?.telegramChatId),
      photoUrl: hint?.photoUrl || tgUser?.photo_url || fallbackProfile?.photoUrl,
    });
    return !isBackendOfflineMode();
  } catch {
    return false;
  }
}

export async function fetchAdminPasscodeStatus(): Promise<{ configuredViaEnv: boolean; claimed: boolean }> {
  if (isBackendOfflineMode()) {
    return { configuredViaEnv: false, claimed: false };
  }
  try {
    return await apiRequest('/api/auth/admin-status');
  } catch (err) {
    if (err instanceof ApiUnavailableError) {
      return { configuredViaEnv: false, claimed: false };
    }
    throw err;
  }
}

export async function claimFirstRunAdminPasscode(passcode: string): Promise<SessionInitResult> {
  const res = await apiRequest<SessionInitResult>('/api/auth/admin-claim', {
    method: 'POST',
    body: { passcode },
  });
  setSessionAuth(res.token, res.role, res.profile.uid);
  return res;
}

export async function loginAdminWithPasscode(passcode: string): Promise<SessionInitResult> {
  const res = await apiRequest<SessionInitResult>('/api/auth/admin-login', {
    method: 'POST',
    body: { passcode },
  });
  setSessionAuth(res.token, res.role, res.profile.uid);
  return res;
}

export function signOutSession(): void {
  clearSessionAuth();
}

export async function fetchPublicShopSettings(): Promise<ShopSettings> {
  if (isBackendOfflineMode()) return fallbackSettings;
  try {
    const res = await apiRequest<{ settings: ShopSettings }>('/api/shop/public');
    return res.settings;
  } catch (err) {
    if (err instanceof ApiUnavailableError) return fallbackSettings;
    throw err;
  }
}

export async function fetchWorkspaceSnapshot(): Promise<WorkspaceSnapshot> {
  if (isBackendOfflineMode() && fallbackProfile) {
    return {
      profile: fallbackProfile,
      settings: fallbackSettings,
      cards: fallbackCards,
      orders: fallbackOrders,
      earnings: [],
      broadcasts: [],
      tickets: fallbackTickets,
    };
  }
  try {
    return await apiRequest<WorkspaceSnapshot>('/api/shop/workspace', { requireToken: true });
  } catch (err) {
    if (err instanceof ApiUnavailableError && fallbackProfile) {
      setBackendOfflineMode(true);
      return {
        profile: fallbackProfile,
        settings: fallbackSettings,
        cards: fallbackCards,
        orders: fallbackOrders,
        earnings: [],
        broadcasts: [],
        tickets: fallbackTickets,
      };
    }
    throw err;
  }
}

export async function updateUserProfileInfo(
  _uid: string,
  displayName: string,
  telegramUsername: string,
  telegramChatId?: string,
): Promise<UserProfile> {
  if (isBackendOfflineMode() && fallbackProfile) {
    fallbackProfile = {
      ...fallbackProfile,
      displayName: displayName.trim() || fallbackProfile.displayName,
      telegramUsername: normalizeUsername(telegramUsername),
      telegramChatId: telegramChatId || fallbackProfile.telegramChatId,
      updatedAt: Date.now(),
    };
    return fallbackProfile;
  }
  const res = await apiRequest<{ profile: UserProfile }>('/api/shop/profile', {
    method: 'PATCH',
    body: { displayName, telegramUsername, telegramChatId },
    requireToken: true,
  });
  return res.profile;
}

export async function bindReferralCodeOnce(
  _uid: string,
  code: string,
): Promise<{ referrerLabel: string }> {
  if (isBackendOfflineMode() && fallbackProfile) {
    const clean = code.trim().toUpperCase();
    if (clean === fallbackProfile.referralCode) {
      throw new Error('Самореферал запрещён: нельзя использовать собственный код.');
    }
    fallbackProfile = { ...fallbackProfile, referredByCode: clean };
    return { referrerLabel: clean };
  }
  return apiRequest('/api/shop/referrals/bind', {
    method: 'POST',
    body: { code },
    requireToken: true,
  });
}

export async function createStarOrder(params: {
  profile: UserProfile;
  settings: ShopSettings;
  card: PaymentCard;
  starsAmount: number;
  recipientMode: 'self' | 'gift';
  recipientUsername: string;
  useBonusBalance: boolean;
}): Promise<StarOrder> {
  if (isBackendOfflineMode()) {
    await tryRecoverLiveSession({
      telegramUsername: params.profile.telegramUsername,
      displayName: params.profile.displayName,
      tgChatId: params.profile.telegramChatId,
      photoUrl: params.profile.photoUrl,
    });
  }
  if (isBackendOfflineMode()) {
    const now = Date.now();
    const discountPercent = computeVolumeDiscount(params.starsAmount, params.settings.volumeDiscounts);
    const rawPrice = round2(params.starsAmount * params.settings.pricePerStarUah);
    const baseTotalUah = round2(rawPrice * (1 - discountPercent / 100));
    const bonusUsedUah = params.useBonusBalance
      ? round2(Math.min(params.profile.bonusBalanceUah, baseTotalUah))
      : 0;
    const remaining = round2(Math.max(0, baseTotalUah - bonusUsedUah));
    const uniqueKopecks = remaining > 0 ? generateUniqueKopecks() : 0;
    const payableUah = round2(remaining + uniqueKopecks);
    const order: StarOrder = {
      id: `ord_${now}`,
      orderCode: generateOrderCode(),
      userId: params.profile.uid,
      buyerEmail: params.profile.telegramUsername || params.profile.uid,
      buyerTelegramChatId: params.profile.telegramChatId || '',
      recipientMode: params.recipientMode,
      recipientUsername: normalizeUsername(params.recipientUsername),
      starsAmount: params.starsAmount,
      pricePerStarUah: params.settings.pricePerStarUah,
      discountPercent,
      baseTotalUah,
      bonusUsedUah,
      uniqueKopecks,
      payableUah,
      cardId: params.card.id,
      cardBank: params.card.bankName,
      cardNumberMasked: maskCardNumber(params.card.cardNumber),
      status: payableUah === 0 ? 'pending_review' : 'awaiting_payment',
      receiptHash: '',
      receiptFileName: '',
      receiptNote: '',
      bankVerifiedByAdmin: false,
      adminNote: '',
      referrerUid: params.profile.referredByUid || '',
      referralBonusUah: 0,
      expiresAtMs: now + params.settings.orderTimeoutMinutes * 60 * 1000,
      createdAt: now,
      updatedAt: now,
    };
    fallbackOrders = [order, ...fallbackOrders];
    saveLocalFallbackOrders(fallbackOrders);
    return order;
  }

  const res = await apiRequest<{ order: StarOrder }>('/api/shop/orders', {
    method: 'POST',
    body: {
      itemType: 'stars',
      starsAmount: params.starsAmount,
      recipientMode: params.recipientMode,
      recipientUsername: params.recipientUsername,
      cardId: params.card.id,
      useBonusBalance: params.useBonusBalance,
    },
    requireToken: true,
  });
  return res.order;
}

export async function createNftOrder(params: {
  profile: UserProfile;
  settings: ShopSettings;
  card: PaymentCard;
  nftId: string;
  nftTitle: string;
  nftImageUrl: string;
  nftUnitPriceUah: number;
  quantity: number;
  recipientMode: 'self' | 'gift';
  recipientUsername: string;
  useBonusBalance: boolean;
}): Promise<StarOrder> {
  const qty = Math.max(1, Math.min(10, Math.round(params.quantity || 1)));
  if (isBackendOfflineMode()) {
    await tryRecoverLiveSession({
      telegramUsername: params.profile.telegramUsername,
      displayName: params.profile.displayName,
      tgChatId: params.profile.telegramChatId,
      photoUrl: params.profile.photoUrl,
    });
  }
  if (isBackendOfflineMode()) {
    const now = Date.now();
    const baseTotalUah = round2(params.nftUnitPriceUah * qty);
    const bonusUsedUah = params.useBonusBalance
      ? round2(Math.min(params.profile.bonusBalanceUah, baseTotalUah))
      : 0;
    const remaining = round2(Math.max(0, baseTotalUah - bonusUsedUah));
    const uniqueKopecks = remaining > 0 ? generateUniqueKopecks() : 0;
    const payableUah = round2(remaining + uniqueKopecks);
    const order: StarOrder = {
      id: `ord_${now}`,
      orderCode: generateOrderCode(),
      userId: params.profile.uid,
      buyerEmail: params.profile.telegramUsername || params.profile.uid,
      buyerTelegramChatId: params.profile.telegramChatId || '',
      itemType: 'nft',
      nftId: params.nftId,
      nftTitle: params.nftTitle,
      nftImageUrl: params.nftImageUrl,
      nftUnitPriceUah: params.nftUnitPriceUah,
      quantity: qty,
      recipientMode: params.recipientMode,
      recipientUsername: normalizeUsername(params.recipientUsername),
      starsAmount: 0,
      pricePerStarUah: 0,
      discountPercent: 0,
      baseTotalUah,
      bonusUsedUah,
      uniqueKopecks,
      payableUah,
      cardId: params.card.id,
      cardBank: params.card.bankName,
      cardNumberMasked: maskCardNumber(params.card.cardNumber),
      status: payableUah === 0 ? 'pending_review' : 'awaiting_payment',
      receiptHash: '',
      receiptFileName: '',
      receiptNote: '',
      bankVerifiedByAdmin: false,
      adminNote: '',
      referrerUid: params.profile.referredByUid || '',
      referralBonusUah: 0,
      expiresAtMs: now + params.settings.orderTimeoutMinutes * 60 * 1000,
      createdAt: now,
      updatedAt: now,
    };
    fallbackOrders = [order, ...fallbackOrders];
    saveLocalFallbackOrders(fallbackOrders);
    return order;
  }

  const res = await apiRequest<{ order: StarOrder }>('/api/shop/orders', {
    method: 'POST',
    body: {
      itemType: 'nft',
      nftId: params.nftId,
      quantity: qty,
      recipientMode: params.recipientMode,
      recipientUsername: params.recipientUsername,
      cardId: params.card.id,
      useBonusBalance: params.useBonusBalance,
    },
    requireToken: true,
  });
  return res.order;
}

export async function createServiceOrder(params: {
  profile: UserProfile;
  settings: ShopSettings;
  card: PaymentCard;
  serviceId: string;
  serviceTitle: string;
  serviceImageUrl: string;
  serviceUnitPriceUah: number;
  serviceTargetUrl: string;
  quantity: number;
  recipientUsername: string;
  useBonusBalance: boolean;
}): Promise<StarOrder> {
  const qty = Math.max(1, Math.min(20, Math.round(params.quantity || 1)));
  if (isBackendOfflineMode()) {
    await tryRecoverLiveSession({
      telegramUsername: params.profile.telegramUsername,
      displayName: params.profile.displayName,
      tgChatId: params.profile.telegramChatId,
      photoUrl: params.profile.photoUrl,
    });
  }
  if (isBackendOfflineMode()) {
    const now = Date.now();
    const baseTotalUah = round2(params.serviceUnitPriceUah * qty);
    const bonusUsedUah = params.useBonusBalance
      ? round2(Math.min(params.profile.bonusBalanceUah, baseTotalUah))
      : 0;
    const remaining = round2(Math.max(0, baseTotalUah - bonusUsedUah));
    const uniqueKopecks = remaining > 0 ? generateUniqueKopecks() : 0;
    const payableUah = round2(remaining + uniqueKopecks);
    const order: StarOrder = {
      id: `ord_${now}`,
      orderCode: generateOrderCode(),
      userId: params.profile.uid,
      buyerEmail: params.profile.telegramUsername || params.profile.uid,
      buyerTelegramChatId: params.profile.telegramChatId || '',
      itemType: 'service',
      serviceId: params.serviceId,
      serviceTitle: params.serviceTitle,
      serviceImageUrl: params.serviceImageUrl,
      serviceUnitPriceUah: params.serviceUnitPriceUah,
      serviceTargetUrl: params.serviceTargetUrl.trim(),
      quantity: qty,
      recipientMode: 'self',
      recipientUsername: normalizeUsername(params.recipientUsername),
      starsAmount: 0,
      pricePerStarUah: 0,
      discountPercent: 0,
      baseTotalUah,
      bonusUsedUah,
      uniqueKopecks,
      payableUah,
      cardId: params.card.id,
      cardBank: params.card.bankName,
      cardNumberMasked: maskCardNumber(params.card.cardNumber),
      status: payableUah === 0 ? 'pending_review' : 'awaiting_payment',
      receiptHash: '',
      receiptFileName: '',
      receiptNote: '',
      bankVerifiedByAdmin: false,
      adminNote: '',
      referrerUid: params.profile.referredByUid || '',
      referralBonusUah: 0,
      expiresAtMs: now + params.settings.orderTimeoutMinutes * 60 * 1000,
      createdAt: now,
      updatedAt: now,
    };
    fallbackOrders = [order, ...fallbackOrders];
    saveLocalFallbackOrders(fallbackOrders);
    return order;
  }

  const res = await apiRequest<{ order: StarOrder }>('/api/shop/orders', {
    method: 'POST',
    body: {
      itemType: 'service',
      serviceId: params.serviceId,
      serviceTargetUrl: params.serviceTargetUrl.trim(),
      quantity: qty,
      recipientMode: 'self',
      recipientUsername: params.recipientUsername,
      cardId: params.card.id,
      useBonusBalance: params.useBonusBalance,
    },
    requireToken: true,
  });
  return res.order;
}

export interface SubmitReceiptResult {
  order: StarOrder;
  forwardedToAdmin: boolean;
  adminForwardError?: string;
}

export async function submitOrderReceipt(params: {
  order: StarOrder;
  receiptHash: string;
  receiptFileName: string;
  receiptNote: string;
  previewDataUrl: string;
  buyerLabel?: string;
  buyerTelegramChatId?: string;
}): Promise<SubmitReceiptResult> {
  const buildLocalPending = (): StarOrder => {
    const now = Date.now();
    const updated: StarOrder = {
      ...params.order,
      status: 'pending_review',
      receiptHash: params.receiptHash,
      receiptFileName: params.receiptFileName,
      receiptNote: params.receiptNote,
      updatedAt: now,
    };
    const exists = fallbackOrders.some((o) => o.id === updated.id);
    fallbackOrders = exists
      ? fallbackOrders.map((o) => (o.id === updated.id ? updated : o))
      : [updated, ...fallbackOrders];
    fallbackReceipts[updated.id] = {
      orderId: updated.id,
      userId: updated.userId,
      receiptHash: params.receiptHash,
      previewDataUrl: params.previewDataUrl,
      createdAt: now,
    };
    saveLocalFallbackOrders(fallbackOrders);
    saveLocalFallbackReceipts(fallbackReceipts);
    return updated;
  };

  // Always attempt live server delivery for receipts (even if initial boot briefly flagged offline mode)
  if (isBackendOfflineMode()) {
    try {
      const tgWebApp = (window as unknown as { Telegram?: { WebApp?: { initData?: string; initDataUnsafe?: { user?: { id?: number; username?: string; first_name?: string; photo_url?: string } } } } }).Telegram?.WebApp;
      const tgUser = tgWebApp?.initDataUnsafe?.user;
      await initShopSession({
        initData: tgWebApp?.initData || '',
        telegramUsername: params.buyerLabel || (tgUser?.username ? `@${tgUser.username}` : ''),
        displayName: tgUser?.first_name || params.buyerLabel || params.order.buyerEmail,
        tgChatId: params.buyerTelegramChatId || (tgUser?.id ? String(tgUser.id) : params.order.buyerTelegramChatId),
        photoUrl: tgUser?.photo_url,
      });
    } catch {
      // Proceed to check offline state below
    }
  }

  if (isBackendOfflineMode()) {
    const updated = buildLocalPending();
    return {
      order: updated,
      forwardedToAdmin: false,
      adminForwardError: 'Сервер API недоступен — чек сохранён локально.',
    };
  }

  try {
    const res = await apiRequest<{
      order: StarOrder;
      forwardedToAdmin?: boolean;
      adminForwardError?: string;
    }>(`/api/shop/orders/${encodeURIComponent(params.order.id)}/receipt`, {
      method: 'POST',
      body: {
        receiptHash: params.receiptHash,
        receiptFileName: params.receiptFileName,
        receiptNote: params.receiptNote,
        previewDataUrl: params.previewDataUrl,
        buyerLabel: params.buyerLabel || params.order.buyerEmail,
        buyerTelegramChatId: params.buyerTelegramChatId || params.order.buyerTelegramChatId,
        orderSnapshot: params.order,
      },
      requireToken: true,
    });
    return {
      order: res.order,
      forwardedToAdmin: Boolean(res.forwardedToAdmin),
      adminForwardError: res.adminForwardError,
    };
  } catch (err) {
    if (err instanceof ApiUnavailableError) {
      const updated = buildLocalPending();
      return {
        order: updated,
        forwardedToAdmin: false,
        adminForwardError: err.message,
      };
    }
    throw err;
  }
}

export async function markOrderExpiredOrCancelled(
  orderId: string,
  status: 'expired' | 'cancelled',
): Promise<void> {
  if (isBackendOfflineMode()) {
    fallbackOrders = fallbackOrders.map((o) =>
      o.id === orderId ? { ...o, status, updatedAt: Date.now() } : o,
    );
    saveLocalFallbackOrders(fallbackOrders);
    return;
  }
  await apiRequest(`/api/shop/orders/${encodeURIComponent(orderId)}/status`, {
    method: 'POST',
    body: { status },
    requireToken: true,
  });
}

export async function createSupportTicket(params: {
  userId: string;
  telegramUsername: string;
  orderCode: string;
  subject: string;
  message: string;
}): Promise<SupportTicket> {
  if (isBackendOfflineMode()) {
    const now = Date.now();
    const ticket: SupportTicket = {
      id: `tkt_${now}`,
      userId: params.userId,
      telegramUsername: params.telegramUsername,
      orderCode: params.orderCode,
      subject: params.subject,
      message: params.message,
      status: 'open',
      adminReply: '',
      createdAt: now,
      updatedAt: now,
    };
    fallbackTickets = [ticket, ...fallbackTickets];
    return ticket;
  }
  const res = await apiRequest<{ ticket: SupportTicket }>('/api/shop/tickets', {
    method: 'POST',
    body: {
      orderCode: params.orderCode,
      subject: params.subject,
      message: params.message,
    },
    requireToken: true,
  });
  return res.ticket;
}

// ---- ADMIN DATA ACTIONS ----

export async function fetchAdminOverview(): Promise<AdminOverviewData> {
  if (isBackendOfflineMode()) {
    await tryRecoverLiveSession();
  }
  if (isBackendOfflineMode()) {
    return {
      orders: fallbackOrders,
      users: fallbackProfile ? [fallbackProfile] : [],
      blacklist: [],
      economics: DEFAULT_ADMIN_ECONOMICS,
      settings: fallbackSettings,
      cards: fallbackCards,
      broadcasts: [],
      tickets: fallbackTickets,
    };
  }
  return apiRequest<AdminOverviewData>('/api/admin/overview', { requireToken: true });
}

export async function fetchOrderReceiptPreview(orderId: string): Promise<OrderReceipt | null> {
  if (isBackendOfflineMode()) {
    const ord = fallbackOrders.find((o) => o.id === orderId);
    if (ord?.status === 'completed') return null;
    return fallbackReceipts[orderId] || null;
  }
  const res = await apiRequest<{ receipt: OrderReceipt | null }>(
    `/api/admin/receipts/${encodeURIComponent(orderId)}`,
    { requireToken: true },
  );
  return res.receipt;
}

export async function adminApproveOrder(params: {
  order: StarOrder;
  settings: ShopSettings;
  adminNote: string;
  bankVerified: boolean;
}): Promise<{ referralBonusUah: number; buyerNotified?: boolean; referrerNotified?: boolean }> {
  if (isBackendOfflineMode()) {
    fallbackOrders = fallbackOrders.map((o) =>
      o.id === params.order.id
        ? {
            ...o,
            status: 'completed',
            bankVerifiedByAdmin: params.bankVerified,
            adminNote: params.adminNote.trim().slice(0, 300),
            updatedAt: Date.now(),
          }
        : o,
    );
    if (fallbackReceipts[params.order.id]) {
      delete fallbackReceipts[params.order.id];
      saveLocalFallbackReceipts(fallbackReceipts);
    }
    saveLocalFallbackOrders(fallbackOrders);
    return { referralBonusUah: 0, buyerNotified: false, referrerNotified: false };
  }
  const res = await apiRequest<{
    order: StarOrder;
    buyerNotified?: boolean;
    referrerNotified?: boolean;
  }>(`/api/admin/orders/${encodeURIComponent(params.order.id)}/approve`, {
    method: 'POST',
    body: {
      adminNote: params.adminNote,
      bankVerified: params.bankVerified,
    },
    requireToken: true,
  });
  return {
    referralBonusUah: res.order?.referralBonusUah || 0,
    buyerNotified: res.buyerNotified,
    referrerNotified: res.referrerNotified,
  };
}

export async function adminRejectOrder(params: {
  order: StarOrder;
  reason: string;
}): Promise<{ buyerNotified?: boolean }> {
  if (isBackendOfflineMode()) {
    fallbackOrders = fallbackOrders.map((o) =>
      o.id === params.order.id
        ? {
            ...o,
            status: 'rejected',
            bankVerifiedByAdmin: false,
            adminNote: (params.reason.trim() || 'Платёж не подтверждён').slice(0, 300),
            updatedAt: Date.now(),
          }
        : o,
    );
    saveLocalFallbackOrders(fallbackOrders);
    return { buyerNotified: false };
  }
  return apiRequest(`/api/admin/orders/${encodeURIComponent(params.order.id)}/reject`, {
    method: 'POST',
    body: { reason: params.reason },
    requireToken: true,
  });
}

export async function adminResendReceiptToBot(orderId: string): Promise<{ ok: boolean }> {
  return apiRequest(`/api/admin/orders/${encodeURIComponent(orderId)}/resend-receipt-bot`, {
    method: 'POST',
    requireToken: true,
  });
}

export async function saveShopSettings(settings: ShopSettings): Promise<ShopSettings> {
  if (isBackendOfflineMode()) {
    fallbackSettings = { ...settings };
    return fallbackSettings;
  }
  const res = await apiRequest<{ settings: ShopSettings }>('/api/admin/settings', {
    method: 'PUT',
    body: settings,
    requireToken: true,
  });
  return res.settings;
}

export async function saveAdminEconomics(economics: AdminEconomics): Promise<AdminEconomics> {
  const res = await apiRequest<{ economics: AdminEconomics }>('/api/admin/economics', {
    method: 'PUT',
    body: economics,
    requireToken: true,
  });
  return res.economics;
}

export async function savePaymentCard(
  card: Omit<PaymentCard, 'id' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<void> {
  if (isBackendOfflineMode()) {
    const id = existingId || `card_${Date.now()}`;
    fallbackCards = existingId
      ? fallbackCards.map((c) => (c.id === existingId ? { ...c, ...card, id } : c))
      : [...fallbackCards, { ...card, id }];
    return;
  }
  await apiRequest('/api/admin/cards', {
    method: 'POST',
    body: { ...card, id: existingId },
    requireToken: true,
  });
}

export async function deletePaymentCard(cardId: string): Promise<void> {
  if (isBackendOfflineMode()) {
    fallbackCards = fallbackCards.filter((c) => c.id !== cardId);
    return;
  }
  await apiRequest(`/api/admin/cards/${encodeURIComponent(cardId)}`, {
    method: 'DELETE',
    requireToken: true,
  });
}

export async function addBlacklistEntry(params: {
  targetIdentifier: string;
  targetUid: string;
  reason: string;
  blockedBy: string;
}): Promise<void> {
  await apiRequest('/api/admin/blacklist', {
    method: 'POST',
    body: params,
    requireToken: true,
  });
}

export async function removeBlacklistEntry(entry: BlacklistEntry): Promise<void> {
  await apiRequest(`/api/admin/blacklist/${encodeURIComponent(entry.id)}`, {
    method: 'DELETE',
    requireToken: true,
  });
}

export async function createBroadcast(params: {
  title: string;
  body: string;
  audience: 'all' | 'active_buyers';
  createdBy: string;
}): Promise<void> {
  await apiRequest('/api/admin/broadcasts', {
    method: 'POST',
    body: params,
    requireToken: true,
  });
}

export async function deleteBroadcast(broadcastId: string): Promise<void> {
  await apiRequest(`/api/admin/broadcasts/${encodeURIComponent(broadcastId)}`, {
    method: 'DELETE',
    requireToken: true,
  });
}

export async function replySupportTicket(
  ticketId: string,
  adminReply: string,
  status: 'answered' | 'closed' = 'answered',
): Promise<void> {
  await apiRequest(`/api/admin/tickets/${encodeURIComponent(ticketId)}/reply`, {
    method: 'POST',
    body: { adminReply, status },
    requireToken: true,
  });
}

export async function initializeDefaultShopData(): Promise<void> {
  if (isBackendOfflineMode()) {
    fallbackCards = [...LOCAL_DEFAULT_CARDS];
    fallbackSettings = { ...DEFAULT_SHOP_SETTINGS };
    return;
  }
  await apiRequest('/api/admin/seed', { method: 'POST', requireToken: true });
}
