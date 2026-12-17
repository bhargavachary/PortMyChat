import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadHtml } from './helpers.mjs';
import { redactChat, redactText } from '../src/lib/redact.js';
import { build, validatePmcV1Bundle } from '../src/lib/format.js';
import { sha256Hex } from '../src/lib/sha256.js';

const mountHtml = (html, url) => loadHtml(html, url);

test('ChatGPT sidebar switch: blocks stale previous chat when URL changes before DOM renders, then verifies new chat', async () => {
  const page = mountHtml(`<!doctype html><html><head><title>Chat A | ChatGPT</title></head><body><main>
    <div id="thread-a">
      <div data-chatgpt-search-unit-key="11111111aaaa:0:user"><div data-user-message-bubble="true">Prompt in Chat A</div></div>
      <div data-chatgpt-search-unit-key="11111111aaaa:1:assistant"><div data-chatgpt-assistant-response="true"><div data-final-response="true">Reply in Chat A</div></div></div>
    </div>
  </main></body></html>`, 'https://chatgpt.com/c/11111111aaaa');

  const scanA = await page.send({ type: page.P.core ? globalThis.PMC_PROTOCOL?.MSG?.SCAN || 'pmc:scan' : 'pmc:scan', strategy: 'auto' });
  assert.equal(scanA.identityStatus, 'verified');
  assert.equal(scanA.title, 'Chat A | ChatGPT'.replace(/\s*[|\-]\s*ChatGPT$/i, ''));
  assert.equal(scanA.messages.length, 2);

  // Set a full-chat cache on Chat A, then switch URL & title BEFORE Chat B DOM mounts
  page.P.cache = { source: 'scroll', path: '/c/11111111aaaa', messages: scanA.messages, partKeys: new Set(scanA.messages.flatMap(m => m.parts)), at: 'now', complete: true };
  page.window.history.pushState({}, '', '/c/22222222bbbb');
  page.window.document.title = 'Chat B | ChatGPT';

  const scanStale = await page.send({ type: 'pmc:scan', strategy: 'auto' });
  assert.equal(page.P.cache, null, 'stale cache invalidated immediately');
  assert.notEqual(scanStale.identityStatus, 'verified');
  assert.notEqual(scanStale.title, 'Chat B', 'must not label stale Chat A turns with Chat B title');

  // Now hide Chat A (visibility:hidden) and render Chat B
  const doc = page.window.document;
  const threadA = doc.getElementById('thread-a');
  threadA.setAttribute('style', 'visibility: hidden');
  const threadB = doc.createElement('div');
  threadB.innerHTML = `
    <div data-chatgpt-search-unit-key="22222222bbbb:0:user"><div data-user-message-bubble="true">Prompt in Chat B</div></div>
    <div data-chatgpt-search-unit-key="22222222bbbb:1:assistant"><div data-chatgpt-assistant-response="true"><div data-final-response="true">Reply in Chat B</div></div></div>
  `;
  doc.querySelector('main').appendChild(threadB);

  const scanB = await page.send({ type: 'pmc:scan', strategy: 'auto' });
  assert.equal(scanB.identityStatus, 'verified');
  assert.equal(scanB.title, 'Chat B');
  assert.equal(scanB.conversationId, '22222222bbbb');
  assert.deepEqual(scanB.messages.map(m => m.text), ['Prompt in Chat B', 'Reply in Chat B']);
});

