import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { NFT_CATALOG_BY_ID } from './src/lib/nftCatalog.js';
import { SERVICES_CATALOG_BY_ID } from './src/lib/servicesCatalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IS_VERCEL = Boolean(process.env.VERCEL);
const PORT = Number(process.env.PORT) || 3000;
const BANNER_FILENAME = 'bot_welcome_banner_1797282444820.jpg';
const DATA_DIR = IS_VERCEL ? '/tmp/survivor-shop-data' : path.resolve(__dirname, 'data');
const DB_FILE = path.resolve(DATA_DIR, 'shop-db.json');

const BOT_USERNAME = (process.env.TELEGRAM_BOT_USERNAME || 'SurvivorShop_bot').replace(/^@/, '');
const ADMIN_CHAT_ID = (process.env.TELEGRAM_ADMIN_CHAT_ID || '8436287757').trim();
const ENV_RECEIPTS_CHAT_ID = (process.env.TELEGRAM_RECEIPTS_CHAT_ID || '').trim();
const ADMIN_USERNAME = process.env.TELEGRAM_ADMIN_USERNAME || '@SurvivorKlan';

// Deterministic signing key across serverless containers when SESSION_SECRET or TELEGRAM_BOT_TOKEN is configured
const SESSION_SECRET = (() => {
  const explicit = (process.env.SESSION_SECRET || '').trim();
  if (explicit) return explicit;
  const botTok = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (botTok) {
    return crypto.createHmac('sha256', botTok).update('survivor-shop-session-v1').digest('hex');
  }
  if (IS_VERCEL) {
    const projectSeed = process.env.VERCEL_PROJECT_ID || process.env.VERCEL_URL || 'survivor-shop-vercel';
    return crypto.createHmac('sha256', projectSeed).update('survivor-shop-session-v1').digest('hex');
  }
  return crypto.randomBytes(32).toString('hex');
})();
const FALLBACK_WEBHOOK_SECRET = crypto.randomBytes(24).toString('hex');

const DEFAULT_STAR_PACKAGES = [50, 100, 250, 500, 1000, 5000] as const;

function getBotToken(): string {
  return (process.env.TELEGRAM_BOT_TOKEN || '').trim();
}

function getEnvAdminPasscode(): string {
  return (process.env.ADMIN_PASSCODE || '').trim();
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

interface MiniAppProbeState {
  url: string;
  live: boolean;
  status: number;
  checkedAtMs: number;
}

let cachedMiniAppProbe: MiniAppProbeState | null = null;

function normalizeMiniAppUrl(raw?: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .replace(/\/+$/, '');
  if (!cleaned || /^MY_/i.test(cleaned) || /\s/.test(cleaned)) return '';
  if (/^https:\/\//i.test(cleaned)) return cleaned;
  if (/^http:\/\//i.test(cleaned)) {
    return /localhost|127\.0\.0\.1/i.test(cleaned) ? '' : cleaned.replace(/^http:\/\//i, 'https://');
  }
  if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\/.*)?$/.test(cleaned)) {
    return `https://${cleaned}`;
  }
  return '';
}

function isTelegramDirectAppLink(url: string): boolean {
  return /^https:\/\/t\.me\//i.test(url);
}

function getExplicitMiniAppUrl(): string {
  return normalizeMiniAppUrl(db.publicMiniAppUrl) || normalizeMiniAppUrl(process.env.PUBLIC_MINIAPP_URL);
}

function getCandidateMiniAppUrl(req?: Request): string {
  const explicit = getExplicitMiniAppUrl();
  if (explicit) return explicit;
  const base = getAppBaseUrl(req);
  if (base.includes('://ais-dev-')) {
    return base.replace('://ais-dev-', '://ais-pre-');
  }
  return normalizeMiniAppUrl(base) || base;
}

async function probePublicMiniAppUrl(url: string, force = false): Promise<MiniAppProbeState> {
  const now = Date.now();
  if (
    !force &&
    cachedMiniAppProbe &&
    cachedMiniAppProbe.url === url &&
    now - cachedMiniAppProbe.checkedAtMs < 30_000
  ) {
    return cachedMiniAppProbe;
  }

  if (!url.startsWith('https://')) {
    cachedMiniAppProbe = { url, live: false, status: 0, checkedAtMs: now };
    return cachedMiniAppProbe;
  }

  if (isTelegramDirectAppLink(url)) {
    cachedMiniAppProbe = { url, live: true, status: 200, checkedAtMs: now };
    return cachedMiniAppProbe;
  }

  // If this server itself is running on the target non-dev host (e.g. published Cloud Run / VPS)
  const selfBase = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (selfBase && selfBase === url && !url.includes('://ais-dev-')) {
    cachedMiniAppProbe = { url, live: true, status: 200, checkedAtMs: now };
    return cachedMiniAppProbe;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      signal: controller.signal,
    });
    clearTimeout(timer);
    const location = res.headers.get('location') || '';
    const isGoogleLoginRedirect = /accounts\.google\.com/i.test(location);
    const isLive = res.status >= 200 && res.status < 400 && !isGoogleLoginRedirect;
    cachedMiniAppProbe = { url, live: isLive, status: res.status, checkedAtMs: now };
  } catch {
    cachedMiniAppProbe = { url, live: false, status: 0, checkedAtMs: now };
  }
  return cachedMiniAppProbe;
}

function getMiniAppUrl(req?: Request): string {
  const explicit = getExplicitMiniAppUrl();
  if (explicit) return explicit;
  const candidate = getCandidateMiniAppUrl(req);
  if (candidate.startsWith('https://') && !candidate.includes('://ais-pre-')) {
    return candidate;
  }
  if (cachedMiniAppProbe && cachedMiniAppProbe.url === candidate && cachedMiniAppProbe.live) {
    return candidate;
  }
  return '';
}

async function resolveLiveMiniAppUrl(req?: Request, forceProbe = false): Promise<{
  candidateUrl: string;
  activeUrl: string;
  live: boolean;
  status: number;
}> {
  const explicit = getExplicitMiniAppUrl();
  const candidateUrl = explicit || getCandidateMiniAppUrl(req);
  const probe = await probePublicMiniAppUrl(candidateUrl, forceProbe);
  // Always trust explicitly configured URL or live published host so Mini App button never disappears
  const isPublishedHost =
    candidateUrl.startsWith('https://') &&
    !candidateUrl.includes('://ais-dev-') &&
    !candidateUrl.includes('://ais-pre-');
  const activeUrl = explicit || isPublishedHost || probe.live ? candidateUrl : '';
  return { candidateUrl, activeUrl, live: probe.live || Boolean(explicit && probe.status === 0), status: probe.status };
}

// ============================================================================
// DATA TYPES & UNIFIED PERSISTENT STORE (Shared by Mini App & Telegram Bot)
// ============================================================================

interface VolumeDiscountTier {
  minStars: number;
  discountPercent: number;
}

interface ShopSettings {
  pricePerStarUah: number;
  referralPercent: number;
  newUserMaxStars: number;
  orderTimeoutMinutes: number;
  supportUsername: string;
  volumeDiscounts: VolumeDiscountTier[];
  updatedAt: number;
}

interface AdminEconomics {
  costPerStarUah: number;
  fragmentTonRateUah: number;
  updatedAt: number;
}

interface PaymentCard {
  id: string;
  bankName: string;
  cardNumber: string;
  cardHolder: string;
  isActive: boolean;
  dailyLimitUah: number;
  createdAt: number;
  updatedAt: number;
}

interface UserProfile {
  uid: string;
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
  telegramChatId: string;
  photoUrl?: string;
  lastPurchaseAtMs: number;
  lastReminderSentAtMs: number;
  createdAt: number;
  updatedAt: number;
}

type OrderStatus =
  | 'awaiting_payment'
  | 'pending_review'
  | 'completed'
  | 'rejected'
  | 'expired'
  | 'cancelled';

interface StarOrder {
  id: string;
  orderCode: string;
  userId: string;
  buyerEmail: string;
  buyerTelegramChatId: string;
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
  source?: 'web' | 'bot';
  createdAt: number;
  updatedAt: number;
}

function getServerOrderItemLabel(order: StarOrder): string {
  const qty = order.quantity && order.quantity > 1 ? ` × ${order.quantity}` : '';
  if (order.itemType === 'nft' && order.nftTitle) {
    return `${order.nftTitle}${qty}`;
  }
  if (order.itemType === 'service' && order.serviceTitle) {
    return `${order.serviceTitle}${qty}`;
  }
  return `${order.starsAmount.toLocaleString('ru-RU')} ⭐`;
}

interface OrderReceipt {
  orderId: string;
  userId: string;
  receiptHash: string;
  previewDataUrl: string;
  createdAt: number;
}

interface ReceiptFingerprint {
  hash: string;
  orderId: string;
  userId: string;
  createdAt: number;
}

interface ReferralEarning {
  id: string;
  referrerUid: string;
  referredUserUid: string;
  referredUsername: string;
  orderId: string;
  orderCode: string;
  starsAmount: number;
  orderTotalUah: number;
  bonusUah: number;
  createdAt: number;
}

interface BlacklistEntry {
  id: string;
  targetIdentifier: string;
  targetUid: string;
  reason: string;
  blockedBy: string;
  createdAt: number;
}

interface BroadcastMessage {
  id: string;
  title: string;
  body: string;
  audience: 'all' | 'active_buyers';
  isPublished: boolean;
  createdBy: string;
  createdAt: number;
}

interface SupportTicket {
  id: string;
  userId: string;
  telegramUsername: string;
  orderCode: string;
  subject: string;
  message: string;
  status: 'open' | 'answered' | 'closed';
  adminReply: string;
  createdAt: number;
  updatedAt: number;
}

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

interface ShopDatabase {
  settings: ShopSettings;
  economics: AdminEconomics;
  cards: PaymentCard[];
  users: Record<string, UserProfile>;
  orders: Record<string, StarOrder>;
  receipts: Record<string, OrderReceipt>;
  fingerprints: Record<string, ReceiptFingerprint>;
  referralEarnings: ReferralEarning[];
  blacklist: BlacklistEntry[];
  broadcasts: BroadcastMessage[];
  tickets: SupportTicket[];
  adminPasscodeHash: string;
  publicMiniAppUrl: string;
  adminReceiptsChatId: string;
  autoReminder: AutoReminderState;
}

function createDefaultDb(): ShopDatabase {
  const now = Date.now();
  return {
    settings: {
      pricePerStarUah: 0.77,
      referralPercent: 2,
      newUserMaxStars: 1000,
      orderTimeoutMinutes: 30,
      supportUsername: ADMIN_USERNAME,
      volumeDiscounts: [
        { minStars: 2500, discountPercent: 2 },
        { minStars: 5000, discountPercent: 3 },
      ],
      updatedAt: now,
    },
    economics: {
      costPerStarUah: 0.64,
      fragmentTonRateUah: 215,
      updatedAt: now,
    },
    cards: [
      {
        id: 'card_mono_main',
        bankName: 'Monobank',
        cardNumber: '5375 4112 0000 4412',
        cardHolder: 'Survivor Shop UA',
        isActive: true,
        dailyLimitUah: 150000,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'card_privat_main',
        bankName: 'ПриватБанк',
        cardNumber: '5168 7450 0000 8821',
        cardHolder: 'Survivor Shop UA',
        isActive: true,
        dailyLimitUah: 150000,
        createdAt: now,
        updatedAt: now,
      },
    ],
    users: {},
    orders: {},
    receipts: {},
    fingerprints: {},
    referralEarnings: [],
    blacklist: [],
    broadcasts: [
      {
        id: 'bc_welcome_1',
        title: 'Добро пожаловать в Survivor Shop',
        body: 'Фиксированный курс 1 ⭐ = 0,77 грн, оплата на карты Monobank / ПриватБанк и пожизненная рефералка 2% на баланс.',
        audience: 'all',
        isPublished: true,
        createdBy: 'admin_system',
        createdAt: now,
      },
    ],
    tickets: [],
    adminPasscodeHash: '',
    publicMiniAppUrl: '',
    adminReceiptsChatId: '',
    autoReminder: {
      enabled: true,
      inactivityDays: 3,
      cooldownDays: 5,
      withBanner: true,
      customMessage: '',
      lastRunAtMs: 0,
      totalAutoSent: 0,
      recentLogs: [],
    },
  };
}

function loadDatabase(): ShopDatabase {
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<ShopDatabase>;
      const defaults = createDefaultDb();
      return {
        ...defaults,
        ...parsed,
        settings: { ...defaults.settings, ...(parsed.settings || {}) },
        economics: { ...defaults.economics, ...(parsed.economics || {}) },
        autoReminder: { ...defaults.autoReminder, ...(parsed.autoReminder || {}) },
      };
    }
  } catch (err) {
    console.error('Failed reading shop-db.json, starting fresh:', err);
  }
  return createDefaultDb();
}

const db: ShopDatabase = loadDatabase();

// ---- SHARED CLOUD PERSISTENCE (Turso libSQL 5 GB Free Tier) ----
// When configured on Vercel via TURSO_DATABASE_URL + TURSO_AUTH_TOKEN,
// all Telegram accounts, devices, and serverless containers share one persistent database & receipt store.
const CLOUD_CORE_KEY = 'survivor_shop:core_v1';
const CLOUD_RECEIPT_PREFIX = 'survivor_shop:receipt:';
let dbDirty = false;
const dirtyReceiptIds = new Set<string>();
const deletedReceiptIds = new Set<string>();
let tursoSchemaReady = false;

interface TursoArg {
  type: 'text' | 'integer';
  value: string;
}

interface TursoStatement {
  sql: string;
  args?: TursoArg[];
}

interface TursoPipelineResponse {
  results?: Array<{
    type?: 'ok' | 'error';
    response?: {
      type?: string;
      result?: {
        rows?: Array<Array<{ type?: string; value?: string | null }>>;
      };
    };
    error?: { message?: string };
  }>;
}

function getTursoConfig(): { pipelineUrl: string; token: string } | null {
  const rawUrl = (process.env.TURSO_DATABASE_URL || process.env.LIBSQL_URL || '').trim();
  const token = (process.env.TURSO_AUTH_TOKEN || process.env.LIBSQL_AUTH_TOKEN || '').trim();
  if (!rawUrl || !token) return null;
  try {
    const normalized = rawUrl.replace(/^libsql:\/\//i, 'https://').replace(/\/+$/, '');
    const parsed = new URL(normalized);
    if (parsed.protocol !== 'https:') return null;
    return {
      pipelineUrl: `${parsed.origin}/v2/pipeline`,
      token,
    };
  } catch {
    return null;
  }
}

function getCloudStorageProvider(): 'turso' | 'local' {
  return getTursoConfig() ? 'turso' : 'local';
}

function isCloudStorageConfigured(): boolean {
  return getCloudStorageProvider() === 'turso';
}

async function tursoPipeline(statements: TursoStatement[]): Promise<TursoPipelineResponse | null> {
  const cfg = getTursoConfig();
  if (!cfg) return null;
  try {
    const res = await fetch(cfg.pipelineUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: [
          ...statements.map((stmt) => ({ type: 'execute', stmt })),
          { type: 'close' },
        ],
      }),
    });
    if (!res.ok) {
      console.error(`Turso HTTP error ${res.status}`);
      return null;
    }
    return (await res.json()) as TursoPipelineResponse;
  } catch (err) {
    console.error('Turso request failed:', err);
    return null;
  }
}

const TURSO_CREATE_TABLE_SQL =
  'CREATE TABLE IF NOT EXISTS shop_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)';
const TURSO_SELECT_SQL = 'SELECT value FROM shop_kv WHERE key = ? LIMIT 1';
const TURSO_UPSERT_SQL =
  'INSERT INTO shop_kv (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at';
const TURSO_DELETE_SQL = 'DELETE FROM shop_kv WHERE key = ?';

async function tursoGetKey(key: string): Promise<string | null> {
  const stmts: TursoStatement[] = [];
  if (!tursoSchemaReady) {
    stmts.push({ sql: TURSO_CREATE_TABLE_SQL });
  }
  const selectIdx = stmts.length;
  stmts.push({
    sql: TURSO_SELECT_SQL,
    args: [{ type: 'text', value: key }],
  });

  const payload = await tursoPipeline(stmts);
  if (!payload?.results) return null;

  if (!tursoSchemaReady && payload.results[0]?.type === 'ok') {
    tursoSchemaReady = true;
  }

  const selectRes = payload.results[selectIdx];
  if (selectRes?.type !== 'ok') return null;
  const cell = selectRes.response?.result?.rows?.[0]?.[0];
  return typeof cell?.value === 'string' ? cell.value : null;
}

async function tursoSyncEntries(
  upserts: Array<{ key: string; value: string }>,
  deleteKeys: string[],
): Promise<boolean> {
  if (upserts.length === 0 && deleteKeys.length === 0) return true;
  const nowStr = String(Date.now());
  const stmts: TursoStatement[] = [];
  if (!tursoSchemaReady) {
    stmts.push({ sql: TURSO_CREATE_TABLE_SQL });
  }
  for (const entry of upserts) {
    stmts.push({
      sql: TURSO_UPSERT_SQL,
      args: [
        { type: 'text', value: entry.key },
        { type: 'text', value: entry.value },
        { type: 'integer', value: nowStr },
      ],
    });
  }
  for (const key of deleteKeys) {
    stmts.push({
      sql: TURSO_DELETE_SQL,
      args: [{ type: 'text', value: key }],
    });
  }
  const payload = await tursoPipeline(stmts);
  if (!payload?.results) return false;
  if (!tursoSchemaReady && payload.results[0]?.type === 'ok') {
    tursoSchemaReady = true;
  }
  return payload.results.every((r) => r.type === 'ok');
}

async function hydrateDbFromCloud(): Promise<void> {
  if (!isCloudStorageConfigured()) return;
  try {
    const raw = await tursoGetKey(CLOUD_CORE_KEY);
    if (typeof raw !== 'string' || !raw.startsWith('{')) return;
    const parsed = JSON.parse(raw) as Partial<ShopDatabase>;
    const defaults = createDefaultDb();
    const preservedReceipts = db.receipts;
    Object.assign(db, {
      ...defaults,
      ...parsed,
      settings: { ...defaults.settings, ...(parsed.settings || {}) },
      economics: { ...defaults.economics, ...(parsed.economics || {}) },
      autoReminder: { ...defaults.autoReminder, ...(parsed.autoReminder || {}) },
      users: parsed.users || {},
      orders: parsed.orders || {},
      fingerprints: parsed.fingerprints || {},
      referralEarnings: parsed.referralEarnings || [],
      blacklist: parsed.blacklist || [],
      broadcasts: parsed.broadcasts || defaults.broadcasts,
      tickets: parsed.tickets || [],
      cards: Array.isArray(parsed.cards) && parsed.cards.length > 0 ? parsed.cards : defaults.cards,
      receipts: preservedReceipts,
    });
    // Remove cached receipts for already-completed orders
    for (const [ordId, ord] of Object.entries(db.orders)) {
      if (ord.status === 'completed' && db.receipts[ordId]) {
        delete db.receipts[ordId];
      }
    }
  } catch (err) {
    console.error('Turso DB hydrate failed:', err);
  }
}

async function fetchReceiptFromCloud(orderId: string): Promise<OrderReceipt | null> {
  if (db.orders[orderId]?.status === 'completed') {
    return null;
  }
  const cached = db.receipts[orderId];
  const expectedHash = db.orders[orderId]?.receiptHash;
  if (cached && (!expectedHash || cached.receiptHash === expectedHash)) {
    return cached;
  }
  if (!isCloudStorageConfigured()) return cached || null;
  try {
    const raw = await tursoGetKey(`${CLOUD_RECEIPT_PREFIX}${orderId}`);
    if (typeof raw !== 'string' || !raw.startsWith('{')) return cached || null;
    const parsed = JSON.parse(raw) as OrderReceipt;
    db.receipts[orderId] = parsed;
    return parsed;
  } catch {
    return cached || null;
  }
}

function markReceiptDirty(orderId: string): void {
  deletedReceiptIds.delete(orderId);
  dirtyReceiptIds.add(orderId);
  dbDirty = true;
}

function markReceiptDeleted(orderId: string): void {
  delete db.receipts[orderId];
  dirtyReceiptIds.delete(orderId);
  deletedReceiptIds.add(orderId);
  dbDirty = true;
}

async function flushDbToCloud(): Promise<void> {
  if (!isCloudStorageConfigured()) {
    dbDirty = false;
    dirtyReceiptIds.clear();
    deletedReceiptIds.clear();
    return;
  }

  const shouldWriteCore = dbDirty;
  const receiptIds = Array.from(dirtyReceiptIds);
  const removeIds = Array.from(deletedReceiptIds);
  dbDirty = false;
  dirtyReceiptIds.clear();
  deletedReceiptIds.clear();

  if (!shouldWriteCore && receiptIds.length === 0 && removeIds.length === 0) return;

  const entries: Array<{ key: string; value: string }> = [];
  if (shouldWriteCore) {
    const { receipts: _omitReceipts, ...coreDb } = db;
    void _omitReceipts;
    entries.push({ key: CLOUD_CORE_KEY, value: JSON.stringify(coreDb) });
  }
  for (const orderId of receiptIds) {
    const receipt = db.receipts[orderId];
    if (receipt) {
      entries.push({
        key: `${CLOUD_RECEIPT_PREFIX}${orderId}`,
        value: JSON.stringify(receipt),
      });
    }
  }
  const deleteKeys = removeIds.map((orderId) => `${CLOUD_RECEIPT_PREFIX}${orderId}`);
  await tursoSyncEntries(entries, deleteKeys);
}

