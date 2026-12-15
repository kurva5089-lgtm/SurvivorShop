import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Briefcase,
  Home,
  KeyRound,
  Send,
  Shield,
  ShoppingBag,
  Sparkles,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  DEFAULT_SHOP_SETTINGS,
  type AppScreen,
  type BroadcastMessage,
  type PaymentCard,
  type ReferralEarning,
  type ShopSettings,
  type StarOrder,
  type SupportTicket,
  type UserProfile,
} from './types/shop';
import {
  claimFirstRunAdminPasscode,
  fetchAdminPasscodeStatus,
  fetchPublicShopSettings,
  fetchWorkspaceSnapshot,
  initShopSession,
  loginAdminWithPasscode,
  signOutSession,
} from './lib/shopService';
import { getSessionRole } from './lib/sessionClient';
import { initTelegramWebApp, triggerHaptic } from './lib/utils';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HomeScreen } from './components/HomeScreen';
import { BuyScreen } from './components/BuyScreen';
import { PaymentScreen } from './components/PaymentScreen';
import { OrdersScreen } from './components/OrdersScreen';
import { FriendsScreen } from './components/FriendsScreen';
import { ProfileScreen } from './components/ProfileScreen';
import { NftMarketScreen } from './components/NftMarketScreen';
import { ServicesScreen } from './components/ServicesScreen';
import { AdminDashboard } from './components/AdminDashboard';

