'use strict';
// The memories folder: moving it, replacing another one, and coming from LifeLine, when all goes well and when it fails
// halfway (electron/storage.cjs, in plain Node); who may ask the desktop app's server; the Undo history against another
// AllMyLife; and how --backup-to says what isn't in the file. Made-up files in temp folders, no window.
// Run alone with: npm test -- --only foldermove (folderkill, foldermeddled, folderbusy, folderlost, folderdialog, lifelinestart, folderlinks, folderother, foldermany, lifelinesafe, appsecret, latehistory, backupcodes)

const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const st = require('../electron/storage.cjs');

const ROOT = path.join(__dirname, '..');
const fsp = fs.promises;
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
async function inTemp(name, fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `allmylife-test-${name}-`));
  const real = { copyFile: fsp.copyFile, rename: fsp.rename };
  const children = [];
  try {
    await fn(root, children);
  } finally {
    Object.assign(fsp, real);
    for (const c of children) c.kill();
    if (children.length) await new Promise((r) => setTimeout(r, 200));
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
// { 'photos/a.jpg': 'text' } as files, and back: every file and folder with its contents.
function make(dir, files) {
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
}
const all = (dir) => Object.fromEntries((fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }) : []).map(String).sort().map((f) => [f.split('\\').join('/'), fs.statSync(path.join(dir, f)).isDirectory() ? 'folder' : fs.readFileSync(path.join(dir, f), 'utf8')]));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const tl = (stamp, events = []) => JSON.stringify({ updatedAt: stamp, layers: [], events });
const noLock = (files) => Object.fromEntries(Object.entries(files).filter(([f]) => f !== 'library.lock'));
const slash = (p) => String(p).split('\\').join('/');
const fail = (code) => {
  throw Object.assign(new Error(`${code}: made up`), { code });
};
const failed = (p) => p.then(() => null, (err) => err);
// A library with these items, as the bytes of its file.
function library(ids) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-onelib-')), 'l.db');
  const db = new (require('node:sqlite').DatabaseSync)(file);
  db.exec('CREATE TABLE items(id TEXT)');
  for (const id of ids) db.prepare('INSERT INTO items VALUES(?)').run(id);
  db.close();
  const bytes = fs.readFileSync(file);
  fs.rmSync(path.dirname(file), { recursive: true });
  return bytes;
}
const MINE = { 'allmylife.json': tl('mine'), 'library.db': 'my library', 'undo-history.json': 'my undo', 'photos/one.jpg': 'my one', 'photos/both.jpg': 'the same', 'photos/clash.jpg': 'my clash', 'backups/allmylife-2026-12-01.json': 'my day' };
const THEIRS = { 'allmylife.json': tl('theirs'), 'library.db': 'their library', 'library.db-journal': 'their journal', 'undo-history.json': 'their undo', 'list-import.json': 'their list', 'photos/both.jpg': 'the same', 'photos/clash.jpg': 'their clash', 'photos/theirs.jpg': 'their own', 'backups/allmylife-2026-12-01.json': 'their day' };

