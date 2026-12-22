import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Ban,
  BarChart3,
  Bot,
  Check,
  CheckCircle2,
  CreditCard,
  HeartHandshake,
  Inbox,
  Megaphone,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldAlert,
  Trash2,
  Webhook,
  X,
} from 'lucide-react';
import {
  formatOrderItemSummary,
  ORDER_STATUS_META,
  type AdminEconomics,
  type BlacklistEntry,
  type BroadcastMessage,
  type OrderReceipt,
  type PaymentCard,
  type ShopSettings,
  type StarOrder,
  type SupportTicket,
  type UserProfile,
} from '../types/shop';
import {
  formatCardSpacing,
  formatStars,
  formatTimestamp,
  formatUah,
  round2,
} from '../lib/utils';
import {
  addBlacklistEntry,
  adminApproveOrder,
  adminRejectOrder,
  adminResendReceiptToBot,
  createBroadcast,
  deleteBroadcast,
  deletePaymentCard,
  fetchAdminOverview,
  fetchOrderReceiptPreview,
  initializeDefaultShopData,
  removeBlacklistEntry,
  replySupportTicket,
  saveAdminEconomics,
  savePaymentCard,
  saveShopSettings,
} from '../lib/shopService';
import {
  fetchAutoReminderConfig,
  fetchTelegramBotEvents,
  fetchTelegramBotStatus,
  sendTelegramAdminTest,
  sendTelegramBroadcast,
  sendTelegramReminders,
  setupTelegramWebhook,
  startTelegramPolling,
  updateAutoReminderConfig,
  updateTelegramMiniAppUrl,
  type AutoReminderConfig,
  type BotActivityEvent,
  type BotTrackedOrder,
  type TelegramBotStatus,
} from '../lib/telegramApi';

const BOT_BANNER_IMG = '/src/assets/images/bot_welcome_banner_1797282444820.jpg';

type AdminTab = 'queue' | 'bot' | 'stats' | 'pricing' | 'security';

interface AdminDashboardProps {
  adminUid: string;
  settings: ShopSettings;
  cards: PaymentCard[];
  broadcasts: BroadcastMessage[];
  tickets: SupportTicket[];
  onRefreshGlobal: () => Promise<void>;
  onExitAdmin: () => void;
}

