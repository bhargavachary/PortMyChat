// Overlay controller: per-chat state and actions. Persistent preferences live on the settings page.
import { $, $$, tokens, debounce, debounceMax } from '../lib/util.js';
import { send, MSG } from './api.js';
import { defaultFilter, selectIndexes, parseTerms, describe } from '../lib/select.js';
import { build, FORMATS, fmtTime } from '../lib/format.js';
import { loadPrefs, savePrefs, onPrefsChanged, loadLimits, exportName, handoffFor, getStash, addStash, removeStash } from '../lib/store.js';
import { saveText, collectMedia, foreignOrigins, requestMediaAccess, gatherMedia, saveZip, saveLoose, mediaAsDataUrls } from './download.js';
import { LINKS, LIMITS } from '../lib/config.js';
import * as view from './view.js';

const { VERSION, PRINT_PATH } = globalThis.PMC_PROTOCOL;
const params = new URLSearchParams(location.search);
const standalone = window.parent === window; // opened as its own window, not over a page
const COVERAGE_NOTE = { complete: ' (whole chat)', partial: ' (partial capture: beginning not confirmed)', visible: ' (messages loaded on the page)' };
const SPEED_LABEL = { fast: 'Fast loading', normal: 'Normal loading', thorough: 'Thorough loading' };

const state = {
  tabId: params.get('tab') ? Number(params.get('tab')) : null,
  url: '', chat: null, prefs: null,
  strategy: 'auto', filter: defaultFilter(), selected: [],
  loading: false, listKey: '', printJobs: new Map()
};

const siteIdOf = url => (/claude\.ai/.test(url) ? 'claude' : /gemini\.google/.test(url) ? 'gemini' : /chatgpt|openai/.test(url) ? 'chatgpt' : 'other');
const hasTab = () => state.tabId != null;
const outputOptions = extra => ({
  format: state.prefs.format, content: state.filter.content,
  withTime: state.prefs.withTime, handoff: state.prefs.handoff,
  handoffText: handoffFor(state.prefs, state.chat),
  scope: describe(state.filter, state.selected, state.chat.messages.length) + COVERAGE_NOTE[state.chat.coverage || 'visible'],
  ...extra
});
const exportText = extra => build(state.chat, state.selected, outputOptions(extra));
const baseName = () => exportName(state.prefs.fileName, { title: state.chat.title, site: state.chat.site });

function toParent(action) {
  if (standalone) { if (action === 'close') window.close(); return; }
  window.parent.postMessage({ pmc: true, action }, '*');
}

// ───────── reading the chat ─────────
async function start() {
  renderStash();
  if (params.has('blocked')) {
    view.showEmpty('Chrome doesn’t allow extensions on this page', 'New Tab, chrome:// pages, the Chrome Web Store and the PDF viewer are off limits to every extension. Open a chat on ChatGPT, Claude, Gemini or any other site, then click the PortMyChat icon there. Your stash still works below.');
    return;
  }
  if (!hasTab()) { view.showEmpty('Open from a page', 'Click the PortMyChat icon on a chat page.'); return; }
  try { state.url = (await chrome.tabs.get(state.tabId)).url || ''; } catch { state.url = ''; }
  state.strategy = state.prefs.strategyBySite[siteIdOf(state.url)] || 'auto';
  await scan();
}

/** `live` = the page changed: one quick attempt, and keep the user's picks if it is still the same chat. */
async function scan({ quiet = false, live = false } = {}) {
  if (!hasTab()) return;
  if (!quiet && !live) view.progress(true);
  let res = null, error = '';
  for (let attempt = 0; attempt < (live ? 1 : 4); attempt++) {
    try { res = await send(state.tabId, { type: MSG.SCAN, strategy: state.strategy, opts: { thinking: state.prefs.thinking } }); error = ''; }
    catch (e) { res = null; error = e.message; }
    if (res?.messages?.length) break;
    await new Promise(r => setTimeout(r, 700));
  }
  view.progress(false);
  if (!res?.ok) {
    state.chat = null;
    view.showEmpty('Can’t read this page', /Cannot access|permission/i.test(error)
      ? 'Chrome needs a fresh click: close this panel and click the PortMyChat icon again.'
      : 'Reload the tab, then click the PortMyChat icon again.');
    return;
  }
  const prev = state.chat;
  state.chat = res;
  const sameChat = live && prev && prev.url === res.url && prev.messages[0]?.key === res.messages[0]?.key;
  view.renderSite(res.site);
  view.renderDetection(res, state.strategy);
  if (!res.messages.length) {
    view.showDetectOnly('No chat found here', 'Open a conversation and wait for it to load, then press ⟳. On other AI sites, turn on advanced options (the sliders icon) and use “Teach it”. Your stash still works on any page.');
    return;
  }
  view.showChat();
  if (!sameChat) {
    if (state.filter.scope === 'picked') state.filter.scope = 'all';
    state.filter.picked = new Set();
  }
  view.setOn('#scope', state.filter.scope);
  view.showPanel(state.filter.scope);
  refresh();
}

