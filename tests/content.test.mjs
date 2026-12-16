import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPage, MAIN_SRC } from './helpers.mjs';

const NOW = new Date();
const scan = async (page, extra = {}) => page.send({ type: page.MSG.SCAN, strategy: 'auto', ...extra });

test('ChatGPT 2026 layout: messages, roles, markdown, timestamps, media', async () => {
  const page = loadPage('chatgpt-2026.html', 'https://chatgpt.com/c/abc');
  const r = await scan(page);
  assert.equal(r.ok, true);
  assert.equal(r.site, 'ChatGPT');
  assert.equal(r.used, 'native');
  assert.deepEqual(r.messages.map(m => m.role), ['user', 'assistant', 'user', 'assistant']);

  const [u1, a1, u2, a2] = r.messages;
  assert.equal(u1.text, '[Image: IMG_1924.jpeg]\nLine one about pricing\nLine two about schema');
  assert.equal(u1.media.length, 1);
  assert.equal(u1.media[0].url, 'blob:https://chatgpt.com/aa11');
  assert.equal(u1.timeText, 'Fri, Dec 4 at 8:37 PM');
  assert.equal(u1.timeApprox, true);
  assert.equal(new Date(u1.time).getDate(), 4);

  assert.match(a1.text, /^### Plan/);
  assert.match(a1.text, /Use \*\*Postgres\*\* and `uuid`\. See \[the docs\]\(https:\/\/www\.postgresql\.org\/docs\/\)\./);
  assert.match(a1.text, /- First\n {3}- Nested\n- Second/);
  assert.match(a1.text, /```python\ndef f\(\):\n {4}return 1\n```/);
  assert.match(a1.text, /\| Plan \| Price \|\n\| --- \| --- \|\n\| Pro \| ₹1,950 \|/);
  assert.match(a1.text, /\$E=mc\^2\$/);
  assert.doesNotMatch(a1.text, /Copy code|Thinking about|ChatGPT said|@supports/);

  assert.equal(u2.media[0].type, 'file');
  assert.equal(new Date(u2.time).toDateString(), NOW.toDateString());
  assert.equal(a2.text, 'Logged. Total *₹2,860*.');
  assert.equal(a2.media.length, 0, 'favicons are ignored');
  assert.equal(r.title, 'Vehicle Systems');
});

test('ChatGPT 2026: independent methods agree', async () => {
  const { P } = loadPage('chatgpt-2026.html', 'https://chatgpt.com/c/abc');
  const counts = Object.fromEntries(P.detect.summary(P.detect.evaluate()).map(s => [s.id, s.count]));
  assert.equal(counts.native, 4);
  assert.equal(counts.labels, 4);
  assert.equal(counts.actions, 4);
});

test('ChatGPT legacy layout: merges split replies, drops tool messages', async () => {
  const r = await scan(loadPage('chatgpt-legacy.html', 'https://chatgpt.com/c/old'));
  assert.deepEqual(r.messages.map(m => [m.role, m.text]), [['user', 'old layout question'], ['assistant', 'part one\n\npart two']]);
});

test('Claude 2026 layout (no site markup): generic methods find everything', async () => {
  const page = loadPage('claude-2026.html', 'https://claude.ai/chat/xyz');
  const r = await scan(page);
  assert.notEqual(r.used, 'native');
  assert.deepEqual(r.messages.map(m => m.role), ['user', 'assistant', 'user']);
  const [u1, a1] = r.messages;
  assert.equal(u1.text, "notes.pdf\n\nLet's say we want to dump a chat thread\ninto plain text.");
  assert.equal(u1.timeText, '12/16/2026, 7:14:45 PM');
  assert.equal(u1.timeApprox, false);
  assert.equal(u1.media[0].type, 'attachment');
  assert.equal(a1.text, "I'll build this as a **Chrome extension**.\n\n```js\nconst a = 1;\n```");
  assert.equal(r.title, 'Chat thread export methods');
  const counts = Object.fromEntries(r.strategies.map(s => [s.id, s.count]));
  assert.equal(counts.labels, 3);
  assert.equal(counts.landmarks, 3);
  assert.equal(counts.actions, 3);
});

test('Claude: thinking/tool steps only when asked', async () => {
  const r = await scan(loadPage('claude-2026.html', 'https://claude.ai/chat/xyz'), { opts: { thinking: true } });
  assert.match(r.messages[1].text, /Used Claude in Chrome/);
});

test('Claude legacy layout', async () => {
  const r = await scan(loadPage('claude-legacy.html', 'https://claude.ai/chat/old'));
  assert.equal(r.used, 'native');
  assert.deepEqual(r.messages.map(m => m.text), ['legacy hello', 'legacy *reply*']);
});

test('Gemini: native tags, hidden labels and thoughts removed, math kept', async () => {
  const r = await scan(loadPage('gemini.html', 'https://gemini.google.com/app/1'));
  assert.equal(r.used, 'native');
  assert.equal(r.messages.length, 4);
  assert.equal(r.messages[0].text, 'Review the content of both sites');
  assert.equal(r.messages[1].text, 'Here is the review.\n\n1. Fix titles\n2. Add sources\n\n$x^2$');
  assert.equal(r.title, 'DKBA Master Control');
});

test('Insert puts text into the chat box', async () => {
  const page = loadPage('gemini.html', 'https://gemini.google.com/app/1');
  const r = await page.send({ type: page.MSG.INSERT, text: 'hello' });
  assert.equal(r.ok, true);
  assert.equal(page.window.document.querySelector('.ql-editor').textContent, 'hello');
});

test('Unknown messages are ignored; diagnostics carry no chat text', async () => {
  const page = loadPage('claude-2026.html', 'https://claude.ai/chat/xyz');
  assert.equal(await page.send({ type: 'nope' }), undefined);
  const d = await page.send({ type: page.MSG.DIAGNOSE });
  assert.equal(d.ok, true);
  assert.doesNotMatch(JSON.stringify(d), /dump a chat thread|Chrome extension/);
});

test('Re-injection replaces the old listener instead of stacking a second one', async () => {
  const page = loadPage('gemini.html', 'https://gemini.google.com/app/1');
  const first = page.P.handler;
  const removed = [];
  page.window.chrome.runtime.onMessage.removeListener = f => removed.push(f);
  page.window.eval(MAIN_SRC);
  assert.notEqual(page.P.handler, first);
  assert.deepEqual(removed, [first]);
});

test('Timestamp parser handles every site format', () => {
  const { P } = loadPage('gemini.html', 'https://gemini.google.com/app/1');
  const now = new Date('2026-12-16T18:00:00');
  const local = iso => { const d = new Date(iso); return [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()]; };
  assert.deepEqual(local(P.meta.parseStamp('Fri, Dec 4 at 8:37 PM', now)), [2026, 12, 4, 20, 37]);
  assert.deepEqual(local(P.meta.parseStamp('12/16/2026, 7:14:45 PM', now)), [2026, 12, 16, 19, 14]);
  assert.deepEqual(local(P.meta.parseStamp('Today 5:33 PM', now)), [2026, 12, 16, 17, 33]);
  assert.deepEqual(local(P.meta.parseStamp('Yesterday 9:05 AM', now)), [2026, 12, 15, 9, 5]);
  assert.deepEqual(local(P.meta.parseStamp('Dec 28 at 10:00 AM', now)), [2025, 12, 28, 10, 0], 'future dates roll back a year');
  assert.deepEqual(local(P.meta.parseStamp('4 Dec 2026, 08:37', now)), [2026, 12, 4, 8, 37]);
  assert.equal(P.meta.parseStamp('not a date', now), null);
});

test('Overlay: toolbar toggle opens one floating panel per tab and closes completely', async () => {
  const page = loadPage('gemini.html', 'https://gemini.google.com/app/1');
  const doc = page.window.document;
  let r = await page.send({ type: page.MSG.TOGGLE, tabId: 42 });
  assert.equal(r.open, true);
  assert.equal(doc.querySelectorAll('#portmychat-overlay').length, 1);
  await page.send({ type: page.MSG.TOGGLE, tabId: 42 });
  assert.equal(doc.querySelector('#portmychat-overlay'), null, 'removed from the page, not just hidden');
  r = await page.send({ type: page.MSG.TOGGLE, tabId: 42 });
  assert.equal(r.open, true);
  page.P.overlay.close();
  assert.equal(page.P.overlay.isOpen(), false);
});

test('Any other site: generic methods still find the chat, labelled by host name', async () => {
  const r = await scan(loadPage('claude-2026.html', 'https://www.perplexity.ai/search/abc'));
  assert.equal(r.site, 'perplexity.ai');
  assert.equal(r.siteId, 'other');
  assert.equal(r.messages.length, 3);
});

test('Load full chat: captures everything, then a checkpoint stops it when nobody answers', async () => {
  const page = loadPage('claude-2026.html', 'https://claude.ai/chat/xyz');
  const sent = [];
  page.window.chrome.runtime.sendMessage = async m => { sent.push(m); };
  const full = await page.P.loader.fullLoad({ limits: { olderWait: 1, stepWait: 1, stableRounds: 1 } });
  assert.equal(full.ok, true);
  assert.equal(full.count, 3);
  assert.equal(full.stoppedAtCheckpoint, false);
  const after = await scan(page);
  assert.equal(after.coverage, 'complete', 'beginning reached → whole chat');
  assert.equal(full.topReached, true);

  // Force a checkpoint immediately and give no answer → stops and keeps what it captured.
  const sc = page.window.document.scrollingElement || page.window.document.documentElement;
  Object.defineProperty(sc, 'scrollHeight', { value: 100000, configurable: true });
  Object.defineProperty(sc, 'clientHeight', { value: 800, configurable: true });
  const r = await page.P.loader.fullLoad({ limits: { olderWait: 1, stepWait: 1, stableRounds: 1, checkpointEvery: 1, decideTimeoutMs: 50 } });
  assert.equal(r.stoppedAtCheckpoint, true);
  assert.equal(r.count, 3);
  const cp = sent.find(m => m.phase === 'checkpoint');
  assert.ok(cp && cp.count >= 1 && cp.tokens > 0);
});

test('Load full chat: "Keep going" resumes after a checkpoint', async () => {
  const page = loadPage('claude-2026.html', 'https://claude.ai/chat/xyz');
  page.window.chrome.runtime.sendMessage = async m => { if (m.phase === 'checkpoint') setTimeout(() => page.send({ type: page.MSG.DECIDE, choice: 'continue' }), 5); };
  const sc = page.window.document.scrollingElement || page.window.document.documentElement;
  let top = 0;
  Object.defineProperty(sc, 'scrollHeight', { value: 3000, configurable: true });
  Object.defineProperty(sc, 'clientHeight', { value: 800, configurable: true });
  Object.defineProperty(sc, 'scrollTop', { get: () => top, set: v => { top = Math.max(0, Math.min(v, 2200)); }, configurable: true });
  const r = await page.P.loader.fullLoad({ limits: { olderWait: 1, stepWait: 1, stableRounds: 1, checkpointEvery: 1, decideTimeoutMs: 2000 } });
  assert.equal(r.stoppedAtCheckpoint, false, 'continued to the end');
  assert.equal(r.count, 3);
});

test('Live watcher: new messages, streaming replies and switching chats are reported without a refresh', async () => {
  const page = loadPage('claude-2026.html', 'https://claude.ai/chat/xyz');
  const doc = page.window.document;
  await scan(page); // sets the method in use, as the panel does on open
  const events = [];
  page.P.watch.start(e => events.push(e));
  const settle = () => new Promise(r => setTimeout(r, 900));

  await settle();
  assert.equal(events.length, 0, 'no change, no event');

  const a = doc.createElement('article');
  a.innerHTML = '<h2 class="sr-only">Claude responded: ok</h2><p>A new reply</p>';
  doc.querySelector('main').append(a);
  await settle();
  assert.equal(events.length, 1);
  assert.equal(events[0].urlChanged, false);
  assert.equal((await scan(page)).messages.length, 4);

  a.querySelector('p').append(' that keeps streaming');
  await settle();
  assert.equal(events.length, 2, 'growing reply is noticed');

  page.window.history.pushState({}, '', '/chat/other');
  a.remove();
  await settle();
  assert.equal(events.length, 3);
  assert.equal(events[2].urlChanged, true);

  page.P.watch.stop();
  doc.querySelector('main').append(doc.createElement('article'));
  await settle();
  assert.equal(events.length, 3, 'stopped watcher costs nothing and reports nothing');
});

test('A full capture is dropped once the chat gets a new message', async () => {
  const page = loadPage('claude-2026.html', 'https://claude.ai/chat/xyz');
  await scan(page);
  const live = (await scan(page)).messages;
  const tail = live[live.length - 1];
  page.P.cache = { path: '/chat/xyz', at: 'x', complete: true, messages: [{ key: 'old', role: 'user', text: 'older', media: [], parts: ['old'] }, ...live],
    partKeys: new Set(['old', ...live.flatMap(m => m.parts)]), lastPart: { key: tail.parts[tail.parts.length - 1], len: tail.lastPartLen } };
  assert.equal((await scan(page)).fromCache, true, 'cache still matches the visible end of the chat');
  const a = page.window.document.createElement('article');
  a.innerHTML = '<h2 class="sr-only">You said: new</h2><p>brand new</p>';
  page.window.document.querySelector('main').append(a);
  const r = await scan(page);
  assert.equal(r.fromCache, false);
  assert.match(r.messages[r.messages.length - 1].text, /brand new$/, 'same speaker twice in a row is merged into one message');
});

test('A full capture survives scrolling (virtualised pages) but not a growing last reply', async () => {
  const page = loadPage('claude-2026.html', 'https://claude.ai/chat/xyz');
  await page.P.loader.fullLoad({ limits: { quietMs: 5, roundMaxMs: 50, stepQuietMs: 5, stepMaxMs: 50, topRounds: 1 } });
  const doc = page.window.document;
  const first = doc.querySelector('article');
  first.remove(); // page unloads a message after scrolling away from it
  let r = await scan(page);
  assert.equal(r.fromCache, true, 'capture kept: everything on the page is already in it');
  assert.equal(r.messages.length, 3);
  doc.querySelector('main').append(first); // put it back
  doc.querySelector('article:last-of-type p').append(' …and more');
  r = await scan(page);
  assert.equal(r.fromCache, false, 'last reply grew → capture is stale');
});

test('ChatGPT hidden measurement copy of the thread is ignored', async () => {
  const page = loadPage('chatgpt-2026.html', 'https://chatgpt.com/c/abc');
  const { window } = page;
  const doc = window.document;
  // ChatGPT keeps an invisible duplicate (Tailwind .invisible = visibility:hidden).
  const style = doc.createElement('style');
  style.textContent = '.invisible{visibility:hidden}';
  doc.head.appendChild(style);
  const copy = doc.createElement('div');
  copy.className = 'invisible contents';
  copy.innerHTML = doc.querySelector('.thread-scroll-container').innerHTML;
  doc.body.insertBefore(copy, doc.body.firstChild);
  const counts = Object.fromEntries(page.P.detect.summary(page.P.detect.evaluate()).map(s => [s.id, s.count]));
  assert.equal(counts.native, 4);
  const r = await scan(page);
  assert.equal(r.messages.length, 4);
});

test('ChatGPT exact loading: walks the visible branch and keeps only readable messages', async () => {
  const { P } = loadPage('chatgpt-2026.html', 'https://chatgpt.com/c/6ae33f95-1adc-83ee-9481-4c68cc2f1271');
  const n = (id, parent, role, content, extra = {}) => ({ id, parent, message: role && { id, author: { role }, create_time: 1765000000 + id.length, recipient: 'all', content, metadata: {}, ...extra } });
  const conv = {
    current_node: 'a3',
    mapping: {
      root: n('root', null, null),
      sys: n('sys', 'root', 'system', { content_type: 'text', parts: ['sys'] }),
      u1: n('u1', 'sys', 'user', { content_type: 'multimodal_text', parts: [{ content_type: 'image_asset_pointer', asset_pointer: 'file-service://file-9' }, 'What is this?'] }, { metadata: { attachments: [{ id: 'file-9', name: 'car.jpg' }] } }),
      th: n('th', 'u1', 'assistant', { content_type: 'thoughts', thoughts: [] }),
      tool: n('tool', 'th', 'assistant', { content_type: 'code', text: 'search()' }, { recipient: 'web' }),
      a1: n('a1', 'tool', 'assistant', { content_type: 'text', parts: ['It is a car citeturn0.'] }),
      a1b: n('a1b', 'a1', 'assistant', { content_type: 'text', parts: ['More detail.'] }),
      oldu: n('oldu', 'a1b', 'user', { content_type: 'text', parts: ['edited away'] }),
      u2: n('u2', 'a1b', 'user', { content_type: 'text', parts: ['Thanks'] }),
      a3: n('a3', 'u2', 'assistant', { content_type: 'text', parts: ['Welcome'] })
    }
  };
  const msgs = P.sitedata._test.chatgptMessages(conv);
  assert.deepEqual(JSON.parse(JSON.stringify(msgs.map(m => [m.role, m.text]))), [
    ['user', '[Image: car.jpg]\nWhat is this?'],
    ['assistant', 'It is a car .\n\nMore detail.'],
    ['user', 'Thanks'],
    ['assistant', 'Welcome']
  ]);
  assert.equal(msgs[0].media[0].name, 'car.jpg');
  assert.ok(msgs[0].time.startsWith('2025-12'));
  assert.equal(msgs[0].timeApprox, false);
});

test('Exact-loading capture stays in use until the page shows a new message', async () => {
  const page = loadPage('chatgpt-2026.html', 'https://chatgpt.com/c/abc');
  const live = await scan(page);
  const full = [{ role: 'user', text: 'older', parts: ['x'] }, ...live.messages.map(m => ({ ...m, text: m.text.replace(/\*\*/g, '') }))];
  page.P.cache = { source: 'site', path: '/c/abc', messages: full, at: 'now', complete: true };
  const r = await scan(page);
  assert.equal(r.fromCache, true);
  assert.equal(r.coverage, 'complete');
  assert.equal(r.messages.length, live.messages.length + 1);
  page.P.cache.messages = full.slice(0, -1);   // page now has a reply the capture lacks
  const r2 = await scan(page);
  assert.equal(r2.fromCache, false);
});
