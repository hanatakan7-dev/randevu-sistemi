import { setLang, detectLang, mountLangSwitch, t, lang, onLangChange, formatDay, formatDate, hhmm } from '/js/i18n.js';
import { api, liveStream } from '/js/api.js';
import { h, icon, announce, withBusy, toast } from '/js/dom.js';

const app = document.getElementById('app');
const main = document.getElementById('main');

const state = {
  info: null,
  step: 'service', // service | time | details | done
  serviceId: null,
  date: null,
  start: null,
  slots: null, // { date, list } | 'loading' | 'error'
  form: { name: '', cc: '90', phone: '', kvkk: false },
  errors: {},
  result: null,
};

const STEPS = ['service', 'time', 'details'];

function service() {
  return state.info?.services.find((s) => s.id === state.serviceId) ?? null;
}
const sname = (s) => s.name[lang()] ?? s.name.tr;

// ---- Gezinme: telefonun geri tuşu bir önceki adıma döner ----
function go(step, { push = true } = {}) {
  state.step = step;
  if (push) history.pushState({ step }, '', location.pathname + location.search);
  render();
  const heading = app.querySelector('h1, h2');
  if (heading) { heading.setAttribute('tabindex', '-1'); heading.focus({ preventScroll: true }); }
  window.scrollTo({ top: 0 });
}
window.addEventListener('popstate', (e) => {
  const step = e.state?.step ?? 'service';
  if (state.step === 'done') { history.replaceState({ step: 'done' }, ''); return; }
  go(step, { push: false });
});

// ---- Görünümler ----
function progress(stepName) {
  const i = STEPS.indexOf(stepName);
  const labels = { service: t('book.stepService'), time: t('book.stepTime'), details: t('book.stepDetails') };
  return h('div', { class: 'progress' },
    h('div', { class: 'progress__bar', 'aria-hidden': 'true' },
      STEPS.map((s, j) => h('span', { class: 'progress__seg', dataset: { state: j < i ? 'done' : j === i ? 'current' : 'todo' } }))),
    h('p', { class: 'progress__label' },
      h('span', {}, t('book.stepOf', { n: i + 1, total: STEPS.length })),
      h('strong', {}, labels[stepName])));
}

function viewService() {
  const list = h('ul', { class: 'choice-list', role: 'list' },
    state.info.services.map((s) => h('li', {},
      h('button', {
        type: 'button',
        class: 'choice',
        'aria-pressed': String(s.id === state.serviceId),
        onclick: () => {
          if (state.serviceId !== s.id) { state.start = null; state.slots = null; }
          state.serviceId = s.id;
          state.errors = {};
          go('time');
          loadSlots();
        },
      },
      h('span', { class: 'choice__name' }, sname(s)),
      h('span', { class: 'choice__meta', 'aria-hidden': 'true' }, icon('next'))))));

  return h('section', { 'aria-labelledby': 'h-service' },
    h('header', { class: 'page-head' },
      h('h1', { class: 't-title-lg', id: 'h-service' }, t('book.title')),
      h('p', { class: 't-secondary' }, t('book.intro'))),
    progress('service'),
    h('h2', { class: 't-title-sm step-title' }, t('book.serviceTitle')),
    list);
}

/**
 * Saatleri çeker. live=true: başka bir müşteri saat aldığında/iptal ettiğinde arka planda yenileme
 * (iskelet gösterilmez, odak kaybolmaz). Seçili saat dolduysa seçim kaldırılır ve uyarı çıkar.
 */
