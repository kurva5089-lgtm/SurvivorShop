import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  ADMIN_BOOTSTRAP_EMAIL,
  DEFAULT_ADMIN_ECONOMICS,
  DEFAULT_SHOP_SETTINGS,
  VALIDATION_LIMITS,
  VALIDATION_PATTERNS,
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
  computeVolumeDiscount,
  formatCardSpacing,
  generateOrderCode,
  generateReferralCode,
  generateUniqueKopecks,
  maskCardNumber,
  normalizeUsername,
  round2,
  timestampToMs,
} from './utils';

export function isBootstrapAdmin(user: User | null): boolean {
  if (!user) return false;
  return user.email === ADMIN_BOOTSTRAP_EMAIL && user.emailVerified;
}

export async function checkUserIsAdmin(user: User | null): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  if (user.email === ADMIN_BOOTSTRAP_EMAIL) return true;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function ensureUserProfile(
  authUser: User,
  telegramUsernameHint?: string,
  telegramChatIdHint?: string,
): Promise<UserProfile> {
  const path = `users/${authUser.uid}`;
  const safeChatId =
    telegramChatIdHint && /^[0-9]{5,20}$/.test(telegramChatIdHint.trim())
      ? telegramChatIdHint.trim()
      : '';
  try {
    const userRef = doc(db, 'users', authUser.uid);
    const existing = await getDoc(userRef);
    if (existing.exists()) {
      const existingData = existing.data() as UserProfile;
      if (safeChatId && existingData.telegramChatId !== safeChatId) {
        await updateDoc(userRef, {
          telegramChatId: safeChatId,
          updatedAt: serverTimestamp(),
        });
        return { ...existingData, telegramChatId: safeChatId };
      }
      return existingData;
    }

    const referralCode = generateReferralCode();
    const displayName = (authUser.displayName || authUser.email?.split('@')[0] || 'Пользователь')
      .trim()
      .slice(0, VALIDATION_LIMITS.displayNameMax);
    const normalizedTg = telegramUsernameHint ? normalizeUsername(telegramUsernameHint) : '';
    const safeTg = VALIDATION_PATTERNS.optionalUsername.test(normalizedTg) ? normalizedTg : '';

    const batch = writeBatch(db);
    batch.set(doc(db, 'referral_codes', referralCode), {
      code: referralCode,
      ownerUid: authUser.uid,
      ownerLabel: (safeTg || displayName).slice(0, 64),
      createdAt: serverTimestamp(),
    });

    const newProfilePayload = {
      uid: authUser.uid,
      email: (authUser.email || '').slice(0, 160),
      displayName,
      telegramUsername: safeTg,
      telegramChatId: safeChatId,
      referralCode,
      referredByUid: '',
      referredByCode: '',
      bonusBalanceUah: 0,
      completedOrdersCount: 0,
      totalSpentUah: 0,
      totalReferralEarnedUah: 0,
      isBlocked: false,
      blockReason: '',
      lastBonusOrderId: '',
      lastPurchaseAtMs: 0,
      lastReminderSentAtMs: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    batch.set(userRef, newProfilePayload);
    await batch.commit();

    const created = await getDoc(userRef);
    return created.data() as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserProfileInfo(
  uid: string,
  displayName: string,
  telegramUsername: string,
): Promise<void> {
  const path = `users/${uid}`;
  const cleanName = displayName.trim().slice(0, VALIDATION_LIMITS.displayNameMax);
  const cleanTg = normalizeUsername(telegramUsername).slice(0, VALIDATION_LIMITS.usernameMax);
  if (!cleanName) throw new Error('Введите имя профиля.');
  if (!VALIDATION_PATTERNS.optionalUsername.test(cleanTg)) {
    throw new Error('Неверный формат @username (3–32 латинских символа, цифры или _).');
  }
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: cleanName,
      telegramUsername: cleanTg,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function bindReferralCodeOnce(
  uid: string,
  codeRaw: string,
): Promise<{ referrerLabel: string }> {
  const code = codeRaw.trim().toUpperCase();
  if (!VALIDATION_PATTERNS.referralCode.test(code)) {
    throw new Error('Неверный формат реферального кода.');
  }

  const codeRef = doc(db, 'referral_codes', code);
  let codeSnap;
  try {
    codeSnap = await getDoc(codeRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `referral_codes/${code}`);
  }

  if (!codeSnap.exists()) {
    throw new Error('Реферальный код не найден.');
  }

  const refData = codeSnap.data() as { ownerUid: string; ownerLabel: string };
  if (refData.ownerUid === uid) {
    throw new Error('Самореферал запрещён: нельзя использовать собственный код.');
  }

  const userPath = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      referredByUid: refData.ownerUid,
      referredByCode: code,
      updatedAt: serverTimestamp(),
    });
    return { referrerLabel: refData.ownerLabel };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}

export async function fetchShopSettings(): Promise<ShopSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'shop'));
    if (!snap.exists()) return DEFAULT_SHOP_SETTINGS;
    return snap.data() as ShopSettings;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'settings/shop');
  }
}

