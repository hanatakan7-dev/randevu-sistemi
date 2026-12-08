// Tarayıcıda ve Node testlerinde ortak kullanılan biçimlendirme fonksiyonları (DOM kullanmaz).

const CC = ['993', '998', '994', '996', '992', '380', '375', '995', '90', '49', '7'];

/** Yalnız rakam telefon (ülke koduyla) → okunur biçim. "+90 555 100 00 02" */
export function fmtPhone(p) {
  const d = String(p ?? '').replace(/\D/g, '');
  if (!d) return '';
  if (/^90\d{10}$/.test(d)) return `+90 ${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}`;
  if (/^993\d{8}$/.test(d)) return `+993 ${d.slice(3, 5)} ${d.slice(5, 7)} ${d.slice(7, 9)} ${d.slice(9)}`;
  if (/^7\d{10}$/.test(d)) return `+7 ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9)}`;
  const cc = CC.find((c) => d.startsWith(c));
  return cc ? `+${cc} ${d.slice(cc.length)}` : `+${d}`;
}

/** Dakika → "09:05" */
export function hhmm(min) {
  const m = Number(min);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** "2026-12-31" + 1 → "2027-01-01" */
export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** "{kod} → {masa}" gibi yer tutucuları doldurur; bilinmeyenleri olduğu gibi bırakır */
export function fillTemplate(s, vars = {}) {
  return String(s).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

/**
 * Çoğul metni seçer. forms: { zero?, one, few, many, other }. 0 için "zero" varsa o kullanılır
 * ("Sıradaki sizsiniz"), yoksa dilin çoğul kuralı (Rusça: 1 человек, 2 человека, 5 человек).
 */
export function pluralText(forms, n, locale, vars = {}) {
  const cat = n === 0 && forms.zero ? 'zero' : new Intl.PluralRules(locale).select(n);
  return fillTemplate(forms[cat] ?? forms.other, { ...vars, n });
}

/** Telefon formu: ülke kodu + elle yazılan numara → yalnız rakam (baştaki 0'lar atılır) */
export function joinPhone(cc, number) {
  const n = String(number ?? '').replace(/\D/g, '').replace(/^0+/, '');
  return n ? `${String(cc).replace(/\D/g, '')}${n}` : '';
}
