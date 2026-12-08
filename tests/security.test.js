import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, existsSync, utimesSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as auth from '../src/security/auth.js';
import { runBackup, backupHealth, prune } from '../src/jobs/backup.js';
import { now as clockNow } from '../src/domain/clock.js';
import { freshDb, at } from './helpers.js';

test('güçlü şifre kuralları', () => {
  assert.equal(auth.passwordProblem('kisa1'), 'too_short');
  assert.equal(auth.passwordProblem('sadeceharflerden'), 'needs_letter_digit');
  assert.equal(auth.passwordProblem('ofis2026personel', 'personel'), 'contains_username');
  assert.equal(auth.passwordProblem('Ornek-Parola-2026'), null);
});

test('5 hatalı denemede kilit, kilit süresince doğru şifre de reddedilir', () => {
  const db = freshDb();
  auth.createUser(db, { username: 'yonetici', password: 'Ornek-Parola-2026', isAdmin: true });
  const t0 = Date.parse('2026-12-01T09:00:00Z');
  for (let i = 0; i < 4; i++) assert.equal(auth.login(db, 'yonetici', 'yanlis', '1.1.1.1', t0).error, 'invalid');
  assert.equal(auth.login(db, 'yonetici', 'yanlis', '1.1.1.1', t0).error, 'locked');
  assert.equal(auth.login(db, 'yonetici', 'Ornek-Parola-2026', '2.2.2.2', t0 + 1000).error, 'locked', 'başka IP de kilitli (kullanıcı kilidi)');
  const ok = auth.login(db, 'yonetici', 'Ornek-Parola-2026', '2.2.2.2', t0 + auth.LOCK_MS + 1000);
  assert.equal(ok.ok, true, 'kilit süresi dolunca giriş açılır');
});

test('oturum zaman aşımı; otomatik yenileme oturumu uzatmaz', () => {
  const db = freshDb({ session_idle_minutes: 30 });
  auth.createUser(db, { username: 'personel1', password: 'Ornek-Parola-2026' });
  const t0 = Date.now();
  const { token } = auth.login(db, 'personel1', 'Ornek-Parola-2026', '1.1.1.1', t0);
  assert.ok(auth.getSession(db, token, t0 + 20 * 60_000, { touch: false }));
  assert.equal(auth.getSession(db, token, t0 + 31 * 60_000), null);
});

test('yedek: alınır, başarısızlık panel uyarısına yansır, 30 günden eskiler silinir', () => {
  const db = freshDb();
  const dir = mkdtempSync(join(tmpdir(), 'yedek-'));
  at('10:00');
  const r = runBackup(db, dir);
  assert.equal(r.ok, true);
  assert.ok(existsSync(r.file));
  // Sağlık kontrolü testin sabit saatine göre yapılır (gerçek saat kullanılırsa test tarihe bağlı kırılır)
  const testNow = clockNow().ms;
  assert.equal(backupHealth(db, testNow).ok, true);
  assert.equal(backupHealth(db, testNow + 27 * 3600 * 1000).reason, 'stale', '26 saatten eski yedek uyarı verir');

  // Başarısız yedek: hedef bir dosyanın altında klasör olamaz
  const blocker = join(dir, 'dosya');
  writeFileSync(blocker, 'x');
  const bad = runBackup(db, join(blocker, 'alt'));
  assert.equal(bad.ok, false);
  assert.equal(backupHealth(db).ok, false);
  assert.equal(backupHealth(db).reason, 'failed');

  const old = join(dir, 'randevu-2026-10-01.db');
  writeFileSync(old, 'eski');
  const past = new Date(Date.now() - 40 * 24 * 3600 * 1000);
  utimesSync(old, past, past);
  prune(dir);
  assert.ok(!readdirSync(dir).includes('randevu-2026-10-01.db'));
});
