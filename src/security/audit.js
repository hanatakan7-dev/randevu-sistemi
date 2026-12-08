export function audit(db, { actor, action, target = null, detail = null, ip = null }) {
  db.prepare('INSERT INTO audit_log (at, actor, action, target, detail, ip) VALUES (?, ?, ?, ?, ?, ?)')
    .run(new Date().toISOString(), String(actor), action, target == null ? null : String(target),
      detail == null ? null : (typeof detail === 'string' ? detail : JSON.stringify(detail)), ip);
}

export function recentAudit(db, { limit = 200, before = null } = {}) {
  if (before) return db.prepare('SELECT * FROM audit_log WHERE id < ? ORDER BY id DESC LIMIT ?').all(before, limit);
  return db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').all(limit);
}
