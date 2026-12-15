import { useState } from 'react';
import { AlertCircle, Check, CheckCircle2, Copy, Link2, Share2, Users } from 'lucide-react';
import type { ReferralEarning, ShopSettings, UserProfile } from '../types/shop';
import {
  copyToClipboard,
  formatStars,
  formatTimestamp,
  formatUah,
  openTelegramShareLink,
  triggerHaptic,
} from '../lib/utils';
import { bindReferralCodeOnce } from '../lib/shopService';

const REF_ART_IMG = '/src/assets/images/referral_network_art_1797281200483.jpg';

interface FriendsScreenProps {
  settings: ShopSettings;
  profile: UserProfile | null;
  earnings: ReferralEarning[];
  isSignedIn: boolean;
  pendingRefCode: string;
  onSignIn: () => void;
  onProfileReload: () => Promise<void>;
  onSpendBonus: () => void;
}

export function FriendsScreen({
  settings,
  profile,
  earnings,
  isSignedIn,
  pendingRefCode,
  onSignIn,
  onProfileReload,
  onSpendBonus,
}: FriendsScreenProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [copied, setCopied] = useState<'link' | 'code' | ''>('');
  const [codeInput, setCodeInput] = useState(pendingRefCode);
  const [binding, setBinding] = useState(false);
  const [bindError, setBindError] = useState('');
  const [bindSuccess, setBindSuccess] = useState('');

  const shareUrl = profile
    ? `https://t.me/SurvivorShop_bot?start=ref_${profile.referralCode}`
    : '';

  const handleCopy = async (kind: 'link' | 'code', value: string) => {
    const ok = await copyToClipboard(value);
    if (ok) {
      triggerHaptic('light');
      setCopied(kind);
      window.setTimeout(() => setCopied(''), 1800);
    }
  };

  const handleShare = async () => {
    if (!shareUrl) return;
    const shareText = `Покупай Telegram Stars на карты Украины в @SurvivorShop_bot — курс 1 ⭐ = ${settings.pricePerStarUah.toFixed(2).replace('.', ',')} грн ⭐`;
    if (openTelegramShareLink(shareUrl, shareText)) {
      triggerHaptic('light');
      return;
    }
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Survivor Shop — Telegram Stars',
          text: shareText,
          url: shareUrl,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    await handleCopy('link', shareUrl);
  };

  const handleBindReferrer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setBindError('');
    setBindSuccess('');
    setBinding(true);
    try {
      const res = await bindReferralCodeOnce(profile.uid, codeInput);
      triggerHaptic('success');
      setBindSuccess(`Пригласивший привязан (${res.referrerLabel}). Привязка действует пожизненно.`);
      await onProfileReload();
    } catch (err) {
      triggerHaptic('error');
      setBindError(err instanceof Error ? err.message : 'Не удалось привязать код.');
    } finally {
      setBinding(false);
    }
  };

  if (!isSignedIn || !profile) {
    return (
      <div className="bg-[#121824] border border-white/8 rounded-2xl p-8 max-w-lg mx-auto text-center space-y-4 my-8">
        <Users className="w-10 h-10 text-[#F5B731] mx-auto" />
        <div className="space-y-1">
          <h1 className="text-xl font-bold text-white">Реферальная программа {settings.referralPercent}%</h1>
          <p className="text-sm text-slate-400">
            Войдите, чтобы получить персональную ссылку и пожизненно зарабатывать {settings.referralPercent}% с покупок друзей.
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
      {/* Header split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-[#121824] border border-white/8 rounded-2xl p-6 sm:p-7 flex flex-col justify-between gap-6">
          <div className="space-y-2">
            <p className="text-xs text-slate-400">
              Реферальная система · {settings.referralPercent}% пожизненно · Самореферал запрещён
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-white">
              Приглашайте друзей и получайте бонусы на Stars
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              После каждого выполненного заказа приглашённого пользователя на ваш внутренний баланс начисляется {settings.referralPercent}%. Бонусами можно оплачивать новые покупки.
            </p>
          </div>

          <div className="space-y-3">
            <div className="p-3.5 rounded-xl bg-[#0B0F17] border border-white/8 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-slate-400">Ваша реферальная ссылка</p>
                <p className="text-xs sm:text-sm font-mono text-white truncate mt-0.5">{shareUrl}</p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('link', shareUrl)}
                className="h-10 px-3.5 rounded-lg bg-[#F5B731] hover:bg-[#E5A520] text-[#0B0F17] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                {copied === 'link' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied === 'link' ? 'Скопировано' : 'Ссылка'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => handleCopy('code', profile.referralCode)}
                className="h-10 px-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-mono text-white inline-flex items-center gap-2 transition-colors cursor-pointer"
              >
                <span>Код: {profile.referralCode}</span>
                {copied === 'code' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                )}
              </button>
              <button
                type="button"
                onClick={handleShare}
                className="h-10 px-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-white inline-flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5 text-[#F5B731]" />
                Поделиться
              </button>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 relative rounded-2xl overflow-hidden border border-white/8 bg-[#121824] min-h-[220px]">
          {!imgFailed ? (
            <img
              src={REF_ART_IMG}
              alt="Золотые переплетённые кольца реферальной программы"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full min-h-[220px] bg-[#182132] flex items-center justify-center">
              <Users className="w-12 h-12 text-[#F5B731]" />
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0F17]/90 via-[#0B0F17]/30 to-transparent" />
          <div className="absolute bottom-5 left-5 right-5 flex items-end justify-between gap-3">
            <div>
              <p className="text-xs text-slate-400">Доступно к списанию</p>
              <p className="text-2xl font-bold text-[#F5B731] font-mono tabular-nums">
                {formatUah(profile.bonusBalanceUah)}
              </p>
            </div>
            {profile.bonusBalanceUah > 0 && (
              <button
                type="button"
                onClick={onSpendBonus}
                className="h-10 px-4 rounded-xl bg-[#F5B731] hover:bg-[#E5A520] text-[#0B0F17] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                Потратить на Stars
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Metrics row */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-[#121824] border border-white/8 rounded-2xl p-5">
          <p className="text-xs text-slate-400">Внутренний бонусный баланс</p>
          <p className="text-2xl font-bold text-[#F5B731] font-mono tabular-nums mt-1">
            {formatUah(profile.bonusBalanceUah)}
          </p>
        </div>
        <div className="bg-[#121824] border border-white/8 rounded-2xl p-5">
          <p className="text-xs text-slate-400">Всего заработано за всё время</p>
          <p className="text-2xl font-bold text-white font-mono tabular-nums mt-1">
            {formatUah(profile.totalReferralEarnedUah)}
          </p>
        </div>
        <div className="bg-[#121824] border border-white/8 rounded-2xl p-5">
          <p className="text-xs text-slate-400">Подтверждённых начислений</p>
          <p className="text-2xl font-bold text-white font-mono tabular-nums mt-1">
            {earnings.length}
          </p>
        </div>
      </section>

      {/* One-time referrer binding */}
      <section className="bg-[#121824] border border-white/8 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-white">Код пригласившего</h2>
            <p className="text-xs text-slate-400">
              Привязывается один раз при первом запуске · Сменить или указать свой код нельзя
            </p>
          </div>
          <Link2 className="w-5 h-5 text-slate-400 shrink-0" />
        </div>

        {profile.referredByCode ? (
          <div className="flex items-center gap-2.5 text-sm text-emerald-400">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              Аккаунт привязан к реферальному коду{' '}
              <span className="font-mono font-semibold text-white">{profile.referredByCode}</span>.
            </span>
          </div>
        ) : (
          <form onSubmit={handleBindReferrer} className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(e.target.value.toUpperCase());
                  setBindError('');
                }}
                placeholder="Например: SV4K9P2A"
                maxLength={12}
                className="flex-1 h-11 px-4 rounded-xl bg-[#0B0F17] border border-white/10 focus:border-[#F5B731] focus:outline-none text-sm font-mono text-white placeholder:text-slate-600"
              />
              <button
                type="submit"
                disabled={binding || codeInput.trim().length < 6}
                className="h-11 px-5 rounded-xl bg-white/8 hover:bg-white/15 disabled:opacity-45 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {binding ? 'Проверяем...' : 'Привязать код'}
              </button>
            </div>
            {bindError && (
              <p className="text-xs text-rose-400 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                {bindError}
              </p>
            )}
            {bindSuccess && (
              <p className="text-xs text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                {bindSuccess}
              </p>
            )}
          </form>
        )}
      </section>

      {/* Earnings history */}
      <section className="space-y-3">
        <h2 className="text-lg font-bold text-white">История начислений ({settings.referralPercent}%)</h2>
        {earnings.length === 0 ? (
          <div className="bg-[#121824] border border-white/8 rounded-2xl p-6 text-sm text-slate-400">
            Начислений пока нет. Поделитесь ссылкой с друзьями — как только их заказ будет подтверждён админом, бонус появится здесь.
          </div>
        ) : (
          <div className="bg-[#121824] border border-white/8 rounded-2xl overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/8 text-xs text-slate-400">
                  <th className="py-3.5 px-4 font-medium">Дата</th>
                  <th className="py-3.5 px-4 font-medium">Заказ</th>
                  <th className="py-3.5 px-4 font-medium">Реферал</th>
                  <th className="py-3.5 px-4 font-medium text-right">Пакет</th>
                  <th className="py-3.5 px-4 font-medium text-right">Бонус</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6 text-sm">
                {earnings.map((row) => (
                  <tr key={row.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-4 text-xs text-slate-400 whitespace-nowrap">
                      {formatTimestamp(row.createdAt)}
                    </td>
                    <td className="py-3 px-4 font-mono text-white whitespace-nowrap">
                      {row.orderCode}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-300 whitespace-nowrap">
                      {row.referredUsername}
                    </td>
                    <td className="py-3 px-4 font-mono text-right text-slate-300 tabular-nums whitespace-nowrap">
                      {formatStars(row.starsAmount)}
                    </td>
                    <td className="py-3 px-4 font-mono text-right font-semibold text-emerald-400 tabular-nums whitespace-nowrap">
                      +{formatUah(row.bonusUah)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
