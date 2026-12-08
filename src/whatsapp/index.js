// WhatsApp katmanı. Şimdilik "manuel" mod (wa.me bağlantısı, personel gönder'e basar).
// "api" modu Meta WhatsApp Cloud API içindir; anahtarlar .env'de boşken kapalı kalır.
import { getSettings } from '../domain/settings.js';
import { staffMessageLink } from '../domain/messages.js';
import * as cloud from './cloudApi.js';

export function apiConfigured() {
  return cloud.isConfigured();
}

export function effectiveMode(db) {
  const s = getSettings(db);
  return s.wa_mode === 'api' && cloud.isConfigured() ? 'api' : 'manual';
}

/**
 * Bir mesajı gönderir.
 * manual → { mode: 'manual', url, text } döner; panel bağlantıyı yeni sekmede açar.
 * api    → Cloud API ile gönderir; 24 saat penceresi kapalıysa manuel bağlantıya düşer.
 */
export async function send(db, appt, kind) {
  const link = staffMessageLink(db, appt, kind);
  if (!link) return { mode: 'none', error: 'no_phone' };
  if (effectiveMode(db) === 'manual') return { mode: 'manual', ...link };

  if (!cloud.windowOpen(db, appt.phone)) {
    return { mode: 'manual', ...link, note: 'window_closed' };
  }
  try {
    await cloud.sendTemplate({ to: appt.phone, kind, lang: appt.lang, appt, db });
    return { mode: 'api', sent: true };
  } catch (e) {
    return { mode: 'manual', ...link, note: 'api_failed', error: String(e.message || e) };
  }
}
