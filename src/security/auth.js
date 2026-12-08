import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { getSettings } from '../domain/settings.js';

const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const MAX_FAILURES = 5;
export const LOCK_MS = 15 * 60 * 1000;
export const SESSION_ABSOLUTE_MS = 12 * 60 * 60 * 1000;
export const COOKIE = 'rs_oturum';

export function hashPassword(pw) {
  const salt = randomBytes(16);
  const key = scryptSync(String(pw), salt, 64, SCRYPT);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export function verifyPassword(pw, stored) {
  const [alg, saltB64, keyB64] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const key = Buffer.from(keyB64, 'base64');
  const test = scryptSync(String(pw), Buffer.from(saltB64, 'base64'), key.length, SCRYPT);
  return timingSafeEqual(key, test);
}

/** Güçlü şifre: en az 12 karakter; harf ve rakam içermeli; kullanıcı adını içermemeli */
export function passwordProblem(pw, username = '') {
  const s = String(pw ?? '');
  if (s.length < 12) return 'too_short';
  if (s.length > 200) return 'too_long';
  if (!/\p{L}/u.test(s) || !/\d/.test(s)) return 'needs_letter_digit';
  if (username && s.toLowerCase().includes(String(username).toLowerCase())) return 'contains_username';
  if (/^(.)\1+$/.test(s)) return 'too_simple';
  return null;
}

const sha = (s) => createHash('sha256').update(s).digest('hex');

// Kilit: hem kullanıcı adı hem IP için ayrı sayaç
export function lockStatus(db, keys, nowMs = Date.now()) {
  for (const key of keys) {
    const r = db.prepare('SELECT locked_until FROM login_attempts WHERE key = ?').get(key);
    if (r && r.locked_until > nowMs) return { locked: true, until: r.locked_until };
  }
  return { locked: false };
}

export function recordFailure(db, keys, nowMs = Date.now()) {
  for (const key of keys) {
    const r = db.prepare('SELECT failures, locked_until FROM login_attempts WHERE key = ?').get(key);
    // Kilit süresi dolduysa sayaç sıfırdan başlar
    let failures = r && r.locked_until && r.locked_until <= nowMs ? 1 : (r?.failures ?? 0) + 1;
    const lockedUntil = failures >= MAX_FAILURES ? nowMs + LOCK_MS : 0;
    if (lockedUntil) failures = MAX_FAILURES;
    db.prepare(`INSERT INTO login_attempts (key, failures, locked_until, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET failures = excluded.failures, locked_until = excluded.locked_until, updated_at = excluded.updated_at`)
      .run(key, failures, lockedUntil, nowMs);
  }
}

export function clearFailures(db, keys) {
  for (const key of keys) db.prepare('DELETE FROM login_attempts WHERE key = ?').run(key);
}

export function login(db, username, password, ip, nowMs = Date.now()) {
  const keys = [`u:${String(username).toLowerCase()}`, `ip:${ip}`];
  const lock = lockStatus(db, keys, nowMs);
  if (lock.locked) return { ok: false, error: 'locked', until: lock.until };
  const user = db.prepare('SELECT * FROM staff_users WHERE username = ? AND active = 1').get(String(username));
  // Kullanıcı yoksa da aynı sürede cevap ver (kullanıcı adı tahmini zorlaşsın)
  const valid = user ? verifyPassword(password, user.pass_hash) : (verifyPassword(password, DUMMY), false);
  if (!valid) {
    recordFailure(db, keys, nowMs);
    const after = lockStatus(db, keys, nowMs);
    return { ok: false, error: after.locked ? 'locked' : 'invalid', until: after.until };
  }
  clearFailures(db, keys);
  const token = randomBytes(32).toString('base64url');
  const csrf = randomBytes(24).toString('base64url');
  db.prepare('INSERT INTO sessions (id_hash, user_id, csrf, created_at, last_seen) VALUES (?, ?, ?, ?, ?)')
    .run(sha(token), user.id, csrf, nowMs, nowMs);
  return { ok: true, token, user: { id: user.id, username: user.username, is_admin: !!user.is_admin } };
}
const DUMMY = hashPassword('kukla-sifre-123456');

export function getSession(db, token, nowMs = Date.now(), { touch = true } = {}) {
  if (!token) return null;
  const row = db.prepare(`SELECT s.*, u.username, u.is_admin, u.active FROM sessions s
    JOIN staff_users u ON u.id = s.user_id WHERE s.id_hash = ?`).get(sha(token));
  if (!row || !row.active) return null;
  const idleMs = getSettings(db).session_idle_minutes * 60_000;
  if (nowMs - row.last_seen > idleMs || nowMs - row.created_at > SESSION_ABSOLUTE_MS) {
    db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(row.id_hash);
    return null;
  }
  // Otomatik yenilemeler (x-passive) oturumu uzatmaz; sadece personelin kendi işlemleri uzatır
  if (touch) db.prepare('UPDATE sessions SET last_seen = ? WHERE id_hash = ?').run(nowMs, row.id_hash);
  return { userId: row.user_id, username: row.username, isAdmin: !!row.is_admin, csrf: row.csrf, idHash: row.id_hash };
}

export function logout(db, token) {
  if (token) db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(sha(token));
}

export function createUser(db, { username, password, isAdmin = false }) {
  const u = String(username ?? '').trim();
  if (!/^[\p{L}\d._-]{3,32}$/u.test(u)) return { error: 'username_invalid' };
  const p = passwordProblem(password, u);
  if (p) return { error: p };
  try {
    const r = db.prepare('INSERT INTO staff_users (username, pass_hash, is_admin, created_at) VALUES (?, ?, ?, ?)')
      .run(u, hashPassword(password), isAdmin ? 1 : 0, new Date().toISOString());
    return { id: Number(r.lastInsertRowid) };
  } catch {
    return { error: 'username_taken' };
  }
}

export function changePassword(db, userId, current, next) {
  const user = db.prepare('SELECT * FROM staff_users WHERE id = ?').get(userId);
  if (!user || !verifyPassword(current, user.pass_hash)) return { error: 'current_wrong' };
  const p = passwordProblem(next, user.username);
  if (p) return { error: p };
  db.prepare('UPDATE staff_users SET pass_hash = ? WHERE id = ?').run(hashPassword(next), userId);
  // Diğer oturumları kapat
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  return { ok: true };
}

export function hasUsers(db) {
  return db.prepare('SELECT COUNT(*) AS n FROM staff_users').get().n > 0;
}
