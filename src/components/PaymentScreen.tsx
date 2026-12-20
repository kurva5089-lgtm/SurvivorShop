import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileImage,
  RefreshCw,
  Send,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  formatOrderItemSummary,
  ORDER_STATUS_META,
  type PaymentCard,
  type StarOrder,
} from '../types/shop';
import {
  compressReceiptImage,
  copyToClipboard,
  formatCountdown,
  formatUah,
  sha256File,
  triggerHaptic,
} from '../lib/utils';
import { markOrderExpiredOrCancelled, submitOrderReceipt } from '../lib/shopService';

interface PaymentScreenProps {
  order: StarOrder;
  cards: PaymentCard[];
  buyerTelegramUsername?: string;
  buyerTelegramChatId?: string;
  onBack: () => void;
  onOrderUpdated: (updatedOrder?: StarOrder) => Promise<void>;
}

export function PaymentScreen({
  order,
  cards,
  buyerTelegramUsername,
  buyerTelegramChatId,
  onBack,
  onOrderUpdated,
}: PaymentScreenProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [copiedField, setCopiedField] = useState<string>('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptHash, setReceiptHash] = useState<string>('');
  const [previewDataUrl, setPreviewDataUrl] = useState<string>('');
  const [receiptNote, setReceiptNote] = useState<string>('');
  const [processingFile, setProcessingFile] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [checkingStatus, setCheckingStatus] = useState<boolean>(false);
  const [checkNotice, setCheckNotice] = useState<string>('');
  const [forwardedToAdmin, setForwardedToAdmin] = useState<boolean | null>(null);
  const [forwardError, setForwardError] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const expiredTriggeredRef = useRef<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const card = cards.find((c) => c.id === order.cardId) || null;
  const remainingMs = Math.max(0, order.expiresAtMs - nowMs);
  const isExpired = order.status === 'awaiting_payment' && remainingMs <= 0;

  useEffect(() => {
    if (order.status !== 'awaiting_payment') return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [order.status]);

  useEffect(() => {
    if (isExpired && !expiredTriggeredRef.current) {
      expiredTriggeredRef.current = true;
      void markOrderExpiredOrCancelled(order.id, 'expired').then(() => onOrderUpdated());
    }
  }, [isExpired, order.id, onOrderUpdated]);

  const handleCopy = async (key: string, value: string) => {
    const ok = await copyToClipboard(value);
    if (ok) {
      triggerHaptic('light');
      setCopiedField(key);
      window.setTimeout(() => setCopiedField(''), 1800);
    }
  };

  const handleFilePick = async (file: File | null) => {
    setErrorMsg('');
    if (!file) return;
    const looksLikeImage =
      file.type.startsWith('image/') ||
      file.type === '' ||
      /\.(png|jpe?g|webp|gif|bmp|heic|heif)$/i.test(file.name);
    if (!looksLikeImage) {
      setErrorMsg('Загрузите изображение квитанции в формате PNG, JPG или WEBP.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setErrorMsg('Максимальный размер исходного скриншота — 15 МБ.');
      return;
    }

    setProcessingFile(true);
    try {
      const [hash, compressed] = await Promise.all([
        sha256File(file),
        compressReceiptImage(file),
      ]);
      setReceiptFile(file);
      setReceiptHash(hash);
      setPreviewDataUrl(compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка обработки скриншота.');
    } finally {
      setProcessingFile(false);
    }
  };

  const handleSubmitReceipt = async () => {
    setErrorMsg('');
    if (!receiptFile || !receiptHash || !previewDataUrl) {
      setErrorMsg('Сначала прикрепите скриншот чека из банковского приложения.');
      return;
    }
    if (isExpired) {
      setErrorMsg('Время оплаты заказа истекло. Создайте новый заказ.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await submitOrderReceipt({
        order,
        receiptHash,
        receiptFileName: receiptFile.name || 'receipt.jpg',
        receiptNote,
        previewDataUrl,
        buyerLabel: buyerTelegramUsername || order.buyerEmail,
        buyerTelegramChatId: buyerTelegramChatId || order.buyerTelegramChatId,
      });
      setForwardedToAdmin(result.forwardedToAdmin);
      setForwardError(result.forwardedToAdmin ? '' : (result.adminForwardError || ''));
      setCheckNotice('');
      triggerHaptic('success');
      await onOrderUpdated(result.order);
    } catch (err) {
      triggerHaptic('error');
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось отправить чек.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefreshStatus = async () => {
    setCheckingStatus(true);
    setCheckNotice('');
    try {
      await onOrderUpdated();
      if (order.status === 'pending_review') {
        setCheckNotice('Статус не изменился — квитанция всё ещё в ожидании на проверку администратором.');
      }
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleCancelOrder = async () => {
    setSubmitting(true);
    try {
      await markOrderExpiredOrCancelled(order.id, 'cancelled');
      await onOrderUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось отменить заказ.');
    } finally {
      setSubmitting(false);
    }
  };

  const statusMeta = ORDER_STATUS_META[order.status];
  const adminPrefillText = encodeURIComponent(
    `Здравствуйте! Квитанция по заказу ${order.orderCode} (${formatOrderItemSummary(order)}, ${order.payableUah.toFixed(2)} грн) для ${order.recipientUsername} — в ожидании на проверку.`,
  );

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="h-10 px-3.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          К заказам
        </button>

        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span className="font-mono text-white">{order.orderCode}</span>
          <span aria-hidden="true">·</span>
          <span className={`font-medium ${statusMeta.tone}`}>{statusMeta.label}</span>
        </div>
      </div>

      {/* Non-payment states */}
      {order.status !== 'awaiting_payment' ? (
        <div className="bg-[#121824] border border-white/8 rounded-2xl p-6 sm:p-8 max-w-2xl space-y-5">
          <div className="flex items-start gap-3">
            {order.status === 'pending_review' ? (
              <Clock className="w-6 h-6 shrink-0 mt-0.5 text-amber-300" />
            ) : (
              <CheckCircle2
                className={`w-6 h-6 shrink-0 mt-0.5 ${
                  order.status === 'completed' ? 'text-emerald-400' : 'text-slate-400'
                }`}
              />
            )}
            <div className="space-y-1">
              <h1 className="text-xl font-bold text-white">
                {order.status === 'pending_review' ? 'В ожидании на проверку' : statusMeta.label}
              </h1>
              <p className="text-sm text-slate-300 leading-relaxed">
                {order.status === 'pending_review' &&
                  (order.itemType === 'nft'
                    ? 'Квитанция загружена и находится в ожидании на проверку. Как только администратор сверит поступление, с вами свяжутся для выбора модели NFT.'
                    : order.itemType === 'service'
                      ? 'Квитанция загружена и находится в ожидании на проверку. Как только администратор сверит поступление, мы сразу приступим к выполнению услуги.'
                      : 'Квитанция загружена и находится в ожидании на проверку. Как только администратор сверит поступление в банке, Stars будут отправлены на ваш Telegram.')}
                {order.status === 'completed' &&
                  `${formatOrderItemSummary(order)} успешно оформлено для получателя ${order.recipientUsername}.`}
                {order.status === 'rejected' &&
                  `Заказ отклонён: ${order.adminNote || 'платёж не подтверждён.'}`}
                {order.status === 'expired' &&
                  'Вышло время ожидания оплаты (30 минут). Создайте новый заказ для актуальных реквизитов.'}
                {order.status === 'cancelled' && 'Заказ отменён пользователем.'}
              </p>
            </div>
          </div>

          {order.status === 'pending_review' && previewDataUrl && (
            <div className="p-3 rounded-xl bg-[#0B0F17] border border-white/8 flex items-center gap-3">
              <img
                src={previewDataUrl}
                alt="Загруженная квитанция"
                className="w-14 h-14 rounded-lg object-cover border border-white/10 shrink-0"
              />
              <div className="min-w-0 text-xs space-y-0.5">
                <p className="text-amber-300 font-semibold">Статус: В ожидании на проверку</p>
                <p className="text-slate-400">
                  {forwardedToAdmin === true
                    ? 'Скриншот чека передан администратору в Telegram.'
                    : forwardError
                      ? `В ожидании на проверку · Бот не доставил: ${forwardError}`
                      : 'Чек сохранён и ожидает проверки администратором.'}
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pt-4 border-t border-white/8 text-sm">
            <div>
              <p className="text-xs text-slate-400">
                {order.itemType === 'nft' ? 'Товар' : order.itemType === 'service' ? 'Услуга' : 'Пакет'}
              </p>
              <p className="font-mono font-semibold text-white tabular-nums mt-0.5">
                {formatOrderItemSummary(order)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Получатель</p>
              <p className="font-mono text-white mt-0.5">{order.recipientUsername}</p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Сумма перевода</p>
              <p className="font-mono font-semibold text-[#F5B731] tabular-nums mt-0.5">
                {formatUah(order.payableUah)}
              </p>
            </div>
          </div>

          {order.status === 'pending_review' && (
            <div className="pt-4 border-t border-white/8 space-y-3">
              {checkNotice && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-200 text-xs flex items-center gap-2">
                  <Clock className="w-4 h-4 text-amber-300 shrink-0" />
                  <span>{checkNotice}</span>
                </div>
              )}

              <p className="text-xs text-slate-400 leading-relaxed">
                {forwardedToAdmin === false
                  ? `Квитанция находится в ожидании на проверку${forwardError ? ` (причина недоставки в бот: ${forwardError})` : ''}. Чтобы ускорить сверку, вы также можете отправить скриншот чека администратору @SurvivorKlan или в бота @SurvivorShop_bot.`
                  : 'Квитанция в ожидании на проверку. Если проверка задерживается, нажмите «Проверить статус» или продублируйте чек администратору в Telegram.'}
              </p>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={checkingStatus}
                  onClick={() => void handleRefreshStatus()}
                  className="h-9 px-3.5 rounded-lg bg-[#F5B731] hover:bg-[#E5A520] text-[#0B0F17] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                  {checkingStatus ? 'Проверяем...' : 'Проверить статус'}
                </button>
                <a
                  href={`https://t.me/SurvivorKlan?text=${adminPrefillText}`}
                  target="_blank"
                  rel="noreferrer"
                  className="h-9 px-3.5 rounded-lg bg-white/8 hover:bg-white/15 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <Send className="w-3.5 h-3.5 text-[#F5B731]" />
                  Отправить чек @SurvivorKlan
                </a>
                <a
                  href="https://t.me/SurvivorShop_bot"
                  target="_blank"
                  rel="noreferrer"
                  className="h-9 px-3.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-medium inline-flex items-center justify-center whitespace-nowrap transition-colors"
                >
                  @SurvivorShop_bot →
                </a>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Bank Details & Anti-fraud copy fields */}
          <div className="lg:col-span-6 bg-[#121824] border border-white/8 rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {(order.itemType === 'nft' && order.nftImageUrl) ||
                (order.itemType === 'service' && order.serviceImageUrl) ? (
                  <img
                    src={order.itemType === 'nft' ? order.nftImageUrl : order.serviceImageUrl}
                    alt={order.nftTitle || order.serviceTitle || 'Товар'}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-xl object-cover border border-white/10 shrink-0"
                  />
                ) : null}
                <div className="min-w-0">
                  <h1 className="text-xl font-bold text-white truncate">
                    {order.itemType === 'nft' && order.nftTitle
                      ? order.nftTitle
                      : order.itemType === 'service' && order.serviceTitle
                        ? order.serviceTitle
                        : 'Оплата на карту'}
                  </h1>
                  <p className="text-xs text-slate-400 mt-0.5 truncate">
                    {order.cardBank} · {card?.cardHolder || 'Карта Украины'} · {order.recipientUsername}
                  </p>
                  {order.serviceTargetUrl && (
                    <p className="text-[11px] font-mono text-[#F5B731] truncate mt-0.5">
                      Цель: {order.serviceTargetUrl}
                    </p>
                  )}
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-xs text-slate-400 flex items-center justify-end gap-1">
                  <Clock className="w-3.5 h-3.5 text-[#F5B731]" />
                  Осталось
                </p>
                <p
                  className={`text-lg font-bold font-mono tabular-nums ${
                    remainingMs < 5 * 60 * 1000 ? 'text-rose-400' : 'text-white'
                  }`}
                >
                  {formatCountdown(remainingMs)}
                </p>
              </div>
            </div>

            <div className="space-y-3">
              {/* Card number */}
              <div className="p-4 rounded-xl bg-[#0B0F17] border border-white/8 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-slate-400">Номер карты ({order.cardBank})</p>
                  <p className="text-base sm:text-lg font-bold font-mono text-white tracking-wide tabular-nums mt-0.5 truncate">
                    {card?.cardNumber || order.cardNumberMasked}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleCopy(
                      'card',
                      (card?.cardNumber || order.cardNumberMasked).replace(/\s+/g, ''),
                    )
                  }
                  className="h-10 px-3.5 rounded-lg bg-white/8 hover:bg-white/15 text-xs font-medium text-white inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  {copiedField === 'card' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      Скопировано
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Копировать
                    </>
                  )}
                </button>
              </div>

              {/* Exact amount with unique kopecks */}
              <div className="p-4 rounded-xl bg-[#0B0F17] border border-[#F5B731]/35 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-slate-400">Точная сумма с копейками</p>
                  <p className="text-xl font-bold font-mono text-[#F5B731] tabular-nums mt-0.5">
                    {formatUah(order.payableUah)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy('amount', order.payableUah.toFixed(2))}
                  className="h-10 px-3.5 rounded-lg bg-[#F5B731] hover:bg-[#E5A520] text-xs font-semibold text-[#0B0F17] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  {copiedField === 'amount' ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Скопировано
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Сумма
                    </>
                  )}
                </button>
              </div>

              {/* Order code for comment */}
              <div className="p-4 rounded-xl bg-[#0B0F17] border border-white/8 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-slate-400">Комментарий к платежу (обязательно)</p>
                  <p className="text-lg font-bold font-mono text-white mt-0.5">{order.orderCode}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy('code', order.orderCode)}
                  className="h-10 px-3.5 rounded-lg bg-white/8 hover:bg-white/15 text-xs font-medium text-white inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  {copiedField === 'code' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      Скопировано
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Код
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="pt-3 border-t border-white/8 space-y-1.5 text-xs text-slate-400 leading-relaxed">
              <p className="flex items-center gap-2 text-slate-200 font-medium">
                <ShieldCheck className="w-4 h-4 text-[#F5B731]" />
                Важно для быстрого зачисления
              </p>
              <p>
                Переводите ровно <span className="font-mono text-white">{formatUah(order.payableUah)}</span> и указывайте код{' '}
                <span className="font-mono text-white">{order.orderCode}</span> в комментарии. Админ сверяет приход напрямую в банковском приложении.
              </p>
            </div>
          </div>

          {/* Right: Receipt upload */}
          <div className="lg:col-span-6 bg-[#121824] border border-white/8 rounded-2xl p-6 space-y-5">
            <div>
              <h2 className="text-lg font-bold text-white">Загрузка скриншота чека</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Один чек можно использовать только для одного заказа (проверка SHA-256)
              </p>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => {
                const picked = e.target.files?.[0] || null;
                void handleFilePick(picked);
                e.currentTarget.value = '';
              }}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full min-h-[180px] rounded-2xl border border-dashed border-white/20 hover:border-[#F5B731]/60 bg-[#0B0F17] p-5 flex flex-col items-center justify-center gap-3 transition-colors cursor-pointer"
            >
              {previewDataUrl ? (
                <div className="w-full space-y-3">
                  <img
                    src={previewDataUrl}
                    alt="Предпросмотр загруженного чека"
                    className="max-h-56 mx-auto rounded-xl object-contain border border-white/10"
                  />
                  <div className="text-xs text-slate-300 flex items-center justify-center gap-2">
                    <FileImage className="w-4 h-4 text-[#F5B731]" />
                    <span className="truncate max-w-[240px]">{receiptFile?.name}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#F5B731]">Заменить</span>
                  </div>
                </div>
              ) : (
                <>
                  <Upload className="w-7 h-7 text-[#F5B731]" />
                  <div className="text-center space-y-1">
                    <p className="text-sm font-semibold text-white">
                      {processingFile ? 'Обрабатываем скриншот...' : 'Выбрать скриншот квитанции'}
                    </p>
                    <p className="text-xs text-slate-400">PNG, JPG или WEBP из Monobank / Приват24</p>
                  </div>
                </>
              )}
            </button>

            {receiptHash && (
              <p className="text-[11px] font-mono text-slate-500 truncate">
                SHA-256: {receiptHash}
              </p>
            )}

            <div className="space-y-1.5">
              <label htmlFor="receipt-note" className="text-xs text-slate-400 block">
                Комментарий к оплате (необязательно)
              </label>
              <input
                id="receipt-note"
                type="text"
                maxLength={240}
                value={receiptNote}
                onChange={(e) => setReceiptNote(e.target.value)}
                placeholder="Например: оплатил с карты ПриватБанк в 14:22"
                className="w-full h-11 px-4 rounded-xl bg-[#0B0F17] border border-white/10 focus:border-[#F5B731] focus:outline-none text-sm text-white placeholder:text-slate-600"
              />
            </div>

            {errorMsg && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                disabled={submitting || processingFile}
                onClick={handleSubmitReceipt}
                className={`flex-1 h-12 rounded-xl font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  previewDataUrl
                    ? 'bg-[#F5B731] hover:bg-[#E5A520] text-[#0B0F17]'
                    : 'bg-[#F5B731]/60 hover:bg-[#F5B731]/75 text-[#0B0F17]'
                } disabled:opacity-45`}
              >
                {submitting ? 'Отправляем на проверку...' : 'Я оплатил — отправить чек'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleCancelOrder}
                className="h-12 px-4 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Отменить
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
