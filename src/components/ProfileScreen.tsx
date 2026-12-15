import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Gift,
  HelpCircle,
  LogOut,
  MessageSquare,
  Package,
  Plus,
  Send,
  Shield,
  User,
  Wallet,
} from 'lucide-react';
import {
  formatOrderItemSummary,
  ORDER_STATUS_META,
  type AppScreen,
  type BroadcastMessage,
  type ShopSettings,
  type StarOrder,
  type SupportTicket,
  type UserProfile,
} from '../types/shop';
import {
  copyToClipboard,
  formatTimestamp,
  formatUah,
  triggerHaptic,
} from '../lib/utils';
import { createSupportTicket, updateUserProfileInfo } from '../lib/shopService';

interface ProfileScreenProps {
  settings: ShopSettings;
  profile: UserProfile | null;
  orders: StarOrder[];
  isAdmin: boolean;
  isSignedIn: boolean;
  broadcasts: BroadcastMessage[];
  tickets: SupportTicket[];
  onSignIn: () => void;
  onOpenAdminLogin: () => void;
  onSignOut: () => void;
  onProfileReload: () => Promise<void>;
  onTicketsReload: () => Promise<void>;
  onOpenAdmin: () => void;
  onNavigate: (screen: AppScreen) => void;
  onOpenOrder: (order: StarOrder) => void;
}

const FAQ_ITEMS = [
  {
    q: 'Как быстро приходят Telegram Stars после оплаты?',
    a: 'После загрузки скриншота чека администратор сверяет поступление в банковском приложении и отправляет Stars через Fragment. Обычно это занимает 3–15 минут в рабочее время.',
  },
  {
    q: 'Зачем в сумме заказа добавляются уникальные копейки?',
    a: 'Уникальные копейки (+0,01–0,49 грн) и код заказа в комментарии позволяют безошибочно отличить ваш перевод в банковской выписке и защищают сервис от поддельных скриншотов.',
  },
  {
    q: 'Можно ли купить Stars другу в подарок?',
    a: 'Да. На экране «Купить» переключите режим на «В подарок» и введите @username получателя. Stars зачислятся напрямую на его Telegram-аккаунт.',
  },
  {
    q: 'Почему для первого заказа стоит лимит по количеству Stars?',
    a: 'Это базовая антифрод-мера для новых аккаунтов. После первой успешно подтверждённой покупки лимит снимается автоматически.',
  },
];