async function loadSlots({ live = false } = {}) {
  if (!service() || !state.date) return;
  const date = state.date;
  if (!live) { state.slots = 'loading'; render(); }
  try {
    const r = await api(`/api/public/slots?date=${date}`);
    if (state.date !== date) return;
    state.slots = { date, list: r.slots };
    if (state.start != null && !r.slots.some((s) => s.start === state.start && s.state === 'open')) {
      state.start = null;
      if (live && ['time', 'details'].includes(state.step)) {
        state.errors = { time: 'book.slotTakenLive' };
        announce(t('book.slotTakenLive'));
        if (state.step === 'details') { go('time'); return; }
      }
    }
  } catch (e) {
    if (live) return; // canlı yenileme hatası sessiz geçer; bağlantı uyarısı ayrı gösterilir
    state.slots = { error: e.code };
  }
  if (state.step === 'time') {
    const focused = document.activeElement?.closest?.('.slot') ? document.activeElement.querySelector('span')?.textContent : null;
    render();
    // Canlı yenilemede klavye odağı aynı saatte kalsın
    if (focused) [...app.querySelectorAll('.slot')].find((b) => b.querySelector('span')?.textContent === focused)?.focus();
  }
}

function slotButton(s) {
  const time = hhmm(s.start);
  const disabled = s.state !== 'open';
  const stateText = s.state === 'full' ? t('book.slotFull') : s.state === 'past' ? t('book.slotPast') : '';
  return h('li', {},
    h('button', {
      type: 'button',
      class: 'slot',
      disabled,
      'aria-pressed': String(state.start === s.start),
      'aria-label': stateText ? `${time}, ${stateText}` : time,
      onclick: () => {
        state.start = s.start;
        state.errors = {};
        render();
        app.querySelector('.slot[aria-pressed="true"]')?.focus();
        announce(`${time}`);
      },
    }, h('span', {}, time), stateText ? h('span', { class: 'slot__state', 'aria-hidden': 'true' }, stateText) : null));
}

function viewTime() {
  const svc = service();
  const dates = state.info.dates;
  const tabs = h('div', { class: 'daytabs', role: 'tablist', 'aria-label': t('book.dayTabs') },
    dates.map((d) => h('button', {
      type: 'button',
      role: 'tab',
      class: 'daytab',
      id: `tab-${d}`,
      'aria-selected': String(d === state.date),
      'aria-controls': 'slot-panel',
      tabindex: d === state.date ? '0' : '-1',
      onclick: () => { if (state.date !== d) { state.date = d; state.start = null; loadSlots(); } },
      onkeydown: (e) => {
        if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
        const i = dates.indexOf(state.date);
        const next = dates[(i + (e.key === 'ArrowRight' ? 1 : -1) + dates.length) % dates.length];
        state.date = next; state.start = null; loadSlots();
        requestAnimationFrame(() => document.getElementById(`tab-${next}`)?.focus());
      },
    }, formatDay(d, state.info.today), h('span', { class: 'daytab__date' }, shortDate(d)))));

  let body;
  if (state.slots === 'loading' || state.slots == null) {
    body = h('ul', { class: 'slot-grid', 'aria-busy': 'true', 'aria-label': t('common.loading') },
      Array.from({ length: 12 }, () => h('li', {}, h('div', { class: 'skeleton skeleton--slot' }))));
  } else if (state.slots.error) {
    body = h('div', { class: 'state', role: 'alert' }, icon('alert'),
      h('p', { class: 'state__title' }, t('errors.load_failed')),
      h('p', {}, t(`errors.${state.slots.error}`)),
      h('button', { type: 'button', class: 'btn btn--secondary', onclick: loadSlots }, t('common.retry')));
  } else if (state.slots.list.length === 0) {
    body = h('div', { class: 'state' }, icon('info'),
      h('p', { class: 'state__title' }, t('book.closedTitle')),
      h('p', {}, t('book.closedBody')));
  } else if (!state.slots.list.some((s) => s.state === 'open')) {
    body = h('div', { class: 'state' }, icon('clock'),
      h('p', { class: 'state__title' }, t('book.noSlotsTitle')),
      h('p', { class: 'measure' }, t('book.noSlotsBody')));
  } else {
    const morning = state.slots.list.filter((s) => s.start < 13 * 60);
    const afternoon = state.slots.list.filter((s) => s.start >= 13 * 60);
    body = h('div', {},
      [[t('book.morning'), morning], [t('book.afternoon'), afternoon]].filter(([, l]) => l.length).map(([title, l]) =>
        h('div', { class: 'slot-group', role: 'group', 'aria-label': title },
          h('h3', { class: 't-overline slot-group__title' }, title),
          h('ul', { class: 'slot-grid', role: 'list' }, l.map(slotButton)))));
  }

  return h('section', { 'aria-labelledby': 'h-time' },
    progress('time'),
    h('h1', { class: 't-title step-title', id: 'h-time' }, t('book.timeTitle')),
    h('p', { class: 'step-sub' }, t('book.timeFor', { service: sname(svc) })),
    liveNotice(),
    dates.length > 1 ? tabs : null,
    h('div', { id: 'slot-panel', role: dates.length > 1 ? 'tabpanel' : null, 'aria-labelledby': dates.length > 1 ? `tab-${state.date}` : null }, body),
    h('p', { class: 't-caption t-secondary live-note' }, t('book.liveNote')),
    state.errors.time?.startsWith('book.') ? null : errorBox('time'),
    h('div', { class: 'actions actions--split' },
      h('button', { type: 'button', class: 'btn btn--secondary', onclick: () => history.back() }, icon('back'), t('common.back')),
      h('button', {
        type: 'button',
        class: 'btn btn--primary',
        onclick: () => {
          if (state.start == null) { state.errors = { time: 'pick_time' }; render(); app.querySelector('.step-error')?.focus(); return; }
          go('details');
        },
      }, t('common.continue'))));
}

