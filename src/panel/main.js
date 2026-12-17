// Overlay controller: per-chat state and actions. Persistent preferences live on the settings page.
import { $, $$, tokens, debounce, debounceMax } from '../lib/util.js';
import { send, MSG } from './api.js';
import { defaultFilter, selectIndexes, parseTerms, describe } from '../lib/select.js';
import { build, FORMATS, fmtTime, safeExportUrl } from '../lib/format.js';
import { redactChat, redactText } from '../lib/redact.js';
import { loadPrefs, savePrefs, onPrefsChanged, loadLimits, exportName, handoffFor, getStash, addStash, removeStash } from '../lib/store.js';
import { saveText, collectMedia, foreignOrigins, requestMediaAccess, gatherMedia, saveZip, saveLoose, mediaAsDataUrls } from './download.js';
import { LINKS, LIMITS } from '../lib/config.js';
import * as view from './view.js';

const { VERSION, PRINT_PATH } = globalThis.PMC_PROTOCOL;
const params = new URLSearchParams(location.search);
const standalone = window.parent === window;
const COVERAGE_NOTE = {
  confirmed_complete: ' (confirmed complete)',
  complete: ' (confirmed complete)',
  top_reached_unconfirmed: ' (beginning reached; completeness unconfirmed)',
  partial: ' (partial capture)',
  visible: ' (visible content only)'
};
const SPEED_LABEL = { fast: 'Fast loading', normal: 'Normal loading', thorough: 'Thorough loading' };

const state = {
  tabId: params.get('tab') ? Number(params.get('tab')) : null,
  url: '',
  chat: null,
  redactedChat: null,
  redaction: { applied: true, counts: {}, totalCount: 0 },
  chatStale: false,
  lastLoadDiag: null,
  scanSeq: 0,
  prefs: null,
  strategy: 'auto',
  filter: defaultFilter(),
  selected: [],
  loading: false,
  listKey: '',
  printJobs: new Map()
};

const siteIdOf = url => (/claude\.ai/.test(url) ? 'claude' : /gemini\.google/.test(url) ? 'gemini' : /chatgpt|openai/.test(url) ? 'chatgpt' : 'other');
const hasTab = () => state.tabId != null;

function effectiveBundle() {
  const enabled = state.prefs ? state.prefs.redact !== false : true;
  return redactChat(state.chat, enabled);
}

function isBlocked() {
  return !state.chat || state.chatStale || state.chat.identityStatus !== 'verified';
}

const outputOptions = (chat, redaction, extra = {}) => {
  const { selected = state.selected, filter = state.filter, prefs = state.prefs, ...rest } = extra;
  return {
    format: prefs.format,
    content: filter.content,
    withTime: prefs.withTime,
    handoff: prefs.handoff,
    handoffText: handoffFor(prefs, chat),
    redaction,
    version: VERSION,
    scope: describe(filter, selected, chat.messages.length) + COVERAGE_NOTE[chat.coverage || 'visible'],
    ...rest
  };
};

const exportText = (extra) => {
  const { chat, redaction } = effectiveBundle();
  return build(chat, state.selected, outputOptions(chat, redaction, extra));
};

const baseName = (chat) => exportName(state.prefs.fileName, { title: chat.title, site: chat.site });

function toParent(action) {
  if (standalone) { if (action === 'close') window.close(); return; }
  window.parent.postMessage({ pmc: true, action }, '*');
}