export function AdminDashboard({
  adminUid,
  settings,
  cards,
  broadcasts,
  tickets,
  onRefreshGlobal,
  onExitAdmin,
}: AdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>('queue');
  const [orders, setOrders] = useState<StarOrder[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [blacklist, setBlacklist] = useState<BlacklistEntry[]>([]);
  const [economics, setEconomics] = useState<AdminEconomics>({
    costPerStarUah: 0.64,
    fragmentTonRateUah: 215,
  });
  const [loading, setLoading] = useState(true);
  const [statusBanner, setStatusBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  // Queue state
  const [queueFilter, setQueueFilter] = useState<'pending_review' | 'all'>('pending_review');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [selectedReceipt, setSelectedReceipt] = useState<OrderReceipt | null>(null);
  const [loadingReceipt, setLoadingReceipt] = useState(false);
  const [bankVerifiedCheck, setBankVerifiedCheck] = useState(false);
  const [adminNote, setAdminNote] = useState('');
  const [processingOrder, setProcessingOrder] = useState(false);

  // Settings & Economics form
  const [priceStr, setPriceStr] = useState(String(settings.pricePerStarUah));
  const [costStr, setCostStr] = useState('0.64');
  const [tonStr, setTonStr] = useState('215');
  const [refPctStr, setRefPctStr] = useState(String(settings.referralPercent));
  const [newUserMaxStr, setNewUserMaxStr] = useState(String(settings.newUserMaxStars));
  const [timeoutStr, setTimeoutStr] = useState(String(settings.orderTimeoutMinutes));
  const [supportUserStr, setSupportUserStr] = useState(settings.supportUsername);
  const [savingSettings, setSavingSettings] = useState(false);

  // New card form
  const [bankName, setBankName] = useState('Monobank');
  const [cardNumber, setCardNumber] = useState('');
  const [cardHolder, setCardHolder] = useState('');
  const [dailyLimit, setDailyLimit] = useState('120000');
  const [savingCard, setSavingCard] = useState(false);

  // Blacklist form
  const [blIdentifier, setBlIdentifier] = useState('');
  const [blUid, setBlUid] = useState('');
  const [blReason, setBlReason] = useState('');
  const [savingBl, setSavingBl] = useState(false);

  // Broadcast form
  const [bcTitle, setBcTitle] = useState('');
  const [bcBody, setBcBody] = useState('');
  const [bcAudience, setBcAudience] = useState<'all' | 'active_buyers'>('all');
  const [bcAlsoTelegram, setBcAlsoTelegram] = useState(true);
  const [sendingBc, setSendingBc] = useState(false);

  // Telegram Bot & Reminders state
  const [botStatus, setBotStatus] = useState<TelegramBotStatus | null>(null);
  const [miniAppUrlInput, setMiniAppUrlInput] = useState('');
  const [savingMiniAppUrl, setSavingMiniAppUrl] = useState(false);
  const [autoConfig, setAutoConfig] = useState<AutoReminderConfig | null>(null);
  const [botActivity, setBotActivity] = useState<BotActivityEvent[]>([]);
  const [botOrders, setBotOrders] = useState<BotTrackedOrder[]>([]);
  const [botActionBusy, setBotActionBusy] = useState(false);
  const [inactiveDays, setInactiveDays] = useState<number>(3);
  const [cooldownDays, setCooldownDays] = useState<number>(5);
  const [reminderCustomText, setReminderCustomText] = useState('');
  const [reminderWithBanner, setReminderWithBanner] = useState(true);
  const [sendingReminders, setSendingReminders] = useState(false);

  // Ticket reply draft map
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const flash = (type: 'ok' | 'err', text: string) => {
    setStatusBanner({ type, text });
    window.setTimeout(() => setStatusBanner(null), 4000);
  };

  const loadAdminData = async () => {
    setLoading(true);
    try {
      const [overview, tgStatus, autoCfg, tgEvents] = await Promise.all([
        fetchAdminOverview(),
        fetchTelegramBotStatus().catch(() => null),
        fetchAutoReminderConfig().catch(() => null),
        fetchTelegramBotEvents().catch(() => null),
      ]);
      setOrders(overview.orders);
      setUsers(overview.users);
      setBlacklist(overview.blacklist);
      setEconomics(overview.economics);
      if (tgStatus) {
        setBotStatus(tgStatus);
        if (tgStatus.miniAppUrl) {
          setMiniAppUrlInput(tgStatus.miniAppUrl);
        }
      }
      if (tgEvents) {
        setBotActivity(tgEvents.activity);
        setBotOrders(tgEvents.botOrders);
      }
      if (autoCfg) {
        setAutoConfig(autoCfg);
        setInactiveDays(autoCfg.inactivityDays);
        setCooldownDays(autoCfg.cooldownDays);
        setReminderWithBanner(autoCfg.withBanner);
        setReminderCustomText(autoCfg.customMessage || '');
      }
      setCostStr(String(overview.economics.costPerStarUah));
      setTonStr(String(overview.economics.fragmentTonRateUah));

      if (!selectedOrderId) {
        const firstPending =
          overview.orders.find((o) => o.status === 'pending_review') || overview.orders[0];
        if (firstPending) setSelectedOrderId(firstPending.id);
      }
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Ошибка загрузки админ-данных.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAdminData();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchAdminOverview()
          .then((overview) => {
            setOrders(overview.orders);
            setUsers(overview.users);
            setBlacklist(overview.blacklist);
            setEconomics(overview.economics);
          })
          .catch(() => {
            // Silent background refresh
          });
      }
    }, 12000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setPriceStr(String(settings.pricePerStarUah));
    setRefPctStr(String(settings.referralPercent));
    setNewUserMaxStr(String(settings.newUserMaxStars));
    setTimeoutStr(String(settings.orderTimeoutMinutes));
    setSupportUserStr(settings.supportUsername);
  }, [settings]);

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) || null,
    [orders, selectedOrderId],
  );

  useEffect(() => {
    setBankVerifiedCheck(false);
    setAdminNote(selectedOrder?.adminNote || '');
    setSelectedReceipt(null);
    if (!selectedOrder || !selectedOrder.receiptHash || selectedOrder.status === 'completed') return;
    let active = true;
    setLoadingReceipt(true);
    void fetchOrderReceiptPreview(selectedOrder.id)
      .then((rec) => {
        if (active) setSelectedReceipt(rec);
      })
      .catch(() => {
        if (active) setSelectedReceipt(null);
      })
      .finally(() => {
        if (active) setLoadingReceipt(false);
      });
    return () => {
      active = false;
    };
  }, [selectedOrder?.id, selectedOrder?.receiptHash, selectedOrder?.adminNote]);

  const pendingOrdersCount = useMemo(
    () => orders.filter((o) => o.status === 'pending_review').length,
    [orders],
  );

  const visibleOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      if (queueFilter === 'pending_review' && o.status !== 'pending_review') return false;
      if (!q) return true;
      return (
        o.orderCode.toLowerCase().includes(q) ||
        o.recipientUsername.toLowerCase().includes(q) ||
        o.buyerEmail.toLowerCase().includes(q)
      );
    });
  }, [orders, queueFilter, searchQuery]);

  // Financial & Margin Stats (Section 12: Revenue - Fragment Cost - 2% Referral)
  const analytics = useMemo(() => {
    const completed = orders.filter((o) => o.status === 'completed');
    const totalRevenue = round2(completed.reduce((sum, o) => sum + o.baseTotalUah, 0));
    const totalStars = completed.reduce((sum, o) => sum + o.starsAmount, 0);
    const totalCost = round2(totalStars * economics.costPerStarUah);
    const totalReferral = round2(completed.reduce((sum, o) => sum + o.referralBonusUah, 0));
    const netProfit = round2(totalRevenue - totalCost - totalReferral);
    const conversionPct =
      orders.length > 0 ? Math.round((completed.length / orders.length) * 100) : 0;

    return {
      completedCount: completed.length,
      totalCount: orders.length,
      totalRevenue,
      totalStars,
      totalCost,
      totalReferral,
      netProfit,
      conversionPct,
    };
  }, [orders, economics.costPerStarUah]);

  const handleApprove = async () => {
    if (!selectedOrder) return;
    if (selectedOrder.payableUah > 0 && !bankVerifiedCheck) {
      flash('err', 'Отметьте сверку платежа в банковском приложении перед выдачей Stars.');
      return;
    }
    setProcessingOrder(true);
    try {
      const noteText = adminNote || 'Сверено в банке, Stars отправлены через Fragment';
      const res = await adminApproveOrder({
        order: selectedOrder,
        settings,
        adminNote: noteText,
        bankVerified: selectedOrder.payableUah === 0 ? true : bankVerifiedCheck,
      });
      flash(
        'ok',
        res.referralBonusUah > 0
          ? `Заказ ${selectedOrder.orderCode} подтверждён! Начислен реф. бонус ${formatUah(res.referralBonusUah)}.`
          : `Заказ ${selectedOrder.orderCode} подтверждён! Stars выданы ${selectedOrder.recipientUsername}.`,
      );
      await Promise.all([loadAdminData(), onRefreshGlobal()]);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Ошибка подтверждения заказа.');
    } finally {
      setProcessingOrder(false);
    }
  };

  const handleReject = async () => {
    if (!selectedOrder) return;
    setProcessingOrder(true);
    try {
      const rejectNote = adminNote || 'Перевод не обнаружен в банковской выписке';
      await adminRejectOrder({
        order: selectedOrder,
        reason: rejectNote,
      });
      flash('ok', `Заказ ${selectedOrder.orderCode} отклонён.`);
      await Promise.all([loadAdminData(), onRefreshGlobal()]);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Ошибка отклонения заказа.');
    } finally {
      setProcessingOrder(false);
    }
  };

  const handleResendToBot = async () => {
    if (!selectedOrder) return;
    setProcessingOrder(true);
    try {
      await adminResendReceiptToBot(selectedOrder.id);
      flash('ok', `Квитанция ${selectedOrder.orderCode} отправлена админу в чат @SurvivorShop_bot.`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Не удалось отправить квитанцию в бот.');
    } finally {
      setProcessingOrder(false);
    }
  };

  const handleSavePricing = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const nextSettings: ShopSettings = {
        ...settings,
        pricePerStarUah: Math.max(0.1, parseFloat(priceStr) || 0.77),
        referralPercent: Math.max(0, Math.min(25, parseFloat(refPctStr) || 2)),
        newUserMaxStars: Math.max(50, parseInt(newUserMaxStr, 10) || 1000),
        orderTimeoutMinutes: Math.max(5, parseInt(timeoutStr, 10) || 30),
        supportUsername: supportUserStr.trim() || '@survivor_support',
      };
      const nextEcon: AdminEconomics = {
        costPerStarUah: Math.max(0.05, parseFloat(costStr) || 0.64),
        fragmentTonRateUah: Math.max(1, parseFloat(tonStr) || 215),
      };
      await Promise.all([saveShopSettings(nextSettings), saveAdminEconomics(nextEcon)]);
      setEconomics(nextEcon);
      await onRefreshGlobal();
      flash('ok', 'Цены, лимиты и себестоимость сохранены.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Ошибка сохранения настроек.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddCard = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCard(true);
    try {
      await savePaymentCard({
        bankName,
        cardNumber,
        cardHolder,
        isActive: true,
        dailyLimitUah: parseFloat(dailyLimit) || 100000,
      });
      setCardNumber('');
      setCardHolder('');
      await onRefreshGlobal();
      flash('ok', 'Украинская карта добавлена и активна для приёма платежей.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Ошибка добавления карты.');
    } finally {
      setSavingCard(false);
    }
  };

  const handleToggleCard = async (card: PaymentCard) => {
    try {
      await savePaymentCard({ ...card, isActive: !card.isActive }, card.id);
      await onRefreshGlobal();
      flash('ok', `Карта ${card.bankName} ${!card.isActive ? 'включена' : 'приостановлена'}.`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Ошибка обновления карты.');
    }
  };

  const handleDeleteCard = async (id: string) => {
    try {
      await deletePaymentCard(id);
      await onRefreshGlobal();
      flash('ok', 'Карта удалена.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Ошибка удаления карты.');
    }
  };

  const handleInitDefaults = async () => {
    setSavingSettings(true);
    try {
      await initializeDefaultShopData();
      await Promise.all([loadAdminData(), onRefreshGlobal()]);
      flash('ok', 'Базовый курс 0,77 грн и карты Monobank / ПриватБанк инициализированы.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Ошибка инициализации.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddBlacklist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blIdentifier.trim() || !blReason.trim()) {
      flash('err', 'Укажите @username или Telegram ID и причину блокировки.');
      return;
    }
    setSavingBl(true);
    try {
      await addBlacklistEntry({
        targetIdentifier: blIdentifier,
        targetUid: blUid,
        reason: blReason,
        blockedBy: adminUid,
      });
      setBlIdentifier('');
      setBlUid('');
      setBlReason('');
      await loadAdminData();
      flash('ok', 'Пользователь добавлен в чёрный список.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Ошибка добавления в ЧС.');
    } finally {
      setSavingBl(false);
    }
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bcTitle.trim() || !bcBody.trim()) {
      flash('err', 'Заполните заголовок и текст рассылки.');
      return;
    }
    setSendingBc(true);
    try {
      await createBroadcast({
        title: bcTitle,
        body: bcBody,
        audience: bcAudience,
        createdBy: adminUid,
      });

      let tgNote = '';
      if (bcAlsoTelegram) {
        const chatIds = users
          .filter((u) => {
            if (!u.telegramChatId) return false;
            if (bcAudience === 'active_buyers') return u.completedOrdersCount > 0;
            return true;
          })
          .map((u) => u.telegramChatId!)
          .filter(Boolean);
        const tgRes = await sendTelegramBroadcast({
          title: bcTitle,
          body: bcBody,
          chatIds,
          withBanner: true,
        }).catch(() => null);
        if (tgRes?.ok) {
          tgNote = ` В Telegram доставлено: ${tgRes.sent}.`;
        }
      }

      setBcTitle('');
      setBcBody('');
      await onRefreshGlobal();
      flash('ok', `Рассылка опубликована в мини-аппе.${tgNote}`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Ошибка отправки рассылки.');
    } finally {
      setSendingBc(false);
    }
  };

  const inactiveTelegramUsers = useMemo(() => {
    const thresholdMs = inactiveDays * 24 * 60 * 60 * 1000;
    const now = Date.now();
    return users.filter((u) => {
      if (u.isBlocked || !u.telegramChatId) return false;
      const lastOrder = u.lastPurchaseAtMs || 0;
      if (inactiveDays === 0) return true;
      return lastOrder === 0 || now - lastOrder >= thresholdMs;
    });
  }, [users, inactiveDays]);

  const handleStartPolling = async () => {
    setBotActionBusy(true);
    try {
      await startTelegramPolling();
      const [refreshed, events] = await Promise.all([
        fetchTelegramBotStatus().catch(() => null),
        fetchTelegramBotEvents().catch(() => null),
      ]);
      if (refreshed) setBotStatus(refreshed);
      if (events) {
        setBotActivity(events.activity);
        setBotOrders(events.botOrders);
      }
      flash(
        'ok',
        'Бот @SurvivorShop_bot запущен в режиме Long Polling! Команды, меню и покупка в чате активны прямо сейчас.',
      );
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Ошибка запуска Long Polling.');
    } finally {
      setBotActionBusy(false);
    }
  };

  const handleSetupWebhook = async () => {
    setBotActionBusy(true);
    try {
      const res = await setupTelegramWebhook();
      const refreshed = await fetchTelegramBotStatus().catch(() => null);
      if (refreshed) setBotStatus(refreshed);
      flash('ok', `Webhook подключён (${res.webhookUrl}), команды и кнопка меню обновлены.`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Ошибка подключения webhook.');
    } finally {
      setBotActionBusy(false);
    }
  };

  const handleTestAdminBot = async () => {
    setBotActionBusy(true);
    try {
      await sendTelegramAdminTest();
      flash('ok', 'Тестовый баннер и главное меню отправлены администратору в Telegram (ID 8436287757).');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Ошибка тестовой отправки.');
    } finally {
      setBotActionBusy(false);
    }
  };

  const handleSaveMiniAppUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingMiniAppUrl(true);
    try {
      const res = await updateTelegramMiniAppUrl(miniAppUrlInput.trim());
      setMiniAppUrlInput(res.miniAppUrl);
      const refreshed = await fetchTelegramBotStatus().catch(() => null);
      if (refreshed) setBotStatus(refreshed);
      flash('ok', `Кнопка меню и Mini App URL в @SurvivorShop_bot обновлены: ${res.miniAppUrl}`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Ошибка сохранения URL мини-аппа.');
    } finally {
      setSavingMiniAppUrl(false);
    }
  };

  const handleSendReminders = async () => {
    if (inactiveTelegramUsers.length === 0) {
      flash('err', 'Нет неактивных пользователей с привязанным Telegram Chat ID.');
      return;
    }
    setSendingReminders(true);
    try {
      const res = await sendTelegramReminders({
        targets: inactiveTelegramUsers.map((u) => ({
          chatId: u.telegramChatId!,
          name: u.displayName || u.telegramUsername || 'друг',
        })),
        customMessage: reminderCustomText,
        withBanner: reminderWithBanner,
      });
      await loadAdminData();
      flash('ok', `Напоминания «Мы скучаем» отправлены: ${res.sent} успешно, ${res.failed} с ошибкой.`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Ошибка отправки напоминаний.');
    } finally {
      setSendingReminders(false);
    }
  };

  const handleSaveAutoReminders = async (opts?: { toggleEnabled?: boolean; runNow?: boolean }) => {
    setBotActionBusy(true);
    try {
      const nextEnabled =
        typeof opts?.toggleEnabled === 'boolean'
          ? opts.toggleEnabled
          : (autoConfig?.enabled ?? true);
      const updated = await updateAutoReminderConfig({
        enabled: nextEnabled,
        inactivityDays: inactiveDays,
        cooldownDays,
        withBanner: reminderWithBanner,
        customMessage: reminderCustomText,
        runNow: Boolean(opts?.runNow),
      });
      setAutoConfig(updated);
      if (opts?.runNow && updated.runResult) {
        flash(
          'ok',
          `Авто-цикл выполнен: отправлено ${updated.runResult.sent}, ошибок ${updated.runResult.failed}.`,
        );
      } else {
        flash(
          'ok',
          nextEnabled
            ? 'Авто-напоминания «Мы скучаем» включены (проверка каждые 15 мин).'
            : 'Авто-напоминания приостановлены.',
        );
      }
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Ошибка настройки авто-напоминаний.');
    } finally {
      setBotActionBusy(false);
    }
  };

  const handleReplyTicket = async (ticketId: string) => {
    const reply = (replyDrafts[ticketId] || '').trim();
    if (!reply) return;
    try {
      await replySupportTicket(ticketId, reply, 'answered');
      setReplyDrafts((prev) => ({ ...prev, [ticketId]: '' }));
      await onRefreshGlobal();
      flash('ok', 'Ответ отправлен пользователю.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Ошибка ответа на тикет.');
    }
  };

  return (
    <div className="space-y-6 pb-10">
      {/* Top breadcrumb & controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-white/8">
        <div>
          <p className="text-xs text-slate-400">Survivor Shop / Админ-консоль</p>
          <h1 className="text-2xl font-bold text-white mt-0.5">Управление магазином Stars</h1>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void Promise.all([loadAdminData(), onRefreshGlobal()])}
            className="h-10 px-3.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Обновить
          </button>
          <button
            type="button"
            onClick={onExitAdmin}
            className="h-10 px-4 rounded-xl bg-white/8 hover:bg-white/15 text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
          >
            В витрину мини-аппа
          </button>
        </div>
      </div>

      {statusBanner && (
        <div
          className={`p-3.5 rounded-xl border text-xs sm:text-sm flex items-center gap-2.5 ${
            statusBanner.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
          }`}
        >
          {statusBanner.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span>{statusBanner.text}</span>
        </div>
      )}

      {/* Quick setup prompt when no cards exist */}
      {cards.length === 0 && (
        <div className="bg-[#121824] border border-[#F5B731]/40 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-white">Первый запуск базы данных</p>
            <p className="text-xs text-slate-400">
              Инициализируйте тариф 1 ⭐ = 0,77 грн, себестоимость 0,64 грн и базовые карты Monobank + ПриватБанк в один клик.
            </p>
          </div>
          <button
            type="button"
            disabled={savingSettings}
            onClick={handleInitDefaults}
            className="h-10 px-4 rounded-xl bg-[#F5B731] hover:bg-[#E5A520] text-[#0B0F17] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Инициализировать настройки и карты
          </button>
        </div>
      )}

      {/* Sidebar + Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="lg:col-span-3 flex lg:flex-col gap-1.5 overflow-x-auto pb-1 lg:pb-0">
          {(
            [
              {
                key: 'queue',
                label: `Очередь чеков (${pendingOrdersCount})`,
                icon: Inbox,
              },
              { key: 'bot', label: 'Бот и напоминания', icon: Bot },
              { key: 'stats', label: 'Выручка и доход', icon: BarChart3 },
              { key: 'pricing', label: 'Цены и карты UA', icon: Settings },
              { key: 'security', label: 'ЧС, рассылки и тикеты', icon: ShieldAlert },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`h-11 px-4 rounded-xl text-sm font-medium inline-flex items-center gap-2.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#182132] text-white border border-white/10'
                    : 'text-slate-400 hover:text-white hover:bg-white/[0.03] border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? 'text-[#F5B731]' : 'text-slate-500'}`} />
                {item.label}
              </button>
            );
          })}
        </aside>

        <div className="lg:col-span-9 min-w-0">
          {/* TAB 1: RECEIPT QUEUE */}
          {tab === 'queue' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 p-1 bg-[#121824] border border-white/8 rounded-xl self-start">
                  <button
                    type="button"
                    onClick={() => setQueueFilter('pending_review')}
                    className={`h-8 px-3 rounded-lg text-xs font-medium cursor-pointer ${
                      queueFilter === 'pending_review'
                        ? 'bg-[#182132] text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    В ожидании на проверку ({pendingOrdersCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setQueueFilter('all')}
                    className={`h-8 px-3 rounded-lg text-xs font-medium cursor-pointer ${
                      queueFilter === 'all'
                        ? 'bg-[#182132] text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Все заказы ({orders.length})
                  </button>
                </div>

                <div className="relative sm:w-64">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Код или @username"
                    className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#121824] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:border-[#F5B731] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                {/* Order list */}
                <div className="xl:col-span-5 bg-[#121824] border border-white/8 rounded-2xl divide-y divide-white/6 max-h-[620px] overflow-y-auto">
                  {visibleOrders.length === 0 ? (
                    <div className="p-6 text-center text-sm text-slate-400">
                      {queueFilter === 'pending_review'
                        ? 'Очередь чеков пуста — все заявки обработаны.'
                        : 'Заказы не найдены.'}
                    </div>
                  ) : (
                    visibleOrders.map((o) => {
                      const active = selectedOrder?.id === o.id;
                      const meta = ORDER_STATUS_META[o.status];
                      return (
                        <button
                          key={o.id}
                          type="button"
                          onClick={() => setSelectedOrderId(o.id)}
                          className={`w-full text-left p-4 transition-colors cursor-pointer ${
                            active ? 'bg-[#182132]' : 'hover:bg-white/[0.02]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-mono font-semibold text-white">
                              {o.orderCode}
                            </span>
                            <span className={meta.tone}>{meta.label}</span>
                          </div>
                          <div className="flex items-baseline justify-between gap-2 mt-1.5">
                            <span className="text-sm font-mono font-semibold text-white tabular-nums truncate">
                              {formatOrderItemSummary(o)} · {o.recipientUsername}
                            </span>
                            <span className="text-sm font-mono font-bold text-[#F5B731] tabular-nums shrink-0">
                              {formatUah(o.payableUah)}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-1">
                            {o.cardBank} · {formatTimestamp(o.createdAt)}
                          </p>
                        </button>
                      );
                    })
                  )}
                </div>

                {/* Receipt Inspector */}
                <div className="xl:col-span-7 bg-[#121824] border border-white/8 rounded-2xl p-5 sm:p-6 space-y-5">
                  {!selectedOrder ? (
                    <p className="text-sm text-slate-400">
                      Выберите заказ слева для сверки чека и подтверждения выдачи.
                    </p>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-white/8">
                        <div>
                          <div className="flex items-center gap-2 text-xs text-slate-400">
                            <span className="font-mono text-white font-semibold">
                              {selectedOrder.orderCode}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className={ORDER_STATUS_META[selectedOrder.status].tone}>
                              {ORDER_STATUS_META[selectedOrder.status].label}
                            </span>
                          </div>
                          <h2 className="text-xl font-bold text-white font-mono tabular-nums mt-1">
                            {formatOrderItemSummary(selectedOrder)} →{' '}
                            {selectedOrder.recipientUsername}
                          </h2>
                          <p className="text-xs text-slate-400 mt-0.5">
                            Покупатель: {selectedOrder.buyerEmail} · {selectedOrder.cardBank} (
                            {selectedOrder.cardNumberMasked})
                          </p>
                          {selectedOrder.serviceTargetUrl && (
                            <p className="text-xs text-[#F5B731] font-mono mt-1 break-all">
                              Цель / ссылка: {selectedOrder.serviceTargetUrl}
                            </p>
                          )}
                        </div>

                        <div className="text-right">
                          <p className="text-xs text-slate-400">Сумма к сверке в банке</p>
                          <p className="text-xl font-bold text-[#F5B731] font-mono tabular-nums">
                            {formatUah(selectedOrder.payableUah)}
                          </p>
                          {selectedOrder.bonusUsedUah > 0 && (
                            <p className="text-[11px] text-emerald-400 font-mono tabular-nums">
                              Бонусами: {formatUah(selectedOrder.bonusUsedUah)}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Receipt preview */}
                      <div className="space-y-2">
                        <p className="text-xs font-medium text-slate-400">
                          Загруженный скриншот квитанции
                        </p>
                        {selectedOrder.payableUah === 0 ? (
                          <div className="p-4 rounded-xl bg-[#0B0F17] border border-white/8 text-xs text-emerald-300">
                            Заказ оплачен 100% с внутреннего реферального баланса. Банковский перевод не требуется.
                          </div>
                        ) : loadingReceipt ? (
                          <div className="h-44 rounded-xl bg-[#0B0F17] animate-pulse" />
                        ) : selectedReceipt?.previewDataUrl ? (
                          <div className="rounded-xl bg-[#0B0F17] border border-white/8 p-3 space-y-2">
                            <img
                              src={selectedReceipt.previewDataUrl}
                              alt={`Чек заказа ${selectedOrder.orderCode}`}
                              className="max-h-72 mx-auto rounded-lg object-contain"
                            />
                            <p className="text-[11px] font-mono text-slate-500 truncate">
                              SHA-256: {selectedOrder.receiptHash}
                            </p>
                          </div>
                        ) : selectedOrder.status === 'completed' ? (
                          <div className="p-4 rounded-xl bg-[#0B0F17] border border-emerald-500/20 text-xs text-emerald-300 space-y-1">
                            <p>Квитанция автоматически удалена из базы данных после успешной выдачи заказа.</p>
                            {selectedOrder.receiptHash && (
                              <p className="text-[11px] font-mono text-slate-500 truncate">
                                SHA-256 (защита от дублей): {selectedOrder.receiptHash}
                              </p>
                            )}
                          </div>
                        ) : (
                          <div className="p-4 rounded-xl bg-[#0B0F17] border border-white/8 text-xs text-slate-400">
                            Скриншот чека ещё не загружен пользователем.
                          </div>
                        )}
                        {selectedOrder.receiptNote && (
                          <p className="text-xs text-slate-300">
                            Комментарий клиента: {selectedOrder.receiptNote}
                          </p>
                        )}
                      </div>

                      {/* Verification controls */}
                      {selectedOrder.status === 'pending_review' && (
                        <div className="space-y-4 pt-3 border-t border-white/8">
                          {selectedOrder.payableUah > 0 && (
                            <label className="flex items-start gap-3 text-xs sm:text-sm text-slate-200 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={bankVerifiedCheck}
                                onChange={(e) => setBankVerifiedCheck(e.target.checked)}
                                className="mt-0.5 w-4 h-4 accent-[#F5B731]"
                              />
                              <span>
                                Подтверждаю сверку в банковском приложении: поступило ровно{' '}
                                <strong className="font-mono text-[#F5B731]">
                                  {formatUah(selectedOrder.payableUah)}
                                </strong>{' '}
                                с кодом <strong className="font-mono">{selectedOrder.orderCode}</strong>.
                              </span>
                            </label>
                          )}

                          <div className="space-y-1">
                            <label htmlFor="adm-note" className="text-xs text-slate-400 block">
                              Заметка для клиента / причина отклонения
                            </label>
                            <input
                              id="adm-note"
                              type="text"
                              maxLength={300}
                              value={adminNote}
                              onChange={(e) => setAdminNote(e.target.value)}
                              placeholder="Например: Stars отправлены через Fragment"
                              className="w-full h-10 px-3.5 rounded-xl bg-[#0B0F17] border border-white/10 focus:border-[#F5B731] focus:outline-none text-xs text-white placeholder:text-slate-600"
                            />
                          </div>

                          <div className="flex flex-col sm:flex-row gap-2.5">
                            <button
                              type="button"
                              disabled={processingOrder}
                              onClick={handleApprove}
                              className="flex-1 h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-[#0B0F17] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                            >
                              <Check className="w-4 h-4" />
                              Подтвердить и выдать Stars
                            </button>
                            <button
                              type="button"
                              disabled={processingOrder}
                              onClick={handleReject}
                              className="h-11 px-4 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                              Отклонить
                            </button>
                          </div>
                          <button
                            type="button"
                            disabled={processingOrder}
                            onClick={handleResendToBot}
                            className="w-full h-10 rounded-xl bg-white/6 hover:bg-white/12 border border-white/10 text-slate-200 text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5 text-[#F5B731]" />
                            Отправить квитанцию в чат бота админу
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB: TELEGRAM BOT & RE-ENGAGEMENT REMINDERS */}
          {tab === 'bot' && (
            <div className="space-y-6">
              {/* Connection & Webhook card */}
              <div className="bg-[#121824] border border-white/8 rounded-2xl p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-white">
                      Синхронизация с Telegram-ботом {botStatus?.botUsername || '@SurvivorShop_bot'}
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Админ для чеков: {botStatus?.adminUsername || '@SurvivorKlan'} (ID{' '}
                      <span className="font-mono text-slate-200">
                        {botStatus?.adminChatId || '8436287757'}
                      </span>
                      )
                    </p>
                  </div>
                  <span
                    className={`text-xs font-medium ${
                      botStatus?.configured
                        ? botStatus.pollingActive
                          ? 'text-emerald-400'
                          : botStatus.webhookUrl
                            ? 'text-emerald-400'
                            : 'text-amber-300'
                        : 'text-rose-400'
                    }`}
                  >
                    {!botStatus?.configured
                      ? 'Нужен TELEGRAM_BOT_TOKEN в Secrets'
                      : botStatus.pollingActive
                        ? 'Long Polling активен (бот онлайн)'
                        : botStatus.webhookUrl
                          ? 'Webhook подключён'
                          : 'Токен готов · Нажмите «Запустить бота»'}
                  </span>
                </div>

                {!botStatus?.configured && (
                  <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 leading-relaxed space-y-1">
                    <p className="font-semibold text-amber-100">
                      Как безопасно активировать @SurvivorShop_bot:
                    </p>
                    <p>
                      Откройте в AI Studio <strong>Settings → Secrets</strong>, добавьте переменную{' '}
                      <span className="font-mono text-white">TELEGRAM_BOT_TOKEN</span> с токеном из @BotFather — бот автоматически запустится в режиме Long Polling и начнёт отвечать на /start, покупки и чеки прямо в Telegram.
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs border-y border-white/8 py-4">
                  <div>
                    <p className="text-slate-400">Режим работы бота</p>
                    <p className="font-mono text-slate-200 mt-1">
                      {botStatus?.pollingActive
                        ? 'Long Polling (getUpdates)'
                        : botStatus?.webhookUrl
                          ? 'Webhook (HTTPS)'
                          : 'Остановлен'}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Привязано Telegram-аккаунтов</p>
                    <p className="font-mono font-semibold text-white tabular-nums mt-1">
                      {users.filter((u) => Boolean(u.telegramChatId)).length}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Подписчиков в сессии бота</p>
                    <p className="font-mono font-semibold text-white tabular-nums mt-1">
                      {botStatus?.cachedSubscribers ?? 0}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    disabled={botActionBusy}
                    onClick={() => void handleStartPolling()}
                    className="h-11 px-4 rounded-xl bg-[#F5B731] hover:bg-[#E5A520] disabled:opacity-50 text-[#0B0F17] text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Bot className="w-4 h-4" />
                    Запустить бота (Long Polling)
                  </button>
                  <button
                    type="button"
                    disabled={botActionBusy}
                    onClick={() => void handleSetupWebhook()}
                    className="h-11 px-4 rounded-xl bg-white/8 hover:bg-white/15 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Webhook className="w-4 h-4 text-slate-300" />
                    Режим Webhook (для VPS)
                  </button>
                  <button
                    type="button"
                    disabled={botActionBusy}
                    onClick={() => void handleTestAdminBot()}
                    className="h-11 px-4 rounded-xl bg-white/8 hover:bg-white/15 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5 text-[#F5B731]" />
                    Тест: отправить баннер админу (8436287757)
                  </button>
                </div>

                {/* Public Mini App URL setting for Bot web_app buttons */}
                <form
                  onSubmit={handleSaveMiniAppUrl}
                  className="pt-4 border-t border-white/8 space-y-2.5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <label htmlFor="bot-miniapp-url" className="text-xs font-medium text-slate-200">
                      Публичный HTTPS-адрес мини-аппа для кнопок в @SurvivorShop_bot
                    </label>
                    <span className="text-[11px] text-slate-500">
                      Укажите опубликованную ссылку (Share / Publish), чтобы мини-апп открывался без входа Google
                    </span>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      id="bot-miniapp-url"
                      type="url"
                      value={miniAppUrlInput}
                      onChange={(e) => setMiniAppUrlInput(e.target.value)}
                      placeholder="https://..."
                      className="flex-1 h-10 px-3.5 rounded-xl bg-[#0B0F17] border border-white/10 focus:border-[#F5B731] focus:outline-none text-xs font-mono text-white placeholder:text-slate-600"
                    />
                    <button
                      type="submit"
                      disabled={savingMiniAppUrl}
                      className="h-10 px-4 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {savingMiniAppUrl ? 'Сохраняем...' : 'Обновить кнопки мини-аппа'}
                    </button>
                  </div>
                  {botStatus && (
                    <p
                      className={`text-[11px] leading-relaxed ${
                        botStatus.miniAppLive ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                    >
                      {botStatus.miniAppLive
                        ? 'Публичный HTTPS-адрес доступен (HTTP 200) — мини-апп открывается в Telegram без входа Google.'
                        : `Адрес пока недоступен публично (HTTP ${botStatus.miniAppProbeStatus || 404}). Нажмите «Publish» в правом верхнем углу AI Studio, скопируйте опубликованный URL и вставьте сюда — до этого бот открывает покупку прямо в чате без ошибки 404.`}
                    </p>
                  )}
                </form>

                {/* In-bot & Mini App capabilities summary */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 text-xs">
                  <div className="p-3.5 rounded-xl bg-[#0B0F17] border border-white/6 space-y-1">
                    <p className="font-semibold text-white">Мини-апп в боте</p>
                    <p className="text-slate-400">
                      Кнопка меню «⭐ Survivor Shop» и кнопки WebApp под баннером /start без входа через Gmail.
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#0B0F17] border border-white/6 space-y-1">
                    <p className="font-semibold text-white">Покупка в мини-аппе и чате</p>
                    <p className="text-slate-400">
                      Единая база заказов, карт UA, курсов и реферальных бонусов 2% для бота и сайта.
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#0B0F17] border border-white/6 space-y-1">
                    <p className="font-semibold text-white">Проверка в Telegram</p>
                    <p className="text-slate-400">
                      Квитанции с мини-аппа и из бота приходят в ID 8436287757 с кнопками «Подтвердить / Отклонить».
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#0B0F17] border border-white/6 space-y-1">
                    <p className="font-semibold text-white">Админ-меню /admin</p>
                    <p className="text-slate-400">
                      Статистика, сверка чеков и рассылка «Мы скучаем» прямо из Telegram или веб-консоли.
                    </p>
                  </div>
                </div>
              </div>

              {/* Live Bot Activity & Telegram Orders Feed */}
              {(botActivity.length > 0 || botOrders.length > 0) && (
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                  <div className="bg-[#121824] border border-white/8 rounded-2xl p-6 space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-bold text-white">
                        Журнал действий бота ({botActivity.length})
                      </h2>
                      <Bot className="w-4 h-4 text-[#F5B731]" />
                    </div>
                    {botActivity.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        События появятся после первого /start или заказа в @SurvivorShop_bot.
                      </p>
                    ) : (
                      <div className="divide-y divide-white/6 max-h-64 overflow-y-auto text-xs">
                        {botActivity.map((ev) => (
                          <div key={ev.id} className="py-2.5 flex items-start justify-between gap-3">
                            <p className="text-slate-200">{ev.summary}</p>
                            <span className="font-mono text-slate-500 shrink-0 tabular-nums">
                              {new Date(ev.atMs).toLocaleTimeString('ru-RU', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="bg-[#121824] border border-white/8 rounded-2xl p-6 space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-bold text-white">
                        Синхронизация заказов с Telegram ({botOrders.length})
                      </h2>
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    </div>
                    {botOrders.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        Здесь отображаются заказы из бота и решения админа из Telegram.
                      </p>
                    ) : (
                      <div className="divide-y divide-white/6 max-h-64 overflow-y-auto text-xs">
                        {botOrders.map((ord) => (
                          <div key={ord.orderCode} className="py-2.5 flex items-center justify-between gap-3">
                            <div>
                              <p className="font-mono font-semibold text-white">
                                {ord.orderCode} · {ord.starsAmount} ⭐ ({ord.source === 'bot' ? 'Из бота' : 'С сайта'})
                              </p>
                              <p className="text-slate-400">
                                {ord.recipientUsername} · {ord.payableUah.toFixed(2)} грн
                              </p>
                            </div>
                            <span
                              className={
                                ord.status === 'completed'
                                  ? 'text-emerald-400 font-medium'
                                  : ord.status === 'rejected'
                                    ? 'text-rose-400 font-medium'
                                    : 'text-amber-300 font-medium'
                              }
                            >
                              {ord.status === 'completed'
                                ? 'Подтверждён'
                                : ord.status === 'rejected'
                                  ? 'Отклонён'
                                  : 'В ожидании на проверку'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* /start Welcome Banner Preview */}
              <div className="bg-[#121824] border border-white/8 rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-white">Приветствие после команды /start</h2>
                    <p className="text-xs text-slate-400">
                      Открывает мини-апп Survivor Shop прямо в Telegram без входа через Google/Gmail, плюс поддерживает быструю покупку в чате
                    </p>
                  </div>
                  <a
                    href="https://t.me/SurvivorShop_bot"
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-mono text-[#F5B731] hover:underline"
                  >
                    @SurvivorShop_bot →
                  </a>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
                  <div className="md:col-span-5 rounded-xl overflow-hidden border border-white/10 bg-[#0B0F17]">
                    <img
                      src={BOT_BANNER_IMG}
                      alt="Баннер приветствия @SurvivorShop_bot"
                      referrerPolicy="no-referrer"
                      className="w-full h-44 object-cover"
                    />
                  </div>
                  <div className="md:col-span-7 text-xs sm:text-sm text-slate-300 leading-relaxed space-y-2">
                    <p className="font-semibold text-white">
                      ⭐ Добро пожаловать в Survivor Shop!
                    </p>
                    <p>
                      Покупайте Telegram Stars себе или в подарок на любой @username — в мини-аппе или прямо в чате без регистрации и Gmail.
                    </p>
                    <p className="text-xs text-slate-400">
                      • Курс: 1 ⭐ = {formatUah(settings.pricePerStarUah)} · Оплата: Mono, Приват и др. · Рефералка {settings.referralPercent}% пожизненно · Защита чеков
                    </p>
                    <p className="text-xs text-[#F5B731]">
                      Кнопки в боте: [⭐ Открыть Survivor Shop (Мини-апп)] · [🎁 Купить в подарок] · [👥 Рефералка 2%] · [⚡ Купить прямо в чате]
                    </p>
                  </div>
                </div>
              </div>

              {/* Re-engagement "We miss you" reminders + Auto-Scheduler */}
              <div className="bg-[#121824] border border-white/8 rounded-2xl p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-white">
                      Авто-напоминания «Мы скучаем, давно не покупал Stars»
                    </h2>
                    <p className="text-xs text-slate-400">
                      Фоновый планировщик раз в 15 минут проверяет неактивных подписчиков бота и отправляет тёплое сообщение с баннером
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span
                      className={`text-xs font-medium ${
                        autoConfig?.enabled ? 'text-emerald-400' : 'text-slate-400'
                      }`}
                    >
                      {autoConfig?.enabled ? 'Авто-режим вкл.' : 'На паузе'}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(autoConfig?.enabled)}
                      disabled={botActionBusy}
                      onClick={() =>
                        void handleSaveAutoReminders({ toggleEnabled: !(autoConfig?.enabled ?? true) })
                      }
                      className={`w-12 h-7 rounded-full transition-colors relative cursor-pointer ${
                        autoConfig?.enabled ? 'bg-[#F5B731]' : 'bg-white/15'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-[#0B0F17] transition-transform absolute top-1 ${
                          autoConfig?.enabled ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs text-slate-400 block">
                      Не покупали (дней)
                    </label>
                    <select
                      value={inactiveDays}
                      onChange={(e) => setInactiveDays(Number(e.target.value))}
                      className="w-full h-11 px-3.5 rounded-xl bg-[#0B0F17] border border-white/10 text-sm text-white"
                    >
                      <option value={0}>Все с привязанным Telegram ({users.filter((u) => !u.isBlocked && Boolean(u.telegramChatId)).length})</option>
                      <option value={3}>Не покупали 3+ дня</option>
                      <option value={7}>Не покупали 7+ дней</option>
                      <option value={14}>Не покупали 14+ дней</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs text-slate-400 block">
                      Пауза между СМС (дней)
                    </label>
                    <select
                      value={cooldownDays}
                      onChange={(e) => setCooldownDays(Number(e.target.value))}
                      className="w-full h-11 px-3.5 rounded-xl bg-[#0B0F17] border border-white/10 text-sm text-white"
                    >
                      <option value={3}>Не чаще раза в 3 дня</option>
                      <option value={5}>Не чаще раза в 5 дней</option>
                      <option value={7}>Не чаще раза в 7 дней</option>
                      <option value={14}>Не чаще раза в 14 дней</option>
                    </select>
                  </div>
                  <div className="flex items-end">
                    <label className="h-11 px-4 rounded-xl bg-[#0B0F17] border border-white/10 flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer w-full">
                      <input
                        type="checkbox"
                        checked={reminderWithBanner}
                        onChange={(e) => setReminderWithBanner(e.target.checked)}
                        className="w-4 h-4 accent-[#F5B731]"
                      />
                      С баннером Survivor Shop
                    </label>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs text-slate-400 block">
                    Свой текст напоминания (оставьте пустым для авто-чередования 4 тёплых шаблонов «Мы скучаем…»)
                  </label>
                  <textarea
                    rows={3}
                    maxLength={700}
                    value={reminderCustomText}
                    onChange={(e) => setReminderCustomText(e.target.value)}
                    placeholder="Например: Мы скучаем по тебе в Survivor Shop! Ты давно не покупал Stars — заглядывай, сегодня выгодный курс 0,77 грн ⭐"
                    className="w-full p-3.5 rounded-xl bg-[#0B0F17] border border-white/10 focus:border-[#F5B731] focus:outline-none text-xs sm:text-sm text-white placeholder:text-slate-600 resize-none"
                  />
                </div>

                {autoConfig?.templatesPreview && autoConfig.templatesPreview.length > 0 && !reminderCustomText && (
                  <div className="space-y-2">
                    <p className="text-xs text-slate-400 flex items-center gap-1.5">
                      <HeartHandshake className="w-3.5 h-3.5 text-[#F5B731]" />
                      Встроенные шаблоны авто-чередования:
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-300">
                      {autoConfig.templatesPreview.map((tpl, i) => (
                        <div
                          key={i}
                          className="p-3 rounded-xl bg-[#0B0F17] border border-white/6 leading-relaxed"
                        >
                          {tpl}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-white/8">
                  <div className="text-xs text-slate-400 space-y-0.5">
                    <p>
                      Подходит получателей:{' '}
                      <span className="font-mono font-semibold text-white tabular-nums">
                        {inactiveTelegramUsers.length}
                      </span>{' '}
                      · В базе бота:{' '}
                      <span className="font-mono text-white tabular-nums">
                        {autoConfig?.trackedSubscribers ?? botStatus?.cachedSubscribers ?? 0}
                      </span>{' '}
                      · Авто-отправок:{' '}
                      <span className="font-mono text-[#F5B731] tabular-nums">
                        {autoConfig?.totalAutoSent ?? 0}
                      </span>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={botActionBusy}
                      onClick={() => void handleSaveAutoReminders({ runNow: false })}
                      className="h-11 px-4 rounded-xl bg-white/8 hover:bg-white/15 disabled:opacity-45 text-white text-xs font-medium transition-colors cursor-pointer"
                    >
                      Сохранить расписание
                    </button>
                    <button
                      type="button"
                      disabled={sendingReminders || inactiveTelegramUsers.length === 0}
                      onClick={() => void handleSendReminders()}
                      className="h-11 px-5 rounded-xl bg-[#F5B731] hover:bg-[#E5A520] disabled:opacity-45 text-[#0B0F17] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {sendingReminders ? 'Отправляем в Telegram...' : 'Отправить сейчас'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: REVENUE & MARGIN STATS */}
          {tab === 'stats' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-[#121824] border border-white/8 rounded-2xl p-5">
                  <p className="text-xs text-slate-400">Выручка (выполнено)</p>
                  <p className="text-xl font-bold text-white font-mono tabular-nums mt-1">
                    {formatUah(analytics.totalRevenue)}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    {analytics.completedCount} из {analytics.totalCount} заказов ({analytics.conversionPct}%)
                  </p>
                </div>
                <div className="bg-[#121824] border border-white/8 rounded-2xl p-5">
                  <p className="text-xs text-slate-400">Продано Stars</p>
                  <p className="text-xl font-bold text-[#F5B731] font-mono tabular-nums mt-1">
                    {formatStars(analytics.totalStars)}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Себестоимость: {formatUah(analytics.totalCost)}
                  </p>
                </div>
                <div className="bg-[#121824] border border-white/8 rounded-2xl p-5">
                  <p className="text-xs text-slate-400">Выплаты рефералам</p>
                  <p className="text-xl font-bold text-white font-mono tabular-nums mt-1">
                    {formatUah(analytics.totalReferral)}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Ставка: {settings.referralPercent}% пожизненно
                  </p>
                </div>
                <div className="bg-[#121824] border border-emerald-500/30 rounded-2xl p-5">
                  <p className="text-xs text-emerald-300">Чистая прибыль</p>
                  <p className="text-xl font-bold text-emerald-400 font-mono tabular-nums mt-1">
                    {formatUah(analytics.netProfit)}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Выручка − Fragment − рефералы
                  </p>
                </div>
              </div>

              {/* Margin Economics Breakdown */}
              <div className="bg-[#121824] border border-white/8 rounded-2xl p-6 space-y-4">
                <h2 className="text-base font-bold text-white">Юнит-экономика на 100 ⭐</h2>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-sm">
                  <div>
                    <p className="text-xs text-slate-400">Цена продажи</p>
                    <p className="font-mono font-semibold text-white tabular-nums mt-0.5">
                      {formatUah(round2(100 * settings.pricePerStarUah))}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Закупка Fragment (TON)</p>
                    <p className="font-mono text-slate-300 tabular-nums mt-0.5">
                      −{formatUah(round2(100 * economics.costPerStarUah))}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Макс. рефералка ({settings.referralPercent}%)</p>
                    <p className="font-mono text-slate-300 tabular-nums mt-0.5">
                      −{formatUah(round2(100 * settings.pricePerStarUah * (settings.referralPercent / 100)))}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-emerald-300">Чистая маржа / 100 ⭐</p>
                    <p className="font-mono font-bold text-emerald-400 tabular-nums mt-0.5">
                      {formatUah(
                        round2(
                          100 * settings.pricePerStarUah -
                            100 * economics.costPerStarUah -
                            100 * settings.pricePerStarUah * (settings.referralPercent / 100),
                        ),
                      )}
                    </p>
                  </div>
                </div>
              </div>

              {/* Recent users table */}
              <div className="bg-[#121824] border border-white/8 rounded-2xl overflow-x-auto">
                <div className="p-4 border-b border-white/8 flex items-center justify-between">
                  <h2 className="text-sm font-bold text-white">Пользователи ({users.length})</h2>
                </div>
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/8 text-xs text-slate-400">
                      <th className="py-3 px-4 font-medium">Пользователь</th>
                      <th className="py-3 px-4 font-medium">Telegram</th>
                      <th className="py-3 px-4 font-medium text-right">Заказов</th>
                      <th className="py-3 px-4 font-medium text-right">Потрачено</th>
                      <th className="py-3 px-4 font-medium text-right">Бонус</th>
                      <th className="py-3 px-4 font-medium">Статус</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/6 text-xs sm:text-sm">
                    {users.map((u) => (
                      <tr key={u.uid} className="hover:bg-white/[0.02]">
                        <td className="py-3 px-4">
                          <p className="text-white font-medium">{u.displayName}</p>
                          <p className="text-[11px] text-slate-500">{u.email}</p>
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-300">
                          {u.telegramUsername || '—'}
                        </td>
                        <td className="py-3 px-4 font-mono text-right text-white tabular-nums">
                          {u.completedOrdersCount}
                        </td>
                        <td className="py-3 px-4 font-mono text-right text-slate-200 tabular-nums">
                          {formatUah(u.totalSpentUah)}
                        </td>
                        <td className="py-3 px-4 font-mono text-right text-[#F5B731] tabular-nums">
                          {formatUah(u.bonusBalanceUah)}
                        </td>
                        <td className="py-3 px-4">
                          <span className={u.isBlocked ? 'text-rose-400' : 'text-emerald-400'}>
                            {u.isBlocked ? 'В ЧС' : 'Активен'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 3: PRICING & UA PAYMENT CARDS */}
          {tab === 'pricing' && (
            <div className="space-y-6">
              <form
                onSubmit={handleSavePricing}
                className="bg-[#121824] border border-white/8 rounded-2xl p-6 space-y-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-white">Курс, лимиты и экономика</h2>
                  <span className="text-xs text-slate-400">Обновляется в реальном времени</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400 block">Цена 1 ⭐ (грн)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.1"
                      value={priceStr}
                      onChange={(e) => setPriceStr(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl bg-[#0B0F17] border border-white/10 text-sm font-mono text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400 block">Себестоимость 1 ⭐ (грн)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.05"
                      value={costStr}
                      onChange={(e) => setCostStr(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl bg-[#0B0F17] border border-white/10 text-sm font-mono text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400 block">Справочный курс TON (грн)</label>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      value={tonStr}
                      onChange={(e) => setTonStr(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl bg-[#0B0F17] border border-white/10 text-sm font-mono text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400 block">Реферальный бонус (%)</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max="25"
                      value={refPctStr}
                      onChange={(e) => setRefPctStr(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl bg-[#0B0F17] border border-white/10 text-sm font-mono text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400 block">Лимит новичков (⭐)</label>
                    <input
                      type="number"
                      step="50"
                      min="50"
                      value={newUserMaxStr}
                      onChange={(e) => setNewUserMaxStr(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl bg-[#0B0F17] border border-white/10 text-sm font-mono text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400 block">Таймаут заказа (мин)</label>
                    <input
                      type="number"
                      min="5"
                      max="180"
                      value={timeoutStr}
                      onChange={(e) => setTimeoutStr(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl bg-[#0B0F17] border border-white/10 text-sm font-mono text-white"
                    />
                  </div>
                </div>

                <div className="space-y-1 max-w-xs">
                  <label className="text-xs text-slate-400 block">Telegram поддержки</label>
                  <input
                    type="text"
                    value={supportUserStr}
                    onChange={(e) => setSupportUserStr(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl bg-[#0B0F17] border border-white/10 text-sm font-mono text-white"
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingSettings}
                  className="h-11 px-5 rounded-xl bg-[#F5B731] hover:bg-[#E5A520] disabled:opacity-50 text-[#0B0F17] text-sm font-semibold transition-colors cursor-pointer"
                >
                  {savingSettings ? 'Сохраняем...' : 'Сохранить параметры'}
                </button>
              </form>

              {/* Ukrainian Payment Cards Manager */}
              <div className="bg-[#121824] border border-white/8 rounded-2xl p-6 space-y-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-white">Карты Украины для приёма оплаты</h2>
                  <CreditCard className="w-4 h-4 text-[#F5B731]" />
                </div>

                <div className="divide-y divide-white/6">
                  {cards.map((card) => (
                    <div
                      key={card.id}
                      className="py-3.5 first:pt-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-semibold text-white">{card.bankName}</span>
                          <span aria-hidden="true">·</span>
                          <span className={card.isActive ? 'text-emerald-400' : 'text-slate-500'}>
                            {card.isActive ? 'Активна' : 'Отключена'}
                          </span>
                        </div>
                        <p className="text-sm font-mono text-slate-200 tabular-nums mt-0.5">
                          {card.cardNumber}
                        </p>
                        <p className="text-xs text-slate-500">
                          {card.cardHolder} · Дневной лимит {formatUah(card.dailyLimitUah)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleToggleCard(card)}
                          className="h-9 px-3 rounded-lg bg-white/6 hover:bg-white/12 text-xs text-white transition-colors cursor-pointer"
                        >
                          {card.isActive ? 'Приостановить' : 'Включить'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteCard(card.id)}
                          aria-label="Удалить карту"
                          className="h-9 w-9 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 inline-flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={handleAddCard}
                  className="pt-4 border-t border-white/8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
                >
                  <input
                    type="text"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder="Банк (Monobank / Приват)"
                    className="h-11 px-3.5 rounded-xl bg-[#0B0F17] border border-white/10 text-sm text-white"
                  />
                  <input
                    type="text"
                    value={cardNumber}
                    onChange={(e) => setCardNumber(formatCardSpacing(e.target.value))}
                    placeholder="5375 4112 0000 0000"
                    className="h-11 px-3.5 rounded-xl bg-[#0B0F17] border border-white/10 text-sm font-mono text-white"
                  />
                  <input
                    type="text"
                    value={cardHolder}
                    onChange={(e) => setCardHolder(e.target.value)}
                    placeholder="Получатель (ФИО)"
                    className="h-11 px-3.5 rounded-xl bg-[#0B0F17] border border-white/10 text-sm text-white"
                  />
                  <div className="flex gap-2">
                    <input
                      type="number"
                      value={dailyLimit}
                      onChange={(e) => setDailyLimit(e.target.value)}
                      placeholder="Лимит грн"
                      className="w-full h-11 px-3 rounded-xl bg-[#0B0F17] border border-white/10 text-sm font-mono text-white"
                    />
                    <button
                      type="submit"
                      disabled={savingCard}
                      className="h-11 px-4 rounded-xl bg-[#F5B731] hover:bg-[#E5A520] text-[#0B0F17] text-sm font-semibold inline-flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* TAB 4: BLACKLIST, BROADCASTS & SUPPORT */}
          {tab === 'security' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                {/* Blacklist */}
                <div className="bg-[#121824] border border-white/8 rounded-2xl p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-white">Чёрный список</h2>
                    <Ban className="w-4 h-4 text-rose-400" />
                  </div>

                  <form onSubmit={handleAddBlacklist} className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={blIdentifier}
                        onChange={(e) => setBlIdentifier(e.target.value)}
                        placeholder="@username или Telegram ID"
                        className="h-10 px-3.5 rounded-xl bg-[#0B0F17] border border-white/10 text-xs text-white"
                      />
                      <select
                        value={blUid}
                        onChange={(e) => {
                          setBlUid(e.target.value);
                          const u = users.find((x) => x.uid === e.target.value);
                          if (u && !blIdentifier) {
                            setBlIdentifier(u.telegramUsername || u.email);
                          }
                        }}
                        className="h-10 px-3 rounded-xl bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
                      >
                        <option value="">Привязать к аккаунту (опц.)</option>
                        {users.map((u) => (
                          <option key={u.uid} value={u.uid}>
                            {u.telegramUsername || u.email}
                          </option>
                        ))}
                      </select>
                    </div>
                    <input
                      type="text"
                      value={blReason}
                      onChange={(e) => setBlReason(e.target.value)}
                      placeholder="Причина (например: поддельный чек, спам заказами)"
                      className="w-full h-10 px-3.5 rounded-xl bg-[#0B0F17] border border-white/10 text-xs text-white"
                    />
                    <button
                      type="submit"
                      disabled={savingBl}
                      className="h-10 px-4 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/35 text-rose-200 text-xs font-semibold cursor-pointer"
                    >
                      Заблокировать
                    </button>
                  </form>

                  <div className="divide-y divide-white/6 pt-2">
                    {blacklist.length === 0 ? (
                      <p className="text-xs text-slate-400">Чёрный список пуст.</p>
                    ) : (
                      blacklist.map((entry) => (
                        <div
                          key={entry.id}
                          className="py-3 flex items-center justify-between gap-3 text-xs"
                        >
                          <div>
                            <p className="font-mono font-semibold text-white">
                              {entry.targetIdentifier}
                            </p>
                            <p className="text-slate-400">{entry.reason}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              void removeBlacklistEntry(entry).then(() => loadAdminData())
                            }
                            className="h-8 px-2.5 rounded-lg bg-white/6 hover:bg-white/12 text-slate-300 cursor-pointer"
                          >
                            Снять
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Broadcasts */}
                <div className="bg-[#121824] border border-white/8 rounded-2xl p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-white">Рассылки пользователям</h2>
                    <Megaphone className="w-4 h-4 text-[#F5B731]" />
                  </div>

                  <form onSubmit={handleSendBroadcast} className="space-y-3">
                    <input
                      type="text"
                      maxLength={100}
                      value={bcTitle}
                      onChange={(e) => setBcTitle(e.target.value)}
                      placeholder="Заголовок уведомления"
                      className="w-full h-10 px-3.5 rounded-xl bg-[#0B0F17] border border-white/10 text-xs text-white"
                    />
                    <textarea
                      rows={3}
                      maxLength={600}
                      value={bcBody}
                      onChange={(e) => setBcBody(e.target.value)}
                      placeholder="Текст сообщения для пользователей мини-аппа..."
                      className="w-full p-3.5 rounded-xl bg-[#0B0F17] border border-white/10 text-xs text-white resize-none"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <select
                          value={bcAudience}
                          onChange={(e) =>
                            setBcAudience(e.target.value as 'all' | 'active_buyers')
                          }
                          className="h-10 px-3 rounded-xl bg-[#0B0F17] border border-white/10 text-xs text-slate-200"
                        >
                          <option value="all">Все пользователи</option>
                          <option value="active_buyers">Активные покупатели</option>
                        </select>
                        <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={bcAlsoTelegram}
                            onChange={(e) => setBcAlsoTelegram(e.target.checked)}
                            className="w-4 h-4 accent-[#F5B731]"
                          />
                          Дублировать в Telegram
                        </label>
                      </div>
                      <button
                        type="submit"
                        disabled={sendingBc}
                        className="h-10 px-4 rounded-xl bg-[#F5B731] hover:bg-[#E5A520] text-[#0B0F17] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Отправить
                      </button>
                    </div>
                  </form>

                  <div className="divide-y divide-white/6 pt-2">
                    {broadcasts.map((bc) => (
                      <div
                        key={bc.id}
                        className="py-3 flex items-start justify-between gap-3 text-xs"
                      >
                        <div className="space-y-0.5">
                          <p className="font-semibold text-white">{bc.title}</p>
                          <p className="text-slate-400">{bc.body}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void deleteBroadcast(bc.id).then(() => onRefreshGlobal())
                          }
                          aria-label="Удалить рассылку"
                          className="h-8 w-8 rounded-lg bg-white/5 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 inline-flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Support Tickets */}
              <div className="bg-[#121824] border border-white/8 rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-white">
                    Обращения в поддержку ({tickets.length})
                  </h2>
                  <MessageSquare className="w-4 h-4 text-slate-400" />
                </div>

                {tickets.length === 0 ? (
                  <p className="text-xs text-slate-400">Новых обращений нет.</p>
                ) : (
                  <div className="divide-y divide-white/6">
                    {tickets.map((t) => (
                      <div key={t.id} className="py-4 first:pt-0 last:pb-0 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-white">{t.subject}</span>
                            {t.orderCode && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono text-[#F5B731]">{t.orderCode}</span>
                              </>
                            )}
                            {t.telegramUsername && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono text-slate-400">
                                  {t.telegramUsername}
                                </span>
                              </>
                            )}
                          </div>
                          <span className="text-slate-500">{formatTimestamp(t.createdAt)}</span>
                        </div>
                        <p className="text-xs sm:text-sm text-slate-300">{t.message}</p>
                        {t.adminReply && (
                          <p className="text-xs text-emerald-400">Ответ: {t.adminReply}</p>
                        )}
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={replyDrafts[t.id] || ''}
                            onChange={(e) =>
                              setReplyDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))
                            }
                            placeholder="Написать ответ клиенту..."
                            className="flex-1 h-9 px-3 rounded-lg bg-[#0B0F17] border border-white/10 text-xs text-white"
                          />
                          <button
                            type="button"
                            onClick={() => void handleReplyTicket(t.id)}
                            className="h-9 px-3.5 rounded-lg bg-white/8 hover:bg-white/15 text-xs font-medium text-white cursor-pointer"
                          >
                            Ответить
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
