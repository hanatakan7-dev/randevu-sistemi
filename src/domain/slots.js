import { now as clockNow, addDays, weekday } from './clock.js';
import { getSettings } from './settings.js';
import { SLOT_MINUTES } from '../db/seed.js';
import { ACTIVE } from '../db/migrate.js';

// Bir randevunun yer tuttuğu durumlar. "gelmedi" ve "iptal" yeri boşaltır.
export const BLOCKING = ACTIVE;
export { SLOT_MINUTES };

export function bookableDates(db, n = clockNow()) {
  const s = getSettings(db);
  return s.allow_tomorrow ? [n.date, addDays(n.date, 1)] : [n.date];
}

export function dayWindow(db, date) {
  const h = db.prepare('SELECT * FROM working_hours WHERE weekday = ?').get(weekday(date));
  if (!h || !h.is_open) return null;
  const allDay = db.prepare('SELECT 1 FROM closures WHERE date = ? AND start_min IS NULL').get(date);
  if (allDay) return null;
  const closures = db.prepare('SELECT start_min, end_min FROM closures WHERE date = ? AND start_min IS NOT NULL').all(date);
  const blocks = closures.map((c) => [c.start_min, c.end_min]);
  if (h.lunch_start != null && h.lunch_end != null && h.lunch_end > h.lunch_start) blocks.push([h.lunch_start, h.lunch_end]);
  return { open: h.open_min, close: h.close_min, blocks };
}

/** O saatte (30 dk) yer tutan randevu sayısı. Sürüm 1'den kalan farklı süreli kayıtlar çakışmaya göre sayılır. */
export function takenCount(db, date, start, excludeId = null) {
  const ph = BLOCKING.map(() => '?').join(',');
  return db.prepare(`SELECT COUNT(*) AS n FROM appointments WHERE date = ? AND source = 'online'
    AND status IN (${ph}) AND start_min < ? AND end_min > ? AND id != ?`)
    .get(date, ...BLOCKING, start + SLOT_MINUTES, start, excludeId ?? -1).n;
}

/** Boş yer numarası (1..N) ya da null */
export function freeSeat(db, date, start, capacity, excludeId = null) {
  const ph = BLOCKING.map(() => '?').join(',');
  const used = new Set(db.prepare(`SELECT seat FROM appointments WHERE date = ? AND start_min = ? AND seat IS NOT NULL
    AND status IN (${ph}) AND id != ?`).all(date, start, ...BLOCKING, excludeId ?? -1).map((r) => r.seat));
  for (let s = 1; s <= capacity; s++) if (!used.has(s)) return s;
  return null;
}

/**
 * Bir günün saatleri: açılıştan kapanıştan 30 dk öncesine kadar her 30 dakikada bir.
 * Öğle arası ve kapalı saatler listede yer almaz. state: 'open' | 'full' | 'past'
 * Müşteriye yalnız boş/dolu bilgisi verilir; kalan yer sayısı dışarı verilmez.
 */
export function listSlots(db, { date, excludeId = null, at = clockNow() }) {
  const s = getSettings(db);
  const win = dayWindow(db, date);
  if (!win) return [];
  const out = [];
  for (let t = win.open; t + SLOT_MINUTES <= win.close; t += SLOT_MINUTES) {
    const end = t + SLOT_MINUTES;
    if (win.blocks.some(([a, b]) => t < b && end > a)) continue;
    let state = 'open';
    if (date < at.date || (date === at.date && t < at.minutes + s.min_lead_minutes)) state = 'past';
    else if (takenCount(db, date, t, excludeId) >= s.per_slot_capacity) state = 'full';
    out.push({ start: t, end, state });
  }
  return out;
}

export function isSlotBookable(db, { date, start, excludeId = null, at = clockNow() }) {
  if (!bookableDates(db, at).includes(date)) return { ok: false, reason: 'date' };
  const slot = listSlots(db, { date, excludeId, at }).find((x) => x.start === start);
  if (!slot) return { ok: false, reason: 'closed' };
  if (slot.state !== 'open') return { ok: false, reason: slot.state };
  return { ok: true };
}
