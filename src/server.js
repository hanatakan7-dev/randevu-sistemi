import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyCookie from '@fastify/cookie';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { config, ROOT, lanAddress } from './config.js';
import { openDb } from './db/index.js';
import { getSettings } from './domain/settings.js';
import { DomainError, autoCancelUnconfirmed } from './domain/appointments.js';
import { audit } from './security/audit.js';
import { isPanelPath, normalizePath, panelAllowed } from './security/access.js';
import { runBackup } from './jobs/backup.js';
import { changed } from './events.js';
import * as cloud from './whatsapp/cloudApi.js';
import publicRoutes from './routes/public.js';
import staffRoutes from './routes/staff.js';

const PUBLIC = join(ROOT, 'public');
const FONTS = join(ROOT, 'node_modules', '@fontsource-variable', 'inter', 'files');
const SERIF = join(ROOT, 'node_modules', '@fontsource-variable', 'eb-garamond', 'files');

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "media-src 'self' data:",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

export async function buildApp({ dbFile = config.dbFile, backupDir = config.backupDir, logger = false, db: givenDb } = {}) {
  const db = givenDb ?? openDb(dbFile);
  const app = Fastify({ logger, trustProxy: config.trustProxy, bodyLimit: 64 * 1024 });
  app.decorate('db', db);

  await app.register(fastifyCookie);

  // Bağlantılar için dış adres: ayar > .env > istek adresi (localhost değilse) > yerel ağ IP'si
  const publicBase = (req) => {
    const s = getSettings(db);
    if (s.public_url) return s.public_url;
    if (config.publicUrl) return config.publicUrl;
    const host = req.headers.host ?? '';
    if (host && !/^(localhost|127\.|\[::1\])/.test(host)) return `${req.protocol}://${host}`;
    return `http://${lanAddress()}:${config.port}`;
  };

  // Personel paneli ve API'si: yalnız bu bilgisayar + izinli IP'ler; tünel/vekil üzerinden asla
  app.addHook('onRequest', async (req, reply) => {
    const path = normalizePath(req.url);
    if (!isPanelPath(path)) return;
    const r = panelAllowed({ remoteAddress: req.socket.remoteAddress, headers: req.headers }, getSettings(db).panel_allowed_ips);
    if (r.ok) return;
    if (path.startsWith('/api/')) return reply.code(403).send({ error: 'ip_forbidden' });
    reply.code(403).header('Cache-Control', 'no-store');
    return reply.sendFile('erisim-yok.html');
  });

  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('Content-Security-Policy', CSP);
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    // Bağlantılardaki gizli anahtar başka sitelere sızmasın
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (req.url.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
    return payload;
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof DomainError) return reply.code(err.status).send({ error: err.code });
    if (err.validation || err.statusCode === 400) return reply.code(400).send({ error: 'bad_request' });
    if (err.statusCode === 413) return reply.code(413).send({ error: 'too_large' });
    req.log.error(err);
    return reply.code(500).send({ error: 'server_error' });
  });

  await app.register(fastifyStatic, { root: PUBLIC, index: false, wildcard: true, cacheControl: true, maxAge: '1h' });
  await app.register(fastifyStatic, { root: FONTS, prefix: '/fonts/inter/', decorateReply: false, maxAge: '30d', immutable: true });
  await app.register(fastifyStatic, { root: SERIF, prefix: '/fonts/garamond/', decorateReply: false, maxAge: '30d', immutable: true });

  const page = (file) => async (req, reply) => {
    reply.header('Cache-Control', 'no-cache');
    return reply.sendFile(file);
  };
  app.get('/', page('randevu/index.html'));
  app.get('/r/:token', page('randevu/yonet.html'));
  app.get('/panel', page('panel/index.html'));
  app.get('/panel/giris', page('panel/giris.html'));
  app.get('/yazi-testi', page('yazi-testi.html'));
  app.get('/saglik', async () => ({ ok: true }));

  await app.register(publicRoutes, { db, publicBase });
  await app.register(staffRoutes, { db, publicBase, backupDir });

  // WhatsApp Cloud API webhook (sadece API modu yapılandırılınca çalışır)
  await app.register(async (w) => {
    w.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
      req.rawBody = body;
      try { done(null, JSON.parse(body || '{}')); } catch (e) { e.statusCode = 400; done(e); }
    });
    w.get('/api/wa/webhook', async (req, reply) => {
      if (!cloud.isConfigured() || !process.env.WA_VERIFY_TOKEN) return reply.code(404).send();
      const q = req.query;
      if (q['hub.mode'] === 'subscribe' && q['hub.verify_token'] === process.env.WA_VERIFY_TOKEN) return reply.type('text/plain').send(q['hub.challenge']);
      return reply.code(403).send();
    });
    w.post('/api/wa/webhook', async (req, reply) => {
      if (!cloud.isConfigured() || !process.env.WA_APP_SECRET) return reply.code(404).send();
      const sig = String(req.headers['x-hub-signature-256'] ?? '');
      const expected = 'sha256=' + createHmac('sha256', process.env.WA_APP_SECRET).update(req.rawBody ?? '').digest('hex');
      if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return reply.code(401).send();
      for (const phone of cloud.extractInboundPhones(req.body)) cloud.recordInbound(db, phone);
      return { ok: true };
    });
  });

  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'not_found' });
    reply.code(404).header('Cache-Control', 'no-cache');
    return reply.sendFile('404.html');
  });

  return app;
}

export function startJobs(db, backupDir) {
  const tick = () => {
    try {
      const cancelled = autoCancelUnconfirmed(db);
      for (const a of cancelled) audit(db, { actor: 'sistem', action: 'otomatik_iptal', target: a.code, detail: { date: a.date } });
      if (cancelled.length) changed('auto_cancel');
    } catch (e) { console.error('Otomatik iptal hatası:', e); }
  };
  const backup = () => {
    const r = runBackup(db, backupDir, { force: true });
    if (!r.ok) console.error('YEDEK ALINAMADI:', r.error);
    changed('backup');
  };
  tick();
  backup();
  const t1 = setInterval(tick, 60_000);
  const t2 = setInterval(backup, 60 * 60_000);
  return () => { clearInterval(t1); clearInterval(t2); };
}

// Doğrudan çalıştırılınca sunucuyu başlat
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Yalnız ekran görüntüsü/deneme için: saati sabitle (FAKE_NOW=2026-12-01T10:20:00+03:00)
  if (process.env.FAKE_NOW) { const { setClock } = await import('./domain/clock.js'); setClock(process.env.FAKE_NOW); }
  const app = await buildApp({ logger: { level: 'warn' } });
  if (process.env.NO_JOBS !== '1') startJobs(app.db, config.backupDir);
  await app.listen({ port: config.port, host: config.host });
  const lan = lanAddress();
  console.log('\n  Randevu Sistemi çalışıyor\n');
  console.log(`  Müşteri sayfası : http://localhost:${config.port}/   (ağdan: http://${lan}:${config.port}/)`);
  console.log(`  Personel paneli : http://localhost:${config.port}/panel`);
  console.log('\n  Durdurmak için bu pencerede Ctrl+C\n');
}
