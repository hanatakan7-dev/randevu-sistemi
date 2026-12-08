import { now as clockNow, hhmm } from '../domain/clock.js';
import { getSettings } from '../domain/settings.js';
import { listSlots, bookableDates } from '../domain/slots.js';
import {
  DomainError, createOnline, findByManageToken, cancelByCustomer, reschedule, getService, customerStatus, LANGS,
} from '../domain/appointments.js';
import { customerConfirmLink } from '../domain/messages.js';
import { normalizePhone, COUNTRY_CODES } from '../domain/tokens.js';
import { createLimiter } from '../security/rateLimit.js';
import { bus, changed, openStream } from '../events.js';

const bookLimiter = createLimiter({ windowMs: 60 * 60 * 1000, max: 8 });
const readLimiter = createLimiter({ windowMs: 60 * 1000, max: 120 });

export function serviceView(s) {
  return { id: s.id, name: { tr: s.name_tr, ru: s.name_ru, tk: s.name_tk } };
}

export default async function publicRoutes(app, { db, publicBase }) {
  app.addHook('onRequest', async (req, reply) => {
    const r = readLimiter(`r:${req.ip}`);
    if (!r.ok) {
      reply.header('Retry-After', r.retryAfter).code(429).send({ error: 'rate_limited' });
    }
  });

  app.get('/api/public/info', async () => {
    const s = getSettings(db);
    const services = db.prepare('SELECT * FROM services WHERE active = 1 ORDER BY sort, id').all().map(serviceView);
    return {
      office: { name: s.office_name, address: s.office_address },
      services,
      dates: bookableDates(db),
      today: clockNow().date,
      countryCodes: COUNTRY_CODES,
      autoCancel: s.auto_cancel_enabled ? s.auto_cancel_minutes : null,
    };
  });

  // Yalnız boş/dolu/geçti bilgisi. Kalan yer sayısı ya da başka müşterinin bilgisi verilmez.
  app.get('/api/public/slots', async (req) => {
    const { date } = req.query;
    if (!bookableDates(db).includes(date)) throw new DomainError('slot_date');
    return { date, slots: listSlots(db, { date }).map(({ start, state }) => ({ start, state })) };
  });

  // Canlı güncelleme: bir saat dolunca/boşalınca açık sayfalar saat listesini yeniden çeker.
  // Akışta yalnız değişen GÜN gider; isim, telefon, hizmet, kod gitmez.
  app.get('/api/public/events', async (req, reply) => {
    const stream = openStream(req, reply);
    stream.send('hello', { ok: true });
    // date null: ayar değişti (çalışma saati, saat başı kapasite), bütün günler yeniden çekilir
    const onChange = (e) => {
      if (['wa', 'backup'].includes(e.kind)) return;
      stream.send('slots', { date: e.date ?? null });
    };
    bus.on('change', onChange);
    stream.onClose(() => bus.off('change', onChange));
  });

  app.post('/api/public/appointments', async (req, reply) => {
    const lim = bookLimiter(`b:${req.ip}`);
    if (!lim.ok) return reply.header('Retry-After', lim.retryAfter).code(429).send({ error: 'rate_limited' });
    const b = req.body ?? {};
    const phone = normalizePhone(b.cc, b.phone);
    if (!phone) throw new DomainError('phone_invalid');
    const { appt, manageToken } = createOnline(db, {
      serviceId: b.serviceId, date: b.date, start: Number(b.start), name: b.name, phone, lang: b.lang, kvkk: b.kvkk === true,
    });
    changed('booked', { date: appt.date, code: appt.code, time: hhmm(appt.start_min) });
    return {
      code: appt.code,
      date: appt.date,
      start: appt.start_min,
      time: hhmm(appt.start_min),
      service: serviceView(getService(db, appt.service_id, { activeOnly: false })),
      address: getSettings(db).office_address,
      waUrl: customerConfirmLink(db, appt),
      manageUrl: `${publicBase(req)}/r/${manageToken}`,
    };
  });

  // "Randevum": görüntüle / iptal / saat değiştir ------------------------
  const manageView = (appt, editable) => ({
    code: appt.code,
    date: appt.date,
    start: appt.start_min,
    status: customerStatus(appt),
    editable,
    lang: appt.lang,
    service: serviceView(getService(db, appt.service_id, { activeOnly: false })),
    address: getSettings(db).office_address,
    dates: bookableDates(db),
    today: clockNow().date,
    waUrl: customerConfirmLink(db, appt),
  });

  app.get('/api/public/manage/:token', async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { appt, editable } = findByManageToken(db, req.params.token);
    return manageView(appt, editable);
  });

  app.get('/api/public/manage/:token/slots', async (req) => {
    const { appt } = findByManageToken(db, req.params.token);
    const { date } = req.query;
    if (!bookableDates(db).includes(date)) throw new DomainError('slot_date');
    const slots = listSlots(db, { date, excludeId: appt.id }).map(({ start, state }) => ({ start, state }));
    return { date, slots, current: appt.date === date ? appt.start_min : null };
  });

  app.post('/api/public/manage/:token/cancel', async (req) => {
    const lim = bookLimiter(`b:${req.ip}`);
    if (!lim.ok) throw new DomainError('rate_limited', 429);
    const appt = cancelByCustomer(db, req.params.token);
    changed('cancelled', { date: appt.date, code: appt.code, time: hhmm(appt.start_min) });
    return manageView(appt, false);
  });

  app.post('/api/public/manage/:token/reschedule', async (req) => {
    const lim = bookLimiter(`b:${req.ip}`);
    if (!lim.ok) throw new DomainError('rate_limited', 429);
    const before = findByManageToken(db, req.params.token).appt;
    const appt = reschedule(db, req.params.token, { date: req.body?.date, start: Number(req.body?.start) });
    changed('rescheduled', { date: appt.date, code: appt.code, time: hhmm(appt.start_min), from: hhmm(before.start_min) });
    if (before.date !== appt.date) changed('rescheduled', { date: before.date });
    return manageView(appt, true);
  });

  app.get('/api/public/langs', async () => LANGS);
}
