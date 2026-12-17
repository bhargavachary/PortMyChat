// Settings page: every control is bound to one preference via data-pref and saves on change.
import { loadPrefs, savePrefs, resetPrefs, onPrefsChanged, exportName, DEFAULT_HANDOFF, getStash, clearStash, listLearned, forgetLearned } from '../lib/store.js';
import { LINKS } from '../lib/config.js';
import { esc, debounce } from '../lib/util.js';

const { VERSION } = globalThis.PMC_PROTOCOL;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
let prefs = null;

let snackTimer;
function snack(msg) {
  const el = $('#snackbar');
  el.textContent = msg; el.classList.add('show');
  clearTimeout(snackTimer); snackTimer = setTimeout(() => el.classList.remove('show'), 1800);
}

const save = debounce(async () => { await savePrefs(prefs); snack('Saved'); }, 250);
function applyTheme(t) { document.documentElement.dataset.theme = t || 'system'; }
function set(key, value) { prefs[key] = value; save(); if (key === 'fileName') namePreview(); if (key === 'theme') applyTheme(value); }

function namePreview() {
  $('#namePreview').textContent = exportName(prefs.fileName, { title: 'Database design for a habit tracker', site: 'ChatGPT' }) + '.md';
}

/** Put the current preferences into every bound control. */
function fill() {
  for (const el of $$('[data-pref]')) {
    const key = el.dataset.pref, v = prefs[key];
    if (el.matches('.segmented, .speed-cards')) for (const b of el.querySelectorAll('[data-v]')) { b.classList.toggle('on', b.dataset.v === v); b.setAttribute('aria-checked', String(b.dataset.v === v)); b.setAttribute('role', 'radio'); }
    else if (el.type === 'checkbox') el.checked = !!v;
    else if (document.activeElement !== el) el.value = v;
  }
  applyTheme(prefs.theme);
  namePreview();
}

function bind() {
  for (const el of $$('[data-pref]')) {
    const key = el.dataset.pref;
    if (el.matches('.segmented, .speed-cards')) {
      el.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) { set(key, b.dataset.v); fill(); } });
    } else if (el.type === 'checkbox') {
      el.addEventListener('change', () => set(key, el.checked));
    } else if (el.type === 'number') {
      el.addEventListener('change', () => { const n = parseInt(el.value, 10); if (Number.isFinite(n)) set(key, n); });
    } else {
      el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => set(key, el.value));
    }
  }
  $('#resetHandoff').addEventListener('click', () => { $('[data-pref="handoffText"]').value = DEFAULT_HANDOFF; set('handoffText', DEFAULT_HANDOFF); });
  $('#clearStash').addEventListener('click', async () => { await clearStash(); renderData(); snack('Stash cleared'); });
  $('#resetAll').addEventListener('click', async () => { await resetPrefs(); prefs = await loadPrefs(); fill(); renderDetection(); snack('Settings restored to defaults'); });
  $('#revokePerms').addEventListener('click', async () => {
    const { origins = [] } = await chrome.permissions.getAll();
    if (origins.length) await chrome.permissions.remove({ origins });
    renderData(); snack('Access removed');
  });
  $('#s-detection').addEventListener('click', async e => {
    const b = e.target.closest('button[data-forget], button[data-auto]');
    if (!b) return;
    if (b.dataset.forget) { await forgetLearned(b.dataset.forget); snack('Pattern forgotten'); }
    if (b.dataset.auto) { delete prefs.strategyBySite[b.dataset.auto]; await savePrefs(prefs); snack('Back to Auto'); }
    renderDetection();
  });
}

async function renderDetection() {
  const learned = await listLearned();
  $('#learned').innerHTML = learned.length
    ? learned.map(l => `<div class="site-row"><span><b>${esc(l.host)}</b> · taught pattern<br><code>${esc([l.user, l.assistant].filter(Boolean).join('  |  '))}</code></span><button class="btn text sm" data-forget="${esc(l.host)}">Forget</button></div>`).join('')
    : '<div class="site-row"><span class="supporting">No taught patterns. Use “Teach it” in the panel’s advanced options if a site is ever missed.</span></div>';
  const methods = Object.entries(prefs.strategyBySite || {}).filter(([, v]) => v && v !== 'auto');
  $('#methodsBySite').innerHTML = methods.map(([site, m]) =>
    `<div class="site-row"><span><b>${esc(site)}</b> · always uses “${esc(m)}”</span><button class="btn text sm" data-auto="${esc(site)}">Use Auto</button></div>`).join('');
}

async function renderData() {
  const stash = await getStash();
  $('#stashInfo').textContent = stash.length ? `${stash.length} saved export${stash.length === 1 ? '' : 's'} (kept on this device only)` : 'Empty';
  const { origins = [] } = await chrome.permissions.getAll();
  $('#permInfo').textContent = origins.length ? origins.join(', ') : 'None. PortMyChat asks only when an export includes images hosted on another site.';
  $('#revokePerms').disabled = !origins.length;
}

(async function init() {
  $('#version').textContent = 'Version ' + VERSION;
  $('#repo').href = LINKS.repo; $('#issues').href = LINKS.issues; $('#donate').href = LINKS.donate;
  prefs = await loadPrefs();
  fill(); bind(); renderDetection(); renderData();
  onPrefsChanged(p => { prefs = p; fill(); }); // changes made in an open panel show up here too
})();