function saveDatabase(): void {
  dbDirty = true;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpFile = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
    fs.renameSync(tmpFile, DB_FILE);
  } catch (err) {
    console.error('Failed saving shop-db.json:', err);
  }
}

// ============================================================================
// CRYPTO, VALIDATION & AUTH HELPERS (NO GMAIL / NO GOOGLE OAUTH)
// ============================================================================

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function isValidChatId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9]{5,20}$/.test(value.trim());
}

function isValidTargetChatId(value: unknown): value is string {
  return typeof value === 'string' && /^-?[0-9]{5,20}$/.test(value.trim());
}

function getExtraReceiptsChatId(): string {
  const fromDb = (db.adminReceiptsChatId || '').trim();
  if (isValidTargetChatId(fromDb) && fromDb !== ADMIN_CHAT_ID) return fromDb;
  if (isValidTargetChatId(ENV_RECEIPTS_CHAT_ID) && ENV_RECEIPTS_CHAT_ID !== ADMIN_CHAT_ID) {
    return ENV_RECEIPTS_CHAT_ID;
  }
  return '';
}

function getReceiptsTargetChatIds(): string[] {
  const targets: string[] = [];
  if (isValidTargetChatId(ADMIN_CHAT_ID)) targets.push(ADMIN_CHAT_ID);
  const extra = getExtraReceiptsChatId();
  if (extra && !targets.includes(extra)) targets.push(extra);
  return targets;
}

let vercelWebhookEnsuredUrl = '';

async function ensureVercelWebhookIfNeeded(req?: Request): Promise<void> {
  if (!IS_VERCEL || !getBotToken() || !req) return;
  const baseUrl = getAppBaseUrl(req);
  if (!baseUrl.startsWith('https://')) return;
  const expectedWebhookUrl = `${baseUrl}/api/telegram/webhook`;
  if (vercelWebhookEnsuredUrl === expectedWebhookUrl) return;
  try {
    const info = await callTelegramJson('getWebhookInfo', {});
    const currentUrl = String((info.result as { url?: string } | undefined)?.url || '');
    if (currentUrl !== expectedWebhookUrl) {
      const setRes = await callTelegramJson('setWebhook', {
        url: expectedWebhookUrl,
        secret_token: getWebhookSecret(),
        allowed_updates: ['message', 'callback_query'],
      });
      if (setRes.ok) {
        botTransportMode = 'webhook';
        await configureBotCommandsAndMiniAppMenu(getMiniAppUrl(req));
      }
    } else {
      botTransportMode = 'webhook';
    }
    vercelWebhookEnsuredUrl = expectedWebhookUrl;
  } catch {
    // Non-blocking best-effort webhook sync on Vercel
  }
}

function normalizeTgUsername(raw: string): string {
  const cleaned = raw.trim().replace(/^@+/, '');
  if (!cleaned) return '';
  return `@${cleaned}`;
}

function isValidTgUsername(val: string): boolean {
  return /^@[A-Za-z0-9_]{3,32}$/.test(val);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function maskCardNumber(cardNumber: string): string {
  const digits = cardNumber.replace(/\D/g, '');
  if (digits.length < 8) return cardNumber;
  return `${digits.slice(0, 4)} •••• •••• ${digits.slice(-4)}`;
}

function formatCardSpacing(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 16);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ').trim();
}

function generateOrderCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  const bytes = crypto.randomBytes(5);
  for (let i = 0; i < 5; i++) {
    suffix += alphabet[bytes[i] % alphabet.length];
  }
  return `SRV-${suffix}`;
}

function generateReferralCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'SV';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function generateUniqueKopecks(): number {
  const randomInt = (crypto.randomBytes(1)[0] % 49) + 1;
  return round2(randomInt / 100);
}

function computeVolumeDiscount(starsAmount: number, tiers: VolumeDiscountTier[]): number {
  let best = 0;
  for (const tier of tiers) {
    if (starsAmount >= tier.minStars && tier.discountPercent > best) {
      best = tier.discountPercent;
    }
  }
  return Math.min(30, Math.max(0, best));
}

// Password hashing via scrypt
function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasscodeHash(passcode: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const actualBuf = crypto.scryptSync(passcode, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function verifyEnvPasscode(passcode: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(passcode).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

// Signed Bearer Session Tokens (held in client JS memory, never localStorage)
interface SessionPayload {
  uid: string;
  role: 'user' | 'admin';
  tgChatId?: string;
  exp: number;
}

function signSessionToken(payload: Omit<SessionPayload, 'exp'>): string {
  const full: SessionPayload = {
    ...payload,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  };
  const body = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.uid || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

// Verify official Telegram WebApp initData HMAC-SHA256 signature
interface VerifiedTelegramUser {
  id: string;
  username: string;
  firstName: string;
  photoUrl: string;
  startParam: string;
}

function sanitizeTelegramPhotoUrl(raw?: string): string {
  const val = String(raw || '').trim();
  if (!val || val.length > 500 || !/^https:\/\//i.test(val)) return '';
  return val;
}

function verifyTelegramInitData(initData: string): VerifiedTelegramUser | null {
  const token = getBotToken();
  if (!token || !initData || initData.length > 4096) return null;
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get('hash') || '';
    if (!/^[a-f0-9]{64}$/i.test(hash)) return null;

    const authDate = Number(params.get('auth_date') || '0');
    if (!authDate || Math.abs(Date.now() / 1000 - authDate) > 86400) return null;

    params.delete('hash');
    const dataCheckString = Array.from(params.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join('\n');

    const secretKey = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
    const computedHash = crypto
      .createHmac('sha256', secretKey)
      .update(dataCheckString)
      .digest('hex');

    const a = Buffer.from(hash.toLowerCase());
    const b = Buffer.from(computedHash.toLowerCase());
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    const userRaw = params.get('user');
    if (!userRaw) return null;
    const parsedUser = JSON.parse(userRaw) as {
      id?: number;
      username?: string;
      first_name?: string;
      last_name?: string;
      photo_url?: string;
    };
    if (!parsedUser.id) return null;
    const fullName = [parsedUser.first_name, parsedUser.last_name].filter(Boolean).join(' ').trim();
    return {
      id: String(parsedUser.id),
      username: parsedUser.username ? `@${parsedUser.username}` : '',
      firstName: (fullName || parsedUser.username || 'Telegram User').slice(0, 80),
      photoUrl: sanitizeTelegramPhotoUrl(parsedUser.photo_url),
      startParam: (params.get('start_param') || '').trim(),
    };
  } catch {
    return null;
  }
}

interface AuthRequest extends Request {
  auth?: SessionPayload;
}

function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Требуется активная сессия.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const verified = verifySessionToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Сессия истекла. Обновите страницу.' });
    return;
  }
  req.auth = verified;
  next();
}

function requireAdmin(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.auth || req.auth.role !== 'admin') {
    res.status(403).json({ error: 'Доступ разрешён только администратору.' });
    return;
  }
  next();
}

function ensureUserInDb(params: {
  uid: string;
  displayName?: string;
  telegramUsername?: string;
  telegramChatId?: string;
  photoUrl?: string;
  refCode?: string;
  overwriteFromTelegram?: boolean;
}): UserProfile {
  const now = Date.now();
  const safeChatId = isValidChatId(params.telegramChatId) ? params.telegramChatId.trim() : '';
  const cleanTg = params.telegramUsername ? normalizeTgUsername(params.telegramUsername) : '';
  const validTg = isValidTgUsername(cleanTg) ? cleanTg : '';
  const safePhoto =
    sanitizeTelegramPhotoUrl(params.photoUrl) ||
    (safeChatId && getBotToken() ? `/api/telegram/avatar/${safeChatId}` : '');

  let user = db.users[params.uid];
  if (!user && safeChatId) {
    const existingByChat = Object.values(db.users).find((u) => u.telegramChatId === safeChatId);
    if (existingByChat) {
      user = existingByChat;
    }
  }

  if (user) {
    let changed = false;
    if (safeChatId && user.telegramChatId !== safeChatId) {
      user.telegramChatId = safeChatId;
      changed = true;
    }
    if (validTg && (params.overwriteFromTelegram || !user.telegramUsername)) {
      if (user.telegramUsername !== validTg) {
        user.telegramUsername = validTg;
        user.email = validTg;
        changed = true;
      }
    }
    const nextName = (params.displayName || '').trim().slice(0, 80);
    if (
      nextName &&
      nextName !== 'Гость Telegram' &&
      (params.overwriteFromTelegram ||
        user.displayName === 'Пользователь' ||
        user.displayName === 'Гость Telegram')
    ) {
      if (user.displayName !== nextName) {
        user.displayName = nextName;
        changed = true;
      }
    }
    if (safePhoto && (!user.photoUrl || sanitizeTelegramPhotoUrl(params.photoUrl))) {
      if (user.photoUrl !== safePhoto) {
        user.photoUrl = safePhoto;
        changed = true;
      }
    }
    if (changed) {
      user.updatedAt = now;
      saveDatabase();
    }
  } else {
    let refCode = generateReferralCode();
    while (Object.values(db.users).some((u) => u.referralCode === refCode)) {
      refCode = generateReferralCode();
    }
    user = {
      uid: params.uid,
      email: validTg || (safeChatId ? `tg_${safeChatId}` : params.uid),
      displayName: (params.displayName || validTg.replace(/^@/, '') || 'Пользователь')
        .trim()
        .slice(0, 80),
      telegramUsername: validTg,
      referralCode: refCode,
      referredByUid: '',
      referredByCode: '',
      bonusBalanceUah: 0,
      completedOrdersCount: 0,
      totalSpentUah: 0,
      totalReferralEarnedUah: 0,
      isBlocked: false,
      blockReason: '',
      lastBonusOrderId: '',
      telegramChatId: safeChatId,
      photoUrl: safePhoto || undefined,
      lastPurchaseAtMs: 0,
      lastReminderSentAtMs: 0,
      createdAt: now,
      updatedAt: now,
    };
    db.users[user.uid] = user;
    saveDatabase();
  }

  // One-time referral binding on first launch (strictly no self-referral)
  if (!user.referredByUid && params.refCode) {
    const cleanRef = params.refCode.replace(/^ref_/i, '').trim().toUpperCase();
    const referrer = Object.values(db.users).find(
      (u) => u.referralCode === cleanRef || (isValidChatId(cleanRef) && u.telegramChatId === cleanRef),
    );
    if (referrer && referrer.uid !== user.uid) {
      user.referredByUid = referrer.uid;
      user.referredByCode = referrer.referralCode;
      user.updatedAt = Date.now();
      saveDatabase();
    }
  }

  return user;
}

// ============================================================================
// TELEGRAM BOT API HELPERS
// ============================================================================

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

function stripHtmlTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

function formatUahCompact(n: number): string {
  return Number.isInteger(n) ? `${n}₴` : `${n.toFixed(2)}₴`;
}

function resolveBuyerUsernameAndId(params: {
  order?: StarOrder;
  buyerProfile?: { telegramUsername?: string; telegramChatId?: string; displayName?: string };
  buyerLabel?: string;
  explicitChatId?: string;
}): { usernameText: string; idText: string } {
  const { order, buyerProfile, buyerLabel, explicitChatId } = params;
  const rawLabel = (buyerLabel || '').replace(/\s*\(ID\s*[0-9-]+\)\s*$/i, '').trim();
  const candidates = [
    buyerProfile?.telegramUsername || '',
    rawLabel,
    order?.buyerEmail || '',
  ];
  let usernameText = '';
  for (const cand of candidates) {
    const cleaned = cand.trim();
    if (!cleaned || cleaned.includes('@gmail.') || cleaned.includes(' ')) continue;
    const normalized = normalizeTgUsername(cleaned);
    if (isValidTgUsername(normalized)) {
      usernameText = normalized;
      break;
    }
  }
  if (!usernameText) {
    const fallbackName = rawLabel || buyerProfile?.displayName || order?.buyerEmail || '';
    usernameText = fallbackName ? fallbackName.slice(0, 64) : 'не вказано';
  }

  const idCandidate = (
    explicitChatId ||
    order?.buyerTelegramChatId ||
    buyerProfile?.telegramChatId ||
    ''
  ).trim();
  const idText = isValidTargetChatId(idCandidate) ? idCandidate : 'не вказано';
  return { usernameText, idText };
}

function buildOrderReceiptItemLines(order: StarOrder): string[] {
  const lines: string[] = [];
  const qty = Math.max(1, order.quantity || 1);
  if (order.itemType === 'nft' && order.nftTitle) {
    lines.push(`• ${escapeHtml(order.nftTitle)} x${qty} — ${formatUahCompact(order.baseTotalUah)}`);
  } else if (order.itemType === 'service' && order.serviceTitle) {
    lines.push(`• ${escapeHtml(order.serviceTitle)} x${qty} — ${formatUahCompact(order.baseTotalUah)}`);
  } else {
    const label = `${order.starsAmount.toLocaleString('ru-RU')} ⭐`;
    lines.push(`• ${escapeHtml(label)} — ${formatUahCompact(order.baseTotalUah)}`);
  }
  if (order.bonusUsedUah > 0) {
    lines.push(`• Бонуси — -${formatUahCompact(order.bonusUsedUah)}`);
  }
  if (order.uniqueKopecks > 0) {
    lines.push(`• Копійки звірки — +${formatUahCompact(order.uniqueKopecks)}`);
  }
  return lines;
}

async function callTelegramJson(
  method: string,
  payload: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<TelegramApiResult> {
  const token = getBotToken();
  if (!token) {
    return { ok: false, description: 'TELEGRAM_BOT_TOKEN не задан в Secrets.' };
  }
  const timeoutCtrl = signal ? null : new AbortController();
  const timeoutId = timeoutCtrl ? setTimeout(() => timeoutCtrl.abort(), 10000) : null;
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: signal || timeoutCtrl?.signal,
    });
    const text = await response.text();
    try {
      return JSON.parse(text) as TelegramApiResult;
    } catch {
      return { ok: false, description: `HTTP ${response.status}: ${text.slice(0, 140)}` };
    }
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      description: isAbort
        ? 'Telegram API timeout (10s)'
        : err instanceof Error
          ? err.message
          : 'Telegram network error',
    };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

async function sendTelegramPhotoBuffer(params: {
  chatId: string;
  buffer: Buffer;
  filename: string;
  mimeType: string;
  caption: string;
  parseMode?: 'HTML' | null;
  replyMarkup?: Record<string, unknown>;
}): Promise<TelegramApiResult> {
  const token = getBotToken();
  if (!token) {
    return { ok: false, description: 'TELEGRAM_BOT_TOKEN не задан в Secrets.' };
  }
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 12000);
  try {
    const form = new FormData();
    form.append('chat_id', params.chatId);
    form.append('caption', params.caption.slice(0, 1020));
    if (params.parseMode !== null) {
      form.append('parse_mode', params.parseMode || 'HTML');
    }
    if (params.replyMarkup) {
      form.append('reply_markup', JSON.stringify(params.replyMarkup));
    }
    const blob = new Blob([new Uint8Array(params.buffer)], { type: params.mimeType });
    form.append('photo', blob, params.filename);

    const response = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
      method: 'POST',
      body: form,
      signal: controller.signal,
    });
    const text = await response.text();
    try {
      return JSON.parse(text) as TelegramApiResult;
    } catch {
      return { ok: false, description: `HTTP ${response.status}: ${text.slice(0, 140)}` };
    }
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      description: isAbort
        ? 'Telegram photo upload timeout (12s)'
        : err instanceof Error
          ? err.message
          : 'Telegram photo upload error',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

// ============================================================================
// BOT SESSIONS, ACTIVITY LOG & RE-ENGAGEMENT SCHEDULER
// ============================================================================

interface BotOrderSession {
  step: 'await_custom_stars' | 'await_username' | 'await_receipt' | 'await_admin_broadcast';
  mode: 'self' | 'gift';
  starsAmount: number;
  recipientUsername?: string;
  orderId?: string;
  orderCode?: string;
  expiresAtMs?: number;
  updatedAtMs: number;
}

const botSessions = new Map<string, BotOrderSession>();

interface BotActivityItem {
  id: string;
  atMs: number;
  type: 'start' | 'order' | 'receipt' | 'approve' | 'reject' | 'reminder' | 'system';
  summary: string;
}

const botActivityLog: BotActivityItem[] = [];

function recordBotActivity(type: BotActivityItem['type'], summary: string): void {
  botActivityLog.unshift({
    id: crypto.randomBytes(6).toString('hex'),
    atMs: Date.now(),
    type,
    summary: summary.slice(0, 220),
  });
  if (botActivityLog.length > 40) {
    botActivityLog.length = 40;
  }
}

type BotTransportMode = 'polling' | 'webhook' | 'stopped';
let botTransportMode: BotTransportMode = 'stopped';
let pollingActive = false;
let pollingOffset = 0;
let pollingAbortController: AbortController | null = null;
let lastPollingError = '';
let lastPollingOkAtMs = 0;
let lastReceiptForwardDiag: { atMs: number; ok: boolean; orderCode: string; error: string } = {
  atMs: 0,
  ok: true,
  orderCode: '',
  error: '',
};

const RE_ENGAGEMENT_TEMPLATES = [
  (name: string) =>
    `✨ <b>${escapeHtml(name)}, мы скучаем по тебе в Survivor Shop!</b>\n\nТы давно не покупал Telegram Stars. Самое время порадовать себя или отправить звёзды другу в подарок — курс <b>1 ⭐ = ${db.settings.pricePerStarUah.toFixed(2).replace('.', ',')} грн</b>, оплата на карту Украины за пару тапов ⭐`,
  (name: string) =>
    `⭐ <b>Давно не виделись, ${escapeHtml(name)}!</b>\n\nВ Survivor Shop тебя ждут Telegram Stars без лишних комиссий. Напоминаем: за приглашённых друзей начисляем <b>${db.settings.referralPercent}% пожизненно</b> на внутренний баланс — им можно оплачивать новые заказы 💛`,
  (name: string) =>
    `🎁 <b>Привет, ${escapeHtml(name)}! Пора обновить запас Stars</b>\n\nМы заметили, что ты давно не заглядывал в Survivor Shop. Заходи в мини-апп — быстрая оплата через Monobank / ПриватБанк и отправка через Fragment работают каждый день ✨`,
  (name: string) =>
    `💛 <b>${escapeHtml(name)}, твои звёзды ждут тебя!</b>\n\nНужны Stars для подарков, реакций или ботов в Telegram? В Survivor Shop можно взять от 50 ⭐ до 5 000 ⭐ со скидкой за объём. Открывай мини-апп в один тап 👇`,
];

function buildMiniAppUrl(
  baseUrl: string,
  params: { tgChat?: string; ref?: string; tab?: string; mode?: string; stars?: number },
): string {
  if (!baseUrl || !baseUrl.startsWith('https://')) return '';
  try {
    const url = new URL(baseUrl);
    if (isTelegramDirectAppLink(baseUrl)) {
      if (params.ref) url.searchParams.set('startapp', params.ref);
      return url.toString();
    }
    if (params.tgChat) url.searchParams.set('tg_chat', params.tgChat);
    if (params.ref) url.searchParams.set('ref', params.ref);
    if (params.tab) url.searchParams.set('tab', params.tab);
    if (params.mode) url.searchParams.set('mode', params.mode);
    if (params.stars && params.stars >= 50) url.searchParams.set('stars', String(params.stars));
    return url.toString();
  } catch {
    return '';
  }
}

function webAppOrCallbackBtn(
  text: string,
  miniAppUrl: string,
  fallbackCallback: string,
): Record<string, unknown> {
  if (miniAppUrl.startsWith('https://')) {
    if (isTelegramDirectAppLink(miniAppUrl)) {
      return { text, url: miniAppUrl };
    }
    return { text, web_app: { url: miniAppUrl } };
  }
  return { text, callback_data: fallbackCallback };
}

function getPersistentReplyKeyboard(chatId: string): Record<string, unknown> {
  const rows: Array<Array<{ text: string }>> = [
    [{ text: '⭐ Купить Stars' }, { text: '🎁 Подарить другу' }],
    [{ text: '💰 Цены и пакеты' }, { text: '👥 Рефералка 2%' }],
    [{ text: '📦 Мои заказы' }, { text: '💬 Поддержка' }],
  ];
  if (chatId === ADMIN_CHAT_ID) {
    rows.push([{ text: '📋 Квитанции на проверку' }, { text: '🛡 Админ-меню' }]);
  }
  return {
    keyboard: rows,
    resize_keyboard: true,
    is_persistent: true,
  };
}

