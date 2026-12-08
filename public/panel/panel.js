import { api as rawApi, setCsrf, liveStream } from '/js/api.js';
import { h, icon, toast, withBusy, announce } from '/js/dom.js';
import { fmtPhone, hhmm, addDays } from '/js/format.js';

const $ = (id) => document.getElementById(id);
const viewEl = $('view');
const dlg = $('dlg');

const S = {
  me: null,
  view: 'bugun',
  today: null,
  date: null,
  filter: 'aktif',
  services: [],
  settings: null,
  settingsTab: 'genel',
  summaryDate: null,
  audit: [],
  auditDone: false,
  loadError: null,
};

const STATUS = {
  bekliyor: ['Bekliyor', 'info'],
  geldi: ['Geldi', 'warning'],
  tamamlandi: ['Tamamlandı', 'success'],
  gelmedi: ['Gelmedi', 'danger'],
  iptal: ['İptal', 'danger'],
};
const LANG_LABEL = { tr: 'TR', ru: 'RU', tk: 'TM' };
const MSG_LABEL = { onay: 'Onay mesajı', hatirlatma: 'Hatırlatma', yaklasti: 'Randevu saati yaklaştı' };
const ERR = {
  ip_forbidden: 'Bu cihazdan personel işlemlerine izin verilmiyor.',
  bad_transition: 'Bu işlem randevunun şu anki durumunda yapılamaz. Liste yenilendi.',
  slot_full: 'Bu saat dolu olduğu için geri alınamadı.',
  no_phone: 'Bu kayıtta telefon numarası yok.',
  phone_invalid: 'Telefon numarasını ülke kodu olmadan yazın. Örnek: 555 123 45 67',
  not_active: 'Bu randevu artık sırada değil.',
  service_not_found: 'Hizmet bulunamadı.',
  validation: 'Bazı alanlar hatalı. İşaretli alanları düzeltin.',
  network: 'Sunucuya ulaşılamadı. Bağlantıyı kontrol edip tekrar deneyin.',
  server_error: 'İşlem tamamlanamadı. Tekrar deneyin.',
  csrf: 'Oturum doğrulanamadı. Sayfayı yenileyin.',
  forbidden: 'Bu işlem için yönetici yetkisi gerekir.',
  current_wrong: 'Mevcut şifre hatalı.',
  too_short: 'Şifre en az 12 karakter olmalı.',
  needs_letter_digit: 'Şifrede en az bir harf ve bir rakam bulunsun.',
  contains_username: 'Şifre kullanıcı adını içermesin.',
  username_invalid: 'Kullanıcı adı 3–32 karakter olsun; harf, rakam, nokta, tire veya alt çizgi kullanın.',
  username_taken: 'Bu kullanıcı adı zaten var.',
  self: 'Kendi hesabınızı kapatamazsınız.',
};
const errText = (e) => ERR[e?.code] ?? ERR.server_error;

// ---- API: 401 → giriş sayfası ----
async function api(path, opts) {
  try {
    return await rawApi(path, opts);
  } catch (e) {
    if (e.status === 401) { location.href = '/panel/giris?zaman=1'; await new Promise(() => {}); }
    throw e;
  }
}

const fmtDate = (d) => {
  const [y, m, dd] = d.split('-').map(Number);
  return new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, dd)));
};

// ---- İletişim kutusu ----
function openDialog(title, body, { onClose } = {}) {
  const prev = document.activeElement;
  $('dlg-body').replaceChildren(h('h2', { class: 't-title-sm', id: 'dlg-title' }, title), ...[body].flat());
  dlg.onclose = () => { onClose?.(); prev?.focus?.(); };
  if (!dlg.open) dlg.showModal();
  const first = $('dlg-body').querySelector('input, select, textarea, button:not(.btn--secondary)');
  first?.focus();
}
const closeDialog = () => dlg.open && dlg.close();

function confirmDialog({ title, body, yes, danger = true }) {
  return new Promise((resolve) => {
    let ok = false;
    const yesBtn = h('button', { type: 'button', class: `btn ${danger ? 'btn--danger' : 'btn--primary'}`, onclick: () => { ok = true; closeDialog(); } }, yes);
    openDialog(title, [
      h('p', { class: 't-body-sm t-secondary' }, body),
      h('div', { class: 'dialog__actions' }, h('button', { type: 'button', class: 'btn btn--secondary', onclick: closeDialog }, 'Vazgeç'), yesBtn),
    ], { onClose: () => resolve(ok) });
    yesBtn.focus();
  });
}

// ---- Uyarılar ----
function renderAlerts() {
  const out = [];
  const t = S.today;
  if (t?.backup && !t.backup.ok) {
    const reason = { failed: 'Son yedekleme başarısız oldu.', never: 'Henüz hiç yedek alınmadı.', stale: 'Son 26 saatte başarılı yedek alınmadı.' }[t.backup.reason];
    const btn = h('button', { type: 'button', class: 'btn btn--danger btn--sm' }, icon('db'), 'Şimdi yedek al');
    btn.addEventListener('click', () => withBusy(btn, async () => {
      try {
        const r = await api('/api/staff/backup', { method: 'POST' });
        toast(r.ok ? 'Yedek alındı.' : `Yedek alınamadı: ${r.error}`, { danger: !r.ok });
        await loadToday({ passive: false });
      } catch (e) { toast(errText(e), { danger: true }); }
    }));
    out.push(h('div', { class: 'notice notice--danger', role: 'alert' }, icon('alert'),
      h('div', { class: 'notice__body' },
        h('p', {}, h('strong', {}, 'Yedekleme uyarısı. '), reason, t.backup.detail ? ` Ayrıntı: ${t.backup.detail}` : ''),
        h('p', {}, 'Yedek klasörünün var olduğunu ve diskte yer olduğunu kontrol edin.'),
        h('div', { class: 'notice__actions' }, btn))));
  }
  if (t && S.view === 'bugun') {
    const overdue = t.rows.filter((r) => r.overdue);
    if (overdue.length) {
      out.push(h('div', { class: 'notice notice--warning', role: 'status' }, icon('clock'),
        h('div', { class: 'notice__body' },
          h('p', {}, h('strong', {}, `${overdue.length} randevu gecikti. `),
            `Saatinden ${t.noShowMinutes} dakika geçti ama "Geldi" işaretlenmedi: ${overdue.map((r) => r.code).join(', ')}.`),
          h('p', {}, 'Gelmeyenleri "Gelmedi" yapınca saat başkasına açılır.'))));
    }
  }
  $('alerts').replaceChildren(...out);
}

// ---- BUGÜN ----
async function loadToday({ passive = true } = {}) {
  try {
    const q = S.date ? `?date=${S.date}` : '';
    S.today = await api(`/api/staff/today${q}`, { passive });
    S.date ??= S.today.today;
    S.loadError = null;
  } catch (e) {
    S.loadError = e;
  }
  if (S.view === 'bugun') {
    renderToday();
    // Yeni gelen randevuyu kısa süre vurgula
    if (S.highlight) {
      const code = S.highlight;
      S.highlight = null;
      const row = [...viewEl.querySelectorAll('.appt')].find((li) => li.querySelector('.appt__code')?.textContent === code);
      if (row) { row.classList.add('is-new'); setTimeout(() => row.classList.remove('is-new'), 4000); }
    }
  }
  renderAlerts();
}

