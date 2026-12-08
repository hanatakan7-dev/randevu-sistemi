// Dil desteği: metinler public/i18n/{tr,ru,tk}.json dosyalarındadır.
import { fillTemplate, pluralText, addDays as addDaysFn } from '/js/format.js';
export const LANGS = ['tr', 'ru', 'tk'];
const LOCALE = { tr: 'tr-TR', ru: 'ru-RU', tk: 'tk-TM' };
const STORE_KEY = 'rs_lang';

let dict = {};
let current = 'tr';
const listeners = new Set();

function readStored() {
  try { return localStorage.getItem(STORE_KEY); } catch { return null; }
}
function writeStored(l) {
  try { localStorage.setItem(STORE_KEY, l); } catch { /* gizli pencere */ }
}

export function detectLang(preferred) {
  const q = new URLSearchParams(location.search).get('lang');
  for (const c of [q, readStored(), preferred, ...(navigator.languages ?? [])]) {
    const l = String(c ?? '').slice(0, 2).toLowerCase();
    if (LANGS.includes(l)) return l;
  }
  return 'tr';
}

export async function setLang(lang, { persist = true } = {}) {
  if (!LANGS.includes(lang)) lang = 'tr';
  const res = await fetch(`/i18n/${lang}.json`, { cache: 'no-cache' });
  dict = await res.json();
  current = lang;
  if (persist) writeStored(lang);
  document.documentElement.lang = lang;
  applyStatic();
  listeners.forEach((f) => f(lang));
  return lang;
}

export const lang = () => current;
export const locale = () => LOCALE[current];
export const onLangChange = (f) => listeners.add(f);

function lookup(key) {
  return key.split('.').reduce((o, k) => (o == null ? o : o[k]), dict);
}

export function t(key, vars = {}) {
  let s = lookup(key);
  if (s == null) return key;
  if (typeof s === 'object') s = s.other ?? '';
  return fillTemplate(s, vars);
}

/** Çoğul: anahtar altında zero/one/few/many/other biçimleri */
export function tp(key, n, vars = {}) {
  const forms = lookup(key);
  if (!forms || typeof forms !== 'object') return t(key, { n, ...vars });
  return pluralText(forms, n, LOCALE[current], vars);
}

/** data-i18n="anahtar", data-i18n-attr="aria-label:anahtar;placeholder:anahtar" */
export function applyStatic(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-attr]').forEach((el) => {
    for (const pair of el.dataset.i18nAttr.split(';')) {
      const [attr, key] = pair.split(':').map((x) => x.trim());
      if (attr && key) el.setAttribute(attr, t(key));
    }
  });
  const title = document.querySelector('meta[name="i18n-title"]')?.content;
  if (title) document.title = t(title);
}

export function formatDay(dateStr, todayStr) {
  if (dateStr === todayStr) return t('common.today');
  if (dateStr === addDays(todayStr, 1)) return t('common.tomorrow');
  return formatDate(dateStr);
}

export const addDays = addDaysFn;

// Tarih biçimi dil dosyasından gelir (Türkmence her tarayıcıda Intl ile desteklenmiyor)
export function formatDate(dateStr, { short = false } = {}) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const months = lookup('common.months') ?? [];
  const weekdays = lookup('common.weekdays') ?? [];
  return t(short ? 'common.dateShort' : 'common.dateLong', { d, month: months[m - 1] ?? m, weekday: weekdays[wd] ?? '' });
}

export { hhmm } from '/js/format.js';

/** Dil seçiciyi bağlar: <div class="langswitch" data-langswitch> */
export function mountLangSwitch(container, onChange) {
  const names = { tr: 'TR', ru: 'RU', tk: 'TM' };
  const full = { tr: 'Türkçe', ru: 'Русский', tk: 'Türkmençe' };
  container.setAttribute('role', 'group');
  container.replaceChildren(...LANGS.map((l) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.lang = l;
    b.textContent = names[l];
    b.setAttribute('aria-label', full[l]);
    b.setAttribute('aria-pressed', String(l === current));
    b.addEventListener('click', async () => {
      if (l === current) return;
      await setLang(l);
      onChange?.(l);
    });
    return b;
  }));
  const sync = () => {
    container.setAttribute('aria-label', t('common.language'));
    container.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.lang === current)));
  };
  onLangChange(sync);
  sync();
}
