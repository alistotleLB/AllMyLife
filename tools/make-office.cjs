/*
 * Made-up Word and PowerPoint files, for the checks (tests/office-pages.cjs) and to look at: nothing here comes from a real person or company.
 *   node tools/make-office.cjs <folder>       writes them all
 *   const F = require('./make-office.cjs'); F.all()   -> { 'contract.docx': bytes, … }
 * They are built part by part the way Word and PowerPoint write them (styles, theme, numbering, masters, layouts).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const M = require('./make-documents.cjs');

const ROOT = path.join(__dirname, '..');
const photo = (n) => fs.readFileSync(path.join(ROOT, 'demo', 'photos', `${n}.jpg`));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const OD = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PK = 'http://schemas.openxmlformats.org/package/2006';
const NS = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${OD}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"`;
const PN = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${OD}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"`;

// ─── pictures made here ───
function png(w, h, at, alpha = false) {
  const n = alpha ? 4 : 3;
  const raw = Buffer.alloc(h * (1 + w * n));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = at(x, y); const o = y * (1 + w * n) + 1 + x * n; for (let i = 0; i < n; i++) raw[o + i] = c[i]; }
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(zlib.crc32(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = alpha ? 6 : 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 3 })), chunk('IEND', Buffer.alloc(0))]);
}
// The studio's mark: a bowl in a circle.
const logo = (ink = [159, 74, 48]) => png(240, 240, (x, y) => {
  let a = 0;
  for (let i = 0; i < 9; i++) {
    const X2 = x + (i % 3) / 3 - 120; const Y = y + Math.floor(i / 3) / 3 - 120;
    const r = Math.hypot(X2, Y);
    const ring = r < 116 && r > 104;
    const bowl = Y > -8 && Math.hypot(X2 / 1.0, (Y + 8) / 0.92) < 64 && Y < 50;
    const foot = Math.abs(X2) < 26 && Y >= 48 && Y < 58;
    const steam = [-26, 0, 26].some((c) => Math.abs(X2 - c - 6 * Math.sin(Y / 9)) < 3.6 && Y < -20 && Y > -58);
    if (ring || bowl || foot || steam) a++;
  }
  return [...ink, Math.round((a / 9) * 255)];
}, true);
// A big photo: dunes at evening, 24 million pixels.
const dunes = (w = 6000, h = 4000) => {
  const ridge = [0.52, 0.6, 0.7, 0.84].map((b, i) => Float64Array.from({ length: w }, (_, x) => h * (b + 0.05 * Math.sin(x / (w * (0.09 + i * 0.03)) + i * 2) + 0.022 * Math.sin(x / (w * 0.031) + i) )));
  const tone = [[201, 132, 104], [178, 98, 74], [140, 68, 58], [92, 44, 46]];
  return png(w, h, (x, y) => {
    for (let i = 3; i >= 0; i--) if (y > ridge[i][x]) { const d = Math.min(1, (y - ridge[i][x]) / (h * 0.16)); const g = ((x * 7 + y * 13) % 11) / 2; return tone[i].map((c) => Math.round(c * (1.08 - d * 0.3) + g)); }
    const t = y / (h * 0.6); const s = Math.max(0, 1 - Math.hypot(x - w * 0.68, y - h * 0.4) / (h * 0.42));
    return Math.hypot(x - w * 0.68, y - h * 0.4) < h * 0.045 ? [255, 246, 220] : [Math.min(255, 92 + 150 * t + 90 * s), Math.min(255, 96 + 78 * t + 80 * s), Math.min(255, 140 - 10 * t + 30 * s)].map(Math.round);
  });
};
// A Windows metafile, the kind of drawing nothing in a page can show.
const emf = () => { const b = Buffer.alloc(200); b.writeUInt32LE(1, 0); b.writeUInt32LE(108, 4); b.write(' EMF', 40, 'latin1'); return b; };

// ─── the package ───
function pack(main, type, files, rels, extra = {}) {
  const kinds = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', emf: 'image/x-emf', gif: 'image/gif', xml: 'application/xml', rels: `application/vnd.openxmlformats-package.relationships+xml` };
  const out = {
    '[Content_Types].xml': `${X}<Types xmlns="${PK}/content-types">${Object.entries(kinds).map(([e, t]) => `<Default Extension="${e}" ContentType="${t}"/>`).join('')}<Override PartName="/${main}" ContentType="${type}"/></Types>`,
    '_rels/.rels': `${X}<Relationships xmlns="${PK}/relationships"><Relationship Id="rId1" Type="${OD}/officeDocument" Target="${main}"/></Relationships>`,
    ...files,
  };
  for (const [of, list] of Object.entries(rels)) {
    const dir = of.slice(0, of.lastIndexOf('/') + 1);
    out[`${dir}_rels/${of.slice(dir.length)}.rels`] = `${X}<Relationships xmlns="${PK}/relationships">${list.map(([id, t, target, ext]) => `<Relationship Id="${id}" Type="${/^http/.test(t) ? t : `${OD}/${t}`}" Target="${esc(target)}"${ext ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
  }
  return M.zip({ ...out, ...extra });
}
const theme = (name, c, major, minor) => `${X}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${name}"><a:themeElements><a:clrScheme name="${name}">${['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'].map((k, i) => `<a:${k}><a:srgbClr val="${c[i]}"/></a:${k}>`).join('')}</a:clrScheme><a:fontScheme name="${name}"><a:majorFont><a:latin typeface="${major}"/><a:ea typeface=""/><a:cs typeface=""/><a:font script="Arab" typeface="Times New Roman"/></a:majorFont><a:minorFont><a:latin typeface="${minor}"/><a:ea typeface=""/><a:cs typeface=""/><a:font script="Arab" typeface="Arial"/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:gradFill><a:gsLst><a:gs pos="0"><a:schemeClr val="phClr"><a:lumMod val="110000"/><a:tint val="67000"/></a:schemeClr></a:gs><a:gs pos="100000"><a:schemeClr val="phClr"/></a:gs></a:gsLst><a:lin ang="5400000" scaled="0"/></a:gradFill><a:gradFill><a:gsLst><a:gs pos="0"><a:schemeClr val="phClr"/></a:gs><a:gs pos="100000"><a:schemeClr val="phClr"><a:shade val="78000"/></a:schemeClr></a:gs></a:gsLst><a:lin ang="5400000" scaled="0"/></a:gradFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst/><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:tint val="95000"/></a:schemeClr></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;

// ─── Word, piece by piece ───
const run = (t, pr = '') => `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}${String(t).split(/(\t|\n)/).map((s) => (s === '\t' ? '<w:tab/>' : s === '\n' ? '<w:br/>' : s ? `<w:t xml:space="preserve">${esc(s)}</w:t>` : '')).join('')}</w:r>`;
const p = (inner, pr = '') => `<w:p>${pr ? `<w:pPr>${pr}</w:pPr>` : ''}${typeof inner === 'string' && !inner.startsWith('<') ? run(inner) : inner}</w:p>`;
const styled = (id, inner, pr = '') => p(inner, `<w:pStyle w:val="${id}"/>${pr}`);
const B = '<w:b/><w:bCs/>';
const ink = (c) => `<w:color w:val="${c}"/>`;
const size = (pt) => `<w:sz w:val="${pt * 2}"/><w:szCs w:val="${pt * 2}"/>`;
const jc = (v) => `<w:jc w:val="${v}"/>`;
const fld = (code, shown = '1', pr = '') => `<w:r><w:rPr>${pr}</w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:rPr>${pr}</w:rPr><w:t>${shown}</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
const E = (cm) => Math.round(cm * 360000);
let nid = 1;
const blip = (id, w, h, { crop = '', geom = 'rect', ln = '', link } = {}) => `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${++nid}" name="Picture"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip ${link ? `r:link="${link}"` : `r:embed="${id}"`}/>${crop ? `<a:srcRect ${crop}/>` : ''}<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${E(w)}" cy="${E(h)}"/></a:xfrm><a:prstGeom prst="${geom}"><a:avLst/></a:prstGeom>${ln}</pic:spPr></pic:pic></a:graphicData></a:graphic>`;
const inline = (id, w, h, o = {}) => `<w:r><w:drawing><wp:inline><wp:extent cx="${E(w)}" cy="${E(h)}"/><wp:docPr id="${++nid}" name="Picture" descr="${esc(o.alt || '')}"/>${blip(id, w, h, o)}</wp:inline></w:drawing></w:r>`;
const anchor = (graphic, w, h, { h: H = '<wp:positionH relativeFrom="column"><wp:align>right</wp:align></wp:positionH>', v = '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>', wrap = '<wp:wrapSquare wrapText="bothSides"/>', behind = 0 } = {}) => `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="144000" distR="144000" simplePos="0" relativeHeight="2" behindDoc="${behind}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>${H}${v}<wp:extent cx="${E(w)}" cy="${E(h)}"/>${wrap}<wp:docPr id="${++nid}" name="Thing"/>${graphic}</wp:anchor></w:drawing></w:r>`;
const box = (w, h, fill, inner, { geom = 'rect', ln = '<a:ln><a:noFill/></a:ln>', anchorAt = 'ctr' } = {}) => `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${E(w)}" cy="${E(h)}"/></a:xfrm><a:prstGeom prst="${geom}"><a:avLst/></a:prstGeom>${fill}${ln}</wps:spPr>${inner ? `<wps:txbx><w:txbxContent>${inner}</w:txbxContent></wps:txbx>` : ''}<wps:bodyPr lIns="180000" tIns="90000" rIns="180000" bIns="90000" anchor="${anchorAt}"/></wps:wsp></a:graphicData></a:graphic>`;
const solid = (c) => `<a:solidFill><a:srgbClr val="${c}"/></a:solidFill>`;
const both = (choice, fallback) => `<w:r><mc:AlternateContent><mc:Choice Requires="wps">${choice.replace(/^<w:r>|<\/w:r>$/g, '')}</mc:Choice><mc:Fallback><w:pict><v:rect><v:textbox><w:txbxContent>${p(fallback)}</w:txbxContent></v:textbox></v:rect></w:pict></mc:Fallback></mc:AlternateContent></w:r>`;
const cell = (inner, w, pr = '') => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${pr}</w:tcPr>${inner}</w:tc>`;
const fillc = (c) => `<w:shd w:val="clear" w:color="auto" w:fill="${c}"/>`;
const row = (cells, pr = '') => `<w:tr>${pr ? `<w:trPr>${pr}</w:trPr>` : ''}${cells.join('')}</w:tr>`;
const edgeOf = (k, c, sz = 4, v = 'single') => `<w:${k} w:val="${v}" w:sz="${sz}" w:space="0" w:color="${c}"/>`;
const table = (cols, rows, pr = '') => `<w:tbl><w:tblPr>${pr}</w:tblPr><w:tblGrid>${cols.map((c) => `<w:gridCol w:w="${c}"/>`).join('')}</w:tblGrid>${rows.join('')}</w:tbl>`;
const sect = ({ refs = '', type = '', w = 11906, h = 16838, m = [1440, 1300, 1300, 1300], cols = '', extra = '' } = {}) => `<w:sectPr>${refs}${type ? `<w:type w:val="${type}"/>` : ''}<w:pgSz w:w="${w}" w:h="${h}"/><w:pgMar w:top="${m[0]}" w:right="${m[1]}" w:bottom="${m[2]}" w:left="${m[3]}" w:header="600" w:footer="560" w:gutter="0"/>${cols}${extra}</w:sectPr>`;

function styles({ font = 'minor', sz = 11, after = 160, line = 259, head = '9F4A30', more = '' } = {}) {
  const f = font === 'minor' ? '<w:rFonts w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi" w:cstheme="minorBidi"/>' : `<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>`;
  const h = '<w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi" w:cstheme="majorBidi"/>';
  const st = (id, name, ppr, rpr, based = 'Normal') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="${based}"/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
  const grid = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((k) => edgeOf(k, '000000')).join('');
  return `${X}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr>${f}${size(sz)}<w:lang w:val="en-GB"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="${after}" w:line="${line}" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
${st('Title', 'Title', '<w:spacing w:before="0" w:after="60" w:line="240" w:lineRule="auto"/><w:contextualSpacing/>', `${h}<w:spacing w:val="-10"/>${size(28)}`)}
${st('Heading1', 'heading 1', '<w:keepNext/><w:keepLines/><w:spacing w:before="320" w:after="100"/><w:outlineLvl w:val="0"/>', `${h}${ink(head)}${size(16)}`)}
${st('Heading2', 'heading 2', '<w:keepNext/><w:keepLines/><w:spacing w:before="200" w:after="60"/><w:outlineLvl w:val="1"/>', `${h}${B}${size(12.5)}`)}
${st('Header', 'header', '<w:tabs><w:tab w:val="center" w:pos="4513"/><w:tab w:val="right" w:pos="9306"/></w:tabs><w:spacing w:after="0" w:line="240" w:lineRule="auto"/>', `${size(9)}${ink('6B6B6B')}`)}
${st('Footer', 'footer', '', '', 'Header')}
${st('FootnoteText', 'footnote text', '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>', size(9))}
${st('Quote', 'Quote', `<w:pBdr>${edgeOf('left', head, 24).replace('w:space="0"', 'w:space="10"')}</w:pBdr><w:spacing w:before="160" w:after="200"/><w:ind w:left="400" w:right="400"/>`, `<w:i/>${ink('404040')}${size(13)}`)}
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1" w:themeColor="hyperlink"/><w:u w:val="single"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>
<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:tblPr><w:tblBorders>${grid}</w:tblBorders></w:tblPr></w:style>
<w:style w:type="table" w:styleId="Bands"><w:name w:val="Grid Table 4 Accent 1"/><w:basedOn w:val="TableNormal"/><w:pPr><w:spacing w:before="50" w:after="50" w:line="240" w:lineRule="auto"/></w:pPr><w:tblPr><w:tblStyleRowBandSize w:val="1"/><w:tblBorders>${['top', 'bottom', 'insideH'].map((k) => edgeOf(k, 'E3B7A6')).join('')}</w:tblBorders></w:tblPr>
<w:tblStylePr w:type="firstRow"><w:rPr>${B}${ink('FFFFFF')}</w:rPr><w:tcPr>${fillc(head)}</w:tcPr></w:tblStylePr><w:tblStylePr w:type="lastRow"><w:rPr>${B}</w:rPr><w:tcPr><w:tcBorders>${edgeOf('top', head, 12)}</w:tcBorders></w:tcPr></w:tblStylePr><w:tblStylePr w:type="firstCol"><w:rPr>${B}</w:rPr></w:tblStylePr><w:tblStylePr w:type="band1Horz"><w:tcPr>${fillc('FBEFEA')}</w:tcPr></w:tblStylePr></w:style>${more}</w:styles>`;
}
const lvl = (i, fmt, text, left, hang, rpr = '', more = '') => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/>${more}<w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${left}" w:hanging="${hang}"/></w:pPr><w:rPr>${rpr}</w:rPr></w:lvl>`;
const numbering = `${X}<w:numbering ${NS}>
<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="multilevel"/>${lvl(0, 'decimal', '%1.', 480, 480, B)}${lvl(1, 'decimal', '%1.%2', 480, 480)}${lvl(2, 'lowerLetter', '(%3)', 960, 480)}</w:abstractNum>
<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${lvl(0, 'bullet', '\uf0b7', 720, 360, '<w:rFonts w:ascii="Symbol" w:hAnsi="Symbol" w:hint="default"/>')}${lvl(1, 'bullet', 'o', 1440, 360, '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:hint="default"/>')}</w:abstractNum>
<w:abstractNum w:abstractNumId="2">${lvl(0, 'hindiNumbers', '%1.', 600, 500, `${B}${ink('0B6E69')}`)}${lvl(1, 'arabicAbjad', '%2)', 1100, 460)}</w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="3"><w:abstractNumId w:val="2"/></w:num></w:numbering>`;
const num = (id, l = 0) => `<w:numPr><w:ilvl w:val="${l}"/><w:numId w:val="${id}"/></w:numPr>`;

function docx(body, { theme: th = theme('Clay', ['000000', 'FFFFFF', '3B2A25', 'F4ECE6', '9F4A30', 'D98E4A', '6B8F71', '2F6F8F', 'E3B34C', '7A4E7E', '0563C1', '954F72'], 'Cambria', 'Calibri'), style = styles(), rels = [], files = {}, settings = '', more = {}, own = {}, fonts = '' } = {}) {
  return pack('word/document.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml', {
    'word/document.xml': `${X}<w:document ${NS}><w:body>${body}</w:body></w:document>`,
    'word/styles.xml': style, 'word/numbering.xml': numbering, 'word/theme/theme1.xml': th,
    'word/settings.xml': `${X}<w:settings ${NS}><w:defaultTabStop w:val="720"/>${settings}<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`,
    'word/fontTable.xml': `${X}<w:fonts ${NS}>${fonts}</w:fonts>`,
    ...files,
  }, { 'word/document.xml': [['s1', 'styles', 'styles.xml'], ['s2', 'numbering', 'numbering.xml'], ['s3', 'theme', 'theme/theme1.xml'], ['s4', 'settings', 'settings.xml'], ['s5', 'fontTable', 'fontTable.xml'], ...rels], ...more, ...own });
}

// 1. A contract with a letterhead, clauses, a table, a note and places to sign.
function contract() {
  const head = `${X}<w:hdr ${NS}>${styled('Header', `${inline('h1', 1.35, 1.35, { alt: 'Kiln Lane Pottery' })}${run('  Kiln Lane Pottery', `<w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi"/>${ink('9F4A30')}${size(17)}<w:position w:val="22"/>`)}${run('\t\tStudio agreement', '<w:position w:val="22"/>')}`, `<w:pBdr>${edgeOf('bottom', '9F4A30', 8).replace('w:space="0"', 'w:space="6"')}</w:pBdr>`)}</w:hdr>`;
  const foot = `${X}<w:ftr ${NS}>${styled('Footer', `${run('14 Kiln Lane, Bristol BS1 6XN\t\tPage ')}${fld('PAGE')}${run(' of ')}${fld('NUMPAGES', '3')}`)}</w:ftr>`;
  const clause = (h) => styled('Heading2', run(h), `${num(1)}<w:spacing w:before="240" w:after="80"/>`);
  const c = (t) => p(typeof t === 'string' ? run(t) : t.join(''), `${num(1, 1)}${jc('both')}`);
  const sub = (t) => p(t, `${num(1, 2)}<w:spacing w:after="60"/>`);
  const w = [3300, 2600, 1500, 1906];
  const R = jc('right');
  const line = (a, b, n, t) => row([cell(p(a), w[0]), cell(p(b), w[1]), cell(p(n, jc('center')), w[2]), cell(p(t, R), w[3])]);
  const look = '<w:tblStyle w:val="Bands"/><w:tblW w:w="9306" w:type="dxa"/><w:tblLook w:val="0460" w:firstRow="1" w:lastRow="1" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/>';
  const sign = (a, b) => p(run(`${a}  \t\t${b}  \t`), '<w:tabs><w:tab w:val="left" w:pos="4200" w:leader="underscore"/><w:tab w:val="left" w:pos="4900"/><w:tab w:val="right" w:pos="9300" w:leader="underscore"/></w:tabs><w:spacing w:before="420" w:after="0"/>');
  const body = [
    p('12 March 2026', R),
    p('Maya Okafor\n3 Harbour Street\nBristol BS1 4QA', '<w:spacing w:after="280"/>'),
    styled('Title', 'Agreement for a shared studio place'),
    p(run('Between Kiln Lane Pottery (“the studio”) and Maya Okafor (“the member”)', `${ink('6B6B6B')}${size(12)}`), '<w:spacing w:after="240"/>'),
    p([run('This agreement sets out how the member may use the studio from '), run('1 April 2026', B), run(' to '), run('31 March 2027', B), run('. Please read it, ask about anything that isn’t clear, and sign both copies on the last page. One copy is yours to keep.')].join(''), jc('both')),
    clause('The place'),
    c('The studio gives the member one workbench, one wheel shared with two others, and a shelf for work that is drying. The bench is the one by the north window, marked 7 on the plan in the hall.'),
    c('The studio is open to members every day from 7 in the morning to 10 at night. The member has a key and may bring one guest at a time. The member:'),
    sub('locks the door and sets the alarm when leaving last;'),
    sub('keeps the walkway between the kilns clear;'),
    sub('never leaves a kiln that is heating without telling the person in charge.'),
    clause('What it costs'),
    c([run('The fee is paid on the first working day of each month. Glazes and clay are paid for by weight.'), '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="2"/></w:r>', run(' The table shows what is agreed for the first year.')]),
    table(w, [
      row([cell(p('What'), w[0]), cell(p('How it is counted'), w[1]), cell(p('Number', jc('center')), w[2]), cell(p('A year', R), w[3])], '<w:cantSplit/><w:tblHeader/>'),
      line('Workbench and shelf', 'Each month', '12', '£2,160.00'), line('Shared wheel', 'Each month', '12', '£540.00'),
      row([cell(p('Kiln firings'), w[0], '<w:vMerge w:val="restart"/><w:vAlign w:val="center"/>'), cell(p('Low firing, half a kiln'), w[1]), cell(p('10', jc('center')), w[2]), cell(p('£220.00', R), w[3])]),
      row([cell(p(''), w[0], '<w:vMerge/>'), cell(p('High firing, half a kiln'), w[1]), cell(p('6', jc('center')), w[2]), cell(p('£198.00', R), w[3])]),
      line('Evening class, “Throwing larger pots”', 'Each evening', '8', '£176.00'),
      row([cell(p('Total for the first year', R), w[0] + w[1] + w[2], '<w:gridSpan w:val="3"/>'), cell(p('£3,294.00', R), w[3])]),
    ], look),
    p('', '<w:spacing w:after="0"/>'),
    c([run('A payment that is more than fourteen days late may be charged a fee of '), run('£15', '<w:highlight w:val="yellow"/>'), run('. If money is short, talk to us first: we would rather find a way than lose a member.')]),
    clause('Care, damage and insurance'),
    c('The studio insures the building and the kilns. The member insures their own tools and finished work. Pots that crack or stick in a shared firing are nobody’s fault, and nobody pays for them.'),
    c('If the member breaks something that belongs to the studio, they say so the same day. Small things are replaced from the common jar; for anything over £50 the two sides agree on what is fair.'),
    c([run('The house rules are on the wall and at '), `<w:hyperlink r:id="web1">${run('kilnlane.example/house-rules', '<w:rStyle w:val="Hyperlink"/>')}</w:hyperlink>`, run('. If the rules and this agreement say different things, this agreement counts.')]),
    clause('Ending the agreement'),
    c('Either side may end it with one month’s notice in writing. The bench is left clean, the key is handed back, and the deposit of £180 is returned within ten days.'),
    c([run('The studio may end it at once only if someone’s safety was put at risk. '), `<w:del w:id="9" w:author="A" w:date="2026-01-01T00:00:00Z"><w:r><w:delText>A sentence that was struck out and must not show.</w:delText></w:r></w:del>`, `<w:ins w:id="10" w:author="A" w:date="2026-01-01T00:00:00Z">${run('In that case the rest of the month’s fee is paid back.')}</w:ins>`]),
    p('Signed by both sides in Bristol:', '<w:keepNext/><w:spacing w:before="360" w:after="0"/>'),
    sign('For the studio', 'The member'),
    p(run('Rosa Lindqvist, studio manager\tMaya Okafor', size(9.5)), '<w:tabs><w:tab w:val="left" w:pos="4900"/></w:tabs><w:spacing w:before="40"/>'),
    sect({ refs: '<w:headerReference w:type="default" r:id="hd1"/><w:footerReference w:type="default" r:id="ft1"/>', m: [2100, 1300, 1300, 1300] }),
  ].join('');
  return docx(body, {
    rels: [['hd1', 'header', 'header1.xml'], ['ft1', 'footer', 'footer1.xml'], ['fn', 'footnotes', 'footnotes.xml'], ['web1', 'hyperlink', 'https://kilnlane.example/house-rules', true]],
    files: { 'word/header1.xml': head, 'word/footer1.xml': foot, 'word/media/image1.png': logo(), 'word/footnotes.xml': `${X}<w:footnotes ${NS}><w:footnote w:type="separator" w:id="0">${p('')}</w:footnote><w:footnote w:id="2">${styled('FootnoteText', `<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r>${run(' The price list hangs next to the scales and changes at most twice a year.')}`)}</w:footnote></w:footnotes>` },
    more: { 'word/header1.xml': [['h1', 'image', 'media/image1.png']] },
  });
}

// 2. A newsletter: a banner, two columns, a big first letter, a shaded box, photos the words go around.
function newsletter() {
  const G = '2F6B4F';
  const Y = 'E9A23B';
  const h = (t) => styled('Heading1', t);
  const banner = both(anchor(box(21, 5.6, `<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="1F4D3A"/></a:gs><a:gs pos="100000"><a:srgbClr val="4E9A6B"/></a:gs></a:gsLst><a:lin ang="0" scaled="0"/></a:gradFill>`, [
    p(run('The Harbour Street Garden', `<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/>${ink('FFFFFF')}${size(34)}`), `<w:spacing w:after="40" w:line="240" w:lineRule="auto"/><w:ind w:left="900"/>`),
    p(run('NEWS FOR EVERYONE WITH MUDDY BOOTS  •  SPRING 2026', `${B}${ink('F6D9A0')}<w:spacing w:val="30"/>${size(10.5)}`), '<w:spacing w:after="0"/><w:ind w:left="940"/>'),
  ].join('')), 21, 5.6, { h: '<wp:positionH relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionH>', v: '<wp:positionV relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionV>', wrap: '<wp:wrapNone/>', behind: 1 }), 'The Harbour Street Garden');
  const li = (t) => p(t, `${num(2)}<w:spacing w:after="60"/><w:ind w:left="360" w:hanging="280"/>`);
  const sq = (id, w, side) => anchor(blip(id, w, w, { geom: 'roundRect' }), w, w, { h: `<wp:positionH relativeFrom="column"><wp:align>${side}</wp:align></wp:positionH>` });
  const wt = [1500, 1500, 1500];
  const day = (a, b, c) => row([cell(p(run(a, B)), 1150), cell(p(b), 2250), cell(p(c, jc('right')), 1096)]);
  const body = [
    p(banner, '<w:spacing w:before="0" w:after="2250"/>'),
    p(run('The lemon tree made it through the winter, the new beds are in, and on 18 April we eat outside again.', `<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/>${ink(G)}${size(16)}`), `<w:spacing w:after="200" w:line="264" w:lineRule="auto"/><w:sectPr>${'<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="1134" w:bottom="1000" w:left="1134" w:header="500" w:footer="500" w:gutter="0"/>'}</w:sectPr>`),
    h('A tree with a story'),
    `<w:p><w:pPr><w:framePr w:dropCap="drop" w:lines="3" w:wrap="around" w:vAnchor="text" w:hAnchor="text"/><w:spacing w:after="0" w:line="900" w:lineRule="exact"/></w:pPr>${run('W', `<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/>${ink(Y)}${size(50)}`)}</w:p>`,
    p('hen Tomasz carried the lemon tree up from the quay nine years ago, it had four leaves and a label nobody could read. Last week we counted thirty-one lemons. It spends the cold months behind the tiles of the south wall, wrapped in an old sail.', jc('both')),
    p([sq('i1', 3.9, 'right'), run('This spring it gets a bigger pot. The old one has been on the balcony since the first summer and has lost most of its glaze. Amina will throw the new one on her wheel, and everybody who wants to may press a leaf into the clay before it dries.')].join('')),
    p('Come on the last Sunday of March, bring gloves, and wear something that can get dirty.'),
    h('Five jobs before May'),
    li('Turn the compost and give the worms a day of peace.'), li('Paint the tool shed. We have green, and too much of it.'), li('Mend the fence by the bicycle stand.'), li('Sow beans, chard and the blue flowers for the bees.'), li('Label everything. Really everything, this time.'),
    p('<w:r><w:br w:type="column"/></w:r>', '<w:spacing w:after="0"/>'),
    p([run('Supper under the trees', `${B}${ink('FFFFFF')}${size(14)}`), run('\nSaturday 18 April, from 6 in the evening. Bring a dish, a chair and one person who has never been here.', ink('FFFFFF'))].join(''), `<w:pBdr>${['top', 'left', 'bottom', 'right'].map((k) => edgeOf(k, G, 4).replace('w:space="0"', 'w:space="8"')).join('')}</w:pBdr>${fillc(G)}<w:spacing w:before="120" w:after="240"/><w:ind w:left="180" w:right="180"/>`),
    p(inline('i2', 7.92, 4.85, { crop: 't="8000" b="30750"', alt: 'A picnic with a cake below a castle in the mist' }), '<w:spacing w:after="60"/>'),
    p(run('Last year’s picnic, a minute before the rain.', `<w:i/>${ink('6B6B6B')}${size(9)}`), '<w:spacing w:after="200"/>'),
    h('Who waters when'),
    table([1150, 2250, 1096], [row([cell(p('Day'), 1150), cell(p('Who'), 2250), cell(p('Time', jc('right')), 1096)], '<w:tblHeader/>'), day('Mon', 'Tomasz and Lin', '7:30'), day('Wed', 'Amina', '18:00'), day('Fri', 'The school class', '10:15'), day('Sun', 'Whoever wakes first', '9:00')], `<w:tblStyle w:val="Bands"/><w:tblW w:w="4496" w:type="dxa"/><w:tblLook w:val="0420" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/>`),
    styled('Quote', '“A garden is a letter to the people who come after you.”', '<w:spacing w:before="280"/>'),
    p(run('Lin, bed 12', `${ink('6B6B6B')}`), jc('right')),
    sect({ type: 'continuous', m: [1000, 1134, 1000, 1134], cols: '<w:cols w:num="2" w:space="640"/>' }),
  ].join('').replace(`${wt}`, `${wt}`);
  const st = styles({ font: 'Calibri', sz: 11, head: G }).replace(/E3B7A6/g, 'B9D6C4').replace(/FBEFEA/g, 'EDF6F0');
  return docx(body, { style: st, rels: [['i1', 'image', 'media/image1.jpg'], ['i2', 'image', 'media/image2.jpg']], files: { 'word/media/image1.jpg': photo('lemontree'), 'word/media/image2.jpg': photo('sintrapicnic') }, theme: theme('Garden', ['000000', 'FFFFFF', '1F3D30', 'F1F5EE', G, Y, 'B5533C', '4E9A6B', '6A7FB0', '8C6BB1', '0563C1', '954F72'], 'Georgia', 'Calibri') });
}

// 3. Arabic: right to left throughout, a numbered list, a table that begins on the right, some English inside.
function arabic() {
  const F = '<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>';
  const r = (t, pr = '') => run(t, `${pr}<w:rtl/>`);
  const q = (inner, pr = '') => p(inner.startsWith('<') ? inner : r(inner), `<w:bidi/>${pr}`);
  const T = '0B6E69';
  const w = [3600, 1500, 2100, 2106];
  const c = (t, i, pr = '', al = '') => cell(q(r(t, pr), `<w:spacing w:before="60" w:after="60"/>${al}`), w[i], pr.includes('FFFFFF') ? fillc(T) : '');
  const body = [
    q(r('برنامج أمسية القراءة', `${B}${ink(T)}${size(26)}`), '<w:spacing w:after="60"/>'),
    q(r('مكتبة شارع الميناء، الجمعة ١٧ نيسان ٢٠٢٦', `${ink('6B6B6B')}${size(13)}`), `<w:pBdr>${edgeOf('bottom', T, 12).replace('w:space="0"', 'w:space="8"')}</w:pBdr><w:spacing w:after="300"/>`),
    q('أهلاً بكم في أمسية القراءة الأولى لهذا الربيع. يقرأ كل ضيف صفحتين من كتاب يحبه، ثم نتحدث عنه حول الشاي. الدخول مجاني، والمقاعد محدودة، لذلك نرجو أن تخبرونا بحضوركم قبل يوم الأربعاء.', `${jc('both')}<w:spacing w:line="324" w:lineRule="auto"/>`),
    q(r('ما الذي نحتاجه منكم؟', `${B}${ink(T)}${size(16)}`), '<w:keepNext/><w:spacing w:before="240" w:after="120"/>'),
    q('كتاب واحد تحبون أن يعرفه الآخرون.', num(3)),
    q([r('رسالة قصيرة إلى '), run('library@harbour.example', `${ink('0563C1')}<w:u w:val="single"/>`), r(' فيها:')].join(''), num(3)),
    q('اسم الكتاب ومؤلفه؛', num(3, 1)), q('عدد الأشخاص الذين يأتون معكم.', num(3, 1)),
    q('طبق صغير من البيت، إن أردتم.', num(3)),
    q(r('جدول الأمسية', `${B}${ink(T)}${size(16)}`), '<w:keepNext/><w:spacing w:before="240" w:after="120"/>'),
    table(w, [
      row([c('الفقرة', 0, `${B}${ink('FFFFFF')}`), c('الوقت', 1, `${B}${ink('FFFFFF')}`), c('القارئ', 2, `${B}${ink('FFFFFF')}`), c('المكان', 3, `${B}${ink('FFFFFF')}`)], '<w:tblHeader/>'),
      row([c('استقبال وشاي', 0), c('٦:٠٠', 1), c('الجميع', 2), c('المدخل', 3)]), row([c('قصص من البحر', 0), c('٦:٣٠', 1), c('ليلى منصور', 2), c('القاعة الكبيرة', 3)]),
      row([c('شعر قديم وجديد', 0), c('٧:١٥', 1), c('كريم حدّاد', 2), c('القاعة الكبيرة', 3)]), row([c('حديث مفتوح', 0), c('٨:٠٠', 1), c('نور الأمين', 2), c('الحديقة', 3)]),
    ], `<w:bidiVisual/><w:tblW w:w="9306" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((k) => edgeOf(k, '9CC9C6')).join('')}</w:tblBorders><w:tblLook w:val="0420"/>`),
    q('', ''),
    q([r('ملاحظة: ', B), r('إذا أمطرت السماء ننتقل من الحديقة إلى قاعة الأطفال في الطابق الثاني.')].join(''), `${fillc('EAF5F4')}<w:ind w:left="120" w:right="120"/>`),
    sect({ extra: '<w:bidi/>' }),
  ].join('');
  return docx(body, { style: styles({ font: 'Arial', sz: 13, line: 288 }) });
}

// 4. 300 pages without any page breaks written down, as other programs than Word leave it. known: with them, as Word does.
const WORDS = 'the river ran low that summer and the boats lay on their sides like tired animals while people walked across the mud to talk about rain money and the price of bread in the next town'.split(' ');
function long({ pages = 300, known = false } = {}) {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const words = (n) => { const s = Array.from({ length: n }, () => WORDS[rnd(WORDS.length)]).join(' '); return `${s[0].toUpperCase()}${s.slice(1)}.`; };
  const out = [];
  let n = 0;
  for (let pg = 0; pg < pages; pg++) {
    if (pg % 12 === 0) { out.push(p(run(`Chapter ${pg / 12 + 1}`), `<w:pStyle w:val="Heading1"/><w:pageBreakBefore/>`)); }
    if (pg % 7 === 3) out.push(table([3000, 3000, 3306], [row(['Year', 'Boats', 'Rain'].map((t) => cell(p(t), 3000)), '<w:tblHeader/>'), ...Array.from({ length: 6 }, () => row([cell(p(String(1900 + rnd(90))), 3000), cell(p(String(rnd(400))), 3000), cell(p(`${rnd(900)} mm`), 3306)]))], '<w:tblStyle w:val="Bands"/><w:tblW w:w="9306" w:type="dxa"/><w:tblLook w:val="0420"/>'));
    for (let i = 0; i < (known ? 6 : 8); i++) {
      n++;
      const t = words(70 + rnd(30));
      const k = Math.floor(t.length / 3);
      out.push(p(`${known && i === 0 && pg % 12 ? '<w:r><w:lastRenderedPageBreak/></w:r>' : ''}${run(t.slice(0, k))}${run(t.slice(k, k * 2), rnd(3) ? '' : '<w:i/>')}${run(t.slice(k * 2), n % 9 ? '' : B)}`, jc('both')));
    }
  }
  const foot = `${X}<w:ftr ${NS}>${styled('Footer', `${run('\t')}${fld('PAGE')}`)}</w:ftr>`;
  return docx(out.join('') + sect({ refs: '<w:footerReference w:type="default" r:id="ft1"/>' }), { style: styles({ font: 'Times New Roman', sz: 12 }), rels: [['ft1', 'footer', 'footer1.xml']], files: { 'word/footer1.xml': foot } });
}

// 5. One very large photo.  6. Fonts this computer doesn't have, and a drawing nothing here can draw.
const bigPhoto = () => docx([styled('Title', 'Dunes, the last evening'), p('One photo of 24 million pixels, as a camera makes them.'), p(inline('i1', 16, 10.67)), sect()].join(''), { rels: [['i1', 'image', 'media/image1.png']], files: { 'word/media/image1.png': dunes() } });
function otherFonts() {
  const f = (n) => `<w:rFonts w:ascii="${n}" w:hAnsi="${n}" w:cs="${n}"/>`;
  // Two kinds in one: not drawn, only named.
  const c = chartParts('word', [{ kind: 'bar', cats: MONTH.slice(0, 4), series: [['Orders', [12, 18, 9, 22]]], more: [['Last year', [10, 14, 11, 17]]] }]);
  const body = [
    p(run('Marlowe & Finch', `${f('Brandon Grotesque Black')}${size(30)}${ink('23304A')}`), '<w:spacing w:after="0"/>'), p(run('Wedding stationery, spring price list', `${f('Snell Roundhand')}${size(20)}${ink('B0803A')}`)),
    p(run('Set in Garamond Premier, a font this computer doesn’t have. Every letter has another width in the font that stands in for it, so lines end elsewhere and a page may hold a little more or less than it does in Word.', `${f('Garamond Premier Pro')}${size(12)}`)),
    p(run('H', `${size(14)}`) + run('2', `${size(14)}<w:vertAlign w:val="subscript"/>`) + run('O and E = mc', size(14)) + run('2', `${size(14)}<w:vertAlign w:val="superscript"/>`) + run('   Small caps', '<w:smallCaps/>') + run('   ') + run('Struck out', '<w:strike/>') + run('   ') + run('let code = 42;', f('Fira Code'))),
    p(run('Orders this year', `${B}${size(13)}`), '<w:keepNext/>'), p(chartIn('c1', 14, 6)), p(run('The old crest (a Windows drawing)', `${B}${size(13)}`), '<w:keepNext/>'), p(inline('e1', 6, 3)),
    sect(),
  ].join('');
  return docx(body, { rels: [['e1', 'image', 'media/image1.emf'], ...c.rels], own: c.own, files: { 'word/media/image1.emf': emf(), ...c.files }, fonts: `<w:font w:name="Garamond Premier Pro"><w:family w:val="roman"/></w:font><w:font w:name="Snell Roundhand"><w:family w:val="script"/></w:font><w:font w:name="Fira Code"><w:family w:val="modern"/><w:pitch w:val="fixed"/></w:font>` });
}
// ─── charts, the way Office writes them: the values beside the picture, and the workbook they came from (which is never opened) ───
const CN = `xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${OD}"`;
const grey = '<a:solidFill><a:schemeClr val="tx1"><a:lumMod val="65000"/><a:lumOff val="35000"/></a:schemeClr></a:solidFill>';
const chartText = (sz, more = '') => `<c:txPr><a:bodyPr${more}/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${sz}" b="0">${grey}<a:latin typeface="+mn-lt"/></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`;
const kept = (tag, of, list, code) => `<c:${of}Ref><c:f>Sheet1!$A$1</c:f><c:${of}Cache>${code ? `<c:formatCode>${esc(code)}</c:formatCode>` : ''}<c:ptCount val="${list.length}"/>${list.map((v, i) => (v === null ? '' : `<c:pt idx="${i}"><c:v>${esc(v)}</c:v></c:pt>`)).join('')}</c:${of}Cache></c:${of}Ref>`;
/*
 * chart({ kind: 'bar' | 'line' | 'pie' | 'doughnut' | 'area' | 'scatter' | 'bar3D', dir, grouping, title, cats, dates, series: [[name, values, { fill, point }]],
 *   code, legend: 'b' | …, x, y: titles of the axes, labels: inside of dLbls (light: in white), sz, more: another kind drawn over it })
 */