async function act(path, body, okMsg) {
  try {
    const r = await api(path, { method: 'POST', body });
    if (okMsg) { toast(typeof okMsg === 'function' ? okMsg(r) : okMsg); announce(typeof okMsg === 'function' ? okMsg(r) : okMsg); }
    await loadToday({ passive: false });
    return r;
  } catch (e) {
    toast(errText(e), { danger: true });
    await loadToday({ passive: false });
    return null;
  }
}

const setStatus = (r, status, msg) => act(`/api/staff/appointments/${r.id}/status`, { status }, msg);

function badge(status) {
  const [label, tone] = STATUS[status];
  return h('span', { class: `badge badge--${tone}` }, label);
}

function waMenu(r) {
  if (!r.wa) return null;
  const items = Object.entries(MSG_LABEL).map(([kind, label]) => {
    if (S.today.waMode === 'api') {
      return h('button', {
        type: 'button', class: 'menu__item',
        onclick: async (e) => {
          e.target.closest('details').open = false;
          const res = await api(`/api/staff/appointments/${r.id}/message`, { method: 'POST', body: { kind } }).catch((err) => { toast(errText(err), { danger: true }); return null; });
          if (!res) return;
          if (res.mode === 'api') toast(`${label} gönderildi.`);
          else { window.open(res.url, '_blank', 'noopener'); if (res.note === 'window_closed') toast('Müşteri son 24 saatte yazmadığı için mesaj WhatsApp\'ta açıldı.'); }
        },
      }, icon('wa'), label);
    }
    return h('a', {
      class: 'menu__item', href: r.wa[kind], target: '_blank', rel: 'noopener',
      onclick: (e) => {
        e.currentTarget.closest('details').open = false;
        rawApi(`/api/staff/appointments/${r.id}/wa-log`, { method: 'POST', body: { kind } }).catch(() => {});
      },
    }, icon('wa'), label);
  });
  return h('details', { class: 'menu' },
    h('summary', { class: 'btn btn--wa btn--sm', 'aria-label': `${r.code} için WhatsApp mesajı` }, icon('wa'), 'WhatsApp'),
    h('div', { class: 'menu__panel' }, items));
}

function moreMenu(r) {
  const items = [];
  if (r.status === 'geldi' || r.status === 'bekliyor') {
    items.push(h('button', { type: 'button', class: 'menu__item', onclick: (e) => { e.target.closest('details').open = false; setStatus(r, 'gelmedi', `${r.code} gelmedi olarak işaretlendi. Saat başkasına açıldı.`); } }, icon('x'), 'Gelmedi'));
  }
  if (r.status === 'bekliyor' || r.status === 'geldi') {
    items.push(h('div', { class: 'menu__sep', role: 'separator' }));
    items.push(h('button', {
      type: 'button', class: 'menu__item menu__item--danger',
      onclick: async (e) => {
        e.target.closest('details').open = false;
        const ok = await confirmDialog({
          title: `${r.code} randevusu iptal edilsin mi?`,
          body: `${r.name || 'Müşteri'} · ${r.time}. Saat başkasına açılır. Gerekirse "Geri al" ile geri getirebilirsiniz.`,
          yes: 'Randevuyu iptal et',
        });
        if (ok) setStatus(r, 'iptal', `${r.code} iptal edildi.`);
      },
    }, icon('x'), 'Randevuyu iptal et'));
  }
  if (!items.length) return null;
  return h('details', { class: 'menu' },
    h('summary', { class: 'btn btn--secondary btn--sm', 'aria-label': `${r.code} için diğer işlemler` }, 'Diğer'),
    h('div', { class: 'menu__panel' }, items));
}

function rowActions(r) {
  const isToday = S.today.date === S.today.today;
  const a = [];
  if (!r.waConfirmed && ['bekliyor', 'geldi'].includes(r.status)) {
    a.push(h('button', { type: 'button', class: 'btn btn--secondary btn--sm', onclick: () => act(`/api/staff/appointments/${r.id}/confirm-wa`, { value: true }, `${r.code} onaylandı.`) }, icon('check'), 'Onaylandı'));
  }
  if (r.status === 'bekliyor' && isToday) {
    if (r.overdue) a.push(h('button', { type: 'button', class: 'btn btn--danger btn--sm', onclick: () => setStatus(r, 'gelmedi', `${r.code} gelmedi olarak işaretlendi. Saat başkasına açıldı.`) }, 'Gelmedi'));
    a.push(h('button', { type: 'button', class: 'btn btn--primary btn--sm', onclick: () => setStatus(r, 'geldi', `${r.code} geldi.`) }, 'Geldi'));
  }
  if (r.status === 'geldi') {
    a.push(h('button', { type: 'button', class: 'btn btn--success btn--sm', onclick: () => setStatus(r, 'tamamlandi', `${r.code} tamamlandı.`) }, icon('check'), 'Tamamlandı'));
  }
  if (['tamamlandi', 'gelmedi', 'iptal'].includes(r.status) && isToday) {
    const back = r.status === 'tamamlandi' ? 'geldi' : r.arrived ? 'geldi' : 'bekliyor';
    a.push(h('button', { type: 'button', class: 'btn btn--ghost btn--sm', onclick: () => setStatus(r, back, `${r.code} geri alındı.`) }, 'Geri al'));
  }
  a.push(waMenu(r));
  a.push(moreMenu(r));
  return a.filter(Boolean);
}

const CANCEL_REASON = { musteri: 'Müşteri iptal etti', personel: 'Personel iptal etti', onaysiz: 'Onaylanmadığı için otomatik iptal' };

function apptRow(r) {
  const done = ['tamamlandi', 'gelmedi', 'iptal'].includes(r.status);
  const waPending = !r.waConfirmed && ['bekliyor', 'geldi'].includes(r.status);
  // Saat, grubun başlığında yazar (10:00 · 2/2); satırda tekrar edilmez
  return h('li', { class: 'appt appt--grouped', 'data-status': r.status, 'data-overdue': String(r.overdue), 'data-done': String(done), 'data-id': r.id },
    h('div', { class: 'appt__main' },
      h('div', { class: 'appt__line' },
        h('span', { class: 'appt__code' }, r.code),
        h('span', { class: 'appt__name' }, r.name || '—'),
        badge(r.status),
        waPending ? h('span', { class: 'badge badge--warning' }, 'WhatsApp onayı bekliyor') : null),
      h('div', { class: 'appt__meta' },
        h('span', {}, r.service),
        r.phone ? h('a', { href: `tel:+${r.phone}`, class: 't-num' }, fmtPhone(r.phone)) : null,
        h('span', { title: 'Mesaj dili' }, `Dil: ${LANG_LABEL[r.lang]}`),
        r.arrived ? h('span', {}, `Geliş ${r.arrived}`) : null,
        r.status === 'iptal' && r.cancelReason ? h('span', {}, CANCEL_REASON[r.cancelReason] ?? '') : null),
      r.overdue ? h('p', { class: 'appt__overdue' }, icon('clock'), `${S.today.noShowMinutes} dakikadan fazla gecikti`) : null),
    h('div', { class: 'appt__actions' }, rowActions(r)));
}

