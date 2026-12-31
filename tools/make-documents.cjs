/*
 * Made-up documents for the checks and the screenshots: nothing here comes from a real person.
 *
 *   const M = require('../tools/make-documents.cjs');
 *   M.zip({ 'a.xml': '…' })                    a zip, as bytes
 *   M.docx({ paras, title, made, pages, thumb, macro })   M.xlsx({ sheets, made })   M.pptx({ slides })
 *   M.odf('text' | 'spreadsheet' | 'presentation', contentXml, { made })
 *   M.cfb({ name: bytes })                     an old Office container
 *   M.pdf({ pages, info, script, link, form, password, owner, action, fonts, box })   a PDF written by hand
 *   M.scan('gray' | 'rgb' | 'cmyk' | 'jpx' | 'g4' | 'jbig2')   a small scanned page as an image for M.pdf
 *   M.set(dir)                                 the life of Maya Okafor in documents, for the screens
 *   M.papers(dir)                              two of her papers as scanned pictures: a letter, a diploma
 *
 *   node tools/make-documents.cjs <folder>     writes that set
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

function zip(files) {
  const parts = [];
  const cd = [];
  let at = 0;
  for (const [name, v] of Object.entries(files)) {
    const data = Buffer.isBuffer(v) ? v : Buffer.from(v);
    const stored = name === 'mimetype';
    const raw = stored ? data : zlib.deflateRawSync(data);
    const n = Buffer.from(name);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(0x800, 6);
    h.writeUInt16LE(stored ? 0 : 8, 8);
    h.writeUInt16LE(0x21, 12);
    h.writeUInt32LE(zlib.crc32(data), 14);
    h.writeUInt32LE(raw.length, 18);
    h.writeUInt32LE(data.length, 22);
    h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    h.copy(c, 6, 4, 30);
    c.writeUInt32LE(at, 42);
    parts.push(h, n, raw);
    cd.push(c, n);
    at += 30 + n.length + raw.length;
  }
  const dir = Buffer.concat(cd);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0);
  const count = Object.keys(files).length;
  e.writeUInt16LE(count, 8);
  e.writeUInt16LE(count, 10);
  e.writeUInt32LE(dir.length, 12);
  e.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, e]);
}

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
function office(main, type, files, { title = '', made = '', app = '', thumb = null } = {}) {
  const rel = (id, t, target) => `<Relationship Id="${id}" Type="${t}" Target="${target}"/>`;
  return zip({
    '[Content_Types].xml': `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/${main}" ContentType="${type}"/></Types>`,
    '_rels/.rels': `${XML}<Relationships xmlns="${PKG}">${rel('r1', `${REL}/officeDocument`, main)}${rel('r2', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml')}${rel('r3', `${REL}/extended-properties`, 'docProps/app.xml')}${thumb ? rel('r4', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail', 'docProps/thumbnail.jpeg') : ''}</Relationships>`,
    'docProps/core.xml': `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"><dc:title>${esc(title)}</dc:title>${made ? `<dcterms:created>${made}</dcterms:created>` : ''}</cp:coreProperties>`,
    'docProps/app.xml': `${XML}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">${app}</Properties>`,
    ...(thumb && { 'docProps/thumbnail.jpeg': thumb }),
    ...files,
  });
}

/* paras: words, or { t, style, bold, rtl, list, del, table: [[…]], page: true } */
function docx({ paras = [], title, made, pages, thumb, macro } = {}) {
  const run = (t, bold) => `<w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
  const para = (x) => {
    const p = typeof x === 'string' ? { t: x } : x;
    if (p.page) return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    if (p.table) return `<w:tbl>${p.table.map((r) => `<w:tr>${r.map((c) => `<w:tc><w:p>${run(c)}</w:p></w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`;
    const pr = `${p.style ? `<w:pStyle w:val="${p.style}"/>` : ''}${p.list ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : ''}${p.rtl ? '<w:bidi/>' : ''}`;
    return `<w:p>${pr ? `<w:pPr>${pr}</w:pPr>` : ''}${p.del ? `<w:del>${run(p.del).replace(/w:t/g, 'w:delText')}</w:del>` : ''}${run(p.t || '', p.bold)}</w:p>`;
  };
  const type = macro ? 'application/vnd.ms-word.document.macroEnabled.main+xml' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
  return office('word/document.xml', type, { 'word/document.xml': `${XML}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paras.map(para).join('')}<w:sectPr/></w:body></w:document>` }, { title, made, thumb, app: pages ? `<Pages>${pages}</Pages>` : '' });
}

/* sheets: [{ name, rows: [[…]], hidden }]; a cell is words, a number, { date: 'YYYY-MM-DD' } or { percent: 0.2 } */
function xlsx({ sheets = [], title, made } = {}) {
  const strings = [];
  const index = new Map();
  const word = (t) => {
    if (!index.has(t)) { index.set(t, strings.length); strings.push(t); }
    return index.get(t);
  };
  const files = {};
  const col = (i) => String.fromCharCode(65 + i);
  sheets.forEach((s, n) => {
    const rows = s.rows.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => {
      const ref = `${col(x)}${y + 1}`;
      if (v === '' || v === null) return '';
      if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
      if (v.date) return `<c r="${ref}" s="1"><v>${Math.round((Date.parse(v.date) - Date.UTC(1899, 11, 30)) / 864e5)}</v></c>`;
      if (v.percent !== undefined) return `<c r="${ref}" s="2"><v>${v.percent}</v></c>`;
      return `<c r="${ref}" t="s"><v>${word(v)}</v></c>`;
    }).join('')}</row>`).join('');
    files[`xl/worksheets/sheet${n + 1}.xml`] = `${XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`;
  });
  files['xl/sharedStrings.xml'] = `${XML}<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${strings.map((t) => `<si><t>${esc(t)}</t></si>`).join('')}</sst>`;
  files['xl/styles.xml'] = `${XML}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="170" formatCode="dd/mm/yyyy"/></numFmts><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="170"/><xf numFmtId="9"/></cellXfs></styleSheet>`;
  files['xl/workbook.xml'] = `${XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheets>${sheets.map((s, n) => `<sheet name="${esc(s.name)}" sheetId="${n + 1}"${s.hidden ? ' state="hidden"' : ''} r:id="s${n + 1}"/>`).join('')}</sheets></workbook>`;
  files['xl/_rels/workbook.xml.rels'] = `${XML}<Relationships xmlns="${PKG}">${sheets.map((s, n) => `<Relationship Id="s${n + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${n + 1}.xml"/>`).join('')}<Relationship Id="x1" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="x2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`;
  return office('xl/workbook.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml', files, { title, made });
}

