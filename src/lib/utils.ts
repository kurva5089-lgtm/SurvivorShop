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

function fallbackSha256Hex(bytes: Uint8Array): string {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H)
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

export async function sha256File(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
      const digest = await crypto.subtle.digest('SHA-256', buffer);
      const view = new Uint8Array(digest);
      return Array.from(view)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback to pure-JS SHA-256 when subtle crypto is unavailable in WebView
  }
  return fallbackSha256Hex(new Uint8Array(buffer));
}

export async function compressReceiptImage(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Не удалось прочитать файл чека.'));
    reader.readAsDataURL(file);
  });

  const isDirectSafeImage =
    dataUrl.length <= 800000 &&
    /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]+$/.test(dataUrl);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Файл не является корректным изображением.'));
      el.src = dataUrl;
    });

    const maxSide = 960;
    const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
    let width = Math.max(1, Math.round((img.width || 600) * scale));
    let height = Math.max(1, Math.round((img.height || 800) * scale));

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      if (isDirectSafeImage) return dataUrl.replace(/\s+/g, '');
      throw new Error('Не удалось обработать изображение.');
    }

    const render = (w: number, h: number, q: number): string => {
      canvas.width = w;
      canvas.height = h;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      return canvas.toDataURL('image/jpeg', q);
    };

    let quality = 0.78;
    let result = render(width, height, quality);
    while (result.length > 175000 && quality > 0.34) {
      quality -= 0.12;
      result = render(width, height, quality);
    }
    for (let step = 0; step < 4 && result.length > 175000; step++) {
      width = Math.max(240, Math.round(width * 0.78));
      height = Math.max(240, Math.round(height * 0.78));
      result = render(width, height, 0.5);
    }
    return result;
  } catch (err) {
    if (isDirectSafeImage) {
      return dataUrl.replace(/\s+/g, '');
    }
    throw err;
  }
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
