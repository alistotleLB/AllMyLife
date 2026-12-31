'use strict';
// When the disk lets AllMyLife down: Windows refuses to swap a saved file in, the daily copy can't be
// written, the disk fills up during a restore, or a photo on disk was cut short. The server runs in a
// child process on made-up files; a small script loaded before it makes the chosen writes fail.
// Run alone with: npm test -- --only faults

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { plainZip, startServer, restore } = require('./big-backup.cjs');

const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
// Reads the fault file before each write: { swap: 'part of a path' } refuses that rename as Windows does
// (EPERM), { full: 'part of a path' } answers "disk full" (ENOSPC) for that file.
const FAULTS = `const fs = require('fs'), fsp = fs.promises, { writeFile, rename } = fsp;
const now = () => JSON.parse(fs.readFileSync(process.env.TEST_FAULTS, 'utf8'));
const hit = (part, file) => part && String(file).split('\\\\').join('/').includes(part);
const fail = (code) => { throw Object.assign(new Error(code), { code }); };
fsp.writeFile = async (f, ...a) => (hit(now().full, f) ? fail('ENOSPC') : writeFile(f, ...a));
fsp.rename = async (a, b) => (hit(now().swap, b) ? fail('EPERM') : rename(a, b));
`;

function put(port, url, body, base) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method: 'PUT', path: url, headers: { Host: `localhost:${port}`, 'Content-Type': 'application/json', 'x-allmylife-base': base } }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end(body);
  });
}

