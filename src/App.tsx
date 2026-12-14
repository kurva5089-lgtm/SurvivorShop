import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Home,
  ReceiptText,
  Shield,
  ShoppingBag,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { auth, logOut, signInWithGoogle } from './lib/firebase';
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
  checkUserIsAdmin,
  ensureUserProfile,
  fetchBroadcasts,
  fetchPaymentCards,
  fetchShopSettings,
  fetchSupportTickets,
  fetchUserOrders,
  fetchUserReferralEarnings,
} from './lib/shopService';
import { initTelegramWebApp, triggerHaptic } from './lib/utils';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HomeScreen } from './components/HomeScreen';
import { BuyScreen } from './components/BuyScreen';
import { PaymentScreen } from './components/PaymentScreen';
import { OrdersScreen } from './components/OrdersScreen';
import { FriendsScreen } from './components/FriendsScreen';
import { ProfileScreen } from './components/ProfileScreen';
import { AdminDashboard } from './components/AdminDashboard';

function SurvivorShopApp() {
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);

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
  const [activeOrderId, setActiveOrderId] = useState<string>('');
  const [pendingRefCode, setPendingRefCode] = useState<string>('');
  const [tgHintUsername, setTgHintUsername] = useState<string>('');
  const [tgHintChatId, setTgHintChatId] = useState<string>('');
  const [authError, setAuthError] = useState<string>('');

  // Initialize Telegram WebApp SDK and read ?ref=, ?tg_chat=, ?tab=, ?mode= parameters
  useEffect(() => {
    const { user: tgUser, startParam } = initTelegramWebApp();
    if (tgUser?.username) {
      setTgHintUsername(`@${tgUser.username}`);
    }
    const urlParams = new URLSearchParams(window.location.search);
    const chatFromTg = tgUser?.id ? String(tgUser.id) : '';
    const chatFromUrl = (urlParams.get('tg_chat') || '').trim();
    const resolvedChat = chatFromTg || (/^[0-9]{5,20}$/.test(chatFromUrl) ? chatFromUrl : '');
    if (resolvedChat) {
      setTgHintChatId(resolvedChat);
    }

    const refFromUrl = (urlParams.get('ref') || startParam || '').trim().toUpperCase();
    if (refFromUrl) {
      setPendingRefCode(refFromUrl);
    }

    const modeFromUrl = urlParams.get('mode');
    if (modeFromUrl === 'gift') {
      setBuyPresetMode('gift');
    }

    const starsFromUrl = parseInt(urlParams.get('stars') || '', 10);
    if (!Number.isNaN(starsFromUrl) && starsFromUrl >= 50 && starsFromUrl <= 50000) {
      setBuyPresetStars(starsFromUrl);
    }

    const tabFromUrl = urlParams.get('tab') as AppScreen | null;
    if (tabFromUrl && ['home', 'buy', 'orders', 'friends', 'profile', 'admin'].includes(tabFromUrl)) {
      setScreen(tabFromUrl);
    }
  }, []);

  // Load public settings on mount
  const loadPublicSettings = useCallback(async () => {
    try {
      const cfg = await fetchShopSettings();
      setSettings(cfg);
    } catch {
      // Keep default settings when offline or not initialized yet
    }
  }, []);

  useEffect(() => {
    void loadPublicSettings();
  }, [loadPublicSettings]);

  const loadAuthenticatedData = useCallback(
    async (user: User, adminFlag: boolean) => {
      setLoadingData(true);
      try {
        const [prof, shopCfg, paymentCards, userOrders, refEarnings, msgs, userTickets] =
          await Promise.all([
            ensureUserProfile(user, tgHintUsername, tgHintChatId),
            fetchShopSettings(),
            fetchPaymentCards(adminFlag),
            fetchUserOrders(user.uid),
            fetchUserReferralEarnings(user.uid),
            fetchBroadcasts(adminFlag),
            fetchSupportTickets(user.uid, adminFlag),
          ]);
        setProfile(prof);
        setSettings(shopCfg);
        setCards(paymentCards);
        setOrders(userOrders);
        setEarnings(refEarnings);
        setBroadcasts(msgs);
        setTickets(userTickets);
      } catch (err) {
        console.error('Failed loading user workspace:', err);
      } finally {
        setLoadingData(false);
      }
    },
    [tgHintUsername, tgHintChatId],
  );

  // Firebase Auth subscriber
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
      if (!user) {
        setIsAdmin(false);
        setProfile(null);
        setCards([]);
        setOrders([]);
        setEarnings([]);
        setBroadcasts([]);
        setTickets([]);
        return;
      }
      void checkUserIsAdmin(user).then((adminFlag) => {
        setIsAdmin(adminFlag);
        void loadAuthenticatedData(user, adminFlag);
      });
    });
    return unsub;
  }, [loadAuthenticatedData]);

  const refreshAll = useCallback(async () => {
    if (!authUser) {
      await loadPublicSettings();
      return;
    }
    await loadAuthenticatedData(authUser, isAdmin);
  }, [authUser, isAdmin, loadAuthenticatedData, loadPublicSettings]);

  const handleSignIn = async () => {
    setAuthError('');
    try {
      await signInWithGoogle();
      triggerHaptic('success');
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Не удалось выполнить вход. Разрешите всплывающее окно.',
      );
    }
  };

  const handleSignOut = async () => {
    await logOut();
    setScreen('home');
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

  const navItems: { key: AppScreen; label: string; icon: typeof Home }[] = [
    { key: 'home', label: 'Главная', icon: Home },
    { key: 'buy', label: 'Купить', icon: ShoppingBag },
    { key: 'orders', label: 'Заказы', icon: ReceiptText },
    { key: 'friends', label: 'Друзья', icon: Users },
    { key: 'profile', label: 'Профиль', icon: UserIcon },
  ];

  const primaryDesktopAction = () => {
    if (!authUser) {
      return (
        <button
          type="button"
          onClick={handleSignIn}
          className="h-10 px-5 rounded-xl bg-[#F5B731] hover:bg-[#E5A520] text-[#0B0F17] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Войти
        </button>
      );
    }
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
                screen === item.key || (screen === 'payment' && item.key === 'orders');
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setScreen(item.key)}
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
                isSignedIn={Boolean(authUser)}
                onSignIn={handleSignIn}
                onSelectPackage={handleSelectPackage}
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
                isSignedIn={Boolean(authUser)}
                onSignIn={handleSignIn}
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
                onOrderUpdated={refreshAll}
              />
            )}

            {screen === 'payment' && !selectedOrder && (
              <OrdersScreen
                orders={orders}
                loading={loadingData}
                isSignedIn={Boolean(authUser)}
                onSignIn={handleSignIn}
                onRefresh={() => void refreshAll()}
                onOpenOrder={handleOpenOrder}
                onStartBuy={() => setScreen('buy')}
              />
            )}

            {screen === 'orders' && (
              <OrdersScreen
                orders={orders}
                loading={loadingData}
                isSignedIn={Boolean(authUser)}
                onSignIn={handleSignIn}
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
                isSignedIn={Boolean(authUser)}
                pendingRefCode={pendingRefCode}
                onSignIn={handleSignIn}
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
                isAdmin={isAdmin}
                isSignedIn={Boolean(authUser)}
                broadcasts={broadcasts}
                tickets={tickets}
                onSignIn={handleSignIn}
                onSignOut={handleSignOut}
                onProfileReload={refreshAll}
                onTicketsReload={refreshAll}
                onOpenAdmin={() => setScreen('admin')}
              />
            )}

            {screen === 'admin' && isAdmin && authUser && (
              <AdminDashboard
                adminUid={authUser.uid}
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
              screen === item.key || (screen === 'payment' && item.key === 'orders');
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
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
