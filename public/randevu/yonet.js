import { setLang, detectLang, mountLangSwitch, t, lang, onLangChange, formatDay, formatDate, hhmm } from '/js/i18n.js';
import { api, liveStream } from '/js/api.js';
import { h, icon, withBusy, announce } from '/js/dom.js';

const token = location.pathname.split('/').filter(Boolean)[1] ?? '';
const app = document.getElementById('app');
const dlg = document.getElementById('confirm');

const state = { appt: null, error: null, editing: false, date: null, slots: null, pick: null, notice: null, actionError: null };
const today = () => state.appt?.today ?? new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });

async function load() {
  try {
    state.appt = await api(`/api/public/manage/${token}`);
    state.error = null;
  } catch (e) {
    state.error = e.code;
  }
  render();
}

async function loadSlots({ live = false } = {}) {
  if (!live) { state.slots = 'loading'; render(); }
  try {
    const r = await api(`/api/public/manage/${token}/slots?date=${state.date}`);
    state.slots = r;
    // Seçtiği yeni saat bu arada başkası tarafından alındıysa seçimi kaldır ve haber ver
    if (live && state.pick != null && !r.slots.some((s) => s.start === state.pick && s.state === 'open')) {
      state.pick = null;
      state.actionError = 'book.slotTakenLive';
      announce(t('book.slotTakenLive'));
    }
  } catch (e) {
    if (live) return;
    state.slots = { error: e.code };
  }
  render();
}

// Müşteriye gösterilen durumlar: onaylandı / iptal / tamamlandı / gelinmedi
function statusBadge(status) {
  const tone = { onaylandi: 'success', tamamlandi: 'info', gelmedi: 'danger', iptal: 'danger' }[status] ?? 'info';
  return h('span', { class: `badge badge--${tone}` }, t(`cstatus.${status}`));
}

function dayText(date, td) {
  const rel = formatDay(date, td);
  const full = formatDate(date, { short: true });
  return rel === formatDate(date) ? formatDate(date) : `${rel}, ${full}`;
}

function slotsView() {
  if (state.slots === 'loading' || !state.slots) {
    return h('ul', { class: 'slot-grid', 'aria-busy': 'true' }, Array.from({ length: 8 }, () => h('li', {}, h('div', { class: 'skeleton skeleton--slot' }))));
  }
  if (state.slots.error) {
    return h('div', { class: 'state', role: 'alert' }, h('p', {}, t(`errors.${state.slots.error}`)),
      h('button', { type: 'button', class: 'btn btn--secondary', onclick: loadSlots }, t('common.retry')));
  }
  const open = state.slots.slots.filter((s) => s.state === 'open');
  if (!open.length) {
    return h('div', { class: 'state' }, h('p', { class: 'state__title' }, t('book.noSlotsTitle')), h('p', {}, t('book.noSlotsBody')));
  }
  return h('ul', { class: 'slot-grid', role: 'list' }, state.slots.slots.map((s) => {
    const isCurrent = state.slots.current === s.start;
    const st = s.state === 'full' ? t('book.slotFull') : s.state === 'past' ? t('book.slotPast') : '';
    return h('li', {}, h('button', {
      type: 'button',
      class: 'slot',
      disabled: s.state !== 'open',
      'aria-pressed': String(state.pick === s.start),
      'data-current': String(isCurrent),
      'aria-label': [hhmm(s.start), st, isCurrent ? t('manage.current') : ''].filter(Boolean).join(', '),
      onclick: () => { state.pick = s.start; state.actionError = null; render(); app.querySelector('.slot[aria-pressed="true"]')?.focus(); },
    }, h('span', {}, hhmm(s.start)), st ? h('span', { class: 'slot__state', 'aria-hidden': 'true' }, st) : null));
  }));
}

