/*
 * Automatic backup (electron/autobackup.cjs; Settings, Your backup).
 *   npm test -- --only autokeep   what it deletes, and above all what it never deletes (real files in a temp folder)
 *   npm test -- --only autobackup in the real app: chosen, due, quiet, its drive away or full, stopped, next to a person's own backups
 *   npm test -- --only autokill   the app killed half way: the half file goes at the next one, and nothing else does
 *   npm test -- --only autofirst  a folder chosen while there are no photos yet, which they join later
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createAutoBackup, nameFor, NAME } = require('../electron/autobackup.cjs');
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const eq = (got, want, what) => expect(JSON.stringify(got) === JSON.stringify(want), `${what}: ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`);
const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

async function autoKeep() {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'aml-autokeep-'));
  try {
    let n = 0;
    // A drive of its own for each part, with an Arabic and an emoji name.
    const fresh = () => {
      const dir = path.join(top, `نسخة 📷 é ${++n}`);
      fs.mkdirSync(dir);
      const file = path.join(top, `rec-${n}`, 'autobackup.json');
      const A = createAutoBackup({ file, samePath });
      const M = path.join(top, 'memories');
      let day = 0;
      const place = { dir, id: 'drive1' };
      const make = (over = {}) => {
        const at = new Date(2027, 0, 1 + day++, 9, 12);
        const f = path.join(over.dir || dir, nameFor(at));
        fs.writeFileSync(f, `zip ${day}`);
        fs.utimesSync(f, at, at);
        A.begin(M, { name: path.basename(f), id: over.id || 'drive1' });
        A.made(M, { file: f, id: 'drive1', life: 'life1', lack: [], now: at.getTime(), ...over });
        return path.basename(f);
      };
      return { dir, file, A, M, place, make, there: () => fs.readdirSync(dir).sort() };
    };

    // Seven automatic ones among a person's own: the two oldest automatic ones go, and nothing else.
    {
      const t = fresh();
      const own = ['AllMyLife backup 2020-01-01 09.00.zip', 'AllMyLife automatic backup 2020-01-01 09.00.zip', 'AllMyLife automatic backup 2027-01-01 09.12 (2).zip', 'Holiday.zip', 'AllMyLife photos only 2020-01-01 09.00.zip'];
      for (const f of own) fs.writeFileSync(path.join(t.dir, f), 'mine');
      const a = Array.from({ length: 7 }, () => t.make());
      eq(t.A.prune(t.M, t.place).sort(), a.slice(0, 2), 'what went');
      eq(t.there(), [...own, ...a.slice(2)].sort(), 'what is there');
      eq(t.A.prune(t.M, t.place), [], 'a second time');
      eq(createAutoBackup({ file: t.file, samePath }).of(t.M).files.map((f) => f.name), a.slice(2).reverse(), 'what is written down');
    }
    // One the person changed, one they renamed, one they replaced by a link or folder: theirs now, whatever happens next.
    {
      const t = fresh();
      const a = Array.from({ length: 9 }, () => t.make());
      fs.appendFileSync(path.join(t.dir, a[0]), '!');
      fs.renameSync(path.join(t.dir, a[1]), path.join(t.dir, 'Keep this one.zip'));
      const s = fs.statSync(path.join(t.dir, a[2]));
      fs.utimesSync(path.join(t.dir, a[2]), s.atime, new Date(2025, 5, 5));
      eq(t.A.prune(t.M, t.place), [a[3]], 'only the untouched one');
      expect(t.there().includes(a[0]) && t.there().includes(a[2]) && t.there().includes('Keep this one.zip'), 'a file the person changed went');
      fs.writeFileSync(path.join(t.dir, a[1]), 'something else'); // (the name again, another file)
      for (let i = 0; i < 6; i++) t.make();
      t.A.prune(t.M, t.place);
      expect([a[0], a[1], a[2]].every((f) => t.there().includes(f)), 'a file the person changed went later');
    }
    // Another drive with that letter, with files of the same names, sizes and times.
    {
      const t = fresh();
      const a = Array.from({ length: 7 }, () => t.make());
      eq(t.A.prune(t.M, { dir: t.dir, id: 'drive2' }), [], 'another drive');
      eq(t.A.prune(t.M, { dir: t.dir, id: '' }), [], 'a folder without a mark');
      eq(t.A.prune(t.M, null), [], 'no drive');
      eq(t.A.prune(t.M, t.place, () => false), [], 'pulled out in that very moment');
      let looks = 0;
      eq(t.A.prune(t.M, t.place, () => ++looks < 3).length, 1, 'pulled out after the first');
      eq(t.there().length, 6, 'files left');
      eq(a.length, 7, 'made');
    }
    // The newest five have to be there: the person deleted some of them, so older ones stay.
    {
      const t = fresh();
      const a = Array.from({ length: 8 }, () => t.make());
      for (const f of a.slice(4, 7)) fs.unlinkSync(path.join(t.dir, f));
      eq(t.A.prune(t.M, t.place), [], 'five are left');
      eq(t.there(), [a[0], a[1], a[2], a[3], a[7]], 'the five that are there');
    }
    // Photos went missing: the last file that holds them stays, however many come after it.
    {
      const t = fresh();
      const good = [t.make(), t.make()];
      const less = Array.from({ length: 8 }, () => t.make({ lack: ['a.jpg', 'b.jpg'] }));
      t.A.prune(t.M, t.place);
      eq(t.there(), [good[1], ...less.slice(3)], 'the last whole one stays');
      const again = Array.from({ length: 5 }, () => t.make({ lack: null })); // (nobody knows what is in them)
      t.A.prune(t.M, t.place);
      eq(t.there(), [good[1], less[7], ...again], 'the best of what was known stays');
      const whole = Array.from({ length: 5 }, () => t.make());
      t.A.prune(t.M, t.place);
      eq(t.there(), whole, 'once whole ones are there again the others go');
    }
    // One lacks A, the later ones lack B: as many, but only the first has B.
    {
      const t = fresh();
      const first = t.make({ lack: ['a.jpg'] });
      const rest = Array.from({ length: 7 }, () => t.make({ lack: ['b.jpg'] }));
      t.A.prune(t.M, t.place);
      eq(t.there(), [first, ...rest.slice(2)], 'the only one with that photo');
      for (let i = 0; i < 5; i++) t.make({ lack: [] });
      t.A.prune(t.M, t.place);
      eq(t.there().length, 5, 'once whole ones are there');
    }
    // Most of the memories went (deleted by mistake, say): the last file from before stays, however many come after it.
    {
      const t = fresh();
      const full = [t.make({ memories: 400 }), t.make({ memories: 410 })];
      const few = Array.from({ length: 7 }, () => t.make({ memories: 3 }));
      t.A.prune(t.M, t.place);
      eq(t.there(), [full[1], ...few.slice(2)], 'the last one from before');
    }
    // Nobody knows whose life they hold: nothing goes.
    {
      const t = fresh();
      for (let i = 0; i < 8; i++) t.make({ life: '' });
      eq(t.A.prune(t.M, t.place), [], 'of an unknown life');
    }
    // Another file under that name, as large and as old, but made at another time: a copy that was put there.
    {
      const t = fresh();
      for (let i = 0; i < 7; i++) t.make();
      const rec = JSON.parse(fs.readFileSync(t.file, 'utf8'));
      const last = rec.folders[0].files.at(-1);
      last.born -= 86400000;
      fs.writeFileSync(t.file, JSON.stringify(rec));
      expect(!createAutoBackup({ file: t.file, samePath }).prune(t.M, t.place).includes(last.name), 'a copy that was put there went');
    }
    // A half file under the name of one that was cut off, but put there much later: not ours.
    {
      const t = fresh();
      const name = nameFor(new Date(2027, 5, 5, 8, 0));
      t.A.begin(t.M, { name, id: 'drive1', now: Date.now() - 3600000 });
      fs.writeFileSync(path.join(t.dir, name), 'PK half');
      t.A.sweep(t.M, t.place);
      eq(t.there(), [name], 'a file that came later was swept');
    }
    // It can't be written down: nothing is switched on that isn't there after closing.
    {
      const t = fresh();
      fs.writeFileSync(path.dirname(t.file), 'a file where the folder should be');
      eq([t.A.put(t.M, { every: 'day' }), t.A.of(t.M).every], [false, 'off'], 'a choice that couldn’t be saved');
    }
    // One file five times in the record, and one without a number of memories: nothing goes because of them.
    {
      const t = fresh();
      const a = Array.from({ length: 3 }, () => t.make({ memories: 5 }));
      const rec = JSON.parse(fs.readFileSync(t.file, 'utf8'));
      const [x, , z] = rec.folders[0].files;
      rec.folders[0].files = [x, x, x, x, x, x, ...rec.folders[0].files.slice(1, 2), { ...z, memories: 'many' }];
      fs.writeFileSync(t.file, JSON.stringify(rec));
      eq([createAutoBackup({ file: t.file, samePath }).prune(t.M, t.place), t.there()], [[], a], 'one file many times');
    }
    // Names of another kind in the record.
    {
      const t = fresh();
      const f = t.make();
      const rec = JSON.parse(fs.readFileSync(t.file, 'utf8'));
      rec.folders[0].files.push({ ...rec.folders[0].files[0], name: [f] });
      rec.folders[0].making = { name: [f], id: 'drive1', at: Date.now() };
      fs.writeFileSync(t.file, JSON.stringify(rec));
      const A = createAutoBackup({ file: t.file, samePath });
      A.sweep(t.M, t.place);
      A.prune(t.M, t.place);
      eq([t.there(), A.of(t.M).files.length], [[f], 1], 'a list instead of a name');
    }
    // The computer's clock was years ahead for a while: the newest is what was made last, not what has the latest date.
    {
      const t = fresh();
      const ahead = Array.from({ length: 5 }, () => t.make({ now: new Date(2040, 1, 1).getTime() + ++n }));
      const now = [t.make(), t.make()];
      eq(t.A.prune(t.M, t.place).sort(), ahead.slice(0, 2), 'after a wrong clock');
      expect(now.every((f) => t.there().includes(f)), 'the newest went');
    }
    // Start over, then a week of a nearly empty timeline: the old life's files stay.
    {
      const t = fresh();
      const old = Array.from({ length: 5 }, () => t.make());
      const now = Array.from({ length: 7 }, () => t.make({ life: 'life2' }));
      eq(t.A.prune(t.M, t.place), now.slice(0, 2).reverse(), 'only the new life’s');
      eq(t.there(), [...old, ...now.slice(2)].sort(), 'the old life’s five');
    }
    // Cut off half way: only the unfinished download goes. And one that ended but wasn't written down is left alone.
    {
      const t = fresh();
      const name = nameFor(new Date(2027, 5, 5, 8, 0));
      t.A.begin(t.M, { name, id: 'drive1' });
      const other = nameFor(new Date(2027, 5, 6));
      for (const f of [name, other, 'Half a film.zip']) fs.writeFileSync(path.join(t.dir, f), 'PK half');
      t.A.sweep(t.M, { dir: t.dir, id: 'drive2' });
      eq(t.there().length, 3, 'on another drive');
      t.A.sweep(t.M, t.place);
      eq(t.there(), [other, 'Half a film.zip'].sort(), 'after the sweep');
      fs.writeFileSync(path.join(t.dir, name), 'PK half'); // (no longer the one that was begun)
      t.A.sweep(t.M, t.place);
      expect(t.there().includes(name), 'swept twice');
      const end = Buffer.alloc(40);
      end.writeUInt32LE(0x06054b50, 18);
      fs.writeFileSync(path.join(t.dir, name), end);
      t.A.begin(t.M, { name, id: 'drive1' });
      t.A.sweep(t.M, t.place);
      expect(t.there().includes(name), 'one that was finished went');
      eq(t.A.of(t.M).files, [], 'nothing was made');
    }
    // A damaged or made-up record: never a path out of the folder, never a crash.
    {
      const t = fresh();
      const out = path.join(top, 'AllMyLife automatic backup 2027-01-01 09.12.zip');
      fs.writeFileSync(out, 'x');
      const s = fs.statSync(out);
      fs.mkdirSync(path.dirname(t.file), { recursive: true });
      const f = (name) => ({ name, id: 'drive1', at: 1, size: s.size, mtime: s.mtimeMs, life: '', lacks: 0 });
      for (const bad of ['', '{', 'null', '[]', '{"folders":3}', JSON.stringify({ folders: [null, 4, { dir: t.M, every: 'hour', to: { dir: 5 }, making: { name: '../x', id: 'drive1' }, files: [null, 1, {}, f('../AllMyLife automatic backup 2027-01-01 09.12.zip'), f('..\\AllMyLife automatic backup 2027-01-01 09.12.zip'), f('Holiday.zip')] }] })]) {
        fs.writeFileSync(t.file, bad);
        const A = createAutoBackup({ file: t.file, samePath });
        eq({ ...A.of(t.M), dir: 0 }, { dir: 0, every: 'off', to: null, making: null, files: [] }, `record ${bad.slice(0, 20)}`);
        A.prune(t.M, t.place);
        A.sweep(t.M, t.place);
      }
      expect(fs.existsSync(out), 'a file outside the folder went');
    }
    // The memories folder moved: its files and choice go along; another memories folder has its own.
    {
      const t = fresh();
      const N = path.join(top, 'new home');
      t.A.put(t.M, { every: 'week' });
      t.A.put(N, { every: 'day' });
      const a = Array.from({ length: 6 }, () => t.make());
      eq(t.A.prune(N, t.place), [], 'another memories folder');
      t.A.moved(t.M, N);
      eq([t.A.of(N).every, t.A.of(t.M).every], ['week', 'off'], 'after the move');
      eq(t.A.prune(N, t.place), [a[0]], 'pruned from its new home');
    }
    expect(NAME.test(nameFor()) && NAME.test('AllMyLife automatic backup 2027-01-01 09.12 (3).zip') && !NAME.test('AllMyLife backup 2027-01-01 09.12.zip'), 'the names');
  } finally {
    fs.rmSync(top, { recursive: true, force: true });
  }
}

const root = path.join(__dirname, '..');
const AUTO = /^AllMyLife automatic backup .*\.zip$/;
const OWN = /^AllMyLife backup .*\.zip$/;
// The real app on a made-up life: { b, t, … }.
async function app({ data, drive, box, shots, name, full = '', more = {} }) {
  const { desktop } = require('./import-drawer.cjs');
  const { tools } = require('./safekeeping.cjs');
  const elsewhere = path.join(box, 'Not here');
  fs.mkdirSync(elsewhere, { recursive: true });
  const room = path.join(box, 'room.txt');
  const b = await desktop(root, { ALLMYLIFE_DATA_DIR: data, ALLMYLIFE_TEST_IMPORT_TO: drive, ALLMYLIFE_TEST_HOOKS: '1', ...(full ? { ALLMYLIFE_TEST_FULL: full } : {}), ALLMYLIFE_TEST_BACKUP_TO: elsewhere, ALLMYLIFE_TEST_BACKUP_FREE: room, ...more });
  const t = tools(b, shots, name);
  const card = () => t.text('[data-backup-row]');
  const w = {
    b, t, card, room, elsewhere,
    zips: (re = AUTO, d = drive) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => re.test(f)).sort() : []),
    says: (re, what, ms = 40000) => b.waitFor(`${re}.test((document.querySelector('[data-backup-row]') || { textContent: '' }).textContent.replace(/\\s+/g, ' '))`, ms).catch(async () => { throw new Error(`${what}. The card says “${await card()}”, the window “${(await t.modal()).slice(0, 300)}”, the message “${await t.toast()}”, it stands at ${JSON.stringify(await b.ev('__allmylifeAuto.state()'))}`); }),
    said: (re, what, ms = 40000) => b.waitFor(`${re}.test(document.querySelector('#toast:not([hidden])')?.textContent || '')`, ms).catch(async () => { throw new Error(`${what}. The message is “${await t.toast()}”; the card says “${await card()}”`); }),
    open: async () => (await b.ev(`(document.querySelector('#menu [data-act="settings"]').click(), document.querySelector('[data-set-tab="safe"]').click(), 1)`), w.says(/Back up automatically/, 'the card')),
    hush: () => b.ev(`(document.querySelector('#toast').hidden = true, 1)`),
    quiet: () => t.is(`document.querySelector('#toast').hidden`),
    // Days go by; then the minute's look.
    pass: (days) => b.ev(`(__allmylifeAuto.shift(${days}), 1)`),
    tick: () => b.ev('__allmylifeAuto.tick().then(() => 1)'),
    done: (what) => b.waitFor('!__allmylifeAuto.state().going && !LLKeep.busy()', 60000).catch(async () => { throw new Error(`${what}: it doesn’t end: ${JSON.stringify(await b.ev('__allmylifeAuto.state()'))}; ${await card()}`); }),
    every: () => b.ev(`(document.querySelector('[data-autobackup] [aria-pressed="true"]') || {}).textContent`),
  };
  w.run = async (what) => {
    await w.tick();
    await w.done(what);
  };
  return w;
}
function seedLife(file, n = 10) {
  const seed = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (let i = 0; i < n; i++) seed.events.push({ id: `rem${i}`, layerId: seed.layers[0].id, title: `ذكرى ${i} 🎈`, start: `20${10 + i}-05-05`, end: null, precision: 'day', tags: [], photos: [], videos: [] });
  seed.settings = { ...seed.settings, seenVersion: require('../package.json').version, tourDone: true };
  fs.writeFileSync(file, JSON.stringify(seed));
}

async function autoBackup({ shots } = {}) {
  const K = require('./library-keep.cjs');
  const { sleep } = require('./browser.cjs');
  const o = await K.ready('autobackup', { files: 12 });
  const drive = path.join(o.box, 'نسخة 🛟 Backup é');
  fs.mkdirSync(drive);
  const data = path.join(o.box, 'computer', 'data');
  let w = null;
  try {
    await o.s.stop();
    fs.mkdirSync(path.dirname(data));
    fs.renameSync(o.dir, data);
    seedLife(path.join(data, 'allmylife.json'));
    const start = () => app({ data, drive, box: o.box, shots, name: 'autobackup', full: o.full });
    w = await start();
    let { b, t } = w;

    // ─── off until somebody chooses; nothing is made by itself ───
    await w.pass(400);
    await w.tick();
    await w.pass(0);
    await w.open();
    eq(await w.every(), 'Off', 'before anything is chosen');
    expect(/Choose how often, then pick a folder on another drive\. AllMyLife does the rest\./.test(await w.card()), `the card while it is off: “${await w.card()}”`);
    await t.shot('off');
    // Called off at the question: still off, the keyboard back on what was pressed.
    await t.press('[data-k="auto-week"]');
    await t.asks(/^Back up here automatically\?.*Every week, while it’s open, AllMyLife saves your timeline here and copies the photos and videos.*never deleted/, 'the folder');
    await t.shot('ask');
    await t.press('#modalCard [data-close]');
    await w.says(/Back up automatically/, 'the card again');
    await t.until(`document.activeElement.matches('[data-k="auto-week"]')`, 'the keyboard isn’t on what was pressed');
    eq([await w.every(), fs.readdirSync(drive)], ['Off', []], 'called off');

    // ─── chosen: a whole backup at once, without a word ───
    await w.hush();
    await t.press('[data-k="auto-week"]');
    await t.asks(/^Back up here automatically\?/, 'the folder');
    await t.press('#modalCard [data-yes]');
    await w.says(/✓ ?Timeline ?today at .*✓ ?Photos, videos and documents ?today at .*Next backup: from \S+day \d+ \S+, while AllMyLife is open\./, 'the first one');
    await w.done('the first one');
    eq([await w.every(), w.zips().length, w.zips(OWN).length, w.zips(/./, w.elsewhere).length, await w.quiet()], ['Every week', 1, 0, 0, true], 'after the first one');
    const [here, there] = [K.bytesOf(o.pv), K.bytesOf(drive)];
    eq(Object.keys(here).filter((f) => !f.startsWith('.allmylife/') && there[f] !== here[f]), [], 'photos that aren’t in it');
    await t.shot('on');
    // Not due: nothing. Pressed again: nothing.
    await w.run('nothing is due');
    await w.pass(6);
    await w.run('six days later');
    await t.press('[data-k="auto-week"]');
    await w.done('pressed again');
    eq(w.zips().length, 1, 'files while nothing is due');

    // ─── a week later, twice at once ───
    await w.pass(7);
    await b.ev('Promise.all([__allmylifeAuto.tick(), __allmylifeAuto.tick()]).then(() => 1)');
    await w.done('a week later');
    eq([w.zips().length, await w.quiet()], [2, true], 'files a week later');

    // ─── a person's own among them: never touched; the five newest automatic ones stay ───
    await w.pass(0);
    await w.says(/Next backup/, 'before their own');
    await t.press('[data-backup]');
    await w.said(/^Everything is backed up in /, 'their own backup');
    const own = w.zips(OWN);
    eq(own.length, 1, 'their own file');
    fs.writeFileSync(path.join(drive, 'AllMyLife automatic backup 2020-01-01 09.00.zip'), 'theirs, with such a name');
    const when = () => w.zips().filter((f) => !/2020/.test(f)).map((f) => fs.statSync(path.join(drive, f)).mtimeMs); // (a name that came free is used again within the same minute)
    const first = when();
    const bytes = fs.readFileSync(path.join(drive, own[0]));
    await w.hush();
    for (let i = 0; i < 6; i++) {
      await w.pass(7);
      await w.run(`run ${i}`);
    }
    const left = w.zips().filter((f) => !/2020/.test(f));
    eq([left.length, w.zips(OWN), w.zips().length, await w.quiet()], [5, own, 6, true], 'after six more');
    expect(!when().some((x) => first.includes(x)), 'an old automatic one is still there');
    expect(fs.readFileSync(path.join(drive, own[0])).equals(bytes), 'their own file changed');
    eq(fs.readdirSync(drive).filter((f) => /crdownload/.test(f)), [], 'half files');

    // ─── its drive is away: waited for, said on the card, and under the header once it is really old ───
    await w.pass(0);
    const away = `${drive} away`;
    fs.renameSync(drive, away);
    await w.pass(10);
    await w.tick();
    await w.says(/Waiting for your backup drive\. Connect it, and the backup starts by itself\./, 'its drive is away');
    expect(!/back up again/.test(await w.card()), `it is said twice: ${await w.card()}`);
    await t.shot('away');
    eq([fs.existsSync(drive), await w.quiet(), await b.ev('__allmylifeAuto.state().late')], [false, true, ''], 'made, or said, too soon');
    await w.pass(50);
    await w.tick();
    await b.ev(`(document.querySelector('#modal form [type="submit"]').click(), document.activeElement.blur(), __allmylifeAuto.look().then(() => (__allmylifeAuto.shift(50), 1)))`);
    await t.until(`!document.querySelector('#backupRemind').hidden`, 'nothing says how old it is', 10000);
    eq(await t.text('#backupRemind'), 'Your last backup is 7 weeks old. Connect your backup drive, and it starts by itself.See backup…×', 'the line under the header');
    await t.shot('line');
    await t.press('#backupRemind [data-remind="see"]');
    await w.says(/Waiting for your backup drive/, 'the line’s button');
    const before = fs.readdirSync(away).filter((f) => AUTO.test(f));
    fs.renameSync(away, drive);
    await w.run('the drive is back');
    eq([w.zips().length, w.zips().filter((f) => !before.includes(f)).length, await w.quiet()], [6, 1, true], 'after the drive came back');
    await w.pass(0);
    expect(await t.is(`document.querySelector('#backupRemind').hidden`), 'the line is still there');

    // ─── another drive under its letter: nothing is made there, nothing is deleted there ───
    const mark = path.join(drive, '.allmylife', 'mirror.json');
    const ours = fs.readFileSync(mark, 'utf8');
    fs.writeFileSync(mark, JSON.stringify({ ...JSON.parse(ours), id: 'someoneelses' }));
    const all = fs.readdirSync(drive);
    await sleep(4200); // (the server looks every few seconds)
    await w.pass(8);
    await w.tick();
    await w.says(/Waiting for your backup drive/, 'another drive');
    eq(fs.readdirSync(drive), all, 'files on another drive');
    fs.writeFileSync(mark, ours);

    // ─── not enough room: said once, tried again later ───
    fs.writeFileSync(w.room, '1000');
    await w.pass(9);
    await sleep(4200);
    await b.ev(`(document.querySelector('#modal form [type="submit"]').click(), 1)`);
    await w.tick();
    await w.done('no room');
    await w.said(/^The automatic backup wasn’t made\. ?See why/, 'no room');
    await t.press('#toast button');
    await w.says(/! ?Timeline ?Not backed up.*There isn’t enough room for it in .*Make some room there, or pick another folder\..*AllMyLife tries again by itself in a while\./, 'no room');
    await t.shot('full');
    await w.hush();
    await w.run('straight away again');
    eq(await w.quiet(), true, 'it is said again');
    fs.rmSync(w.room);
    await b.ev('(__allmylifeAuto.again(), 1)');
    await w.run('with room again');
    await w.says(/✓ ?Timeline ?today at/, 'with room again');

    // ─── stopped by hand: not again today ───
    for (const f of fs.readdirSync(drive).filter((x) => /\.bmp$/.test(x))) fs.rmSync(path.join(drive, f));
    for (const [dir] of Object.keys(K.bytesOf(drive)).filter((x) => /\.bmp$/.test(x)).map((x) => [x])) fs.rmSync(path.join(drive, ...dir.split('/')), { force: true });
    fs.writeFileSync(o.full, 'slow:400');
    await w.pass(10);
    await w.tick();
    await b.waitFor(`document.querySelector('[data-keep="mirror"] [data-k="stop"]')`, 20000);
    await t.shot('going');
    expect(await t.is(`document.querySelector('[data-backup]').disabled && document.querySelector('[data-k="auto-off"]').disabled`), 'another one can be begun meanwhile');
    await t.press('[data-keep="mirror"] [data-k="stop"]');
    fs.rmSync(o.full);
    await w.done('stopped');
    const n = w.zips().length;
    await w.run('after Stop');
    eq([w.zips().length, await w.quiet()], [n, true], 'it began again after Stop');
    await w.says(/Next backup: from/, 'after Stop');
    await w.pass(11);
    await w.run('the next day');
    expect(!(await b.ev('__allmylifeAuto.state().notBefore')), 'the next day it doesn’t go on');

    // ─── a photo that couldn't be copied: said once, and tried again by itself without a new timeline file ───
    const lost = Object.keys(K.bytesOf(o.pv)).find((f) => /\.bmp$/.test(f));
    const [from, to] = [o.pv, drive].map((d) => path.join(d, ...lost.split('/')));
    fs.rmSync(to, { force: true });
    fs.renameSync(from, `${from}.away`);
    await w.hush();
    await w.pass(20);
    await w.run('a photo that can’t be read');
    const files = w.zips().length;
    expect(await b.ev('__allmylifeAuto.state().tries') === 1, `it counts as done: ${await w.card()}`);
    fs.renameSync(`${from}.away`, from);
    await w.hush();
    await w.run('straight away');
    expect(!fs.existsSync(to), 'tried again at once');
    await b.ev('(__allmylifeAuto.again(), 1)');
    await w.run('an hour later');
    eq([fs.existsSync(to), w.zips().length, await b.ev('__allmylifeAuto.state().tries')], [true, files, 0], 'an hour later');
    // A clock that was weeks ahead when it failed: not waited for.
    await b.ev('(__allmylifeAuto.again(Date.now() + 40 * 864e5), 1)');
    await w.pass(40);
    await b.ev('(__allmylifeAuto.again(Date.now() + 90 * 864e5), 1)');
    const n2 = w.zips().length;
    await w.run('after a wrong clock');
    expect(await b.ev('__allmylifeAuto.state().notBefore') === 0, 'it waits for a wrong clock');
    expect(w.zips().length >= n2, 'files after a wrong clock');

    // ─── closed and opened: it is remembered ───
    await w.pass(0);
    eq(b.errors, [], 'errors in the window');
    await b.quit();
    w = await start();
    ({ b, t } = w);
    await w.open();
    eq(await w.every(), 'Every week', 'after a new start');
    // "Stop backing up here" turns it off, and says so.
    await b.ev(`(document.querySelector('[data-backup-more]').open = true, document.querySelector('[data-k="mirrorForget"]').click(), 1)`);
    await w.said(/^AllMyLife no longer uses that backup, and doesn’t back up by itself any more\. Its files stay where they are\.$/, 'the backup is let go');
    eq(await w.every(), 'Off', 'after the backup was let go');
    eq(b.errors, [], 'errors after a new start');
    await b.quit();
    w = null;
  } catch (err) {
    if (w && shots) await w.b.shot(path.join(shots, 'autobackup-failed.png')).catch(() => {});
    throw err;
  } finally {
    if (w) (w.b.kill(), await w.b.gone);
    await o.finish();
  }
}

// A folder chosen while there are no photos yet; and the first photos later, in the same folder.
async function autoFirst({ shots } = {}) {
  const K = require('./library-keep.cjs');
  const o = await K.ready('autofirst', { files: 3 });
  const drive = path.join(o.box, 'USB');
  fs.mkdirSync(drive);
  fs.writeFileSync(path.join(drive, 'My film.mkv'), 'theirs');
  const there = path.join(drive, 'AllMyLife backup'); // (among someone's own files it gets a folder of its own)
  let w = null;
  try {
    // 1. No photos at all, and nothing on the timeline.
    const data = path.join(o.box, 'new', 'data');
    fs.mkdirSync(path.join(data, 'photos'), { recursive: true });
    const some = JSON.parse(fs.readFileSync(path.join(o.dir, 'allmylife.json'), 'utf8'));
    fs.writeFileSync(path.join(data, 'allmylife.json'), JSON.stringify({ version: 2, updatedAt: 'x', settings: { ...some.settings, seenVersion: require('../package.json').version, tourDone: true }, layers: some.layers, events: [] }));
    w = await app({ data, drive, box: o.box, shots, name: 'autofirst' });
    let { b, t } = w;
    await w.open();
    await t.press('[data-k="auto-day"]');
    await t.asks(/^Back up here automatically\?.*Every day, while it’s open, AllMyLife saves your timeline here\./, 'the folder');
    expect((await t.modal()).includes(there), `where it goes: ${await t.modal()}`);
    await t.press('#modalCard [data-yes]');
    await w.done('the first one');
    eq([await w.every(), w.zips(/./, there).filter((f) => AUTO.test(f)).length], ['Every day', 1], 'chosen without photos');
    // An empty timeline makes no more of them.
    await w.pass(3);
    await w.run('an empty timeline');
    eq(w.zips(AUTO, there).length, 1, 'files of an empty timeline');
    expect(/The first backup is made once there is something to back up/.test(await w.card()), `the card of an empty timeline: ${await w.card()}`);
    // A chapter and not one memory: that is something to lose.
    await b.ev(`(__allmylifeUndo.change((d) => { d.chapters.push({ id: 'ch1', name: 'فصل 🎬', start: '2010', end: '2012', color: '#7b62e0' }); }, 'Add'), __allmylifeUndo.save(), 1)`);
    await t.until(`document.querySelector('#savePill').classList.contains('saved')`, 'it isn’t saved');
    await w.run('a chapter');
    eq(w.zips(AUTO, there).length, 2, 'after a chapter, without a memory');
    await w.pass(6);
    await b.ev(`(__allmylifeUndo.change((d) => { d.events.push({ id: 'one1', layerId: d.layers[0].id, title: 'One', start: '2020-05-05', end: null, precision: 'day', tags: [], photos: [], videos: [] }); }, 'Add'), __allmylifeUndo.save(), 1)`);
    await t.until(`document.querySelector('#savePill').classList.contains('saved')`, 'it isn’t saved');
    await w.run('the first memory');
    eq(w.zips(AUTO, there).length, 3, 'after the first memory');
    eq(b.errors, [], 'errors without photos');
    await b.quit();

    // 2. A life with photos whose folder was chosen before they came: they join it.
    await o.s.stop();
    const home = path.join(o.box, 'computer', 'data');
    fs.mkdirSync(path.join(path.dirname(home), 'userdata'), { recursive: true });
    fs.renameSync(o.dir, home);
    seedLife(path.join(home, 'allmylife.json'), 3);
    const place = path.join(o.box, 'Backup');
    fs.mkdirSync(path.join(place, '.allmylife'), { recursive: true });
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(home, 'library.db'));
    const libraryId = db.prepare("SELECT value FROM meta WHERE key = 'libraryId'").get().value;
    db.close();
    fs.writeFileSync(path.join(place, '.allmylife', 'mirror.json'), JSON.stringify({ app: 'AllMyLife', id: 'place1', libraryId }));
    fs.writeFileSync(path.join(o.box, 'computer', 'userdata', 'autobackup.json'), JSON.stringify({ folders: [{ dir: home, every: 'day', to: { dir: place, id: 'place1', vol: '' }, files: [] }] }));
    w = await app({ data: home, drive: place, box: o.box, shots, name: 'autofirst' });
    ({ b, t } = w);
    await w.open();
    eq(await w.every(), 'Every day', 'remembered');
    await w.run('photos join it');
    await w.says(/✓ ?Timeline ?today at .*✓ ?Photos, videos and documents ?today at/, 'both halves');
    const [here, copy] = [K.bytesOf(o.pv), K.bytesOf(place)];
    eq(Object.keys(here).filter((f) => !f.startsWith('.allmylife/') && copy[f] !== here[f]), [], 'photos that aren’t in it');
    eq([w.zips().length, await w.quiet()], [1, true], 'its file');
    eq(b.errors, [], 'errors with photos');
    await b.quit();
    w = null;
    eq(fs.readFileSync(path.join(drive, 'My film.mkv'), 'utf8'), 'theirs', 'their own file');
  } catch (err) {
    if (w && shots) await w.b.shot(path.join(shots, 'autofirst-failed.png')).catch(() => {});
    throw err;
  } finally {
    if (w) (w.b.kill(), await w.b.gone);
    await o.finish();
  }
}

// Killed (as in a power cut) while the timeline's file is being written: what is left of it goes the next time.
async function autoKill() {
  const K = require('./library-keep.cjs');
  const o = await K.ready('autokill', { files: 1 });
  const drive = path.join(o.box, 'Drive');
  fs.mkdirSync(drive);
  // (The sizes are real, the writing nearly isn't: zeros in folders that Windows packs.)
  for (const d of [drive, path.join(o.dir, 'photos')]) {
    fs.mkdirSync(d, { recursive: true });
    require('child_process').execFileSync('compact.exe', ['/c', d], { stdio: 'pipe', windowsHide: true });
  }
  let w = null;
  try {
    await o.s.stop();
    const data = path.join(o.box, 'computer', 'data');
    fs.mkdirSync(path.dirname(data));
    fs.renameSync(o.dir, data);
    const film = path.join(data, 'photos', 'killedfilm01.mp4');
    const fd = fs.openSync(film, 'w');
    for (let i = 0; i < 300; i++) fs.writeSync(fd, Buffer.alloc(1048576));
    fs.closeSync(fd);
    const file = path.join(data, 'allmylife.json');
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    d.events.push({ id: 'film1', layerId: d.layers[0].id, title: 'Film', start: '2020-01-01', end: null, precision: 'day', tags: [], photos: [], videos: [{ id: 'v1', file: 'killedfilm01.mp4' }] });
    fs.writeFileSync(file, JSON.stringify(d));
    seedLife(file, 2);
    w = await app({ data, drive, box: o.box, name: 'autokill' });
    await w.open();
    await w.t.press('[data-k="auto-day"]');
    await w.t.asks(/^Back up here automatically\?/, 'the folder');
    await w.t.press('#modalCard [data-yes]');
    const half = () => fs.readdirSync(drive).filter((f) => AUTO.test(f) && fs.statSync(path.join(drive, f)).size > 0);
    for (const end = Date.now() + 40000; !half().length && Date.now() < end; ) await new Promise((r) => setTimeout(r, 2));
    w.b.kill();
    await w.b.gone;
    w = null;
    const left = half();
    eq(left.length, 1, 'what is left after the kill');
    const theirs = 'AllMyLife automatic backup 2026-01-01 10.00.zip';
    fs.writeFileSync(path.join(drive, theirs), 'half of something of theirs');
    const cut = fs.statSync(path.join(drive, left[0])).size;
    expect(cut < 300 * 1048576, `it wasn’t cut off: ${cut} bytes`);
    // The next one, by itself: the half file is gone, a whole one is there.
    w = await app({ data, drive, box: o.box, name: 'autokill' });
    await w.open();
    await w.run('after the kill');
    await w.says(/✓ ?Timeline ?today at/, 'after the kill');
    const now = w.zips().filter((f) => f !== theirs);
    eq([now.length, fs.statSync(path.join(drive, now[0])).size > 300 * 1048576, fs.existsSync(path.join(drive, theirs))], [1, true, true], 'after the next one');
    // Stopped by hand while the file is written: nothing of it is left, and it isn't tried again today.
    await w.pass(3);
    await w.b.ev(`(__allmylifeAuto.tick(), 1)`);
    await w.b.waitFor('(__allmylifeAuto.state().going || {}).t', 20000);
    for (const end = Date.now() + 20000; w.zips().length < 3 && Date.now() < end; ) await new Promise((r) => setTimeout(r, 2));
    await w.b.ev(`allmylifeDesktop.backup.stop(__allmylifeAuto.state().going.t)`);
    await w.done('stopped');
    await new Promise((r) => setTimeout(r, 500));
    eq(w.zips().filter((f) => f !== theirs), now, 'after Stop');
    await w.run('again after Stop');
    eq([w.zips().filter((f) => f !== theirs), await w.quiet()], [now, true], 'again after Stop');
    eq(w.b.errors, [], 'errors');
    await w.b.quit();
    w = null;
  } finally {
    if (w) (w.b.kill(), await w.b.gone);
    await o.finish();
  }
}
module.exports = { autoKeep, autoBackup, autoFirst, autoKill };
