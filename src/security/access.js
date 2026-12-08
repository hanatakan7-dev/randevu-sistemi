// Personel paneli erişim kuralı:
//  - Varsayılan: yalnız bu bilgisayar (localhost).
//  - Ayarlardaki izinli IP listesi (tek IP ya da IPv4 CIDR, ör. 192.168.1.0/24) ek olarak açılabilir.
//  - Cloudflare Tunnel / ters vekil üzerinden gelen istekler HER ZAMAN reddedilir. cloudflared aynı
//    bilgisayardan (127.0.0.1) bağlandığı için yalnız IP'ye bakmak yetmez; vekil başlıkları da kontrol edilir.
import { isIP } from 'node:net';
import { networkInterfaces } from 'node:os';

const PROXY_HEADERS = ['cf-connecting-ip', 'cf-ray', 'cf-visitor', 'cdn-loop', 'x-forwarded-for', 'x-forwarded-host', 'x-real-ip', 'forwarded'];

export function normalizeIp(ip) {
  const s = String(ip ?? '').trim();
  return s.startsWith('::ffff:') && isIP(s.slice(7)) === 4 ? s.slice(7) : s;
}

export function isLoopback(ip) {
  const n = normalizeIp(ip);
  return n === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(n);
}

export function viaProxy(headers) {
  return PROXY_HEADERS.some((h) => headers[h] != null && headers[h] !== '');
}

function ipv4ToInt(ip) {
  return ip.split('.').reduce((acc, o) => (acc << 8) + Number(o), 0) >>> 0;
}

/** "192.168.1.10" ya da "192.168.1.0/24" ya da IPv6 tam adres */
export function parseIpEntry(entry) {
  const e = String(entry).trim();
  if (!e) return null;
  const m = /^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/.exec(e);
  if (m) {
    const bits = Number(m[2]);
    if (isIP(m[1]) !== 4 || bits < 8 || bits > 32) throw new Error(`Geçersiz ağ: ${e} (ör. 192.168.1.0/24)`);
    return e;
  }
  if (isIP(e)) return normalizeIp(e);
  throw new Error(`Geçersiz IP adresi: ${e}`);
}

/** Virgül, boşluk ya da satırla ayrılmış liste → doğrulanmış dizi */
export function parseIpList(value) {
  const parts = Array.isArray(value) ? value : String(value ?? '').split(/[\s,;]+/);
  const out = [];
  for (const p of parts) {
    const v = parseIpEntry(p);
    if (v && !out.includes(v)) out.push(v);
  }
  if (out.length > 50) throw new Error('En fazla 50 kayıt');
  return out;
}

export function ipInList(ip, list) {
  const n = normalizeIp(ip);
  for (const entry of list ?? []) {
    if (entry.includes('/')) {
      if (isIP(n) !== 4) continue;
      const [net, bits] = entry.split('/');
      const mask = Number(bits) === 32 ? 0xffffffff : (~((1 << (32 - Number(bits))) - 1)) >>> 0;
      if ((ipv4ToInt(n) & mask) === (ipv4ToInt(net) & mask)) return true;
    } else if (entry === n) return true;
  }
  return false;
}

/**
 * @param remoteAddress  TCP bağlantısının gerçek adresi (req.socket.remoteAddress; X-Forwarded-For değil)
 */
/** Bu bilgisayarın kendi ağ adresleri (panel aynı bilgisayarda 192.168.x.x adresiyle açılırsa) */
function ownAddresses() {
  return Object.values(networkInterfaces()).flat().filter(Boolean).map((i) => normalizeIp(i.address));
}

export function panelAllowed({ remoteAddress, headers }, allowedList) {
  if (viaProxy(headers)) return { ok: false, reason: 'proxy' };
  if (isLoopback(remoteAddress)) return { ok: true };
  if (ownAddresses().includes(normalizeIp(remoteAddress))) return { ok: true };
  if (ipInList(remoteAddress, allowedList)) return { ok: true };
  return { ok: false, reason: 'ip' };
}

/**
 * Yönlendirici yolu çözdükten sonra eşleştirdiği için kontrol de çözülmüş, sadeleştirilmiş ve küçük
 * harfli yol üzerinde yapılır: "/%70anel", "//panel", "/Panel", "/x/../panel" hepsi "/panel" sayılır.
 */
export function normalizePath(url) {
  let p = String(url).split(/[?#]/)[0];
  for (let i = 0; i < 3; i++) {
    try {
      const d = decodeURIComponent(p);
      if (d === p) break;
      p = d;
    } catch { break; }
  }
  p = p.replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  const out = [];
  for (const seg of p.split('/')) {
    if (seg === '..') out.pop();
    else if (seg !== '.' && seg !== '') out.push(seg);
  }
  return `/${out.join('/')}`.toLowerCase();
}

export function isPanelPath(url) {
  const path = normalizePath(url);
  return path === '/panel' || path.startsWith('/panel/') || path === '/api/staff' || path.startsWith('/api/staff/');
}
