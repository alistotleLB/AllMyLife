#!/usr/bin/env node
/*
 * The document reader (lib/docs.cjs) on files made here: what each really is, the first look inside, and that no
 * file, however broken or ill meant, is taken for something else, runs on, or takes the memory.
 *   node tests/docs-reader.cjs        (npm test -- --only docsreader)
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const M = require('../tools/make-documents.cjs');
const D = require('../lib/docs.cjs');

const expect = (c, m) => { if (!c) throw new Error(m); };
const is = (got, want, m) => expect(JSON.stringify(got) === JSON.stringify(want), `${m}: ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`);

async function docsReader() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-docsreader-'));
  const put = (name, b) => { const f = path.join(dir, name); fs.writeFileSync(f, b); return f; };
  const what = async (name, b) => D.identify(put(name, b));
  const seen = async (name, b) => { const f = put(name, b); const i = await D.identify(f); expect(i, `${name} is a document`); return { ...(await D.look(f, i.format)), format: i.format }; };
  try {
    const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);

    // Word: headings, a list, Arabic, a table, deleted words left out, and only the first page.
    let k = await seen('speech.docx', M.docx({ title: 'Speech', made: '2022-05-14T18:00:00Z', pages: 2, thumb: JPEG, paras: [{ t: 'For Grandma', style: 'Title' }, { t: 'kept', del: 'removed' }, { t: 'a point', list: true }, { t: 'مرحبا بالعالم', rtl: true }, { table: [['Item', 'Cost'], ['Van & men', '350']] }, { page: true }, 'second page'] }));
    is([k.format, k.title, k.made, k.pages, k.thumb.type], ['docx', 'Speech', '2022-05-14T18:00:00.000Z', 2, 'image/jpeg'], 'a Word file says');
    is(k.view.paras, [{ t: 'For Grandma', h: 1 }, { t: 'kept' }, { t: 'a point', li: true }, { t: 'مرحبا بالعالم', rtl: true }, { t: 'Item Cost', row: ['Item', 'Cost'], rtl: false }, { t: 'Van & men 350', row: ['Van & men', '350'], rtl: false }], 'its first page');
    expect(k.view.more && !k.view.rtl, 'it has more, and reads left to right');
    k = await seen('arabic.docx', M.docx({ paras: ['عقد إيجار', 'بين الطرفين', 'Rua das Flores'] }));
    expect(k.view.rtl, 'a mostly Arabic Word file reads right to left');
    is((await what('macro.docm', M.docx({ paras: ['x'], macro: true }))).format, 'docx', 'a Word file with macros is still a Word file');

    // Excel: words, numbers, dates and percentages as the cell shows them; a hidden sheet isn't the first.
    k = await seen('budget.xlsx', M.xlsx({ sheets: [{ name: 'Secret', hidden: true, rows: [['no']] }, { name: 'Budget', rows: [['Item', 'Paid', 'Cost', 'Share'], ['Van', { date: '2024-02-24' }, 350.5, { percent: 0.18 }]] }] }));
    is(k.view.rows, [['Item', 'Paid', 'Cost', 'Share'], ['Van', '2024-02-24', '350.5', '18%']], 'an Excel sheet');
    is(k.view.name, 'Budget', 'the first sheet that shows');

    // PowerPoint, and the same three from OpenDocument.
    k = await seen('talk.pptx', M.pptx({ slides: [{ title: 'Drawing cities', lines: ['Five years'] }, { title: 'Two' }] }));
    is([k.pages, k.view.title, k.view.paras], [2, 'Drawing cities', [{ t: 'Five years' }]], 'a first slide, without its number');
    k = await seen('a.odt', M.odf('text', '<office:text><text:h text:outline-level="1">Head</text:h><text:p>One<text:s text:c="2"/>two<text:tab/>three</text:p></office:text>', { made: '2020-02-03T10:00:00', pages: 4 }));
    is([k.format, k.pages, k.made, k.view.paras], ['odt', 4, '2020-02-03T10:00:00.000Z', [{ t: 'Head', h: 1 }, { t: 'One  two\tthree' }]], 'an OpenDocument text');
    k = await seen('a.ods', M.odf('spreadsheet', '<office:spreadsheet><table:table table:name="S"><table:table-row><table:table-cell><text:p>A</text:p></table:table-cell><table:table-cell table:number-columns-repeated="2"/><table:table-cell><text:p>D</text:p></table:table-cell></table:table-row><table:table-row table:number-rows-repeated="1048000"><table:table-cell table:number-columns-repeated="16384"/></table:table-row></table:table></office:spreadsheet>'));
    is(k.view.rows, [['A', '', '', 'D']], 'an OpenDocument sheet');
    k = await seen('a.odp', M.odf('presentation', '<office:presentation><draw:page><text:p>First</text:p><text:p>line</text:p></draw:page><draw:page><text:p>Second</text:p></draw:page></office:presentation>'));
    is([k.pages, k.view.title, k.view.paras.map((p) => p.t)], [2, 'First', ['line']], 'an OpenDocument slide');

    // Old Office, by what the container holds; a password; and containers that aren't documents.
    const pad = Buffer.alloc(5000, 1);
    is(await what('old.doc', M.cfb({ WordDocument: pad })), { format: 'doc' }, 'old Word');
    is(await what('old.xls', M.cfb({ Workbook: pad })), { format: 'xls' }, 'old Excel');
    is(await what('old.ppt', M.cfb({ 'PowerPoint Document': pad })), { format: 'ppt' }, 'old PowerPoint');
    is(await what('object.xls', M.cfb({ Workbook: pad }, { WordDocument: pad })), { format: 'xls' }, 'an Excel file with a Word text inside');
    is(await what('object.doc', M.cfb({ WordDocument: pad }, { Workbook: pad })), { format: 'doc' }, 'a Word file with a sheet inside');
    for (const mb of [6, 9, 30]) is(await what(`big${mb}.ppt`, M.cfb({ Pictures: Buffer.alloc(mb * 1048576, 3), 'Current User': pad, Hdr: pad, Extra: pad, 'PowerPoint Document': pad })), { format: 'ppt' }, `an old PowerPoint of ${mb} MB`);
    is(await what('locked.xlsx', M.cfb({ EncryptionInfo: pad, EncryptedPackage: pad })), { format: 'xlsx', locked: true }, 'a file with a password');
    is(await D.look(path.join(dir, 'locked.xlsx'), 'xlsx'), { locked: true }, 'a look at a file with a password');
    is(await what('setup.doc', M.cfb({ 'Installer Table': pad })), null, 'an installer called .doc');
    is(await what('Thumbs.db', M.cfb({ Catalog: pad })), null, 'Windows’ own thumbnails');

    // By what is in it, and the name has to agree.
    is(await what('a.pdf', M.pdf({ pages: [{ lines: ['x'] }] })), { format: 'pdf' }, 'a PDF');
    is(await what('late.pdf', Buffer.concat([Buffer.from('\r\n\r\n'), M.pdf({ pages: [{ lines: ['x'] }] })])), { format: 'pdf' }, 'a PDF after stray bytes');
    is(await what('a.rtf', '{\\rtf1 hello}'), { format: 'rtf' }, 'RTF');
    const exe = Buffer.concat([Buffer.from('MZ\x90\0\x03\0\0\0', 'latin1'), pad]);
    for (const n of ['letter.pdf', 'letter.docx', 'letter.txt', 'letter.doc']) is(await what(n, exe), null, `a program called ${n}`);
    is(await what('letter.pdf.exe', M.pdf({ pages: [{ lines: ['x'] }] })), null, 'a PDF whose name says program');
    is(await what('page.hta', '{\\rtf1 hello}'), null, 'RTF whose name says script');
    is(await what('photos.docx', M.zip({ 'a.jpg': JPEG })), null, 'a plain zip called .docx');
    is(await what('book.docx', M.zip({ mimetype: 'application/epub+zip', 'a.xml': '<a/>' })), null, 'a book called .docx');
    is(await what('sheet.docx', M.xlsx({ sheets: [{ name: 'S', rows: [['a']] }] })), null, 'an Excel file called .docx');

    // Text, by its name and what is in it; the letters of old Arabic and French files.
    for (const n of ['notes.txt', 'notes.md', 'bank.csv']) is(await what(n, 'hello\r\n'), { format: 'txt' }, n);
    for (const n of ['run.bat', 'a.json', 'a.xml', 'a.html', 'a.js', 'a.ini', 'a.srt']) is(await what(n, 'hello\r\n'), null, `${n} isn't a document`);
    is(await what('data.txt', Buffer.from([1, 2, 3, 4, 0, 0, 9, 200, 1, 2])), null, 'raw data called .txt');
    is(await what('empty.txt', ''), null, 'an empty file');
    const read = async (b) => D.readText(put('t.txt', b));
    const ar = 'مرحبا يا جدتي';
    const cp1256 = Buffer.from([0xe3, 0xd1, 0xcd, 0xc8, 0xc7, 0x20, 0xed, 0xc7, 0x20, 0xcc, 0xcf, 0xca, 0xed]);
    for (const [n, b] of [['UTF-8', Buffer.from(ar)], ['UTF-8 with its mark', Buffer.from(`\ufeff${ar}`)], ['UTF-16', Buffer.from(`\ufeff${ar}`, 'utf16le')], ['UTF-16 without its mark', Buffer.from(ar, 'utf16le')], ['old Windows Arabic', cp1256]]) {
      const t = await read(b);
      is([t.text, t.rtl], [ar, true], n);
    }
    is((await read(Buffer.from('L’été à Genève, déjà'.replace('’', "'"), 'latin1'))).text, "L'été à Genève, déjà", 'old Windows French');
    for (const t of ['ÄÖÜ GRÜSSE, Größe', 'À É È, voilà', 'ß']) is((await read(Buffer.from(t, 'latin1'))).text, t, 'old Windows text with capitals side by side');
    is((await D.readText(put('cut.txt', Buffer.from('aé'.repeat(10))), 5)).text, 'aéa', 'cut inside a letter');

    // Ill meant and broken files: less, or nothing, and soon.
    const soon = async (name, b, most = 1500) => {
      const t = Date.now();
      const f = put(name, b);
      const i = await D.identify(f).catch((e) => ({ threw: e.message }));
      const v = i && i.format ? await D.look(f, i.format) : null;
      expect(!i || !i.threw, `${name}: ${i && i.threw}`);
      expect(Date.now() - t < most, `${name} took ${Date.now() - t} ms`);
      return v;
    };
    const withBody = (xml) => {
      const T = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
      return M.zip({ '[Content_Types].xml': `<Types><Override PartName="/d.xml" ContentType="${T}"/></Types>`, '_rels/.rels': '<Relationships><Relationship Id="a" Type="x/officeDocument" Target="d.xml"/></Relationships>', 'd.xml': xml });
    };
    // 300 MB of the same letter, packed into 0.3 MB: written first, so that only the reading is measured.
    const bomb = put('bomb.docx', withBody(Buffer.concat([Buffer.from('<w:document><w:body><w:p><w:r><w:t>'), Buffer.alloc(300 * 1024 * 1024, 65)])));
    const before = process.memoryUsage().arrayBuffers;
    let most = 0;
    const watch = setInterval(() => { most = Math.max(most, process.memoryUsage().arrayBuffers - before); }, 1);
    k = await D.look(bomb, 'docx');
    clearInterval(watch);
    expect(most < 40 * 1024 * 1024, `a bomb took ${Math.round(most / 1048576)} MB while it was read`);
    expect(k.view.paras.length === 1 && k.view.more, 'a bomb shows its beginning');
    await soon('quotes.docx', withBody('<a "'.repeat(500000)));
    await soon('opens.docx', withBody('<'.repeat(1900000)));
    await soon('deep.docx', withBody('<w:tbl><w:tr><w:tc>'.repeat(90000)));
    await soon('attrs.docx', withBody(`<w:p ${'a='.repeat(900000)}>`));
    // An Excel file whose way to show a number never ends: opened brackets and quotes, and very many cells that ask for it.
    const sheet = (code, cells) => {
      const T = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml';
      const R = (list) => `<Relationships>${list.map(([id, type, to]) => `<Relationship Id="${id}" Type="x/${type}" Target="${to}"/>`).join('')}</Relationships>`;
      return M.zip({ '[Content_Types].xml': `<Types><Override PartName="/w.xml" ContentType="${T}"/></Types>`, '_rels/.rels': R([['a', 'officeDocument', 'w.xml']]), '_rels/w.xml.rels': R([['s', 'worksheet', 's.xml'], ['t', 'styles', 't.xml']]), 'w.xml': '<workbook><sheets><sheet name="S" r:id="s"/></sheets></workbook>', 't.xml': `<styleSheet><numFmts><numFmt numFmtId="200" formatCode="${code}"/></numFmts><cellXfs><xf numFmtId="200"/></cellXfs></styleSheet>`, 's.xml': `<worksheet><sheetData><row>${'<c r="A1" s="0"><v>45000</v></c>'.repeat(cells)}</row></sheetData></worksheet>` });
    };
    is((await soon('date.xlsx', sheet('[$-409]d mmm yyyy', 1))).view.rows, [['2023-03-15']], 'a date in its own way');
    for (const [n, piece] of [['brackets', '['], ['quotes', '&quot;['], ['slashes', '\\']]) {
      await soon(`${n}.xlsx`, sheet(piece.repeat(300000), 1));
      await soon(`${n} in many cells.xlsx`, sheet(piece.repeat(300000), 50000));
    }
    // Excel: what isn't there, or not whole, is never shown as an empty cell or as a whole sheet; numbers as they are.
    const book = ({ cells = '', cols = '', strings = null, code = '', from1904 = false }) => {
      const T = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml';
      const R = (list) => `<Relationships>${list.map(([id, type, to]) => `<Relationship Id="${id}" Type="x/${type}" Target="${to}"/>`).join('')}</Relationships>`;
      const codes = [].concat(code);
      return M.zip({
        '[Content_Types].xml': `<Types><Override PartName="/w.xml" ContentType="${T}"/></Types>`, '_rels/.rels': R([['a', 'officeDocument', 'w.xml']]),
        '_rels/w.xml.rels': R([['s', 'worksheet', 's.xml'], ['t', 'styles', 't.xml'], ...(strings === null ? [] : [['z', 'sharedStrings', 'z.xml']])]),
        'w.xml': `<workbook>${from1904 ? '<workbookPr date1904="1"/>' : ''}<sheets><sheet name="S" r:id="s"/></sheets></workbook>`,
        't.xml': `<styleSheet><numFmts>${codes.map((c, i) => (typeof c === 'string' ? `<numFmt numFmtId="${200 + i}" formatCode="${c}"/>` : '')).join('')}</numFmts><cellXfs>${codes.map((c, i) => `<xf numFmtId="${typeof c === 'string' ? 200 + i : c}"/>`).join('')}</cellXfs></styleSheet>`,
        's.xml': `<worksheet>${cols}<sheetData>${cells}</sheetData></worksheet>`, ...(strings === null ? {} : { 'z.xml': `<sst>${strings}</sst>` }),
      });
    };
    const nums = (...list) => `<row>${list.map((v, i) => `<c s="${i}"><v>${v}</v></c>`).join('')}</row>`;
    const words = (...list) => `<row>${list.map((i) => `<c t="s"><v>${i}</v></c>`).join('')}</row>`;
    k = await seen('numbers.xlsx', book({ cells: nums(1234567890123, 0.1 + 0.2, 1234567890.123), code: ['General', 'General', 'General'] }));
    is(k.view.rows, [['1234567890123', '0.3', '1234567890.123']], 'plain numbers');
    k = await seen('times.xlsx', book({ cells: nums(1.5, 1.5, 1.5, 1.5, 0.05, 0.05, 0.05, 0.75, 0.75, 1.5), code: [46, '[h]:mm', '[mm]:ss', '[hh]:mm:ss;@', 45, 47, 'mm:ss', 20, 21, 'h:mm'] }));
    is(k.view.rows, [['36:00:00', '36:00', '2160:00', '36:00:00', '12:00', '12:00.0', '12:00', '18:00', '18:00:00', '12:00']], 'times of day, and how long something took');
    k = await seen('mac.xlsx', book({ cells: nums(0, 0.5, 1), code: [14, 22, 14], from1904: true }));
    is(k.view.rows, [['1904-01-01', '1904-01-01 12:00', '1904-01-02']], 'days counted from 1904');
    k = await seen('blank.xlsx', book({ cells: words(0, 1, 2), strings: '<si><t>one</t></si><si/><si><t>three</t></si>' }));
    is([k.view.rows, k.view.more], [[['one', '', 'three']], false], 'an empty one among the shared words');
    k = await seen('short.xlsx', book({ cells: words(0, 70000) + words(70001), strings: `<si><t>first</t></si>${'<si><t>a word in the list</t></si>'.repeat(70005)}` }));
    is([k.view.rows, k.view.more], [[['first', '…'], ['…', '']], true], 'words past what was read of the list');
    k = await seen('long.xlsx', book({ cells: '<row><c t="str"><v>' + 'x'.repeat(700) + '</v></c></row>' }));
    is([k.view.rows[0][0].length, k.view.rows[0][0].endsWith('…'), k.view.more], [500, true, true], 'a long cell');
    k = await seen('cut.xlsx', book({ cells: `<row><c><v>1</v></c></row>${'<row><c/></row>'.repeat(150000)}<row><c><v>2</v></c></row>` }));
    is([k.view.rows, k.view.more], [[['1']], true], 'a sheet of which only the beginning was read');
    // Very many cells with the same very long words, and rows that look empty.
    for (const [n, piece] of [['spaces', ' '], ['letters', 'x'], ['signs', '&#1;']]) await soon(`${n}.xlsx`, book({ cells: words(...Array(14).fill(0)).repeat(5000), strings: `<si><t>${piece.repeat(1900000 / piece.length)}</t></si>` }), 4000);

    // Word: hidden words are hidden here too, also when a style hides them; a file cut off says so.
    const styled = (body, styles) => {
      const T = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
      return M.zip({ '[Content_Types].xml': `<Types><Override PartName="/d.xml" ContentType="${T}"/></Types>`, '_rels/.rels': '<Relationships><Relationship Id="a" Type="x/officeDocument" Target="d.xml"/></Relationships>', '_rels/d.xml.rels': '<Relationships><Relationship Id="s" Type="x/styles" Target="s.xml"/></Relationships>', 's.xml': `<w:styles>${styles}</w:styles>`, 'd.xml': `<w:document><w:body>${body}</w:body></w:document>` });
    };
    const HIDES = '<w:style w:type="paragraph" w:styleId="Up"><w:pPr><w:ind/></w:pPr><w:rPr><w:vanish/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Note"><w:basedOn w:val="Up"/></w:style><w:style w:type="character" w:styleId="Off"><w:rPr><w:vanish w:val="0"/></w:rPr></w:style>';
    k = await seen('hidden.docx', styled('<w:p><w:r><w:t>Seen</w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:t> HIDDEN</w:t><w:tab/></w:r><w:r><w:t> too</w:t></w:r></w:p><w:p><w:pPr><w:pStyle w:val="Note"/></w:pPr><w:r><w:t>HIDDEN by its style</w:t></w:r><w:r><w:rPr><w:rStyle w:val="Off"/></w:rPr><w:t>but not this</w:t></w:r></w:p><w:p><w:pPr><w:rPr><w:vanish/></w:rPr></w:pPr><w:r><w:t>Only its mark is hidden</w:t></w:r></w:p>', HIDES));
    is(k.view.paras.map((p) => p.t), ['Seen too', 'but not this', 'Only its mark is hidden'], 'hidden words');
    // Tracked changes keep the look of before beside the look of now: only now counts, in words, paragraphs and styles.
    k = await seen('washidden.docx', styled('<w:p><w:pPr><w:pPrChange><w:pPr><w:pStyle w:val="Note"/><w:numPr><w:numId w:val="3"/></w:numPr></w:pPr></w:pPrChange></w:pPr><w:r><w:t>Seen</w:t></w:r><w:r><w:rPr><w:vanish/><w:rPrChange w:id="1"><w:rPr><w:vanish w:val="0"/><w:rStyle w:val="Off"/></w:rPr></w:rPrChange></w:rPr><w:t> HIDDEN</w:t></w:r><w:r><w:rPr><w:rPrChange w:id="2"><w:rPr><w:b/><w:vanish/></w:rPr></w:rPrChange></w:rPr><w:t> now</w:t></w:r></w:p><w:p><w:pPr><w:pStyle w:val="Turned"/></w:pPr><w:r><w:t>HIDDEN by its style</w:t></w:r></w:p>', `${HIDES}<w:style w:type="paragraph" w:styleId="Turned"><w:rPr><w:vanish/><w:rPrChange w:id="3"><w:rPr><w:vanish w:val="0"/></w:rPr></w:rPrChange></w:rPr></w:style>`));
    is(k.view.paras, [{ t: 'Seen now' }], 'words hidden by a tracked change');
    // A table row marked as deleted on the row alone isn't there either; a row's look of before says nothing of now.
    const tr = (inner, pr = '') => `<w:tr>${pr}<w:tc>${inner}</w:tc></w:tr>`;
    const said = (t) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
    const DEL = '<w:trPr><w:del w:id="7" w:author="a"/></w:trPr>';
    k = await seen('gonerow.docx', styled(`<w:tbl>${tr(said('kept'))}${tr(said('GONE'), DEL)}${tr(`<w:tbl>${tr(said('GONE too'), DEL)}${tr(said('inner'))}</w:tbl>`)}${tr(said('was deleted once'), '<w:trPr><w:trPrChange w:id="8"><w:trPr><w:del/></w:trPr></w:trPrChange></w:trPr>')}<w:tr/></w:tbl>${said('End')}`, ''));
    is(k.view.paras.map((p) => p.t), ['kept', 'inner', 'was deleted once', 'End'], 'deleted rows');
    // Spreadsheets: hidden, collapsed and filtered rows and columns are left out, and that is said; with nothing in them, not.
    const at = (ref, v) => `<c r="${ref}" t="str"><v>${v}</v></c>`;
    const table = `<row r="1">${at('A1', 'Name')}${at('B1', 'HIDDEN column')}${at('C1', 'Paid')}</row><row r="2" hidden="1">${at('A2', 'HIDDEN row')}</row><row r="3">${at('A3', 'Mina')}${at('C3', 'yes')}</row>`;
    k = await seen('hiddencell.xlsx', book({ cells: table, cols: '<cols><col min="2" max="2" hidden="1"/></cols>' }));
    is([k.view.rows, k.view.more], [[['Name', 'Paid'], ['Mina', 'yes']], true], 'a hidden row and column');
    k = await seen('hiddenrow.xlsx', book({ cells: `<row>${at('A1', 'a')}</row><row hidden="true">${at('A2', 'HIDDEN')}</row>` }));
    is([k.view.rows, k.view.more], [[['a']], true], 'a hidden row alone');
    k = await seen('noref.xlsx', book({ cells: '<row><c t="str"><v>a</v></c><c t="str"><v>HIDDEN</v></c><c t="str"><v>c</v></c></row>', cols: '<cols><col min="2" max="2" hidden="1"/></cols>' }));
    is([k.view.rows, k.view.more], [[['a', 'c']], true], 'a hidden column among cells that don’t say their own');
    k = await seen('hiddenempty.xlsx', book({ cells: `<row r="1">${at('A1', 'Name')}</row><row r="2" hidden="1"/>`, cols: '<cols><col min="3" max="16384" hidden="1"/></cols>' }));
    is([k.view.rows, k.view.more], [[['Name']], false], 'nothing hidden but empty places');
    const tc = (t, more = '', note = '') => `<table:table-cell ${more}>${note}<text:p>${t}</text:p></table:table-cell>`;
    const NOTE = '<office:annotation><dc:creator>PRIVATE</dc:creator><text:p>PRIVATE comment</text:p></office:annotation>';
    const ods = (body) => M.odf('spreadsheet', `<office:spreadsheet><table:table table:name="S">${body}</table:table></office:spreadsheet>`);
    k = await seen('note.ods', ods(`<table:table-row>${tc('Editor', '', NOTE)}${tc('Mina')}</table:table-row>`));
    is([k.view.rows, k.view.more], [[['Editor', 'Mina']], false], 'a cell with a comment');
    k = await seen('folded.ods', ods(`<table:table-column/><table:table-column table:number-columns-repeated="2" table:visibility="collapse"/><table:table-column table:number-columns-repeated="3"/><table:table-row>${tc('Name')}${tc('FOLDED', 'table:number-columns-repeated="2"')}${tc('Role')}</table:table-row><table:table-row table:number-rows-repeated="3" table:visibility="filter">${tc('FILTERED')}</table:table-row><table:table-row table:number-rows-repeated="2">${tc('Mina', 'table:number-columns-repeated="4"')}</table:table-row>`));
    is([k.view.rows, k.view.more], [[['Name', 'Role'], ['Mina', 'Mina'], ['Mina', 'Mina']], true], 'collapsed and filtered, with repeats');
    // Nothing to show but something hidden: no rows, and that is said. The same with more columns by repeating than are shown.
    k = await seen('onlyhidden.xlsx', book({ cells: `<row hidden="1">${at('A1', 'HIDDEN')}</row>` }));
    is([k.view && k.view.rows, k.view && k.view.more], [[], true], 'a workbook with nothing but a hidden row');
    k = await seen('onlyhidden.ods', ods(`<table:table-column table:visibility="collapse"/><table:table-row>${tc('FOLDED')}</table:table-row>`));
    is([k.view && k.view.rows, k.view && k.view.more], [[], true], 'a sheet with nothing but a hidden column');
    is((await seen('nothing.xlsx', book({ cells: '<row r="1" hidden="1"/>' }))).view, undefined, 'a workbook with nothing in it');
    for (const [n, more] of [[14, false], [15, true], [16384, true]]) {
      k = await seen('repeats.ods', ods(`<table:table-row>${tc('x', `table:number-columns-repeated="${n}"`)}</table:table-row>`));
      is([k.view.rows[0].length, k.view.more], [14, more], `a cell ${n} times`);
    }
    k = await seen('wide.ods', ods(`<table:table-row>${tc('x')}<table:table-cell table:number-columns-repeated="16383"/></table:table-row>`));
    is([k.view.rows[0].filter((x) => x), k.view.more], [['x'], false], 'empty cells to the end of the row');
    is((await seen('allhidden.docx', styled('<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>HIDDEN</w:t></w:r></w:p>', ''))).view, undefined, 'nothing but hidden words');
    is((await seen('late.docx', styled(`<w:p><w:r><w:t>Beginning</w:t></w:r></w:p><!--${'x'.repeat(2200000)}--><w:p><w:r><w:t>End</w:t></w:r></w:p>`, ''))).view.more, true, 'a text of which only the beginning was read');

    // The drive fails right after the file was opened: nothing stays open.
    {
      const fsp = fs.promises;
      const real = fsp.open;
      let shut = 0;
      fsp.open = async (...a) => { const h = await real(...a); const close = h.close.bind(h); h.stat = async () => { throw Object.assign(new Error('EIO'), { code: 'EIO' }); }; h.close = () => { shut++; return close(); }; return h; };
      const said = await D.identify(put('eio.docx', 'PK')).catch((e) => e.code).finally(() => { fsp.open = real; });
      is([said, shut], ['EIO', 1], 'a file whose size can’t be read');
    }

    k = await soon('laughs.docx', withBody('<!DOCTYPE x [<!ENTITY a "ha"><!ENTITY b "&a;&a;&a;">]><w:p><w:r><w:t>&b;</w:t></w:r></w:p>'));
    is(k.view.paras[0].t, '&b;', 'an entity of its own is left as it is written');
    const good = M.docx({ paras: Array.from({ length: 400 }, (_, i) => `Paragraph ${i} ${Math.sin(i)}`) });
    for (const cut of [30, 200, Math.floor(good.length / 2), good.length - 10]) await soon(`cut${cut}.docx`, good.subarray(0, cut));
    const dented = Buffer.from(good);
    for (let i = 700; i < dented.length - 400; i += 97) dented[i] ^= 0x5a;
    await soon('dented.docx', dented);
    const loop = M.cfb({ WordDocument: pad });
    for (let i = 0; i < 128; i++) loop.writeUInt32LE(1, 512 + i * 4);
    await soon('loop.doc', loop);
    // A part that points outside its file is looked for inside it, and isn't there.
    fs.writeFileSync(path.join(dir, 'secret.xml'), '<w:p><w:r><w:t>secret</w:t></w:r></w:p>');
    is(await what('out.docx', M.zip({ '[Content_Types].xml': '<Types><Default Extension="xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>', '_rels/.rels': '<Relationships><Relationship Id="a" Type="x/officeDocument" Target="../../secret.xml"/></Relationships>' })), { format: 'docx' }, 'a part outside');
    is(await D.look(path.join(dir, 'out.docx'), 'docx'), {}, 'nothing outside a file is read');

    // The date a PDF says it was made, in all the ways programs write it; never one that can't be.
    for (const [raw, want] of [
      ["D:20220514180000+03'00'", ['2022-05-14T18:00:00', '+03:00']], ["D:20220514180000-05'30", ['2022-05-14T18:00:00', '-05:30']], ['D:20220514180000Z', ['2022-05-14T18:00:00', '+00:00']],
      ['20220514', ['2022-05-14T00:00:00', null]], ['D:202205141830', ['2022-05-14T18:30:00', null]], ["D:20220514180000+99'00'", ['2022-05-14T18:00:00', null]],
      ['D:20220231120000Z', null], ['D:00010101000000Z', null], ['D:99990101000000Z', null], ['14 May 2022', null], ['', null], [undefined, null], ['D:2022', null],
    ]) {
      const got = D.pdfDate(raw);
      is(got && [got.taken, got.taken_off], want, `the date ${raw}`);
    }

    // The set for the screens is what it says.
    const setDir = path.join(dir, 'set');
    const kinds = {};
    for (const n of M.set(setDir)) { const i = await D.identify(path.join(setDir, n)); expect(i, `${n} of the set is a document`); kinds[i.format] = (kinds[i.format] || 0) + 1; }
    is(kinds, { pdf: 3, xlsx: 1, docx: 1, txt: 2, pptx: 1 }, 'the set for the screens');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

module.exports = { docsReader };
if (require.main === module) docsReader().then(() => console.log('docs reader: passed'), (e) => { console.error(e); process.exit(1); });
