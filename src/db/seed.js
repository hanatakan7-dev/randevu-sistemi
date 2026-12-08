// Varsayılan veriler. Sadece eksikse yazılır; panelden yapılan değişikliklerin üstüne yazmaz.

/** Bütün randevular 30 dakikalık sabit saatlerde (09:00, 09:30, ...) */
export const SLOT_MINUTES = 30;

export const DEFAULT_SETTINGS = {
  office_name: 'Örnek Danışmanlık',
  office_address: 'Örnek Mah. Demo Cad. No:1, Şehir (örnek adres)',
  office_whatsapp: '905000000000',
  public_url: '',
  per_slot_capacity: 2,
  allow_tomorrow: true,
  min_lead_minutes: 10,
  max_per_phone_per_day: 2,
  no_show_minutes: 15,
  auto_cancel_enabled: false,
  auto_cancel_minutes: 60,
  auto_cancel_grace_minutes: 15,
  session_idle_minutes: 30,
  wa_mode: 'manual',
  panel_allowed_ips: [],
  backup_last_ok: '',
  backup_last_error: '',
  backup_last_attempt: '',
};

export const DEFAULT_SERVICES = [
  ['Danışmanlık görüşmesi', 'Консультация', 'Maslahat söhbetdeşligi'],
  ['Belge kontrolü', 'Проверка документов', 'Resminamalary barlamak'],
  ['Başvuru desteği', 'Помощь с заявлением', 'Arza goldaw'],
  ['Form doldurma yardımı', 'Помощь в заполнении форм', 'Blank doldurmaga kömek'],
  ['Dosya takibi', 'Сопровождение дела', 'Işi yzarlamak'],
  ['Genel bilgi', 'Общая информация', 'Umumy maglumat'],
];

// Pazartesi–Cumartesi 09:00–19:00 (son randevu 18:30), öğle arası kapalı; Pazar kapalı
export const DEFAULT_HOURS = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
  weekday,
  is_open: weekday === 0 ? 0 : 1,
  open_min: 9 * 60,
  close_min: 19 * 60,
  lunch_start: null,
  lunch_end: null,
}));

// Yer tutucular: {kod} {saat} {tarih} {hizmet} {adres} {ofis}
export const DEFAULT_TEMPLATES = {
  onay: {
    tr: 'Merhaba, {ofis} randevunuz onaylandı.\nKod: {kod}\nSaat: {saat}\nHizmet: {hizmet}\nAdres: {adres}',
    ru: 'Здравствуйте! Ваша запись в {ofis} подтверждена.\nКод: {kod}\nВремя: {saat}\nУслуга: {hizmet}\nАдрес: {adres}',
    tk: 'Salam! {ofis} ofisindäki nobatyňyz tassyklandy.\nKod: {kod}\nSagat: {saat}\nHyzmat: {hizmet}\nSalgy: {adres}',
  },
  hatirlatma: {
    tr: 'Hatırlatma: Bugün saat {saat} randevunuz var.\nKod: {kod}\nAdres: {adres}',
    ru: 'Напоминание: сегодня в {saat} у вас запись.\nКод: {kod}\nАдрес: {adres}',
    tk: 'Ýatlatma: şu gün sagat {saat} nobatyňyz bar.\nKod: {kod}\nSalgy: {adres}',
  },
  yaklasti: {
    tr: 'Randevu saatiniz yaklaştı: {saat}. Kod: {kod}. Adres: {adres}',
    ru: 'Скоро ваша запись: {saat}. Код: {kod}. Адрес: {adres}',
    tk: 'Nobat sagadyňyz ýakynlaşdy: {saat}. Kod: {kod}. Salgy: {adres}',
  },
};

export function seed(db) {
  const insSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) insSetting.run(k, JSON.stringify(v));

  const svcCount = db.prepare('SELECT COUNT(*) AS n FROM services').get().n;
  if (svcCount === 0) {
    const ins = db.prepare('INSERT INTO services (name_tr, name_ru, name_tk, duration, sort) VALUES (?, ?, ?, ?, ?)');
    DEFAULT_SERVICES.forEach(([tr, ru, tk], i) => ins.run(tr, ru, tk, SLOT_MINUTES, i));
  }

  const insHour = db.prepare(`INSERT OR IGNORE INTO working_hours
    (weekday, is_open, open_min, close_min, lunch_start, lunch_end) VALUES (?, ?, ?, ?, ?, ?)`);
  for (const h of DEFAULT_HOURS) insHour.run(h.weekday, h.is_open, h.open_min, h.close_min, h.lunch_start, h.lunch_end);

  const insTpl = db.prepare('INSERT OR IGNORE INTO message_templates (kind, lang, body) VALUES (?, ?, ?)');
  for (const [kind, langs] of Object.entries(DEFAULT_TEMPLATES)) {
    for (const [lang, body] of Object.entries(langs)) insTpl.run(kind, lang, body);
  }
}
