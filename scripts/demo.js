// Demo modu: gerçek veri olmadan denemek için ayrı bir veritabanına sahte randevular yazar ve sunucuyu açar.
// Kullanım: npm run demo
// Gerçek veritabanına (DB_FILE) dokunmaz; demo verisi DEMO_DB_FILE'a (varsayılan data/demo.db) yazılır.
// Bütün isimler ve telefon numaraları uydurmadır.
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { ROOT } from '../src/config.js';
import { openDb } from '../src/db/index.js';
import { now, addDays } from '../src/domain/clock.js';
import * as A from '../src/domain/appointments.js';
import { createUser } from '../src/security/auth.js';

const dbFile = resolve(ROOT, process.env.DEMO_DB_FILE || 'data/demo.db');
const username = process.env.DEMO_USERNAME || 'demo';
const password = process.env.DEMO_PASSWORD || 'Ornek-Parola-2026';

const FAKE_PEOPLE = [
  ['Ayşe Örnek', 'tr'], ['Демо Клиент', 'ru'], ['Aýna Demo', 'tk'], ['Ahmet Örnek', 'tr'],
  ['Тест Клиентов', 'ru'], ['Merjen Demo', 'tk'], ['Elif Örnek', 'tr'], ['Ivan Testov', 'ru'],
  ['Oguljan Örnek', 'tk'], ['Mehmet Deneme', 'tr'], ['Gülşat Örnek', 'tk'], ['Пётр Пример', 'ru'],
];

const db = openDb(dbFile);
const existing = db.prepare('SELECT COUNT(*) AS n FROM appointments').get().n;

if (existing === 0) {
  const today = now().date;
  const services = db.prepare('SELECT id FROM services WHERE active = 1 ORDER BY sort').all().map((s) => s.id);
  let created = 0;
  let phoneSeq = 0;
  // Bugün ve yarın için 09:00–18:30 arası saatleri sırayla dene; dolu/geçmiş/kapalı saatler atlanır
  for (const date of [today, addDays(today, 1)]) {
    for (let start = 9 * 60; start <= 18 * 60 + 30 && created < FAKE_PEOPLE.length; start += 30) {
      const [name, lang] = FAKE_PEOPLE[created];
      try {
        A.createOnline(db, {
          serviceId: services[created % services.length],
          date, start, name, lang, kvkk: true,
          phone: `90555000${String(++phoneSeq).padStart(4, '0')}`, // uydurma numara
        });
        created++;
      } catch { /* saat uygun değil, sonrakine geç */ }
    }
  }
  console.log(`  Demo: ${created} sahte randevu oluşturuldu.`);
} else {
  console.log(`  Demo: veritabanında zaten ${existing} randevu var, yeni veri eklenmedi.`);
}

const u = createUser(db, { username, password, isAdmin: true });
if (u.error && u.error !== 'username_taken') console.error(`  Demo kullanıcısı oluşturulamadı: ${u.error}`);
db.close();

console.log(`  Demo panel girişi: ${username} / ${password}  (yalnız bu bilgisayardan: /panel)`);
console.log(`  Demo veritabanı : ${dbFile}\n`);

const server = spawn(process.execPath, ['src/server.js'], {
  cwd: ROOT,
  env: { ...process.env, DB_FILE: dbFile, BACKUP_DIR: resolve(ROOT, 'data', 'demo-yedek') },
  stdio: 'inherit',
});
server.on('exit', (code) => process.exit(code ?? 0));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.kill(sig));
