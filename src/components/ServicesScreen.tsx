import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Briefcase,
  CreditCard,
  Heart,
  Link2,
  Minus,
  Plus,
  Search,
  ShoppingCart,
  X,
} from 'lucide-react';
import {
  SERVICES_CATALOG,
  type ServiceCatalogItem,
  type ServiceCategory,
} from '../lib/servicesCatalog';
import {
  VALIDATION_PATTERNS,
  type PaymentCard,
  type ShopSettings,
  type StarOrder,
  type UserProfile,
} from '../types/shop';
import { createServiceOrder } from '../lib/shopService';
import {
  formatUah,
  normalizeUsername,
  round2,
  triggerHaptic,
} from '../lib/utils';

const FAVORITES_STORAGE_KEY = 'survivor_shop_services_favorites_v1';

type FilterTab = ServiceCategory | 'favorites';
type SortMode = 'featured' | 'price_asc' | 'price_desc';

interface ServicesScreenProps {
  settings: ShopSettings;
  cards: PaymentCard[];
  profile: UserProfile | null;
  initialServiceId?: string;
  isSignedIn: boolean;
  onSignIn: () => void;
  onOrderCreated: (order: StarOrder) => void;
}

function TonDiamondIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path
        d="M5.4 5.5h13.2c1.2 0 1.95 1.3 1.35 2.35L12.9 20.1c-.4.7-1.4.7-1.8 0L4.05 7.85C3.45 6.8 4.2 5.5 5.4 5.5Z"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <path d="M12 5.5V20" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function formatPriceHryvnia(amount: number): string {
  return `${Math.round(amount).toLocaleString('ru-RU')} ₴`;
}

function formatTon(amount: number): string {
  return amount.toFixed(2).replace('.', ',');
}

