// Sürüm 1 veritabanı (masa/sıra yapılı) sürüm 2'ye veri kaybı olmadan taşınır.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db/index.js';
import { getSettings } from '../src/domain/settings.js';

const V1 = `
CREATE TABLE schema_version (version INTEGER NOT NULL);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE services (id INTEGER PRIMARY KEY, name_tr TEXT NOT NULL, name_ru TEXT NOT NULL, name_tk TEXT NOT NULL,
  duration INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE working_hours (weekday INTEGER PRIMARY KEY, is_open INTEGER NOT NULL DEFAULT 1, open_min INTEGER NOT NULL,
  close_min INTEGER NOT NULL, lunch_start INTEGER, lunch_end INTEGER);
CREATE TABLE message_templates (kind TEXT NOT NULL, lang TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (kind, lang));
CREATE TABLE appointments (
  id INTEGER PRIMARY KEY, date TEXT NOT NULL, code TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('online', 'kapi')), service_id INTEGER NOT NULL REFERENCES services(id),
  duration INTEGER NOT NULL, start_min INTEGER NOT NULL, end_min INTEGER NOT NULL,
  name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', lang TEXT NOT NULL DEFAULT 'tr',
  status TEXT NOT NULL DEFAULT 'bekliyor' CHECK (status IN ('bekliyor','geldi','cagrildi','tamamlandi','gelmedi','iptal')),
  wa_confirmed INTEGER NOT NULL DEFAULT 0, desk INTEGER, arrived_min INTEGER, called_at TEXT,
  call_seq INTEGER NOT NULL DEFAULT 0, finished_at TEXT, cancel_reason TEXT,
  manage_token_hash TEXT UNIQUE, queue_token_hash TEXT UNIQUE, kvkk_at TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE (date, code));
INSERT INTO settings VALUES ('counselors', '2'), ('slot_minutes', '15'), ('office_name', '"Benim Ofisim"'), ('display_key', '"abc"');
INSERT INTO services VALUES (1, 'Görüşme', 'Консультация', 'Maslahat', 45, 1, 0);
INSERT INTO working_hours VALUES (2, 1, 540, 1080, 780, 840), (3, 1, 600, 1020, NULL, NULL);
INSERT INTO message_templates VALUES ('sira_geldi', 'tr', 'Masa {masa}'), ('onay', 'tr', 'Özel onay metnim {kod}');
INSERT INTO appointments (id, date, code, source, service_id, duration, start_min, end_min, name, phone, status, desk, call_seq, manage_token_hash, created_at, updated_at)
VALUES
  (1, '2026-12-01', 'A-1', 'online', 1, 30, 600, 630, 'Demo Müşteri Bir', '905551', 'cagrildi', 1, 2, 'h1', 'x', 'x'),
  (2, '2026-12-01', 'A-2', 'online', 1, 30, 600, 630, 'Demo Müşteri İki', '905552', 'bekliyor', NULL, 0, 'h2', 'x', 'x'),
  (3, '2026-12-01', 'A-3', 'online', 1, 30, 600, 630, 'Eski İptal', '905553', 'iptal', NULL, 0, 'h3', 'x', 'x'),
  (4, '2026-12-01', 'K-1', 'kapi', 1, 20, 615, 635, '', '', 'tamamlandi', 2, 1, NULL, 'x', 'x');
`;

test('sürüm 1 → 2: kayıtlar korunur, çağrıldı → geldi, masa alanları kalkar, yer numarası verilir', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rs-gecis-'));
  const file = join(dir, 'eski.db');
  const old = new DatabaseSync(file);
  old.exec(V1);
  old.close();

  const db = openDb(file);
  const cols = db.prepare('PRAGMA table_info(appointments)').all().map((c) => c.name);
  for (const gone of ['desk', 'called_at', 'call_seq', 'queue_token_hash']) assert.ok(!cols.includes(gone), `${gone} kaldırıldı`);
  assert.ok(cols.includes('seat'));

  const rows = db.prepare('SELECT * FROM appointments ORDER BY id').all();
  assert.equal(rows.length, 4, 'hiç kayıt kaybolmadı');
  assert.equal(rows[0].status, 'geldi', 'çağrıldı → geldi');
  assert.equal(rows[0].name, 'Demo Müşteri Bir');
  assert.equal(rows[0].manage_token_hash, 'h1', 'müşteri bağlantıları çalışmaya devam eder');
  assert.deepEqual(rows.map((r) => r.seat), [1, 2, null, null], 'aktif online randevulara yer numarası');
  assert.equal(rows[3].source, 'kapi', 'eski kapıdan kayıt geçmişte kalır');

  const s = getSettings(db);
  assert.equal(s.office_name, 'Benim Ofisim', 'ayarlar korunur');
  assert.equal(s.per_slot_capacity, 2, 'yeni ayar varsayılanla eklenir');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM settings WHERE key IN ('counselors','slot_minutes','display_key')").get().n, 0);

  const wh = db.prepare('SELECT * FROM working_hours ORDER BY weekday').all();
  const tue = wh.find((h) => h.weekday === 2);
  assert.equal(tue.close_min, 1140, 'değiştirilmemiş eski varsayılan → 19:00');
  assert.equal(tue.lunch_start, null, 'öğle arası varsayılan kapalı');
  const wed = wh.find((h) => h.weekday === 3);
  assert.equal(wed.open_min, 600, 'personelin değiştirdiği saatlere dokunulmaz');
  assert.equal(wed.close_min, 1020);

  assert.equal(db.prepare('SELECT duration FROM services WHERE id = 1').get().duration, 30);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM message_templates WHERE kind = 'sira_geldi'").get().n, 0);
  assert.equal(db.prepare("SELECT body FROM message_templates WHERE kind = 'onay' AND lang = 'tr'").get().body, 'Özel onay metnim {kod}', 'özel şablon korunur');
  assert.equal(db.prepare('SELECT version FROM schema_version').get().version, 2);

  // Tekrar açılınca geçiş yeniden çalışmaz, veri aynı kalır
  db.close();
  const again = openDb(file);
  assert.equal(again.prepare('SELECT COUNT(*) AS n FROM appointments').get().n, 4);
  again.close();
  rmSync(dir, { recursive: true, force: true });
});