async function check() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-faults-'));
  const servers = [];
  try {
    const faultFile = path.join(root, 'faults.json');
    const preload = path.join(root, 'faults.cjs');
    fs.writeFileSync(preload, FAULTS);
    const fault = (f) => fs.writeFileSync(faultFile, JSON.stringify(f));
    fault({});
    let port = 4860;
    const start = async (dir, offer = []) => {
      const s = startServer(dir, ++port, offer, { args: ['--require', preload], env: { TEST_FAULTS: faultFile } });
      servers.push(s.child);
      return { port, tokens: await s.ready };
    };
    const timeline = (stamp) => JSON.stringify({ updatedAt: stamp, layers: [], events: [] });

    // ---- a save Windows refuses (it is tried for about two seconds): the old file stays whole, the page
    // hears about it, and the next save works ----
    const data = path.join(root, 'save');
    fs.mkdirSync(data);
    const file = path.join(data, 'allmylife.json');
    const s = await start(data);
    expect((await put(s.port, '/api/data', timeline('one'), '')) === 200, 'the first save failed');
    fault({ swap: '/allmylife.json' });
    const refused = await put(s.port, '/api/data', timeline('two'), 'one');
    expect(refused === 500, `a save Windows refused answered ${refused}: the page would think it was saved`);
    expect(fs.readFileSync(file, 'utf8') === timeline('one'), 'a refused save damaged the file that was there');
    expect(!fs.readdirSync(data).some((n) => /\.tmp$/.test(n)), 'a refused save left a half-way file');
    fault({});
    expect((await put(s.port, '/api/data', timeline('two'), 'one')) === 200 && fs.readFileSync(file, 'utf8') === timeline('two'), 'the save after a refused one did not go through');
    // Only the daily copy fails: the save itself still counts.
    fault({ swap: '/backups/allmylife-' });
    expect((await put(s.port, '/api/data', timeline('three'), 'two')) === 200 && fs.readFileSync(file, 'utf8') === timeline('three'), 'a daily copy that failed stopped the save');
    fault({});

    // ---- the disk fills up during a restore: no file may count as put back ----
    const names = Array.from({ length: 20 }, (_, i) => `full${String(i).padStart(2, '0')}.jpg`);
    const zipOf = (name, list) => {
      const f = path.join(root, name);
      fs.writeFileSync(f, plainZip([['allmylife.json', Buffer.from(timeline('b'))], ...list]));
      return f;
    };
    const one = zipOf('one.zip', [['photos/full00.jpg', Buffer.from('a photo')]]);
    const many = zipOf('many.zip', names.map((n) => [`photos/${n}`, Buffer.from(`photo ${n}`)]));
    const fullDir = path.join(root, 'full');
    fs.mkdirSync(fullDir);
    const f = await start(fullDir, [one, many]);
    fault({ full: '/photos/' });
    for (const [i, count] of [[0, 1], [1, 20]]) {
      const { last } = await restore(f.port, f.tokens[i]);
      // The page adds these up for "…, but N files couldn't be put back" (putBack in app.js).
      const missing = last.failed + (last.total - last.done);
      expect(/disk is full/.test(last.error || '') && !last.end && missing === count, `a full disk while putting back ${count} files: ${JSON.stringify(last)}`);
    }
    fault({});

    // ---- a photo and a video cut short on disk: a good backup mends them; a whole file is left alone when the
    // backup's own copy is the one cut short (every other kind of damage: restoremends) ----
    const pic = (n) => fs.readFileSync(path.join(__dirname, '..', 'demo', 'photos', n));
    const [one1, two2, three3] = fs.readdirSync(path.join(__dirname, '..', 'demo', 'photos')).filter((n) => /\.jpg$/.test(n)).slice(0, 3).map(pic);
    const part = (type, body) => {
      const h = Buffer.alloc(8);
      h.writeUInt32BE(body.length + 8, 0);
      h.write(type, 4, 'latin1');
      return Buffer.concat([h, body]);
    };
    const big = Buffer.concat([part('ftyp', Buffer.from('isom\0\0\0\0isommp42', 'latin1')), part('mdat', Buffer.alloc(9 * 1024 * 1024, 7)), part('moov', Buffer.alloc(300, 9))]); // over 8 MB: streamed instead of read whole
    const good = [['photos/short1.jpg', one1], ['photos/short2.mp4', big], ['photos/same01.jpg', two2], ['photos/longer.jpg', three3.subarray(0, 5000)], ['photos/absent.jpg', two2]];
    const mend = path.join(root, 'mend');
    const at = (n) => path.join(mend, 'photos', n);
    const cut1 = one1.subarray(0, Math.floor(one1.length / 2));
    fs.mkdirSync(path.join(mend, 'photos'), { recursive: true });
    fs.writeFileSync(at('short1.jpg'), cut1);
    fs.writeFileSync(at('short2.mp4'), big.subarray(0, 1000));
    fs.writeFileSync(at('same01.jpg'), two2);
    fs.writeFileSync(at('longer.jpg'), three3);
    // A backup whose own copy is damaged never replaces what is there.
    const bad = plainZip([['allmylife.json', Buffer.from(timeline('b'))], ['photos/short1.jpg', one1]]);
    bad[bad.indexOf(one1) + 2000] ^= 1;
    const badZip = path.join(root, 'bad.zip');
    fs.writeFileSync(badZip, bad);
    const m = await start(mend, [badZip, zipOf('mend.zip', good)]);
    const damaged = (await restore(m.port, m.tokens[0])).last;
    expect(damaged.failed === 1 && fs.readFileSync(at('short1.jpg')).equals(cut1), `a damaged photo in the backup: ${JSON.stringify(damaged)}`);
    const { last } = await restore(m.port, m.tokens[1]);
    expect(last.end && last.failed === 0 && [...last.mended].sort().join() === 'short1.jpg,short2.mp4', `restoring over files cut short: ${JSON.stringify(last)}`);
    expect(fs.readFileSync(at('short1.jpg')).equals(one1) && fs.readFileSync(at('short2.mp4')).equals(big), 'a file cut short was not mended by the backup');
    expect(fs.readFileSync(at('longer.jpg')).equals(three3), 'a copy cut short in the backup replaced a whole file');
    expect(fs.readFileSync(at('absent.jpg')).equals(two2) && fs.readFileSync(at('same01.jpg')).equals(two2), 'the other photos are not as they should be');
  } finally {
    for (const c of servers) c.kill();
    await new Promise((r) => setTimeout(r, 200));
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

// ---------- the timeline file is gone or damaged, and something shows there was one ----------
const D = () => require('./library-db.cjs');
const mems = (n) => Array.from({ length: n }, (_, i) => ({ id: `ev${i}`, title: `Made-up memory ${i + 1}`, start: `200${i}-05-01`, layerId: 'l1' }));
const lifeOf = (stamp, n, more = {}) => ({ version: 1, updatedAt: stamp, layers: [{ id: 'l1', name: 'Life', color: '#4f86e8', kind: 'moment' }], events: mems(n), people: [], ...more });
const dayName = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const printOf = (file) => { try { return require('crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex'); } catch { return ''; } };
async function lost() {
  const { startServer: serve, request, putTimeline, savedFile, seedDir, tmpDir, rm } = D();
  const today = `allmylife-${dayName()}.json`;
  const kept = (dir) => fs.readdirSync(path.join(dir, 'backups')).filter((n) => /kept/.test(n));
  const read = (dir, n) => fs.readFileSync(path.join(dir, n), 'utf8');
  const ask = async (s) => JSON.parse((await request(s.port, 'GET', '/api/lost')).body);
  // (A choice names the state it was offered for, as the page does.)
  const post = async (s, body, state) => request(s.port, 'POST', '/api/lost', { body: JSON.stringify({ state: state === undefined ? (await ask(s)).state : state, print: body.use && printOf(path.join(dir, 'backups', body.use)), ...body }), headers: { 'Content-Type': 'application/json' } });
  let dir, s;
  const at = (n) => path.join(dir, n);
  const ways = { missing: null, null: 'null', false: 'false', zero: '0', empty: '{}', 'cut short': JSON.stringify(lifeOf('x', 3)).slice(0, 90), 'zero bytes': '' };
  for (const [what, text] of Object.entries(ways)) {
    dir = tmpDir('lost');
    s = null;
    try {
      s = await serve(dir);
      expect((await putTimeline(s.port, lifeOf('one', 3), '')).status === 200, 'the first save of a true first start failed');
      await s.stop();
      const whole = read(dir, 'allmylife.json');
      if (text === null) fs.unlinkSync(at('allmylife.json'));
      else fs.writeFileSync(at('allmylife.json'), text);
      s = await serve(dir);
      const got = await request(s.port, 'GET', '/api/data');
      expect(got.status === (text === null ? 410 : 200), `${what}: loading answered ${got.status}`);
      // What a window saves that never had a timeline, also as it closes.
      const blank = await putTimeline(s.port, lifeOf('blank', 0), '');
      const beacon = await request(s.port, 'POST', '/api/data?base=', { body: JSON.stringify(lifeOf('blank', 0)), headers: { 'Content-Type': 'application/json' } });
      expect(blank.status === 503 && beacon.status === 503 && /missing or damaged/.test(blank.body), `${what}: an empty timeline was saved over it (${blank.status}, ${beacon.status})`);
      expect(read(dir, `backups/${today}`) === whole, `${what}: today's daily copy was replaced`);
      const l = await ask(s);
      expect(l.why === (text === null ? 'missing' : 'damaged') && l.copy && l.copy.name === today && l.copy.memories === 3, `${what}: offered ${JSON.stringify(l)}`);
      expect((await post(s, { use: '../allmylife.json' })).status === 400 && (await post(s, { use: 'nothere.json' })).status === 404, `${what}: a copy that isn't one was taken`);
      expect((await post(s, { use: today })).status === 200 && read(dir, 'allmylife.json') === whole, `${what}: the copy was not put back as it was`);
      expect((await ask(s)).why === '' && (await putTimeline(s.port, lifeOf('two', 4), 'one')).status === 200, `${what}: saving did not go on after it`);
      expect(text === null || fs.readdirSync(at('backups')).some((n) => /^allmylife-damaged-/.test(n) && read(dir, `backups/${n}`) === text), `${what}: the damaged file was not kept`);
    } finally {
      if (s) await s.stop();
      rm(dir);
    }
  }
  // Starting empty all the same: nothing that was there is lost. And a backup restored over it keeps today's copy too.
  for (const how of ['empty', 'backup']) {
    dir = tmpDir('lost');
    try {
      fs.mkdirSync(at('backups'));
      const whole = JSON.stringify(lifeOf('one', 3));
      fs.writeFileSync(at(`backups/${today}`), whole);
      fs.writeFileSync(at('undo-history.json'), JSON.stringify({ version: 1, stamp: 'one', past: [], future: [] }));
      s = await serve(dir);
      if (how === 'empty') {
        expect((await post(s, { empty: true })).status === 200 && (await request(s.port, 'GET', '/api/data')).status === 204, 'starting empty did not work');
        // It is there from then on: after a new start too, and for a window that still has the old one.
        await s.stop();
        s = await serve(dir);
        const load = await request(s.port, 'GET', '/api/data');
        const base = load.headers['x-allmylife-base'];
        expect(load.status === 204 && base && (await ask(s)).why === '', `the empty timeline after a new start: ${load.status}, ${JSON.stringify(await ask(s))}`);
        for (const old of ['one', '']) expect((await putTimeline(s.port, lifeOf('old', 3), old)).status === 409, 'a window with the old timeline saved it over the empty one');
        expect((await putTimeline(s.port, lifeOf('new', 0), base, { 'X-AllMyLife-Print': load.headers['x-allmylife-print'] })).status === 200, 'the first save after starting empty failed');
        expect(!fs.existsSync(at('undo-history.json')) && fs.readdirSync(at('backups')).some((n) => /undo-history\.json$/.test(n)), 'the Undo history was not kept');
      } else expect((await putTimeline(s.port, lifeOf('b', 1), '', { 'X-AllMyLife-Force': '1', 'X-AllMyLife-Restore': 'none' })).status === 200, 'a backup could not be restored');
      expect(kept(dir).length === 1 && read(dir, `backups/${kept(dir)[0]}`) === whole, `${how}: today's copy was not kept: ${fs.readdirSync(at('backups'))}`);
      expect(savedFile(dir).updatedAt === (how === 'empty' ? 'new' : 'b'), `${how}: the wrong timeline is there`);
    } finally {
      await s.stop();
      rm(dir);
    }
  }
  // Its library goes on with the copy, with every change in it; starting empty leaves it as it is.
  for (const how of ['copy', 'empty']) {
    dir = seedDir('lost');
    try {
      s = await serve(dir);
      const lib = async () => { const r = await request(s.port, 'GET', '/api/library'); const j = JSON.parse(r.body); return { ...j, state: r.headers['x-allmylife-library'] || j.state }; };
      const { libraryId } = await lib();
      expect((await D().stageHttp(s.port, 'c1', [['set', 'pa000001', 'caption', 'Kept']])).ok, 'the change was not staged');
      const tl = savedFile(dir);
      expect((await putTimeline(s.port, { ...tl, updatedAt: 'with', libraryId, libCommits: ['c1'] }, tl.updatedAt)).status === 200, 'the save failed');
      await s.stop();
      fs.unlinkSync(at('allmylife.json'));
      s = await serve(dir);
      expect((await post(s, how === 'copy' ? { use: today } : { empty: true })).status === 200, `${how}: the choice was not taken`);
      const now = await lib();
      expect(now.state === 'on' && now.libraryId === libraryId && D().readDb(dir).items.pa000001.caption === 'Kept', `${how}: the library is “${now.state}”, or lost a change`);
      expect((await putTimeline(s.port, how === 'copy' ? { ...savedFile(dir), updatedAt: 'on' } : lifeOf('on', 0), how === 'copy' ? 'with' : savedFile(dir).updatedAt)).status === 200, `${how}: saving did not go on`);
    } finally {
      await s.stop();
      rm(dir);
    }
  }
  // What else shows there was one: an Undo history, a photo, a library with something in it. A folder with nothing is a first
  // start, also when photos come before the first save (a backup restored into it), and after a library that is still empty.
  for (const what of ['history', 'photo', 'library', 'nothing']) {
    dir = what === 'library' ? seedDir('lost') : tmpDir('lost');
    try {
      if (what === 'library') {
        s = await serve(dir); // (the library is made)
        await s.stop();
        for (const n of ['allmylife.json', 'photos', 'backups', 'undo-history.json']) fs.rmSync(at(n), { recursive: true, force: true });
      }
      if (what === 'history') fs.writeFileSync(at('undo-history.json'), '{}');
      if (what === 'photo') {
        fs.mkdirSync(at('photos'));
        fs.writeFileSync(at('photos/pa000001.jpg'), 'made up');
      }
      s = await serve(dir);
      const first = what === 'nothing';
      const status = (await request(s.port, 'GET', '/api/data')).status;
      expect(status === (first ? 204 : 410), `only ${what}: loading answered ${status}`);
      if (first) {
        await s.stop();
        s = await serve(dir);
        expect((await request(s.port, 'GET', '/api/data')).status === 204, 'a second start before anything was saved is not a first start any more');
        expect((await request(s.port, 'PUT', '/api/photos/pa000001.jpg', { body: 'made up', headers: { 'Content-Type': 'image/jpeg' } })).status === 200, 'the photo was not stored');
        expect((await request(s.port, 'GET', '/api/data')).status === 204, 'a photo stored before the first save made it a lost timeline');
      }
      const r = await putTimeline(s.port, lifeOf('n', 0), '');
      expect(r.status === (first ? 200 : 503), `only ${what}: an empty timeline's save answered ${r.status}`);
    } finally {
      await s.stop();
      rm(dir);
    }
  }
  // The page: the offer, and each way out of it.
  const browser = require('./browser.cjs');
  const shot = process.env.ALLMYLIFE_SHOTS;
  dir = tmpDir('lost-page');
  let b;
  const text = () => b.ev(`document.querySelector('#modal').hidden ? '' : document.querySelector('#modal').innerText`);
  const click = (sel) => b.ev(`document.querySelector(${JSON.stringify(sel)}).click(); 1`);
  const said = (re) => b.waitFor(`${re}.test(document.querySelector('#modal').hidden ? '' : document.querySelector('#modal').innerText)`, 10000).catch(async () => { throw new Error(`the page says “${await text()}”, not ${re}`); });
  try {
    fs.mkdirSync(at('backups'));
    fs.writeFileSync(at(`backups/${today}`), JSON.stringify(lifeOf('one', 3)));
    b = await browser.open({ dataDir: dir, width: 1200, height: 800 });
    await said(/file is missing[\s\S]*Saving is paused[\s\S]*nothing changes until you choose[\s\S]*3 memories/);
    if (shot) await b.shot(path.join(shot, 'lost-missing.png'));
    await browser.sleep(1500);
    expect(!fs.existsSync(at('allmylife.json')) && !/Welcome/.test(await text()), 'something was saved before a choice was made');
    await click('[data-lost-empty]');
    await said(/Start with an empty timeline\?/);
    expect(await b.ev(`document.activeElement.hasAttribute('data-no')`), 'Enter would start with an empty timeline');
    await click('[data-no]');
    await b.waitFor(`!!document.querySelector('[data-lost-empty]')`, 8000).catch(() => { throw new Error('the window with the choices did not come back'); });
    await click('[data-lost-copy]');
    // (All three are back. How many of them fit in the row without a “+1 more” depends on its height.)
    await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.data().events.length === 3 && !!document.querySelector('#lanes [data-ev]')`, 15000).catch(async () => { throw new Error(`the copy did not open: ${await text()}`); });
    await b.close();
    b = null;
    // No copy, and a file that is no timeline.
    fs.rmSync(at('backups'), { recursive: true, force: true });
    fs.writeFileSync(at('allmylife.json'), 'null');
    b = await browser.open({ dataDir: dir, width: 1200, height: 800 });
    await said(/is damaged[\s\S]*no copy in the backups folder that can be used/);
    if (shot) await b.shot(path.join(shot, 'lost-damaged.png'));
    expect(!(await b.ev(`!!document.querySelector('[data-lost-copy]')`)) && read(dir, 'allmylife.json') === 'null', 'a copy was offered that is not there, or the file was written over');
    await click('[data-lost-empty]');
    await said(/Start with an empty timeline\?/);
    if (shot) await b.shot(path.join(shot, 'lost-empty.png'));
    await click('[data-yes]');
    await said(/Welcome/);
    await b.close();
    b = null;
    // A backup: saying no brings the choices back; saying yes puts it there.
    fs.writeFileSync(at('allmylife.json'), '{}');
    b = await browser.open({ dataDir: dir, width: 1200, height: 800 });
    const pick = () => b.ev(`(() => { const t = new DataTransfer(); t.items.add(new File([${JSON.stringify(JSON.stringify(lifeOf('b', 5)))}], 'made-up.json')); const i = document.querySelector('#importFile'); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await said(/is damaged/);
    await pick();
    await said(/Replace your timeline with this backup/);
    await click('[data-no]');
    await said(/is damaged[\s\S]*nothing changes until you choose/);
    await pick();
    await said(/Replace your timeline with this backup/);
    await click('[data-yes]');
    await b.waitFor(`document.querySelectorAll('#lanes [data-ev]').length === 5`, 10000).catch(async () => { throw new Error(`the backup was not restored: ${await text()}`); });
    await D().waitFor(() => (D().savedFile(dir) || { events: [] }).events.length === 5, 'the restored backup was not saved', 10000);
  } finally {
    if (b) await b.close();
    rm(dir);
  }
  await lostRule();
}

// While it is lost: only a choice that names what was there when it was offered goes in its place, and nothing that is left of it goes.
async function lostRule() {
  const { startServer: serve, request, putTimeline, savedFile, seedDir, tmpDir, rm, stageHttp, readDb } = D();
  const today = `allmylife-${dayName()}.json`;
  const ask = async (s) => JSON.parse((await request(s.port, 'GET', '/api/lost')).body);
  const post = (s, body) => request(s.port, 'POST', '/api/lost', { body: JSON.stringify({ print: body.use && printOf(at(`backups/${body.use}`)), ...body }), headers: { 'Content-Type': 'application/json' } });
  const load = async (s) => (await request(s.port, 'GET', '/api/data')).status;
  const chose = (state) => ({ 'X-AllMyLife-Force': '1', 'X-AllMyLife-Restore': state });
  const servers = [];
  const dirs = [];
  let dir;
  const at = (n) => path.join(dir, n);
  const text = (n) => fs.readFileSync(at(n), 'utf8');
  const start = async (more) => {
    const s = await serve(dir, more);
    servers.push(s);
    return s;
  };
  const next = async (made) => {
    for (const s of servers.splice(0)) await s.stop();
    if (made) dirs.push((dir = made));
  };
  const backups = (re) => fs.readdirSync(at('backups')).filter((n) => re.test(n));
  try {
    // The browser version, too, first settles what a move left half done in the folder; when it can't, it opens nothing there.
    await next(tmpDir('lost-settle'));
    const tick = path.join(dir, 'tick.cjs');
    for (const fails of [true, false]) {
      fs.writeFileSync(tick, `const fs = require('fs'); require(${JSON.stringify(path.join(__dirname, '..', 'electron', 'storage.cjs'))}).settle = async (dir) => { fs.writeFileSync(${JSON.stringify(at('settled.txt'))}, dir + ' ' + fs.existsSync(${JSON.stringify(at('library.db'))})); if (${fails}) throw new Error('Half of a move is still there.'); };`);
      const why = await serve(dir, { tick }).then((s) => (servers.push(s), ''), (err) => err.message);
      expect(fs.existsSync(at('settled.txt')) && text('settled.txt') === `${dir} false`, 'the folder was opened before what a move left there was settled');
      expect(fails ? /can’t start now\. Half of a move is still there/.test(why) && !fs.existsSync(at('library.db')) : why === '', `settling ${fails ? 'failed' : 'worked'}, and the start says “${why}”`);
    }

    // One AllMyLife looks into an empty folder. A second one saves a timeline there, and that file goes: no first start any more.
    await next(tmpDir('lost-two'));
    const one = await start();
    expect((await load(one)) === 204, 'an empty folder is no first start');
    const two = await start();
    expect((await putTimeline(two.port, lifeOf('theirs', 3), '')).status === 200, 'the second AllMyLife could not save');
    const whole = text(`backups/${today}`);
    fs.unlinkSync(at('allmylife.json'));
    expect((await load(one)) === 410, 'a timeline another AllMyLife saved, and that is gone, was a first start');
    expect((await putTimeline(one.port, lifeOf('blank', 0), '')).status === 503 && text(`backups/${today}`) === whole, 'an empty timeline went over the other one’s daily copy');
    // Start empty is for what was there then: what another one saved since, and lost, asks again.
    expect((await post(one, { empty: true, state: 'none' })).status === 200 && (await load(one)) === 204, 'starting empty did not work');
    expect((await putTimeline(two.port, lifeOf('later', 4), 'theirs')).status === 409, 'the old timeline went over the empty one unasked');
    expect((await putTimeline(two.port, lifeOf('later', 4), 'theirs', { 'X-AllMyLife-Force': '1' })).status === 200, 'the second one could not go on');
    fs.unlinkSync(at('allmylife.json'));
    expect((await load(one)) === 410 && (await putTimeline(one.port, lifeOf('blank', 0), '')).status === 503, 'Start empty still counted for a timeline that was saved after it');

    // A choice names the state it was offered for: another window's comes first, or the file is another one by then.
    for (const what of ['missing', 'damaged', 'back']) {
      await next(tmpDir('lost-choice'));
      fs.mkdirSync(at('backups'));
      fs.writeFileSync(at(`backups/${today}`), JSON.stringify(lifeOf('one', 3)));
      fs.writeFileSync(at('undo-history.json'), JSON.stringify({ version: 1, stamp: 'one', past: [], future: [] }));
      if (what !== 'missing') fs.writeFileSync(at('allmylife.json'), '{"half":');
      const s = await start();
      const { state } = await ask(s);
      expect(state === (what === 'missing' ? 'none' : require('crypto').createHash('sha256').update('{"half":').digest('hex')), `${what}: the state is “${state}”`);
      for (const [no, more] of [['nothing', { 'X-AllMyLife-Force': '1' }], ['what an older page names', chose('1')], ['another state', chose('f'.repeat(64))]]) {
        const r = await putTimeline(s.port, lifeOf('b', 1), '', more);
        expect(r.status !== 200 && text(`backups/${today}`) === JSON.stringify(lifeOf('one', 3)), `${what}: a save that names ${no} answered ${r.status}`);
      }
      expect((await post(s, { empty: true })).status === 409 && (await post(s, { use: today, state: 'x' })).status === 409, `${what}: a choice that names no state, or another, was taken`);
      if (what === 'back') {
        // The sync program brings the good one back while the question is open.
        const good = JSON.stringify(lifeOf('synced', 5));
        fs.writeFileSync(at('allmylife.json'), good);
        expect((await putTimeline(s.port, lifeOf('b', 1), '', chose(state))).status === 409 && (await post(s, { empty: true, state })).status === 409 && text('allmylife.json') === good, 'a good timeline that came back was written over');
        continue;
      }
      // Two windows, each with a backup of its own: the first is taken, sent again too, and the second isn't.
      const first = lifeOf('first', 2);
      expect((await putTimeline(s.port, first, '', chose(state))).status === 200, `${what}: a backup was not taken`);
      expect((await putTimeline(s.port, first, '', chose(state))).status === 200, `${what}: the same save, sent again because its answer got lost, was refused`);
      const daily = text(`backups/${today}`);
      expect((await putTimeline(s.port, lifeOf('second', 1), '', chose(state))).status === 409 && savedFile(dir).updatedAt === 'first' && text(`backups/${today}`) === daily, `${what}: the second window’s backup went over the first one’s`);
      // …and all that was left is kept: the damaged file, today's copy and the Undo history.
      const kept = [backups(/^allmylife-damaged-/), backups(/-kept-/), backups(/undo-history\.json$/)];
      expect(kept[0].length === (what === 'damaged' ? 1 : 0) && kept[1].length === 1 && kept[2].length === 1, `${what}: kept ${JSON.stringify(kept)}`);
      expect(!kept[0].length || text(`backups/${kept[0][0]}`) === '{"half":', `${what}: the damaged file was not kept as it was`);
      expect(JSON.parse(text(`backups/${kept[1][0]}`)).updatedAt === 'one' && JSON.parse(text(`backups/${kept[2][0]}`)).stamp === 'one', `${what}: what was kept is not what was there`);
    }

    // The file goes while windows are open: the one that has the last version goes on; one that is behind is asked, and what it keeps
    // names the state too.
    for (const how of ['missing', 'damaged']) {
      await next(tmpDir('lost-open'));
      let s = await start();
      expect((await putTimeline(s.port, lifeOf('v1', 2), '')).status === 200 && (await putTimeline(s.port, lifeOf('v2', 3), 'v1')).status === 200, 'the saves failed');
      const lose = () => (how === 'missing' ? fs.unlinkSync(at('allmylife.json')) : fs.writeFileSync(at('allmylife.json'), ''));
      lose();
      if (how === 'missing') s = (await next(), await start()); // (also when this server never saw it)
      const daily = text(`backups/${today}`);
      const behind = await putTimeline(s.port, lifeOf('old', 2), 'v1');
      expect(behind.status === 409 && behind.headers['x-allmylife-lost'] === (how === 'missing' ? 'none' : require('crypto').createHash('sha256').update('').digest('hex')) && text(`backups/${today}`) === daily, `${how}: a window that is behind answered ${behind.status}, ${behind.headers['x-allmylife-lost']}`);
      expect((await putTimeline(s.port, lifeOf('v3', 4), 'v2')).status === 200 && !backups(/-kept-/).length, `${how}: the window with the last version did not go on`);
      lose();
      expect((await putTimeline(s.port, lifeOf('old', 2), 'v1', chose(behind.headers['x-allmylife-lost']))).status === 200 && backups(/-kept-/).length === 1 && JSON.parse(text(`backups/${backups(/-kept-/)[0]}`)).updatedAt === 'v3', `${how}: this window’s version, kept, went over the newer daily copy`);
    }

    // It is known by its bytes too: a save of library changes only keeps the stamp, and a window from before it is behind. And one that
    // was there is missing once it goes, also when it left nothing else (no daily copy could be made).
    await next(tmpDir('lost-bytes'));
    {
      const s = await start();
      const print = async (...a) => JSON.parse((await putTimeline(s.port, ...a)).body).print;
      const first = await print(lifeOf('v', 2), '');
      const second = await print(lifeOf('v', 3), 'v');
      fs.unlinkSync(at('allmylife.json'));
      const daily = text(`backups/${today}`);
      expect((await putTimeline(s.port, lifeOf('w', 2), 'v', { 'X-AllMyLife-Print': first })).status === 409 && text(`backups/${today}`) === daily, 'a window from before the last save, with the same stamp, went over the daily copy');
      expect((await putTimeline(s.port, lifeOf('w', 4), 'v', { 'X-AllMyLife-Print': second })).status === 200, 'the window with the last version did not go on');
      fs.unlinkSync(at('allmylife.json'));
      fs.rmSync(at('backups'), { recursive: true });
      expect((await load(s)) === 410 && (await putTimeline(s.port, lifeOf('blank', 0), '')).status === 503, 'a timeline that was there, and left nothing, was a first start');
    }

    // The copy that is taken is the one that was shown: a sync program can have put another under its name.
    await next(tmpDir('lost-shown'));
    {
      fs.mkdirSync(at('backups'));
      fs.writeFileSync(at(`backups/${today}`), JSON.stringify(lifeOf('one', 3)));
      const s = await start();
      const { state, copy } = await ask(s);
      fs.writeFileSync(at(`backups/${today}`), JSON.stringify(lifeOf('two', 1)));
      expect((await post(s, { use: today, state, print: copy.print })).status === 409 && !fs.existsSync(at('allmylife.json')), 'another copy than the one that was shown was taken');
      // A closing window's save says what it was chosen for, as any other.
      const closing = (q) => request(s.port, 'POST', `/api/data?base=&pending=0${q}`, { body: JSON.stringify(lifeOf('b', 1)), headers: { 'Content-Type': 'application/json' } });
      expect((await closing('')).status === 503 && (await closing(`&force=1&restore=${state}`)).status === 200 && savedFile(dir).updatedAt === 'b', 'a backup chosen for a missing timeline was lost with its window');
    }

    // Only an Undo history is left, and no backups folder: Start empty keeps it, and works.
    await next(tmpDir('lost-history'));
    fs.writeFileSync(at('undo-history.json'), JSON.stringify({ version: 1, stamp: 'one', past: [], future: [] }));
    let s = await start();
    const r = await post(s, { empty: true, state: 'none' });
    expect(r.status === 200 && (await load(s)) === 204 && backups(/undo-history\.json$/).length === 1 && !fs.existsSync(at('undo-history.json')), `Start empty with only an Undo history answered ${r.status} ${r.body}`);

    // The copy that is offered is the one that was saved last, whatever its name; an empty one only when no other is whole.
    await next(tmpDir('lost-newest'));
    fs.mkdirSync(at('backups'));
    const copy = (name, stamp, n, body) => {
      fs.writeFileSync(at(`backups/${name}`), body || JSON.stringify(lifeOf(stamp, n)));
      fs.utimesSync(at(`backups/${name}`), new Date(stamp), new Date(stamp));
    };
    copy('allmylife-2026-03-01.json', '2026-03-01T12:00:00.000Z', 2);
    copy('allmylife-2026-05-01-kept-12345678.json', '2026-05-01T12:00:00.000Z', 4);
    copy('allmylife-2026-06-01.json', '2026-06-01T12:00:00.000Z', 0);
    copy('allmylife-2026-06-02.json', '2026-06-02T12:00:00.000Z', 9, '{"cut');
    copy('before-3.0.0-allmylife.json', '2026-04-01T12:00:00.000Z', 3);
    // (Whatever the drive says of its age: a sync program put it there with another one.)
    fs.utimesSync(at('backups/allmylife-2026-05-01-kept-12345678.json'), new Date('2026-01-01'), new Date('2026-01-01'));
    s = await start();
    const offer = (await ask(s)).copy;
    expect(offer && offer.name === 'allmylife-2026-05-01-kept-12345678.json' && offer.memories === 4 && offer.at === Date.parse('2026-05-01T12:00:00.000Z'), `the copy that is offered: ${JSON.stringify(offer)}`);

    // A copy that a sync program named its own way is taken too, but not while a window is restoring a backup.
    copy('allmylife-2026-07-01 (Ali’s conflicted copy).json', '2026-07-01T12:00:00.000Z', 5);
    const named = await ask(s);
    expect(/conflicted/.test(named.copy.name), `offered: ${JSON.stringify(named.copy)}`);
    const turn = await new Promise((done, no) => { const q = require('http').request({ host: '127.0.0.1', port: s.port, method: 'POST', path: '/api/library/restoring?turn', headers: { Host: `localhost:${s.port}` } }, (x) => { x.on('error', () => {}); done({ status: x.statusCode, go: () => q.destroy() }); }); q.on('error', no); q.end(); });
    const no = await post(s, { use: named.copy.name, state: 'none' });
    expect(turn.status === 200 && no.status === 423 && !fs.existsSync(at('allmylife.json')), `a copy put back during a restore: ${turn.status}, ${no.status} ${no.body}`);
    turn.go();
    await new Promise((x) => setTimeout(x, 500));
    const yes = await post(s, { use: named.copy.name, state: 'none' });
    expect(yes.status === 200 && savedFile(dir).events.length === 5, `a copy with a name of its own answered ${yes.status} ${yes.body}`);

    // Start empty: a daily copy that was offered stays, however many days the empty one is saved after it.
    await next(tmpDir('lost-offered'));
    fs.mkdirSync(at('backups'));
    copy('allmylife-2026-06-01.json', '2026-06-01T12:00:00.000Z', 6);
    s = await start();
    expect((await post(s, { empty: true, state: 'none' })).status === 200, 'Start empty failed');
    const stays = backups(/^allmylife-2026-06-01-kept-/);
    expect(stays.length === 1 && JSON.parse(fs.readFileSync(at(`backups/${stays[0]}`), 'utf8')).events.length === 6, `the copy that was offered isn't kept for good: ${fs.readdirSync(at('backups'))}`);

    // A library change that was saved, and couldn't be settled in the library before the timeline went: the daily copy has it.
    await next(seedDir('lost-prepared'));
    const word = `${dir}-fails.txt`;
    s = await start({ env: { ALLMYLIFE_TEST_SWAP: word } });
    const { libraryId } = JSON.parse((await request(s.port, 'GET', '/api/library')).body);
    expect((await stageHttp(s.port, 'c1', [['set', 'pa000001', 'caption', 'Saved with it']])).ok, 'the change was not staged');
    fs.writeFileSync(word, 'done');
    const tl = savedFile(dir);
    expect((await putTimeline(s.port, { ...tl, updatedAt: 'with', libraryId, libCommits: ['c1'] }, tl.updatedAt, { 'X-AllMyLife-Pending': '1' })).status === 200, 'the save failed');
    fs.rmSync(word);
    await next();
    fs.unlinkSync(at('allmylife.json'));
    s = await start();
    expect((await load(s)) === 410 && readDb(dir).items.pa000001.caption === 'Saved with it', 'a saved change was taken back while the timeline is missing');
    expect((await post(s, { use: today, state: 'none' })).status === 200, 'the copy was not taken');
    const db = readDb(dir);
    expect(db.items.pa000001.caption === 'Saved with it' && !db.staged.includes('c1'), `after the copy: “${db.items.pa000001.caption}”, waiting: ${db.staged}`);
  } finally {
    await next().catch(() => {});
    for (const d of dirs) rm(d);
  }

  // The page: a bare daily copy picked as the backup, in the window that says the timeline is damaged. Its pictures and its library
  // come with it, and nothing brings the empty stand-in back.
  dir = seedDir('lost-bare');
  let b;
  try {
    b = await require('./browser.cjs').open({ dataDir: dir, width: 1200, height: 800 });
    await b.waitFor('window.__allmylifeUndo && __allmylifeUndo.pics.state().on', 30000);
    await b.ev('__allmylifeUndo.save()');
    await b.close();
    b = null;
    const good = savedFile(dir);
    const shown = good.events.filter((e) => e.items && e.items.length).length;
    expect(shown && good.libraryId, 'the made-up timeline has no pictures in its library');
    fs.writeFileSync(path.join(dir, 'allmylife.json'), '{}');
    b = await require('./browser.cjs').open({ dataDir: dir, width: 1200, height: 800 });
    const said = (re) => b.waitFor(`${re}.test(document.querySelector('#modal').hidden ? '' : document.querySelector('#modal').innerText)`, 15000).catch(async () => { throw new Error(`the page says “${await b.ev(`document.querySelector('#modal').innerText`)}”, not ${re}`); });
    await said(/is damaged/);
    await b.ev(`(() => { const t = new DataTransfer(); t.items.add(new File([${JSON.stringify(JSON.stringify(good))}], 'allmylife-2026-01-01.json')); const i = document.querySelector('#importFile'); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await said(/The backup’s [\s\S]*will become your timeline[\s\S]*damaged file is kept in the backups folder[\s\S]*no Undo/);
    expect(!(await b.ev(`/may be missing|undo right after/.test(document.querySelector('#modal').innerText)`)), 'the question warns of a library that is there, or promises an Undo');
    if (process.env.ALLMYLIFE_SHOTS) await b.shot(path.join(process.env.ALLMYLIFE_SHOTS, 'lost-bare.png'));
    await b.ev(`document.querySelector('#modal [data-yes]').click(); 1`);
    await b.waitFor(`/Backup restored/.test(document.querySelector('#toast').innerText)`, 15000);
    expect(!(await b.ev(`/Undo/.test(document.querySelector('#toast').innerText)`)), 'Undo is offered, and would bring back an empty timeline');
    await b.ev('__allmylifeUndo.save()');
    const now = savedFile(dir);
    expect(now.libraryId === good.libraryId && now.events.filter((e) => e.items && e.items.length).length === shown && (now.keptPhotos || []).length === (good.keptPhotos || []).length, `the restored timeline lost its library: ${JSON.stringify([now.libraryId, now.keptPhotos])}`);
    expect(await b.ev(`__allmylifeUndo.pics.state().on && __allmylifeUndo.lib.state().loaded`), 'its pictures can’t be shown');
    await b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)');
    expect((await b.ev('__allmylifeUndo.data().events.length')) === good.events.length, 'Undo brought the empty timeline back');
  } finally {
    if (b) await b.close();
    rm(dir);
  }
}

// ---------- a save says it is saved only when all of it is ----------
async function carried() {
  const { startServer: serve, request, putTimeline, savedFile, seedDir, readDb, stageHttp, rm } = D();
  const dir = seedDir('carried');
  const word = `${dir}-fails.txt`;
  const env = { ALLMYLIFE_TEST_SWAP: word };
  let s;
  const caption = (id) => readDb(dir).items[id].caption;
  const die = async () => {
    await request(s.port, 'POST', '/api/library/test', { body: JSON.stringify({ op: 'die' }) }).catch(() => null);
  };
  try {
    s = await serve(dir, { env });
    const libraryId = JSON.parse((await request(s.port, 'GET', '/api/library')).body).libraryId;
    let tl = savedFile(dir);
    const save = async (stamp, ids, more = {}) => {
      const body = { ...tl, updatedAt: stamp, libraryId, libCommits: ids };
      const r = await putTimeline(s.port, body, tl.updatedAt, more);
      if (r.status === 200) tl = body;
      return r;
    };
    // More than 500 library changes in one save (minutes of work while saving failed): every one of them goes in.
    const many = Array.from({ length: 505 }, (_, i) => `many${i}`);
    for (const [i, id] of many.entries()) expect((await stageHttp(s.port, id, i ? [['tag', 'pa000002', `t${i}`, true]] : [['set', 'pa000001', 'caption', 'The first of many']])).ok, `${id} was not staged`);
    expect((await save('many', many, { 'X-AllMyLife-Pending': '505' })).status === 200, 'a save with 505 library changes failed');
    expect(caption('pa000001') === 'The first of many', 'a save with more than 500 library changes was called saved, and its first ones were left out');
    // The library's worker ends by itself: it is started again, and the change goes in with the save.
    expect((await stageHttp(s.port, 'after1', [['set', 'pa000001', 'caption', 'After it stopped']])).ok, 'the change was not staged');
    await die();
    const r1 = await save('again', ['after1'], { 'X-AllMyLife-Pending': '1' });
    expect(r1.status === 200 && caption('pa000001') === 'After it stopped', `the library stopped by itself: the save answered ${r1.status}, and the caption is “${caption('pa000001')}”`);
    // It can't be started again: not saved, from this page and from one that is older. Then it can.
    expect((await stageHttp(s.port, 'after2', [['set', 'pa000001', 'caption', 'Sent twice']])).ok, 'the change was not staged after a restart');
    fs.writeFileSync(word, 'open');
    await die();
    const off = JSON.parse((await request(s.port, 'GET', '/api/library')).body);
    expect(off.state === 'off', `a library that stopped says it is “${off.state}”`);
    for (const more of [{ 'X-AllMyLife-Pending': '1' }, {}]) {
      const no = await save('never', ['after1', 'after2'], more);
      expect(no.status === 503 && /Personal Media Library/.test(no.body), `a save without its library change answered ${no.status} ${no.body}`);
    }
    expect(savedFile(dir).updatedAt === 'again', 'the timeline was written without its library change');
    // …nor one that says it carries a change and doesn't name it; nor, with the library there again, one that nobody knows.
    const unnamed = await save('never', [], { 'X-AllMyLife-Pending': '1' });
    expect(unnamed.status === 503 && savedFile(dir).updatedAt === 'again', `a save that names none of its library changes answered ${unnamed.status}`);
    expect((await save('without', ['after1'], { 'X-AllMyLife-Pending': '0' })).status === 200, 'a save that carries no new library change must go on');
    fs.writeFileSync(word, '');
    expect((await save('twice', ['after1', 'after2'], { 'X-AllMyLife-Pending': '1' })).status === 200 && caption('pa000001') === 'Sent twice', 'the library change was not saved once the library was back');
    const unknown = await save('never', ['after1', 'after2', 'nobody1'], { 'X-AllMyLife-Pending': '1' });
    const unnamed2 = await save('never', [], { 'X-AllMyLife-Pending': '1' });
    expect(unknown.status === 409 && unnamed2.status === 503 && savedFile(dir).updatedAt === 'twice', `a save with a library change nobody knows answered ${unknown.status}, one that names none ${unnamed2.status}`);

    // Another program changes the file and leaves its time stamp: the page's version doesn't go over it.
    const get = await request(s.port, 'GET', '/api/data');
    const print = get.headers['x-allmylife-print'];
    expect(print === require('crypto').createHash('sha256').update(fs.readFileSync(path.join(dir, 'allmylife.json'))).digest('hex'), `loading says the bytes are “${print}”`);
    const next = await save('mine', ['after1', 'after2'], { 'X-AllMyLife-Print': print });
    const mine = JSON.parse(next.body).print;
    expect(next.status === 200 && mine === require('crypto').createHash('sha256').update(fs.readFileSync(path.join(dir, 'allmylife.json'))).digest('hex'), 'a save does not say which bytes it wrote');
    const theirs = JSON.stringify({ ...tl, title: 'Changed by a sync program' });
    fs.writeFileSync(path.join(dir, 'allmylife.json'), theirs);
    const over = await save('over', ['after1', 'after2'], { 'X-AllMyLife-Print': mine });
    const closing = await request(s.port, 'POST', `/api/data?base=mine&print=${mine}&pending=0`, { body: JSON.stringify({ ...tl, updatedAt: 'over' }), headers: { 'Content-Type': 'application/json' } });
    expect(over.status === 409 && closing.status === 409 && fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8') === theirs, `a file changed by another program was written over (${over.status}, ${closing.status})`);
    // A page that closes while a save is on its way names that one too, and doesn't know its bytes yet. The server does.
    const beacon = (q, stamp) => request(s.port, 'POST', `/api/data?${q}&pending=0`, { body: JSON.stringify({ ...tl, updatedAt: stamp }), headers: { 'Content-Type': 'application/json' } });
    const onItsWay = await beacon(`base=older&base=mine&print=${print}`, 'over');
    expect(onItsWay.status === 409 && fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8') === theirs, `a closing page wrote over a file another program changed after its save (${onItsWay.status})`);
    // Nor does an Undo history go with other bytes than those it names; one that names none (an older page's) goes by the stamp.
    const history = (more) => request(s.port, 'PUT', '/api/history', { body: JSON.stringify({ version: 1, stamp: 'mine', ...more, past: [], future: [] }), headers: { 'Content-Type': 'application/json' } });
    const is = require('crypto').createHash('sha256').update(theirs).digest('hex');
    const undo = [(await history({ print: mine })).status, (await history({ print: is })).status, (await history({})).status];
    expect(undo.join() === '409,200,200', `an Undo history for other bytes, these, and none named: ${undo}`);
    expect((await save('over', ['after1', 'after2'])).status === 200, 'an older page, which names no bytes, must save as before');
    expect((await beacon('base=older&base=over&print=x', 'closed')).status === 200, 'a closing page’s save after one that landed was refused');
    // …also when that one changed the library only, and has the stamp of the one before.
    expect((await beacon('base=closed&base=closed&print=x', 'closed2')).status === 200, 'a closing page’s save after one with the same stamp was refused');
    // No timeline there: a change that nobody knows isn't called saved either.
    await s.stop();
    for (const n of ['allmylife.json', 'photos', 'backups', 'undo-history.json']) fs.rmSync(path.join(dir, n), { recursive: true, force: true });
    for (const n of fs.readdirSync(dir)) if (/^library/.test(n)) fs.rmSync(path.join(dir, n), { recursive: true, force: true });
    s = await serve(dir);
    const first = await putTimeline(s.port, { ...lifeOf('first', 1), libCommits: ['nobody2'] }, '', { 'X-AllMyLife-Pending': '1' });
    expect(first.status === 409 && !fs.existsSync(path.join(dir, 'allmylife.json')), `a first save with a library change nobody knows answered ${first.status}`);
  } finally {
    if (s) await s.stop();
    rm(dir);
    fs.rmSync(word, { force: true });
  }

  // The page: a change to a photo is on its way when the library stops and can't be opened. It is never dropped, nor called saved.
  // And the page goes by the bytes it was given: a file changed under its stamp is another version, and an Undo history isn't its.
  const dir3 = seedDir('carried-page');
  const word3 = `${dir3}-fails.txt`;
  const file3 = path.join(dir3, 'allmylife.json');
  let p, s3;
  try {
    s3 = await serve(dir3, { env: { ALLMYLIFE_TEST_SWAP: word3 } });
    const open = async () => {
      p = await require('./browser.cjs').open({ port: s3.port, dataDir: dir3, attach: true, width: 1200, height: 800 });
      await p.waitFor('window.__allmylifeUndo && __allmylifeUndo.pics.state().on && __allmylifeUndo.lib.state().loaded', 30000);
      await p.ev('__allmylifeUndo.save()');
    };
    await open();
    const was = fs.readFileSync(file3, 'utf8');
    // (No save gets through until the library is gone.)
    await p.ev(`(() => { const real = window.fetch; window.__puts = []; window.fetch = async (u, o) => { if (o && o.method === 'PUT' && String(u) === 'api/data') { while (window.__wait) await new Promise((r) => setTimeout(r, 30)); const r = await real(u, o); window.__puts.push([r.status, o.headers['X-AllMyLife-Pending'], (JSON.parse(o.body).libCommits || []).length]); return r; } return real(u, o); }; window.__wait = true; return 1; })()`);
    await p.ev(`__allmylifeUndo.lib.change('Caption', [['set', 'pa000001', 'caption', 'Never dropped']]).then(() => 1)`);
    fs.writeFileSync(word3, 'open');
    await request(s3.port, 'POST', '/api/library/test', { body: JSON.stringify({ op: 'die' }) }).catch(() => null);
    await p.ev('__allmylifeUndo.lib.load(false).then(() => 1)');
    const before = await p.ev('({ ...__allmylifeUndo.lib.state() })');
    expect(before.state === 'off', `the library that stopped is “${before.state}” in the page`);
    await p.ev(`(window.__wait = false, __allmylifeUndo.change((d) => { d.title = 'Later'; }), 1)`);
    await p.waitFor('window.__puts.length > 1', 20000);
    const puts = await p.ev('window.__puts');
    expect(puts.every((x) => x[0] !== 200) && fs.readFileSync(file3, 'utf8') === was && (await p.ev('__allmylifeUndo.lib.state().pending.length')) === 1, `saved without its library change: ${JSON.stringify(puts)}`);
    fs.rmSync(word3);
    await D().waitFor(() => savedFile(dir3).title === 'Later', 'the change was not saved once the library was back', 20000);
    expect(readDb(dir3).items.pa000001.caption === 'Never dropped' && savedFile(dir3).libraryId, `the library change was dropped: “${readDb(dir3).items.pa000001.caption}”`);

    // Undo's steps name the bytes they go with. Its history of the same version is written again when only the library's part changed.
    await p.waitFor(`__allmylifeUndo.steps().past > 0`, 5000).catch(() => {});
    const undoOf = () => JSON.parse(fs.readFileSync(path.join(dir3, 'undo-history.json'), 'utf8'));
    const bytes = () => require('crypto').createHash('sha256').update(fs.readFileSync(file3)).digest('hex');
    await D().waitFor(() => fs.existsSync(path.join(dir3, 'undo-history.json')) && undoOf().print === bytes(), 'the Undo history does not name the bytes it goes with', 15000);
    expect(undoOf().past.length > 0, 'there is nothing to undo');
    // Another program changes the file and leaves the stamp: the page's next save asks, by the header it loaded with.
    await p.close();
    p = null;
    await open();
    expect((await p.ev('__allmylifeUndo.steps().past')) > 0, 'Undo did not carry on');
    const theirs = JSON.stringify({ ...savedFile(dir3), title: 'By a sync program' });
    fs.writeFileSync(file3, theirs);
    await p.ev(`__allmylifeUndo.change((d) => { d.title = 'Mine'; }), 1`);
    await p.waitFor(`/Changed in another window/.test(document.querySelector('#modal').innerText)`, 15000).catch(() => { throw new Error('the page saved over a file another program changed'); });
    expect(fs.readFileSync(file3, 'utf8') === theirs, 'the page wrote over a file another program changed');
    await p.close();
    p = null;
    await open();
    expect((await p.ev('__allmylifeUndo.steps().past')) === 0, 'Undo’s steps for other bytes were taken');
  } finally {
    if (p) await p.close();
    if (s3) await s3.stop();
    rm(dir3);
    fs.rmSync(word3, { force: true });
  }

  // The photos move into the library at a start, and that save fails: the page never says "Saved" before it is.
  const dir2 = seedDir('carried-start');
  const preload = `${dir2}-preload.cjs`;
  const now = `${dir2}-faults.json`;
  fs.writeFileSync(preload, FAULTS);
  fs.writeFileSync(now, '{"swap":"/allmylife.json"}');
  let b;
  try {
    b = await require('./browser.cjs').open({ dataDir: dir2, width: 1200, height: 800, env: { NODE_OPTIONS: `--require "${preload.split('\\').join('/')}"`, TEST_FAULTS: now } });
    const first = fs.readFileSync(path.join(dir2, 'allmylife.json'), 'utf8');
    await b.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `window.__pill = []; new MutationObserver(() => { const p = document.querySelector('#savePill'); if (p && window.__pill[window.__pill.length - 1] !== p.className) window.__pill.push(p.className); }).observe(document, { subtree: true, childList: true, attributes: true });` });
    await b.reload();
    await b.waitFor(`window.__allmylifeUndo && window.__pill.some((c) => /error/.test(c))`, 30000).catch(async () => { throw new Error(`the save after moving the photos did not fail: ${JSON.stringify(await b.ev('window.__pill'))}`); });
    await new Promise((r) => setTimeout(r, 1500));
    const pill = await b.ev('window.__pill');
    expect(fs.readFileSync(path.join(dir2, 'allmylife.json'), 'utf8') === first && !pill.some((c) => /saved/.test(c)), `the page says it is saved, and it isn't: ${JSON.stringify(pill)}`);
    fs.writeFileSync(now, '{}');
    await b.waitFor(`/saved/.test(document.querySelector('#savePill').className)`, 20000);
    expect(fs.readFileSync(path.join(dir2, 'allmylife.json'), 'utf8') !== first, 'the page says it is saved, and nothing was');
  } finally {
    if (b) await b.close();
    rm(dir2);
    for (const f of [preload, now]) fs.rmSync(f, { force: true });
  }
}

// ---------- a backup that lacks something says so ----------
async function salvage() {
  const { startServer: serve, request, putTimeline, tmpDir, rm, zipFile } = D();
  // A backup file whose list of files is damaged (server.js and readZip in app.js): never "restored" without what it can't find.
  noted();
  const root = tmpDir('salvage-zip');
  let b, s, child;
  try {
    const whole = plainZip([['allmylife.json', Buffer.from(JSON.stringify(lifeOf('b', 1)))], ['photos/aaaaaa.jpg', Buffer.from('one')], ['photos/bbbbbb.jpg', Buffer.from('two')]]);
    const eocd = whole.length - 22;
    const fewer = Buffer.from(whole);
    fewer.writeUInt16LE(2, eocd + 8);
    fewer.writeUInt16LE(2, eocd + 10);
    const broken = Buffer.from(whole);
    broken[broken.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 33] ^= 0x40; // one bit, in how long the first one's comment is
    // Told in both places: one fewer, and a list shorter by that one. (The end record says where the list ends.)
    const cdAt = whole.readUInt32LE(eocd + 16);
    const last = whole.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    const shorter = Buffer.from(fewer);
    shorter.writeUInt32LE(last - cdAt, eocd + 12);
    // The same backup as other programs write it: with ZIP64 records, with a signature after the list (counted as part of it or
    // not), and more than 65,535 files by one that knows no ZIP64.
    const zip64 = (z) => {
      const e = z.length - 22;
      const rec = Buffer.alloc(76);
      rec.writeUInt32LE(0x06064b50, 0);
      rec.writeBigUInt64LE(44n, 4);
      for (const at of [24, 32]) rec.writeBigUInt64LE(BigInt(z.readUInt16LE(e + 10)), at);
      rec.writeBigUInt64LE(BigInt(z.readUInt32LE(e + 12)), 40);
      rec.writeBigUInt64LE(BigInt(z.readUInt32LE(e + 16)), 48);
      rec.writeUInt32LE(0x07064b50, 56);
      rec.writeBigUInt64LE(BigInt(e), 64);
      rec.writeUInt32LE(1, 72);
      const end = Buffer.from(z.subarray(e));
      end.fill(0xff, 8, 20);
      return Buffer.concat([z.subarray(0, e), rec, end]);
    };
    const signed = (counted) => {
      const end = Buffer.from(whole.subarray(eocd));
      if (counted) end.writeUInt32LE(eocd - cdAt + 10, 12);
      return Buffer.concat([whole.subarray(0, eocd), Buffer.from([0x50, 0x4b, 0x05, 0x05, 4, 0, 1, 2, 3, 4]), end]);
    };
    const many = plainZip([['allmylife.json', Buffer.from(JSON.stringify(lifeOf('b', 1)))], ['photos/aaaaaa.jpg', Buffer.from('one')], ['photos/bbbbbb.jpg', Buffer.from('two')], ...Array.from({ length: 65535 }, (_, i) => [`x/${i}`, Buffer.alloc(0)])].slice(0, 65535));
    // (65,538 of them: the same list, with three more, and a count that began again at 0.)
    const more = (() => {
      const e = many.length - 22;
      const at = many.readUInt32LE(e + 16);
      const one = many.subarray(many.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])), e);
      const end = Buffer.from(many.subarray(e));
      for (const n of [8, 10]) end.writeUInt16LE(2, n);
      end.writeUInt32LE(e - at + 3 * one.length, 12);
      return Buffer.concat([many.subarray(0, e), one, one, one, end]);
    })();
    const good = [whole, zip64(whole), signed(false), signed(true), more];
    const bad = [fewer, broken, shorter, zip64(shorter)];
    const files = [...good, ...bad].map((z, i) => {
      const f = path.join(root, `b${i}.zip`);
      fs.writeFileSync(f, z);
      return f;
    });
    const dir1 = path.join(root, 'data');
    fs.mkdirSync(dir1);
    const srv = startServer(dir1, 4875, files);
    child = srv.child;
    const tokens = await srv.ready;
    const ans = [];
    for (const t of tokens) ans.push(await request(4875, 'GET', `/api/restore/${t}/timeline`));
    for (const [i, a] of ans.slice(0, good.length).entries()) expect(a.status === 200 && JSON.parse(a.body).photos === 2, `whole backup ${i} answered ${a.status} ${a.body.slice(0, 200)}`);
    // A timeline over 50 MB can never be saved: said before anything is put back. One that is only written wide is fine.
    const life = JSON.stringify(lifeOf('b', 1));
    const wide = path.join(root, 'wide.json');
    fs.writeFileSync(wide, life.replace('{', `{${' '.repeat(51 * 1024 * 1024)}`));
    const big = path.join(root, 'big.json');
    const bigText = () => JSON.stringify({ ...JSON.parse(life), title: 'x'.repeat(51 * 1024 * 1024) });
    fs.writeFileSync(big, bigText());
    const names = path.join(root, 'names.json'); // (its photos' names alone are too much: they are the library's when it is saved)
    fs.writeFileSync(names, JSON.stringify({ ...JSON.parse(life), keptPhotos: ['x'.repeat(51 * 1024 * 1024)] }));
    const srv2 = startServer(dir1, 4876, [big, wide, names]);
    try {
      const [t1, t2, t3] = await srv2.ready;
      const no = await request(4876, 'GET', `/api/restore/${t1}/timeline`);
      expect(no.status === 422 && /over 50 MB/.test(no.body), `a timeline over 50 MB answered ${no.status} ${no.body.slice(0, 100)}`);
      const put = await request(4876, 'POST', `/api/restore/${t1}/media`);
      expect(put.status === 422, `a timeline over 50 MB: putting its photos back answered ${put.status}`);
      expect((await request(4876, 'GET', `/api/restore/${t2}/timeline`)).status === 200, 'a small timeline written wide is refused');
      expect((await request(4876, 'GET', `/api/restore/${t3}/timeline`)).status === 200, 'a backup that fits without its list of photos is refused');
    } finally {
      srv2.child.kill();
    }
    for (const [i, a] of ans.slice(good.length).entries()) expect(a.status === 422 && /list of files is damaged/.test(a.body), `a backup with a damaged list of files (${i}) answered ${a.status} ${a.body.slice(0, 200)}`);
    const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8').replace(/\r\n/g, '\n');
    const from = app.indexOf('  async function readZip(');
    const readZip = new Function(`${app.slice(from, app.indexOf('\n  }\n', from) + 5)}; return readZip;`)();
    const says = async (z) => readZip(new Blob([z])).then(() => 'read', (err) => err.message);
    const said = [];
    for (const z of [...good, ...bad]) said.push(await says(z));
    expect(said.every((x, i) => (i < good.length ? x === 'read' : /list of files is damaged/.test(x))), `the page reads them as: ${said.join(' | ')}`);
  } finally {
    if (child) child.kill();
    await new Promise((r) => setTimeout(r, 200));
    rm(root);
  }

  // The timeline's file is damaged: the photos can still be saved, and it is said everywhere that the timeline can't come back.
  const dir = tmpDir('salvage');
  try {
    s = await serve(dir);
    expect((await putTimeline(s.port, lifeOf('one', 2), '')).status === 200, 'the first save failed');
    fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'photos', 'pa000001.jpg'), 'made up');
    fs.writeFileSync(path.join(dir, 'allmylife.json'), '{"layers":[');
    const look = JSON.parse((await request(s.port, 'GET', '/api/backup.zip?check=1')).body);
    expect(look.noTimeline === true && look.photos === 1, `the look before a backup says ${JSON.stringify(look)}`);
    expect((await request(s.port, 'GET', '/api/backup.zip?lacks=0,0')).status === 409, 'a backup without a timeline that can be read is good enough for Start over');
    const zip = await request(s.port, 'GET', '/api/backup.zip');
    expect(zip.status === 200 && zipFile(zip.buf, 'photos/pa000001.jpg').toString() === 'made up' && /can’t be restored from this file/.test(zipFile(zip.buf, 'README.txt').toString()), 'the file with the photos is wrong');
    await s.stop();
    s = null;
    const { spawnSync } = require('child_process');
    const out = path.join(dir, 'out.zip');
    const run = spawnSync(process.execPath, ['-e', `const s = require(${JSON.stringify(path.join(__dirname, '..', 'server.js'))}); s.saveBackup(${JSON.stringify(out)}).then((x) => { console.log('GOT ' + JSON.stringify(x)); process.exit(0); }, (e) => { console.log(e.message); process.exit(1); })`], { env: { ...process.env, ALLMYLIFE_DATA_DIR: dir }, encoding: 'utf8', windowsHide: true });
    const told = JSON.parse((/GOT (.*)/.exec(run.stdout) || [])[1] || '{}');
    expect(told.noTimeline === true && told.missing && told.missing.photos === 0, `saveBackup says ${run.stdout} ${run.stderr}`);

    // The page, with the file damaged while it is open.
    // (It was empty once, after Start empty: that says nothing of what is in it since.)
    fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify(lifeOf('one', 2, { startedEmpty: true })));
    b = await require('./browser.cjs').open({ dataDir: dir, width: 1200, height: 800 });
    await b.waitFor(`document.querySelectorAll('#lanes [data-ev]').length === 2`, 10000);
    await new Promise((r) => setTimeout(r, 4000)); // (what the page saves by itself as it opens; it would write its own version back)
    expect(!(await b.ev(`'startedEmpty' in __allmylifeUndo.data()`)), 'what is saved still says that it was started empty');
    await b.ev(`document.querySelector('#modal [data-close]')?.click(); window.__names = []; HTMLAnchorElement.prototype.click = function () { window.__names.push(this.download || this.href); }; 1`);
    fs.writeFileSync(path.join(dir, 'allmylife.json'), '{"layers":[');
    await b.ev(`document.querySelector('#menu [data-act="settings"]').click(); 1`);
    await b.waitFor(`document.querySelector('#modal [data-backup]')`, 5000);
    await b.ev(`document.querySelector('#modal [data-backup]').click(); 1`);
    await b.waitFor(`/can’t be restored from it/.test(document.querySelector('#toast').innerText)`, 8000).catch(async () => { throw new Error(`Back up now says: ${await b.ev(`document.querySelector('#toast').innerText`)}`); });
    if (process.env.ALLMYLIFE_SHOTS) await b.shot(path.join(process.env.ALLMYLIFE_SHOTS, 'salvage.png'));
    // A backup that is too big: said, and nothing asked or replaced.
    await b.ev(`(() => { const t = new DataTransfer(); t.items.add(new File([JSON.stringify({ version: 1, updatedAt: 'x', layers: [], events: [{ id: 'big1', title: 'Made up', start: '2001', notes: 'x'.repeat(1000) }], people: [], colors: [], extra: 'x'.repeat(51 * 1024 * 1024) })], 'big.json')); const i = document.querySelector('#importFile'); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await b.waitFor(`/over 50 MB/.test(document.querySelector('#toast').innerText)`, 15000).catch(async () => { throw new Error(`a backup over 50 MB: ${await b.ev(`document.querySelector('#toast').innerText + ' / ' + document.querySelector('#modal').innerText`)}`); });
    // Another one chosen while one is still being put back: said, never dropped. Then it is asked about.
    const choose = (title) => b.ev(`(() => { const t = new DataTransfer(); t.items.add(new File([${JSON.stringify(JSON.stringify(lifeOf('c', 3)))}.replace('Made-up memory 1', ${JSON.stringify(title)})], 'c.json')); const i = document.querySelector('#importFile'); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    const asks = () => b.waitFor(`/Replace your timeline/.test(document.querySelector('#modal').innerText)`, 8000).catch(async () => { throw new Error(`no question before a restore: ${await b.ev(`document.querySelector('#toast').innerText + ' / ' + document.querySelector('#modal').innerText`)}`); });
    await b.ev(`(() => { const real = window.fetch; window.fetch = async (u, o) => { if (o && o.method === 'PUT' && String(u) === 'api/data') while (!window.__go) await new Promise((r) => setTimeout(r, 50)); return real(u, o); }; return 1; })()`);
    await choose('The first one');
    await asks();
    await b.ev(`document.querySelector('#modal [data-yes]').click(); 1`);
    await b.waitFor(`__allmylifeUndo.data().events.some((e) => e.title === 'The first one')`, 8000);
    await b.ev(`document.querySelector('#toast').hidden = true; 1`);
    await choose('The second one');
    await b.waitFor(`/another one is still being restored/.test(document.querySelector('#toast').innerText) && !document.querySelector('#toast').hidden`, 8000).catch(async () => { throw new Error(`a backup chosen while another is being restored: ${await b.ev(`document.querySelector('#toast').innerText + ' / ' + document.querySelector('#modal').innerText`)}`); });
    await b.ev('window.__go = 1');
    await b.waitFor(`/Backup restored/.test(document.querySelector('#toast').innerText)`, 15000);
    await choose('The second one');
    await asks();
    await b.ev(`document.querySelector('#modal [data-yes]').click(); 1`);
    await b.waitFor(`__allmylifeUndo.data().events.some((e) => e.title === 'The second one')`, 8000);
    const page = await b.ev(`({ names: window.__names, last: localStorage.getItem('allmylife.lastBackup') })`);
    expect(!page.last && page.names.length === 1 && /photos only/.test(page.names[0]), `a file without a timeline counts as your last backup: ${JSON.stringify(page)}`);
  } finally {
    if (b) await b.close();
    if (s) await s.stop();
    rm(dir);
  }
}

// What the desktop app does with such a file (watchBackupDownload, electron/main.cjs), without its window.
function noted() {
  const main = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.cjs'), 'utf8').replace(/\r\n/g, '\n');
  const from = main.indexOf('function watchBackupDownload(');
  const run = (name, state) => {
    const said = [];
    const wrote = [];
    const on = {};
    const item = { getFilename: () => name, getURL: () => 'http://localhost/api/backup.zip?t=7', getSavePath: () => path.join('made-up', name), setSavePath: (p) => said.push({ path: p }), setSaveDialogOptions: () => said.push({ dialog: true }), on: (k, f) => (on[k] = f), once: (k, f) => (on[k] = f), cancel() {} };
    const made = new Function('path', 'fs', 'app', 'testFolder', 'sendBackupState', 'USER_DATA', 'BACKUP_FILE', 'process', `let backupLast = null, backupFailed = null; ${main.slice(main.indexOf('const backupsGoing = '), main.indexOf('\n// Never over a file that is there'))}; const besides = new Map(), backupsMade = [], backupPaths = new Set(), folder = { dataDir: 'd' }, storage = { samePath: () => false }; const writeBackups = (l) => { backupLast = l[0]; fs.writeFileSync(); }; ${main.slice(from, main.indexOf('\n}\n', from) + 3)}; return { watchBackupDownload, last: () => backupLast };`)(path, { existsSync: () => false, mkdirSync() {}, writeFileSync: () => wrote.push(1), renameSync() {} }, { isPackaged: false }, () => 'test-folder', (d) => said.push(d), 'u', 'b', { env: {} });
    made.watchBackupDownload(null, item);
    if (on.done) on.done(null, state);
    return { said, last: made.last(), wrote: wrote.length };
  };
  const photos = run('AllMyLife photos only 2026-01-01 10.00.zip', 'completed');
  expect(photos.said[0] && photos.said[0].path && photos.said[1] && photos.said[1].outcome === 'completed' && photos.said[1].photosOnly === true && !photos.last && !photos.wrote, `the desktop app, for a file with only the photos: ${JSON.stringify(photos)}`);
  expect(run('AllMyLife photos only 2026-01-01 10.00.zip', 'interrupted').said[1].outcome === 'failed', 'a file with only the photos that could not be written is not said');
  const backup = run('AllMyLife backup 2026-01-01 10.00.zip', 'completed');
  expect(backup.said[1].outcome === 'completed' && !backup.said[1].photosOnly && backup.last && backup.wrote === 1, `the desktop app, for a backup: ${JSON.stringify(backup)}`);
  expect(!run('AllMyLife snapshot.png', 'completed').said.length, 'a picture was taken for a backup');
}

// ---------- small ones: what a stopped or refused write leaves, two AllMyLifes and one list, an old Undo history, and closing ----------
async function leftovers() {
  const { startServer: serve, request, putTimeline, tmpDir, rm } = D();
  const dir = tmpDir('leftovers');
  const at = (n) => path.join(dir, n);
  const servers = [];
  let b;
  try {
    // Half-written copies that were left behind go at the next start; young ones and other files stay.
    fs.mkdirSync(at('backups'));
    fs.mkdirSync(at('photos'));
    const old = ['allmylife.json.999999999-1.tmp', 'undo-history.json.999999999-2.tmp', 'list-import.json.999999999-3.tmp', 'backups/allmylife-2026-01-01.json.999999999-4.tmp', 'photos/pa000001.jpg.999999999-5.tmp'];
    const stay = ['allmylife.json.999999999-6.tmp', 'notes.tmp', 'backups/mine.txt.999999999-7.tmp'];
    for (const n of [...old, ...stay]) fs.writeFileSync(at(n), 'half');
    for (const n of [...old, ...stay.slice(1)]) fs.utimesSync(at(n), new Date(Date.now() - 7200000), new Date(Date.now() - 7200000));
    fs.writeFileSync(at('allmylife.json'), JSON.stringify(lifeOf('one', 2)));
    // An Undo history as 2.13.1 writes it, kept from before the library was made; and as it is now. Neither names the photo.
    const history = JSON.stringify({ version: 1, stamp: 'one', past: [], future: [] });
    fs.writeFileSync(at('undo-history.json'), history);
    fs.writeFileSync(at('backups/before-3.0.0-undo-history.json'), history);
    fs.writeFileSync(at('photos/pa000009.jpg'), 'made up, in no memory');
    // A disk that fills up halfway through a write.
    const preload = at('half.cjs');
    fs.writeFileSync(preload, `const fsp = require('fs').promises, { writeFile } = fsp;
fsp.writeFile = async (f, d, ...a) => { if (!String(f).includes('undo-history.json') || !require('fs').existsSync(${JSON.stringify(at('full'))})) return writeFile(f, d, ...a); await writeFile(f, 'half'); throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }); };`);
    const one = await serve(dir, { env: { NODE_OPTIONS: `--require "${preload.split('\\').join('/')}"` } });
    servers.push(one);
    await D().waitFor(() => !old.some((n) => fs.existsSync(at(n))), 'half-written copies stay behind', 8000).catch(() => { throw new Error(`half-written copies stay behind: ${old.filter((n) => fs.existsSync(at(n)))}`); });
    expect(stay.every((n) => fs.existsSync(at(n))), 'a file that is not an old half-written copy was deleted');
    fs.writeFileSync(at('full'), '');
    const no = await request(one.port, 'PUT', '/api/history', { body: history, headers: { 'Content-Type': 'application/json' } });
    fs.unlinkSync(at('full'));
    expect(no.status !== 200 && !fs.readdirSync(dir).some((n) => /^undo-history\.json\..*\.tmp$/.test(n)), `a write that ran out of room left its half behind (${no.status})`);
    const unused = JSON.parse((await request(one.port, 'GET', '/api/library/check')).body);
    expect(unused.unused && unused.unused.some((x) => x.name === 'pa000009.jpg'), `with an older Undo history kept, photos in no memory can’t be told: ${JSON.stringify(unused).slice(0, 200)}`);

    // Two AllMyLifes with this folder open: the second one's list is not written over by the first.
    const two = await serve(dir);
    servers.push(two);
    const list = (s, q, body = '{"items":[]}') => request(s.port, 'PUT', `/api/list-import?${q}`, { body, headers: { 'Content-Type': 'application/json' } });
    expect((await list(one, 'id=a&rev=0&by=w1&start=1')).status === 200 && (await request(one.port, 'DELETE', '/api/list-import?id=a&rev=1&by=w1')).status === 200, 'a list could not be started and thrown away');
    expect((await list(two, 'id=b&rev=0&by=w2&start=1', '{"items":["theirs"]}')).status === 200, 'the second AllMyLife could not start a list');
    const over = await list(one, 'id=c&rev=0&by=w1&start=1');
    expect(over.status === 409 && /theirs/.test(fs.readFileSync(at('list-import.json'), 'utf8')), `the first AllMyLife wrote over the second one’s list (${over.status})`);
    for (const s of servers.splice(0)) await s.stop();
    fs.unlinkSync(at('list-import.json'));

    // The page: Undo's history that can't be written stops the first try to close; Start over offers its backup for chapters or layers of your own too.
    fs.writeFileSync(at('allmylife.json'), JSON.stringify(lifeOf('one', 2)));
    b = await require('./browser.cjs').open({ dataDir: dir, width: 1200, height: 800 });
    await b.waitFor(`document.querySelectorAll('#lanes [data-ev]').length === 2`, 10000);
    await b.ev(`document.querySelector('#modal [data-close]')?.click(); window.__real = window.fetch; window.fetch = (u, o) => (/api\\/history/.test(u) && o && o.method === 'PUT' ? Promise.resolve(new Response('', { status: 500 })) : window.__real(u, o)); 1`);
    await b.ev(`__allmylifeUndo.data(); document.querySelector('#lanes [data-ev]'); 1`);
    await b.ev(`(() => { const s = document.querySelector('#menu [data-act="settings"]'); s.click(); return 1; })()`);
    await b.waitFor(`document.querySelector('#modal [data-erase]')`, 5000);
    const offers = async () => {
      await b.ev(`document.querySelector('#modal [data-erase]').click(); 1`);
      await b.waitFor(`document.querySelector('#modal [data-yes]')`, 5000);
      const has = await b.ev(`!!document.querySelector('#modal [data-backup]')`);
      return has;
    };
    expect(await offers(), 'Start over offers no backup with memories');
    await b.ev(`(() => { const c = document.querySelector('#modal [data-backup]'); if (c.checked) c.click(); document.querySelector('#modal [data-yes]').click(); return 1; })()`);
    await b.waitFor(`__allmylifeUndo.data().events.length === 0`, 8000);
    expect((await b.ev('__allmylifePrepareToClose()')) === false, 'AllMyLife closed while Undo’s steps could not be written');
    await b.waitFor(`/Undo steps aren’t saved yet/.test(document.querySelector('#toast').innerText)`, 10000).catch(async () => { throw new Error(`closing says: ${await b.ev(`document.querySelector('#toast').innerText`)}`); });
    expect(await b.ev(`(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })()`), 'the browser does not warn');
    await b.ev('window.fetch = window.__real; 1');
    expect((await b.ev('__allmylifePrepareToClose()')) === true, 'AllMyLife does not close once Undo’s steps are written');
    // Words typed in Settings right before closing are saved with it, in the desktop app and in a browser.
    await b.ev(`(document.querySelector('#modal [data-close]')?.click(), document.querySelector('#menu [data-act="settings"]').click(), 1)`);
    await b.waitFor(`document.querySelector('#modal [name="name"]')`, 5000);
    const type = (words) => `const n = document.querySelector('#modal [name="name"]'); n.value = ${JSON.stringify(words)}; n.dispatchEvent(new Event('input', { bubbles: true }));`;
    const named = () => JSON.parse(fs.readFileSync(at('allmylife.json'), 'utf8')).settings.name;
    const shut = await b.ev(`(async () => { ${type('Typed last')} return __allmylifePrepareToClose(); })()`);
    expect(shut === true && named() === 'Typed last', `a name typed in Settings right before closing: closed ${shut}, saved “${named()}”`);
    // …and again and again while it closes: it stays open, and says why.
    const still = await b.ev(`(async () => { const n = document.querySelector('#modal [name="name"]'); let i = 0; const real = window.fetch; const key = () => { n.value = 'Still typing ' + ++i; n.dispatchEvent(new Event('input', { bubbles: true })); }; window.fetch = async (u, o) => { const r = await real(u, o); if (/api\\/history/.test(u) && o && o.method === 'PUT') key(); return r; }; key(); const closed = await __allmylifePrepareToClose(); window.fetch = real; return [closed, i, document.querySelector('#toast').innerText]; })()`);
    expect(still[0] === false && still[1] > 5 && /still typing in Settings/.test(still[2]), `typed in Settings all the while it closed: ${JSON.stringify(still)}`);
    await b.ev('__allmylifePrepareToClose()');
    const asked = await b.ev(`(() => { ${type('Typed later')} const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return [e.defaultPrevented, __allmylifeUndo.data().settings.name]; })()`);
    expect(asked.join() === 'true,Typed later', `a name typed in Settings right before the browser closes: ${asked}`);
    // A year that isn't one: Settings has said so by then, and closing says it once more instead of dropping it.
    const year = (v) => b.ev(`(() => { const y = document.querySelector('#modal [name="startYear"]'); y.value = '${v}'; y.dispatchEvent(new Event('input', { bubbles: true })); y.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await year('19');
    const half = await b.ev(`(async () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return [await __allmylifePrepareToClose(), document.querySelector('#toast').innerText, e.defaultPrevented]; })()`);
    expect(half[0] === false && /a date or year there can’t be right/.test(half[1]) && half[2], `closing with half a year in Settings: ${JSON.stringify(half)}`);
    await year('');
    expect((await b.ev('__allmylifePrepareToClose()')) === true, 'AllMyLife does not close once the year is right');
    // Nothing of yours: no backup is offered. A chapter, or a layer of your own: it is.
    const again = async (what) => {
      await b.ev(`(document.querySelector('#modal [data-no], #modal [data-close]')?.click(), document.querySelector('#menu [data-act="settings"]').click(), 1)`);
      await b.waitFor(`document.querySelector('#modal [data-erase]')`, 5000);
      return offers(what);
    };
    expect(!(await again()), 'Start over offers a backup of nothing');
    await b.ev(`__allmylifeUndo.data().chapters.push({ id: 'c1', title: 'Made-up chapter', start: '2001', end: '2003' }); 1`);
    expect(await again(), 'Start over offers no backup when there are only chapters');
    await b.ev(`(() => { const d = __allmylifeUndo.data(); d.chapters.length = 0; d.layers[0].name = 'My own layer'; return 1; })()`);
    expect(await again(), 'Start over offers no backup when there are only layers of your own');
  } finally {
    if (b) await b.close();
    for (const s of servers) await s.stop();
    rm(dir);
  }
}

// The desktop app with a damaged timeline and no copy: "Close AllMyLife" closes it at once, and nothing was touched.
async function lostApp({ appPath, shots } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-lost-app-'));
  let b = null;
  try {
    fs.writeFileSync(path.join(dir, 'allmylife.json'), '{"events": [');
    b = await require('./import-drawer.cjs').desktop(appPath, { ALLMYLIFE_DATA_DIR: dir }, { ready: false });
    await b.waitFor(`document.querySelector('[data-lost-close]')`, 15000).catch(async () => { throw new Error(`no way to close: “${await b.ev(`document.querySelector('#modal').innerText`)}”`); });
    if (shots) (fs.mkdirSync(shots, { recursive: true }), await b.shot(path.join(shots, 'lost-app.png')));
    b.ev(`document.querySelector('[data-lost-close]').click(), 1`).catch(() => {});
    const out = await Promise.race([b.gone.then(() => 'closed'), new Promise((r) => setTimeout(() => r('still open'), 15000))]);
    expect(out === 'closed', '“Close AllMyLife” did not close it');
    expect(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8') === '{"events": [', 'the damaged file was written over');
  } finally {
    if (b) b.kill();
    await new Promise((r) => setTimeout(r, 300));
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

module.exports = { check, lost, lostApp, lostRule, carried, salvage, leftovers };
if (require.main === module) check().then(() => console.log('ok'), (err) => (console.error(err), process.exit(1)));
