import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const BOOTSTRAP_ADMIN_EMAIL = 'survivor.klan4117@gmail.com';
const BANNER_FILENAME = 'bot_welcome_banner_1797282444820.jpg';

const BOT_USERNAME = (process.env.TELEGRAM_BOT_USERNAME || 'SurvivorShop_bot').replace(/^@/, '');
const ADMIN_CHAT_ID = (process.env.TELEGRAM_ADMIN_CHAT_ID || '8436287757').trim();
const ADMIN_USERNAME = process.env.TELEGRAM_ADMIN_USERNAME || '@SurvivorKlan';

const FALLBACK_WEBHOOK_SECRET = crypto.randomBytes(24).toString('hex');

function getBotToken(): string {
  return (process.env.TELEGRAM_BOT_TOKEN || '').trim();
}

function getWebhookSecret(): string {
  if (process.env.TELEGRAM_WEBHOOK_SECRET?.trim()) {
    return process.env.TELEGRAM_WEBHOOK_SECRET.trim();
  }
  const token = getBotToken();
  if (token) {
    return crypto
      .createHmac('sha256', token)
      .update('survivor-shop-webhook-v1')
      .digest('hex')
      .slice(0, 48);
  }
  return FALLBACK_WEBHOOK_SECRET;
}

function getAppBaseUrl(req?: Request): string {
  const fromEnv = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (fromEnv && /^https?:\/\//i.test(fromEnv)) return fromEnv;
  if (req) {
    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
    const host = (req.headers['x-forwarded-host'] as string) || req.get('host');
    if (host) return `${proto}://${host}`.replace(/\/+$/, '');
  }
  return 'http://localhost:3000';
}

// Initialize Firebase Admin ONLY for ID token verification (requires zero IAM)
const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

async function requireAuth(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Требуется авторизация.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Пустой токен авторизации.' });
    return;
  }
  try {
    req.user = await adminAuth.verifyIdToken(token);
    next();
  } catch (err) {
    console.error('Firebase token verification failed:', err);
    res.status(401).json({ error: 'Недействительный токен авторизации.' });
  }
}

function requireAdmin(req: AuthRequest, res: Response, next: NextFunction): void {
  const user = req.user;
  if (!user || user.email !== BOOTSTRAP_ADMIN_EMAIL || !user.email_verified) {
    res.status(403).json({ error: 'Доступ разрешён только администратору.' });
    return;
  }
  next();
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function isValidChatId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9]{5,20}$/.test(value.trim());
}

function loadBannerBuffer(): Buffer | null {
  const candidates = [
    path.resolve(__dirname, 'src', 'assets', 'images', BANNER_FILENAME),
    path.resolve(__dirname, 'dist', 'src', 'assets', 'images', BANNER_FILENAME),
  ];
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      return fs.readFileSync(filePath);
    }
  }
  return null;
}

interface TelegramApiResult {
  ok: boolean;
  result?: unknown;
  description?: string;
}

async function callTelegramJson(
  method: string,
  payload: Record<string, unknown>,
): Promise<TelegramApiResult> {
  const token = getBotToken();
  if (!token) {
    return { ok: false, description: 'TELEGRAM_BOT_TOKEN не задан в Secrets.' };
  }
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return (await response.json()) as TelegramApiResult;
}

async function sendTelegramPhotoBuffer(params: {
  chatId: string;
  buffer: Buffer;
  filename: string;
  mimeType: string;
  caption: string;
  replyMarkup?: Record<string, unknown>;
}): Promise<TelegramApiResult> {
  const token = getBotToken();
  if (!token) {
    return { ok: false, description: 'TELEGRAM_BOT_TOKEN не задан в Secrets.' };
  }
  const form = new FormData();
  form.append('chat_id', params.chatId);
  form.append('caption', params.caption.slice(0, 1020));
  form.append('parse_mode', 'HTML');
  if (params.replyMarkup) {
    form.append('reply_markup', JSON.stringify(params.replyMarkup));
  }
  const blob = new Blob([new Uint8Array(params.buffer)], { type: params.mimeType });
  form.append('photo', blob, params.filename);

  const response = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
    method: 'POST',
    body: form,
  });
  return (await response.json()) as TelegramApiResult;
}

// Track active bot subscribers & synced users for automated inactivity reminders
interface BotSubscriber {
  chatId: string;
  username: string;
  firstName: string;
  lastInteractionMs: number;
  lastOrderMs: number;
  lastReminderMs: number;
  isBlocked: boolean;
}

const botSubscribers = new Map<string, BotSubscriber>();

interface AutoReminderState {
  enabled: boolean;
  inactivityDays: number;
  cooldownDays: number;
  withBanner: boolean;
  customMessage: string;
  lastRunAtMs: number;
  totalAutoSent: number;
  recentLogs: Array<{ sentAtMs: number; chatId: string; name: string; ok: boolean }>;
}

const autoReminderState: AutoReminderState = {
  enabled: true,
  inactivityDays: 3,
  cooldownDays: 5,
  withBanner: true,
  customMessage: '',
  lastRunAtMs: 0,
  totalAutoSent: 0,
  recentLogs: [],
};

