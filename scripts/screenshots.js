// Ekran görüntüleri ve otomatik taşma kontrolü.
// Kullanım: npm run screenshots   (geçici veritabanıyla ayrı bir sunucu açar, gerçek verilere dokunmaz)
// İsteğe bağlı: npm run screenshots -- 08   → yalnız adı "08" ile başlayan ekranlar
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { ROOT } from '../src/config.js';
import { openDb } from '../src/db/index.js';
import { setClock } from '../src/domain/clock.js';
import * as A from '../src/domain/appointments.js';
import { createUser } from '../src/security/auth.js';

const NOW = '2026-12-01T10:20:00+03:00'; // Salı 10:20
const PORT = 3999;
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = join(ROOT, 'docs', 'ekranlar');
const ONLY = process.argv[2] ?? null;

const VIEWPORTS = {
  tel: { width: 375, height: 812, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  tablet: { width: 768, height: 1024, isMobile: true, hasTouch: true, deviceScaleFactor: 1 },
  masaustu: { width: 1920, height: 1080, deviceScaleFactor: 1 },
};

// ---- Deneme verisi (her saate 2 randevu) ----
const tmp = mkdtempSync(join(tmpdir(), 'rs-ekran-'));
const dbFile = join(tmp, 'demo.db');
const db = openDb(dbFile);
setClock('2026-12-01T08:00:00+03:00');
const m = (h, mm = 0) => h * 60 + mm;
let ph = 0;
const mk = (start, name, lang, serviceId = 1, date = '2026-12-01') => A.createOnline(db, {
  serviceId, date, start, name, phone: `9055510${String(++ph).padStart(5, '0')}`, lang, kvkk: true,
});
const r = {
  a1: mk(m(9), 'Aýna Demo', 'tk', 1),
  a2: mk(m(9), 'Демо Клиент', 'ru', 3),
  a3: mk(m(10), 'Gülşat Örnek', 'tk', 4),
  a4: mk(m(10), 'Ahmet Örnek', 'tr', 6), // 10:00 dolu
  a5: mk(m(10, 30), 'Тест Клиентов', 'ru', 5), // 10:30 bir yer boş
  a6: mk(m(11), 'Merjen Demo', 'tk', 1),
  a7: mk(m(11), 'Ivan Testov', 'ru', 2), // 11:00 dolu
  a8: mk(m(14), 'Oguljan Örnek', 'tk', 2),
  a9: mk(m(15, 30), 'Elif Örnek', 'tr', 3),
  a10: mk(m(16), 'Uzynatly Demo-Müşderiýewa-Synagmämmedowa', 'tk', 6),
  a11: mk(m(17), 'İptal Edecek', 'tr', 3),
  y1: mk(m(9, 30), 'Yarın Gelecek', 'tr', 1, '2026-12-02'),
};
setClock('2026-12-01T08:55:00+03:00');
A.setStatus(db, r.a1.appt.id, 'geldi');
A.confirmWhatsApp(db, r.a1.appt.id);
setClock('2026-12-01T09:30:00+03:00');
A.setStatus(db, r.a1.appt.id, 'tamamlandi');
setClock('2026-12-01T09:20:00+03:00');
A.setStatus(db, r.a2.appt.id, 'gelmedi');
setClock('2026-12-01T09:55:00+03:00');
A.setStatus(db, r.a3.appt.id, 'geldi');
A.confirmWhatsApp(db, r.a3.appt.id);
A.cancelByCustomer(db, r.a11.manageToken);
createUser(db, { username: 'yonetici', password: 'Ornek-Parola-2026', isAdmin: true });
db.close();

const tokens = {
  randevum: r.a6.manageToken, // 11:00, düzenlenebilir
  iptal: r.a11.manageToken,
  tamam: r.a1.manageToken,
};

// ---- Sunucu ----
const server = spawn(process.execPath, ['src/server.js'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DB_FILE: dbFile, BACKUP_DIR: join(tmp, 'yedek'), FAKE_NOW: NOW, NO_JOBS: '1', RATE_LIMIT_DISABLED: '1', PUBLIC_URL: 'https://randevu.ornekofis.com' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stderr.on('data', (d) => process.stderr.write(d));
await new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error('sunucu açılmadı')), 15000);
  server.stdout.on('data', (d) => { if (String(d).includes('çalışıyor')) { clearTimeout(t); res(); } });
});

