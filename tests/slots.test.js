import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../src/domain/appointments.js';
import { listSlots, isSlotBookable } from '../src/domain/slots.js';
import { freshDb, at, book, DAY, NEXT } from './helpers.js';

let db;
beforeEach(() => { db = freshDb(); at('08:00'); });

const m = (h, mm = 0) => h * 60 + mm;
const starts = (slots) => slots.map((s) => s.start);

test('varsayılan: 09:00–19:00, her 30 dakikada bir, son randevu 18:30', () => {
  const slots = listSlots(db, { date: DAY });
  assert.equal(slots.length, 20);
  assert.equal(slots[0].start, m(9));
  assert.equal(slots[1].start, m(9, 30));
  assert.equal(slots.at(-1).start, m(18, 30), 'son randevu 18:30');
  assert.ok(!starts(slots).includes(m(19)), '19:00 yok');
  assert.ok(slots.every((s) => s.start % 30 === 0 && s.end - s.start === 30), 'hepsi 30 dk ve yarım saat başlarında');
});

test('öğle arası varsayılan kapalı; ayarlanırsa o saatler listeden çıkar', () => {
  assert.ok(starts(listSlots(db, { date: DAY })).includes(m(13)));
  db.prepare('UPDATE working_hours SET lunch_start = ?, lunch_end = ? WHERE weekday = 2').run(m(13), m(14));
  const s = starts(listSlots(db, { date: DAY }));
  assert.ok(!s.includes(m(13)) && !s.includes(m(13, 30)));
  assert.ok(s.includes(m(12, 30)) && s.includes(m(14)));
});

test('çalışma saatleri değiştirilebilir (ör. 10:00–17:00 → son 16:30)', () => {
  db.prepare('UPDATE working_hours SET open_min = ?, close_min = ? WHERE weekday = 2').run(m(10), m(17));
  const s = listSlots(db, { date: DAY });
  assert.equal(s[0].start, m(10));
  assert.equal(s.at(-1).start, m(16, 30));
});

test('Pazar kapalı; tatil ve kapalı saat', () => {
  assert.deepEqual(listSlots(db, { date: '2026-12-06' }), []);
  db.prepare('INSERT INTO closures (date, start_min, end_min, note) VALUES (?, ?, ?, ?)').run(DAY, m(15), m(16), 'toplantı');
  const s = starts(listSlots(db, { date: DAY }));
  assert.ok(!s.includes(m(15)) && !s.includes(m(15, 30)) && s.includes(m(16)));
  db.prepare('INSERT INTO closures (date, start_min, end_min, note) VALUES (?, NULL, NULL, ?)').run(NEXT, 'bayram');
  assert.deepEqual(listSlots(db, { date: NEXT }), []);
});

test('geçmiş saatler kapalı (en az 10 dk önceden)', () => {
  at('10:05');
  const s = listSlots(db, { date: DAY });
  assert.equal(s.find((x) => x.start === m(10)).state, 'past');
  assert.equal(s.find((x) => x.start === m(10, 30)).state, 'open');
  at('10:25');
  assert.equal(listSlots(db, { date: DAY }).find((x) => x.start === m(10, 30)).state, 'past', '10:25 + 10 dk > 10:30');
});

test('varsayılan kapasite 2: ilk randevudan sonra hâlâ boş, ikinciden sonra dolu, üçüncü alınamaz', () => {
  const state = () => listSlots(db, { date: DAY }).find((x) => x.start === m(10)).state;
  assert.equal(state(), 'open');
  book(db, { start: m(10) }, A);
  assert.equal(state(), 'open', '1 randevu varken seçilebilir');
  book(db, { start: m(10) }, A);
  assert.equal(state(), 'full', '2 randevu dolunca dolu');
  assert.throws(() => book(db, { start: m(10) }, A), { code: 'slot_full' }, '3. kişi alamaz');
  assert.equal(listSlots(db, { date: DAY }).find((x) => x.start === m(10, 30)).state, 'open', 'yan saat etkilenmez');
});

test('kapasite ayarı: 1 yapılırsa tek randevu, 3 yapılırsa üç randevu', () => {
  const db1 = freshDb({ per_slot_capacity: 1 });
  book(db1, { start: m(11) }, A);
  assert.throws(() => book(db1, { start: m(11) }, A), { code: 'slot_full' });
  const db3 = freshDb({ per_slot_capacity: 3 });
  for (let i = 0; i < 3; i++) book(db3, { start: m(11) }, A);
  assert.throws(() => book(db3, { start: m(11) }, A), { code: 'slot_full' });
});

test('müşteri saat listesi kalan yer sayısı vermez, yalnız durum', () => {
  book(db, { start: m(10) }, A);
  const s = listSlots(db, { date: DAY }).find((x) => x.start === m(10));
  assert.deepEqual(Object.keys(s).sort(), ['end', 'start', 'state']);
});

test('iptal ve gelmedi yeri anında boşaltır', () => {
  const r1 = book(db, { start: m(11) }, A);
  const r2 = book(db, { start: m(11) }, A);
  assert.equal(isSlotBookable(db, { date: DAY, start: m(11) }).ok, false);
  A.cancelByCustomer(db, r1.manageToken);
  assert.equal(listSlots(db, { date: DAY }).find((x) => x.start === m(11)).state, 'open', 'iptalde boşalır');
  book(db, { start: m(11) }, A);
  assert.equal(isSlotBookable(db, { date: DAY, start: m(11) }).ok, false);
  at('11:20');
  A.setStatus(db, r2.appt.id, 'gelmedi');
  at('08:00');
  assert.equal(isSlotBookable(db, { date: DAY, start: m(11) }).ok, true, 'gelmedi de boşaltır');
});

test('geri alma: saat doluysa iptal edilen randevu geri getirilemez', () => {
  const r1 = book(db, { start: m(12) }, A);
  book(db, { start: m(12) }, A);
  A.cancelByCustomer(db, r1.manageToken);
  book(db, { start: m(12) }, A);
  assert.throws(() => A.setStatus(db, r1.appt.id, 'bekliyor'), { code: 'slot_full' });
});

test('sadece bugün ve yarın; yarın kapatılabilir', () => {
  assert.throws(() => book(db, { start: m(10), date: '2026-12-03' }, A), { code: 'slot_date' });
  assert.ok(book(db, { start: m(10), date: NEXT }, A).appt);
  const db2 = freshDb({ allow_tomorrow: false });
  assert.throws(() => book(db2, { start: m(10), date: NEXT }, A), { code: 'slot_date' });
});

test('yarım saat başı olmayan saat (10:15) alınamaz', () => {
  assert.throws(() => book(db, { start: m(10, 15) }, A), { code: 'slot_closed' });
});
