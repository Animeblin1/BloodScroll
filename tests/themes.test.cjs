const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { crc32, deflateRawSync } = require('node:zlib');
const source = readFileSync(require.resolve('../web/themes.js'), 'utf8');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const image = `url("data:image/png;base64,${png.toString('base64')}")`;

function page(store = new Map(), dark = false, indexedDB) {
  const css = {};
  const style = { setProperty: (key, value) => { css[key] = value; } };
  const system = { matches: dark, addEventListener(event, listener) {
    assert.equal(event, 'change');
    assert.equal(this.change, undefined, 'only one listener');
    this.change = listener;
  } };
  const window = {
    indexedDB, matchMedia: () => system,
    localStorage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) }
  };
  runInNewContext(source, { window, document: { documentElement: { style } }, TextDecoder, btoa, Blob, DecompressionStream });
  window.themes.init();
  return { themes: window.themes, css, system, style, store };
}

// A real ZIP with deflated palette and stored wallpaper, independent of OS zip tools.
function desktopArchive() {
  const locals = [], entries = [];
  let offset = 0;
  for (const [filename, body, method] of [
    ['theme/colors.tdesktop-theme', Buffer.from('windowBg: #f0f0f0; windowFg: #111111; historyBg: #decade;'), 8],
    ['theme/background.png', png, 0]
  ]) {
    const name = Buffer.from(filename);
    const data = method ? deflateRawSync(body) : body;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc32(body), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(body.length, 22);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(20, 4);
    local.copy(entry, 6, 4);
    entry.writeUInt32LE(offset, 42);
    locals.push(local, name, data);
    entries.push(entry, name);
    offset += local.length + name.length + data.length;
  }
  const directory = Buffer.concat(entries);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(2, 8);
  end.writeUInt16LE(2, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

test('auto tracks system changes; explicit choices persist and ignore the system', () => {
  const { themes, css, style, store, system } = page();
  themes.init();
  assert.equal(themes.mode(), 'auto');
  assert.equal(style.colorScheme, 'light');
  assert.deepEqual(Object.keys(css).sort(), ['--accent', '--bg', '--danger', '--header', '--header-text', '--hover', '--line', '--muted', '--panel', '--text', '--wallpaper']);
  system.matches = true;
  system.change();
  assert.equal(style.colorScheme, 'dark');
  themes.apply('light');
  system.change();
  assert.equal(style.colorScheme, 'light');
  assert.equal(page(store, true).themes.mode(), 'light');
  themes.apply('dark');
  assert.equal(page(store).style.colorScheme, 'dark');
  themes.apply('auto');
  assert.equal(page(store).style.colorScheme, 'light');
});

test('Android ARGB, local WPS image and custom choice survive mode switches and reload', async () => {
  const { themes, css, store } = page();
  const text = 'WLS=https://invalid.example/фон\r\nchat_wallpaper=#ff123456\r\nwindowBackgroundWhite=-1\r\nwindowBackgroundWhiteBlackText=-16777216\r\nactionBarDefault=#ffaabbcc\r\nlistSelectorSDK21=#80223456\r\nWPS\r\n';
  await themes.import(new File([text, png, '\r\nWPE\r\n'], 'Blue.ATTHEME'));
  assert.equal(themes.mode(), 'custom');
  assert.equal(css['--panel'], '#ffffff');
  assert.equal(css['--text'], '#000000');
  assert.equal(css['--bg'], '#123456');
  assert.equal(css['--header'], '#aabbcc');
  assert.equal(css['--hover'], '#22345680');
  assert.equal(css['--wallpaper'], image);
  themes.apply('dark');
  assert.equal(css['--wallpaper'], 'none');
  const next = page(store);
  next.themes.apply('custom');
  assert.equal(next.css['--wallpaper'], image);
  assert.deepEqual(page(store).css, next.css);
});

test('oversized wallpaper falls back to IndexedDB and does not override a newer mode', async () => {
  const store = new Map();
  store.set = function (key, value) {
    if (value.includes('data:image/')) throw new Error('QuotaExceededError');
    return Map.prototype.set.call(this, key, value);
  };
  const images = new Map();
  const indexedDB = { open() {
    const request = { result: {
      close() {},
      transaction() {
        const tx = { objectStore: () => ({
          put: (data, id) => ({ result: images.set(id, data) }),
          get: id => ({ result: images.get(id) }),
          delete: id => ({ result: images.delete(id) })
        }) };
        queueMicrotask(() => tx.oncomplete());
        return tx;
      }
    } };
    queueMicrotask(() => request.onsuccess());
    return request;
  } };
  const first = page(store, false, indexedDB);
  await first.themes.import(new File([desktopArchive()], 'night.tdesktop-theme'));
  assert.equal(images.size, 1);
  const next = page(store, false, indexedDB);
  next.themes.apply('light');
  await new Promise(setImmediate);
  assert.equal(next.css['--wallpaper'], 'none');
  next.themes.apply('custom');
  assert.equal(next.css['--wallpaper'], image);
  await next.themes.import(new File(['windowBg: #ffffff;'], 'day.tdesktop-palette'));
  await new Promise(setImmediate);
  assert.equal(images.size, 0);
});

test('Desktop palettes resolve aliases and ignore cycles, comments and remote CSS', async () => {
  const { themes, css, style } = page();
  const colors = `windowBg: base; /* windowBg: #fff000; */ base: #123456; // comment
    windowFg: #abcdef; windowBgOver: #12345678; windowActiveTextFg: a; a: b; b: a;
    activeButtonBg: #ff0000; historyBg: url(https://example.invalid/x);`;
  await themes.import(new File([colors], 'night.tdesktop-palette'));
  assert.equal(css['--panel'], '#123456');
  assert.equal(css['--header-text'], '#abcdef');
  assert.equal(css['--hover'], '#12345678');
  assert.equal(css['--accent'], '#ff0000');
  assert.equal(css['--wallpaper'], 'none');
  assert.equal(style.colorScheme, 'dark');
  assert.doesNotMatch(JSON.stringify(css), /url/);
});

test('Desktop ZIP extracts the palette and wallpaper, rejects damaged or oversized inputs atomically', async () => {
  const { themes, css, store } = page();
  const archive = desktopArchive();
  const name = 'forest.tdesktop-theme';
  await themes.import(new File([archive], name));
  assert.equal(css['--bg'], '#decade');
  assert.equal(css['--wallpaper'], image);
  const previous = { ...css };
  await assert.rejects(themes.import(new File([archive.subarray(0, -1)], name)), /ZIP/);
  archive[archive.indexOf(png) + 12] ^= 1;
  await assert.rejects(themes.import(new File([archive], name)), /ZIP/);
  archive.writeUInt32LE(0xffffffff, archive.readUInt32LE(archive.length - 6) + 24);
  await assert.rejects(themes.import(new File([archive], name)), /ZIP/);
  await assert.rejects(themes.import(new File(['WLS=https://example.invalid/x'], 'bad.attheme')), /colors/);
  assert.deepEqual(css, previous);
  assert.deepEqual(page(store).css, previous);
});
