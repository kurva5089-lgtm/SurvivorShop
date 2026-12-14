import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'survivor-shop-store.json');

export interface StoreVolumeDiscount {
  minStars: number;
  discountPercent: number;
}

export interface StoreShopSettings {
  pricePerStarUah: number;
  referralPercent: number;
  newUserMaxStars: number;
  orderTimeoutMinutes: number;
  supportUsername: string;
  volumeDiscounts: StoreVolumeDiscount[];
  updatedAtMs: number;
}

export interface StoreAdminEconomics {
  costPerStarUah: number;
  fragmentTonRateUah: number;
  updatedAtMs: number;
}

export interface StorePaymentCard {
  id: string;
  bankName: string;
  cardNumber: string;
  cardHolder: string;
  isActive: boolean;
  dailyLimitUah: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface StoreUserProfile {
  uid: string;
  authProvider: 'telegram' | 'google';
  email: string;
  displayName: string;
  telegramUsername: string;
  telegramChatId: string;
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
  lastPurchaseAtMs: number;
  lastReminderSentAtMs: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export type StoreOrderStatus =
  | 'awaiting_payment'
  | 'pending_review'
  | 'completed'
  | 'rejected'
  | 'expired'
  | 'cancelled';

export interface StoreOrder {
  id: string;
  orderCode: string;
  userId: string;
  buyerEmail: string;
  buyerTelegramChatId: string;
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
  status: StoreOrderStatus;
  receiptHash: string;
  receiptFileName: string;
  receiptNote: string;
  bankVerifiedByAdmin: boolean;
  adminNote: string;
  referrerUid: string;
  referralBonusUah: number;
  expiresAtMs: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface StoreOrderReceipt {
  orderId: string;
  userId: string;
  receiptHash: string;
  previewDataUrl: string;
  createdAtMs: number;
}

export interface StoreReferralEarning {
  id: string;
  referrerUid: string;
  referredUserUid: string;
  referredUsername: string;
  orderId: string;
  orderCode: string;
  starsAmount: number;
  orderTotalUah: number;
  bonusUah: number;
  createdAtMs: number;
}

export interface StoreBlacklistEntry {
  id: string;
  targetIdentifier: string;
  targetUid: string;
  reason: string;
  blockedBy: string;
  createdAtMs: number;
}

export interface StoreBroadcast {
  id: string;
  title: string;
  body: string;
  audience: 'all' | 'active_buyers';
  isPublished: boolean;
  createdBy: string;
  createdAtMs: number;
}

export interface StoreSupportTicket {
  id: string;
  userId: string;
  telegramUsername: string;
  orderCode: string;
  subject: string;
  message: string;
  status: 'open' | 'answered' | 'closed';
  adminReply: string;
  createdAtMs: number;
  updatedAtMs: number;
}

interface ShopDatabase {
  settings: StoreShopSettings;
  economics: StoreAdminEconomics;
  cards: Record<string, StorePaymentCard>;
  users: Record<string, StoreUserProfile>;
  referralCodes: Record<string, { code: string; ownerUid: string; ownerLabel: string }>;
  orders: Record<string, StoreOrder>;
  receipts: Record<string, StoreOrderReceipt>;
  receiptFingerprints: Record<string, { hash: string; orderId: string; userId: string; createdAtMs: number }>;
  referralEarnings: Record<string, StoreReferralEarning>;
  blacklist: Record<string, StoreBlacklistEntry>;
  broadcasts: Record<string, StoreBroadcast>;
  tickets: Record<string, StoreSupportTicket>;
}

export function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

export function maskCardNumber(cardNumber: string): string {
  const digits = cardNumber.replace(/\D/g, '');
  if (digits.length < 8) return cardNumber;
  return `${digits.slice(0, 4)} •••• •••• ${digits.slice(-4)}`;
}

export function normalizeUsername(raw: string): string {
  const trimmed = raw.trim().replace(/^@+/, '');
  if (!trimmed) return '';
  return `@${trimmed}`;
}

export function generateCode(prefix: string, len: number): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(len);
  let out = prefix;
  for (let i = 0; i < len; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

export function generateUniqueKopecks(): number {
  const byte = crypto.randomBytes(1)[0];
  return round2(((byte % 49) + 1) / 100);
}

function createInitialDb(): ShopDatabase {
  const now = Date.now();
  return {
    settings: {
      pricePerStarUah: 0.77,
      referralPercent: 2,
      newUserMaxStars: 1000,
      orderTimeoutMinutes: 30,
      supportUsername: '@SurvivorKlan',
      volumeDiscounts: [
        { minStars: 2500, discountPercent: 2 },
        { minStars: 5000, discountPercent: 3 },
      ],
      updatedAtMs: now,
    },
    economics: {
      costPerStarUah: 0.64,
      fragmentTonRateUah: 215,
      updatedAtMs: now,
    },
    cards: {
      card_mono_primary: {
        id: 'card_mono_primary',
        bankName: 'Monobank',
        cardNumber: '5375 4112 8840 1924',
        cardHolder: 'Олександр К. (ФОП)',
        isActive: true,
        dailyLimitUah: 120000,
        createdAtMs: now,
        updatedAtMs: now,
      },
      card_privat_primary: {
        id: 'card_privat_primary',
        bankName: 'ПриватБанк',
        cardNumber: '5168 7450 2291 6408',
        cardHolder: 'Олександр К.',
        isActive: true,
        dailyLimitUah: 100000,
        createdAtMs: now,
        updatedAtMs: now,
      },
    },
    users: {},
    referralCodes: {},
    orders: {},
    receipts: {},
    receiptFingerprints: {},
    referralEarnings: {},
    blacklist: {},
    broadcasts: {},
    tickets: {},
  };
}

let cachedDb: ShopDatabase | null = null;

function loadDb(): ShopDatabase {
  if (cachedDb) return cachedDb;
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<ShopDatabase>;
      const base = createInitialDb();
      cachedDb = {
        ...base,
        ...parsed,
        settings: { ...base.settings, ...(parsed.settings || {}) },
        economics: { ...base.economics, ...(parsed.economics || {}) },
        cards: parsed.cards || base.cards,
        users: parsed.users || {},
        referralCodes: parsed.referralCodes || {},
        orders: parsed.orders || {},
        receipts: parsed.receipts || {},
        receiptFingerprints: parsed.receiptFingerprints || {},
        referralEarnings: parsed.referralEarnings || {},
        blacklist: parsed.blacklist || {},
        broadcasts: parsed.broadcasts || {},
        tickets: parsed.tickets || {},
      };
      return cachedDb;
    }
  } catch (err) {
    console.error('Failed to read store file, initializing clean state:', err);
  }
  cachedDb = createInitialDb();
  persistDb();
  return cachedDb;
}

function persistDb(): void {
  if (!cachedDb) return;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = `${DATA_FILE}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(cachedDb, null, 2), 'utf8');
    fs.renameSync(tmpPath, DATA_FILE);
  } catch (err) {
    console.error('Failed to persist store file:', err);
  }
}

export const shopStore = {
  getSettings(): StoreShopSettings {
    return loadDb().settings;
  },

  saveSettings(next: Partial<StoreShopSettings>): StoreShopSettings {
    const db = loadDb();
    db.settings = {
      pricePerStarUah: round2(Math.max(0.1, Math.min(100, Number(next.pricePerStarUah ?? db.settings.pricePerStarUah)))),
      referralPercent: round2(Math.max(0, Math.min(25, Number(next.referralPercent ?? db.settings.referralPercent)))),
      newUserMaxStars: Math.round(Math.max(50, Math.min(100000, Number(next.newUserMaxStars ?? db.settings.newUserMaxStars)))),
      orderTimeoutMinutes: Math.round(Math.max(5, Math.min(180, Number(next.orderTimeoutMinutes ?? db.settings.orderTimeoutMinutes)))),
      supportUsername: normalizeUsername(next.supportUsername || db.settings.supportUsername) || '@SurvivorKlan',
      volumeDiscounts: Array.isArray(next.volumeDiscounts)
        ? next.volumeDiscounts.slice(0, 6).map((d) => ({
            minStars: Math.round(Number(d.minStars) || 0),
            discountPercent: round2(Math.max(0, Math.min(30, Number(d.discountPercent) || 0))),
          }))
        : db.settings.volumeDiscounts,
      updatedAtMs: Date.now(),
    };
    persistDb();
    return db.settings;
  },

  getEconomics(): StoreAdminEconomics {
    return loadDb().economics;
  },

  saveEconomics(next: Partial<StoreAdminEconomics>): StoreAdminEconomics {
    const db = loadDb();
    db.economics = {
      costPerStarUah: round2(Math.max(0.05, Math.min(100, Number(next.costPerStarUah ?? db.economics.costPerStarUah)))),
      fragmentTonRateUah: round2(Math.max(1, Math.min(100000, Number(next.fragmentTonRateUah ?? db.economics.fragmentTonRateUah)))),
      updatedAtMs: Date.now(),
    };
    persistDb();
    return db.economics;
  },

  resetDefaults(): void {
    const db = loadDb();
    const fresh = createInitialDb();
    db.settings = fresh.settings;
    db.economics = fresh.economics;
    if (Object.keys(db.cards).length === 0) {
      db.cards = fresh.cards;
    }
    persistDb();
  },

  getCards(includeInactive: boolean): StorePaymentCard[] {
    const all = Object.values(loadDb().cards);
    return (includeInactive ? all : all.filter((c) => c.isActive)).sort(
      (a, b) => a.createdAtMs - b.createdAtMs,
    );
  },

  saveCard(
    input: { bankName: string; cardNumber: string; cardHolder: string; isActive: boolean; dailyLimitUah: number },
    existingId?: string,
  ): StorePaymentCard {
    const db = loadDb();
    const now = Date.now();
    const digits = input.cardNumber.replace(/\D/g, '').slice(0, 16);
    if (digits.length < 16) {
      throw new Error('Номер карты должен содержать 16 цифр.');
    }
    const formatted = digits.replace(/(\d{4})(?=\d)/g, '$1 ').trim();
    const id = existingId && db.cards[existingId] ? existingId : `card_${now}`;
    const prev = db.cards[id];
    const card: StorePaymentCard = {
      id,
      bankName: input.bankName.trim().slice(0, 48) || 'Банк UA',
      cardNumber: formatted,
      cardHolder: input.cardHolder.trim().slice(0, 80) || 'Получатель',
      isActive: Boolean(input.isActive),
      dailyLimitUah: Math.max(0, round2(Number(input.dailyLimitUah) || 0)),
      createdAtMs: prev?.createdAtMs || now,
      updatedAtMs: now,
    };
    db.cards[id] = card;
    persistDb();
    return card;
  },

  deleteCard(cardId: string): void {
    const db = loadDb();
    delete db.cards[cardId];
    persistDb();
  },

  upsertUser(params: {
    uid: string;
    authProvider: 'telegram' | 'google';
    displayName: string;
    email?: string;
    telegramUsername?: string;
    telegramChatId?: string;
    initialRefCode?: string;
  }): StoreUserProfile {
    const db = loadDb();
    const now = Date.now();
    const existing = db.users[params.uid];
    const cleanTgUser = params.telegramUsername ? normalizeUsername(params.telegramUsername) : '';
    const validTgUser = /^@[a-zA-Z0-9_]{3,32}$/.test(cleanTgUser) ? cleanTgUser : '';
    const validChatId =
      params.telegramChatId && /^[0-9]{5,20}$/.test(params.telegramChatId.trim())
        ? params.telegramChatId.trim()
        : '';

    if (existing) {
      let changed = false;
      if (validChatId && existing.telegramChatId !== validChatId) {
        existing.telegramChatId = validChatId;
        changed = true;
      }
      if (validTgUser && !existing.telegramUsername) {
        existing.telegramUsername = validTgUser;
        changed = true;
      }
      if (params.displayName && existing.displayName === 'Пользователь') {
        existing.displayName = params.displayName.trim().slice(0, 80);
        changed = true;
      }
      if (params.initialRefCode && !existing.referredByUid) {
        const ref = db.referralCodes[params.initialRefCode.trim().toUpperCase()];
        if (ref && ref.ownerUid !== existing.uid) {
          existing.referredByUid = ref.ownerUid;
          existing.referredByCode = ref.code;
          changed = true;
        }
      }
      if (changed) {
        existing.updatedAtMs = now;
        persistDb();
      }
      return existing;
    }

    let referralCode = generateCode('SV', 6);
    while (db.referralCodes[referralCode]) {
      referralCode = generateCode('SV', 6);
    }

    const displayName = (params.displayName || validTgUser || 'Пользователь').trim().slice(0, 80);
    let referredByUid = '';
    let referredByCode = '';
    if (params.initialRefCode) {
      const code = params.initialRefCode.trim().toUpperCase();
      const ref = db.referralCodes[code];
      if (ref && ref.ownerUid !== params.uid) {
        referredByUid = ref.ownerUid;
        referredByCode = ref.code;
      }
    }

    const profile: StoreUserProfile = {
      uid: params.uid,
      authProvider: params.authProvider,
      email: (params.email || '').slice(0, 160),
      displayName,
      telegramUsername: validTgUser,
      telegramChatId: validChatId,
      referralCode,
      referredByUid,
      referredByCode,
      bonusBalanceUah: 0,
      completedOrdersCount: 0,
      totalSpentUah: 0,
      totalReferralEarnedUah: 0,
      isBlocked: false,
      blockReason: '',
      lastBonusOrderId: '',
      lastPurchaseAtMs: 0,
      lastReminderSentAtMs: 0,
      createdAtMs: now,
      updatedAtMs: now,
    };

    // Check if username or uid is already on blacklist
    const blMatch = Object.values(db.blacklist).find(
      (b) =>
        (b.targetUid && b.targetUid === profile.uid) ||
        (validTgUser && b.targetIdentifier.toLowerCase() === validTgUser.toLowerCase()),
    );
    if (blMatch) {
      profile.isBlocked = true;
      profile.blockReason = blMatch.reason;
    }

    db.users[profile.uid] = profile;
    db.referralCodes[referralCode] = {
      code: referralCode,
      ownerUid: profile.uid,
      ownerLabel: (validTgUser || displayName).slice(0, 64),
    };
    persistDb();
    return profile;
  },

  getUser(uid: string): StoreUserProfile | null {
    return loadDb().users[uid] || null;
  },

  getAllUsers(): StoreUserProfile[] {
    return Object.values(loadDb().users).sort((a, b) => b.createdAtMs - a.createdAtMs);
  },

  updateUserProfile(uid: string, displayName: string, telegramUsername: string): StoreUserProfile {
    const db = loadDb();
    const user = db.users[uid];
    if (!user) throw new Error('Профиль не найден.');
    const cleanName = displayName.trim().slice(0, 80);
    if (!cleanName) throw new Error('Введите имя профиля.');
    const cleanTg = normalizeUsername(telegramUsername).slice(0, 33);
    if (cleanTg && !/^@[a-zA-Z0-9_]{3,32}$/.test(cleanTg)) {
      throw new Error('Неверный формат @username (3–32 латинских символа, цифры или _).');
    }
    user.displayName = cleanName;
    user.telegramUsername = cleanTg;
    user.updatedAtMs = Date.now();
    persistDb();
    return user;
  },

  bindReferrerOnce(uid: string, codeRaw: string): { referrerLabel: string; user: StoreUserProfile } {
    const db = loadDb();
    const user = db.users[uid];
    if (!user) throw new Error('Профиль не найден.');
    if (user.referredByUid) {
      throw new Error('Реферальный код уже привязан ранее.');
    }
    const code = codeRaw.trim().toUpperCase();
    if (!/^[A-Z0-9]{6,12}$/.test(code)) {
      throw new Error('Неверный формат реферального кода.');
    }
    const ref = db.referralCodes[code];
    if (!ref) throw new Error('Реферальный код не найден.');
    if (ref.ownerUid === uid) {
      throw new Error('Самореферал запрещён: нельзя использовать собственный код.');
    }
    user.referredByUid = ref.ownerUid;
    user.referredByCode = ref.code;
    user.updatedAtMs = Date.now();
    persistDb();
    return { referrerLabel: ref.ownerLabel, user };
  },

  createOrder(params: {
    uid: string;
    starsAmount: number;
    recipientMode: 'self' | 'gift';
    recipientUsername: string;
    cardId: string;
    useBonusBalance: boolean;
  }): StoreOrder {
    const db = loadDb();
    const user = db.users[params.uid];
    if (!user) throw new Error('Профиль не найден.');
    if (user.isBlocked) {
      throw new Error(`Оформление ограничено: ${user.blockReason || 'аккаунт в чёрном списке.'}`);
    }

    const starsAmount = Math.round(Number(params.starsAmount));
    if (starsAmount < 50 || starsAmount > 50000) {
      throw new Error('Количество Stars должно быть от 50 до 50 000.');
    }
    if (user.completedOrdersCount === 0 && starsAmount > db.settings.newUserMaxStars) {
      throw new Error(
        `Лимит для первого заказа: максимум ${db.settings.newUserMaxStars.toLocaleString('ru-RU')} ⭐.`,
      );
    }

    const recipient = normalizeUsername(params.recipientUsername);
    if (!/^@[a-zA-Z0-9_]{3,32}$/.test(recipient)) {
      throw new Error('Укажите корректный Telegram @username получателя.');
    }

    let discountPercent = 0;
    for (const tier of db.settings.volumeDiscounts) {
      if (starsAmount >= tier.minStars && tier.discountPercent > discountPercent) {
        discountPercent = tier.discountPercent;
      }
    }
    const rawBase = starsAmount * db.settings.pricePerStarUah;
    const baseTotalUah = round2(rawBase * (1 - discountPercent / 100));
    const bonusUsedUah = params.useBonusBalance
      ? round2(Math.min(user.bonusBalanceUah, baseTotalUah))
      : 0;
    const remainder = round2(Math.max(0, baseTotalUah - bonusUsedUah));
    const uniqueKopecks = remainder > 0 ? generateUniqueKopecks() : 0;
    const payableUah = remainder > 0 ? round2(remainder + uniqueKopecks) : 0;

    const card = db.cards[params.cardId] || Object.values(db.cards).find((c) => c.isActive);
    if (!card && payableUah > 0) {
      throw new Error('Нет активных карт для оплаты.');
    }

    const now = Date.now();
    const orderId = `ord_${now}_${crypto.randomBytes(3).toString('hex')}`;
    const orderCode = generateCode('SRV-', 5);

    const order: StoreOrder = {
      id: orderId,
      orderCode,
      userId: user.uid,
      buyerEmail: user.email || user.telegramUsername || `tg:${user.telegramChatId}`,
      buyerTelegramChatId: user.telegramChatId || '',
      recipientMode: params.recipientMode === 'gift' ? 'gift' : 'self',
      recipientUsername: recipient,
      starsAmount,
      pricePerStarUah: db.settings.pricePerStarUah,
      discountPercent,
      baseTotalUah,
      bonusUsedUah,
      uniqueKopecks,
      payableUah,
      cardId: card ? card.id : 'bonus_only',
      cardBank: card ? card.bankName : 'Бонусный баланс',
      cardNumberMasked: card ? maskCardNumber(card.cardNumber) : 'Бонусный баланс',
      status: payableUah === 0 ? 'pending_review' : 'awaiting_payment',
      receiptHash: '',
      receiptFileName: '',
      receiptNote: payableUah === 0 ? 'Оплачено 100% с реферального баланса' : '',
      bankVerifiedByAdmin: false,
      adminNote: '',
      referrerUid: user.referredByUid || '',
      referralBonusUah: 0,
      expiresAtMs: now + db.settings.orderTimeoutMinutes * 60 * 1000,
      createdAtMs: now,
      updatedAtMs: now,
    };

    db.orders[orderId] = order;
    if (bonusUsedUah > 0) {
      user.bonusBalanceUah = round2(Math.max(0, user.bonusBalanceUah - bonusUsedUah));
      user.lastBonusOrderId = orderId;
      user.updatedAtMs = now;
    }
    persistDb();
    return order;
  },

  submitReceipt(params: {
    orderId: string;
    userId: string;
    receiptHash: string;
    receiptFileName: string;
    receiptNote: string;
    previewDataUrl: string;
  }): StoreOrder {
    const db = loadDb();
    const order = db.orders[params.orderId];
    if (!order || order.userId !== params.userId) {
      throw new Error('Заказ не найден.');
    }
    if (order.status !== 'awaiting_payment') {
      throw new Error('Для этого заказа уже нельзя загрузить чек.');
    }
    if (Date.now() > order.expiresAtMs) {
      order.status = 'expired';
      order.updatedAtMs = Date.now();
      persistDb();
      throw new Error('Время оплаты заказа истекло (30 минут). Создайте новый заказ.');
    }
    if (!/^[a-f0-9]{64}$/.test(params.receiptHash)) {
      throw new Error('Некорректный SHA-256 хэш чека.');
    }
    if (
      params.previewDataUrl.length > 160000 ||
      !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(params.previewDataUrl)
    ) {
      throw new Error('Некорректный формат или размер изображения квитанции.');
    }
    if (db.receiptFingerprints[params.receiptHash]) {
      throw new Error('Этот скриншот чека уже использовался в другом заказе (защита 1 чек = 1 заказ).');
    }

    const now = Date.now();
    db.receiptFingerprints[params.receiptHash] = {
      hash: params.receiptHash,
      orderId: order.id,
      userId: order.userId,
      createdAtMs: now,
    };
    db.receipts[order.id] = {
      orderId: order.id,
      userId: order.userId,
      receiptHash: params.receiptHash,
      previewDataUrl: params.previewDataUrl,
      createdAtMs: now,
    };
    order.status = 'pending_review';
    order.receiptHash = params.receiptHash;
    order.receiptFileName = params.receiptFileName.trim().slice(0, 120);
    order.receiptNote = params.receiptNote.trim().slice(0, 240);
    order.updatedAtMs = now;
    persistDb();
    return order;
  },

  cancelOrExpireOrder(orderId: string, userId: string, nextStatus: 'expired' | 'cancelled'): StoreOrder {
    const db = loadDb();
    const order = db.orders[orderId];
    if (!order || order.userId !== userId) throw new Error('Заказ не найден.');
    if (order.status !== 'awaiting_payment') return order;
    order.status = nextStatus;
    order.updatedAtMs = Date.now();
    // Refund bonus if user cancelled/expired unpaid order
    if (order.bonusUsedUah > 0 && db.users[userId]) {
      db.users[userId].bonusBalanceUah = round2(db.users[userId].bonusBalanceUah + order.bonusUsedUah);
      db.users[userId].updatedAtMs = Date.now();
    }
    persistDb();
    return order;
  },

  getOrdersForUser(uid: string): StoreOrder[] {
    return Object.values(loadDb().orders)
      .filter((o) => o.userId === uid)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  },

  getAllOrders(): StoreOrder[] {
    return Object.values(loadDb().orders).sort((a, b) => b.createdAtMs - a.createdAtMs);
  },

  getOrderReceipt(orderId: string): StoreOrderReceipt | null {
    return loadDb().receipts[orderId] || null;
  },

  adminApproveOrder(orderId: string, adminNote: string): {
    order: StoreOrder;
    referralBonusUah: number;
    buyerTelegramChatId: string;
    referrerTelegramChatId: string;
  } {
    const db = loadDb();
    const order = db.orders[orderId];
    if (!order) throw new Error('Заказ не найден.');
    const now = Date.now();

    const buyer = db.users[order.userId];
    const referrer =
      order.referrerUid && order.referrerUid !== order.userId ? db.users[order.referrerUid] : null;
    const referralBonusUah =
      referrer && db.settings.referralPercent > 0
        ? round2((order.baseTotalUah * db.settings.referralPercent) / 100)
        : 0;

    order.status = 'completed';
    order.bankVerifiedByAdmin = true;
    order.adminNote = adminNote.trim().slice(0, 300);
    order.referralBonusUah = referralBonusUah;
    order.updatedAtMs = now;

    if (buyer) {
      buyer.completedOrdersCount += 1;
      buyer.totalSpentUah = round2(buyer.totalSpentUah + order.baseTotalUah);
      buyer.lastPurchaseAtMs = now;
      buyer.updatedAtMs = now;
    }

    if (referrer && referralBonusUah > 0) {
      referrer.bonusBalanceUah = round2(referrer.bonusBalanceUah + referralBonusUah);
      referrer.totalReferralEarnedUah = round2(referrer.totalReferralEarnedUah + referralBonusUah);
      referrer.updatedAtMs = now;

      const earningId = `ref_${order.id}`;
      db.referralEarnings[earningId] = {
        id: earningId,
        referrerUid: referrer.uid,
        referredUserUid: order.userId,
        referredUsername: order.recipientUsername,
        orderId: order.id,
        orderCode: order.orderCode,
        starsAmount: order.starsAmount,
        orderTotalUah: order.baseTotalUah,
        bonusUah: referralBonusUah,
        createdAtMs: now,
      };
    }

    persistDb();
    return {
      order,
      referralBonusUah,
      buyerTelegramChatId: order.buyerTelegramChatId || buyer?.telegramChatId || '',
      referrerTelegramChatId: referrer?.telegramChatId || '',
    };
  },

  adminRejectOrder(orderId: string, adminNote: string): {
    order: StoreOrder;
    buyerTelegramChatId: string;
  } {
    const db = loadDb();
    const order = db.orders[orderId];
    if (!order) throw new Error('Заказ не найден.');
    const now = Date.now();
    const buyer = db.users[order.userId];

    order.status = 'rejected';
    order.bankVerifiedByAdmin = false;
    order.adminNote = (adminNote.trim() || 'Платёж не найден в выписке банка').slice(0, 300);
    order.referralBonusUah = 0;
    order.updatedAtMs = now;

    if (buyer && order.bonusUsedUah > 0) {
      buyer.bonusBalanceUah = round2(buyer.bonusBalanceUah + order.bonusUsedUah);
      buyer.updatedAtMs = now;
    }

    persistDb();
    return {
      order,
      buyerTelegramChatId: order.buyerTelegramChatId || buyer?.telegramChatId || '',
    };
  },

  getReferralEarnings(uid: string): StoreReferralEarning[] {
    return Object.values(loadDb().referralEarnings)
      .filter((e) => e.referrerUid === uid)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  },

  markUsersReminded(uids: string[]): void {
    const db = loadDb();
    const now = Date.now();
    for (const uid of uids) {
      if (db.users[uid]) {
        db.users[uid].lastReminderSentAtMs = now;
        db.users[uid].updatedAtMs = now;
      }
    }
    persistDb();
  },

  getBlacklist(): StoreBlacklistEntry[] {
    return Object.values(loadDb().blacklist).sort((a, b) => b.createdAtMs - a.createdAtMs);
  },

  addBlacklist(params: { targetIdentifier: string; targetUid: string; reason: string; blockedBy: string }): StoreBlacklistEntry {
    const db = loadDb();
    const now = Date.now();
    const id = `bl_${now}`;
    const entry: StoreBlacklistEntry = {
      id,
      targetIdentifier: params.targetIdentifier.trim().slice(0, 128),
      targetUid: params.targetUid.trim().slice(0, 128),
      reason: params.reason.trim().slice(0, 240),
      blockedBy: params.blockedBy,
      createdAtMs: now,
    };
    db.blacklist[id] = entry;
    if (entry.targetUid && db.users[entry.targetUid]) {
      db.users[entry.targetUid].isBlocked = true;
      db.users[entry.targetUid].blockReason = entry.reason;
      db.users[entry.targetUid].updatedAtMs = now;
    }
    persistDb();
    return entry;
  },

  removeBlacklist(entryId: string): void {
    const db = loadDb();
    const entry = db.blacklist[entryId];
    if (entry?.targetUid && db.users[entry.targetUid]) {
      db.users[entry.targetUid].isBlocked = false;
      db.users[entry.targetUid].blockReason = '';
      db.users[entry.targetUid].updatedAtMs = Date.now();
    }
    delete db.blacklist[entryId];
    persistDb();
  },

  getBroadcasts(): StoreBroadcast[] {
    return Object.values(loadDb().broadcasts)
      .filter((b) => b.isPublished)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  },

  addBroadcast(params: { title: string; body: string; audience: 'all' | 'active_buyers'; createdBy: string }): StoreBroadcast {
    const db = loadDb();
    const now = Date.now();
    const id = `bc_${now}`;
    const msg: StoreBroadcast = {
      id,
      title: params.title.trim().slice(0, 100),
      body: params.body.trim().slice(0, 600),
      audience: params.audience === 'active_buyers' ? 'active_buyers' : 'all',
      isPublished: true,
      createdBy: params.createdBy,
      createdAtMs: now,
    };
    db.broadcasts[id] = msg;
    persistDb();
    return msg;
  },

  deleteBroadcast(id: string): void {
    const db = loadDb();
    delete db.broadcasts[id];
    persistDb();
  },

  getTickets(uid: string, isAdmin: boolean): StoreSupportTicket[] {
    return Object.values(loadDb().tickets)
      .filter((t) => isAdmin || t.userId === uid)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  },

  addTicket(params: {
    userId: string;
    telegramUsername: string;
    orderCode: string;
    subject: string;
    message: string;
  }): StoreSupportTicket {
    const db = loadDb();
    const now = Date.now();
    const id = `tkt_${now}`;
    const ticket: StoreSupportTicket = {
      id,
      userId: params.userId,
      telegramUsername: params.telegramUsername.trim().slice(0, 33),
      orderCode: params.orderCode.trim().toUpperCase().slice(0, 16),
      subject: params.subject.trim().slice(0, 100),
      message: params.message.trim().slice(0, 800),
      status: 'open',
      adminReply: '',
      createdAtMs: now,
      updatedAtMs: now,
    };
    db.tickets[id] = ticket;
    persistDb();
    return ticket;
  },

  replyTicket(ticketId: string, adminReply: string, status: 'answered' | 'closed'): StoreSupportTicket {
    const db = loadDb();
    const t = db.tickets[ticketId];
    if (!t) throw new Error('Обращение не найдено.');
    t.adminReply = adminReply.trim().slice(0, 800);
    t.status = status;
    t.updatedAtMs = Date.now();
    persistDb();
    return t;
  },
};