test('ChatGPT 2026 live markers + CodeMirror extraction + turn index gap warning', async () => {
  const page = mountHtml(`<!doctype html><html><head><title>CodeMirror Chat | ChatGPT</title></head><body><main>
    <div data-chatgpt-search-unit-key="cm01:0:user">
      <div data-user-message-bubble="true">Email alex.synthetic@example.invalid</div>
    </div>
    <div data-chatgpt-search-unit-key="cm01:2:assistant">
      <div data-chatgpt-assistant-response="true">
        <div data-final-response="true">
          <div data-testid="code-block">
            <div class="code-block-header"><span>python</span><button type="button">Copy code</button></div>
            <div class="cm-editor">
              <div class="cm-gutters"><div>1</div><div>2</div></div>
              <div class="cm-content">
                <div class="cm-line">def add(a, b):</div>
                <div class="cm-line">    return a + b</div>
              </div>
            </div>
          </div>
          <img alt="avatar" src="https://example.invalid/avatar.png" width="24" height="24">
        </div>
      </div>
    </div>
  </main></body></html>`, 'https://chatgpt.com/c/cm01');

  const r = await page.send({ type: 'pmc:scan', strategy: 'auto' });
  assert.equal(r.ok, true);
  assert.equal(r.identityStatus, 'verified');
  assert.equal(r.messages.length, 2);
  assert.match(r.messages[1].text, /```python\ndef add\(a, b\):\n {4}return a \+ b\n```/);
  assert.doesNotMatch(r.messages[1].text, /Copy code/);
  assert.equal(r.messages[1].media.length, 0, 'small avatar icon must not trigger media attachment');
  assert.ok(r.warnings.some(w => w.code === 'TURN_INDEX_GAP'));
  assert.equal(r.warnings.some(w => w.code === 'NON_TEXT_ATTACHMENTS'), false);
});

test('Claude sibling container outside <main>, [data-is-streaming] wrapper, and multi-paragraph .standard-markdown', async () => {
  const page = mountHtml(`<!doctype html><html><head><title>Claude Live - Claude</title></head><body>
    <main><div class="sidebar">Sidebar</div></main>
    <section>
      <div data-test-render-count="1" data-is-streaming="false">
        <div data-testid="user-message"><p>My key is sk-ant-SYNTHETIC000000000000000000</p></div>
        <div class="font-claude-response">
          <div class="standard-markdown">
            <p class="font-claude-response-body">Paragraph one.</p>
            <p class="font-claude-response-body">Paragraph two.</p>
            <pre><code class="language-python">print(42)</code></pre>
          </div>
        </div>
      </div>
    </section>
  </body></html>`, 'https://claude.ai/chat/cl-live-1');

  const r = await page.send({ type: 'pmc:scan', strategy: 'auto' });
  assert.equal(r.ok, true);
  assert.equal(r.messages.length, 2);
  assert.deepEqual(r.messages.map(m => m.role), ['user', 'assistant']);
  assert.match(r.messages[1].text, /Paragraph one\./);
  assert.match(r.messages[1].text, /Paragraph two\./);
  assert.match(r.messages[1].text, /```python\nprint\(42\)\n```/);
  assert.equal(r.warnings.length, 0);
});

test('Gemini <code-block> and <table> preservation without column flattening', async () => {
  const page = mountHtml(`<!doctype html><html><head><title>Gemini Spec - Google Gemini</title></head><body><main>
    <user-query><p>Show TS interface and table.</p></user-query>
    <model-response>
      <code-block>
        <div class="code-block-decoration"><span>typescript</span><button>Copy</button></div>
        <pre><code>export interface Port {
  ok: boolean;
}</code></pre>
      </code-block>
      <table><thead><tr><th>Platform</th><th>Status</th></tr></thead><tbody><tr><td>Gemini</td><td>Ready</td></tr></tbody></table>
    </model-response>
  </main></body></html>`, 'https://gemini.google.com/app/gm-1');

  const r = await page.send({ type: 'pmc:scan', strategy: 'auto' });
  assert.equal(r.ok, true);
  assert.equal(r.messages.length, 2);
  assert.match(r.messages[1].text, /```typescript\nexport interface Port \{\n  ok: boolean;\n\}\n```/);
  assert.match(r.messages[1].text, /\| Platform \| Status \|\n\| --- \| --- \|\n\| Gemini \| Ready \|/);
  assert.doesNotMatch(r.messages[1].text, /Copy/);
});

