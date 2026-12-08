// Veritabanı sürüm geçişleri. Her geçiş tek bir işlem (transaction) içinde çalışır; hata olursa
// hiçbir şey değişmez. Geçişten önce bir yedek alınması önerilir (server.js açılışta yedek alır).

export const SCHEMA_VERSION = 2;
export const ACTIVE = ['bekliyor', 'geldi', 'tamamlandi'];

function columns(db, table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
}

function getVersion(db) {
  return db.prepare('SELECT version FROM schema_version LIMIT 1').get()?.version ?? 0;
}

function setVersion(db, v) {
  db.exec('DELETE FROM schema_version');
  db.prepare('INSERT INTO schema_version (version) VALUES (?)').run(v);
}

// Sürüm 1 → 2: masa/sıra yapısı kaldırıldı, 30 dk sabit slot, saat başına N yer (seat)
function v1to2(db) {
  const cols = columns(db, 'appointments');
  if (cols.includes('desk')) {
    db.exec(`
      CREATE TABLE appointments_v2 (
        id                 INTEGER PRIMARY KEY,
        date               TEXT NOT NULL,
        code               TEXT NOT NULL,
        source             TEXT NOT NULL DEFAULT 'online' CHECK (source IN ('online', 'kapi')),
        service_id         INTEGER NOT NULL REFERENCES services(id),
        duration           INTEGER NOT NULL DEFAULT 30,
        start_min          INTEGER NOT NULL,
        end_min            INTEGER NOT NULL,
        seat               INTEGER,
        name               TEXT NOT NULL DEFAULT '',
        phone              TEXT NOT NULL DEFAULT '',
        lang               TEXT NOT NULL DEFAULT 'tr',
        status             TEXT NOT NULL DEFAULT 'bekliyor'
                             CHECK (status IN ('bekliyor','geldi','tamamlandi','gelmedi','iptal')),
        wa_confirmed       INTEGER NOT NULL DEFAULT 0,
        arrived_min        INTEGER,
        finished_at        TEXT,
        cancel_reason      TEXT,
        manage_token_hash  TEXT UNIQUE,
        kvkk_at            TEXT,
        created_at         TEXT NOT NULL,
        updated_at         TEXT NOT NULL,
        UNIQUE (date, code)
      );
      INSERT INTO appointments_v2
        (id, date, code, source, service_id, duration, start_min, end_min, name, phone, lang, status,
         wa_confirmed, arrived_min, finished_at, cancel_reason, manage_token_hash, kvkk_at, created_at, updated_at)
      SELECT id, date, code, source, service_id, duration, start_min, end_min, name, phone, lang,
         CASE status WHEN 'cagrildi' THEN 'geldi' ELSE status END,
         wa_confirmed, arrived_min, finished_at, cancel_reason, manage_token_hash, kvkk_at, created_at, updated_at
      FROM appointments;
      DROP TABLE appointments;
      ALTER TABLE appointments_v2 RENAME TO appointments;
    `);
    // Aktif online randevulara yer numarası ver (aynı saatte geliş sırasına göre 1, 2, ...)
    db.exec(`
      UPDATE appointments SET seat = (
        SELECT rn FROM (
          SELECT id, ROW_NUMBER() OVER (PARTITION BY date, start_min ORDER BY id) AS rn
          FROM appointments WHERE source = 'online' AND status IN ('bekliyor','geldi','tamamlandi')
        ) x WHERE x.id = appointments.id
      ) WHERE source = 'online' AND status IN ('bekliyor','geldi','tamamlandi');
    `);
  }

  // Kaldırılan ayarlar
  for (const k of ['counselors', 'slot_minutes', 'walkin_counts', 'walkin_reserved_per_hour', 'display_key']) {
    db.prepare('DELETE FROM settings WHERE key = ?').run(k);
  }
  // Çalışma saatleri hiç değiştirilmemişse (eski varsayılan 09–18 + öğle) yeni varsayılana geç
  db.exec(`UPDATE working_hours SET close_min = 1140, lunch_start = NULL, lunch_end = NULL
    WHERE open_min = 540 AND close_min = 1080 AND lunch_start = 780 AND lunch_end = 840`);
  // Bütün hizmetler 30 dk
  db.exec('UPDATE services SET duration = 30');
  // "Sıranız geldi" mesajı kalktı; "yaklaştı" mesajı randevu saatine göre yeniden yazıldı
  db.exec("DELETE FROM message_templates WHERE kind = 'sira_geldi'");
  const oldNear = {
    tr: 'Sıranız yaklaştı. Kod: {kod}. Lütfen bekleme alanında hazır olun.',
    ru: 'Ваша очередь скоро подойдёт. Код: {kod}. Пожалуйста, будьте в зоне ожидания.',
    tk: 'Nobatyňyz ýakynlaşdy. Kod: {kod}. Garaşylýan ýerde taýýar boluň.',
  };
  for (const [lang, body] of Object.entries(oldNear)) {
    db.prepare("DELETE FROM message_templates WHERE kind = 'yaklasti' AND lang = ? AND body = ?").run(lang, body);
  }
}

export function migrate(db) {
  let v = getVersion(db);
  const fresh = v === 0 && !columns(db, 'appointments').includes('desk')
    && db.prepare('SELECT COUNT(*) AS n FROM appointments').get().n === 0
    && db.prepare("SELECT COUNT(*) AS n FROM settings WHERE key = 'counselors'").get().n === 0;
  if (fresh) {
    setVersion(db, SCHEMA_VERSION);
  } else if (v < 2) {
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec('BEGIN IMMEDIATE');
    try {
      v1to2(db);
      setVersion(db, 2);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    } finally {
      db.exec('PRAGMA foreign_keys = ON');
    }
    v = 2;
  }
  // Sürümden bağımsız indeksler (şema doğru biçimdeyken)
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_appt_date ON appointments(date, status);
    CREATE INDEX IF NOT EXISTS idx_appt_phone ON appointments(phone, date);
    CREATE UNIQUE INDEX IF NOT EXISTS ux_appt_seat ON appointments(date, start_min, seat)
      WHERE seat IS NOT NULL AND status IN ('bekliyor','geldi','tamamlandi');
  `);
}
