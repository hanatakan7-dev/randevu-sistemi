import { now as clockNow, hhmm, parseHHMM, addDays } from '../domain/clock.js';
import { getSettings, setSetting, EDITABLE } from '../domain/settings.js';
import {
  DomainError, getById, setStatus, confirmWhatsApp, listForDate, isOverdue, LANGS,
} from '../domain/appointments.js';
import { TEMPLATE_KINDS, staffMessageLink } from '../domain/messages.js';
import { COUNTRY_CODES } from '../domain/tokens.js';
import * as auth from '../security/auth.js';
import { audit, recentAudit } from '../security/audit.js';
import { backupHealth, runBackup } from '../jobs/backup.js';
import * as wa from '../whatsapp/index.js';
import { bus, changed, openStream } from '../events.js';
import { serviceView } from './public.js';
import { normalizeIp } from '../security/access.js';

const STATUS_ACTIONS = ['geldi', 'gelmedi', 'tamamlandi', 'iptal', 'bekliyor'];

function cookieOpts(req) {
  return { path: '/', httpOnly: true, sameSite: 'strict', secure: req.protocol === 'https' };
}

export default async function staffRoutes(app, { db, publicBase, backupDir }) {
  // ---- Giriş gerektirmeyen uçlar ----
  app.get('/api/staff/setup-needed', async () => ({ needed: !auth.hasUsers(db) }));

  app.post('/api/staff/setup', async (req, reply) => {
    if (auth.hasUsers(db)) return reply.code(409).send({ error: 'already_setup' });
    const r = auth.createUser(db, { username: req.body?.username, password: req.body?.password, isAdmin: true });
    if (r.error) return reply.code(400).send({ error: r.error });
    audit(db, { actor: req.body.username, action: 'ilk_kurulum', ip: req.ip });
    return { ok: true };
  });

  app.post('/api/staff/login', async (req, reply) => {
    const { username = '', password = '' } = req.body ?? {};
    const r = auth.login(db, String(username), String(password), req.ip);
    if (!r.ok) {
      audit(db, { actor: String(username).slice(0, 40) || '?', action: r.error === 'locked' ? 'giris_kilitli' : 'giris_hatali', ip: req.ip });
      const status = r.error === 'locked' ? 423 : 401;
      return reply.code(status).send({ error: r.error, until: r.until ?? null });
    }
    audit(db, { actor: r.user.username, action: 'giris', ip: req.ip });
    reply.setCookie(auth.COOKIE, r.token, cookieOpts(req));
    return { ok: true };
  });

  // ---- Giriş gerektiren uçlar ----
  app.register(async (s) => {
    s.addHook('preHandler', async (req, reply) => {
      const passive = req.headers['x-passive'] === '1' || req.url.startsWith('/api/staff/stream');
      const sess = auth.getSession(db, req.cookies[auth.COOKIE], Date.now(), { touch: !passive });
      if (!sess) return reply.code(401).send({ error: 'unauthorized' });
      if (req.method !== 'GET' && req.headers['x-csrf-token'] !== sess.csrf) {
        return reply.code(403).send({ error: 'csrf' });
      }
      req.staff = sess;
    });

    const log = (req, action, target, detail) => audit(db, { actor: req.staff.username, action, target, detail, ip: req.ip });

    s.get('/api/staff/me', async (req) => {
      const st = getSettings(db);
      return {
        username: req.staff.username,
        isAdmin: req.staff.isAdmin,
        csrf: req.staff.csrf,
        idleMinutes: st.session_idle_minutes,
      };
    });

    s.post('/api/staff/logout', async (req, reply) => {
      log(req, 'cikis');
      auth.logout(db, req.cookies[auth.COOKIE]);
      reply.clearCookie(auth.COOKIE, { path: '/' });
      return { ok: true };
    });

    s.get('/api/staff/today', async (req) => {
      const at = clockNow();
      const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date ?? '') ? req.query.date : at.date;
      const st = getSettings(db);
      const rows = listForDate(db, date).map((a) => ({
        id: a.id,
        code: a.code,
        source: a.source,
        name: a.name,
        phone: a.phone,
        lang: a.lang,
        serviceId: a.service_id,
        service: a.service_name,
        duration: a.duration,
        start: a.start_min,
        time: hhmm(a.start_min),
        arrived: a.arrived_min != null ? hhmm(a.arrived_min) : null,
        status: a.status,
        waConfirmed: !!a.wa_confirmed,
        overdue: isOverdue(a, st, at),
        cancelReason: a.cancel_reason,
        // Manuel modda wa.me bağlantıları hazır gelir (tıklama tarayıcıda yeni sekme açar)
        wa: a.phone ? Object.fromEntries(TEMPLATE_KINDS.map((k) => [k, staffMessageLink(db, a, k)?.url ?? null])) : null,
      }));
      return {
        date,
        today: at.date,
        nowMin: at.minutes,
        perSlot: st.per_slot_capacity,
        noShowMinutes: st.no_show_minutes,
        rows,
        backup: backupHealth(db),
        waMode: wa.effectiveMode(db),
      };
    });

    // Durum değişikliği: geldi / gelmedi / tamamlandı / iptal / geri al
    s.post('/api/staff/appointments/:id/status', async (req) => {
      const status = req.body?.status;
      if (!STATUS_ACTIONS.includes(status)) throw new DomainError('bad_status');
      const before = getById(db, req.params.id);
      const a = setStatus(db, req.params.id, status);
      log(req, 'durum', a.code, { from: before.status, to: status, date: a.date });
      changed('status', { date: a.date, code: a.code });
      return { ok: true };
    });

    s.post('/api/staff/appointments/:id/confirm-wa', async (req) => {
      const a = confirmWhatsApp(db, req.params.id, req.body?.value !== false);
      log(req, a.wa_confirmed ? 'wa_onaylandi' : 'wa_onay_geri', a.code, { date: a.date });
      changed('wa', { date: a.date });
      return { ok: true };
    });

    s.post('/api/staff/appointments/:id/message', async (req) => {
      const kind = req.body?.kind;
      if (!TEMPLATE_KINDS.includes(kind)) throw new DomainError('bad_kind');
      const a = getById(db, req.params.id);
      const r = await wa.send(db, a, kind);
      if (r.mode === 'none') throw new DomainError('no_phone');
      log(req, 'whatsapp', a.code, { kind, mode: r.mode, note: r.note });
      return r;
    });

    // Manuel modda personel wa.me bağlantısına tıklayınca kayda geçer
    s.post('/api/staff/appointments/:id/wa-log', async (req) => {
      const kind = req.body?.kind;
      if (!TEMPLATE_KINDS.includes(kind)) throw new DomainError('bad_kind');
      const a = getById(db, req.params.id);
      log(req, 'whatsapp', a.code, { kind, mode: 'manual' });
      return { ok: true };
    });

    // ---- Gün sonu özeti ----
    s.get('/api/staff/summary', async (req) => {
      const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date ?? '') ? req.query.date : clockNow().date;
      const rows = listForDate(db, date);
      const by = (k) => rows.filter((r) => r.status === k).length;
      const services = {};
      for (const r of rows) {
        if (r.status === 'iptal') continue;
        services[r.service_name] ??= { total: 0, done: 0, noShow: 0 };
        services[r.service_name].total++;
        if (r.status === 'tamamlandi') services[r.service_name].done++;
        if (r.status === 'gelmedi') services[r.service_name].noShow++;
      }
      return {
        date,
        total: rows.filter((r) => r.status !== 'iptal').length,
        done: by('tamamlandi'),
        noShow: by('gelmedi'),
        cancelled: by('iptal'),
        open: by('bekliyor') + by('geldi'),
        services: Object.entries(services).map(([name, v]) => ({ name, ...v })).sort((a, b) => b.total - a.total),
      };
    });

    // ---- Ayarlar ----
    s.get('/api/staff/settings', async (req) => {
      const st = getSettings(db);
      const general = Object.fromEntries(Object.keys(EDITABLE).map((k) => [k, st[k]]));
      return {
        general,
        yourIp: normalizeIp(req.socket.remoteAddress),
        waApiConfigured: wa.apiConfigured(),
        hours: db.prepare('SELECT * FROM working_hours ORDER BY weekday').all(),
        closures: db.prepare('SELECT * FROM closures WHERE date >= ? ORDER BY date, start_min').all(addDays(clockNow().date, -1)),
        services: db.prepare('SELECT * FROM services ORDER BY sort, id').all().map((x) => ({ ...serviceView(x), active: !!x.active, sort: x.sort })),
        templates: db.prepare('SELECT * FROM message_templates').all(),
        templateKinds: TEMPLATE_KINDS,
        langs: LANGS,
        countryCodes: COUNTRY_CODES,
      };
    });

    s.put('/api/staff/settings', async (req, reply) => {
      const errors = {};
      const values = {};
      for (const [k, v] of Object.entries(req.body ?? {})) {
        if (!EDITABLE[k]) continue;
        try { values[k] = EDITABLE[k](v); } catch (e) { errors[k] = e.message; }
      }
      if (values.wa_mode === 'api' && !wa.apiConfigured()) errors.wa_mode = 'API anahtarları .env dosyasında tanımlı değil';
      if (Object.keys(errors).length) return reply.code(400).send({ error: 'validation', fields: errors });
      for (const [k, v] of Object.entries(values)) setSetting(db, k, v);
      log(req, 'ayar', null, values);
      changed('settings');
      return { ok: true };
    });

    s.put('/api/staff/hours', async (req, reply) => {
      const list = Array.isArray(req.body) ? req.body : [];
      const errors = {};
      const clean = [];
      for (const h of list) {
        const wd = Number(h.weekday);
        if (!(wd >= 0 && wd <= 6)) continue;
        const open = parseHHMM(h.open), close = parseHHMM(h.close);
        const ls = h.lunchStart ? parseHHMM(h.lunchStart) : null, le = h.lunchEnd ? parseHHMM(h.lunchEnd) : null;
        const isOpen = !!h.isOpen;
        if (isOpen) {
          if (open == null || close == null || close <= open) { errors[wd] = 'Kapanış açılıştan sonra olmalı'; continue; }
          if ((ls == null) !== (le == null)) { errors[wd] = 'Öğle arasının başlangıcını ve bitişini birlikte girin'; continue; }
          if (ls != null && (le <= ls || ls < open || le > close)) { errors[wd] = 'Öğle arası çalışma saatleri içinde olmalı'; continue; }
          if ([open, close, ls, le].some((v) => v != null && v % 30 !== 0)) { errors[wd] = 'Saatleri yarım saat başı girin (ör. 09:00, 09:30)'; continue; }
        }
        clean.push([isOpen ? 1 : 0, open ?? 540, close ?? 1080, ls, le, wd]);
      }
      if (Object.keys(errors).length) return reply.code(400).send({ error: 'validation', fields: errors });
      const upd = db.prepare('UPDATE working_hours SET is_open = ?, open_min = ?, close_min = ?, lunch_start = ?, lunch_end = ? WHERE weekday = ?');
      for (const r of clean) upd.run(...r);
      log(req, 'calisma_saatleri', null, clean);
      changed('settings');
      return { ok: true };
    });

    s.post('/api/staff/closures', async (req, reply) => {
      const { date, allDay, start, end, note = '' } = req.body ?? {};
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) return reply.code(400).send({ error: 'validation', fields: { date: 'Tarih seçin' } });
      let sm = null, em = null;
      if (!allDay) {
        sm = parseHHMM(start); em = parseHHMM(end);
        if (sm == null || em == null || em <= sm) return reply.code(400).send({ error: 'validation', fields: { end: 'Bitiş başlangıçtan sonra olmalı' } });
      }
      const r = db.prepare('INSERT INTO closures (date, start_min, end_min, note) VALUES (?, ?, ?, ?)').run(date, sm, em, String(note).slice(0, 120));
      log(req, 'kapali_saat_ekle', date, { start, end, allDay: !!allDay, note });
      changed('settings');
      return { ok: true, id: Number(r.lastInsertRowid) };
    });

    s.delete('/api/staff/closures/:id', async (req) => {
      db.prepare('DELETE FROM closures WHERE id = ?').run(Number(req.params.id));
      log(req, 'kapali_saat_sil', req.params.id);
      changed('settings');
      return { ok: true };
    });

    const validService = (b) => {
      const name = b?.name ?? {};
      const fields = {};
      for (const l of LANGS) {
        const v = String(name[l] ?? '').trim();
        if (v.length < 2 || v.length > 80) fields[`name_${l}`] = '2–80 karakter';
      }
      return fields;
    };

    // Bütün hizmetler 30 dakikadır (sabit randevu aralığı); süre alanı yoktur
    s.post('/api/staff/services', async (req, reply) => {
      const f = validService(req.body);
      if (Object.keys(f).length) return reply.code(400).send({ error: 'validation', fields: f });
      const b = req.body;
      const sort = db.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM services').get().n;
      const r = db.prepare('INSERT INTO services (name_tr, name_ru, name_tk, duration, sort) VALUES (?, ?, ?, 30, ?)')
        .run(b.name.tr.trim(), b.name.ru.trim(), b.name.tk.trim(), sort);
      log(req, 'hizmet_ekle', b.name.tr);
      changed('settings');
      return { ok: true, id: Number(r.lastInsertRowid) };
    });

    s.put('/api/staff/services/:id', async (req, reply) => {
      const f = validService(req.body);
      if (Object.keys(f).length) return reply.code(400).send({ error: 'validation', fields: f });
      const b = req.body;
      db.prepare('UPDATE services SET name_tr = ?, name_ru = ?, name_tk = ?, active = ? WHERE id = ?')
        .run(b.name.tr.trim(), b.name.ru.trim(), b.name.tk.trim(), b.active === false ? 0 : 1, Number(req.params.id));
      log(req, 'hizmet_guncelle', req.params.id, b);
      changed('settings');
      return { ok: true };
    });

    s.put('/api/staff/templates', async (req, reply) => {
      const list = Array.isArray(req.body) ? req.body : [];
      const upd = db.prepare('INSERT INTO message_templates (kind, lang, body) VALUES (?, ?, ?) ON CONFLICT(kind, lang) DO UPDATE SET body = excluded.body');
      for (const t of list) {
        if (!TEMPLATE_KINDS.includes(t.kind) || !LANGS.includes(t.lang)) continue;
        const body = String(t.body ?? '').trim();
        if (body.length < 3 || body.length > 1000) return reply.code(400).send({ error: 'validation', fields: { [`${t.kind}_${t.lang}`]: '3–1000 karakter' } });
        upd.run(t.kind, t.lang, body);
      }
      log(req, 'sablon_guncelle');
      return { ok: true };
    });

    s.get('/api/staff/message-preview/:id', async (req) => {
      const a = getById(db, req.params.id);
      return Object.fromEntries(TEMPLATE_KINDS.map((k) => [k, staffMessageLink(db, a, k)?.text ?? null]));
    });

    // ---- Kullanıcılar ve şifre ----
    s.get('/api/staff/users', async (req, reply) => {
      if (!req.staff.isAdmin) return reply.code(403).send({ error: 'forbidden' });
      return db.prepare('SELECT id, username, is_admin, active, created_at FROM staff_users ORDER BY id').all();
    });

    s.post('/api/staff/users', async (req, reply) => {
      if (!req.staff.isAdmin) return reply.code(403).send({ error: 'forbidden' });
      const r = auth.createUser(db, { username: req.body?.username, password: req.body?.password, isAdmin: !!req.body?.isAdmin });
      if (r.error) return reply.code(400).send({ error: r.error });
      log(req, 'kullanici_ekle', req.body.username);
      return { ok: true };
    });

    s.post('/api/staff/users/:id/active', async (req, reply) => {
      if (!req.staff.isAdmin) return reply.code(403).send({ error: 'forbidden' });
      if (Number(req.params.id) === req.staff.userId) return reply.code(400).send({ error: 'self' });
      const active = req.body?.active ? 1 : 0;
      db.prepare('UPDATE staff_users SET active = ? WHERE id = ?').run(active, Number(req.params.id));
      if (!active) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(Number(req.params.id));
      log(req, active ? 'kullanici_ac' : 'kullanici_kapat', req.params.id);
      return { ok: true };
    });

    s.post('/api/staff/password', async (req, reply) => {
      const r = auth.changePassword(db, req.staff.userId, req.body?.current, req.body?.next);
      if (r.error) return reply.code(400).send({ error: r.error });
      log(req, 'sifre_degistir');
      reply.clearCookie(auth.COOKIE, { path: '/' });
      return { ok: true };
    });

    s.get('/api/staff/audit', async (req) => recentAudit(db, { limit: 200, before: req.query.before ? Number(req.query.before) : null }));

    s.post('/api/staff/backup', async (req) => {
      const r = runBackup(db, backupDir, { force: true });
      log(req, r.ok ? 'yedek_alindi' : 'yedek_hatasi', null, r.ok ? null : r.error);
      changed('backup');
      return { ...r, health: backupHealth(db) };
    });

    s.get('/api/staff/stream', async (req, reply) => {
      const stream = openStream(req, reply);
      stream.send('hello', { ok: true });
      const onChange = (e) => stream.send('change', e);
      bus.on('change', onChange);
      stream.onClose(() => bus.off('change', onChange));
    });
  });
}