const shortDate = (d) => formatDate(d, { short: true });

/** Başka bir müşteri seçili saati aldığında üstte görünen uyarı */
function liveNotice() {
  const code = state.errors.time;
  if (!code?.startsWith('book.')) return null;
  return h('div', { class: 'notice notice--warning live-notice', role: 'alert' }, icon('clock'), h('p', { class: 'notice__body' }, t(code)));
}

function errorBox(key) {
  const code = state.errors[key];
  if (!code) return null;
  return h('div', { class: 'notice notice--danger step-error', role: 'alert', tabindex: '-1' }, icon('alert'), h('div', { class: 'notice__body' }, t(`errors.${code}`)));
}

function fieldError(id, key) {
  const code = state.errors[key];
  return h('p', { class: 'field__error', id }, code ? t(`errors.${code}`) : '');
}

function viewDetails() {
  const svc = service();
  const f = state.form;
  const ccNames = { 90: 'Türkiye', 993: 'Türkmenistan', 7: 'Россия / Казахстан', 998: 'Oʻzbekiston', 994: 'Azərbaycan', 996: 'Кыргызстан', 992: 'Тоҷикистон', 380: 'Україна', 375: 'Беларусь', 995: 'საქართველო', 49: 'Deutschland' };

  const nameInput = h('input', {
    class: 'input', id: 'f-name', name: 'name', type: 'text', autocomplete: 'name', required: true,
    maxlength: '80', placeholder: t('book.namePlaceholder'), value: f.name,
    'aria-invalid': state.errors.name ? 'true' : null, 'aria-describedby': 'e-name',
    oninput: (e) => { f.name = e.target.value; },
  });
  const cc = h('select', {
    class: 'select', id: 'f-cc', name: 'cc', autocomplete: 'tel-country-code', 'aria-label': t('book.ccLabel'),
    onchange: (e) => { f.cc = e.target.value; },
  }, state.info.countryCodes.map((c) => h('option', { value: c, selected: c === f.cc, title: ccNames[c] }, `+${c}`)));
  const phone = h('input', {
    class: 'input t-num', id: 'f-phone', name: 'phone', type: 'tel', inputmode: 'tel', autocomplete: 'tel-national', required: true,
    maxlength: '20', placeholder: t('book.phonePlaceholder'), value: f.phone,
    'aria-invalid': state.errors.phone ? 'true' : null, 'aria-describedby': 'h-phone e-phone',
    oninput: (e) => { f.phone = e.target.value; },
  });
  const kvkk = h('input', {
    type: 'checkbox', id: 'f-kvkk', name: 'kvkk', checked: f.kvkk,
    'aria-invalid': state.errors.kvkk ? 'true' : null, 'aria-describedby': 'kvkk-text e-kvkk',
    onchange: (e) => { f.kvkk = e.target.checked; },
  });

  const submit = h('button', { type: 'submit', class: 'btn btn--primary btn--block' }, t('book.submit'));

  const form = h('form', {
    class: 'form-grid', novalidate: true,
    onsubmit: async (e) => {
      e.preventDefault();
      const errs = {};
      if (f.name.trim().split(/\s+/).length < 2 || f.name.trim().length < 3) errs.name = 'name_invalid';
      if (f.phone.replace(/\D/g, '').length < 6) errs.phone = 'phone_invalid';
      if (!f.kvkk) errs.kvkk = 'kvkk_required';
      state.errors = errs;
      if (Object.keys(errs).length) { render(); focusFirstError(); return; }
      await withBusy(submit, async () => {
        try {
          state.result = await api('/api/public/appointments', {
            method: 'POST',
            body: { serviceId: svc.id, date: state.date, start: state.start, name: f.name, cc: f.cc, phone: f.phone, lang: lang(), kvkk: f.kvkk },
          });
          history.replaceState({ step: 'done' }, '');
          go('done', { push: false });
        } catch (err) {
          const map = { name_invalid: 'name', phone_invalid: 'phone', kvkk_required: 'kvkk' };
          if (err.code.startsWith('slot_')) {
            state.start = null;
            // Aynı anda başka biri aldıysa: "Seçtiğiniz saat az önce doldu. Başka bir saat seçin."
            state.errors = { time: err.code === 'slot_full' ? 'book.slotTakenLive' : err.code };
            go('time');
            loadSlots();
            return;
          }
          state.errors = { [map[err.code] ?? 'form']: err.code };
          render();
          focusFirstError();
        }
      });
    },
  },
  h('div', { class: 'field' },
    h('label', { class: 'field__label', for: 'f-name' }, t('book.nameLabel')),
    nameInput,
    fieldError('e-name', 'name')),
  h('div', { class: 'field' },
    h('label', { class: 'field__label', for: 'f-phone' }, t('book.phoneLabel')),
    h('div', { class: 'phone-row' }, cc, phone),
    h('p', { class: 'field__hint', id: 'h-phone' }, t('book.phoneHint')),
    fieldError('e-phone', 'phone')),
  h('div', { class: 'kvkk' },
    h('p', { class: 'kvkk__title' }, t('book.kvkkTitle')),
    h('p', { class: 'kvkk__text', id: 'kvkk-text' }, t('book.kvkkText')),
    h('label', { class: 'check', for: 'f-kvkk' }, kvkk, h('span', {}, t('book.kvkkCheck'))),
    fieldError('e-kvkk', 'kvkk')),
  state.info.autoCancel ? h('div', { class: 'notice notice--warning' }, icon('info'), h('p', { class: 'notice__body' }, t('book.autoCancelNote', { n: state.info.autoCancel }))) : null,
  errorBox('form'),
  submit);

  return h('section', { 'aria-labelledby': 'h-details' },
    progress('details'),
    h('h1', { class: 't-title step-title', id: 'h-details' }, t('book.detailsTitle')),
    h('dl', { class: 'summary', 'aria-label': t('book.summary') },
      summaryRow(t('common.service'), sname(svc)),
      summaryRow(t('common.day'), formatDay(state.date, state.info.today)),
      summaryRow(t('common.time'), hhmm(state.start))),
    form,
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => history.back() }, icon('back'), t('common.back'))));
}