// ───────── selection → output ─────────
function refresh() {
  const chat = state.chat;
  if (!chat || !chat.messages.length) return;
  state.selected = selectIndexes(chat.messages, state.filter);

  const highlight = state.filter.scope === 'keywords' ? parseTerms(state.filter.keywords).inc : [];
  const tail = chat.messages[chat.messages.length - 1];
  const key = `${chat.url}|${chat.messages.length}|${tail.text.length}|${tail.media.length}|${chat.cacheAt || ''}|${highlight.join(',')}`;
  if (key !== state.listKey) { view.renderList(chat.messages, highlight); state.listKey = key; }
  view.updateList(new Set(state.selected));

  const out = exportText();
  if ($('#previewBox').open) $('#preview').value = out.length > LIMITS.previewChars ? out.slice(0, LIMITS.previewChars) + '\n\n… (preview shortened; Copy and Download include everything)' : out;
  const media = state.selected.reduce((a, i) => a + chat.messages[i].media.length, 0);
  view.renderStats({ count: state.selected.length, total: chat.messages.length, tokens: tokens(out), media }, LIMITS.largeTokenWarning);
  view.setFormatLabels(state.prefs.format);
}
const refreshSoon = debounce(refresh, 120);

function persist() { savePrefs(state.prefs); }

/** Apply preferences to the UI (on open, and whenever the settings page changes them). */
function applyPrefs() {
  const p = state.prefs;
  Object.assign(state.filter, { content: p.content, sender: p.sender, pair: p.pair, lastN: p.lastN, lastUnit: p.lastUnit });
  view.setMode(p.mode);
  view.setOn('#content', p.content);
  view.setOn('#sender', p.sender);
  view.setOn('#format', p.format);
  view.setOn('#kwMode', state.filter.kwMode);
  view.setOn('#scope', state.filter.scope);
  view.setOn('#lastPreset', String(p.lastN));
  view.setOn('#lastUnit', p.lastUnit);
  $('#lastN').value = p.lastN;
  $('#optTime').checked = p.withTime;
  $('#optHandoff').checked = p.handoff;
  $('#pair').checked = p.pair;
  $('#speedNote').textContent = SPEED_LABEL[p.loadSpeed] || '';
  $('#speedNote').title = 'Change in Settings → Loading';
}

// ───────── actions ─────────
async function copyExport() {
  try {
    const text = exportText(state.prefs.format === 'pdf' ? { format: 'md' } : {});
    await navigator.clipboard.writeText(text);
    await stash(text);
    view.snack('Copied. Also saved to your stash.');
  } catch { view.snack('Copy was blocked. Click inside the panel and try again.'); }
}

async function stash(text = exportText()) {
  const c = state.chat;
  await addStash({ site: c.site, title: c.title, scope: describe(state.filter, state.selected, c.messages.length), tokens: tokens(text), text });
  renderStash();
}

/** Media is needed for "Chat + media", "Media only" and PDFs (images go into the document). */
function wantsMedia() {
  return state.filter.content === 'textmedia' || state.filter.content === 'media' || state.prefs.format === 'pdf';
}

async function downloadExport() {
  const c = state.chat;
  const items = wantsMedia() ? collectMedia(c.messages, state.selected) : [];
  // Must come first: Chrome only shows the permission prompt during the click.
  if (items.length) await requestMediaAccess(foreignOrigins(items, c.url));

  if (state.prefs.format === 'pdf') return printPdf(items);

  const { ext, mime } = FORMATS[state.prefs.format];
  const base = baseName();
  if (!items.length) {
    await saveText(exportText(), `PortMyChat/${base}.${ext}`, mime);
    view.snack(`Saved to Downloads/PortMyChat/${base}.${ext}`);
    return;
  }
  const gathered = await gatherMedia(state.tabId, items, (k, n) => view.progress(true, Math.round((100 * k) / Math.max(1, n))));
  view.progress(false);
  const chatFile = { name: `chat.${ext}`, text: exportText({ mediaMap: gathered.map }), mime };
  const info = { source: c.site, title: c.title, url: c.url, exported: new Date().toISOString(), version: VERSION,
    scope: outputOptions().scope, coverage: c.coverage, format: state.prefs.format, messages: state.selected.length };
  if (state.prefs.zipMedia) await saveZip(base, chatFile, gathered, info);
  else await saveLoose(base, chatFile, gathered);
  const where = state.prefs.zipMedia ? `Downloads/PortMyChat/${base}.zip` : `Downloads/PortMyChat/${base}/`;
  view.snack(`Saved the chat and ${gathered.files.length} file${gathered.files.length === 1 ? '' : 's'} to ${where}` +
    (gathered.failed.length ? ` (${gathered.failed.length} couldn’t be fetched; listed in info.json)` : ''), 5000);
}