function chart(o) {
  const sz = o.sz || 900;
  const round = o.kind === 'pie' || o.kind === 'doughnut';
  const title = (t, size, turn = '') => `<c:title><c:tx><c:rich><a:bodyPr${turn}/><a:p><a:pPr><a:defRPr sz="${size}" b="0">${grey}</a:defRPr></a:pPr><a:r><a:rPr lang="en-US" sz="${size}" b="0">${grey}</a:rPr><a:t>${esc(t)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`;
  const line = o.kind === 'line';
  const sers = (list, from, asLine) => list.map(([n, v, m = {}], i) => {
    const fill = `<a:solidFill><a:${m.fill ? `srgbClr val="${m.fill}"` : `schemeClr val="accent${((i + from) % 6) + 1}"`}/></a:solidFill>`;
    const pts = round ? v.map((_, k) => `<c:dPt><c:idx val="${k}"/><c:bubble3D val="0"/>${m.point === k ? '<c:explosion val="12"/>' : ''}<c:spPr><a:solidFill><a:schemeClr val="accent${(k % 6) + 1}"/></a:solidFill><a:ln w="19050"><a:solidFill><a:schemeClr val="lt1"/></a:solidFill></a:ln></c:spPr></c:dPt>`).join('') : '';
    return `<c:ser><c:idx val="${i + from}"/><c:order val="${i + from}"/><c:tx>${kept('tx', 'str', [n])}</c:tx>${round ? '' : `<c:spPr>${asLine ? `<a:ln w="28575" cap="rnd">${fill}<a:round/></a:ln>` : fill}</c:spPr>`}${asLine ? `<c:marker><c:symbol val="${o.marks || 'none'}"/>${o.marks ? `<c:size val="7"/><c:spPr>${fill}</c:spPr>` : ''}</c:marker>` : '<c:invertIfNegative val="0"/>'.repeat(round ? 0 : 1)}${pts}${o.labels ? `<c:dLbls>${o.light ? chartText(sz).replace(grey, '<a:solidFill><a:schemeClr val="bg1"/></a:solidFill>') : chartText(sz)}${o.labels}</c:dLbls>` : ''}<c:cat>${o.dates ? kept('cat', 'num', o.cats, o.dates) : kept('cat', 'str', o.cats)}</c:cat><c:val>${kept('val', 'num', v, o.code || 'General')}</c:val>${asLine ? '<c:smooth val="0"/>' : ''}</c:ser>`;
  }).join('');
  const axes = round ? '' : '<c:axId val="111"/><c:axId val="222"/>';
  const kindOf = (k, body) => (k === 'bar' || k === 'bar3D' ? `<c:${k}Chart><c:barDir val="${o.dir || 'col'}"/><c:grouping val="${o.grouping || 'clustered'}"/><c:varyColors val="0"/>${body}<c:gapWidth val="${o.gap || (o.grouping ? 90 : 120)}"/><c:overlap val="${/tacked/.test(o.grouping || '') ? 100 : -8}"/>${axes}</c:${k}Chart>`
    : k === 'line' || k === 'area' ? `<c:${k}Chart><c:grouping val="${o.grouping || 'standard'}"/><c:varyColors val="0"/>${body}${k === 'line' ? '<c:marker val="1"/>' : ''}${axes}</c:${k}Chart>`
    : `<c:${k}Chart><c:varyColors val="1"/>${body}<c:firstSliceAng val="${o.turn || 0}"/>${k === 'doughnut' ? `<c:holeSize val="${o.hole || 62}"/>` : ''}</c:${k}Chart>`);
  const lying = o.dir === 'bar';
  const hair = '<c:spPr><a:noFill/><a:ln w="9525"><a:solidFill><a:schemeClr val="tx1"><a:lumMod val="15000"/><a:lumOff val="85000"/></a:schemeClr></a:solidFill></a:ln></c:spPr>';
  const axis = round ? '' : `<c:${o.dates ? 'dateAx' : 'catAx'}><c:axId val="111"/><c:scaling><c:orientation val="${lying ? 'maxMin' : 'minMax'}"/></c:scaling><c:delete val="0"/><c:axPos val="${lying ? 'l' : 'b'}"/>${o.x ? title(o.x, sz) : ''}<c:numFmt formatCode="${esc(o.dates || 'General')}" sourceLinked="${o.dates ? 0 : 1}"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/>${hair}${chartText(sz, ' rot="-60000000" vert="horz"')}<c:crossAx val="222"/><c:crosses val="autoZero"/></c:${o.dates ? 'dateAx' : 'catAx'}>`
    + `<c:valAx><c:axId val="222"/><c:scaling><c:orientation val="minMax"/>${o.max ? `<c:max val="${o.max}"/>` : ''}${o.log ? '<c:logBase val="10"/>' : ''}</c:scaling><c:delete val="${o.bare ? 1 : 0}"/><c:axPos val="${lying ? 'b' : 'l'}"/>${o.bare ? '' : `<c:majorGridlines>${hair.replace('<a:noFill/>', '')}</c:majorGridlines>`}${o.y ? title(o.y, sz, lying ? '' : ' rot="-5400000" vert="horz"') : ''}<c:numFmt formatCode="${esc(o.grouping === 'percentStacked' ? '0%' : o.code || 'General')}" sourceLinked="${o.grouping === 'percentStacked' ? 1 : 0}"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${chartText(sz, ' rot="-60000000" vert="horz"')}<c:crossAx val="111"/><c:crosses val="${lying ? 'max' : 'autoZero'}"/><c:crossBetween val="between"/></c:valAx>`;
  return `${X}<c:chartSpace ${CN}><c:date1904 val="0"/><c:roundedCorners val="0"/><c:chart>${o.title ? title(o.title, Math.round(sz * 1.5)) : ''}<c:autoTitleDeleted val="${o.title ? 0 : 1}"/>${o.kind === 'bar3D' ? '<c:view3D><c:rotX val="15"/><c:rotY val="20"/></c:view3D>' : ''}<c:plotArea><c:layout/>${kindOf(o.kind, sers(o.series, 0, line))}${o.more ? kindOf('line', sers(o.more, o.series.length, true)) : ''}${axis}<c:spPr><a:noFill/></c:spPr></c:plotArea>${o.legend ? `<c:legend><c:legendPos val="${o.legend}"/><c:overlay val="0"/>${chartText(sz)}</c:legend>` : ''}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr>${o.frame ? '<a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:ln w="9525"><a:solidFill><a:schemeClr val="tx1"><a:lumMod val="15000"/><a:lumOff val="85000"/></a:schemeClr></a:solidFill></a:ln>' : '<a:noFill/><a:ln><a:noFill/></a:ln>'}</c:spPr><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr/></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr><c:externalData r:id="book"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>`;
}
const SHOW = (o) => ['LegendKey', 'Val', 'CatName', 'SerName', 'Percent', 'BubbleSize'].map((k) => `<c:show${k} val="${o.includes(k) ? 1 : 0}"/>`).join('');
// The parts of a list of charts: { files, rels of the page they are on, more: rels of their own }
function chartParts(dir, list) {
  const out = { files: { [`${dir}/embeddings/book.xlsx`]: M.zip({ 'xl/worksheets/sheet1.xml': '<x>WORDS OF THE WORKBOOK</x>' }) }, rels: [], own: {} };
  list.forEach((o, i) => { const f = `${dir}/charts/chart${i + 1}.xml`; out.files[f] = typeof o === 'string' ? o : chart(o); out.rels.push([`c${i + 1}`, 'chart', dir === 'ppt' ? `../charts/chart${i + 1}.xml` : `charts/chart${i + 1}.xml`]); out.own[f] = [['book', 'package', '../embeddings/book.xlsx']]; });
  return out;
}
const chartIn = (id, w, h) => `<w:r><w:drawing><wp:inline><wp:extent cx="${cm(w)}" cy="${cm(h)}"/><wp:docPr id="${++nid}" name="Chart"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="${id}"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const CHARTS = [
  { kind: 'bar', title: 'People at the wheel, each season', cats: ['Spring', 'Summer', 'Autumn', 'Winter'], series: [['2023', [42, 35, 58, 61]], ['2024', [51, 38, 66, 72]], ['2025', [64, 44, 71, 90]]], legend: 'b', y: 'People', frame: 1 },
  { kind: 'line', title: 'Kiln temperature through one firing', dates: 'h:mm', cats: Array.from({ length: 13 }, (_, i) => 45000 + i / 24), series: [['Top shelf, °C', [20, 90, 180, 320, 480, 640, 800, 950, 1060, 1140, 1190, 1222, 1180]], ['Bottom shelf, °C', [20, 70, 150, 280, 430, 590, 750, 905, 1020, 1105, 1160, 1200, 1172]]], code: '#,##0', legend: 't', y: '°C' },
  { kind: 'pie', title: 'Where the money comes from', cats: ['Classes', 'Open studio', 'Shop', 'Firing for others', 'Gift cards'], series: [['Share', [18200, 9400, 7100, 3300, 1500], { point: 0 }]], code: '"€"#,##0', legend: 'r', light: 1, labels: `<c:dLblPos val="bestFit"/>${SHOW(['Percent'])}` },
  { kind: 'bar', dir: 'bar', grouping: 'stacked', title: 'Clay used, by month (kg)', cats: MONTH.slice(0, 6), series: [['Stoneware', [120, 135, 150, 142, 160, 171]], ['Porcelain', [40, 38, 52, 60, 55, 48]], ['Recycled', [22, 30, 28, 35, 41, 52]]], legend: 'b' },
  { kind: 'bar', title: 'Money left at the end of each month', cats: MONTH, series: [['Balance', [1200, 800, -350, -900, 150, 640, 1100, 420, -120, 760, 1500, 2100]]], code: '"€"#,##0;\\-"€"#,##0', legend: '' },
];
function chartsDoc() {
  const c = chartParts('word', CHARTS);
  const say = (t) => p(run(t));
  return docx([
    styled('Title', 'A year at the studio'), say('The numbers Kiln Lane Studio goes over with its members every January.'),
    p(chartIn('c1', 16, 8.2)), say('Winter evenings are fuller than ever; summer stays quiet, and the open studio could take that up.'),
    p(chartIn('c2', 16, 8)), say('The top shelf runs up to 45 degrees hotter on the way up, and ends 22 degrees above the bottom one.'),
    p(chartIn('c3', 12, 7.4)), p(chartIn('c4', 16, 8.4)), p(chartIn('c5', 16, 6.6)), sect(),
  ].join(''), { rels: c.rels, files: c.files, own: c.own });
}
// 7. A CV: two columns made with a table, dates against the right edge.
function cv() {
  const D = '23304A';
  const side = (t) => p(run(t, `${B}${ink('F2C48D')}<w:spacing w:val="24"/>${size(9.5)}`), '<w:spacing w:before="280" w:after="60"/>');
  const s = (t) => p(run(t, `${ink('FFFFFF')}${size(10)}`), '<w:spacing w:after="40"/>');
  const h = (t) => p(run(t, `${B}${ink(D)}<w:caps/><w:spacing w:val="20"/>${size(11.5)}`), `<w:pBdr>${edgeOf('bottom', D, 6).replace('w:space="0"', 'w:space="3"')}</w:pBdr><w:spacing w:before="300" w:after="120"/>`);
  const job = (a, b, c) => p(run(a, B) + run(`\t${b}`, ink('7A7A7A')), '<w:keepNext/><w:tabs><w:tab w:val="right" w:pos="6400"/></w:tabs><w:spacing w:before="120" w:after="0"/>') + p(run(c, ink('404040')), '<w:spacing w:after="80"/>');
  const left = [p('', '<w:spacing w:after="120"/>'), p(anchor(blip('i1', 4.1, 4.1, { geom: 'ellipse', crop: 'l="8000" t="0" r="8000" b="16000"', ln: '<a:ln w="38100"><a:solidFill><a:srgbClr val="F2C48D"/></a:solidFill></a:ln>' }), 4.1, 4.1, { wrap: '<wp:wrapTopAndBottom/>', h: '<wp:positionH relativeFrom="column"><wp:align>center</wp:align></wp:positionH>' })), side('CONTACT'), s('Bristol, United Kingdom'), s('maya@okafor.example'), side('LANGUAGES'), s('English, Igbo'), s('Portuguese (good)'), side('TOOLS'), s('Wheel and slab building'), s('Glaze chemistry'), s('Electric and gas kilns'), side('PRIZES'), s('Young Maker, West Country Craft Fair, 2021')].join('');
  const right = [p(run('Maya Okafor', `<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/>${ink(D)}${size(32)}`), '<w:spacing w:before="120" w:after="0" w:line="240" w:lineRule="auto"/>'), p(run('Ceramic artist and teacher', `${ink('B0803A')}${size(14)}`)), p('I make tableware that is meant to be used every day, and I teach people who think they can’t. Eleven years at the wheel, six of them with classes of up to twelve.'),
    h('Work'), job('Kiln Lane Pottery, resident', '2023 to today', 'A shared studio of fourteen makers. Runs the Tuesday class and the glaze room.'), job('Oficina do Barro, Lisbon', '2019 to 2023', 'Made tiles for three restored houses in Alfama; trained two apprentices.'), job('Harbour School, art teacher', '2016 to 2019', 'Built the school’s first kiln room from an old bicycle shed.'),
    h('Education'), job('Diploma in Ceramics, Cardiff', '2013 to 2016', 'Final show: “Forty bowls for forty neighbours”.'),
    h('Shows'), p('Bristol Craft Week, 2025', `${num(2)}<w:spacing w:after="30"/>`), p('Museu do Azulejo shop, Lisbon, 2022', `${num(2)}<w:spacing w:after="30"/>`), p('Cape Town Clay Days, 2018', num(2))].join('');
  const none = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((k) => `<w:${k} w:val="nil"/>`).join('');
  const mar = (l) => `<w:tcMar><w:left w:w="${l}" w:type="dxa"/><w:right w:w="${l}" w:type="dxa"/></w:tcMar>`;
  return docx([table([3700, 7300], [row([cell(left, 3700, `${fillc(D)}${mar(360)}`), cell(right, 7300, mar(440))], '<w:trHeight w:val="15300"/>')], `<w:tblW w:w="11000" w:type="dxa"/><w:tblBorders>${none}</w:tblBorders><w:tblLook w:val="0000"/>`), p('', '<w:spacing w:after="0" w:line="20" w:lineRule="exact"/>'), sect({ m: [600, 453, 400, 453] })].join(''), { rels: [['i1', 'image', 'media/image1.jpg']], files: { 'word/media/image1.jpg': photo('potterywheel') }, style: styles({ sz: 10.5 }) });
}

// ─── PowerPoint, piece by piece ───
const cm = (v) => Math.round(v * 360000);
const xf = (x, y, w, h, more = '', tag = 'a') => `<${tag}:xfrm${more}><a:off x="${cm(x)}" y="${cm(y)}"/><a:ext cx="${cm(w)}" cy="${cm(h)}"/></${tag}:xfrm>`;
const sch = (n, mod = '') => `<a:solidFill><a:schemeClr val="${n}">${mod}</a:schemeClr></a:solidFill>`;
const tr = (t, o = {}) => `<a:r><a:rPr lang="en-GB"${o.sz ? ` sz="${o.sz * 100}"` : ''}${o.b ? ' b="1"' : ''}${o.i ? ' i="1"' : ''}${o.spc ? ` spc="${o.spc}"` : ''}>${o.fill || ''}${o.font ? `<a:latin typeface="${o.font}"/>` : ''}${o.link ? `<a:hlinkClick r:id="${o.link}"/>` : ''}</a:rPr><a:t>${esc(t)}</a:t></a:r>`;
const tp = (inner, pr = '', kids = '') => `<a:p><a:pPr${pr}>${kids}</a:pPr>${inner.startsWith('<') || !inner ? inner : tr(inner)}</a:p>`;
const ph = (type, idx, paras, o = {}) => `<p:sp><p:nvSpPr><p:cNvPr id="${++nid}" name="${type || 'Content'}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph${type ? ` type="${type}"` : ''}${idx ? ` idx="${idx}"` : ''}/></p:nvPr></p:nvSpPr><p:spPr>${o.at || ''}${o.sp || ''}</p:spPr><p:txBody><a:bodyPr${o.body || ''}>${o.fit || ''}</a:bodyPr>${o.lst || '<a:lstStyle/>'}${paras}</p:txBody></p:sp>`;
const shape = (at, geom, fill, paras = '', o = {}) => `<p:sp><p:nvSpPr><p:cNvPr id="${++nid}" name="Shape"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${at}<a:prstGeom prst="${geom}"><a:avLst>${o.adj || ''}</a:avLst></a:prstGeom>${fill}${o.ln ?? '<a:ln><a:noFill/></a:ln>'}</p:spPr>${o.style || ''}<p:txBody><a:bodyPr wrap="${o.wrap || 'square'}" anchor="${o.anchor || 'ctr'}"${o.ins || ''}/><a:lstStyle/>${paras || '<a:p><a:endParaRPr/></a:p>'}</p:txBody></p:sp>`;
const picture = (id, at, { crop = '', geom = 'rect', ln = '' } = {}) => `<p:pic><p:nvPicPr><p:cNvPr id="${++nid}" name="Picture"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${id}"/>${crop ? `<a:srcRect ${crop}/>` : ''}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${at}<a:prstGeom prst="${geom}"><a:avLst/></a:prstGeom>${ln}</p:spPr></p:pic>`;
const tree = (inner) => `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${inner}</p:spTree>`;
const W = 33.867;
const H = 19.05;
const TS = '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}';