const RE_ENGAGEMENT_TEMPLATES = [
  (name: string) =>
    `✨ <b>${escapeHtml(name)}, мы скучаем по тебе в Survivor Shop!</b>\n\nТы давно не покупал Telegram Stars. Самое время порадовать себя или отправить звёзды другу в подарок — курс <b>1 ⭐ = 0,77 грн</b>, оплата на карту Украины за пару тапов ⭐`,
  (name: string) =>
    `⭐ <b>Давно не виделись, ${escapeHtml(name)}!</b>\n\nВ Survivor Shop тебя ждут Telegram Stars без лишних комиссий. Напоминаем: за приглашённых друзей начисляем <b>2% пожизненно</b> на внутренний баланс — им можно оплачивать новые заказы 💛`,
  (name: string) =>
    `🎁 <b>Привет, ${escapeHtml(name)}! Пора обновить запас Stars</b>\n\nМы заметили, что ты давно не заглядывал в Survivor Shop. Заходи в мини-апп — быстрая оплата через Monobank / ПриватБанк и отправка через Fragment работают каждый день ✨`,
  (name: string) =>
    `💛 <b>${escapeHtml(name)}, твои звёзды ждут тебя!</b>\n\nНужны Stars для подарков, реакций или ботов в Telegram? В Survivor Shop можно взять от 50 ⭐ (38,50 грн) до 5 000 ⭐ со скидкой за объём. Открывай мини-апп в один тап 👇`,
];

function buildMiniAppUrl(
  baseUrl: string,
  params: { tgChat?: string; ref?: string; tab?: string; mode?: string; stars?: number },
): string {
  const url = new URL(baseUrl);
  if (params.tgChat) url.searchParams.set('tg_chat', params.tgChat);
  if (params.ref) url.searchParams.set('ref', params.ref);
  if (params.tab) url.searchParams.set('tab', params.tab);
  if (params.mode) url.searchParams.set('mode', params.mode);
  if (params.stars && params.stars >= 50) url.searchParams.set('stars', String(params.stars));
  return url.toString();
}

async function sendStartWelcome(params: {
  chatId: string;
  firstName: string;
  refCode?: string;
  baseUrl: string;
}): Promise<TelegramApiResult> {
  const { chatId, firstName, refCode, baseUrl } = params;
  const openUrl = buildMiniAppUrl(baseUrl, { tgChat: chatId, ref: refCode });
  const giftUrl = buildMiniAppUrl(baseUrl, { tgChat: chatId, ref: refCode, tab: 'buy', mode: 'gift' });
  const friendsUrl = buildMiniAppUrl(baseUrl, { tgChat: chatId, ref: refCode, tab: 'friends' });

  const inlineKeyboard: Array<Array<Record<string, unknown>>> = [
    [{ text: '⭐ Открыть Survivor Shop', web_app: { url: openUrl } }],
    [
      { text: '🎁 Купить в подарок', web_app: { url: giftUrl } },
      { text: '👥 Рефералка 2%', web_app: { url: friendsUrl } },
    ],
    [
      { text: '💰 Пакеты и цены', callback_data: 'show_prices' },
      { text: '🛡 Как оплатить', callback_data: 'how_it_works' },
    ],
    [
      {
        text: `💬 Поддержка ${ADMIN_USERNAME}`,
        url: `https://t.me/${ADMIN_USERNAME.replace(/^@/, '')}`,
      },
    ],
  ];

  if (chatId === ADMIN_CHAT_ID) {
    inlineKeyboard.push([
      {
        text: '🛡 Админ-панель (очередь чеков)',
        web_app: { url: buildMiniAppUrl(baseUrl, { tgChat: chatId, tab: 'admin' }) },
      },
    ]);
  }

  const caption =
    `⭐ <b>Добро пожаловать в Survivor Shop, ${escapeHtml(firstName)}!</b>\n\n` +
    `Покупайте <b>Telegram Stars</b> себе или в подарок на любой @username — за пару тапов с оплатой на карты Украины.\n\n` +
    `• <b>Курс:</b> 1 ⭐ = 0,77 грн (100 ⭐ = 77 грн)\n` +
    `• <b>Оплата:</b> Monobank, ПриватБанк и другие банки UA\n` +
    `• <b>Рефералка:</b> 2% пожизненно на внутренний баланс\n` +
    `• <b>Защита:</b> уникальный код, копейки и ручная сверка чеков\n\n` +
    (refCode ? `🎁 <i>Активирован реферальный код: <b>${escapeHtml(refCode)}</b></i>\n\n` : '') +
    `Нажмите кнопку ниже, чтобы открыть мини-апп 👇`;

  const banner = loadBannerBuffer();
  if (banner) {
    return sendTelegramPhotoBuffer({
      chatId,
      buffer: banner,
      filename: 'survivor-shop-banner.jpg',
      mimeType: 'image/jpeg',
      caption,
      replyMarkup: { inline_keyboard: inlineKeyboard },
    });
  }

  return callTelegramJson('sendMessage', {
    chat_id: chatId,
    text: caption,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: inlineKeyboard },
  });
}

