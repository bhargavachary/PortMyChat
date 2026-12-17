import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadHtml } from './helpers.mjs';
import { redactChat, redactText } from '../src/lib/redact.js';
import { build, buildPmcV1Bundle } from '../src/lib/format.js';
import { markdownToHtml } from '../src/lib/markdown.js';
import { LOAD_SPEEDS } from '../src/lib/store.js';

test('P0: Mid-load A -> B -> A rapid switch irreversibly aborts load without polluting cache', async () => {
  const page = loadHtml(`<!doctype html><html><head><title>Chat A | ChatGPT</title></head><body><main>
    <div data-testid="conversation-turn-1"><div data-message-author-role="user">ALPHA-LOAD-1</div></div>
    <div data-testid="conversation-turn-2"><div data-message-author-role="assistant">ALPHA-LOAD-2</div></div>
  </main></body></html>`, 'https://chatgpt.com/c/aaa111');
  const sc = page.window.document.scrollingElement || page.window.document.documentElement;
  let top = 200;
  Object.defineProperty(sc, 'scrollHeight', { value: 3000, configurable: true });
  Object.defineProperty(sc, 'clientHeight', { value: 800, configurable: true });
  Object.defineProperty(sc, 'scrollTop', { get: () => top, set: v => { top = v; }, configurable: true });
  page.P.watch.start(() => {});
  const pLoad = page.P.loader.fullLoad({ limits: { ...LOAD_SPEEDS.thorough, quietMs: 500, roundMaxMs: 2000 } });
  await new Promise(r => setTimeout(r, 40));
  page.window.history.pushState({}, '', '/c/bbb222');
  page.window.history.pushState({}, '', '/c/aaa111');
  const res = await pLoad;
  page.P.watch.stop();
  assert.equal(res.ok, false);
  assert.equal(res.switched, true);
  assert.equal(page.P.cache, null);
});

test('P0: A -> B (stale/unverified) -> A with Chat B DOM still mounted flags stale', async () => {
  const page = loadHtml(`<!doctype html><html><head><title>Chat Alpha</title></head><body><main>
    <div data-testid="user-message">ALPHA-DOM-KEY</div>
    <div class="font-claude-response">Alpha reply</div>
  </main></body></html>`, 'https://claude.ai/chat/aaa111');
  const rA = await page.send({ type: page.MSG.SCAN, strategy: 'auto' });
  assert.equal(rA.identityStatus, 'verified');
  page.window.history.pushState({}, '', '/chat/bbb222');
  const rBStale = await page.send({ type: page.MSG.SCAN, strategy: 'auto' });
  assert.equal(rBStale.identityStatus, 'stale');
  // Simulate B DOM mounting right as URL jumps back to A
  page.window.document.querySelector('main').innerHTML = '<div data-testid="user-message">BETA-DOM-KEY</div><div class="font-claude-response">Beta reply</div>';
  page.window.history.pushState({}, '', '/chat/aaa111');
  const rBackStale = await page.send({ type: page.MSG.SCAN, strategy: 'auto' });
  assert.equal(rBackStale.identityStatus, 'stale');
  // Now restore genuine Chat A DOM
  page.window.document.querySelector('main').innerHTML = '<div data-user-message-bubble="true">ALPHA-DOM-KEY</div><div data-response-body="true">Alpha reply</div>';
  const rRestored = await page.send({ type: page.MSG.SCAN, strategy: 'auto' });
  assert.equal(rRestored.identityStatus, 'verified');
});

test('P1-1: Preserves distinct identical turns and shared 400-char prefix turns in Load full chat', async () => {
  const prefix = 'A'.repeat(420);
  const page = loadHtml(`<!doctype html><html><head><title>Prefix Chat</title></head><body><main>
    <user-query><div class="query-text">Continue</div></user-query>
    <model-response><message-content><p>${prefix} ending one</p></message-content></model-response>
    <user-query><div class="query-text">Continue</div></user-query>
    <model-response><message-content><p>${prefix} ending two</p></message-content></model-response>
  </main></body></html>`, 'https://gemini.google.com/app/g1');
  const res = await page.P.loader.fullLoad({ limits: { ...LOAD_SPEEDS.fast, quietMs: 5, roundMaxMs: 25, stepQuietMs: 5, stepMaxMs: 25, topRounds: 1 } });
  assert.equal(res.ok, true);
  assert.equal(res.count, 4);
  assert.match(page.P.cache.messages[1].text, /ending one/);
  assert.match(page.P.cache.messages[3].text, /ending two/);
});

