import { auth } from './firebase';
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
import type { TelegramBotStatus } from './telegramApi';

// Held strictly in JS memory (never localStorage/sessionStorage)
let telegramSessionToken = '';

export function setTelegramSessionToken(token: string): void {
  telegramSessionToken = token;
}

export function clearTelegramSessionToken(): void {
  telegramSessionToken = '';
}

export function hasTelegramSession(): boolean {
  return Boolean(telegramSessionToken);
}

async function resolveBearerToken(): Promise<string> {
  if (telegramSessionToken) return telegramSessionToken;
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) throw new Error('Откройте мини-апп через @SurvivorShop_bot или выполните вход.');
  return user.getIdToken();
}

async function apiRequest<T>(
  url: string,
  options: { method?: string; body?: unknown; authRequired?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.authRequired !== false) {
    const token = await resolveBearerToken();
    headers['Authorization'] = `Bearer ${token}`;
  }
  const res = await fetch(url, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Ошибка сервера (${res.status})`);
  }
  return data;
}

export interface ApiTimestampCompat {
  createdAtMs?: number;
  updatedAtMs?: number;
}

export function fetchPublicShopSettings(): Promise<{ settings: ShopSettings; botUsername: string }> {
  return apiRequest('/api/shop/public', { authRequired: false });
}

export async function authenticateWithTelegram(payload: {
  initData?: string;
  tgChat?: string;
  tgTs?: string;
  tgSig?: string;
  refCode?: string;
}): Promise<{ sessionToken: string; isAdmin: boolean; profile: UserProfile }> {
  const res = await apiRequest<{ sessionToken: string; isAdmin: boolean; profile: UserProfile }>(
    '/api/auth/telegram',
    { method: 'POST', body: payload, authRequired: false },
  );
  setTelegramSessionToken(res.sessionToken);
  return res;
}

export interface WorkspacePayload {
  profile: UserProfile;
  isAdmin: boolean;
  settings: ShopSettings;
  cards: PaymentCard[];
  orders: StarOrder[];
  earnings: ReferralEarning[];
  broadcasts: BroadcastMessage[];
  tickets: SupportTicket[];
}

export function fetchWorkspace(refCode?: string): Promise<WorkspacePayload> {
  const qs = refCode ? `?ref=${encodeURIComponent(refCode)}` : '';
  return apiRequest<WorkspacePayload>(`/api/workspace${qs}`);
}

export function apiUpdateProfile(displayName: string, telegramUsername: string): Promise<{ profile: UserProfile }> {
  return apiRequest('/api/profile', { method: 'PATCH', body: { displayName, telegramUsername } });
}

export function apiBindReferralCode(code: string): Promise<{ referrerLabel: string; user: UserProfile }> {
  return apiRequest('/api/referrals/bind', { method: 'POST', body: { code } });
}

export function apiCreateOrder(payload: {
  starsAmount: number;
  recipientMode: 'self' | 'gift';
  recipientUsername: string;
  cardId: string;
  useBonusBalance: boolean;
}): Promise<{ order: StarOrder }> {
  return apiRequest('/api/orders', { method: 'POST', body: payload });
}

export function apiSubmitReceipt(
  orderId: string,
  payload: {
    receiptHash: string;
    receiptFileName: string;
    receiptNote: string;
    previewDataUrl: string;
  },
): Promise<{ order: StarOrder }> {
  return apiRequest(`/api/orders/${encodeURIComponent(orderId)}/receipt`, {
    method: 'POST',
    body: payload,
  });
}

export function apiCancelOrExpireOrder(
  orderId: string,
  status: 'expired' | 'cancelled',
): Promise<{ order: StarOrder }> {
  return apiRequest(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: 'POST',
    body: { status },
  });
}

export function apiCreateSupportTicket(payload: {
  orderCode: string;
  subject: string;
  message: string;
}): Promise<{ ticket: SupportTicket }> {
  return apiRequest('/api/support/tickets', { method: 'POST', body: payload });
}

export interface AdminOverviewPayload {
  orders: StarOrder[];
  users: UserProfile[];
  blacklist: BlacklistEntry[];
  economics: AdminEconomics;
  cards: PaymentCard[];
  broadcasts: BroadcastMessage[];
  tickets: SupportTicket[];
}

export function apiFetchAdminOverview(): Promise<AdminOverviewPayload> {
  return apiRequest('/api/admin/overview');
}

export function apiFetchAdminReceipt(orderId: string): Promise<{ receipt: OrderReceipt | null }> {
  return apiRequest(`/api/admin/orders/${encodeURIComponent(orderId)}/receipt`);
}

export function apiAdminApproveOrder(
  orderId: string,
  adminNote: string,
): Promise<{ ok: boolean; referralBonusUah: number; order: StarOrder }> {
  return apiRequest(`/api/admin/orders/${encodeURIComponent(orderId)}/approve`, {
    method: 'POST',
    body: { adminNote },
  });
}

export function apiAdminRejectOrder(
  orderId: string,
  adminNote: string,
): Promise<{ ok: boolean; order: StarOrder }> {
  return apiRequest(`/api/admin/orders/${encodeURIComponent(orderId)}/reject`, {
    method: 'POST',
    body: { adminNote },
  });
}

export function apiAdminSaveSettings(
  settings: ShopSettings,
  economics: AdminEconomics,
): Promise<{ settings: ShopSettings; economics: AdminEconomics }> {
  return apiRequest('/api/admin/settings', { method: 'PUT', body: { settings, economics } });
}

export function apiAdminInitDefaults(): Promise<{ ok: boolean }> {
  return apiRequest('/api/admin/init-defaults', { method: 'POST' });
}

export function apiAdminSaveCard(
  card: { bankName: string; cardNumber: string; cardHolder: string; isActive: boolean; dailyLimitUah: number },
  existingId?: string,
): Promise<{ card: PaymentCard }> {
  if (existingId) {
    return apiRequest(`/api/admin/cards/${encodeURIComponent(existingId)}`, {
      method: 'PUT',
      body: card,
    });
  }
  return apiRequest('/api/admin/cards', { method: 'POST', body: card });
}

export function apiAdminDeleteCard(cardId: string): Promise<{ ok: boolean }> {
  return apiRequest(`/api/admin/cards/${encodeURIComponent(cardId)}`, { method: 'DELETE' });
}

export function apiAdminAddBlacklist(payload: {
  targetIdentifier: string;
  targetUid: string;
  reason: string;
}): Promise<{ entry: BlacklistEntry }> {
  return apiRequest('/api/admin/blacklist', { method: 'POST', body: payload });
}

export function apiAdminRemoveBlacklist(entryId: string): Promise<{ ok: boolean }> {
  return apiRequest(`/api/admin/blacklist/${encodeURIComponent(entryId)}`, { method: 'DELETE' });
}

export function apiAdminCreateBroadcast(payload: {
  title: string;
  body: string;
  audience: 'all' | 'active_buyers';
  alsoTelegram: boolean;
}): Promise<{ broadcast: BroadcastMessage; telegramSent: number; telegramFailed: number }> {
  return apiRequest('/api/admin/broadcasts', { method: 'POST', body: payload });
}

export function apiAdminDeleteBroadcast(id: string): Promise<{ ok: boolean }> {
  return apiRequest(`/api/admin/broadcasts/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function apiAdminReplyTicket(
  ticketId: string,
  adminReply: string,
  status: 'answered' | 'closed',
): Promise<{ ticket: SupportTicket }> {
  return apiRequest(`/api/admin/tickets/${encodeURIComponent(ticketId)}/reply`, {
    method: 'POST',
    body: { adminReply, status },
  });
}

export function apiFetchTelegramStatus(): Promise<TelegramBotStatus> {
  return apiRequest('/api/telegram/status');
}

export function apiSetupTelegramWebhook(): Promise<{
  ok: boolean;
  webhookUrl: string;
  commandsConfigured: boolean;
  menuButtonConfigured: boolean;
}> {
  return apiRequest('/api/telegram/setup-webhook', { method: 'POST' });
}

export function apiTestAdminTelegram(): Promise<{ ok: boolean }> {
  return apiRequest('/api/telegram/test-admin', { method: 'POST' });
}

export function apiSendTelegramReminders(payload: {
  targets: Array<{ uid?: string; chatId: string; name?: string }>;
  customMessage?: string;
  withBanner?: boolean;
}): Promise<{ ok: boolean; sent: number; failed: number }> {
  return apiRequest('/api/telegram/send-reminders', { method: 'POST', body: payload });
}