async function verifyLiveIdentityBeforeAction() {
  if (isBlocked()) {
    view.renderIdentityBanner(true, state.chat?.identityReason || 'Conversation changed or stale. Click Rescan active chat.');
    view.snack('Blocked: capture is stale or does not match the active conversation. Rescan first.');
    return false;
  }
  if (hasTab() && chrome.tabs?.get) {
    try {
      const tab = await chrome.tabs.get(state.tabId);
      const tabPath = tab?.url ? new URL(tab.url).origin + new URL(tab.url).pathname : '';
      if (tabPath && state.chat?.url && tabPath !== state.chat.url) {
        state.chatStale = true;
        view.renderIdentityBanner(true, 'Active tab switched to another conversation. Rescanning before copy or export.');
        void scan({ live: true });
        return false;
      }
    } catch { /* ignore if tabs API unavailable in test harness */ }
  }
  return true;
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

async function scan({ quiet = false, live = false, retryCount = 0 } = {}) {
  if (!hasTab()) return;
  const seq = ++state.scanSeq;
  if (!quiet && !live) view.progress(true);
  let res = null, error = '';
  const maxAttempts = live ? 1 : 4;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try { res = await send(state.tabId, { type: MSG.SCAN, strategy: state.strategy, opts: { thinking: state.prefs.thinking } }); error = ''; }
    catch (e) { res = null; error = e.message; }
    if (seq !== state.scanSeq) return; // Superseded by newer sidebar switch
    if (res?.messages?.length) break;
    if (attempt < maxAttempts - 1) await new Promise(r => setTimeout(r, 700));
  }
  if (seq !== state.scanSeq) return;
  view.progress(false);

  if (!res?.ok) {
    state.chat = null;
    state.chatStale = false;
    view.renderIdentityBanner(false);
    view.showEmpty('Can’t read this page', /Cannot access|permission/i.test(error)
      ? 'Chrome needs a fresh click: close this panel and click the PortMyChat icon again.'
      : 'Reload the tab, then click the PortMyChat icon again.');
    return;
  }

  const prev = state.chat;
  state.chat = res;
  state.url = res.url || state.url;

  if (res.identityStatus && res.identityStatus !== 'verified') {
    state.chatStale = true;
    clearRenderedChat();
    view.renderSite(res.site);
    view.showChat();
    view.renderIdentityBanner(true, res.identityReason);
    view.renderWarnings([]);
    view.renderStats({ count: 0, total: res.messages.length, tokens: 0, media: 0 }, LIMITS.largeTokenWarning, true);
    if (live && res.identityStatus === 'stale' && retryCount < 3) {
      setTimeout(() => { if (seq === state.scanSeq) void scan({ quiet: true, live: true, retryCount: retryCount + 1 }); }, 350);
    }
    return;
  }

  state.chatStale = false;
  view.renderIdentityBanner(false);
  const sameChat = live && prev && prev.url === res.url && prev.messages[0]?.key === res.messages[0]?.key;
  view.renderSite(res.site);
  view.renderDetection(res, state.strategy);
  view.renderWarnings(res.warnings || []);

  if (!res.messages.length) {
    view.showDetectOnly('No chat found here', 'Open a conversation and wait for it to load, then press ⟳. On other AI sites, turn on advanced options (the “Advanced options” checkbox) and use “Teach it”. Your stash still works on any page.');
    return;
  }

  view.showChat();
  if (!sameChat) {
    if (state.filter.scope === 'picked') state.filter.scope = 'all';
    state.filter.picked = new Set();
    state.listKey = '';
  }
  view.setOn('#scope', state.filter.scope);
  view.showPanel(state.filter.scope);
  refresh();
}

function clearRenderedChat() {
  state.redactedChat = null;
  state.selected = [];
  state.listKey = '';
  const list = $('#list'); if (list) list.innerHTML = '';
  const preview = $('#preview'); if (preview) preview.value = '';
}