export async function saveShopSettings(settings: ShopSettings): Promise<void> {
  try {
    await setDoc(doc(db, 'settings', 'shop'), {
      pricePerStarUah: round2(settings.pricePerStarUah),
      referralPercent: round2(settings.referralPercent),
      newUserMaxStars: Math.round(settings.newUserMaxStars),
      orderTimeoutMinutes: Math.round(settings.orderTimeoutMinutes),
      supportUsername: normalizeUsername(settings.supportUsername) || '@survivor_support',
      volumeDiscounts: settings.volumeDiscounts.slice(0, 6).map((t) => ({
        minStars: Math.round(t.minStars),
        discountPercent: round2(t.discountPercent),
      })),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/shop');
  }
}

export async function fetchAdminEconomics(): Promise<AdminEconomics> {
  try {
    const snap = await getDoc(doc(db, 'admin_config', 'economics'));
    if (!snap.exists()) return DEFAULT_ADMIN_ECONOMICS;
    return snap.data() as AdminEconomics;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'admin_config/economics');
  }
}

export async function saveAdminEconomics(economics: AdminEconomics): Promise<void> {
  try {
    await setDoc(doc(db, 'admin_config', 'economics'), {
      costPerStarUah: round2(economics.costPerStarUah),
      fragmentTonRateUah: round2(economics.fragmentTonRateUah),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'admin_config/economics');
  }
}

export async function fetchPaymentCards(includeInactive: boolean): Promise<PaymentCard[]> {
  try {
    const q = includeInactive
      ? query(collection(db, 'payment_cards'), limit(30))
      : query(collection(db, 'payment_cards'), where('isActive', '==', true), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentCard, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'payment_cards');
  }
}

export async function savePaymentCard(
  card: Omit<PaymentCard, 'id' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<void> {
  const formattedNumber = formatCardSpacing(card.cardNumber);
  if (!VALIDATION_PATTERNS.cardNumber.test(formattedNumber)) {
    throw new Error('Номер карты должен содержать 16 цифр.');
  }
  const id = existingId || `card_${Date.now()}`;
  const path = `payment_cards/${id}`;
  try {
    if (existingId) {
      await updateDoc(doc(db, 'payment_cards', existingId), {
        bankName: card.bankName.trim().slice(0, 48),
        cardNumber: formattedNumber,
        cardHolder: card.cardHolder.trim().slice(0, 80),
        isActive: card.isActive,
        dailyLimitUah: Math.max(0, round2(card.dailyLimitUah)),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'payment_cards', id), {
        bankName: card.bankName.trim().slice(0, 48),
        cardNumber: formattedNumber,
        cardHolder: card.cardHolder.trim().slice(0, 80),
        isActive: card.isActive,
        dailyLimitUah: Math.max(0, round2(card.dailyLimitUah)),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePaymentCard(cardId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'payment_cards', cardId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `payment_cards/${cardId}`);
  }
}

export async function initializeDefaultShopData(): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'settings', 'shop'), {
      ...DEFAULT_SHOP_SETTINGS,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'admin_config', 'economics'), {
      ...DEFAULT_ADMIN_ECONOMICS,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'payment_cards', 'card_mono_primary'), {
      bankName: 'Monobank',
      cardNumber: '5375 4112 8840 1924',
      cardHolder: 'Олександр К. (ФОП)',
      isActive: true,
      dailyLimitUah: 120000,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'payment_cards', 'card_privat_primary'), {
      bankName: 'ПриватБанк',
      cardNumber: '5168 7450 2291 6408',
      cardHolder: 'Олександр К.',
      isActive: true,
      dailyLimitUah: 100000,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/shop');
  }
}

export interface CreateOrderInput {
  profile: UserProfile;
  settings: ShopSettings;
  card: PaymentCard;
  starsAmount: number;
  recipientMode: 'self' | 'gift';
  recipientUsername: string;
  useBonusBalance: boolean;
}

export async function createStarOrder(input: CreateOrderInput): Promise<StarOrder> {
  const { profile, settings, card, starsAmount, recipientMode, useBonusBalance } = input;
  const recipient = normalizeUsername(input.recipientUsername);

  if (profile.isBlocked) {
    throw new Error('Ваш аккаунт ограничен. Обратитесь в поддержку.');
  }
  if (!VALIDATION_PATTERNS.username.test(recipient)) {
    throw new Error('Укажите корректный Telegram @username получателя.');
  }
  if (starsAmount < 50 || starsAmount > 50000) {
    throw new Error('Количество Stars должно быть от 50 до 50 000.');
  }
  if (profile.completedOrdersCount === 0 && starsAmount > settings.newUserMaxStars) {
    throw new Error(
      `Лимит для первого заказа: максимум ${settings.newUserMaxStars.toLocaleString('ru-RU')} ⭐.`,
    );
  }

  const discountPercent = computeVolumeDiscount(starsAmount, settings.volumeDiscounts);
  const rawBase = starsAmount * settings.pricePerStarUah;
  const baseTotalUah = round2(rawBase * (1 - discountPercent / 100));
  const bonusUsedUah = useBonusBalance
    ? round2(Math.min(profile.bonusBalanceUah, baseTotalUah))
    : 0;
  const remainderAfterBonus = round2(Math.max(0, baseTotalUah - bonusUsedUah));
  const uniqueKopecks = remainderAfterBonus > 0 ? generateUniqueKopecks() : 0;
  const payableUah = remainderAfterBonus > 0 ? round2(remainderAfterBonus + uniqueKopecks) : 0;
  const isFullyCoveredByBonus = payableUah === 0;

  const orderId = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const orderCode = generateOrderCode();
  const expiresAtMs = Date.now() + settings.orderTimeoutMinutes * 60 * 1000;

  const orderPayload = {
    orderCode,
    userId: profile.uid,
    buyerEmail: profile.email,
    buyerTelegramChatId: profile.telegramChatId || '',
    recipientMode,
    recipientUsername: recipient,
    starsAmount: Math.round(starsAmount),
    pricePerStarUah: settings.pricePerStarUah,
    discountPercent,
    baseTotalUah,
    bonusUsedUah,
    uniqueKopecks,
    payableUah,
    cardId: card.id,
    cardBank: card.bankName,
    cardNumberMasked: maskCardNumber(card.cardNumber),
    status: isFullyCoveredByBonus ? ('pending_review' as const) : ('awaiting_payment' as const),
    receiptHash: '',
    receiptFileName: '',
    receiptNote: isFullyCoveredByBonus ? 'Оплачено 100% с реферального баланса' : '',
    bankVerifiedByAdmin: false,
    adminNote: '',
    referrerUid: profile.referredByUid || '',
    referralBonusUah: 0,
    expiresAtMs,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'orders', orderId), orderPayload);
    if (bonusUsedUah > 0) {
      const nextBonus = round2(Math.max(0, profile.bonusBalanceUah - bonusUsedUah));
      batch.update(doc(db, 'users', profile.uid), {
        bonusBalanceUah: nextBonus,
        lastBonusOrderId: orderId,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    const snap = await getDoc(doc(db, 'orders', orderId));
    return { id: snap.id, ...(snap.data() as Omit<StarOrder, 'id'>) };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `orders/${orderId}`);
  }
}

export async function checkReceiptHashUnique(hash: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'receipt_fingerprints', hash));
    return !snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `receipt_fingerprints/${hash}`);
  }
}

