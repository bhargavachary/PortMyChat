// Release sanity checks: versions agree, every referenced file exists, no stray debug code.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = p => readFileSync(join(root, p), 'utf8');
const errors = [];

const manifest = JSON.parse(read('manifest.json'));
const pkg = JSON.parse(read('package.json'));
const protocol = new Function('globalThis', read('src/shared/protocol.js') + '; return globalThis.PMC_PROTOCOL;')({});

if (manifest.version !== pkg.version) errors.push(`manifest ${manifest.version} ≠ package.json ${pkg.version}`);
if (manifest.version !== protocol.VERSION) errors.push(`manifest ${manifest.version} ≠ protocol ${protocol.VERSION}`);

const referenced = [
  ...protocol.CONTENT_FILES, protocol.PANEL_PATH, protocol.PRINT_PATH, manifest.options_ui.page,
  manifest.background.service_worker, ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon)
];
for (const f of referenced) if (!existsSync(join(root, f))) errors.push(`missing file: ${f}`);

const walk = d => readdirSync(join(root, d), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
for (const f of walk('src').filter(f => f.endsWith('.js'))) {
  const src = read(f);
  if (/console\.log|debugger/.test(src)) errors.push(`debug code left in ${f}`);
}

// Chrome refuses to load an unpacked extension that contains any file or folder whose name starts with "_".
const walkAll = d => readdirSync(join(root, d), { withFileTypes: true })
  .filter(e => e.name !== 'node_modules' && e.name !== '.git')
  .flatMap(e => [join(d, e.name), ...(e.isDirectory() ? walkAll(join(d, e.name)) : [])]);
for (const f of walkAll('.')) if (/(^|\/)_/.test(f.replace(/^\.\//, ''))) errors.push(`Chrome won't load a folder containing "${f}" (names starting with "_" are reserved)`);

if (errors.length) { console.error('✗ ' + errors.join('\n✗ ')); process.exit(1); }
console.log(`✓ PortMyChat ${manifest.version}: versions match, ${referenced.length} referenced files present, no debug code`);
