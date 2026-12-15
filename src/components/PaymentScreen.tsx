import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileImage,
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
  onOrderUpdated: () => Promise<void>;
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
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Загрузите изображение квитанции в формате PNG, JPG или WEBP.');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setErrorMsg('Максимальный размер исходного скриншота — 12 МБ.');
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
      setErrorMsg('Прикрепите скриншот чека из банковского приложения.');
      return;
    }
    if (isExpired) {
      setErrorMsg('Время оплаты заказа истекло. Создайте новый заказ.');
      return;
    }

    setSubmitting(true);
    try {
      await submitOrderReceipt({
        order,
        receiptHash,
        receiptFileName: receiptFile.name,
        receiptNote,
        previewDataUrl,
      });
      triggerHaptic('success');
      await onOrderUpdated();
    } catch (err) {
      triggerHaptic('error');
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось отправить чек.');
    } finally {
      setSubmitting(false);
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
            <CheckCircle2
              className={`w-6 h-6 shrink-0 mt-0.5 ${
                order.status === 'completed'
                  ? 'text-emerald-400'
                  : order.status === 'pending_review'
                    ? 'text-sky-400'
                    : 'text-slate-400'
              }`}
            />
            <div className="space-y-1">
              <h1 className="text-xl font-bold text-white">{statusMeta.label}</h1>
              <p className="text-sm text-slate-300 leading-relaxed">
                {order.status === 'pending_review' &&
                  (order.itemType === 'nft'
                    ? 'Чек принят. Администратор сверит поступление в банковском приложении и свяжется с вами для выбора модели NFT.'
                    : order.itemType === 'service'
                      ? 'Чек принят. Администратор сверит поступление в банковском приложении и приступит к выполнению услуги.'
                      : 'Чек принят. Администратор сверит поступление в банковском приложении и отправит Stars на ваш Telegram.')}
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
            <div className="pt-4 border-t border-white/8 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-400">
              <span>
                Квитанция передана администратору в Telegram. Запустите бота, чтобы получить мгновенное уведомление о выполнении заказа.
              </span>
              <a
                href="https://t.me/SurvivorShop_bot"
                target="_blank"
                rel="noreferrer"
                className="h-9 px-3.5 rounded-lg bg-white/8 hover:bg-white/15 text-white font-medium inline-flex items-center justify-center whitespace-nowrap shrink-0 transition-colors"
              >
                @SurvivorShop_bot →
              </a>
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
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => void handleFilePick(e.target.files?.[0] || null)}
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
                disabled={submitting || processingFile || !previewDataUrl}
                onClick={handleSubmitReceipt}
                className="flex-1 h-12 rounded-xl bg-[#F5B731] hover:bg-[#E5A520] disabled:opacity-45 text-[#0B0F17] font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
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