function refresh() {
  if (!state.chat?.messages.length || isBlocked()) {
    if (isBlocked()) clearRenderedChat();
    return;
  }
  const { chat: redacted, redaction } = effectiveBundle();
  state.redactedChat = redacted;
  state.redaction = redaction;
  view.renderRedaction(redaction, state.filter.content);

  state.selected = selectIndexes(redacted.messages, state.filter);
  const highlight = state.filter.scope === 'keywords' ? parseTerms(state.filter.keywords).include : [];
  const tail = redacted.messages[redacted.messages.length - 1];
  const key = `${redacted.url}|${redacted.messages.length}|${tail.text.length}|${tail.media.length}|${redacted.cacheAt || ''}|${highlight.join(',')}|${redaction.applied}`;
  if (key !== state.listKey) { view.renderList(redacted.messages, highlight); state.listKey = key; }
  view.updateList(new Set(state.selected));

  const out = exportText();
  if ($('#previewBox').open) {
    $('#preview').value = out.length > LIMITS.previewChars ? out.slice(0, LIMITS.previewChars) + '\n\n… (preview shortened; Copy and Download include everything)' : out;
  }
  const media = state.selected.reduce((a, i) => a + redacted.messages[i].media.length, 0);
  view.renderStats({ count: state.selected.length, total: redacted.messages.length, tokens: tokens(out), media, coverage: redacted.coverage || 'visible' }, LIMITS.largeTokenWarning, isBlocked());
  view.setFormatLabels(state.prefs.format);
}
const refreshSoon = debounce(refresh, 120);

function persist() { savePrefs(state.prefs); }

function applyPrefs() {
  const p = state.prefs;
  document.documentElement.dataset.theme = p.theme || 'system';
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
  $('#optRedact').checked = p.redact !== false;
  $('#pair').checked = p.pair;
  $('#speedNote').textContent = SPEED_LABEL[p.loadSpeed] || '';
  $('#speedNote').title = 'Change in Settings → Loading';
}

// ───────── actions ─────────
async function copyExport() {
  if (!(await verifyLiveIdentityBeforeAction())) return;
  try {
    const text = exportText(state.prefs.format === 'pdf' ? { format: 'md' } : {});
    await navigator.clipboard.writeText(text);
    view.snack('Copied to clipboard.');
  } catch { view.snack('Copy was blocked. Click inside the panel and try again.'); }
}

async function stash() {
  if (!(await verifyLiveIdentityBeforeAction())) return false;
  const { chat, redaction } = effectiveBundle();
  const text = build(chat, state.selected, outputOptions(chat, redaction));
  await addStash({
    site: chat.site,
    title: chat.title,
    scope: describe(state.filter, state.selected, chat.messages.length),
    tokens: tokens(text),
    text
  });
  renderStash();
  return true;
}

function wantsMedia() {
  return state.filter.content === 'textmedia' || state.filter.content === 'media' || state.prefs.format === 'pdf';
}

async function downloadExport() {
  if (isBlocked()) { await verifyLiveIdentityBeforeAction(); return; }
  const preAll = wantsMedia() ? collectMedia(state.chat.messages, state.selected) : [];
  const preItems = state.prefs.format === 'pdf' ? preAll.filter(x => x.type === 'image') : preAll;
  if (preItems.length) await requestMediaAccess(foreignOrigins(preItems, state.chat.url));
  if (!(await verifyLiveIdentityBeforeAction())) return;
  const { chat: c, redaction } = effectiveBundle();
  const selected = [...state.selected];
  const filter = { ...state.filter };
  const prefs = { ...state.prefs };
  const opts = outputOptions(c, redaction, { selected, filter, prefs });
  const postAll = wantsMedia() ? collectMedia(state.chat.messages, selected) : [];
  const rawItems = prefs.format === 'pdf' ? postAll.filter(x => x.type === 'image') : postAll;
  const items = rawItems.map(x => (redaction.applied ? { ...x, name: redactText(x.name || '', { stripUrls: true }).text } : x));

  if (prefs.format === 'pdf') return printPdf(items, c, selected, redaction, opts, prefs);

  const { ext, mime } = FORMATS[prefs.format];
  const base = exportName(prefs.fileName, { title: c.title, site: c.site });
  if (!items.length) {
    await saveText(build(c, selected, opts), `PortMyChat/${base}.${ext}`, mime);
    view.snack(`Saved to Downloads/PortMyChat/${base}.${ext}`);
    return;
  }
  const gathered = await gatherMedia(state.tabId, items, (k, n) => view.progress(true, Math.round((100 * k) / Math.max(1, n))));
  view.progress(false);
  const chatFile = { name: `chat.${ext}`, text: build(c, selected, { ...opts, mediaMap: gathered.map }), mime };
  const info = {
    source: c.site, title: c.title, exported: new Date().toISOString(), version: VERSION,
    scope: opts.scope, coverage: c.coverage, format: prefs.format,
    messages: selected.length, redactionApplied: redaction.applied, sourceUrlIncluded: false
  };
  if (prefs.zipMedia) await saveZip(base, chatFile, gathered, info);
  else await saveLoose(base, chatFile, gathered);
  const where = prefs.zipMedia ? `Downloads/PortMyChat/${base}.zip` : `Downloads/PortMyChat/${base}/`;
  view.snack(`Saved the chat and ${gathered.files.length} file${gathered.files.length === 1 ? '' : 's'} to ${where}` +
    (gathered.failed.length ? ` (${gathered.failed.length} couldn’t be fetched; listed in info.json)` : ''), 5000);
}

