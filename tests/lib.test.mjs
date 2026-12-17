import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createZip, crc32 } from '../src/lib/zip.js';
import { markdownToHtml } from '../src/lib/markdown.js';
import { sanitizePrefs, DEFAULT_PREFS, exportName, handoffFor, loadLimits, LOAD_SPEEDS } from '../src/lib/store.js';
import { build } from '../src/lib/format.js';

test('zip: valid archive (checked by Python zipfile), UTF-8 names, binary intact', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926, 'standard CRC-32 check value');
  const bin = Uint8Array.from({ length: 4096 }, (_, i) => (i * 31) & 255);
  const file = join(mkdtempSync(join(tmpdir(), 'pmc-')), 't.zip');
  writeFileSync(file, createZip([{ name: 'Chat — é/chat.md', data: '# Hi ₹\n' }, { name: 'Chat — é/media/01_a.png', data: bin }]));
  const out = execFileSync('python3', ['-c', `
import zipfile,sys,hashlib; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
print([i.filename for i in z.infolist()]); print(z.read('Chat — é/chat.md').decode()); print(hashlib.md5(z.read('Chat — é/media/01_a.png')).hexdigest())`, file]).toString();
  assert.match(out, /\['Chat — é\/chat\.md', 'Chat — é\/media\/01_a\.png'\]/);
  assert.match(out, /# Hi ₹/);
  assert.match(out, new RegExp(execFileSync('python3', ['-c', 'import hashlib;print(hashlib.md5(bytes((i*31)&255 for i in range(4096))).hexdigest())']).toString().trim()));
});

test('markdown → HTML: structure, escaping, safe links, image resolution', () => {
  const html = markdownToHtml([
    '### Plan', '', 'Use **Postgres** and `uuid` <script>alert(1)</script>.', '',
    '- one', '   - nested', '- two', '', '1. first', '2. second', '',
    '```sql', 'SELECT 1 < 2;', '```', '',
    '| A | B |', '| --- | --- |', '| x \\| y | 2 |', '', '> quoted', '',
    '[ok](https://a.example) [bad](javascript:alert(1)) ![pic](blob:https://x/1)'
  ].join('\n'), u => (u.startsWith('blob:') ? 'data:image/png;base64,AAA' : u));
  assert.match(html, /<h3>Plan<\/h3>/);
  assert.match(html, /<strong>Postgres<\/strong> and <code>uuid<\/code> &lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /<ul><li>one<div class="sub">• nested<\/div><\/li><li>two<\/li><\/ul>/);
  assert.match(html, /<ol><li>first<\/li><li>second<\/li><\/ol>/);
  assert.match(html, /<pre><code data-lang="sql">SELECT 1 &lt; 2;<\/code><\/pre>/);
  assert.match(html, /<td>x \| y<\/td>/);
  assert.match(html, /<blockquote><p>quoted<\/p><\/blockquote>/);
  assert.match(html, /<a href="https:\/\/a\.example">ok<\/a>/);
  assert.match(html, /<a href="#">bad<\/a>/, 'javascript: links are neutralised');
  assert.match(html, /<img alt="pic" src="data:image\/png;base64,AAA">/);
  assert.equal(markdownToHtml('line one\nline two'), '<p>line one<br>line two</p>', 'chat line breaks are kept');
});

test('settings: unknown or invalid values fall back to defaults; old versions migrate', () => {
  const p = sanitizePrefs({ v: 1, format: 'pdf', mode: 'weird', lastN: '50', checkpointSeconds: 5, zipMedia: 'yes', handoffText: '   ', extra: 1, strategyBySite: { claude: 'labels' } });
  assert.equal(p.v, 4);
  assert.equal(p.theme, 'system');
  assert.equal('siteData' in sanitizePrefs({ siteData: true }), false);
  assert.equal(p.redact, true);
  assert.equal(p.format, 'pdf');
  assert.equal(p.mode, 'simple');
  assert.equal(p.lastN, 50);
  assert.equal(p.checkpointSeconds, 15, 'clamped to the minimum');
  assert.equal(p.zipMedia, true, 'wrong type keeps the default');
  assert.equal(p.handoffText, DEFAULT_PREFS.handoffText);
  assert.equal('extra' in p, false);
  assert.deepEqual(p.strategyBySite, { claude: 'labels' });
  assert.deepEqual(sanitizePrefs(null), { ...DEFAULT_PREFS, strategyBySite: {} });
});

test('settings: file names, hand-off text, load speeds', () => {
  const now = new Date('2026-12-16T10:05:00');
  assert.equal(exportName('{title}_{site}_{date}', { title: 'DB: "design"/v2?', site: 'ChatGPT', now }), 'DB_design_v2_ChatGPT_2026-12-16');
  assert.equal(exportName('', { title: 'x', site: 'Claude', now }), 'x_Claude_2026-12-16');
  assert.equal(handoffFor({ handoffText: 'From {site}: {title}' }, { site: 'Gemini', title: 'T' }), 'From Gemini: T');
  const thorough = loadLimits({ loadSpeed: 'thorough', checkpointSeconds: 120, checkpointMessages: 800 });
  assert.equal(thorough.stepFraction, LOAD_SPEEDS.thorough.stepFraction);
  assert.ok(thorough.quietMs > LOAD_SPEEDS.fast.quietMs);
  assert.equal(thorough.checkpointMs, 120000);
  assert.equal(thorough.checkpointEvery, 800);
});

test('PDF exports are built as Markdown without the AI hand-off note', () => {
  const chat = { site: 'Claude', title: 'T', url: 'https://claude.ai/chat/1', messages: [{ role: 'user', text: 'hi', media: [], time: null }] };
  const out = build(chat, [0], { format: 'pdf', content: 'text', withTime: false, handoff: true, scope: 's' });
  assert.match(out, /^# T\n/);
  assert.doesNotMatch(out, /Treat it as background/);
});