/** Saat saat doluluk: 10:00 · 2/2 gibi (yalnız personel görür) */
function slotGroups(list) {
  const groups = new Map();
  for (const r of list) {
    if (!groups.has(r.time)) groups.set(r.time, []);
    groups.get(r.time).push(r);
  }
  const taken = (time) => S.today.rows.filter((x) => x.time === time && ['bekliyor', 'geldi', 'tamamlandi'].includes(x.status)).length;
  return [...groups.entries()].map(([time, rows]) => {
    const n = taken(time);
    const full = n >= S.today.perSlot;
    return h('li', { class: 'slot-group-panel' },
      h('h3', { class: 'slot-head' },
        h('span', { class: 't-num' }, time),
        h('span', { class: `badge ${full ? 'badge--danger' : 'badge--success'}` }, full ? `${n}/${S.today.perSlot} · dolu` : `${n}/${S.today.perSlot} · boş yer var`)),
      h('ul', { class: 'appt-list', role: 'list' }, rows.map(apptRow)));
  });
}

function renderToday() {
  if (S.loadError && !S.today) {
    viewEl.replaceChildren(h('div', { class: 'state', role: 'alert' }, icon('alert'),
      h('p', { class: 'state__title' }, 'Randevular yüklenemedi'), h('p', {}, errText(S.loadError)),
      h('button', { type: 'button', class: 'btn btn--secondary', onclick: () => loadToday({ passive: false }) }, 'Tekrar dene')));
    return;
  }
  const t = S.today;
  if (!t) return;
  const isToday = t.date === t.today;
  const active = t.rows.filter((r) => ['bekliyor', 'geldi'].includes(r.status));
  const finished = t.rows.filter((r) => !['bekliyor', 'geldi'].includes(r.status));
  const list = { aktif: active, biten: finished, tumu: t.rows }[S.filter];

  const seg = (key, label, n) => h('button', { type: 'button', 'aria-pressed': String(S.filter === key), onclick: () => { S.filter = key; renderToday(); } }, label, h('span', { class: 'count' }, n));

  const empty = {
    aktif: isToday ? ['Bekleyen randevu yok', 'Müşteriler randevu aldıkça burada sayfa yenilenmeden görünür.'] : ['Yarın için randevu yok', 'Randevular geldikçe burada görünür.'],
    biten: ['Henüz biten randevu yok', 'Tamamlanan, gelmeyen ve iptal edilen randevular burada listelenir.'],
    tumu: ['Bu gün için randevu yok', 'Müşteriler randevu aldıkça burada görünür.'],
  }[S.filter];

  const count = (st) => t.rows.filter((r) => r.status === st).length;

  viewEl.replaceChildren(
    h('div', { class: 'view-head' },
      h('div', { class: 'view-head__title' },
        h('h1', { class: 't-title-lg', id: 'view-title', tabindex: '-1' }, isToday ? 'Bugün' : 'Yarın'),
        h('p', { class: 't-body-sm t-secondary' }, fmtDate(t.date))),
      h('div', { class: 'segmented', role: 'group', 'aria-label': 'Gün' },
        h('button', { type: 'button', 'aria-pressed': String(isToday), onclick: () => { S.date = t.today; loadToday({ passive: false }); } }, 'Bugün'),
        h('button', { type: 'button', 'aria-pressed': String(!isToday), onclick: () => { S.date = addDays(t.today, 1); loadToday({ passive: false }); } }, 'Yarın'))),
    h('div', { class: 'day-stats', role: 'group', 'aria-label': 'Günün durumu' },
      [['Bekliyor', count('bekliyor')], ['Geldi', count('geldi')], ['Tamamlandı', count('tamamlandi')], ['Gelmedi', count('gelmedi')], ['İptal', count('iptal')]]
        .map(([label, n]) => h('div', { class: 'day-stat' }, h('span', { class: 'day-stat__n t-num' }, String(n)), h('span', { class: 'day-stat__label' }, label)))),
    h('section', { 'aria-labelledby': 'list-title' },
      h('h2', { class: 'visually-hidden', id: 'list-title' }, 'Randevular'),
      h('div', { class: 'toolbar' },
        h('div', { class: 'segmented', role: 'group', 'aria-label': 'Filtre' },
          seg('aktif', 'Bekleyenler', active.length), seg('biten', 'Bitenler', finished.length), seg('tumu', 'Tümü', t.rows.length)),
        h('p', { class: 't-caption t-secondary' }, `Her saate en fazla ${t.perSlot} randevu`)),
      list.length
        ? h('ul', { class: 'slot-groups', role: 'list' }, slotGroups(list))
        : h('div', { class: 'card state' }, h('p', { class: 'state__title' }, empty[0]), h('p', { class: 'measure' }, empty[1]))));
}