async function printPdf(items, c, selected = [...state.selected], redaction = effectiveBundle().redaction, opts = outputOptions(c, redaction, { selected }), prefs = { ...state.prefs }) {
  view.progress(true);
  const gathered = items.length ? await gatherMedia(state.tabId, items.filter(x => x.type === 'image')) : { files: [] };
  const rawImages = await mediaAsDataUrls(gathered);
  view.progress(false);
  const who = r => (r === 'user' ? 'You' : c.site);
  const images = { ...rawImages };
  if (redaction.applied) {
    for (const [k, v] of Object.entries(rawImages)) {
      const safe = safeExportUrl(k, true);
      if (safe && !images[safe]) images[safe] = v;
    }
  }
  const job = {
    title: c.title, site: c.site, url: '', exported: new Date().toLocaleString(),
    scope: opts.scope, coverage: c.coverage || 'visible', images,
    messages: selected.map(i => {
      const m = c.messages[i];
      return {
        n: i + 1, role: m.role, who: who(m.role),
        when: prefs.withTime && m.time ? fmtTime(m.time, m.timeApprox) : '',
        text: m.text, media: m.media
      };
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
    const r = await send(state.tabId, {
      type: MSG.LOAD, strategy: state.strategy, opts: { thinking: state.prefs.thinking },
      expand: state.prefs.expandShowMore, limits: loadLimits(state.prefs)
    });
    const how = r?.switched ? 'Stopped: switched conversation' : r?.stoppedAtCheckpoint ? 'Stopped at checkpoint (partial)' : r?.aborted ? 'Stopped (partial)' : r?.coverage === 'confirmed_complete' ? 'Confirmed complete' : r?.coverage === 'top_reached_unconfirmed' ? 'Beginning reached (completeness unconfirmed)' : 'Partial capture';
    state.lastLoadDiag = r ? { ok: Boolean(r.ok), count: r.count || 0, observedParts: r.observedParts || 0, coverage: r.coverage || 'none', stopReason: r.stopReason || (r.switched ? 'switched' : 'error'), topReached: Boolean(r.topReached), reachedBottom: Boolean(r.reachedBottom), hasIndexGap: Boolean(r.hasIndexGap), hasStartGap: Boolean(r.hasStartGap), virtualized: Boolean(r.virtualized), seconds: r.seconds || 0 } : null;
    view.snack(r?.switched ? 'Load stopped: switched conversation.' : r?.ok ? `${how}: ${r.count} messages in ${r.seconds}s` : (r?.error || 'Couldn’t scroll the chat'), 4500);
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
  if (!r) return;
  if (r.unmounted && target.index != null) {
    view.snack(`Message #${target.index + 1} is no longer mounted in the page — scrolled toward that region.`);
  } else if (!r.exact && target.which) {
    view.snack(target.which === 'first' ? 'Scrolled to the top of the chat.' : 'Scrolled to the end of the chat.');
  }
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
  const act = btn.dataset.act;
  if (act === 'del') { await removeStash(id); renderStash(); }
  if (act === 'copy') { await navigator.clipboard.writeText(item.text); view.snack('Copied from stash'); }
  if (act === 'insert') {
    const r = await send(state.tabId, { type: MSG.INSERT, text: item.text }).catch(e => ({ ok: false, error: e.message }));
    view.snack(r?.ok ? 'Inserted into chat box (not sent).' : (r?.error || 'Could not insert here.'));
  }
}

const num = v => (v === '' ? null : Math.max(1, parseInt(v, 10) || 0));
function choice(groupSel, apply) {
  $(groupSel).addEventListener('click', e => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    view.setOn(groupSel, b.dataset.v);
    apply(b.dataset.v);
  });
}
function setRecent(n, updateInput = true) {
  state.filter.lastN = state.prefs.lastN = n;
  if (updateInput) $('#lastN').value = n;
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
  $('#rescanInline').addEventListener('click', () => scan());
  $('#close').addEventListener('click', () => toParent('close'));
  $('#dock')?.addEventListener('click', () => toParent('dock'));
  $('#settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
  $('#advToggle').addEventListener('change', e => { state.prefs.mode = e.target.checked ? 'advanced' : 'simple'; view.setMode(state.prefs.mode); persist(); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && !e.target.closest('input,textarea')) toParent('close'); });

  const onPageChange = debounceMax(() => { if (!state.loading) void scan({ live: true }); }, 900, 4000);
  addEventListener('message', e => {
    if (e.source !== window.parent || e.data?.pmc !== true) return;
    if (e.data.action === 'changed') {
      if (e.data.urlChanged) {
        ++state.scanSeq;
        state.chatStale = true;
        clearRenderedChat();
        state.filter.picked = new Set();
        if (state.loading) send(state.tabId, { type: MSG.STOP }).catch(() => {});
        view.renderIdentityBanner(true, state.loading ? 'Conversation URL changed — active load cancelled; rescanning before copy or export.' : 'Conversation URL changed — rescanning before copy or export.');
        if (!state.loading) void scan({ live: true });
      } else {
        onPageChange();
      }
    }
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
  $('#copyDiag')?.addEventListener('click', async () => {
    const diag = hasTab() ? await send(state.tabId, { type: MSG.DIAGNOSE }).catch(e => ({ ok: false, error: e.message })) : { ok: false, error: 'No active chat tab' };
    const panelDiag = { capturedCount: state.chat?.messages?.length ?? 0, selectedCount: state.selected?.length ?? 0, coverage: state.chat?.coverage || 'none', fromCache: Boolean(state.chat?.fromCache), warningCodes: (state.chat?.warnings || []).map(w => w.code), lastLoad: state.lastLoadDiag };
    const fullDiag = { ...diag, ...panelDiag };
    try {
      await navigator.clipboard.writeText(JSON.stringify(fullDiag, null, 2));
      view.snack('Copied DOM structure diagnostics (zero chat text).');
    } catch { view.snack('Clipboard blocked. Click inside the panel and try again.'); }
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
  $('#optRedact').addEventListener('change', e => { state.prefs.redact = e.target.checked; persist(); refresh(); });
  $('#previewBox').addEventListener('toggle', () => { if ($('#previewBox').open) refresh(); });

  $('#list').addEventListener('click', e => {
    const n = e.target.closest('.num');
    if (!n) return;
    e.preventDefault();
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
  $('#stashBtn').addEventListener('click', async () => { if (await stash()) view.snack('Saved to stash. Open another chat and press Insert.'); });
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
    if (m?.type === MSG.PRINT_READY && state.printJobs.has(m.job)) {
      reply(state.printJobs.get(m.job));
      state.printJobs.delete(m.job);
    }
  });

  onPrefsChanged(p => {
    const speedChanged = p.loadSpeed !== state.prefs.loadSpeed;
    const thinkingChanged = Boolean(p.thinking) !== Boolean(state.prefs.thinking);
    state.prefs = p;
    applyPrefs();
    if (thinkingChanged && state.chat) scan();
    else if (state.chat?.messages.length) refresh();
    if (speedChanged) view.snack(`Load speed: ${SPEED_LABEL[p.loadSpeed]}`);
  });
}

(async function init() {
  state.prefs = await loadPrefs();
  applyPrefs();
  bind();
  await start();
})();
