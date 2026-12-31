/*
 * Word and PowerPoint files from before 2007 (.doc, .ppt): lib/office-old.cjs, office-doc.cjs, office-ppt.cjs. The files are made
 * up (tools/make-old-office.cjs); two real ones that come with Windows are read too where they are there.
 *   npm test -- --only officeold       all the words and looks, quick-saved files, deleted slides, no file changed
 *   npm test -- --only officeoldbad    passwords, older than Word 97, circles, sizes that lie, 3,000 damaged files
 *   npm test -- --only officeoldshow   in the app: pages, slides, pictures, light and dark, and what it says when it can't
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const V = require('../lib/office-view.cjs');
const Old = require('../lib/office-old.cjs');
const O = require('../tools/make-old-office.cjs');

const expect = (c, m) => { if (!c) throw new Error(m); };
const eq = (a, b, what) => expect(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`);
let DIR = '';
const put = (n, b) => { const f = path.join(DIR, n); fs.writeFileSync(f, b); return f; };
const inDir = (fn) => async (...a) => {
  DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-old-'));
  try { const said = await fn(...a); if (said) console.log(`    ${said}`); } finally { fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
};
// Every [look, words] pair of a model, in order.
const runs = (m) => { const out = []; const see = (x) => { if (Array.isArray(x)) { if (typeof x[0] === 'number' && typeof x[1] === 'string') out.push(x); else x.forEach(see); } else if (x && typeof x === 'object') Object.values(x).forEach(see); }; see(m); return out; };
const words = (m) => runs(m).map((r) => r[1]).join('');
const REAL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'MSDRM', 'MsoIrmProtector');
// The streams of an old file, to be changed and packed again.
const open = (b) => { const s = Old.streams(b); return Object.fromEntries([...s.all].filter(([, e]) => e.kind === 2).map(([n]) => [n, Buffer.from(s.get(n))])); };

const CHECKS = {
  async read() {
    const hash = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') + fs.statSync(f).mtimeMs;
    const got = {};
    for (const [n, b] of Object.entries(O.all())) {
      const f = put(n, b);
      const was = hash(f);
      got[n] = await V.read(f);
      expect(!got[n].problem && !got[n].more, `${n}: not read whole: ${got[n].problem || 'more'}`);
      eq(hash(f), was, `${n} was changed by reading it`);
    }
    // Word: nothing lost, nothing of what was deleted or hidden, Arabic from the right.
    const t = words(got['letter.doc']);
    const letter = got['letter.doc'];
    const only = (m) => runs(m.blocks).map((r) => r[1]).join('');
    eq(only(letter), `Clay Street StudioThank you for asking about our evening courses. The next one begins on 12 January and costs \u20ac140. It isn\u2019t too late.Read more on our page, or call.What you learnThrowing on the wheelGlazing, in two waysdippingbrushingFiringAn apronA towelAll of this is bold, by one style or two.${O.ARABIC}PricesCourseEveningsPriceBeginnerssix\u20ac140ten\u20ac210All of it, with a table of its own:MonTueafter itThe mark:  and a sign \u263a for luck.A box with words beside the text.Left\tmiddle\trightPage two begins here, over two columns.Wide and in columns.The end.`, 'the words of the letter, in their order');
    for (const w of ['it nearly is', 'REVISED AWAY', 'HYPERLINK', 'DELETED WORDS']) expect(!t.includes(w), `shown: ${w}`);
    expect(['Until the kiln is full.', 'Between nine and five.', 'Clay Street Studio \u2013 courses', 'Page '].every((w) => t.split(w).length === (w === 'Page ' ? 3 : 2)), 'the notes, the header and the footer, once each');
    expect(JSON.stringify(letter).includes('https://example.com/courses'), 'the link lost where it goes');
    const look = (w) => letter.fmts[runs(letter.blocks).find((r) => r[1].includes(w))[0]];
    eq(['evening', 'next one', '12 January', 'courses. The'].map((w) => [look(w).i, look(w).b, look(w).c]), [[1, null, null], [null, 1, null], [null, 1, '#9f4a30'], [null, null, null]], 'the looks of the words');
    eq(letter.blocks.map((b) => b.n && b.n.t).filter(Boolean), ['1.', '2.', 'a)', 'b)', '3.', '\u2022', '\u2022'], 'the numbers of the lists');
    const right = letter.blocks.find((b) => words(b).includes(O.ARABIC));
    const left = letter.blocks.find((b) => words(b).includes('Read more'));
    expect(letter.paras[right.p].rtl && !letter.paras[left.p].rtl, `the Arabic isn’t from the right: ${JSON.stringify(letter.paras[right.p])}`);
    eq(only(got['plain.doc']), 'A letter in plain words.It isn\u2019t long \u2013 \u201creally\u201d \u2026 \u20ac5.', 'one byte a letter');
    // What takes more care.
    const hard = got['hard.doc'];
    eq(hard.blocks.map((b) => words(b)).filter(Boolean), ['One and two.', 'Result and after.', 'Counted', 'Starred* and on.', 'Beside it.'], 'the paragraphs of the hard one');
    eq([hard.blocks.find((b) => words(b) === 'Counted').n?.t, words(hard.notes), hard.pics.map((p) => p.type)], ['1.', '* A note with a star.', ['image/jpeg']], 'its list, its note and its picture');
    expect(hard.blocks.some((b) => (b.r || []).some((r) => r && r.n === 0 && r.l === '')), 'a note with a sign of its own gets a number too');
    // Quick-saved: the same words from pieces in another order, and not the ones it still holds.
    expect(open(O.all()['quick.doc']).WordDocument.includes(Buffer.from('DELETED WORDS', 'latin1')) || open(O.all()['quick.doc']).WordDocument.includes(Buffer.from('DELETED WORDS', 'utf16le')), 'the quick-saved file holds no deleted words: this shows nothing');
    const same = (m) => JSON.stringify({ ...m, pics: 0 });
    eq(same(got['quick.doc']) === same(got['letter.doc']), true, 'a quick-saved letter reads the same');
    for (const n of ['letter.doc', 'hard.doc', 'talk.ppt']) {
      const p = got[n].pics.find((x) => x.part);
      const pic = await V.picture(path.join(DIR, n), p.part);
      expect(pic && /^image\/(png|jpeg)$/.test(pic.type || pic.mime) && (pic.body || pic.data || pic.bytes).length > 100, `${n}: no picture: ${JSON.stringify(pic).slice(0, 80)}`);
    }
    // PowerPoint: the slides of the last save, in their order.
    const talk = got['talk.ppt'];
    eq([talk.kind, talk.slides.length, talk.slides.map((s) => !!s.hidden)], ['slides', 4, [false, false, false, true]], 'the slides');
    const file = open(O.all()['talk.ppt'])['PowerPoint Document'];
    for (const w of ['A SLIDE THAT WAS DELETED', 'OLD WORDS, SINCE REPLACED', 'A GROUP THAT WAS DELETED']) { expect(file.includes(Buffer.from(w, 'latin1')), `the talk doesn’t hold “${w}”: this shows nothing`); expect(!words(talk).includes(w), `shown: ${w}`); }
    const say = talk.slides.map(words);
    for (const [i, w] of [[0, 'Seven days in Lisbon'], [1, 'What to do, and in what order'], [1, 'Lunch at two, never at noon'], [1, 'Up the hill'], [2, '14,200'], [2, O.ARABIC], [2, '28 trams'], [3, 'Only if there is time']]) expect(say[i].includes(w), `slide ${i + 1} lost “${w}”: ${say[i]}`);
    expect(!/Click to edit|\*/.test(say.join('')), 'what the master only holds a place for is shown');
    let real = 0;
    for (const e of ['.doc', '.ppt']) if (fs.existsSync(REAL + e)) { const m = await V.read(REAL + e); real++; expect(!m.problem && !m.more && /IRM protected by policy/.test(words(m)), `Microsoft’s own ${e} isn’t read: ${m.problem}`); }
    eq([...JSON.stringify(talk.slides[2]).matchAll(/"t":"(\d+\.)"/g)].map((m) => m[1]), ['1.', '1.', '2.'], 'a list in a list counts for itself');
    return `5 made-up files and ${real} real ones`;
  },
  async bad() {
    const read = (n, b) => V.read(put(n, b));
    const change = (b, fn) => { const x = open(b); fn(x); return O.cfb(x); };
    const at = (b, sig, from = 0) => { const i = b.indexOf(Buffer.from(sig, 'hex'), from); expect(i >= 0, `no ${sig}`); return i; };
    const letter = O.letter();
    const talk = O.talk();
    eq((await read('a.doc', change(letter, (x) => x.WordDocument.writeUInt16LE(x.WordDocument.readUInt16LE(10) | 0x100, 10)))).problem, 'locked', 'Word with a password');
    eq((await read('b.ppt', O.talk({ lock: true }))).problem, 'locked', 'PowerPoint with a password');
    eq((await read('c.doc', change(letter, (x) => x.WordDocument.writeUInt16LE(0xa5dc, 0)))).problem, 'old', 'Word 6');
    eq((await read('d.doc', change(letter, (x) => x.WordDocument.writeUInt16LE(104, 2)))).problem, 'old', 'Word 95');
    eq((await read('e.ppt', O.cfb({ PP40: Buffer.alloc(5000) }))).problem, 'damaged', 'something else in the same box');
    // Its own note of the last save lost: the last one in the file, not the first.
    const lost = await read('f.ppt', O.talk({ user: false }));
    expect(lost.slides.length === 4 && !/OLD WORDS|DELETED/.test(words(lost)), 'without the note of the last save an older version is shown');
    // What can’t be made sure of is refused, or left out and said: never an older version, never what was deleted or hidden.
    const fine = (m, what) => expect(m.problem || (m.more && !/OLD WORDS|DELETED|REVISED|nearly/.test(words(m))), `${what}: ${m.problem || JSON.stringify([m.more, words(m).slice(0, 200)])}`);
    const D = 'PowerPoint Document';
    const saves = (d) => { const list = []; for (let i = d.indexOf(Buffer.from('0000f50f', 'hex')); i >= 0; i = d.indexOf(Buffer.from('0000f50f', 'hex'), i + 4)) list.push(i); return list; };
    const last = O.talk({ user: false });
    fine(await read('l.ppt', change(last, (x) => { x[D].writeUInt16LE(0, saves(x[D])[1] + 2); })), 'the last save unreadable, and no note of it');
    fine(await read('m.ppt', change(talk, (x) => { const d = x[D]; const i = saves(d)[1]; d.writeUInt32LE(4, d.readUInt32LE(i + 20) + 4); })), 'the last save’s list cut short');
    fine(await read('n.ppt', change(talk, (x) => { const d = x[D]; d.writeUInt16LE(0, d.readUInt32LE(saves(d)[0] + 20) + 2); })), 'an older save’s list unreadable');
    const looks = (x) => { const w = x.WordDocument; return [w, w.readUInt32LE(0x9a + 12 * 8), w.readUInt32LE(0x9e + 12 * 8)]; };
    fine(await read('o.doc', change(letter, (x) => { const [w, o, n] = looks(x); const page = x['1Table'].readUInt32LE(o + (((n - 4) / 8) + 1) * 4) * 512; w[page + 511] = 200; })), 'the looks of the words unreadable');
    // A stretch no look is listed for: its words may be deleted ones, so they are left out, and that is said.
    const all = words(await read('q.doc', letter));
    let gaps = 0;
    const pages = (looks(open(letter))[2] - 4) / 8;
    for (let j = 0; j < pages * 2; j++) {
      const m = await read('q.doc', change(letter, (x) => { const [w, o, n] = looks(x); const page = x['1Table'].readUInt32LE(o + (((n - 4) / 8) + 1) * 4 + (j >> 1) * 4) * 512; const c = w[page + 511] * 4; if (j & 1) w.writeUInt32LE(w.readUInt32LE(page + c - 4), page + c); else w.writeUInt32LE(w.readUInt32LE(page + 4), page); }));
      const less = words(m).length < all.length;
      if (less) { gaps++; fine(m, `words without a look (${j})`); }
    }
    expect(gaps > 0, 'words whose look isn’t known are shown');
    // One bit of any save's list wrong, or the list cut short anywhere; and one bit of what the last document names, its slides,
    // masters and notes: never an older save's words or a deleted slide, and what is missing is said.
    // (thousands of them: in memory, without the pictures)
    for (const o of [{ user: false }, { notes: true, third: true }]) {
      const whole = change(O.talk(o), (x) => { x.Pictures = Buffer.alloc(0); });
      const d = open(whole)[D];
      const said = (b) => { const r = Old.translate(b); return r.problem ? r : { more: r.more, t: [...r.parts].filter(([k]) => /slide\d+\.xml$/.test(k)).map(([k, x]) => k + x).join('') }; };
      const right = said(whole);
      const good = await read('s.ppt', whole);
      expect(!good.problem && !good.more && !right.more && good.slides.length === (o.notes ? 5 : 4) && /Trams/.test(words(good)) && !/OLD WORDS|DELETED/.test(right.t), `a good talk isn’t shown whole (${JSON.stringify(o)}): ${good.problem || good.more}`);
      const never = (fn, what) => {
        const m = said(change(whole, fn));
        if (m.problem) return;
        expect(!/OLD WORDS|DELETED/.test(m.t), `${what} (${JSON.stringify(o)}): an older save is shown`);
        expect(m.more || m.t === right.t, `${what} (${JSON.stringify(o)}): a part passes for the whole`);
      };
      const bits = (from, to, what) => { for (let i = from * 8; i < to * 8; i++) never((x) => { x[D][i >> 3] ^= 1 << (i & 7); }, `bit ${i & 7} of byte ${(i >> 3) - from} of ${what} wrong`); };
      const all = saves(d);
      for (const [k, at] of all.entries()) {
        const list = d.readUInt32LE(at + 20);
        const long = 8 + d.readUInt32LE(list + 4);
        bits(list, list + long, `list ${k + 1}`);
        for (let n = 0; n < long - 8; n++) never((x) => x[D].writeUInt32LE(n, list + 4), `list ${k + 1} cut to ${n}`);
      }
      const doc = d.indexOf(Buffer.from('0f00e803', 'hex'), all[all.length - 2]);
      let named = 0;
      for (let i = d.indexOf(Buffer.from('0000f303', 'hex'), doc); i >= 0; i = d.indexOf(Buffer.from('0000f303', 'hex'), i + 4)) { named++; bits(i + 8, i + 12, `reference ${named}`); bits(i + 20, i + 24, `identifier ${named}`); }
      eq(named, o.notes ? 11 : 5, 'what the last document names');
    }
    // A middle save that lists the new slide under a number nobody asks for: the old one stands in the list still.
    {
      const m = await read('s.ppt', change(O.talk({ third: true }), (x) => { const d = x[D]; const o = d.readUInt32LE(saves(d)[1] + 20) + 16; eq(d.readUInt32LE(o), 0x100004, 'the slide in the list'); d.writeUInt32LE(0x10000c, o); }));
      expect(!m.problem && m.more && m.slides.length === 4 && /28 trams/.test(words(m)) && !/OLD WORDS/.test(words(m)), `a wrong number in the middle: ${m.problem || JSON.stringify([m.more, words(m)])}`);
      // The last document names the deleted slide in the place of the first.
      const n = await read('s.ppt', change(talk, (x) => { const d = x[D]; const o = d.lastIndexOf(Buffer.from('0000f3031400000003000000', 'hex')) + 8; d.writeUInt32LE(7, o); }));
      expect(!n.problem && n.more && n.slides.length === 4 && /Trams/.test(words(n)) && !/DELETED|Seven days in Lisbon.*A talk/.test(words(n)), `a deleted slide in the list: ${n.problem || JSON.stringify([n.more, words(n)])}`);
    }
    // Slides whose drawings all have one number: nothing forbids it, so no slide is refused or left out for that.
    for (const o of [{}, { notes: true, third: true }]) {
      const m = await read('s.ppt', change(O.talk(o), (x) => { const d = x[D]; for (let i = d.indexOf(Buffer.from('08f0', 'hex')); i >= 0; i = d.indexOf(Buffer.from('08f0', 'hex'), i + 2)) if (d.readUInt32LE(i + 2) === 8) d.writeUInt16LE(0x10, i - 2); }));
      eq([m.problem, words(m)], [undefined, words(await read('s.ppt', O.talk(o)))], 'drawings with one number');
    }
    // Two slides with one drawing number. The number of a drawing: from -> to (the slides are 2 to 7, see talk).
    {
      const number = (d, from, to) => { let n = 0; for (let i = d.indexOf(Buffer.from('08f0', 'hex')); i >= 0; i = d.indexOf(Buffer.from('08f0', 'hex'), i + 2)) if (d.readUInt32LE(i + 2) === 8 && d.readUInt16LE(i - 2) === from << 4) { d.writeUInt16LE(to << 4, i - 2); n++; } expect(n, `no drawing ${from}`); };
      // A middle save's list is wrong: its older slide doesn't come back, whatever numbers the others have.
      const m = await read('s.ppt', change(O.talk({ third: true }), (x) => { const d = x[D]; number(d, 5, 4); d.writeUInt32LE(0x10000c, d.readUInt32LE(saves(d)[1] + 20) + 16); }));
      expect(m.problem || (m.more && !/OLD WORDS/.test(words(m))), `drawings with one number, and a wrong list: ${m.problem || JSON.stringify([m.more, words(m)])}`);
      // A new slide with the number of one that hasn't changed since the first save: both are there.
      const deck = O.talk({ notes: true, third: true });
      const both = await read('s.ppt', change(deck, (x) => number(x[D], 7, 2)));
      eq([both.problem, words(both)], [undefined, words(await read('s.ppt', deck))], 'a new slide with the drawing number of an old one');
    }
    // A look of words or of a paragraph that is cut short: said, and nothing that was hidden or deleted shows.
    for (const quick of [false, true]) {
      const whole = O.letter({ quick });
      const { WordDocument: w, '1Table': t } = open(whole);
      for (const [nth, each] of [[12, 1], [13, 13]]) {
        const o = w.readUInt32LE(0x9a + nth * 8);
        const n = (w.readUInt32LE(0x9e + nth * 8) - 4) / 8;
        let cut = 0;
        const long = new Set(); // where the paragraphs' looks begin
        for (let k = 0; k < n; k++) {
          const page = t.readUInt32LE(o + (n + 1) * 4 + k * 4) * 512;
          const c = w[page + 511];
          for (let j = 0; j < c; j++) {
            const at = w[page + (c + 1) * 4 + j * each] * 2;
            if (!at) continue;
            if (nth === 13) { long.add(page + at); continue; }
            const cb = w[page + at];
            for (const less of new Set([cb - 1, cb > 2 ? 1 : cb - 1, 0])) { fine(await read('t.doc', change(whole, (x) => { x.WordDocument[page + at] = less; })), `a look of words cut from ${cb} to ${less}`); cut++; }
          }
        }
        if (nth === 13) { // every one says it goes on past its page
          const m = await read('t.doc', change(whole, (x) => long.forEach((i) => x.WordDocument.writeUInt16LE(0xff00, i))));
          expect(m.problem || m.more, 'a paragraph’s look past its page passes for whole');
          cut = long.size;
        }
        expect(cut > 0, 'no look was cut: this shows nothing');
      }
    }
    // An empty list of changes is a good one, as long as nothing of it lies behind.
    {
      const { C, T, para } = O;
      const doc = O.word({ stories: { main: [para([T('Seen '), T('DELETED', C.gone), T('and seen', C.b)])] } });
      const at = (x) => { const w = x.WordDocument; const page = x['1Table'].readUInt32LE(w.readUInt32LE(0x9a + 96) + w.readUInt32LE(0x9e + 96) - 4) * 512; const c = w[page + 511]; return [w, page, (j) => page + (c + 1) * 4 + j]; };
      const empty = await read('u.doc', change(doc, (x) => { const [w, page, j] = at(x); w[page + w[j(2)] * 2] = 0; w.fill(0, page + w[j(2)] * 2 + 1, page + w[j(1)] * 2); }));
      eq([words(empty), !!empty.more], ['Seen and seen', false], 'an empty look');
      const cut = await read('u.doc', change(doc, (x) => { const [w, page, j] = at(x); w[page + w[j(1)] * 2] = 0; }));
      eq([words(cut), cut.more], ['Seen and seen', true], 'a look of deleted words cut to nothing');
      // Two changes, and the list ends after the first: it fits, but there is more of it.
      const two = await read('u.doc', change(O.word({ stories: { main: [para([T('Seen '), T('bold', C.b, C.i)])] } }), (x) => { const [w, page, j] = at(x); w[page + w[j(1)] * 2] = 3; }));
      eq([words(two), two.more], ['Seen bold', true], 'a look cut between two changes');
      // The same, and what is behind the cut marks the words deleted, or hides them; also in a style.
      for (const [what, off] of [['deleted', C.gone], ['hidden', C.hide]]) {
        const m = await read('u.doc', change(O.word({ stories: { main: [para([T('Seen '), T('DELETED', C.b, off)])] } }), (x) => { const [w, page, j] = at(x); w[page + w[j(1)] * 2] = 3; }));
        eq([words(m), m.more], ['Seen ', true], `a look cut right before what says ${what}`);
      }
      // A style for words that hides them, its record cut at any place; the words beside it stay.
      const styles = Array.from({ length: 16 }, () => null);
      const none = Buffer.alloc(0);
      Object.assign(styles, { 0: ['Normal', 0, 1, 0xfff, none, C.size(11)], 10: ['Default Paragraph Font', 65, 2, 0xfff, null, none], 11: ['Secret', 0xffe, 2, 10, null, Buffer.concat([C.hide, C.b])], 12: ['Strong', 87, 2, 10, null, C.b] });
      const secret = O.word({ styles, stories: { main: [para([T('Seen '), T('HIDDEN', C.style(11)), T(' and strong', C.style(12))]), para('The end.')] } });
      const good = await read('v.doc', secret);
      eq([words(good.blocks), !!good.more], ['Seen  and strongThe end.', false], 'words hidden by a style');
      const sheet = open(secret)['1Table'];
      const name = sheet.indexOf(O.utf('Secret'));
      const std = name - 2 - 10 - 2; // its length; behind the name and its nought the length of its changes
      const upx = name + 14;
      eq([sheet.readUInt16LE(std), sheet.readUInt16LE(upx)], [upx + 2 + 6 - std - 2, 6], 'where the style lies');
      for (const [o, full] of [[std, sheet.readUInt16LE(std)], [upx, 6]]) for (let less = 0; less < full; less++) {
        const m = await read('v.doc', change(secret, (x) => x['1Table'].writeUInt16LE(less, o)));
        expect(m.problem || (m.more && !/HIDDEN/.test(words(m)) && /Seen /.test(words(m))), `a style’s ${o === upx ? 'changes' : 'record'} cut from ${full} to ${less}: ${m.problem || JSON.stringify([m.more, words(m)])}`);
      }
    }
    // Its own note names an earlier save, and a later one lies behind it.
    fine(await read('r.ppt', change(talk, (x) => x['Current User'].writeUInt32LE(saves(x[D])[0], 16))), 'a note of the save before the last');
    // The pictures of one file: read once for all of them, and again when it was saved anew.
    {
      const f = put('pics.ppt', talk);
      const pics = (await V.read(f)).pics.filter((p) => p.part);
      const real = fs.promises.open;
      let bytes = 0;
      fs.promises.open = async (...a) => { const h = await real(...a); const r = h.read.bind(h); h.read = async (...b) => { const n = await r(...b); bytes += n.bytesRead; return n; }; return h; };
      const got = [];
      try { for (const p of [...pics, ...pics, ...pics]) got.push(await V.picture(f, p.part)); } finally { fs.promises.open = real; }
      expect(pics.length && got.every((g) => g && g.data.length) && bytes < talk.length * 1.5, `${got.length} pictures: ${bytes} bytes read of a file of ${talk.length}`);
      // Another file by its name, with its size and its time.
      const same = Buffer.from(talk);
      const k = same.indexOf(got[0].data);
      expect(k > 0, 'its picture isn’t in it as it is: this shows nothing');
      same[k + got[0].data.length - 1] ^= 1;
      const two = put('pics 2.ppt', same);
      for (const x of [f, two]) fs.utimesSync(x, 1.6e9, 1.6e9);
      await V.picture(f, pics[0].part);
      fs.renameSync(two, f);
      expect(!(await V.picture(f, pics[0].part)).data.equals(got[0].data), 'a picture of the file that was there before');
      // Written over where it lies, its size and its date put back: what is in it now.
      fs.writeFileSync(f, talk);
      fs.utimesSync(f, 1.6e9, 1.6e9);
      expect((await V.picture(f, pics[0].part)).data.equals(got[0].data), 'its picture as it was made');
      await new Promise((r) => setTimeout(r, 50));
      fs.writeFileSync(f, same);
      fs.utimesSync(f, 1.6e9, 1.6e9);
      expect(!(await V.picture(f, pics[0].part)).data.equals(got[0].data), 'the picture from before the file was written over');
      fs.writeFileSync(f, Buffer.concat([letter, Buffer.alloc(512)]));
      eq(await V.picture(f, pics[0].part), null, 'a picture of the file as it was');
    }
    const short = await read('p.doc', change(letter, (x) => { const w = x.WordDocument; const o = w.readUInt32LE(0x9a + 33 * 8); const t = x['1Table']; t.writeUInt32LE(60, o + 5 + 4); }));
    expect(short.problem || short.more, 'a text cut short passes for whole');
    // Circles: a save before itself, sectors that lead back, groups without end.
    const sig = '0000f50f'; // an entry of a save
    const round = await read('g.ppt', change(talk, (x) => { const d = x['PowerPoint Document']; const i = at(d, sig); const j = at(d, sig, i + 4); d.writeUInt32LE(j, i + 16); d.writeUInt32LE(j, j + 16); }));
    expect(round.problem || round.slides.length === 4, 'a save before itself');
    const ring = Buffer.from(letter);
    const fat = 512 + ring.readUInt32LE(76) * 512;
    for (let i = 0; i < 128; i++) if (ring.readUInt32LE(fat + i * 4) === i + 1) ring.writeUInt32LE(0, fat + i * 4);
    const t0 = Date.now();
    await read('h.doc', ring);
    expect(Date.now() - t0 < 3000, 'sectors in a circle take long');
    // Cut off: what is there is shown, and said to be a part; or it is refused.
    for (const [n, b] of [['i.doc', letter], ['j.ppt', talk]]) for (const k of [0.3, 0.6, 0.9]) { const m = await read(n, b.subarray(0, Math.floor(b.length * k))); expect(m.problem || m.more, `${n} cut at ${k} passes for whole`); }
    // An .rtf named .doc is no Word file of this kind.
    expect((await read('k.doc', Buffer.from('{\\rtf1 hello}'))).problem, 'rtf');
    // Damaged at random: words or a refusal, never a crash, never long.
    let seed = 5;
    const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const list = [['x.doc', letter], ['y.doc', O.letter({ quick: true })], ['z.ppt', talk]].map(([n, b]) => [n, b, open(b)]);
    let shown = 0;
    let slow = 0;
    for (let i = 0; i < 3000; i++) {
      const [n, whole, parts] = list[i % 3];
      let b = Buffer.from(whole);
      if (i % 4 === 0) for (let k = 0; k <= rnd(15); k++) b[rnd(b.length)] = rnd(256);
      else if (i % 4 === 1) b = b.subarray(0, rnd(b.length));
      else {
        const x = Object.fromEntries(Object.entries(parts).map(([k, d]) => [k, Buffer.from(d)]));
        const names = Object.keys(x).filter((k) => x[k].length > 8);
        for (let k = 0; k <= rnd(6); k++) { const d = x[names[rnd(names.length)]]; const o = rnd(d.length - 4); if (rnd(2)) d[o] = rnd(256); else d.writeUInt32LE([0, 1, 0x7fffffff, 0xffffffff, rnd(d.length), rnd(70000)][rnd(6)], o); }
        b = O.cfb(x);
      }
      const t = Date.now();
      const f = put(n, b);
      const m = await V.read(f);
      for (const p of (m.pics || []).slice(0, 2)) if (p.part) await V.picture(f, p.part);
      slow = Math.max(slow, Date.now() - t);
      if (m.problem) expect(['damaged', 'locked', 'empty', 'old'].includes(m.problem), `an unknown answer: ${m.problem}`); else shown++;
    }
    expect(slow < 4000, `one took ${slow} ms`);
    return `3000 damaged files, ${shown} of them still showed something, none took more than ${slow} ms`;
  },
  async show({ shots } = {}) {
    const { onWindow } = require('./documents-window.cjs');
    const change = (b, fn) => { const x = open(b); fn(x); return O.cfb(x); };
    await onWindow('officeoldshow', async (o) => {
      const { b } = o;
      const box = 'document.querySelector(\'.pd-box\')';
      await o.show();
      for (const [n, hint, picture] of [['Letter', 'Preview, not the exact page', 1], ['Talk', 'Preview, not the exact slide', 1]]) {
        await o.open(n);
        await o.until(`__allmylifePhotos.state().doc.kind === 'office' && ${box}.querySelector('.dp-page.drawn')`, `${n} is shown`);
        eq(await b.ev(`${box}.querySelector('.dp-hint').textContent`), hint, 'the honest line');
        if (n === 'Talk') { eq((await o.doc()).of, 4, 'slides'); for (const p of ['4', '2']) { await b.click('#pdPage'); await b.type(p); await b.key('Enter'); await o.until(`__allmylifePhotos.state().doc.page === ${p}`, `slide ${p}`); } }
        if (picture) await o.until(`[...${box}.querySelectorAll('.dp-page img')].some((i) => i.naturalWidth > 0)`, `${n}: its picture`);
        if (shots) for (const dark of [false, true]) { await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] }); await b.shot(path.join(shots, `officeoldshow-${n.toLowerCase()}${dark ? '-dark' : ''}.png`)); }
        await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
      }
      for (const [n, say] of [['Before97', /before Word 97/], ['Secret', /password/i], ['Broken', /damaged|can’t be read|couldn’t/i]]) {
        await o.open(n);
        await o.until('document.querySelector(\'[data-pd-msg]\') && document.querySelector(\'[data-pd-msg]\').getClientRects().length', `${n}: no message`);
        const t = await o.text('[data-pd-msg]');
        expect(say.test(t) && /Save a copy|Open in its own program/.test(t), `${n} says: ${t}`); // (in the browser a copy is saved instead)
        if (shots) await b.shot(path.join(shots, `officeoldshow-${n.toLowerCase()}.png`));
      }
      // An .rtf that is named .doc goes on as before: its name, and no wrong message.
      await o.open('Notes');
      await o.until('__allmylifePhotos.state().doc.kind === \'none\'', 'an .rtf named .doc');
      eq((await o.doc()).says, '', 'what it says about an .rtf');
    }, { papers: false, more: (root) => {
      const save = (n, d) => fs.writeFileSync(path.join(root, n), d);
      save('Letter.doc', O.letter());
      save('Notes.doc', Buffer.from('{\\rtf1\\ansi Some notes.\\par}'));
      save('Talk.ppt', O.talk());
      save('Before97.doc', change(O.letter(), (x) => x.WordDocument.writeUInt16LE(0xa5dc, 0)));
      save('Secret.ppt', O.talk({ lock: true }));
      save('Broken.doc', change(O.letter(), (x) => { delete x['1Table']; delete x['0Table']; }));
    } });
  },
};
for (const [k, fn] of Object.entries(CHECKS)) module.exports[k] = inDir(fn);
