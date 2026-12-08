import { api } from '/js/api.js';
import { h, icon, withBusy } from '/js/dom.js';

const $ = (id) => document.getElementById(id);
const form = $('form');
let setupMode = false;

const ERRORS = {
  invalid: 'Kullanıcı adı veya şifre hatalı. 5 hatalı denemeden sonra giriş 15 dakika kilitlenir.',
  locked: 'Çok fazla hatalı deneme yapıldı. Giriş geçici olarak kilitlendi.',
  too_short: 'Şifre en az 12 karakter olmalı.',
  needs_letter_digit: 'Şifrede en az bir harf ve bir rakam bulunsun.',
  contains_username: 'Şifre kullanıcı adınızı içermesin.',
  too_simple: 'Daha karmaşık bir şifre seçin.',
  username_invalid: 'Kullanıcı adı 3–32 karakter olsun; harf, rakam, nokta, tire veya alt çizgi kullanın.',
  mismatch: 'İki şifre aynı değil. Tekrar yazın.',
  network: 'Sunucuya ulaşılamadı. Bilgisayarda sistemin açık olduğundan emin olun.',
  server_error: 'İşlem tamamlanamadı. Tekrar deneyin.',
};

function showNotice(text, tone = 'danger') {
  $('notice').replaceChildren(text ? h('div', { class: `notice notice--${tone}` }, icon(tone === 'danger' ? 'alert' : 'info'), h('p', { class: 'notice__body' }, text)) : '');
}

async function init() {
  const params = new URLSearchParams(location.search);
  if (params.has('zaman')) showNotice('Uzun süre işlem yapılmadığı için oturumunuz kapatıldı. Tekrar giriş yapın.', 'info');
  if (params.has('sifre')) showNotice('Şifreniz değişti. Yeni şifrenizle giriş yapın.', 'info');
  try {
    const r = await api('/api/staff/setup-needed');
    if (r.needed) {
      setupMode = true;
      $('title').textContent = 'İlk kurulum';
      $('subtitle').textContent = 'Yönetici hesabını oluşturun. Bu hesapla diğer personeli ekleyebilirsiniz.';
      $('password').autocomplete = 'new-password';
      $('pw-hint').hidden = false;
      $('confirm-field').hidden = false;
      $('submit').textContent = 'Yönetici hesabını oluştur';
    }
  } catch { /* giriş formu kalır */ }
  $('username').focus();
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const username = $('username').value.trim();
  const password = $('password').value;
  withBusy($('submit'), async () => {
    showNotice('');
    try {
      if (setupMode) {
        if (password !== $('password2').value) { showNotice(ERRORS.mismatch); $('password2').focus(); return; }
        await api('/api/staff/setup', { method: 'POST', body: { username, password } });
      }
      await api('/api/staff/login', { method: 'POST', body: { username, password } });
      location.href = '/panel';
    } catch (err) {
      let msg = ERRORS[err.code] ?? ERRORS.server_error;
      if (err.code === 'locked' && err.data?.until) {
        const t = new Date(err.data.until).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
        msg = `Çok fazla hatalı deneme yapıldı. Saat ${t} sonra tekrar deneyin.`;
      }
      showNotice(msg);
      $('password').value = '';
      $('password').focus();
    }
  });
});

init();
