import { apiRequest } from './sessionClient';

export interface TelegramBotStatus {
  configured: boolean;
  botConnected?: boolean;
  transportMode?: 'polling' | 'webhook' | 'stopped';
  pollingActive?: boolean;
  lastPollingError?: string;
  lastPollingOkAtMs?: number;
  botUsername: string;
  botName?: string;
  adminChatId: string;
  adminUsername: string;
  miniAppUrl?: string;
  miniAppLive?: boolean;
  miniAppProbeStatus?: number;
  expectedWebhookUrl: string;
  webhookUrl: string;
  pendingUpdateCount: number;
  lastWebhookError?: string;
  cachedSubscribers: number;
}

export interface BotActivityEvent {
  id: string;
  atMs: number;
  type: 'start' | 'order' | 'receipt' | 'approve' | 'reject' | 'reminder' | 'system';
  summary: string;
}

export interface BotTrackedOrder {
  orderCode: string;
  source: 'bot' | 'web';
  buyerChatId: string;
  buyerUsername: string;
  recipientUsername: string;
  recipientMode: 'self' | 'gift';
  starsAmount: number;
  payableUah: number;
  cardBank: string;
  status: 'awaiting_payment' | 'pending_review' | 'completed' | 'rejected' | 'expired' | 'cancelled';
  createdAtMs: number;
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

export function fetchTelegramBotStatus(): Promise<TelegramBotStatus> {
  return apiRequest<TelegramBotStatus>('/api/telegram/status', { requireToken: true });
}

export function updateTelegramMiniAppUrl(url: string): Promise<{ ok: boolean; miniAppUrl: string }> {
  return apiRequest('/api/telegram/miniapp-url', {
    method: 'POST',
    body: { url },
    requireToken: true,
  });
}

export function startTelegramPolling(): Promise<{
  ok: boolean;
  transportMode: 'polling' | 'webhook' | 'stopped';
  commandsConfigured: boolean;
  menuButtonConfigured: boolean;
}> {
  return apiRequest('/api/telegram/start-polling', { method: 'POST', requireToken: true });
}

export function setupTelegramWebhook(): Promise<{
  ok: boolean;
  webhookUrl: string;
  commandsConfigured: boolean;
  menuButtonConfigured: boolean;
}> {
  return apiRequest('/api/telegram/setup-webhook', { method: 'POST', requireToken: true });
}

export function sendTelegramAdminTest(): Promise<{ ok: boolean }> {
  return apiRequest('/api/telegram/test-admin', { method: 'POST', requireToken: true });
}

export function fetchTelegramBotEvents(): Promise<{
  activity: BotActivityEvent[];
  botOrders: BotTrackedOrder[];
  transportMode: 'polling' | 'webhook' | 'stopped';
  pollingActive: boolean;
}> {
  return apiRequest('/api/telegram/bot-events', { requireToken: true });
}

export function sendTelegramReminders(payload: {
  targets: Array<{ chatId: string; name?: string }>;
  customMessage?: string;
  withBanner?: boolean;
}): Promise<{ ok: boolean; sent: number; failed: number }> {
  return apiRequest('/api/telegram/send-reminders', {
    method: 'POST',
    body: payload,
    requireToken: true,
  });
}

export function sendTelegramBroadcast(payload: {
  title: string;
  body: string;
  chatIds: string[];
  withBanner?: boolean;
}): Promise<{ ok: boolean; sent: number; failed: number; totalTargets?: number }> {
  return apiRequest('/api/telegram/broadcast', {
    method: 'POST',
    body: payload,
    requireToken: true,
  });
}

export function fetchAutoReminderConfig(): Promise<AutoReminderConfig> {
  return apiRequest<AutoReminderConfig>('/api/telegram/auto-reminders', { requireToken: true });
}

export function updateAutoReminderConfig(
  payload: Partial<
    Pick<AutoReminderConfig, 'enabled' | 'inactivityDays' | 'cooldownDays' | 'withBanner' | 'customMessage'>
  > & { runNow?: boolean },
): Promise<AutoReminderConfig> {
  return apiRequest<AutoReminderConfig>('/api/telegram/auto-reminders', {
    method: 'POST',
    body: payload,
    requireToken: true,
  });
}
