// Meta WhatsApp Cloud API istemcisi. ŞU AN KAPALI: .env'de WA_TOKEN ve WA_PHONE_ID boş.
// Açmak için README'deki "WhatsApp Cloud API'ye geçiş" adımlarına bakın.
import { messageVars } from '../domain/messages.js';

const GRAPH = 'https://graph.facebook.com/v21.0';
const WINDOW_MS = 24 * 60 * 60 * 1000;

// Meta'da onaylatılacak şablon adları (Business Manager'da aynı adla oluşturulmalı)
export const TEMPLATE_NAMES = {
  onay: 'randevu_onay',
  hatirlatma: 'randevu_hatirlatma',
  yaklasti: 'randevu_yaklasti',
};
const META_LANG = { tr: 'tr', ru: 'ru', tk: 'tk' };

export function isConfigured() {
  return Boolean(process.env.WA_TOKEN && process.env.WA_PHONE_ID);
}

/** Müşteri bize son 24 saat içinde yazdı mı? (Meta kuralı: pencere dışında mesaj atılmaz) */
export function windowOpen(db, phone, nowMs = Date.now()) {
  const row = db.prepare('SELECT last_msg_at FROM wa_inbound WHERE phone = ?').get(phone);
  return Boolean(row && nowMs - row.last_msg_at < WINDOW_MS);
}

export function recordInbound(db, phone, atMs = Date.now()) {
  db.prepare(`INSERT INTO wa_inbound (phone, last_msg_at) VALUES (?, ?)
    ON CONFLICT(phone) DO UPDATE SET last_msg_at = excluded.last_msg_at`).run(String(phone).replace(/\D/g, ''), atMs);
}

export async function sendTemplate({ to, kind, lang, appt, db }) {
  if (!isConfigured()) throw new Error('WhatsApp API yapılandırılmamış');
  const v = messageVars(db, appt);
  const body = {
    messaging_product: 'whatsapp',
    to,
    type: 'template',
    template: {
      name: TEMPLATE_NAMES[kind],
      language: { code: META_LANG[lang] ?? 'tr' },
      components: [{
        type: 'body',
        parameters: [v.kod, v.saat, v.tarih, v.adres].map((t) => ({ type: 'text', text: String(t || '-') })),
      }],
    },
  };
  const res = await fetch(`${GRAPH}/${process.env.WA_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.WA_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Cloud API ${res.status}`);
  return res.json();
}

/** Webhook gövdesinden gelen mesajların telefonlarını çıkarır */
export function extractInboundPhones(payload) {
  const phones = [];
  for (const entry of payload?.entry ?? []) {
    for (const ch of entry.changes ?? []) {
      for (const m of ch.value?.messages ?? []) if (m.from) phones.push(m.from);
    }
  }
  return phones;
}
