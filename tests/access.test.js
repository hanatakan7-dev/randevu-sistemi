import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/server.js';
import { openDb } from '../src/db/index.js';
import { setSetting } from '../src/domain/settings.js';
import { parseIpList, ipInList, panelAllowed, isPanelPath } from '../src/security/access.js';

let app;
let db;
before(async () => {
  db = openDb(':memory:');
  app = await buildApp({ db });
});
after(() => app.close());

const LOCAL = '127.0.0.1';
const LAN = '192.168.1.50';
const get = (url, remoteAddress = LOCAL, headers = {}) => app.inject({ method: 'GET', url, remoteAddress, headers });

test('panel ve personel API: bu bilgisayardan açık', async () => {
  assert.equal((await get('/panel/giris')).statusCode, 200);
  assert.equal((await get('/api/staff/setup-needed')).statusCode, 200);
  assert.equal((await get('/api/staff/setup-needed', '::1')).statusCode, 200, 'IPv6 localhost');
  assert.equal((await get('/api/staff/setup-needed', '::ffff:127.0.0.1')).statusCode, 200, 'IPv4-eşlemeli localhost');
});

test('panel: ofis ağındaki başka cihazdan varsayılan olarak kapalı', async () => {
  const page = await get('/panel', LAN);
  assert.equal(page.statusCode, 403);
  assert.match(page.body, /bu cihazdan erişilemez/);
  const apiRes = await get('/api/staff/setup-needed', LAN);
  assert.equal(apiRes.statusCode, 403);
  assert.equal(apiRes.json().error, 'ip_forbidden');
  assert.equal((await get('/panel/panel.js', LAN)).statusCode, 403, 'panel dosyaları da kapalı');
  const login = await app.inject({ method: 'POST', url: '/api/staff/login', remoteAddress: LAN, payload: { username: 'a', password: 'b' } });
  assert.equal(login.statusCode, 403, 'giriş denemesi bile yapılamaz');
});

test('panel kısıtlaması yol hileleriyle atlatılamaz', async () => {
  for (const url of ['/%70anel', '/%70anel/giris', '//panel', '/panel/', '/Panel', '/PANEL/giris', '/api/%73taff/setup-needed', '//api/staff/setup-needed', '/panel/../panel/giris']) {
    const r = await get(url, LAN);
    assert.ok([403, 404].includes(r.statusCode), `${url} → ${r.statusCode}`);
    assert.doesNotMatch(r.body, /panel\.js|giris\.js|"needed"|ekran\.js/, `${url} panel içeriği sızdırmamalı`);
  }
});

test('panel: izinli IP ve ağ eklenince açılır', async () => {
  setSetting(db, 'panel_allowed_ips', ['192.168.1.0/24']);
  assert.equal((await get('/api/staff/setup-needed', LAN)).statusCode, 200);
  assert.equal((await get('/api/staff/setup-needed', '192.168.2.50')).statusCode, 403);
  setSetting(db, 'panel_allowed_ips', ['10.0.0.7']);
  assert.equal((await get('/api/staff/setup-needed', '10.0.0.7')).statusCode, 200);
  assert.equal((await get('/api/staff/setup-needed', LAN)).statusCode, 403);
  setSetting(db, 'panel_allowed_ips', []);
});

test('Cloudflare Tunnel / vekil üzerinden panel ASLA açılmaz (bağlantı localhost olsa bile)', async () => {
  for (const headers of [
    { 'cf-connecting-ip': '203.0.113.5' },
    { 'cf-ray': '8a1b2c3d4e5f-IST' },
    { 'x-forwarded-for': '203.0.113.5' },
    { forwarded: 'for=203.0.113.5' },
  ]) {
    assert.equal((await get('/panel', LOCAL, headers)).statusCode, 403, JSON.stringify(headers));
    assert.equal((await get('/api/staff/setup-needed', LOCAL, headers)).statusCode, 403, JSON.stringify(headers));
  }
  setSetting(db, 'panel_allowed_ips', ['203.0.113.0/24']);
  assert.equal((await get('/api/staff/setup-needed', '203.0.113.5', { 'cf-connecting-ip': '203.0.113.5' })).statusCode, 403, 'izin listesinde olsa bile tünelden kapalı');
  setSetting(db, 'panel_allowed_ips', []);
});

test('müşteri sayfaları tünelden ve ağdan erişilebilir', async () => {
  const cf = { 'cf-connecting-ip': '203.0.113.5' };
  assert.equal((await get('/', LOCAL, cf)).statusCode, 200);
  assert.equal((await get('/api/public/info', LOCAL, cf)).statusCode, 200);
  assert.equal((await get('/r/AAAAAAAAAAAAAAAAAAAAAA', LAN)).statusCode, 200, 'Randevum sayfası açılır (veri gizli bağlantıyla)');
  assert.equal((await get('/api/public/manage/AAAAAAAAAAAAAAAAAAAAAA', LOCAL, cf)).statusCode, 404, 'geçersiz bağlantı 404');
});

test('kaldırılan sıra ekranı ve Sıram sayfası artık yok', async () => {
  for (const url of ['/ekran', '/api/ekran/state', '/s/AAAAAAAAAAAAAAAAAAAAAA', '/api/sira/AAAAAAAAAAAAAAAAAAAAAA']) {
    assert.equal((await get(url)).statusCode, 404, url);
  }
});

test('aynı bilgisayardan yerel ağ adresiyle açılınca da izinli', async () => {
  const { networkInterfaces } = await import('node:os');
  const own = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  if (!own) return; // ağ kartı yoksa atla
  assert.equal((await get('/api/staff/setup-needed', own.address)).statusCode, 200);
});

test('IP listesi doğrulama ve eşleşme', () => {
  assert.deepEqual(parseIpList('192.168.1.10, 192.168.1.0/24\n10.0.0.1 192.168.1.10'), ['192.168.1.10', '192.168.1.0/24', '10.0.0.1']);
  assert.deepEqual(parseIpList(''), []);
  assert.throws(() => parseIpList('192.168.1.300'), /Geçersiz/);
  assert.throws(() => parseIpList('ofis-bilgisayari'), /Geçersiz/);
  assert.throws(() => parseIpList('10.0.0.0/4'), /Geçersiz ağ/);
  assert.ok(ipInList('192.168.1.77', ['192.168.1.0/24']));
  assert.ok(ipInList('::ffff:192.168.1.77', ['192.168.1.0/24']));
  assert.ok(!ipInList('192.168.10.1', ['192.168.1.0/24']));
  assert.ok(ipInList('10.1.2.3', ['10.1.2.3/32']));
  assert.ok(!panelAllowed({ remoteAddress: '127.0.0.1', headers: { 'x-real-ip': '1.2.3.4' } }, []).ok);
  assert.ok(isPanelPath('/panel?x=1') && isPanelPath('/api/staff/today') && !isPanelPath('/panelx') && !isPanelPath('/api/public/info'));
});
