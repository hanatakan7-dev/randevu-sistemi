import { DEFAULT_SETTINGS } from '../db/seed.js';
import { parseIpList } from '../security/access.js';

export function getSettings(db) {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const out = { ...DEFAULT_SETTINGS };
  for (const r of rows) {
    try { out[r.key] = JSON.parse(r.value); } catch { out[r.key] = r.value; }
  }
  return out;
}

export function setSetting(db, key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value));
}

const int = (min, max) => (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${min}–${max} arası bir tam sayı olmalı`);
  return n;
};
const bool = (v) => v === true || v === 'true' || v === 1 || v === '1';
const str = (max) => (v) => {
  const s = String(v ?? '').trim();
  if (s.length > max) throw new Error(`En fazla ${max} karakter`);
  return s;
};

// Panelden değiştirilebilen ayarlar ve doğrulayıcıları
export const EDITABLE = {
  office_name: str(80),
  office_address: str(200),
  office_whatsapp: (v) => {
    const d = String(v ?? '').replace(/\D/g, '');
    if (d.length < 8 || d.length > 15) throw new Error('Ülke koduyla birlikte 8–15 rakam olmalı');
    return d;
  },
  public_url: (v) => {
    const s = String(v ?? '').trim().replace(/\/+$/, '');
    if (s && !/^https?:\/\/[^\s/]+(\/[^\s]*)?$/.test(s)) throw new Error('http:// ya da https:// ile başlamalı');
    return s;
  },
  per_slot_capacity: int(1, 20),
  allow_tomorrow: bool,
  min_lead_minutes: int(0, 240),
  max_per_phone_per_day: int(1, 10),
  no_show_minutes: int(5, 120),
  auto_cancel_enabled: bool,
  auto_cancel_minutes: int(10, 600),
  session_idle_minutes: int(5, 240),
  panel_allowed_ips: (v) => parseIpList(v),
  wa_mode: (v) => {
    if (!['manual', 'api'].includes(v)) throw new Error('manual ya da api olmalı');
    return v;
  },
};