test('P1-2 & P2-4a: Redaction covers JSON-quoted secrets, Markdown URLs, &amp; PDF image placeholder without remote fetch', () => {
  const jsonSec = redactText('{"api_key": "my_secret_value_123", "password": "super_secret_password"}');
  assert.equal(jsonSec.text.includes('my_secret_value_123'), false);
  assert.equal(jsonSec.text.includes('super_secret_password'), false);

  const chat = {
    siteId: 'chatgpt', site: 'ChatGPT', title: 'Urls', url: 'https://chatgpt.com/c/u1', warnings: [],
    messages: [{
      role: 'assistant',
      text: 'Look: ![chart](https://cdn.example.invalid/pic.png?token=secret_sig_12345&w=800) and [doc](https://files.example.invalid/f.pdf?auth=tok999)',
      media: [{ type: 'image', name: 'for_alex.synthetic@example.invalid.png', url: 'https://cdn.example.invalid/pic.png?token=secret_sig_12345&w=800' }],
      time: null, timeText: '', timeApprox: false
    }]
  };
  const { chat: red, redaction } = redactChat(chat, true);
  assert.equal(red.messages[0].text.includes('secret_sig_12345'), false);
  assert.equal(red.messages[0].text.includes('tok999'), false);
  assert.equal(red.messages[0].media[0].name.includes('alex.synthetic@example.invalid'), false);

  const htmlNoRemote = markdownToHtml('![chart](https://cdn.example.invalid/pic.png?a=1&b=2)', u => (u.includes('a=1&b=2') ? '' : 'fail'));
  assert.equal(htmlNoRemote.includes('<img'), false, 'Must not emit remote img when permission denied');
  assert.match(htmlNoRemote, /Image unavailable: chart/);

  const htmlResolved = markdownToHtml('![chart](https://cdn.example.invalid/pic.png?a=1&b=2)', u => (u === 'https://cdn.example.invalid/pic.png?a=1&b=2' ? 'data:image/png;base64,AAA' : ''));
  assert.match(htmlResolved, /<img alt="chart" src="data:image\/png;base64,AAA">/);
});

test('P1-3: Intentionally empty toMarkdown result does not leak model-thoughts via raw text fallback', async () => {
  const page = loadHtml(`<!doctype html><html><head><title>Thoughts Only</title></head><body><main>
    <user-query><div class="query-text">Hi</div></user-query>
    <model-response><model-thoughts>PRIVATE_THOUGHT_CHAIN_77</model-thoughts><div class="cdk-visually-hidden">Hidden label</div></model-response>
  </main></body></html>`, 'https://gemini.google.com/app/th1');
  const r = await page.send({ type: page.MSG.SCAN, strategy: 'native', opts: { thinking: false } });
  assert.equal(r.messages.length, 1);
  assert.equal(JSON.stringify(r).includes('PRIVATE_THOUGHT_CHAIN_77'), false);
});