function SurvivorShopApp() {
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [verifiedViaTelegram, setVerifiedViaTelegram] = useState(false);

  const [settings, setSettings] = useState<ShopSettings>(DEFAULT_SHOP_SETTINGS);
  const [cards, setCards] = useState<PaymentCard[]>([]);
  const [orders, setOrders] = useState<StarOrder[]>([]);
  const [earnings, setEarnings] = useState<ReferralEarning[]>([]);
  const [broadcasts, setBroadcasts] = useState<BroadcastMessage[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  const [screen, setScreen] = useState<AppScreen>('home');
  const [buyPresetStars, setBuyPresetStars] = useState<number>(100);
  const [buyPresetMode, setBuyPresetMode] = useState<'self' | 'gift'>('self');
  const [nftPresetId, setNftPresetId] = useState<string>('');
  const [activeOrderId, setActiveOrderId] = useState<string>('');
  const [pendingRefCode, setPendingRefCode] = useState<string>('');
  const [tgHintChatId, setTgHintChatId] = useState<string>('');
  const [authError, setAuthError] = useState<string>('');

  // Inline Telegram @username & Admin Passcode Modal (Zero Google/Gmail login)
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<'telegram' | 'admin'>('telegram');
  const [modalUsername, setModalUsername] = useState('');
  const [modalDisplayName, setModalDisplayName] = useState('');
  const [modalPasscode, setModalPasscode] = useState('');
  const [modalPasscodeConfirm, setModalPasscodeConfirm] = useState('');
  const [modalBusy, setModalBusy] = useState(false);
  const [modalErr, setModalErr] = useState('');
  const [adminStatus, setAdminStatus] = useState<{ configuredViaEnv: boolean; claimed: boolean } | null>(
    null,
  );

  const hydrateWorkspace = useCallback(async () => {
    setLoadingData(true);
    try {
      const snap = await fetchWorkspaceSnapshot();
      setProfile(snap.profile);
      setSettings(snap.settings);
      setCards(snap.cards);
      setOrders(snap.orders);
      setEarnings(snap.earnings);
      setBroadcasts(snap.broadcasts);
      setTickets(snap.tickets);
      setIsAdmin(getSessionRole() === 'admin' || snap.profile.role === 'admin');
    } catch (err) {
      console.error('Failed loading workspace:', err);
    } finally {
      setLoadingData(false);
    }
  }, []);

  // Auto-boot Telegram Mini App or seamless browser session on mount (zero Google sign-in)
  useEffect(() => {
    let active = true;

    const boot = async () => {
      const { user: tgUser, startParam, initData } = initTelegramWebApp();
      const urlParams = new URLSearchParams(window.location.search);
      const chatFromTg = tgUser?.id ? String(tgUser.id) : '';
      const chatFromUrl = (urlParams.get('tg_chat') || '').trim();
      const resolvedChat = chatFromTg || (/^[0-9]{5,20}$/.test(chatFromUrl) ? chatFromUrl : '');
      if (resolvedChat && active) {
        setTgHintChatId(resolvedChat);
      }

      const rawRef = (urlParams.get('ref') || startParam || '').trim();
      const cleanRef = rawRef.replace(/^ref_/i, '').toUpperCase();
      if (cleanRef && active) {
        setPendingRefCode(cleanRef);
      }

      const modeFromUrl = urlParams.get('mode');
      if (modeFromUrl === 'gift' && active) {
        setBuyPresetMode('gift');
      }

      const starsFromUrl = parseInt(urlParams.get('stars') || '', 10);
      if (!Number.isNaN(starsFromUrl) && starsFromUrl >= 50 && starsFromUrl <= 50000 && active) {
        setBuyPresetStars(starsFromUrl);
      }

      const tabFromUrl = urlParams.get('tab') as AppScreen | null;
      if (
        tabFromUrl &&
        ['home', 'buy', 'nft', 'services', 'orders', 'friends', 'profile', 'admin'].includes(tabFromUrl) &&
        active
      ) {
        setScreen(tabFromUrl);
      }

      try {
        const tgDisplayName = [tgUser?.first_name, tgUser?.last_name].filter(Boolean).join(' ').trim();
        const session = await initShopSession({
          initData: initData || undefined,
          telegramUsername: tgUser?.username ? `@${tgUser.username}` : undefined,
          displayName: tgDisplayName || undefined,
          tgChatId: resolvedChat || undefined,
          photoUrl: tgUser?.photo_url || undefined,
          refCode: cleanRef || undefined,
        });
        if (!active) return;
        setProfile(session.profile);
        setIsAdmin(session.role === 'admin');
        setVerifiedViaTelegram(session.verifiedViaTelegram);
        await hydrateWorkspace();
      } catch (err) {
        if (!active) return;
        setAuthError(err instanceof Error ? err.message : 'Не удалось подключиться к серверу магазина.');
        try {
          const publicSettings = await fetchPublicShopSettings();
          if (active) setSettings(publicSettings);
        } catch {
          // Keep default settings
        }
      } finally {
        if (active) setAuthReady(true);
      }
    };

    void boot();
    return () => {
      active = false;
    };
  }, [hydrateWorkspace]);

  const refreshAll = useCallback(async () => {
    if (!profile) {
      try {
        const cfg = await fetchPublicShopSettings();
        setSettings(cfg);
      } catch {
        // ignore
      }
      return;
    }
    await hydrateWorkspace();
  }, [profile, hydrateWorkspace]);

  const openAuthModal = useCallback(
    (initialTab: 'telegram' | 'admin' = 'telegram') => {
      setModalErr('');
      setModalPasscode('');
      setModalPasscodeConfirm('');
      setModalUsername(profile?.telegramUsername || '');
      setModalDisplayName(profile?.displayName === 'Гость Telegram' ? '' : profile?.displayName || '');
      setAuthModalTab(initialTab);
      setAuthModalOpen(true);
      void fetchAdminPasscodeStatus()
        .then((st) => setAdminStatus(st))
        .catch(() => setAdminStatus(null));
    },
    [profile],
  );

  const handleTelegramModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalErr('');
    const cleaned = modalUsername.trim().replace(/^@+/, '');
    if (!cleaned || !/^[a-zA-Z0-9_]{3,32}$/.test(cleaned)) {
      setModalErr('Введите корректный Telegram @username (от 3 до 32 латинских символов или цифр).');
      return;
    }
    setModalBusy(true);
    try {
      const session = await initShopSession({
        telegramUsername: `@${cleaned}`,
        displayName: modalDisplayName.trim() || `@${cleaned}`,
        tgChatId: tgHintChatId || profile?.telegramChatId || undefined,
        refCode: pendingRefCode || undefined,
      });
      setProfile(session.profile);
      setIsAdmin(session.role === 'admin');
      await hydrateWorkspace();
      triggerHaptic('success');
      setAuthModalOpen(false);
    } catch (err) {
      setModalErr(err instanceof Error ? err.message : 'Не удалось войти по @username.');
    } finally {
      setModalBusy(false);
    }
  };

  const handleAdminModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalErr('');
    const pass = modalPasscode.trim();
    if (pass.length < 6) {
      setModalErr('Код администратора должен содержать минимум 6 символов.');
      return;
    }
    const isFirstRunClaim = adminStatus !== null && !adminStatus.claimed && !adminStatus.configuredViaEnv;
    if (isFirstRunClaim && pass !== modalPasscodeConfirm.trim()) {
      setModalErr('Введённые коды не совпадают.');
      return;
    }

    setModalBusy(true);
    try {
      const session = isFirstRunClaim
        ? await claimFirstRunAdminPasscode(pass)
        : await loginAdminWithPasscode(pass);
      setProfile(session.profile);
      setIsAdmin(session.role === 'admin');
      await hydrateWorkspace();
      triggerHaptic('success');
      setAuthModalOpen(false);
      setScreen('admin');
    } catch (err) {
      setModalErr(err instanceof Error ? err.message : 'Неверный код администратора.');
    } finally {
      setModalBusy(false);
    }
  };

  const handleSignOut = () => {
    signOutSession();
    setIsAdmin(false);
    setProfile(null);
    setOrders([]);
    setEarnings([]);
    setTickets([]);
    setScreen('home');
    openAuthModal('telegram');
  };

  const activeUnpaidOrder = useMemo(
    () =>
      orders.find((o) => o.status === 'awaiting_payment' || o.status === 'pending_review') || null,
    [orders],
  );

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === activeOrderId) || activeUnpaidOrder || null,
    [orders, activeOrderId, activeUnpaidOrder],
  );

  const handleSelectPackage = (stars: number, mode: 'self' | 'gift') => {
    setBuyPresetStars(stars);
    setBuyPresetMode(mode);
    setScreen('buy');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenOrder = (order: StarOrder) => {
    setActiveOrderId(order.id);
    setScreen('payment');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOrderCreated = async (created: StarOrder) => {
    setActiveOrderId(created.id);
    setOrders((prev) => [created, ...prev.filter((o) => o.id !== created.id)]);
    setScreen('payment');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    await refreshAll();
  };

  const handleSelectNft = (nftId: string) => {
    setNftPresetId(nftId);
    setScreen('nft');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navItems: { key: AppScreen; label: string; icon: typeof Home }[] = [
    { key: 'home', label: 'Главная', icon: Home },
    { key: 'buy', label: 'Звёзды', icon: ShoppingBag },
    { key: 'nft', label: 'NFT', icon: Sparkles },
    { key: 'services', label: 'Услуги', icon: Briefcase },
    { key: 'profile', label: 'Профиль', icon: UserIcon },
  ];

  const primaryDesktopAction = () => {
    if (isAdmin) {
      return (
        <button
          type="button"
          onClick={() => setScreen(screen === 'admin' ? 'home' : 'admin')}
          className="h-10 px-4 rounded-xl bg-[#F5B731] hover:bg-[#E5A520] text-[#0B0F17] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Shield className="w-3.5 h-3.5" />
          {screen === 'admin' ? 'Витрина' : 'Админ-панель'}
        </button>
      );
    }
    return (
      <button
        type="button"
        onClick={() => setScreen('buy')}
        className="h-10 px-5 rounded-xl bg-[#F5B731] hover:bg-[#E5A520] text-[#0B0F17] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        Купить Stars
      </button>
    );
  };

  const isFirstRunAdminSetup =
    adminStatus !== null && !adminStatus.claimed && !adminStatus.configuredViaEnv;

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col">
      {/* Desktop Top Bar Contract (3 zones separated by gap-8) */}
      <header className="sticky top-0 z-30 bg-[#0B0F17]/90 backdrop-blur-md border-b border-white/8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 lg:h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line brand wordmark */}
          <button
            type="button"
            onClick={() => setScreen('home')}
            className="text-base sm:text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Survivor Shop
          </button>

          {/* Zone 2: 5 concise single-line nav links (desktop) */}
          <nav
            aria-label="Основная навигация"
            className="hidden lg:flex items-center gap-7 text-sm font-medium"
          >
            {navItems.map((item) => {
              const isCurrent =
                screen === item.key ||
                ((screen === 'payment' || screen === 'orders' || screen === 'friends') &&
                  item.key === 'profile');
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    if (item.key === 'nft') setNftPresetId('');
                    setScreen(item.key);
                  }}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isCurrent
                      ? 'text-[#F5B731] underline underline-offset-8 decoration-2'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary contextual action */}
          <div className="flex items-center shrink-0">{primaryDesktopAction()}</div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 lg:pb-12">
        {authError && (
          <div className="mb-5 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs">
            {authError}
          </div>
        )}

        {!authReady ? (
          <div className="space-y-6 animate-pulse">
            <div className="h-64 rounded-3xl bg-[#121824] border border-white/6" />
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-24 rounded-2xl bg-[#121824] border border-white/6" />
              ))}
            </div>
          </div>
        ) : (
          <>
            {screen === 'home' && (
              <HomeScreen
                settings={settings}
                profile={profile}
                activeOrder={activeUnpaidOrder}
                isSignedIn={Boolean(profile)}
                onSignIn={() => openAuthModal('telegram')}
                onSelectPackage={handleSelectPackage}
                onSelectNft={handleSelectNft}
                onOpenOrder={handleOpenOrder}
                onNavigate={setScreen}
              />
            )}

            {screen === 'buy' && (
              <BuyScreen
                settings={settings}
                cards={cards}
                profile={profile}
                initialStars={buyPresetStars}
                initialMode={buyPresetMode}
                isSignedIn={Boolean(profile)}
                onSignIn={() => openAuthModal('telegram')}
                onOrderCreated={handleOrderCreated}
              />
            )}

            {screen === 'nft' && (
              <NftMarketScreen
                settings={settings}
                cards={cards}
                profile={profile}
                initialNftId={nftPresetId}
                isSignedIn={Boolean(profile)}
                onSignIn={() => openAuthModal('telegram')}
                onOrderCreated={handleOrderCreated}
              />
            )}

            {screen === 'services' && (
              <ServicesScreen
                settings={settings}
                cards={cards}
                profile={profile}
                isSignedIn={Boolean(profile)}
                onSignIn={() => openAuthModal('telegram')}
                onOrderCreated={handleOrderCreated}
              />
            )}

            {screen === 'payment' && selectedOrder && (
              <PaymentScreen
                order={selectedOrder}
                cards={cards}
                buyerTelegramUsername={profile?.telegramUsername}
                buyerTelegramChatId={profile?.telegramChatId || tgHintChatId}
                onBack={() => setScreen('orders')}
                onOrderUpdated={async (updatedOrder) => {
                  if (updatedOrder) {
                    setOrders((prev) =>
                      prev.some((o) => o.id === updatedOrder.id)
                        ? prev.map((o) => (o.id === updatedOrder.id ? updatedOrder : o))
                        : [updatedOrder, ...prev],
                    );
                  }
                  await refreshAll();
                }}
              />
            )}

            {screen === 'payment' && !selectedOrder && (
              <OrdersScreen
                orders={orders}
                loading={loadingData}
                isSignedIn={Boolean(profile)}
                onSignIn={() => openAuthModal('telegram')}
                onRefresh={() => void refreshAll()}
                onOpenOrder={handleOpenOrder}
                onStartBuy={() => setScreen('buy')}
              />
            )}

            {screen === 'orders' && (
              <OrdersScreen
                orders={orders}
                loading={loadingData}
                isSignedIn={Boolean(profile)}
                onSignIn={() => openAuthModal('telegram')}
                onRefresh={() => void refreshAll()}
                onOpenOrder={handleOpenOrder}
                onStartBuy={() => setScreen('buy')}
              />
            )}

            {screen === 'friends' && (
              <FriendsScreen
                settings={settings}
                profile={profile}
                earnings={earnings}
                isSignedIn={Boolean(profile)}
                pendingRefCode={pendingRefCode}
                onSignIn={() => openAuthModal('telegram')}
                onProfileReload={refreshAll}
                onSpendBonus={() => {
                  setBuyPresetStars(100);
                  setBuyPresetMode('self');
                  setScreen('buy');
                }}
              />
            )}

            {screen === 'profile' && (
              <ProfileScreen
                settings={settings}
                profile={profile}
                orders={orders}
                isAdmin={isAdmin}
                isSignedIn={Boolean(profile)}
                broadcasts={broadcasts}
                tickets={tickets}
                onSignIn={() => openAuthModal('telegram')}
                onOpenAdminLogin={() => openAuthModal('admin')}
                onSignOut={handleSignOut}
                onProfileReload={refreshAll}
                onTicketsReload={refreshAll}
                onOpenAdmin={() => setScreen('admin')}
                onNavigate={setScreen}
                onOpenOrder={handleOpenOrder}
              />
            )}

            {screen === 'admin' && isAdmin && profile && (
              <AdminDashboard
                adminUid={profile.uid}
                settings={settings}
                cards={cards}
                broadcasts={broadcasts}
                tickets={tickets}
                onRefreshGlobal={refreshAll}
                onExitAdmin={() => setScreen('home')}
              />
            )}
          </>
        )}
      </main>

      {/* Inline Telegram @username & Admin Passcode Modal (No Google/Gmail login) */}
      {authModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Вход в Survivor Shop"
        >
          <div className="w-full max-w-md bg-[#121824] border border-white/10 rounded-2xl p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-white">Аккаунт Survivor Shop</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {verifiedViaTelegram
                    ? 'Telegram-сессия подтверждена автоматически'
                    : 'Без Google и Gmail — вход только через Telegram или код администратора'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                aria-label="Закрыть"
                className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#0B0F17] rounded-xl border border-white/8">
              <button
                type="button"
                onClick={() => {
                  setAuthModalTab('telegram');
                  setModalErr('');
                }}
                className={`h-9 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  authModalTab === 'telegram'
                    ? 'bg-[#182132] text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Send className="w-3.5 h-3.5 text-[#F5B731]" />
                Telegram @username
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthModalTab('admin');
                  setModalErr('');
                }}
                className={`h-9 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  authModalTab === 'admin'
                    ? 'bg-[#182132] text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5 text-[#F5B731]" />
                Админ-панель
              </button>
            </div>

            {authModalTab === 'telegram' ? (
              <form onSubmit={handleTelegramModalSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="modal-tg-user" className="text-xs text-slate-400 block">
                    Ваш Telegram @username
                  </label>
                  <input
                    id="modal-tg-user"
                    type="text"
                    autoFocus
                    maxLength={33}
                    value={modalUsername}
                    onChange={(e) => setModalUsername(e.target.value)}
                    placeholder="@username"
                    className="w-full h-11 px-4 rounded-xl bg-[#0B0F17] border border-white/10 focus:border-[#F5B731] focus:outline-none text-sm font-mono text-white placeholder:text-slate-600"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="modal-tg-name" className="text-xs text-slate-400 block">
                    Имя (необязательно)
                  </label>
                  <input
                    id="modal-tg-name"
                    type="text"
                    maxLength={80}
                    value={modalDisplayName}
                    onChange={(e) => setModalDisplayName(e.target.value)}
                    placeholder="Как к вам обращаться"
                    className="w-full h-11 px-4 rounded-xl bg-[#0B0F17] border border-white/10 focus:border-[#F5B731] focus:outline-none text-sm text-white placeholder:text-slate-600"
                  />
                </div>

                {modalErr && (
                  <p className="text-xs text-rose-400 flex items-start gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{modalErr}</span>
                  </p>
                )}

                <button
                  type="submit"
                  disabled={modalBusy}
                  className="w-full h-11 rounded-xl bg-[#F5B731] hover:bg-[#E5A520] disabled:opacity-50 text-[#0B0F17] text-sm font-semibold transition-colors cursor-pointer"
                >
                  {modalBusy ? 'Подключаем...' : 'Продолжить в магазине'}
                </button>

                <p className="text-[11px] text-slate-500 leading-relaxed">
                  При открытии через <span className="font-mono text-slate-300">@SurvivorShop_bot</span>{' '}
                  вход происходит автоматически без ввода данных.
                </p>
              </form>
            ) : (
              <form onSubmit={handleAdminModalSubmit} className="space-y-4">
                {isFirstRunAdminSetup ? (
                  <div className="p-3.5 rounded-xl bg-[#0B0F17] border border-[#F5B731]/30 text-xs text-slate-300 leading-relaxed">
                    <p className="font-semibold text-white">Первичная настройка админ-кода</p>
                    <p className="mt-1">
                      Задайте личный код администратора (минимум 6 символов). После сохранения доступ в консоль будет открываться по этому коду или автоматически при входе из Telegram с ID{' '}
                      <span className="font-mono text-[#F5B731]">8436287757</span>.
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Введите код администратора Survivor Shop. При открытии мини-аппа из Telegram с аккаунта{' '}
                    <span className="font-mono text-slate-200">@SurvivorKlan</span> (ID 8436287757) права администратора выдаются автоматически.
                  </p>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="modal-admin-pass" className="text-xs text-slate-400 block">
                    {isFirstRunAdminSetup ? 'Придумайте код администратора' : 'Код администратора'}
                  </label>
                  <input
                    id="modal-admin-pass"
                    type="password"
                    autoFocus
                    minLength={6}
                    maxLength={128}
                    value={modalPasscode}
                    onChange={(e) => setModalPasscode(e.target.value)}
                    placeholder="Минимум 6 символов"
                    className="w-full h-11 px-4 rounded-xl bg-[#0B0F17] border border-white/10 focus:border-[#F5B731] focus:outline-none text-sm text-white placeholder:text-slate-600"
                  />
                </div>

                {isFirstRunAdminSetup && (
                  <div className="space-y-1.5">
                    <label htmlFor="modal-admin-pass-confirm" className="text-xs text-slate-400 block">
                      Повторите код администратора
                    </label>
                    <input
                      id="modal-admin-pass-confirm"
                      type="password"
                      minLength={6}
                      maxLength={128}
                      value={modalPasscodeConfirm}
                      onChange={(e) => setModalPasscodeConfirm(e.target.value)}
                      placeholder="Повторите код"
                      className="w-full h-11 px-4 rounded-xl bg-[#0B0F17] border border-white/10 focus:border-[#F5B731] focus:outline-none text-sm text-white placeholder:text-slate-600"
                    />
                  </div>
                )}

                {modalErr && (
                  <p className="text-xs text-rose-400 flex items-start gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{modalErr}</span>
                  </p>
                )}

                <button
                  type="submit"
                  disabled={modalBusy}
                  className="w-full h-11 rounded-xl bg-[#F5B731] hover:bg-[#E5A520] disabled:opacity-50 text-[#0B0F17] text-sm font-semibold transition-colors cursor-pointer"
                >
                  {modalBusy
                    ? 'Проверяем...'
                    : isFirstRunAdminSetup
                      ? 'Сохранить код и открыть админку'
                      : 'Войти в админ-панель'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Quiet Desktop Footer */}
      <footer className="hidden lg:block border-t border-white/6 py-6 text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-8 flex items-center justify-between gap-4">
          <span>Survivor Shop · Покупка Telegram Stars в Украине</span>
          <span>Поддержка: {settings.supportUsername} · Доставка через Fragment</span>
        </div>
      </footer>

      {/* Mobile Fixed Bottom Tab Bar (< 15% aggregate sticky height cap) */}
      <nav
        aria-label="Мобильная навигация"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0B0F17]/95 backdrop-blur-md border-t border-white/8 pb-safe"
      >
        <div className="grid grid-cols-5 h-16 items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              screen === item.key ||
              ((screen === 'payment' || screen === 'orders' || screen === 'friends') &&
                item.key === 'profile');
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  if (item.key === 'nft') setNftPresetId('');
                  setScreen(item.key);
                }}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                  active ? 'text-[#F5B731]' : 'text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium tracking-tight whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SurvivorShopApp />
    </ErrorBoundary>
  );
}