export async function submitOrderReceipt(params: {
  orderId: string;
  userId: string;
  receiptHash: string;
  receiptFileName: string;
  receiptNote: string;
  previewDataUrl: string;
}): Promise<void> {
  const { orderId, userId, receiptHash, receiptFileName, receiptNote, previewDataUrl } = params;
  if (!VALIDATION_PATTERNS.sha256.test(receiptHash)) {
    throw new Error('Ошибка вычисления контрольной суммы чека.');
  }
  if (previewDataUrl.length > VALIDATION_LIMITS.receiptPreviewMax) {
    throw new Error('Изображение чека слишком большое после сжатия.');
  }

  const unique = await checkReceiptHashUnique(receiptHash);
  if (!unique) {
    throw new Error('Этот скриншот чека уже использовался в другом заказе (защита 1 чек = 1 заказ).');
  }

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'receipt_fingerprints', receiptHash), {
      hash: receiptHash,
      orderId,
      userId,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'order_receipts', orderId), {
      orderId,
      userId,
      receiptHash,
      previewDataUrl,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'orders', orderId), {
      status: 'pending_review',
      receiptHash,
      receiptFileName: receiptFileName.trim().slice(0, 120),
      receiptNote: receiptNote.trim().slice(0, VALIDATION_LIMITS.receiptNoteMax),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `orders/${orderId}`);
  }
}