// Menüler: dışarı tıklayınca ve Escape ile kapansın
document.addEventListener('click', (e) => {
  document.querySelectorAll('details.menu[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; });
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const open = document.querySelector('details.menu[open]');
  if (open) { open.open = false; open.querySelector('summary').focus(); }
});

// ---- AYARLAR ----
const DAYS = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const TABS = [
  ['genel', 'Ofis bilgileri'], ['kurallar', 'Randevu kuralları'], ['saatler', 'Çalışma saatleri'], ['kapali', 'Tatil ve kapalı saatler'],
  ['hizmetler', 'Hizmetler'], ['sablonlar', 'Mesaj şablonları'], ['whatsapp', 'WhatsApp'], ['erisim', 'Panel erişimi'], ['guvenlik', 'Güvenlik ve kullanıcılar'], ['yedek', 'Yedekleme'],
];

async function loadSettings() {
  try {
    S.settings = await api('/api/staff/settings');
    S.loadError = null;
  } catch (e) { S.loadError = e; }
  renderSettings();
}

function field(id, label, input, hint) {
  input.id = id;
  const err = h('p', { class: 'field__error', id: `${id}-err` });
  input.setAttribute('aria-describedby', [hint ? `${id}-hint` : null, `${id}-err`].filter(Boolean).join(' '));
  return h('div', { class: 'field', dataset: { field: id } },
    h('label', { class: 'field__label', for: id }, label), input,
    hint ? h('p', { class: 'field__hint', id: `${id}-hint` }, hint) : null, err);
}

function showFieldErrors(root, fields = {}) {
  root.querySelectorAll('.field__error').forEach((e) => { e.textContent = ''; });
  root.querySelectorAll('[aria-invalid]').forEach((e) => e.removeAttribute('aria-invalid'));
  let first = null;
  for (const [k, msg] of Object.entries(fields)) {
    const input = root.querySelector(`#s-${k}`) ?? root.querySelector(`[data-key="${k}"]`);
    const errEl = root.querySelector(`#s-${k}-err`) ?? root.querySelector(`[data-err="${k}"]`);
    if (errEl) errEl.textContent = msg;
    if (input) { input.setAttribute('aria-invalid', 'true'); first ??= input; }
  }
  first?.focus();
}

let sectionSeq = 0;
function section(title, desc, body, foot) {
  const id = `sec-title-${++sectionSeq}`;
  return h('section', { class: 'card section', 'aria-labelledby': id },
    h('div', { class: 'section__head' }, h('h2', { class: 't-title-sm', id }, title), desc ? h('p', { class: 't-body-sm t-secondary measure' }, desc) : null),
    body, foot ? h('div', { class: 'section__foot' }, foot) : null);
}

function saveGeneral(keys, root, btn) {
  return withBusy(btn, async () => {
    const body = {};
    for (const k of keys) {
      const el = root.querySelector(`#s-${k}`);
      body[k] = el.type === 'checkbox' ? el.checked : el.value;
    }
    try {
      await api('/api/staff/settings', { method: 'PUT', body });
      showFieldErrors(root, {});
      toast('Ayarlar kaydedildi.');
      S.settings = await api('/api/staff/settings');
    } catch (e) {
      if (e.code === 'validation') showFieldErrors(root, e.data.fields);
      toast(errText(e), { danger: true });
    }
  });
}

function tabGenel(g) {
  const keys = ['office_name', 'office_address', 'office_whatsapp', 'public_url'];
  const root = h('div', { class: 'form-grid' },
    field('s-office_name', 'Ofis adı', h('input', { class: 'input', value: g.office_name, maxlength: '80' }), 'Müşteri sayfalarının üstünde ve WhatsApp mesajlarında görünür.'),
    field('s-office_address', 'Adres', h('input', { class: 'input', value: g.office_address, maxlength: '200' }), 'Müşterinin onay ekranında ve WhatsApp mesajlarında görünür.'),
    field('s-office_whatsapp', 'Ofisin WhatsApp numarası', h('input', { class: 'input input--short t-num', value: g.office_whatsapp, inputmode: 'tel' }), 'Ülke koduyla, yalnız rakam. Örnek: 905321234567'),
    field('s-public_url', 'Dış adres (isteğe bağlı)', h('input', { class: 'input', value: g.public_url, placeholder: 'https://randevu.ornekofis.com', inputmode: 'url' }), 'QR kodlar ve bağlantılar bu adresle oluşturulur. Boş bırakılırsa ofis ağındaki adres kullanılır. Cloudflare Tunnel kurulunca buraya yazın.'));
  const btn = h('button', { type: 'button', class: 'btn btn--primary', onclick: () => saveGeneral(keys, root, btn) }, 'Kaydet');
  return section('Ofis bilgileri', null, root, btn);
}

function tabKurallar(g) {
  const keys = ['per_slot_capacity', 'allow_tomorrow', 'min_lead_minutes', 'max_per_phone_per_day', 'no_show_minutes', 'auto_cancel_enabled', 'auto_cancel_minutes'];
  const num = (v, min, max) => h('input', { class: 'input input--short t-num', type: 'number', value: v, min, max, inputmode: 'numeric' });
  const chk = (v, label, id) => h('label', { class: 'switch', for: id }, h('input', { type: 'checkbox', id, checked: v }), label);
  const root = h('div', { class: 'form-grid' },
    h('div', { class: 'grid-2' },
      field('s-per_slot_capacity', 'Her saate en fazla randevu', num(g.per_slot_capacity, 1, 20), 'Randevular 30 dakikada birdir (09:00, 09:30…). Bir saatte bu kadar randevu dolunca o saat müşterilere "dolu" görünür. Müşteriye kalan yer sayısı gösterilmez.'),
      field('s-min_lead_minutes', 'En az kaç dakika önceden', num(g.min_lead_minutes, 0, 240), 'Örnek: 10 ise saat 10:05\'te en erken 10:15 seçilebilir.'),
      field('s-max_per_phone_per_day', 'Bir telefondan günlük en fazla randevu', num(g.max_per_phone_per_day, 1, 10)),
      field('s-no_show_minutes', '"Gecikti" uyarısı (dakika)', num(g.no_show_minutes, 5, 120), 'Randevu saatinden bu kadar sonra hâlâ "Geldi" işaretlenmemişse panelde uyarı çıkar.')),
    h('div', { class: 'field' }, chk(g.allow_tomorrow, 'Müşteriler yarın için de randevu alabilsin', 's-allow_tomorrow'), h('p', { class: 'field__error', id: 's-allow_tomorrow-err' })),
    h('div', { class: 'card', }, h('div', { class: 'form-grid' },
      h('div', { class: 'field' }, chk(g.auto_cancel_enabled, 'WhatsApp\'tan onaylanmayan randevuları otomatik iptal et', 's-auto_cancel_enabled'),
        h('p', { class: 'field__hint' }, 'Açıkken müşteriye onay ekranında uyarı gösterilir. Yeni alınan randevuya onaylaması için en az 15 dakika tanınır.'),
        h('p', { class: 'field__error', id: 's-auto_cancel_enabled-err' })),
      field('s-auto_cancel_minutes', 'Randevu saatinden kaç dakika önce', num(g.auto_cancel_minutes, 10, 600)))));
  const btn = h('button', { type: 'button', class: 'btn btn--primary', onclick: () => saveGeneral(keys, root, btn) }, 'Kaydet');
  return section('Randevu kuralları', null, root, btn);
}

function tabSaatler(hours) {
  const rows = [1, 2, 3, 4, 5, 6, 0].map((wd) => {
    const x = hours.find((r) => r.weekday === wd);
    const time = (v, key) => h('input', { class: 'input', type: 'time', value: v == null ? '' : hhmm(v), 'data-key': key, step: '1800', 'aria-label': `${DAYS[wd]} ${key === 'open' ? 'açılış' : key === 'close' ? 'kapanış' : key === 'lunchStart' ? 'öğle başlangıcı' : 'öğle bitişi'}` });
    return h('tr', { 'data-wd': wd },
      h('td', {}, DAYS[wd]),
      h('td', {}, h('label', { class: 'switch' }, h('input', { type: 'checkbox', 'data-key': 'isOpen', checked: !!x.is_open }), 'Açık')),
      h('td', {}, time(x.open_min, 'open')), h('td', {}, time(x.close_min, 'close')),
      h('td', {}, time(x.lunch_start, 'lunchStart')), h('td', {}, time(x.lunch_end, 'lunchEnd')),
      h('td', { class: 'field__error', 'data-err': String(wd) }));
  });
  const table = h('div', { class: 'table-wrap' }, h('table', { class: 'table table--hours' },
    h('thead', {}, h('tr', {}, ['Gün', 'Durum', 'Açılış', 'Kapanış', 'Öğle başlangıcı', 'Öğle bitişi', ''].map((c) => h('th', { scope: 'col' }, c)))),
    h('tbody', {}, rows)));
  const btn = h('button', { type: 'button', class: 'btn btn--primary' }, 'Kaydet');
  btn.addEventListener('click', () => withBusy(btn, async () => {
    const body = [...table.querySelectorAll('tr[data-wd]')].map((tr) => {
      const v = (k) => tr.querySelector(`[data-key="${k}"]`);
      return { weekday: Number(tr.dataset.wd), isOpen: v('isOpen').checked, open: v('open').value, close: v('close').value, lunchStart: v('lunchStart').value, lunchEnd: v('lunchEnd').value };
    });
    try {
      await api('/api/staff/hours', { method: 'PUT', body });
      table.querySelectorAll('[data-err]').forEach((e) => { e.textContent = ''; });
      toast('Çalışma saatleri kaydedildi.');
    } catch (e) {
      table.querySelectorAll('[data-err]').forEach((x) => { x.textContent = ''; });
      for (const [wd, msg] of Object.entries(e.data?.fields ?? {})) { const c = table.querySelector(`[data-err="${wd}"]`); if (c) c.textContent = msg; }
      toast(errText(e), { danger: true });
    }
  }));
  return section('Çalışma saatleri', 'Randevular açılıştan itibaren 30 dakikada birdir; son randevu kapanıştan 30 dakika öncedir (09:00–19:00 → son randevu 18:30). Saatleri yarım saat başı girin. Öğle arası isteğe bağlıdır; kullanılmıyorsa iki alanı da boş bırakın.', table, btn);
}

function tabKapali(closures) {
  const list = closures.length
    ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, ['Tarih', 'Saat', 'Açıklama', ''].map((c) => h('th', { scope: 'col' }, c)))),
      h('tbody', {}, closures.map((c) => h('tr', {},
        h('td', {}, fmtDate(c.date)),
        h('td', { class: 't-num' }, c.start_min == null ? 'Bütün gün' : `${hhmm(c.start_min)}–${hhmm(c.end_min)}`),
        h('td', {}, c.note || '—'),
        h('td', { class: 'num' }, h('button', {
          type: 'button', class: 'btn btn--ghost btn--sm', 'aria-label': `${fmtDate(c.date)} kapalı saatini sil`,
          onclick: async () => { try { await api(`/api/staff/closures/${c.id}`, { method: 'DELETE' }); toast('Silindi.'); loadSettings(); } catch (e) { toast(errText(e), { danger: true }); } },
        }, 'Sil')))))))
    : h('p', { class: 't-body-sm t-secondary' }, 'Eklenmiş tatil veya kapalı saat yok.');

  const allDay = h('input', { type: 'checkbox', id: 'c-all', checked: true });
  const start = h('input', { class: 'input', type: 'time', id: 'c-start', value: '09:00', step: '300' });
  const end = h('input', { class: 'input', type: 'time', id: 'c-end', value: '18:00', step: '300' });
  const times = h('div', { class: 'grid-2', hidden: true },
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'c-start' }, 'Başlangıç'), start),
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'c-end' }, 'Bitiş'), end));
  allDay.addEventListener('change', () => { times.hidden = allDay.checked; });
  const date = h('input', { class: 'input date-input', type: 'date', id: 'c-date', min: new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' }) });
  const note = h('input', { class: 'input', id: 'c-note', maxlength: '120', placeholder: 'Resmî tatil' });
  const err = h('p', { class: 'field__error', role: 'alert' });
  const add = h('button', { type: 'button', class: 'btn btn--primary' }, icon('plus'), 'Ekle');
  add.addEventListener('click', () => withBusy(add, async () => {
    err.textContent = '';
    try {
      await api('/api/staff/closures', { method: 'POST', body: { date: date.value, allDay: allDay.checked, start: start.value, end: end.value, note: note.value } });
      toast('Kapalı zaman eklendi.');
      loadSettings();
    } catch (e) { err.textContent = Object.values(e.data?.fields ?? {})[0] ?? errText(e); }
  }));
  const form = h('div', { class: 'form-grid card' },
    h('h3', { class: 't-body', }, h('strong', {}, 'Yeni ekle')),
    h('div', { class: 'grid-2' },
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'c-date' }, 'Tarih'), date),
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'c-note' }, 'Açıklama'), note)),
    h('label', { class: 'switch', for: 'c-all' }, allDay, 'Bütün gün kapalı'),
    times, err, h('div', {}, add));
  return section('Tatil ve kapalı saatler', 'Bu zamanlarda müşteri randevu alamaz. Mevcut randevular silinmez; gerekirse müşteriye WhatsApp\'tan haber verin.', h('div', { class: 'stack' }, list, form));
}