/** Başka bir müşteri gibi API'den randevu alır (canlı güncelleme ekranları için) */
let otherPhone = 0;
async function bookAsOther(start, date = '2026-12-01') {
  const res = await fetch(`${BASE}/api/public/appointments`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ serviceId: 2, date, start, name: 'Başka Müşteri', cc: '90', phone: `55590${String(++otherPhone).padStart(5, '0')}`, lang: 'tr', kvkk: true }),
  });
  return res.json();
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const report = [];

async function check(page, name) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const problems = [];
    const txt = document.body.innerText;
    const words = txt.split(/\s+/);
    for (const bad of ['null', 'undefined', 'NaN']) if (words.includes(bad)) problems.push(`metinde "${bad}" görünüyor`);
    if (txt.includes('[object Object]')) problems.push('metinde "[object Object]" görünüyor');
    const ph = txt.match(/\{\w+\}/g);
    if (ph) problems.push(`doldurulmamış yer tutucu: ${ph.join(', ')}`);
    if (document.documentElement.scrollWidth > vw + 1) problems.push(`yatay kaydırma: sayfa ${document.documentElement.scrollWidth}px > ${vw}px`);
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || el.closest('[hidden]')) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > vw + 1 && cs.position !== 'fixed' && !el.closest('.table-wrap, .nav, .settings__nav, .visually-hidden, .skip-link')) {
        problems.push(`taşma: <${el.tagName.toLowerCase()} class="${el.className}"> sağ kenar ${Math.round(r.right)}px`);
      }
      // Metin kesilmesi (ellipsis kullanılmayan yerlerde)
      if ((cs.overflow === 'hidden' || cs.overflowX === 'hidden') && el.scrollWidth > el.clientWidth + 1 && cs.textOverflow !== 'ellipsis' && !el.classList.contains('visually-hidden') && !el.closest('.visually-hidden') && el.children.length === 0) {
        problems.push(`kesilme: <${el.tagName.toLowerCase()} class="${el.className}"> "${el.textContent.trim().slice(0, 40)}"`);
      }
    }
    // Dokunma alanı (telefonda): 24px altı tıklanabilirler
    if (vw < 800) {
      for (const el of document.querySelectorAll('button, a[href], input, select, summary, textarea')) {
        if (el.closest('[hidden], .visually-hidden, .skip-link')) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0) continue;
        if ((r.height < 24 || r.width < 24) && el.type !== 'checkbox' && el.type !== 'radio') problems.push(`küçük hedef: <${el.tagName.toLowerCase()}> "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)}" ${Math.round(r.width)}×${Math.round(r.height)}`);
      }
    }
    return [...new Set(problems)].slice(0, 15);
  }).then((problems) => { report.push({ name, problems }); });
}

async function shot(name, vpName, url, { lang, before, full = true, colorScheme, headers } = {}) {
  if (ONLY && !name.startsWith(ONLY)) return;
  const ctx = await browser.newContext({ viewport: { width: VIEWPORTS[vpName].width, height: VIEWPORTS[vpName].height }, deviceScaleFactor: VIEWPORTS[vpName].deviceScaleFactor, isMobile: VIEWPORTS[vpName].isMobile, hasTouch: VIEWPORTS[vpName].hasTouch, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme, reducedMotion: 'reduce', extraHTTPHeaders: headers });
  if (lang) await ctx.addInitScript((l) => { try { localStorage.setItem('rs_lang', l); } catch { /* */ } }, lang);
  if ((name.includes('panel') || name.includes('ayarlar')) && !name.includes('giris') && !headers) {
    const lr = await ctx.request.post(`${BASE}/api/staff/login`, { data: { username: 'yonetici', password: 'Ornek-Parola-2026' } });
    if (!lr.ok()) console.error('giriş başarısız', lr.status(), await lr.text());
  }
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource.*(404|401|403)/.test(m.text())) errors.push(m.text()); });
  await page.goto(BASE + url, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  if (before) {
    try { await before(page); } catch (e) {
      const first = e.message.split('\n')[0];
      const body = (await page.locator('body').innerText()).slice(0, 300).replace(/\n+/g, ' | ');
      console.error(`\n[${name}/${vpName}] ${page.url()} ${first}\n  sayfa: ${body}\n  hatalar: ${errors.join(' ; ')}`);
      report.push({ name: `${name}-${vpName}`, problems: [`adım başarısız: ${first}`] });
      await ctx.close();
      return;
    }
  }
  await page.waitForTimeout(250);
  const file = `${name}-${vpName}${lang ? `-${lang}` : ''}.png`;
  await page.screenshot({ path: join(OUT, file), fullPage: full });
  await check(page, file);
  if (errors.length) report.find((r) => r.name === file).problems.push(...errors.map((e) => `konsol: ${e}`));
  await ctx.close();
}

