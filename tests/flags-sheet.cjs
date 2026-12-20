// Contact sheet of every flag in public/flags.js at three sizes, rendered to PNG with headless Edge.
// Usage: node tests/flags-sheet.cjs <out.html> [--per 40] [--no-png] [--only LB,AE]
// Writes <out>-1.html, <out>-2.html ... (40 flags each) and a .png beside each. Nothing opens on screen.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const os = require('os');
const { execFileSync } = require('child_process');
const { findEdge, OFFLINE } = require('./edge.cjs');

const args = process.argv.slice(2);
const out = args.find((a) => !a.startsWith('--') && !/^\d+$/.test(a) && !/^[A-Z,]+$/.test(a));
if (!out) { console.error('Usage: node tests/flags-sheet.cjs <out.html> [--per 40] [--no-png] [--only LB,AE]'); process.exit(1); }
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const per = +opt('--per', 40);
const only = opt('--only', '');

const win = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'flags.js'), 'utf8'), { window: win, Math, String, Object });
const F = win.LLFlags;
const codes = only ? only.split(',') : F.list();

// Sanity checks on the output format.
const bad = [];
for (const cc of F.list()) {
  for (const [w, h] of [[4, 4], [21, 14], [54, 36], [300, 32], [900, 60], [20, 40]]) {
    const s = F.svg(cc, w, h);
    if (!s || /NaN|undefined|Infinity|\sid=|clip-path|<use|<defs|Gradient|<svg/.test(s)) { bad.push(cc + ' ' + w + 'x' + h); break; }
  }
}
if (F.svg('ZZ', 10, 10) !== '' || F.has('ZZ')) bad.push('unknown code not rejected');
const size = fs.statSync(path.join(__dirname, '..', 'public', 'flags.js')).size;
console.log(`flags.js ${(size / 1024).toFixed(1)} KB, ${F.list().length} codes` + (bad.length ? `, PROBLEMS: ${bad.join('; ')}` : ', format OK'));

const SIZES = [[54, 36], [300, 32], [900, 60]];
let clip = 0;
function cell(cc, w, h) {
  const id = 'k' + clip++;
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><clipPath id="${id}"><rect width="${w}" height="${h}" rx="6"/></clipPath><g clip-path="url(#${id})"><g transform="translate(0 0)">${F.svg(cc, w, h)}</g></g></svg>`;
}
function page(list, n, total) {
  const rows = list.map((cc) => `<div class="row"><b>${cc}</b>${SIZES.map(([w, h]) => cell(cc, w, h)).join('')}</div>`).join('\n');
  return `<!doctype html><meta charset="utf-8"><title>Flags ${n}/${total}</title><style>
body{margin:12px;background:#e9e7e2;font:600 13px system-ui,sans-serif;color:#222}
.row{display:flex;align-items:center;gap:10px;height:68px}b{width:28px}svg{flex:none}
</style>${rows}`;
}

let edge = null;
try { edge = findEdge(); } catch { /* no Edge: the HTML sheets only */ }
const base = out.replace(/\.html?$/i, '');
const total = Math.ceil(codes.length / per);
const profiles = [];
for (let i = 0; i < total; i++) {
  const list = codes.slice(i * per, (i + 1) * per);
  const html = `${base}-${i + 1}.html`;
  fs.mkdirSync(path.dirname(path.resolve(html)), { recursive: true });
  fs.writeFileSync(html, page(list, i + 1, total));
  if (args.includes('--no-png') || !edge) continue;
  const png = `${base}-${i + 1}.png`;
  const height = 24 + list.length * 68;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'llflags-edge-')); // a fresh profile per run so each Edge exits on its own
  profiles.push(profile);
  execFileSync(edge, [...OFFLINE, '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--mute-audio',
    `--user-data-dir=${profile}`, `--window-size=1400,${height}`, `--screenshot=${path.resolve(png)}`, 'file:///' + path.resolve(html).replace(/\\/g, '/')], { stdio: 'ignore', windowsHide: true, timeout: 60000 });
  console.log(png);
}
if (!edge) console.log('Edge not found: HTML sheets only.');
for (const p of profiles) try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) { /* Edge may still hold a file */ }
process.exit(bad.length ? 1 : 0);