// Shared order approval & rejection logic (works identically from Telegram AND Web Admin!)
async function resolveOrderApproval(params: {
  orderId: string;
  adminNote: string;
  bankVerified: boolean;
  via: 'telegram' | 'web';
  miniAppBaseUrl: string;
}): Promise<{ ok: boolean; error?: string; order?: StarOrder; buyerNotified?: boolean; referrerNotified?: boolean }> {
  const order = db.orders[params.orderId];
  if (!order) return { ok: false, error: 'Заказ не найден.' };
  if (order.status !== 'pending_review') {
    return { ok: false, error: `Заказ уже обработан (${order.status}).` };
  }

  const now = Date.now();
  const buyer = db.users[order.userId];
  let referralBonusUah = 0;
  let referrerChatId = '';

  if (order.referrerUid && order.referrerUid !== order.userId && db.users[order.referrerUid]) {
    const referrer = db.users[order.referrerUid];
    referralBonusUah = round2(order.baseTotalUah * (db.settings.referralPercent / 100));
    if (referralBonusUah > 0) {
      referrer.bonusBalanceUah = round2(referrer.bonusBalanceUah + referralBonusUah);
      referrer.totalReferralEarnedUah = round2(referrer.totalReferralEarnedUah + referralBonusUah);
      referrer.updatedAt = now;
      referrerChatId = referrer.telegramChatId || '';

      db.referralEarnings.unshift({
        id: `ref_${order.id}`,
        referrerUid: referrer.uid,
        referredUserUid: order.userId,
        referredUsername: order.recipientUsername,
        orderId: order.id,
        orderCode: order.orderCode,
        starsAmount: order.starsAmount,
        orderTotalUah: order.baseTotalUah,
        bonusUah: referralBonusUah,
        createdAt: now,
      });
    }
  }

  order.status = 'completed';
  order.bankVerifiedByAdmin = params.bankVerified;
  order.adminNote = params.adminNote.trim().slice(0, 300);
  order.referralBonusUah = referralBonusUah;
  order.updatedAt = now;

  if (buyer) {
    buyer.completedOrdersCount += 1;
    buyer.totalSpentUah = round2(buyer.totalSpentUah + order.baseTotalUah);
    buyer.lastPurchaseAtMs = now;
    buyer.updatedAt = now;
  }

  // Auto-clean closed receipt image from memory, local JSON, and cloud DB (keep SHA-256 fingerprint for anti-fraud)
  markReceiptDeleted(order.id);
  saveDatabase();
  await flushDbToCloud();

  let buyerNotified = false;
  let referrerNotified = false;
  const buyerChatId = order.buyerTelegramChatId || buyer?.telegramChatId || '';

  if (getBotToken() && isValidChatId(buyerChatId)) {
    const res = await callTelegramJson('sendMessage', {
      chat_id: buyerChatId,
      parse_mode: 'HTML',
      text:
        `✅ <b>Заказ ${escapeHtml(order.orderCode)} выполнен!</b>\n\n` +
        `<b>${escapeHtml(getServerOrderItemLabel(order))}</b> оформлено для ${escapeHtml(order.recipientUsername)}.\n` +
        (order.itemType === 'nft'
          ? `Напишите в поддержку ${escapeHtml(db.settings.supportUsername)}, чтобы выбрать нужную модель NFT из коллекции!\n`
          : '') +
        `Спасибо за покупку в Survivor Shop! Будем рады видеть тебя снова ⭐`,
      reply_markup: {
        inline_keyboard: [
          [
            webAppOrCallbackBtn(
              '⭐ Открыть Survivor Shop',
              buildMiniAppUrl(params.miniAppBaseUrl, { tgChat: buyerChatId }),
              'buy_in_bot:self',
            ),
          ],
        ],
      },
    });
    buyerNotified = Boolean(res.ok);
  }

  if (getBotToken() && isValidChatId(referrerChatId) && referralBonusUah > 0) {
    const refRes = await callTelegramJson('sendMessage', {
      chat_id: referrerChatId,
      parse_mode: 'HTML',
      text:
        `💎 <b>Начислен реферальный бонус +${referralBonusUah.toFixed(2)} грн!</b>\n\n` +
        `Ваш приглашённый друг завершил покупку (${escapeHtml(getServerOrderItemLabel(order))}).\n` +
        `Бонусы уже на внутреннем балансе — их можно списать на следующий заказ в Survivor Shop!`,
      reply_markup: {
        inline_keyboard: [
          [
            webAppOrCallbackBtn(
              '👥 Открыть реферальный кабинет',
              buildMiniAppUrl(params.miniAppBaseUrl, { tgChat: referrerChatId, tab: 'friends' }),
              'show_ref',
            ),
          ],
        ],
      },
    });
    referrerNotified = Boolean(refRes.ok);
  }

  recordBotActivity(
    'approve',
    `Заказ ${order.orderCode} (${getServerOrderItemLabel(order)}) подтверждён (${params.via === 'telegram' ? 'Telegram' : 'Админ-панель'})`,
  );

  return { ok: true, order, buyerNotified, referrerNotified };
}

async function resolveOrderRejection(params: {
  orderId: string;
  reason: string;
  via: 'telegram' | 'web';
  miniAppBaseUrl: string;
}): Promise<{ ok: boolean; error?: string; order?: StarOrder; buyerNotified?: boolean }> {
  const order = db.orders[params.orderId];
  if (!order) return { ok: false, error: 'Заказ не найден.' };
  if (order.status !== 'pending_review') {
    return { ok: false, error: `Заказ уже обработан (${order.status}).` };
  }

  const now = Date.now();
  const reason = params.reason.trim().slice(0, 300) || 'Платёж не найден в банковской выписке';
  order.status = 'rejected';
  order.bankVerifiedByAdmin = false;
  order.adminNote = reason;
  order.updatedAt = now;

  // Refund applied bonus balance if any
  const buyer = db.users[order.userId];
  if (buyer && order.bonusUsedUah > 0) {
    buyer.bonusBalanceUah = round2(buyer.bonusBalanceUah + order.bonusUsedUah);
    buyer.updatedAt = now;
  }

  saveDatabase();
  await flushDbToCloud();

  let buyerNotified = false;
  const buyerChatId = order.buyerTelegramChatId || buyer?.telegramChatId || '';
  if (getBotToken() && isValidChatId(buyerChatId)) {
    const res = await callTelegramJson('sendMessage', {
      chat_id: buyerChatId,
      parse_mode: 'HTML',
      text:
        `❌ <b>Заказ ${escapeHtml(order.orderCode)} отклонён</b>\n\n` +
        `Причина: ${escapeHtml(reason)}.\n` +
        `Если это ошибка — напишите в поддержку ${escapeHtml(db.settings.supportUsername)}.`,
      reply_markup: {
        inline_keyboard: [
          [
            webAppOrCallbackBtn(
              '⭐ Открыть Survivor Shop',
              buildMiniAppUrl(params.miniAppBaseUrl, { tgChat: buyerChatId }),
              'buy_in_bot:self',
            ),
          ],
        ],
      },
    });
    buyerNotified = Boolean(res.ok);
  }

  recordBotActivity(
    'reject',
    `Заказ ${order.orderCode} отклонён (${params.via === 'telegram' ? 'Telegram' : 'Админ-панель'})`,
  );

  return { ok: true, order, buyerNotified };
}

async function sendReceiptCardToChat(params: {
  targetChatId: string;
  caption: string;
  orderCode: string;
  replyMarkup: Record<string, unknown>;
  baseApproveKeyboard: Record<string, unknown>;
  previewDataUrl?: string;
  telegramFileId?: string;
  isDocument?: boolean;
}): Promise<TelegramApiResult> {
  const {
    targetChatId,
    caption,
    orderCode,
    replyMarkup,
    baseApproveKeyboard,
    previewDataUrl,
    telegramFileId,
    isDocument,
  } = params;

  const plainCaption = stripHtmlTags(caption).slice(0, 1020);
  const safeBaseMarkup =
    Array.isArray((baseApproveKeyboard as { inline_keyboard?: unknown[] }).inline_keyboard) &&
    (baseApproveKeyboard as { inline_keyboard: unknown[] }).inline_keyboard.length > 0
      ? baseApproveKeyboard
      : undefined;

  if (telegramFileId) {
    const mediaMethod = isDocument ? 'sendDocument' : 'sendPhoto';
    const mediaKey = isDocument ? 'document' : 'photo';
    const first = await callTelegramJson(mediaMethod, {
      chat_id: targetChatId,
      [mediaKey]: telegramFileId,
      caption: caption.slice(0, 1020),
      parse_mode: 'HTML',
      reply_markup: replyMarkup,
    });
    if (first.ok) return first;

    const retryHtml = await callTelegramJson(mediaMethod, {
      chat_id: targetChatId,
      [mediaKey]: telegramFileId,
      caption: caption.slice(0, 1020),
      parse_mode: 'HTML',
      ...(safeBaseMarkup ? { reply_markup: safeBaseMarkup } : {}),
    });
    if (retryHtml.ok) return retryHtml;

    const retryPlain = await callTelegramJson(mediaMethod, {
      chat_id: targetChatId,
      [mediaKey]: telegramFileId,
      caption: plainCaption,
      ...(safeBaseMarkup ? { reply_markup: safeBaseMarkup } : {}),
    });
    if (retryPlain.ok) return retryPlain;

    const msgHtml = await callTelegramJson('sendMessage', {
      chat_id: targetChatId,
      text: caption,
      parse_mode: 'HTML',
      ...(safeBaseMarkup ? { reply_markup: safeBaseMarkup } : {}),
    });
    if (msgHtml.ok) return msgHtml;

    return callTelegramJson('sendMessage', {
      chat_id: targetChatId,
      text: stripHtmlTags(caption),
      ...(safeBaseMarkup ? { reply_markup: safeBaseMarkup } : {}),
    });
  }

  const cleanedDataUrl = (previewDataUrl || '').replace(/\s+/g, '');
  const dataUriMatch = cleanedDataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (dataUriMatch) {
    const ext = dataUriMatch[1] === 'jpeg' || dataUriMatch[1] === 'jpg' ? 'jpg' : dataUriMatch[1];
    const mimeType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
    const buffer = Buffer.from(dataUriMatch[2], 'base64');

    const first = await sendTelegramPhotoBuffer({
      chatId: targetChatId,
      buffer,
      filename: `receipt-${orderCode}.${ext}`,
      mimeType,
      caption,
      parseMode: 'HTML',
      replyMarkup,
    });
    if (first.ok) return first;

    const retryHtml = await sendTelegramPhotoBuffer({
      chatId: targetChatId,
      buffer,
      filename: `receipt-${orderCode}.${ext}`,
      mimeType,
      caption,
      parseMode: 'HTML',
      replyMarkup: safeBaseMarkup,
    });
    if (retryHtml.ok) return retryHtml;

    const retryPlain = await sendTelegramPhotoBuffer({
      chatId: targetChatId,
      buffer,
      filename: `receipt-${orderCode}.${ext}`,
      mimeType,
      caption: plainCaption,
      parseMode: null,
      replyMarkup: safeBaseMarkup,
    });
    if (retryPlain.ok) return retryPlain;

    const msgHtml = await callTelegramJson('sendMessage', {
      chat_id: targetChatId,
      text: caption,
      parse_mode: 'HTML',
      ...(safeBaseMarkup ? { reply_markup: safeBaseMarkup } : {}),
    });
    if (msgHtml.ok) return msgHtml;

    return callTelegramJson('sendMessage', {
      chat_id: targetChatId,
      text: stripHtmlTags(caption),
      ...(safeBaseMarkup ? { reply_markup: safeBaseMarkup } : {}),
    });
  }

  const msgFirst = await callTelegramJson('sendMessage', {
    chat_id: targetChatId,
    text: caption,
    parse_mode: 'HTML',
    reply_markup: replyMarkup,
  });
  if (msgFirst.ok) return msgFirst;

  const msgBase = await callTelegramJson('sendMessage', {
    chat_id: targetChatId,
    text: caption,
    parse_mode: 'HTML',
    ...(safeBaseMarkup ? { reply_markup: safeBaseMarkup } : {}),
  });
  if (msgBase.ok) return msgBase;

  return callTelegramJson('sendMessage', {
    chat_id: targetChatId,
    text: stripHtmlTags(caption),
    ...(safeBaseMarkup ? { reply_markup: safeBaseMarkup } : {}),
  });
}

async function forwardReceiptToAdminTelegram(params: {
  order: StarOrder;
  buyerLabel: string;
  previewDataUrl?: string;
  telegramFileId?: string;
  isDocument?: boolean;
  miniAppBaseUrl: string;
  overrideTargetChatId?: string;
}): Promise<TelegramApiResult> {
  const {
    order,
    buyerLabel,
    previewDataUrl,
    telegramFileId,
    isDocument,
    miniAppBaseUrl,
    overrideTargetChatId,
  } = params;

  const buyerProfile = db.users[order.userId];
  const { usernameText, idText } = resolveBuyerUsernameAndId({
    order,
    buyerProfile,
    buyerLabel,
  });
  const modeLine = order.recipientMode === 'gift' ? '🎁 <b>Подарунок</b>' : '📦 <b>Для себе</b>';
  const itemLines = buildOrderReceiptItemLines(order).join('\n');
  const safeNote = order.receiptNote ? order.receiptNote.trim().slice(0, 160) : '';

  const caption =
    `🛒 <b>Нове замовлення Survivor Shop</b>\n\n` +
    `👤 <b>Юз:</b> ${escapeHtml(usernameText)}\n` +
    `🆔 <b>ID:</b> <code>${escapeHtml(idText)}</code>\n` +
    `${modeLine}\n` +
    `🎯 <b>Отримувач:</b> ${escapeHtml(order.recipientUsername)}\n` +
    (order.serviceTargetUrl ? `🔗 <b>Посилання:</b> ${escapeHtml(order.serviceTargetUrl.slice(0, 160))}\n` : '') +
    `\n📋 <b>Замовлення:</b>\n` +
    `${itemLines}\n` +
    `• Банк: ${escapeHtml(order.cardBank)} (${escapeHtml(order.cardNumberMasked)})\n` +
    `• Код: <code>${escapeHtml(order.orderCode)}</code>\n` +
    (safeNote ? `💬 <b>Коментар:</b> ${escapeHtml(safeNote)}\n` : '') +
    `\n💰 <b>Разом: ${formatUahCompact(order.payableUah)}</b>`;

  const baseApproveKeyboard = {
    inline_keyboard: [
      [
        { text: '✅ Подтвердить и выдать', callback_data: `adm_approve:${order.id}` },
        { text: '❌ Отклонить', callback_data: `adm_reject:${order.id}` },
      ],
    ],
  };

  const replyMarkup = {
    inline_keyboard: [
      ...baseApproveKeyboard.inline_keyboard,
      [
        webAppOrCallbackBtn(
          '🛡 Открыть админ-панель (Мини-апп)',
          buildMiniAppUrl(miniAppBaseUrl, { tgChat: ADMIN_CHAT_ID, tab: 'admin' }),
          'adm_queue',
        ),
      ],
    ],
  };

  const targets = overrideTargetChatId ? [overrideTargetChatId] : getReceiptsTargetChatIds();
  let lastResult: TelegramApiResult = { ok: false, description: 'Не задан чат администратора.' };
  let anyOk = false;

  for (const targetChatId of targets) {
    const res = await sendReceiptCardToChat({
      targetChatId,
      caption,
      orderCode: order.orderCode,
      replyMarkup,
      baseApproveKeyboard,
      previewDataUrl,
      telegramFileId,
      isDocument,
    });
    if (res.ok) {
      anyOk = true;
    } else {
      console.error('[receipt-forward]', order.orderCode, targetChatId, res.description || 'unknown error');
    }
    lastResult = res;
  }

  lastReceiptForwardDiag = {
    atMs: Date.now(),
    ok: anyOk,
    orderCode: order.orderCode,
    error: anyOk ? '' : (lastResult.description || 'Не удалось доставить квитанцию в Telegram.'),
  };

  return anyOk ? { ok: true, result: lastResult.result } : lastResult;
}

async function sendPendingReceiptsToAdminChat(targetChatId: string, miniAppBaseUrl: string): Promise<void> {
  const pending = Object.values(db.orders)
    .filter((o) => o.status === 'pending_review')
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 10);

  if (pending.length === 0) {
    await callTelegramJson('sendMessage', {
      chat_id: targetChatId,
      parse_mode: 'HTML',
      text: '✅ <b>Очередь квитанций пуста!</b> Все чеки проверены.',
    });
    return;
  }

  await callTelegramJson('sendMessage', {
    chat_id: targetChatId,
    parse_mode: 'HTML',
    text: `📋 <b>Квитанций в ожидании на проверку: ${pending.length}</b>\nОтправляю фото и кнопки подтверждения 👇`,
  });

  for (const ord of pending) {
    const receipt = await fetchReceiptFromCloud(ord.id);
    const buyer = db.users[ord.userId];
    await forwardReceiptToAdminTelegram({
      order: ord,
      buyerLabel: buyer?.telegramUsername || buyer?.displayName || ord.buyerEmail,
      previewDataUrl: receipt?.previewDataUrl,
      miniAppBaseUrl,
      overrideTargetChatId: targetChatId,
    });
  }
}

// ============================================================================
// TELEGRAM BOT SCREENS (Restored Mini App WebApp Buttons + In-Chat Fallback!)
// ============================================================================

async function sendStartWelcome(params: {
  chatId: string;
  firstName: string;
  refCode?: string;
  miniAppBaseUrl: string;
}): Promise<TelegramApiResult> {
  const { chatId, firstName, refCode, miniAppBaseUrl } = params;
  const openUrl = buildMiniAppUrl(miniAppBaseUrl, { tgChat: chatId, ref: refCode });
  const nftUrl = buildMiniAppUrl(miniAppBaseUrl, { tgChat: chatId, ref: refCode, tab: 'nft' });
  const servicesUrl = buildMiniAppUrl(miniAppBaseUrl, { tgChat: chatId, ref: refCode, tab: 'services' });
  const giftUrl = buildMiniAppUrl(miniAppBaseUrl, { tgChat: chatId, ref: refCode, tab: 'buy', mode: 'gift' });
  const friendsUrl = buildMiniAppUrl(miniAppBaseUrl, { tgChat: chatId, ref: refCode, tab: 'friends' });

  const inlineKeyboard: Array<Array<Record<string, unknown>>> = [
    [webAppOrCallbackBtn('⭐ Открыть магазин (Мини-апп)', openUrl, 'buy_in_bot:self')],
    [
      webAppOrCallbackBtn('🎨 NFT-маркет (108)', nftUrl, 'buy_in_bot:self'),
      webAppOrCallbackBtn('🛠 Услуги (22)', servicesUrl, 'buy_in_bot:self'),
    ],
    [
      webAppOrCallbackBtn('🎁 Купить в подарок', giftUrl, 'buy_in_bot:gift'),
      webAppOrCallbackBtn('👥 Рефералка 2%', friendsUrl, 'show_ref'),
    ],
    [
      { text: '⚡ Купить прямо в чате', callback_data: 'buy_in_bot:self' },
      { text: '💰 Пакеты и цены', callback_data: 'show_prices' },
    ],
    [
      { text: '🛡 Как оплатить', callback_data: 'how_it_works' },
      {
        text: `💬 Поддержка ${db.settings.supportUsername}`,
        url: `https://t.me/${db.settings.supportUsername.replace(/^@/, '')}`,
      },
    ],
  ];

  if (chatId === ADMIN_CHAT_ID) {
    inlineKeyboard.push([
      webAppOrCallbackBtn(
        '🛡 Админ-панель (Мини-апп)',
        buildMiniAppUrl(miniAppBaseUrl, { tgChat: chatId, tab: 'admin' }),
        'adm_stats',
      ),
      { text: '📋 Чеки в чате', callback_data: 'adm_queue' },
    ]);
  }

  const priceStr = db.settings.pricePerStarUah.toFixed(2).replace('.', ',');
  const caption =
    `⭐ <b>Добро пожаловать в Survivor Shop, ${escapeHtml(firstName)}!</b>\n\n` +
    `Покупайте <b>Telegram Stars</b> себе или в подарок на любой аккаунт Telegram — в мини-аппе или прямо в чате, без регистрации и без Google-входа.\n\n` +
    `• <b>Курс:</b> 1 ⭐ = ${priceStr} грн (100 ⭐ = ${round2(100 * db.settings.pricePerStarUah)} грн)\n` +
    `• <b>Оплата:</b> Monobank, ПриватБанк и другие карты Украины\n` +
    `• <b>Рефералка:</b> ${db.settings.referralPercent}% пожизненно на внутренний баланс\n` +
    `• <b>Защита:</b> уникальный код, копейки и проверка чека админом\n\n` +
    (refCode ? `🎁 <i>Активирован реферальный код: <b>${escapeHtml(refCode)}</b></i>\n\n` : '') +
    `Нажмите кнопку магазина ниже, чтобы открыть мини-апп 👇`;

  const banner = loadBannerBuffer();
  const mainResult = banner
    ? await sendTelegramPhotoBuffer({
        chatId,
        buffer: banner,
        filename: 'survivor-shop-banner.jpg',
        mimeType: 'image/jpeg',
        caption,
        replyMarkup: { inline_keyboard: inlineKeyboard },
      })
    : await callTelegramJson('sendMessage', {
        chat_id: chatId,
        text: caption,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: inlineKeyboard },
      });

  if (mainResult.ok) {
    await callTelegramJson('sendMessage', {
      chat_id: chatId,
      text: '👇 Быстрое меню <b>@SurvivorShop_bot</b> закреплено внизу экрана.',
      parse_mode: 'HTML',
      reply_markup: getPersistentReplyKeyboard(chatId),
    });
  }

  return mainResult;
}

