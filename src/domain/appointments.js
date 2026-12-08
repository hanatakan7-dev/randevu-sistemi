import { tx } from '../db/index.js';
import { now as clockNow } from './clock.js';
import { getSettings } from './settings.js';
import { isSlotBookable, bookableDates, freeSeat, SLOT_MINUTES, BLOCKING } from './slots.js';
import { newToken, hashToken, isTokenShape } from './tokens.js';

export class DomainError extends Error {
  constructor(code, status = 400, extra = {}) {
    super(code);
    this.code = code;
    this.status = status;
    Object.assign(this, extra);
  }
}

export const LANGS = ['tr', 'ru', 'tk'];
export const STATUSES = ['bekliyor', 'geldi', 'tamamlandi', 'gelmedi', 'iptal'];

function nextCode(db, date, prefix) {
  const row = db.prepare('SELECT last FROM daily_counters WHERE date = ? AND prefix = ?').get(date, prefix);
  const n = (row?.last ?? 0) + 1;
  db.prepare(`INSERT INTO daily_counters (date, prefix, last) VALUES (?, ?, ?)
    ON CONFLICT(date, prefix) DO UPDATE SET last = excluded.last`).run(date, prefix, n);
  return `${prefix}-${n}`;
}

export function getService(db, id, { activeOnly = true } = {}) {
  const s = db.prepare('SELECT * FROM services WHERE id = ?').get(Number(id));
  if (!s || (activeOnly && !s.active)) throw new DomainError('service_not_found', 404);
  return s;
}

export function getById(db, id) {
  const a = db.prepare('SELECT * FROM appointments WHERE id = ?').get(Number(id));
  if (!a) throw new DomainError('not_found', 404);
  return a;
}

function touch(db, id, fields) {
  const keys = Object.keys(fields);
  const sets = keys.map((k) => `${k} = ?`).join(', ');
  db.prepare(`UPDATE appointments SET ${sets}, updated_at = ? WHERE id = ?`)
    .run(...keys.map((k) => fields[k]), clockNow().iso, id);
}

/** Veritabanının "aynı saatte aynı yer" benzersizlik kuralı ihlal edildiyse saat doludur */
function isSeatConflict(e) {
  return /UNIQUE constraint failed: appointments\.date, appointments\.start_min, appointments\.seat/.test(String(e?.message));
}

/** Yer ayırır: uygulama kontrolü + veritabanı benzersiz indeksi (ikisi birlikte; biri atlansa da öteki tutar) */
function claimSeat(db, { date, start, excludeId = null, at }) {
  const chk = isSlotBookable(db, { date, start, excludeId, at });
  if (!chk.ok) throw new DomainError(`slot_${chk.reason}`, 409);
  const seat = freeSeat(db, date, start, getSettings(db).per_slot_capacity, excludeId);
  if (seat == null) throw new DomainError('slot_full', 409);
  return seat;
}

function withSeatGuard(fn) {
  try {
    return fn();
  } catch (e) {
    if (isSeatConflict(e)) throw new DomainError('slot_full', 409);
    throw e;
  }
}

/** Online randevu. Döndürür: { appt, manageToken } */
export function createOnline(db, { serviceId, date, start, name, phone, lang, kvkk }, at = clockNow()) {
  const s = getSettings(db);
  if (!kvkk) throw new DomainError('kvkk_required');
  const cleanName = String(name ?? '').replace(/\s+/g, ' ').trim();
  if (cleanName.length < 3 || cleanName.length > 80 || !/\s/.test(cleanName)) throw new DomainError('name_invalid');
  if (!phone) throw new DomainError('phone_invalid');
  if (!LANGS.includes(lang)) lang = 'tr';
  const svc = getService(db, serviceId);
  start = Number(start);

  return withSeatGuard(() => tx(db, () => {
    const used = db.prepare(`SELECT COUNT(*) AS n FROM appointments
      WHERE phone = ? AND date = ? AND source = 'online' AND status != 'iptal'`).get(phone, date).n;
    if (used >= s.max_per_phone_per_day) throw new DomainError('phone_limit', 429);

    const seat = claimSeat(db, { date, start, at });
    const manageToken = newToken();
    const code = nextCode(db, date, 'A');
    const r = db.prepare(`INSERT INTO appointments
      (date, code, source, service_id, duration, start_min, end_min, seat, name, phone, lang, status,
       manage_token_hash, kvkk_at, created_at, updated_at)
      VALUES (?, ?, 'online', ?, ?, ?, ?, ?, ?, ?, ?, 'bekliyor', ?, ?, ?, ?)`)
      .run(date, code, svc.id, SLOT_MINUTES, start, start + SLOT_MINUTES, seat, cleanName, phone, lang,
        hashToken(manageToken), at.iso, at.iso, at.iso);
    return { appt: getById(db, r.lastInsertRowid), manageToken };
  }));
}

/** "Randevum" bağlantısı. Randevu her zaman görüntülenir; yalnız saati gelmemiş, bekleyen randevu değiştirilebilir. */
export function findByManageToken(db, token, at = clockNow()) {
  if (!isTokenShape(token)) throw new DomainError('link_invalid', 404);
  const a = db.prepare('SELECT * FROM appointments WHERE manage_token_hash = ?').get(hashToken(token));
  if (!a) throw new DomainError('link_invalid', 404);
  const editable = a.status === 'bekliyor' && (a.date > at.date || (a.date === at.date && a.start_min > at.minutes));
  return { appt: a, editable };
}