function render() {
  if (state.error) {
    app.replaceChildren(h('div', { class: 'state' }, icon('alert'),
      h('h1', { class: 'state__title' }, t('manage.invalidTitle')),
      h('p', { class: 'measure' }, t(`errors.${state.error}`)),
      h('a', { class: 'btn btn--primary', href: '/' }, t('common.newBooking'))));
    return;
  }
  const a = state.appt;
  if (!a) return;
  const td = today();

  const parts = [
    h('header', { class: 'page-head' }, h('h1', { class: 't-title-lg' }, t('manage.title'))),
    state.notice ? h('div', { class: 'notice notice--success', role: 'status' }, icon('check'), h('p', { class: 'notice__body' }, state.notice)) : null,
    h('div', { class: 'codebox on-inverse' },
      h('p', { class: 't-overline codebox__label' }, t('done.codeLabel')),
      h('p', { class: 'codebox__code' }, a.code),
      h('p', {}, statusBadge(a.status))),
    h('dl', { class: 'deflist done-details' },
      h('dt', {}, t('common.day')), h('dd', {}, dayText(a.date, td)),
      h('dt', {}, t('common.time')), h('dd', { class: 't-num' }, hhmm(a.start)),
      h('dt', {}, t('common.service')), h('dd', {}, a.service.name[lang()] ?? a.service.name.tr),
      h('dt', {}, t('common.address')), h('dd', {}, a.address)),
  ];

  if (!a.editable) {
    if (a.status === 'onaylandi') parts.push(h('div', { class: 'notice' }, icon('info'), h('p', { class: 'notice__body' }, t('manage.notEditable'))));
    parts.push(h('div', { class: 'links' }, h('a', { class: 'btn btn--ghost', href: '/' }, t('common.newBooking'))));
  } else if (!state.editing) {
    parts.push(h('div', { class: 'stack' },
      h('button', {
        type: 'button', class: 'btn btn--primary btn--block',
        onclick: () => { state.editing = true; state.date = a.date; state.pick = null; state.notice = null; loadSlots(); },
      }, t('manage.changeTime')),
      h('a', { class: 'btn btn--wa btn--block', href: a.waUrl, target: '_blank', rel: 'noopener' }, icon('wa'), t('done.waButton')),
      h('button', { type: 'button', class: 'btn btn--danger btn--block', onclick: askCancel }, t('manage.cancel'))));
  } else {
    const save = h('button', { type: 'button', class: 'btn btn--primary' }, t('manage.saveTime'));
    save.addEventListener('click', () => withBusy(save, async () => {
      if (state.pick == null) { state.actionError = 'pick_time'; render(); app.querySelector('.step-error')?.focus(); return; }
      try {
        state.appt = await api(`/api/public/manage/${token}/reschedule`, { method: 'POST', body: { date: state.date, start: state.pick } });
        state.editing = false;
        state.notice = t('manage.rescheduled', { time: hhmm(state.appt.start) });
        render();
        announce(state.notice);
      } catch (e) {
        state.actionError = e.code;
        if (e.code.startsWith('slot_')) { state.pick = null; await loadSlots(); }
        render();
      }
    }));
    parts.push(h('section', { 'aria-labelledby': 'h-new', class: 'stack' },
      h('h2', { class: 't-title-sm', id: 'h-new' }, t('manage.chooseNew')),
      a.dates.length > 1 ? h('div', { class: 'daytabs', role: 'group', 'aria-label': t('book.dayTabs') },
        a.dates.map((d) => h('button', {
          type: 'button', class: 'daytab', 'aria-pressed': String(d === state.date),
          onclick: () => { if (d !== state.date) { state.date = d; state.pick = null; loadSlots(); } },
        }, formatDay(d, td), h('span', { class: 'daytab__date' }, formatDate(d, { short: true }))))) : null,
      slotsView(),
      state.actionError ? h('div', { class: 'notice notice--danger step-error', role: 'alert', tabindex: '-1' }, icon('alert'), h('p', { class: 'notice__body' },
        state.actionError === 'pick_time' ? t('manage.pickFirst')
          : state.actionError === 'slot_full' || state.actionError === 'book.slotTakenLive' ? t('book.slotTakenLive')
            : t(`errors.${state.actionError}`))) : null,
      h('div', { class: 'actions actions--split' },
        h('button', { type: 'button', class: 'btn btn--secondary', onclick: () => { state.editing = false; state.actionError = null; render(); } }, t('manage.keep')),
        save)));
  }
  app.replaceChildren(...parts.filter(Boolean));
}

function askCancel() {
  const a = state.appt;
  document.getElementById('confirm-title').textContent = t('manage.cancelTitle', { code: a.code });
  document.getElementById('confirm-body').textContent = t('manage.cancelBody');
  const yes = document.getElementById('confirm-yes');
  const no = document.getElementById('confirm-no');
  yes.textContent = t('manage.cancel');
  no.textContent = t('manage.keep');
  no.onclick = () => dlg.close();
  yes.onclick = () => withBusy(yes, async () => {
    try {
      state.appt = await api(`/api/public/manage/${token}/cancel`, { method: 'POST' });
      state.notice = t('manage.cancelled');
      dlg.close();
      render();
      announce(state.notice);
    } catch (e) {
      dlg.close();
      state.actionError = e.code;
      await load();
    }
  });
  dlg.showModal();
  no.focus();
}

async function init() {
  await setLang(detectLang());
  mountLangSwitch(document.querySelector('[data-langswitch]'), () => render());
  onLangChange(() => render());
  try {
    const info = await api('/api/public/info');
    document.getElementById('office-name').textContent = info.office.name;
  } catch { /* başlık boş kalır */ }
  await load();
  if (state.error) return;

  // Canlı: personel durumu değiştirince ve saatler dolup boşalınca sayfa yenilenmeden güncellenir
  const offline = document.getElementById('offline');
  const refresh = async () => {
    try { state.appt = await api(`/api/public/manage/${token}`); } catch { return; }
    if (state.editing) await loadSlots({ live: true }); else render();
  };
  liveStream('/api/public/events', {
    onEvent: (ev) => { if (ev === 'slots') refresh(); },
    onStatus: (st) => {
      offline.hidden = st !== 'offline';
      offline.replaceChildren(icon('wifiOff'), h('span', {}, t('common.offline')));
    },
    refetch: refresh,
  });
}

init();
