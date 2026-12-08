import { randomBytes, createHash } from 'node:crypto';

/** 128 bit rastgele, URL'de kullanılabilir (22 karakter) */
export function newToken() {
  return randomBytes(16).toString('base64url');
}

export function hashToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

export function isTokenShape(t) {
  return typeof t === 'string' && /^[A-Za-z0-9_-]{22}$/.test(t);
}

// Ülke kodları: müşteri formundaki seçici bu listeyi kullanır
export const COUNTRY_CODES = ['90', '993', '7', '998', '994', '996', '992', '380', '375', '995', '49'];

/** Ülke kodu + numara → yalnız rakam (E.164, + olmadan). Geçersizse null */
export function normalizePhone(cc, number) {
  const c = String(cc ?? '').replace(/\D/g, '');
  let n = String(number ?? '').replace(/\D/g, '');
  if (!COUNTRY_CODES.includes(c)) return null;
  if (n.startsWith(c) && n.length > 10) n = n.slice(c.length);
  n = n.replace(/^0+/, '');
  if (c === '90' && !/^5\d{9}$/.test(n)) return null;
  if (n.length < 6 || n.length > 12) return null;
  return c + n;
}