async function sendPricesMenu(chatId: string, miniAppBaseUrl: string): Promise<TelegramApiResult> {
  const rate = db.settings.pricePerStarUah;
  const lines = DEFAULT_STAR_PACKAGES.map((stars) => {
    const price = round2(stars * rate).toFixed(2).replace('.', ',');
    const tag = stars === 500 ? ' <i>(хит)</i>' : stars === 5000 ? ' <i>(скидка за объём)</i>' : '';
    return `• <b>${stars.toLocaleString('ru-RU')} ⭐</b> — ${price} грн${tag}`;
  }).join('\n');

  const text =
    `💰 <b>Актуальные пакеты Telegram Stars</b>\n` +
    `Базовый курс: <b>1 ⭐ = ${rate.toFixed(2).replace('.', ',')} грн</b>\n\n` +
    `${lines}\n\n` +
    `Выберите пакет ниже, чтобы сразу открыть оформление в мини-аппе 👇`;

  return callTelegramJson('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [
          webAppOrCallbackBtn(
            `50 ⭐ · ${round2(50 * rate).toFixed(2)} грн`,
            buildMiniAppUrl(miniAppBaseUrl, { tgChat: chatId, tab: 'buy', stars: 50 }),
            'pkg:self:50',
          ),
          webAppOrCallbackBtn(
            `100 ⭐ · ${round2(100 * rate).toFixed(2)} грн`,
            buildMiniAppUrl(miniAppBaseUrl, { tgChat: chatId, tab: 'buy', stars: 100 }),
            'pkg:self:100',
          ),
        ],
        [
          webAppOrCallbackBtn(
            `250 ⭐ · ${round2(250 * rate).toFixed(2)} грн`,
            buildMiniAppUrl(miniAppBaseUrl, { tgChat: chatId, tab: 'buy', stars: 250 }),
            'pkg:self:250',
          ),
          webAppOrCallbackBtn(
            `500 ⭐ · ${round2(500 * rate).toFixed(2)} грн`,
            buildMiniAppUrl(miniAppBaseUrl, { tgChat: chatId, tab: 'buy', stars: 500 }),
            'pkg:self:500',
          ),
        ],
        [
          webAppOrCallbackBtn(
            `1 000 ⭐ · ${round2(1000 * rate).toFixed(2)} грн`,
            buildMiniAppUrl(miniAppBaseUrl, { tgChat: chatId, tab: 'buy', stars: 1000 }),
            'pkg:self:1000',
          ),
          webAppOrCallbackBtn(
            `5 000 ⭐ · ${round2(5000 * rate).toFixed(2)} грн`,
            buildMiniAppUrl(miniAppBaseUrl, { tgChat: chatId, tab: 'buy', stars: 5000 }),
            'pkg:self:5000',
          ),
        ],
        [{ text: '⚡ Купить прямо в чате (без мини-аппа)', callback_data: 'buy_in_bot:self' }],
      ],
    },
  });
}

async function sendInBotPackagePicker(chatId: string, mode: 'self' | 'gift', miniAppBaseUrl: string): Promise<void> {
  const rate = db.settings.pricePerStarUah;
  await callTelegramJson('sendMessage', {
    chat_id: chatId,
    parse_mode: 'HTML',
    text:
      mode === 'gift'
        ? '🎁 <b>Покупка Telegram Stars в подарок</b>\nВыберите пакет для друга или откройте мини-апп:'
        : '⭐ <b>Покупка Telegram Stars</b>\nВыберите пакет прямо в чате или откройте мини-апп:',
    reply_markup: {
      inline_keyboard: [
        [
          webAppOrCallbackBtn(
            '⭐ Открыть Survivor Shop (Мини-апп)',
            buildMiniAppUrl(miniAppBaseUrl, { tgChat: chatId, tab: 'buy', mode }),
            `pkg:${mode}:100`,
          ),
        ],
        [
          { text: `50 ⭐ · ${round2(50 * rate).toFixed(2)} грн`, callback_data: `pkg:${mode}:50` },
          { text: `100 ⭐ · ${round2(100 * rate).toFixed(2)} грн`, callback_data: `pkg:${mode}:100` },
        ],
        [
          { text: `250 ⭐ · ${round2(250 * rate).toFixed(2)} грн`, callback_data: `pkg:${mode}:250` },
          { text: `500 ⭐ · ${round2(500 * rate).toFixed(2)} грн`, callback_data: `pkg:${mode}:500` },
        ],
        [
          { text: `1 000 ⭐ · ${round2(1000 * rate).toFixed(2)} грн`, callback_data: `pkg:${mode}:1000` },
          { text: `5 000 ⭐ · ${round2(5000 * rate).toFixed(2)} грн`, callback_data: `pkg:${mode}:5000` },
        ],
        [{ text: '✏️ Своё количество (50–50 000 ⭐)', callback_data: `custom_stars:${mode}` }],
      ],
    },
  });
}

async function createInBotOrderInvoice(params: {
  chatId: string;
  user: UserProfile;
  starsAmount: number;
  mode: 'self' | 'gift';
  recipientUsername: string;
}): Promise<void> {
  const { chatId, user, starsAmount, mode, recipientUsername } = params;
  const activeCard = db.cards.find((c) => c.isActive) || db.cards[0];
  if (!activeCard) {
    await callTelegramJson('sendMessage', {
      chat_id: chatId,
      text: 'Сейчас нет активных карт для оплаты. Напишите в поддержку ' + db.settings.supportUsername,
    });
    return;
  }

  const now = Date.now();
  const orderId = `ord_${crypto.randomBytes(6).toString('hex')}`;
  const orderCode = generateOrderCode();
  const discountPercent = computeVolumeDiscount(starsAmount, db.settings.volumeDiscounts);
  const baseTotalUah = round2(starsAmount * db.settings.pricePerStarUah * (1 - discountPercent / 100));
  const uniqueKopecks = generateUniqueKopecks();
  const payableUah = round2(baseTotalUah + uniqueKopecks);
  const expiresAtMs = now + db.settings.orderTimeoutMinutes * 60 * 1000;

  const order: StarOrder = {
    id: orderId,
    orderCode,
    userId: user.uid,
    buyerEmail: user.telegramUsername || `tg_${chatId}`,
    buyerTelegramChatId: chatId,
    recipientMode: mode,
    recipientUsername,
    starsAmount,
    pricePerStarUah: db.settings.pricePerStarUah,
    discountPercent,
    baseTotalUah,
    bonusUsedUah: 0,
    uniqueKopecks,
    payableUah,
    cardId: activeCard.id,
    cardBank: activeCard.bankName,
    cardNumberMasked: maskCardNumber(activeCard.cardNumber),
    status: 'awaiting_payment',
    receiptHash: '',
    receiptFileName: '',
    receiptNote: '',
    bankVerifiedByAdmin: false,
    adminNote: '',
    referrerUid: user.referredByUid || '',
    referralBonusUah: 0,
    expiresAtMs,
    source: 'bot',
    createdAt: now,
    updatedAt: now,
  };

  db.orders[orderId] = order;
  saveDatabase();

  botSessions.set(chatId, {
    step: 'await_receipt',
    mode,
    starsAmount,
    recipientUsername,
    orderId,
    orderCode,
    expiresAtMs,
    updatedAtMs: now,
  });

  recordBotActivity(
    'order',
    `Заказ в боте ${orderCode}: ${starsAmount} ⭐ для ${recipientUsername} (${payableUah.toFixed(2)} грн)`,
  );

  await callTelegramJson('sendMessage', {
    chat_id: chatId,
    parse_mode: 'HTML',
    text:
      `💳 <b>Заказ ${escapeHtml(orderCode)} создан!</b>\n\n` +
      `• <b>Пакет:</b> ${starsAmount.toLocaleString('ru-RU')} ⭐ (${mode === 'gift' ? 'В подарок 🎁' : 'Себе'})\n` +
      `• <b>Получатель:</b> ${escapeHtml(recipientUsername)}\n` +
      `• <b>Точная сумма к оплате:</b> <code>${payableUah.toFixed(2)}</code> грн <i>(с уникальными копейками)</i>\n` +
      `• <b>Банк:</b> ${escapeHtml(activeCard.bankName)}\n` +
      `• <b>Карта:</b> <code>${escapeHtml(activeCard.cardNumber)}</code>\n` +
      `• <b>Получатель карты:</b> ${escapeHtml(activeCard.cardHolder)}\n` +
      `• <b>Комментарий к переводу:</b> <code>${escapeHtml(orderCode)}</code>\n\n` +
      `⏱ <b>Время на оплату:</b> ${db.settings.orderTimeoutMinutes} минут.\n\n` +
      `📸 <b>После оплаты отправьте скриншот квитанции фото-сообщением прямо сюда в чат!</b>`,
    reply_markup: {
      inline_keyboard: [[{ text: '❌ Отменить заказ', callback_data: `cancel_bot_order:${orderId}` }]],
    },
  });
}

async function sendReferralCabinet(chatId: string, user: UserProfile, miniAppBaseUrl: string): Promise<void> {
  const personalRefLink = `https://t.me/${BOT_USERNAME}?start=ref_${user.referralCode}`;
  const invitedCount = Object.values(db.users).filter((u) => u.referredByUid === user.uid).length;

  await callTelegramJson('sendMessage', {
    chat_id: chatId,
    parse_mode: 'HTML',
    text:
      `👥 <b>Реферальная программа Survivor Shop — ${db.settings.referralPercent}% пожизненно</b>\n\n` +
      `Приглашайте друзей и получайте <b>${db.settings.referralPercent}%</b> с каждой их покупки Stars на внутренний баланс!\n\n` +
      `• <b>Приглашено друзей:</b> ${invitedCount}\n` +
      `• <b>Бонусный баланс:</b> <b>${user.bonusBalanceUah.toFixed(2)} грн</b>\n` +
      `• <b>Всего заработано:</b> ${user.totalReferralEarnedUah.toFixed(2)} грн\n\n` +
      `🔗 <b>Ваша ссылка:</b>\n<code>${escapeHtml(personalRefLink)}</code>`,
    reply_markup: {
      inline_keyboard: [
        [
          webAppOrCallbackBtn(
            '👥 Открыть реферальный кабинет (Мини-апп)',
            buildMiniAppUrl(miniAppBaseUrl, { tgChat: chatId, tab: 'friends' }),
            'buy_in_bot:self',
          ),
        ],
        [
          {
            text: '📤 Поделиться с другом',
            url: `https://t.me/share/url?url=${encodeURIComponent(personalRefLink)}&text=${encodeURIComponent('Покупай Telegram Stars выгодно в Survivor Shop!')}`,
          },
        ],
      ],
    },
  });
}

async function sendUserOrders(chatId: string, user: UserProfile, miniAppBaseUrl: string): Promise<void> {
  const userOrders = Object.values(db.orders)
    .filter((o) => o.userId === user.uid || o.buyerTelegramChatId === chatId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 8);

  const statusEmoji: Record<OrderStatus, string> = {
    awaiting_payment: '💳 Ожидает оплату',
    pending_review: '⏳ В ожидании на проверку',
    completed: '✅ Выполнен',
    rejected: '❌ Отклонён',
    expired: '⌛ Истёк',
    cancelled: '🚫 Отменён',
  };

  const listText =
    userOrders.length === 0
      ? 'У вас пока нет заказов. Откройте мини-апп или выберите пакет прямо в чате ⭐'
      : userOrders
          .map(
            (o) =>
              `• <code>${escapeHtml(o.orderCode)}</code> — <b>${escapeHtml(getServerOrderItemLabel(o))}</b> (${o.payableUah.toFixed(2)} грн) → ${escapeHtml(o.recipientUsername)} · ${statusEmoji[o.status]}`,
          )
          .join('\n');

  await callTelegramJson('sendMessage', {
    chat_id: chatId,
    parse_mode: 'HTML',
    text: `📦 <b>Ваши заказы в Survivor Shop</b>\n\n${listText}`,
    reply_markup: {
      inline_keyboard: [
        [
          webAppOrCallbackBtn(
            '📦 Открыть заказы в мини-аппе',
            buildMiniAppUrl(miniAppBaseUrl, { tgChat: chatId, tab: 'orders' }),
            'buy_in_bot:self',
          ),
        ],
      ],
    },
  });
}

async function sendAdminMenuInTelegram(chatId: string, miniAppBaseUrl: string): Promise<void> {
  if (chatId !== ADMIN_CHAT_ID) return;
  const allOrders = Object.values(db.orders);
  const pendingCount = allOrders.filter((o) => o.status === 'pending_review').length;
  const completed = allOrders.filter((o) => o.status === 'completed');
  const revenue = round2(completed.reduce((s, o) => s + o.baseTotalUah, 0));
  const starsSold = completed.reduce((s, o) => s + o.starsAmount, 0);
  const linkedSubs = Object.values(db.users).filter((u) => isValidChatId(u.telegramChatId)).length;

  await callTelegramJson('sendMessage', {
    chat_id: chatId,
    parse_mode: 'HTML',
    text:
      `🛡 <b>Админ-меню @${escapeHtml(BOT_USERNAME)}</b>\n\n` +
      `• <b>Режим бота:</b> ${botTransportMode === 'polling' ? '🟢 Long Polling' : botTransportMode === 'webhook' ? '🟢 Webhook' : '⚪ Остановлен'}\n` +
      `• <b>Пользователей с Telegram:</b> ${linkedSubs}\n` +
      `• <b>Чеков на проверке:</b> <b>${pendingCount}</b>\n` +
      `• <b>Выполнено заказов:</b> ${completed.length} (${starsSold.toLocaleString('ru-RU')} ⭐ · ${revenue.toFixed(2)} грн)\n` +
      `• <b>Авто-напоминания «Мы скучаем»:</b> ${db.autoReminder.enabled ? `✅ вкл (${db.autoReminder.inactivityDays}+ дн., отправлено ${db.autoReminder.totalAutoSent})` : '⏸ пауза'}`,
    reply_markup: {
      inline_keyboard: [
        [
          webAppOrCallbackBtn(
            '🛡 Открыть Админ-панель (Мини-апп)',
            buildMiniAppUrl(miniAppBaseUrl, { tgChat: ADMIN_CHAT_ID, tab: 'admin' }),
            'adm_queue',
          ),
        ],
        [{ text: `📋 Очередь чеков в чате (${pendingCount})`, callback_data: 'adm_queue' }],
        [
          { text: '💌 «Мы скучаем» сейчас', callback_data: 'adm_remind_now' },
          { text: '📣 Рассылка всем', callback_data: 'adm_broadcast_start' },
        ],
        [{ text: '🔄 Обновить статистику', callback_data: 'adm_stats' }],
      ],
    },
  });
}

async function runAutoReminderCycle(miniAppBaseUrl: string): Promise<{ sent: number; failed: number }> {
  const cfg = db.autoReminder;
  if (!cfg.enabled || !getBotToken()) {
    return { sent: 0, failed: 0 };
  }
  const now = Date.now();
  const inactivityMs = cfg.inactivityDays * 24 * 60 * 60 * 1000;
  const cooldownMs = cfg.cooldownDays * 24 * 60 * 60 * 1000;
  cfg.lastRunAtMs = now;

  const eligible = Object.values(db.users).filter((u) => {
    if (u.isBlocked || !isValidChatId(u.telegramChatId) || u.telegramChatId === ADMIN_CHAT_ID) {
      return false;
    }
    const refActivity = Math.max(u.lastPurchaseAtMs || 0, u.updatedAt || u.createdAt || 0);
    const inactiveEnough =
      cfg.inactivityDays === 0 ||
      (u.lastPurchaseAtMs === 0 ? now - refActivity >= inactivityMs : now - u.lastPurchaseAtMs >= inactivityMs);
    const cooledDown = !u.lastReminderSentAtMs || now - u.lastReminderSentAtMs >= cooldownMs;
    return inactiveEnough && cooledDown;
  });

  if (eligible.length === 0) {
    saveDatabase();
    return { sent: 0, failed: 0 };
  }

  const banner = cfg.withBanner ? loadBannerBuffer() : null;
  const customText = cfg.customMessage.trim().slice(0, 700);
  let sent = 0;
  let failed = 0;

  for (let i = 0; i < Math.min(eligible.length, 50); i++) {
    const user = eligible[i];
    const name = user.displayName || user.telegramUsername || 'друг';
    const messageText = customText
      ? escapeHtml(customText)
      : RE_ENGAGEMENT_TEMPLATES[(cfg.totalAutoSent + i) % RE_ENGAGEMENT_TEMPLATES.length](name);

    const replyMarkup = {
      inline_keyboard: [
        [
          webAppOrCallbackBtn(
            '⭐ Открыть Survivor Shop',
            buildMiniAppUrl(miniAppBaseUrl, { tgChat: user.telegramChatId, tab: 'buy' }),
            'buy_in_bot:self',
          ),
        ],
      ],
    };

    try {
      const result = banner
        ? await sendTelegramPhotoBuffer({
            chatId: user.telegramChatId,
            buffer: banner,
            filename: 'survivor-shop-reminder.jpg',
            mimeType: 'image/jpeg',
            caption: messageText,
            replyMarkup,
          })
        : await callTelegramJson('sendMessage', {
            chat_id: user.telegramChatId,
            text: messageText,
            parse_mode: 'HTML',
            reply_markup: replyMarkup,
          });

      if (result.ok) {
        sent++;
        cfg.totalAutoSent++;
        user.lastReminderSentAtMs = now;
        cfg.recentLogs.unshift({ sentAtMs: now, chatId: user.telegramChatId, name, ok: true });
      } else {
        failed++;
        cfg.recentLogs.unshift({ sentAtMs: now, chatId: user.telegramChatId, name, ok: false });
      }
    } catch {
      failed++;
    }
    if (cfg.recentLogs.length > 25) cfg.recentLogs.length = 25;
    await new Promise((r) => setTimeout(r, 50));
  }

  saveDatabase();
  if (sent > 0) {
    recordBotActivity('reminder', `Авто-напоминания «Мы скучаем»: отправлено ${sent}, ошибок ${failed}`);
  }
  return { sent, failed };
}

// ============================================================================
// UNIFIED TELEGRAM UPDATE PROCESSOR
// ============================================================================

interface TelegramUpdate {
  update_id?: number;
  message?: {
    message_id?: number;
    chat?: { id?: number };
    from?: { id?: number; username?: string; first_name?: string };
    text?: string;
    caption?: string;
    photo?: Array<{ file_id: string; file_unique_id: string }>;
    document?: { file_id: string; file_unique_id: string; mime_type?: string };
  };
  callback_query?: {
    id?: string;
    data?: string;
    from?: { id?: number; username?: string; first_name?: string };
    message?: {
      message_id?: number;
      chat?: { id?: number };
      caption?: string;
      text?: string;
    };
  };
}

