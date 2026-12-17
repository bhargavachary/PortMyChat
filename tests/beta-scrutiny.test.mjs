import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHtml } from './helpers.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { build, buildPmcV1Bundle, validatePmcV1Bundle } from '../src/lib/format.js';
import { sanitizePrefs, PREFS_VERSION, LOAD_SPEEDS } from '../src/lib/store.js';

test('Pass 1: visibility:visible child inside visibility:hidden ancestor is kept while true hidden copies and chrome are dropped', async () => {
  const page = loadHtml(`<!doctype html><html><head><title>Vis Check | ChatGPT</title><style>.hid{visibility:hidden}.vis{visibility:visible}.off{display:none}</style></head><body>
    <nav><div data-chatgpt-search-unit-key="nav-chip-1">Sidebar chip</div></nav>
    <div class="hid"><div data-user-message-bubble="true">Hidden Measurement Copy</div></div>
    <div class="off"><div data-user-message-bubble="true">Display None Copy</div></div>
    <main class="hid">
      <div class="vis" style="opacity:0.99" data-chatgpt-search-unit-key="uuid-u1"><div data-user-message-bubble="true">Visible User Override</div></div>
      <div class="vis" data-chatgpt-search-unit-key="uuid-a1"><div data-response-body="true">Visible Assistant Override</div></div>
    </main>
  </body></html>`, 'https://chatgpt.com/c/vis-test');
  const r = await page.send({ type: 'pmc:scan', strategy: 'auto' });
  assert.equal(r.messages.length, 2);
  assert.deepEqual(r.messages.map(m => [m.role, m.text]), [['user', 'Visible User Override'], ['assistant', 'Visible Assistant Override']]);
});

test('Pass 1: ChatGPT 6-turn mixed 2026 DOM with opaque UUID keys and hidden copy captures all 6 turns in order', async () => {
  const turns = [1, 2, 3].map(i => `
    <div data-chatgpt-search-unit-key="99af-${i}-u"><div data-user-message-bubble="true">Prompt ${i}</div></div>
    <div data-chatgpt-search-unit-key="77bc-${i}-a"><div data-response-body="true"><div class="markdown"><p>Reply ${i}</p></div></div></div>`).join('');
  const page = loadHtml(`<!doctype html><html><head><title>Six Turns | ChatGPT</title><style>.invisible{visibility:hidden}</style></head><body>
    <nav><div data-chatgpt-search-unit-key="sidebar-x1">Widget 1</div><div data-chatgpt-search-unit-key="sidebar-x2">Widget 2</div></nav>
    <div class="invisible">${turns}</div>
    <main>${turns}</main>
  </body></html>`, 'https://chatgpt.com/c/six-turns-1');
  const r = await page.send({ type: 'pmc:scan', strategy: 'auto' });
  assert.equal(r.used, 'native');
  assert.equal(r.identityStatus, 'verified');
  assert.equal(r.messages.length, 6);
  assert.deepEqual(r.messages.map(m => m.text), ['Prompt 1', 'Reply 1', 'Prompt 2', 'Reply 2', 'Prompt 3', 'Reply 3']);
});

test('Pass 1: Distinct keyed same-speaker turns are not merged, while unkeyed split parts still merge', async () => {
  const page = loadHtml(`<!doctype html><html><head><title>No Merge | ChatGPT</title></head><body><main>
    <div data-transcript-key="user-turn-1"><h4 data-conversation-role="user">You said:</h4><div>First prompt</div></div>
    <div data-transcript-key="user-turn-2"><h4 data-conversation-role="user">You said:</h4><div>Follow-up prompt</div></div>
    <div data-transcript-key="assistant-turn-3"><h4 data-conversation-role="assistant">ChatGPT said:</h4><div>Combined reply</div></div>
  </main></body></html>`, 'https://chatgpt.com/c/no-merge-1');
  const r = await page.send({ type: 'pmc:scan', strategy: 'native' });
  assert.equal(r.messages.length, 3);
  assert.deepEqual(r.messages.map(m => m.text), ['First prompt', 'Follow-up prompt', 'Combined reply']);
});

