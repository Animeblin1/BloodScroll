(() => {
  'use strict';

  const apiKey = 'bloodscroll.auth.api';
  const scriptBase = document.currentScript?.src || document.baseURI;
  let qrLibrary;
  let countdown;
  let current;
  let credentials;
  let restarting = false;

  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function mark() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 80 80');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('auth-mark');
    const shape = (d, fill) => {
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', d);
      path.setAttribute('fill', fill);
      svg.append(path);
    };
    shape('M40 1C34 13 10 29 10 48a30 30 0 0 0 60 0C70 29 46 13 40 1Z', 'currentColor');
    shape('M22 46 55 32q3-1 2.4 2L52 60q-.5 3-3 1L37 52q-1-1 .4-2L50 38 32 49q-1 .6-3 0Z', 'white');
    shape('M33 51 35 59 40 54 37 52q-1-1 .4-2L50 38Z', '#ffffff99');
    return svg;
  }

  function message(error) {
    const reason = error?.message || '';
    const wait = reason.match(/(?:FLOOD_WAIT_|retry after )(\d+)/i);
    if (wait) return `Слишком много попыток. Повторите через ${wait[1]} с.`;
    if (/FLOOD|Too Many Requests/i.test(reason)) return 'Слишком много попыток. Попробуйте позже.';
    if (/API_ID|API_HASH/i.test(reason)) return 'Проверьте API ID и API Hash приложения.';
    if (/PHONE_NUMBER_BANNED/.test(reason)) return 'Этот номер заблокирован в Telegram.';
    if (/PHONE_NUMBER_INVALID/.test(reason)) return 'Проверьте номер телефона и код страны.';
    if (/PASSWORD_HASH_INVALID|Wrong password/i.test(reason)) return 'Неверный облачный пароль. Попробуйте ещё раз.';
    if (/CODE_EXPIRED|TOKEN_EXPIRED/.test(reason)) return 'Срок действия кода истёк. Запросите новый код.';
    if (/CODE_INVALID|CODE_EMPTY|Invalid code/i.test(reason)) return 'Неверный код. Проверьте его и повторите попытку.';
    if (/EMAIL_INVALID|EMAIL_NOT_ALLOWED/.test(reason)) return 'Telegram не принимает этот адрес. Укажите другой.';
    if (/TIMEOUT|NETWORK|timed out/i.test(reason)) return 'Нет связи с Telegram. Проверьте подключение и повторите попытку.';
    return 'Не удалось продолжить вход. Повторите попытку.';
  }

  function screen(title, description) {
    clearInterval(countdown);
    const root = document.querySelector('#login');
    const form = el('form', '', 'auth-card');
    form.autocomplete = 'off';
    form.noValidate = true;
    const heading = el('h2', title);
    heading.id = 'auth-title';
    form.setAttribute('aria-labelledby', heading.id);
    const fields = el('fieldset');
    const alert = el('p', '', 'auth-error');
    const status = el('p', '', 'auth-status');
    alert.setAttribute('role', 'alert');
    status.setAttribute('role', 'status');
    form.append(mark(), el('h1', 'BloodScroll'), heading);
    if (description) form.append(el('p', description));
    form.append(fields, alert, status);
    root.replaceChildren(form);
    root.hidden = false;

    let onSubmit;
    form.onsubmit = event => {
      event.preventDefault();
      if (!fields.disabled) onSubmit?.();
    };
    form.oninput = () => { alert.textContent = status.textContent = ''; };
    function error(text, input) {
      status.textContent = '';
      alert.textContent = text;
      input?.focus();
    }
    function field(name, label, options = {}) {
      const input = Object.assign(el('input'), {
        name, type: 'text', required: true, spellcheck: false, autocomplete: 'off', ...options
      });
      const wrapper = el('label', '', input.type === 'checkbox' ? 'auth-check' : 'auth-field');
      if (input.type === 'checkbox') wrapper.append(input, label);
      else wrapper.append(el('span', label), input);
      fields.append(wrapper);
      return input;
    }
    function button(label, action, primary = false) {
      const btn = el('button', label, primary ? 'auth-primary' : 'auth-secondary');
      btn.type = primary ? 'submit' : 'button';
      if (primary) onSubmit = action;
      else btn.onclick = action;
      fields.append(btn);
      return btn;
    }
    async function send(method, data, confirmation = '') {
      if (fields.disabled || !form.isConnected) return;
      fields.disabled = true;
      alert.textContent = '';
      status.textContent = 'Подождите…';
      try {
        const result = await window.td(method, data);
        if (method === 'getAuthorizationState' && result?.['@type'] && form.isConnected) show(result);
        status.textContent = confirmation;
        return true;
      } catch (e) {
        error(message(e));
        return false;
      } finally {
        fields.disabled = false;
      }
    }
    return { fields, field, button, error, send };
  }

  function validApi(data) {
    return Number.isInteger(data?.api_id) && data.api_id > 0 && data.api_id <= 2147483647 &&
      typeof data.api_hash === 'string' && /^[a-f\d]{32}$/i.test(data.api_hash);
  }

  function forget() {
    credentials = undefined;
    try { localStorage.removeItem(apiKey); } catch { return false; }
    return true;
  }

  function parameters() {
    const page = screen('Настройка Telegram API', 'Для входа нужны ключи вашего приложения. Получите их на сайте Telegram.');
    const link = el('a', 'my.telegram.org/apps');
    link.href = 'https://my.telegram.org/apps';
    link.rel = 'noopener noreferrer';
    link.target = '_blank';
    page.fields.append(link);
    const id = page.field('api_id', 'API ID', { inputMode: 'numeric', maxLength: 10 });
    const hash = page.field('api_hash', 'API Hash', { type: 'password', maxLength: 64 });
    const remember = page.field('remember', 'Запомнить ключи на этом устройстве без шифрования', { type: 'checkbox', required: false });

    async function initialize(api) {
      // Both native bridges supply private database and media directories.
      credentials = api;
      const ok = await page.send('setTdlibParameters', {
        api_id: api.api_id, api_hash: api.api_hash,
        use_test_dc: false, use_file_database: true, use_chat_info_database: true,
        use_message_database: true, use_secret_chats: false,
        system_language_code: navigator.language || 'ru', application_version: '1.0',
        device_model: /Android/i.test(navigator.userAgent) ? 'Android' : 'Windows'
      });
      if (!ok && page.fields.isConnected) credentials = undefined;
    }
    page.button('Продолжить', () => {
      const api = { api_id: Number(id.value.trim()), api_hash: hash.value.trim() };
      if (!/^\d+$/.test(id.value.trim()) || !validApi(api)) {
        return page.error('API ID — положительное целое число, API Hash — 32 шестнадцатеричных символа.');
      }
      if (remember.checked) {
        try { localStorage.setItem(apiKey, JSON.stringify(api)); }
        catch { return page.error('Хранилище недоступно. Снимите отметку, чтобы войти без сохранения.'); }
      } else forget();
      initialize(api);
    }, true);

    let api = credentials;
    if (!api) {
      try { api = JSON.parse(localStorage.getItem(apiKey)); } catch { /* Storage is optional. */ }
    }
    if (validApi(api)) initialize(api);
  }

  // TDLib doesn't allow setAuthenticationPhoneNumber while a QR link is active.
  // Close the client (not logOut) and wait for Closed before asking for a new one.
  async function restart(page, clearApi = false) {
    if (clearApi && !forget()) return page.error('Не удалось удалить ключи из хранилища.');
    restarting = true;
    if (!await page.send('close')) restarting = false;
  }

  function phone() {
    const page = screen('Вход по номеру телефона', 'Укажите номер, к которому привязан ваш аккаунт Telegram.');
    const number = page.field('phone_number', 'Номер с кодом страны', {
      type: 'tel', autocomplete: 'tel', placeholder: '+7 900 000 00 00', maxLength: 32
    });
    page.button('Далее', () => {
      const value = number.value.replace(/[\s()-]/g, '');
      if (!/^\+?[1-9]\d{3,14}$/.test(value)) return page.error('Введите номер в международном формате, начиная с кода страны.', number);
      page.send('setAuthenticationPhoneNumber', { phone_number: '+' + value.replace(/^\+/, ''), settings: null });
    }, true);
    page.button('Войти по QR-коду', () => page.send('requestQrCodeAuthentication', { other_user_ids: [] }));
    page.button('Забыть ключи API', () => restart(page, true)).classList.add('auth-small');
  }

  function loadQr() {
    if (window.QRCode) return Promise.resolve(window.QRCode);
    if (!qrLibrary) {
      qrLibrary = new Promise((resolve, reject) => {
        const script = el('script');
        script.src = new URL('vendor/qrcode.js', scriptBase).href;
        script.onload = () => resolve(window.QRCode);
        script.onerror = reject;
        document.head.append(script);
      });
    }
    return qrLibrary;
  }

  async function qr(link) {
    const page = screen('Вход по QR-коду');
    const canvas = el('canvas');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'QR-код для входа в Telegram');
    page.fields.append(canvas, el('p', 'Откройте Telegram на телефоне. В разделе «Настройки» → «Устройства» нажмите «Подключить устройство» и отсканируйте код.'));
    page.button('Войти по номеру телефона', () => restart(page));
    try {
      const encoder = await loadQr();
      if (canvas.isConnected) await encoder.toCanvas(canvas, link, { margin: 4, scale: 8 });
    } catch {
      qrLibrary = undefined;
      canvas.remove();
      page.error('Не удалось показать QR-код. Дождитесь обновления или войдите по номеру.');
    }
  }

  function emailAddress() {
    const page = screen('Электронная почта', 'Telegram отправит на этот адрес код для входа.');
    const email = page.field('email_address', 'Адрес электронной почты', { type: 'email', autocomplete: 'email', maxLength: 254 });
    page.button('Получить код', () => {
      if (!email.validity.valid) return page.error('Проверьте адрес электронной почты.', email);
      page.send('setAuthenticationEmailAddress', { email_address: email.value.trim() });
    }, true);
    page.button('Изменить номер', phone);
  }

  function resend(page, seconds) {
    const label = 'Отправить код ещё раз';
    const button = page.button(label, () => page.send('resendAuthenticationCode', {
      reason: { '@type': 'resendCodeReasonUserRequest' }
    }, 'Новый код отправлен.'));
    if (!(seconds > 0)) return;
    const deadline = Date.now() + seconds * 1000;
    function update() {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      button.disabled = left > 0;
      button.textContent = left ? `Новый код через ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : label;
      if (!left) clearInterval(countdown);
    }
    countdown = setInterval(update, 1000);
    update();
  }

  function code(info = {}, email = false) {
    const type = info.type || {};
    const method = type['@type'];
    const instructions = {
      authenticationCodeTypeTelegramMessage: 'Проверьте сообщения от Telegram на другом устройстве.',
      authenticationCodeTypeSms: 'Введите код из СМС.',
      authenticationCodeTypeSmsWord: 'Введите слово из СМС.',
      authenticationCodeTypeSmsPhrase: 'Введите фразу из СМС.',
      authenticationCodeTypeCall: 'Введите код, который услышите во время звонка.',
      authenticationCodeTypeMissedCall: `Введите последние ${type.length} цифр номера пропущенного звонка.`,
      authenticationCodeTypeFlashCall: 'Введите номер, с которого поступил звонок.',
      authenticationCodeTypeFragment: 'Введите код, полученный в сервисе Fragment.'
    };
    const page = email
      ? screen('Код из письма', `Проверьте почту: ${info.email_address_pattern || 'код отправлен на ваш адрес'}.`)
      : screen(info.phone_number || 'Код для входа', instructions[method] || 'Этот способ подтверждения недоступен. Выберите другой способ входа.');
    if (email || instructions[method]) {
      const words = ['authenticationCodeTypeSmsWord', 'authenticationCodeTypeSmsPhrase'].includes(method);
      const length = email ? info.length : type.length;
      const input = page.field('code', words ? 'Текст из СМС' : 'Код подтверждения', {
        autocomplete: 'one-time-code', inputMode: words ? 'text' : 'numeric', maxLength: 256
      });
      page.button('Далее', () => {
        const value = words ? input.value.trim() : input.value.replace(/[\s-]/g, '');
        if (!value || (!words && (!/^\d+$/.test(value) || (length && value.length !== length)))) {
          return page.error(length ? `Введите код из ${length} цифр.` : 'Проверьте код.', input);
        }
        if (email) page.send('checkAuthenticationEmailCode', { code: { '@type': 'emailAddressAuthenticationCode', code: value } });
        else page.send('checkAuthenticationCode', { code: value });
      }, true);
    }
    if (email || info.next_type) resend(page, info.timeout);
    page.button('Изменить номер', phone);
  }

  function password(state) {
    const page = screen('Облачный пароль', 'Для вашего аккаунта включена двухэтапная аутентификация.');
    const input = page.field('password', 'Пароль', { type: 'password', autocomplete: 'current-password' });
    if (state.password_hint) page.fields.append(el('p', `Подсказка: ${state.password_hint}`));
    page.button('Войти', () => {
      if (!input.value) return page.error('Введите облачный пароль.', input);
      page.send('checkAuthenticationPassword', { password: input.value });
    }, true);
    page.button('Изменить номер', phone);
  }

  function show(state) {
    const type = state?.['@type'];
    if (current === type && ['authorizationStateReady', 'authorizationStateWaitTdlibParameters', 'authorizationStateWaitPhoneNumber'].includes(type)) return;
    current = type;
    switch (type) {
      case 'authorizationStateWaitTdlibParameters': return parameters();
      case 'authorizationStateWaitPhoneNumber': return phone();
      case 'authorizationStateWaitOtherDeviceConfirmation': return qr(state.link);
      case 'authorizationStateWaitEmailAddress': return emailAddress();
      case 'authorizationStateWaitEmailCode': return code(state.code_info, true);
      case 'authorizationStateWaitCode': return code(state.code_info);
      case 'authorizationStateWaitPassword': return password(state);
      case 'authorizationStateWaitPremiumPurchase':
        return screen('Требуется Telegram Premium', 'Telegram требует покупки Premium для входа. Покупки доступны в официальном приложении.').button('Другой способ входа', phone);
      case 'authorizationStateWaitRegistration':
        return screen('Номер не зарегистрирован', 'Создайте аккаунт в официальном приложении Telegram или введите другой номер.').button('Изменить номер', phone);
      case 'authorizationStateReady': {
        clearInterval(countdown);
        credentials = undefined;
        const root = document.querySelector('#login');
        root.replaceChildren();
        root.hidden = true;
        return window.ready();
      }
      case 'authorizationStateLoggingOut': return screen('Выход из аккаунта…');
      case 'authorizationStateClosing': return screen('Завершение работы…');
      case 'authorizationStateClosed': {
        const page = screen('Соединение закрыто');
        const reconnect = () => page.send('getAuthorizationState');
        page.button('Подключиться снова', reconnect, true);
        if (restarting) {
          restarting = false;
          setTimeout(reconnect, 0);
        }
        return;
      }
      default:
        if (type) return screen('Вход недоступен', 'Приложение не поддерживает этот способ входа.');
        return screen('Ожидание Telegram…', 'Подождите, пока приложение подключится.');
    }
  }

  window.auth = { show, forget };
})();