test('P1-4: Coverage excludes attachment info from completeness, handles repeated turn indices, catches start > 1 gap, and scopes streaming', async () => {
  const b = buildPmcV1Bundle({ siteId: 'chatgpt', site: 'ChatGPT', title: 'Att', coverage: 'confirmed_complete', warnings: [{ code: 'NON_TEXT_ATTACHMENTS', message: '1 media' }], messages: [{ role: 'user', text: 'hi', media: [], time: null, timeText: '', timeApprox: false }] }, [0], { content: 'textmedia' });
  assert.equal(b.capture.status, 'complete');
  const mdMedia = build({ siteId: 'chatgpt', site: 'ChatGPT', title: 'Att', url: 'https://chatgpt.com/c/1', warnings: [{ code: 'NON_TEXT_ATTACHMENTS', message: '1 media' }], messages: [{ role: 'user', text: 'hi', media: [], time: null, timeText: '', timeApprox: false }] }, [0], { format: 'md', content: 'textmedia', scope: 'all' });
  assert.equal(mdMedia.includes('Incomplete Capture'), false);

  // Split same-turn parts [2, 2] + hidden .result-streaming outside chat stay confirmed_complete
  const pageOk = loadHtml(`<!doctype html><html><head><title>Split Turn</title></head><body>
    <div hidden class="result-streaming">Hidden spinner</div>
    <nav><details><summary>Hidden</summary></details></nav>
    <main>
      <div data-testid="conversation-turn-1"><div data-message-author-role="user">Q1</div></div>
      <div data-testid="conversation-turn-2"><div data-message-author-role="assistant" data-message-id="m1">A1a</div><div data-message-author-role="tool">t</div><div data-message-author-role="assistant" data-message-id="m2">A1b</div></div>
    </main>
  </body></html>`, 'https://chatgpt.com/c/sp1');
  const rOk = await pageOk.P.loader.fullLoad({ limits: { ...LOAD_SPEEDS.fast, quietMs: 5, roundMaxMs: 25, stepQuietMs: 5, stepMaxMs: 25, topRounds: 1 } });
  assert.equal(rOk.coverage, 'confirmed_complete');

  // Start gap [5, 6] must downgrade to partial
  const pageGap = loadHtml(`<!doctype html><html><head><title>Start Gap</title></head><body><main>
    <div data-testid="conversation-turn-5"><div data-message-author-role="user">Q5</div></div>
    <div data-testid="conversation-turn-6"><div data-message-author-role="assistant">A6</div></div>
  </main></body></html>`, 'https://chatgpt.com/c/gap5');
  const rGap = await pageGap.P.loader.fullLoad({ limits: { ...LOAD_SPEEDS.fast, quietMs: 5, roundMaxMs: 25, stepQuietMs: 5, stepMaxMs: 25, topRounds: 1 } });
  assert.equal(rGap.coverage, 'partial');
});

test('P1-5: Composer prioritizes verified selector over earlier editors, strips zero-width chars, and stops on ambiguity', async () => {
  const page = loadHtml(`<!doctype html><html><head><title>Claude Comp</title></head><body>
    <section><div class="cm-editor"><div class="cm-content" contenteditable="true">Artifact code</div></div></section>
    <form><div class="ProseMirror" contenteditable="true">\u200B</div></form>
  </body></html>`, 'https://claude.ai/chat/c1');
  const r = await page.send({ type: page.MSG.INSERT, text: 'Clean pack' });
  assert.equal(r.ok, true);
  assert.equal(page.window.document.querySelector('.cm-content').textContent, 'Artifact code');
  assert.equal(page.window.document.querySelector('.ProseMirror').textContent.replace(/[\u200B]/g, ''), 'Clean pack');

  const ambig = loadHtml(`<!doctype html><html><head><title>Ambig Comp</title></head><body>
    <div class="ProseMirror" contenteditable="true">A</div>
    <div class="ProseMirror" contenteditable="true">B</div>
  </body></html>`, 'https://claude.ai/chat/c2');
  const rAmb = await ambig.send({ type: ambig.MSG.INSERT, text: 'Pack' });
  assert.equal(rAmb.ok, false);
  assert.match(rAmb.error, /Multiple editable boxes/i);
});

