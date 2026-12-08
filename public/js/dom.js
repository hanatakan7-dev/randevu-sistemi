// Küçük DOM yardımcıları (innerHTML kullanmadan, XSS'e kapalı)
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'text') el.textContent = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const ICONS = {
  check: 'M5 10.5l3.5 3.5L15 7',
  alert: 'M10 6.5v4.5M10 13.5v.01M8.6 3.2 2.4 14a1.6 1.6 0 0 0 1.4 2.4h12.4a1.6 1.6 0 0 0 1.4-2.4L11.4 3.2a1.6 1.6 0 0 0-2.8 0Z',
  info: 'M10 9v5M10 6.5v.01M10 17.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15Z',
  clock: 'M10 5.5V10l3 2M10 17.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15Z',
  back: 'M12 15l-5-5 5-5',
  next: 'M8 5l5 5-5 5',
  wifiOff: 'M3 3l14 14M7.5 10.6a4 4 0 0 1 2-.9M4.5 7.7A8 8 0 0 1 7 6.3M12.6 6.3A8 8 0 0 1 15.5 7.7M10 15h.01',
  bell: 'M10 3a4.5 4.5 0 0 0-4.5 4.5c0 4.5-2 5.5-2 5.5h13s-2-1-2-5.5A4.5 4.5 0 0 0 10 3ZM8.5 16a1.6 1.6 0 0 0 3 0',
  phone: 'M7 2.5h6a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1ZM9.5 15h1',
  copy: 'M7 7V4.5A1.5 1.5 0 0 1 8.5 3h7A1.5 1.5 0 0 1 17 4.5v7a1.5 1.5 0 0 1-1.5 1.5H13M4.5 7h7A1.5 1.5 0 0 1 13 8.5v7a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 15.5v-7A1.5 1.5 0 0 1 4.5 7Z',
  map: 'M10 17.5s5.5-4.8 5.5-9a5.5 5.5 0 0 0-11 0c0 4.2 5.5 9 5.5 9ZM10 10.2a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6Z',
  x: 'M5 5l10 10M15 5 5 15',
  plus: 'M10 4v12M4 10h12',
  volume: 'M3.5 7.5h3l4-3.5v12l-4-3.5h-3zM13.5 7a4 4 0 0 1 0 6M15.5 5a7 7 0 0 1 0 10',
  logout: 'M8 17H4.5A1.5 1.5 0 0 1 3 15.5v-11A1.5 1.5 0 0 1 4.5 3H8M13 14l4-4-4-4M17 10H8',
  db: 'M10 3c3.6 0 6 1 6 2.3v9.4c0 1.3-2.4 2.3-6 2.3s-6-1-6-2.3V5.3C4 4 6.4 3 10 3ZM4 5.3C4 6.6 6.4 7.6 10 7.6S16 6.6 16 5.3M4 10c0 1.3 2.4 2.3 6 2.3s6-1 6-2.3',
  wa: 'M3.5 16.5l1-3.4A6.8 6.8 0 1 1 7 15.6l-3.5.9ZM7.6 7.3c.2-.4.5-.4.7-.4h.5c.2 0 .4.1.5.4l.6 1.4c0 .2 0 .4-.1.5l-.5.6c-.1.1-.1.3 0 .5.5.9 1.2 1.6 2.2 2.1.2.1.3.1.5 0l.6-.6c.1-.1.3-.2.5-.1l1.4.6c.2.1.3.3.3.5v.4c0 .4-.2.8-.6 1-.5.3-1.2.4-2-.1-1.6-.8-2.9-2-3.7-3.6-.5-.9-.4-1.7-.1-2.2Z',
};

export function icon(name, cls = 'icon') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', cls);
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', ICONS[name] ?? ICONS.info);
  svg.append(p);
  return svg;
}

/** Ekran okuyucuya kibar duyuru (önceden var olan boş bölge) */
export function announce(text) {
  let region = document.getElementById('sr-status');
  if (!region) {
    region = h('div', { id: 'sr-status', role: 'status', class: 'visually-hidden' });
    document.body.append(region);
  }
  region.textContent = '';
  setTimeout(() => { region.textContent = text; }, 50);
}

export function toast(text, { danger = false, ms = 4000 } = {}) {
  let region = document.querySelector('.toast-region');
  if (!region) {
    region = h('div', { class: 'toast-region' });
    document.body.append(region);
  }
  const el = h('div', { class: `toast${danger ? ' toast--danger' : ''}`, role: danger ? 'alert' : 'status' }, text);
  region.append(el);
  setTimeout(() => el.remove(), ms);
}

/** Butona "yükleniyor" durumu verir; metin yerinde kalır */
export async function withBusy(btn, fn) {
  if (btn.dataset.busy) return;
  btn.dataset.busy = '1';
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  const sp = h('span', { class: 'spinner', 'aria-hidden': 'true' });
  btn.prepend(sp);
  try { return await fn(); } finally {
    sp.remove();
    btn.disabled = false;
    btn.removeAttribute('aria-busy');
    delete btn.dataset.busy;
  }
}

/** QR SVG metnini güvenli şekilde DOM'a çevirir (yalnız svg/path/rect) */
export function svgFromString(str) {
  const doc = new DOMParser().parseFromString(str, 'image/svg+xml');
  const svg = doc.documentElement;
  if (svg.nodeName !== 'svg') return h('span');
  svg.querySelectorAll('*').forEach((n) => {
    if (!['path', 'rect'].includes(n.nodeName)) n.remove();
    for (const a of [...n.attributes]) if (a.name.startsWith('on') || a.name.includes('href')) n.removeAttribute(a.name);
  });
  return document.importNode(svg, true);
}