async function processTelegramUpdate(update: TelegramUpdate, miniAppBaseUrl: string): Promise<void> {
  // 1. Callback queries
  if (update.callback_query?.id) {
    const cb = update.callback_query;
    const fromId = cb.from?.id ? String(cb.from.id) : '';
    const chatId = cb.message?.chat?.id ? String(cb.message.chat.id) : fromId;
    const data = String(cb.data || '');

    if (!chatId || !isValidTargetChatId(chatId)) {
      await callTelegramJson('answerCallbackQuery', { callback_query_id: cb.id });
      return;
    }

    const user = isValidChatId(fromId)
      ? ensureUserInDb({
          uid: `tg_${fromId}`,
          displayName: cb.from?.first_name || 'Пользователь',
          telegramUsername: cb.from?.username ? `@${cb.from.username}` : '',
          telegramChatId: fromId,
        })
      : ensureUserInDb({
          uid: `tg_${chatId}`,
          displayName: cb.from?.first_name || 'Пользователь',
          telegramUsername: cb.from?.username ? `@${cb.from.username}` : '',
          telegramChatId: isValidChatId(chatId) ? chatId : '',
        });

    if (data.startsWith('adm_')) {
      const allowedAdminChats = new Set(getReceiptsTargetChatIds());
      if (fromId !== ADMIN_CHAT_ID || !allowedAdminChats.has(chatId)) {
        await callTelegramJson('answerCallbackQuery', {
          callback_query_id: cb.id,
          text: 'Доступ разрешён только администратору.',
          show_alert: true,
        });
        return;
      }

      if (data === 'adm_stats') {
        await callTelegramJson('answerCallbackQuery', { callback_query_id: cb.id });
        await sendAdminMenuInTelegram(chatId, miniAppBaseUrl);
        return;
      }

      if (data === 'adm_queue') {
        await callTelegramJson('answerCallbackQuery', { callback_query_id: cb.id, text: 'Загружаем чеки...' });
        await sendPendingReceiptsToAdminChat(chatId, miniAppBaseUrl);
        return;
      }

      if (data === 'adm_broadcast_start') {
        await callTelegramJson('answerCallbackQuery', { callback_query_id: cb.id });
        botSessions.set(ADMIN_CHAT_ID, {
          step: 'await_admin_broadcast',
          mode: 'self',
          starsAmount: 0,
          updatedAtMs: Date.now(),
        });
        await callTelegramJson('sendMessage', {
          chat_id: ADMIN_CHAT_ID,
          parse_mode: 'HTML',
          text: '📣 <b>Отправьте текст или фото с подписью</b> для рассылки всем подписчикам бота.',
          reply_markup: {
            inline_keyboard: [[{ text: '❌ Отмена', callback_data: 'adm_broadcast_cancel' }]],
          },
        });
        return;
      }

      if (data === 'adm_broadcast_cancel') {
        botSessions.delete(ADMIN_CHAT_ID);
        await callTelegramJson('answerCallbackQuery', { callback_query_id: cb.id, text: 'Отменено' });
        return;
      }

      if (data === 'adm_remind_now') {
        await callTelegramJson('answerCallbackQuery', { callback_query_id: cb.id, text: 'Запускаем...' });
        const prev = db.autoReminder.enabled;
        db.autoReminder.enabled = true;
        const result = await runAutoReminderCycle(miniAppBaseUrl);
        db.autoReminder.enabled = prev;
        saveDatabase();
        await callTelegramJson('sendMessage', {
          chat_id: chatId,
          parse_mode: 'HTML',
          text: `💌 <b>Рассылка «Мы скучаем» завершена:</b> отправлено <b>${result.sent}</b>, ошибок <b>${result.failed}</b>.`,
        });
        return;
      }

      if (data.startsWith('adm_approve:') || data.startsWith('adm_reject:')) {
        const isApprove = data.startsWith('adm_approve:');
        const orderId = data.slice(isApprove ? 'adm_approve:'.length : 'adm_reject:'.length).trim();
        const res = isApprove
          ? await resolveOrderApproval({
              orderId,
              adminNote: 'Подтверждено в Telegram',
              bankVerified: true,
              via: 'telegram',
              miniAppBaseUrl,
            })
          : await resolveOrderRejection({
              orderId,
              reason: 'Платёж не подтверждён в банковской выписке',
              via: 'telegram',
              miniAppBaseUrl,
            });

        await callTelegramJson('answerCallbackQuery', {
          callback_query_id: cb.id,
          text: res.ok
            ? isApprove
              ? `✅ Заказ ${res.order?.orderCode} подтверждён!`
              : `❌ Заказ ${res.order?.orderCode} отклонён`
            : res.error || 'Ошибка обработки',
          show_alert: !res.ok,
        });

        if (res.ok && cb.message?.message_id) {
          const stamp = isApprove
            ? '\n\n✅ <b>ПОДТВЕРЖДЕНО АДМИНОМ</b> (синхронизировано с мини-аппом)'
            : '\n\n❌ <b>ОТКЛОНЕНО АДМИНОМ</b> (синхронизировано с мини-аппом)';
          if (cb.message.caption) {
            await callTelegramJson('editMessageCaption', {
              chat_id: chatId,
              message_id: cb.message.message_id,
              caption: `${escapeHtml(cb.message.caption.slice(0, 880))}${stamp}`,
              parse_mode: 'HTML',
              reply_markup: { inline_keyboard: [] },
            });
          } else if (cb.message.text) {
            await callTelegramJson('editMessageText', {
              chat_id: chatId,
              message_id: cb.message.message_id,
              text: `${escapeHtml(cb.message.text.slice(0, 3500))}${stamp}`,
              parse_mode: 'HTML',
              reply_markup: { inline_keyboard: [] },
            });
          }
        }
        return;
      }
    }

    await callTelegramJson('answerCallbackQuery', { callback_query_id: cb.id });

    if (data === 'show_prices') {
      await sendPricesMenu(chatId, miniAppBaseUrl);
    } else if (data === 'show_ref') {
      await sendReferralCabinet(chatId, user, miniAppBaseUrl);
    } else if (data === 'show_orders') {
      await sendUserOrders(chatId, user, miniAppBaseUrl);
    } else if (data === 'how_it_works') {
      await callTelegramJson('sendMessage', {
        chat_id: chatId,
        parse_mode: 'HTML',
        text:
          `🛡 <b>Как безопасно купить Stars в Survivor Shop</b>\n\n` +
          `1️⃣ Откройте мини-апп и выберите пакет (себе или в подарок другу).\n` +
          `2️⃣ Переведите точную сумму с копейками на карту банка Украины и укажите код заказа (например <code>SRV-8K2P1</code>) в комментарии.\n` +
          `3️⃣ Загрузите скриншот квитанции в мини-аппе (или отправьте фото прямо сюда).\n` +
          `4️⃣ Админ ${escapeHtml(db.settings.supportUsername)} проверит поступление и отправит Stars через Fragment.`,
        reply_markup: {
          inline_keyboard: [
            [
              webAppOrCallbackBtn(
                '⭐ Открыть Survivor Shop',
                buildMiniAppUrl(miniAppBaseUrl, { tgChat: chatId, tab: 'buy' }),
                'buy_in_bot:self',
              ),
            ],
          ],
        },
      });
    } else if (data === 'buy_in_bot:self' || data === 'buy_in_bot:gift') {
      await sendInBotPackagePicker(chatId, data.endsWith(':gift') ? 'gift' : 'self', miniAppBaseUrl);
    } else if (data === 'custom_stars:self' || data === 'custom_stars:gift') {
      botSessions.set(chatId, {
        step: 'await_custom_stars',
        mode: data.endsWith(':gift') ? 'gift' : 'self',
        starsAmount: 0,
        updatedAtMs: Date.now(),
      });
      await callTelegramJson('sendMessage', {
        chat_id: chatId,
        text: '✏️ Введите нужное количество Telegram Stars (целое число от 50 до 50 000):',
      });
    } else if (data.startsWith('pkg:')) {
      const [, modeRaw, starsRaw] = data.split(':');
      const mode: 'self' | 'gift' = modeRaw === 'gift' ? 'gift' : 'self';
      const starsAmount = Number(starsRaw);
      if (!Number.isFinite(starsAmount) || starsAmount < 50 || starsAmount > 50000) return;

      if (mode === 'self' && user.telegramUsername) {
        await createInBotOrderInvoice({
          chatId,
          user,
          starsAmount,
          mode: 'self',
          recipientUsername: user.telegramUsername,
        });
      } else {
        botSessions.set(chatId, {
          step: 'await_username',
          mode,
          starsAmount,
          updatedAtMs: Date.now(),
        });
        await callTelegramJson('sendMessage', {
          chat_id: chatId,
          parse_mode: 'HTML',
          text: `Отправьте в ответ <b>ник получателя в Telegram</b> (например <code>@friend_name</code>):`,
        });
      }
    } else if (data.startsWith('cancel_bot_order:')) {
      const orderId = data.slice('cancel_bot_order:'.length).trim();
      const ord = db.orders[orderId];
      if (ord && ord.userId === user.uid && ord.status === 'awaiting_payment') {
        ord.status = 'cancelled';
        ord.updatedAt = Date.now();
        saveDatabase();
      }
      botSessions.delete(chatId);
      await callTelegramJson('sendMessage', { chat_id: chatId, text: 'Заказ отменён.' });
    }
    return;
  }

  // 2. Regular messages
  const msg = update.message;
  const chatId = msg?.chat?.id ? String(msg.chat.id) : '';
  const fromId = msg?.from?.id ? String(msg.from.id) : '';
  const text = (msg?.text || '').trim();

  // Admin commands allowed both in Admin DM and in an Admin Group chat
  if (fromId === ADMIN_CHAT_ID && isValidTargetChatId(chatId)) {
    if (text.startsWith('/setreceiptchat')) {
      db.adminReceiptsChatId = chatId === ADMIN_CHAT_ID ? '' : chatId;
      saveDatabase();
      await callTelegramJson('sendMessage', {
        chat_id: chatId,
        parse_mode: 'HTML',
        text:
          chatId === ADMIN_CHAT_ID
            ? '✅ Квитанции будут приходить в ваш личный чат с ботом.'
            : `✅ <b>Чат подключён для квитанций!</b>\nТеперь все новые квитанции с фото и кнопками проверки будут приходить сюда (ID <code>${escapeHtml(chatId)}</code>) и в личку админу.`,
      });
      return;
    }
    if (text.startsWith('/resetreceiptchat')) {
      db.adminReceiptsChatId = '';
      saveDatabase();
      await callTelegramJson('sendMessage', {
        chat_id: chatId,
        parse_mode: 'HTML',
        text: '✅ Дополнительный чат квитанций отключён. Квитанции приходят в личный чат админа с ботом.',
      });
      return;
    }
    if (text.startsWith('/receipts') || text.startsWith('/checks') || text === '📋 Квитанции на проверку') {
      await sendPendingReceiptsToAdminChat(chatId, miniAppBaseUrl);
      return;
    }
  }

  if (!chatId || !isValidChatId(chatId)) return;

  const firstName = (msg?.from?.first_name || 'друг').slice(0, 60);
  const username = msg?.from?.username ? `@${msg.from.username}` : '';

  const argRef = text.startsWith('/start') ? (text.split(/\s+/)[1] || '').replace(/^ref_/i, '') : '';
  const user = ensureUserInDb({
    uid: `tg_${chatId}`,
    displayName: firstName,
    telegramUsername: username,
    telegramChatId: chatId,
    refCode: argRef,
  });

  const currentSess = botSessions.get(chatId);

  // Admin broadcast step
  if (chatId === ADMIN_CHAT_ID && currentSess?.step === 'await_admin_broadcast' && !text.startsWith('/')) {
    botSessions.delete(ADMIN_CHAT_ID);
    const photoArr = msg?.photo;
    const hasPhoto = Array.isArray(photoArr) && photoArr.length > 0;
    const content = (hasPhoto ? msg?.caption || '' : text).trim().slice(0, 800);
    if (!content && !hasPhoto) return;

    const targets = Object.values(db.users).filter(
      (u) => !u.isBlocked && isValidChatId(u.telegramChatId) && u.telegramChatId !== ADMIN_CHAT_ID,
    );
    let sent = 0;
    let failed = 0;
    for (const target of targets) {
      const markup = {
        inline_keyboard: [
          [
            webAppOrCallbackBtn(
              '⭐ Открыть Survivor Shop',
              buildMiniAppUrl(miniAppBaseUrl, { tgChat: target.telegramChatId }),
              'buy_in_bot:self',
            ),
          ],
        ],
      };
      const res = hasPhoto
        ? await callTelegramJson('sendPhoto', {
            chat_id: target.telegramChatId,
            photo: photoArr![photoArr!.length - 1].file_id,
            caption: escapeHtml(content),
            parse_mode: 'HTML',
            reply_markup: markup,
          })
        : await callTelegramJson('sendMessage', {
            chat_id: target.telegramChatId,
            text: escapeHtml(content),
            parse_mode: 'HTML',
            reply_markup: markup,
          });
      if (res.ok) sent++;
      else failed++;
      await new Promise((r) => setTimeout(r, 45));
    }
    await callTelegramJson('sendMessage', {
      chat_id: ADMIN_CHAT_ID,
      parse_mode: 'HTML',
      text: `📣 <b>Рассылка завершена:</b> доставлено <b>${sent}</b>, ошибок <b>${failed}</b>.`,
    });
    return;
  }

  // Receipt photo upload in bot
  const photoArray = msg?.photo;
  const hasPhoto = Array.isArray(photoArray) && photoArray.length > 0;
  const hasImageDoc = Boolean(msg?.document?.file_id && msg.document.mime_type?.startsWith('image/'));
  if (hasPhoto || hasImageDoc) {
    let targetOrderId =
      currentSess && currentSess.step === 'await_receipt' && currentSess.orderId
        ? currentSess.orderId
        : '';

    // Also allow submitting a receipt directly in bot chat for an active order created inside the Mini App
    // Match by explicit order code in caption (SRV-XXXXX), userId, buyerTelegramChatId, or @username
    const captionText = (msg?.caption || '').trim();
    const captionCodeMatch = captionText.match(/\bSRV-[A-Z0-9]{4,8}\b/i);
    if (!targetOrderId && captionCodeMatch) {
      const wantedCode = captionCodeMatch[0].toUpperCase();
      const byCode = Object.values(db.orders).find(
        (o) => o.orderCode.toUpperCase() === wantedCode && o.status === 'awaiting_payment',
      );
      if (byCode) {
        targetOrderId = byCode.id;
      }
    }

    if (!targetOrderId) {
      const lowerUser = username.toLowerCase();
      const latestUnpaid = Object.values(db.orders)
        .filter(
          (o) =>
            o.status === 'awaiting_payment' &&
            (o.userId === user.uid ||
              o.buyerTelegramChatId === chatId ||
              (lowerUser &&
                (o.recipientUsername.toLowerCase() === lowerUser ||
                  o.buyerEmail.toLowerCase() === lowerUser))),
        )
        .sort((a, b) => b.createdAt - a.createdAt)[0];
      if (latestUnpaid) {
        targetOrderId = latestUnpaid.id;
      }
    }

    const fileId = hasPhoto ? photoArray![photoArray!.length - 1].file_id : msg!.document!.file_id;
    const uniqueId = hasPhoto
      ? photoArray![photoArray!.length - 1].file_unique_id
      : msg!.document!.file_unique_id;

    // Even if user has no open awaiting_payment order in DB, forward their screenshot directly to Admin chat
    // so no customer payment receipt is ever dropped.
    if (!targetOrderId) {
      const { usernameText, idText } = resolveBuyerUsernameAndId({
        buyerProfile: user,
        buyerLabel: username || firstName,
        explicitChatId: chatId,
      });
      const buyerLabel = usernameText;
      const directCaption =
        `🛒 <b>Квитанція Survivor Shop (у чаті бота)</b>\n\n` +
        `👤 <b>Юз:</b> ${escapeHtml(usernameText)}\n` +
        `🆔 <b>ID:</b> <code>${escapeHtml(idText)}</code>\n` +
        (captionText ? `💬 <b>Коментар / код:</b> ${escapeHtml(captionText.slice(0, 240))}\n` : '') +
        `\nℹ️ Активне замовлення в базі не знайдено — звірте переказ вручну.`;

      const directMarkup = {
        inline_keyboard: [
          [
            webAppOrCallbackBtn(
              '🛡 Открыть админ-панель (Мини-апп)',
              buildMiniAppUrl(miniAppBaseUrl, { tgChat: ADMIN_CHAT_ID, tab: 'admin' }),
              'adm_queue',
            ),
          ],
        ],
      };

      const targets = getReceiptsTargetChatIds();
      let delivered = false;
      for (const targetChatId of targets) {
        const res = await sendReceiptCardToChat({
          targetChatId,
          caption: directCaption,
          orderCode: `DIRECT-${chatId}`,
          replyMarkup: directMarkup,
          baseApproveKeyboard: { inline_keyboard: [] },
          telegramFileId: fileId,
          isDocument: !hasPhoto,
        });
        if (res.ok) delivered = true;
      }

      await callTelegramJson('sendMessage', {
        chat_id: chatId,
        parse_mode: 'HTML',
        text: delivered
          ? `⏳ <b>Квитанция отправлена администратору — в ожидании на проверку</b>\n\nЕсли вы оформляли заказ в мини-аппе, можете также написать сюда код заказа (например <code>SRV-XXXXX</code>).`
          : '📸 Квитанция получена. Для ускорения проверки убедитесь, что вы создали заказ в мини-аппе или напишите администратору.',
      });
      recordBotActivity(
        'receipt',
        `Прямая квитанция в бот от ${buyerLabel} (ID ${chatId}) · админ: ${delivered ? 'доставлена' : 'ошибка'}`,
      );
      return;
    }

    const order = db.orders[targetOrderId];
    if (!order || order.status !== 'awaiting_payment') {
      botSessions.delete(chatId);
      return;
    }
    if (Date.now() > order.expiresAtMs) {
      order.status = 'expired';
      order.updatedAt = Date.now();
      saveDatabase();
      botSessions.delete(chatId);
      await callTelegramJson('sendMessage', {
        chat_id: chatId,
        text: '⏱ Время оплаты этого заказа истекло. Создайте новый заказ.',
      });
      return;
    }
    const hash = crypto.createHash('sha256').update(`tg_file:${uniqueId}`).digest('hex');

    if (db.fingerprints[hash]) {
      await callTelegramJson('sendMessage', {
        chat_id: chatId,
        text: '⚠️ Этот скриншот квитанции уже использовался для другого заказа.',
      });
      return;
    }

    const now = Date.now();
    db.fingerprints[hash] = { hash, orderId: order.id, userId: user.uid, createdAt: now };

    // Also store a preview copy in db.receipts so the Web Admin Panel displays receipts sent via bot chat
    try {
      const previewFileId =
        hasPhoto && photoArray!.length > 1
          ? photoArray![Math.min(photoArray!.length - 1, 2)].file_id
          : fileId;
      const fileRes = await callTelegramJson('getFile', { file_id: previewFileId });
      const filePath = (fileRes.result as { file_path?: string } | undefined)?.file_path;
      if (filePath && getBotToken()) {
        const imgResp = await fetch(`https://api.telegram.org/file/bot${getBotToken()}/${filePath}`);
        if (imgResp.ok) {
          const buf = Buffer.from(await imgResp.arrayBuffer());
          if (buf.length > 0 && buf.length <= 650000) {
            const mime = (imgResp.headers.get('content-type') || 'image/jpeg').split(';')[0];
            const safeMime = /^image\/(jpeg|png|webp)$/.test(mime) ? mime : 'image/jpeg';
            db.receipts[order.id] = {
              orderId: order.id,
              userId: user.uid,
              receiptHash: hash,
              previewDataUrl: `data:${safeMime};base64,${buf.toString('base64')}`,
              createdAt: now,
            };
            markReceiptDirty(order.id);
          }
        }
      }
    } catch {
      // Non-blocking preview capture
    }

    order.status = 'pending_review';
    order.receiptHash = hash;
    order.receiptFileName = hasPhoto ? 'telegram-photo.jpg' : 'telegram-document';
    order.receiptNote = (msg?.caption || '').trim().slice(0, 240);
    order.updatedAt = now;
    saveDatabase();
    botSessions.delete(chatId);

    const fwdRes = await forwardReceiptToAdminTelegram({
      order,
      buyerLabel: `${username || firstName} (ID ${chatId})`,
      telegramFileId: fileId,
      isDocument: !hasPhoto,
      miniAppBaseUrl,
    });

    await callTelegramJson('sendMessage', {
      chat_id: chatId,
      parse_mode: 'HTML',
      text:
        `⏳ <b>Квитанция по заказу ${escapeHtml(order.orderCode)} — в ожидании на проверку</b>\n\n` +
        `Админ ${escapeHtml(db.settings.supportUsername)} проверит перевод <b>${order.payableUah.toFixed(2)} грн</b> и оформит <b>${escapeHtml(getServerOrderItemLabel(order))}</b> для ${escapeHtml(order.recipientUsername)}.`,
    });
    recordBotActivity(
      'receipt',
      `Чек из бота по ${order.orderCode} (${order.payableUah.toFixed(2)} грн) · админ: ${fwdRes.ok ? 'доставлен' : fwdRes.description || 'ошибка'}`,
    );
    return;
  }

  // Commands & Menu Buttons
  if (text.startsWith('/start') || text.startsWith('/menu')) {
    botSessions.delete(chatId);
    recordBotActivity('start', `/start от ${username || firstName} (ID ${chatId})`);
    await sendStartWelcome({
      chatId,
      firstName,
      refCode: argRef || undefined,
      miniAppBaseUrl,
    });
    return;
  }

  if (text === '⭐ Купить Stars' || text.startsWith('/buy')) {
    await sendInBotPackagePicker(chatId, 'self', miniAppBaseUrl);
    return;
  }

  if (text === '🎁 Подарить другу') {
    await sendInBotPackagePicker(chatId, 'gift', miniAppBaseUrl);
    return;
  }

  if (text === '💰 Цены и пакеты' || text.startsWith('/prices')) {
    await sendPricesMenu(chatId, miniAppBaseUrl);
    return;
  }

  if (text === '👥 Рефералка 2%' || text.startsWith('/ref')) {
    await sendReferralCabinet(chatId, user, miniAppBaseUrl);
    return;
  }

  if (text === '📦 Мои заказы' || text.startsWith('/orders')) {
    await sendUserOrders(chatId, user, miniAppBaseUrl);
    return;
  }

  if (text === '💬 Поддержка' || text.startsWith('/help')) {
    await callTelegramJson('sendMessage', {
      chat_id: chatId,
      parse_mode: 'HTML',
      text:
        `💬 <b>Помощь и поддержка Survivor Shop</b>\n\n` +
        `• /start — главный экран, баннер и кнопка мини-аппа\n` +
        `• /prices — пакеты и актуальный курс\n` +
        `• /ref — реферальная программа ${db.settings.referralPercent}%\n` +
        `• /orders — ваши заказы\n\n` +
        `Администратор: <b>${escapeHtml(db.settings.supportUsername)}</b>`,
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: `💬 Написать ${db.settings.supportUsername}`,
              url: `https://t.me/${db.settings.supportUsername.replace(/^@/, '')}`,
            },
          ],
        ],
      },
    });
    return;
  }

  if (text.startsWith('/setapp') && chatId === ADMIN_CHAT_ID) {
    const rawArg = text.slice('/setapp'.length).trim();
    const normalized = normalizeMiniAppUrl(rawArg);
    if (!normalized) {
      await callTelegramJson('sendMessage', {
        chat_id: chatId,
        parse_mode: 'HTML',
        text:
          `Укажите рабочую HTTPS-ссылку на магазин, например:\n<code>/setapp https://ваш-домен.run.app</code>`,
      });
      return;
    }
    db.publicMiniAppUrl = normalized;
    saveDatabase();
    cachedMiniAppProbe = null;
    await configureBotCommandsAndMiniAppMenu(normalized);
    recordBotActivity('system', `Админ задал URL мини-аппа через /setapp: ${normalized}`);
    await callTelegramJson('sendMessage', {
      chat_id: chatId,
      parse_mode: 'HTML',
      text: `✅ Кнопка магазина <b>⭐ Магазин</b> и мини-апп подключены!\nURL: <code>${escapeHtml(normalized)}</code>`,
      reply_markup: {
        inline_keyboard: [[webAppOrCallbackBtn('⭐ Открыть магазин (Мини-апп)', normalized, 'buy_in_bot:self')]],
      },
    });
    return;
  }

  if ((text === '🛡 Админ-меню' || text.startsWith('/admin')) && chatId === ADMIN_CHAT_ID) {
    await sendAdminMenuInTelegram(chatId, miniAppBaseUrl);
    return;
  }

  if (currentSess?.step === 'await_custom_stars' && text && !text.startsWith('/')) {
    const num = parseInt(text.replace(/\D/g, ''), 10);
    if (Number.isNaN(num) || num < 50 || num > 50000) {
      await callTelegramJson('sendMessage', { chat_id: chatId, text: 'Укажите число от 50 до 50 000 ⭐:' });
      return;
    }
    if (currentSess.mode === 'self' && user.telegramUsername) {
      await createInBotOrderInvoice({
        chatId,
        user,
        starsAmount: num,
        mode: 'self',
        recipientUsername: user.telegramUsername,
      });
    } else {
      botSessions.set(chatId, {
        step: 'await_username',
        mode: currentSess.mode,
        starsAmount: num,
        updatedAtMs: Date.now(),
      });
      await callTelegramJson('sendMessage', {
        chat_id: chatId,
        parse_mode: 'HTML',
        text: `Отправьте в ответ <b>ник получателя в Telegram</b> (например <code>@friend_name</code>):`,
      });
    }
    return;
  }

  if (currentSess?.step === 'await_username' && text && !text.startsWith('/')) {
    const cleaned = normalizeTgUsername(text);
    if (!isValidTgUsername(cleaned)) {
      await callTelegramJson('sendMessage', {
        chat_id: chatId,
        parse_mode: 'HTML',
        text: 'Укажите корректный ник в Telegram (например <code>@alex_ua</code>):',
      });
      return;
    }
    await createInBotOrderInvoice({
      chatId,
      user,
      starsAmount: currentSess.starsAmount,
      mode: currentSess.mode,
      recipientUsername: cleaned,
    });
    return;
  }

  if (text) {
    await callTelegramJson('sendMessage', {
      chat_id: chatId,
      parse_mode: 'HTML',
      text: 'Используйте кнопки меню ниже или команду /start, чтобы открыть <b>Survivor Shop</b> ⭐',
      reply_markup: getPersistentReplyKeyboard(chatId),
    });
  }
}

