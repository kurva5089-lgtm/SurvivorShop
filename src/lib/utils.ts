import type { ShopTimestamp, VolumeDiscountTier } from '../types/shop';

export function formatUah(amount: number): string {
  return `${amount.toLocaleString('ru-RU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} грн`;
}

export function formatStars(count: number): string {
  return `${count.toLocaleString('ru-RU')} ⭐`;
}

export function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

export function maskCardNumber(cardNumber: string): string {
  const digits = cardNumber.replace(/\D/g, '');
  if (digits.length < 8) return cardNumber;
  return `${digits.slice(0, 4)} •••• •••• ${digits.slice(-4)}`;
}

export function formatCardSpacing(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 16);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ').trim();
}

export function normalizeUsername(raw: string): string {
  const trimmed = raw.trim().replace(/^@+/, '');
  if (!trimmed) return '';
  return `@${trimmed}`;
}

export function generateOrderCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < bytes.length; i++) {
    suffix += chars[bytes[i] % chars.length];
  }
  return `SRV-${suffix}`;
}

export function generateReferralCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'SV';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < bytes.length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

export function generateUniqueKopecks(): number {
  const bytes = new Uint8Array(1);
  crypto.getRandomValues(bytes);
  // 0.01 .. 0.49 UAH for precise Ukrainian bank statement matching
  const kopecks = (bytes[0] % 49) + 1;
  return round2(kopecks / 100);
}

export function computeVolumeDiscount(
  starsAmount: number,
  tiers: VolumeDiscountTier[],
): number {
  let best = 0;
  for (const tier of tiers) {
    if (starsAmount >= tier.minStars && tier.discountPercent > best) {
      best = tier.discountPercent;
    }
  }
  return Math.min(30, Math.max(0, best));
}

export function formatTimestamp(ts?: ShopTimestamp | null): string {
  if (!ts) return 'Только что';
  const date = typeof ts === 'number' ? new Date(ts) : ts.toDate();
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function timestampToMs(ts?: ShopTimestamp | null): number {
  if (!ts) return Date.now();
  return typeof ts === 'number' ? ts : ts.toMillis();
}

export function formatCountdown(remainingMs: number): string {
  if (remainingMs <= 0) return '00:00';
  const totalSec = Math.floor(remainingMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export async function sha256File(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const view = new Uint8Array(digest);
  return Array.from(view)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function compressReceiptImage(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Не удалось прочитать файл чека.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Файл не является корректным изображением.'));
    el.src = dataUrl;
  });

  const maxSide = 720;
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Не удалось обработать изображение.');
  ctx.drawImage(img, 0, 0, width, height);

  let quality = 0.72;
  let result = canvas.toDataURL('image/jpeg', quality);
  while (result.length > 150000 && quality > 0.25) {
    quality -= 0.12;
    result = canvas.toDataURL('image/jpeg', quality);
  }
  if (result.length > 158000) {
    canvas.width = Math.round(width * 0.7);
    canvas.height = Math.round(height * 0.7);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    result = canvas.toDataURL('image/jpeg', 0.45);
  }
  return result;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export interface TelegramWebAppUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
}

interface TelegramWindow {
  Telegram?: {
    WebApp?: {
      ready?: () => void;
      expand?: () => void;
      openTelegramLink?: (url: string) => void;
      initData?: string;
      initDataUnsafe?: {
        user?: TelegramWebAppUser;
        start_param?: string;
      };
      HapticFeedback?: {
        impactOccurred?: (style: 'light' | 'medium' | 'heavy') => void;
        notificationOccurred?: (type: 'success' | 'warning' | 'error') => void;
      };
    };
  };
}

export function initTelegramWebApp(): {
  user: TelegramWebAppUser | null;
  startParam: string | null;
  initData: string;
} {
  const tg = (window as unknown as TelegramWindow).Telegram?.WebApp;
  if (!tg) return { user: null, startParam: null, initData: '' };
  try {
    tg.ready?.();
    tg.expand?.();
  } catch {
    // Ignore when outside Telegram container
  }
  return {
    user: tg.initDataUnsafe?.user ?? null,
    startParam: tg.initDataUnsafe?.start_param ?? null,
    initData: typeof tg.initData === 'string' ? tg.initData : '',
  };
}

export function openTelegramShareLink(shareUrl: string, text: string): boolean {
  const tg = (window as unknown as TelegramWindow).Telegram?.WebApp;
  const tgShare = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(text)}`;
  if (tg?.openTelegramLink) {
    try {
      tg.openTelegramLink(tgShare);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function triggerHaptic(type: 'light' | 'success' | 'error' = 'light'): void {
  const haptic = (window as unknown as TelegramWindow).Telegram?.WebApp?.HapticFeedback;
  if (!haptic) return;
  try {
    if (type === 'light') haptic.impactOccurred?.('light');
    else haptic.notificationOccurred?.(type);
  } catch {
    // Ignore outside Telegram
  }
}