/* slides: [{ title, lines: [] }] */
function pptx({ slides = [], title, made } = {}) {
  const NS = `xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}"`;
  const files = {};
  slides.forEach((s, n) => {
    const sp = (type, lines) => `<p:sp><p:nvSpPr><p:nvPr><p:ph type="${type}"/></p:nvPr></p:nvSpPr><p:txBody>${lines.map((t) => `<a:p><a:r><a:t>${esc(t)}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp>`;
    files[`ppt/slides/slide${n + 1}.xml`] = `${XML}<p:sld ${NS}><p:cSld><p:spTree>${sp('title', [s.title])}${sp('body', s.lines || [])}${sp('sldNum', [String(n + 1)])}</p:spTree></p:cSld></p:sld>`;
  });
  files['ppt/presentation.xml'] = `${XML}<p:presentation ${NS}><p:sldIdLst>${slides.map((s, n) => `<p:sldId id="${256 + n}" r:id="s${n + 1}"/>`).join('')}</p:sldIdLst></p:presentation>`;
  files['ppt/_rels/presentation.xml.rels'] = `${XML}<Relationships xmlns="${PKG}">${slides.map((s, n) => `<Relationship Id="s${n + 1}" Type="${REL}/slide" Target="slides/slide${n + 1}.xml"/>`).join('')}</Relationships>`;
  return office('ppt/presentation.xml', 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml', files, { title, made });
}

function odf(kind, content, { made = '', pages = 0, thumb = null } = {}) {
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0"';
  return zip({
    mimetype: `application/vnd.oasis.opendocument.${kind}`,
    'content.xml': `${XML}<office:document-content ${NS}><office:body>${content}</office:body></office:document-content>`,
    'meta.xml': `${XML}<office:document-meta ${NS}><office:meta>${made ? `<meta:creation-date>${made}</meta:creation-date>` : ''}${pages ? `<meta:document-statistic meta:page-count="${pages}"/>` : ''}</office:meta></office:document-meta>`,
    'META-INF/manifest.xml': `${XML}<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>`,
    ...(thumb && { 'Thumbnails/thumbnail.png': thumb }),
  });
}

// An old Office container with these streams (each padded to 4096, so none is a "small" one). `inside`: streams of
// another file put inside this one.
function cfb(streams, inside = {}) {
  const S = 512;
  const top = Object.keys(streams);
  const deep = Object.keys(inside);
  const all = { ...streams, ...inside };
  const names = [...top, ...(deep.length ? ['ObjectPool'] : []), ...deep];
  const dirSectors = Math.ceil((names.length + 1) / 4);
  const fat = [];
  const chain = (n) => {
    const first = fat.length;
    for (let i = 0; i < n; i++) fat.push(i === n - 1 ? 0xfffffffe : first + i + 1);
    return first;
  };
  // How many sectors the table itself needs, and the sectors that list those past the first 109.
  const data = [...top, ...deep].reduce((n, k) => n + Math.ceil(Math.max(4096, all[k].length) / S), 0);
  let tables = 1;
  let lists = 0;
  while (tables * 128 < tables + lists + dirSectors + data) { tables++; lists = Math.ceil(Math.max(0, tables - 109) / 127); }
  for (let i = 0; i < tables; i++) fat.push(0xfffffffd);
  for (let i = 0; i < lists; i++) fat.push(0xfffffffc);
  const body = [];
  const entries = [];
  const NONE = 0xffffffff;
  const entry = (name, kind, first, size, right = NONE, child = NONE) => {
    const e = Buffer.alloc(128);
    e.write(name, 0, 'utf16le');
    e.writeUInt16LE(name.length * 2 + 2, 64);
    e[66] = kind;
    e.writeUInt32LE(NONE, 68);
    e.writeUInt32LE(right, 72);
    e.writeUInt32LE(child, 76);
    e.writeUInt32LE(first, 116);
    e.writeUInt32LE(size, 120);
    return e;
  };
  entries.push(entry('Root Entry', 5, 0xfffffffe, 0, NONE, 1));
  names.forEach((n, i) => {
    const last = i === names.length - 1 || (deep.length && n === 'ObjectPool');
    if (n === 'ObjectPool') { entries.push(entry(n, 1, 0, 0, NONE, i + 2)); return; }
    const d = Buffer.concat([all[n], Buffer.alloc(Math.max(0, 4096 - all[n].length))]);
    const sectors = Math.ceil(d.length / S);
    entries.push(entry(n, 2, chain(sectors), d.length, last ? NONE : i + 2));
    body.push(Buffer.concat([d, Buffer.alloc(sectors * S - d.length)]));
  });
  while (entries.length % 4) entries.push(Buffer.alloc(128));
  const dirAt = chain(dirSectors); // (at the end, where Office puts it in a file that grew)
  const table = Buffer.alloc(S * tables, 0xff);
  fat.forEach((v, i) => table.writeUInt32LE(v, i * 4));
  const h = Buffer.alloc(S);
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(h);
  h.writeUInt16LE(0x3e, 24);
  h.writeUInt16LE(3, 26);
  h.writeUInt16LE(0xfffe, 28);
  h.writeUInt16LE(9, 30);
  h.writeUInt16LE(6, 32);
  h.writeUInt32LE(tables, 44);
  h.writeUInt32LE(dirAt, 48);
  h.writeUInt32LE(4096, 56);
  h.writeUInt32LE(0xfffffffe, 60);
  h.writeUInt32LE(lists ? tables : 0xfffffffe, 68);
  h.writeUInt32LE(lists, 72);
  h.fill(0xff, 76);
  for (let i = 0; i < Math.min(109, tables); i++) h.writeUInt32LE(i, 76 + i * 4);
  const more = Buffer.alloc(S * lists, 0xff);
  for (let i = 109; i < tables; i++) more.writeUInt32LE(i, Math.floor((i - 109) / 127) * S + ((i - 109) % 127) * 4);
  for (let i = 0; i < lists; i++) more.writeUInt32LE(i === lists - 1 ? 0xfffffffe : tables + i + 1, i * S + S - 4);
  return Buffer.concat([h, table, more, ...body, ...entries]);
}

/*
 * pages: [{ lines: [ 'words' | { t, size, bold, at: [x, y], gap, font, hex } ], image: { jpeg, w, h } | { jpx, w, h }
 *             | { raw, w, h, filter, parms, space, bits, decode }, box, rotate, links: [{ rect, url | page | raw }] }]
 * script: JavaScript to run when opened. link: an address on page 1. form: a text field on page 1.
 * password: needed to open it (RC4, 40 bits: the oldest kind). owner: only a password against changes, so it opens
 * without one. action: any other thing to do when opened, as PDF writes it. info: { Title, CreationDate }. box: [w, h].
 * fonts: { K: '<<…>>' }: more fonts by name, for a line's font; a font that points to others takes a list, [n] being
 * the number of the nth (from 0).
 */
// About how wide a line of Times is, in ems: near enough to stand in the middle of its page.
const wide = (t) => [...t].reduce((n, c) => n + (/[A-Z]/.test(c) ? 0.69 : /[ .,’il]/.test(c) ? 0.27 : 0.47), 0);
function pdf({ pages = [], info = {}, script, link, form, password, owner, action, fonts = {}, box: paper = [595, 842] } = {}) {
  const objs = [null];
  const add = (v) => objs.push(v) - 1;
  const str = (s) => `(${String(s).replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7e]/g, (c) => { const n = c.charCodeAt(0); return n < 256 ? `\\${n.toString(8).padStart(3, '0')}` : { '–': '\\226', '—': '\\227', '’': '\\222', '“': '\\223', '”': '\\224', '•': '\\225', '€': '\\200' }[c] || '?'; })})`;
  const root = add(null);
  const tree = add(null);
  const f1 = add('<</Type/Font/Subtype/Type1/BaseFont/Times-Roman/Encoding/WinAnsiEncoding>>');
  const f2 = add('<</Type/Font/Subtype/Type1/BaseFont/Times-Bold/Encoding/WinAnsiEncoding>>');
  let more = '';
  for (const [k, v] of Object.entries(fonts)) {
    const list = [].concat(v);
    const first = objs.length;
    list.forEach((o) => add(typeof o === 'string' ? o.replace(/\[(\d+)\]R/g, (_, n) => `${first + Number(n)} 0 R`) : o));
    more += `/${k} ${first} 0 R`;
  }
  const kids = [];
  const go = []; // links inside the document: their pages are known only at the end
  pages.forEach((p, i) => {
    const box = p.box || paper;
    let y = box[1] - 72;
    let c = '';
    let res = '';
    if (p.image) {
      const im = p.image;
      const x = add({ dict: `/Type/XObject/Subtype/Image/Width ${im.w}/Height ${im.h}/ColorSpace/${im.space || (im.gray ? 'DeviceGray' : 'DeviceRGB')}/BitsPerComponent ${im.bits || 8}/Filter/${im.filter || (im.jpx ? 'JPXDecode' : 'DCTDecode')}${im.parms ? `/DecodeParms<<${im.parms}>>` : ''}${im.decode ? `/Decode[${im.decode}]` : ''}`, data: im.raw || im.jpx || im.jpeg });
      res = `/XObject<</I ${x} 0 R>>`;
      c += `q ${box[0]} 0 0 ${box[1]} 0 0 cm /I Do Q\n`;
    }
    for (const l of p.lines || []) {
      const o = typeof l === 'string' ? { t: l } : l;
      const size = o.size || 11;
      y -= (o.gap || 0) + size * 1.5;
      const at = o.at || [o.center && o.t ? (box[0] - wide(o.t) * size) / 2 : 72, y];
      c += `BT /${o.font || (o.bold ? 'B' : 'F')} ${size} Tf 1 0 0 1 ${at[0].toFixed(1)} ${at[1].toFixed(1)} Tm ${o.hex ? `<${o.hex}>` : str(o.t)} Tj ET\n`;
    }
    if (p.art) c = `q ${p.art} Q\n${c}`; // drawn under the words
    if (p.rule) c += `0.6 w 72 ${p.rule} m ${box[0] - 72} ${p.rule} l S\n`;
    const content = add({ dict: '', data: Buffer.from(c, 'latin1') });
    const notes = [];
    if (!i && link) notes.push(add(`<</Type/Annot/Subtype/Link/Rect[72 700 300 720]/Border[0 0 1]/A<</S/URI/URI${str(link)}>>>>`));
    if (!i && form) notes.push(add(`<</Type/Annot/Subtype/Widget/FT/Tx/T(name)/V${str(form)}/Rect[72 600 300 620]/DA(/F 11 Tf 0 g)/F 4>>`));
    for (const l of p.links || []) {
      const n = add(null);
      notes.push(n);
      go.push(() => { objs[n] = `<</Type/Annot/Subtype/Link/Rect[${l.rect.join(' ')}]/Border[0 0 0]${l.raw || (l.url ? `/A<</S/URI/URI${str(l.url)}>>` : `/Dest[${kids[l.page - 1]} 0 R/XYZ 0 ${box[1]} 0]`)}>>`; });
    }
    kids.push(add(`<</Type/Page/Parent ${tree} 0 R/MediaBox[0 0 ${box[0]} ${box[1]}]/Resources<</Font<</F ${f1} 0 R/B ${f2} 0 R${more}>>${res}>>/Contents ${content} 0 R${p.rotate ? `/Rotate ${p.rotate}` : ''}${notes.length ? `/Annots[${notes.map((n) => `${n} 0 R`).join(' ')}]` : ''}>>`));
    if (!i && form) form = { field: notes[notes.length - 1] };
  });
  for (const f of go) f();
  const js = script ? add(`<</S/JavaScript/JS${str(script)}>>`) : 0;
  objs[root] = `<</Type/Catalog/Pages ${tree} 0 R${js ? `/OpenAction ${js} 0 R` : action ? `/OpenAction${action}` : ''}${form ? `/AcroForm<</Fields[${form.field} 0 R]/NeedAppearances true/DR<</Font<</F ${f1} 0 R>>>>>>` : ''}>>`;
  objs[tree] = `<</Type/Pages/Count ${kids.length}/Kids[${kids.map((k) => `${k} 0 R`).join(' ')}]>>`;
  const about = Object.keys(info).length ? add(`<<${Object.entries(info).map(([k, v]) => `/${k}${str(v)}`).join('')}>>`) : 0;
  const id = crypto.createHash('md5').update(JSON.stringify([info, pages.length, password || owner || ''])).digest();
  let key = null;
  let enc = 0;
  if (password || owner) {
    const user = password || '';
    const PAD = Buffer.from('28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A', 'hex');
    const pad = (s) => Buffer.concat([Buffer.from(s, 'latin1'), PAD]).subarray(0, 32);
    const md5 = (b) => crypto.createHash('md5').update(b).digest();
    const O = rc4(md5(pad(owner || password)).subarray(0, 5), pad(user));
    const P = Buffer.alloc(4);
    P.writeInt32LE(-4);
    key = md5(Buffer.concat([pad(user), O, P, id])).subarray(0, 5);
    enc = add(`<</Filter/Standard/V 1/R 2/P -4/O<${O.toString('hex')}>/U<${rc4(key, PAD).toString('hex')}>>>`);
  }
  const crypt = (n, b) => {
    if (!key) return b;
    const k = crypto.createHash('md5').update(Buffer.concat([key, Buffer.from([n & 255, (n >> 8) & 255, (n >> 16) & 255, 0, 0])])).digest().subarray(0, 10);
    return rc4(k, b);
  };
  const out = [Buffer.from('%PDF-1.5\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  let at = out[0].length;
  const off = [];
  objs.forEach((o, n) => {
    if (!n) return;
    off[n] = at;
    const packed = o.dict !== undefined ? crypt(n, o.dict ? o.data : zlib.deflateSync(o.data)) : null;
    const b = packed
      ? Buffer.concat([Buffer.from(`${n} 0 obj\n<<${o.dict}/Length ${packed.length}${o.dict ? '' : '/Filter/FlateDecode'}>>\nstream\n`, 'latin1'), packed, Buffer.from('\nendstream\nendobj\n')])
      : Buffer.from(`${n} 0 obj\n${o}\nendobj\n`, 'latin1');
    out.push(b);
    at += b.length;
  });
  out.push(Buffer.from(`xref\n0 ${objs.length}\n0000000000 65535 f \n${off.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${objs.length}/Root ${root} 0 R${about ? `/Info ${about} 0 R` : ''}/ID[<${id.toString('hex')}><${id.toString('hex')}>]${enc ? `/Encrypt ${enc} 0 R` : ''}>>\nstartxref\n${at}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(out);
}

/*
 * A small scanned page, 160 by 224, as each kind of scanner writes it: a black block top left, lines below, and in
 * colour a red block top right, so a check can see that it is the right way up. Made once with Python's PIL.
 */
const SCANS = {
  gray: '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//wAALCADgAKABAREA/8QAHwAAAQUBAQ' +
    'EBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVW' +
    'V1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oACAEBAAA/APTqKKKKKKKKKK' +
    'KKKKKKKKKK5jxn4u/4RX7H/oH2v7Vv/wCW3l7du3/ZOfvfpXMf8Lc/6gP/AJN//YUf8Lc/6gP/AJN//YUf8Lc/6gP/AJN//YUf8Lc/6gP/AJN//YUf8Lc/6gP/AJN//YUf8Lc/6gP/AJN//YVa0v4o' +
    '/wBoarZ2P9i+X9pnSHf9qzt3MBnGznrXolFcvrPi/wDsvVJrL7B5vlbfn87bnKg9Np9apf8ACf8A/UL/APJj/wCxo/4T/wD6hf8A5Mf/AGNH/Cf/APUL/wDJj/7Gj/hP/wDqF/8Akx/9jR/wn/8A1C' +
    '//ACY/+xo/4T//AKhf/kx/9jW14c8Qf279p/0XyPI2/wDLTduzn2HpW3RXmPxn/wCYN/23/wDadeYUUUUUVqeGP+Rq0j/r9h/9DFfRNFeX+Mv+RovP+Af+gLWJRRRRRXbfDn/mI/8AbL/2eu1orzH4' +
    'z/8AMG/7b/8AtOvMKKKKKK1PDH/I1aR/1+w/+hivomivL/GX/I0Xn/AP/QFrEooooortvhz/AMxH/tl/7PXa0V5j8Z/+YN/23/8AadeYUUUUUVqeGP8AkatI/wCv2H/0MV9E0V5f4y/5Gi8/4B/6At' +
    'YlFFFFFdt8Of8AmI/9sv8A2eu1orzH4z/8wb/tv/7TrzCiiiiitTwx/wAjVpH/AF+w/wDoYr6Jory/xl/yNF5/wD/0BaxKKKKKK7b4c/8AMR/7Zf8As9drRWF4n8KWHif7N9vmuY/s2/Z5LKM7sZzk' +
    'H+6Kwf8AhVWg/wDP3qX/AH8j/wDiKP8AhVWg/wDP3qX/AH8j/wDiKP8AhVWg/wDP3qX/AH8j/wDiKP8AhVWg/wDP3qX/AH8j/wDiKP8AhVWg/wDP3qX/AH8j/wDiKP8AhVWg/wDP3qX/AH8j/wDiKs' +
    'WHw00Sw1C2vYbrUGkt5VlQNIhBKkEZ+TpxXZ0Vg6n4T0/U7+W8nmuVkkxkIygcADuD6VV/4QXSv+fi8/77X/4mj/hBdK/5+Lz/AL7X/wCJo/4QXSv+fi8/77X/AOJo/wCEF0r/AJ+Lz/vtf/iaP+EF' +
    '0r/n4vP++1/+Jo/4QXSv+fi8/wC+1/8Aia1NF0K10Xzvsskz+dt3eYQcYzjGAPWtSiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiuY8Z+Ef+Eq+x/6f9k+y7/+WP' +
    'mbt23/AGhj7v61zH/Co/8AqPf+Sn/2dH/Co/8AqPf+Sn/2dH/Co/8AqPf+Sn/2dH/Co/8AqPf+Sn/2dH/Co/8AqPf+Sn/2dH/Co/8AqPf+Sn/2dH/Co/8AqPf+Sn/2dH/Co/8AqPf+Sn/2dH/Co/8A' +
    'qPf+Sn/2dH/Co/8AqPf+Sn/2dH/Co/8AqPf+Sn/2dH/Co/8AqPf+Sn/2dH/Co/8AqPf+Sn/2dH/Co/8AqPf+Sn/2ddj4Q8Of8IxpUtj9r+1eZOZt/l7MZVRjGT/d/Wt2iiiuY8Z+Lv8AhFfsf+gfa/' +
    'tW/wD5beXt27f9k5+9+lcx/wALc/6gP/k3/wDYUf8AC3P+oD/5N/8A2FH/AAtz/qA/+Tf/ANhR/wALc/6gP/k3/wDYUf8AC3P+oD/5N/8A2FH/AAtz/qA/+Tf/ANhR/wALc/6gP/k3/wDYUf8AC3P+' +
    'oD/5N/8A2FH/AAtz/qA/+Tf/ANhR/wALc/6gP/k3/wDYV6Jpd5/aGlWd95fl/aYEm2Zzt3KDjPfrVqiiiiiiiiiiiiiiiiiiiiiiiiiiiuY8Z+Ef+Eq+x/6f9k+y7/8Alj5m7dt/2hj7v61zH/Co/w' +
    'DqPf8Akp/9nR/wqP8A6j3/AJKf/Z0f8Kj/AOo9/wCSn/2dH/Co/wDqPf8Akp/9nR/wqP8A6j3/AJKf/Z0f8Kj/AOo9/wCSn/2dH/Co/wDqPf8Akp/9nR/wqP8A6j3/AJKf/Z0f8Kj/AOo9/wCSn/2d' +
    'H/Co/wDqPf8Akp/9nR/wqP8A6j3/AJKf/Z0f8Kj/AOo9/wCSn/2deiaXZ/2fpVnY+Z5n2aBId+MbtqgZx26VaooooormPGfi7/hFfsf+gfa/tW//AJbeXt27f9k5+9+lcx/wtz/qA/8Ak3/9hR/wtz' +
    '/qA/8Ak3/9hR/wtz/qA/8Ak3/9hR/wtz/qA/8Ak3/9hR/wtz/qA/8Ak3/9hR/wtz/qA/8Ak3/9hR/wtz/qA/8Ak3/9hR/wtz/qA/8Ak3/9hR/wtz/qA/8Ak3/9hR/wtz/qA/8Ak3/9hR/wtz/qA/8A' +
    'k3/9hR/wtz/qA/8Ak3/9hR/wtz/qA/8Ak3/9hR/wtz/qA/8Ak3/9hXoml3n9oaVZ33l+X9pgSbZnO3coOM9+tWqKKKKKKKKKKKKKKKKKKKKKKK5jxn4R/wCEq+x/6f8AZPsu/wD5Y+Zu3bf9oY+7+t' +
    'cx/wAKj/6j3/kp/wDZ0f8ACo/+o9/5Kf8A2dH/AAqP/qPf+Sn/ANnR/wAKj/6j3/kp/wDZ0f8ACo/+o9/5Kf8A2dH/AAqP/qPf+Sn/ANnR/wAKj/6j3/kp/wDZ0f8ACo/+o9/5Kf8A2dH/AAqP/qPf' +
    '+Sn/ANnVrS/hd/Z+q2d9/bXmfZp0m2fZcbtrA4zv46V6JRRRRRRRRXMeM/F3/CK/Y/8AQPtf2rf/AMtvL27dv+yc/e/SuY/4W5/1Af8Ayb/+wo/4W5/1Af8Ayb/+wo/4W5/1Af8Ayb/+wo/4W5/1Af' +
    '8Ayb/+wo/4W5/1Af8Ayb/+wo/4W5/1Af8Ayb/+wo/4W5/1Af8Ayb/+wo/4W5/1Af8Ayb/+wo/4W5/1Af8Ayb/+wo/4W5/1Af8Ayb/+wo/4W5/1Af8Ayb/+wq1pfxR/tDVbOx/sXy/tM6Q7/tWdu5gM' +
    '42c9a9EoooooooooooooooooooooooooormPGfhH/hKvsf8Ap/2T7Lv/AOWPmbt23/aGPu/rXMf8Kj/6j3/kp/8AZ0f8Kj/6j3/kp/8AZ0f8Kj/6j3/kp/8AZ0f8Kj/6j3/kp/8AZ0f8Kj/6j3/kp/' +
    '8AZ0f8Kj/6j3/kp/8AZ0f8Kj/6j3/kp/8AZ0f8Kj/6j3/kp/8AZ0f8Kj/6j3/kp/8AZ0f8Kj/6j3/kp/8AZ0f8Kj/6j3/kp/8AZ0f8Kj/6j3/kp/8AZ0f8Kj/6j3/kp/8AZ1a0v4Xf2fqtnff215n2' +
    'adJtn2XG7awOM7+OleiUUUUVzHjPxd/wiv2P/QPtf2rf/wAtvL27dv8AsnP3v0rmP+Fuf9QH/wAm/wD7Cj/hbn/UB/8AJv8A+wo/4W5/1Af/ACb/APsKP+Fuf9QH/wAm/wD7Cj/hbn/UB/8AJv8A+w' +
    'o/4W5/1Af/ACb/APsKP+Fuf9QH/wAm/wD7Cj/hbn/UB/8AJv8A+wo/4W5/1Af/ACb/APsK3fCHjr/hJ9Vlsf7N+y+XAZt/n784ZRjG0f3v0rsaKKKKKKKKKKKKKKKKKKKKKKKKKKKK5jxn4R/4Sr7H' +
    '/p/2T7Lv/wCWPmbt23/aGPu/rXMf8Kj/AOo9/wCSn/2dH/Co/wDqPf8Akp/9nR/wqP8A6j3/AJKf/Z0f8Kj/AOo9/wCSn/2dH/Co/wDqPf8Akp/9nR/wqP8A6j3/AJKf/Z0f8Kj/AOo9/wCSn/2dH/' +
    'Co/wDqPf8Akp/9nR/wqP8A6j3/AJKf/Z0f8Kj/AOo9/wCSn/2dH/Co/wDqPf8Akp/9nW74Q8C/8Ixqst9/aX2rzIDDs8jZjLKc53H+7+tdjRRRRRRXMeM/F3/CK/Y/9A+1/at//Lby9u3b/snP3v0r' +
    'mP8Ahbn/AFAf/Jv/AOwo/wCFuf8AUB/8m/8A7Cj/AIW5/wBQH/yb/wDsKP8Ahbn/AFAf/Jv/AOwo/wCFuf8AUB/8m/8A7Cj/AIW5/wBQH/yb/wDsKP8Ahbn/AFAf/Jv/AOwo/wCFuf8AUB/8m/8A7C' +
    'j/AIW5/wBQH/yb/wDsKP8Ahbn/AFAf/Jv/AOwo/wCFuf8AUB/8m/8A7Cj/AIW5/wBQH/yb/wDsKP8Ahbn/AFAf/Jv/AOwrd8IeOv8AhJ9Vlsf7N+y+XAZt/n784ZRjG0f3v0rsaKKKKKKKKKKKKKKK' +
    'KKKKKKKKK5jxn4R/4Sr7H/p/2T7Lv/5Y+Zu3bf8AaGPu/rXMf8Kj/wCo9/5Kf/Z0f8Kj/wCo9/5Kf/Z0f8Kj/wCo9/5Kf/Z0f8Kj/wCo9/5Kf/Z0f8Kj/wCo9/5Kf/Z0f8Kj/wCo9/5Kf/Z0f8Kj/w' +
    'Co9/5Kf/Z0f8Kj/wCo9/5Kf/Z0f8Kj/wCo9/5Kf/Z0f8Kj/wCo9/5Kf/Z0f8Kj/wCo9/5Kf/Z0f8Kj/wCo9/5Kf/Z0f8Kj/wCo9/5Kf/Z0f8Kj/wCo9/5Kf/Z0f8Kj/wCo9/5Kf/Z1u+EPAv8AwjGq' +
    'y339pfavMgMOzyNmMspzncf7v612NFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFf/2Q==',
  rgb: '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',
  cmyk: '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' +
    'rsa7Guxooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooo' +
    'oooooooooooooooooooooor//Z',
  jpx: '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',
  g4: '//JAFf//////////////////8f////kgDwJ//H/JAHhs/8f8kAeGr/4/5IA8Df/x/yQB4Z//H/JAHhp/+P+SAPBT/8f8kAeDH/j/kgDwa//H/JAHgy/+P+SAyF/4///4AIAI',
};
function scan(kind) {
  const raw = Buffer.from(SCANS[kind === 'jbig2' ? 'g4' : kind], 'base64');
  const at = { raw, w: 160, h: 224 };
  if (kind === 'gray') return { ...at, filter: 'DCTDecode', space: 'DeviceGray' };
  if (kind === 'cmyk') return { ...at, filter: 'DCTDecode', space: 'DeviceCMYK', decode: '1 0 1 0 1 0 1 0' };
  if (kind === 'jpx') return { ...at, filter: 'JPXDecode' };
  if (kind === 'g4') return fax(raw, 160, 224);
  if (kind === 'jbig2') return jbig2(raw, 160, 224);
  return { ...at, filter: 'DCTDecode' };
}
const fax = (raw, w, h) => ({ raw, w, h, bits: 1, space: 'DeviceGray', filter: 'CCITTFaxDecode', parms: `/K -1/Columns ${w}/Rows ${h}` });
// JBIG2 can hold the very bytes of a fax page: one page, one region that says so.
function jbig2(raw, w, h) {
  const u32 = (...v) => { const b = Buffer.alloc(v.length * 4); v.forEach((n, i) => b.writeUInt32BE(n >>> 0, i * 4)); return b; };
  const part = (n, kind, data) => Buffer.concat([u32(n), Buffer.from([kind, 0, 1]), u32(data.length), data]);
  return { raw: Buffer.concat([part(0, 48, Buffer.concat([u32(w, h, 0, 0), Buffer.from([0, 0, 0])])), part(1, 38, Buffer.concat([u32(w, h, 0, 0), Buffer.from([0, 1]), raw]))]), w, h, bits: 1, space: 'DeviceGray', filter: 'JBIG2Decode' };
}
function rc4(key, data) {
  const s = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i++) { j = (j + s[i] + key[i % key.length]) & 255; [s[i], s[j]] = [s[j], s[i]]; }
  const out = Buffer.alloc(data.length);
  for (let n = 0, i = 0, j = 0; n < data.length; n++) {
    i = (i + 1) & 255;
    j = (j + s[i]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
    out[n] = data[n] ^ s[(s[i] + s[j]) & 255];
  }
  return out;
}

// ─── Maya Okafor's documents (she is the made-up person of the screenshots) ───
const clause = (n, head, text) => [{ t: `${n}.  ${head}`, bold: true, size: 12, gap: 14 }, ...wrap(text, 84)];
function wrap(t, n) {
  const out = [];
  let line = '';
  for (const w of t.split(' ')) {
    if (line && line.length + w.length + 1 > n) { out.push(line); line = w; } else line += (line ? ' ' : '') + w;
  }
  return line ? [...out, line] : out;
}
// The frame and the seal of a certificate, on a page of 842 by 595.
const certificate = '0.99 0.97 0.91 rg 0 0 842 595 re f 0.68 0.50 0.17 RG 5 w 28 28 786 539 re S 1 w 38 38 766 519 re S 0.72 0.53 0.18 rg '
  + `${Array.from({ length: 48 }, (_, i) => { const r = i % 2 ? 44 : 38; const a = (i * Math.PI) / 24; return `${(421 + r * Math.cos(a)).toFixed(1)} ${(115 + r * Math.sin(a)).toFixed(1)} ${i ? 'l' : 'm'}`; }).join(' ')} f`
  + ` 0.99 0.94 0.78 RG 2 w ${Array.from({ length: 48 }, (_, i) => `${(421 + 30 * Math.cos((i * Math.PI) / 24)).toFixed(1)} ${(115 + 30 * Math.sin((i * Math.PI) / 24)).toFixed(1)} ${i ? 'l' : 'm'}`).join(' ')} s`;
function contract() {
  const heads = [['Parties', 'This agreement is made between Helena Duarte, the Landlord, and Maya Okafor, the Tenant, for the flat at Rua das Flores 18, second floor, Lisbon.'], ['Term', 'The tenancy begins on 3 September 2018 and runs for twelve months. It continues from month to month afterwards unless either party ends it in writing.'], ['Rent', 'The Tenant shall pay 850 euros each month, on or before the fifth day, by bank transfer to the account named by the Landlord.'], ['Deposit', 'A deposit of two months of rent is paid on signing. It is returned within thirty days of the end of the tenancy, less the cost of any damage.'], ['Use', 'The flat is used as a private home by the Tenant only. Guests may stay for up to three weeks at a time.'], ['Bills', 'Water, electricity, gas and internet are paid by the Tenant from the first day. The Landlord pays the building charges.'], ['Keys', 'The Tenant receives two sets of keys. All keys are returned to the Landlord on the last day.'], ['Repairs', 'The Tenant tells the Landlord promptly of any damage. The Landlord arranges the necessary repairs within a reasonable time.'], ['Notice', 'Either party may end this agreement by giving the other at least thirty days of written notice, delivered to the address stated above.'], ['Inspection', 'The Landlord may enter the flat at a reasonable hour after giving at least twenty-four hours of notice.']];
  return Array.from({ length: 12 }, (_, i) => ({
    lines: [
      ...(i ? [] : [{ t: 'RESIDENTIAL RENTAL AGREEMENT', bold: true, size: 18, center: true }, { t: 'Rua das Flores 18, Lisbon', size: 12, center: true, gap: 6 }, { t: '', gap: 10 }]),
      ...[0, 1, 2, 3, 4].flatMap((k) => { const h = heads[(i * 5 + k) % heads.length]; return clause(i * 5 + k + 1, h[0], `${h[1]} ${i > 1 ? 'The same applies to the balcony, the storage room and everything listed in the inventory.' : ''}`.trim()); }),
      { t: String(i + 1), at: [295, 40] },
    ],
  }));
}
function set(dir) {
  const files = {
    'Home/Rental contract, Rua das Flores.pdf': pdf({ pages: contract(), info: { Title: 'Residential rental agreement', CreationDate: "D:20180903101500+01'00'" } }),
    'Home/Moving budget.xlsx': xlsx({ made: '2024-02-11T09:20:00Z', sheets: [{ name: 'Budget', rows: [['Item', 'Paid on', 'Cost', 'Share'], ['Van and two movers', { date: '2024-02-24' }, 350, { percent: 0.18 }], ['First month of rent', { date: '2024-02-27' }, 1200, { percent: 0.62 }], ['Boxes and tape', { date: '2024-02-20' }, 45, { percent: 0.02 }], ['Paint, two rooms', { date: '2024-03-02' }, 130, { percent: 0.07 }], ['Bookshelf', { date: '2024-03-09' }, 210, { percent: 0.11 }], ['', '', '', ''], ['Total', '', 1935, { percent: 1 }]] }, { name: 'Later', rows: [['Curtains']] }] }),
    'Family/Speech for Grandma’s 80th.docx': docx({ made: '2022-05-14T18:00:00Z', pages: 2, paras: [{ t: 'Speech for Grandma’s 80th', style: 'Title' }, 'Good evening, everyone. For those I haven’t met, I am Maya, the one who broke the blue teapot and let my cousin take the blame.', 'Grandma, you taught me three things. How to fold a letter so it feels like a present. How to listen to the end of a story, even the long ones. And that a table can always take one more chair.', { t: 'Things to mention', style: 'Heading1' }, { t: 'The summer of the leaking roof', list: true }, { t: 'Her first phone call to me in Lisbon', list: true }, { t: 'The recipe nobody has written down', list: true }, 'So please raise your glasses to eighty years, and to the next chair at the table.'] }),
    'Pottery/Course notes.txt': Buffer.from('POTTERY COURSE, SPRING 2023\r\n\r\nWeek 1: centring. Slow hands, steady foot.\r\nWeek 2: pulling the walls. Stop before it feels thin.\r\nWeek 3: handles. Make three, keep one.\r\nWeek 4: glazing. The green one runs, so leave a finger’s width at the foot.\r\n\r\nKiln opens on 6 May. Bring newspaper.\r\n'),
    'Pottery/Pottery course certificate.pdf': pdf({ box: [842, 595], info: { CreationDate: 'D:20230506120000Z' }, pages: [{ art: certificate, lines: [{ t: '', gap: 70 }, { t: 'Certificate of completion', bold: true, size: 40, center: true }, { t: 'awarded to', size: 18, center: true, gap: 12 }, { t: 'Maya Okafor', bold: true, size: 36, center: true, gap: 4 }, { t: 'Pottery for beginners, twelve weeks', size: 20, center: true, gap: 6 }, { t: 'Lisbon, 6 May 2023', size: 16, center: true }] }] }),
    'Work/First job contract.pdf': pdf({ info: { CreationDate: 'D:20140601090000Z' }, pages: Array.from({ length: 6 }, (_, i) => ({ lines: [...(i ? [] : [{ t: 'CONTRACT OF EMPLOYMENT', bold: true, size: 18, center: true }, { t: '', gap: 14 }]), ...clause(i * 2 + 1, i ? 'Hours and leave' : 'Position', 'The Employee joins the studio as a junior illustrator, reporting to the art director. The working week is thirty-seven and a half hours, with twenty-five days of paid leave a year.'), ...clause(i * 2 + 2, 'Confidentiality', 'The Employee keeps private what is learned about the clients of the studio, during the employment and for two years afterwards.'), { t: String(i + 1), at: [295, 40] }] })) }),
    'Work/Portfolio talk.pptx': pptx({ made: '2019-10-02T08:00:00Z', slides: [{ title: 'Drawing cities', lines: ['Five years of sketchbooks', 'Maya Okafor, October 2019'] }, { title: 'Lisbon', lines: ['Hills', 'Tiles'] }, { title: 'Thank you' }] }),
    'رسالة من جدتي.txt': Buffer.from('حبيبتي مايا،\r\n\r\nوصلتني رسالتك يوم الخميس وقرأتها مرتين. البيت هادئ من دونك، والتينة في الحديقة أثمرت هذا العام.\r\n\r\nلا تنسي أن تأكلي جيدًا.\r\n\r\nجدتك\r\n'),
  };
  const when = { 'Pottery/Course notes.txt': '2023-02-04', 'رسالة من جدتي.txt': '2008-06-12' };
  for (const [name, b] of Object.entries(files)) {
    const f = path.join(dir, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, b);
    const t = new Date(when[name] || '2024-03-10T10:00:00Z');
    fs.utimesSync(f, t, t);
  }
  return Object.keys(files);
}

// Drawn once on a canvas in Edge (tests/fixtures/scan-letter.jpg and scan-diploma.jpg).
function papers(dir) {
  const from = path.join(__dirname, '..', 'tests', 'fixtures');
  const files = { 'Family/Letter from Grandma.jpg': ['scan-letter.jpg', '2008-06-20'], 'Work/University diploma.jpg': ['scan-diploma.jpg', '2011-08-02'] };
  for (const [name, [file, day]] of Object.entries(files)) {
    const f = path.join(dir, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.copyFileSync(path.join(from, file), f);
    fs.utimesSync(f, new Date(day), new Date(day));
  }
  return Object.keys(files);
}

module.exports = { zip, docx, xlsx, pptx, odf, cfb, pdf, scan, fax, jbig2, set, papers };

if (require.main === module) {
  const dir = process.argv[2];
  if (!dir) { console.error('node tools/make-documents.cjs <folder>'); process.exit(1); }
  console.log(set(path.resolve(dir)).join('\n'));
}
