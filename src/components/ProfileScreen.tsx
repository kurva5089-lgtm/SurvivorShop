import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Bot,
  CheckCircle2,
  ChevronDown,
  HelpCircle,
  LogOut,
  MessageSquare,
  Send,
  Shield,
  User,
} from 'lucide-react';
import type {
  BroadcastMessage,
  ShopSettings,
  SupportTicket,
  UserProfile,
} from '../types/shop';
import { formatTimestamp, formatUah, triggerHaptic } from '../lib/utils';
import { createSupportTicket, updateUserProfileInfo } from '../lib/shopService';

interface ProfileScreenProps {
  settings: ShopSettings;
  profile: UserProfile | null;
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
  isAdmin,
  isSignedIn,
  broadcasts,
  tickets,
  onSignIn,
  onOpenAdminLogin,
  onSignOut,
  onProfileReload,
  onTicketsReload,
  onOpenAdmin,
}: ProfileScreenProps) {
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [telegramUsername, setTelegramUsername] = useState(profile?.telegramUsername || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState('');
  const [profileErr, setProfileErr] = useState('');

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName || '');
      setTelegramUsername(profile.telegramUsername || '');
    }
  }, [profile?.uid, profile?.displayName, profile?.telegramUsername]);

  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [ticketOrderCode, setTicketOrderCode] = useState('');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMessage, setTicketMessage] = useState('');
  const [sendingTicket, setSendingTicket] = useState(false);
  const [ticketNotice, setTicketNotice] = useState('');
  const [ticketErr, setTicketErr] = useState('');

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
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="flex items-center gap-3.5">
          {profile.photoUrl ? (
            <img
              src={profile.photoUrl}
              alt={profile.displayName}
              referrerPolicy="no-referrer"
              className="w-12 h-12 rounded-full object-cover border border-white/15 shrink-0"
            />
          ) : (
            <div className="w-12 h-12 rounded-full bg-[#F5B731]/15 border border-[#F5B731]/35 text-[#F5B731] font-bold text-base flex items-center justify-center shrink-0">
              {(profile.displayName || profile.telegramUsername || 'TG')
                .replace(/^@/, '')
                .slice(0, 2)
                .toUpperCase()}
            </div>
          )}
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-white">Профиль и поддержка</h1>
            <p className="text-sm text-slate-400">
              {profile.telegramUsername || profile.displayName} · Выполнено заказов: {profile.completedOrdersCount} · Потрачено:{' '}
              <span className="font-mono tabular-nums">{formatUah(profile.totalSpentUah)}</span>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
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
            className="h-10 px-4 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Сменить @username
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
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
                    ? `Синхронизирован (Chat ID: ${profile.telegramChatId}) — уведомления о выдаче Stars придут в Telegram`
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
