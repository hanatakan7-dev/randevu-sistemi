PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS services (
  id          INTEGER PRIMARY KEY,
  name_tr     TEXT NOT NULL,
  name_ru     TEXT NOT NULL,
  name_tk     TEXT NOT NULL,
  duration    INTEGER NOT NULL CHECK (duration BETWEEN 5 AND 240),
  active      INTEGER NOT NULL DEFAULT 1,
  sort        INTEGER NOT NULL DEFAULT 0
);

-- weekday: 0 = Pazar ... 6 = Cumartesi. Dakika cinsinden (09:00 = 540)
CREATE TABLE IF NOT EXISTS working_hours (
  weekday     INTEGER PRIMARY KEY CHECK (weekday BETWEEN 0 AND 6),
  is_open     INTEGER NOT NULL DEFAULT 1,
  open_min    INTEGER NOT NULL,
  close_min   INTEGER NOT NULL,
  lunch_start INTEGER,
  lunch_end   INTEGER
);

-- start_min NULL ise bütün gün kapalı
CREATE TABLE IF NOT EXISTS closures (
  id         INTEGER PRIMARY KEY,
  date       TEXT NOT NULL,
  start_min  INTEGER,
  end_min    INTEGER,
  note       TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_closures_date ON closures(date);

CREATE TABLE IF NOT EXISTS daily_counters (
  date    TEXT NOT NULL,
  prefix  TEXT NOT NULL,
  last    INTEGER NOT NULL,
  PRIMARY KEY (date, prefix)
);

-- Sürüm 2 şeması. Eski kurulumlar src/db/migrate.js ile buna dönüştürülür.
-- source = 'kapi' yalnız sürüm 1'den kalan eski kayıtlar içindir (kapıdan kayıt kaldırıldı).
-- seat: aynı saatteki kaçıncı yer (1..N). Aktif randevularda (date, start_min, seat) benzersizdir;
-- böylece aynı anda gelen isteklerde bile bir saate N'den fazla randevu yazılamaz.
CREATE TABLE IF NOT EXISTS appointments (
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

CREATE TABLE IF NOT EXISTS message_templates (
  kind  TEXT NOT NULL,
  lang  TEXT NOT NULL,
  body  TEXT NOT NULL,
  PRIMARY KEY (kind, lang)
);

CREATE TABLE IF NOT EXISTS staff_users (
  id          INTEGER PRIMARY KEY,
  username    TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pass_hash   TEXT NOT NULL,
  is_admin    INTEGER NOT NULL DEFAULT 0,
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id_hash     TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
  csrf        TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  last_seen   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS login_attempts (
  key           TEXT PRIMARY KEY,
  failures      INTEGER NOT NULL DEFAULT 0,
  locked_until  INTEGER NOT NULL DEFAULT 0,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id      INTEGER PRIMARY KEY,
  at      TEXT NOT NULL,
  actor   TEXT NOT NULL,
  action  TEXT NOT NULL,
  target  TEXT,
  detail  TEXT,
  ip      TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at);

-- WhatsApp Cloud API: müşterinin son yazdığı an (24 saat penceresi)
CREATE TABLE IF NOT EXISTS wa_inbound (
  phone        TEXT PRIMARY KEY,
  last_msg_at  INTEGER NOT NULL
);