export function ProfileScreen({
  settings,
  profile,
  orders,
  isAdmin,
  isSignedIn,
  broadcasts,
  tickets,
  onSignIn,
  onOpenAdminLogin,
  onProfileReload,
  onTicketsReload,
  onOpenAdmin,
  onNavigate,
  onOpenOrder,
}: ProfileScreenProps) {
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [telegramUsername, setTelegramUsername] = useState(profile?.telegramUsername || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState('');
  const [profileErr, setProfileErr] = useState('');
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName || '');
      setTelegramUsername(profile.telegramUsername || '');
      setAvatarFailed(false);
    }
  }, [profile?.uid, profile?.displayName, profile?.telegramUsername, profile?.photoUrl]);

  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [ticketOrderCode, setTicketOrderCode] = useState('');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMessage, setTicketMessage] = useState('');
  const [sendingTicket, setSendingTicket] = useState(false);
  const [ticketNotice, setTicketNotice] = useState('');
  const [ticketErr, setTicketErr] = useState('');

  const orderStats = useMemo(() => {
    const total = orders.length;
    const completed = orders.filter((o) => o.status === 'completed').length;
    const inProgress = orders.filter(
      (o) => o.status === 'awaiting_payment' || o.status === 'pending_review',
    ).length;
    return {
      total: Math.max(total, profile?.completedOrdersCount || 0),
      completed: Math.max(completed, profile?.completedOrdersCount || 0),
      inProgress,
    };
  }, [orders, profile?.completedOrdersCount]);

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

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setProfileMsg('');
    setProfileErr('');
    setSavingProfile(true);
    try {
      await updateUserProfileInfo(profile.uid, displayName, telegramUsername);
      triggerHaptic('success');
      setProfileMsg('Профиль обновлён.');
      await onProfileReload();
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Ошибка сохранения профиля.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setTicketNotice('');
    setTicketErr('');
    if (ticketSubject.trim().length < 2 || ticketMessage.trim().length < 4) {
      setTicketErr('Заполните тему и описание вопроса.');
      return;
    }
    setSendingTicket(true);
    try {
      await createSupportTicket({
        userId: profile.uid,
        telegramUsername: profile.telegramUsername,
        orderCode: ticketOrderCode,
        subject: ticketSubject,
        message: ticketMessage,
      });
      triggerHaptic('success');
      setTicketOrderCode('');
      setTicketSubject('');
      setTicketMessage('');
      setTicketNotice('Обращение отправлено в поддержку. Ответ появится в этом разделе.');
      await onTicketsReload();
    } catch (err) {
      setTicketErr(err instanceof Error ? err.message : 'Не удалось отправить обращение.');
    } finally {
      setSendingTicket(false);
    }
  };

  if (!isSignedIn || !profile) {
    return (
      <div className="bg-[#121824] border border-white/8 rounded-2xl p-8 max-w-lg mx-auto text-center space-y-4 my-8">
        <User className="w-10 h-10 text-[#F5B731] mx-auto" />
        <div className="space-y-1">
          <h1 className="text-xl font-bold text-white">Профиль и поддержка</h1>
          <p className="text-sm text-slate-400">
            Войдите, чтобы привязать Telegram @username, видеть уведомления бота и обращаться в поддержку.
          </p>
        </div>
        <button
          type="button"
          onClick={onSignIn}
          className="h-11 px-6 rounded-xl bg-[#F5B731] hover:bg-[#E5A520] text-[#0B0F17] font-semibold text-sm transition-colors cursor-pointer"
        >
          Войти по Telegram @username
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-8">
      {/* Telegram Hero Profile Card (Avatar + Name + Copyable ID + Balance + CTA) */}
      <section className="rounded-3xl bg-gradient-to-b from-[#171D2A] to-[#111622] border border-[#F5B731]/25 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            {profile.photoUrl && !avatarFailed ? (
              <img
                src={profile.photoUrl}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-16 h-16 rounded-full object-cover border-2 border-[#F5B731]/45 shrink-0"
              />
            ) : (
              <div className="w-16 h-16 rounded-full bg-[#F5B731]/15 border-2 border-[#F5B731]/45 text-[#F5B731] font-bold text-lg flex items-center justify-center shrink-0">
                {(profile.displayName || profile.telegramUsername || 'TG')
                  .replace(/^@/, '')
                  .slice(0, 2)
                  .toUpperCase()}
              </div>
            )}

            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold text-white truncate">
                  {profile.displayName}
                </h1>
                {profile.telegramUsername && (
                  <span className="text-xs sm:text-sm font-mono text-[#F5B731]">
                    {profile.telegramUsername}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {displayTelegramId && (
                  <button
                    type="button"
                    onClick={() => void handleCopyId()}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#0B0F17] border border-white/10 hover:border-[#F5B731]/40 text-xs font-mono text-slate-300 transition-colors cursor-pointer"
                  >
                    <span>ID {displayTelegramId}</span>
                    {copiedId ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAdmin ? (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="h-10 px-4 rounded-xl bg-[#F5B731] hover:bg-[#E5A520] text-[#0B0F17] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5" />
                Админ-панель
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAdminLogin}
                className="h-10 px-4 rounded-xl bg-white/6 hover:bg-white/12 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5 text-[#F5B731]" />
                Вход для админа
              </button>
            )}
            <button
              type="button"
              onClick={onSignIn}
              className="h-10 px-3.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Сменить @username
            </button>
          </div>
        </div>

        {/* Inner Balance Box */}
        <div className="rounded-2xl bg-[#0B0F17]/90 border border-white/8 p-4 sm:p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-sm text-slate-300">
            <Wallet className="w-4 h-4 text-slate-400" />
            <span>Бонусный баланс</span>
          </div>
          <div className="text-right">
            <p className="text-xl sm:text-2xl font-bold text-[#F5B731] font-mono tabular-nums">
              {formatUah(profile.bonusBalanceUah)}
            </p>
            <p className="text-[11px] text-slate-400 font-mono tabular-nums">
              Потрачено: {formatUah(profile.totalSpentUah)}
            </p>
          </div>
        </div>

        {/* Full-width Warm Gold Primary CTA */}
        <button
          type="button"
          onClick={() => onNavigate('buy')}
          className="w-full h-12 px-5 rounded-2xl bg-gradient-to-r from-[#F5C14A] to-[#E5A520] hover:from-[#F8CC64] hover:to-[#EEB12D] text-[#0B0F17] font-semibold text-sm flex items-center justify-between transition-all cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <Plus className="w-4 h-4" />
            Купить Telegram Stars
          </span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </section>

      {/* Statistics 3-Card Row */}
      <section className="space-y-3">
        <h2 className="text-lg font-bold text-white">Статистика</h2>
        <div className="grid grid-cols-3 gap-3 sm:gap-4">
          <div className="bg-[#121824] border border-white/8 rounded-2xl p-4 sm:p-5 flex flex-col items-center text-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-[#F5B731]/12 border border-[#F5B731]/25 flex items-center justify-center">
              <Package className="w-4 h-4 text-[#F5B731]" />
            </div>
            <p className="text-2xl font-bold text-white font-mono tabular-nums">{orderStats.total}</p>
            <p className="text-xs text-slate-400">Всего заказов</p>
          </div>

          <div className="bg-[#121824] border border-white/8 rounded-2xl p-4 sm:p-5 flex flex-col items-center text-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center">
              <Check className="w-4 h-4 text-emerald-400" />
            </div>
            <p className="text-2xl font-bold text-white font-mono tabular-nums">
              {orderStats.completed}
            </p>
            <p className="text-xs text-slate-400">Выполнено</p>
          </div>

          <div className="bg-[#121824] border border-white/8 rounded-2xl p-4 sm:p-5 flex flex-col items-center text-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-amber-500/12 border border-amber-500/25 flex items-center justify-center">
              <Clock className="w-4 h-4 text-amber-300" />
            </div>
            <p className="text-2xl font-bold text-white font-mono tabular-nums">
              {orderStats.inProgress}
            </p>
            <p className="text-xs text-slate-400">В обработке</p>
          </div>
        </div>
      </section>

      {/* Referral System Row Card */}
      <button
        type="button"
        onClick={() => onNavigate('friends')}
        className="w-full text-left bg-[#121824] hover:bg-[#161D2C] border border-white/8 hover:border-[#F5B731]/35 rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-4 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-[#F5B731]/12 border border-[#F5B731]/25 flex items-center justify-center shrink-0">
            <Gift className="w-5 h-5 text-[#F5B731]" />
          </div>
          <div className="min-w-0">
            <p className="text-sm sm:text-base font-bold text-white">Реферальная система</p>
            <p className="text-xs sm:text-sm text-slate-400 truncate">
              {settings.referralPercent}% с каждой покупки друга · ссылка на @SurvivorShop_bot
            </p>
          </div>
        </div>
        <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
      </button>

      {/* Purchase History Preview */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">История покупок</h2>
          {orders.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="text-xs font-medium text-[#F5B731] hover:underline cursor-pointer"
            >
              Все заказы →
            </button>
          )}
        </div>
        {orders.length === 0 ? (
          <div className="bg-[#121824] border border-white/8 rounded-2xl p-5 text-sm text-slate-400">
            Покупок пока нет. Нажмите «Купить Telegram Stars», чтобы оформить первый заказ.
          </div>
        ) : (
          <div className="bg-[#121824] border border-white/8 rounded-2xl divide-y divide-white/6 overflow-hidden">
            {orders.slice(0, 5).map((ord) => {
              const meta = ORDER_STATUS_META[ord.status];
              return (
                <button
                  key={ord.id}
                  type="button"
                  onClick={() => onOpenOrder(ord)}
                  className="w-full text-left p-4 hover:bg-white/[0.02] flex items-center justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {(ord.itemType === 'nft' && ord.nftImageUrl) ||
                    (ord.itemType === 'service' && ord.serviceImageUrl) ? (
                      <img
                        src={ord.itemType === 'nft' ? ord.nftImageUrl : ord.serviceImageUrl}
                        alt={ord.nftTitle || ord.serviceTitle || 'Товар'}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-xl object-cover border border-white/10 shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-xl bg-[#0B0F17] border border-white/8 flex items-center justify-center shrink-0">
                        <Package className="w-4 h-4 text-slate-400" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">
                        {ord.itemType === 'nft' || ord.itemType === 'service'
                          ? `${formatOrderItemSummary(ord)} · ${ord.recipientUsername}`
                          : `Telegram Stars · ${formatOrderItemSummary(ord)} · ${ord.recipientUsername}`}
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {formatTimestamp(ord.createdAt)} · <span className={meta.tone}>{meta.label}</span>
                      </p>
                    </div>
                  </div>
                  <p className="text-sm font-bold font-mono text-white tabular-nums shrink-0">
                    {formatUah(ord.payableUah)}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start pt-2">
        {/* Left: Profile & Broadcasts */}
        <div className="lg:col-span-6 space-y-6">
          <form
            onSubmit={handleSaveProfile}
            className="bg-[#121824] border border-white/8 rounded-2xl p-6 space-y-4"
          >
            <h2 className="text-base font-bold text-white">Данные аккаунта</h2>

            <div className="space-y-1.5">
              <label htmlFor="profile-name" className="text-xs text-slate-400 block">
                Имя
              </label>
              <input
                id="profile-name"
                type="text"
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full h-11 px-4 rounded-xl bg-[#0B0F17] border border-white/10 focus:border-[#F5B731] focus:outline-none text-sm text-white"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="profile-tg" className="text-xs text-slate-400 block">
                Ваш Telegram @username (подставляется при покупке «Себе»)
              </label>
              <input
                id="profile-tg"
                type="text"
                maxLength={33}
                value={telegramUsername}
                onChange={(e) => setTelegramUsername(e.target.value)}
                placeholder="@username"
                className="w-full h-11 px-4 rounded-xl bg-[#0B0F17] border border-white/10 focus:border-[#F5B731] focus:outline-none text-sm font-mono text-white placeholder:text-slate-600"
              />
            </div>

            {profileErr && (
              <p className="text-xs text-rose-400 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5" />
                {profileErr}
              </p>
            )}
            {profileMsg && (
              <p className="text-xs text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {profileMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={savingProfile}
              className="h-11 px-5 rounded-xl bg-[#F5B731] hover:bg-[#E5A520] disabled:opacity-50 text-[#0B0F17] text-sm font-semibold transition-colors cursor-pointer"
            >
              {savingProfile ? 'Сохраняем...' : 'Сохранить изменения'}
            </button>
          </form>

          {/* Telegram Bot Sync Card */}
          <div className="bg-[#121824] border border-white/8 rounded-2xl p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h2 className="text-base font-bold text-white">Telegram-бот @SurvivorShop_bot</h2>
                <p className="text-xs text-slate-400">
                  {profile.telegramChatId
                    ? `Синхронизирован (ID ${profile.telegramChatId}) — уведомления о выдаче Stars придут в Telegram`
                    : 'Откройте мини-апп через @SurvivorShop_bot, чтобы получать уведомления о статусе заказов в Telegram'}
                </p>
              </div>
              <Bot className="w-5 h-5 text-[#F5B731] shrink-0" />
            </div>
            <a
              href={`https://t.me/SurvivorShop_bot?start=ref_${profile.referralCode}`}
              target="_blank"
              rel="noreferrer"
              className="h-10 px-4 rounded-xl bg-white/8 hover:bg-white/15 text-white text-xs font-medium inline-flex items-center gap-2 transition-colors"
            >
              Открыть @SurvivorShop_bot →
            </a>
          </div>

          {/* Broadcasts / Bot Notifications */}
          <div className="bg-[#121824] border border-white/8 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">Уведомления и рассылки бота</h2>
              <Bell className="w-4 h-4 text-[#F5B731]" />
            </div>

            {broadcasts.length === 0 ? (
              <p className="text-sm text-slate-400">
                Объявлений от администратора пока нет. Здесь появляются новости о курсе, акциях и статусе сервиса.
              </p>
            ) : (
              <div className="divide-y divide-white/6">
                {broadcasts.map((msg) => (
                  <div key={msg.id} className="py-3.5 first:pt-0 last:pb-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-white">{msg.title}</p>
                      <span className="text-[11px] text-slate-500 whitespace-nowrap">
                        {formatTimestamp(msg.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{msg.body}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Support & FAQ */}
        <div className="lg:col-span-6 space-y-6">
          <form
            onSubmit={handleCreateTicket}
            className="bg-[#121824] border border-white/8 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-white">Написать в поддержку</h2>
                <p className="text-xs text-slate-400">
                  Telegram поддержки: <span className="font-mono text-white">{settings.supportUsername}</span>
                </p>
              </div>
              <MessageSquare className="w-4 h-4 text-[#F5B731]" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="tkt-subject" className="text-xs text-slate-400 block">
                  Тема вопроса
                </label>
                <input
                  id="tkt-subject"
                  type="text"
                  maxLength={100}
                  value={ticketSubject}
                  onChange={(e) => setTicketSubject(e.target.value)}
                  placeholder="Вопрос по чеку / доставке"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#0B0F17] border border-white/10 focus:border-[#F5B731] focus:outline-none text-sm text-white placeholder:text-slate-600"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="tkt-code" className="text-xs text-slate-400 block">
                  Код заказа (если есть)
                </label>
                <input
                  id="tkt-code"
                  type="text"
                  maxLength={16}
                  value={ticketOrderCode}
                  onChange={(e) => setTicketOrderCode(e.target.value.toUpperCase())}
                  placeholder="SRV-XXXXX"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#0B0F17] border border-white/10 focus:border-[#F5B731] focus:outline-none text-sm font-mono text-white placeholder:text-slate-600"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="tkt-msg" className="text-xs text-slate-400 block">
                Сообщение
              </label>
              <textarea
                id="tkt-msg"
                rows={3}
                maxLength={800}
                value={ticketMessage}
                onChange={(e) => setTicketMessage(e.target.value)}
                placeholder="Опишите ситуацию, время перевода и последние 4 цифры карты..."
                className="w-full p-3.5 rounded-xl bg-[#0B0F17] border border-white/10 focus:border-[#F5B731] focus:outline-none text-sm text-white placeholder:text-slate-600 resize-none"
              />
            </div>

            {ticketErr && <p className="text-xs text-rose-400">{ticketErr}</p>}
            {ticketNotice && <p className="text-xs text-emerald-400">{ticketNotice}</p>}

            <button
              type="submit"
              disabled={sendingTicket}
              className="h-11 px-5 rounded-xl bg-white/8 hover:bg-white/15 disabled:opacity-50 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Send className="w-4 h-4 text-[#F5B731]" />
              {sendingTicket ? 'Отправляем...' : 'Отправить обращение'}
            </button>

            {tickets.length > 0 && (
              <div className="pt-4 border-t border-white/8 space-y-3">
                <p className="text-xs font-semibold text-slate-400">Ваши обращения</p>
                {tickets.map((t) => (
                  <div key={t.id} className="p-3.5 rounded-xl bg-[#0B0F17] border border-white/6 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-white">{t.subject}</span>
                      <span
                        className={
                          t.status === 'answered'
                            ? 'text-emerald-400'
                            : t.status === 'closed'
                              ? 'text-slate-400'
                              : 'text-amber-300'
                        }
                      >
                        {t.status === 'open'
                          ? 'Открыто'
                          : t.status === 'answered'
                            ? 'Есть ответ'
                            : 'Закрыто'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">{t.message}</p>
                    {t.adminReply && (
                      <p className="text-xs text-emerald-300 pt-1.5 border-t border-white/6">
                        Поддержка: {t.adminReply}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </form>

          {/* FAQ Accordion */}
          <div className="bg-[#121824] border border-white/8 rounded-2xl p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">Частые вопросы</h2>
              <HelpCircle className="w-4 h-4 text-slate-400" />
            </div>

            <div className="divide-y divide-white/6">
              {FAQ_ITEMS.map((item, idx) => {
                const opened = openFaq === idx;
                return (
                  <div key={item.q} className="py-3 first:pt-0 last:pb-0">
                    <button
                      type="button"
                      onClick={() => setOpenFaq(opened ? null : idx)}
                      className="w-full text-left flex items-center justify-between gap-3 py-1 text-sm font-medium text-white cursor-pointer"
                    >
                      <span>{item.q}</span>
                      <ChevronDown
                        className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                          opened ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {opened && (
                      <p className="text-xs sm:text-sm text-slate-400 leading-relaxed pt-2">
                        {item.a}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