/** PDF: render in a print tab and open Chrome's "Save as PDF". The tab asks this panel for the content. */
async function printPdf(items) {
  const c = state.chat;
  view.progress(true);
  const gathered = items.length ? await gatherMedia(state.tabId, items.filter(x => x.type === 'image')) : { files: [] };
  const images = await mediaAsDataUrls(gathered);
  view.progress(false);
  const who = r => (r === 'user' ? 'You' : c.site);
  const job = {
    title: c.title, site: c.site, url: c.url, exported: new Date().toLocaleString(),
    scope: outputOptions().scope, images,
    messages: state.selected.map(i => {
      const m = c.messages[i];
      return { n: i + 1, role: m.role, who: who(m.role), when: state.prefs.withTime && m.time ? fmtTime(m.time, m.timeApprox) : '',
        text: m.text, media: m.media };
    })
  };
  const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  state.printJobs.set(id, job);
  setTimeout(() => state.printJobs.delete(id), 10 * 60 * 1000);
  await chrome.tabs.create({ url: chrome.runtime.getURL(`${PRINT_PATH}?job=${id}`) });
  view.snack('Opened the PDF view. Choose “Save as PDF” in the print dialog.', 4500);
}

async function loadFullChat() {
  if (state.loading) { send(state.tabId, { type: MSG.STOP }).catch(() => {}); return; }
  state.loading = true;
  view.loadButton('Stop');
  view.progress(true);
  try {
    const r = await send(state.tabId, { type: MSG.LOAD, strategy: state.strategy, opts: { thinking: state.prefs.thinking },
      expand: state.prefs.expandShowMore, siteData: state.prefs.siteData, limits: loadLimits(state.prefs) });
    const how = r?.method === 'site' ? 'Whole chat read exactly' : r?.stoppedAtCheckpoint ? 'Stopped at the checkpoint' : r?.aborted ? 'Stopped' : r?.complete ? 'Whole chat captured' : 'Captured, but the beginning wasn’t confirmed';
    view.snack(r?.ok ? `${how}: ${r.count} messages in ${r.seconds}s` : (r?.error || 'Could not load the full chat'), 4500);
  } catch (e) {
    view.snack('Loading stopped: ' + e.message);
  } finally {
    state.loading = false;
    view.checkpoint(null);
    view.loadButton('Load full chat');
    view.progress(false);
    await scan({ quiet: true });
  }
}

async function jump(target) {
  const r = await send(state.tabId, { type: MSG.JUMP, ...target }).catch(() => null);
  if (r && !r.exact && target.which) view.snack(target.which === 'first' ? 'Scrolled to the top of the chat.' : 'Scrolled to the end of the chat.');
}

async function reportProblem() {
  let diag = { version: VERSION, note: 'No chat tab open' };
  if (hasTab()) { try { diag = await send(state.tabId, { type: MSG.DIAGNOSE }); } catch (e) { diag = { version: VERSION, error: e.message }; } }
  const body = `**What happened?**\n\n\n**Diagnostics** (page structure only, no chat text):\n\`\`\`json\n${JSON.stringify(diag, null, 2)}\n\`\`\``;
  try { await navigator.clipboard.writeText(body); } catch { /* still open the page */ }
  chrome.tabs.create({ url: `${LINKS.issues}?title=${encodeURIComponent(`[${diag.site || 'general'}] `)}` });
  view.snack('Diagnostics copied. Paste them into the new GitHub issue.', 4500);
}

async function renderStash() { view.renderStash(await getStash(), hasTab() && !params.has('blocked')); }