export async function cancelOrExpireOrder(
  orderId: string,
  nextStatus: 'expired' | 'cancelled',
): Promise<void> {
  try {
    await updateDoc(doc(db, 'orders', orderId), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${orderId}`);
  }
}

export async function fetchOrderReceiptPreview(orderId: string): Promise<OrderReceipt | null> {
  try {
    const snap = await getDoc(doc(db, 'order_receipts', orderId));
    if (!snap.exists()) return null;
    return snap.data() as OrderReceipt;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `order_receipts/${orderId}`);
  }
}

export async function fetchUserOrders(uid: string): Promise<StarOrder[]> {
  try {
    const q = query(collection(db, 'orders'), where('userId', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<StarOrder, 'id'>) }))
      .sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'orders');
  }
}

export async function fetchAllOrdersForAdmin(): Promise<StarOrder[]> {
  try {
    const q = query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(150));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StarOrder, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'orders');
  }
}

export async function adminApproveOrder(params: {
  order: StarOrder;
  referralPercent: number;
  adminNote: string;
}): Promise<{
  referralBonusUah: number;
  buyerTelegramChatId: string;
  referrerTelegramChatId: string;
}> {
  const { order, referralPercent, adminNote } = params;
  const buyerRef = doc(db, 'users', order.userId);
  const buyerSnap = await getDoc(buyerRef);
  const buyerData = buyerSnap.exists() ? (buyerSnap.data() as UserProfile) : null;

  let referrerData: UserProfile | null = null;
  if (order.referrerUid && order.referrerUid !== order.userId) {
    const refSnap = await getDoc(doc(db, 'users', order.referrerUid));
    if (refSnap.exists()) {
      referrerData = refSnap.data() as UserProfile;
    }
  }

  const referralBonusUah =
    referrerData && referralPercent > 0
      ? round2((order.baseTotalUah * referralPercent) / 100)
      : 0;

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'orders', order.id), {
      status: 'completed',
      bankVerifiedByAdmin: true,
      adminNote: adminNote.trim().slice(0, VALIDATION_LIMITS.adminNoteMax),
      referralBonusUah,
      updatedAt: serverTimestamp(),
    });

    if (buyerData) {
      batch.update(buyerRef, {
        completedOrdersCount: (buyerData.completedOrdersCount || 0) + 1,
        totalSpentUah: round2((buyerData.totalSpentUah || 0) + order.baseTotalUah),
        lastPurchaseAtMs: Date.now(),
        updatedAt: serverTimestamp(),
      });
    }

    if (referrerData && referralBonusUah > 0) {
      batch.update(doc(db, 'users', referrerData.uid), {
        bonusBalanceUah: round2((referrerData.bonusBalanceUah || 0) + referralBonusUah),
        totalReferralEarnedUah: round2(
          (referrerData.totalReferralEarnedUah || 0) + referralBonusUah,
        ),
        updatedAt: serverTimestamp(),
      });

      const earningId = `ref_${order.id}`;
      batch.set(doc(db, 'referral_earnings', earningId), {
        referrerUid: referrerData.uid,
        referredUserUid: order.userId,
        referredUsername: order.recipientUsername,
        orderId: order.id,
        orderCode: order.orderCode,
        starsAmount: order.starsAmount,
        orderTotalUah: order.baseTotalUah,
        bonusUah: referralBonusUah,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return {
      referralBonusUah,
      buyerTelegramChatId: order.buyerTelegramChatId || buyerData?.telegramChatId || '',
      referrerTelegramChatId: referrerData?.telegramChatId || '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `orders/${order.id}`);
  }
}

export async function markUsersReminded(uids: string[]): Promise<void> {
  if (uids.length === 0) return;
  try {
    const batch = writeBatch(db);
    const now = Date.now();
    for (const uid of uids.slice(0, 150)) {
      batch.update(doc(db, 'users', uid), {
        lastReminderSentAtMs: now,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'users');
  }
}

export async function adminRejectOrder(params: {
  order: StarOrder;
  adminNote: string;
}): Promise<void> {
  const { order, adminNote } = params;
  const buyerRef = doc(db, 'users', order.userId);
  let buyerData: UserProfile | null = null;
  if (order.bonusUsedUah > 0) {
    const snap = await getDoc(buyerRef);
    if (snap.exists()) buyerData = snap.data() as UserProfile;
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'orders', order.id), {
      status: 'rejected',
      bankVerifiedByAdmin: false,
      adminNote: (adminNote.trim() || 'Платёж не найден в выписке банка').slice(
        0,
        VALIDATION_LIMITS.adminNoteMax,
      ),
      referralBonusUah: 0,
      updatedAt: serverTimestamp(),
    });
    if (buyerData && order.bonusUsedUah > 0) {
      batch.update(buyerRef, {
        bonusBalanceUah: round2((buyerData.bonusBalanceUah || 0) + order.bonusUsedUah),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `orders/${order.id}`);
  }
}

export async function fetchUserReferralEarnings(uid: string): Promise<ReferralEarning[]> {
  try {
    const q = query(
      collection(db, 'referral_earnings'),
      where('referrerUid', '==', uid),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ReferralEarning, 'id'>) }))
      .sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'referral_earnings');
  }
}

export async function fetchBroadcasts(isAdminUser: boolean): Promise<BroadcastMessage[]> {
  try {
    const q = isAdminUser
      ? query(collection(db, 'broadcasts'), orderBy('createdAt', 'desc'), limit(40))
      : query(collection(db, 'broadcasts'), where('isPublished', '==', true), limit(30));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<BroadcastMessage, 'id'>) }))
      .sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'broadcasts');
  }
}

export async function createBroadcast(params: {
  title: string;
  body: string;
  audience: 'all' | 'active_buyers';
  adminUid: string;
}): Promise<void> {
  const id = `bc_${Date.now()}`;
  try {
    await setDoc(doc(db, 'broadcasts', id), {
      title: params.title.trim().slice(0, VALIDATION_LIMITS.broadcastTitleMax),
      body: params.body.trim().slice(0, VALIDATION_LIMITS.broadcastBodyMax),
      audience: params.audience,
      isPublished: true,
      createdBy: params.adminUid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `broadcasts/${id}`);
  }
}

export async function deleteBroadcast(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'broadcasts', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `broadcasts/${id}`);
  }
}

export async function fetchBlacklist(): Promise<BlacklistEntry[]> {
  try {
    const q = query(collection(db, 'blacklist'), orderBy('createdAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BlacklistEntry, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'blacklist');
  }
}

export async function addBlacklistEntry(params: {
  targetIdentifier: string;
  targetUid: string;
  reason: string;
  adminUid: string;
}): Promise<void> {
  const id = `bl_${Date.now()}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'blacklist', id), {
      targetIdentifier: params.targetIdentifier.trim().slice(0, 128),
      targetUid: params.targetUid.trim().slice(0, 128),
      reason: params.reason.trim().slice(0, VALIDATION_LIMITS.reasonMax),
      blockedBy: params.adminUid,
      createdAt: serverTimestamp(),
    });
    if (params.targetUid.trim()) {
      const targetUserRef = doc(db, 'users', params.targetUid.trim());
      const targetSnap = await getDoc(targetUserRef);
      if (targetSnap.exists()) {
        batch.update(targetUserRef, {
          isBlocked: true,
          blockReason: params.reason.trim().slice(0, 200),
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `blacklist/${id}`);
  }
}

export async function removeBlacklistEntry(entry: BlacklistEntry): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'blacklist', entry.id));
    if (entry.targetUid) {
      const targetUserRef = doc(db, 'users', entry.targetUid);
      const targetSnap = await getDoc(targetUserRef);
      if (targetSnap.exists()) {
        batch.update(targetUserRef, {
          isBlocked: false,
          blockReason: '',
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `blacklist/${entry.id}`);
  }
}

export async function fetchAllUsersForAdmin(): Promise<UserProfile[]> {
  try {
    const q = query(collection(db, 'users'), limit(150));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as UserProfile)
      .sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function createSupportTicket(params: {
  userId: string;
  telegramUsername: string;
  orderCode: string;
  subject: string;
  message: string;
}): Promise<void> {
  const id = `tkt_${Date.now()}`;
  try {
    await setDoc(doc(db, 'support_tickets', id), {
      userId: params.userId,
      telegramUsername: params.telegramUsername.trim().slice(0, VALIDATION_LIMITS.usernameMax),
      orderCode: params.orderCode.trim().toUpperCase().slice(0, 16),
      subject: params.subject.trim().slice(0, VALIDATION_LIMITS.subjectMax),
      message: params.message.trim().slice(0, VALIDATION_LIMITS.messageMax),
      status: 'open',
      adminReply: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `support_tickets/${id}`);
  }
}

export async function fetchSupportTickets(
  uid: string,
  isAdminUser: boolean,
): Promise<SupportTicket[]> {
  try {
    const q = isAdminUser
      ? query(collection(db, 'support_tickets'), orderBy('createdAt', 'desc'), limit(80))
      : query(collection(db, 'support_tickets'), where('userId', '==', uid), limit(40));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<SupportTicket, 'id'>) }))
      .sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'support_tickets');
  }
}

export async function replySupportTicket(
  ticketId: string,
  adminReply: string,
  status: 'answered' | 'closed',
): Promise<void> {
  try {
    await updateDoc(doc(db, 'support_tickets', ticketId), {
      adminReply: adminReply.trim().slice(0, VALIDATION_LIMITS.messageMax),
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `support_tickets/${ticketId}`);
  }
}
