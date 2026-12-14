import { auth } from './firebase';

async function authPost<T>(url: string, body?: Record<string, unknown>): Promise<T> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) throw new Error('Требуется вход в аккаунт.');
  const token = await user.getIdToken();
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body || {}),
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Ошибка сервера (${res.status})`);
  }
  return data;
}

async function authGet<T>(url: string): Promise<T> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) throw new Error('Требуется вход в аккаунт.');
  const token = await user.getIdToken();
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Ошибка сервера (${res.status})`);
  }
  return data;
}

export interface TelegramBotStatus {
  configured: boolean;
  botConnected?: boolean;
  botUsername: string;
  botName?: string;
  adminChatId: string;
  adminUsername: string;
  expectedWebhookUrl: string;
  webhookUrl: string;
  pendingUpdateCount: number;
  lastWebhookError?: string;
  cachedSubscribers: number;
}

export function fetchTelegramBotStatus(): Promise<TelegramBotStatus> {
  return authGet<TelegramBotStatus>('/api/telegram/status');
}

export function setupTelegramWebhook(): Promise<{
  ok: boolean;
  webhookUrl: string;
  commandsConfigured: boolean;
  menuButtonConfigured: boolean;
}> {
  return authPost('/api/telegram/setup-webhook');
}

export function sendTelegramAdminTest(): Promise<{ ok: boolean }> {
  return authPost('/api/telegram/test-admin');
}

export async function notifyTelegramReceipt(payload: {
  orderCode: string;
  recipientUsername: string;
  recipientMode: 'self' | 'gift';
  starsAmount: number;
  payableUah: number;
  bonusUsedUah: number;
  cardBank: string;
  receiptHash?: string;
  receiptNote?: string;
  previewDataUrl?: string;
  buyerTelegramUsername?: string;
  buyerTelegramChatId?: string;
}): Promise<void> {
  try {
    await authPost('/api/telegram/notify-receipt', payload);
  } catch (err) {
    // Non-blocking: order & receipt are already saved in Firestore
    console.warn('Telegram receipt notification skipped/failed:', err);
  }
}

export async function notifyTelegramOrderStatus(payload: {
  status: 'completed' | 'rejected';
  orderCode: string;
  starsAmount: number;
  recipientUsername: string;
  adminNote?: string;
  buyerTelegramChatId?: string;
  referrerTelegramChatId?: string;
  referralBonusUah?: number;
}): Promise<{ ok: boolean; buyerNotified?: boolean; referrerNotified?: boolean }> {
  try {
    return await authPost('/api/telegram/notify-order-status', payload);
  } catch (err) {
    console.warn('Telegram status notification skipped/failed:', err);
    return { ok: false };
  }
}

export function sendTelegramReminders(payload: {
  targets: Array<{ chatId: string; name?: string }>;
  customMessage?: string;
  withBanner?: boolean;
}): Promise<{ ok: boolean; sent: number; failed: number }> {
  return authPost('/api/telegram/send-reminders', payload);
}

export function sendTelegramBroadcast(payload: {
  title: string;
  body: string;
  chatIds: string[];
  withBanner?: boolean;
}): Promise<{ ok: boolean; sent: number; failed: number; totalTargets?: number }> {
  return authPost('/api/telegram/broadcast', payload);
}

export interface AutoReminderConfig {
  enabled: boolean;
  inactivityDays: number;
  cooldownDays: number;
  withBanner: boolean;
  customMessage: string;
  lastRunAtMs: number;
  totalAutoSent: number;
  trackedSubscribers: number;
  templatesPreview?: string[];
  recentLogs: Array<{ sentAtMs: number; chatId: string; name: string; ok: boolean }>;
  runResult?: { sent: number; failed: number } | null;
}

export function fetchAutoReminderConfig(): Promise<AutoReminderConfig> {
  return authGet<AutoReminderConfig>('/api/telegram/auto-reminders');
}

export function updateAutoReminderConfig(
  payload: Partial<
    Pick<AutoReminderConfig, 'enabled' | 'inactivityDays' | 'cooldownDays' | 'withBanner' | 'customMessage'>
  > & { runNow?: boolean },
): Promise<AutoReminderConfig> {
  return authPost<AutoReminderConfig>('/api/telegram/auto-reminders', payload);
}

export function syncTelegramSubscribers(
  subscribers: Array<{
    chatId: string;
    username?: string;
    firstName?: string;
    lastOrderMs?: number;
    lastReminderMs?: number;
    isBlocked?: boolean;
  }>,
): Promise<{ ok: boolean; synced: number; totalTracked: number }> {
  return authPost('/api/telegram/sync-subscribers', { subscribers });
}