const L3 = ['tr', 'ru', 'tk'];
const VP3 = ['tel', 'tablet', 'masaustu'];
const langsFor = (vp) => (vp === 'tel' ? L3 : ['tr']);

// 1) Hizmet seçimi
for (const vp of VP3) for (const lang of langsFor(vp)) await shot('01-hizmet', vp, '/', { lang });
// 2) Saat seçimi: 10:00 ve 11:00 dolu, 10:30'da 1 randevu var ama hâlâ seçilebilir
for (const vp of VP3) for (const lang of langsFor(vp)) {
  await shot('02-saat', vp, '/', { lang, before: async (p) => { await p.locator('.choice').first().click(); await p.waitForSelector('.slot'); await p.locator('.slot:not([disabled])').first().click(); } });
}
// 2b) Canlı: müşteri 12:00'ı seçmişken iki başka müşteri aynı saati alır → seçim kalkar, uyarı çıkar, saat "dolu" olur
for (const lang of L3) {
  await shot('02-saat-canli-doldu', 'tel', '/', {
    lang,
    before: async (p) => {
      await p.locator('.choice').nth(2).click();
      await p.waitForSelector('.slot');
      const t = lang === 'tr' ? m(12) : lang === 'ru' ? m(12, 30) : m(13);
      await p.locator('.slot', { hasText: `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}` }).click();
      await bookAsOther(t);
      await bookAsOther(t);
      await p.waitForSelector('.live-notice', { timeout: 5000 });
    },
  });
}
// 3) Bilgiler + hata durumu
for (const vp of VP3) for (const lang of langsFor(vp)) {
  await shot('03-bilgiler-hata', vp, '/', {
    lang,
    before: async (p) => {
      await p.locator('.choice').nth(4).click();
      await p.waitForSelector('.slot');
      await p.locator('.slot:not([disabled])').last().click();
      await p.locator('.actions .btn--primary').click();
      await p.fill('#f-name', 'Aýna');
      await p.fill('#f-phone', '12');
      await p.locator('form button[type=submit]').click();
    },
  });
}
// 4) Onay ekranı (gerçek randevu alır)
let phoneSeq = 10;
for (const vp of VP3) for (const lang of langsFor(vp)) {
  await shot('04-onay', vp, '/', {
    lang,
    before: async (p) => {
      await p.locator('.choice').last().click();
      await p.waitForSelector('.slot');
      await p.locator('.slot:not([disabled])').last().click();
      await p.locator('.actions .btn--primary').click();
      await p.fill('#f-name', lang === 'ru' ? 'Айгуль Демо' : lang === 'tk' ? 'Aýna Demo' : 'Ayşe Örnek');
      await p.fill('#f-phone', `55520${String(phoneSeq++).padStart(5, '0')}`);
      await p.check('#f-kvkk');
      await p.locator('form button[type=submit]').click();
      await p.waitForSelector('.codebox__code');
    },
  });
}
// 5) Randevum
for (const vp of VP3) for (const lang of langsFor(vp)) await shot('05-randevum', vp, `/r/${tokens.randevum}`, { lang });
await shot('05-randevum-saat-degistir', 'tel', `/r/${tokens.randevum}`, { lang: 'ru', before: async (p) => { await p.locator('#app .btn--primary').first().click(); await p.waitForSelector('.slot'); } });
await shot('05-randevum-iptal-onayi', 'tel', `/r/${tokens.randevum}`, { lang: 'tk', full: false, before: async (p) => { await p.locator('#app .btn--danger').click(); await p.waitForSelector('dialog[open]'); } });
for (const lang of L3) await shot('05-randevum-iptal-edildi', 'tel', `/r/${tokens.iptal}`, { lang });
await shot('05-randevum-tamamlandi', 'tel', `/r/${tokens.tamam}`, { lang: 'tr' });
await shot('05-randevum-gecersiz', 'tel', '/r/AAAAAAAAAAAAAAAAAAAAAA', { lang: 'tr' });
await shot('06-cevrimdisi', 'tel', '/', { lang: 'tr', before: async (p) => { await p.locator('.choice').first().click(); await p.waitForSelector('.slot'); await p.context().setOffline(true); await p.evaluate(() => window.dispatchEvent(new Event('offline'))); await p.waitForTimeout(300); } });