function tabHizmetler(services) {
  const row = (s) => {
    const inp = (l) => h('input', { class: 'input', value: s ? s.name[l] : '', 'data-l': l, maxlength: '80', 'aria-label': `${s ? s.name.tr : 'Yeni hizmet'} adı (${{ tr: 'Türkçe', ru: 'Rusça', tk: 'Türkmence' }[l]})` });
    const active = h('input', { type: 'checkbox', checked: s ? s.active : true, 'data-k': 'active' });
    const err = h('span', { class: 'field__error' });
    const save = h('button', { type: 'button', class: 'btn btn--secondary btn--sm' }, s ? 'Kaydet' : 'Ekle');
    const tr = h('tr', {}, h('td', {}, inp('tr')), h('td', {}, inp('ru')), h('td', {}, inp('tk')),
      h('td', {}, h('label', { class: 'switch' }, active, 'Açık')), h('td', {}, save, err));
    save.addEventListener('click', () => withBusy(save, async () => {
      err.textContent = '';
      const body = { name: Object.fromEntries(['tr', 'ru', 'tk'].map((l) => [l, tr.querySelector(`[data-l="${l}"]`).value])), active: active.checked };
      try {
        await api(s ? `/api/staff/services/${s.id}` : '/api/staff/services', { method: s ? 'PUT' : 'POST', body });
        toast(s ? 'Hizmet güncellendi.' : 'Hizmet eklendi.');
        S.services = [];
        if (!s) loadSettings();
      } catch (e) { err.textContent = e.data?.fields ? 'Her dildeki ad 2–80 karakter olmalı.' : errText(e); }
    }));
    return tr;
  };
  const table = h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
    h('thead', {}, h('tr', {}, ['Türkçe', 'Rusça', 'Türkmence', 'Durum', ''].map((c) => h('th', { scope: 'col' }, c)))),
    h('tbody', {}, services.map(row), row(null))));
  return section('Hizmetler', 'Her randevu 30 dakikadır. Kapalı hizmetler müşteri sayfasında görünmez. Son satırdan yeni hizmet ekleyin.', table);
}

function tabSablonlar(templates, kinds) {
  const ph = h('p', { class: 'placeholders' }, 'Kullanılabilir alanlar: ', ['{kod}', '{saat}', '{tarih}', '{hizmet}', '{adres}', '{ofis}'].map((p) => [h('code', {}, p), ' ']));
  const blocks = kinds.map((k) => h('div', { class: 'tpl' },
    h('h3', { class: 't-body' }, h('strong', {}, MSG_LABEL[k])),
    h('div', { class: 'tpl__langs' }, ['tr', 'ru', 'tk'].map((l) => {
      const id = `tpl-${k}-${l}`;
      const ta = h('textarea', { class: 'textarea', id, 'data-kind': k, 'data-lang': l, lang: l, rows: '5', maxlength: '1000' });
      ta.value = templates.find((x) => x.kind === k && x.lang === l)?.body ?? '';
      return h('div', { class: 'field' }, h('label', { class: 'field__label', for: id }, { tr: 'Türkçe', ru: 'Rusça', tk: 'Türkmence' }[l]), ta);
    }))));
  const root = h('div', { class: 'tpl-grid' }, ph, blocks);
  const btn = h('button', { type: 'button', class: 'btn btn--primary' }, 'Şablonları kaydet');
  btn.addEventListener('click', () => withBusy(btn, async () => {
    const body = [...root.querySelectorAll('textarea')].map((t) => ({ kind: t.dataset.kind, lang: t.dataset.lang, body: t.value }));
    try { await api('/api/staff/templates', { method: 'PUT', body }); toast('Şablonlar kaydedildi.'); } catch (e) { toast(e.data?.fields ? 'Her şablon 3–1000 karakter olmalı.' : errText(e), { danger: true }); }
  }));
  return section('Mesaj şablonları', 'Müşteriye, randevuyu aldığı dilde gönderilir.', root, btn);
}