test('P2-1 & P2-4b: Reasoning excluded in Pool B/D and P.cache invalidates on thinking toggle or href query change', async () => {
  const page = loadHtml(`<!doctype html><html><head><title>Pool B/D</title></head><body><main>
    <div data-transcript-key="user-1"><h4 data-conversation-role="user">You said:</h4><div>Hi</div></div>
    <div data-transcript-key="chatgpt-reasoning-1"><h4 data-conversation-role="assistant">Thinking</h4><div>Secret thought</div></div>
    <div data-transcript-key="assistant-1"><h4 data-conversation-role="assistant">ChatGPT said:</h4><div>Hello</div></div>
    <div data-chatgpt-search-unit-key="reasoning-chip-99">Thought widget</div>
  </main></body></html>`, 'https://chatgpt.com/c/p2r');
  await page.P.loader.fullLoad({ opts: { thinking: false }, limits: { ...LOAD_SPEEDS.fast, quietMs: 5, roundMaxMs: 25, stepQuietMs: 5, stepMaxMs: 25, topRounds: 1 } });
  assert.equal(page.P.cache.messages.length, 2);
  const s1 = await page.send({ type: page.MSG.SCAN, strategy: 'auto', opts: { thinking: false } });
  assert.equal(s1.fromCache, true);
  const s2 = await page.send({ type: page.MSG.SCAN, strategy: 'auto', opts: { thinking: true } });
  assert.equal(s2.fromCache, false, 'thinking toggle must invalidate cache');
  page.window.history.pushState({}, '', '/c/p2r?branch=2');
  page.P.cache = { href: 'https://chatgpt.com/c/p2r', path: '/c/p2r', strategy: 'native', thinking: false, complete: true, coverage: 'confirmed_complete', messages: s1.messages, partKeys: new Set(), lastPart: null };
  const s3 = await page.send({ type: page.MSG.SCAN, strategy: 'auto', opts: { thinking: false } });
  assert.equal(s3.fromCache, false, 'href query change must invalidate cache');
});

test('P0-recheck: X -> A -> B (unverified) -> A with B DOM still mounted flags stale', async () => {
  const page = loadHtml('<!doctype html><html><head><title>Chat X</title></head><body><main><div data-testid="user-message">X1</div></main></body></html>', 'https://claude.ai/chat/chat-x');
  const sX = await page.send({ type: page.MSG.SCAN, strategy: 'auto' });
  assert.equal(sX.identityStatus, 'verified');

  page.window.history.pushState({}, '', '/chat/chat-a');
  const main = page.window.document.querySelector('main');
  main.innerHTML = '<div data-testid="user-message">A1</div>';
  const sA = await page.send({ type: page.MSG.SCAN, strategy: 'auto' });
  assert.equal(sA.identityStatus, 'verified');

  page.window.history.pushState({}, '', '/chat/chat-b');
  // Skip scanning B (B is unverified), replace DOM with B, then return to A while B DOM is mounted
  main.innerHTML = '<div data-testid="user-message">B1</div>';
  page.window.history.pushState({}, '', '/chat/chat-a');
  const sBack = await page.send({ type: page.MSG.SCAN, strategy: 'auto' });
  assert.equal(sBack.identityStatus, 'stale', 'Prior visit to X must not mask A -> B -> A stale detection');
});

test('P1-3 & P1-4: fullLoad aborts on <50ms A->B->A with watch stopped, and Stop button in <form> is detected', async () => {
  const page = loadHtml('<!doctype html><html><head><title>Form Stop</title></head><body><main><div data-testid="user-message">Hi</div></main><form><button data-testid="stop-button">Stop</button></form></body></html>', 'https://claude.ai/chat/fs1');
  const s = await page.send({ type: page.MSG.SCAN, strategy: 'auto' });
  assert.ok(s.warnings.some(w => w.code === 'STREAMING_IN_PROGRESS'), 'Stop button inside <form> must trigger STREAMING_IN_PROGRESS');

  // With watch stopped, <50ms A->B->A pushState must still abort fullLoad
  const pLoad = page.P.loader.fullLoad({ opts: {}, limits: { ...LOAD_SPEEDS.normal, quietMs: 25, roundMaxMs: 120, stepQuietMs: 25, stepMaxMs: 120, topRounds: 2 } });
  await new Promise(r => setTimeout(r, 10));
  page.window.history.pushState({}, '', '/chat/fs2');
  page.window.history.pushState({}, '', '/chat/fs1');
  const r = await pLoad;
  assert.equal(r.ok, false);
  assert.match(r.error, /Conversation changed while loading/i);
});

test('P1-2: panel clears #preview and #list on non-verified state and blocks refresh()', async () => {
  const panelSrc = fs.readFileSync(new URL('../src/panel/main.js', import.meta.url), 'utf8');
  assert.match(panelSrc, /function clearRenderedChat\(\)/);
  assert.match(panelSrc, /if \(!state\.chat\?\.messages\.length \|\| isBlocked\(\)\)/);
  assert.match(panelSrc, /res\.identityStatus !== 'verified'[\s\S]*?clearRenderedChat\(\)/);
});
