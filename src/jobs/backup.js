import { mkdirSync, readdirSync, statSync, unlinkSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { getSettings, setSetting } from '../domain/settings.js';
import { now as clockNow } from '../domain/clock.js';

export const KEEP_DAYS = 30;

/** Bugünün yedeği yoksa alır. Sonucu ayarlara yazar (panel uyarısı buradan okur). */
export function runBackup(db, dir, { force = false, at = clockNow() } = {}) {
  const file = join(dir, `randevu-${at.date}.db`);
  setSetting(db, 'backup_last_attempt', at.iso);
  try {
    mkdirSync(dir, { recursive: true });
    if (existsSync(file) && !force) {
      setSetting(db, 'backup_last_error', '');
      return { ok: true, file, skipped: true };
    }
    if (existsSync(file)) unlinkSync(file);
    // VACUUM INTO: çalışan veritabanının tutarlı bir kopyası
    db.prepare('VACUUM INTO ?').run(file);
    setSetting(db, 'backup_last_ok', at.iso);
    setSetting(db, 'backup_last_error', '');
    prune(dir, at.ms);
    return { ok: true, file };
  } catch (e) {
    setSetting(db, 'backup_last_error', `${at.iso} — ${e.message}`);
    return { ok: false, error: e.message };
  }
}

export function prune(dir, nowMs = Date.now()) {
  const cutoff = nowMs - KEEP_DAYS * 24 * 60 * 60 * 1000;
  for (const f of readdirSync(dir)) {
    if (!/^randevu-\d{4}-\d{2}-\d{2}\.db$/.test(f)) continue;
    const p = join(dir, f);
    if (statSync(p).mtimeMs < cutoff) unlinkSync(p);
  }
}

/** Panelde kırmızı uyarı: son deneme başarısızsa ya da 26 saattir başarılı yedek yoksa */
export function backupHealth(db, nowMs = Date.now()) {
  const s = getSettings(db);
  if (s.backup_last_error) return { ok: false, reason: 'failed', detail: s.backup_last_error, lastOk: s.backup_last_ok || null };
  if (!s.backup_last_ok) return { ok: false, reason: 'never', lastOk: null };
  if (nowMs - Date.parse(s.backup_last_ok) > 26 * 60 * 60 * 1000) return { ok: false, reason: 'stale', lastOk: s.backup_last_ok };
  return { ok: true, lastOk: s.backup_last_ok };
}
