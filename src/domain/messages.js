import { hhmm } from './clock.js';
import { getSettings } from './settings.js';

export const TEMPLATE_KINDS = ['onay', 'hatirlatma', 'yaklasti'];

// Müşterinin ofise yazacağı hazır mesaj (onay ekranındaki "WhatsApp'tan onayla")
const CUSTOMER_CONFIRM = {
  tr: 'Randevu kodum: {kod}',
  ru: 'Мой код записи: {kod}',
  tk: 'Nobat kodum: {kod}',
};

export function fill(body, vars) {
  return body.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

export function waLink(phoneDigits, text) {
  return `https://wa.me/${String(phoneDigits).replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
}

export function customerConfirmLink(db, appt) {
  const s = getSettings(db);
  const tpl = CUSTOMER_CONFIRM[appt.lang] ?? CUSTOMER_CONFIRM.tr;
  return waLink(s.office_whatsapp, fill(tpl, { kod: appt.code }));
}

export function templateFor(db, kind, lang) {
  const row = db.prepare('SELECT body FROM message_templates WHERE kind = ? AND lang = ?').get(kind, lang)
    ?? db.prepare("SELECT body FROM message_templates WHERE kind = ? AND lang = 'tr'").get(kind);
  return row?.body ?? '';
}

export function messageVars(db, appt) {
  const s = getSettings(db);
  const svc = db.prepare('SELECT name_tr, name_ru, name_tk FROM services WHERE id = ?').get(appt.service_id);
  return {
    kod: appt.code,
    saat: hhmm(appt.start_min),
    hizmet: svc?.[`name_${appt.lang}`] ?? svc?.name_tr ?? '',
    tarih: appt.date.split('-').reverse().join('.'),
    adres: s.office_address,
    ofis: s.office_name,
  };
}

/** Personelin müşteriye göndereceği mesaj için wa.me bağlantısı */
export function staffMessageLink(db, appt, kind) {
  if (!TEMPLATE_KINDS.includes(kind)) return null;
  if (!appt.phone) return null;
  const text = fill(templateFor(db, kind, appt.lang), messageVars(db, appt));
  return { text, url: waLink(appt.phone, text) };
}
