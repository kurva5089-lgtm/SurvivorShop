import { useMemo, useState } from 'react';
import { ArrowRight, Clock, Receipt, RefreshCw, ShoppingBag } from 'lucide-react';
import {
  formatOrderItemSummary,
  ORDER_STATUS_META,
  type OrderStatus,
  type StarOrder,
} from '../types/shop';
import { formatTimestamp, formatUah } from '../lib/utils';

interface OrdersScreenProps {
  orders: StarOrder[];
  loading: boolean;
  isSignedIn: boolean;
  onSignIn: () => void;
  onRefresh: () => void;
  onOpenOrder: (order: StarOrder) => void;
  onStartBuy: () => void;
}

type FilterKey = 'all' | 'active' | 'completed' | 'closed';

export function OrdersScreen({
  orders,
  loading,
  isSignedIn,
  onSignIn,
  onRefresh,
  onOpenOrder,
  onStartBuy,
}: OrdersScreenProps) {
  const [filter, setFilter] = useState<FilterKey>('all');

  const filtered = useMemo(() => {
    return orders.filter((o) => {
      if (filter === 'all') return true;
      if (filter === 'active') return o.status === 'awaiting_payment' || o.status === 'pending_review';
      if (filter === 'completed') return o.status === 'completed';
      return o.status === 'rejected' || o.status === 'expired' || o.status === 'cancelled';
    });
  }, [orders, filter]);

  const filterLabel = (status: OrderStatus) => ORDER_STATUS_META[status];

  if (!isSignedIn) {
    return (
      <div className="bg-[#121824] border border-white/8 rounded-2xl p-8 max-w-lg mx-auto text-center space-y-4 my-8">
        <ShoppingBag className="w-10 h-10 text-[#F5B731] mx-auto" />
        <div className="space-y-1">
          <h1 className="text-xl font-bold text-white">История ваших заказов</h1>
          <p className="text-sm text-slate-400">
            Войдите в аккаунт, чтобы отслеживать статус чеков, таймеры оплаты и выданные Telegram Stars.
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
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white">Мои заказы</h1>
          <p className="text-sm text-slate-400">
            Отслеживайте оплату, проверку квитанций и выдачу Stars в реальном времени
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            className="h-10 px-3.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Обновить
          </button>
          <button
            type="button"
            onClick={onStartBuy}
            className="h-10 px-4 rounded-xl bg-[#F5B731] hover:bg-[#E5A520] text-[#0B0F17] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            Новый заказ
          </button>
        </div>
      </div>

      {/* Segmented filter tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#121824] border border-white/8 rounded-xl">
        {(
          [
            { key: 'all', label: `Все (${orders.length})` },
            {
              key: 'active',
              label: `Активные (${orders.filter((o) => o.status === 'awaiting_payment' || o.status === 'pending_review').length})`,
            },
            {
              key: 'completed',
              label: `Выполнены (${orders.filter((o) => o.status === 'completed').length})`,
            },
            {
              key: 'closed',
              label: `Архив (${orders.filter((o) => o.status === 'rejected' || o.status === 'expired' || o.status === 'cancelled').length})`,
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilter(tab.key)}
            className={`h-9 px-3.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              filter === tab.key
                ? 'bg-[#182132] text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Orders List */}
      {loading && orders.length === 0 ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-24 rounded-2xl bg-[#121824] border border-white/6 animate-pulse"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-[#121824] border border-white/8 rounded-2xl p-8 text-center space-y-4">
          <Receipt className="w-9 h-9 text-slate-500 mx-auto" />
          <div className="space-y-1">
            <p className="text-base font-semibold text-white">Заказов пока нет</p>
            <p className="text-sm text-slate-400">
              Выберите пакет Telegram Stars — оформление и оплата занимают меньше минуты.
            </p>
          </div>
          <button
            type="button"
            onClick={onStartBuy}
            className="h-11 px-5 rounded-xl bg-[#F5B731] hover:bg-[#E5A520] text-[#0B0F17] text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            Купить Stars
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <div className="bg-[#121824] border border-white/8 rounded-2xl divide-y divide-white/6 overflow-hidden">
          {filtered.map((order) => {
            const meta = filterLabel(order.status);
            return (
              <button
                key={order.id}
                type="button"
                onClick={() => onOpenOrder(order)}
                className="w-full text-left p-5 hover:bg-white/[0.03] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  {(order.itemType === 'nft' && order.nftImageUrl) ||
                  (order.itemType === 'service' && order.serviceImageUrl) ? (
                    <img
                      src={order.itemType === 'nft' ? order.nftImageUrl : order.serviceImageUrl}
                      alt={order.nftTitle || order.serviceTitle || 'Товар'}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-xl object-cover border border-white/10 shrink-0"
                    />
                  ) : null}
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span className="font-mono text-white font-semibold">{order.orderCode}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-medium ${meta.tone}`}>{meta.label}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatTimestamp(order.createdAt)}</span>
                    </div>

                    <p className="text-base font-bold text-white font-mono tabular-nums truncate">
                      {formatOrderItemSummary(order)}{' '}
                      <span className="text-sm font-normal text-slate-400">
                        → {order.recipientUsername}{' '}
                        {order.itemType === 'service'
                          ? ''
                          : order.recipientMode === 'gift'
                            ? '(подарок)'
                            : '(себе)'}
                      </span>
                    </p>

                    {order.serviceTargetUrl && (
                      <p className="text-xs text-[#F5B731] truncate max-w-xl">
                        Цель: {order.serviceTargetUrl}
                      </p>
                    )}

                    {order.adminNote && (
                      <p className="text-xs text-slate-400 truncate max-w-xl">
                        Ответ админа: {order.adminNote}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1 shrink-0">
                  <p className="text-base font-bold text-[#F5B731] font-mono tabular-nums">
                    {formatUah(order.payableUah)}
                  </p>
                  <p className="text-xs text-slate-400 inline-flex items-center gap-1">
                    {order.status === 'awaiting_payment' ? (
                      <>
                        <Clock className="w-3.5 h-3.5 text-amber-300" />
                        Оплатить и загрузить чек →
                      </>
                    ) : (
                      <span>{order.cardBank} →</span>
                    )}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