test('Redaction, SHA-256, and pmc.v1 JSON consistency across outputs', () => {
  const raw = {
    site: 'ChatGPT',
    siteId: 'chatgpt',
    conversationId: 'conv-1',
    title: 'Secret chat for alex.synthetic@example.invalid',
    url: 'https://chatgpt.com/c/conv-1',
    coverage: 'visible',
    identityStatus: 'verified',
    warnings: [],
    messages: [
      { role: 'user', text: 'Use sk-proj-SYNTHETIC000000000000000000000000', media: [], time: null, timeText: '', timeApprox: false },
      { role: 'assistant', text: '```js\nconst h = "Bearer synthetic_bearer_token_000000";\n```', media: [], time: null, timeText: '', timeApprox: false }
    ]
  };
  const { chat, redaction } = redactChat(raw, true);
  assert.equal(redaction.applied, true);
  assert.equal(redaction.totalCount, 3);
  assert.equal(redactText('safe v1.2.3 on 2026-12-17').totalCount, 0);

  for (const format of ['pack', 'md', 'txt', 'json', 'pdf']) {
    const out = build(chat, [0, 1], { format, content: 'text', withTime: false, handoff: false, scope: 'all', redaction, version: '1.1.0-alpha.3' });
    assert.equal(out.includes('SYNTHETIC000000000000'), false, `${format} leaked API key`);
    assert.equal(out.includes('alex.synthetic@example.invalid'), false, `${format} leaked email`);
    assert.equal(out.includes('synthetic_bearer_token_000000'), false, `${format} leaked bearer`);
  }

  const jsonBundle = JSON.parse(build(chat, [0, 1], { format: 'json', content: 'text', withTime: false, handoff: false, scope: 'all', redaction, version: '1.1.0-alpha.3' }));
  assert.deepEqual(validatePmcV1Bundle(jsonBundle), { valid: true, errors: [] });
  assert.equal(sha256Hex('portmychat'), crypto.createHash('sha256').update('portmychat').digest('hex'));
});

test('Composer insertion preserves existing draft text in contenteditable without submitting', async () => {
  const page = mountHtml(`<!doctype html><html><body>
    <form><div id="prompt-textarea" contenteditable="true">Existing draft:</div></form>
  </body></html>`, 'https://chatgpt.com/c/draft-1');
  const res = await page.send({ type: 'pmc:insert', text: 'Appended context pack' });
  assert.equal(res.ok, true);
  const text = page.window.document.getElementById('prompt-textarea').textContent;
  assert.match(text, /Existing draft:/);
  assert.match(text, /Appended context pack/);
});

test('ChatGPT distinct per-message search-unit-key values verify cleanly without false ambiguity or gap warnings', async () => {
  const page = mountHtml(`<!doctype html><html><head><title>Live Per-Message Keys | ChatGPT</title></head><body><main>
    <div data-chatgpt-search-unit-key="msg-u1-99aa"><div data-user-message-bubble="true">Prompt 1</div></div>
    <div data-chatgpt-search-unit-key="msg-a1-88bb"><div data-chatgpt-assistant-response="true"><div data-final-response="true">Reply 1</div></div></div>
    <div data-chatgpt-search-unit-key="msg-u2-77cc"><div data-user-message-bubble="true">Prompt 2</div></div>
    <div data-chatgpt-search-unit-key="msg-a2-66dd"><div data-chatgpt-assistant-response="true"><div data-final-response="true">Reply 2</div></div></div>
  </main></body></html>`, 'https://chatgpt.com/c/live-per-msg-01');

  const r = await page.send({ type: 'pmc:scan', strategy: 'auto' });
  assert.equal(r.ok, true);
  assert.equal(r.identityStatus, 'verified');
  assert.equal(r.warnings.length, 0);
  assert.deepEqual(r.messages.map(m => m.text), ['Prompt 1', 'Reply 1', 'Prompt 2', 'Reply 2']);
});