function summaryRow(k, v) {
  return h('div', { class: 'summary__row' }, h('dt', {}, k), h('dd', {}, v));
}

function focusFirstError() {
  requestAnimationFrame(() => {
    const el = app.querySelector('[aria-invalid="true"]') ?? app.querySelector('.step-error');
    el?.focus();
  });
}

function viewDone() {
  const r = state.result;
  const copy = async (url) => {
    try { await navigator.clipboard.writeText(url); toast(t('common.copied')); } catch { /* izin yok */ }
  };
  return h('section', { 'aria-labelledby': 'h-done' },
    h('div', { class: 'done-head' },
      h('span', { class: 'done-head__icon', 'aria-hidden': 'true' }, icon('check')),
      h('h1', { class: 't-title-lg', id: 'h-done' }, t('done.title'))),
    h('div', { class: 'codebox on-inverse' },
      h('p', { class: 't-overline codebox__label' }, t('done.codeLabel')),
      h('p', { class: 'codebox__code' }, r.code),
      h('p', { class: 't-body-sm codebox__label' }, t('done.codeHint'))),
    h('dl', { class: 'deflist done-details' },
      h('dt', {}, t('common.day')), h('dd', {}, formatDay(r.date, state.info.today)),
      h('dt', {}, t('common.time')), h('dd', { class: 't-num' }, r.time),
      h('dt', {}, t('common.service')), h('dd', {}, r.service.name[lang()] ?? r.service.name.tr),
      h('dt', {}, t('common.address')), h('dd', {}, r.address)),
    h('div', { class: 'stack' },
      h('a', { class: 'btn btn--wa btn--block', href: r.waUrl, target: '_blank', rel: 'noopener' }, icon('wa'), t('done.waButton')),
      h('p', { class: 't-caption t-secondary' }, t('done.waHint')),
      h('a', { class: 'btn btn--primary btn--block', href: r.manageUrl }, t('done.manageButton')),
      h('p', { class: 't-caption t-secondary' }, t('done.manageHint'))),
    h('div', { class: 'links' },
      h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => copy(r.manageUrl) }, icon('copy'), t('common.copyLink')),
      h('a', { class: 'btn btn--ghost', href: '/' }, t('common.newBooking'))));
}