test('Pass 1: Mid-load conversation switch aborts without polluting cache', async () => {
  const page = loadHtml(`<!doctype html><html><head><title>Long Switch | ChatGPT</title></head><body><main>
    <div data-testid="conversation-turn-1"><div data-message-author-role="user">Turn 1</div></div>
    <div data-testid="conversation-turn-2"><div data-message-author-role="assistant">Turn 2</div></div>
  </main></body></html>`, 'https://chatgpt.com/c/switch-mid-1');
  const sc = page.window.document.scrollingElement || page.window.document.documentElement;
  let top = 200;
  Object.defineProperty(sc, 'scrollHeight', { value: 3000, configurable: true });
  Object.defineProperty(sc, 'clientHeight', { value: 800, configurable: true });
  Object.defineProperty(sc, 'scrollTop', { get: () => top, set: v => { top = v; }, configurable: true });
  setTimeout(() => { page.window.history.pushState({}, '', '/c/switch-mid-2'); }, 30);
  const res = await page.P.loader.fullLoad({ limits: { ...LOAD_SPEEDS.fast, topRounds: 2, quietMs: 25, roundMaxMs: 80 } });
  assert.equal(res.ok, false);
  assert.equal(res.switched, true);
  assert.equal(page.P.cache, null);
});

test('Pass 1: 60-turn virtualized fixture across speeds, honest coverage states, and stop-early partial', async () => {
  const makeTurn = (i) => `<div data-testid="conversation-turn-${i}"><div data-message-author-role="${i % 2 ? 'user' : 'assistant'}">Turn ${i} content</div></div>`;
  const page = loadHtml(`<!doctype html><html><head><title>60 Turn Virtualized | ChatGPT</title></head><body><main id="m"></main></body></html>`, 'https://chatgpt.com/c/virt-60');
  const doc = page.window.document;
  const main = doc.getElementById('m');
  const sc = doc.scrollingElement || doc.documentElement;
  let top = 3000;
  const renderSlice = () => {
    const start = Math.max(1, Math.floor(top / 100) + 1);
    const end = Math.min(60, start + 14);
    let html = '';
    for (let i = start; i <= end; i++) html += makeTurn(i);
    main.innerHTML = html;
  };
  Object.defineProperty(sc, 'scrollHeight', { value: 6000, configurable: true });
  Object.defineProperty(sc, 'clientHeight', { value: 1500, configurable: true });
  Object.defineProperty(sc, 'scrollTop', { get: () => top, set: v => { top = Math.max(0, Math.min(4500, v)); renderSlice(); }, configurable: true });
  renderSlice();

  for (const speed of ['fast', 'normal', 'thorough']) {
    top = 3000; renderSlice();
    const res = await page.P.loader.fullLoad({ limits: { ...LOAD_SPEEDS[speed], quietMs: 5, roundMaxMs: 25, stepQuietMs: 5, stepMaxMs: 25, topRounds: 1, stepFraction: 0.4 } });
    assert.equal(res.ok, true);
    assert.equal(res.count, 60, speed + ' must capture all 60 deduplicated turns');
    assert.equal(res.coverage, 'confirmed_complete');
  }

  // Virtualized WITHOUT turn indices -> top_reached_unconfirmed
  const pageUnindexed = loadHtml(`<!doctype html><html><head><title>Unindexed Virt</title></head><body><main id="mu"></main></body></html>`, 'https://claude.ai/chat/virt-u');
  const mu = pageUnindexed.window.document.getElementById('mu');
  const scu = pageUnindexed.window.document.scrollingElement || pageUnindexed.window.document.documentElement;
  let topU = 1000;
  const renderU = () => {
    const s = topU < 500 ? 1 : 6;
    mu.innerHTML = Array.from({ length: 5 }, (_, k) => s + k).map(i => `<article><h2 class="sr-only">${i % 2 ? 'You said:' : 'Claude responded:'}</h2><p>Unindexed ${i}</p></article>`).join('');
  };
  Object.defineProperty(scu, 'scrollHeight', { value: 1500, configurable: true });
  Object.defineProperty(scu, 'clientHeight', { value: 500, configurable: true });
  Object.defineProperty(scu, 'scrollTop', { get: () => topU, set: v => { topU = Math.max(0, Math.min(1000, v)); renderU(); }, configurable: true });
  renderU();
  const rU = await pageUnindexed.P.loader.fullLoad({ limits: { ...LOAD_SPEEDS.fast, quietMs: 5, roundMaxMs: 25, stepQuietMs: 5, stepMaxMs: 25, topRounds: 1, stepFraction: 0.4 } });
  assert.equal(rU.ok, true);
  assert.equal(rU.coverage, 'top_reached_unconfirmed');

  // Stop early -> partial
  top = 3000; renderSlice();
  setTimeout(() => page.P.loader.stop(), 10);
  const rStop = await page.P.loader.fullLoad({ limits: { ...LOAD_SPEEDS.normal, quietMs: 20, roundMaxMs: 60 } });
  assert.equal(rStop.coverage, 'partial');
});

