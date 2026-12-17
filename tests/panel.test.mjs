import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultFilter, selectIndexes, parseTerms, linksOf, describe } from '../src/lib/select.js';
import { build, bodyFor } from '../src/lib/format.js';

const chat = {
  site: 'ChatGPT', title: 'DB "design"', url: 'https://chatgpt.com/c/1',
  messages: [
    { role: 'user', text: 'What schema for users? see https://example.com/doc', media: [{ type: 'image', name: 'IMG_1.jpeg', url: 'blob:https://chatgpt.com/a' }], time: '2026-12-04T15:07:00.000Z', timeText: 'Fri, Dec 4', timeApprox: true },
    { role: 'assistant', text: 'Use a users table:\n\n```sql\nCREATE TABLE users(id int);\n```', media: [], time: '2026-12-04T15:08:00.000Z', timeApprox: true },
    { role: 'user', text: 'pricing tiers? draft', media: [{ type: 'image', name: 'chart', url: 'https://files.example.com/chart.png' }], time: '2026-12-16T12:03:00.000Z' },
    { role: 'assistant', text: 'Three tiers. [Stripe docs](https://stripe.com/docs)', media: [], time: '2026-12-16T12:04:00.000Z' },
    { role: 'user', text: 'thanks', media: [], time: null }
  ]
};
const f = over => ({ ...defaultFilter(), ...over });
const sel = over => selectIndexes(chat.messages, f(over));

test('scope: all, last, range (reversed bounds too)', () => {
  assert.deepEqual(sel({}), [0, 1, 2, 3, 4]);
  assert.deepEqual(sel({ scope: 'last', lastN: 2, lastUnit: 'messages' }), [3, 4]);
  assert.deepEqual(sel({ scope: 'range', from: 2, to: 3 }), [1, 2]);
  assert.deepEqual(sel({ scope: 'range', from: 4, to: 2 }), [1, 2, 3]);
});

test('keywords: any/all, exclusions, paired turns never re-add excluded messages', () => {
  assert.deepEqual(parseTerms(' Schema, -Draft ,"tiers"'), { inc: ['schema', 'tiers'], exc: ['draft'] });
  assert.deepEqual(sel({ scope: 'keywords', keywords: 'schema' }), [0, 1]);
  assert.deepEqual(sel({ scope: 'keywords', keywords: 'schema', pair: false }), [0]);
  assert.deepEqual(sel({ scope: 'keywords', keywords: 'users, table', kwMode: 'all' }), [0, 1]);
  assert.deepEqual(sel({ scope: 'keywords', keywords: 'tiers, -draft' }), [3]);
  assert.deepEqual(sel({ scope: 'keywords', keywords: '-draft' }), [0, 1, 3, 4]);
  assert.deepEqual(sel({ scope: 'keywords', keywords: 'chart' }), [2, 3], 'media names are searchable');
});

test('dates, sender, content, picked', () => {
  assert.deepEqual(sel({ scope: 'dates', dateFrom: '2026-12-10T00:00' }), [2, 3]);
  assert.deepEqual(sel({ sender: 'user' }), [0, 2, 4]);
  assert.deepEqual(sel({ sender: 'assistant', content: 'code' }), [1]);
  assert.deepEqual(sel({ content: 'media' }), [0, 2]);
  assert.deepEqual(sel({ content: 'links' }), [0, 3]);
  assert.deepEqual(sel({ scope: 'picked', picked: new Set([4, 1]) }), [1, 4]);
});

test('links: markdown links and bare URLs, de-duplicated', () => {
  assert.deepEqual(linksOf(chat.messages[3]), [['https://stripe.com/docs', 'Stripe docs']]);
  assert.deepEqual(linksOf(chat.messages[0]), [['https://example.com/doc', '']]);
});

test('describe() summarises the selection', () => {
  assert.equal(describe(f({}), [0, 1, 2, 3, 4], 5), 'all 5 messages');
  assert.equal(describe(f({ scope: 'keywords', keywords: 'schema', sender: 'user', content: 'textmedia' }), [0], 5),
    '1 of 5 messages, keywords: schema, my messages only, with media');
});

const opts = over => ({ format: 'pack', content: 'text', withTime: true, handoff: true, scope: 'test scope', now: new Date('2026-12-16T00:00:00Z'), locale: 'en-GB', ...over });