function tabWhatsapp(g, configured) {
  const radio = (v, label, hint, disabled) => h('label', { class: 'check' },
    h('input', { type: 'radio', name: 'wa_mode', value: v, checked: g.wa_mode === v, disabled }),
    h('span', {}, h('strong', {}, label), h('br'), h('span', { class: 'field__hint' }, hint)));
  const root = h('div', { class: 'form-grid', role: 'radiogroup', 'aria-label': 'WhatsApp gönderim modu' },
    radio('manual', 'Manuel (wa.me)', 'Butona basınca WhatsApp hazır mesajla açılır, personel Gönder\'e basar. Ek kurulum gerekmez.', false),
    radio('api', 'WhatsApp Cloud API', configured ? 'Mesajlar otomatik gönderilir. Meta kuralı gereği yalnız müşteri son 24 saatte yazdıysa; değilse manuel bağlantıya düşer.' : 'Kapalı: .env dosyasında WA_TOKEN ve WA_PHONE_ID tanımlı değil. Kurulum için README\'ye bakın.', !configured),
    h('p', { class: 'field__error', id: 's-wa_mode-err' }));
  const btn = h('button', { type: 'button', class: 'btn btn--primary' }, 'Kaydet');
  btn.addEventListener('click', () => withBusy(btn, async () => {
    const v = root.querySelector('input[name="wa_mode"]:checked')?.value;
    try { await api('/api/staff/settings', { method: 'PUT', body: { wa_mode: v } }); toast('Kaydedildi.'); } catch (e) { showFieldErrors(root, e.data?.fields); toast(errText(e), { danger: true }); }
  }));
  return section('WhatsApp', null, root, btn);
}

function tabErisim(st) {
  const ips = h('textarea', { class: 'textarea t-num', rows: '4', placeholder: '192.168.1.20\n192.168.1.0/24', spellcheck: 'false' });
  ips.value = (st.general.panel_allowed_ips ?? []).join('\n');
  const ipRoot = h('div', { class: 'form-grid' },
    field('s-panel_allowed_ips', 'Panele erişebilecek diğer cihazlar (IP adresi)', ips,
      `Her satıra bir IP adresi ya da ağ (ör. 192.168.1.0/24). Bu bilgisayar her zaman erişebilir. Şu an bağlandığınız adres: ${st.yourIp}. Boş bırakılırsa panel yalnız bu bilgisayardan açılır.`));
  const save = h('button', { type: 'button', class: 'btn btn--primary', onclick: () => saveGeneral(['panel_allowed_ips'], ipRoot, save) }, 'Kaydet');

  return h('div', { class: 'stack' },
    section('Personel paneline erişim', 'Panel ve personel işlemleri internetten (Cloudflare Tunnel) hiçbir zaman açılmaz. Ofis ağında başka bir bilgisayar ya da tabletten kullanılacaksa adresini buraya ekleyin.', ipRoot, save));
}

function tabGuvenlik(g) {
  const idle = h('input', { class: 'input input--short t-num', type: 'number', min: '5', max: '240', value: g.session_idle_minutes });
  const idleRoot = h('div', {}, field('s-session_idle_minutes', 'Oturum zaman aşımı (dakika)', idle, 'Bu süre boyunca işlem yapılmazsa oturum kapanır.'));
  const idleBtn = h('button', { type: 'button', class: 'btn btn--secondary', onclick: () => saveGeneral(['session_idle_minutes'], idleRoot, idleBtn) }, 'Kaydet');

  const cur = h('input', { class: 'input', type: 'password', autocomplete: 'current-password' });
  const nxt = h('input', { class: 'input', type: 'password', autocomplete: 'new-password' });
  const pwErr = h('p', { class: 'field__error', role: 'alert' });
  const pwBtn = h('button', { type: 'button', class: 'btn btn--secondary' }, 'Şifreyi değiştir');
  pwBtn.addEventListener('click', () => withBusy(pwBtn, async () => {
    pwErr.textContent = '';
    try { await api('/api/staff/password', { method: 'POST', body: { current: cur.value, next: nxt.value } }); location.href = '/panel/giris?sifre=1'; } catch (e) { pwErr.textContent = errText(e); }
  }));
  const pw = h('div', { class: 'form-grid card' }, h('h3', { class: 't-body' }, h('strong', {}, 'Şifremi değiştir')),
    h('div', { class: 'grid-2' }, field('pw-cur', 'Mevcut şifre', cur), field('pw-new', 'Yeni şifre', nxt, 'En az 12 karakter; harf ve rakam içersin.')),
    pwErr, h('div', {}, pwBtn));

  const users = h('div', { class: 'stack' });
  if (S.me.isAdmin) {
    (async () => {
      try {
        const list = await api('/api/staff/users');
        const uname = h('input', { class: 'input', autocomplete: 'off', autocapitalize: 'none' });
        const upw = h('input', { class: 'input', type: 'password', autocomplete: 'new-password' });
        const uadm = h('input', { type: 'checkbox', id: 'u-admin' });
        const uerr = h('p', { class: 'field__error', role: 'alert' });
        const ubtn = h('button', { type: 'button', class: 'btn btn--secondary' }, icon('plus'), 'Kullanıcı ekle');
        ubtn.addEventListener('click', () => withBusy(ubtn, async () => {
          uerr.textContent = '';
          try { await api('/api/staff/users', { method: 'POST', body: { username: uname.value, password: upw.value, isAdmin: uadm.checked } }); toast('Kullanıcı eklendi.'); loadSettings(); } catch (e) { uerr.textContent = errText(e); }
        }));
        users.replaceChildren(
          h('h3', { class: 't-body' }, h('strong', {}, 'Kullanıcılar')),
          h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
            h('thead', {}, h('tr', {}, ['Kullanıcı', 'Yetki', 'Durum', ''].map((c) => h('th', { scope: 'col' }, c)))),
            h('tbody', {}, list.map((u) => h('tr', {},
              h('td', {}, u.username), h('td', {}, u.is_admin ? 'Yönetici' : 'Personel'),
              h('td', {}, u.active ? h('span', { class: 'badge badge--success' }, 'Açık') : h('span', { class: 'badge' }, 'Kapalı')),
              h('td', { class: 'num' }, u.username === S.me.username ? h('span', { class: 't-caption t-secondary' }, 'Siz') : h('button', {
                type: 'button', class: 'btn btn--ghost btn--sm',
                onclick: async () => { try { await api(`/api/staff/users/${u.id}/active`, { method: 'POST', body: { active: !u.active } }); loadSettings(); } catch (e) { toast(errText(e), { danger: true }); } },
              }, u.active ? 'Hesabı kapat' : 'Hesabı aç'))))))),
          h('div', { class: 'form-grid card' }, h('h3', { class: 't-body' }, h('strong', {}, 'Yeni kullanıcı')),
            h('div', { class: 'grid-2' }, field('u-name', 'Kullanıcı adı', uname), field('u-pw', 'Şifre', upw, 'En az 12 karakter; harf ve rakam içersin.')),
            h('label', { class: 'switch', for: 'u-admin' }, uadm, 'Yönetici (ayarları ve kullanıcıları yönetebilir)'),
            uerr, h('div', {}, ubtn)));
      } catch { users.replaceChildren(); }
    })();
  }
  return section('Güvenlik ve kullanıcılar', '5 hatalı girişte hesap 15 dakika kilitlenir. Bütün işlemler "İşlem kaydı" bölümüne yazılır.',
    h('div', { class: 'stack' }, h('div', { class: 'row' }, idleRoot, idleBtn), pw, users));
}

