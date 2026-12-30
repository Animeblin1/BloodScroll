(() => {
  'use strict';

  const presets = {
    light: {
      bg: '#dbe9d4', panel: '#ffffff', text: '#182533', muted: '#637687', accent: '#168acd',
      header: '#517da2', 'header-text': '#ffffff', line: '#dfe5eb', hover: '#edf3f8', danger: '#ce3947'
    },
    dark: {
      bg: '#0e1621', panel: '#17212b', text: '#f5f5f5', muted: '#9aaebe', accent: '#64b5ef',
      header: '#242f3d', 'header-text': '#ffffff', line: '#303e4d', hover: '#253342', danger: '#ff7373'
    }
  };
  const keys = {
    bg: ['chat_wallpaper', 'historyBg', 'chatBg', 'historyChatBg', 'windowBackgroundGray', 'windowBg'],
    panel: ['windowBackgroundWhite', 'windowBg', 'dialogsBg', 'chat_inBubble', 'msgInBg'],
    text: ['windowBackgroundWhiteBlackText', 'windowFg', 'chat_messageTextIn', 'chats_name', 'dialogsNameFg', 'historyTextInFg'],
    muted: ['windowBackgroundWhiteGrayText', 'windowBackgroundWhiteGrayText2', 'chats_message', 'chats_date', 'windowSubTextFg', 'dialogsTextFg', 'msgInDateFg'],
    accent: ['windowBackgroundWhiteBlueText', 'windowBackgroundWhiteBlueText2', 'chats_actionBackground', 'chat_messageLinkIn', 'windowActiveTextFg', 'windowBgActive', 'activeButtonBg', 'windowLinkFg', 'dialogsBgActive', 'actionBarDefault'],
    header: ['actionBarDefault', 'topBarBg', 'windowBg'],
    'header-text': ['actionBarDefaultTitle', 'actionBarDefaultIcon', 'topBarTitleFg', 'topBarFg', 'windowFg'],
    line: ['divider', 'windowShadowFg', 'shadowFg', 'dividerBg', 'windowBgOver'],
    hover: ['listSelectorSDK21', 'listSelector', 'windowBgOver', 'dialogsBgOver', 'menuBgOver'],
    danger: ['text_RedRegular', 'windowBackgroundWhiteRedText', 'chats_sentError', 'chat_sentError', 'attentionButtonFg', 'windowDangerFg']
  };
  const modeKey = 'bloodscroll.theme.mode';
  const customKey = 'bloodscroll.theme.custom';
  const system = window.matchMedia?.('(prefers-color-scheme: dark)');
  const maxPalette = 512 * 1024;
  const maxImage = 8 * 1024 * 1024;
  const decoder = new TextDecoder();
  const hex = /^#[\da-f]{6}(?:[\da-f]{2})?$/i;
  const localImage = /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/]+=*$/i;
  let current = 'auto';
  let custom;
  let initialized = false;

  function isDark(color) {
    const rgb = parseInt(color.slice(1, 7), 16);
    return (rgb >> 16) * 299 + ((rgb >> 8) & 255) * 587 + (rgb & 255) * 114 < 140000;
  }

  function render() {
    const mode = current === 'auto' ? (system?.matches ? 'dark' : 'light') : current;
    const palette = mode === 'custom' ? custom : presets[mode];
    const style = document.documentElement.style;
    style.colorScheme = isDark(palette.panel) ? 'dark' : 'light';
    for (const key of Object.keys(keys)) style.setProperty('--' + key, palette[key]);
    style.setProperty('--wallpaper', palette.image ? `url("${palette.image}")` : 'none');
  }

  // Keep the first paint synchronous. Only oversized wallpapers need IndexedDB.
  function imageStore(action, image) {
    return new Promise((resolve, reject) => {
      const open = window.indexedDB.open('bloodscroll.themes', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('images');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('images', action === 'get' ? 'readonly' : 'readwrite');
        const images = tx.objectStore('images');
        const request = action === 'put' ? images.put(image, 'custom') : images[action]('custom');
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error);
        db.close();
      };
    });
  }

  function init() {
    if (initialized) return current;
    initialized = true;
    try {
      const saved = JSON.parse(window.localStorage.getItem(customKey));
      if (saved && Object.keys(keys).every(key => hex.test(saved[key])) &&
          (!saved.image || localImage.test(saved.image))) {
        custom = saved;
        if (saved.cached) imageStore('get').then(image => {
          if (custom !== saved || !localImage.test(image)) return;
          saved.image = image;
          if (current === 'custom') render();
        }).catch(() => { /* Keep the palette if storage was cleared. */ });
      }
    } catch { /* Invalid or unavailable custom palette. */ }
    try {
      const mode = window.localStorage.getItem(modeKey);
      if (mode === 'light' || mode === 'dark' || (mode === 'custom' && custom)) current = mode;
    } catch { /* Storage may be disabled in a private WebView. */ }
    const update = () => { if (current === 'auto') render(); };
    if (system?.addEventListener) system.addEventListener('change', update);
    else system?.addListener?.(update);
    render();
    return current;
  }

  function apply(mode) {
    init();
    if (mode === 'system') mode = 'auto';
    if (!['auto', 'light', 'dark', 'custom'].includes(mode)) throw new Error('Unknown theme mode.');
    if (mode === 'custom' && !custom) throw new Error('Import a Telegram theme first.');
    current = mode;
    render();
    try { window.localStorage.setItem(modeKey, mode); } catch { /* Session only. */ }
    return current;
  }

  function parsePalette(bytes, android) {
    if (bytes.length > maxPalette) throw new Error('Theme palette is too large.');
    const source = decoder.decode(bytes).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\r\n]*/g, '');
    const values = new Map();
    for (const line of source.split(/[;\r\n]/)) {
      const entry = /^\s*(\w+)\s*[:=]\s*(#?[\w-]+)\s*$/.exec(line);
      if (entry) values.set(entry[1], entry[2]);
    }
    function resolve(name) {
      // Desktop palettes can reference other entries, including forward references.
      const seen = new Set();
      while (values.has(name) && !seen.has(name)) {
        seen.add(name);
        let value = values.get(name);
        if (android && /^-?\d{1,10}$/.test(value)) {
          value = '#' + (Number(value) >>> 0).toString(16).padStart(8, '0');
        }
        if (hex.test(value)) {
          // Android: AARRGGBB. Desktop and CSS: RRGGBBAA.
          if (!android || value.length === 7) return value;
          const alpha = value.slice(1, 3);
          return '#' + value.slice(3) + (alpha.toLowerCase() === 'ff' ? '' : alpha);
        }
        name = value;
      }
    }
    const colors = {};
    for (const [key, names] of Object.entries(keys)) {
      for (const name of names) {
        const color = resolve(name);
        if (color) { colors[key] = color; break; }
      }
    }
    if (!Object.keys(colors).length) throw new Error('No supported Telegram colors found.');
    const dark = isDark(colors.panel || colors.bg || presets.light.panel);
    if (colors.header && !colors['header-text']) {
      colors['header-text'] = isDark(colors.header) ? '#ffffff' : presets.light.text;
    }
    return { ...(dark ? presets.dark : presets.light), ...colors };
  }

  function wallpaper(bytes) {
    if (bytes.length > maxImage) throw new Error('Theme wallpaper is too large.');
    const starts = (...signature) => signature.every((n, i) => bytes[i] === n);
    let type;
    if (starts(255, 216, 255)) type = 'jpeg';
    else if (starts(137, 80, 78, 71, 13, 10, 26, 10)) type = 'png';
    else if (starts(82, 73, 70, 70) && decoder.decode(bytes.subarray(8, 12)) === 'WEBP') type = 'webp';
    else throw new Error('Unsupported theme wallpaper.');
    let binary = '';
    for (let i = 0; i < bytes.length; i += 16384) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
    }
    return `data:image/${type};base64,${btoa(binary)}`;
  }

  function androidTheme(bytes) {
    // WPS starts a binary section. Search in bytes, not decoded Unicode offsets.
    let start = 0;
    while (start < bytes.length && start <= maxPalette) {
      const end = bytes.indexOf(10, start);
      if (end < 0) break;
      if (end - start <= 4 && decoder.decode(bytes.subarray(start, end)).trim() === 'WPS') {
        const theme = parsePalette(bytes.subarray(0, start), true);
        const footer = /\r?\nWPE\s*$/.exec(decoder.decode(bytes.subarray(-12)));
        theme.image = wallpaper(bytes.subarray(end + 1, bytes.length - (footer?.[0].length || 0)));
        return theme;
      }
      start = end + 1;
    }
    return parsePalette(bytes, true);
  }

  async function desktopZip(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const u16 = at => view.getUint16(at, true);
    const u32 = at => view.getUint32(at, true);
    const invalid = () => { throw new Error('Invalid Telegram theme ZIP.'); };
    // Use the central directory: local headers may defer sizes to a data descriptor.
    let end = bytes.length - 22;
    const min = Math.max(0, end - 65535);
    while (end >= min && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) end--;
    if (end < min || u32(end + 4) || u16(end + 10) > 256) invalid();
    const directory = u32(end + 16);
    if (directory + u32(end + 12) !== end) invalid();
    let palette, image;
    let at = directory;
    for (let i = 0; i < u16(end + 10); i++) {
      if (at + 46 > end || u32(at) !== 0x02014b50) invalid();
      const nameEnd = at + 46 + u16(at + 28);
      const name = decoder.decode(bytes.subarray(at + 46, nameEnd)).split(/[\\/]/).pop();
      if (/^colors\.tdesktop-(theme|palette)$/i.test(name)) palette = at;
      else if (/^(background|tiled)\.(jpe?g|png|webp)$/i.test(name)) image = at;
      at = nameEnd + u16(at + 30) + u16(at + 32);
    }
    if (at !== end || palette === undefined) invalid();

    async function extract(entry, limit) {
      const local = u32(entry + 42);
      const method = u16(entry + 10);
      const size = u32(entry + 24);
      if (size > limit || (u16(entry + 8) & 1) || local + 30 > directory || u32(local) !== 0x04034b50) invalid();
      const start = local + 30 + u16(local + 26) + u16(local + 28);
      const stop = start + u32(entry + 20);
      if (stop > directory) invalid();
      const data = bytes.subarray(start, stop);
      if (method === 0 && data.length === size) return data;
      if (method !== 8) invalid();
      if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot decompress ZIP themes.');
      const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      const output = new Uint8Array(size);
      let offset = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (offset + value.length > size) { await reader.cancel(); invalid(); }
        output.set(value, offset);
        offset += value.length;
      }
      if (offset !== size) invalid();
      return output;
    }
    // Native raw DEFLATE streams have no checksum of their own.
    const table = Uint32Array.from({ length: 256 }, (_, crc) => {
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
      return crc;
    });
    async function checked(entry, limit) {
      const output = await extract(entry, limit);
      let crc = -1;
      for (const byte of output) crc = (crc >>> 8) ^ table[(crc ^ byte) & 255];
      if ((~crc >>> 0) !== u32(entry + 16)) invalid();
      return output;
    }
    const theme = parsePalette(await checked(palette, maxPalette), false);
    if (image !== undefined) theme.image = wallpaper(await checked(image, maxImage));
    return theme;
  }

  async function importTheme(file) {
    if (!file || !/\.(attheme|tdesktop-theme|tdesktop-palette)$/i.test(file.name)) {
      throw new Error('Choose an .attheme, .tdesktop-theme or .tdesktop-palette file.');
    }
    if (file.size > maxImage + maxPalette + 65536) throw new Error('Theme file is too large.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const theme = /\.attheme$/i.test(file.name) ? androidTheme(bytes) :
      bytes[0] === 80 && bytes[1] === 75 ? await desktopZip(bytes) : parsePalette(bytes, false);
    init();
    try {
      window.localStorage.setItem(customKey, JSON.stringify(theme));
      if (custom?.cached) imageStore('delete').catch(() => {});
    } catch {
      if (theme.image) {
        try {
          await imageStore('put', theme.image);
          theme.cached = true;
        } catch { /* Both stores may be full. Keep the image for this session. */ }
      }
      try { window.localStorage.setItem(customKey, JSON.stringify({ ...theme, image: undefined })); } catch { /* Session only. */ }
    }
    custom = theme;
    return apply('custom');
  }

  window.themes = { init, apply, import: importTheme, mode: () => current };
})();
