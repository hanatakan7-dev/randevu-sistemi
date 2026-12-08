// Aynı anda gelen rezervasyonlar: bir saate kapasiteden (varsayılan 2) fazla randevu yazılamamalı.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/server.js';
import { openDb } from '../src/db/index.js';
import { setClock } from '../src/domain/clock.js';
import { DatabaseSync } from 'node:sqlite';

const DAY = '2026-12-01';

test('aynı saate aynı anda 3 kişi basarsa yalnız 2 kişi alır, 3. kişiye "az önce doldu" denir', async () => {
  setClock(`${DAY}T08:00:00+03:00`);
  const db = openDb(':memory:');
  const app = await buildApp({ db });
  const body = (i) => ({ serviceId: 1, date: DAY, start: 600, name: `Kişi Numara${i}`, cc: '90', phone: `55510000${i}0`, lang: 'tr', kvkk: true });
  // Üç isteği aynı anda gönder
  const res = await Promise.all([1, 2, 3].map((i) => app.inject({ method: 'POST', url: '/api/public/appointments', payload: body(i), remoteAddress: `10.0.0.${i}` })));
  const ok = res.filter((r) => r.statusCode === 200);
  const full = res.filter((r) => r.statusCode === 409);
  assert.equal(ok.length, 2);
  assert.equal(full.length, 1);
  assert.equal(full[0].json().error, 'slot_full');
  const slots = (await app.inject(`/api/public/slots?date=${DAY}`)).json().slots;
  assert.equal(slots.find((s) => s.start === 600).state, 'full');
  await app.close();
});

test('aynı saate 20 eşzamanlı istek: kapasite 1 iken tam olarak 1 randevu', async () => {
  setClock(`${DAY}T08:00:00+03:00`);
  const db = openDb(':memory:');
  db.prepare("UPDATE settings SET value = '1' WHERE key = 'per_slot_capacity'").run();
  const app = await buildApp({ db });
  const res = await Promise.all(Array.from({ length: 20 }, (_, i) => app.inject({
    method: 'POST', url: '/api/public/appointments', remoteAddress: `10.1.0.${i}`,
    payload: { serviceId: 1, date: DAY, start: 660, name: `Kişi Numara${i}`, cc: '90', phone: `5552${String(i).padStart(6, '0')}`, lang: 'tr', kvkk: true },
  })));
  assert.equal(res.filter((r) => r.statusCode === 200).length, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM appointments WHERE start_min = 660 AND status != 'iptal'").get().n, 1);
  await app.close();
});

test('canlı akış: randevu ve iptal açık sayfalara anında gider; akışta yalnız gün var (isim/telefon/kod yok)', async () => {
  setClock(`${DAY}T08:00:00+03:00`);
  const db = openDb(':memory:');
  const app = await buildApp({ db });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const { port } = app.server.address();
  const ac = new AbortController();
  const res = await fetch(`http://127.0.0.1:${port}/api/public/events`, { signal: ac.signal });
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const nextEvent = async (name) => {
    for (;;) {
      const i = buf.indexOf(`event: ${name}\n`);
      if (i >= 0) {
        const end = buf.indexOf('\n\n', i);
        if (end >= 0) {
          const block = buf.slice(i, end);
          buf = buf.slice(end + 2);
          return JSON.parse(block.split('\ndata: ')[1]);
        }
      }
      const { value, done } = await reader.read();
      if (done) throw new Error('akış kapandı');
      buf += dec.decode(value);
    }
  };
  await nextEvent('hello');
  const booked = await app.inject({
    method: 'POST', url: '/api/public/appointments',
    payload: { serviceId: 1, date: DAY, start: 720, name: 'Gizli Müşteri', cc: '90', phone: '5559998877', lang: 'tr', kvkk: true },
  });
  assert.equal(booked.statusCode, 200);
  const ev = await nextEvent('slots');
  assert.deepEqual(ev, { date: DAY }, 'yalnız gün');
  assert.ok(!/Gizli|5559998877|A-1/.test(buf + JSON.stringify(ev)));

  const token = booked.json().manageUrl.split('/r/')[1];
  await app.inject({ method: 'POST', url: `/api/public/manage/${token}/cancel` });
  assert.deepEqual(await nextEvent('slots'), { date: DAY }, 'iptal de anında yansır');
  ac.abort();
  await app.close();
});

test('veritabanı kilidi: uygulama kontrolü atlansa bile aynı saatte aynı yer iki kez yazılamaz', () => {
  // İki ayrı bağlantı (iki ayrı süreç gibi) aynı dosyaya yazıyor
  const dir = mkdtempSync(join(tmpdir(), 'rs-kilit-'));
  const file = join(dir, 'k.db');
  openDb(file).close();
  const c1 = new DatabaseSync(file);
  const c2 = new DatabaseSync(file);
  const ins = (c, code, seat) => c.prepare(`INSERT INTO appointments (date, code, service_id, start_min, end_min, seat, status, created_at, updated_at)
    VALUES (?, ?, 1, 600, 630, ?, 'bekliyor', 'x', 'x')`).run(DAY, code, seat);
  ins(c1, 'A-1', 1);
  assert.throws(() => ins(c2, 'A-2', 1), /UNIQUE constraint failed/, 'aynı yer ikinci bağlantıdan reddedilir');
  ins(c2, 'A-2', 2);
  // İptal edilen randevunun yeri yeniden kullanılabilir (kısmi benzersiz indeks)
  c1.prepare("UPDATE appointments SET status = 'iptal' WHERE code = 'A-1'").run();
  ins(c2, 'A-3', 1);
  c1.close();
  c2.close();
  rmSync(dir, { recursive: true, force: true });
});
