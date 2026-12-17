import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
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
    const out = build(chat, [0, 1], { format, content: 'text', withTime: false, handoff: false, scope: 'all', redaction, version: '1.1.0-alpha.1' });
    assert.equal(out.includes('SYNTHETIC000000000000'), false, `${format} leaked API key`);
    assert.equal(out.includes('alex.synthetic@example.invalid'), false, `${format} leaked email`);
    assert.equal(out.includes('synthetic_bearer_token_000000'), false, `${format} leaked bearer`);
  }

  const jsonBundle = JSON.parse(build(chat, [0, 1], { format: 'json', content: 'text', withTime: false, handoff: false, scope: 'all', redaction, version: '1.1.0-alpha.1' }));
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