test('context pack: escaped attributes, timestamps, hand-off note', () => {
  const out = build(chat, [0, 1], opts());
  assert.match(out, /^The following is context exported from an earlier conversation on ChatGPT/);
  assert.match(out, /<prior_conversation source="ChatGPT" title="DB &quot;design&quot;" url="https:\/\/chatgpt\.com\/c\/1" exported="2026-12-16T00:00:00\.000Z" scope="test scope">/);
  assert.match(out, /<message index="1" role="user" time="2026-12-04T15:07:00\.000Z" time_local="≈ [^"]+">/);
  assert.match(out, /```sql\nCREATE TABLE users\(id int\);\n```\n<\/message>\n<\/prior_conversation>\n$/);
});

test('formats: markdown, plain text, JSON; timestamps and hand-off can be turned off', () => {
  const md = build(chat, [3], opts({ format: 'md', withTime: false, handoff: false }));
  assert.match(md, /^# DB "design"\n/);
  assert.match(md, /### ChatGPT · #4\n\nThree tiers\./);
  const txt = build(chat, [0], opts({ format: 'txt', handoff: false }));
  assert.match(txt, /\[#1\] YOU · ≈ /);
  const json = JSON.parse(build(chat, [0, 4], opts({ format: 'json' })));
  assert.equal(json.messages.length, 2);
  assert.equal(json.messages[0].time_approx, true);
  assert.equal(json.messages[1].time, null);
  assert.equal(json.schemaVersion, 'pmc.v1');
  assert.equal(json.source.siteName, 'ChatGPT');
  assert.equal(json.privacy.sourceUrlIncluded, false);
  assert.match(json.checksumSha256, /^[a-f0-9]{64}$/);
});

test('media: local paths replace URLs after download; page-only media is explained', () => {
  const map = new Map([['https://files.example.com/chart.png', 'media/02_chart.png']]);
  assert.equal(bodyFor(chat.messages[2], 'media', map), '- image: chart — media/02_chart.png');
  assert.equal(bodyFor(chat.messages[0], 'media'), '- image: IMG_1.jpeg (embedded in page; use Download to save it)');
  assert.match(bodyFor(chat.messages[2], 'textmedia', map), /Attachments:\n- image: chart — media\/02_chart\.png/);
  assert.equal(bodyFor(chat.messages[1], 'code'), '```sql\nCREATE TABLE users(id int);\n```');
  assert.equal(bodyFor(chat.messages[3], 'links'), '- Stripe docs — https://stripe.com/docs');
});

test('empty selection still produces valid output', () => {
  assert.doesNotThrow(() => JSON.parse(build(chat, [], opts({ format: 'json' }))));
  assert.match(build(chat, [], opts()), /<\/prior_conversation>\n$/);
});

test('recent: last N exchanges (prompt + reply) or last N messages', () => {
  // exchanges: [0,1], [2,3], [4]
  assert.deepEqual(sel({ scope: 'last', lastN: 1 }), [4]);
  assert.deepEqual(sel({ scope: 'last', lastN: 2 }), [2, 3, 4]);
  assert.deepEqual(sel({ scope: 'last', lastN: 20 }), [0, 1, 2, 3, 4], 'more than exist → everything');
  assert.deepEqual(sel({ scope: 'last', lastN: 2, lastUnit: 'messages' }), [3, 4]);
  assert.deepEqual(sel({ scope: 'last', lastN: 1, sender: 'assistant' }), [], 'combines with sender filter');
  assert.equal(describe(f({ scope: 'last', lastN: 20 }), [0, 1, 2, 3, 4], 5), 'all 5 messages, last 20 exchanges');
});

test('debounceMax: waits for quiet, but still fires during a long burst', async () => {
  const { debounceMax } = await import('../src/lib/util.js');
  let calls = 0;
  const f = debounceMax(() => calls++, 30, 100);
  const t0 = Date.now();
  while (Date.now() - t0 < 160) { f(); await new Promise(r => setTimeout(r, 10)); }
  assert.ok(calls >= 1, 'fired during the burst');
  await new Promise(r => setTimeout(r, 60));
  assert.ok(calls >= 2, 'fired again after it went quiet');
});
