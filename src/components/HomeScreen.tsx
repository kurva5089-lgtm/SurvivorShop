import { useState } from 'react';
import {
  ArrowRight,
  Briefcase,
  Check,
  ChevronRight,
  Copy,
  Gift,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Star,
  Users,
} from 'lucide-react';
import {
  formatOrderItemSummary,
  ORDER_STATUS_META,
  STAR_PACKAGES,
  type AppScreen,
  type ShopSettings,
  type StarOrder,
  type UserProfile,
} from '../types/shop';
import { FEATURED_NFT_IDS, NFT_CATALOG, NFT_CATALOG_BY_ID } from '../lib/nftCatalog';
import {
  computeVolumeDiscount,
  copyToClipboard,
  formatStars,
  formatUah,
  round2,
  triggerHaptic,
} from '../lib/utils';

const HERO_IMG = '/src/assets/images/hero_star_emblem_1797281199302.jpg';
const GIFT_IMG = '/src/assets/images/gift_stars_card_1797281198965.jpg';

const HOME_FEATURED_NFTS = FEATURED_NFT_IDS.slice(0, 4)
  .map((id) => NFT_CATALOG_BY_ID[id])
  .filter(Boolean);

interface HomeScreenProps {
  settings: ShopSettings;
  profile: UserProfile | null;
  activeOrder: StarOrder | null;
  isSignedIn: boolean;
  onSignIn: () => void;
  onSelectPackage: (stars: number, mode: 'self' | 'gift') => void;
  onSelectNft: (nftId: string) => void;
  onOpenOrder: (order: StarOrder) => void;
  onNavigate: (screen: AppScreen) => void;
}