function tabYedek() {
  const b = S.today?.backup;
  const status = !b ? h('p', {}, 'Durum bilinmiyor.') : b.ok
    ? h('div', { class: 'notice notice--success' }, icon('check'), h('p', { class: 'notice__body' }, `Son başarılı yedek: ${new Date(b.lastOk).toLocaleString('tr-TR')}`))
    : h('div', { class: 'notice notice--danger' }, icon('alert'), h('p', { class: 'notice__body' }, `Yedekleme sorunu. ${b.detail ?? ''} Son başarılı: ${b.lastOk ? new Date(b.lastOk).toLocaleString('tr-TR') : 'yok'}`));
  const btn = h('button', { type: 'button', class: 'btn btn--primary' }, icon('db'), 'Şimdi yedek al');
  btn.addEventListener('click', () => withBusy(btn, async () => {
    try { const r = await api('/api/staff/backup', { method: 'POST' }); toast(r.ok ? 'Yedek alındı.' : `Yedek alınamadı: ${r.error}`, { danger: !r.ok }); await loadToday({ passive: false }); renderSettings(); } catch (e) { toast(errText(e), { danger: true }); }
  }));
  return section('Yedekleme', 'Veritabanı her saat "yedek" klasörüne kopyalanır (günde bir dosya). 30 günden eski yedekler silinir. Başarısız olursa panelin üstünde kırmızı uyarı çıkar.', status, btn);
}

function renderSettings() {
  if (S.loadError && !S.settings) {
    viewEl.replaceChildren(h('div', { class: 'state', role: 'alert' }, h('p', { class: 'state__title' }, 'Ayarlar yüklenemedi'), h('p', {}, errText(S.loadError)),
      h('button', { type: 'button', class: 'btn btn--secondary', onclick: loadSettings }, 'Tekrar dene')));
    return;
  }
  const st = S.settings;
  if (!st) return;
  if (!S.me.isAdmin && !['guvenlik'].includes(S.settingsTab)) S.settingsTab = 'guvenlik';
  const content = {
    genel: () => tabGenel(st.general), kurallar: () => tabKurallar(st.general), saatler: () => tabSaatler(st.hours),
    kapali: () => tabKapali(st.closures), hizmetler: () => tabHizmetler(st.services), sablonlar: () => tabSablonlar(st.templates, st.templateKinds),
    whatsapp: () => tabWhatsapp(st.general, st.waApiConfigured), erisim: () => tabErisim(st), guvenlik: () => tabGuvenlik(st.general), yedek: tabYedek,
  }[S.settingsTab]();
  const tabs = S.me.isAdmin ? TABS : TABS.filter(([k]) => k === 'guvenlik');
  viewEl.replaceChildren(
    h('div', { class: 'view-head' }, h('h1', { class: 't-title-lg', id: 'view-title', tabindex: '-1' }, 'Ayarlar')),
    h('div', { class: 'settings' },
      h('nav', { class: 'settings__nav', 'aria-label': 'Ayar bölümleri' }, tabs.map(([k, label]) => h('a', {
        href: `#ayarlar/${k}`, 'aria-current': String(S.settingsTab === k),
      }, label))),
      h('div', {}, content)));
}

// ---- GÜN SONU ----
async function renderSummary() {
  S.summaryDate ??= S.today?.today ?? new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
  const date = h('input', { class: 'input date-input', type: 'date', id: 'sum-date', value: S.summaryDate });
  date.addEventListener('change', () => { if (date.value) { S.summaryDate = date.value; renderSummary(); } });
  const head = h('div', { class: 'view-head' },
    h('div', { class: 'view-head__title' }, h('h1', { class: 't-title-lg', id: 'view-title', tabindex: '-1' }, 'Gün sonu özeti'), h('p', { class: 't-body-sm t-secondary' }, fmtDate(S.summaryDate))),
    h('div', { class: 'row no-print' }, h('label', { class: 'visually-hidden', for: 'sum-date' }, 'Tarih'), date,
      h('button', { type: 'button', class: 'btn btn--secondary', onclick: () => window.print() }, 'Yazdır')));
  viewEl.replaceChildren(head, h('div', { class: 'tiles' }, Array.from({ length: 6 }, () => h('div', { class: 'skeleton', 'aria-hidden': 'true' }))));
  try {
    const s = await api(`/api/staff/summary?date=${S.summaryDate}`);
    const tile = (label, v, tone) => h('div', { class: 'card tile' }, h('p', { class: 'tile__label' }, label), h('p', { class: `tile__value${tone ? ` tile__value--${tone}` : ''}` }, String(v)));
    const rate = s.total ? Math.round((s.noShow / s.total) * 100) : 0;
    viewEl.replaceChildren(...[head,
      h('div', { class: 'tiles' },
        tile('Toplam randevu', s.total),
        tile('Tamamlanan', s.done, 'success'), tile(`Gelmeyen (%${rate})`, s.noShow, s.noShow ? 'danger' : null), tile('İptal', s.cancelled)),
      s.open ? h('div', { class: 'notice notice--warning' }, icon('info'), h('p', { class: 'notice__body' }, `${s.open} kayıt hâlâ açık (bekliyor, sırada veya çağrıldı). Gün bitmeden durumlarını güncelleyin.`)) : null,
      h('h2', { class: 't-title-sm', id: 'svc-title' }, 'Hizmetlere göre'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'table', 'aria-labelledby': 'svc-title' },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Hizmet'), h('th', { scope: 'col', class: 'num' }, 'Kayıt'), h('th', { scope: 'col', class: 'num' }, 'Tamamlanan'), h('th', { scope: 'col', class: 'num' }, 'Gelmeyen'))),
        h('tbody', {}, s.services.length ? s.services.map((x) => h('tr', {}, h('td', {}, x.name), h('td', { class: 'num' }, x.total), h('td', { class: 'num' }, x.done), h('td', { class: 'num' }, x.noShow)))
          : h('tr', { class: 'empty-row' }, h('td', { colspan: '4' }, 'Bu gün için kayıt yok.')))))].filter(Boolean));
  } catch (e) {
    viewEl.replaceChildren(head, h('div', { class: 'state', role: 'alert' }, h('p', { class: 'state__title' }, 'Özet yüklenemedi'), h('p', {}, errText(e)),
      h('button', { type: 'button', class: 'btn btn--secondary', onclick: renderSummary }, 'Tekrar dene')));
  }
}