/** Müşteriye gösterilen durum: onaylandı / tamamlandı / gelinmedi / iptal */
export function customerStatus(a) {
  if (a.status === 'iptal') return 'iptal';
  if (a.status === 'tamamlandi') return 'tamamlandi';
  if (a.status === 'gelmedi') return 'gelmedi';
  return 'onaylandi';
}

export function cancelByCustomer(db, token, at = clockNow()) {
  const { appt, editable } = findByManageToken(db, token, at);
  if (!editable) throw new DomainError('not_editable', 409);
  touch(db, appt.id, { status: 'iptal', cancel_reason: 'musteri', seat: null });
  return getById(db, appt.id);
}

export function reschedule(db, token, { date, start }, at = clockNow()) {
  const { appt, editable } = findByManageToken(db, token, at);
  if (!editable) throw new DomainError('not_editable', 409);
  start = Number(start);
  return withSeatGuard(() => tx(db, () => {
    if (date !== appt.date) {
      const s = getSettings(db);
      const used = db.prepare(`SELECT COUNT(*) AS n FROM appointments
        WHERE phone = ? AND date = ? AND source = 'online' AND status != 'iptal' AND id != ?`).get(appt.phone, date, appt.id).n;
      if (used >= s.max_per_phone_per_day) throw new DomainError('phone_limit', 429);
    }
    const seat = claimSeat(db, { date, start, excludeId: appt.id, at });
    const f = { date, start_min: start, end_min: start + SLOT_MINUTES, duration: SLOT_MINUTES, seat };
    // Gün değişince kod o günün sayacından yeniden verilir
    if (date !== appt.date) f.code = nextCode(db, date, 'A');
    touch(db, appt.id, f);
    return getById(db, appt.id);
  }));
}

// Personel işlemleri -------------------------------------------------------

// Hedef durum → hangi durumlardan geçilebilir
const TRANSITIONS = {
  geldi: ['bekliyor', 'gelmedi', 'tamamlandi', 'iptal'],
  bekliyor: ['geldi', 'gelmedi', 'iptal'],
  tamamlandi: ['geldi'],
  gelmedi: ['bekliyor', 'geldi'],
  iptal: ['bekliyor', 'geldi'],
};

export function setStatus(db, id, status, at = clockNow()) {
  return withSeatGuard(() => tx(db, () => {
    const a = getById(db, id);
    const allowedFrom = TRANSITIONS[status];
    if (!allowedFrom) throw new DomainError('bad_status');
    if (!allowedFrom.includes(a.status)) throw new DomainError('bad_transition', 409);
    const wasActive = BLOCKING.includes(a.status);
    const willBeActive = BLOCKING.includes(status);
    const f = { status };
    if (wasActive && !willBeActive) f.seat = null; // yer boşalır
    if (!wasActive && willBeActive && a.source === 'online') {
      // Geri almada (gelmedi/iptal → bekliyor/geldi) saatte hâlâ yer var mı?
      const seat = freeSeat(db, a.date, a.start_min, getSettings(db).per_slot_capacity, a.id);
      if (seat == null) throw new DomainError('slot_full', 409);
      f.seat = seat;
    }
    if (status === 'geldi') f.arrived_min = a.arrived_min ?? at.minutes;
    if (status === 'bekliyor') f.arrived_min = null;
    if (status === 'tamamlandi') f.finished_at = at.iso;
    if (status === 'iptal') f.cancel_reason = 'personel';
    touch(db, a.id, f);
    return getById(db, a.id);
  }));
}

export function confirmWhatsApp(db, id, value = true) {
  const a = getById(db, id);
  touch(db, a.id, { wa_confirmed: value ? 1 : 0 });
  return getById(db, a.id);
}

export function listForDate(db, date) {
  return db.prepare(`SELECT a.*, s.name_tr AS service_name FROM appointments a
    JOIN services s ON s.id = a.service_id WHERE a.date = ? ORDER BY a.start_min, a.id`).all(date);
}

/** Saatinden X dk önce hâlâ WhatsApp'tan onaylanmamış online randevuları iptal eder */
export function autoCancelUnconfirmed(db, at = clockNow()) {
  const s = getSettings(db);
  if (!s.auto_cancel_enabled) return [];
  const graceMs = (s.auto_cancel_grace_minutes ?? 15) * 60_000;
  const rows = db.prepare(`SELECT * FROM appointments WHERE date = ? AND source = 'online'
    AND status = 'bekliyor' AND wa_confirmed = 0 AND start_min - ? <= ?`).all(at.date, at.minutes, s.auto_cancel_minutes);
  const cancelled = [];
  for (const a of rows) {
    // Müşteriye onaylaması için en az "grace" dakika tanı
    if (at.ms - Date.parse(a.created_at) < graceMs) continue;
    touch(db, a.id, { status: 'iptal', cancel_reason: 'onaysiz', seat: null });
    cancelled.push(a);
  }
  return cancelled;
}

export function isOverdue(appt, settings, at = clockNow()) {
  return appt.status === 'bekliyor' && appt.date === at.date
    && at.minutes >= appt.start_min + settings.no_show_minutes;
}

export { bookableDates };