async function stashAction(btn) {
  const id = +btn.closest('.stash-item').dataset.id;
  const item = (await getStash()).find(s => s.id === id);
  if (!item) return;
  switch (btn.dataset.act) {
    case 'copy': await navigator.clipboard.writeText(item.text).then(() => view.snack('Copied'), () => view.snack('Copy was blocked')); break;
    case 'del': await removeStash(id); renderStash(); break;
    case 'insert': {
      const r = await send(state.tabId, { type: MSG.INSERT, text: item.text }).catch(e => ({ ok: false, error: e.message }));
      view.snack(r?.ok ? 'Inserted into the chat box. Review it, then send.' : (r?.error || 'Insert failed. Use Copy.'));
    }
  }
}

// ───────── wiring ─────────
function choice(sel, onPick) {
  $(sel).addEventListener('click', e => {
    const b = e.target.closest('[data-v]');
    if (!b || b.disabled) return;
    view.setOn(sel, b.dataset.v);
    onPick(b.dataset.v);
  });
}
const num = v => (v === '' ? null : Math.max(1, parseInt(v, 10) || 1));
function setRecent(n, writeInput = true) {
  state.filter.lastN = state.prefs.lastN = n;
  if (writeInput) $('#lastN').value = n;
  view.setOn('#lastPreset', String(n));
  persist();
}
function toPicked() {
  if (state.filter.scope === 'picked') return;
  state.filter.picked = new Set(state.selected);
  state.filter.scope = 'picked';
  view.setOn('#scope', 'picked'); view.showPanel('picked');
}

