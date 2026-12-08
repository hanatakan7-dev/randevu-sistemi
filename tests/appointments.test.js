import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../src/domain/appointments.js';
import { normalizePhone } from '../src/domain/tokens.js';
import { freshDb, at, book, DAY, NEXT } from './helpers.js';

let db;
beforeEach(() => { db = freshDb(); at('08:00'); });
const m = (h, mm = 0) => h * 60 + mm;

test('kodlar günlük artar: A-1, A-2; ertesi gün yeniden A-1', () => {
  assert.equal(book(db, { start: m(10) }, A).appt.code, 'A-1');
  assert.equal(book(db, { start: m(11) }, A).appt.code, 'A-2');
  assert.equal(book(db, { start: m(10), date: NEXT }, A).appt.code, 'A-1');
});

test('her randevu 30 dakika', () => {
  const a = book(db, { start: m(10), serviceId: 5 }, A).appt;
  assert.equal(a.end_min - a.start_min, 30);
});

test('aynı telefondan günde en fazla 2 randevu; iptal edilen sayılmaz', () => {
  const phone = '905551112233';
  const r1 = book(db, { start: m(10), phone }, A);
  book(db, { start: m(11), phone }, A);
  assert.throws(() => book(db, { start: m(12), phone }, A), { code: 'phone_limit' });
  A.cancelByCustomer(db, r1.manageToken);
  assert.ok(book(db, { start: m(12), phone }, A).appt);
});

test('KVKK onayı ve ad soyad zorunlu', () => {
  assert.throws(() => A.createOnline(db, { serviceId: 1, date: DAY, start: m(10), name: 'Ali Veli', phone: '905551112233', lang: 'tr', kvkk: false }), { code: 'kvkk_required' });
  assert.throws(() => A.createOnline(db, { serviceId: 1, date: DAY, start: m(10), name: 'Ali', phone: '905551112233', lang: 'tr', kvkk: true }), { code: 'name_invalid' });
});

test('telefon doğrulama', () => {
  assert.equal(normalizePhone('90', '0555 111 22 33'), '905551112233');
  assert.equal(normalizePhone('90', '+90 555 111 22 33'), '905551112233');
  assert.equal(normalizePhone('90', '212 111 22 33'), null, 'TR için cep numarası beklenir');
  assert.equal(normalizePhone('993', '65 123456'), '99365123456');
  assert.equal(normalizePhone('7', '9161234567'), '79161234567');
  assert.equal(normalizePhone('1', '5551234567'), null, 'listede olmayan ülke kodu');
});

test('Randevum: müşteri durumu onaylandı / iptal / tamamlandı / gelinmedi', () => {
  const r = book(db, { start: m(10) }, A);
  assert.equal(A.customerStatus(A.findByManageToken(db, r.manageToken).appt), 'onaylandi');
  at('09:55');
  A.setStatus(db, r.appt.id, 'geldi');
  assert.equal(A.customerStatus(A.getById(db, r.appt.id)), 'onaylandi');
  A.setStatus(db, r.appt.id, 'tamamlandi');
  assert.equal(A.customerStatus(A.getById(db, r.appt.id)), 'tamamlandi');
  const r2 = book(db, { start: m(11) }, A);
  A.cancelByCustomer(db, r2.manageToken);
  assert.equal(A.customerStatus(A.getById(db, r2.appt.id)), 'iptal');
  assert.ok(A.findByManageToken(db, r2.manageToken).appt, 'iptalden sonra da bağlantı randevuyu gösterir');
});

test('müşteri iptali: bağlantı ile iptal, sonra düzenlenemez; geçersiz bağlantı', () => {
  const r = book(db, { start: m(10) }, A);
  assert.equal(A.cancelByCustomer(db, r.manageToken).status, 'iptal');
  assert.throws(() => A.cancelByCustomer(db, r.manageToken), { code: 'not_editable' });
  assert.throws(() => A.findByManageToken(db, 'x'.repeat(22)), { code: 'link_invalid' });
});

