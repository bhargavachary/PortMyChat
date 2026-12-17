// Loads the real content scripts (in manifest order) into a jsdom page built from a fixture.
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const protocolSrc = readFileSync(join(ROOT, 'src/shared/protocol.js'), 'utf8');
const FILES = new Function('globalThis', protocolSrc + '; return globalThis.PMC_PROTOCOL.CONTENT_FILES;')({});
const SCRIPTS = FILES.map(f => readFileSync(join(ROOT, f), 'utf8'));
export const MAIN_SRC = SCRIPTS[FILES.indexOf('src/content/main.js')];

export function loadPage(fixture, url) {
  return loadHtml(readFileSync(join(ROOT, 'tests/fixtures', fixture), 'utf8'), url);
}

export function loadHtml(html, url) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  const store = {};
  let listener = null;
  w.chrome = {
    runtime: {
      id: 'test',
      getURL: p => 'chrome-extension://test/' + p,
      onMessage: { addListener: f => (listener = f), removeListener: () => {} },
      sendMessage: async () => {}
    },
    storage: { local: {
      get: async k => ({ [k]: store[k] }),
      set: async o => Object.assign(store, o),
      remove: async k => { delete store[k]; }
    } }
  };
  w.document.execCommand = (cmd, _ui, value) => {
    const el = w.document.activeElement;
    if (cmd !== 'insertText' || !el || el.getAttribute('contenteditable') !== 'true') return false;
    el.textContent += value; return true;
  };
  w.CSS = { escape: s => String(s).replace(/["\\]/g, '\\$&') };
  for (const src of SCRIPTS) w.eval(src);
  const send = msg => new Promise(resolve => {
    // Chrome structured-clones replies; JSON round-trip mirrors that and makes values native to Node.
    const handled = listener(msg, {}, v => resolve(v === undefined ? v : JSON.parse(JSON.stringify(v))));
    if (!handled) resolve(undefined);
  });
  return { window: w, P: w.__PMC__, send, store, MSG: w.PMC_PROTOCOL.MSG };
}