// ---- İŞLEM KAYDI ----
const ACTION = {
  giris: 'Giriş yaptı', cikis: 'Çıkış yaptı', giris_hatali: 'Hatalı giriş denemesi', giris_kilitli: 'Kilitli hesaba giriş denemesi', ilk_kurulum: 'İlk kurulum',
  durum: 'Durum değiştirdi', wa_onaylandi: 'WhatsApp onayı verdi', wa_onay_geri: 'WhatsApp onayını geri aldı', cagir: 'Çağırdı', tekrar_cagir: 'Tekrar çağırdı',
  whatsapp: 'WhatsApp mesajı', sira_baglantisi: 'Sıra bağlantısı üretti', kapidan_kayit: 'Kapıdan kayıt', ayar: 'Ayar değiştirdi', calisma_saatleri: 'Çalışma saatlerini değiştirdi',
  kapali_saat_ekle: 'Kapalı zaman ekledi', kapali_saat_sil: 'Kapalı zaman sildi', hizmet_ekle: 'Hizmet ekledi', hizmet_guncelle: 'Hizmet güncelledi', sablon_guncelle: 'Şablon güncelledi',
  kullanici_ekle: 'Kullanıcı ekledi', kullanici_ac: 'Kullanıcı açtı', kullanici_kapat: 'Kullanıcı kapattı', sifre_degistir: 'Şifre değiştirdi',
  yedek_alindi: 'Elle yedek aldı', yedek_hatasi: 'Yedek hatası', otomatik_iptal: 'Onaysız randevuyu otomatik iptal',
};

async function renderAudit(more = false) {
  if (!more) { S.audit = []; S.auditDone = false; }
  try {
    const before = more && S.audit.length ? `?before=${S.audit.at(-1).id}` : '';
    const rows = await api(`/api/staff/audit${before}`);
    S.audit.push(...rows);
    S.auditDone = rows.length < 200;
  } catch (e) {
    viewEl.replaceChildren(h('div', { class: 'state', role: 'alert' }, h('p', { class: 'state__title' }, 'Kayıtlar yüklenemedi'), h('p', {}, errText(e))));
    return;
  }
  const detail = (d) => {
    if (!d) return '';
    try {
      const o = JSON.parse(d);
      if (o.from && o.to) return `${STATUS[o.from]?.[0] ?? o.from} → ${STATUS[o.to]?.[0] ?? o.to}`;
      if (o.kind) return MSG_LABEL[o.kind] ?? o.kind;
      if (o.desk) return `Masa ${o.desk}`;
      return Object.keys(o).join(', ');
    } catch { return d; }
  };
  viewEl.replaceChildren(
    h('div', { class: 'view-head' }, h('div', { class: 'view-head__title' }, h('h1', { class: 't-title-lg', id: 'view-title', tabindex: '-1' }, 'İşlem kaydı'),
      h('p', { class: 't-body-sm t-secondary' }, 'Personelin ve sistemin yaptığı bütün işlemler, en yenisi üstte.'))),
    h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, ['Zaman', 'Kim', 'İşlem', 'Kayıt', 'Ayrıntı', 'IP'].map((c) => h('th', { scope: 'col' }, c)))),
      h('tbody', {}, S.audit.length ? S.audit.map((a) => h('tr', {},
        h('td', { class: 't-num' }, new Date(a.at).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })),
        h('td', {}, a.actor), h('td', {}, ACTION[a.action] ?? a.action), h('td', { class: 't-num' }, a.target ?? ''), h('td', {}, detail(a.detail)), h('td', { class: 't-num t-secondary' }, a.ip ?? '')))
        : h('tr', { class: 'empty-row' }, h('td', { colspan: '6' }, 'Henüz kayıt yok.'))))),
    ...(S.auditDone ? [] : [h('div', { class: 'load-more' }, h('button', { type: 'button', class: 'btn btn--secondary', onclick: () => renderAudit(true) }, 'Daha eski kayıtları göster'))]));
}

// ---- Yönlendirme ----
function route() {
  const [view, sub] = (location.hash.slice(1) || 'bugun').split('/');
  S.view = ['bugun', 'ayarlar', 'ozet', 'kayitlar'].includes(view) ? view : 'bugun';
  if (S.view === 'ayarlar' && sub) S.settingsTab = sub;
  document.querySelectorAll('.nav a[data-view]').forEach((a) => (a.dataset.view === S.view ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  document.title = `${{ bugun: 'Bugün', ayarlar: 'Ayarlar', ozet: 'Gün sonu', kayitlar: 'İşlem kaydı' }[S.view]} · Personel paneli`;
  renderAlerts();
  const done = () => requestAnimationFrame(() => $('view-title')?.focus({ preventScroll: true }));
  if (S.view === 'bugun') { renderToday(); loadToday({ passive: false }).then(done); }
  if (S.view === 'ayarlar') { if (S.settings && sub) { renderSettings(); } else loadSettings().then(done); }
  if (S.view === 'ozet') (S.today ? Promise.resolve() : loadToday()).then(renderSummary).then(done);
  if (S.view === 'kayitlar') renderAudit().then(done);
}
window.addEventListener('hashchange', route);

// ---- Hareketsizlik zaman aşımı ----
let lastActivity = Date.now();
['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((ev) => window.addEventListener(ev, () => { lastActivity = Date.now(); }, { passive: true }));
setInterval(async () => {
  if (Date.now() - lastActivity > (S.me?.idleMinutes ?? 30) * 60_000) {
    try { await rawApi('/api/staff/logout', { method: 'POST' }); } catch { /* zaten kapalı */ }
    location.href = '/panel/giris?zaman=1';
  }
}, 30_000);

$('logout').addEventListener('click', async () => {
  try { await rawApi('/api/staff/logout', { method: 'POST' }); } catch { /* */ }
  location.href = '/panel/giris';
});

async function init() {
  try {
    S.me = await rawApi('/api/staff/me');
  } catch (e) {
    location.href = e.status === 401 ? '/panel/giris' : '/panel/giris';
    return;
  }
  setCsrf(S.me.csrf);
  $('user-name').textContent = S.me.username;
  try { const info = await rawApi('/api/public/info'); $('office-name').textContent = `${info.office.name} · Panel`; S.services = info.services; } catch { /* */ }
  route();

  // Canlı: yeni randevu, iptal ve saat değişikliği sayfa yenilenmeden görünür; kısa bildirim çıkar
  let pending = null;
  const NOTE = {
    booked: (e) => `Yeni randevu: ${e.code} · ${e.time}`,
    cancelled: (e) => `${e.code} müşteri tarafından iptal edildi (${e.time}). Saat yeniden boş.`,
    rescheduled: (e) => (e.code ? `${e.code} saatini değiştirdi: ${e.from} → ${e.time}` : null),
    auto_cancel: () => 'Onaylanmayan randevu otomatik iptal edildi.',
  };
  liveStream('/api/staff/stream', {
    onEvent: (ev, e) => {
      if (ev !== 'change') return;
      const note = NOTE[e?.kind]?.(e);
      if (note) {
        toast(note, { ms: 6000 });
        if (e.kind === 'booked' || e.kind === 'rescheduled') S.highlight = e.code;
      }
      clearTimeout(pending);
      // Açık bir menü varken listeyi yeniden çizme; menü kapanınca güncellenir
      pending = setTimeout(function refresh() {
        if (document.querySelector('details.menu[open]') || dlg.open) { pending = setTimeout(refresh, 1000); return; }
        loadToday();
      }, 300);
    },
    onStatus: (s) => { $('offline').hidden = s !== 'offline'; },
    refetch: () => loadToday(),
  });
  // Gecikme uyarıları dakikada bir güncellensin
  setInterval(() => { if (S.view === 'bugun' && !dlg.open && !document.querySelector('details.menu[open]')) loadToday(); }, 60_000);
}

init();
