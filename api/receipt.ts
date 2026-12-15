// Vercel Serverless Function fallback for forwarding payment receipts to Admin Telegram
// when the frontend is hosted statically on Vercel without the full Express server.ts running.

interface ServerlessReq {
  method?: string;
  body?: unknown;
}

interface ServerlessRes {
  status: (code: number) => ServerlessRes;
  setHeader: (name: string, value: string) => void;
  json: (data: unknown) => void;
  end: () => void;
}

interface ReceiptPayload {
  orderCode?: string;
  itemSummary?: string;
  recipientUsername?: string;
  recipientMode?: string;
  serviceTargetUrl?: string;
  payableUah?: number;
  bonusUsedUah?: number;
  cardBank?: string;
  buyerLabel?: string;
  buyerTelegramChatId?: string;
  receiptHash?: string;
  receiptNote?: string;
  previewDataUrl?: string;
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export default async function handler(req: ServerlessReq, res: ServerlessRes): Promise<void> {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const adminChatId = (process.env.TELEGRAM_ADMIN_CHAT_ID || '8436287757').trim();

  let body: ReceiptPayload = {};
  if (typeof req.body === 'string') {
    try {
      body = JSON.parse(req.body) as ReceiptPayload;
    } catch {
      res.status(400).json({ error: 'Некорректный JSON.' });
      return;
    }
  } else if (req.body && typeof req.body === 'object') {
    body = req.body as ReceiptPayload;
  }

  const orderCode = String(body.orderCode || '').trim().slice(0, 32);
  if (!orderCode) {
    res.status(400).json({ error: 'Отсутствует код заказа.' });
    return;
  }

  if (!token) {
    res.status(200).json({
      ok: true,
      forwardedToAdmin: false,
      adminForwardError: 'TELEGRAM_BOT_TOKEN не задан в настройках хостинга.',
    });
    return;
  }

  const payableUah = Number(body.payableUah) || 0;
  const bonusUsedUah = Number(body.bonusUsedUah) || 0;
  const modeLabel = body.recipientMode === 'gift' ? 'В подарок 🎁' : 'Себе';

  const caption =
    `🧾 <b>Новая квитанция (МИНИ-АПП) на проверку</b>\n\n` +
    `• <b>Код заказа:</b> <code>${escapeHtml(orderCode)}</code>\n` +
    `• <b>Заказ:</b> ${escapeHtml(body.itemSummary || 'Покупка')} (${modeLabel})\n` +
    `• <b>Получатель:</b> ${escapeHtml(body.recipientUsername || '—')}\n` +
    (body.serviceTargetUrl ? `• <b>Цель/ссылка:</b> ${escapeHtml(body.serviceTargetUrl)}\n` : '') +
    `• <b>Точная сумма:</b> <b>${payableUah.toFixed(2)} грн</b>` +
    (bonusUsedUah > 0 ? ` (+ ${bonusUsedUah.toFixed(2)} грн бонусами)` : '') +
    `\n• <b>Банк:</b> ${escapeHtml(body.cardBank || 'Карта')}\n` +
    `• <b>Покупатель:</b> ${escapeHtml(body.buyerLabel || 'Telegram User')}\n` +
    (body.receiptHash ? `• <b>SHA-256:</b> <code>${escapeHtml(body.receiptHash.slice(0, 16))}…</code>\n` : '') +
    (body.receiptNote ? `• <b>Комментарий:</b> ${escapeHtml(body.receiptNote)}\n` : '') +
    `\n⏳ Статус: <b>В ожидании на проверку</b>. Сверьте поступление в банковском приложении.`;

  let forwardedToAdmin = false;
  let adminForwardError = '';

  const cleanedDataUrl = String(body.previewDataUrl || '').replace(/\s+/g, '');
  const match = cleanedDataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);

  if (match) {
    try {
      const ext = match[1] === 'jpeg' || match[1] === 'jpg' ? 'jpg' : match[1];
      const mimeType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
      const binStr = atob(match[2]);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) {
        bytes[i] = binStr.charCodeAt(i);
      }
      const form = new FormData();
      form.append('chat_id', adminChatId);
      form.append('caption', caption.slice(0, 1020));
      form.append('parse_mode', 'HTML');
      form.append('photo', new Blob([bytes], { type: mimeType }), `receipt-${orderCode}.${ext}`);

      const tgRes = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
        method: 'POST',
        body: form,
      });
      const tgJson = (await tgRes.json()) as { ok?: boolean; description?: string };
      forwardedToAdmin = Boolean(tgJson.ok);
      if (!forwardedToAdmin) {
        adminForwardError = tgJson.description || 'sendPhoto failed';
      }
    } catch (err) {
      adminForwardError = err instanceof Error ? err.message : 'Photo forward failed';
    }
  }

  if (!forwardedToAdmin) {
    try {
      const tgRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: adminChatId,
          text: caption,
          parse_mode: 'HTML',
        }),
      });
      const tgJson = (await tgRes.json()) as { ok?: boolean; description?: string };
      forwardedToAdmin = Boolean(tgJson.ok);
      if (!forwardedToAdmin) {
        adminForwardError = tgJson.description || adminForwardError || 'sendMessage failed';
      }
    } catch (err) {
      adminForwardError = err instanceof Error ? err.message : adminForwardError;
    }
  }

  const buyerChat = String(body.buyerTelegramChatId || '').trim();
  if (/^[0-9]{5,20}$/.test(buyerChat)) {
    try {
      await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: buyerChat,
          parse_mode: 'HTML',
          text:
            `⏳ <b>Чек по заказу ${escapeHtml(orderCode)} — в ожидании на проверку</b>\n\n` +
            `Администратор проверит перевод <b>${payableUah.toFixed(2)} грн</b> и оформит ваш заказ.`,
        }),
      });
    } catch {
      // Non-blocking
    }
  }

  res.status(200).json({ ok: true, forwardedToAdmin, adminForwardError });
}