function render() {
  if (!state.info) return;
  const views = { service: viewService, time: viewTime, details: viewDetails, done: viewDone };
  if (state.step !== 'service' && state.step !== 'done' && !service()) state.step = 'service';
  if (state.step === 'details' && state.start == null) state.step = 'time';
  if (state.step === 'done' && !state.result) state.step = 'service';
  app.replaceChildren(views[state.step]());
}

async function init() {
  await setLang(detectLang());
  mountLangSwitch(document.querySelector('[data-langswitch]'), () => render());
  onLangChange(() => render());
  try {
    state.info = await api('/api/public/info');
  } catch (e) {
    app.replaceChildren(h('div', { class: 'state', role: 'alert' }, icon('alert'),
      h('p', { class: 'state__title' }, t('errors.load_failed')),
      h('p', {}, t(`errors.${e.code}`)),
      h('button', { type: 'button', class: 'btn btn--secondary', onclick: () => location.reload() }, t('common.retry'))));
    return;
  }
  document.getElementById('office-name').textContent = state.info.office.name;
  state.date = state.info.dates[0];
  history.replaceState({ step: 'service' }, '');
  render();
  main.removeAttribute('aria-busy');

  // Canlı: başka bir müşteri saat alınca/iptal edince saat listesi yenilenir (yalnız boş/dolu bilgisi gelir)
  const offline = document.getElementById('offline');
  liveStream('/api/public/events', {
    onEvent: (ev, data) => {
      if (ev !== 'slots') return;
      if (data?.date && data.date !== state.date) return;
      if (['time', 'details'].includes(state.step)) loadSlots({ live: true });
    },
    onStatus: (st) => {
      offline.hidden = st !== 'offline';
      offline.replaceChildren(icon('wifiOff'), h('span', {}, t('common.offline')));
    },
    refetch: async () => { if (['time', 'details'].includes(state.step)) await loadSlots({ live: true }); },
  });
}

init();