// ============================================================================
// LONG POLLING ENGINE + MINI APP MENU BUTTON CONFIGURATION
// ============================================================================

async function configureBotCommandsAndMiniAppMenu(miniAppBaseUrl: string): Promise<{
  commandsConfigured: boolean;
  menuButtonConfigured: boolean;
}> {
  const canSetWebAppMenu =
    miniAppBaseUrl.startsWith('https://') && !isTelegramDirectAppLink(miniAppBaseUrl);
  const [cmdRes, menuRes] = await Promise.all([
    callTelegramJson('setMyCommands', {
      commands: [
        { command: 'start', description: 'Открыть Survivor Shop (Мини-апп и баннер)' },
        { command: 'buy', description: 'Купить Telegram Stars' },
        { command: 'prices', description: 'Пакеты Stars и цены' },
        { command: 'ref', description: 'Реферальная программа 2%' },
        { command: 'orders', description: 'Мои заказы и статусы' },
        { command: 'receipts', description: 'Очередь квитанций (админ)' },
        { command: 'help', description: 'Помощь и поддержка' },
      ],
    }),
    canSetWebAppMenu
      ? callTelegramJson('setChatMenuButton', {
          menu_button: {
            type: 'web_app',
            text: '⭐ Магазин',
            web_app: { url: miniAppBaseUrl },
          },
        })
      : Promise.resolve({ ok: false }),
  ]);
  return {
    commandsConfigured: Boolean(cmdRes.ok),
    menuButtonConfigured: Boolean(menuRes.ok),
  };
}

function stopTelegramPolling(): void {
  pollingActive = false;
  if (pollingAbortController) {
    pollingAbortController.abort();
    pollingAbortController = null;
  }
  if (botTransportMode === 'polling') {
    botTransportMode = 'stopped';
  }
}

async function startTelegramPolling(miniAppBaseUrl: string): Promise<{
  ok: boolean;
  commandsConfigured: boolean;
  menuButtonConfigured: boolean;
  error?: string;
}> {
  if (!getBotToken()) {
    return {
      ok: false,
      commandsConfigured: false,
      menuButtonConfigured: false,
      error: 'TELEGRAM_BOT_TOKEN не задан в Settings → Secrets.',
    };
  }

  stopTelegramPolling();

  const delRes = await callTelegramJson('deleteWebhook', { drop_pending_updates: false });
  if (!delRes.ok) {
    return {
      ok: false,
      commandsConfigured: false,
      menuButtonConfigured: false,
      error: delRes.description || 'Не удалось переключить бота в режим Long Polling.',
    };
  }

  const setup = await configureBotCommandsAndMiniAppMenu(miniAppBaseUrl);
  pollingActive = true;
  botTransportMode = 'polling';
  lastPollingError = '';
  recordBotActivity('system', `Бот @${BOT_USERNAME} запущен (Long Polling + Мини-апп)`);

  void (async () => {
    while (pollingActive) {
      try {
        pollingAbortController = new AbortController();
        const res = await callTelegramJson(
          'getUpdates',
          {
            offset: pollingOffset,
            timeout: 25,
            allowed_updates: ['message', 'callback_query'],
          },
          pollingAbortController.signal,
        );

        if (!pollingActive) break;

        if (res.ok && Array.isArray(res.result)) {
          lastPollingOkAtMs = Date.now();
          lastPollingError = '';
          const updates = res.result as TelegramUpdate[];
          const liveMini = await resolveLiveMiniAppUrl();
          for (const upd of updates) {
            if (typeof upd.update_id === 'number') {
              pollingOffset = Math.max(pollingOffset, upd.update_id + 1);
            }
            try {
              await processTelegramUpdate(upd, liveMini.activeUrl);
            } catch (err) {
              console.error('Error processing polled Telegram update:', err);
            }
          }
        } else {
          lastPollingError = res.description || 'Telegram getUpdates error';
          await new Promise((r) => setTimeout(r, 4000));
        }
      } catch (err) {
        if (!pollingActive) break;
        const msg = err instanceof Error ? err.message : 'Polling network error';
        if (!msg.toLowerCase().includes('abort')) {
          lastPollingError = msg;
          await new Promise((r) => setTimeout(r, 3500));
        }
      }
    }
  })();

  return { ok: true, ...setup };
}

// ============================================================================
// EXPRESS SERVER + FULL SHOP & BOT REST API
// ============================================================================

