// HelperMCP admin panel (script from the server itself; no inline code). Everything shown comes through textContent.
(function () {
  'use strict';
  const app = document.getElementById('app');
  let csrf = '',
    timer = null,
    tab = 'sessions',
    refreshDevices = () => {};
  const el = (tag, props, ...kids) => {
    const e = document.createElement(tag);
    if (props)
      for (const k in props) {
        if (k === 'class') e.className = props[k];
        else if (k === 'text') e.textContent = props[k];
        else if (k === 'style') e.style.cssText = props[k];
        else if (k.startsWith('on')) e.addEventListener(k.slice(2), props[k]);
        else if (props[k] != null && props[k] !== false) e.setAttribute(k, props[k] === true ? '' : props[k]);
      }
    for (const c of kids.flat()) if (c != null) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  };
  async function call(path, body) {
    const r = await fetch(
      '/admin/api/' + path,
      body === undefined
        ? { credentials: 'same-origin', signal: AbortSignal.timeout(15000) }
        : {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json', 'x-csrf': csrf },
            body: JSON.stringify(body),
          },
    );
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const e = new Error(j.error || 'failed');
      e.status = r.status;
      throw e;
    }
    return j;
  }
  const ago = (s) =>
    s < 60
      ? s + ' с'
      : s < 3600
        ? Math.round(s / 60) + ' мин'
        : s < 86400
          ? Math.round(s / 3600) + ' h'
          : Math.round(s / 86400) + ' d';
  const dur = (s) => {
    const d = Math.floor(s / 86400),
      h = Math.floor((s % 86400) / 3600),
      m = Math.floor((s % 3600) / 60);
    return (d ? d + ' д ' : '') + h + ' ч ' + m + ' мин';
  };

  // small inline icons (no icon font, no network): outline glyphs for actions, filled glyphs for OS marks
  const SVGNS = 'http://www.w3.org/2000/svg';
  function svgEl(tag, attrs) {
    const e = document.createElementNS(SVGNS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }
  function icon(name, size) {
    const s = svgEl('svg', {
      viewBox: '0 0 16 16',
      width: size || 15,
      height: size || 15,
      class: 'ic ic-' + name,
      'aria-hidden': 'true',
    });
    const outline = (d) => {
      s.setAttribute('fill', 'none');
      s.setAttribute('stroke', 'currentColor');
      s.setAttribute('stroke-width', '1.4');
      s.setAttribute('stroke-linecap', 'round');
      s.setAttribute('stroke-linejoin', 'round');
      s.append(svgEl('path', { d }));
    };
    const filled = (...ds) => {
      s.setAttribute('fill', 'currentColor');
      for (const d of ds) s.append(svgEl('path', { d }));
    };
    switch (name) {
      case 'grid':
        outline('M2 2h5v5H2z M9 2h5v5H9z M2 9h5v5H2z M9 9h5v5H9z');
        break;
      case 'swap':
        outline('M2 5h12l-3-3 M14 11H2l3 3');
        break;
      case 'settings':
        outline('M2 5h3m4 0h5M5 5a2 2 0 1 0 4 0 2 2 0 1 0-4 0M2 11h6m4 0h2m-6 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0');
        break;
      case 'open':
        outline(
          'M6 3H3.5A1.5 1.5 0 0 0 2 4.5v8A1.5 1.5 0 0 0 3.5 14h8a1.5 1.5 0 0 0 1.5-1.5V10 M9 2h5v5 M14 2 7 9',
        );
        break;
      case 'eye':
        outline('M1.5 8S4 3 8 3s6.5 5 6.5 5-2.5 5-6.5 5-6.5-5-6.5-5z M8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4z');
        break;
      case 'power':
        outline('M8 2v6 M4 3.5a6 6 0 1 0 8 0');
        break;
      case 'list':
        outline('M5.5 4h8 M5.5 8h8 M5.5 12h8 M2.3 4h.01 M2.3 8h.01 M2.3 12h.01');
        break;
      case 'doc':
        outline('M4 1.8h5.5L13 5.3V13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V2.8a1 1 0 0 1 1-1z M9.3 1.8V5h3.5');
        break;
      case 'lock':
        outline(
          'M4.5 7.3V5a3.5 3.5 0 1 1 7 0v2.3 M3.8 7.3h8.4a.8.8 0 0 1 .8.8V13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.1a.8.8 0 0 1 .8-.8z',
        );
        break;
      case 'logout':
        outline('M6.5 2H3.2a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3.3 M10.5 11l3-3-3-3 M13.3 8H5.8');
        break;
      case 'camera-off':
        outline(
          'M2 2l12 12 M5.3 4H3.5a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h8.3 M11.7 5.3V5a1 1 0 0 0-1-1H9l-1-1.5H8 M14 5.5v6a1 1 0 0 1-1 1h-.3 M8 6.3A2 2 0 0 1 10 8.4',
        );
        break;
      case 'windows':
        filled(
          'M1 2.6 6.6 1.8V7.3H1z M7.3 1.7 15 .6V7.3H7.3z M1 8.1h5.6v5.5L1 12.8z M7.3 8.1H15v6.7l-7.7-1.1z',
        );
        break;
      case 'linux':
        filled(
          'M8 .9c1 0 1.8.9 1.8 2.1 0 .8-.3 1.3-.6 1.8.9.6 1.7 1.6 2.1 2.8.5 1.5.3 2.9-.1 3.9.4.3.6.7.6 1.2 0 .9-1.4 1.5-2.4 1.9-1.2.5-2.6.6-3.6.3-1-.3-2.4-.4-3.6-.9-1-.4-2.4-1-2.4-1.9 0-.5.2-.9.6-1.2-.4-1-.6-2.4-.1-3.9.4-1.2 1.2-2.2 2.1-2.8-.3-.5-.6-1-.6-1.8C6.2 1.8 7 .9 8 .9z M6.3 7.3a.6.6 0 1 0 0-1.2.6.6 0 0 0 0 1.2z M9.7 7.3a.6.6 0 1 0 0-1.2.6.6 0 0 0 0 1.2z',
        );
        break;
      case 'android':
        filled(
          'M4.3 6.6h7.4v4.6a1 1 0 0 1-1 1h-.3v1.6a.9.9 0 0 1-1.8 0v-1.6H7.8v1.6a.9.9 0 0 1-1.8 0v-1.6h-.3a1 1 0 0 1-1-1V6.6z M3 6.6a1 1 0 1 0-1.9 0M14.9 6.6a1 1 0 1 0-1.9 0 M5.6 5.8c0-1.6 1.1-2.8 2.4-2.8s2.4 1.2 2.4 2.8M6.2 2.3l-.7-1.1M9.8 2.3l.7-1.1 M6.5 5.6h.01 M9.5 5.6h.01',
        );
        break;
      case 'device':
        filled(
          'M2 2.5h12a1 1 0 0 1 1 1V10a1 1 0 0 1-1 1H9.5v1.7h1.8a.6.6 0 0 1 0 1.1H4.7a.6.6 0 0 1 0-1.1h1.8V11H2a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1z M2.5 3.5h11V9h-11z',
        );
        break;
      case 'help':
        outline(
          'M8 14.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13z M6.2 6.2a1.8 1.8 0 0 1 3.5.5c0 1.2-1.7 1.3-1.7 2.6 M8 11.4h.01',
        );
        break;
      case 'check':
        outline('M8 14.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13z M5.3 8.2l1.8 1.8 3.6-3.8');
        break;
      case 'shield':
        outline('M8 1.5 13.5 3.6V7.5c0 3.5-2.3 5.9-5.5 7-3.2-1.1-5.5-3.5-5.5-7V3.6z M5.6 8l1.8 1.8 3.1-3.5');
        break;
    }
    return s;
  }
  const label = (iconName, text) => [icon(iconName), ' ', text];
  const osKind = (os) =>
    /android/i.test(os) ? 'android' : /linux|ubuntu|debian/i.test(os) ? 'linux' : 'windows';
  // a square tile for the sessions list: a live screenshot for a desktop OS, an OS glyph for a phone or when there is nothing to show
  function previewTile(s) {
    const t = el('div', { class: 'tile' });
    if (s.online && s.access === 'active' && osKind(s.os) !== 'android') {
      const img = el('img', {
        alt: '',
        loading: 'lazy',
        src: '/admin/api/preview?code=' + encodeURIComponent(s.code) + '&t=' + Math.floor(Date.now() / 15000),
      });
      img.addEventListener(
        'error',
        () => {
          img.remove();
          t.append(icon('camera-off', 20));
        },
        { once: true },
      );
      t.append(img);
    } else t.append(icon(osKind(s.os) === 'android' ? 'android' : 'camera-off', 20));
    t.append(el('span', { class: 'badge', title: s.os }, icon(osKind(s.os), 10)));
    return t;
  }

  // our own dialogs instead of the browser's prompt / confirm / alert
  function modal(
    title,
    content,
    { ok = 'Готово', danger = false, cancel = 'Отмена', onok, drawer = false } = {},
  ) {
    return new Promise((resolve) => {
      const prev = document.activeElement;
      const err = el('div', { class: 'err', role: 'alert' });
      const dlg = el('dialog', { class: drawer ? 'drawer' : 'dlg', 'aria-label': title });
      const close = (value) => {
        if (!dlg.open) return;
        dlg.close();
        dlg.remove();
        if (prev?.isConnected) prev.focus({ preventScroll: true });
        resolve(value);
      };
      const back = el('button', { onclick: () => close(null), text: cancel });
      const yes = el('button', {
        class: danger ? 'danger solid' : 'go',
        text: ok,
        onclick: async () => {
          yes.disabled = true;
          err.textContent = '';
          try {
            const result = await onok?.();
            close(result ?? true);
          } catch (e) {
            err.textContent = e.message;
          } finally {
            yes.disabled = false;
          }
        },
      });
      dlg.append(
        el(
          'div',
          { class: 'title' },
          el('h2', { text: title }),
          el('button', { class: 'square', 'aria-label': 'Закрыть', text: '×', onclick: () => close(null) }),
        ),
        content,
        err,
        el('footer', null, cancel ? back : null, yes),
      );
      dlg.addEventListener('cancel', (e) => {
        e.preventDefault();
        close(null);
      });
      dlg.addEventListener('keydown', (event) => {
        if (event.key !== 'Tab') return;
        const items = [...dlg.querySelectorAll('button,input,textarea,select,a[href]')].filter(
          (item) => !item.disabled && item.getClientRects().length,
        );
        const limit = event.shiftKey ? items[0] : items.at(-1);
        if (document.activeElement === limit) {
          event.preventDefault();
          (event.shiftKey ? items.at(-1) : items[0]).focus();
        }
      });
      document.body.append(dlg);
      dlg.showModal();
      const first = drawer ? dlg.querySelector('.square') : dlg.querySelector('input:not([type=color]),textarea');
      (danger ? back : first || yes).focus();
    });
  }
  const confirmBox = (title, text, ok) => modal(title, el('p', { class: 'msg', text }), { ok, danger: true });
  const notice = (title, text) => modal(title, el('p', { class: 'msg', text }), { cancel: null });
  const SWATCH = ['#38ff7a', '#2ec4ff', '#7a8cff', '#c77dff', '#ff5fa2', '#ff5d5d', '#ff8a1e', '#ffd166'];
  async function lookBox(s) {
    // glow colour (swatches or any colour) + the task text shown on the device
    let col = /^#[0-9a-f]{6}$/i.test(s.color || '') ? s.color.toLowerCase() : '',
      picked = false;
    const pv = el('div', { class: 'pv' }),
      note = el('textarea', { rows: 2, maxlength: 90, spellcheck: false }),
      cnt = el('span', { class: 'mut' }),
      pick = el('input', { type: 'color', 'aria-label': 'Другой цвет', value: col || '#38ff7a' });
    note.value = s.note || '';
    const sw = SWATCH.map((c) =>
      el('button', {
        type: 'button',
        class: 'sw',
        title: c,
        'aria-label': c,
        style: 'background:' + c,
        onclick: () => set(c),
      }),
    );
    sw.forEach((b, i) => (b.style.backgroundColor = SWATCH[i]));
    const set = (c) => {
      col = c;
      picked = true;
      pick.value = c;
      show();
    };
    const show = () => {
      sw.forEach((b, i) => b.classList.toggle('sel', SWATCH[i] === col));
      pv.style.setProperty('--c', col || '#38ff7a');
      pv.textContent = note.value.trim() || 'Здесь будет текст задачи';
      cnt.textContent = note.value.length + ' / 90';
    };
    pick.addEventListener('input', () => set(pick.value));
    note.addEventListener('input', show);
    show();
    const gl = el('input', { type: 'checkbox', id: 'lk-glow' }),
      sn = el('input', { type: 'checkbox', id: 'lk-snd' });
    gl.checked = !!s.glow;
    sn.checked = !!s.sound;
    const body = el(
      'div',
      { class: 'look' },
      el(
        'div',
        { class: 'row' },
        el('label', { text: 'Цвет подсветки' }),
        el('div', { class: 'sws' }, sw, pick),
      ),
      el('div', { class: 'row' }, el('label', { text: 'Подпись' }), note, cnt),
      el('div', { class: 'row' }, el('label', { text: 'Образец' }), pv),
      el(
        'div',
        { class: 'row' },
        el('label', { class: 'chk', for: 'lk-glow' }, gl, ' Подсветка краёв экрана'),
        el('label', { class: 'chk', for: 'lk-snd' }, sn, ' Звуки подключения и запросов'),
      ),
    );
    return modal('Оформление · ' + s.code, body, {
      ok: 'Применить',
      onok: async () => {
        await call('look', {
          code: s.code,
          ...(picked ? { color: col } : {}),
          note: note.value,
          glow: gl.checked,
          sound: sn.checked,
        });
        return true;
      },
    });
  }
  const MODES = [
    ['confirm', 'help', 'С подтверждением', 'Действия требуют подтверждения.'],
    ['auto', 'check', 'Авто', 'После предоставления доступа действия выполняются автоматически.'],
    ['unattended', 'shield', 'Без присмотра', 'Доступ без постоянного присутствия пользователя.'],
  ];
  async function modeBox(s) {
    let picked = s.mode;
    const opts = MODES.map(([v, ic, t, d]) =>
      el(
        'button',
        {
          type: 'button',
          class: 'modeopt' + (v === picked ? ' sel' : ''),
          onclick: () => {
            picked = v;
            show();
          },
        },
        icon(ic, 18),
        el('div', null, el('b', { text: t }), el('span', { text: d })),
      ),
    );
    const show = () => opts.forEach((b, i) => b.classList.toggle('sel', MODES[i][0] === picked));
    const body = el('div', { class: 'modes' }, opts);
    return modal('Режим доступа · ' + s.code, body, {
      ok: 'Применить',
      onok: async () => {
        if (picked !== s.mode) await call('mode', { code: s.code, mode: picked });
        return true;
      },
    });
  }
  async function launchBox(s) {
    const labels = {
      startup: 'Автозапуск при входе в Windows',
      quiet: 'Тихий режим',
      start_in_tray: 'Открывать в трее',
    };
    const fields = Object.keys(labels).map((key) => {
      const input = el('input', { type: 'checkbox', checked: s.launch_preferences[key] });
      return [key, input];
    });
    const status = el('p', { role: 'status', class: 'mut', text: 'Подтвердите изменения на устройстве.' });
    const options = el(
      'div',
      { class: 'modes' },
      fields.map(([key, input]) => el('label', { class: 'modeopt' }, input, labels[key])),
      status,
    );
    return modal('Запуск Helper', options, {
      ok: 'Запросить изменение',
      cancel: 'Закрыть',
      onok: async () => {
        const preferences = Object.fromEntries(fields.map(([key, input]) => [key, input.checked]));
        if (Object.keys(preferences).every((key) => preferences[key] === s.launch_preferences[key]))
          return true;
        for (const [, input] of fields) input.disabled = true;
        status.textContent = 'Ждём подтверждения на устройстве…';
        try {
          await call('launch-preferences', { code: s.code, preferences });
          return true;
        } finally {
          for (const [, input] of fields) input.disabled = false;
          status.textContent = 'Подтвердите изменения на устройстве.';
        }
      },
    });
  }

  function login(msg) {
    clearInterval(timer);
    ++epoch;
    window.onhashchange = null;
    document.querySelectorAll('dialog').forEach((d) => d.remove());
    const u = el('input', { id: 'u', autocomplete: 'username', spellcheck: false, autofocus: true }),
      pw = el('input', { id: 'p', type: 'password', autocomplete: 'current-password' }),
      err = el('div', { class: 'err', text: msg || '' });
    const go = async () => {
      err.textContent = '';
      try {
        const j = await call('login', { user: u.value, pass: pw.value });
        csrf = j.csrf;
        panel(j);
      } catch (e) {
        err.textContent = e.message;
        pw.value = '';
      }
    };
    pw.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') go();
    });
    u.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') pw.focus();
    });
    app.replaceChildren(
      el(
        'div',
        { class: 'login' },
        el('h1', { text: 'HelperMCP' }),
        el('label', { for: 'u', text: 'Логин' }),
        u,
        el('label', { for: 'p', text: 'Пароль' }),
        pw,
        el('button', { class: 'go', text: 'Войти', onclick: go }),
        err,
        location.protocol === 'http:'
          ? el('div', { class: 'note', text: 'Соединение не защищено. Используйте HTTPS.' })
          : null,
        el('div', {
          class: 'note',
          style: 'color:var(--mut)',
          text: 'Создание аккаунта на сервере · helpermcp admin',
        }),
      ),
    );
  }

  const appearance = {
    glow: ['☼', 'Подсветка'],
    sound: ['♫', 'Звук'],
    banner: ['▤', 'Верхняя плашка'],
    timer: ['◷', 'Таймер'],
    cursor: ['➚', 'Курсор агента'],
    animations: ['✧', 'Анимации курсора'],
  };
  function deviceToggle(key, on, onclick, disabled = false) {
    const [glyph, label] = appearance[key];
    return el(
      'button',
      {
        type: 'button',
        class: 'device-toggle' + (on ? ' on' : ''),
        'aria-label': label,
        'aria-pressed': String(on),
        title: label + (on ? ' · включено' : ' · выключено'),
        onclick,
        disabled,
      },
      glyph,
    );
  }

  function defaultsBar() {
    const controls = el('div', { class: 'device-switches', 'aria-label': 'Настройки для всех устройств' });
    const msg = el('span', { class: 'mut', role: 'status' });
    function paint(settings, busy = false) {
      controls.replaceChildren(
        ...Object.keys(appearance).map((key) =>
          deviceToggle(
            key,
            !!settings[key],
            async () => {
              if (
                !(await confirmBox(
                  'Все устройства',
                  'Изменить параметр «' + appearance[key][1] + '» для всех устройств?',
                  'Применить',
                ))
              )
                return;
              paint(settings, true);
              try {
                paint(await call('settings', { [key]: !settings[key] }));
                msg.textContent = 'Настройки применены';
                refreshDevices();
              } catch (e) {
                paint(settings);
                msg.textContent = e.message;
              }
            },
            busy,
          ),
        ),
      );
      Array.from(controls.children).forEach((b, i) => b.append(' ' + Object.values(appearance)[i][1]));
    }
    paint({}, true);
    call('settings', {})
      .then((settings) => paint(settings))
      .catch((e) => {
        msg.textContent = e.message;
      });
    return el('div', { class: 'defaults' }, el('b', { text: 'Все устройства' }), controls, msg);
  }

  const pages = {
    overview: ['Обзор', 'grid'],
    devices: ['Устройства', 'device'],
    sessions: ['Сеансы', 'eye'],
    tasks: ['Задачи', 'list'],
    transfers: ['Передачи', 'swap'],
    report: ['Журнал', 'doc'],
    settings: ['Настройки', 'settings'],
    account: ['Аккаунт', 'lock'],
  };
  const button = (text, onclick, cls = '') => el('button', { class: cls, onclick, text });
  const small = (text) => el('small', { text });
  const title = (text) => el('h2', { text });
  const empty = (text) => el('div', { class: 'empty', text });
  const fmt = (n) => {
    const i = Math.min(3, Math.max(0, Math.floor(Math.log(n || 1) / Math.log(1024))));
    return (
      (n / 1024 ** i).toLocaleString('ru', { maximumFractionDigits: 1 }) + ' ' + ['Б', 'КиБ', 'МиБ', 'ГиБ'][i]
    );
  };
  const stamp = (t) =>
    new Date(t).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const age = (s) =>
    s == null
      ? 'Нет данных'
      : s < 60
        ? 'Только что'
        : s < 3600
          ? Math.floor(s / 60) + ' мин назад'
          : s < 86400
            ? Math.floor(s / 3600) + ' ч назад'
            : Math.floor(s / 86400) + ' дн назад';
  const mode = (s) => MODES.find((m) => m[0] === s.mode)?.[2] || s.mode;
  const favKey = 'helper.favorites';
  let fav = new Set();
  try {
    fav = new Set(JSON.parse(localStorage.getItem(favKey) || '[]'));
  } catch {}
  const mark = (s) => {
    if (fav.has(s.code)) fav.delete(s.code);
    else fav.add(s.code);
    try {
      localStorage.setItem(favKey, JSON.stringify([...fav]));
    } catch {}
  };
  let epoch = 0;
  function panel(me) {
    clearInterval(timer);
    const generation = ++epoch;
    const current = () => generation === epoch;
    const page = location.hash.slice(1);
    tab = Object.hasOwn(pages, page) ? page : 'devices';
    const main = el('main'),
      body = el('section'),
      toolbar = el('div', { class: 'toolbar' }),
      error = el('div', { class: 'err', role: 'alert' });
    const sync = small('Обновление…'),
      version = small(''),
      side = el('aside'),
      nav = el('nav', { 'aria-label': 'Разделы' });
    function guard(e) {
      if (!current()) return;
      if (e.status === 401) login('Войдите снова');
      else error.textContent = e.message || 'Нет связи с сервером';
    }
    const go = (name) => {
      location.hash = name;
    };
    window.onhashchange = () => {
      for (const dialog of [...document.querySelectorAll('dialog')].reverse())
        dialog.querySelector('.title button').click();
      panel(me);
    };
    for (const [name, [text, ic]] of Object.entries(pages))
      nav.append(
        el('a', { href: '#' + name, 'aria-current': name === tab ? 'page' : null }, label(ic, text)),
      );
    const brand = el(
      'div',
      { class: 'brand' },
      el('img', { src: '/logo.svg', alt: '', width: 29, height: 29 }),
      'HelperMCP',
    );
    const logout = el(
      'button',
      {
        title: 'Выйти',
        'aria-label': 'Выйти',
        onclick: async () => {
          try {
            await call('logout', {});
            login();
          } catch (e) {
            guard(e);
          }
        },
      },
      icon('logout'),
    );
    side.append(
      brand,
      nav,
      el('div', { class: 'profile' }, el('div', null, el('b', { text: me.user }), version), logout),
    );
    const menu = button('☰', () => side.classList.toggle('expanded'), 'mobile');
    menu.setAttribute('aria-label', 'Разделы');
    main.append(el('header', null, menu, el('h1', { text: pages[tab][0] }), sync), toolbar, error, body);
    app.replaceChildren(side, main);
    let rows = [],
      status,
      filter = 'all',
      order = 'recent',
      events = [],
      busy = false,
      again = false;
    const search = el('input', {
      type: 'search',
      placeholder: 'Имя, код или IP',
      'aria-label': 'Поиск',
      oninput: render,
    });
    const select = (name, options, onchange) =>
      el(
        'select',
        { 'aria-label': name, onchange },
        options.map(([value, text]) => el('option', { value, text })),
      );
    const filters = el('div', { class: 'filters' });
    const byName = select(
      'Сортировка',
      [
        ['recent', 'По активности'],
        ['name', 'По имени'],
        ['old', 'Давно не в сети'],
      ],
      (e) => {
        order = e.target.value;
        render();
      },
    );
    const days = select(
      'Период',
      [
        ['7', '7 дней'],
        ['1', 'Сутки'],
        ['30', '30 дней'],
        ['60', '60 дней'],
      ],
      () => draw(),
    );
    const eventType = select(
      'Тип события',
      [
        ['all', 'Все события'],
        ['fail', 'Ошибки'],
        ['ok', 'Успешные'],
        ['other', 'Системные'],
      ],
      render,
    );
    if (tab === 'devices' || tab === 'sessions') toolbar.append(search, byName, filters);
    if (tab === 'report') {
      search.placeholder = 'Устройство или действие';
      toolbar.append(
        search,
        eventType,
        days,
        button('Обновить', () => draw()),
        button('Сводка', async () => {
          try {
            await modal('Отчёт', el('pre', { text: (await call('report?days=' + days.value)).text }), {
              cancel: null,
            });
          } catch (e) {
            guard(e);
          }
        }),
      );
    }
    if (tab === 'settings') {
      sync.textContent = 'Все устройства';
      body.append(
        title('Оформление по умолчанию'),
        el('p', { text: 'Изменения затронут все сохранённые и новые устройства.' }),
        defaultsBar(),
      );
      return;
    }
    if (tab === 'account') {
      sync.textContent = me.user;
      const pass = (text, autocomplete) =>
        el('input', { type: 'password', 'aria-label': text, autocomplete });
      const old = pass('Текущий пароль', 'current-password'),
        n = pass('Новый пароль', 'new-password'),
        copy = pass('Повторите пароль', 'new-password');
      body.append(
        el(
          'form',
          {
            class: 'account',
            onsubmit: async (e) => {
              e.preventDefault();
              if (n.value !== copy.value) {
                error.textContent = 'Пароли не совпадают';
                return;
              }
              try {
                await call('password', { old: old.value, new: n.value });
                login('Пароль изменён. Войдите снова.');
              } catch (err) {
                guard(err);
              }
            },
          },
          title('Смена пароля'),
          el('label', null, 'Текущий пароль', old),
          el('label', null, 'Новый пароль · от 12 символов', n),
          el('label', null, 'Повторите пароль', copy),
          el('button', { class: 'go', text: 'Изменить пароль' }),
        ),
      );
      return;
    }
    function accessButton(s) {
      if (s.ended) return el('span', { class: 'mut', text: 'Ждём запуска Helper' });
      if (s.access === 'active') return null;
      if (s.access === 'pending')
        return el('span', { class: 'waiting', role: 'status', text: 'Ждём ответа на устройстве' });
      return el(
        'button',
        {
          class: 'go',
          disabled: !s.online,
          onclick: async () => {
            try {
              const info = el('p', { role: 'status', text: 'На устройстве появится окно подтверждения.' });
              await modal('Запрос доступа', info, {
                ok: 'Отправить запрос',
                cancel: 'Закрыть',
                onok: async () => {
                  info.textContent = 'Ждём согласия на устройстве. Запрос действует 40 секунд.';
                  try {
                    await call('request-access', { code: s.code });
                    return true;
                  } catch (e) {
                    info.textContent = 'Запрос завершён.';
                    if (e.status === 409) {
                      if (/pending access request/i.test(e.message))
                        throw new Error('Запрос уже на устройстве. Дождитесь ответа или истечения срока.');
                      if (/offline|ending/i.test(e.message))
                        throw new Error('Устройство отключилось или завершает сеанс.');
                      if (/timed out/i.test(e.message))
                        throw new Error('Helper не ответил вовремя. Проверьте связь с устройством.');
                      if (/did not approve/i.test(e.message))
                        throw new Error('Пользователь отклонил запрос или время ответа истекло.');
                      if (/wait before/i.test(e.message))
                        throw new Error('Подождите несколько секунд перед следующим запросом.');
                    }
                    throw e;
                  } finally {
                    await draw();
                  }
                },
              });
              await draw();
            } catch (e) {
              guard(e);
            }
          },
        },
        'Попросить доступ',
      );
    }
    function forgetButton(s) {
      return el(
        'button',
        {
          title: 'Удалить сохранённое устройство',
          onclick: async () => {
            if (
              !(await confirmBox(
                'Забыть устройство ' + s.code + '?',
                'Сеанс завершится, и сохранённый идентификатор удалится.',
                'Забыть',
              ))
            )
              return;
            try {
              await call('forget', { code: s.code });
              if (fav.has(s.code)) mark(s);
              document.querySelector('dialog.drawer footer button')?.click();
              await draw();
            } catch (e) {
              guard(e);
            }
          },
        },
        'Забыть',
      );
    }
    function details(s) {
      const controls = el('div', { class: 'options' });
      const run = (fn) => async () => {
        try {
          const applied = await fn();
          if (applied) controls.closest('dialog')?.querySelector('.title button').click();
          await draw();
        } catch (e) {
          guard(e);
        }
      };
      const setting = (text, fn, disabled = false) => {
        const b = button(text, run(fn));
        b.disabled = disabled;
        controls.append(b);
      };
      const locked = !s.online || s.access !== 'active';
      if (!s.ended) setting('Режим доступа · ' + mode(s), () => modeBox(s), locked);
      if (s.launch_preferences && !s.ended) setting('Запуск Windows', () => launchBox(s), locked);
      setting('Цвет и подпись', () => lookBox(s));
      const switches = el('div', { class: 'switches' });
      for (const key of Object.keys(appearance)) {
        const toggle = deviceToggle(key, !!s[key], async () => {
          const next = toggle.getAttribute('aria-pressed') !== 'true';
          toggle.disabled = true;
          try {
            await call('look', { code: s.code, [key]: next });
            s[key] = next;
            toggle.setAttribute('aria-pressed', String(next));
            toggle.classList.toggle('on', next);
            toggle.title = appearance[key][1] + (next ? ' · включено' : ' · выключено');
            await draw();
          } catch (e) {
            await notice('Ошибка', e.message);
          } finally {
            toggle.disabled = false;
          }
        });
        toggle.append(' ' + appearance[key][1]);
        switches.append(toggle);
      }
      const actions = el('div', { class: 'options warning' });
      if (!s.ended)
        actions.append(
          button(
            'Завершить сеанс',
            run(async () => {
              if (
                await confirmBox(
                  'Завершить сеанс?',
                  'Агент на ' + (s.host || s.code) + ' закроется при подключении.',
                  'Завершить',
                )
              ) {
                await call('end', { code: s.code });
                actions.closest('dialog')?.querySelector('footer button')?.click();
              }
            }),
            'danger',
          ),
        );
      actions.append(forgetButton(s));
      modal(
        s.host || s.code,
        el(
          'div',
          null,
          small([s.user, s.os, s.ip].filter(Boolean).join(' · ')),
          el('p', { text: s.code }),
          controls,
          title('Оформление'),
          switches,
          actions,
        ),
        { drawer: true, cancel: null, ok: 'Закрыть' },
      );
    }
    function device(s) {
      const online = s.online && !s.ended;
      const state = s.ended
        ? 'Завершён'
        : !online
          ? 'Не в сети'
          : s.paused
            ? 'Пауза'
            : s.taken
              ? 'Управление'
              : s.running
                ? 'Работает'
                : 'В сети';
      const access = s.ended
        ? 'Сохранённое устройство'
        : !online
          ? age(s.last_seen_s)
          : s.access === 'pending'
            ? 'Ожидаем ответ'
            : s.access === 'active'
              ? 'Доступ разрешён'
              : 'Нужен доступ';
      const tone = !online
        ? ''
        : s.paused || s.access === 'pending'
          ? 'amber'
          : s.taken || s.running
            ? 'blue'
            : 'green';
      const star = button(
        fav.has(s.code) ? '★' : '☆',
        () => {
          mark(s);
          render();
        },
        'star',
      );
      star.title = 'Избранное';
      star.setAttribute('aria-label', 'Избранное');
      star.setAttribute('aria-pressed', String(fav.has(s.code)));
      const more = el(
        'button',
        {
          class: 'square',
          title: 'Настройки устройства',
          'aria-label': 'Настройки ' + s.code,
          onclick: () => details(s),
        },
        icon('settings', 18),
      );
      const open =
        online && s.access === 'active'
          ? el(
              'button',
              {
                class: 'go',
                disabled: s.access !== 'active',
                title: 'Открыть экран',
                onclick: async () => {
                  const viewer = window.open('about:blank', '_blank');
                  if (viewer) viewer.opener = null;
                  try {
                    const j = await call('open', { code: s.code });
                    if (viewer) viewer.location.replace(j.control);
                    else
                      await modal(
                        'Экран устройства',
                        el('a', {
                          href: j.control,
                          target: '_blank',
                          rel: 'noopener',
                          text: 'Открыть ' + s.code,
                        }),
                        { cancel: null },
                      );
                  } catch (e) {
                    if (viewer) viewer.close();
                    guard(e);
                  }
                },
              },
              label('open', 'Открыть'),
            )
          : online && s.access !== 'pending'
            ? accessButton(s)
            : null;
      const id = el(
        'div',
        { class: 'identity' },
        star,
        previewTile(s),
        el(
          'div',
          null,
          el('strong', { text: s.host || s.code }),
          small([s.user, s.code].filter(Boolean).join(' · ')),
        ),
      );
      return el(
        'article',
        { 'data-code': s.code },
        id,
        el('div', { class: 'state' },
          el('b', { class: s.stuck_s ? 'amber' : tone }, el('i'), s.stuck_s ? 'Нет опроса команд' : state),
          small(access),
          s.stuck_s ? small(ago(s.stuck_s) + (s.stuck_in === 'startup' ? ' · запуск' :
            s.stuck_in !== 'unknown' ? ' · без ответа: ' + s.stuck_in : '')) : null,
        ),
        el('div', { class: 'mode' }, mode(s), small(s.ip === 'unix:' ? '—' : s.ip || '—')),
        el('div', { class: 'actions' }, open, more),
      );
    }
    function line(...values) {
      return el(
        'div',
        { class: 'line' },
        values.map((v) => (v?.nodeType ? v : el('span', { text: v }))),
      );
    }
    function render() {
      const q = search.value.toLowerCase().trim();
      const focused = document.activeElement,
        key = focused.closest('article')?.dataset.code;
      const slot = key ? [...focused.closest('article').querySelectorAll('button')].indexOf(focused) : -1;
      if (tab === 'report') {
        const filtered = events.filter(
          (e) =>
            (e.host + ' ' + e.type).toLowerCase().includes(q) &&
            (eventType.value === 'all' ||
              eventType.value === (e.ok === false ? 'fail' : e.ok ? 'ok' : 'other')),
        );
        body.replaceChildren(
          small('Последние 500 событий за период · найдено ' + filtered.length),
          ...filtered.map((e) =>
            line(
              stamp(e.t),
              e.host || 'Сервер',
              e.type,
              el('b', {
                class: e.ok === false ? 'danger' : e.ok ? 'green' : 'mut',
                text: e.ok === false ? 'Ошибка' : e.ok ? 'Успешно' : 'Событие',
              }),
            ),
          ),
          filtered.length ? '' : empty('Нет событий'),
        );
        return;
      }
      if (tab === 'tasks') {
        const tasks = rows.flatMap((s) =>
          (s.tasks || []).map((t) =>
            line(
              s.host || s.code,
              t.tool,
              (t.queued ? 'В очереди' : 'В работе') + ' · ' + ago(Math.max(0, Math.floor((Date.now() - t.started) / 1000))),
              t.cancelId ? button('Отменить', async () => {
                if (!await confirmBox('Снять задачу с очереди?', t.tool + ' · ' + (s.host || s.code), 'Снять')) return;
                try {
                  await call('cancel-queued', { code: s.code, id: t.cancelId });
                  await draw();
                } catch (e) { await notice('Отмена', e.message); }
              }, 'danger') : stamp(t.started),
            ),
          ),
        );
        body.replaceChildren(
          ...(tasks.length ? tasks : [empty('Нет активных задач')]),
          el('p', { text: 'Отменить можно команду или передачу до отправки на устройство.' }),
          button('Результаты в журнале', () => go('report')),
        );
        return;
      }
      const online = rows.filter((s) => s.online);
      if (tab === 'overview') {
        if (!status) return;
        const counts = status.counts;
        body.replaceChildren(
          el(
            'div',
            { class: 'stats' },
            [
              ['В сети', online.length, 'devices'],
              ['Просмотры', counts.viewers, 'sessions'],
              ['В очереди', rows.reduce((n, s) => n + s.queued, 0), 'tasks'],
              ['Файлы на сервере', counts.files, 'transfers'],
            ].map(([label, n, page]) =>
              el('button', { onclick: () => go(page) }, small(label), el('strong', { text: n })),
            ),
          ),
          el('p', { text: 'Сервер · v' + status.version + ' · работает ' + dur(status.uptime_s) }),
          title('Сейчас в сети'),
          ...(online.length ? online.map(device) : [empty('Нет устройств в сети')]),
        );
        return;
      }
      if (!['devices', 'sessions'].includes(tab)) return;
      const source = tab === 'sessions' ? rows.filter((s) => s.online && !s.ended) : rows;
      const groups = {
        all: ['Все', () => true],
        online: ['В сети', (s) => s.online],
        offline: ['Не в сети', (s) => !s.online],
        star: ['Избранные', (s) => fav.has(s.code)],
      };
      if (tab === 'sessions') {
        delete groups.online;
        delete groups.offline;
        groups.active = ['Доступ разрешён', (s) => s.access === 'active'];
        groups.pending = ['Ждут ответа', (s) => s.access === 'pending'];
      }
      const selected = filters.contains(focused) ? focused.dataset.filter : null;
      filters.replaceChildren(
        ...Object.entries(groups).map(([k, [text, fn]]) =>
          el(
            'button',
            {
              'data-filter': k,
              'aria-pressed': String(filter === k),
              onclick: () => {
                filter = k;
                render();
              },
            },
            text,
            el('span', { text: source.filter(fn).length }),
          ),
        ),
      );
      if (selected) filters.querySelector('[data-filter=' + selected + ']')?.focus({ preventScroll: true });
      const found = source.filter(
        (s) =>
          groups[filter][1](s) && [s.code, s.host, s.user, s.ip, s.os].join(' ').toLowerCase().includes(q),
      );
      if (order === 'name') found.sort((a, b) => a.host.localeCompare(b.host, 'ru'));
      if (order === 'old') found.sort((a, b) => b.last_seen_s - a.last_seen_s);
      const heading = el(
        'div',
        { class: 'columns' },
        'Устройство',
        el('span', { text: 'Состояние' }),
        el('span', { class: 'mode', text: 'Режим доступа' }),
        el('span', { text: 'Действия' }),
      );
      body.replaceChildren(
        ...(found.length
          ? [heading, ...found.map(device)]
          : [empty(q ? 'Ничего не найдено' : 'Здесь пока нет устройств')]),
      );
      if (key) {
        const row = [...body.querySelectorAll('article')].find((x) => x.dataset.code === key);
        const candidate = row?.querySelectorAll('button')[slot];
        if (candidate?.title === focused.title && candidate?.className === focused.className)
          candidate?.focus({ preventScroll: true });
        else row?.querySelector('.square')?.focus({ preventScroll: true });
      }
    }
    async function draw() {
      if (!current()) return;
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      try {
        const data = await call(
          tab === 'report' ? 'events?days=' + days.value : tab === 'transfers' ? 'transfers' : 'sessions',
        );
        if (!current()) return;
        if (tab === 'report') events = data;
        else if (tab === 'transfers') {
          body.replaceChildren(
            title('Приём на сервер'),
            el('p', {
              text:
                'Занято ' +
                fmt(data.used) +
                (data.limit ? ' из ' + fmt(data.limit) : '') +
                ' · на файл до ' +
                fmt(data.perFile),
            }),
            small('Показан этап загрузки на сервер. Доставку на устройство проверяйте в журнале.'),
            ...data.items.map((t) =>
              line(
                t.code,
                t.fromDevice ? 'С устройства' : 'От оператора',
                fmt(t.bytes) + (t.total ? ' / ' + fmt(t.total) + ' · ' + Math.floor(t.bytes / t.total * 100) + '%' : ''),
                t.state === 'failed'
                  ? 'Ошибка'
                  : t.state === 'received'
                    ? 'Принято сервером'
                    : fmt((t.bytes * 1000) / Math.max(1, Date.now() - t.started)) + '/с',
              ),
            ),
            data.items.length ? '' : empty('Передач пока нет'),
          );
        } else rows = data;
        if (tab === 'overview' || !status) status = await call('status');
        if (!current()) return;
        version.textContent = 'v' + status.version;
        render();
        sync.textContent = 'Обновлено в ' + new Date().toLocaleTimeString('ru');
        error.textContent = '';
      } catch (e) {
        guard(e);
      } finally {
        busy = false;
        if (again) {
          again = false;
          draw();
        }
      }
    }
    refreshDevices = draw;
    draw();
    if (tab !== 'report')
      timer = setInterval(() => {
        if (!document.hidden && !document.querySelector('dialog[open]')) draw();
      }, 3000);
  }
  (async () => {
    try {
      const me = await call('me');
      csrf = me.csrf;
      panel(me);
    } catch {
      login();
    }
  })();
})();