// 7) Panel girişi ve erişim
for (const vp of VP3) await shot('07-panel-giris', vp, '/panel/giris');
await shot('07-panel-giris-hata', 'tel', '/panel/giris', { before: async (p) => { await p.fill('#username', 'yonetici'); await p.fill('#password', 'yanlis-sifre'); await p.click('#submit'); await p.waitForSelector('.notice'); } });
await shot('07-panel-erisim-yok', 'tel', '/panel', { headers: { 'cf-connecting-ip': '203.0.113.5' } });
// 8) Panel: bugün
for (const vp of VP3) await shot('08-panel-bugun', vp, '/panel#bugun', { before: (p) => p.waitForSelector('.appt') });
await shot('08-panel-bugun-tumu', 'masaustu', '/panel#bugun', { before: async (p) => { await p.waitForSelector('.appt'); await p.getByRole('button', { name: /Tümü/ }).click(); } });
await shot('08-panel-wa-menu', 'masaustu', '/panel#bugun', { full: false, before: async (p) => { await p.waitForSelector('.appt'); await p.locator('.appt details.menu summary.btn--wa').first().click(); } });
// 8b) Canlı: panel açıkken müşteri randevu alır → bildirim ve vurgulu yeni satır
await shot('08-panel-canli-bildirim', 'masaustu', '/panel#bugun', {
  full: false,
  before: async (p) => {
    await p.waitForSelector('.appt');
    await bookAsOther(m(14, 30));
    await p.waitForSelector('.toast', { timeout: 5000 });
    await p.waitForSelector('.appt.is-new', { timeout: 5000 });
  },
});
// 10) Ayarlar
for (const tab of ['genel', 'kurallar', 'saatler', 'kapali', 'hizmetler', 'sablonlar', 'whatsapp', 'erisim', 'guvenlik', 'yedek']) {
  for (const vp of (['kurallar', 'saatler', 'hizmetler'].includes(tab) ? VP3 : ['masaustu'])) await shot(`10-ayarlar-${tab}`, vp, `/panel#ayarlar/${tab}`, { before: (p) => p.waitForSelector('.section') });
}
for (const vp of VP3) await shot('11-panel-ozet', vp, '/panel#ozet', { before: (p) => p.waitForSelector('.tile') });
await shot('12-panel-kayitlar', 'masaustu', '/panel#kayitlar', { before: (p) => p.waitForSelector('.table') });
await shot('14-yazi-testi', 'masaustu', '/yazi-testi');
await shot('14-yazi-testi', 'tel', '/yazi-testi');

await browser.close();
server.kill();
await new Promise((res) => server.once('exit', res));
try { rmSync(tmp, { recursive: true, force: true }); } catch { /* Windows dosyayı geç bırakabilir */ }

writeFileSync(join(OUT, '_kontrol.json'), JSON.stringify(report, null, 2));
// Şablon ekranındaki "{kod}" gibi yer tutucu listesi kasıtlıdır
const bad = report.filter((x) => x.problems.some((pr) => !(x.name.startsWith('10-ayarlar-sablonlar') && pr.startsWith('doldurulmamış'))));
console.log(`\n${report.length} ekran görüntüsü alındı → docs/ekranlar/`);
if (bad.length) {
  console.log(`\nSorun bulunan ${bad.length} ekran:`);
  for (const b of bad) console.log(`- ${b.name}\n    ${b.problems.join('\n    ')}`);
} else console.log('Otomatik kontrolde taşma, kesilme, küçük hedef veya konsol hatası bulunmadı.');
