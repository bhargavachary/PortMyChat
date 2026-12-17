// Release sanity checks: versions agree, referenced files exist, no Exact Loading, no debug code.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = p => readFileSync(join(root, p), 'utf8');
const errors = [];

const manifest = JSON.parse(read('manifest.json'));
const pkg = JSON.parse(read('package.json'));
const protocol = new Function('globalThis', read('src/shared/protocol.js') + '; return globalThis.PMC_PROTOCOL;')({});

const manifestLabel = manifest.version_name || manifest.version;
if (manifestLabel !== pkg.version) errors.push(`manifest ${manifestLabel} != package.json ${pkg.version}`);
if (manifestLabel !== protocol.VERSION) errors.push(`manifest ${manifestLabel} != protocol ${protocol.VERSION}`);

if (existsSync(join(root, 'src/content/sitedata.js'))) {
  errors.push('sitedata.js must be removed from the active build');
}

const referenced = [
  ...protocol.CONTENT_FILES, protocol.PANEL_PATH, protocol.PRINT_PATH, manifest.options_ui.page,
  manifest.background.service_worker, ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon)
];
for (const f of referenced) if (!existsSync(join(root, f))) errors.push(`missing file: ${f}`);

const walk = d => readdirSync(join(root, d), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
for (const f of walk('src').filter(f => f.endsWith('.js') || f.endsWith('.html'))) {
  const src = read(f);
  if (f.endsWith('.js') && /console\.log|debugger/.test(src)) errors.push(`debug code left in ${f}`);
  if (/\/api\/auth\/session|\/backend-api\/|\bsitedata\b/i.test(src)) {
    errors.push(`Exact Loading reference remains in ${f}`);
  }
}

const walkAll = d => readdirSync(join(root, d), { withFileTypes: true })
  .filter(e => e.name !== 'node_modules' && e.name !== '.git' && e.name !== 'dist' && e.name !== 'release')
  .flatMap(e => [join(d, e.name), ...(e.isDirectory() ? walkAll(join(d, e.name)) : [])]);
for (const f of walkAll('.')) if (/(^|\/)_/.test(f.replace(/^\.\//, ''))) errors.push(`Chrome won\x27t load a folder containing "${f}"`);

if (errors.length) { console.error('✗ ' + errors.join('\n✗ ')); process.exit(1); }
console.log(`✓ PortMyChat ${manifestLabel} (${manifest.version}): versions match, ${referenced.length} referenced files present, zero Exact Loading, zero debug code`);