export function ServicesScreen({
  settings,
  cards,
  profile,
  initialServiceId,
  isSignedIn,
  onSignIn,
  onOrderCreated,
}: ServicesScreenProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [sortMode, setSortMode] = useState<SortMode>('featured');
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(FAVORITES_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  // Checkout modal state
  const [selectedService, setSelectedService] = useState<ServiceCatalogItem | null>(null);
  const [quantity, setQuantity] = useState<number>(1);
  const [contactInput, setContactInput] = useState<string>('');
  const [targetUrlInput, setTargetUrlInput] = useState<string>('');
  const [selectedCardId, setSelectedCardId] = useState<string>('');
  const [useBonus, setUseBonus] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [buyerAvatarFailed, setBuyerAvatarFailed] = useState<boolean>(false);

  const activeCards = useMemo(() => cards.filter((c) => c.isActive), [cards]);

  useEffect(() => {
    if (!selectedCardId && activeCards.length > 0) {
      setSelectedCardId(activeCards[0].id);
    }
  }, [activeCards, selectedCardId]);

  useEffect(() => {
    if (initialServiceId) {
      const found = SERVICES_CATALOG.find((item) => item.id === initialServiceId);
      if (found) {
        setSelectedService(found);
        setQuantity(1);
        setContactInput(profile?.telegramUsername || '');
        setTargetUrlInput('');
        setErrorMsg('');
      }
    }
  }, [initialServiceId, profile?.telegramUsername]);

  const toggleFavorite = (id: string) => {
    triggerHaptic('light');
    setFavorites((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
      try {
        window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const openCheckout = (item: ServiceCatalogItem) => {
    triggerHaptic('light');
    setSelectedService(item);
    setQuantity(1);
    setContactInput(profile?.telegramUsername || '');
    setTargetUrlInput('');
    setUseBonus(false);
    setErrorMsg('');
    setBuyerAvatarFailed(false);
  };

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = SERVICES_CATALOG.filter((item) => {
      if (filterTab === 'favorites' && !favorites.includes(item.id)) return false;
      if (filterTab !== 'all' && filterTab !== 'favorites' && item.category !== filterTab) {
        return false;
      }
      if (
        q &&
        !item.title.toLowerCase().includes(q) &&
        !item.categoryLabel.toLowerCase().includes(q) &&
        !item.description.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    if (sortMode === 'price_asc') {
      return [...list].sort((a, b) => a.priceUah - b.priceUah);
    }
    if (sortMode === 'price_desc') {
      return [...list].sort((a, b) => b.priceUah - a.priceUah);
    }
    return list;
  }, [searchQuery, filterTab, sortMode, favorites]);

  const counts = useMemo(
    () => ({
      all: SERVICES_CATALOG.length,
      exchanges: SERVICES_CATALOG.filter((i) => i.category === 'exchanges').length,
      development: SERVICES_CATALOG.filter((i) => i.category === 'development').length,
      subscribers: SERVICES_CATALOG.filter((i) => i.category === 'subscribers').length,
      reactions: SERVICES_CATALOG.filter((i) => i.category === 'reactions').length,
      views: SERVICES_CATALOG.filter((i) => i.category === 'views').length,
      referrals: SERVICES_CATALOG.filter((i) => i.category === 'referrals').length,
      favorites: favorites.length,
    }),
    [favorites.length],
  );

  const subtotalUah = selectedService ? round2(selectedService.priceUah * quantity) : 0;
  const bonusAvailable = profile?.bonusBalanceUah || 0;
  const bonusApplied = useBonus ? round2(Math.min(bonusAvailable, subtotalUah)) : 0;
  const estimatedPayableUah = round2(Math.max(0, subtotalUah - bonusApplied));
  const selectedCard = activeCards.find((c) => c.id === selectedCardId) || activeCards[0] || null;

  const handleCheckoutSubmit = async () => {
    setErrorMsg('');
    if (!selectedService) return;

    if (!isSignedIn || !profile) {
      onSignIn();
      return;
    }

    if (profile.isBlocked) {
      setErrorMsg(`Ваш аккаунт ограничен: ${profile.blockReason || 'обратитесь в поддержку.'}`);
      return;
    }

    const normalizedContact = normalizeUsername(
      profile.telegramUsername || contactInput,
    );
    if (!VALIDATION_PATTERNS.username.test(normalizedContact)) {
      setErrorMsg('Введите ваш Telegram @username для связи и выполнения заказа.');
      return;
    }

    const cleanTargetUrl = targetUrlInput.trim();
    if (selectedService.requiresLink && cleanTargetUrl.length < 3) {
      setErrorMsg(`Укажите: ${selectedService.targetLabel.toLowerCase()}.`);
      return;
    }

    if (!selectedCard && estimatedPayableUah > 0) {
      setErrorMsg('Нет активных платёжных карт. Попробуйте позже или напишите в поддержку.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createServiceOrder({
        profile,
        settings,
        card: selectedCard || {
          id: 'bonus_only',
          bankName: 'Бонусный баланс',
          cardNumber: '0000 0000 0000 0000',
          cardHolder: 'Survivor Shop',
          isActive: true,
          dailyLimitUah: 0,
        },
        serviceId: selectedService.id,
        serviceTitle: selectedService.title,
        serviceImageUrl: selectedService.imageUrl,
        serviceUnitPriceUah: selectedService.priceUah,
        serviceTargetUrl: cleanTargetUrl,
        quantity,
        recipientUsername: normalizedContact,
        useBonusBalance: useBonus,
      });
      triggerHaptic('success');
      setSelectedService(null);
      onOrderCreated(created);
    } catch (err) {
      triggerHaptic('error');
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось оформить заказ услуги.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Header & Search */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span>Цифровые товары и продвижение</span>
            <span aria-hidden="true">·</span>
            <span>{SERVICES_CATALOG.length} услуг в наличии</span>
            <span aria-hidden="true">·</span>
            <span>Оплата на карту UA</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Услуги
          </h1>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full lg:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск услуг..."
              className="w-full h-11 pl-10 pr-9 rounded-xl bg-[#121824] border border-white/10 focus:border-[#F5B731] focus:outline-none text-sm text-white placeholder:text-slate-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Очистить поиск"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md text-slate-400 hover:text-white inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            aria-label="Сортировка услуг"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            className="h-11 px-3.5 rounded-xl bg-[#121824] border border-white/10 focus:border-[#F5B731] focus:outline-none text-xs sm:text-sm text-slate-200 cursor-pointer"
          >
            <option value="featured">По умолчанию</option>
            <option value="price_asc">Сначала дешевле</option>
            <option value="price_desc">Сначала дороже</option>
          </select>
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
        {(
          [
            { key: 'all', label: `Все (${counts.all})` },
            { key: 'exchanges', label: `Биржи (${counts.exchanges})` },
            { key: 'development', label: `Разработка (${counts.development})` },
            { key: 'subscribers', label: `Подписчики (${counts.subscribers})` },
            { key: 'reactions', label: `Реакции (${counts.reactions})` },
            { key: 'views', label: `Просмотры (${counts.views})` },
            { key: 'referrals', label: `Рефералы (${counts.referrals})` },
            { key: 'favorites', label: `Избранное (${counts.favorites})` },
          ] as const
        ).map((tab) => {
          const active = filterTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setFilterTab(tab.key);
              }}
              className={`h-9 px-3.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                active
                  ? 'bg-[#F5B731] text-[#0B0F17] font-semibold'
                  : 'bg-[#121824] border border-white/8 text-slate-300 hover:text-white hover:border-white/20'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Services Product Grid */}
      {filteredItems.length === 0 ? (
        <div className="bg-[#121824] border border-white/8 rounded-2xl p-10 text-center space-y-3">
          <Briefcase className="w-8 h-8 text-slate-500 mx-auto" />
          <p className="text-base font-semibold text-white">Услуги не найдены</p>
          <p className="text-sm text-slate-400">
            Измените поисковый запрос или выберите другую категорию.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setFilterTab('all');
            }}
            className="h-10 px-4 rounded-xl bg-white/8 hover:bg-white/15 text-xs font-medium text-white cursor-pointer"
          >
            Показать все {SERVICES_CATALOG.length} услуг
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
          {filteredItems.map((item) => {
            const isFav = favorites.includes(item.id);
            const imgFailed = failedImages[item.id];
            return (
              <div
                key={item.id}
                onClick={() => openCheckout(item)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openCheckout(item);
                  }
                }}
                className="group bg-[#12151C] hover:bg-[#171B24] border border-white/8 hover:border-[#F5B731]/40 rounded-2xl p-2.5 sm:p-3 flex flex-col justify-between gap-2.5 transition-all duration-150 hover:-translate-y-0.5 cursor-pointer"
              >
                <div className="space-y-2.5">
                  {/* Original 4:3 Service Artwork */}
                  <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden bg-[#0B0F17]">
                    {!imgFailed ? (
                      <img
                        src={item.imageUrl}
                        alt={item.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImages((prev) => ({ ...prev, [item.id]: true }))
                        }
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-[#1C2434] to-[#0E131D] flex flex-col items-center justify-center gap-2 p-3 text-center">
                        <Briefcase className="w-8 h-8 text-[#F5B731]" />
                        <span className="text-xs font-semibold text-slate-300">
                          {item.title}
                        </span>
                      </div>
                    )}

                    <button
                      type="button"
                      aria-label={isFav ? 'Убрать из избранного' : 'Добавить в избранное'}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleFavorite(item.id);
                      }}
                      className={`absolute top-2 right-2 w-8 h-8 rounded-full flex items-center justify-center backdrop-blur-sm transition-colors cursor-pointer ${
                        isFav
                          ? 'bg-rose-500/85 text-white'
                          : 'bg-black/45 hover:bg-black/65 text-white/90'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${isFav ? 'fill-white' : ''}`} />
                    </button>
                  </div>

                  {/* Title & Category */}
                  <div className="space-y-1 px-0.5">
                    <h2 className="text-[13px] sm:text-[15px] font-bold text-white leading-snug line-clamp-2 min-h-[2.4em]">
                      {item.title}
                    </h2>
                    <p className="text-[11px] text-slate-400">{item.categoryLabel}</p>
                  </div>
                </div>

                {/* Price + Gold Cart Button */}
                <div className="flex items-end justify-between gap-2 pt-1.5 px-0.5">
                  <div className="min-w-0">
                    <p className="text-[15px] sm:text-lg font-bold text-white font-mono tabular-nums leading-tight">
                      {formatPriceHryvnia(item.priceUah)}
                    </p>
                    <p className="text-[11px] sm:text-xs text-slate-400 font-mono tabular-nums inline-flex items-center gap-1.5 mt-0.5 flex-wrap">
                      <span className="inline-flex items-center gap-0.5">
                        <TonDiamondIcon className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        <span>{formatTon(item.priceTon)}</span>
                      </span>
                      {item.oldPriceUah && (
                        <span className="line-through text-slate-500">
                          {Math.round(item.oldPriceUah)} ₴
                        </span>
                      )}
                    </p>
                  </div>

                  <button
                    type="button"
                    aria-label={`Заказать ${item.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      openCheckout(item);
                    }}
                    className="w-10 h-10 rounded-xl bg-gradient-to-b from-[#F5C557] to-[#D69B2E] hover:brightness-105 active:scale-95 text-[#0B0F17] flex items-center justify-center shrink-0 transition-all cursor-pointer"
                  >
                    <ShoppingCart className="w-4 h-4 stroke-[2.2]" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Service Checkout Modal */}
      {selectedService && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={`Заказ ${selectedService.title}`}
          onClick={() => !submitting && setSelectedService(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg bg-[#121824] border-t sm:border border-white/10 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 space-y-5 max-h-[92vh] overflow-y-auto shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <img
                  src={selectedService.imageUrl}
                  alt={selectedService.title}
                  referrerPolicy="no-referrer"
                  className="w-16 h-14 rounded-xl object-cover border border-white/10 shrink-0"
                />
                <div className="min-w-0 space-y-0.5">
                  <h2 className="text-base sm:text-lg font-bold text-white leading-snug">
                    {selectedService.title}
                  </h2>
                  <p className="text-sm font-bold text-[#F5B731] font-mono tabular-nums">
                    {formatPriceHryvnia(selectedService.priceUah)}{' '}
                    <span className="text-xs font-normal text-slate-400">
                      · {formatTon(selectedService.priceTon)} TON
                    </span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setSelectedService(null)}
                aria-label="Закрыть"
                className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white inline-flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed bg-[#0B0F17] border border-white/8 rounded-xl p-3.5">
              {selectedService.description}
            </p>

            {/* Quantity Stepper */}
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-white">Количество</p>
                <p className="text-xs text-slate-400">От 1 до 20 шт в одном заказе</p>
              </div>
              <div className="inline-flex items-center gap-2 p-1 rounded-xl bg-[#0B0F17] border border-white/10">
                <button
                  type="button"
                  disabled={quantity <= 1}
                  onClick={() => {
                    triggerHaptic('light');
                    setQuantity((q) => Math.max(1, q - 1));
                  }}
                  className="w-9 h-9 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-35 text-white inline-flex items-center justify-center cursor-pointer"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-8 text-center font-mono font-bold text-white tabular-nums">
                  {quantity}
                </span>
                <button
                  type="button"
                  disabled={quantity >= 20}
                  onClick={() => {
                    triggerHaptic('light');
                    setQuantity((q) => Math.min(20, q + 1));
                  }}
                  className="w-9 h-9 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-35 text-white inline-flex items-center justify-center cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Target URL input (for subscribers / views / reactions / referrals) */}
            {selectedService.requiresLink && (
              <div className="space-y-1.5">
                <label
                  htmlFor="service-target-url"
                  className="text-xs text-slate-400 flex items-center gap-1.5"
                >
                  <Link2 className="w-3.5 h-3.5 text-[#F5B731]" />
                  {selectedService.targetLabel}
                </label>
                <input
                  id="service-target-url"
                  type="text"
                  maxLength={240}
                  value={targetUrlInput}
                  onChange={(e) => setTargetUrlInput(e.target.value)}
                  placeholder={selectedService.targetPlaceholder}
                  className="w-full h-11 px-4 rounded-xl bg-[#0B0F17] border border-white/10 focus:border-[#F5B731] focus:outline-none text-sm text-white placeholder:text-slate-600"
                />
              </div>
            )}

            {/* Linked Telegram Contact */}
            {profile?.telegramUsername ? (
              <div className="p-3.5 rounded-xl bg-[#0B0F17] border border-[#F5B731]/30 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {profile.photoUrl && !buyerAvatarFailed ? (
                    <img
                      src={profile.photoUrl}
                      alt={profile.displayName}
                      referrerPolicy="no-referrer"
                      onError={() => setBuyerAvatarFailed(true)}
                      className="w-10 h-10 rounded-full object-cover border border-[#F5B731]/40 shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-[#F5B731]/15 border border-[#F5B731]/40 text-[#F5B731] text-xs font-bold flex items-center justify-center shrink-0">
                      {profile.displayName.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">
                      {profile.displayName}
                    </p>
                    <p className="text-xs font-mono text-[#F5B731] truncate">
                      {profile.telegramUsername}
                    </p>
                  </div>
                </div>
                <span className="text-[11px] text-emerald-400 font-medium shrink-0">
                  Контакт для выдачи
                </span>
              </div>
            ) : (
              <div className="space-y-1.5">
                <label htmlFor="service-contact" className="text-xs text-slate-400 block">
                  Ваш Telegram @username для связи
                </label>
                <input
                  id="service-contact"
                  type="text"
                  maxLength={33}
                  value={contactInput}
                  onChange={(e) => setContactInput(e.target.value)}
                  placeholder="@username"
                  className="w-full h-11 px-4 rounded-xl bg-[#0B0F17] border border-white/10 focus:border-[#F5B731] focus:outline-none text-sm font-mono text-white placeholder:text-slate-600"
                />
              </div>
            )}

            {/* Bank Card Picker */}
            {activeCards.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs text-slate-400 flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 text-[#F5B731]" />
                  Карта для оплаты (Украина)
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {activeCards.map((c) => {
                    const chosen = (selectedCard?.id || '') === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setSelectedCardId(c.id)}
                        className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                          chosen
                            ? 'bg-[#182132] border-[#F5B731]'
                            : 'bg-[#0B0F17] border-white/8 hover:border-white/20'
                        }`}
                      >
                        <p className="text-xs font-semibold text-white truncate">{c.bankName}</p>
                        <p className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
                          •••• {c.cardNumber.replace(/\s+/g, '').slice(-4)}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Bonus balance toggle */}
            {bonusAvailable > 0 && (
              <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#0B0F17] border border-white/8 cursor-pointer">
                <div>
                  <p className="text-xs font-semibold text-white">Списать бонусы</p>
                  <p className="text-[11px] text-slate-400">
                    Доступно {formatUah(bonusAvailable)}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={useBonus}
                  onChange={(e) => setUseBonus(e.target.checked)}
                  className="w-4 h-4 accent-[#F5B731]"
                />
              </label>
            )}

            {/* Total & Submit */}
            <div className="pt-3 border-t border-white/8 space-y-3">
              <div className="flex items-baseline justify-between text-sm">
                <span className="text-slate-400">К оплате (+ уникальные копейки)</span>
                <span className="text-xl font-bold text-[#F5B731] font-mono tabular-nums">
                  {formatUah(estimatedPayableUah)}
                </span>
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleCheckoutSubmit()}
                className="w-full h-12 rounded-xl bg-gradient-to-b from-[#F5C557] to-[#D99B26] hover:brightness-105 disabled:opacity-50 text-[#0B0F17] font-semibold text-sm inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                {submitting ? (
                  'Создаём заказ...'
                ) : (
                  <>
                    <span>Оформить и перейти к оплате</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
