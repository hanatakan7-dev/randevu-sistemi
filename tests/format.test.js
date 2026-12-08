import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fmtPhone, hhmm, addDays, fillTemplate, joinPhone, pluralText } from '../public/js/format.js';
import { fill, waLink } from '../src/domain/messages.js';
import { hhmm as serverHhmm, parseHHMM, addDays as serverAddDays } from '../src/domain/clock.js';

test('fmtPhone: Türkiye, Türkmenistan, Rusya ve diğerleri', () => {
  assert.equal(fmtPhone('905551000002'), '+90 555 100 00 02');
  assert.equal(fmtPhone('99365123456'), '+993 65 12 34 56');
  assert.equal(fmtPhone('79161234567'), '+7 916 123 45 67');
  assert.equal(fmtPhone('998901234567'), '+998 901234567');
  assert.equal(fmtPhone('+90 (555) 100-00-02'), '+90 555 100 00 02', 'rakam dışı karakterler atılır');
  assert.equal(fmtPhone(''), '');
  assert.equal(fmtPhone(null), '');
  assert.equal(fmtPhone('12345'), '+12345', 'bilinmeyen ülke kodu olduğu gibi');
});

test('joinPhone: ülke kodu + elle yazılan numara', () => {
  assert.equal(joinPhone('90', '0555 100 00 02'), '905551000002');
  assert.equal(joinPhone('993', '65-12-34-56'), '99365123456');
  assert.equal(joinPhone('90', ''), '');
  assert.equal(joinPhone('90', '   '), '');
});

test('hhmm ve parseHHMM birbirinin tersi; istemci ve sunucu aynı sonucu verir', () => {
  for (const m of [0, 5, 540, 545, 779, 1080, 1439]) {
    assert.equal(hhmm(m), serverHhmm(m));
    assert.equal(parseHHMM(hhmm(m)), m);
  }
  assert.equal(hhmm(545), '09:05');
  assert.equal(parseHHMM('9:5'), null);
  assert.equal(parseHHMM('25:00'), null);
  assert.equal(parseHHMM('12:60'), null);
});

test('addDays: ay ve yıl geçişi; istemci ve sunucu aynı', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(serverAddDays('2026-12-31', 1), addDays('2026-12-31', 1));
});

test('fillTemplate / fill: yer tutucular; bilinmeyenler korunur', () => {
  const vars = { kod: 'A-12', masa: 2 };
  assert.equal(fillTemplate('Kod: {kod}\nMasa {masa} {yok}', vars), 'Kod: A-12\nMasa 2 {yok}');
  assert.equal(fill('Kod: {kod}\nMasa {masa} {yok}', vars), fillTemplate('Kod: {kod}\nMasa {masa} {yok}', vars));
  assert.equal(fillTemplate('{kod}{kod}', vars), 'A-12A-12');
});

test('waLink: numara yalnız rakam, metin kodlanmış (satır sonu dahil)', () => {
  const url = waLink('+90 555 100 00 02', 'Kod: A-1\nSaat: 10:00');
  assert.equal(url, 'https://wa.me/905551000002?text=Kod%3A%20A-1%0ASaat%3A%2010%3A00');
});

test('pluralText: Rusça çoğul kuralları ve sıfır biçimi', () => {
  const ru = { zero: 'Записей нет', one: '{n} запись', few: '{n} записи', many: '{n} записей', other: '{n} записи' };
  assert.equal(pluralText(ru, 0, 'ru-RU'), 'Записей нет');
  assert.equal(pluralText(ru, 1, 'ru-RU'), '1 запись');
  assert.equal(pluralText(ru, 3, 'ru-RU'), '3 записи');
  assert.equal(pluralText(ru, 5, 'ru-RU'), '5 записей');
  assert.equal(pluralText(ru, 22, 'ru-RU'), '22 записи');
  assert.equal(pluralText({ one: '{n} randevu', other: '{n} randevu' }, 4, 'tr-TR'), '4 randevu');
});

test('kaynak kodda kaybolmuş ters eğik çizgi kalmadı (bilinen bozulma kalıpları)', () => {
  const files = ['public/panel/panel.js', 'public/js/format.js', 'src/domain/tokens.js', 'src/routes/staff.js', 'src/routes/public.js', 'public/randevu/randevu.js'];
  for (const f of files) {
    const s = readFileSync(join(import.meta.dirname, '..', f), 'utf8');
    // "\d{10}" yerine "d{10}", "\s+" yerine "/s+" gibi
    assert.doesNotMatch(s, /\/\^?\d*d\{\d+\}/, `${f}: \\d kaybolmuş olabilir`);
    assert.doesNotMatch(s, /\(\/s\+\/|\(\/D\/g/, `${f}: \\s veya \\D kaybolmuş olabilir`);
  }
});
