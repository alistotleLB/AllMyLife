/*
 * Word and PowerPoint files, close to how they look: the reader (lib/office-view.cjs), the process it runs in (lib/office.cjs) and
 * the drawing (public/officepages.js, public/officecharts.js, "office" in public/docpages.js). Made-up files (tools/make-office.cjs)
 * in temp folders only.
 *   npm test -- --only officeread      what is in the files, charts included, and no file is changed by reading it
 *   npm test -- --only officesafe      what a stranger's file may not do: other addresses, entities, pictures that aren't
 *   npm test -- --only officedamaged   630 damaged files: words or a refusal, never a crash
 *   npm test -- --only officebombs     files made to eat memory or time
 *   npm test -- --only officestops     the process: ended when it hangs, eats memory or nobody waits; edited files read again
 *   npm test -- --only officepages     every page in the browser under the app's policy: only plain elements, no word lost or
 *                                      twice, links that ask, the limit on pictures, hostile models
 *   npm test -- --only officelong      600 pages and 200 slides: quick, and little of it there at once
 *   npm test -- --only officekept      nothing left out without a word, shown twice or told differently: damage, slides that aren't
 *                                      there, notes, strict files, endless tables, charts without all their values
 *   npm test -- --only officearea      in the app: numbers, keys, zoom, places kept, late answers, links, the plain preview when
 *                                      reading fails, an edited file
 *   npm test -- --only officecharts    the charts drawn, and numbers as their format says
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const V = require('../lib/office-view.cjs');
const { createOffice } = require('../lib/office.cjs');
const { spawn } = require('../lib/import-host.cjs');
const M = require('../tools/make-documents.cjs');
const F = require('../tools/make-office.cjs');
const O = require('../tools/make-old-office.cjs');

const ROOT = path.join(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const expect = (c, m) => { if (!c) throw new Error(m); };
const eq = (a, b, what) => expect(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`);
let DIR = '';
const put = (n, b) => { const f = path.join(DIR, n); fs.writeFileSync(f, b); return f; };
const hash = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') + fs.statSync(f).mtimeMs;
const words = (m) => { const out = []; const see = (x) => { if (Array.isArray(x)) { if (typeof x[0] === 'number' && typeof x[1] === 'string') out.push(x[1]); else x.forEach(see); } else if (x && typeof x === 'object') Object.values(x).forEach(see); }; see(m.blocks || m.slides); see(m.parts); return out.join(''); };
const labels = (m) => m.blocks.map((b) => b.n && b.n.t).filter(Boolean);
const doc = (body, more) => F.docx(body + F.sect(), more);
const slide = (shapes, more = {}) => F.deckOf([{ layout: 'only', shapes, ...more }], {});
// Each check in a folder of its own that is gone afterwards.
const inDir = (fn) => async (...a) => {
  DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-office-'));
  try { const said = await fn(...a); if (said) console.log(`    ${said}`); } finally { fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
};

const CHECKS = {
  async read() {
    const all = F.all({ big: false });
    const got = {};
    for (const [n, b] of Object.entries(all)) {
      const f = put(n, b);
      const was = hash(f);
      got[n] = await V.read(f);
      expect(!got[n].problem && !got[n].more, `${n}: not read whole: ${got[n].problem || 'more'}`);
      expect(hash(f) === was, `${n} was changed by reading it`);
    }
    const c = got['contract.docx'];
    const t = words(c);
    expect(!t.includes('struck out') && t.includes('In that case the rest'), 'deleted words show, or added ones don’t');
    expect(labels(c).join(' ') === '1. 1.1 1.2 (a) (b) (c) 2. 2.1 2.2 3. 3.1 3.2 3.3 4. 4.1 4.2', `the clauses are numbered wrong: ${labels(c).join(' ')}`);
    expect(c.links[0] === 'https://kilnlane.example/house-rules' && c.notes.length === 1, 'the link or the note is missing');
    const tb = c.blocks.find((b) => b.tb).tb;
    expect(tb.rows[3].c[0].rs === 2 && tb.rows[6].c[0].cs === 3 && c.cells[tb.rows[0].c[0].f].bg === '#9f4a30', 'the table lost its merged cells or colours');
    const a = got['arabic.docx'];
    expect(a.blocks.filter((b) => b.p !== undefined && b.r.length).every((b) => a.paras[b.p].rtl) && a.blocks.find((b) => b.tb).tb.rtl && labels(a).join(' ') === '١. ٢. أ) ب) ٣.', `Arabic isn’t right to left, or its list is wrong: ${labels(a)}`);
    const d = got['deck.pptx'];
    expect(d.slides.length === 7 && d.slides[6].hidden && d.slides[0].bg.p !== undefined && d.pics.some((p) => p.no === 'EMF'), 'the deck lost a slide, its background or its hidden mark');
    expect(d.slides[4].shapes.some((s) => s.kids && s.kids.length === 4), 'the group is missing');
    // Charts: the values kept beside them, colours of the theme; other kinds only have their word; the workbook stays closed.
    const charts = (m) => { const out = []; JSON.stringify(m.blocks || m.slides, (k, v) => { if (k === 'chart') out.push(v); return v; }); return out; };
    const w = charts(got['charts.docx']);
    eq(w.map((x) => [x.k, x.st || 0, x.h || 0, x.s.length, x.s[0].v.length]), [['bar', 0, 0, 3, 4], ['line', 0, 0, 2, 13], ['pie', 0, 0, 1, 5], ['bar', 1, 1, 3, 6], ['bar', 0, 0, 1, 12]], 'the charts of the Word file');
    eq([w[0].title.t, w[0].cats, w[0].s.map((x) => [x.n, x.c]), w[0].y.title.t, w[0].lg.at], ['People at the wheel, each season', ['Spring', 'Summer', 'Autumn', 'Winter'], [['2023', '#9f4a30'], ['2024', '#d98e4a'], ['2025', '#6b8f71']], 'People', 'b'], 'the first of them');
    eq([w[1].catFmt, w[2].s[0].outs, w[2].s[0].lb.p, w[4].s[0].v[3]], ['h:mm', { 0: 12 }, 1, -900], 'times, the slice pulled out, percentages and a value below nought');
    const s = charts(got['charts.pptx']);
    eq(s.map((x) => [x.k, x.st || 0]), [['bar', 0], ['bar', 1], ['line', 0], ['bar', 2], ['pie', 0], ['ring', 0]], 'the charts of the slides');
    eq([s[2].s[1].v[4], s[2].s[0].mark.g, s[5].hole, s[4].turn], [null, 'circle', 62, 40], 'a missing value, dots, the hole, the turn');
    expect((JSON.stringify(got['charts.pptx'].slides[5]).match(/"no":"Chart, can’t be shown here"/g) || []).length === 4 && JSON.stringify(got['fonts.docx']).includes('"no":"Chart, can’t be shown here"'), '3D, combined, area and logarithmic charts are only named');
    expect(!Object.values(got).some((m) => JSON.stringify(m).includes('WORKBOOK')), 'the workbook of a chart was opened');
    expect(charts(d).length === 1, 'the chart on the deck');
    return `${Object.keys(all).length} files`;
  },

  async safe() {
    const no = (m, what) => { const j = JSON.stringify(m); for (const w of [].concat(what)) expect(!j.includes(w), `“${w}” from the file reached the page`); return m; };
    // Pictures, templates, fonts and pages kept elsewhere.
    let m = await V.read(put('outside.docx', doc(F.p(F.inline('x', 5, 3)) + F.p(F.inline('', 5, 3, { link: 'x' })) + '<w:altChunk r:id="html"/>' + F.p(`<w:hyperlink r:id="bad1">${F.run('one')}</w:hyperlink><w:hyperlink r:id="bad2">${F.run('two')}</w:hyperlink><w:hyperlink r:id="good">${F.run('three')}</w:hyperlink>`) + F.p('<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>HYPERLINK "file:///C:/Windows/evil.exe"</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>four</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>INCLUDEPICTURE "http://evil.example/p.png"</w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>'), {
      rels: [['x', 'image', 'http://evil.example/a.png', true], ['html', 'aFChunk', 'chunk.html'], ['bad1', 'hyperlink', 'javascript:alert(1)', true], ['bad2', 'hyperlink', 'file:///C:/Windows/evil.exe', true], ['good', 'hyperlink', 'https://good.example/', true], ['tpl', 'attachedTemplate', '\\\\evil.example\\share\\t.dotm', true]],
      files: { 'word/chunk.html': '<script>alert(1)</script><b>chunkwords</b>' },
    })));
    no(m, ['evil.example', 'javascript:', 'file:', 'evil.exe', 'chunkwords', 'alert(']);
    expect(m.links.join() === 'https://good.example/' && m.pics.filter((p) => p.no === 'linked').length === 1 && words(m).includes('onetwothree'), 'the good link, the words of the bad ones or the outside picture’s place is missing');
    // A picture is what its own bytes say, never its name.
    const huge = Buffer.from(F.logo()); huge.writeUInt32BE(60000, 16); huge.writeUInt32BE(60000, 20);
    const fake = put('fake.docx', doc(['h', 's', 'u', 'g', 't'].map((r) => F.p(F.inline(r, 2, 2))).join(''), {
      rels: [['h', 'image', 'media/h.png'], ['s', 'image', 'media/s.png'], ['u', 'image', 'media/u.png'], ['g', 'image', 'media/good.png'], ['t', 'image', '../../../Windows/win.ini']],
      files: { 'word/media/h.png': '<html><script>alert(1)</script></html>          ', 'word/media/s.png': '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>', 'word/media/u.png': huge, 'word/media/good.png': F.logo() },
    }));
    m = await V.read(fake);
    expect(m.pics.map((p) => p.no || p.type).join() === 'unknown,SVG,big,image/png,missing', `pictures were taken for what they aren’t: ${m.pics.map((p) => p.no || p.type)}`);
    for (const part of ['word/media/h.png', 'word/media/s.png', 'word/media/u.png', 'word/document.xml', '../../server.js', 'C:/Windows/win.ini', '']) expect((await V.picture(fake, part)) === null, `picture() gave out ${part || 'an empty name'}`);
    expect((await V.picture(fake, 'word/media/good.png')).type === 'image/png', 'picture() refuses a good picture');
    // Entities, and values that try to be style or HTML.
    m = await V.read(put('entity.docx', F.pack('word/document.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml', { 'word/document.xml': `<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "AAAAAAAAAA"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY f SYSTEM "file:///C:/Windows/win.ini">]><w:document ${F.NS}><w:body>${F.p('')}<w:p><w:r><w:t>&b;&f;&amp;&#65;</w:t></w:r></w:p></w:body></w:document>` }, {})));
    expect(words(m) === '&b;&f;&A', `an entity was followed: ${words(m).slice(0, 80)}`);
    m = await V.read(put('style.docx', doc(F.p(F.run('<img src=x onerror=alert(1)>', '<w:rFonts w:ascii="x&quot;;background:url(http://evil.example)"/><w:color w:val="red;background:url(http://evil.example)"/><w:highlight w:val="url(http://evil.example)"/><w:shd w:val="clear" w:fill="javascript"/><w:sz w:val="1e999"/>'), '<w:ind w:left="999999999999" w:hanging="-1e30"/><w:jc w:val="expression(1)"/>'))));
    no(m, ['evil.example)', 'expression', 'javascript', 'url(', '"red']);
    expect(words(m).includes('<img src=x'), 'words that look like HTML must stay words');
    // The code itself: no way to make HTML, run words or write a file.
    const bare = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
    const drawn = bare('public/officepages.js').match(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\b|new Function|DOMParser|cssText|setAttribute\('style'|fetch\(|XMLHttpRequest|window\.open|location\b/);
    expect(!drawn, `officepages.js uses ${drawn}`);
    const plotted = bare('public/officecharts.js').match(/innerHTML|outerHTML|insertAdjacentHTML|\beval\b|new Function|DOMParser|cssText|setAttribute\('style'|fetch\(|href|url\(/);
    expect(!plotted, `officecharts.js uses ${plotted}`);
    const written = bare('lib/office-view.cjs').match(/\bwrite\w*\(|unlink|rename\(|child_process|require\('(http|https|net)'\)|fetch\(|\beval\b|new Function/);
    expect(!written, `office-view.cjs uses ${written}`);
    return 'nothing outside is named, pictures are told by their bytes, addresses are web or mail only';
  },

  async damaged() {
    const files = { 'contract.docx': F.contract(), 'deck.pptx': F.all({ big: false })['deck.pptx'], 'charts.pptx': F.all({ big: false })['charts.pptx'] };
    let seed = 11;
    const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    let read = 0;
    let slow = 0;
    const one = async (n, b) => {
      const t = Date.now();
      const m = await V.read(put(`x-${n}`, b));
      for (const p of (m.pics || []).slice(0, 3)) if (p.part) await V.picture(path.join(DIR, `x-${n}`), p.part);
      slow = Math.max(slow, Date.now() - t);
      if (m.problem) expect(['damaged', 'locked', 'empty'].includes(m.problem), `an unknown answer: ${m.problem}`); else read++;
    };
    for (const [n, b] of Object.entries(files)) {
      for (let i = 0; i < 60; i++) await one(n, b.subarray(0, rnd(b.length)));
      for (let i = 0; i < 150; i++) { const c = Buffer.from(b); for (let k = 0; k <= rnd(12); k++) c[rnd(c.length)] = rnd(256); await one(n, c); }
    }
    // The text itself broken: cut off, ends in the wrong order, attributes without end.
    const raw = F.p('First words that are whole.') + F.p('Second.');
    const broken = (xml) => F.pack('word/document.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml', { 'word/document.xml': `<w:document ${F.NS}><w:body>${xml}` }, {});
    for (const [i, x] of [raw, `${raw}<w:p><w:r><w:t>and the third is cut`, `${raw}</w:tbl></w:p></w:body><w:p`, `${raw}<w:p w:x="`].entries()) { const m = await V.read(put(`b${i}.docx`, broken(x))); expect(words(m).includes('First words that are whole.'), `what can be read of a broken file isn’t shown (${i})`); expect(m.more, `it looks as if that were all of it (${i})`); }
    for (const [n, b] of Object.entries({ 'a.docx': Buffer.alloc(0), 'b.docx': Buffer.from('hello'), 'c.pptx': crypto.randomBytes(5000), 'd.docx': M.zip({ 'a.txt': 'x' }) })) { const m = await V.read(put(n, b)); expect(m.problem, `${n} should be refused in words`); }
    expect((await V.read(put('locked.docx', O.cfb({ EncryptedPackage: crypto.randomBytes(5000), EncryptionInfo: Buffer.alloc(200) })))).problem === 'locked', 'a file with a password isn’t told apart');
    // Circles: a style built on itself, a list in a list, a layout that is its own master.
    const loop = await V.read(put('loop.docx', doc(F.styled('A', 'round and round'), { style: `<w:styles ${F.NS}><w:style w:type="paragraph" w:styleId="A"><w:basedOn w:val="B"/></w:style><w:style w:type="paragraph" w:styleId="B"><w:basedOn w:val="A"/></w:style></w:styles>` })));
    expect(words(loop) === 'round and round', 'a circle of styles loses the words');
    return `630 damaged files, ${read} of them still showed something, none took more than ${slow} ms`;
  },

  async bombs() {
    // Each in a process of its own, with its memory and time measured.
    const big = (unit, mb) => { const b = Buffer.alloc(mb * 1024 * 1024); for (let i = 0; i < b.length; i += unit.length) b.write(unit, i, 'latin1'); return b; };
    const word = (xml, more = {}) => F.pack('word/document.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml', { 'word/document.xml': xml, ...more }, {});
    const open = `<w:document ${F.NS}><w:body>`;
    const S = '<a:p><a:r><a:t>x</a:t></a:r></a:p>';
    const bombs = {
      'words 600 MB': word(Buffer.concat([Buffer.from(open), big('<w:p><w:r><w:t>A bomb of words</w:t></w:r></w:p>', 600)])),
      'zeros 900 MB': word(Buffer.alloc(900 * 1024 * 1024)),
      'one paragraph': word(Buffer.concat([Buffer.from(`${open}<w:p><w:r><w:t>`), big('endless words ', 40)])),
      'deep nesting': word(open + '<w:p><w:r>'.repeat(300000)),
      'tables in tables': word(open + '<w:tbl><w:tr><w:tc>'.repeat(40000)),
      'groups in groups': slide('<p:grpSp><p:grpSpPr/>'.repeat(20000) + F.shape(F.xf(1, 1, 1, 1), 'rect', F.solid('ff0000'))),
      'a million shapes': slide(F.shape(F.xf(1, 1, 1, 1), 'rect', F.solid('ff0000'), S).repeat(60000)),
      'wide cells': word(`${open}<w:tbl>${`<w:tr>${'<w:tc><w:tcPr><w:gridSpan w:val="999999999"/></w:tcPr><w:p/></w:tc>'.repeat(400)}</w:tr>`.repeat(500)}</w:tbl>`),
      'quotes without end': word(`${open}${'<w:p w:a="'.repeat(200000)}`),
      'a chart of 900 million': (() => { const c = F.chartParts('word', [F.chart({ kind: 'bar', cats: ['a'], series: [['s', [1]]] }).replace(/<c:ptCount val="1"\/>/g, '<c:ptCount val="900000000"/>')]); return doc(F.p(F.chartIn('c1', 12, 6)), { rels: c.rels, files: c.files, own: c.own }); })(),
      'a chart of 2 million bars': (() => { const c = F.chartParts('word', [F.chart({ kind: 'bar', cats: ['a'], series: [['s', [1]]] }).replace('</c:numCache>', `${'<c:pt idx="0"><c:v>7</c:v></c:pt>'.repeat(2e6)}</c:numCache>`)]); return doc(F.p(F.chartIn('c1', 12, 6)), { rels: c.rels, files: c.files, own: c.own }); })(),
      '3,000 pictures': F.docx(Array.from({ length: 3000 }, (_, i) => F.p(F.inline(`i${i}`, 1, 1))).join('') + F.sect(), { rels: Array.from({ length: 3000 }, (_, i) => [`i${i}`, 'image', `media/i${i}.png`]), files: Object.fromEntries(Array.from({ length: 3000 }, (_, i) => [`word/media/i${i}.png`, F.emf()])) }),
    };
    const out = [];
    for (const [n, b] of Object.entries(bombs)) {
      const f = put('bomb.bin', b);
      const r = spawnSync(process.execPath, ['--max-old-space-size=2048', '-e', `const V=require(${JSON.stringify(path.join(ROOT, 'lib/office-view.cjs'))});const t=Date.now();V.read(process.argv[1]).then((m)=>{const j=JSON.stringify(m).length;console.log(JSON.stringify({ms:Date.now()-t,mb:Math.round(process.resourceUsage().maxRSS/1024),j,problem:m.problem,more:m.more,kind:m.kind}))})`, f], { encoding: 'utf8', timeout: 60000, windowsHide: true });
      expect(r.status === 0, `“${n}” ended the reader: ${(r.stderr || 'no answer in 60 s').slice(0, 300)}`);
      const a = JSON.parse(r.stdout);
      expect(a.ms < 15000 && a.mb < 1500 && (a.more || a.problem || /quotes|chart/.test(n)), `“${n}”: ${r.stdout}`);
      out.push(`${n} (${(b.length / 1024).toFixed(0)} KB): ${a.ms} ms, ${a.mb} MB, model ${(a.j / 1048576).toFixed(1)} MB`);
    }
    return `\n    ${out.join('\n    ')}`;
  },


  // ─── the process it is read in ───
  async stops() {
    const made = [];
    const office = (more) => { const o = createOffice({ spawn, ...more }); made.push(o); return o; };
    // A stand-in for the reader that does what it is told: hang, eat memory, count how often it is asked.
    const stub = put('stub.cjs', fs.readFileSync(path.join(ROOT, 'lib/office-worker.cjs'), 'utf8')
      .replace("require('./office-view.cjs')", `(() => { const V = require(${JSON.stringify(path.join(ROOT, 'lib/office-view.cjs'))}); const fs = require('fs');
        return { ...V, async read(f, o) {
          fs.appendFileSync(${JSON.stringify(path.join(DIR, 'asked.txt'))}, require('path').basename(f) + '\\n');
          if (/hang/.test(f)) for (;;);
          if (/eats/.test(f)) { const all = []; for (;;) all.push(new Array(1e6).fill(Math.random())); }
          if (/slow/.test(f)) await new Promise((r) => setTimeout(r, 1500));
          return V.read(f, o); } }; })()`)
      .replace("require('./docs.cjs')", `{ async look(f, x) { if (/hang/.test(f)) for (;;); return { ...(await require(${JSON.stringify(path.join(ROOT, 'lib/docs.cjs'))}).look(f, x)), thumb: 'a picture' }; } }`)
      .replace(/require\('\.\//g, `require('${ROOT.replace(/\\/g, '/')}/lib/`));
    const asked = () => fs.readFileSync(path.join(DIR, 'asked.txt'), 'utf8').trim().split('\n');
    const contract = F.contract();
    const good = put('good.docx', contract);
    try {
      const o = office({ worker: stub, wait: 2500, heap: 128 });
      const one = await o.view(good);
      expect(one.json, `a good file isn’t read: ${JSON.stringify(one)}`);
      expect(JSON.parse(one.json).kind === 'word' && one.tag, 'a good file isn’t read');
      expect((await o.view(good)).json === one.json && asked().length === 1, 'the same file is read twice');
      // It hangs: ended in time, and the next file is read as if nothing had been.
      let t = Date.now();
      eq(await o.view(put('hang.docx', contract)), { problem: 'late' }, 'a reader that hangs');
      expect(Date.now() - t < 6000, `it took ${Date.now() - t} ms to end it`);
      const two = put('good 2.docx', contract);
      expect((await o.view(two)).json, 'nothing is read after one that hung');
      // It eats memory: only that process ends.
      const r = await o.view(put('eats.docx', contract));
      expect(r.problem === 'damaged', `a reader that eats memory: ${JSON.stringify(r).slice(0, 80)}`);
      expect((await o.view(put('good 3.docx', contract))).json, 'nothing is read after one that ate memory');
      // A picture asked for before an edit isn’t that of the newer file, and nothing that waited begins after a stop.
      const edited = put('edited.docx', contract);
      const its = await o.tag(edited);
      const before = o.view(put('slow 1.docx', contract));
      const older = o.picture(edited, its, 'word/media/image1.png');
      await sleep(200);
      put('edited.docx', F.docx(F.p('Other words') + F.sect()));
      await before;
      eq(await older, 'edited', 'a picture of a file that was edited while it waited');
      const ending = [o.view(put('slow 2.docx', contract)), o.view(put('waits.docx', contract))].map((x) => x.catch((e) => e.name));
      await sleep(200);
      await o.stop();
      await Promise.all(ending);
      expect(!asked().includes('waits.docx') && !o.running, 'a stop started another reading');
      // Nobody waits any more: the reading ends soon, and one that hadn’t begun never does.
      const [a, b] = [new AbortController(), new AbortController()];
      t = Date.now();
      const left = o.view(put('hang 2.docx', contract), a.signal).catch((e) => e.name);
      const never = o.view(put('never.docx', contract), b.signal).catch((e) => e.name);
      const after = o.view(put('good 4.docx', contract));
      await sleep(100);
      a.abort(); b.abort();
      eq([await left, await never], ['AbortError', 'AbortError'], 'what was left');
      expect((await after).json && Date.now() - t < 2400, `the next one waited ${Date.now() - t} ms for a file nobody wants`);
      expect(!asked().includes('never.docx'), 'a file nobody waits for was read');
      // The plain preview is read there too: a workbook that takes for ever holds up nothing but itself, and only for a while.
      const said = await o.look(good, 'docx');
      expect(said.view.kind === 'text' && !('thumb' in said), `a look: ${JSON.stringify(said).slice(0, 200)}`);
      eq((await o.look(good, 'docx', undefined, true)).thumb, 'a picture', 'its picture, when that is asked for');
      t = Date.now();
      eq(await o.look(put('hang.xlsx', contract), 'xlsx'), { late: true }, 'a look without end');
      const c = new AbortController();
      const passed = o.look(put('hang 3.xlsx', contract), 'xlsx', c.signal).catch((e) => e.name);
      await sleep(300);
      c.abort();
      eq([await passed, await o.look(path.join(DIR, 'not there.xlsx'), 'xlsx').catch((e) => e.code)], ['AbortError', 'ENOENT'], 'a look nobody waits for, and one at a file that isn’t there');
      expect(Date.now() - t < 6000, `the looks took ${Date.now() - t} ms`);
      // Left while the file is asked about: no process is started for it.
      const idle = office({ worker: stub });
      const d = new AbortController();
      const itsTag = await idle.tag(good);
      const stat = fs.promises.stat;
      let asks = 0;
      fs.promises.stat = async (...a) => { const s = await stat(...a); if (++asks === 2) d.abort(); return s; };
      const leftPic = await idle.picture(good, itsTag, 'word/media/image1.png', d.signal).catch((e) => e.name).finally(() => { fs.promises.stat = stat; });
      eq([leftPic, idle.running], ['AbortError', false], 'a picture left while its file is asked about');
      // Another file takes its name, with its size and its time: another tag too.
      {
        const twin = [put('twin.docx', contract), put('twin 2.docx', contract)];
        for (const f of twin) fs.utimesSync(f, 1.6e9, 1.6e9);
        const first = await o.tag(twin[0]);
        fs.renameSync(twin[1], twin[0]);
        const second = await o.tag(twin[0]);
        expect(second !== first, 'another file has the tag of the one before');
        // …or is written into the same one. (Windows' clock for files goes in steps of up to 16 ms.)
        await sleep(50);
        const fd = fs.openSync(twin[0], 'r+');
        fs.writeSync(fd, contract, 0, contract.length, 0);
        fs.futimesSync(fd, 1.6e9, 1.6e9);
        fs.closeSync(fd);
        expect((await o.tag(twin[0])) !== second, 'a file written over in place has the tag of the one before');
      }
      // Edited: another tag, read again, and a picture of the file as it was is refused.
      const letter = put('letter.docx', doc(F.p('before') + F.p(F.inline('i', 2, 2)), { rels: [['i', 'image', 'media/i.png']], files: { 'word/media/i.png': F.logo() } }));
      const was = await o.view(letter);
      const pic = await o.picture(letter, was.tag, 'word/media/i.png');
      expect(pic.type === 'image/png' && pic.data.equals(F.logo()), 'the picture inside isn’t given');
      fs.writeFileSync(letter, doc(F.p('after, and longer')));
      eq(await o.picture(letter, was.tag, 'word/media/i.png'), 'edited', 'a picture of an edited file');
      const now = await o.view(letter);
      expect(now.tag !== was.tag && String(now.json).includes('after, and longer'), 'the edited file isn’t read again');
      // Edited while it is read: what comes back is the file as it is now.
      const slow = put('slow.docx', doc(F.p('old words')));
      const during = o.view(slow);
      await sleep(700);
      fs.writeFileSync(slow, doc(F.p('new words here')));
      const got = await during;
      expect(String(got.json).includes('new words here') && got.tag === (await o.tag(slow)), 'the answer is of a file that isn’t there any more');
      // The real one, with little memory and with a password.
      const real = office({ heap: 256 });
      eq(await real.view(put('locked.docx', O.cfb({ EncryptedPackage: crypto.randomBytes(5000), EncryptionInfo: Buffer.alloc(200) }))), { problem: 'locked' }, 'a password');
      eq(await real.view(put('broken.docx', Buffer.from('hello'))), { problem: 'damaged' }, 'a broken one');
      const gone = await real.view(path.join(DIR, 'not there.docx')).catch((e) => e.code);
      eq(gone, 'ENOENT', 'a file that isn’t there');
    } finally {
      for (const o of made) o.stop();
    }
    await sleep(300);
    expect(!made.some((o) => o.running), 'a process goes on after stop()');
  },

  // ─── in the browser, under the app's own policy ───
  async pages({ shots } = {}) {
    const files = F.all({ big: false });
    const numbers = Array.from({ length: 6000 }, (_, i) => `n${i + 1}`).join(' ');
    files['many.docx'] = doc(F.table([3000, 6000], Array.from({ length: 900 }, (_, i) => F.row([F.cell(F.p(i ? `Row ${i}` : 'The head'), 3000), F.cell(F.p('words'), 6000)], i ? '' : '<w:tblHeader/>'))) + F.p('after the table') + F.p(F.run('very long '.repeat(30000))));
    files['numbers.docx'] = doc(F.p(F.run(numbers)));
    const flat = F.png(4000, 4000, () => [40, 120, 90]);
    files['pictures.pptx'] = F.deckOf([{ layout: 'only', plain: 1, rels: Array.from({ length: 8 }, (_, i) => [`i${i}`, 'image', `../media/big${i}.png`]), shapes: Array.from({ length: 8 }, (_, i) => F.picture(`i${i}`, F.xf(1 + (i % 4) * 8, 1 + (i >> 2) * 9, 7, 7))).join('') }], Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`big${i}.png`, flat])));
    await browser(files, async (b) => {
      for (const n of Object.keys(files)) {
        const r = await b.ev(`show(${JSON.stringify(n)})`);
        expect(r.state === 'ready' && r.of > 0 && r.of === r.count && r.kind === 'office', `${n}: ${JSON.stringify(r)}`);
        const seen = await b.ev('through()');
        expect(!seen.bad.length, `${n}: ${seen.bad.slice(0, 5).join(', ')}`);
        expect(seen.most <= 12, `${n}: ${seen.most} pages at once`);
        expect(!seen.lost.length, `${n}: words are missing from the pages: ${seen.lost.slice(0, 3).join(' | ')}`);
        expect(seen.pages === r.of, `${n}: ${seen.pages} of ${r.of} pages were there`);
        if (shots) for (const p of [1, 2, 3].filter((x) => x <= r.of)) { await b.ev(`(H.goTo(${p}), 1)`); await sleep(500); await b.shot(path.join(shots, `office-${n.replace('.', '-')}-${p}.png`)); }
      }
      // A paragraph over two pages: what is picked and copied holds every word once, in order.
      await b.ev(`show('numbers.docx')`);
      await b.ev('(H.goTo(2), 1)');
      await sleep(400);
      const copied = await b.ev(`(() => { const s = getSelection(); s.selectAllChildren(document.querySelector('.dp-pages')); const t = s.toString(); s.removeAllRanges(); return t.match(/\\bn\\d+\\b/g).map((x) => Number(x.slice(1))); })()`);
      expect(copied.length > 1000 && copied.every((v, i) => !i || v === copied[i - 1] + 1), `copied over the page break: ${copied.length} words, wrong after ${copied.find((v, i) => i && v !== copied[i - 1] + 1)}`);
      // The pictures of one page have a limit together.
      await b.ev(`show('pictures.pptx')`);
      await sleep(300);
      eq(await b.ev(`[document.querySelectorAll('.dp-page img').length, /Too many large pictures/.test(document.querySelector('.dp-page').textContent)]`), [6, true], 'pictures of 16 million points each, in a room of 100 million');
      // A link only tells who asked.
      await b.ev(`show('contract.docx', { page: 2 })`);
      const was = await b.ev('location.href');
      await b.ev(`document.querySelector('.of-a').scrollIntoView({ block: 'center' })`);
      await sleep(300);
      await b.click('.of-a');
      eq([await b.ev('asked'), await b.ev('location.href')], [['https://kilnlane.example/house-rules'], was], 'a click on a link');
      await b.ev(`(document.querySelector('.of-a').focus(), 1)`);
      await b.key('Enter');
      eq(await b.ev('asked.length'), 2, 'Enter on a link');
      // Models that are themselves hostile, as if the reader had let everything through.
      const worst = await b.ev('hostile(400)');
      expect(!worst.bad.length, `a hostile model got through: ${[...new Set(worst.bad)].slice(0, 5).join(', ')}`);
      const log = await b.ev(`fetch('/log').then((r) => r.json())`);
      const odd = log.filter((u) => !/^\/(m|p)\/|^\/(page|docpages|officepages|officecharts)\.js$|^\/styles\.css$|^\/$|^\/favicon|^\/fonts\//.test(u));
      expect(!odd.length, `something else was asked for: ${odd.slice(0, 5)}`);
      eq(await b.ev('broken'), [], 'the page’s policy had to stop something');
    });
  },

  async long() {
    const all = F.all();
    const names = ['long.docx', 'long-word.docx', 'long-deck.pptx', 'photo.docx'];
    const say = [];
    await browser(Object.fromEntries(names.map((n) => [n, all[n]])), async (b) => {
      for (const n of names) {
        const r = await b.ev(`show(${JSON.stringify(n)})`);
        expect(r.of > 0 && r.of === r.count, `${n}: ${JSON.stringify(r)}`);
        await b.cdp('HeapProfiler.collectGarbage');
        const before = await b.ev('performance.memory.usedJSHeapSize');
        const s = await b.ev('scrollAll()');
        await b.cdp('HeapProfiler.collectGarbage');
        const m = Object.fromEntries((await b.cdp('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
        expect(s.most <= 10, `${n}: ${s.most} pages at once`);
        expect(m.JSHeapUsedSize < before + 60e6, `${n}: the memory grew from ${before} to ${m.JSHeapUsedSize}`);
        expect(r.of < 100 || s.half < 60, `${n}: a step while scrolling took ${s.half} ms, half of the time`);
        say.push(`${n}: ${r.of} pages, the first after ${r.first} ms, all counted after ${r.all} ms; a step while scrolling: ${s.half} ms, the slowest ${s.slowest} ms; ${s.most} pages at once`);
      }
    });
    return say.join('\n    ');
  },

  async charts({ shots } = {}) {
    await browser({ 'charts.docx': F.all({ big: false })['charts.docx'], 'charts.pptx': F.chartDeck() }, async (b) => {
      const said = await b.ev(`[[0.256, '0.0%'], [1234.5, '#,##0'], [1234.5, '#,##0.00'], [-900, '"€"#,##0;\\\\-"€"#,##0'], [0, '0.00;-0.00;"none"'], [5, 'General'], [0.1 + 0.2, 'General'], [45000, 'd mmm yyyy'], [45000.25, 'h:mm AM/PM'], [45000 + 754 / 1440, 'hh:mm'], [1500000, '0.0,,"M"'], [12, '0"°"'], [7, '000'], [-3, '#,##0_);[Red](#,##0)'], [12345, '0.0E+00'], [1e300, 'General'], [3, '@'], [2, '']].map((x) => LLOfficeCharts.show(...x))`);
      eq(said, ['25.6%', '1,235', '1,234.50', '-€900', 'none', '5', '0.3', '15 Mar 2023', '6:00 AM', '12:34', '1.5M', '12°', '007', '(3)', '1.2E+4', '1e+300', '3', '2'], 'numbers as their format says');
      await b.ev(`show('charts.docx')`);
      const svg = (i) => `document.querySelectorAll('.of-chart')[${i}]`;
      await b.ev('(H.goTo(1), 1)');
      await sleep(400);
      const first = await b.ev(`(() => { const s = ${svg(0)}; const box = s.getBoundingClientRect(); const bars = [...s.querySelectorAll('path')].filter((p) => /^#(9f4a30|d98e4a|6b8f71)$/.test(p.getAttribute('fill'))); const out = [...s.querySelectorAll('text, path, rect')].filter((x) => { const r = x.getBoundingClientRect(); return r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1; }).length; return { bars: bars.map((p) => p.getAttribute('d').split('Z').length - 1), out, says: s.getAttribute('aria-label'), text: [...s.querySelectorAll('text')].map((t) => t.textContent) }; })()`);
      eq([first.bars, first.out], [[4, 4, 4], 0], 'the columns of the first chart, and what sticks out of it');
      expect(/^Column chart: People at the wheel, each season\. 2023: Spring 42, /.test(first.says), `a screen reader hears “${first.says.slice(0, 120)}”`);
      for (const w of ['Spring', 'Winter', '2025', '0', '100', 'People']) expect(first.text.includes(w), `“${w}” isn’t written on it: ${first.text}`);
      // Every chart: nothing sticks out, and no two words lie on one another.
      for (const n of ['charts.docx', 'charts.pptx']) {
        const r = await b.ev(`show('${n}')`);
        for (let p = 1; p <= r.of; p++) {
          await b.ev(`(H.goTo(${p}), 1)`);
          await sleep(350);
          if (shots) await b.shot(path.join(shots, `officechart-${n.replace('.', '-')}-${p}.png`));
          const bad = await b.ev(`(() => { const bad = []; for (const s of document.querySelectorAll('.dp-page[data-page="${p}"] .of-chart')) { const box = s.getBoundingClientRect(); const name = s.getAttribute('aria-label').slice(0, 50); const t = [...s.querySelectorAll('text')].map((x) => [x.textContent, x.getBoundingClientRect(), x.hasAttribute('transform')]);
            for (const [w, q] of t) if (q.left < box.left - 2 || q.right > box.right + 2 || q.top < box.top - 2 || q.bottom > box.bottom + 2) bad.push(name + ': “' + w + '” sticks out');
            const flat = t.filter((x) => !x[2]); for (let i = 0; i < flat.length; i++) for (let k = 0; k < i; k++) { const [a, c] = [flat[i][1], flat[k][1]]; const x = Math.min(a.right, c.right) - Math.max(a.left, c.left); const y = Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top); if (x > 1 && y > a.height * 0.35) bad.push(name + ': “' + flat[i][0] + '” on “' + flat[k][0] + '”'); } } return bad; })()`);
          eq(bad, [], `${n}, page ${p}`);
        }
      }
      expect(await b.ev(`[...document.querySelectorAll('.of-no, [class*="of-"]')].filter((x) => x.textContent.trim() === 'Chart, can’t be shown here').length >= 4`), 'the kinds that aren’t drawn have no word');
    });
  },

  // ─── found by the reviews of 24 December: nothing is left out without a word, shown twice, or told differently ───
  async kept({ shots } = {}) {
    const D = require('../lib/docs.cjs');
    const { open, zipParts, zipPart } = D.inside;
    // The same file with some of its parts changed.
    const edit = async (b, change) => {
      const R = await open(put('was.zip', b));
      const all = {};
      try { const parts = await zipParts(R); for (const n of parts.keys()) all[n] = await zipPart(R, parts, n, 2e7); } finally { await R.close(); }
      for (const [n, fn] of Object.entries(change)) all[n.toLowerCase()] = fn(all[n.toLowerCase()].toString('utf8'));
      return M.zip(all);
    };
    let k = 0;
    const read = (b, o) => V.read(put(`k${++k}.x`, b), o);
    const three = F.deckOf(['one', 'two', 'three'].map((t) => ({ layout: 'only', shapes: F.ph('title', '', F.tp(t)) })), {});

    // Slides: whatever the order in which their two numbers are written; one that can't be found keeps its place.
    const turned = await read(await edit(three, { 'ppt/presentation.xml': (x) => x.replace(/<p:sldId (id="\d+") (r:id="s\d")\/>/g, '<p:sldId $2 $1/>') }));
    eq([turned.slides.length, words(turned).replace(/Seven days in Lisbon/g, ''), !!turned.more], [3, 'onetwothree', false], 'slides named the other way round');
    const lost = await read(await edit(three, { 'ppt/presentation.xml': (x) => x.replace('r:id="s2"', 'r:id="gone"') }));
    eq([lost.slides.map((s) => s.bad || 0), !!lost.more], [[0, 1, 0], true], 'a slide that isn’t there');

    // A header or footnote the file names and doesn't have: said, and the section before doesn't lend its own.
    {
      const head = (t) => `<w:hdr ${F.NS}>${F.p(t)}</w:hdr>`;
      const sect = (id) => F.sect({ refs: id ? `<w:headerReference w:type="default" r:id="${id}"/>` : '' });
      const three2 = (rels) => F.docx(`${F.p('one', sect('h1'))}${F.p('two', sect('h2'))}${F.p('three')}${sect('')}`, { rels: [['h1', 'header', 'header1.xml'], ...rels], files: { 'word/header1.xml': head('FIRST') } });
      const whole = await read(F.docx(`${F.p('one', sect('h1'))}${F.p('two')}${sect('')}`, { rels: [['h1', 'header', 'header1.xml']], files: { 'word/header1.xml': head('FIRST') } }));
      eq([whole.sections.map((s) => s.head.d), !!whole.more], [[0, 0], false], 'a section without a header of its own has the one before');
      for (const [what, rels] of [['a link', []], ['a part', [['h2', 'header', 'header2.xml']]]]) {
        const m = await read(three2(rels));
        eq([m.sections.map((s) => s.head.d ?? 'none'), !!m.more], [[0, 'none', 'none'], true], `a header whose ${what} is missing`);
      }
      const sign = F.p(`${F.run('text')}<w:r><w:footnoteReference w:id="1"/></w:r>`) + F.sect();
      const notes = (id) => `<w:footnotes ${F.NS}><w:footnote w:id="${id}">${F.p('the note')}</w:footnote></w:footnotes>`;
      const rel = [['fn', 'footnotes', 'footnotes.xml']];
      expect(!(await read(F.docx(sign, { rels: rel, files: { 'word/footnotes.xml': notes(1) } }))).more, 'a footnote that is there is said to be missing');
      for (const [what, more] of [['link', {}], ['part', { rels: rel }], ['note', { rels: rel, files: { 'word/footnotes.xml': notes(2) } }]]) expect((await read(F.docx(sign, more))).more, `a footnote whose ${what} is missing isn’t said`);
    }

    // A part that is damaged further down: what is before it, and that it is only a part.
    const many = doc(Array.from({ length: 3000 }, (_, i) => F.p(`line ${i} ${(i * 7919) % 10007}`)).join(''));
    const at = many.indexOf('word/document.xml');
    const torn = Buffer.from(many);
    torn.fill(0xff, at + 9000, at + 9040);
    const t = await read(torn);
    expect(t.problem || (t.more && t.blocks.length < 3000), 'a damaged part looks whole');
    expect((await read(doc('<w:p><w:r><w:t>One</w:t></w:p><w:p><w:r><w:t>Two</w:t></w:r></w:p>'))).more, 'mismatched ends look whole');
    expect((await read(slide(F.shape(F.xf(1, 1, 9, 9), 'rect', '', F.tp('x'.repeat(20001)))))).more, 'a paragraph that was cut looks whole');
    eq([(await read(doc(''))).problem, (await read(doc(F.p('')))).problem], ['empty', 'empty'], 'a file with nothing in it');
    // What the plain preview says of a file that isn’t one: damaged, and a password only when there is one.
    eq([await D.look(put('n.docx', Buffer.from('PK nothing')), 'docx'), await D.look(put('l.docx', M.cfb({ EncryptionInfo: Buffer.alloc(5000, 1) })), 'docx')], [{ damaged: true }, { locked: true }], 'damaged or locked');

    // A chart whose values are only in its workbook isn’t drawn without them.
    const bar = { kind: 'bar', grouping: 'percentStacked', cats: ['a', 'b'], series: [['One', [1, 2]], ['Two', [3, 4]]] };
    const charted = (o, fn = (x) => x) => { const c = F.chartParts('word', [fn(F.chart(o))]); return F.docx(F.p(F.chartIn('c1', 12, 7)) + F.sect(), { rels: c.rels, files: c.files, more: c.own }); };
    const has = (m) => JSON.stringify(m.blocks);
    expect(/"chart":/.test(has(await read(charted(bar)))), 'the chart itself isn’t drawn');
    const half = await read(charted(bar, (x) => x.replace(/(<c:v>Two[\s\S]*?<c:val><c:numRef><c:f>[^<]*<\/c:f>)<c:numCache>[\s\S]*?<\/c:numCache>/, '$1')));
    expect(!/"chart":/.test(has(half)) && /Chart, can’t be shown here/.test(has(half)), 'a chart with a series missing is drawn as if whole');
    const gone = await read(charted(bar, (x) => x.replace(/(<c:v>Two[\s\S]*?)<c:val>[\s\S]*?<\/c:val>/, '$1')));
    expect(!/"chart":/.test(has(gone)) && /Chart, can’t be shown here/.test(has(gone)), 'a chart with a series without values is drawn as if whole');
    // What lies deeper than is read: left out, and said.
    const wrap = (n, x) => '<w:sdt><w:sdtContent>'.repeat(n) + x + '</w:sdtContent></w:sdt>'.repeat(n);
    const row = F.row([F.cell(F.p('far inside'), 9000)]);
    for (const [what, b] of [['a paragraph', doc(F.p('One') + wrap(25, F.p('far inside')))], ['words', doc(F.p(F.run('One') + wrap(40, F.run('far inside'))))], ['a row', doc(F.p('One') + F.table([9000], [wrap(8, row)]))], ['a cell', doc(F.p('One') + F.table([9000], [F.row([wrap(8, F.cell(F.p('far inside'), 9000))])]))]]) {
      const m = await read(b);
      expect(!m.problem && (m.more || words(m).includes('far inside')) && words(m).includes('One'), `${what} deep inside: ${JSON.stringify([m.problem, m.more, words(m)])}`);
      expect(m.more, `${what}: not deep enough for this check`);
    }
    // A layout that names itself as its master: the slides are shown, and it ends.
    const self = put('self.pptx', await edit(three, Object.fromEntries((await (async () => { const R = await open(put('was.zip', three)); try { return [...(await zipParts(R)).keys()]; } finally { await R.close(); } })()).filter((n) => /slidelayouts\/_rels\//i.test(n)).map((n) => [n, (x) => x.replace(/Target="[^"]*slideMaster1\.xml"/, `Target="${n.replace(/^.*\/(\w+\.xml)\.rels$/i, '$1')}"`)]))));
    const ran = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(path.join(ROOT, 'lib/office-view.cjs'))}).read(process.argv[1]).then((m) => console.log(JSON.stringify([m.slides && m.slides.length, JSON.stringify(m).includes('three')])))`, self], { timeout: 10000, encoding: 'utf8' });
    eq(ran.stdout.trim(), '[3,true]', 'a layout that is its own master');
    const old = await read(charted({ kind: 'line', dates: 'yyyy', cats: [0, 366], series: [['One', [1, 2]]] }, (x) => x.replace('date1904 val="0"', 'date1904 val="1"')));
    expect(/"d04":1/.test(has(old)), 'days counted from 1904');

    // Two versions of one thing: the older one when the newer can’t be drawn.
    const A = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"';
    const pics = { rels: [['h1', 'image', 'media/a.png']], files: { 'word/media/a.png': F.png(40, 40, () => [200, 30, 30]) } };
    const newer = F.chartIn('c1', 9, 6).replace(/<a:graphicData uri="[^"]*">/, '<a:graphicData uri="http://schemas.microsoft.com/office/drawing/2014/chartex">').replace('<w:r>', '').replace('</w:r>', '');
    const two = await read(F.docx(F.p(`<w:r><mc:AlternateContent ${A}><mc:Choice Requires="cx1">${newer}</mc:Choice><mc:Fallback>${F.inline('h1', 4, 4).replace('<w:r>', '').replace('</w:r>', '')}</mc:Fallback></mc:AlternateContent></w:r>`) + F.sect(), pics));
    expect(two.pics.length === 1 && !/can’t be shown/.test(has(two)), `the picture kept for older programs: ${has(two).slice(0, 200)}`);

    // Shapes in a group lie where the group’s own measures put them.
    const wsp = '<wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:spPr><a:xfrm><a:off x="2000000" y="1000000"/><a:ext cx="1000000" cy="1000000"/></a:xfrm><a:prstGeom prst="rect"/><a:solidFill><a:srgbClr val="AA0000"/></a:solidFill></wps:spPr></wps:wsp>';
    const wgp = `<w:r><w:drawing><wp:inline><wp:extent cx="952500" cy="952500"/><wp:docPr id="9" name="g"/><a:graphic><a:graphicData uri="g"><wpg:wgp xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/><a:chOff x="1000000" y="1000000"/><a:chExt cx="2000000" cy="2000000"/></a:xfrm></wpg:grpSpPr>${wsp}</wpg:wgp></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    let g = null;
    const seek = (o) => { if (o && typeof o === 'object') { if (o.f && JSON.stringify(o.f).includes('#aa0000')) g = o; else Object.values(o).forEach(seek); } };
    seek((await read(doc(F.p(wgp)))).blocks);
    eq(g && [g.x, g.y, g.w, g.h], [50, 0, 50, 50], 'a shape in a group');

    // Measures with their unit, as files of the strict kind have them.
    const strict = await read(F.docx(`${F.p(F.run('Strict', '<w:sz w:val="14pt"/>'), '<w:spacing w:after="12pt"/>')}<w:sectPr><w:pgSz w:w="8.5in" w:h="11in"/><w:pgMar w:top="2.54cm" w:right="1in" w:bottom="1in" w:left="1in" w:header="36pt" w:footer="36pt" w:gutter="0"/></w:sectPr>`));
    const f0 = strict.fmts[strict.blocks[0].r[0][0]];
    eq([strict.sections[0].w, strict.sections[0].h, strict.sections[0].mt, f0.sz, strict.paras[strict.blocks[0].p].sa], [816, 1056, 96, 18.67, 16], 'inches, centimetres and points');
    const fit = (v) => edit(slide(F.shape(F.xf(1, 1, 9, 9), 'rect', '', F.tp('Small'))), { 'ppt/slides/slide1.xml': (x) => x.replace(/(<a:bodyPr[^>]*?)(\/>|>)/g, (all, a, e) => (e === '/>' ? `${a}><a:normAutofit fontScale="${v}"/></a:bodyPr>` : all)) });
    const sizeOf = async (v) => { const m = await read(await fit(v)); return m.fmts.map((f) => f.sz).join(); };
    eq(await sizeOf('85.5%'), await sizeOf('85500'), 'a share written both ways');

    // Two lists that share their looks go on counting, as in Word, unless one says where it begins.
    const li = (n) => F.p(`item ${n}`, `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${n}"/></w:numPr>`);
    const list = (x) => `<w:numbering ${F.NS}><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/>${x}</w:num></w:numbering>`;
    const numbered = async (x) => labels(await read(await edit(doc(li(1) + li(1) + li(2)), { 'word/numbering.xml': () => F.X + list(x) }))).join(' ');
    eq([await numbered(''), await numbered('<w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride>')], ['1. 2. 3.', '1. 2. 1.'], 'lists with the same looks');

    // One page break right after another leaves a page empty; a heading’s bold word in a bold style isn’t bold.
    const br = '<w:r><w:br w:type="page"/></w:r>';
    eq((await read(doc(F.p('A') + F.p(`${br}${br}${F.run('B')}`)))).blocks.filter((b) => b.brk).length, 2, 'two page breaks');

    // A table with a cell over all of its 500 rows is laid out in pieces, and no row is lost.
    const rows = Array.from({ length: 500 }, (_, i) => F.row([F.cell(F.p(i ? '' : 'Side'), 2000, `<w:vMerge${i ? '' : ' w:val="restart"'}/>`), F.cell(F.p(`row ${i}`), 6000)]));
    const cutUp = (await read(doc(F.table([2000, 6000], rows)))).blocks.filter((b) => b.tb).map((b) => b.tb.rows);
    expect(cutUp.length >= 3 && Math.max(...cutUp.map((r) => r.length)) <= 180, `pieces of ${cutUp.map((r) => r.length)} rows`);
    eq([cutUp.flat().length, cutUp.map((r) => r[0].c.length === 2 && (r[0].c[0].rs || 1) === r.length).every(Boolean)], [500, true], 'the rows, and the tall cell in every piece');
    const plainRows = Array.from({ length: 700 }, (_, i) => `<w:tr><w:tc>${F.p(`a${i}`)}</w:tc><w:tc>${F.p(`b${i}`)}</w:tc></w:tr>`).join('');
    expect((await read(doc(`<w:tbl>${plainRows}</w:tbl>`))).blocks.filter((b) => b.tb).length > 5, 'an endless table without columns is in one piece');

    // On the pages.
    const note = (n) => `<w:r><w:footnoteReference w:id="${n}"/></w:r>`;
    const noted = F.docx(`${F.table([9000], Array.from({ length: 90 }, (_, i) => F.row([F.cell(F.p([5, 30, 75].includes(i) ? `${F.run(`row ${i}`)}${note(i)}` : `row ${i}`), 9000)])))}${F.p('After')}${F.sect()}`, {
      rels: [['fn', 'footnotes', 'footnotes.xml']], files: { 'word/footnotes.xml': `${F.X}<w:footnotes ${F.NS}>${[5, 30, 75].map((n) => `<w:footnote w:id="${n}">${F.p(`Note of row ${n}.`)}</w:footnote>`).join('')}</w:footnotes>` } });
    const endless = doc(`${Array.from({ length: 25000 }, (_, i) => F.p(i % 50 ? 'x' : `Paragraph ${i}`)).join('')}${F.p('The very last words')}`);
    const long = F.docx(Array.from({ length: 150 }, (_, i) => F.p(F.inline(`i${i}`, 14, 20))).join('') + F.sect(), { rels: Array.from({ length: 150 }, (_, i) => [`i${i}`, 'image', `media/i${i}.png`]), files: Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`word/media/i${i}.png`, F.png(20, 20, () => [i, 90, 90])])) });
    const secret = doc(F.p(F.run('Nobody should see this', '<w:vanish/>'), '<w:rPr><w:vanish/></w:rPr>'));
    await browser({ 'noted.docx': noted, 'endless.docx': endless, 'long.docx': long, 'secret.docx': secret }, async (b) => {
      // Only the pictures of the pages that are drawn are asked for, not those of the pages still being measured.
      eq((await b.ev(`show('long.docx')`)).of > 100, true, 'pages of pictures');
      await sleep(400);
      const asked = await b.ev(`fetch('/log').then((r) => r.json()).then((l) => l.filter((x) => x.startsWith('/p/')).length)`);
      expect(asked > 0 && asked < 25, `${asked} pictures were asked for, of 150`);
      // Only hidden words: said, and the plain preview isn't asked.
      eq((await b.ev(`show('secret.docx')`)).state, 'empty', 'a file with only hidden words');
      const r = await b.ev(`show('noted.docx')`);
      const seen = [];
      for (let p = 1; p <= r.of; p++) { await b.ev(`(H.goTo(${p}), 1)`); await sleep(300); seen.push(await b.ev(`(() => { const e = document.querySelector('.dp-page[data-page="${p}"]'); const t = [...e.querySelectorAll('.of-notes')].map((x) => x.textContent).join(' '); const all = e.cloneNode(true); all.querySelectorAll('.of-off, .of-notes').forEach((x) => x.remove()); return [t.match(/row \\d+/g) || [], [5, 30, 75].filter((n) => new RegExp('row ' + n + '(?!\\\\d*0?\\\\.)').test(all.textContent)).map((n) => 'row ' + n)]; })()`)); if (shots) await b.shot(path.join(shots, `officekept-notes-${p}.png`)); }
      eq(seen.flatMap((x) => x[0]).sort(), ['row 30', 'row 5', 'row 75'], 'every note once');
      expect(seen.every((x) => x[0].every((n) => x[1].some((m) => m.startsWith(n)))), `a note isn’t on the page that names it: ${JSON.stringify(seen)}`);
      const e = await b.ev(`show('endless.docx')`);
      await b.ev(`(H.goTo(${e.of}), 1)`);
      await sleep(500);
      expect(e.count > 400 && await b.ev(`document.querySelector('.dp-page[data-page="${e.of}"]').textContent.includes('The very last words')`), `the end of 25,000 paragraphs: ${JSON.stringify(e)}`);
      expect(await b.ev(`!document.querySelector('.of-m')`), 'what was measured is still there');
      // Charts: an empty value under a label, a line beyond its axis, more series than there is room for, days from 1904.
      const drawn = await b.ev(`(() => { const H = { family: () => 'sans-serif' }; const go = (chart) => { const d = document.createElement('div'); d.style.cssText = 'position:absolute;left:0;top:0;width:400px;height:300px'; document.body.append(d); try { LLOfficeCharts.draw(d, { w: 400, h: 300, chart }, H); return d; } catch (e) { return String(e.message); } };
        const pie = go({ k: 'pie', cats: ['a', 'b', 'c'], s: [{ n: 'S', v: [3, null, 5], lb: { v: 1 } }] });
        const line = go({ k: 'line', cats: ['a', 'b', 'c', 'd'], s: [{ n: 'S', v: [5, 20, 30, 5], c: '#112233' }], x: {}, y: { min: 0, max: 10 } });
        const ys = line.querySelector ? [...line.querySelector('path[stroke="#112233"]').getAttribute('d').matchAll(/[ML][\\d.-]+ ([\\d.-]+)/g)].map((m) => Number(m[1])) : [];
        const wide = go({ k: 'bar', cats: [], s: Array.from({ length: 255 }, (_, i) => ({ n: 'S', v: i ? [1] : new Array(5000).fill(1) })) });
        const days = go({ k: 'line', cats: ['0', '366'], catFmt: 'General', d04: 1, s: [{ n: 'S', v: [1, 2], c: '#112233' }], x: { fmt: 'yyyy' }, y: {} });
        const out = [typeof pie === 'string' ? pie : pie.querySelectorAll('path').length, ys[1] < 0 && ys[2] < ys[1], line.querySelector ? line.querySelectorAll('svg svg').length : line, wide, typeof days === 'string' ? days : [...days.querySelectorAll('text')].map((t) => t.textContent).filter((t) => /^\\d{4}$/.test(t))];
        for (const d of [pie, line, days]) if (d.remove) d.remove(); return out; })()`);
      eq(drawn, [2, true, 1, 'not a chart that can be drawn', ['1904', '1905']], 'charts');
    });
  },

  // ─── in the app ───
  async area() {
    const { onWindow } = require('./documents-window.cjs');
    const deck = F.all({ big: false });
    await onWindow('officearea', async (o) => {
      const { b } = o;
      const of = (n) => o.until(`__allmylifePhotos.state().doc.of === ${n}`, `${n} pages`);
      const box = `document.querySelector('.pd-box')`;
      await o.show();
      // Word: pages with numbers, the honest line above them, and the list told how many there are.
      const steps = await o.steps();
      await o.open('Lease');
      await o.until(`__allmylifePhotos.state().doc.kind === 'office' && __allmylifePhotos.state().doc.of > 1`, 'the pages of the contract');
      const pages = (await o.doc()).of;
      eq([await o.text('[data-pd-page]'), await b.ev(`${box}.querySelector('.dp-hint').textContent`)], [`Page of ${pages}`, 'Preview, not the exact page'], 'what stands above');
      expect(await b.ev(`/Kiln Lane|studio/i.test(${box}.textContent)`), 'the words of the contract');
      await o.until(`/${pages} pages/.test(document.querySelector('${o.row('Lease', ' small')}').textContent)`, 'the row does not say how many pages');
      eq([o.db().items[o.id('Lease')].pages, await o.steps()], [pages, steps], 'the pages stored, without an Undo step');
      expect(await o.seen('.pd-tools .pd-own') || await o.seen('[data-pd="own"]'), '“Open in its own program” is gone');
      // The keys, the number, zoom and the place kept, as with a PDF.
      await b.click('#pdPage');
      await b.type('2');
      await b.key('Enter');
      await o.until('__allmylifePhotos.state().doc.page === 2', 'page 2 by its number');
      await b.key('Home');
      await o.until('__allmylifePhotos.state().doc.page === 1', 'Home');
      await b.key('End');
      await o.until(`__allmylifePhotos.state().doc.page === ${pages}`, 'End');
      const wide = await b.ev(`${box}.querySelector('.dp-page').getBoundingClientRect().width`);
      const letters = `Math.max(...[...${box}.querySelectorAll('.of-p span')].map((x) => x.getBoundingClientRect().height))`;
      const small = await b.ev(letters);
      await b.click('[data-pd="in"]');
      const zoom = (await o.doc()).zoom;
      const [wide2, small2] = [await b.ev(`${box}.querySelector('.dp-page').getBoundingClientRect().width`), await b.ev(letters)];
      expect(/%$/.test(zoom) && wide2 > wide * 1.02 && Math.abs(small2 / small - wide2 / wide) < 0.05, `zoomed in: ${zoom}, the page ${wide} → ${wide2}, its letters ${small} → ${small2}`);
      // Slides, with their own word; then back to where the contract was left.
      await o.open('Lisbon');
      await of(7);
      eq([await o.text('[data-pd-page]'), await b.ev(`${box}.querySelector('.dp-hint').textContent`), (await o.doc()).zoom], ['Slide of 7', 'Preview, not the exact slide', 'Fit width'], 'the deck');
      await o.until(`${box}.querySelector('.dp-page img') && ${box}.querySelector('.dp-page img').naturalWidth > 0`, 'the picture behind the first slide');
      await o.until(`/7 slides/.test(document.querySelector('${o.row('Lisbon', ' small')}').textContent)`, 'the row does not say 7 slides');
      await o.open('Lease');
      await o.until(`__allmylifePhotos.state().doc.page === ${pages}`, 'the place it was left at');
      eq((await o.doc()).zoom, zoom, 'and its zoom');
      await b.click('[data-pd="fit"]');
      // The words can be picked.
      expect((await b.ev(`(() => { const s = getSelection(); s.selectAllChildren(${box}.querySelector('.dp-page')); const t = s.toString(); s.removeAllRanges(); return t.length; })()`)) > 100, 'the words can’t be picked');
      // A link asks first, with its whole address.
      await b.ev('(window.opened = [], window.open = (...a) => (window.opened.push(a[0]), null), 1)');
      for (let p = 1; p <= pages && !(await b.ev(`!!${box}.querySelector('.of-a:not(.of-off *)')`)); p++) { await b.click('#pdPage'); await b.type(String(p)); await b.key('Enter'); await sleep(300); }
      await b.ev(`(${box}.querySelector('.of-a').click(), 1)`);
      await o.until(`/https:\\/\\/kilnlane\\.example\\/house-rules/.test(document.querySelector('#modal').textContent)`, 'the whole address');
      eq(await b.ev('window.opened'), [], 'opened before the answer');
      await b.key('Escape');

      // A late answer never shows under another document’s name, whichever comes first.
      await o.hold('/doc\\/.*\\/view/');
      await o.open('Lisbon');
await o.until('window.held.length', 'the pages are asked for');
      await o.open('Rental');
      expect((await o.free()) >= 1, 'nothing was held back');
      await sleep(800);
      eq([(await o.doc()).kind, (await o.doc()).of, await b.ev(`!!${box}.querySelector('.of-in')`)], ['pdf', 12, false], 'after a late answer');
      eq(o.db().items[o.id('Rental')].pages, 12, 'the pages of the one that is open');
      // One that fails is asked for once more by itself; failing again it says so, and Try again brings it.
      await o.hold('/doc\\/.*\\/view/', 'now');
      await o.open('Lisbon');
      await o.until(`/can’t be reached just now/.test(document.querySelector('[data-pd-msg]').textContent)`, 'a failed answer', 12000);
      await o.free();
      await b.click('[data-pd-msg] [data-pd="again"]');
      await of(7);
      // The reader gives up (late, too big, a fault): today’s plain preview, without page numbers.
      for (const problem of ['late', 'damaged', 'big']) {
        await b.ev(`(() => { window.was = window.was || window.fetch; window.fetch = (u, ...a) => (/\\/view$/.test(String(u)) ? Promise.resolve(new Response('{"problem":"${problem}"}', { status: 200 })) : window.was(u, ...a)); return 1; })()`);
        await o.open(problem === 'damaged' ? 'Lisbon' : 'Lease');
        await o.until(`__allmylifePhotos.state().doc.kind === 'view' && ${box}.textContent.length > 60`, `the plain preview after “${problem}”`);
        eq([await b.ev(`${box}.querySelector('.dp-hint').textContent`), await o.seen('[data-pd-page]')], ['Preview, not the exact page', false], `“${problem}”`);
      }
      await b.ev('(window.fetch = window.was, 1)');
      // Cut off by a limit: what there is, and the words that it is only a part.
      await b.ev(`(() => { window.fetch = async (u, ...a) => { const r = await window.was(u, ...a); if (!/\\/view$/.test(String(u))) return r; const m = await r.json(); m.more = 1; return new Response(JSON.stringify(m), { status: 200, headers: { 'X-AllMyLife-Tag': r.headers.get('X-AllMyLife-Tag') } }); }; return 1; })()`);
      await o.open('Lisbon');
      await of(7);
      expect(await b.ev(`/^Only part of the file is shown/.test(${box}.querySelector('.dp-hint').textContent) && /Only part of the file is shown here/.test(${box}.textContent)`), 'a part looks like the whole');
      await b.ev('(window.fetch = window.was, 1)');
      // A password; a damaged one has the words it has always had.
      await o.open('Locked');
      await o.until(`/has a password/.test(document.querySelector('[data-pd-msg]').textContent)`, 'a password');
      await o.open('Torn');
      await o.until(`/damaged/.test(document.querySelector('[data-pd-msg]').textContent) || /can’t show what is in it|Preview, not/.test(${box}.textContent)`, 'a damaged file');

      // The answers of the server: only for documents of these kinds, only pictures, and not of a file that was edited.
      const get = (p) => b.ev(`fetch(${JSON.stringify(p)}, { cache: 'no-store' }).then(async (r) => [r.status, r.headers.get('Content-Type'), r.headers.get('X-AllMyLife-Tag'), (await r.text()).slice(0, 60)])`);
      const at = (n) => `api/library/doc/${encodeURIComponent(o.id(n))}`;
      const v = await get(`${at('Lisbon')}/view`);
      expect(v[0] === 200 && /json/.test(v[1]) && v[2] && /^\{/.test(v[3]), `the view: ${v}`);
      const part = await b.ev(`fetch(${JSON.stringify(`${at('Lisbon')}/view`)}).then((r) => r.json()).then((m) => m.pics.find((p) => p.part).part)`);
      const pic = (t, p) => get(`${at('Lisbon')}/picture?v=${encodeURIComponent(t)}&p=${encodeURIComponent(p)}`);
      eq((await pic(v[2], part)).slice(0, 2), [200, 'image/jpeg'], 'a picture');
      eq([(await pic('old', part))[0], (await pic(v[2], 'ppt/presentation.xml'))[0], (await pic(v[2], '../../../server.js'))[0], (await get(`${at('Rental')}/view`))[0], (await get('api/library/doc/nobody/view'))[0]], [409, 404, 404, 415, 404], 'what is refused');
      // Edited in its own program: the new words, and its new number of pages.
      const file = path.join(o.pv, (await o.item('Lease')).file.slice(3));
      await o.open('Rental');
      fs.writeFileSync(file, F.docx(F.p(F.run('Rewritten this morning.')) + F.sect()));
      await o.open('Lease');
      await o.until(`/Rewritten this morning/.test(${box}.textContent)`, 'the edited file');
    }, {
      errors: true, // the browser's own lines about answers that were refused on purpose
      more: (root) => {
        const at = (n, x) => fs.writeFileSync(path.join(root, n), x);
        at('Lease of the studio.docx', deck['contract.docx']);
        at('Lisbon slides.pptx', deck['deck.pptx']);
        at('Locked papers.docx', M.cfb({ EncryptionInfo: Buffer.alloc(5000, 1), EncryptedPackage: Buffer.alloc(5000, 1) }));
        const torn = Buffer.from(deck['contract.docx']); torn.fill(7, 1200, torn.length - 2500); at('Torn letter.docx', torn);
      },
    });
  },
};

// ─── a small server: the page area, the files, and the policy exactly as server.js has it ───
const SERVER = `'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const V = require(${JSON.stringify(path.join(ROOT, 'lib/office-view.cjs'))});
const PUBLIC = ${JSON.stringify(path.join(ROOT, 'public'))};
const CSP = eval(/const CSP = (\\[[\\s\\S]*?\\]\\.join\\('; '\\));/.exec(fs.readFileSync(${JSON.stringify(path.join(ROOT, 'server.js'))}, 'utf8'))[1]);
if (!/script-src 'self'(;|$)/.test(CSP)) throw new Error('the policy of server.js was not found, or is a looser one');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const log = [];
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = decodeURIComponent(u.pathname);
  const head = { 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': CSP, 'Cache-Control': 'no-cache' };
  if (p === '/log') { res.writeHead(200, { ...head, 'Content-Type': 'application/json' }); return res.end(JSON.stringify(log)); }
  log.push(p);
  const file = path.join(__dirname, 'd', path.basename(p));
  if (p.startsWith('/m/')) { const m = await V.read(file); res.writeHead(200, { ...head, 'Content-Type': 'application/json', 'X-AllMyLife-Tag': 'one' }); return res.end(JSON.stringify(m)); }
  if (p.startsWith('/p/')) { const x = await V.picture(file, u.searchParams.get('p')); if (!x || u.searchParams.get('v') !== 'one') { res.writeHead(404); return res.end(); } res.writeHead(200, { ...head, 'Content-Type': x.type }); return res.end(x.data); }
  const f = p === '/' ? path.join(__dirname, 'index.html') : p === '/page.js' ? path.join(__dirname, 'page.js') : path.join(PUBLIC, p);
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { ...head, 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(Number(process.env.ALLMYLIFE_PORT), '127.0.0.1', () => console.log('AllMyLife is running'));
`;
const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Pages</title><link rel="stylesheet" href="/styles.css">
<style>html, body { height: 100%; margin: 0; overflow: hidden; } #box { height: 100%; }</style>
<button id="addBtn" hidden></button><div id="box"></div><script src="/page.js"></script><script src="/docpages.js"></script><script src="/officepages.js"></script><script src="/officecharts.js"></script></html>`;

// work(b) with these files there; window.show(name) opens one, and the rest of IN_PAGE looks at it.
async function browser(files, work) {
  const { open } = require('./browser.cjs');
  const root = path.join(DIR, 'web');
  fs.mkdirSync(path.join(root, 'd'), { recursive: true });
  fs.writeFileSync(path.join(root, 'server.js'), SERVER);
  fs.writeFileSync(path.join(root, 'index.html'), PAGE);
  fs.writeFileSync(path.join(root, 'page.js'), `(${IN_PAGE.toString()})();`);
  for (const [n, x] of Object.entries(files)) fs.writeFileSync(path.join(root, 'd', n), x);
  const b = await open({ root, width: 1100, height: 1000 });
  try {
    await b.cdp('Performance.enable');
    await work(b);
    expect(!b.errors.length, `the page reported: ${b.errors.slice(0, 3).join(' | ')}`);
  } finally {
    await b.close();
  }
}
// Runs in the page.
function IN_PAGE() {
  const OK = new Set(['DIV', 'P', 'SPAN', 'BR', 'IMG', 'TABLE', 'TBODY', 'TR', 'TD', 'COLGROUP', 'COL', 'svg', 'path', 'rect', 'text', 'defs', 'linearGradient', 'radialGradient', 'stop', 'marker']);
  const box = () => document.getElementById('box');
  const frame = () => new Promise((d) => requestAnimationFrame(() => setTimeout(d, 0)));
  window.broken = []; window.asked = []; window.hit = 0; window.H = null;
  document.addEventListener('securitypolicyviolation', (e) => window.broken.push(`${e.violatedDirective} ${e.blockedURI}`));
  window.show = async (name, more = {}) => {
    if (window.H) window.H.close();
    window.asked = [];
    window.now = name;
    const t = performance.now();
    const r = { kind: 'office' };
    await new Promise((done) => {
      const all = () => { if (r.state && r.state !== 'loading' && (r.count !== undefined || r.kind !== 'office' || r.state !== 'ready')) done(); };
      window.H = window.LLDocPages.open(box(), { kind: 'office', url: more.url || `/m/${name}`, pictures: `/p/${name}`, name, view: null, words: 'Word document' }, {
        ...more, onPage: (n, of) => { r.page = n; r.of = of; }, onLink: (u) => window.asked.push(u), onKind: (k) => { r.kind = k; all(); },
        onCount: (n) => { r.count = n; r.all = Math.round(performance.now() - t); all(); }, onState: (s) => { r.state = s; if (s === 'ready') r.first = Math.round(performance.now() - t); all(); },
      });
      setTimeout(done, more.wait || 60000);
    });
    await frame();
    return r;
  };
  const inspect = () => {
    const bad = [];
    for (const el of box().querySelectorAll('.dp-page, .dp-page *')) {
      if (!OK.has(el.tagName)) bad.push(el.tagName);
      // A level line has no height, and a drawing without any isn't painted.
      if (el.tagName === 'svg') { const r = getComputedStyle(el); if (!(parseFloat(r.width) > 0 && parseFloat(r.height) > 0)) bad.push('a line that isn’t drawn'); }
      for (const a of el.attributes) {
        if (/^on/i.test(a.name) || a.name === 'href' || a.name === 'srcdoc') bad.push(`${el.tagName} ${a.name}`);
        if (a.name === 'src' && !a.value.startsWith(`/p/${window.now}?`)) bad.push(`src ${a.value}`);
        if (a.name === 'style' && /url\(|expression|image-set|@import/i.test(a.value)) bad.push(`style ${a.value.slice(0, 80)}`);
        if ((a.name === 'fill' || a.name === 'stroke' || a.name.startsWith('marker')) && /url/.test(a.value) && !/^url\(#of-[gm]\d+\)$/.test(a.value)) bad.push(`${a.name} ${a.value}`);
      }
    }
    return bad;
  };
  const squash = (s) => s.replace(/\s+/g, '');
  window.through = async () => {
    const model = await (await fetch(`/m/${window.now}`)).json();
    const s = box().querySelector('.dp-scroll');
    const bad = []; let most = 0; let all = '';
    const got = new Set();
    for (let y = 0; ; y += s.clientHeight * 0.8) {
      s.scrollTop = y;
      for (let i = 0; i < 60; i++) { await frame(); if (![...box().querySelectorAll('.dp-page')].some((p) => !p.classList.contains('drawn'))) break; }
      const pages = box().querySelectorAll('.dp-page');
      most = Math.max(most, pages.length);
      bad.push(...inspect());
      for (const p of pages) { const k = p.dataset.page; if (!got.has(k) && p.classList.contains('drawn')) { got.add(k); all += `${squash(p.textContent)}\n`; } }
      if (y + s.clientHeight >= s.scrollHeight) break;
    }
    const lost = [];
    const see = (x) => { if (Array.isArray(x)) { if (typeof x[0] === 'number' && typeof x[1] === 'string') { const w = squash(x[1]).slice(0, 3000); if (w && !/^#[0-9a-f]{6,8}$/.test(w) && !all.includes(w)) lost.push(x[1].slice(0, 60)); } else x.forEach(see); } else if (x && typeof x === 'object') for (const k of Object.keys(x)) if (k !== 'chart') see(x[k]); };
    see(model.blocks || model.slides);
    return { bad, most, lost, pages: got.size };
  };
  window.scrollAll = async () => {
    const s = box().querySelector('.dp-scroll'); const times = []; let most = 0;
    const step = Math.max(400, (s.scrollHeight - s.clientHeight) / 250);
    for (let y = 0; y < s.scrollHeight - s.clientHeight; y += step) {
      const t = performance.now(); s.scrollTop = y; await frame(); await frame(); times.push(performance.now() - t);
      most = Math.max(most, box().querySelectorAll('.dp-page').length);
    }
    times.sort((a, b) => a - b);
    return { half: Math.round(times[times.length >> 1] || 0), slowest: Math.round(times[times.length - 1] || 0), most };
  };
  window.hostile = async (n) => {
    const names = ['contract.docx', 'deck.pptx', 'charts.docx', 'charts.pptx', 'newsletter.docx'];
    const models = [];
    for (const f of names) models.push(await (await fetch(`/m/${f}`)).text());
    const EVIL = ['red;background:url(http://evil.example/a)', 'url(http://evil.example/b)', '<img src=x onerror=alert(1)>', 'javascript:alert(1)', '"/><script>window.hit=1</script>', null, -1, 1e308, -1e9, {}, [], [[]], 'path', '__proto__', 'constructor', true, 0.5, 4e9, 'http://evil.example/c.png'];
    let seed = 5; const rnd = (k) => { seed = (seed * 48271) % 2147483647; return seed % k; };
    const bad = []; const real = window.fetch; const warn = console.warn; console.warn = () => {};
    window.hit = 0;
    for (let i = 0; i < n; i++) {
      const m = JSON.parse(models[i % names.length]);
      const spots = []; const see = (x, d) => { if (x && typeof x === 'object' && d < 14) for (const k of Object.keys(x)) { spots.push([x, k]); see(x[k], d + 1); } }; see(m, 0);
      for (let k = 0; k <= rnd(30); k++) { const [o, key] = spots[rnd(spots.length)]; o[key] = EVIL[rnd(EVIL.length)]; }
      // Every third one: all its colours, or all its fonts, are an attack.
      if (i % 3 === 0 || i % 7 === 0) for (const [o, key] of spots) if (typeof o[key] === 'string' && (i % 2 ? /^#[0-9a-f]{6}/.test(o[key]) : key === 'ff')) o[key] = EVIL[[0, 1, 4][rnd(3)]];
      if (m.kind !== 'word' && m.kind !== 'slides') m.kind = i % 2 ? 'word' : 'slides';
      const t = performance.now();
      window.fetch = (u, ...a) => (String(u) === '/evil' ? Promise.resolve(new Response(JSON.stringify(m), { headers: { 'X-AllMyLife-Tag': 'one' } })) : real(u, ...a));
      const r = await window.show(names[i % names.length], { url: '/evil', wait: 8000 });
      window.fetch = real;
      if (!r.state || r.state === 'loading') bad.push(`a model that never ends: ${i}`);
      if (performance.now() - t > 5000) bad.push(`a slow model: ${i}`);
      if (r.state === 'ready' && !box().textContent.trim() && !box().querySelector('.dp-page')) bad.push(`an empty page area: ${i}`);
      await frame();
      bad.push(...inspect());
    }
    console.warn = warn;
    if (window.hit) bad.push('a script ran');
    return { bad, n };
  };
}

module.exports = Object.fromEntries(Object.entries(CHECKS).map(([k, fn]) => [k, inDir(fn)]));
