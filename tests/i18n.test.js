import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import * as A from '../src/domain/appointments.js';
import { customerConfirmLink, staffMessageLink, TEMPLATE_KINDS } from '../src/domain/messages.js';
import { freshDb, at, book } from './helpers.js';

const dir = join(import.meta.dirname, '..', 'public', 'i18n');
const load = (l) => JSON.parse(readFileSync(join(dir, `${l}.json`), 'utf8'));

function flatKeys(o, p = '') {
  return Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flatKeys(v, `${p}${k}.`) : [`${p}${k}`]));
}

test('üç dil dosyası var ve aynı anahtarlara sahip', () => {
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  assert.deepEqual(files, ['ru.json', 'tk.json', 'tr.json']);
  const tr = flatKeys(load('tr')).sort();
  for (const l of ['ru', 'tk']) {
    const other = flatKeys(load(l)).sort();
    assert.deepEqual(other.filter((k) => !tr.includes(k)), [], `${l}: fazla anahtar`);
    assert.deepEqual(tr.filter((k) => !other.includes(k)), [], `${l}: eksik anahtar`);
  }
});

test('çeviriler boş değil ve yer tutucular eşleşiyor', () => {
  const tr = load('tr');
  const get = (o, k) => k.split('.').reduce((x, p) => x?.[p], o);
  for (const l of ['ru', 'tk']) {
    const other = load(l);
    for (const k of flatKeys(tr)) {
      const a = get(tr, k), b = get(other, k);
      assert.ok(String(b).trim().length > 0, `${l}.${k} boş`);
      const ph = (s) => (String(s).match(/\{\w+\}/g) ?? []).sort().join(',');
      assert.equal(ph(b), ph(a), `${l}.${k} yer tutucuları farklı`);
    }
  }
});

test('her API hata kodunun 3 dilde metni var', () => {
  const codes = ['kvkk_required', 'name_invalid', 'phone_invalid', 'phone_limit', 'slot_full', 'slot_past', 'slot_closed',
    'slot_date', 'not_editable', 'link_invalid', 'rate_limited', 'service_not_found', 'server_error', 'network'];
  for (const l of ['tr', 'ru', 'tk']) {
    const e = load(l).errors;
    for (const c of codes) assert.ok(e[c], `${l}.errors.${c} eksik`);
  }
});

test('müşterinin diline göre WhatsApp mesajı', () => {
  const db = freshDb();
  at('08:00');
  const ru = book(db, { start: 600, lang: 'ru' }, A);
  const tk = book(db, { start: 660, lang: 'tk' }, A);
  assert.match(decodeURIComponent(customerConfirmLink(db, ru.appt)), /Мой код записи: A-1/);
  assert.match(decodeURIComponent(customerConfirmLink(db, tk.appt)), /Nobat kodum: A-2/);
  for (const k of TEMPLATE_KINDS) {
    const msg = staffMessageLink(db, ru.appt, k);
    assert.ok(msg.url.startsWith('https://wa.me/90555'), 'müşteri numarasına gider');
    assert.ok(!/\{\w+\}/.test(msg.text), `${k}: doldurulmamış yer tutucu kalmamalı`);
  }
  assert.match(staffMessageLink(db, tk.appt, 'onay').text, /Hyzmat: /);
  assert.match(staffMessageLink(db, ru.appt, 'onay').text, /Услуга: /);
});

test('bilinmeyen dil Türkçeye düşer', () => {
  const db = freshDb();
  at('08:00');
  const r = book(db, { start: 600, lang: 'de' }, A);
  assert.equal(r.appt.lang, 'tr');
});
