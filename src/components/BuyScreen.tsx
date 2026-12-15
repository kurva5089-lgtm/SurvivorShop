import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Gift,
  Pencil,
  ShieldAlert,
  User,
} from 'lucide-react';
import {
  STAR_PACKAGES,
  VALIDATION_PATTERNS,
  type PaymentCard,
  type ShopSettings,
  type StarOrder,
  type UserProfile,
} from '../types/shop';
import {
  computeVolumeDiscount,
  formatStars,
  formatUah,
  maskCardNumber,
  normalizeUsername,
  round2,
  triggerHaptic,
} from '../lib/utils';
import { createStarOrder } from '../lib/shopService';

interface BuyScreenProps {
  settings: ShopSettings;
  cards: PaymentCard[];
  profile: UserProfile | null;
  initialStars: number;
  initialMode: 'self' | 'gift';
  isSignedIn: boolean;
  onSignIn: () => void;
  onOrderCreated: (order: StarOrder) => void;
}

export function BuyScreen({
  settings,
  cards,
  profile,
  initialStars,
  initialMode,
  isSignedIn,
  onSignIn,
  onOrderCreated,
}: BuyScreenProps) {
  const [starsAmount, setStarsAmount] = useState<number>(initialStars || 100);
  const [customInput, setCustomInput] = useState<string>(String(initialStars || 100));
  const [recipientMode, setRecipientMode] = useState<'self' | 'gift'>(initialMode);
  const [recipientUsername, setRecipientUsername] = useState<string>(
    initialMode === 'self' ? profile?.telegramUsername || '' : '',
  );
  const [editingSelfUsername, setEditingSelfUsername] = useState<boolean>(false);
  const [selectedCardId, setSelectedCardId] = useState<string>(cards[0]?.id || '');
  const [useBonusBalance, setUseBonusBalance] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    setStarsAmount(initialStars);
    setCustomInput(String(initialStars));
  }, [initialStars]);

  useEffect(() => {
    setRecipientMode(initialMode);
    if (initialMode === 'self') {
      setEditingSelfUsername(false);
      if (profile?.telegramUsername) {
        setRecipientUsername(profile.telegramUsername);
      }
    } else if (initialMode === 'gift') {
      setRecipientUsername('');
    }
  }, [initialMode, profile?.telegramUsername]);

  useEffect(() => {
    if (recipientMode === 'self' && !editingSelfUsername && profile?.telegramUsername) {
      setRecipientUsername(profile.telegramUsername);
    }
  }, [recipientMode, editingSelfUsername, profile?.telegramUsername]);

  useEffect(() => {
    if (!selectedCardId && cards.length > 0) {
      setSelectedCardId(cards[0].id);
    }
  }, [cards, selectedCardId]);

  const activeCards = cards.filter((c) => c.isActive);
  const selectedCard = activeCards.find((c) => c.id === selectedCardId) || activeCards[0] || null;

  const isNewUser = profile !== null && profile.completedOrdersCount === 0;
  const exceedsNewUserLimit = isNewUser && starsAmount > settings.newUserMaxStars;

  const discountPercent = computeVolumeDiscount(starsAmount, settings.volumeDiscounts);
  const rawPrice = round2(starsAmount * settings.pricePerStarUah);
  const baseTotalUah = round2(rawPrice * (1 - discountPercent / 100));
  const availableBonus = profile?.bonusBalanceUah || 0;
  const appliedBonus = useBonusBalance ? round2(Math.min(availableBonus, baseTotalUah)) : 0;
  const remainingBeforeKopecks = round2(Math.max(0, baseTotalUah - appliedBonus));

  const normalizedUser = normalizeUsername(recipientUsername);
  const isUsernameValid = VALIDATION_PATTERNS.username.test(normalizedUser);

  const handleSelectPreset = (amount: number) => {
    triggerHaptic('light');
    setStarsAmount(amount);
    setCustomInput(String(amount));
    setErrorMsg('');
  };

  const handleCustomChange = (val: string) => {
    setCustomInput(val);
    const num = parseInt(val.replace(/\D/g, ''), 10);
    if (!Number.isNaN(num)) {
      setStarsAmount(Math.min(50000, Math.max(0, num)));
    } else {
      setStarsAmount(0);
    }
    setErrorMsg('');
  };

  const handleCreateOrder = async () => {
    setErrorMsg('');
    if (!isSignedIn || !profile) {
      onSignIn();
      return;
    }
    if (profile.isBlocked) {
      setErrorMsg(
        `Оформление ограничено: ${profile.blockReason || 'аккаунт в чёрном списке.'}`,
      );
      return;
    }
    if (starsAmount < 50 || starsAmount > 50000) {
      setErrorMsg('Укажите количество от 50 до 50 000 ⭐.');
      return;
    }
    if (exceedsNewUserLimit) {
      setErrorMsg(
        `Для первого заказа действует лимит до ${settings.newUserMaxStars.toLocaleString('ru-RU')} ⭐. После первой подтверждённой покупки лимит снимется.`,
      );
      return;
    }
    if (!isUsernameValid) {
      setErrorMsg('Введите корректный Telegram @username получателя (например, @alex_ua).');
      return;
    }
    if (!selectedCard && remainingBeforeKopecks > 0) {
      setErrorMsg(
        'Сейчас нет активных карт для оплаты. Администратор должен добавить карту в админ-панели.',
      );
      return;
    }

    const fallbackCard: PaymentCard = selectedCard || {
      id: 'bonus_only',
      bankName: 'Бонусный баланс',
      cardNumber: '0000 0000 0000 0000',
      cardHolder: 'Survivor Shop',
      isActive: true,
      dailyLimitUah: 0,
    };

    setSubmitting(true);
    try {
      const created = await createStarOrder({
        profile,
        settings,
        card: fallbackCard,
        starsAmount,
        recipientMode,
        recipientUsername: normalizedUser,
        useBonusBalance,
      });
      triggerHaptic('success');
      onOrderCreated(created);
    } catch (err) {
      triggerHaptic('error');
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось создать заказ.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      <div className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-bold text-white">Оформление заказа</h1>
        <p className="text-sm text-slate-400">
          Выберите пакет Stars, укажите получателя и украинский банк для перевода
        </p>
      </div>

      {profile?.isBlocked && (
        <div className="bg-rose-500/10 border border-rose-500/30 rounded-2xl p-4 flex items-start gap-3 text-rose-200 text-sm">
          <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Оформление заказов приостановлено</p>
            <p className="text-rose-200/80 text-xs mt-0.5">
              {profile.blockReason || 'Ваш аккаунт ограничен администратором.'}
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Configuration */}
        <div className="lg:col-span-7 space-y-6">
          {/* Recipient Mode */}
          <div className="bg-[#121824] border border-white/8 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">1. Кому отправить Stars</h2>
              <span className="text-xs text-slate-400">Доставка через Fragment</span>
            </div>

            <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#0B0F17] rounded-xl border border-white/6">
              <button
                type="button"
                onClick={() => {
                  setRecipientMode('self');
                  setEditingSelfUsername(false);
                  if (profile?.telegramUsername) setRecipientUsername(profile.telegramUsername);
                }}
                className={`h-10 rounded-lg text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  recipientMode === 'self'
                    ? 'bg-[#182132] text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <User className="w-4 h-4 text-[#F5B731]" />
                Себе
              </button>
              <button
                type="button"
                onClick={() => {
                  setRecipientMode('gift');
                  setEditingSelfUsername(false);
                  if (recipientUsername === profile?.telegramUsername) setRecipientUsername('');
                }}
                className={`h-10 rounded-lg text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  recipientMode === 'gift'
                    ? 'bg-[#182132] text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Gift className="w-4 h-4 text-[#F5B731]" />
                В подарок
              </button>
            </div>

            {recipientMode === 'self' && profile && (profile.telegramUsername || profile.telegramChatId) && (
              <div className="p-4 rounded-xl bg-[#0B0F17] border border-[#F5B731]/35 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {profile.photoUrl ? (
                    <img
                      src={profile.photoUrl}
                      alt={profile.displayName}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-full object-cover border border-white/15 shrink-0"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-full bg-[#F5B731]/15 border border-[#F5B731]/35 text-[#F5B731] font-bold text-sm flex items-center justify-center shrink-0">
                      {(profile.displayName || profile.telegramUsername || 'TG')
                        .replace(/^@/, '')
                        .slice(0, 2)
                        .toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Ваш Telegram-профиль привязан</span>
                    </div>
                    <p className="text-sm font-semibold text-white truncate mt-0.5">
                      {profile.displayName}
                    </p>
                    <p className="text-xs font-mono text-[#F5B731] truncate">
                      {profile.telegramUsername || `ID ${profile.telegramChatId} · укажите @username`}
                    </p>
                  </div>
                </div>
                {profile.telegramUsername && (
                  <button
                    type="button"
                    onClick={() => setEditingSelfUsername((v) => !v)}
                    className="h-9 px-3 rounded-lg bg-white/6 hover:bg-white/12 text-xs text-slate-300 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    {editingSelfUsername ? 'Готово' : 'Изменить'}
                  </button>
                )}
              </div>
            )}

            {(recipientMode === 'gift' || !profile?.telegramUsername || editingSelfUsername) && (
              <div className="space-y-1.5">
                <label htmlFor="recipient-username" className="text-xs text-slate-400 block">
                  {recipientMode === 'gift'
                    ? 'Telegram @username друга (получателя подарка)'
                    : 'Ваш Telegram @username для зачисления Stars'}
                </label>
                <input
                  id="recipient-username"
                  type="text"
                  value={recipientUsername}
                  onChange={(e) => {
                    setRecipientUsername(e.target.value);
                    setErrorMsg('');
                  }}
                  placeholder="@username"
                  className="w-full h-11 px-4 rounded-xl bg-[#0B0F17] border border-white/10 focus:border-[#F5B731] focus:outline-none text-sm text-white font-mono placeholder:text-slate-600"
                />
                <p className="text-xs text-slate-500">
                  {recipientMode === 'gift'
                    ? 'Проверьте написание: Stars поступят напрямую на аккаунт получателя.'
                    : 'При открытии через @SurvivorShop_bot ваш @username подставляется автоматически.'}
                </p>
              </div>
            )}
          </div>

          {/* Package selection */}
          <div className="bg-[#121824] border border-white/8 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">2. Выберите пакет Stars</h2>
              <span className="text-xs font-mono text-[#F5B731] tabular-nums">
                1 ⭐ = {formatUah(settings.pricePerStarUah)}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {STAR_PACKAGES.map((pkg) => {
                const selected = starsAmount === pkg;
                const tierDisc = computeVolumeDiscount(pkg, settings.volumeDiscounts);
                const pkgPrice = round2(pkg * settings.pricePerStarUah * (1 - tierDisc / 100));
                return (
                  <button
                    key={pkg}
                    type="button"
                    onClick={() => handleSelectPreset(pkg)}
                    className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#182132] border-[#F5B731] text-white'
                        : 'bg-[#0B0F17] border-white/8 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    <p className="text-base font-bold font-mono tabular-nums">{formatStars(pkg)}</p>
                    <p className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                      {formatUah(pkgPrice)}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5 pt-1">
              <label htmlFor="custom-stars" className="text-xs text-slate-400 block">
                Или введите своё количество (от 50 до 50 000 ⭐)
              </label>
              <input
                id="custom-stars"
                type="number"
                min={50}
                max={50000}
                step={10}
                value={customInput}
                onChange={(e) => handleCustomChange(e.target.value)}
                className="w-full h-11 px-4 rounded-xl bg-[#0B0F17] border border-white/10 focus:border-[#F5B731] focus:outline-none text-sm text-white font-mono tabular-nums"
              />
            </div>

            {isNewUser && (
              <p className="text-xs text-amber-300/90">
                Антифрод-лимит для новых пользователей: первый заказ до{' '}
                <span className="font-mono font-semibold tabular-nums">
                  {settings.newUserMaxStars.toLocaleString('ru-RU')} ⭐
                </span>
                .
              </p>
            )}
          </div>

          {/* Payment card selection */}
          <div className="bg-[#121824] border border-white/8 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">3. Банк Украины для оплаты</h2>
              <CreditCard className="w-4 h-4 text-slate-400" />
            </div>

            {activeCards.length === 0 ? (
              <p className="text-sm text-slate-400">
                {isSignedIn
                  ? 'Активные карты ещё не добавлены администратором. Откройте админ-панель, чтобы инициализировать реквизиты Monobank / ПриватБанк.'
                  : 'Войдите в аккаунт, чтобы увидеть доступные карты для оплаты.'}
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {activeCards.map((card) => {
                  const isPicked = selectedCard?.id === card.id;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => setSelectedCardId(card.id)}
                      className={`p-4 rounded-xl border text-left transition-colors cursor-pointer ${
                        isPicked
                          ? 'bg-[#182132] border-[#F5B731]'
                          : 'bg-[#0B0F17] border-white/8 hover:border-white/25'
                      }`}
                    >
                      <p className="text-sm font-semibold text-white">{card.bankName}</p>
                      <p className="text-xs font-mono text-slate-400 mt-1 tabular-nums">
                        {maskCardNumber(card.cardNumber)}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5 truncate">{card.cardHolder}</p>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Bonus balance toggle */}
            {profile && availableBonus > 0 && (
              <div className="pt-3 border-t border-white/8 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-white">
                    Использовать реферальный баланс
                  </p>
                  <p className="text-xs text-slate-400 font-mono tabular-nums">
                    Доступно: {formatUah(availableBonus)}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={useBonusBalance}
                  onClick={() => setUseBonusBalance((v) => !v)}
                  className={`w-12 h-7 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                    useBonusBalance ? 'bg-[#F5B731]' : 'bg-white/15'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-[#0B0F17] transition-transform absolute top-1 ${
                      useBonusBalance ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right: Live Order Summary */}
        <aside className="lg:col-span-5 bg-[#121824] border border-white/8 rounded-2xl p-6 space-y-5 lg:sticky lg:top-24">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-white">Итог заказа</h2>
            <p className="text-xs text-slate-400">
              После нажатия система сгенерирует уникальный код заказа и копейки
            </p>
          </div>

          <div className="space-y-3 text-sm border-y border-white/8 py-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Получатель</span>
              <span className="font-mono text-white truncate max-w-[190px]">
                {normalizedUser || 'Не указан'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Количество</span>
              <span className="font-mono font-semibold text-white tabular-nums">
                {formatStars(starsAmount)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Базовая стоимость</span>
              <span className="font-mono text-slate-200 tabular-nums">{formatUah(rawPrice)}</span>
            </div>
            {discountPercent > 0 && (
              <div className="flex items-center justify-between gap-2 text-emerald-400">
                <span>Скидка за объём ({discountPercent}%)</span>
                <span className="font-mono tabular-nums">
                  −{formatUah(round2(rawPrice - baseTotalUah))}
                </span>
              </div>
            )}
            {appliedBonus > 0 && (
              <div className="flex items-center justify-between gap-2 text-[#F5B731]">
                <span>Списание бонусов</span>
                <span className="font-mono tabular-nums">−{formatUah(appliedBonus)}</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Антифрод-копейки</span>
              <span className="font-mono text-slate-300 tabular-nums">
                {remainingBeforeKopecks > 0 ? '+0,01–0,49 грн' : '0,00 грн'}
              </span>
            </div>
          </div>

          <div className="flex items-baseline justify-between gap-2">
            <span className="text-sm text-slate-300">К оплате</span>
            <span className="text-2xl font-bold text-[#F5B731] font-mono tabular-nums">
              {formatUah(remainingBeforeKopecks)}
            </span>
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="button"
            disabled={submitting || Boolean(profile?.isBlocked)}
            onClick={handleCreateOrder}
            className="w-full h-12 rounded-xl bg-[#F5B731] hover:bg-[#E5A520] disabled:opacity-50 text-[#0B0F17] font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {!isSignedIn
              ? 'Войти и продолжить'
              : submitting
                ? 'Создаём заказ...'
                : remainingBeforeKopecks === 0
                  ? 'Оплатить бонусами'
                  : 'Получить реквизиты'}
            <ArrowRight className="w-4 h-4" />
          </button>

          <p className="text-xs text-slate-500 leading-relaxed">
            Реквизиты и курс фиксируются на {settings.orderTimeoutMinutes} минут. Обязательно укажите код заказа в комментарии к переводу.
          </p>
        </aside>
      </div>
    </div>
  );
}