function bind() {
  $('#repo').href = LINKS.repo;
  $('#donate').href = LINKS.donate;
  $('#version').textContent = 'v' + VERSION;
  if (standalone) $('#dock').remove();

  $('#rescan').addEventListener('click', () => scan());
  $('#close').addEventListener('click', () => toParent('close'));
  $('#dock')?.addEventListener('click', () => toParent('dock'));
  $('#settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
  $('#advToggle').addEventListener('click', () => { state.prefs.mode = state.prefs.mode === 'advanced' ? 'simple' : 'advanced'; view.setMode(state.prefs.mode); persist(); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && !e.target.closest('input,textarea')) toParent('close'); });

  // The page tells us when the chat changes (new message, streaming reply, another chat opened).
  const onPageChange = debounceMax(() => { if (!state.loading) scan({ live: true }); }, 900, 4000);
  addEventListener('message', e => {
    if (e.source !== window.parent || e.data?.pmc !== true) return;
    if (e.data.action === 'changed') onPageChange();
  });

  $('#loadAll').addEventListener('click', loadFullChat);
  for (const b of $$('[data-jump]')) b.addEventListener('click', () => jump({ which: b.dataset.jump }));
  $('#clearCache').addEventListener('click', async () => { await send(state.tabId, { type: MSG.CLEAR_CACHE }).catch(() => {}); scan(); });
  $('#methods').addEventListener('click', e => {
    const b = e.target.closest('[data-s]');
    if (!b || b.disabled || !state.chat) return;
    state.strategy = b.dataset.s;
    state.prefs.strategyBySite[state.chat.siteId] = state.strategy;
    persist(); scan();
  });
  for (const b of $$('[data-teach]')) b.addEventListener('click', async () => {
    view.snack(b.dataset.teach === 'user' ? 'Now click one of YOUR messages in the chat (Esc cancels)' : 'Now click one AI reply in the chat (Esc cancels)', 8000);
    const r = await send(state.tabId, { type: MSG.TEACH, role: b.dataset.teach }).catch(e => ({ ok: false, error: e.message }));
    view.snack(r?.ok ? `Learned. This pattern matches ${r.count} message${r.count === 1 ? '' : 's'}.` : (r?.error || 'Teach failed'));
    if (r?.ok) { state.strategy = 'learned'; scan(); }
  });
  $('#forget').addEventListener('click', async () => {
    await send(state.tabId, { type: MSG.FORGET }).catch(() => {});
    state.strategy = 'auto'; view.snack('Forgot the taught pattern'); scan();
  });

  choice('#content', v => { state.filter.content = state.prefs.content = v; persist(); refresh(); });
  choice('#sender', v => { state.filter.sender = state.prefs.sender = v; persist(); refresh(); });
  choice('#kwMode', v => { state.filter.kwMode = v; refresh(); });
  choice('#format', v => { state.prefs.format = v; persist(); refresh(); });
  choice('#lastPreset', v => { setRecent(+v); refresh(); });
  choice('#lastUnit', v => { state.filter.lastUnit = state.prefs.lastUnit = v; persist(); refresh(); });
  choice('#scope', v => {
    if (v === 'picked' && state.filter.scope !== 'picked') state.filter.picked = new Set(state.selected);
    state.filter.scope = v; view.showPanel(v); refresh();
  });

  $('#lastN').addEventListener('input', e => { setRecent(num(e.target.value) || 20, false); refreshSoon(); });
  $('#from').addEventListener('input', e => { state.filter.from = num(e.target.value); refreshSoon(); });
  $('#to').addEventListener('input', e => { state.filter.to = num(e.target.value); refreshSoon(); });
  $('#kw').addEventListener('input', e => { state.filter.keywords = e.target.value; refreshSoon(); });
  $('#dFrom').addEventListener('input', e => { state.filter.dateFrom = e.target.value || null; refreshSoon(); });
  $('#dTo').addEventListener('input', e => { state.filter.dateTo = e.target.value || null; refreshSoon(); });
  $('#pair').addEventListener('change', e => { state.filter.pair = state.prefs.pair = e.target.checked; persist(); refresh(); });
  $('#optTime').addEventListener('change', e => { state.prefs.withTime = e.target.checked; persist(); refresh(); });
  $('#optHandoff').addEventListener('change', e => { state.prefs.handoff = e.target.checked; persist(); refresh(); });
  $('#previewBox').addEventListener('toggle', () => { if ($('#previewBox').open) refresh(); });

  $('#list').addEventListener('click', e => {
    const n = e.target.closest('.num');
    if (!n) return;
    e.preventDefault(); // don't toggle the checkbox
    jump({ index: +n.dataset.jump });
  });
  $('#list').addEventListener('change', e => {
    const row = e.target.closest('.msg');
    if (!row) return;
    toPicked();
    const i = +row.dataset.i;
    if (e.target.checked) {
      state.filter.picked.add(i);
      const m = state.chat.messages[i];
      if (state.filter.sender !== 'all' && m.role !== state.filter.sender) { state.filter.sender = 'all'; view.setOn('#sender', 'all'); }
      if (!['text', 'textmedia'].includes(state.filter.content)) { state.filter.content = 'text'; view.setOn('#content', 'text'); }
    } else state.filter.picked.delete(i);
    refresh();
  });
  const pickAll = on => {
    state.filter.picked = new Set(on ? state.chat.messages.map((_, i) => i) : []);
    state.filter.scope = 'picked';
    if (on) { state.filter.sender = 'all'; view.setOn('#sender', 'all'); }
    view.setOn('#scope', 'picked'); view.showPanel('picked'); refresh();
  };
  $('#selAll').addEventListener('click', () => pickAll(true));
  $('#selNone').addEventListener('click', () => pickAll(false));

  $('#copy').addEventListener('click', copyExport);
  $('#download').addEventListener('click', () => downloadExport().catch(e => { view.progress(false); view.snack('Download failed: ' + e.message); }));
  $('#stashBtn').addEventListener('click', async () => { await stash(); view.snack('Saved to stash. Open another chat and press Insert.'); });
  $('#stash').addEventListener('click', e => { const b = e.target.closest('button[data-act]'); if (b) stashAction(b); });
  $('#report').addEventListener('click', reportProblem);
  for (const b of $$('[data-decide]')) b.addEventListener('click', () => {
    view.checkpoint(null);
    send(state.tabId, { type: MSG.DECIDE, choice: b.dataset.decide }).catch(() => {});
  });

  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    if (m?.type === MSG.PROGRESS && sender.tab?.id === state.tabId) {
      if (m.phase === 'checkpoint') view.checkpoint(m);
      else if (m.phase === 'done') view.checkpoint(null);
      if (m.phase === 'older') { view.progress(true); view.loadButton(`Stop · ${m.count}`); }
      else if (m.phase === 'capture') { view.progress(true, m.pct); view.loadButton(`Stop · ${m.count}`); }
      return;
    }
    if (m?.type === MSG.PRINT_READY && state.printJobs.has(m.job)) { // only the panel that opened this print tab answers
      reply(state.printJobs.get(m.job));
      state.printJobs.delete(m.job);
    }
  });

  // Settings changed on the settings page (or in another tab's panel): follow them.
  onPrefsChanged(p => {
    const speedChanged = p.loadSpeed !== state.prefs.loadSpeed;
    state.prefs = p;
    applyPrefs();
    if (state.chat?.messages.length) refresh();
    if (speedChanged) view.snack(`Load speed: ${SPEED_LABEL[p.loadSpeed]}`);
  });
}

(async function init() {
  state.prefs = await loadPrefs();
  applyPrefs();
  bind();
  await start();
})();