async function sendPricesMenu(chatId: string, baseUrl: string): Promise<TelegramApiResult> {
  const text =
    `💰 <b>Актуальные пакеты Telegram Stars</b>\n` +
    `Базовый курс: <b>1 ⭐ = 0,77 грн</b>\n\n` +
    `• <b>50 ⭐</b> — 38,50 грн\n` +
    `• <b>100 ⭐</b> — 77,00 грн\n` +
    `• <b>250 ⭐</b> — 192,50 грн\n` +
    `• <b>500 ⭐</b> — 385,00 грн <i>(популярный)</i>\n` +
    `• <b>1 000 ⭐</b> — 770,00 грн\n` +
    `• <b>5 000 ⭐</b> — 3 850,00 грн <i>(скидка за объём в мини-аппе)</i>\n\n` +
    `Выберите пакет ниже для мгновенного оформления 👇`;

  return callTelegramJson('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [
          {
            text: '50 ⭐ · 38,50 грн',
            web_app: { url: buildMiniAppUrl(baseUrl, { tgChat: chatId, tab: 'buy', stars: 50 }) },
          },
          {
            text: '100 ⭐ · 77 грн',
            web_app: { url: buildMiniAppUrl(baseUrl, { tgChat: chatId, tab: 'buy', stars: 100 }) },
          },
        ],
        [
          {
            text: '250 ⭐ · 192,50 грн',
            web_app: { url: buildMiniAppUrl(baseUrl, { tgChat: chatId, tab: 'buy', stars: 250 }) },
          },
          {
            text: '500 ⭐ · 385 грн',
            web_app: { url: buildMiniAppUrl(baseUrl, { tgChat: chatId, tab: 'buy', stars: 500 }) },
          },
        ],
        [
          {
            text: '1 000 ⭐ · 770 грн',
            web_app: { url: buildMiniAppUrl(baseUrl, { tgChat: chatId, tab: 'buy', stars: 1000 }) },
          },
          {
            text: '5 000 ⭐ · 3 850 грн',
            web_app: { url: buildMiniAppUrl(baseUrl, { tgChat: chatId, tab: 'buy', stars: 5000 }) },
          },
        ],
      ],
    },
  });
}

