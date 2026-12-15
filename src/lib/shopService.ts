import type {
  AdminEconomics,
  BlacklistEntry,
  BroadcastMessage,
  OrderReceipt,
  PaymentCard,
  ReferralEarning,
  ShopSettings,
  StarOrder,
  SupportTicket,
  UserProfile,
} from '../types/shop';
import { apiRequest, clearSessionAuth, setSessionAuth } from './sessionClient';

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

export async function initShopSession(params: {
  initData?: string;
  telegramUsername?: string;
  displayName?: string;
  tgChatId?: string;
  photoUrl?: string;
  refCode?: string;
  existingUid?: string;
}): Promise<SessionInitResult> {
  const res = await apiRequest<SessionInitResult>('/api/auth/session', {
    method: 'POST',
    body: params,
  });
  setSessionAuth(res.token, res.role, res.profile.uid);
  return res;
}

export function fetchAdminPasscodeStatus(): Promise<{ configuredViaEnv: boolean; claimed: boolean }> {
  return apiRequest('/api/auth/admin-status');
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
  const res = await apiRequest<{ settings: ShopSettings }>('/api/shop/public');
  return res.settings;
}

export function fetchWorkspaceSnapshot(): Promise<WorkspaceSnapshot> {
  return apiRequest<WorkspaceSnapshot>('/api/shop/workspace', { requireToken: true });
}

export async function updateUserProfileInfo(
  _uid: string,
  displayName: string,
  telegramUsername: string,
  telegramChatId?: string,
): Promise<UserProfile> {
  const res = await apiRequest<{ profile: UserProfile }>('/api/shop/profile', {
    method: 'PATCH',
    body: { displayName, telegramUsername, telegramChatId },
    requireToken: true,
  });
  return res.profile;
}

export function bindReferralCodeOnce(
  _uid: string,
  code: string,
): Promise<{ referrerLabel: string }> {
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
  const res = await apiRequest<{ order: StarOrder }>('/api/shop/orders', {
    method: 'POST',
    body: {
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

export async function submitOrderReceipt(params: {
  order: StarOrder;
  receiptHash: string;
  receiptFileName: string;
  receiptNote: string;
  previewDataUrl: string;
}): Promise<StarOrder> {
  const res = await apiRequest<{ order: StarOrder }>(
    `/api/shop/orders/${encodeURIComponent(params.order.id)}/receipt`,
    {
      method: 'POST',
      body: {
        receiptHash: params.receiptHash,
        receiptFileName: params.receiptFileName,
        receiptNote: params.receiptNote,
        previewDataUrl: params.previewDataUrl,
      },
      requireToken: true,
    },
  );
  return res.order;
}

export async function markOrderExpiredOrCancelled(
  orderId: string,
  status: 'expired' | 'cancelled',
): Promise<void> {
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

export function fetchAdminOverview(): Promise<AdminOverviewData> {
  return apiRequest<AdminOverviewData>('/api/admin/overview', { requireToken: true });
}

export async function fetchOrderReceiptPreview(orderId: string): Promise<OrderReceipt | null> {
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
  return apiRequest(`/api/admin/orders/${encodeURIComponent(params.order.id)}/reject`, {
    method: 'POST',
    body: { reason: params.reason },
    requireToken: true,
  });
}

export async function saveShopSettings(settings: ShopSettings): Promise<ShopSettings> {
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
  await apiRequest('/api/admin/cards', {
    method: 'POST',
    body: { ...card, id: existingId },
    requireToken: true,
  });
}

export async function deletePaymentCard(cardId: string): Promise<void> {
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
  await apiRequest('/api/admin/seed', { method: 'POST', requireToken: true });
}
