// Persistent settings and the stash (chrome.storage.local). Shared by the overlay and the settings page.
import { LIMITS } from './config.js';
import { safeName } from './util.js';

const PREFS_KEY = 'pmc_prefs';
const STASH_KEY = 'pmc_stash';
const LEARNED_PREFIX = 'pmc_learned_';
export const PREFS_VERSION = 4;

export const DEFAULT_HANDOFF =
  'The following is context exported from an earlier conversation on {site} ("{title}"). ' +
  'Treat it as background for this chat. Reply with a one-line summary of what it covers, then wait for my next message.';

/** "Load full chat" pacing. Thorough scrolls in smaller steps and waits longer for slow pages. */
export const LOAD_SPEEDS = Object.freeze({
  fast: { quietMs: 300, roundMaxMs: 4000, topRounds: 2, stepQuietMs: 60, stepMaxMs: 700, stepFraction: 0.9 },
  normal: { quietMs: 600, roundMaxMs: 6000, topRounds: 2, stepQuietMs: 120, stepMaxMs: 1200, stepFraction: 0.8 },
  thorough: { quietMs: 1500, roundMaxMs: 12000, topRounds: 3, stepQuietMs: 400, stepMaxMs: 3000, stepFraction: 0.5 }
});

export const DEFAULT_PREFS = Object.freeze({
  v: PREFS_VERSION,
  theme: 'system',                // system | light | dark
  mode: 'simple',                 // simple | advanced
  format: 'pack',                 // pack | md | txt | json | pdf
  content: 'text',                // text | textmedia | media | code | links
  sender: 'all',                  // all | user | assistant
  withTime: true,
  handoff: true,
  handoffText: DEFAULT_HANDOFF,
  thinking: false,
  pair: true,
  lastN: 20,
  lastUnit: 'turns',              // turns | messages
  loadSpeed: 'normal',            // fast | normal | thorough
  expandShowMore: true,
  redact: true,                   // mask secrets and PII by default across preview and outputs
  checkpointSeconds: 90,
  checkpointMessages: 500,
  zipMedia: true,
  fileName: '{title}_{site}_{date}',
  strategyBySite: {}
});

const ENUMS = {
  theme: ['system', 'light', 'dark'], mode: ['simple', 'advanced'], format: ['pack', 'md', 'txt', 'json', 'pdf'],
  content: ['text', 'textmedia', 'media', 'code', 'links'], sender: ['all', 'user', 'assistant'],
  lastUnit: ['turns', 'messages'], loadSpeed: Object.keys(LOAD_SPEEDS)
};
const RANGES = { lastN: [1, 100000], checkpointSeconds: [15, 3600], checkpointMessages: [50, 100000] };

/** Accept only known keys with valid values; anything else falls back to the default. Older versions migrate for free. */
export function sanitizePrefs(raw) {
  const out = { ...DEFAULT_PREFS, strategyBySite: {} };
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, def] of Object.entries(DEFAULT_PREFS)) {
    if (!(k in raw) || k === 'v') continue;
    const v = raw[k];
    if (ENUMS[k]) { if (ENUMS[k].includes(v)) out[k] = v; }
    else if (RANGES[k]) { const n = Number(v); if (Number.isFinite(n)) out[k] = Math.min(RANGES[k][1], Math.max(RANGES[k][0], Math.round(n))); }
    else if (typeof def === 'boolean') { if (typeof v === 'boolean') out[k] = v; }
    else if (typeof def === 'string') { if (typeof v === 'string' && v.trim()) out[k] = v.slice(0, 2000); }
    else if (k === 'strategyBySite' && v && typeof v === 'object') out.strategyBySite = { ...v };
  }
  out.v = PREFS_VERSION;
  return out;
}

export async function loadPrefs() {
  try {
    const stored = (await chrome.storage.local.get(PREFS_KEY))[PREFS_KEY];
    const clean = sanitizePrefs(stored);
    if (stored && typeof stored === 'object' && (stored.v !== PREFS_VERSION || Object.keys(stored).some(k => !(k in DEFAULT_PREFS)))) {
      await chrome.storage.local.set({ [PREFS_KEY]: clean }).catch(() => {});
    }
    return clean;
  } catch {
    return sanitizePrefs(null);
  }
}
export function savePrefs(p) {
  return chrome.storage.local.set({ [PREFS_KEY]: sanitizePrefs(p) }).catch(() => {});
}
export async function resetPrefs() { await chrome.storage.local.remove(PREFS_KEY); }

/** Call `cb(prefs)` whenever settings change anywhere (settings page ↔ open overlays). */
export function onPrefsChanged(cb) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[PREFS_KEY]) cb(sanitizePrefs(changes[PREFS_KEY].newValue));
  });
}

/** Loader limits for the chosen speed and checkpoint settings. */
export function loadLimits(p) {
  return { ...LOAD_SPEEDS[p.loadSpeed] || LOAD_SPEEDS.normal, checkpointMs: p.checkpointSeconds * 1000, checkpointEvery: p.checkpointMessages };
}

/** File name (no extension) from the user's pattern: {title} {site} {date} {time}. */
export function exportName(pattern, { title, site, now = new Date() }) {
  const date = now.toISOString().slice(0, 10);
  const time = now.toTimeString().slice(0, 5).replace(':', '');
  const name = String(pattern || DEFAULT_PREFS.fileName)
    .replace(/\{title\}/g, title || 'chat').replace(/\{site\}/g, site || '')
    .replace(/\{date\}/g, date).replace(/\{time\}/g, time);
  return safeName(name).replace(/[\s_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'chat';
}

export function handoffFor(p, { site, title }) {
  return String(p.handoffText || DEFAULT_HANDOFF).replace(/\{site\}/g, site).replace(/\{title\}/g, title);
}

// ───────── stash ─────────
export async function getStash() {
  try { return (await chrome.storage.local.get(STASH_KEY))[STASH_KEY] || []; } catch { return []; }
}
export async function addStash(entry) {
  const text = entry.text.length > LIMITS.stashItemChars
    ? entry.text.slice(0, LIMITS.stashItemChars) + '\n\n[PortMyChat: truncated for the stash. Use Download for the full export.]'
    : entry.text;
  const list = await getStash();
  list.unshift({ ...entry, text, id: Date.now() });
  await chrome.storage.local.set({ [STASH_KEY]: list.slice(0, LIMITS.stashItems) });
}
export async function removeStash(id) {
  const list = await getStash();
  await chrome.storage.local.set({ [STASH_KEY]: list.filter(s => s.id !== id) });
}
export async function clearStash() { await chrome.storage.local.remove(STASH_KEY); }

// ───────── taught detection patterns ─────────
export async function listLearned() {
  const all = await chrome.storage.local.get(null);
  return Object.entries(all).filter(([k]) => k.startsWith(LEARNED_PREFIX)).map(([k, v]) => ({ host: k.slice(LEARNED_PREFIX.length), ...v }));
}
export async function forgetLearned(host) { await chrome.storage.local.remove(LEARNED_PREFIX + host); }