// Replace and Move: everything arrives, nothing of the other timeline is lost, and a failure at any step leaves it as it was.
async function moving() {
  await inTemp('foldermove', async (root) => {
    const from = path.join(root, 'mine');
    make(from, MINE);
    const mine = all(from);
    const theirs = (name) => {
      const dir = path.join(root, name);
      make(dir, THEIRS);
      return dir;
    };
    const replace = (to, opts = {}) => st.switchTo({ from, to, mode: 'replace', ...opts });

    let to = theirs('good');
    let config = '';
    await replace(to, { commit: () => (config = to) });
    const now = all(to);
    const kept = (re) => Object.entries(now).filter(([f]) => re.test(f)).map(([, text]) => text).join();
    for (const f of Object.keys(MINE)) if (!f.startsWith('backups/')) expect(now[f] === MINE[f], `after Replace, ${f} is "${now[f]}"`);
    expect(config === to && now['photos/theirs.jpg'] === 'their own' && now['backups/allmylife-2026-12-01.json'] === 'their day' && !now['list-import.json'] && !now['library.db-journal'], `after Replace: ${Object.keys(now)}`);
    expect(kept(/^backups\/replaced-[^/]+\.json$/) === THEIRS['allmylife.json'] && kept(/^backups\/library-replaced-.+\.db$/) === 'their library' && kept(/^backups\/library-replaced-.+\.db-journal$/) === 'their journal', 'Replace lost their timeline or library');
    expect(kept(/^backups\/files-replaced-.+\/photos\/clash\.jpg$/) === 'their clash' && kept(/^backups\/files-replaced-.+\/undo-history\.json$/) === 'their undo' && kept(/^backups\/files-replaced-.+\/list-import\.json$/) === 'their list', `Replace lost a photo of the same name, the Undo history or a list: ${Object.keys(now)}`);
    expect(!Object.keys(now).some((f) => /incoming/.test(f) || /files-replaced.*both/.test(f)), `Replace left copies behind: ${Object.keys(now)}`);
    // My library is absent: theirs doesn't stay beside my timeline.
    const bare = path.join(root, 'bare');
    make(bare, { 'allmylife.json': tl('bare') });
    to = theirs('nolibrary');
    await st.switchTo({ from: bare, to, mode: 'replace' });
    expect(!fs.existsSync(path.join(to, 'library.db')) && !fs.existsSync(path.join(to, 'undo-history.json')), 'their library stayed beside my timeline');

    // Every copy, and every file taking its place, fails once: the disk full, or Windows refusing.
    const real = { copyFile: fsp.copyFile, rename: fsp.rename };
    let ran = 0;
    for (const what of ['copyFile', 'rename']) {
      for (let k = 1; ; k++) {
        const dir = theirs(`${what}-${k}`);
        const before = all(dir);
        let n = 0;
        let hit = false;
        fsp[what] = async (a, b, ...more) => {
          if (++n === k) {
            hit = true;
            if (what === 'copyFile') fs.writeFileSync(b, 'half');
            fail('ENOSPC');
          }
          return real[what](a, b, ...more);
        };
        const err = await failed(replace(dir));
        Object.assign(fsp, real);
        if (!hit) break;
        ran++;
        expect(err && /disk filled up/.test(err.message) && !err.after, `${what} ${k} failed, and Replace said ${err && err.message} ${err && err.after}`);
        expect(same(all(dir), before), `${what} ${k} failed, and the folder changed: ${JSON.stringify(all(dir))}`);
        fs.rmSync(dir, { recursive: true });
      }
    }
    expect(ran > 12, `only ${ran} steps were made to fail`);
    // Remembering the new folder fails, and AllMyLife closing halfway.
    to = theirs('config');
    const was = all(to);
    let err = await failed(replace(to, { commit: () => fail('EACCES') }));
    expect(err && !err.after && same(all(to), was), `a choice that couldn't be remembered: ${err && err.after} ${JSON.stringify(all(to))}`);
    // Another drive (backups/ is a junction): what was copied there wrong, or can't be removed here, is no step forward.
    const across = (a, b) => (/\/backups\//.test(slash(a)) !== /\/backups\//.test(slash(b)) ? fail('EXDEV') : real.rename(a, b));
    fsp.rename = across;
    fsp.copyFile = async (a, b) => (/clash\.jpg\.tmp$/.test(b) ? fs.writeFileSync(b, 'x'.repeat(fs.statSync(a).size)) : real.copyFile(a, b));
    err = await failed(replace(to));
    Object.assign(fsp, real);
    expect(err && /wasn’t copied completely/.test(err.message) && !err.after && same(all(to), was), `a photo that arrived wrong on another drive: ${err ? err.message : 'went on'} ${JSON.stringify(all(to))}`);
    fsp.rename = across;
    const { rm } = fsp;
    fsp.rm = async (f, o) => (/\/list-import\.json$/.test(slash(f)) ? fail('EBUSY') : rm(f, o));
    err = await failed(replace(to));
    Object.assign(fsp, real, { rm });
    expect(err && /EBUSY/.test(err.message) && !err.after && Object.entries(was).every(([f, t]) => all(to)[f] === t) && !fs.existsSync(path.join(to, 'photos', 'one.jpg')), `a file that can't be removed after its copy: ${err ? err.message : 'went on, and it stays beside my timeline'}`);
    to = theirs('config2');
    let asked = 0;
    err = await failed(replace(to, { stopped: () => ++asked > 3 }));
    expect(err && !err.after && same(all(to), was), 'closing halfway changed the folder');
    // Their timeline is held by another program: it can't be replaced, and stays with everything that is its own.
    fsp.rename = async (a, b) => (/\/allmylife\.json$/.test(slash(b)) ? fail('EBUSY') : real.rename(a, b));
    err = await failed(replace(to));
    Object.assign(fsp, real);
    expect(err && !err.after && same(all(to), was), `a timeline that is held: ${err && err.after} ${JSON.stringify(all(to))}`);

    // The way back fails too. One photo that can't go back: the message names it and where it is.
    const text = (e) => `${e.message}. ${e.after}`;
    fsp.rename = async (a, b) => (/files-replaced.*clash/.test(slash(a)) ? fail('ENOENT') : real.rename(a, b));
    err = await failed(replace(to, { commit: () => fail('EACCES') }));
    Object.assign(fsp, real);
    const left = all(to);
    const at = Object.keys(left).find((f) => /^backups\/files-replaced-.+\/photos\/clash\.jpg$/.test(f));
    expect(err && /photos\\clash\.jpg couldn’t be put back/.test(err.after) && err.after.includes(path.join(to, 'backups')) && at && left[at] === 'their clash', `a photo that couldn't go back: ${text(err)}`);
    expect(left['allmylife.json'] === THEIRS['allmylife.json'] && left['library.db'] === 'their library' && left['undo-history.json'] === 'their undo', 'the rest did not go back');
    // The next time that folder is chosen, it goes back too.
    await st.settle(to);
    expect(same(noLock(all(to)), was), `the next try didn't put the photo back: ${JSON.stringify(all(to))}`);
    // The timeline itself can't go back: all of mine stays together, and theirs is where the message says.
    to = theirs('stuck');
    fsp.rename = async (a, b) => (/\/backups\/replaced-[^/]+\.json$/.test(slash(a)) ? fail('ENOENT') : real.rename(a, b));
    err = await failed(replace(to, { commit: () => fail('EACCES') }));
    Object.assign(fsp, real);
    const both = all(to);
    expect(err && /now holds a copy of your memories/.test(err.after) && err.after.includes(path.join(to, 'backups')), `a timeline that couldn't go back: ${text(err)}`);
    expect(both['allmylife.json'] === MINE['allmylife.json'] && both['library.db'] === 'my library' && both['photos/clash.jpg'] === 'my clash', 'a mixed folder was left');
    expect(Object.entries(both).some(([f, t]) => /^backups\/replaced-/.test(f) && t === THEIRS['allmylife.json']), 'their timeline is gone');

    // Move into a folder that isn't there yet fails: no folder is left. One with files of its own keeps them.
    const fresh = path.join(root, 'new', 'AllMyLife');
    fsp.copyFile = async (a, b) => (/allmylife\.json$/.test(b) ? fail('ENOSPC') : real.copyFile(a, b));
    err = await failed(st.switchTo({ from, to: fresh, mode: 'move' }));
    Object.assign(fsp, real);
    expect(err && !fs.existsSync(path.join(root, 'new')), 'a failed Move left a folder behind');
    // What a stopped run left is cleared by the next one.
    make(fresh, { 'allmylife-incoming-2026-12-01T10-00-00-000Z/photos/one.jpg': 'half', 'notes.txt': 'keep' });
    await st.switchTo({ from, to: fresh, mode: 'move' });
    expect(same(all(fresh), { ...Object.fromEntries(Object.entries({ ...mine, 'notes.txt': 'keep' }).sort(([a], [b]) => (a.split('/').join('\\') < b.split('/').join('\\') ? -1 : 1))) }), `Move left ${Object.keys(all(fresh))}`);
    expect(same(all(from), mine), 'the folder it copied from changed');
  });
}

// AllMyLife is stopped dead (a crash, a power cut) at every step of Replace, Move and the copy from LifeLine, and then again
// while it puts that right at the next start: the folder is as it was, or it is the finished copy. Never something in between.
const KILL = (storage) => `
  const fs = require('fs'), path = require('path'), fsp = fs.promises, st = require(${JSON.stringify(storage)});
  const [what, from, to, userData, at, drives] = process.argv.slice(1);
  let n = 0;
  const dead = () => (process.kill(process.pid, 'SIGKILL'), new Promise(() => {}));
  const step = (name, half) => {
    const real = fsp[name];
    fsp[name] = async (...a) => {
      if (++n === Number(at)) { try { half(...a); } catch {} return dead(); }
      // Another drive: a file can't be renamed into or out of backups/.
      if (name === 'rename' && drives && a.map((p) => /[\\\\/]backups[\\\\/]/.test(p)).filter(Boolean).length === 1) throw Object.assign(new Error('EXDEV'), { code: 'EXDEV' });
      return real(...a);
    };
  };
  step('copyFile', (a, b) => fs.writeFileSync(b, 'half'));
  step('writeFile', (f) => fs.writeFileSync(f, '{"half'));
  step('rm', (p, o) => o.recursive && fs.rmSync(path.join(p, fs.readdirSync(p, { recursive: true }).map(String).filter((f) => fs.statSync(path.join(p, f)).isFile())[0])));
  for (const name of ['rename', 'rmdir', 'mkdir']) step(name, () => {});
  const commit = () => { if (++n === Number(at)) { process.kill(process.pid, 'SIGKILL'); for (;;); } st.writeConfig(userData, to); if (++n === Number(at)) { process.kill(process.pid, 'SIGKILL'); for (;;); } };
  (what === 'settle' ? st.settle(to) : what === 'lifeline' ? st.copyFromLifeLine(from, to) : st.switchTo({ from, to, mode: what, commit })).then(() => process.exit(0), (err) => (console.error(err), process.exit(3)));
`;
async function killed() {
  await inTemp('folderkill', async (root) => {
    const code = KILL(path.join(ROOT, 'electron', 'storage.cjs'));
    const run = (...args) => new Promise((resolve) => {
      const c = spawn(process.execPath, ['--no-warnings', '-e', code, ...args.map(String)], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
      let said = '';
      c.stderr.on('data', (d) => (said += d));
      c.on('exit', (exit) => resolve({ dead: exit !== 0 && exit !== 3, said, exit }));
    });
    const from = path.join(root, 'mine');
    make(from, MINE);
    const old = path.join(root, 'LifeLine');
    make(old, { 'lifeline.json': tl('ll', [{ id: 'e1' }]), 'undo-history.json': 'll undo', 'photos/aa.jpg': 'll photo', 'backups/lifeline-2026-12-01.json': 'll day' });
    // [name, mode, from, what is in the folder first, what has to be there when it is finished, on two drives]
    const cases = [
      ['replace', 'replace', from, THEIRS, MINE],
      ['drives', 'replace', from, THEIRS, MINE, 'drives'],
      ['move', 'move', from, { 'notes.txt': 'keep' }, { ...MINE, 'notes.txt': 'keep' }],
      ['lifeline', 'lifeline', old, { 'allmylife.json': tl('empty'), 'undo-history.json': 'mine', 'photos/aa.jpg': 'my photo' }, { 'allmylife.json': tl('ll', [{ id: 'e1' }]), 'undo-history.json': 'll undo', 'photos/aa.jpg': 'll photo' }],
    ];
    for (const [name, mode, src, was, will, drives = ''] of cases) {
      let steps = 0;
      const ends = { old: 0, finished: 0 };
      const one = async (k) => {
        const dir = path.join(root, `${name}-${k}`);
        const userData = path.join(root, `${name}-${k}-settings`);
        make(dir, was);
        const before = all(dir);
        const r = await run(mode, src, dir, userData, k, drives);
        if (!r.dead) {
          expect(r.exit === 0, `${name}, not stopped at all: ${r.said}`);
          return false;
        }
        steps++;
        // The next start is stopped too, on some step of its own; the one after that isn't.
        if (k % 2) await run('settle', '', dir, '', 1 + (k % 9), drives);
        await st.settle(dir);
        const now = noLock(all(dir));
        const chosen = st.readConfig(userData).custom;
        if (same(now, before)) {
          expect(!chosen, `${name} stopped at step ${k}: the folder was chosen, and holds what it held before`);
          ends.old++;
        } else {
          for (const [f, text] of Object.entries(will)) if (name !== 'replace' || !f.startsWith('backups/')) expect(now[f] === text || (f.startsWith('backups/') && was[f]), `${name} stopped at step ${k}: ${f} is "${now[f]}" in ${JSON.stringify(now)}`);
          const kept = Object.entries(now).filter(([f]) => /^backups\/(files-|library-)?replaced-/.test(f)).map(([, t]) => t);
          for (const [f, text] of Object.entries(was)) expect(now[f] === text || kept.includes(text), `${name} stopped at step ${k}: ${f} of what was there is gone`);
          expect(!Object.keys(now).some((f) => /incoming|placing|\.tmp$/.test(f)), `${name} stopped at step ${k} left ${Object.keys(now)}`);
          if (mode === 'replace') expect(!now['library.db-journal'] && !now['list-import.json'], `${name} stopped at step ${k}: something of theirs is beside my timeline`);
          ends.finished++;
        }
        if (k % 6 === 0 && same(now, before)) { // and it can be tried again
          await (mode === 'lifeline' ? st.copyFromLifeLine(src, dir) : st.switchTo({ from: src, to: dir, mode }));
          expect(all(dir)['allmylife.json'] === will['allmylife.json'], `${name} stopped at step ${k}: the next try didn't work`);
        }
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        return true;
      };
      for (let k = 1, more = true; more; k += 8) more = !(await Promise.all([0, 1, 2, 3, 4, 5, 6, 7].map((i) => one(k + i)))).includes(false);
      expect(steps > 20 && ends.old > 10 && ends.finished > 0, `${name}: stopped at ${steps} steps, ${JSON.stringify(ends)}`);
    }
    expect(fs.readFileSync(path.join(from, 'allmylife.json'), 'utf8') === MINE['allmylife.json'], 'the folder it copied from changed');
  });
}

// It is stopped, and before AllMyLife starts again another program (OneDrive, say) changes something in the folder: its files stay.
async function meddled() {
  await inTemp('foldermeddled', async (root) => {
    const from = path.join(root, 'mine');
    make(from, MINE);
    const half = async (name, was, at) => {
      const dir = path.join(root, name);
      make(dir, was);
      const script = path.join(root, 'kill.cjs');
      fs.writeFileSync(script, `const fs = require('fs'), fsp = fs.promises, st = require(${JSON.stringify(path.join(ROOT, 'electron', 'storage.cjs'))}); const { rename } = fsp;
        fsp.rename = async (a, b) => { if (${at}.test(String(b).split('\\\\').join('/'))) { process.kill(process.pid, 'SIGKILL'); await new Promise(() => {}); } return rename(a, b); };
        st.switchTo({ from: ${JSON.stringify(from)}, to: ${JSON.stringify(dir)}, mode: ${JSON.stringify(was['allmylife.json'] ? 'replace' : 'move')} });`);
      const c = spawn(process.execPath, ['--no-warnings', script], { stdio: 'ignore', windowsHide: true });
      await new Promise((r) => c.once('exit', r));
      const incoming = fs.readdirSync(dir).find((n) => /incoming/.test(n));
      expect(incoming && fs.existsSync(path.join(dir, 'allmylife-placing.json')), `${name}: it wasn't stopped halfway`);
      return [dir, path.join(dir, incoming)];
    };
    const TIMELINE = '/\\/theirs-\\w+\\/allmylife\\.json$/';
    // Other photos of the same size: in the place of one that was put there, and of one that still had to come.
    let [dir] = await half('theirs-move', { 'notes.txt': 'keep' }, TIMELINE);
    fs.rmSync(path.join(dir, 'photos', 'one.jpg'));
    make(dir, { 'photos/one.jpg': 'xy one' }); fs.utimesSync(path.join(dir, 'photos', 'one.jpg'), new Date(), new Date(Date.now() - 3600000));
    await st.settle(dir);
    expect(same(noLock(all(dir)), { 'notes.txt': 'keep', photos: 'folder', 'photos/one.jpg': 'xy one' }), `a photo another program put there: ${JSON.stringify(all(dir))}`);
    [dir] = await half('theirs-clash', THEIRS, TIMELINE);
    fs.rmSync(path.join(dir, 'photos', 'clash.jpg'));
    make(dir, { 'photos/clash.jpg': 'xy clash' }); fs.utimesSync(path.join(dir, 'photos', 'clash.jpg'), new Date(), new Date(Date.now() - 3600000));
    await st.settle(dir);
    let now = all(dir);
    expect(now['photos/clash.jpg'] === 'their clash' && now['library.db'] === 'their library' && Object.entries(now).some(([f, t]) => /^backups\/files-replaced-.+\/photos\/clash-found\.jpg$/.test(f) && t === 'xy clash'), `a photo another program put in the place of theirs: ${JSON.stringify(now)}`);
    // One that is only a second newer is another program's all the same.
    [dir] = await half('theirs-soon', { 'notes.txt': 'keep' }, TIMELINE);
    const soon = new Date(fs.statSync(path.join(dir, 'photos', 'one.jpg')).mtimeMs + 1200);
    make(dir, { 'photos/one.jpg': 'xy one' }); fs.utimesSync(path.join(dir, 'photos', 'one.jpg'), soon, soon);
    await st.settle(dir);
    expect(all(dir)['photos/one.jpg'] === 'xy one', 'a photo that another program put there a second later was deleted');
    // The new timeline went away before it was in its place: that isn't a finished copy.
    let incoming;
    [dir, incoming] = await half('theirs-gone', THEIRS, TIMELINE);
    fs.rmSync(path.join(incoming, 'allmylife.json'));
    await st.settle(dir);
    now = all(dir);
    expect(Object.keys(THEIRS).every((f) => now[f] === THEIRS[f]) && !now['photos/one.jpg'], `the new timeline went away: ${JSON.stringify(now)}`);
    // While another AllMyLife has the folder (it is copying into it, and has no record yet), nobody else opens it.
    make(path.join(root, 'filling'), { 'allmylife-incoming-2026-12-01T10-00-00-000Z/photos/one.jpg': 'half' });
    const db = new (require('node:sqlite').DatabaseSync)(path.join(root, 'filling', 'library.lock'));
    db.exec('CREATE TABLE owner(pid INTEGER, started INTEGER); BEGIN EXCLUSIVE');
    const err = await failed(st.settle(path.join(root, 'filling')));
    db.close();
    expect(err && /Another AllMyLife is putting memories in/.test(err.message), `a folder that is being filled: ${err ? err.message : 'opened'}`);
  });
}

// The folder it goes to: refused while another AllMyLife has it open (whatever its port), and when something is saved there
// during the copy; nobody saves in either while the files take their places.
async function busy() {
  await inTemp('folderbusy', async (root, children) => {
    const from = path.join(root, 'mine');
    make(from, MINE);
    const to = path.join(root, 'theirs');
    make(to, { 'allmylife.json': tl('theirs'), 'photos/abc123.jpg': 'their photo' });
    const s = startServer(to, await freePort());
    children.push(s.child);
    await s.ready;
    const was = tl('theirs');
    let err = await failed(st.switchTo({ from, to, mode: 'replace' }));
    expect(err && /open in another AllMyLife/.test(err.message) && !err.after && fs.readFileSync(path.join(to, 'allmylife.json'), 'utf8') === was && !fs.existsSync(path.join(to, 'photos', 'one.jpg')), `Replace of a folder that is open: ${err ? err.message : 'went through'}`);
    await new Promise((r) => (s.child.once('exit', r), s.child.kill()));
    // One that saves there during the copy (it can have the folder without its library).
    const { copyFile } = fsp;
    const during = (file, text) => {
      let once = true;
      fsp.copyFile = async (a, b, ...more) => {
        await copyFile(a, b, ...more);
        if (once) make(to, { [file]: text });
        once = false;
      };
    };
    for (const [file, text] of [['allmylife.json', tl('saved meanwhile')], ['photos/abc777.jpg', 'added meanwhile']]) {
      during(file, text);
      err = await failed(st.switchTo({ from, to, mode: 'replace' }));
      fsp.copyFile = copyFile;
      expect(err && /changed meanwhile/.test(err.message) && err.message.includes(to) && fs.readFileSync(path.join(to, file), 'utf8') === text && !fs.existsSync(path.join(to, 'photos', 'one.jpg')), `${file} saved there during the copy: ${err ? err.message : 'went through'}`);
    }
    // A timeline that appears there during a Move.
    const fresh = path.join(root, 'fresh');
    fsp.copyFile = async (a, b, ...more) => (await copyFile(a, b, ...more), make(fresh, { 'allmylife.json': tl('appeared') }));
    err = await failed(st.switchTo({ from, to: fresh, mode: 'move' }));
    fsp.copyFile = copyFile;
    expect(err && JSON.parse(fs.readFileSync(path.join(fresh, 'allmylife.json'), 'utf8')).updatedAt === 'appeared', `a timeline that appeared during a Move: ${err ? err.message : 'was replaced'}`);
    // While the files take their places, an AllMyLife that saves in either folder waits: the pipe is taken.
    const taken = (dir) => new Promise((resolve) => {
      const name = `\\\\.\\pipe\\allmylife-save-${require('crypto').createHash('sha256').update(fs.realpathSync.native(dir).toLowerCase()).digest('hex').slice(0, 32)}`;
      const p = require('net').createServer().once('error', () => resolve(true)).listen(name, () => p.close(() => resolve(false)));
    });
    let held = null;
    await st.switchTo({ from, to, mode: 'replace', commit: async () => (held = [await taken(from), await taken(to)]) });
    expect(same(held, [true, true]) && !(await taken(from)) && !(await taken(to)), `the pipes while the files took their places: ${held}`);
    expect(!fs.existsSync(path.join(from, 'library.lock')) && fs.existsSync(path.join(to, 'photos', 'one.jpg')), 'the folder isn’t free again');
  });
}

// A folder that can't be reached is no new AllMyLife; one that lost its timeline opens, for the page to help; a timeline of its
// own that is lost or damaged never gives way to LifeLine's; a library that isn't settled isn't copied.
async function lost() {
  await inTemp('folderlost', async (root) => {
    const from = path.join(root, 'drive', 'mine');
    const to = path.join(root, 'to');
    const userData = path.join(root, 'settings');
    for (const mode of ['move', 'replace']) {
      const err = await failed(st.switchTo({ from, to, mode, commit: () => st.writeConfig(userData, to) }));
      expect(err && /can’t be reached/.test(err.message) && !fs.existsSync(to) && !st.readConfig(userData).custom, `${mode} from an unplugged drive: ${err ? err.message : 'went on with an empty folder'}`);
    }
    // Which chosen folders open.
    make(from, MINE);
    st.writeConfig(userData, from);
    const cfg = st.readConfig(userData);
    const without = (keep) => {
      const dir = path.join(root, `without ${Object.keys(keep)}`);
      fs.mkdirSync(dir, { recursive: true });
      make(dir, keep);
      return { ...cfg, dataDir: dir };
    };
    expect(cfg.hasTimeline && !st.isMissing(cfg), 'a folder with its timeline should open');
    fs.rmSync(path.join(from, 'allmylife.json'));
    expect(!st.isMissing(cfg), 'a folder that only lost its timeline file should open, so its copies are offered');
    for (const [keep, open] of [[{ 'backups/allmylife-2026-12-01.json': 'x' }, true], [{ 'undo-history.json': 'x' }, true], [{ 'photos/abc123.jpg': 'x' }, true], [{}, false], [{ 'library.db': 'x' }, false], [{ 'library.db': library([]) }, false], [{ 'library.db': library(['ph1']) }, true], [{ 'photos/readme.txt': 'x' }, false], [{ 'notes.txt': 'x' }, false]]) {
      expect(st.isMissing(without(keep)) === !open, `a folder with only ${Object.keys(keep)} ${open ? 'should open' : 'should count as missing'}`);
    }
    st.writeConfig(userData, from);
    expect(st.readConfig(userData).hasTimeline, 'a folder that lost its timeline is remembered as one that never had one');
    // Windows keeps the Undo history back: that is no reason not to start, nor to call it a first start.
    const { statSync } = fs;
    fs.statSync = (f, ...a) => (/[\\/]undo-history\.json$/.test(String(f)) ? fail('EPERM') : statSync(f, ...a));
    const held = without({ 'undo-history.json': 'x' });
    const known = failed(Promise.resolve().then(() => expect(!st.isMissing(held), 'a folder whose Undo history can’t be read counts as missing')));
    const heldBack = await known;
    fs.statSync = statSync;
    if (heldBack) throw heldBack;
    // Nothing is moved into a folder that lost its timeline: what is left of it there would be mixed up with this one.
    const theirs = without({ 'photos/abc123.jpg': 'x', 'notes.txt': 'y' }).dataDir;
    const its = all(theirs);
    expect(/their timeline is gone/.test(st.problemWith(theirs, { current: path.join(root, 'elsewhere') })) && !st.problemWith(theirs, { current: null }), 'a folder that lost its timeline is offered to move to');
    make(to, MINE);
    expect((await failed(st.switchTo({ from: to, to: theirs, mode: 'move' }))) && same(noLock(all(theirs)), its), 'memories were moved into a folder that lost its timeline');
    fs.rmSync(to, { recursive: true });
    // Found again from the missing-folder screen, it can be chosen; from Settings, or with nothing in it, it can't.
    let err = await failed(st.switchTo({ from: '', to: from, mode: 'use', lost: true }));
    expect(!err, `choosing a folder that lost its timeline: ${err && err.message}`);
    expect(await failed(st.switchTo({ from: to, to: from, mode: 'use' })), 'Settings opened a folder without a timeline');
    expect(await failed(st.switchTo({ from: '', to: without({ 'notes.txt': 'x' }).dataDir, mode: 'use', lost: true })), 'a folder with nothing of AllMyLife in it was chosen');
    // {}: JSON, and no timeline.
    make(from, { 'allmylife.json': '{}' });
    expect(st.timelineInfo(from).readable === false, '{} counts as a timeline');
    const old = path.join(root, 'LifeLine');
    make(old, { 'lifeline.json': tl('ll', [{ id: 'e1' }]) });
    for (const mine of [{ 'allmylife.json': '{}' }, { 'backups/allmylife-2026-12-01.json': 'my day' }]) {
      const dir = path.join(root, `own ${Object.keys(mine)[0].slice(0, 5)}`);
      make(dir, mine);
      const was = all(dir);
      expect((await failed(st.copyFromLifeLine(old, dir))) && same(all(dir), was), `LifeLine's timeline took the place of a lost one (${Object.keys(mine)})`);
    }
    make(old, { 'lifeline.json': '{}' });
    err = await failed(st.copyFromLifeLine(old, path.join(root, 'fresh')));
    expect(err && /can’t be read/.test(err.message) && !fs.existsSync(path.join(root, 'fresh')), `a damaged LifeLine timeline: ${err ? err.message : 'was copied'}`);
    // SQLite's journal beside the library: it wasn't closed, and a copy without it could be damaged.
    make(from, { ...MINE, 'library.db-journal': 'half a change' });
    err = await failed(st.switchTo({ from, to, mode: 'move' }));
    expect(err && /Personal Media Library was being changed/.test(err.message) && !fs.existsSync(to), `a library that isn't settled: ${err ? err.message : 'was copied'}`);
    // What a stopped copy left in a folder doesn't make it another one's.
    make(to, { 'allmylife-incoming-2026-12-01T10-00-00-000Z/photos/one.jpg': 'half', 'library.lock': '' });
    expect(st.resolveTarget(to) === to, 'a folder with a stopped copy in it got a folder inside');
    // A record that isn't one of ours touches nothing.
    make(to, { 'allmylife-placing.json': JSON.stringify({ version: 1, stamp: '2026-12-01T10-00-00-000Z', back: true, folders: [], steps: [{ file: '..\\outside.txt', aside: null, size: 4 }, { file: 'allmylife.json', aside: null, size: 1 }] }) });
    make(root, { 'outside.txt': 'mine' });
    const list = all(to);
    expect((await failed(st.settle(to))) && fs.existsSync(path.join(root, 'outside.txt')) && same(noLock(all(to)), noLock(list)), 'a made-up record deleted a file outside its folder');
    // Nor does one of ours that lost part of what it says.
    const whole = { version: 1, stamp: '2026-12-01T10-00-00-000Z', back: false, print: 'a'.repeat(64), folders: [], steps: [{ file: 'allmylife.json', comes: true, aside: null, size: 1, at: 1 }] };
    for (const less of [{ print: undefined }, { steps: [{ ...whole.steps[0], comes: undefined }] }, { steps: [{ ...whole.steps[0], size: undefined }] }, { steps: [{ ...whole.steps[0], at: 'x' }] }]) {
      make(to, { 'allmylife-placing.json': JSON.stringify({ ...whole, ...less }) });
      err = await failed(st.settle(to));
      expect(err && /is damaged. Nothing was deleted/.test(err.message), `a record without ${JSON.stringify(less)}: ${err ? err.message : 'was followed'}`);
    }
    // One that is damaged: nobody knows what is whose, so nothing is touched, and the folder doesn't open.
    make(to, { 'allmylife-placing.json': '{"version":1,"st' });
    err = await failed(st.settle(to));
    expect(err && /is damaged. Nothing was deleted/.test(err.message) && fs.existsSync(path.join(to, 'allmylife-incoming-2026-12-01T10-00-00-000Z', 'photos', 'one.jpg')), `a damaged record: ${err ? err.message : 'was taken for none'}`);
  });
}

// The first start after LifeLine, as electron/main.cjs has it, with the real server and without the window: a lost timeline is
// left to the page, for good; closing waits for the copy, which stops; a failure says what is where; and a copy that is done
// counts as done when that can't be written down.
async function lifelineStart() {
  await inTemp('lifelinestart', async (root, children) => {
    const source = fs.readFileSync(path.join(ROOT, 'electron', 'main.cjs'), 'utf8').replace(/\r\n/g, '\n');
    const part = (a, b) => source.slice(source.indexOf(a), source.indexOf(b, source.indexOf(a)));
    const code = `${part('let moving = ', 'function setUpStorage()')}\n${part('const LIFELINE_USER_DATA', 'function restart()')}`;
    const old = path.join(root, 'LifeLine');
    make(old, { 'data/lifeline.json': tl('ll', [{ id: 'e1' }]), 'data/photos/abc123.jpg': 'll photo' });
    const begin = async (name, files, storage = {}) => {
      const dir = path.join(root, name, 'data');
      const userData = path.join(root, name, 'settings');
      make(dir, files);
      fs.mkdirSync(dir, { recursive: true });
      fs.mkdirSync(userData, { recursive: true });
      const port = await freePort();
      const s = startServer(dir, port);
      children.push(s.child);
      await s.ready;
      const o = { dir, userData, quit: false };
      const sender = { send() {} };
      // Each call is a new start of the app, with the same server.
      o.app = () => {
        const on = {};
        const its = new Function('app', 'process', 'path', 'fs', 'storage', 'server', 'hlog', 'ipcMain', 'win', 'folder', 'folderMissing', 'USER_DATA', 'TEST_REPORT', 'SECRET', 'appUrl', 'closing', `${code.split('shuttingDown').join('closing()')}\nsetUpFromLifeLine();\nreturn { moving: () => moving };`)(
          { isPackaged: false }, { env: { ALLMYLIFE_TEST_LIFELINE_DIR: old } }, path, fs, { ...st, ...storage }, { library: { state: 'on' }, SECRET_COOKIE: 'x' }, { write() {} }, { handle: (k, fn) => (on[k] = fn) }, { webContents: sender, isDestroyed: () => false }, { dataDir: dir }, false, userData, null, 'y', `http://127.0.0.1:${port}/`, () => o.quit);
        return { state: () => on['lifeline-state']({ sender }), copy: () => on['lifeline-copy']({ sender }), welcomed: () => on['lifeline-welcomed']({ sender }), ...its };
      };
      o.ask = (method, body) => request(port, method, '/api/lost', { body, headers: { 'Content-Type': 'application/json' } });
      return o;
    };
    const day = { 'backups/allmylife-2026-12-01.json': tl('day', [{ id: 'e1' }]) };
    // Lost or damaged: never LifeLine's, and not after "Start empty" either.
    for (const [name, files] of [['missing', day], ['damaged', { ...day, 'allmylife.json': '{}' }]]) {
      const o = await begin(name, files);
      expect((await o.app().state()) === null && (await o.app().copy()).error && !fs.existsSync(path.join(o.dir, 'photos')), `a ${name} timeline: LifeLine's is offered`);
      expect((await o.ask('POST', JSON.stringify({ empty: true, state: JSON.parse((await o.ask('GET')).body).state }))).status === 200 && (await o.app().state()) === null, `a ${name} timeline, then Start empty: LifeLine's is offered`);
    }
    // A first start: it is copied, said once, and never again.
    let o = await begin('first', {});
    let a = o.app();
    expect((await a.state()).step === 'copy', `a first start: ${JSON.stringify(await a.state())}`);
    let r = await a.copy();
    expect(r.ok && JSON.parse(fs.readFileSync(path.join(o.dir, 'allmylife.json'), 'utf8')).updatedAt === 'll' && fs.existsSync(path.join(o.dir, 'photos', 'abc123.jpg')), `the copy: ${JSON.stringify(r)}`);
    expect((await o.app().state()).step === 'welcome' && (await o.app().welcomed()) && (await o.app().state()) === null, 'the welcome doesn’t show once');
    // It can't be written down that it was copied: it was, all the same.
    o = await begin('unwritten', {});
    fs.mkdirSync(path.join(o.userData, 'from-lifeline.json'));
    a = o.app();
    r = await a.copy();
    expect(r.ok && (await a.state()).step === 'welcome', `a copy that couldn't be written down: ${JSON.stringify(r)}`);
    // What couldn't go back is said.
    o = await begin('stuck', {}, { copyFromLifeLine: async () => { throw Object.assign(new Error('the disk filled up'), { code: 'SPACE', after: 'Look in “backups”.' }); } });
    r = await o.app().copy();
    expect(r.error === 'the disk filled up. Look in “backups”' && r.space, `where things are: ${JSON.stringify(r)}`);
    // Closing waits for it, and it stops.
    o = await begin('closing', {});
    a = o.app();
    o.quit = true;
    const copying = a.copy();
    let over = false;
    a.moving().then(() => (over = true));
    await new Promise((resolve) => setImmediate(resolve));
    expect(!over, 'closing doesn’t wait for the copy from LifeLine');
    r = await copying;
    await a.moving();
    expect(/closed before it was done/.test(r.error) && !fs.existsSync(path.join(o.dir, 'allmylife.json')) && !fs.existsSync(path.join(o.dir, 'photos')), `closing during the copy: ${JSON.stringify(r)}`);
  });
}

// Move and Replace: until it has ended, the dialog stays and nothing on the page can be changed; after an error, all works again.
async function dialog() {
  const browser = require('./browser.cjs');
  await inTemp('folderdialog', async (root) => {
    const dir = path.join(root, 'data');
    make(dir, { 'allmylife.json': JSON.stringify({ version: 3, updatedAt: 'x', settings: { name: 'Sample', tourDone: true, seenVersion: require('../package.json').version }, layers: [{ id: 'l1', name: 'Home', color: '#e8892d', kind: 'period' }], events: [{ id: 'e1', layerId: 'l1', title: 'First flat', start: '2001-05-01', end: '2004-09-01' }] }) });
    const b = await browser.open({ dataDir: dir, width: 1280, height: 860 });
    const DESKTOP = `(() => {
      window.__apply = [];
      const target = { target: 'D:\\\\Memories', existing: null, problem: null };
      const desk = { backup: { get: async () => null, onState() {} }, getUpdateState: async () => null, onUpdateState() {}, storage: {
        get: async () => ({ dataDir: 'C:\\\\Mine', custom: true, defaultDir: 'C:\\\\Standard' }), pick: async () => ({ ...target, existing: window.__theirs || null }), onProgress(cb) { window.__progress = cb; },
        apply: (t, mode) => new Promise((resolve, reject) => window.__apply.push({ t, mode, resolve, reject })) } };
      Object.defineProperty(window, 'allmylifeDesktop', { get: () => (/app\\.js/.test(new Error().stack.split('\\n').slice(2, 3).join()) ? desk : undefined) });
    })();`;
    try {
      await b.cdp('Page.addScriptToEvaluateOnNewDocument', { source: DESKTOP });
      await b.reload();
      await b.waitFor(`window.__allmylifeUndo && document.querySelectorAll('#lanes [data-ev]').length > 0`, 10000);
      const has = () => b.ev(`(() => { const g = document.querySelector('#modal [data-storage-go].busy'); return { open: !document.querySelector('#modal').hidden, busy: g ? g.textContent : '', title: __allmylifeUndo.data().events[0].title, err: (document.querySelector('#modal [data-storage-err]:not([hidden])') || {}).textContent || '' }; })()`);
      const poke = async () => {
        await b.key('Escape');
        await b.ev(`(() => { const m = document.querySelector('#modal'); m.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })); document.querySelector('#addBtn').click(); })(), 1`);
        await b.key('z', { ctrl: true });
        await browser.sleep(150);
      };
      // Something to undo, so Ctrl + Z would show.
      await b.ev(`__allmylifeUndo.change((d) => { d.events[0].title = 'Second flat'; }), 1`);
      for (const [mode, theirs] of [['move', 'null'], ['replace', `{ memories: 3, photoDays: 0, updatedAt: '2026-12-01T10:00:00Z' }`], ['use', `{ memories: 3, photoDays: 0, updatedAt: null }`]]) {
        await b.ev(`(() => { window.__theirs = ${theirs}; document.querySelector('#modal').hidden || document.querySelector('#modal [data-close]').click(); document.querySelector('#menu [data-act="settings"]').click(); document.querySelector('#modal [data-storage-act="change"]').click(); })(), 1`);
        await b.waitFor(`!!document.querySelector('#modal [data-storage-go="${mode}"]')`, 5000);
        await b.click(`#modal [data-storage-go="${mode}"]`);
        await b.waitFor(`window.__apply.length === 1`, 5000);
        await b.ev(`window.__progress(42), 1`);
        await poke();
        let now = await has();
        expect(now.open && now.title === 'Second flat' && (await b.ev(`document.querySelector('#popover').hidden`)), `${mode}: the dialog closed, or the page could be changed, while it ran: ${JSON.stringify(now)}`);
        expect(now.busy === 'Moving… 42%', `${mode}: it says "${now.busy}"`);
        // An error: said, and the dialog closes again as ever.
        await b.ev(mode === 'use' ? `window.__apply.pop().reject(new Error('gone')), 1` : `window.__apply.pop().resolve({ error: 'It didn’t work.' }), 1`);
        await b.waitFor(`!!document.querySelector('#modal [data-storage-err]:not([hidden])')`, 5000);
        now = await has();
        expect(now.open && !now.busy && now.err, `${mode}: after an error ${JSON.stringify(now)}`);
        await b.key('Escape');
        await b.waitFor(`document.querySelector('#modal').hidden`, 3000);
      }
      // Done: it stays until AllMyLife starts again.
      await b.ev(`(() => { window.__theirs = null; document.querySelector('#menu [data-act="settings"]').click(); document.querySelector('#modal [data-storage-act="change"]').click(); })(), 1`);
      await b.waitFor(`!!document.querySelector('#modal [data-storage-go="move"]')`, 5000);
      await b.click('#modal [data-storage-go="move"]');
      await b.waitFor(`window.__apply.length === 1`, 5000);
      await b.ev(`window.__apply.pop().resolve({ ok: true }), 1`);
      await b.waitFor(`/Restarting/.test(document.querySelector('#modalCard').textContent)`, 5000);
      await poke();
      expect((await has()).open, 'the dialog closed before the restart');
    } finally {
      await b.close();
    }
  });
}

// A photos folder that is a junction moves with what is in it; one that leads nowhere stops the move before it begins.
async function links() {
  await inTemp('folderlinks', async (root) => {
    const from = path.join(root, 'mine');
    make(from, { 'allmylife.json': tl('mine') });
    const drive = path.join(root, 'other drive');
    make(drive, { 'one.jpg': 'my one', 'deep/two.jpg': 'my two' });
    fs.symlinkSync(drive, path.join(from, 'photos'), 'junction');
    const to = path.join(root, 'to');
    const r = await st.switchTo({ from, to, mode: 'move' });
    expect(r.files === 3 && fs.readFileSync(path.join(to, 'photos', 'one.jpg'), 'utf8') === 'my one' && !fs.lstatSync(path.join(to, 'photos')).isSymbolicLink(), `a photos folder that is a junction: ${JSON.stringify(all(to))}`);
    expect(fs.existsSync(path.join(to, 'photos', 'deep', 'two.jpg')) && fs.existsSync(path.join(drive, 'one.jpg')), 'a file behind the junction is missing');
    fs.renameSync(drive, `${drive} gone`);
    const err = await failed(st.switchTo({ from, to: path.join(root, 'to2'), mode: 'move' }));
    expect(err && /“photos” in your memories folder is a link/.test(err.message) && !fs.existsSync(path.join(root, 'to2')), `a junction that leads nowhere: ${err && err.message}`);
  });
}

// A port nobody uses: other sessions run checks at the same time.
const freePort = () => new Promise((resolve) => {
  const s = http.createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});
function startServer(dir, port, extra = [], env = {}) {
  const child = spawn(process.execPath, [...extra, path.join(ROOT, 'server.js')], { env: { ...process.env, ALLMYLIFE_PORT: String(port), ALLMYLIFE_DATA_DIR: dir, ...env }, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  const ready = new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => String(d).includes('AllMyLife is running') && resolve());
    child.on('exit', () => reject(new Error('the server stopped')));
    setTimeout(() => reject(new Error('the server did not start')), 15000).unref();
  });
  return { child, ready };
}
function request(port, method, url, { body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: { Host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      const parts = [];
      res.on('data', (d) => parts.push(d));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(parts).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

// Another AllMyLife with the folder open is found, and one that saves during the copy stops it.
async function others() {
  await inTemp('folderother', async (root, children) => {
    const from = path.join(root, 'mine');
    make(from, { 'allmylife.json': tl('mine'), 'photos/one.jpg': 'one' });
    const link = path.join(root, 'the same folder');
    fs.symlinkSync(from, link, 'junction');
    const [port, unused] = [await freePort(), await freePort()];
    const s = startServer(from, port);
    children.push(s.child);
    await s.ready;
    expect(await st.openElsewhere([path.join(root, 'x'), link], [unused, port]), 'a folder open in the browser version was not noticed');
    expect(!(await st.openElsewhere([path.join(root, 'x')], [unused, port])), 'another folder counts as open');
    s.child.kill();
    const to = path.join(root, 'to');
    const { copyFile } = fsp;
    let once = true;
    fsp.copyFile = async (a, b, ...more) => {
      await copyFile(a, b, ...more);
      if (!once) return;
      once = false;
      make(from, { 'photos/late1.jpg': 'late', 'allmylife.json': tl('later', [{ id: 'e', photos: [{ file: 'late1.jpg' }] }]) });
    };
    const err = await failed(st.switchTo({ from, to, mode: 'move' }));
    fsp.copyFile = copyFile;
    expect(err && /changed meanwhile/.test(err.message) && !fs.existsSync(to), `a save during the copy: ${err ? err.message : 'moved without its photo'}`);
    const r = await st.switchTo({ from, to, mode: 'move' });
    expect(r.files >= 3 && fs.existsSync(path.join(to, 'photos', 'late1.jpg')), 'the next try did not move all of it');
  });
}

// A photos folder with more files than a call takes values (the list was once built with one).
async function many() {
  await inTemp('foldermany', async (root) => {
    fs.mkdirSync(path.join(root, 'photos'));
    // Names only, from a made-up listing: 130,000 real files would cost the disk, and prove nothing more.
    const { readdirSync } = fs;
    const entry = (name) => ({ name, isDirectory: () => false, isFile: () => true, isSymbolicLink: () => false });
    fs.readdirSync = (d, o) => (path.basename(String(d)) === 'photos' ? Array.from({ length: 130000 }, (_, i) => entry(`p${i}.jpg`)) : readdirSync(d, o));
    try {
      expect(st.listFiles(root).length === 130000, 'some of the files are missing from the list');
    } finally {
      fs.readdirSync = readdirSync;
    }
  });
}

// LifeLine's timeline copied over an empty AllMyLife that has files of its own: they are kept, also when the copy fails.
async function lifeline() {
  await inTemp('lifelinesafe', async (root) => {
    const from = path.join(root, 'LifeLine');
    make(from, { 'lifeline.json': tl('ll', [{ id: 'e1' }]), 'undo-history.json': 'll undo', 'photos/aa.jpg': 'll photo', 'backups/lifeline-2026-12-01.json': 'll day' });
    const own = { 'allmylife.json': tl('empty'), 'undo-history.json': 'before Start over', 'photos/aa.jpg': 'my photo', 'backups/allmylife-2026-12-01.json': 'my day', 'library.db': 'my library' };
    const to = path.join(root, 'AllMyLife');
    make(to, own);
    const before = all(to);
    const { copyFile } = fsp;
    fsp.copyFile = async (a, b, ...more) => (/[\\/]lifeline\.json$/.test(a) ? fail('ENOSPC') : copyFile(a, b, ...more));
    const err = await failed(st.copyFromLifeLine(from, to));
    fsp.copyFile = copyFile;
    expect(err && err.code === 'SPACE' && same(all(to), before), `a failed copy from LifeLine left ${JSON.stringify(all(to))}`);
    await st.copyFromLifeLine(from, to);
    const now = all(to);
    const kept = Object.entries(now).filter(([f]) => /^backups\/(files-)?replaced-/.test(f)).map(([, t]) => t);
    expect(JSON.parse(now['allmylife.json']).events.length === 1 && now['photos/aa.jpg'] === 'll photo' && now['library.db'] === 'my library', 'LifeLine’s timeline did not arrive');
    for (const t of [own['allmylife.json'], 'before Start over', 'my photo', 'my day']) expect(kept.includes(t), `"${t}" was overwritten by the copy from LifeLine`);
  });
}

// The desktop app's server answers nobody without the secret of this start; a server started without one answers as ever.
async function secret() {
  await inTemp('appsecret', async (root, children) => {
    const dir = path.join(root, 'data');
    make(dir, { 'allmylife.json': tl('mine'), 'photos/abc123.jpg': 'photo' });
    const [port, port2] = [await freePort(), await freePort()];
    const key = 'made-up-secret-for-this-check';
    const code = `const s = require(${JSON.stringify(path.join(ROOT, 'server.js'))}); s.start(${port}, 1, process.argv[1]).then(() => console.log('READY'), (e) => (console.error(e), process.exit(1)));`;
    const child = spawn(process.execPath, ['-e', code, key], { env: { ...process.env, ALLMYLIFE_DATA_DIR: dir }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    children.push(child);
    let out = '';
    child.stderr.on('data', (d) => (out += d));
    await new Promise((resolve, reject) => {
      child.stdout.on('data', (d) => (out += d).includes('READY') && resolve());
      child.on('exit', () => reject(new Error(`the server stopped: ${out}`)));
    });
    const urls = ['/', '/app.js', '/api/data', '/api/version', '/api/where', '/api/library', '/api/history', '/api/backup.zip', '/photos/abc123.jpg'];
    const wrong = [undefined, '', 'allmylife-secret=', `allmylife-secret=${key}x`, `allmylife-secret=${key.slice(1)}y`, `other=${key}`, 'allmylife-secret=é'.repeat(3)];
    for (const url of urls) {
      for (const cookie of wrong) {
        const r = await request(port, 'GET', url, { headers: cookie === undefined ? {} : { Cookie: Buffer.from(cookie).toString('latin1') } });
        expect(r.status === 403 && r.body === 'Forbidden', `${url} answered ${r.status} without the secret (${cookie})`);
      }
      const r = await request(port, 'GET', url, { headers: { Cookie: `a=b; allmylife-secret=${key}` } });
      expect([200, 204].includes(r.status), `${url} answered ${r.status} with the secret`);
      expect(!r.body.includes(key), `${url} gives the secret away`);
    }
    const put = (headers) => request(port, 'PUT', '/api/data', { body: tl('two'), headers: { 'Content-Type': 'application/json', 'x-allmylife-base': 'mine', ...headers } });
    expect((await put({})).status === 403 && JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8')).updatedAt === 'mine', 'a save without the secret went through');
    expect((await put({ Cookie: `allmylife-secret=${key}` })).status === 200, 'a save with the secret was refused');
    expect((await request(port, 'GET', '/api/data', { headers: { Cookie: `allmylife-secret=${key}`, Origin: 'https://example.com' } })).status === 403, 'the secret alone lets another web page in');
    expect(!out.includes(key), 'the secret is in what the server prints');
    const plain = startServer(dir, port2);
    children.push(plain.child);
    await plain.ready;
    expect((await request(port2, 'GET', '/api/data')).status === 200, 'the browser version asks for a secret');
  });
}

// An Undo history that was held up on its way to the disk never replaces the one of a newer timeline.
async function lateHistory() {
  await inTemp('latehistory', async (root, children) => {
    const dir = path.join(root, 'data');
    make(dir, { 'allmylife.json': tl('one') });
    const port = await freePort();
    const history = (stamp) => JSON.stringify({ version: 1, stamp, past: [], future: [] });
    const file = path.join(dir, 'undo-history.json');
    // The first swap of the history is refused once, as antivirus does; meanwhile a program that knows nothing of the pipe
    // saves a newer timeline with its history.
    const preload = path.join(root, 'late.cjs');
    fs.writeFileSync(preload, `const fs = require('fs'), path = require('path'), { rename } = fs.promises; let once = true;
fs.promises.rename = async (a, b) => {
  if (!once || !/undo-history\\.json$/.test(b)) return rename(a, b);
  once = false;
  fs.writeFileSync(path.join(path.dirname(b), 'allmylife.json'), ${JSON.stringify(tl('two'))});
  fs.writeFileSync(b, ${JSON.stringify(history('two'))});
  throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
};`);
    const s = startServer(dir, port, ['--require', preload]);
    children.push(s.child);
    await s.ready;
    const put = (stamp) => request(port, 'PUT', '/api/history', { body: history(stamp), headers: { 'Content-Type': 'application/json' } });
    const r = await put('one');
    expect(r.status === 409 && fs.readFileSync(file, 'utf8') === history('two'), `a late Undo history answered ${r.status} and left ${fs.readFileSync(file, 'utf8')}`);
    expect(!fs.readdirSync(dir).some((n) => /undo-history.*\.tmp$/.test(n)), 'it left a half-way file');
    expect((await put('two')).status === 200, 'the history of the timeline on disk was refused');
    // Another AllMyLife that is saving at this moment is waited for.
    const crypto = require('crypto');
    const pipe = `\\\\.\\pipe\\allmylife-save-${crypto.createHash('sha256').update(fs.realpathSync.native(dir).toLowerCase()).digest('hex').slice(0, 32)}`;
    const other = require('net').createServer((c) => c.destroy());
    await new Promise((resolve, reject) => other.once('error', reject).listen(pipe, resolve));
    let answered = false;
    const waiting = put('two').then((x) => ((answered = true), x));
    await new Promise((resolve) => setTimeout(resolve, 600));
    const early = answered;
    await new Promise((resolve) => other.close(resolve));
    expect(!early && (await waiting).status === 200, 'the history did not wait for another AllMyLife that was saving');
  });
}

// What --backup-to ends with, and that the uninstaller has words for it.
async function backupCodes() {
  const none = { photos: 0, videos: 0 };
  expect(st.backupCode(undefined) === 0 && st.backupCode({ missing: none, noLibrary: false }) === 0, 'a whole backup is not 0');
  expect(st.backupCode({ missing: { photos: 1, videos: 0 } }) === 5 && st.backupCode({ missing: { photos: 0, videos: 2 } }) === 5 && st.backupCode({ missing: none, noLibrary: true }) === 5, 'a backup without everything is not 5');
  expect(st.backupCode({ missing: none, noTimeline: true }) === 6, 'a backup of a timeline that can’t be read is not 6');
  const nsh = fs.readFileSync(path.join(ROOT, 'build', 'installer.nsh'), 'utf8');
  for (const [code, as] of [[5, 'partial'], [6, 'unreadable']]) expect(new RegExp(`\\$R3 = ${code}\\s+StrCpy \\$llBackupResult ${as}`).test(nsh) && nsh.includes(`$llBackupResult == ${as}`), `the uninstaller doesn't know exit code ${code}`);
}

module.exports = { moving, killed, meddled, busy, lost, lifelineStart, dialog, links, others, many, lifeline, secret, lateHistory, backupCodes };