test('Pass 1 & 2: 4-level coverage in pmc.v1 JSON, store v3->v4 migration, and zero-text diagnose', async () => {
  const baseChat = { siteId: 'chatgpt', site: 'ChatGPT', title: 'Cov', messages: [{ role: 'user', text: 'hi', media: [], time: null, timeText: '', timeApprox: false }], warnings: [] };
  const bConfirmed = buildPmcV1Bundle({ ...baseChat, coverage: 'confirmed_complete' }, [0], { content: 'text' });
  assert.equal(bConfirmed.capture.coverage, 'confirmed_complete');
  assert.equal(bConfirmed.capture.status, 'complete');
  assert.equal(validatePmcV1Bundle(bConfirmed).valid, true);

  for (const cov of ['top_reached_unconfirmed', 'partial', 'visible']) {
    const b = buildPmcV1Bundle({ ...baseChat, coverage: cov }, [0], { content: 'text' });
    assert.equal(b.capture.coverage, cov);
    assert.equal(b.capture.status, 'incomplete');
  }

  const mig = sanitizePrefs({ v: 3, format: 'md', theme: 'dark' });
  assert.equal(mig.v, PREFS_VERSION);
  assert.equal(mig.theme, 'dark');
  assert.equal(mig.format, 'md');
  assert.equal(sanitizePrefs({ theme: 'neon' }).theme, 'system');

  const page = loadHtml(`<!doctype html><html><head><title>Diag</title></head><body><main><div data-user-message-bubble="true">SUPER_PRIVATE_BODY_999</div></main></body></html>`, 'https://chatgpt.com/c/diag-1');
  const diag = await page.send({ type: 'pmc:diagnose' });
  assert.equal(diag.ok, true);
  assert.equal(typeof diag.visibleMains, 'number');
  assert.equal(Array.isArray(diag.topAttributes), true);
  assert.equal(JSON.stringify(diag).includes('SUPER_PRIVATE_BODY_999'), false);
});

test('Pass 3 P1 security fixes: query token stripping, 50MB fetch cap, and user-gesture permission order', () => {
  const signedChat = {
    siteId: 'chatgpt', site: 'ChatGPT', title: 'Signed Media', url: 'https://chatgpt.com/c/s1', warnings: [],
    messages: [{ role: 'assistant', text: 'See chart', media: [{ type: 'image', name: 'chart.png', url: 'https://cdn.example.invalid/files/chart.png?token=secret_sig_12345&api_key=sk-proj-SYNTHETIC000000000000' }], time: null, timeText: '', timeApprox: false }]
  };
  const redOn = { applied: true, counts: {}, totalCount: 0 };
  const md = build(signedChat, [0], { format: 'md', content: 'textmedia', redaction: redOn, scope: 'all' });
  assert.equal(md.includes('secret_sig_12345'), false);
  assert.equal(md.includes('https://cdn.example.invalid/files/chart.png'), true);

  const jsonOut = buildPmcV1Bundle(signedChat, [0], { content: 'textmedia', redaction: redOn, scope: 'all' });
  assert.equal(jsonOut.messages[0].media[0].url, 'https://cdn.example.invalid/files/chart.png');
  assert.equal(jsonOut.messages[0].content.includes('secret_sig_12345'), false);

  const root = path.resolve(import.meta.dirname, '..');
  const dlJs = fs.readFileSync(path.join(root, 'src/panel/download.js'), 'utf8');
  const mainJs = fs.readFileSync(path.join(root, 'src/panel/main.js'), 'utf8');
  assert.equal(dlJs.includes('MAX_FETCH_BYTES = 50 * 1024 * 1024'), true);
  const rmaBody = dlJs.slice(dlJs.indexOf('export async function requestMediaAccess'), dlJs.indexOf('async function bytesFromDataUrl'));
  assert.equal(rmaBody.includes('permissions.contains'), false, 'Do not await contains() before request()');
  const dlFnBody = mainJs.slice(mainJs.indexOf('async function downloadExport'), mainJs.indexOf('async function printPdf'));
  assert.ok(dlFnBody.indexOf('requestMediaAccess(') > dlFnBody.indexOf('isBlocked()') && dlFnBody.indexOf('requestMediaAccess(') < dlFnBody.lastIndexOf('verifyLiveIdentityBeforeAction()'), 'requestMediaAccess must run before final async identity check');
});
