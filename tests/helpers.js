import { openDb } from '../src/db/index.js';
import { setClock } from '../src/domain/clock.js';
import { setSetting } from '../src/domain/settings.js';

// 2026-12-01 Salı. İstanbul = UTC+3
export const DAY = '2026-12-01';
export const NEXT = '2026-12-02';

export function at(hhmm, date = DAY) {
  setClock(`${date}T${hhmm}:00+03:00`);
}

export function freshDb(settings = {}) {
  const db = openDb(':memory:');
  for (const [k, v] of Object.entries(settings)) setSetting(db, k, v);
  return db;
}

let phoneSeq = 0;
export function book(db, { start, date = DAY, phone, name = 'Test Kişi', lang = 'tr', serviceId = 1 }, mod) {
  return mod.createOnline(db, {
    serviceId, date, start, name, phone: phone ?? `90555${String(++phoneSeq).padStart(7, '0')}`, lang, kvkk: true,
  });
}