async function runAutoReminderCycle(baseUrl: string): Promise<{ sent: number; failed: number }> {
  if (!autoReminderState.enabled || !getBotToken()) {
    return { sent: 0, failed: 0 };
  }
  const now = Date.now();
  const inactivityMs = autoReminderState.inactivityDays * 24 * 60 * 60 * 1000;
  const cooldownMs = autoReminderState.cooldownDays * 24 * 60 * 60 * 1000;
  autoReminderState.lastRunAtMs = now;

  const eligible: BotSubscriber[] = [];
  for (const sub of botSubscribers.values()) {
    if (sub.isBlocked || !isValidChatId(sub.chatId) || sub.chatId === ADMIN_CHAT_ID) continue;
    const referenceActivity = Math.max(sub.lastOrderMs, sub.lastInteractionMs);
    const inactiveEnough =
      autoReminderState.inactivityDays === 0 ||
      (sub.lastOrderMs === 0
        ? now - referenceActivity >= inactivityMs
        : now - sub.lastOrderMs >= inactivityMs);
    const cooledDown = sub.lastReminderMs === 0 || now - sub.lastReminderMs >= cooldownMs;
    if (inactiveEnough && cooledDown) {
      eligible.push(sub);
    }
  }

  if (eligible.length === 0) return { sent: 0, failed: 0 };

  const banner = autoReminderState.withBanner ? loadBannerBuffer() : null;
  const customText = autoReminderState.customMessage.trim().slice(0, 700);
  let sent = 0;
  let failed = 0;

  for (let i = 0; i < Math.min(eligible.length, 50); i++) {
    const sub = eligible[i];
    const name = sub.firstName || sub.username || 'друг';
    const messageText = customText
      ? escapeHtml(customText)
      : RE_ENGAGEMENT_TEMPLATES[(autoReminderState.totalAutoSent + i) % RE_ENGAGEMENT_TEMPLATES.length](
          name,
        );

    const replyMarkup = {
      inline_keyboard: [
        [
          {
            text: '⭐ Купить Telegram Stars',
            web_app: { url: buildMiniAppUrl(baseUrl, { tgChat: sub.chatId, tab: 'buy' }) },
          },
        ],
      ],
    };

    try {
      const result = banner
        ? await sendTelegramPhotoBuffer({
            chatId: sub.chatId,
            buffer: banner,
            filename: 'survivor-shop-reminder.jpg',
            mimeType: 'image/jpeg',
            caption: messageText,
            replyMarkup,
          })
        : await callTelegramJson('sendMessage', {
            chat_id: sub.chatId,
            text: messageText,
            parse_mode: 'HTML',
            reply_markup: replyMarkup,
          });

      if (result.ok) {
        sent++;
        autoReminderState.totalAutoSent++;
        sub.lastReminderMs = now;
        autoReminderState.recentLogs.unshift({
          sentAtMs: now,
          chatId: sub.chatId,
          name,
          ok: true,
        });
      } else {
        failed++;
        autoReminderState.recentLogs.unshift({
          sentAtMs: now,
          chatId: sub.chatId,
          name,
          ok: false,
        });
      }
    } catch {
      failed++;
    }
    if (autoReminderState.recentLogs.length > 25) {
      autoReminderState.recentLogs.length = 25;
    }
    await new Promise((r) => setTimeout(r, 50));
  }

  return { sent, failed };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '2mb' }));

  // Background re-engagement scheduler (runs every 15 minutes when token & toggle are active)
  const schedulerTimer = setInterval(() => {
    const url = getAppBaseUrl();
    if (url.startsWith('https://')) {
      void runAutoReminderCycle(url);
    }
  }, 15 * 60 * 1000);
  schedulerTimer.unref();

  // 1. Telegram Webhook endpoint (verified via secret header)
  app.post('/api/telegram/webhook', async (req: Request, res: Response) => {
    const expectedSecret = getWebhookSecret();
    const receivedSecret = String(req.headers['x-telegram-bot-api-secret-token'] || '');
    const a = Buffer.from(expectedSecret);
    const b = Buffer.from(receivedSecret);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ error: 'Invalid webhook secret' });
      return;
    }

    // Respond quickly to Telegram so retries never pile up
    res.status(200).json({ ok: true });

    try {
      const update = req.body as {
        message?: {
          chat?: { id?: number };
          from?: { id?: number; username?: string; first_name?: string };
          text?: string;
        };
        callback_query?: {
          id?: string;
          data?: string;
          from?: { id?: number; username?: string; first_name?: string };
          message?: { chat?: { id?: number } };
        };
      };

      const baseUrl = getAppBaseUrl(req);

      // Handle inline button callback queries
      if (update.callback_query?.id) {
        const cb = update.callback_query;
        const chatId = cb.message?.chat?.id
          ? String(cb.message.chat.id)
          : cb.from?.id
            ? String(cb.from.id)
            : '';
        await callTelegramJson('answerCallbackQuery', { callback_query_id: cb.id });
        if (!chatId || !isValidChatId(chatId)) return;

        if (cb.data === 'show_prices') {
          await sendPricesMenu(chatId, baseUrl);
        } else if (cb.data === 'how_it_works') {
          await callTelegramJson('sendMessage', {
            chat_id: chatId,
            parse_mode: 'HTML',
            text:
              `🛡 <b>Как безопасно купить Stars в Survivor Shop</b>\n\n` +
              `1️⃣ Откройте мини-апп и выберите пакет (себе или в подарок по @username).\n` +
              `2️⃣ Скопируйте карту банка Украины, точную сумму с копейками и код заказа (например <code>SRV-8K2P1</code>).\n` +
              `3️⃣ Сделайте перевод, указав код в комментарии, и загрузите скриншот квитанции.\n` +
              `4️⃣ Админ ${escapeHtml(ADMIN_USERNAME)} проверит поступление в банке и отправит Stars через Fragment.\n\n` +
              `⏱ Время на оплату заказа — 30 минут. Один чек можно использовать только один раз.`,
            reply_markup: {
              inline_keyboard: [
                [
                  {
                    text: '⭐ Перейти к покупке',
                    web_app: { url: buildMiniAppUrl(baseUrl, { tgChat: chatId, tab: 'buy' }) },
                  },
                ],
              ],
            },
          });
        }
        return;
      }

      const msg = update?.message;
      const chatId = msg?.chat?.id ? String(msg.chat.id) : '';
      if (!chatId || !isValidChatId(chatId)) return;

      const firstName = (msg?.from?.first_name || 'друг').slice(0, 60);
      const username = msg?.from?.username ? `@${msg.from.username}` : '';
      const text = (msg?.text || '').trim();

      const prev = botSubscribers.get(chatId);
      botSubscribers.set(chatId, {
        chatId,
        username,
        firstName,
        lastInteractionMs: Date.now(),
        lastOrderMs: prev?.lastOrderMs || 0,
        lastReminderMs: prev?.lastReminderMs || 0,
        isBlocked: prev?.isBlocked || false,
      });

      if (text.startsWith('/start') || text.startsWith('/menu') || text.startsWith('/buy')) {
        const arg = text.split(/\s+/)[1] || '';
        const cleanedRef = arg.replace(/^ref_/i, '').toUpperCase();
        const validRef = /^[A-Z0-9]{6,12}$/.test(cleanedRef) ? cleanedRef : undefined;
        await sendStartWelcome({ chatId, firstName, refCode: validRef, baseUrl });
      } else if (text.startsWith('/prices')) {
        await sendPricesMenu(chatId, baseUrl);
      } else if (text.startsWith('/ref')) {
        await callTelegramJson('sendMessage', {
          chat_id: chatId,
          parse_mode: 'HTML',
          text:
            `👥 <b>Реферальная программа Survivor Shop — 2% пожизненно</b>\n\n` +
            `Приглашайте друзей в мини-апп и получайте <b>2%</b> с каждой их подтверждённой покупки Stars на внутренний баланс.\n` +
            `Бонусами можно оплачивать собственные заказы!\n\n` +
            `Откройте вкладку «Друзья», чтобы скопировать свою персональную ссылку 👇`,
          reply_markup: {
            inline_keyboard: [
              [
                {
                  text: '👥 Открыть реферальный кабинет',
                  web_app: { url: buildMiniAppUrl(baseUrl, { tgChat: chatId, tab: 'friends' }) },
                },
              ],
            ],
          },
        });
      } else if (text.startsWith('/help')) {
        await callTelegramJson('sendMessage', {
          chat_id: chatId,
          parse_mode: 'HTML',
          text:
            `💬 <b>Помощь по Survivor Shop</b>\n\n` +
            `• /start — главный экран и баннер магазина\n` +
            `• /prices — таблица пакетов и быстрый выбор\n` +
            `• /ref — реферальная программа 2%\n\n` +
            `Связь с администратором: ${escapeHtml(ADMIN_USERNAME)}`,
        });
      }
    } catch (err) {
      console.error('Telegram webhook processing error:', err);
    }
  });

  // 2. Admin: Check bot & webhook status
  app.get('/api/telegram/status', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    const tokenConfigured = Boolean(getBotToken());
    const baseUrl = getAppBaseUrl(req);
    const expectedWebhookUrl = `${baseUrl}/api/telegram/webhook`;

    if (!tokenConfigured) {
      res.json({
        configured: false,
        botUsername: `@${BOT_USERNAME}`,
        adminChatId: ADMIN_CHAT_ID,
        adminUsername: ADMIN_USERNAME,
        expectedWebhookUrl,
        webhookUrl: '',
        pendingUpdateCount: 0,
        cachedSubscribers: botSubscribers.size,
      });
      return;
    }

    try {
      const [meRes, whRes] = await Promise.all([
        callTelegramJson('getMe', {}),
        callTelegramJson('getWebhookInfo', {}),
      ]);
      const me = (meRes.result || {}) as { username?: string; first_name?: string };
      const wh = (whRes.result || {}) as {
        url?: string;
        pending_update_count?: number;
        last_error_message?: string;
      };

      res.json({
        configured: true,
        botConnected: Boolean(meRes.ok),
        botUsername: me.username ? `@${me.username}` : `@${BOT_USERNAME}`,
        botName: me.first_name || 'Survivor Shop',
        adminChatId: ADMIN_CHAT_ID,
        adminUsername: ADMIN_USERNAME,
        expectedWebhookUrl,
        webhookUrl: wh.url || '',
        pendingUpdateCount: wh.pending_update_count || 0,
        lastWebhookError: wh.last_error_message || '',
        cachedSubscribers: botSubscribers.size,
      });
    } catch (err) {
      console.error('Failed fetching Telegram status:', err);
      res.status(502).json({ error: 'Не удалось связаться с Telegram Bot API.' });
    }
  });

  // 3. Admin: Configure Webhook, Bot Commands & Menu WebApp Button
  app.post('/api/telegram/setup-webhook', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    if (!getBotToken()) {
      res.status(400).json({
        error: 'Добавьте TELEGRAM_BOT_TOKEN в AI Studio (Settings → Secrets), затем повторите подключение.',
      });
      return;
    }

    const baseUrl = getAppBaseUrl(req);
    if (!baseUrl.startsWith('https://')) {
      res.status(400).json({
        error: `Telegram Webhook требует HTTPS URL. Текущий адрес: ${baseUrl}`,
      });
      return;
    }

    const webhookUrl = `${baseUrl}/api/telegram/webhook`;
    try {
      const [whRes, cmdRes, menuRes] = await Promise.all([
        callTelegramJson('setWebhook', {
          url: webhookUrl,
          secret_token: getWebhookSecret(),
          allowed_updates: ['message', 'callback_query'],
        }),
        callTelegramJson('setMyCommands', {
          commands: [
            { command: 'start', description: 'Открыть Survivor Shop и баннер' },
            { command: 'prices', description: 'Пакеты Telegram Stars и цены' },
            { command: 'ref', description: 'Реферальная программа 2%' },
            { command: 'help', description: 'Как работает покупка и поддержка' },
          ],
        }),
        callTelegramJson('setChatMenuButton', {
          menu_button: {
            type: 'web_app',
            text: '⭐ Магазин Stars',
            web_app: { url: baseUrl },
          },
        }),
      ]);

      if (!whRes.ok) {
        res.status(502).json({ error: whRes.description || 'Ошибка установки webhook.' });
        return;
      }

      res.json({
        ok: true,
        webhookUrl,
        commandsConfigured: Boolean(cmdRes.ok),
        menuButtonConfigured: Boolean(menuRes.ok),
      });
    } catch (err) {
      console.error('setup-webhook failed:', err);
      res.status(500).json({ error: 'Не удалось настроить webhook Telegram.' });
    }
  });

  // 4. Admin: Send test welcome banner directly to Admin Telegram ID
  app.post('/api/telegram/test-admin', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    if (!getBotToken()) {
      res.status(400).json({
        error: 'TELEGRAM_BOT_TOKEN не настроен в Secrets. Добавьте токен бота в Settings → Secrets.',
      });
      return;
    }
    try {
      const result = await sendStartWelcome({
        chatId: ADMIN_CHAT_ID,
        firstName: 'Админ Survivor Shop',
        baseUrl: getAppBaseUrl(req),
      });
      if (!result.ok) {
        res.status(502).json({
          error:
            result.description ||
            'Не удалось отправить сообщение. Убедитесь, что вы нажали /start в @SurvivorShop_bot.',
        });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('test-admin failed:', err);
      res.status(500).json({ error: 'Ошибка отправки тестового сообщения.' });
    }
  });

  // 5. Admin: Sync Firestore linked users into server scheduler cache
  app.post(
    '/api/telegram/sync-subscribers',
    requireAuth,
    requireAdmin,
    (req: AuthRequest, res: Response) => {
      const body = req.body as {
        subscribers?: Array<{
          chatId: string;
          username?: string;
          firstName?: string;
          lastOrderMs?: number;
          lastReminderMs?: number;
          isBlocked?: boolean;
        }>;
      };
      let synced = 0;
      if (Array.isArray(body.subscribers)) {
        for (const item of body.subscribers.slice(0, 300)) {
          if (!isValidChatId(item.chatId)) continue;
          const chatId = item.chatId.trim();
          const prev = botSubscribers.get(chatId);
          botSubscribers.set(chatId, {
            chatId,
            username: (item.username || prev?.username || '').slice(0, 40),
            firstName: (item.firstName || prev?.firstName || 'друг').slice(0, 60),
            lastInteractionMs: prev?.lastInteractionMs || Date.now(),
            lastOrderMs: Math.max(prev?.lastOrderMs || 0, Number(item.lastOrderMs || 0)),
            lastReminderMs: Math.max(prev?.lastReminderMs || 0, Number(item.lastReminderMs || 0)),
            isBlocked: Boolean(item.isBlocked),
          });
          synced++;
        }
      }
      res.json({ ok: true, synced, totalTracked: botSubscribers.size });
    },
  );

  // 6. Admin: Auto-Reminder Scheduler Config & Trigger
  app.get('/api/telegram/auto-reminders', requireAuth, requireAdmin, (_req: AuthRequest, res: Response) => {
    res.json({
      ...autoReminderState,
      trackedSubscribers: botSubscribers.size,
      templatesPreview: RE_ENGAGEMENT_TEMPLATES.map((fn) => fn('Алексей').replace(/<[^>]+>/g, '')),
    });
  });

  app.post(
    '/api/telegram/auto-reminders',
    requireAuth,
    requireAdmin,
    async (req: AuthRequest, res: Response) => {
      const body = req.body as Partial<AutoReminderState> & { runNow?: boolean };
      if (typeof body.enabled === 'boolean') autoReminderState.enabled = body.enabled;
      if (typeof body.inactivityDays === 'number') {
        autoReminderState.inactivityDays = Math.max(0, Math.min(90, Math.round(body.inactivityDays)));
      }
      if (typeof body.cooldownDays === 'number') {
        autoReminderState.cooldownDays = Math.max(1, Math.min(60, Math.round(body.cooldownDays)));
      }
      if (typeof body.withBanner === 'boolean') autoReminderState.withBanner = body.withBanner;
      if (typeof body.customMessage === 'string') {
        autoReminderState.customMessage = body.customMessage.trim().slice(0, 700);
      }

      let runResult: { sent: number; failed: number } | null = null;
      if (body.runNow) {
        runResult = await runAutoReminderCycle(getAppBaseUrl(req));
      }

      res.json({
        ...autoReminderState,
        trackedSubscribers: botSubscribers.size,
        runResult,
      });
    },
  );

  // 7. Authenticated Buyer: Send uploaded receipt screenshot & order card to Admin Telegram
  app.post('/api/telegram/notify-receipt', requireAuth, async (req: AuthRequest, res: Response) => {
    if (!getBotToken()) {
      res.json({ ok: false, skipped: true, reason: 'Bot token not configured' });
      return;
    }

    const body = req.body as {
      orderCode?: string;
      recipientUsername?: string;
      recipientMode?: 'self' | 'gift';
      starsAmount?: number;
      payableUah?: number;
      bonusUsedUah?: number;
      cardBank?: string;
      receiptHash?: string;
      receiptNote?: string;
      previewDataUrl?: string;
      buyerTelegramUsername?: string;
      buyerTelegramChatId?: string;
    };

    const orderCode = String(body.orderCode || '').slice(0, 20);
    const recipient = String(body.recipientUsername || '').slice(0, 40);
    const starsAmount = Number(body.starsAmount || 0);
    const payableUah = Number(body.payableUah || 0);
    const bonusUsedUah = Number(body.bonusUsedUah || 0);
    const cardBank = String(body.cardBank || 'Карта UA').slice(0, 48);
    const receiptHash = String(body.receiptHash || '').slice(0, 64);
    const receiptNote = String(body.receiptNote || '').slice(0, 240);
    const buyerTgUser = String(body.buyerTelegramUsername || '').slice(0, 40);
    const buyerChatId = String(body.buyerTelegramChatId || '').trim();

    if (!orderCode || !recipient || starsAmount < 50) {
      res.status(400).json({ error: 'Некорректные данные заказа для уведомления.' });
      return;
    }

    const baseUrl = getAppBaseUrl(req);
    const adminPanelUrl = buildMiniAppUrl(baseUrl, { tab: 'admin' });
    const modeLabel = body.recipientMode === 'gift' ? 'В подарок 🎁' : 'Себе';

    const caption =
      `🧾 <b>Новая квитанция на проверку</b>\n\n` +
      `• <b>Код заказа:</b> <code>${escapeHtml(orderCode)}</code>\n` +
      `• <b>Пакет:</b> ${starsAmount.toLocaleString('ru-RU')} ⭐ (${modeLabel})\n` +
      `• <b>Получатель:</b> ${escapeHtml(recipient)}\n` +
      `• <b>Точная сумма:</b> <b>${payableUah.toFixed(2)} грн</b>` +
      (bonusUsedUah > 0 ? ` (+ ${bonusUsedUah.toFixed(2)} грн бонусами)` : '') +
      `\n• <b>Банк:</b> ${escapeHtml(cardBank)}\n` +
      `• <b>Покупатель:</b> ${escapeHtml(buyerTgUser || req.user?.email || 'Пользователь')}\n` +
      (receiptHash ? `• <b>SHA-256:</b> <code>${escapeHtml(receiptHash.slice(0, 16))}…</code>\n` : '') +
      (receiptNote ? `• <b>Комментарий:</b> ${escapeHtml(receiptNote)}\n` : '') +
      `\n⚠️ Сверьте поступление в банковском приложении и подтвердите выдачу в админ-панели.`;

    const replyMarkup = {
      inline_keyboard: [[{ text: '🛡 Открыть очередь чеков', web_app: { url: adminPanelUrl } }]],
    };

    try {
      let adminResult: TelegramApiResult;
      const preview = typeof body.previewDataUrl === 'string' ? body.previewDataUrl : '';
      const dataUriMatch = preview.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);

      if (dataUriMatch) {
        const mimeType = `image/${dataUriMatch[1]}`;
        const buffer = Buffer.from(dataUriMatch[2], 'base64');
        adminResult = await sendTelegramPhotoBuffer({
          chatId: ADMIN_CHAT_ID,
          buffer,
          filename: `receipt-${orderCode}.${dataUriMatch[1] === 'jpeg' ? 'jpg' : dataUriMatch[1]}`,
          mimeType,
          caption,
          replyMarkup,
        });
      } else {
        adminResult = await callTelegramJson('sendMessage', {
          chat_id: ADMIN_CHAT_ID,
          text: caption,
          parse_mode: 'HTML',
          reply_markup: replyMarkup,
        });
      }

      if (isValidChatId(buyerChatId)) {
        const prev = botSubscribers.get(buyerChatId);
        botSubscribers.set(buyerChatId, {
          chatId: buyerChatId,
          username: buyerTgUser || prev?.username || '',
          firstName: prev?.firstName || 'Клиент',
          lastInteractionMs: Date.now(),
          lastOrderMs: Date.now(),
          lastReminderMs: prev?.lastReminderMs || 0,
          isBlocked: false,
        });

        await callTelegramJson('sendMessage', {
          chat_id: buyerChatId,
          parse_mode: 'HTML',
          text:
            `🧾 <b>Чек по заказу ${escapeHtml(orderCode)} принят!</b>\n\n` +
            `Администратор проверит перевод <b>${payableUah.toFixed(2)} грн</b> и отправит <b>${starsAmount.toLocaleString('ru-RU')} ⭐</b> на ${escapeHtml(recipient)}.\n` +
            `Мы сразу пришлём уведомление сюда после выдачи.`,
        });
      }

      res.json({ ok: Boolean(adminResult.ok), adminDescription: adminResult.description || '' });
    } catch (err) {
      console.error('notify-receipt failed:', err);
      res.status(500).json({ error: 'Ошибка отправки квитанции в Telegram.' });
    }
  });

  // 8. Admin: Notify buyer (and referrer if 2% bonus earned) when order is approved/rejected
  app.post(
    '/api/telegram/notify-order-status',
    requireAuth,
    requireAdmin,
    async (req: AuthRequest, res: Response) => {
      if (!getBotToken()) {
        res.json({ ok: false, skipped: true });
        return;
      }

      const body = req.body as {
        status?: 'completed' | 'rejected';
        orderCode?: string;
        starsAmount?: number;
        recipientUsername?: string;
        adminNote?: string;
        buyerTelegramChatId?: string;
        referrerTelegramChatId?: string;
        referralBonusUah?: number;
      };

      const orderCode = String(body.orderCode || '').slice(0, 20);
      const recipient = String(body.recipientUsername || '').slice(0, 40);
      const starsAmount = Number(body.starsAmount || 0);
      const adminNote = String(body.adminNote || '').slice(0, 300);
      const baseUrl = getAppBaseUrl(req);

      let buyerNotified = false;
      let referrerNotified = false;

      try {
        if (isValidChatId(body.buyerTelegramChatId)) {
          const isApproved = body.status === 'completed';
          if (isApproved) {
            const sub = botSubscribers.get(body.buyerTelegramChatId);
            if (sub) sub.lastOrderMs = Date.now();
          }

          const text = isApproved
            ? `✅ <b>Заказ ${escapeHtml(orderCode)} выполнен!</b>\n\n` +
              `<b>${starsAmount.toLocaleString('ru-RU')} ⭐</b> отправлены на ${escapeHtml(recipient)}.\n` +
              `Спасибо за покупку в Survivor Shop! Будем рады видеть тебя снова ⭐`
            : `❌ <b>Заказ ${escapeHtml(orderCode)} отклонён</b>\n\n` +
              `Причина: ${escapeHtml(adminNote || 'платёж не найден в выписке банка')}.\n` +
              `Если это ошибка — напишите в поддержку ${escapeHtml(ADMIN_USERNAME)}.`;

          const sendRes = await callTelegramJson('sendMessage', {
            chat_id: body.buyerTelegramChatId,
            parse_mode: 'HTML',
            text,
            reply_markup: {
              inline_keyboard: [[{ text: '⭐ Открыть Survivor Shop', web_app: { url: baseUrl } }]],
            },
          });
          buyerNotified = Boolean(sendRes.ok);
        }

        if (
          body.status === 'completed' &&
          isValidChatId(body.referrerTelegramChatId) &&
          Number(body.referralBonusUah || 0) > 0
        ) {
          const bonus = Number(body.referralBonusUah).toFixed(2);
          const refRes = await callTelegramJson('sendMessage', {
            chat_id: body.referrerTelegramChatId,
            parse_mode: 'HTML',
            text:
              `💎 <b>Начислен реферальный бонус +${bonus} грн!</b>\n\n` +
              `Ваш приглашённый друг завершил покупку (${starsAmount.toLocaleString('ru-RU')} ⭐). ` +
              `Бонусы уже на внутреннем балансе — их можно списать при следующем заказе в Survivor Shop.`,
            reply_markup: {
              inline_keyboard: [
                [
                  {
                    text: '👥 Открыть реферальный баланс',
                    web_app: { url: buildMiniAppUrl(baseUrl, { tab: 'friends' }) },
                  },
                ],
              ],
            },
          });
          referrerNotified = Boolean(refRes.ok);
        }

        res.json({ ok: true, buyerNotified, referrerNotified });
      } catch (err) {
        console.error('notify-order-status failed:', err);
        res.status(500).json({ error: 'Не удалось отправить уведомление о статусе.' });
      }
    },
  );

  // 9. Admin: Send "We miss you" re-engagement reminders manually
  app.post(
    '/api/telegram/send-reminders',
    requireAuth,
    requireAdmin,
    async (req: AuthRequest, res: Response) => {
      if (!getBotToken()) {
        res.status(400).json({
          error: 'TELEGRAM_BOT_TOKEN не настроен в Settings → Secrets.',
        });
        return;
      }

      const body = req.body as {
        targets?: Array<{ chatId: string; name?: string }>;
        customMessage?: string;
        withBanner?: boolean;
      };

      const targetsMap = new Map<string, string>();
      if (Array.isArray(body.targets)) {
        for (const t of body.targets.slice(0, 200)) {
          if (isValidChatId(t.chatId)) {
            targetsMap.set(t.chatId.trim(), (t.name || 'друг').slice(0, 50));
          }
        }
      }

      if (targetsMap.size === 0) {
        res.status(400).json({
          error:
            'Нет получателей с привязанным Telegram Chat ID. Пользователи привязываются автоматически при запуске мини-аппа через @SurvivorShop_bot.',
        });
        return;
      }

      const baseUrl = getAppBaseUrl(req);
      const customText = (body.customMessage || '').trim().slice(0, 700);
      const banner = body.withBanner !== false ? loadBannerBuffer() : null;

      let sent = 0;
      let failed = 0;
      let idx = 0;

      for (const [chatId, name] of targetsMap.entries()) {
        const messageText = customText
          ? escapeHtml(customText)
          : RE_ENGAGEMENT_TEMPLATES[idx % RE_ENGAGEMENT_TEMPLATES.length](name);
        idx++;

        const replyMarkup = {
          inline_keyboard: [
            [
              {
                text: '⭐ Купить Telegram Stars',
                web_app: { url: buildMiniAppUrl(baseUrl, { tgChat: chatId, tab: 'buy' }) },
              },
            ],
          ],
        };

        try {
          const result = banner
            ? await sendTelegramPhotoBuffer({
                chatId,
                buffer: banner,
                filename: 'survivor-shop-reminder.jpg',
                mimeType: 'image/jpeg',
                caption: messageText,
                replyMarkup,
              })
            : await callTelegramJson('sendMessage', {
                chat_id: chatId,
                text: messageText,
                parse_mode: 'HTML',
                reply_markup: replyMarkup,
              });

          if (result.ok) {
            sent++;
            const sub = botSubscribers.get(chatId);
            if (sub) sub.lastReminderMs = Date.now();
          } else {
            failed++;
          }
        } catch {
          failed++;
        }
        await new Promise((r) => setTimeout(r, 45));
      }

      res.json({ ok: true, sent, failed });
    },
  );

  // 10. Admin: Real Telegram Broadcast to linked users + cached bot subscribers
  app.post(
    '/api/telegram/broadcast',
    requireAuth,
    requireAdmin,
    async (req: AuthRequest, res: Response) => {
      if (!getBotToken()) {
        res.json({ ok: false, skipped: true, sent: 0, failed: 0 });
        return;
      }

      const body = req.body as {
        title?: string;
        body?: string;
        chatIds?: string[];
        withBanner?: boolean;
      };
      const title = String(body.title || '').trim().slice(0, 100);
      const textBody = String(body.body || '').trim().slice(0, 600);
      if (!title || !textBody) {
        res.status(400).json({ error: 'Укажите заголовок и текст рассылки.' });
        return;
      }

      const uniqueChats = new Set<string>();
      if (Array.isArray(body.chatIds)) {
        for (const id of body.chatIds) {
          if (isValidChatId(id)) uniqueChats.add(id.trim());
        }
      }
      for (const [subId, sub] of botSubscribers.entries()) {
        if (!sub.isBlocked && isValidChatId(subId)) uniqueChats.add(subId);
      }

      const baseUrl = getAppBaseUrl(req);
      const banner = body.withBanner ? loadBannerBuffer() : null;
      const caption = `📣 <b>${escapeHtml(title)}</b>\n\n${escapeHtml(textBody)}`;

      let sent = 0;
      let failed = 0;
      for (const chatId of uniqueChats) {
        const replyMarkup = {
          inline_keyboard: [
            [
              {
                text: '⭐ Открыть Survivor Shop',
                web_app: { url: buildMiniAppUrl(baseUrl, { tgChat: chatId }) },
              },
            ],
          ],
        };
        try {
          const result = banner
            ? await sendTelegramPhotoBuffer({
                chatId,
                buffer: banner,
                filename: 'survivor-broadcast.jpg',
                mimeType: 'image/jpeg',
                caption,
                replyMarkup,
              })
            : await callTelegramJson('sendMessage', {
                chat_id: chatId,
                text: caption,
                parse_mode: 'HTML',
                reply_markup: replyMarkup,
              });
          if (result.ok) sent++;
          else failed++;
        } catch {
          failed++;
        }
        await new Promise((r) => setTimeout(r, 45));
      }

      res.json({ ok: true, sent, failed, totalTargets: uniqueChats.size });
    },
  );

  // Mount Vite in dev or static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Survivor Shop server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