function deckOf(slides, media, { colors = ['1D2430', 'FFFFFF', '24405C', 'F5EFE6', '24405C', 'E08A3C', '4F8A8B', 'C8553D', 'E9C46A', '7C6A9C', '1F6FB2', '6B4E8E'], major = 'Georgia', minor = 'Segoe UI' } = {}) {
  const lv = (n, sz, ch, left) => `<a:lvl${n}pPr marL="${left}" indent="-285750" algn="l"><a:lnSpc><a:spcPct val="100000"/></a:lnSpc><a:spcBef><a:spcPts val="${n === 1 ? 1000 : 500}"/></a:spcBef><a:buClr><a:schemeClr val="accent2"/></a:buClr><a:buFont typeface="Arial"/><a:buChar char="${ch}"/><a:defRPr sz="${sz}" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl${n}pPr>`;
  const small = '<a:lstStyle><a:lvl1pPr marL="0" indent="0"><a:buNone/><a:defRPr sz="1200"><a:solidFill><a:schemeClr val="tx1"><a:lumMod val="65000"/><a:lumOff val="35000"/></a:schemeClr></a:solidFill></a:defRPr></a:lvl1pPr></a:lstStyle>';
  const master = `${X}<p:sldMaster ${PN}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>${tree([
    shape(xf(0, 0, 0.6, H), 'rect', sch('accent2')),
    ph('title', '', tp('Click to edit the title'), { at: xf(2, 1.1, W - 4, 2.6), body: ' anchor="ctr"', fit: '<a:normAutofit/>' }),
    ph('body', '1', tp('Click to edit the text'), { at: xf(2, 4.4, W - 4, 12.2), fit: '<a:normAutofit/>' }),
    ph('ftr', '3', tp(''), { at: xf(2, 17.4, 18, 1), body: ' anchor="ctr"', lst: small }), ph('sldNum', '4', tp(''), { at: xf(W - 5, 17.4, 3, 1), body: ' anchor="ctr"', lst: small.replace('marL="0"', 'marL="0" algn="r"') }),
  ].join(''))}</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst/><p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:buNone/><a:defRPr sz="3600" b="0"><a:solidFill><a:schemeClr val="tx2"/></a:solidFill><a:latin typeface="+mj-lt"/><a:cs typeface="+mj-cs"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle>${lv(1, 2000, '•', 285750)}${lv(2, 1800, '–', 685800)}${lv(3, 1600, '•', 1085850)}</p:bodyStyle><p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
  const layout = (type, inner, attrs = '') => `${X}<p:sldLayout ${PN} type="${type}"${attrs}><p:cSld>${tree(inner)}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
  const layouts = {
    title: layout('title', ph('ctrTitle', '', tp(''), { at: xf(3, 6, 22, 5), body: ' anchor="b"', lst: '<a:lstStyle><a:lvl1pPr><a:defRPr sz="5400"/></a:lvl1pPr></a:lstStyle>' }) + ph('subTitle', '1', tp(''), { at: xf(3, 11.4, 22, 2.4), lst: '<a:lstStyle><a:lvl1pPr marL="0" indent="0"><a:buNone/><a:defRPr sz="2200"/></a:lvl1pPr></a:lstStyle>' }), ' showMasterSp="0"'),
    body: layout('obj', ph('title', '', tp('')) + ph('', '1', tp('')) + ph('ftr', '3', tp('')) + ph('sldNum', '4', tp(''))),
    two: layout('twoObj', ph('title', '', tp('')) + ph('', '1', tp(''), { at: xf(2, 4.4, 14.2, 12.2) }) + ph('', '2', tp(''), { at: xf(17.4, 4.4, 14.4, 12.2) }) + ph('ftr', '3', tp('')) + ph('sldNum', '4', tp(''))),
    only: layout('titleOnly', ph('title', '', tp('')) + ph('ftr', '3', tp('')) + ph('sldNum', '4', tp(''))),
    blank: layout('blank', '', ' showMasterSp="0"'),
  };
  const files = { 'ppt/slideMasters/slideMaster1.xml': master, 'ppt/theme/theme1.xml': theme('Travel', colors, major, minor), 'ppt/tableStyles.xml': `${X}<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="${TS}"/>` };
  const rels = { 'ppt/slideMasters/slideMaster1.xml': [['t', 'theme', '../theme/theme1.xml']] };
  for (const [k, v] of Object.entries(layouts)) { files[`ppt/slideLayouts/${k}.xml`] = v; rels[`ppt/slideLayouts/${k}.xml`] = [['m', 'slideMaster', '../slideMasters/slideMaster1.xml']]; }
  for (const [k, v] of Object.entries(media)) files[`ppt/media/${k}`] = v;
  slides.forEach((s, i) => {
    const foot = s.plain ? '' : ph('ftr', '3', tp(s.foot || 'Seven days in Lisbon')) + ph('sldNum', '4', `<a:p><a:fld id="{A}" type="slidenum"><a:rPr/><a:t>${i + 1}</a:t></a:fld></a:p>`);
    files[`ppt/slides/slide${i + 1}.xml`] = `${X}<p:sld ${PN}${s.hidden ? ' show="0"' : ''}><p:cSld>${s.bg || ''}${tree(s.shapes + foot)}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
    rels[`ppt/slides/slide${i + 1}.xml`] = [['l', 'slideLayout', `../slideLayouts/${s.layout || 'body'}.xml`], ...(s.rels || [])];
    Object.assign(files, s.files || {});
    Object.assign(rels, s.own || {});
  });
  files['ppt/presentation.xml'] = `${X}<p:presentation ${PN}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="m1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="s${i + 1}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:defaultTextStyle><a:lvl1pPr marL="0" algn="l"><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl1pPr></p:defaultTextStyle></p:presentation>`;
  rels['ppt/presentation.xml'] = [['m1', 'slideMaster', 'slideMasters/slideMaster1.xml'], ['ts', 'tableStyles', 'tableStyles.xml'], ...slides.map((_, i) => [`s${i + 1}`, 'slide', `slides/slide${i + 1}.xml`])];
  return pack('ppt/presentation.xml', 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml', files, rels);
}
const im = (id, n) => [id, 'image', `../media/${n}`];

function deck() {
  const wh = sch('bg1');
  const li = (...ts) => ts.map((t) => (Array.isArray(t) ? tp(t[0], ' lvl="1"') : tp(t))).join('');
  const tc = (t, o = {}) => `<a:tc${o.a || ''}><a:txBody><a:bodyPr/><a:lstStyle/>${tp(tr(t, { sz: 16, b: o.b }), o.al ? ` algn="${o.al}"` : '')}</a:txBody><a:tcPr anchor="ctr">${o.fill || ''}</a:tcPr></a:tc>`;
  const tline = (cells, h = 1.35) => `<a:tr h="${cm(h)}">${cells.join('')}</a:tr>`;
  const spent = chartParts('ppt', [{ kind: 'doughnut', title: 'Where it went', sz: 1200, cats: ['Room', 'Food', 'Transport', 'Tiles'], series: [['Spent', [540, 412, 48, 95]]], code: '"€"#,##0', legend: 'b' }]);
  const frame = (at, uri, inner) => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${++nid}" name="Frame"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${at}<a:graphic><a:graphicData uri="${uri}">${inner}</a:graphicData></a:graphic></p:graphicFrame>`;
  const step = (x, n, t, c) => shape(xf(x, 0, 6.4, 3.2), 'homePlate', sch(c), tp(tr(n, { sz: 14, fill: wh }), ' algn="ctr"') + tp(tr(t, { sz: 18, b: 1, fill: wh }), ' algn="ctr"'), { adj: '<a:gd name="adj" fmla="val 22000"/>' });
  const quick = '<p:style><a:lnRef idx="2"><a:schemeClr val="accent1"><a:shade val="50000"/></a:schemeClr></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></p:style>';
  return deckOf([
    { layout: 'title', plain: 1, rels: [im('bg', 'balcony.jpg')], bg: '<p:bg><p:bgPr><a:blipFill><a:blip r:embed="bg"/><a:srcRect t="30000" b="13750"/><a:stretch><a:fillRect/></a:stretch></a:blipFill><a:effectLst/></p:bgPr></p:bg>', shapes: shape(xf(0, 0, W, H), 'rect', '<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="0E1A2B"><a:alpha val="88000"/></a:srgbClr></a:gs><a:gs pos="60000"><a:srgbClr val="0E1A2B"><a:alpha val="45000"/></a:srgbClr></a:gs><a:gs pos="100000"><a:srgbClr val="0E1A2B"><a:alpha val="0"/></a:srgbClr></a:gs></a:gsLst><a:lin ang="0" scaled="0"/></a:gradFill>') + ph('ctrTitle', '', tp(tr('Seven days in Lisbon', { fill: wh }))) + ph('subTitle', '1', tp(tr('What we saw, what we ate, and what to do better next time', { fill: sch('accent5') }))) },
    { layout: 'two', rels: [im('i1', 'tram.jpg'), ['w1', 'hyperlink', 'https://tram28.example/timetable', true]], shapes: ph('title', '', tp('Getting around')) + ph('', '1', tp(`${tr('Tram 28', { b: 1 })}${tr(' climbs from Graça to Estrela')}`) + li(['Go before 9, or stand all the way'], ['The front seat is worth waiting for'], 'A day pass pays for itself after four rides', 'The ferry to Cacilhas is a ten-minute holiday') + tp(`${tr('Times: ')}${tr('tram28.example', { link: 'w1' })}`)) + picture('i1', xf(17.4, 4.4, 14.4, 11.6), { crop: 't="10000" b="9440"', geom: 'roundRect' }) },
    { layout: 'only', shapes: ph('title', '', tp('What it cost')) + frame(xf(2, 4.6, 19, 9.4, '', 'p'), 'http://schemas.openxmlformats.org/drawingml/2006/table', `<a:tbl><a:tblPr firstRow="1" bandRow="1"><a:tableStyleId>${TS}</a:tableStyleId></a:tblPr><a:tblGrid><a:gridCol w="${cm(8)}"/><a:gridCol w="${cm(5.5)}"/><a:gridCol w="${cm(5.5)}"/></a:tblGrid>${[tline([tc('For two people'), tc('Planned', { al: 'r' }), tc('Spent', { al: 'r' })]), tline([tc('Room, six nights'), tc('€540', { al: 'r' }), tc('€540', { al: 'r' })]), tline([tc('Food and coffee'), tc('€300', { al: 'r' }), tc('€412', { al: 'r' })]), tline([tc('Trams, trains, ferry'), tc('€60', { al: 'r' }), tc('€48', { al: 'r' })]), tline([tc('Tiles we didn’t need'), tc('€0', { al: 'r' }), tc('€95', { al: 'r', b: 1, fill: sch('accent5') })]), tline([tc('Together', { b: 1 }), tc('€1,095, and we planned €900', { al: 'r', b: 1, a: ' gridSpan="2"' }), '<a:tc hMerge="1"><a:txBody><a:bodyPr/><a:p/></a:txBody><a:tcPr/></a:tc>'])].join('')}</a:tbl>`) + frame(xf(22.4, 4.6, 9.4, 9.4, '', 'p'), 'http://schemas.openxmlformats.org/drawingml/2006/chart', '<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="c1"/>'), rels: spent.rels, own: spent.own, files: spent.files },
    { layout: 'only', rels: [im('i1', 'picnic.jpg'), im('i2', 'surf.jpg'), im('i3', 'books.jpg')], shapes: ph('title', '', tp('Three good days out')) + ['i1', 'i2', 'i3'].map((id, i) => picture(id, xf(2 + i * 10.2, 4.4, 9.4, 7.2), { crop: 't="11700" b="11700"' })).join('') + ['Sintra, in the mist', 'Ericeira, at sunset', 'The book fair'].map((t, i) => shape(xf(2 + i * 10.2, 11.6, 9.4, 1.5), 'rect', sch(['accent1', 'accent3', 'accent4'][i]), tp(tr(t, { sz: 16, b: 1, fill: wh }), ' algn="ctr"'))).join('') + shape(xf(2, 13.6, 29.8, 3), 'rect', '<a:noFill/>', tp(tr('Take the first train out and the last one back. The places are the same as in the guide; the light isn’t.', { sz: 18, i: 1, fill: sch('tx1', '<a:lumMod val="75000"/><a:lumOff val="25000"/>') })), { anchor: 't', ins: ' lIns="0"' }) },
    { layout: 'only', shapes: ph('title', '', tp('A plan for next time')) + `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${++nid}" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="${cm(2)}" y="${cm(4.8)}"/><a:ext cx="${cm(29.6)}" cy="${cm(3.7)}"/><a:chOff x="0" y="0"/><a:chExt cx="${cm(25.6)}" cy="${cm(3.2)}"/></a:xfrm></p:grpSpPr>${step(0, 'DAYS 1–2', 'Walk', 'accent1')}${step(6.4, 'DAYS 3–4', 'Coast', 'accent3')}${step(12.8, 'DAY 5', 'Rest', 'accent2')}${step(19.2, 'DAYS 6–7', 'Museums', 'accent4')}</p:grpSp>` + shape(xf(2, 10.4, 8, 4.6), 'roundRect', '', tp(tr('Book early', { sz: 20, b: 1 }), ' algn="ctr"') + tp(tr('Trains to Sintra fill up by ten', { sz: 14 }), ' algn="ctr"'), { style: quick, ln: '' }) + shape(xf(12.8, 10.2, 5, 5), 'ellipse', `<a:gradFill><a:gsLst><a:gs pos="0"><a:schemeClr val="accent5"/></a:gs><a:gs pos="100000"><a:schemeClr val="accent2"/></a:gs></a:gsLst><a:lin ang="2700000" scaled="0"/></a:gradFill>`, tp(tr('Pastéis\nfirst', { sz: 20, b: 1, fill: sch('tx2') }).replace('\n', '</a:t></a:r><a:br/><a:r><a:rPr sz="2000" b="1"><a:solidFill><a:schemeClr val="tx2"/></a:solidFill></a:rPr><a:t>'), ' algn="ctr"')) + shape(xf(20.6, 10.8, 4, 3.6), 'star5', sch('accent5')) + shape(xf(25.6, 11.4, 6, 2.4), 'rightArrow', sch('accent3', '<a:lumMod val="60000"/><a:lumOff val="40000"/>')) + `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${++nid}" name="Line"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>${xf(10.2, 12.7, 2.4, 0)}<a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom><a:ln w="28575">${sch('tx2')}<a:prstDash val="sysDash"/><a:tailEnd type="triangle"/></a:ln></p:spPr></p:cxnSp>` },
    { layout: 'body', foot: 'سبعة أيام في لشبونة', shapes: ph('title', '', tp('<a:r><a:rPr lang="ar"/><a:t>كلمات تعلّمناها هناك</a:t></a:r>', ' algn="r" rtl="1"')) + ph('', '1', ['«أوبريغادو» تعني شكراً، وتُقال كثيراً', 'القهوة الصغيرة اسمها «بيكا»', 'كلمة «أزوليجو» أصلها عربي: الزليج'].map((t) => tp(`<a:r><a:rPr lang="ar" sz="2400"/><a:t>${t}</a:t></a:r>`, ' algn="r" rtl="1"')).join('')) },
    { layout: 'two', hidden: 1, rels: [im('e1', 'plan.emf')], shapes: ph('title', '', tp('Notes for ourselves')) + ph('', '1', ['Water bottle', 'Shoes that like hills', 'Less luggage'].map((t) => tp(t, ' marL="457200" indent="-457200"', '<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod"/>')).join('')) + picture('e1', xf(17.4, 4.6, 14.4, 8)) },
  ], { 'balcony.jpg': photo('lisbonbalcony'), 'tram.jpg': photo('lisbontram'), 'picnic.jpg': photo('sintrapicnic'), 'surf.jpg': photo('surfericeira'), 'books.jpg': photo('bookfair'), 'plan.emf': emf() });
}
// Slides with nothing but charts; the last two hold kinds that are only named.
function chartDeck() {
  const URI = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
  const at = (id, x, y, w, h) => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${++nid}" name="Chart"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${xf(x, y, w, h, '', 'p')}<a:graphic><a:graphicData uri="${URI}"><c:chart xmlns:c="${URI}" r:id="${id}"/></a:graphicData></a:graphic></p:graphicFrame>`;
  const seen = { cats: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], sz: 1400 };
  const parts = chartParts('ppt', [
    { ...seen, kind: 'bar', series: [['Walked, km', [6.2, 9.1, 11.4, 7.8, 12.6, 14.2, 5.1]]], code: '0.0', labels: `<c:dLblPos val="outEnd"/>${SHOW(['Val'])}`, bare: 1 },
    { ...seen, kind: 'bar', grouping: 'stacked', series: [['Food', [38, 52, 61, 44, 70, 85, 62]], ['Tickets', [0, 24, 12, 0, 30, 18, 0]], ['Transport', [12, 6, 6, 18, 6, 9, 14]]], code: '"€"#,##0', legend: 'b', labels: `<c:dLblPos val="ctr"/>${SHOW([])}` },
    { ...seen, kind: 'line', marks: 'circle', series: [['Warmest', [24, 26, 27, 25, 23, 28, 29]], ['Coolest', [15, 16, 17, 16, null, 17, 18]]], code: '0"°"', legend: 'r', x: 'Day', y: 'Degrees' },
    { ...seen, kind: 'bar', dir: 'bar', grouping: 'percentStacked', cats: ['Museums', 'Beaches', 'Restaurants with a view'], series: [['Loved it', [5, 9, 4]], ['It was fine', [3, 1, 4]], ['Never again', [2, 0, 3]]], legend: 't' },
    { ...seen, kind: 'pie', cats: ['Sun', 'Cloud', 'Rain'], series: [['Days', [5, 1.5, 0.5]]], turn: 40, labels: `<c:dLblPos val="outEnd"/>${SHOW(['CatName', 'Percent'])}` },
    { ...seen, kind: 'doughnut', cats: ['Tram', 'Foot', 'Ferry', 'Train'], series: [['Trips', [14, 21, 2, 4]]], legend: 'r', light: 1, labels: SHOW(['Val']) },
    { ...seen, kind: 'bar3D', series: [['Walked', [6, 9, 11, 7, 12, 14, 5]]] },
    { ...seen, kind: 'bar', series: [['Walked', [6, 9, 11, 7, 12, 14, 5]]], more: [['Planned', [8, 8, 8, 8, 8, 8, 8]]] },
    { ...seen, kind: 'area', series: [['Walked', [6, 9, 11, 7, 12, 14, 5]]] },
    { ...seen, kind: 'bar', log: 1, series: [['Walked', [6, 90, 1100, 7, 12, 14, 5]]] },
  ]);
  const s = (title, shapes, i) => ({ layout: 'only', shapes: ph('title', '', tp(title)) + shapes, rels: parts.rels, ...(i === 0 && { own: parts.own, files: parts.files }) });
  return deckOf([
    s('How far we walked, in kilometres', at('c1', 2, 4.4, 29.8, 12.4), 0), s('What a day costs', at('c2', 2, 4.4, 29.8, 12.4)), s('Weather, morning and afternoon', at('c3', 2, 4.4, 29.8, 12.4)), s('What we thought of it', at('c4', 2, 4.4, 29.8, 12.4)),
    s('Sun and trams', at('c5', 2, 4.4, 14.4, 12.4) + at('c6', 17.4, 4.4, 14.4, 12.4)), s('Kinds that are only named', at('c7', 2, 4.4, 14.4, 6) + at('c8', 17.4, 4.4, 14.4, 6) + at('c9', 2, 10.8, 14.4, 6) + at('c10', 17.4, 10.8, 14.4, 6)),
  ], {});
}
function longDeck(n = 200) {
  const names = ['lisbontram', 'sintrapicnic', 'surfericeira', 'bookfair', 'lemontree', 'marrakeshlane', 'capetown', 'northernlights'];
  return deckOf(Array.from({ length: n }, (_, i) => ({ layout: 'two', foot: 'Two hundred slides', rels: [im('i1', `${names[i % 8]}.jpg`)], shapes: ph('title', '', tp(`Slide ${i + 1}`)) + ph('', '1', ['One thing worth saying', 'Another that follows from it', 'And what to do about both'].map((t) => tp(t)).join('')) + picture('i1', xf(17.4, 4.4, 14.4, 11.6), { crop: 't="10000" b="9440"' }) })), Object.fromEntries(names.map((k) => [`${k}.jpg`, photo(k)])));
}

function all({ big = true } = {}) {
  return {
    'contract.docx': contract(), 'newsletter.docx': newsletter(), 'cv.docx': cv(), 'arabic.docx': arabic(), 'fonts.docx': otherFonts(), 'deck.pptx': deck(), 'charts.docx': chartsDoc(), 'charts.pptx': chartDeck(),
    ...(big && { 'long.docx': long(), 'long-word.docx': long({ known: true }), 'long-deck.pptx': longDeck(), 'photo.docx': bigPhoto() }),
  };
}
module.exports = { all, chart, chartParts, chartIn, chartDeck, docx, deckOf, pack, png, emf, logo, long, longDeck, contract, p, run, inline, anchor, box, solid, sect, table, row, cell, styled, styles, NS, PN, X, OD, tree, ph, tp, tr, shape, xf, picture, photo };

if (require.main === module) {
  const dir = path.resolve(process.argv[2] || path.join(require('os').tmpdir(), 'allmylife-office'));
  fs.mkdirSync(dir, { recursive: true });
  for (const [n, b] of Object.entries(all())) { fs.writeFileSync(path.join(dir, n), b); console.log(`${n}  ${(b.length / 1024).toFixed(0)} KB`); }
}
