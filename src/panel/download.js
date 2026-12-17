// Saving exports: one text file, one ZIP (chat + media + info.json), or separate files.
// Media bytes come from the page itself (same-origin, blob:, data:) or, for images hosted elsewhere,
// from the extension after the user grants access to just those sites.
import { send, MSG } from './api.js';
import { safeName } from '../lib/util.js';
import { createZip } from '../lib/zip.js';

const MAX_FETCH_BYTES = 50 * 1024 * 1024;
const MIME_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/heic': 'heic', 'application/pdf': 'pdf', 'video/mp4': 'mp4', 'audio/mpeg': 'mp3', 'text/plain': 'txt' };

function download(options) {
  return new Promise((resolve, reject) => {
    chrome.downloads.download({ conflictAction: 'uniquify', ...options }, id => {
      const err = chrome.runtime.lastError;
      if (err || !id) reject(new Error(err?.message || 'Download failed')); else resolve(id);
    });
  });
}

export async function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  try { await download({ url, filename }); }
  finally { setTimeout(() => URL.revokeObjectURL(url), 60000); }
}
export const saveText = (text, filename, mime) => saveBlob(new Blob([text], { type: `${mime};charset=utf-8` }), filename);

/** Unique downloadable media in the selected messages, in order. */
export function collectMedia(messages, indexes) {
  const seen = new Set(), items = [];
  for (const i of indexes) for (const x of messages[i].media) if (x.url && !seen.has(x.url)) { seen.add(x.url); items.push({ ...x, message: i + 1 }); }
  return items;
}

/** Hosts other than the chat page that media must be fetched from. */
export function foreignOrigins(items, pageUrl) {
  let page = '';
  try { page = new URL(pageUrl).origin; } catch { page = ''; }
  const out = new Set();
  for (const x of items) {
    if (!/^https?:/.test(x.url)) continue;
    try {
      const o = new URL(x.url).origin;
      if (!page || o !== page) out.add(o + '/*');
    } catch { /* ignore malformed URL */ }
  }
  return [...out];
}

/**
 * Ask once for access to the image hosts. MUST be the first thing a click handler awaits (Chrome requires a user gesture).
 * Resolves true if access is already there or was granted.
 */
export async function requestMediaAccess(origins) {
  if (!origins.length) return true;
  try {
    return await chrome.permissions.request({ origins });
  } catch { return false; }
}

async function bytesFromDataUrl(dataUrl) {
  return new Uint8Array(await (await fetch(dataUrl)).arrayBuffer());
}

/** Fetch one media item's bytes: from the extension when it has access, otherwise through the page. */
async function readCappedBlob(r) {
  const cl = Number(r.headers?.get?.('content-length') || 0);
  if (cl > MAX_FETCH_BYTES) { const err = new Error('File larger than 50 MB'); err.code = 'SIZE_LIMIT'; throw err; }
  if (r.body?.getReader) {
    const reader = r.body.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_FETCH_BYTES) {
        try { await reader.cancel(); } catch { /* ignore */ }
        const err = new Error('File larger than 50 MB'); err.code = 'SIZE_LIMIT'; throw err;
      }
      chunks.push(value);
    }
    return new Blob(chunks, { type: r.headers?.get?.('content-type') || 'application/octet-stream' });
  }
  const b = await r.blob();
  if (b.size > MAX_FETCH_BYTES) { const err = new Error('File larger than 50 MB'); err.code = 'SIZE_LIMIT'; throw err; }
  return b;
}

export async function fetchMedia(tabId, item) {
  if (/^https?:/.test(item.url)) {
    try {
      if (await chrome.permissions.contains({ origins: [new URL(item.url).origin + '/*'] })) {
        const r = await fetch(item.url, { credentials: 'include' });
        if (r.ok) {
          const b = await readCappedBlob(r);
          return { bytes: new Uint8Array(await b.arrayBuffer()), mime: b.type };
        }
      }
    } catch (e) {
      if (e?.code === 'SIZE_LIMIT') throw e;
      /* fall back to the page */
    }
  }
  const r = await send(tabId, { type: MSG.FETCH, url: item.url });
  if (!r?.ok) throw new Error(r?.error || 'Could not fetch media');
  return { bytes: await bytesFromDataUrl(r.dataUrl), mime: r.mime };
}

function mediaFileName(item, n, mime) {
  const name = safeName(item.name);
  const hasExt = /\.[a-z0-9]{2,5}$/i.test(name);
  const urlExt = /^https?:/.test(item.url) ? (item.url.split(/[?#]/)[0].match(/\.([a-z0-9]{2,5})$/i) || [])[1] : '';
  return `${String(n).padStart(2, '0')}_${name}${hasExt ? '' : '.' + (MIME_EXT[mime] || urlExt || 'bin')}`;
}

/** Fetch all media; returns files for the ZIP, url → local path, and what failed. */
export async function gatherMedia(tabId, items, onProgress) {
  const files = [], map = new Map(), failed = [];
  for (let k = 0; k < items.length; k++) {
    onProgress?.(k, items.length);
    try {
      const { bytes, mime } = await fetchMedia(tabId, items[k]);
      const path = `media/${mediaFileName(items[k], k + 1, mime)}`;
      files.push({ path, bytes, mime, item: items[k] });
      map.set(items[k].url, path);
    } catch (e) { failed.push({ ...items[k], error: e.message }); }
  }
  return { files, map, failed };
}

/** One ZIP: <base>/chat.<ext>, <base>/media/*, <base>/info.json. */
function safeMediaSource(url, stripQuery) {
  if (!stripQuery || !/^https?:/.test(url)) return url;
  try { const u = new URL(url); return u.origin + u.pathname; } catch { return url; }
}

export async function saveZip(base, chatFile, gathered, info) {
  const entries = [
    { name: `${base}/${chatFile.name}`, data: chatFile.text },
    ...gathered.files.map(f => ({ name: `${base}/${f.path}`, data: f.bytes })),
    { name: `${base}/info.json`, data: JSON.stringify({
      ...info,
      redactionNote: 'Text redaction masks text and code only; image and file binaries are not redacted.',
      media: gathered.files.map(f => ({ file: f.path, name: f.item.name, type: f.item.type, message: f.item.message, source: /^https?:/.test(f.item.url) ? safeMediaSource(f.item.url, info?.redactionApplied !== false) : 'page' })),
      missing: gathered.failed.map(f => ({ name: f.name, message: f.message, reason: f.error }))
    }, null, 2) }
  ];
  await saveBlob(new Blob([createZip(entries)], { type: 'application/zip' }), `PortMyChat/${base}.zip`);
}

/** Separate files in Downloads/PortMyChat/<base>/ (for people who turn the ZIP off). */
export async function saveLoose(base, chatFile, gathered) {
  for (const f of gathered.files) await saveBlob(new Blob([f.bytes], { type: f.mime || 'application/octet-stream' }), `PortMyChat/${base}/${f.path}`);
  await saveText(chatFile.text, `PortMyChat/${base}/${chatFile.name}`, chatFile.mime);
}

/** data: URLs for the print view. */
export async function mediaAsDataUrls(gathered) {
  const out = {};
  for (const f of gathered.files) {
    const blob = new Blob([f.bytes], { type: f.mime || 'application/octet-stream' });
    out[f.item.url] = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
  }
  return out;
}
