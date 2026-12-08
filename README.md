# Randevu Sistemi · Same-Day Appointment System

[Türkçe](#türkçe) · [English](#english)

> Bir danışmanlık ofisi için geliştirilmiş, aynı gün randevu sistemi. Portföy amacıyla yayınlanmıştır.
> Bu depodaki bütün isimler, telefon numaraları ve adresler **uydurmadır**.
>
> A same-day appointment system built for a consultancy office, published as a portfolio project.
> All names, phone numbers and addresses in this repository are **fictional**.

---

## Türkçe

### Ne yapar?

Müşteri telefonundan hizmetini ve boş bir saati seçip birkaç saniyede randevu alır. Personel tek bir panelden
günün randevularını yönetir, müşterilere onay ve hatırlatma mesajlarını WhatsApp üzerinden gönderir. Sistem tek
bir bilgisayarda çalışır, kurulum gerektiren bir veritabanı sunucusu yoktur (SQLite).

### Özellikler

- **Aynı gün randevu:** bugün ve (isteğe bağlı) yarın için 30 dakikalık saatler; en az 10 dk önceden.
- **Saat başına kapasite:** her saate ayarlanabilir sayıda müşteri (varsayılan 2). Dolan saat herkeste anında
  "dolu" görünür; aynı anda gelen isteklerde bile fazla rezervasyon veritabanı kuralıyla engellenir.
- **Canlı güncelleme (SSE):** bir randevu alınınca, iptal edilince ya da saati değişince açık olan bütün müşteri
  sayfaları ve personel paneli yenilemeden güncellenir.
- **WhatsApp bildirimleri:** onay, hatırlatma ve "saatiniz yaklaştı" mesajları müşterinin dilinde hazırlanır.
  Manuel mod (`wa.me` bağlantıları) ya da **WhatsApp Cloud API** modu.
- **"Randevum" sayfası:** müşteriye kişisel, tahmin edilemez bir bağlantı verilir; randevusunu görür, iptal eder
  ya da saatini değiştirir.
- **Üç dil:** Türkçe, Rusça, Türkmence (müşteri sayfaları ve mesaj şablonları).
- **Personel paneli:** bugünün randevuları, durum takibi (bekliyor → geldi → tamamlandı / gelmedi / iptal),
  gecikme uyarısı, gün sonu raporu, işlem kaydı, ayarlar (çalışma saatleri, tatiller, hizmetler, şablonlar).
- **Güvenlik:** scrypt ile saklanan şifreler, hatalı girişte kilit, oturum zaman aşımı, IP başına hız sınırı,
  panel yalnız yerel bilgisayar ve izinli IP'lerden, sıkı CSP başlıkları, müşteri bağlantılarının yalnız hash'i.
- **Kişisel veri en azda:** müşteriden yalnız ad, telefon ve hizmet alınır; KVKK onay kutusu.
- **Otomatik yedekleme:** saatlik veritabanı yedeği, 30 günlük saklama, hata olursa panelde uyarı.

### Kullanılan teknolojiler

| Katman | Teknoloji |
|---|---|
| Sunucu | Node.js 24, Fastify 5 |
| Veritabanı | SQLite (`node:sqlite`, Node'a gömülü) |
| Arayüz | Saf HTML, CSS, JavaScript (framework yok), tasarım token'ları |
| Canlı akış | Server-Sent Events |
| Bildirim | WhatsApp Cloud API / `wa.me` |
| Test | `node:test`, Playwright (ekran görüntüsü ve taşma kontrolü) |

### Kurulum

Gereksinim: [Node.js](https://nodejs.org) **24** veya üstü.

```bash
git clone https://github.com/hanatakan7-dev/randevu-sistemi.git
cd randevu-sistemi
npm install
cp .env.example .env        # Windows: copy .env.example .env
npm start
```

- Müşteri sayfası: <http://localhost:3000/>
- Personel paneli: <http://localhost:3000/panel> (ilk açılışta yönetici hesabını oluşturun; şifre en az 12
  karakter, harf ve rakam içermeli)

Windows'ta `baslat.bat` dosyasına çift tıklamak da yeterlidir: paketleri kurar, `.env` oluşturur ve sunucuyu açar.

**Demo verisiyle denemek için:**

```bash
npm run demo
```

Ayrı bir demo veritabanına (`data/demo.db`) sahte randevular yazar ve sunucuyu açar.
Panel girişi: `demo` / `Ornek-Parola-2026` (`.env` içindeki `DEMO_USERNAME` ve `DEMO_PASSWORD` ile değiştirilebilir).

**Diğer komutlar:**

- `npm test`: bütün testler
- `npm run dev`: dosya değişince yeniden başlayan geliştirme sunucusu
- `npm run screenshots`: ekran görüntülerini geçici bir veritabanıyla yeniden üretir
  (önce `npx playwright install chromium`)

**WhatsApp Cloud API (isteğe bağlı):** `.env` içine `WA_TOKEN`, `WA_PHONE_ID`, `WA_VERIFY_TOKEN` ve
`WA_APP_SECRET` değerlerini yazın, sonra panelde *Ayarlar > WhatsApp* bölümünden API modunu seçin. Boş
bırakılırsa sistem manuel modda çalışır.

### Ekran görüntüleri

<!-- Yer tutucular: istediğiniz görselleri docs/ekranlar/ altından seçin ya da kendi görsellerinizle değiştirin. -->

| Müşteri: hizmet seçimi | Müşteri: saat seçimi | Müşteri: onay |
|---|---|---|
| ![Hizmet seçimi](docs/ekranlar/01-hizmet-tel-tr.png) | ![Saat seçimi](docs/ekranlar/02-saat-tel-tr.png) | ![Onay](docs/ekranlar/04-onay-tel-tr.png) |

| Personel paneli: bugün | Ayarlar |
|---|---|
| ![Panel](docs/ekranlar/08-panel-bugun-masaustu.png) | ![Ayarlar](docs/ekranlar/10-ayarlar-saatler-masaustu.png) |

### Proje yapısı

```
src/
  server.js      sunucu, güvenlik başlıkları, panel erişim kuralı, zamanlanmış işler
  config.js      .env okuma
  db/            şema, sürüm geçişleri, varsayılan ayarlar (seed)
  domain/        iş kuralları: saatler, kapasite, randevular, mesajlar
  routes/        müşteri ve personel API'leri
  security/      kimlik doğrulama, erişim, hız sınırı, işlem kaydı
  whatsapp/      manuel / Cloud API adaptörü
public/          HTML, CSS, JS, dil dosyaları (tr, ru, tk)
tests/           node:test testleri
scripts/         demo verisi, ekran görüntüleri
docs/            tasarım sistemi, ekran görüntüleri
```

---

## English

### What it does

Customers pick a service and a free time slot on their phone and book in seconds. Staff manage the day's
appointments from a single panel and send confirmations and reminders over WhatsApp. The whole system runs on one
computer with no database server to install (SQLite).

### Features

- **Same-day booking:** 30-minute slots for today and (optionally) tomorrow, with a minimum lead time.
- **Per-slot capacity:** a configurable number of customers per slot (default 2). Full slots turn "full" for
  everyone instantly; overbooking is prevented by a database constraint, even under concurrent requests.
- **Live updates (SSE):** booking, cancelling or rescheduling updates every open customer page and the staff panel
  without a reload.
- **WhatsApp notifications:** confirmation, reminder and "your appointment is coming up" messages in the
  customer's language. Manual mode (`wa.me` links) or **WhatsApp Cloud API** mode.
- **"My appointment" page:** each customer gets a private, unguessable link to view, cancel or reschedule.
- **Three languages:** Turkish, Russian and Turkmen (customer pages and message templates).
- **Staff panel:** today's appointments, status tracking (waiting → arrived → done / no-show / cancelled), late
  alerts, end-of-day report, audit log and settings (hours, holidays, services, templates).
- **Security:** scrypt password hashing, login lockout, session timeout, per-IP rate limiting, panel restricted to
  the local machine and allow-listed IPs, strict CSP headers, only hashes of customer links stored.
- **Minimal personal data:** only name, phone and service are collected, with a consent checkbox.
- **Automatic backups:** hourly database backup, 30-day retention, alert in the panel on failure.

### Tech stack

| Layer | Technology |
|---|---|
| Server | Node.js 24, Fastify 5 |
| Database | SQLite (`node:sqlite`, built into Node) |
| Frontend | Plain HTML, CSS and JavaScript (no framework), design tokens |
| Real-time | Server-Sent Events |
| Notifications | WhatsApp Cloud API / `wa.me` |
| Testing | `node:test`, Playwright (screenshots and overflow checks) |

### Getting started

Requirement: [Node.js](https://nodejs.org) **24** or newer.

```bash
git clone https://github.com/hanatakan7-dev/randevu-sistemi.git
cd randevu-sistemi
npm install
cp .env.example .env        # Windows: copy .env.example .env
npm start
```

- Customer page: <http://localhost:3000/>
- Staff panel: <http://localhost:3000/panel> (create the admin account on first run; the password must be at
  least 12 characters and contain letters and digits)

On Windows you can simply double-click `baslat.bat`: it installs packages, creates `.env` and starts the server.

**Try it with demo data:**

```bash
npm run demo
```

This writes fictional appointments to a separate demo database (`data/demo.db`) and starts the server.
Panel login: `demo` / `Ornek-Parola-2026` (override with `DEMO_USERNAME` and `DEMO_PASSWORD` in `.env`).

**Other commands:**

- `npm test`: run all tests
- `npm run dev`: development server that restarts on file changes
- `npm run screenshots`: regenerate screenshots against a temporary database
  (run `npx playwright install chromium` first)

**WhatsApp Cloud API (optional):** set `WA_TOKEN`, `WA_PHONE_ID`, `WA_VERIFY_TOKEN` and `WA_APP_SECRET` in
`.env`, then choose API mode under *Settings > WhatsApp* in the panel. If left empty, the system runs in
manual mode.

### Screenshots

<!-- Placeholders: pick any images from docs/ekranlar/ or replace them with your own. -->

| Customer: service | Customer: time slot | Customer: confirmation |
|---|---|---|
| ![Service](docs/ekranlar/01-hizmet-tel-tr.png) | ![Time slot](docs/ekranlar/02-saat-tel-tr.png) | ![Confirmation](docs/ekranlar/04-onay-tel-tr.png) |

| Staff panel: today | Settings |
|---|---|
| ![Panel](docs/ekranlar/08-panel-bugun-masaustu.png) | ![Settings](docs/ekranlar/10-ayarlar-saatler-masaustu.png) |

---

© 2026 Atakan. Tüm hakları saklıdır / All rights reserved.