export function HomeScreen({
  settings,
  profile,
  activeOrder,
  isSignedIn,
  onSignIn,
  onSelectPackage,
  onSelectNft,
  onOpenOrder,
  onNavigate,
}: HomeScreenProps) {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [giftImgFailed, setGiftImgFailed] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  const displayTelegramId = profile?.telegramChatId || profile?.uid.replace(/^tg_/, '') || '';

  const handleCopyId = async () => {
    if (!displayTelegramId) return;
    const ok = await copyToClipboard(displayTelegramId);
    if (ok) {
      triggerHaptic('light');
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1600);
    }
  };

  return (
    <div className="space-y-8 pb-8">
      {/* Linked Telegram User Identity Card (Avatar + Name + Copyable Telegram ID) */}
      {profile && (
        <div className="bg-gradient-to-r from-[#161C28] via-[#121824] to-[#121824] border border-[#F5B731]/25 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            {profile.photoUrl && !avatarFailed ? (
              <img
                src={profile.photoUrl}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-14 h-14 rounded-full object-cover border-2 border-[#F5B731]/40 shrink-0"
              />
            ) : (
              <div className="w-14 h-14 rounded-full bg-[#F5B731]/15 border-2 border-[#F5B731]/40 text-[#F5B731] font-bold text-base flex items-center justify-center shrink-0">
                {(profile.displayName || profile.telegramUsername || 'TG')
                  .replace(/^@/, '')
                  .slice(0, 2)
                  .toUpperCase()}
              </div>
            )}
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 min-w-0">
                <p className="text-base sm:text-lg font-bold text-white truncate">
                  {profile.displayName}
                </p>
                {profile.telegramUsername && (
                  <span className="text-xs font-mono text-[#F5B731] truncate">
                    {profile.telegramUsername}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {displayTelegramId && (
                  <button
                    type="button"
                    onClick={() => void handleCopyId()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0B0F17] border border-white/10 hover:border-[#F5B731]/40 text-xs font-mono text-slate-300 transition-colors cursor-pointer"
                  >
                    <span>ID {displayTelegramId}</span>
                    {copiedId ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>
                )}
                {!profile.telegramChatId && !profile.telegramUsername && (
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="text-xs text-[#F5B731] hover:underline cursor-pointer"
                  >
                    Привязать @username →
                  </button>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('profile')}
            className="flex items-center gap-3 px-4 py-2.5 rounded-xl bg-[#0B0F17]/90 border border-white/8 hover:border-[#F5B731]/35 transition-colors cursor-pointer"
          >
            <div className="text-right">
              <p className="text-[11px] text-slate-400">Бонусный баланс</p>
              <p className="text-sm sm:text-base font-bold text-[#F5B731] font-mono tabular-nums">
                {formatUah(profile.bonusBalanceUah)}
              </p>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </button>
        </div>
      )}
      {/* Active order quick resume banner */}
      {activeOrder && (
        <div className="bg-[#121824] border border-[#F5B731]/30 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span className="font-mono text-[#F5B731]">{activeOrder.orderCode}</span>
              <span aria-hidden="true">·</span>
              <span className={ORDER_STATUS_META[activeOrder.status].tone}>
                {ORDER_STATUS_META[activeOrder.status].label}
              </span>
              <span aria-hidden="true">·</span>
              <span>{activeOrder.recipientUsername}</span>
            </div>
            <p className="text-sm sm:text-base font-semibold text-white tabular-nums">
              {formatOrderItemSummary(activeOrder)} — к оплате {formatUah(activeOrder.payableUah)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenOrder(activeOrder)}
            className="h-11 px-5 rounded-xl bg-[#F5B731] hover:bg-[#E5A520] text-[#0B0F17] font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {activeOrder.status === 'awaiting_payment' ? 'Перейти к оплате' : 'Открыть заказ'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-[#121824] border border-white/8 rounded-3xl p-6 sm:p-8 lg:p-10 flex flex-col justify-between gap-8">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span>Telegram Mini App</span>
              <span aria-hidden="true">·</span>
              <span>Карты Украины (Mono, Приват и др.)</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[#F5B731] tabular-nums">
                1 ⭐ = {formatUah(settings.pricePerStarUah)}
              </span>
            </div>

            <h1 className="text-3xl sm:text-4xl lg:text-[2.75rem] font-bold tracking-tight text-white leading-[1.12]">
              Telegram Stars за пару тапов — себе или в подарок
            </h1>

            <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-xl">
              Выбирайте нужный пакет, оплачивайте переводом на украинскую карту по уникальному коду заказа и получайте Stars напрямую на любой @username через Fragment.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onSelectPackage(100, 'self')}
              className="h-12 px-6 rounded-xl bg-[#F5B731] hover:bg-[#E5A520] text-[#0B0F17] font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Купить себе
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('nft')}
              className="h-12 px-5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white font-medium text-sm inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-[#F5B731]" />
              NFT-маркет ({NFT_CATALOG.length})
            </button>
            <button
              type="button"
              onClick={() => onNavigate('services')}
              className="h-12 px-5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white font-medium text-sm inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Briefcase className="w-4 h-4 text-[#F5B731]" />
              Услуги (22)
            </button>
            <button
              type="button"
              onClick={() => onSelectPackage(250, 'gift')}
              className="h-12 px-5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white font-medium text-sm inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Gift className="w-4 h-4 text-[#F5B731]" />
              Подарить другу
            </button>
            {!isSignedIn && (
              <button
                type="button"
                onClick={onSignIn}
                className="h-12 px-5 rounded-xl text-slate-300 hover:text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Войти в аккаунт
              </button>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 relative rounded-3xl overflow-hidden border border-white/8 bg-[#121824] min-h-[240px] lg:min-h-[340px]">
          {!heroImgFailed ? (
            <img
              src={HERO_IMG}
              alt="Бронзово-золотая звезда Telegram Stars на темном сланце"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="w-full h-full lg:h-full object-cover"
            />
          ) : (
            <div className="w-full h-full min-h-[240px] bg-gradient-to-br from-[#182132] to-[#0B0F17] flex flex-col items-center justify-center gap-3 p-6">
              <Star className="w-16 h-16 text-[#F5B731]" />
              <span className="text-sm font-semibold text-slate-300">Survivor Shop</span>
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0F17]/90 via-[#0B0F17]/20 to-transparent" />
          <div className="absolute bottom-5 left-5 right-5 flex items-end justify-between gap-4">
            <div>
              <p className="text-xs text-slate-400">Базовый тариф</p>
              <p className="text-xl font-bold text-white font-mono tabular-nums">
                100 ⭐ = {formatUah(round2(100 * settings.pricePerStarUah))}
              </p>
            </div>
            {profile && (
              <button
                type="button"
                onClick={() => onNavigate('friends')}
                className="text-right hover:opacity-85 transition-opacity cursor-pointer"
              >
                <p className="text-xs text-slate-400">Бонусный баланс</p>
                <p className="text-base font-semibold text-[#F5B731] font-mono tabular-nums">
                  {formatUah(profile.bonusBalanceUah)}
                </p>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Full-width 4-column Key Parameters Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#121824] border border-white/8 rounded-2xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Фиксированный курс</p>
          <p className="text-xl font-bold text-white font-mono tabular-nums">
            {formatUah(settings.pricePerStarUah)}
          </p>
          <p className="text-xs text-slate-400">за 1 Telegram Star</p>
        </div>
        <div className="bg-[#121824] border border-white/8 rounded-2xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Реферальный доход</p>
          <p className="text-xl font-bold text-[#F5B731] font-mono tabular-nums">
            {settings.referralPercent}%
          </p>
          <p className="text-xs text-slate-400">пожизненно с покупок друзей</p>
        </div>
        <div className="bg-[#121824] border border-white/8 rounded-2xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Таймаут оплаты</p>
          <p className="text-xl font-bold text-white font-mono tabular-nums">
            {settings.orderTimeoutMinutes} мин
          </p>
          <p className="text-xs text-slate-400">резерв курса и кода заказа</p>
        </div>
        <div className="bg-[#121824] border border-white/8 rounded-2xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Защита платежей</p>
          <p className="text-xl font-bold text-white">Код + копейки</p>
          <p className="text-xs text-slate-400">1 чек на 1 заказ (SHA-256)</p>
        </div>
      </section>

      {/* Packages Grid */}
      <section className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-white">Пакеты Telegram Stars</h2>
            <p className="text-sm text-slate-400">
              Формула: звёзды × {settings.pricePerStarUah.toFixed(2).replace('.', ',')} грн · Нажмите на пакет для быстрого оформления
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('buy')}
            className="text-sm font-medium text-[#F5B731] hover:underline inline-flex items-center gap-1 self-start sm:self-auto cursor-pointer"
          >
            Своё количество
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {STAR_PACKAGES.map((stars) => {
            const discount = computeVolumeDiscount(stars, settings.volumeDiscounts);
            const rawPrice = round2(stars * settings.pricePerStarUah);
            const finalPrice = round2(rawPrice * (1 - discount / 100));
            const isPopular = stars === 500;
            const exceedsNewbie =
              profile !== null &&
              profile.completedOrdersCount === 0 &&
              stars > settings.newUserMaxStars;

            return (
              <button
                key={stars}
                type="button"
                onClick={() => onSelectPackage(stars, 'self')}
                className={`text-left rounded-2xl p-5 border transition-colors flex flex-col justify-between gap-5 cursor-pointer ${
                  isPopular
                    ? 'bg-[#182132] border-[#F5B731]/50 hover:border-[#F5B731]'
                    : 'bg-[#121824] border-white/8 hover:border-white/25'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <span>{isPopular ? 'Популярный выбор' : 'Пакет Stars'}</span>
                      {discount > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-400 font-medium">−{discount}% объём</span>
                        </>
                      )}
                    </div>
                    <p className="text-2xl font-bold text-white font-mono tabular-nums mt-1">
                      {formatStars(stars)}
                    </p>
                  </div>
                  <Star
                    className={`w-5 h-5 shrink-0 ${
                      isPopular ? 'text-[#F5B731] fill-[#F5B731]/20' : 'text-slate-500'
                    }`}
                  />
                </div>

                <div className="flex items-end justify-between gap-2 pt-3 border-t border-white/6">
                  <div>
                    <p className="text-lg font-bold text-[#F5B731] font-mono tabular-nums">
                      {formatUah(finalPrice)}
                    </p>
                    {discount > 0 && (
                      <p className="text-xs text-slate-500 line-through font-mono tabular-nums">
                        {formatUah(rawPrice)}
                      </p>
                    )}
                  </div>
                  <span className="text-xs text-slate-400">
                    {exceedsNewbie ? 'После 1-й покупки' : 'Оформить →'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Featured NFT Market Showcase */}
      <section className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-white">NFT-маркет</h2>
            <p className="text-sm text-slate-400">
              {NFT_CATALOG.length} коллекций Telegram NFT · После оплаты выбор модели из множества вариантов
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('nft')}
            className="text-sm font-medium text-[#F5B731] hover:underline inline-flex items-center gap-1 self-start sm:self-auto cursor-pointer"
          >
            Все {NFT_CATALOG.length} NFT
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {HOME_FEATURED_NFTS.map((nft) => (
            <button
              key={nft.id}
              type="button"
              onClick={() => onSelectNft(nft.id)}
              className="text-left group bg-[#12151C] hover:bg-[#171B24] border border-white/8 hover:border-[#F5B731]/40 rounded-2xl p-2.5 sm:p-3 flex flex-col justify-between gap-2.5 transition-all cursor-pointer"
            >
              <div className="space-y-2">
                <div className="aspect-square w-full rounded-xl overflow-hidden bg-[#0B0F17]">
                  <img
                    src={nft.imageUrl}
                    alt={nft.title}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                  />
                </div>
                <div className="px-0.5 space-y-1">
                  <p className="text-[13px] sm:text-[15px] font-bold text-white line-clamp-1">
                    {nft.title}
                  </p>
                  <p className="text-[11px] sm:text-xs text-slate-400 leading-[1.35] line-clamp-2">
                    {nft.description}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1 px-0.5">
                <span className="text-[15px] sm:text-base font-bold text-white font-mono tabular-nums">
                  {Math.round(nft.priceUah).toLocaleString('ru-RU')} ₴
                </span>
                <span className="w-9 h-9 rounded-xl bg-gradient-to-b from-[#F5C557] to-[#D69B2E] text-[#0B0F17] flex items-center justify-center shrink-0">
                  <ShoppingCart className="w-4 h-4 stroke-[2.2]" />
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Gift & How it works Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-[#121824] border border-white/8 rounded-2xl p-6 sm:p-7 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-lg sm:text-xl font-bold text-white">Как проходит покупка</h2>
            <ShieldCheck className="w-5 h-5 text-[#F5B731] shrink-0" />
          </div>

          <div className="divide-y divide-white/6">
            {[
              {
                num: '01',
                title: 'Выберите пакет и @username',
                desc: 'Укажите свой Telegram или username друга, если покупаете Stars в подарок.',
              },
              {
                num: '02',
                title: 'Переведите точную сумму на карту UA',
                desc: 'Скопируйте номер карты, сумму с уникальными копейками и впишите код заказа в комментарий.',
              },
              {
                num: '03',
                title: 'Загрузите скриншот квитанции',
                desc: 'Система проверяет уникальность чека (1 чек = 1 заказ) и передаёт заявку на ручную сверку по выписке.',
              },
              {
                num: '04',
                title: 'Получите Stars через Fragment',
                desc: 'После подтверждения Stars поступают на указанный аккаунт, а пригласившему начисляется 2% бонуса.',
              },
            ].map((step) => (
              <div key={step.num} className="py-3.5 first:pt-0 last:pb-0 flex items-start gap-4">
                <span className="font-mono text-xs font-semibold text-[#F5B731] pt-0.5 shrink-0">
                  {step.num}.
                </span>
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold text-white">{step.title}</p>
                  <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">{step.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 bg-[#121824] border border-white/8 rounded-2xl overflow-hidden flex flex-col justify-between">
          <div className="relative h-48 sm:h-52">
            {!giftImgFailed ? (
              <img
                src={GIFT_IMG}
                alt="Подарочный жетон Telegram Stars"
                referrerPolicy="no-referrer"
                onError={() => setGiftImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-[#182132] flex items-center justify-center">
                <Gift className="w-12 h-12 text-[#F5B731]" />
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#121824] via-transparent to-transparent" />
          </div>

          <div className="p-6 space-y-4">
            <div className="space-y-1.5">
              <p className="text-xs text-slate-400">Реферальная программа · 2% пожизненно</p>
              <h3 className="text-lg font-bold text-white">
                Приглашайте друзей и оплачивайте Stars бонусами
              </h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Привязка работает один раз при первом входе. После каждого выполненного заказа друга 2% зачисляются на ваш внутренний баланс.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('friends')}
              className="w-full h-11 rounded-xl bg-white/6 hover:bg-white/10 border border-white/10 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Users className="w-4 h-4 text-[#F5B731]" />
              Открыть реферальный кабинет
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
