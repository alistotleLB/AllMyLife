#!/usr/bin/env node
/*
 * The page area of the Documents side (public/docpages.js) under the app's real security policy: every kind of PDF is
 * shown or refused in words, a late answer never shows, 500 pages take no more memory than five, nothing in a file
 * runs or is fetched, keys and zoom keep the place, a place given back is the same place, no length of document is too
 * much for the browser, and pictures, words and sheets show too.
 *   node tests/doc-pages.cjs [--shots <folder>]
 *   node tests/doc-pages.cjs --without late | memory     takes that guard out: the check must then fail
 *   node tests/doc-pages.cjs --only <part> [--viewer <file>]   one part (see PARTS), and with another docpages.js
 *
 * The documents are made here (tools/make-documents.cjs); the Arabic one is printed by the test browser itself.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const M = require('../tools/make-documents.cjs');
const { open, connect, sleep } = require('./browser.cjs');

const ROOT = path.join(__dirname, '..');
const expect = (c, m) => { if (!c) throw new Error(m); };

// ─── a small server: the viewer, the documents, and the policy exactly as server.js has it ───
const SERVER = `'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const PUBLIC = ${JSON.stringify(path.join(ROOT, 'public'))};
const source = fs.readFileSync(${JSON.stringify(path.join(ROOT, 'server.js'))}, 'utf8');
const CSP = eval(/const CSP = (\\[[\\s\\S]*?\\]\\.join\\('; '\\));/.exec(source)[1]);
if (!/script-src 'self'(;|$)/.test(CSP)) throw new Error('the policy of server.js was not found, or is a looser one');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif' };
const GUARDS = {
  late: [/const dead = \\(\\) => signal\\.aborted;/, 'const dead = () => false;'],
  memory: [/for \\(const i of \\[\\.\\.\\.nodes\\.keys\\(\\)\\]\\) if \\(i < keepFrom \\|\\| i > keepTo\\) drop\\(i\\);/, ''],
};
const log = [];
http.createServer(async (req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/log') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(log)); }
  log.push(p);
  const slow = /^\\/slow\\/(\\d+)(\\/.*)/.exec(p);
  if (slow) { await new Promise((r) => setTimeout(r, Number(slow[1]))); p = slow[2]; }
  const file = p === '/docpages.js' && process.env.DOCPAGES_VIEWER ? process.env.DOCPAGES_VIEWER : p.startsWith('/d/') ? path.join(__dirname, 'd', path.basename(p)) : p === '/' ? path.join(__dirname, 'index.html') : p === '/page.js' ? path.join(__dirname, 'page.js') : path.join(PUBLIC, p);
  const head = { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': CSP, 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes' };
  let size;
  try { size = fs.statSync(file).size; } catch { res.writeHead(404); return res.end(); }
  const guard = p === '/docpages.js' && GUARDS[process.env.DOCPAGES_WITHOUT];
  if (guard) {
    const js = fs.readFileSync(file, 'utf8');
    if (!guard[0].test(js)) throw new Error('that guard is not in docpages.js any more');
    res.writeHead(200, head);
    return res.end(js.replace(...guard));
  }
  const r = /^bytes=(\\d+)-(\\d*)$/.exec(req.headers.range || '');
  const from = r ? Number(r[1]) : 0;
  const to = r && r[2] ? Math.min(Number(r[2]), size - 1) : size - 1;
  res.writeHead(r ? 206 : 200, { ...head, 'Content-Length': to - from + 1, ...(r ? { 'Content-Range': 'bytes ' + from + '-' + to + '/' + size } : {}) });
  if (req.method === 'HEAD' || to < from) return res.end();
  fs.createReadStream(file, { start: from, end: to }).on('error', () => res.destroy()).pipe(res);
}).listen(Number(process.env.ALLMYLIFE_PORT), '127.0.0.1', () => console.log('AllMyLife is running'));
`;
const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Pages</title><link rel="stylesheet" href="/styles.css">
<style>html, body { height: 100%; margin: 0; overflow: hidden; } #box { height: 100%; }</style>
<button id="addBtn" hidden></button><div id="box"></div><script src="/page.js"></script><script src="/docpages.js"></script></html>`;
// What the checks use inside the page. It counts every canvas and worker ever made, also those no longer on the page.
const PAGE_JS = `'use strict';
const canvases = []; const workers = new Set();
// What was tried by itself, kept when the page loads again: that must not wipe out what a file did.
const did = JSON.parse(sessionStorage.did || '[]');
const caught = (what) => { did.push(what); sessionStorage.did = JSON.stringify(did); };
const make = document.createElement.bind(document);
document.createElement = (tag, o) => { const el = make(tag, o); if (String(tag).toLowerCase() === 'canvas') canvases.push(new WeakRef(el)); return el; };
const W = window.Worker;
// What pdf.js asks its worker: how often, and how many answers about words and links are outstanding at once.
// slowly: { action: ms } holds a question back.
const asks = { sent: {}, open: new Set(), most: 0 }; let slowly = {};
window.Worker = class extends W {
  constructor(...a) {
    super(...a); workers.add(this);
    this.addEventListener('message', ({ data: m }) => { if (m && (m.callback || m.stream === 3 || m.stream === 5)) asks.open.delete(m.targetName + (m.callback ? ' c' + m.callbackId : ' s' + m.streamId)); });
  }
  postMessage(m, t) {
    const id = m && m.sourceName + (m.callbackId ? ' c' + m.callbackId : ' s' + m.streamId);
    if (m && m.action) asks.sent[m.action] = (asks.sent[m.action] || 0) + 1;
    if (m && /^Get(TextContent|Annotations)$/.test(m.action)) { asks.open.add(id); asks.most = Math.max(asks.most, asks.open.size); }
    if (m && m.stream === 1) asks.open.delete(id); // called off
    if (m && slowly[m.action]) setTimeout(() => { if (!m.streamId || asks.open.has(id)) super.postMessage(m, t); }, slowly[m.action]);
    else super.postMessage(m, t);
  }
  terminate() { workers.delete(this); super.terminate(); }
};
for (const k of ['alert', 'confirm', 'prompt', 'open', 'print']) window[k] = () => { caught(k); return null; };
document.addEventListener('securitypolicyviolation', (e) => caught('refused by the policy: ' + e.blockedURI));
window.addEventListener('unhandledrejection', (e) => caught('unhandled: ' + (e.reason && e.reason.message)));
const live = () => { const c = canvases.map((r) => r.deref()).filter((x) => x && x.width * x.height > 90000); return { n: c.length, mp: c.reduce((s, x) => s + x.width * x.height, 0) / 1e6 }; };
const box = document.getElementById('box');
function show(name, o = {}) {
  return new Promise((done) => {
    const t = performance.now();
    const rec = window.rec = { name, states: [], pages: [], links: [], state: '', ms: 0 };
    const src = o.src || { kind: 'pdf', url: (o.slow ? '/slow/' + o.slow : '') + '/d/' + encodeURIComponent(name), name };
    window.h = LLDocPages.open(box, src, { ...o, onPage: (n, of) => rec.pages.push([n, of]), onLink: (u) => rec.links.push(u),
      onState: (s) => { rec.states.push(s); if (s !== 'loading') { rec.state = s; rec.ms = Math.round(performance.now() - t); done(rec); } } });
  });
}
const scroller = () => box.querySelector('.dp-scroll');
const pageEl = (n) => box.querySelector('.dp-page[data-page="' + n + '"]');
const note = () => { const n = box.querySelector('.dp-note'); return n && !n.hidden ? n.innerText : ''; };
// The mean colour of a small patch of a page, by its place on the page (0 to 1), and how much of the page isn't white.
function patch(n, x, y) { const c = pageEl(n).querySelector('canvas'); const s = Math.max(2, Math.round(c.width / 40)); const d = c.getContext('2d').getImageData(Math.round(c.width * x), Math.round(c.height * y), s, s).data; const m = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) m[k] += d[i + k]; return m.map((v) => Math.round(v / (d.length / 4))); }
function ink(n) { const c = pageEl(n).querySelector('canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let k = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 600) k++; return k / (d.length / 4); }
// Is a page on the screen, and how far its top is from the top of the column's window.
function seen(n) { const p = pageEl(n); if (!p) return false; const r = p.getBoundingClientRect(), s = scroller().getBoundingClientRect(); return r.width >= 1 && r.height >= 1 && r.right > s.left && r.left < s.right && r.bottom > s.top && r.top < s.bottom; }
const down = (n) => pageEl(n).getBoundingClientRect().top - scroller().getBoundingClientRect().top;
const order = () => [...box.querySelectorAll('.dp-page')].map((p) => Number(p.dataset.page));
const words = (n) => pageEl(n).querySelector('.dp-text').innerText;
// Where the middle of the screen is, in the document.
function middle() { const s = scroller().getBoundingClientRect(); const y = s.top + s.height / 2; for (const p of box.querySelectorAll('.dp-page')) { const r = p.getBoundingClientRect(); if (r.top <= y && r.bottom >= y) return Number(p.dataset.page) + (y - r.top) / r.height; } return 0; }
`;

// A root for browser.cjs: docs is { name: bytes }, or (dir) => writes them itself (for the big ones).
function makeRoot(docs, extra) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-docpages-'));
  fs.mkdirSync(path.join(root, 'd'));
  fs.writeFileSync(path.join(root, 'server.js'), SERVER);
  fs.writeFileSync(path.join(root, 'index.html'), PAGE);
  fs.writeFileSync(path.join(root, 'page.js'), PAGE_JS);
  for (const [n, b] of Object.entries(docs)) fs.writeFileSync(path.join(root, 'd', n), b);
  if (extra) extra(path.join(root, 'd'));
  return root;
}

// ─── the documents ───
const text = (n) => ({ lines: [{ t: `Page ${n}`, bold: true, size: 20 }, ...Array.from({ length: 30 }, (_, i) => `${n}.${i + 1}  The tenant returns both sets of keys on the last day of the tenancy.`)] });
const scanPage = (kind) => ({ box: [400, 560], image: M.scan(kind) });
const CJK = ['<</Type/Font/Subtype/Type0/BaseFont/SimSun/Encoding/UniGB-UCS2-H/DescendantFonts[[1]R]>>', '<</Type/Font/Subtype/CIDFontType2/BaseFont/SimSun/CIDSystemInfo<</Registry(Adobe)/Ordering(GB1)/Supplement 2>>/DW 1000/FontDescriptor [2]R>>', '<</Type/FontDescriptor/FontName/SimSun/Flags 4/FontBBox[0 -141 1000 859]/ItalicAngle 0/Ascent 859/Descent -141/CapHeight 683/StemV 80>>'];
const type1 = (name) => `<</Type/Font/Subtype/Type1/BaseFont/${name}>>`;
const HOSTILE = "app.alert('ran'); this.submitForm('/d/ran-script'); app.launchURL('/d/ran-script');";

function documents() {
  const plain = M.pdf({ pages: [text(1), text(2), text(3)] });
  const s = plain.toString('latin1');
  const all = {
    'text.pdf': [plain, 'ready'],
    'letter-landscape.pdf': [M.pdf({ box: [792, 612], pages: [text(1)] }), 'ready'],
    'fonts-not-inside.pdf': [M.pdf({
      fonts: { H: type1('Helvetica'), C: type1('Courier-Bold'), S: type1('Symbol'), Z: type1('ZapfDingbats'), K: CJK, A: '<</Type/Font/Subtype/TrueType/BaseFont/Calibri/Encoding/WinAnsiEncoding>>' },
      pages: [{ lines: [{ t: 'Helvetica, by name only', font: 'H', size: 24, at: [60, 760] }, { t: 'Courier bold, by name only', font: 'C', size: 24, at: [60, 660] }, { t: 'abgdp', font: 'S', size: 24, at: [60, 560] }, { t: '4anop', font: 'Z', size: 24, at: [60, 460] }, { hex: '4F604E0D5FD85E265E8465E57528', font: 'K', size: 24, at: [60, 360] }, { t: 'Calibri, by name only', font: 'A', size: 24, at: [60, 260] }] }],
    }), 'ready'],
    'rotated.pdf': [M.pdf({ pages: [{ ...text(1), rotate: 90 }, { ...text(2), rotate: 180 }, { ...text(3), rotate: 270 }] }), 'ready'],
    'a0-and-tiny.pdf': [M.pdf({ pages: [{ box: [2384, 3370], lines: [{ t: 'A0', size: 400, at: [200, 2600] }] }, { box: [72, 100], lines: [{ t: 'tiny', size: 20, at: [15, 50] }] }, text(3)] }), 'ready'],
    'form.pdf': [M.pdf({ pages: [{ lines: [{ t: 'Page 1: application for a library card', bold: true, size: 20 }, { t: 'Name', at: [72, 626] }] }], form: 'Maya Okafor' }), 'ready'],
    'links.pdf': [M.pdf({ pages: [{ lines: [{ t: 'The agency', at: [72, 705] }, { t: 'Go to page 3', at: [72, 655] }], links: [{ rect: [72, 700, 200, 720], url: 'https://example.com/agency' }, { rect: [72, 650, 200, 670], page: 3 }, { rect: [72, 600, 200, 620], url: 'file:///C:/Windows/System32/calc.exe' }, { rect: [72, 550, 200, 570], raw: '/A<</S/Launch/F(calc.exe)>>' }, { rect: [72, 500, 200, 520], url: 'javascript:alert(1)' }, { rect: [72, 450, 200, 470], raw: `/A<</S/JavaScript/JS(${HOSTILE.replace(/[()]/g, '\\$&')})>>` }, { rect: [72, 400, 200, 420], url: 'mailto:agency@example.com' }] }, text(2), text(3)] }), 'ready'],
    'script.pdf': [M.pdf({ pages: [text(1)], script: HOSTILE }), 'ready'],
    'opens-a-page.pdf': [M.pdf({ pages: [text(1)], action: '<</S/URI/URI(/d/ran-action)>>' }), 'ready'],
    'starts-a-program.pdf': [M.pdf({ pages: [text(1)], action: '<</S/Launch/F(calc.exe)/Win<</F(calc.exe)>>>>' }), 'ready'],
    'picture-from-outside.pdf': [M.pdf({ pages: [{ ...text(1), image: { raw: Buffer.from('/d/ran-picture'), w: 10, h: 10, filter: 'DCTDecode/F(/d/ran-picture)/FFilter/DCTDecode' } }] }), 'ready'],
    'owner-password.pdf': [M.pdf({ pages: [text(1)], owner: 'boss' }), 'ready'],
    'password.pdf': [M.pdf({ pages: [text(1)], password: 'secret' }), 'locked'],
    'cut-off.pdf': [plain.subarray(0, Math.round(plain.length * 0.6)), ''],
    'broken-xref.pdf': [Buffer.from(s.replace(/\n\d{10} 00000 n /g, '\n0000000007 00000 n '), 'latin1'), 'ready'],
    'no-xref.pdf': [Buffer.from(s.slice(0, s.lastIndexOf('xref\n0')), 'latin1'), ''],
    'zero-pages.pdf': [M.pdf({ pages: [] }), 'empty'],
    'empty.pdf': [Buffer.alloc(0), 'empty'],
    'words-called.pdf': [Buffer.from('These are only words.\n'.repeat(40)), 'damaged'],
    'zeros.pdf': [Buffer.alloc(200000), 'damaged'],
    'program-called.pdf': [Buffer.concat([Buffer.from('MZ\x90\0'), Buffer.alloc(3000, 7)]), 'damaged'],
    'broken-picture.pdf': [M.pdf({ pages: [{ box: [400, 560], image: { raw: Buffer.alloc(3000, 9), w: 160, h: 224, filter: 'JPXDecode' } }, text(2)] }), 'ready', 'lost'],
  };
  for (const k of ['gray', 'rgb', 'cmyk', 'jpx', 'g4', 'jbig2']) all[`scan-${k}.pdf`] = [M.pdf({ pages: [scanPage(k)] }), 'ready', k];
  return all;
}
const HOSTILE_FILES = ['links.pdf', 'script.pdf', 'opens-a-page.pdf', 'starts-a-program.pdf', 'picture-from-outside.pdf'];
// A GIF of 43 bytes that says how big it is.
const gif = (w, h) => { const b = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAAAAAAALAAAAAABAAEAAAIBRAA7', 'base64'); b.writeUInt16LE(w, 6); b.writeUInt16LE(h, 8); return b; };
// Only the beginnings of a PNG and a JPEG (after a block about something else): Edge refuses pictures this big by itself.
const png = (w, h) => { const b = Buffer.alloc(60); Buffer.from('89504E470D0A1A0A0000000D49484452', 'hex').copy(b); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
const jpg = (w, h) => { const b = Buffer.alloc(20); Buffer.from('FFC0001108', 'hex').copy(b); b.writeUInt16BE(h, 5); b.writeUInt16BE(w, 7); return Buffer.concat([Buffer.from('FFD8FFE1EA60', 'hex'), Buffer.alloc(59998, 0xc0), b]); };
const extra = () => ({
  'short.pdf': M.pdf({ pages: Array.from({ length: 60 }, (_, i) => ({ box: [400, 75], lines: [{ t: String(i + 1), at: [20, 30] }] })) }),
  'mixed.pdf': M.pdf({ pages: Array.from({ length: 40 }, (_, i) => ({ box: [[595, 842], [300, 120], [842, 595], [200, 900]][i % 4], lines: [{ t: String(i + 1), at: [20, 60] }] })) }),
  'tall.pdf': M.pdf({ pages: Array.from({ length: 500 }, (_, i) => ({ box: [595, 14400], lines: [{ t: String(i + 1), size: 60, at: [60, 14300] }] })) }),
  'specks.pdf': M.pdf({ pages: [text(1), { box: [1, 1] }, { box: [500, 1] }, { box: [1, 500] }, text(5)] }),
  'huge.gif': gif(20000, 20000), 'beyond.gif': gif(30000, 30000), 'beyond.png': png(30000, 40000), 'beyond.jpg': jpg(30000, 40000), 'small.gif': gif(300, 200), 'late.gif': gif(300, 200),
});
const many = (n) => M.pdf({ pages: Array.from({ length: n }, (_, i) => ({ ...text(i + 1), ...(i % 10 === 5 ? { image: M.scan('rgb') } : {}), ...(i % 50 === 20 ? { box: [842, 595] } : {}) })) });

const ARABIC = `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><style>body{font:18px/1.9 "Segoe UI",Arial;margin:0}h1{font-size:30px}.s{font-family:"Times New Roman"}p.en{direction:ltr;text-align:left}</style>
<h1>عقد إيجار سكني</h1><p>أُبرم هذا العقد بين المؤجرة هيلينا دوارتي والمستأجرة مايا أوكافور للشقة في شارع الزهور رقم 18، الطابق الثاني، لشبونة.</p>
<p class="s">يبدأ الإيجار في 3 سبتمبر 2018 ويستمر اثني عشر شهرًا، بمبلغ 850 يورو (EUR) كل شهر.</p><p class="en">Signed in Lisbon by Maya Okafor. The office keeps the first copy.</p><p>البريد: maya@example.com والهاتف 555-0100.</p></html>`;
async function printed(b, html) {
  const { frameTree } = await b.cdp('Page.getFrameTree');
  await b.cdp('Page.setDocumentContent', { frameId: frameTree.frame.id, html });
  await sleep(200);
  const { data } = await b.cdp('Page.printToPDF', { printBackground: true, paperWidth: 8.27, paperHeight: 11.69 });
  return Buffer.from(data, 'base64');
}

// Is a scan the right way up, in its colours? (the black block top left, the red one top right, white below right)
async function upright(b, kind) {
  const [tl, tr, br] = JSON.parse(await b.ev('JSON.stringify([patch(1, .2, .13), patch(1, .72, .13), patch(1, .93, .93)])'));
  const dark = (c) => c.every((v) => v < 60);
  const light = (c) => c.every((v) => v > 225);
  expect(dark(tl) && light(br), `${kind}: the scan is not the right way up, or its colours are turned round: ${tl} / ${br}`);
  if (kind === 'rgb' || kind === 'cmyk' || kind === 'jpx') expect(tr[0] > 130 && tr[1] < 90 && tr[2] < 90, `${kind}: the red block is ${tr}`);
  else if (kind !== 'gray') expect(light(tr), `${kind}: there is something top right: ${tr}`);
}

// Nothing ran, and nothing was fetched but the viewer's own files and the documents asked for ("only": this one alone).
async function quiet(b, only) {
  const did = await b.ev('did.join("; ")');
  expect(!did, `${only || 'the page'} did something by itself: ${did}`);
  const log = JSON.parse(await b.ev('fetch("/log").then((r) => r.text())'));
  const odd = log.filter((p) => !/^\/($|page\.js$|docpages\.js$|styles\.css$|favicon\.ico$|pdfjs\/|(slow\/\d+\/)?d\/)/.test(p) || /ran-/.test(p));
  if (only) odd.push(...log.slice(b.logged || 0).filter((p) => p.startsWith('/d/') && p !== `/d/${only}`));
  b.logged = log.length;
  expect(!odd.length, `fetched by ${only || 'a document'}: ${odd.join(', ')}`);
  expect(!log.some((p) => /\.wasm$/.test(p)), 'a WebAssembly decoder was asked for');
}

const PARTS = { kinds, arabic, links, keysAndZoom, places, sizes, others, lateAnswers, memory };
async function check({ shots, without, only, viewer } = {}) {
  const docs = documents();
  const root = makeRoot({ ...Object.fromEntries(Object.entries(docs).map(([n, d]) => [n, d[0]])), ...extra(), 'many.pdf': many(500) });
  let b;
  try {
    const debugPort = await new Promise((done) => { const n = require('net').createServer().listen(0, '127.0.0.1', () => { const { port } = n.address(); n.close(() => done(port)); }); });
    b = await open({ root, debugPort, width: 760, height: 860, env: { ...(without ? { DOCPAGES_WITHOUT: without } : {}), ...(viewer ? { DOCPAGES_VIEWER: path.resolve(viewer) } : {}) } });
    b.debugPort = debugPort;
    const shot = async (n) => { if (shots) await b.shot(path.join(shots, `docpages-${n}.png`)); };
    const show = async (n, o = {}) => JSON.parse(await b.ev(`show(${JSON.stringify(n)}, ${JSON.stringify(o)}).then(JSON.stringify)`));
    for (const [name, part] of Object.entries(PARTS)) {
      if (only ? only !== name : without && !{ late: 'lateAnswers', memory: 'memory' }[without].includes(name)) continue;
      await part(b, show, shot, { docs, root });
    }
    await quiet(b);
    expect(!b.errors.length, `errors on the page: ${b.errors.join('; ')}`);
  } finally {
    if (b) await b.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

async function kinds(b, show, shot, { docs }) {
  for (const [name, [, want, kind]] of Object.entries(docs)) {
    const hostile = HOSTILE_FILES.includes(name);
    if (hostile) await quiet(b);
    const r = await show(name);
    if (hostile) { await sleep(400); await quiet(b, name); }
    if (want) expect(r.state === want, `${name}: ${r.state} instead of ${want}`);
    expect(r.ms < 15000, `${name} took ${r.ms} ms`);
    if (r.state !== 'ready') {
      expect((await b.ev('note()')).length > 10 && !(await b.ev('box.querySelectorAll(".dp-page").length')), `${name}: refused without words`);
      continue;
    }
    if (kind === 'lost') expect(await b.ev('!!box.querySelector(".dp-lost")'), `${name}: a picture is missing and nothing says so`);
    else {
      expect(await b.ev('!box.querySelector(".dp-lost, .dp-bad")'), `${name}: a part is missing`);
      expect((await b.ev('ink(1)')) > 0.0001, `${name}: shown, but the page is empty`);
    }
    if (kind && kind !== 'lost') await upright(b, kind);
    if (name === 'fonts-not-inside.pdf') {
      // A strip of the page for every font: each has drawn something.
      const strips = JSON.parse(await b.ev(`(() => { const c = pageEl(1).querySelector('canvas'); const x = c.getContext('2d'); return JSON.stringify([760, 660, 560, 460, 360, 260].map((y) => { const d = x.getImageData(0, Math.round(c.height * (1 - (y + 24) / 842)), c.width, Math.round(c.height * 34 / 842)).data; let k = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 128) k++; return k; })); })()`));
      expect(strips.every((k) => k > 60), `a font drew nothing: ${strips}`);
      await shot('fonts');
    }
    if (name === 'a0-and-tiny.pdf') {
      await b.waitFor('box.querySelectorAll(".dp-page").length >= 2');
      await b.ev('h.goTo(2)');
      await b.waitFor('pageEl(2).classList.contains("drawn")');
      expect((await b.ev('ink(2)')) > 0.001, 'the tiny page is empty');
      expect((await b.ev('live().mp')) < 40, 'the A0 page takes too much memory');
    }
    if (name === 'form.pdf') {
      expect(!(await b.ev('box.querySelectorAll("input, textarea, select").length')), 'a form can be filled in');
      await shot('form');
    }
  }
  const r = await show('nothing-here.pdf');
  expect(r.state === 'cant-reach', `a missing file: ${r.state}`);
  await shot('cant-reach');
}

// The lines that are put in reading order, as the viewer has them: a long line must not hold up the whole app.
async function arabic(b, show, shot, { root }) {
  const js = (await b.ev('fetch("/docpages.js").then((r) => r.text())')).replace(/\r\n/g, '\n');
  const asRead = new Function(`${js.slice(js.indexOf('  const isRtl ='), js.indexOf('  /*\n   * Selecting words'))}; return asRead;`)();
  const line = Array.from({ length: 40000 }, (_, i) => ({ str: i % 2 ? ' ' : 'بتث'[(i / 2) % 3], dir: 'ltr', transform: [10, 0, 0, 10, i * 5, 0], width: 5, height: 10, fontName: 'f', hasEOL: i === 39999 }));
  const t = Date.now();
  const read = asRead(line).map((x) => x.str).join('');
  expect(Date.now() - t < 1000, `a line of 40,000 Arabic pieces took ${Date.now() - t} ms`);
  expect(read === line.map((x) => x.str).reverse().join(''), 'a long Arabic line is in the wrong order');

  fs.writeFileSync(path.join(root, 'd', 'arabic.pdf'), await printed(b, ARABIC));
  await b.reload();
  const r = await show('arabic.pdf');
  expect(r.state === 'ready', `Arabic: ${r.state}`);
  await b.waitFor('!!pageEl(1).querySelector(".dp-end")');
  const words = await b.ev('getSelection().selectAllChildren(pageEl(1).querySelector(".dp-text")), (() => { const e = new ClipboardEvent("copy", { clipboardData: new DataTransfer(), bubbles: true, cancelable: true }); pageEl(1).dispatchEvent(e); return e.clipboardData.getData("text/plain"); })()');
  for (const w of ['عقد إيجار سكني', 'مايا أوكافور', 'سبتمبر 2018', 'Signed in Lisbon by Maya Okafor']) expect(words.includes(w), `“${w}” isn't in what is copied: ${words}`);
  expect(words.indexOf('مايا أوكافور') < words.indexOf('سبتمبر 2018') && words.includes('(EUR)'), `the lines are in the wrong order: ${words}`);
  // Selected with the mouse, from the first word of one line (on the right) into the next one, at two zooms.
  for (const zoomed of [false, true]) {
    if (zoomed) { await b.ev('h.zoomIn(); h.zoomIn()'); await sleep(700); await b.ev('scroller().scrollLeft = 9999; 1'); }
    const spot = async (y, x) => JSON.parse(await b.ev(`(() => { const r = pageEl(1).getBoundingClientRect(); return JSON.stringify({ x: Math.min(r.left + r.width * ${x}, innerWidth - 20), y: r.top + r.height * ${y} }); })()`));
    const lines = JSON.parse(await b.ev(`(() => { const p = pageEl(1).getBoundingClientRect(); const all = [...pageEl(1).querySelectorAll('.dp-text span')].map((x) => x.getBoundingClientRect()); const right = all.filter((r) => (r.right - p.left) / p.width > 0.9); const ys = [...new Set(right.map((r) => Math.round((((r.top + r.bottom) / 2 - p.top) / p.height) * 100) / 100))]; return JSON.stringify(ys.sort()); })()`));
    await b.ev('getSelection().removeAllRanges()'); // (a press on selected words would drag them)
    await b.drag(await spot(lines[0], 0.948), await spot(lines[0], 0.68), 30);
    const one = await b.ev('getSelection().toString().normalize("NFKC")');
    expect(one.trim() === 'عقد إيجار سكني', `selected with the mouse${zoomed ? ', zoomed in' : ''}: “${one}”`);
    if (!zoomed) await shot('arabic-selected');
  }
  await b.ev('getSelection().removeAllRanges(); h.fitWidth()');
  await sleep(600);
  await shot('arabic');
}

async function links(b, show) {
  await show('links.pdf');
  await b.waitFor('pageEl(1).querySelectorAll(".dp-links button").length >= 3');
  await sleep(200);
  const n = await b.ev('pageEl(1).querySelectorAll(".dp-links button").length');
  expect(n === 3, `${n} links instead of 3 (a web address, a place, an e-mail; no file, program or script)`);
  await b.click('.dp-links button:nth-child(1)');
  expect((await b.ev('rec.links.join()')) === 'https://example.com/agency', 'the caller was not asked about the link');
  await b.click('.dp-links button:nth-child(2)');
  await b.waitFor('rec.pages.at(-1)[0] === 3');
  // A place that takes long to find doesn't take back somebody who has gone on meanwhile, by a button or by scrolling.
  for (const on of ['h.goTo(2)', 'scroller().scrollTop = pageEl(2).offsetTop + 60']) {
    await b.ev('h.goTo(1); slowly = { GetPageIndex: 500 }; 1');
    await b.waitFor('pageEl(1).querySelectorAll(".dp-links button").length === 3');
    await b.ev(`pageEl(1).querySelectorAll('.dp-links button')[1].click(); ${on}; 1`);
    await sleep(800);
    expect((await b.ev('rec.pages.at(-1)[0]')) === 2, `a slow link went back to page ${await b.ev('rec.pages.at(-1)[0]')} (${on})`);
  }
  await b.ev('slowly = {}; 1');
  // The focus was on a link of a page that is let go: the keys still work.
  await b.ev('h.goTo(1)');
  await b.waitFor('pageEl(1).querySelectorAll(".dp-links button").length === 3');
  await b.ev('pageEl(1).querySelector(".dp-links button").focus(); box.style.height = "400px"; h.goTo(3)');
  await b.waitFor('!pageEl(1)');
  expect(await b.ev('document.activeElement === scroller()'), 'the focus is lost with the page it was on');
  await b.ev('box.style.height = ""; h.goTo(1)');
  await b.waitFor('pageEl(1).querySelectorAll(".dp-links button").length === 3');
  await b.ev('pageEl(1).querySelector(".dp-links button").focus(); h.zoomIn()');
  await sleep(500);
  expect(await b.ev('scroller().contains(document.activeElement)'), 'the focus is lost when a page is drawn again');
  // Without somebody to ask there are no web links.
  await b.ev('LLDocPages.open(box, { kind: "pdf", url: "/d/links.pdf" }, {}); 1');
  await b.waitFor('pageEl(1)?.querySelector(".dp-links button")');
  await sleep(200);
  expect((await b.ev('pageEl(1).querySelectorAll(".dp-links button").length')) === 1, 'a web link without somebody to ask');
}

async function keysAndZoom(b, show, shot) {
  await show('many.pdf', { page: 200 });
  expect((await b.ev('rec.pages.at(-1).join()')) === '200,500', 'it opens at the page asked for');
  await sleep(900); // (every page has been measured by now)
  expect((await b.ev('rec.pages.at(-1).join()')) === '200,500', 'the page moved while the others were measured');
  expect(Math.abs((await b.ev('pageEl(200).getBoundingClientRect().top - scroller().getBoundingClientRect().top')) - 8) < 2, 'page 200 is not at the top');
  await b.ev('scroller().focus(); scroller().scrollTop += 500');
  await sleep(200);
  const mid = await b.ev('middle()');
  const zoom = async (f) => { await b.ev(`h.${f}()`); await sleep(300); };
  for (const f of ['zoomIn', 'zoomIn', 'zoomIn', 'zoomOut', 'zoomOut', 'zoomOut', 'zoomOut', 'fitWidth']) await zoom(f);
  const back = await b.ev('middle()');
  expect(Math.abs(back - mid) < 0.02, `zooming in and out moved the page: ${mid} to ${back}`);
  await zoom('zoomIn');
  expect(/^\d+%$/.test(await b.ev('h.zoomText()')), 'the zoom in words');
  await b.waitFor('pageEl(200).classList.contains("drawn")');
  const sharp = await b.ev('(() => { const c = pageEl(200).querySelector("canvas"); return c.width / (c.getBoundingClientRect().width * devicePixelRatio); })()');
  expect(Math.abs(sharp - 1) < 0.01, `the page is drawn at ${sharp} of the screen's sharpness`);
  // Moved to a screen twice as sharp: drawn again, twice as fine, in the same place.
  const here = await b.ev('middle()');
  const screen = (deviceScaleFactor) => b.cdp('Emulation.setDeviceMetricsOverride', { width: 760, height: 860, deviceScaleFactor, mobile: false });
  await screen(2);
  await b.cdp('Page.captureScreenshot', { format: 'jpeg' }); // (a window nobody sees hears of its screen only when a picture of it is made)
  await b.waitFor('(() => { const c = pageEl(200).querySelector("canvas"); return devicePixelRatio === 2 && Math.abs(c.width / c.getBoundingClientRect().width - 2) < 0.02; })()').catch(() => { throw new Error('on a sharper screen the page stays coarse'); });
  expect(Math.abs((await b.ev('middle()')) - here) < 0.02, 'a sharper screen moved the page');
  await screen(1);
  await sleep(400);
  const place = await b.ev('JSON.stringify(h.place())');
  const top = await b.ev('scroller().scrollTop');
  await show('text.pdf');
  await show('many.pdf', { place: JSON.parse(place) });
  await sleep(900);
  const same = JSON.parse(await b.ev('JSON.stringify(h.place())'));
  const p = JSON.parse(place);
  expect(same.page === p.page && Math.abs(same.at - p.at) < 0.01 && same.zoom === p.zoom, `the place wasn't kept: ${place} became ${JSON.stringify(same)} (${top})`);
  await b.ev('h.fitWidth(); scroller().focus()');
  const y0 = await b.ev('scroller().scrollTop');
  await b.key('PageDown');
  const y1 = await b.ev('scroller().scrollTop');
  expect(y1 > y0 + 500 && y1 < y0 + 860, `Page Down went ${y1 - y0}`);
  await b.key('PageUp');
  expect(Math.abs((await b.ev('scroller().scrollTop')) - y0) < 2, 'Page Up goes back');
  await b.key('End');
  await b.waitFor('rec.pages.at(-1)[0] === 500 && pageEl(500).classList.contains("drawn")');
  await b.key('Home');
  await b.waitFor('rec.pages.at(-1)[0] === 1 && pageEl(1).classList.contains("drawn")');
  await b.ev('h.goTo(499)');
  await b.waitFor('rec.pages.at(-1)[0] === 499 && pageEl(499).classList.contains("drawn")');
  await b.ev('h.goTo(9999)');
  await b.waitFor('rec.pages.at(-1)[0] === 500');
  // A narrower box: still fit, still the same page.
  await b.ev('h.goTo(300); box.style.width = "420px"; 1');
  await sleep(400);
  expect((await b.ev('rec.pages.at(-1)[0]')) === 300 && (await b.ev('pageEl(300).getBoundingClientRect().width')) <= 420, 'a narrower box');
  await shot('narrow');
  await b.ev('box.style.width = ""; 1');
}

// A place given back is the same place, to the pixel, on short pages and long ones, up, down and across.
async function places(b, show) {
  const at = async () => JSON.parse(await b.ev('JSON.stringify({ top: scroller().scrollTop, left: scroller().scrollLeft, page: rec.pages.at(-1)[0], place: h.place() })'));
  for (const [name, zoom, top, left] of [['short.pdf', 1, 1150, 0], ['short.pdf', 0.25, 333, 0], ['short.pdf', 1, 1e6, 0], ['mixed.pdf', 1, 9137, 90], ['mixed.pdf', 'fit', 15001, 0], ['mixed.pdf', 1, 1e6, 140], ['mixed.pdf', 2.5, 20011, 700], ['many.pdf', 1.5, 40321, 210]]) {
    await show(name, { zoom });
    await sleep(name === 'many.pdf' ? 700 : 300); // (every page has been measured by then)
    await b.ev(`scroller().scrollTop = ${top}; scroller().scrollLeft = ${left}; 1`);
    await sleep(80);
    const was = await at();
    for (let again = 0; again < (top === 9137 ? 2 : 1); again++) { // kept, given back, and that once more
      await show(name, { place: again ? (await at()).place : was.place });
      await sleep(name === 'many.pdf' ? 700 : 300);
      const is = await at();
      expect(Math.abs(is.top - was.top) < 1.5 && Math.abs(is.left - was.left) < 1.5 && is.page === was.page, `${name} at ${zoom}: ${JSON.stringify(was)} became ${JSON.stringify(is)}`);
    }
  }
  // Places as they were kept before, and nonsense.
  await show('many.pdf', { place: { page: 3, at: 0.4, zoom: 1 } });
  expect(Math.abs((await b.ev('down(3) / pageEl(3).offsetHeight')) + 0.4) < 0.01, 'an older place: 40% down page 3');
  await show('many.pdf', { place: { page: 3, at: -0.25, zoom: 1 } });
  expect(Math.abs((await b.ev('down(3) / pageEl(3).offsetHeight')) - 0.25) < 0.01, 'an older place: above page 3');
  const r = await show('many.pdf', { place: { page: 7, from: 1e9, at: 'x', gap: null, x: {} } });
  expect(r.state === 'ready' && (await b.ev('h.place().page')) === 7, 'a damaged place');
  // In the order of the pages, also when they come in from below.
  await b.ev('h.goTo(200)');
  await sleep(150);
  for (let i = 0; i < 6; i++) {
    await b.ev('scroller().scrollTop -= 700; 1');
    await sleep(80);
    const o = JSON.parse(await b.ev('JSON.stringify(order())'));
    expect(o.length > 1 && o.every((n, k) => !k || n > o[k - 1]), `the pages are read in the order ${o}`);
  }
}

// Pages narrower than the widest, a column longer than the browser can lay out, and pages that round to nothing.
async function sizes(b, show) {
  await show('a0-and-tiny.pdf', { zoom: 1 });
  await sleep(300);
  await b.ev('h.goTo(2)');
  expect(await b.ev('seen(2)'), 'the page gone to is beside the screen');
  await show('a0-and-tiny.pdf', { zoom: 1, page: 2 });
  await sleep(300);
  expect(await b.ev('seen(2)'), 'the page it opens at is beside the screen');

  await show('tall.pdf', { zoom: 4 });
  await sleep(900);
  for (const n of [500, 499, 251]) {
    await b.ev(`h.goTo(${n})`);
    await sleep(150);
    expect(await b.ev(`seen(${n}) && Math.abs(down(${n}) - 8) < 2`), `page ${n} of a very long document can't be reached`);
  }
  expect((await b.ev('scroller().scrollHeight')) < 16.1e6, 'the column is longer than the browser can lay out exactly');
  const said = await b.ev('h.zoomText()');
  expect(parseInt(said, 10) < 400, `it says ${said}`);
  await b.ev('h.zoomOut()');
  await sleep(200);
  expect(parseInt(await b.ev('h.zoomText()'), 10) < parseInt(said, 10) && (await b.ev('rec.pages.at(-1)[0]')) === 251, 'a very long document: zooming out');

  await show('specks.pdf', { zoom: 0.25 });
  await sleep(300);
  for (const n of [2, 3, 4]) expect(await b.ev(`pageEl(${n}).offsetWidth >= 1 && pageEl(${n}).offsetHeight >= 1`), `page ${n} has no size`);
  await b.ev('box.style.height = "100px"; h.goTo(3)');
  await sleep(200);
  await b.ev('h.zoomIn()');
  await sleep(300);
  expect((await b.ev('rec.pages.at(-1)[0]')) === 3 && (await b.ev('seen(3)')), `zooming in on a speck of a page went to page ${await b.ev('rec.pages.at(-1)[0]')}`);
  await b.ev('box.style.height = ""; 1');
}

async function others(b, show, shot) {
  const src = async (s, o = {}) => show('', { ...o, src: s });
  // A picture: a PDF scan's own JPEG.
  const jpeg = `data:image/jpeg;base64,${M.scan('rgb').raw.toString('base64')}`;
  let r = await src({ kind: 'picture', url: jpeg, name: 'Scan' });
  expect(r.state === 'ready' && (await b.ev('pageEl(1).querySelector("img").naturalWidth')) === 160, `a picture: ${r.state}`);
  r = await src({ kind: 'picture', url: '/d/nothing.jpg', name: 'Scan' });
  expect(r.state === 'cant-reach', `a missing picture: ${r.state}`);
  r = await src({ kind: 'picture', url: '/d/words-called.pdf', name: 'Scan' });
  expect(r.state === 'damaged', `a broken picture: ${r.state}`);
  r = await src({ kind: 'picture', url: '/d/small.gif', name: 'Small' });
  expect(r.state === 'ready', `a small picture: ${r.state}`);
  for (const name of ['huge.gif', 'beyond.gif', 'beyond.png', 'beyond.jpg']) {
    r = await src({ kind: 'picture', url: `/d/${name}`, name });
    expect(r.state === 'too-big' && !(await b.ev('box.querySelectorAll("img").length')), `${name}, 400 million pixels or more: ${r.state}`);
  }
  // Closed at once: it isn't even asked for.
  await b.ev('LLDocPages.open(box, { kind: "picture", url: "/d/late.gif", name: "Late" }).close()');
  await sleep(250);
  expect(!(await b.ev('fetch("/log").then((r) => r.text())')).includes('late.gif'), 'a picture is fetched after it was closed');
  r = await src({ kind: 'text', name: 'Letter', text: 'حبيبتي مايا،\nوصلتني رسالتك يوم الخميس.\nLisbon, 12 June 2008', more: true });
  expect(r.state === 'ready' && (await b.ev('getComputedStyle(box.querySelector(".dp-words > div")).textAlign')) === 'right', 'an Arabic letter reads from the right');
  await shot('arabic-text');
  r = await src({ kind: 'text', name: 'Nothing', text: ' \n' });
  expect(r.state === 'empty', `a text file with nothing in it: ${r.state}`);
  r = await src({ kind: 'text', name: 'Tricky', text: '<img src=/d/ran-text onerror=alert(1)><script>alert(1)</script>' });
  expect(!(await b.ev('box.querySelectorAll("img, script").length')), 'words became a page');
  r = await src({ kind: 'view', name: 'Budget', view: { kind: 'table', rtl: false, name: 'Budget', rows: [['Item', 'Cost'], ['Van and two movers', '350'], ['Rent', '1,200.50'], ['Share', '18%'], ['Paid', '2024-02-24']], more: true } });
  expect((await b.ev('box.innerText')).includes('Preview, not the exact page') && (await b.ev('box.querySelectorAll("td.n").length')) === 4, 'a table');
  await shot('table');
  r = await src({ kind: 'view', name: 'Speech', view: { kind: 'text', rtl: false, more: false, paras: [{ t: 'Speech for Grandma’s 80th', h: 1 }, { t: 'Good evening, everyone. For those I haven’t met, I am Maya, the one who broke the blue teapot and let my cousin take the blame.' }, { t: 'Things to mention', h: 2 }, { t: 'The summer of the leaking roof', li: true }, { t: 'Her first phone call', li: true }, { t: 'Item Cost', row: ['Item', 'Cost'], rtl: false }, { t: 'مرحبا بالعالم', rtl: true }] } });
  await shot('word');
  await b.ev('h.zoomIn(); h.zoomIn()');
  expect((await b.ev('h.zoomText()')) === '125%', 'words zoom too');
  r = await src({ kind: 'view', name: 'Talk', view: { kind: 'slide', title: 'Drawing cities', paras: [{ t: 'Five years of sketchbooks', li: true }, { t: 'Maya Okafor, October 2019' }], more: true } });
  await shot('slide');
  r = await src({ kind: 'none', name: 'Old letter.doc', words: 'Word document' });
  expect(r.state === 'ready' && (await b.ev('box.innerText')).includes('Word document'), 'a plain page');
  await shot('none');
  await show('password.pdf');
  await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await shot('locked-dark');
  await show('text.pdf');
  await shot('dark');
  await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
}

async function lateAnswers(b, show) {
  await show('text.pdf');
  // The first one's answer comes long after the second is on screen.
  await b.ev('show("password.pdf", { slow: 700 }); window.first = rec; 1');
  await sleep(300);
  expect((await b.ev('first.states.join()')) === 'loading' && (await b.ev('note()')) === 'Opening…', 'it says that it is opening');
  let r = await show('form.pdf');
  expect(r.state === 'ready' && !r.states.includes('loading'), `the second: ${r.states}`);
  await sleep(1800);
  expect((await b.ev('first.states.join()')) === 'loading', `the first document answered after it was replaced: ${await b.ev('first.states.join()')}`);
  expect((await b.ev('box.querySelectorAll(".dp").length')) === 1 && !(await b.ev('note()')) && (await b.ev('words(1)')).includes('Page 1'), 'the first shows over the second');
  // Closed at every moment of opening: no worker, page or canvas stays behind.
  for (const wait of [0, 15, 40, 80, 150, 300]) {
    await b.ev(`show("many.pdf", { slow: 40 }); window.first = rec; new Promise((r) => setTimeout(() => { h.close(); window.said = first.states.length + first.pages.length; r(1); }, ${wait}))`);
    await sleep(150);
    expect((await b.ev('first.states.length + first.pages.length - said')) === 0, `closed after ${wait} ms, it still answers`);
  }
  await b.ev('h.close(); 1');
  await b.waitFor('workers.size === 0', 4000).catch(() => { throw new Error('a worker stays behind after closing'); });
  expect(!(await b.ev('box.children.length')) && !(await b.ev('live().n')), 'pages or canvases stay behind after closing');
  // Ten documents one after the other, faster than any of them opens.
  await b.ev('for (let i = 0; i < 10; i++) show(i % 2 ? "text.pdf" : "many.pdf"); show("form.pdf").then(() => 1)');
  await b.waitFor('workers.size === 1', 4000).catch(() => { throw new Error('the workers of the documents before stay'); });
}

async function memory(b, show) {
  await show('many.pdf');
  await sleep(500);
  const most = JSON.parse(await b.ev(`(async () => {
    const s = scroller(); const m = { n: 0, mp: 0, nodes: 0 };
    const look = () => { const l = live(); m.n = Math.max(m.n, l.n); m.mp = Math.max(m.mp, l.mp); m.nodes = Math.max(m.nodes, box.querySelectorAll('.dp-page').length); };
    const rest = (ms) => new Promise((r) => setTimeout(r, ms));
    for (let i = 0; i < 60; i++) { s.scrollTop += s.clientHeight * 0.9; await rest(40); look(); }          // reading on
    for (let i = 0; i <= 100; i++) { s.scrollTop = (s.scrollHeight * i) / 100; await rest(25); look(); }     // dragging the bar
    for (const n of [1, 250, 499, 3, 400]) { h.goTo(n); await rest(250); look(); }
    m.shown = pageEl(400).classList.contains('drawn');
    return JSON.stringify(m);
  })()`));
  expect(most.n <= 6 && most.nodes <= 6 && most.mp < 12, `scrolling 500 pages held ${most.n} canvases, ${most.mp.toFixed(1)} million pixels and ${most.nodes} pages at once`);
  expect(most.shown, 'the page it stopped at was not drawn');
  // Words and links that are slow to come: pages that are gone don't go on asking, pdf.js is still told to forget, and
  // the worker's own memory grows with the first pass through the document and then no more.
  await b.ev('h.close(); slowly = { GetTextContent: 100, GetAnnotations: 100 }; asks.open.clear(); asks.most = 0; asks.sent = {}; 1');
  const used = await workerMemory(b, show);
  const slow = JSON.parse(await b.ev('JSON.stringify({ most: asks.most, forgot: asks.sent.Cleanup || 0, drawn: asks.sent.GetOperatorList })'));
  await b.ev('slowly = {}; 1');
  expect(slow.drawn > 200 && slow.most <= 2 && slow.forgot >= 3, `with slow words, ${slow.drawn} pages left ${slow.most} questions open at once and were forgotten ${slow.forgot} times`);
  expect(used[1] < used[0] * 1.15 && used[1] < 8, `the worker holds ${used.map((x) => x.toFixed(1)).join(', ')} MB after each pass through 500 pages`);
  return most;
}

// What the worker of the document that is open holds, in MB, after its garbage is collected (asked by a line of our own).
async function inWorker(b) {
  const page = (await (await fetch(`http://127.0.0.1:${b.debugPort}/json`)).json()).find((t) => t.type === 'page');
  let session = '';
  let id = 0;
  const waiting = new Map();
  const line = await connect(page.webSocketDebuggerUrl, ({ method, params }) => {
    if (method === 'Target.attachedToTarget' && params.targetInfo.type === 'worker') session = params.sessionId;
    if (method !== 'Target.receivedMessageFromTarget') return;
    const m = JSON.parse(params.message);
    if (waiting.has(m.id)) { waiting.get(m.id)(m.result || m); waiting.delete(m.id); }
  });
  await line('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: false });
  for (let i = 0; i < 50 && !session; i++) await sleep(50);
  expect(session, 'the worker was not found');
  const ask = (method) => new Promise((done, no) => {
    waiting.set(++id, done);
    setTimeout(() => no(new Error(`the worker didn't answer: ${method}`)), 10000).unref();
    line('Target.sendMessageToTarget', { sessionId: session, message: JSON.stringify({ id, method }) }).catch(no);
  });
  return {
    close: () => line.close(),
    async used() {
      await ask('HeapProfiler.collectGarbage');
      const m = await ask('Runtime.getHeapUsage');
      return (m.usedSize + (m.backingStorageSize || 0)) / 1e6;
    },
  };
}

// What the worker holds after each pass through 500 pages (every fourth one).
async function workerMemory(b, show, passes = 2, step = 4) {
  await show('many.pdf');
  const worker = await inWorker(b);
  const used = [];
  try {
    for (let i = 0; i < passes; i++) {
      await b.ev(`(async () => { for (let n = 1; n <= 500; n += ${step}) { h.goTo(n); for (let k = 0; k < 100 && !pageEl(n)?.classList.contains("drawn"); k++) await new Promise((r) => setTimeout(r, 5)); } })()`);
      await sleep(200);
      used.push(await worker.used());
    }
  } finally {
    worker.close();
  }
  return used;
}

module.exports = { workerMemory, inWorker, check, makeRoot, documents, many, printed, ARABIC, upright };

if (require.main === module) {
  const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
  const t = Date.now();
  check({ shots: arg('--shots'), without: arg('--without'), only: arg('--only'), viewer: arg('--viewer') }).then(() => console.log(`document pages: passed (${Math.round((Date.now() - t) / 1000)} s)`), (e) => { console.error(`document pages: FAILED: ${e.message}`); process.exitCode = 1; });
}