export function createExpressApp(): express.Express {
  const app = express();
  app.set('trust proxy', true);

  // Restore original /api/* path when Vercel rewrites /api/(.*) -> /api/index?__vercel_path=$1
  app.use((req: Request, _res: Response, next: NextFunction) => {
    try {
      const parsed = new URL(req.url || '/', 'https://localhost');
      const rewrittenPath = parsed.searchParams.get('__vercel_path');
      if (rewrittenPath !== null) {
        parsed.searchParams.delete('__vercel_path');
        const qs = parsed.searchParams.toString();
        req.url = `/api/${rewrittenPath.replace(/^\/+/, '')}${qs ? `?${qs}` : ''}`;
      }
    } catch {
      // Keep original req.url
    }
    next();
  });

  const jsonBodyParser = express.json({ limit: '5mb' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.body !== undefined && typeof req.body === 'object' && req.body !== null) {
      next();
      return;
    }
    jsonBodyParser(req, res, next);
  });

  // Allow cross-origin Mini App frontends to talk cleanly to /api/*
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    const forwardedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const allowedOrigins = new Set<string>();
    if (forwardedHost) {
      allowedOrigins.add(`https://${forwardedHost}`);
      allowedOrigins.add(`http://${forwardedHost}`);
    }
    for (const candidate of [process.env.APP_URL, process.env.PUBLIC_MINIAPP_URL]) {
      if (!candidate) continue;
      try {
        allowedOrigins.add(new URL(candidate).origin);
      } catch {
        // ignore invalid env URL
      }
    }
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Sync shared Turso cloud DB on every API request when configured,
  // and guarantee writes are flushed BEFORE the serverless response completes.
  app.use('/api', async (_req: Request, res: Response, next: NextFunction) => {
    if (isCloudStorageConfigured()) {
      await hydrateDbFromCloud();
      const origJson = res.json.bind(res);
      (res as unknown as { json: (body: unknown) => Response }).json = ((body: unknown) => {
        if (dbDirty || dirtyReceiptIds.size > 0) {
          void flushDbToCloud().finally(() => {
            origJson(body);
          });
          return res;
        }
        return origJson(body);
      }) as (body: unknown) => Response;
    }
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      storage: getCloudStorageProvider(),
      botConfigured: Boolean(getBotToken()),
    });
  });

  // ---- AUTH ROUTES (ZERO GMAIL / ZERO GOOGLE SIGN-IN) ----

  app.post('/api/auth/session', async (req: Request, res: Response) => {
    const body = req.body as {
      initData?: string;
      telegramUsername?: string;
      displayName?: string;
      tgChatId?: string;
      photoUrl?: string;
      refCode?: string;
      existingUid?: string;
    };

    const verifiedTg = body.initData ? verifyTelegramInitData(body.initData) : null;
    if (verifiedTg) {
      const uid = `tg_${verifiedTg.id}`;
      const user = ensureUserInDb({
        uid,
        displayName: verifiedTg.firstName,
        telegramUsername: verifiedTg.username,
        telegramChatId: verifiedTg.id,
        photoUrl: verifiedTg.photoUrl || body.photoUrl,
        refCode: verifiedTg.startParam || body.refCode,
        overwriteFromTelegram: true,
      });
      const role: 'user' | 'admin' = verifiedTg.id === ADMIN_CHAT_ID ? 'admin' : 'user';
      const token = signSessionToken({ uid: user.uid, role, tgChatId: verifiedTg.id });
      res.json({ token, role, profile: user, verifiedViaTelegram: true });
      return;
    }

    // Seamless Telegram @username / bot-linked chat session (no Google login!)
    const safeChat = isValidChatId(body.tgChatId) ? body.tgChatId.trim() : '';
    let resolvedTg = body.telegramUsername ? normalizeTgUsername(body.telegramUsername) : '';
    if (!isValidTgUsername(resolvedTg)) resolvedTg = '';
    let resolvedName = (body.displayName || '').trim().slice(0, 80);

    // If opened via @SurvivorShop_bot (?tg_chat=...), pull real Telegram profile directly from bot API
    if (safeChat && getBotToken() && (!resolvedTg || !resolvedName)) {
      try {
        const chatRes = await callTelegramJson('getChat', { chat_id: safeChat });
        if (chatRes.ok && chatRes.result) {
          const tgChat = chatRes.result as {
            username?: string;
            first_name?: string;
            last_name?: string;
          };
          if (!resolvedTg && tgChat.username) {
            const candidate = normalizeTgUsername(tgChat.username);
            if (isValidTgUsername(candidate)) resolvedTg = candidate;
          }
          if (!resolvedName) {
            const botFullName = [tgChat.first_name, tgChat.last_name].filter(Boolean).join(' ').trim();
            if (botFullName) resolvedName = botFullName.slice(0, 80);
          }
        }
      } catch {
        // Non-blocking fallback
      }
    }

    let uid = '';
    if (safeChat) {
      uid = `tg_${safeChat}`;
    } else if (resolvedTg) {
      const existingByHandle = Object.values(db.users).find(
        (u) => u.telegramUsername.toLowerCase() === resolvedTg.toLowerCase(),
      );
      uid = existingByHandle
        ? existingByHandle.uid
        : `tguser_${crypto.createHash('sha256').update(resolvedTg.toLowerCase()).digest('hex').slice(0, 14)}`;
    } else if (body.existingUid && /^[a-zA-Z0-9_-]{6,64}$/.test(body.existingUid) && db.users[body.existingUid]) {
      uid = body.existingUid;
    } else {
      uid = `web_${crypto.randomBytes(8).toString('hex')}`;
    }

    const user = ensureUserInDb({
      uid,
      displayName: resolvedName || (resolvedTg ? resolvedTg.replace(/^@/, '') : 'Гость Telegram'),
      telegramUsername: resolvedTg,
      telegramChatId: safeChat,
      photoUrl: body.photoUrl,
      refCode: body.refCode,
      overwriteFromTelegram: Boolean(safeChat && (resolvedTg || resolvedName)),
    });
    const token = signSessionToken({ uid: user.uid, role: 'user', tgChatId: user.telegramChatId || undefined });
    res.json({ token, role: 'user', profile: user, verifiedViaTelegram: false });
  });

  const avatarCache = new Map<string, { buf: Buffer | null; mime: string; atMs: number }>();

  app.get('/api/telegram/avatar/:chatId', async (req: Request, res: Response) => {
    const chatId = String(req.params.chatId || '').trim();
    if (!isValidChatId(chatId) || !getBotToken()) {
      res.status(404).end();
      return;
    }
    const now = Date.now();
    const cached = avatarCache.get(chatId);
    if (cached && now - cached.atMs < 30 * 60 * 1000) {
      if (!cached.buf) {
        res.status(404).end();
        return;
      }
      res.setHeader('Content-Type', cached.mime);
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.send(cached.buf);
      return;
    }
    try {
      const photosRes = await callTelegramJson('getUserProfilePhotos', {
        user_id: Number(chatId),
        limit: 1,
      });
      const photos = (photosRes.result as { photos?: Array<Array<{ file_id?: string }>> } | undefined)?.photos;
      const firstSet = photos?.[0];
      const fileId = firstSet?.[firstSet.length - 1]?.file_id || firstSet?.[0]?.file_id;
      if (!fileId) {
        avatarCache.set(chatId, { buf: null, mime: '', atMs: now });
        res.status(404).end();
        return;
      }
      const fileRes = await callTelegramJson('getFile', { file_id: fileId });
      const filePath = (fileRes.result as { file_path?: string } | undefined)?.file_path;
      if (!filePath) {
        avatarCache.set(chatId, { buf: null, mime: '', atMs: now });
        res.status(404).end();
        return;
      }
      const imgResp = await fetch(`https://api.telegram.org/file/bot${getBotToken()}/${filePath}`);
      if (!imgResp.ok) {
        avatarCache.set(chatId, { buf: null, mime: '', atMs: now });
        res.status(404).end();
        return;
      }
      const buf = Buffer.from(await imgResp.arrayBuffer());
      const mime = imgResp.headers.get('content-type') || 'image/jpeg';
      avatarCache.set(chatId, { buf, mime, atMs: now });
      res.setHeader('Content-Type', mime);
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.send(buf);
    } catch {
      res.status(404).end();
    }
  });

  app.get('/api/auth/admin-status', (_req: Request, res: Response) => {
    const envSet = Boolean(getEnvAdminPasscode());
    res.json({
      configuredViaEnv: envSet,
      claimed: envSet || Boolean(db.adminPasscodeHash),
    });
  });

  app.post('/api/auth/admin-claim', (req: Request, res: Response) => {
    if (getEnvAdminPasscode() || db.adminPasscodeHash) {
      res.status(409).json({ error: 'Код администратора уже настроен. Используйте вход.' });
      return;
    }
    const passcode = String((req.body as { passcode?: string }).passcode || '').trim();
    if (passcode.length < 6 || passcode.length > 64) {
      res.status(400).json({ error: 'Задайте код администратора длиной от 6 до 64 символов.' });
      return;
    }
    db.adminPasscodeHash = hashPasscode(passcode);
    const adminUser = ensureUserInDb({
      uid: `tg_${ADMIN_CHAT_ID}`,
      displayName: 'Админ Survivor Shop',
      telegramUsername: ADMIN_USERNAME,
      telegramChatId: ADMIN_CHAT_ID,
    });
    saveDatabase();
    const token = signSessionToken({ uid: adminUser.uid, role: 'admin', tgChatId: ADMIN_CHAT_ID });
    res.json({ token, role: 'admin', profile: adminUser });
  });

  app.post('/api/auth/admin-login', (req: Request, res: Response) => {
    const passcode = String((req.body as { passcode?: string }).passcode || '').trim();
    const envPass = getEnvAdminPasscode();
    const valid = envPass
      ? verifyEnvPasscode(passcode, envPass)
      : Boolean(db.adminPasscodeHash) && verifyPasscodeHash(passcode, db.adminPasscodeHash);

    if (!valid) {
      res.status(401).json({ error: 'Неверный код администратора.' });
      return;
    }

    const adminUser = ensureUserInDb({
      uid: `tg_${ADMIN_CHAT_ID}`,
      displayName: 'Админ Survivor Shop',
      telegramUsername: ADMIN_USERNAME,
      telegramChatId: ADMIN_CHAT_ID,
    });
    const token = signSessionToken({ uid: adminUser.uid, role: 'admin', tgChatId: ADMIN_CHAT_ID });
    res.json({ token, role: 'admin', profile: adminUser });
  });

  // ---- SHOP PUBLIC & BUYER ROUTES ----

  app.get('/api/shop/public', (_req: Request, res: Response) => {
    res.json({ settings: db.settings });
  });

  app.get('/api/shop/workspace', requireAuth, (req: AuthRequest, res: Response) => {
    const uid = req.auth!.uid;
    const isAdmin = req.auth!.role === 'admin';
    const profile = db.users[uid] || ensureUserInDb({ uid });
    const cards = isAdmin ? db.cards : db.cards.filter((c) => c.isActive);
    const orders = Object.values(db.orders)
      .filter((o) => o.userId === uid)
      .sort((a, b) => b.createdAt - a.createdAt);
    const earnings = db.referralEarnings
      .filter((e) => e.referrerUid === uid)
      .sort((a, b) => b.createdAt - a.createdAt);
    const broadcasts = isAdmin ? db.broadcasts : db.broadcasts.filter((b) => b.isPublished);
    const tickets = (isAdmin ? db.tickets : db.tickets.filter((t) => t.userId === uid)).sort(
      (a, b) => b.createdAt - a.createdAt,
    );

    res.json({
      profile,
      settings: db.settings,
      cards,
      orders,
      earnings,
      broadcasts,
      tickets,
    });
  });

  app.patch('/api/shop/profile', requireAuth, (req: AuthRequest, res: Response) => {
    const uid = req.auth!.uid;
    const user = db.users[uid];
    if (!user) {
      res.status(404).json({ error: 'Профиль не найден.' });
      return;
    }
    const body = req.body as { displayName?: string; telegramUsername?: string; telegramChatId?: string };
    const cleanName = String(body.displayName || '').trim().slice(0, 80);
    const cleanTg = normalizeTgUsername(String(body.telegramUsername || ''));
    if (!cleanName) {
      res.status(400).json({ error: 'Введите имя профиля.' });
      return;
    }
    if (cleanTg && !isValidTgUsername(cleanTg)) {
      res.status(400).json({ error: 'Неверный формат @username (3–32 латинских символа, цифры или _).' });
      return;
    }
    user.displayName = cleanName;
    user.telegramUsername = cleanTg;
    if (isValidChatId(body.telegramChatId)) {
      user.telegramChatId = body.telegramChatId.trim();
    }
    user.updatedAt = Date.now();
    saveDatabase();
    res.json({ profile: user });
  });

  app.post('/api/shop/referrals/bind', requireAuth, (req: AuthRequest, res: Response) => {
    const uid = req.auth!.uid;
    const user = db.users[uid];
    if (!user) {
      res.status(404).json({ error: 'Профиль не найден.' });
      return;
    }
    if (user.referredByUid) {
      res.status(400).json({ error: 'Пригласивший уже привязан ранее.' });
      return;
    }
    const code = String((req.body as { code?: string }).code || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{6,12}$/.test(code)) {
      res.status(400).json({ error: 'Неверный формат реферального кода.' });
      return;
    }
    const referrer = Object.values(db.users).find((u) => u.referralCode === code);
    if (!referrer) {
      res.status(404).json({ error: 'Реферальный код не найден.' });
      return;
    }
    if (referrer.uid === uid) {
      res.status(400).json({ error: 'Самореферал запрещён: нельзя использовать собственный код.' });
      return;
    }
    user.referredByUid = referrer.uid;
    user.referredByCode = referrer.referralCode;
    user.updatedAt = Date.now();
    saveDatabase();
    res.json({ referrerLabel: referrer.telegramUsername || referrer.displayName });
  });

  app.post('/api/shop/orders', requireAuth, async (req: AuthRequest, res: Response) => {
    const uid = req.auth!.uid;
    const user = db.users[uid];
    if (!user) {
      res.status(404).json({ error: 'Профиль не найден.' });
      return;
    }
    if (user.isBlocked) {
      res.status(403).json({ error: `Оформление ограничено: ${user.blockReason || 'аккаунт в чёрном списке.'}` });
      return;
    }

    const body = req.body as {
      itemType?: 'stars' | 'nft' | 'service';
      nftId?: string;
      serviceId?: string;
      serviceTargetUrl?: string;
      quantity?: number;
      starsAmount?: number;
      recipientMode?: 'self' | 'gift';
      recipientUsername?: string;
      cardId?: string;
      useBonusBalance?: boolean;
    };

    const itemType: 'stars' | 'nft' | 'service' =
      body.itemType === 'nft' ? 'nft' : body.itemType === 'service' ? 'service' : 'stars';
    const recipientMode: 'self' | 'gift' = body.recipientMode === 'gift' ? 'gift' : 'self';
    const recipientUsername = normalizeTgUsername(String(body.recipientUsername || ''));

    if (!isValidTgUsername(recipientUsername)) {
      res.status(400).json({ error: 'Введите корректный Telegram @username получателя.' });
      return;
    }

    // Check blacklist by username
    const blockedTarget = db.blacklist.find(
      (b) =>
        b.targetUid === uid ||
        b.targetIdentifier.toLowerCase() === recipientUsername.toLowerCase(),
    );
    if (blockedTarget) {
      res.status(403).json({ error: `Оформление запрещено: ${blockedTarget.reason}` });
      return;
    }

    let starsAmount = 0;
    let discountPercent = 0;
    let baseTotalUah = 0;
    let nftId: string | undefined;
    let nftTitle: string | undefined;
    let nftImageUrl: string | undefined;
    let nftUnitPriceUah: number | undefined;
    let serviceId: string | undefined;
    let serviceTitle: string | undefined;
    let serviceImageUrl: string | undefined;
    let serviceUnitPriceUah: number | undefined;
    let serviceTargetUrl: string | undefined;
    let quantity: number | undefined;

    if (itemType === 'nft') {
      const requestedNftId = String(body.nftId || '').trim();
      const catalogItem = NFT_CATALOG_BY_ID[requestedNftId];
      if (!catalogItem) {
        res.status(400).json({ error: 'Выбранный NFT не найден в каталоге.' });
        return;
      }
      const qty = Math.max(1, Math.min(10, Math.round(Number(body.quantity || 1))));
      nftId = catalogItem.id;
      nftTitle = catalogItem.title;
      nftImageUrl = catalogItem.imageUrl;
      nftUnitPriceUah = catalogItem.priceUah;
      quantity = qty;
      baseTotalUah = round2(catalogItem.priceUah * qty);
    } else if (itemType === 'service') {
      const requestedServiceId = String(body.serviceId || '').trim();
      const catalogService = SERVICES_CATALOG_BY_ID[requestedServiceId];
      if (!catalogService) {
        res.status(400).json({ error: 'Выбранная услуга не найдена в каталоге.' });
        return;
      }
      const targetUrl = String(body.serviceTargetUrl || '').trim().slice(0, 240);
      if (catalogService.requiresLink && targetUrl.length < 3) {
        res.status(400).json({ error: `Укажите ${catalogService.targetLabel.toLowerCase()}.` });
        return;
      }
      const qty = Math.max(1, Math.min(20, Math.round(Number(body.quantity || 1))));
      serviceId = catalogService.id;
      serviceTitle = catalogService.title;
      serviceImageUrl = catalogService.imageUrl;
      serviceUnitPriceUah = catalogService.priceUah;
      serviceTargetUrl = targetUrl || undefined;
      quantity = qty;
      baseTotalUah = round2(catalogService.priceUah * qty);
    } else {
      starsAmount = Math.round(Number(body.starsAmount || 0));
      if (starsAmount < 50 || starsAmount > 50000) {
        res.status(400).json({ error: 'Укажите количество от 50 до 50 000 ⭐.' });
        return;
      }
      if (user.completedOrdersCount === 0 && starsAmount > db.settings.newUserMaxStars) {
        res.status(400).json({
          error: `Лимит первого заказа для новых пользователей — до ${db.settings.newUserMaxStars} ⭐.`,
        });
        return;
      }
      discountPercent = computeVolumeDiscount(starsAmount, db.settings.volumeDiscounts);
      const rawPrice = round2(starsAmount * db.settings.pricePerStarUah);
      baseTotalUah = round2(rawPrice * (1 - discountPercent / 100));
    }

    const bonusUsedUah =
      body.useBonusBalance && user.bonusBalanceUah > 0
        ? round2(Math.min(user.bonusBalanceUah, baseTotalUah))
        : 0;
    const afterBonus = round2(Math.max(0, baseTotalUah - bonusUsedUah));
    const uniqueKopecks = afterBonus > 0 ? generateUniqueKopecks() : 0;
    const payableUah = round2(afterBonus + uniqueKopecks);

    const activeCard =
      db.cards.find((c) => c.id === body.cardId && c.isActive) ||
      db.cards.find((c) => c.isActive);
    if (!activeCard && payableUah > 0) {
      res.status(400).json({ error: 'Сейчас нет активных карт для оплаты.' });
      return;
    }

    const now = Date.now();
    const orderId = `ord_${crypto.randomBytes(6).toString('hex')}`;
    const orderCode = generateOrderCode();
    const status: OrderStatus = payableUah === 0 ? 'pending_review' : 'awaiting_payment';

    const order: StarOrder = {
      id: orderId,
      orderCode,
      userId: uid,
      buyerEmail: user.telegramUsername || user.displayName,
      buyerTelegramChatId: user.telegramChatId || '',
      itemType,
      nftId,
      nftTitle,
      nftImageUrl,
      nftUnitPriceUah,
      serviceId,
      serviceTitle,
      serviceImageUrl,
      serviceUnitPriceUah,
      serviceTargetUrl,
      quantity,
      recipientMode,
      recipientUsername,
      starsAmount,
      pricePerStarUah: itemType === 'stars' ? db.settings.pricePerStarUah : 0,
      discountPercent,
      baseTotalUah,
      bonusUsedUah,
      uniqueKopecks,
      payableUah,
      cardId: activeCard?.id || 'bonus_only',
      cardBank: activeCard?.bankName || 'Бонусный баланс',
      cardNumberMasked: activeCard ? maskCardNumber(activeCard.cardNumber) : 'Бонусный баланс',
      status,
      receiptHash: '',
      receiptFileName: '',
      receiptNote: '',
      bankVerifiedByAdmin: false,
      adminNote: '',
      referrerUid: user.referredByUid || '',
      referralBonusUah: 0,
      expiresAtMs: now + db.settings.orderTimeoutMinutes * 60 * 1000,
      source: 'web',
      createdAt: now,
      updatedAt: now,
    };

    if (bonusUsedUah > 0) {
      user.bonusBalanceUah = round2(Math.max(0, user.bonusBalanceUah - bonusUsedUah));
      user.lastBonusOrderId = orderId;
      user.updatedAt = now;
    }

    db.orders[orderId] = order;
    saveDatabase();
    await flushDbToCloud();

    if (payableUah === 0 && getBotToken()) {
      await forwardReceiptToAdminTelegram({
        order,
        buyerLabel: user.telegramUsername || user.displayName,
        miniAppBaseUrl: getMiniAppUrl(req),
      });
      void ensureVercelWebhookIfNeeded(req);
    }

    res.json({ order });
  });

  app.post('/api/shop/orders/:orderId/receipt', requireAuth, async (req: AuthRequest, res: Response) => {
    const uid = req.auth!.uid;
    const reqOrderId = String(req.params.orderId || '').trim();
    const body = req.body as {
      receiptHash?: string;
      receiptFileName?: string;
      receiptNote?: string;
      previewDataUrl?: string;
      buyerLabel?: string;
      buyerTelegramChatId?: string;
      orderSnapshot?: Partial<StarOrder>;
    };

    const receiptHash = String(body.receiptHash || '').trim().toLowerCase();
    const previewDataUrl = String(body.previewDataUrl || '').replace(/\s+/g, '');
    if (!/^[a-f0-9]{64}$/.test(receiptHash)) {
      res.status(400).json({ error: 'Некорректная контрольная сумма файла чека.' });
      return;
    }
    if (
      previewDataUrl.length > 900000 ||
      !/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(previewDataUrl)
    ) {
      res.status(400).json({ error: 'Некорректный формат или размер изображения квитанции.' });
      return;
    }

    let order = db.orders[reqOrderId];

    // Cross-container recovery: if serverless cold-start or pre-cloud session didn't have the order in memory,
    // safely reconstruct and validate it from orderSnapshot so receipts from ALL users ALWAYS deliver to Admin.
    if (!order && body.orderSnapshot && /^ord_[a-zA-Z0-9_-]{4,40}$/.test(reqOrderId)) {
      const snap = body.orderSnapshot;
      const now = Date.now();
      const userRec = ensureUserInDb({
        uid,
        displayName: String(body.buyerLabel || snap.buyerEmail || 'Покупатель').slice(0, 80),
        telegramUsername: isValidTgUsername(normalizeTgUsername(String(body.buyerLabel || '')))
          ? normalizeTgUsername(String(body.buyerLabel || ''))
          : '',
        telegramChatId: isValidChatId(body.buyerTelegramChatId)
          ? body.buyerTelegramChatId.trim()
          : isValidChatId(req.auth?.tgChatId)
            ? req.auth!.tgChatId
            : '',
      });

      const snapType: 'stars' | 'nft' | 'service' =
        snap.itemType === 'nft' ? 'nft' : snap.itemType === 'service' ? 'service' : 'stars';
      const cleanRecipient = normalizeTgUsername(
        String(snap.recipientUsername || userRec.telegramUsername || '@customer'),
      );
      const safeRecipient = isValidTgUsername(cleanRecipient) ? cleanRecipient : '@customer';
      const activeCard =
        db.cards.find((c) => c.id === snap.cardId && c.isActive) ||
        db.cards.find((c) => c.isActive);

      let starsAmount = 0;
      let baseTotalUah = 0;
      let nftId: string | undefined;
      let nftTitle: string | undefined;
      let nftImageUrl: string | undefined;
      let nftUnitPriceUah: number | undefined;
      let serviceId: string | undefined;
      let serviceTitle: string | undefined;
      let serviceImageUrl: string | undefined;
      let serviceUnitPriceUah: number | undefined;
      let serviceTargetUrl: string | undefined;
      let quantity: number | undefined;

      if (snapType === 'nft' && snap.nftId && NFT_CATALOG_BY_ID[snap.nftId]) {
        const item = NFT_CATALOG_BY_ID[snap.nftId];
        const qty = Math.max(1, Math.min(10, Math.round(Number(snap.quantity || 1))));
        nftId = item.id;
        nftTitle = item.title;
        nftImageUrl = item.imageUrl;
        nftUnitPriceUah = item.priceUah;
        quantity = qty;
        baseTotalUah = round2(item.priceUah * qty);
      } else if (snapType === 'service' && snap.serviceId && SERVICES_CATALOG_BY_ID[snap.serviceId]) {
        const svc = SERVICES_CATALOG_BY_ID[snap.serviceId];
        const qty = Math.max(1, Math.min(20, Math.round(Number(snap.quantity || 1))));
        serviceId = svc.id;
        serviceTitle = svc.title;
        serviceImageUrl = svc.imageUrl;
        serviceUnitPriceUah = svc.priceUah;
        serviceTargetUrl = String(snap.serviceTargetUrl || '').trim().slice(0, 240) || undefined;
        quantity = qty;
        baseTotalUah = round2(svc.priceUah * qty);
      } else {
        starsAmount = Math.max(50, Math.min(50000, Math.round(Number(snap.starsAmount || 50))));
        const disc = computeVolumeDiscount(starsAmount, db.settings.volumeDiscounts);
        baseTotalUah = round2(round2(starsAmount * db.settings.pricePerStarUah) * (1 - disc / 100));
      }

      const safeKopecks =
        typeof snap.uniqueKopecks === 'number' && snap.uniqueKopecks >= 0 && snap.uniqueKopecks <= 0.99
          ? round2(snap.uniqueKopecks)
          : generateUniqueKopecks();
      const safePayable =
        typeof snap.payableUah === 'number' && snap.payableUah > 0 && snap.payableUah <= baseTotalUah + 1
          ? round2(snap.payableUah)
          : round2(baseTotalUah + safeKopecks);

      const safeCode =
        typeof snap.orderCode === 'string' && /^SRV-[A-Z0-9]{4,8}$/i.test(snap.orderCode.trim())
          ? snap.orderCode.trim().toUpperCase()
          : generateOrderCode();

      order = {
        id: reqOrderId,
        orderCode: safeCode,
        userId: uid,
        buyerEmail: userRec.telegramUsername || userRec.displayName || String(body.buyerLabel || 'Покупатель'),
        buyerTelegramChatId: userRec.telegramChatId || (isValidChatId(body.buyerTelegramChatId) ? body.buyerTelegramChatId : ''),
        itemType: snapType,
        nftId,
        nftTitle,
        nftImageUrl,
        nftUnitPriceUah,
        serviceId,
        serviceTitle,
        serviceImageUrl,
        serviceUnitPriceUah,
        serviceTargetUrl,
        quantity,
        recipientMode: snap.recipientMode === 'gift' ? 'gift' : 'self',
        recipientUsername: safeRecipient,
        starsAmount,
        pricePerStarUah: snapType === 'stars' ? db.settings.pricePerStarUah : 0,
        discountPercent: snapType === 'stars' ? computeVolumeDiscount(starsAmount, db.settings.volumeDiscounts) : 0,
        baseTotalUah,
        bonusUsedUah: 0,
        uniqueKopecks: safeKopecks,
        payableUah: safePayable,
        cardId: activeCard?.id || 'card_mono_main',
        cardBank: String(snap.cardBank || activeCard?.bankName || 'Monobank').slice(0, 60),
        cardNumberMasked: activeCard ? maskCardNumber(activeCard.cardNumber) : String(snap.cardNumberMasked || ''),
        status: 'awaiting_payment',
        receiptHash: '',
        receiptFileName: '',
        receiptNote: '',
        bankVerifiedByAdmin: false,
        adminNote: '',
        referrerUid: userRec.referredByUid || '',
        referralBonusUah: 0,
        expiresAtMs: now + db.settings.orderTimeoutMinutes * 60 * 1000,
        source: 'web',
        createdAt: now,
        updatedAt: now,
      };
      db.orders[order.id] = order;
    }

    const ownsByChat = Boolean(req.auth?.tgChatId && order?.buyerTelegramChatId === req.auth.tgChatId);
    if (!order || (order.userId !== uid && req.auth!.role !== 'admin' && !ownsByChat)) {
      res.status(404).json({ error: 'Заказ не найден.' });
      return;
    }

    // Idempotent retry if the exact same receipt was already uploaded for this order
    if (order.status === 'pending_review' && order.receiptHash === receiptHash) {
      res.json({ order, forwardedToAdmin: true, adminForwardError: '' });
      return;
    }

    if (order.status !== 'awaiting_payment') {
      res.status(400).json({ error: 'Загрузить чек можно только для заказа в ожидании оплаты.' });
      return;
    }
    if (Date.now() > order.expiresAtMs) {
      order.status = 'expired';
      order.updatedAt = Date.now();
      saveDatabase();
      res.status(400).json({ error: 'Время оплаты заказа (30 минут) истекло. Создайте новый заказ.' });
      return;
    }
    if (db.fingerprints[receiptHash] && db.fingerprints[receiptHash].orderId !== order.id) {
      res.status(409).json({
        error: 'Этот скриншот квитанции уже использовался для другого заказа (защита «1 чек = 1 заказ»).',
      });
      return;
    }

    const now = Date.now();
    db.fingerprints[receiptHash] = { hash: receiptHash, orderId: order.id, userId: uid, createdAt: now };
    db.receipts[order.id] = {
      orderId: order.id,
      userId: uid,
      receiptHash,
      previewDataUrl,
      createdAt: now,
    };
    markReceiptDirty(order.id);

    order.status = 'pending_review';
    order.receiptHash = receiptHash;
    order.receiptFileName = String(body.receiptFileName || 'receipt.jpg').slice(0, 120);
    order.receiptNote = String(body.receiptNote || '').trim().slice(0, 240);
    if (!order.buyerTelegramChatId && isValidChatId(body.buyerTelegramChatId)) {
      order.buyerTelegramChatId = body.buyerTelegramChatId.trim();
    }
    order.updatedAt = now;
    saveDatabase();
    await flushDbToCloud();

    const user = db.users[uid];
    const resolvedBuyerLabel =
      user?.telegramUsername ||
      String(body.buyerLabel || '').trim() ||
      user?.displayName ||
      order.buyerEmail;
    let forwardedToAdmin = false;
    let adminForwardError = '';

    if (getBotToken()) {
      try {
        const fwdRes = await forwardReceiptToAdminTelegram({
          order,
          buyerLabel: resolvedBuyerLabel,
          previewDataUrl,
          miniAppBaseUrl: getMiniAppUrl(req),
        });
        forwardedToAdmin = Boolean(fwdRes.ok);
        if (!fwdRes.ok) {
          adminForwardError = fwdRes.description || 'Не удалось доставить фото чека в Telegram.';
        }
      } catch (err) {
        adminForwardError = err instanceof Error ? err.message : 'Ошибка отправки в Telegram.';
        lastReceiptForwardDiag = {
          atMs: Date.now(),
          ok: false,
          orderCode: order.orderCode,
          error: adminForwardError,
        };
        console.error('[receipt-forward]', order.orderCode, adminForwardError);
      }
      void ensureVercelWebhookIfNeeded(req);

      const buyerChat = order.buyerTelegramChatId || user?.telegramChatId || '';
      if (isValidChatId(buyerChat)) {
        try {
          await callTelegramJson('sendMessage', {
            chat_id: buyerChat,
            parse_mode: 'HTML',
            text:
              `⏳ <b>Чек по заказу ${escapeHtml(order.orderCode)} — в ожидании на проверку</b>\n\n` +
              `Администратор проверит перевод <b>${order.payableUah.toFixed(2)} грн</b> и оформит <b>${escapeHtml(getServerOrderItemLabel(order))}</b> для ${escapeHtml(order.recipientUsername)}.`,
          });
        } catch {
          // Non-blocking buyer notification
        }
      }
    } else {
      adminForwardError = 'TELEGRAM_BOT_TOKEN не настроен на сервере.';
    }

    recordBotActivity(
      'receipt',
      `Чек из мини-аппа по ${order.orderCode} (${order.payableUah.toFixed(2)} грн) · ${
        forwardedToAdmin ? 'доставлен админу' : `в ожидании (${adminForwardError || 'очередь'})`
      }`,
    );
    res.json({ order, forwardedToAdmin, adminForwardError });
  });

  app.post('/api/shop/orders/:orderId/status', requireAuth, (req: AuthRequest, res: Response) => {
    const uid = req.auth!.uid;
    const order = db.orders[req.params.orderId];
    if (!order || order.userId !== uid) {
      res.status(404).json({ error: 'Заказ не найден.' });
      return;
    }
    const nextStatus = (req.body as { status?: string }).status;
    if (order.status !== 'awaiting_payment' || (nextStatus !== 'cancelled' && nextStatus !== 'expired')) {
      res.status(400).json({ error: 'Недопустимая смена статуса заказа.' });
      return;
    }
    order.status = nextStatus;
    order.updatedAt = Date.now();
    // Refund reserved bonus balance on cancel/expire
    const buyer = db.users[uid];
    if (buyer && order.bonusUsedUah > 0) {
      buyer.bonusBalanceUah = round2(buyer.bonusBalanceUah + order.bonusUsedUah);
      buyer.updatedAt = Date.now();
    }
    saveDatabase();
    res.json({ order });
  });

  app.post('/api/shop/tickets', requireAuth, (req: AuthRequest, res: Response) => {
    const uid = req.auth!.uid;
    const user = db.users[uid];
    const body = req.body as { orderCode?: string; subject?: string; message?: string };
    const subject = String(body.subject || '').trim().slice(0, 100);
    const message = String(body.message || '').trim().slice(0, 800);
    if (subject.length < 2 || message.length < 4) {
      res.status(400).json({ error: 'Заполните тему и текст обращения.' });
      return;
    }
    const now = Date.now();
    const ticket: SupportTicket = {
      id: `tkt_${crypto.randomBytes(6).toString('hex')}`,
      userId: uid,
      telegramUsername: user?.telegramUsername || '',
      orderCode: String(body.orderCode || '').trim().toUpperCase().slice(0, 16),
      subject,
      message,
      status: 'open',
      adminReply: '',
      createdAt: now,
      updatedAt: now,
    };
    db.tickets.unshift(ticket);
    saveDatabase();
    res.json({ ticket });
  });

  // ---- ADMIN ROUTES (Protected by requireAuth + requireAdmin) ----

  app.get('/api/admin/overview', requireAuth, requireAdmin, (_req: AuthRequest, res: Response) => {
    res.json({
      orders: Object.values(db.orders).sort((a, b) => b.createdAt - a.createdAt),
      users: Object.values(db.users).sort((a, b) => b.createdAt - a.createdAt),
      blacklist: db.blacklist,
      economics: db.economics,
      settings: db.settings,
      cards: db.cards,
      broadcasts: db.broadcasts,
      tickets: db.tickets,
    });
  });

  app.get('/api/admin/receipts/:orderId', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    const receipt = await fetchReceiptFromCloud(req.params.orderId);
    res.json({ receipt });
  });

  app.post('/api/admin/orders/:orderId/approve', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    const body = req.body as { adminNote?: string; bankVerified?: boolean };
    if (!body.bankVerified) {
      res.status(400).json({ error: 'Подтвердите сверку поступления средств в банковском приложении.' });
      return;
    }
    const result = await resolveOrderApproval({
      orderId: req.params.orderId,
      adminNote: String(body.adminNote || ''),
      bankVerified: true,
      via: 'web',
      miniAppBaseUrl: getMiniAppUrl(req),
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/admin/orders/:orderId/reject', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    const body = req.body as { reason?: string };
    const result = await resolveOrderRejection({
      orderId: req.params.orderId,
      reason: String(body.reason || ''),
      via: 'web',
      miniAppBaseUrl: getMiniAppUrl(req),
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post(
    '/api/admin/orders/:orderId/resend-receipt-bot',
    requireAuth,
    requireAdmin,
    async (req: AuthRequest, res: Response) => {
      if (!getBotToken()) {
        res.status(400).json({ error: 'TELEGRAM_BOT_TOKEN не настроен в переменных окружения.' });
        return;
      }
      const order = db.orders[req.params.orderId];
      if (!order) {
        res.status(404).json({ error: 'Заказ не найден.' });
        return;
      }
      const receipt = await fetchReceiptFromCloud(order.id);
      const buyer = db.users[order.userId];
      const fwdRes = await forwardReceiptToAdminTelegram({
        order,
        buyerLabel: buyer?.telegramUsername || buyer?.displayName || order.buyerEmail,
        previewDataUrl: receipt?.previewDataUrl,
        miniAppBaseUrl: getMiniAppUrl(req),
      });
      void ensureVercelWebhookIfNeeded(req);
      if (!fwdRes.ok) {
        res.status(502).json({
          error: fwdRes.description || 'Не удалось отправить квитанцию в чат бота. Нажмите /start в @SurvivorShop_bot.',
        });
        return;
      }
      res.json({ ok: true });
    },
  );

  app.put('/api/admin/settings', requireAuth, requireAdmin, (req: AuthRequest, res: Response) => {
    const body = req.body as Partial<ShopSettings>;
    if (typeof body.pricePerStarUah === 'number' && body.pricePerStarUah >= 0.1 && body.pricePerStarUah <= 100) {
      db.settings.pricePerStarUah = round2(body.pricePerStarUah);
    }
    if (typeof body.referralPercent === 'number' && body.referralPercent >= 0 && body.referralPercent <= 25) {
      db.settings.referralPercent = round2(body.referralPercent);
    }
    if (typeof body.newUserMaxStars === 'number' && body.newUserMaxStars >= 50 && body.newUserMaxStars <= 100000) {
      db.settings.newUserMaxStars = Math.round(body.newUserMaxStars);
    }
    if (
      typeof body.orderTimeoutMinutes === 'number' &&
      body.orderTimeoutMinutes >= 5 &&
      body.orderTimeoutMinutes <= 180
    ) {
      db.settings.orderTimeoutMinutes = Math.round(body.orderTimeoutMinutes);
    }
    if (typeof body.supportUsername === 'string') {
      const cleaned = normalizeTgUsername(body.supportUsername);
      if (isValidTgUsername(cleaned)) db.settings.supportUsername = cleaned;
    }
    if (Array.isArray(body.volumeDiscounts)) {
      db.settings.volumeDiscounts = body.volumeDiscounts.slice(0, 6).map((t) => ({
        minStars: Math.round(Number(t.minStars) || 0),
        discountPercent: round2(Math.min(30, Math.max(0, Number(t.discountPercent) || 0))),
      }));
    }
    db.settings.updatedAt = Date.now();
    saveDatabase();
    res.json({ settings: db.settings });
  });

  app.put('/api/admin/economics', requireAuth, requireAdmin, (req: AuthRequest, res: Response) => {
    const body = req.body as Partial<AdminEconomics>;
    if (typeof body.costPerStarUah === 'number' && body.costPerStarUah >= 0.05 && body.costPerStarUah <= 100) {
      db.economics.costPerStarUah = round2(body.costPerStarUah);
    }
    if (
      typeof body.fragmentTonRateUah === 'number' &&
      body.fragmentTonRateUah >= 1 &&
      body.fragmentTonRateUah <= 100000
    ) {
      db.economics.fragmentTonRateUah = round2(body.fragmentTonRateUah);
    }
    db.economics.updatedAt = Date.now();
    saveDatabase();
    res.json({ economics: db.economics });
  });

  app.post('/api/admin/cards', requireAuth, requireAdmin, (req: AuthRequest, res: Response) => {
    const body = req.body as Partial<PaymentCard>;
    const bankName = String(body.bankName || '').trim().slice(0, 48);
    const cardNumber = formatCardSpacing(String(body.cardNumber || ''));
    const cardHolder = String(body.cardHolder || '').trim().slice(0, 80);
    if (bankName.length < 2 || cardNumber.replace(/\D/g, '').length < 16 || cardHolder.length < 2) {
      res.status(400).json({ error: 'Укажите банк, 16-значный номер карты и имя получателя.' });
      return;
    }
    const now = Date.now();
    const existingIdx = body.id ? db.cards.findIndex((c) => c.id === body.id) : -1;
    if (existingIdx >= 0) {
      db.cards[existingIdx] = {
        ...db.cards[existingIdx],
        bankName,
        cardNumber,
        cardHolder,
        isActive: body.isActive !== false,
        dailyLimitUah: Math.max(0, round2(Number(body.dailyLimitUah) || 0)),
        updatedAt: now,
      };
    } else {
      db.cards.push({
        id: `card_${crypto.randomBytes(5).toString('hex')}`,
        bankName,
        cardNumber,
        cardHolder,
        isActive: body.isActive !== false,
        dailyLimitUah: Math.max(0, round2(Number(body.dailyLimitUah) || 120000)),
        createdAt: now,
        updatedAt: now,
      });
    }
    saveDatabase();
    res.json({ cards: db.cards });
  });

  app.delete('/api/admin/cards/:cardId', requireAuth, requireAdmin, (req: AuthRequest, res: Response) => {
    db.cards = db.cards.filter((c) => c.id !== req.params.cardId);
    saveDatabase();
    res.json({ ok: true });
  });

  app.post('/api/admin/blacklist', requireAuth, requireAdmin, (req: AuthRequest, res: Response) => {
    const body = req.body as { targetIdentifier?: string; targetUid?: string; reason?: string };
    const targetIdentifier = String(body.targetIdentifier || '').trim().slice(0, 128);
    const targetUid = String(body.targetUid || '').trim().slice(0, 128);
    const reason = String(body.reason || '').trim().slice(0, 240);
    if (targetIdentifier.length < 2 || reason.length < 2) {
      res.status(400).json({ error: 'Укажите @username и причину блокировки.' });
      return;
    }
    const entry: BlacklistEntry = {
      id: `bl_${crypto.randomBytes(5).toString('hex')}`,
      targetIdentifier,
      targetUid,
      reason,
      blockedBy: req.auth!.uid,
      createdAt: Date.now(),
    };
    db.blacklist.unshift(entry);
    if (targetUid && db.users[targetUid]) {
      db.users[targetUid].isBlocked = true;
      db.users[targetUid].blockReason = reason;
      db.users[targetUid].updatedAt = Date.now();
    }
    saveDatabase();
    res.json({ entry });
  });

  app.delete('/api/admin/blacklist/:id', requireAuth, requireAdmin, (req: AuthRequest, res: Response) => {
    const entry = db.blacklist.find((b) => b.id === req.params.id);
    db.blacklist = db.blacklist.filter((b) => b.id !== req.params.id);
    if (entry?.targetUid && db.users[entry.targetUid]) {
      db.users[entry.targetUid].isBlocked = false;
      db.users[entry.targetUid].blockReason = '';
      db.users[entry.targetUid].updatedAt = Date.now();
    }
    saveDatabase();
    res.json({ ok: true });
  });

  app.post('/api/admin/broadcasts', requireAuth, requireAdmin, (req: AuthRequest, res: Response) => {
    const body = req.body as { title?: string; body?: string; audience?: 'all' | 'active_buyers' };
    const title = String(body.title || '').trim().slice(0, 100);
    const textBody = String(body.body || '').trim().slice(0, 600);
    if (title.length < 2 || textBody.length < 2) {
      res.status(400).json({ error: 'Заполните заголовок и текст рассылки.' });
      return;
    }
    const msg: BroadcastMessage = {
      id: `bc_${crypto.randomBytes(5).toString('hex')}`,
      title,
      body: textBody,
      audience: body.audience === 'active_buyers' ? 'active_buyers' : 'all',
      isPublished: true,
      createdBy: req.auth!.uid,
      createdAt: Date.now(),
    };
    db.broadcasts.unshift(msg);
    saveDatabase();
    res.json({ broadcast: msg });
  });

  app.delete('/api/admin/broadcasts/:id', requireAuth, requireAdmin, (req: AuthRequest, res: Response) => {
    db.broadcasts = db.broadcasts.filter((b) => b.id !== req.params.id);
    saveDatabase();
    res.json({ ok: true });
  });

  app.post('/api/admin/tickets/:ticketId/reply', requireAuth, requireAdmin, (req: AuthRequest, res: Response) => {
    const ticket = db.tickets.find((t) => t.id === req.params.ticketId);
    if (!ticket) {
      res.status(404).json({ error: 'Обращение не найдено.' });
      return;
    }
    const body = req.body as { adminReply?: string; status?: 'answered' | 'closed' };
    ticket.adminReply = String(body.adminReply || '').trim().slice(0, 800);
    ticket.status = body.status === 'closed' ? 'closed' : 'answered';
    ticket.updatedAt = Date.now();
    saveDatabase();
    res.json({ ticket });
  });

  app.post('/api/admin/seed', requireAuth, requireAdmin, (_req: AuthRequest, res: Response) => {
    if (db.cards.length === 0) {
      const defaults = createDefaultDb();
      db.cards = defaults.cards;
      saveDatabase();
    }
    res.json({ ok: true });
  });

  // ---- TELEGRAM BOT ADMIN ROUTES ----

  app.post('/api/telegram/webhook', async (req: Request, res: Response) => {
    const expectedSecret = getWebhookSecret();
    const receivedSecret = String(req.headers['x-telegram-bot-api-secret-token'] || '');
    const a = Buffer.from(expectedSecret);
    const b = Buffer.from(receivedSecret);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ error: 'Invalid webhook secret' });
      return;
    }
    try {
      const liveMini = await resolveLiveMiniAppUrl(req);
      await processTelegramUpdate(req.body as TelegramUpdate, liveMini.activeUrl);
      await flushDbToCloud();
    } catch (err) {
      console.error('Telegram webhook error:', err);
    }
    res.status(200).json({ ok: true });
  });

  app.get('/api/telegram/status', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    const tokenConfigured = Boolean(getBotToken());
    const baseUrl = getAppBaseUrl(req);
    const liveMini = await resolveLiveMiniAppUrl(req);
    const miniAppUrl = liveMini.candidateUrl;
    const expectedWebhookUrl = `${baseUrl}/api/telegram/webhook`;
    const cachedSubscribers = Object.values(db.users).filter((u) => isValidChatId(u.telegramChatId)).length;

    if (!tokenConfigured) {
      res.json({
        configured: false,
        transportMode: 'stopped' as BotTransportMode,
        pollingActive: false,
        lastPollingError: '',
        lastPollingOkAtMs: 0,
        botUsername: `@${BOT_USERNAME}`,
        adminChatId: ADMIN_CHAT_ID,
        adminUsername: ADMIN_USERNAME,
        miniAppUrl,
        miniAppLive: liveMini.live,
        miniAppProbeStatus: liveMini.status,
        expectedWebhookUrl,
        webhookUrl: '',
        pendingUpdateCount: 0,
        cachedSubscribers,
        lastReceiptError: lastReceiptForwardDiag.ok ? '' : lastReceiptForwardDiag.error,
        lastReceiptForwardAtMs: lastReceiptForwardDiag.atMs,
        lastReceiptForwardOrderCode: lastReceiptForwardDiag.orderCode,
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
        transportMode: botTransportMode,
        pollingActive,
        lastPollingError,
        lastPollingOkAtMs,
        botUsername: me.username ? `@${me.username}` : `@${BOT_USERNAME}`,
        botName: me.first_name || 'Survivor Shop',
        adminChatId: ADMIN_CHAT_ID,
        adminUsername: ADMIN_USERNAME,
        miniAppUrl,
        miniAppLive: liveMini.live,
        miniAppProbeStatus: liveMini.status,
        expectedWebhookUrl,
        webhookUrl: wh.url || '',
        pendingUpdateCount: wh.pending_update_count || 0,
        lastWebhookError: wh.last_error_message || '',
        cachedSubscribers,
        lastReceiptError: lastReceiptForwardDiag.ok ? '' : lastReceiptForwardDiag.error,
        lastReceiptForwardAtMs: lastReceiptForwardDiag.atMs,
        lastReceiptForwardOrderCode: lastReceiptForwardDiag.orderCode,
      });
    } catch (err) {
      console.error('Failed fetching Telegram status:', err);
      res.status(502).json({ error: 'Не удалось связаться с Telegram Bot API.' });
    }
  });

  app.post('/api/telegram/miniapp-url', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    const rawInput = String((req.body as { url?: string }).url || '').trim();
    const normalized = rawInput ? normalizeMiniAppUrl(rawInput) : '';
    if (rawInput && !normalized) {
      res.status(400).json({ error: 'Укажите корректный публичный HTTPS URL мини-аппа.' });
      return;
    }
    db.publicMiniAppUrl = normalized;
    saveDatabase();
    cachedMiniAppProbe = null;
    const liveMini = await resolveLiveMiniAppUrl(req, true);
    if (getBotToken()) {
      await configureBotCommandsAndMiniAppMenu(liveMini.activeUrl);
    }
    recordBotActivity(
      'system',
      `URL мини-аппа обновлён: ${liveMini.candidateUrl} (${liveMini.live ? 'HTTP 200' : `HTTP ${liveMini.status || 0}`})`,
    );
    res.json({
      ok: true,
      miniAppUrl: liveMini.candidateUrl,
      miniAppLive: liveMini.live,
      miniAppProbeStatus: liveMini.status,
    });
  });

  app.post('/api/telegram/start-polling', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    const liveMini = await resolveLiveMiniAppUrl(req, true);
    const result = await startTelegramPolling(liveMini.activeUrl);
    if (!result.ok) {
      res.status(400).json({ error: result.error || 'Не удалось запустить Long Polling.' });
      return;
    }
    res.json({
      ok: true,
      transportMode: botTransportMode,
      commandsConfigured: result.commandsConfigured,
      menuButtonConfigured: result.menuButtonConfigured,
    });
  });

  app.post('/api/telegram/setup-webhook', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    if (!getBotToken()) {
      res.status(400).json({ error: 'Добавьте TELEGRAM_BOT_TOKEN в Settings → Secrets.' });
      return;
    }
    const baseUrl = getAppBaseUrl(req);
    if (!baseUrl.startsWith('https://')) {
      res.status(400).json({ error: `Telegram Webhook требует HTTPS URL. Текущий: ${baseUrl}` });
      return;
    }
    stopTelegramPolling();
    const webhookUrl = `${baseUrl}/api/telegram/webhook`;
    const [whRes, setup] = await Promise.all([
      callTelegramJson('setWebhook', {
        url: webhookUrl,
        secret_token: getWebhookSecret(),
        allowed_updates: ['message', 'callback_query'],
      }),
      configureBotCommandsAndMiniAppMenu(getMiniAppUrl(req)),
    ]);
    if (!whRes.ok) {
      res.status(502).json({ error: whRes.description || 'Ошибка установки webhook.' });
      return;
    }
    botTransportMode = 'webhook';
    res.json({
      ok: true,
      webhookUrl,
      commandsConfigured: setup.commandsConfigured,
      menuButtonConfigured: setup.menuButtonConfigured,
    });
  });

  app.post('/api/telegram/test-admin', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    if (!getBotToken()) {
      res.status(400).json({ error: 'TELEGRAM_BOT_TOKEN не настроен в Settings → Secrets.' });
      return;
    }
    const result = await sendStartWelcome({
      chatId: ADMIN_CHAT_ID,
      firstName: 'Админ Survivor Shop',
      miniAppBaseUrl: getMiniAppUrl(req),
    });
    if (!result.ok) {
      res.status(502).json({
        error: result.description || 'Нажмите /start в @SurvivorShop_bot и повторите тест.',
      });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/telegram/bot-events', requireAuth, requireAdmin, (_req: AuthRequest, res: Response) => {
    const botOrders = Object.values(db.orders)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 30)
      .map((o) => ({
        orderCode: o.orderCode,
        source: o.source || 'web',
        buyerChatId: o.buyerTelegramChatId,
        buyerUsername: o.buyerEmail,
        recipientUsername: o.recipientUsername,
        recipientMode: o.recipientMode,
        starsAmount: o.starsAmount,
        payableUah: o.payableUah,
        cardBank: o.cardBank,
        status: o.status,
        createdAtMs: o.createdAt,
      }));
    res.json({
      activity: botActivityLog,
      botOrders,
      transportMode: botTransportMode,
      pollingActive,
    });
  });

  app.get('/api/telegram/auto-reminders', requireAuth, requireAdmin, (_req: AuthRequest, res: Response) => {
    const trackedSubscribers = Object.values(db.users).filter((u) => isValidChatId(u.telegramChatId)).length;
    res.json({
      ...db.autoReminder,
      trackedSubscribers,
      templatesPreview: RE_ENGAGEMENT_TEMPLATES.map((fn) => fn('Алексей').replace(/<[^>]+>/g, '')),
    });
  });

  app.post('/api/telegram/auto-reminders', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    const body = req.body as Partial<AutoReminderState> & { runNow?: boolean };
    if (typeof body.enabled === 'boolean') db.autoReminder.enabled = body.enabled;
    if (typeof body.inactivityDays === 'number') {
      db.autoReminder.inactivityDays = Math.max(0, Math.min(90, Math.round(body.inactivityDays)));
    }
    if (typeof body.cooldownDays === 'number') {
      db.autoReminder.cooldownDays = Math.max(1, Math.min(60, Math.round(body.cooldownDays)));
    }
    if (typeof body.withBanner === 'boolean') db.autoReminder.withBanner = body.withBanner;
    if (typeof body.customMessage === 'string') {
      db.autoReminder.customMessage = body.customMessage.trim().slice(0, 700);
    }
    saveDatabase();

    let runResult: { sent: number; failed: number } | null = null;
    if (body.runNow) {
      runResult = await runAutoReminderCycle(getMiniAppUrl(req));
    }
    const trackedSubscribers = Object.values(db.users).filter((u) => isValidChatId(u.telegramChatId)).length;
    res.json({ ...db.autoReminder, trackedSubscribers, runResult });
  });

  app.post('/api/telegram/send-reminders', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    if (!getBotToken()) {
      res.status(400).json({ error: 'TELEGRAM_BOT_TOKEN не настроен в Settings → Secrets.' });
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
        if (isValidChatId(t.chatId)) targetsMap.set(t.chatId.trim(), (t.name || 'друг').slice(0, 50));
      }
    }
    for (const u of Object.values(db.users)) {
      if (!u.isBlocked && isValidChatId(u.telegramChatId) && u.telegramChatId !== ADMIN_CHAT_ID) {
        if (!targetsMap.has(u.telegramChatId)) {
          targetsMap.set(u.telegramChatId, u.displayName || u.telegramUsername || 'друг');
        }
      }
    }
    if (targetsMap.size === 0) {
      res.status(400).json({ error: 'Нет получателей с Telegram Chat ID.' });
      return;
    }

    const miniAppBaseUrl = getMiniAppUrl(req);
    const customText = (body.customMessage || '').trim().slice(0, 700);
    const banner = body.withBanner !== false ? loadBannerBuffer() : null;
    let sent = 0;
    let failed = 0;
    let idx = 0;
    const now = Date.now();

    for (const [chatId, name] of targetsMap.entries()) {
      const messageText = customText
        ? escapeHtml(customText)
        : RE_ENGAGEMENT_TEMPLATES[idx % RE_ENGAGEMENT_TEMPLATES.length](name);
      idx++;
      const replyMarkup = {
        inline_keyboard: [
          [
            webAppOrCallbackBtn(
              '⭐ Открыть Survivor Shop',
              buildMiniAppUrl(miniAppBaseUrl, { tgChat: chatId, tab: 'buy' }),
              'buy_in_bot:self',
            ),
          ],
        ],
      };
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
        const u = Object.values(db.users).find((x) => x.telegramChatId === chatId);
        if (u) u.lastReminderSentAtMs = now;
      } else {
        failed++;
      }
      await new Promise((r) => setTimeout(r, 45));
    }
    saveDatabase();
    recordBotActivity('reminder', `Ручная отправка «Мы скучаем»: ${sent} успешно, ${failed} с ошибкой`);
    res.json({ ok: true, sent, failed });
  });

  app.post('/api/telegram/broadcast', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    if (!getBotToken()) {
      res.json({ ok: false, skipped: true, sent: 0, failed: 0 });
      return;
    }
    const body = req.body as { title?: string; body?: string; chatIds?: string[]; withBanner?: boolean };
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
    for (const u of Object.values(db.users)) {
      if (!u.isBlocked && isValidChatId(u.telegramChatId)) uniqueChats.add(u.telegramChatId);
    }

    const miniAppBaseUrl = getMiniAppUrl(req);
    const banner = body.withBanner ? loadBannerBuffer() : null;
    const caption = `📣 <b>${escapeHtml(title)}</b>\n\n${escapeHtml(textBody)}`;
    let sent = 0;
    let failed = 0;

    for (const chatId of uniqueChats) {
      const replyMarkup = {
        inline_keyboard: [
          [
            webAppOrCallbackBtn(
              '⭐ Открыть Survivor Shop',
              buildMiniAppUrl(miniAppBaseUrl, { tgChat: chatId }),
              'buy_in_bot:self',
            ),
          ],
        ],
      };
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
      await new Promise((r) => setTimeout(r, 45));
    }
    res.json({ ok: true, sent, failed, totalTargets: uniqueChats.size });
  });

  return app;
}

async function startServer() {
  const app = createExpressApp();

  const schedulerTimer = setInterval(() => {
    if (getBotToken()) {
      void runAutoReminderCycle(getMiniAppUrl());
    }
  }, 15 * 60 * 1000);
  schedulerTimer.unref();

  // Mount Vite in dev or static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vitePkg = 'vite';
    const { createServer: createViteServer } = await import(vitePkg);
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
    if (getBotToken()) {
      void resolveLiveMiniAppUrl(undefined, true)
        .then((liveMini) => startTelegramPolling(liveMini.activeUrl))
        .then((res) => {
          if (res.ok) {
            console.log(`Telegram bot @${BOT_USERNAME} started in Long Polling mode.`);
          } else {
            console.warn(`Telegram bot polling did not start: ${res.error}`);
          }
        });
    }
  });
}

if (!IS_VERCEL) {
  void startServer();
}