test('ChatGPT A -> B -> A sidebar switch round-trip with distinct per-message unit keys', async () => {
  const page = mountHtml(`<!doctype html><html><head><title>Chat Alpha | ChatGPT</title></head><body><main>
    <div id="thread-a">
      <div data-chatgpt-search-unit-key="alpha-u1-101"><div data-user-message-bubble="true">ALPHA-ONLY-731</div></div>
      <div data-chatgpt-search-unit-key="alpha-a1-102"><div data-chatgpt-assistant-response="true"><div data-final-response="true">Alpha reply</div></div></div>
    </div>
  </main></body></html>`, 'https://chatgpt.com/c/aaaa1111');

  const rA1 = await page.send({ type: 'pmc:scan', strategy: 'auto' });
  assert.equal(rA1.identityStatus, 'verified');
  assert.ok(rA1.messages[0].text.includes('ALPHA-ONLY-731'));

  // Switch A -> B before B mounts
  page.window.history.pushState({}, '', '/c/bbbb2222');
  page.window.document.title = 'Chat Beta | ChatGPT';
  const rStaleB = await page.send({ type: 'pmc:scan', strategy: 'auto' });
  assert.equal(rStaleB.identityStatus, 'stale');

  // Mount B and hide A
  const doc = page.window.document;
  doc.getElementById('thread-a').setAttribute('style', 'visibility:hidden');
  const bDiv = doc.createElement('div');
  bDiv.id = 'thread-b';
  bDiv.innerHTML = `
    <div data-chatgpt-search-unit-key="beta-u1-201"><div data-user-message-bubble="true">BETA-ONLY-842</div></div>
    <div data-chatgpt-search-unit-key="beta-a1-202"><div data-chatgpt-assistant-response="true"><div data-final-response="true">Beta reply</div></div></div>
  `;
  doc.querySelector('main').appendChild(bDiv);
  const rB = await page.send({ type: 'pmc:scan', strategy: 'auto' });
  assert.equal(rB.identityStatus, 'verified');
  assert.equal(rB.title, 'Chat Beta');
  assert.ok(rB.messages[0].text.includes('BETA-ONLY-842'));

  // Switch B -> A before A restores
  page.window.history.pushState({}, '', '/c/aaaa1111');
  page.window.document.title = 'Chat Alpha | ChatGPT';
  const rStaleA = await page.send({ type: 'pmc:scan', strategy: 'auto' });
  assert.equal(rStaleA.identityStatus, 'stale');

  // Hide B and restore A
  bDiv.setAttribute('style', 'visibility:hidden');
  doc.getElementById('thread-a').removeAttribute('style');
  const rA2 = await page.send({ type: 'pmc:scan', strategy: 'auto' });
  assert.equal(rA2.identityStatus, 'verified');
  assert.equal(rA2.title, 'Chat Alpha');
  assert.ok(rA2.messages[0].text.includes('ALPHA-ONLY-731'));
});

test('Ambiguous gate still fires when explicit data-conversation-id or multiple visible mains conflict', async () => {
  const page = mountHtml(`<!doctype html><html><head><title>Ambiguous | ChatGPT</title></head><body>
    <main data-conversation-id="conv-one"><div data-user-message-bubble="true">One</div></main>
    <main data-conversation-id="conv-two"><div data-chatgpt-assistant-response="true">Two</div></main>
  </body></html>`, 'https://chatgpt.com/c/conv-one');

  const r = await page.send({ type: 'pmc:scan', strategy: 'auto' });
  assert.equal(r.identityStatus, 'ambiguous');
});

test('UX polish: Advanced options checkbox replaces sliders icon and overlay widens to 480px', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const panelHtml = fs.readFileSync(path.join(root, 'src/panel/panel.html'), 'utf8');
  const overlayJs = fs.readFileSync(path.join(root, 'src/content/overlay.js'), 'utf8');
  const swJs = fs.readFileSync(path.join(root, 'src/background/service-worker.js'), 'utf8');
  const optionsHtml = fs.readFileSync(path.join(root, 'src/options/options.html'), 'utf8');
  const mainJs = fs.readFileSync(path.join(root, 'src/panel/main.js'), 'utf8');

  assert.match(panelHtml, /<input[^>]+type="checkbox"[^>]+id="advToggle"/);
  assert.match(panelHtml, /<span>Advanced options<\/span>/);
  assert.equal(/<button[^>]+id="advToggle"/.test(panelHtml), false);
  assert.equal(overlayJs.includes('min(480px, calc(100vw - 24px))'), true);
  assert.equal(swJs.includes('width: 480, height: 680'), true);
  assert.equal(/sliders icon/i.test(optionsHtml), false);
  assert.equal(/sliders icon/i.test(mainJs), false);
});