test('saat geçtikten sonra müşteri iptal edemez', () => {
  const r = book(db, { start: m(10) }, A);
  at('10:01');
  assert.throws(() => A.cancelByCustomer(db, r.manageToken), { code: 'not_editable' });
});

test('saat değiştirme: kendi yerini engel saymaz; dolu saate geçemez; eski saat boşalır', () => {
  const r = book(db, { start: m(10) }, A);
  book(db, { start: m(10) }, A);
  assert.equal(A.reschedule(db, r.manageToken, { date: DAY, start: m(10) }).start_min, m(10));
  book(db, { start: m(11) }, A);
  book(db, { start: m(11) }, A);
  assert.throws(() => A.reschedule(db, r.manageToken, { date: DAY, start: m(11) }), { code: 'slot_full' });
  A.reschedule(db, r.manageToken, { date: DAY, start: m(12) });
  assert.ok(book(db, { start: m(10) }, A).appt, '10:00 tekrar boş (1 + yeni 1 = 2)');
  const moved = A.reschedule(db, r.manageToken, { date: NEXT, start: m(9) });
  assert.equal(moved.date, NEXT);
  assert.equal(moved.code, 'A-1', 'yarının sayacından yeni kod');
});

test('gelmedi uyarısı: saatinden 15 dk sonra (ayar değişebilir)', () => {
  const r = book(db, { start: m(10) }, A);
  const s = { no_show_minutes: 15 };
  at('10:14'); assert.equal(A.isOverdue(r.appt, s), false);
  at('10:15'); assert.equal(A.isOverdue(r.appt, s), true);
  assert.equal(A.isOverdue(r.appt, { no_show_minutes: 30 }), false);
});

test('durumlar: çağrıldı yok; geçersiz geçişler reddedilir', () => {
  const r = book(db, { start: m(10) }, A);
  assert.throws(() => A.setStatus(db, r.appt.id, 'cagrildi'), { code: 'bad_status' });
  assert.throws(() => A.setStatus(db, r.appt.id, 'tamamlandi'), { code: 'bad_transition' }, 'gelmeden tamamlanamaz');
  A.setStatus(db, r.appt.id, 'geldi');
  A.setStatus(db, r.appt.id, 'tamamlandi');
  assert.deepEqual(A.STATUSES, ['bekliyor', 'geldi', 'tamamlandi', 'gelmedi', 'iptal']);
});

test('onaysız randevuları otomatik iptal: varsayılan kapalı, açılınca X dk önce iptal eder', () => {
  book(db, { start: m(12) }, A);
  at('11:30');
  assert.deepEqual(A.autoCancelUnconfirmed(db), [], 'varsayılan kapalı');

  const db2 = freshDb({ auto_cancel_enabled: true, auto_cancel_minutes: 60 });
  at('08:00');
  const a = book(db2, { start: m(12) }, A);
  const b = book(db2, { start: m(12) }, A);
  A.confirmWhatsApp(db2, b.appt.id);
  at('10:59'); assert.equal(A.autoCancelUnconfirmed(db2).length, 0);
  at('11:00');
  assert.deepEqual(A.autoCancelUnconfirmed(db2).map((x) => x.id), [a.appt.id]);
  assert.equal(A.getById(db2, b.appt.id).status, 'bekliyor', 'onaylanan iptal edilmez');
});

test('otomatik iptal yeni alınan randevuya onay için süre tanır', () => {
  const db2 = freshDb({ auto_cancel_enabled: true, auto_cancel_minutes: 60 });
  at('11:00');
  book(db2, { start: m(11, 30) }, A);
  at('11:10'); assert.equal(A.autoCancelUnconfirmed(db2).length, 0);
  at('11:15'); assert.equal(A.autoCancelUnconfirmed(db2).length, 1);
});
