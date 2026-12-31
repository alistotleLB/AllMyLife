/*
 * Going back to this version after a newer AllMyLife changed the photo library (its schema is higher):
 * everything can be looked at, nothing in the library or in Photos and Videos is changed, the backup
 * holds the library, and the memories keep every picture for the newer version.
 *   npm test -- --only libnewer
 */
'use strict';
const fs = require('fs');
const path = require('path');
const D = require('./library-db.cjs');
const L = require('./library-import.cjs');
const { expect } = D;

const eq = (a, b, what) => expect(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`);
const sql = (file, fn, readOnly = false) => {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(file, { readOnly });
  try {
    return fn(db);
  } finally {
    db.close();
  }
};
// What a newer version may have added: a column, a table, a kind of item and a kind of album; and a picture kept with
// the documents (scan: its id), which this version knows.
const makeNewer = (file, scan) => sql(file, (db) => {
  db.exec("ALTER TABLE items ADD COLUMN mood INTEGER; CREATE TABLE shelves(id TEXT PRIMARY KEY); UPDATE meta SET value = value + 1 WHERE key = 'schema'");
  db.prepare("INSERT INTO items(id, kind, file, shelf) SELECT ?, kind, file, 'doc' FROM items WHERE id = 'pa000001'").run(scan);
  db.exec("INSERT INTO items(id, kind, file, taken, on_timeline, mood) VALUES('doc000001', 'model', 'pv/Models/House.obj', '2012-12-13T10:00:00', 1, 12)");
  db.exec("INSERT INTO albums(id, name, kind) VALUES('docs1', 'House papers', 'model'); INSERT INTO album_items VALUES('docs1', 'doc000001', 'you')");
});

async function check({ shots = null } = {}) {
  const browser = require('./browser.cjs');
  const t = L.setting('libnewer');
  const { dir, a, pv } = t;
  const lib = path.join(dir, 'library.db');
  const file = path.join(dir, 'allmylife.json');
  const errors = [];
  let b;
  const open = async () => {
    b = await browser.open({ dataDir: dir, width: 1440, height: 900, env: { ALLMYLIFE_TEST_HOOKS: '1' } });
    await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.lib && !['off', ''].includes(__allmylifeUndo.lib.state().state)`, 15000);
  };
  const close = async () => {
    errors.push(...b.errors);
    await b.close();
    b = null;
  };
  try {
    // This version: a memory with its own pictures, and one imported picture.
    await open();
    await b.waitFor('__allmylifeUndo.lib.state().loaded && __allmylifeUndo.pics.state().on && !__allmylifeUndo.pics.state().staging', 12000);
    const c = L.client(b.port);
    await c.folder(pv);
    await c.plan(path.join(a.root, 'Family'));
    await c.run({});
    await b.ev('__allmylifeUndo.lib.load(false)');
    const imported = L.library(dir).byFile['Family/dated.png'];
    // The same picture in another folder: one photo, which shows with both imports, also once the first is taken back.
    const twin = path.join(t.box, 'Same again');
    fs.mkdirSync(twin);
    fs.copyFileSync(path.join(a.root, 'Family', 'dated.png'), path.join(twin, 'dated.png'));
    await c.plan(twin);
    await c.run({});
    await b.ev('__allmylifeUndo.lib.load(false)');
    await b.ev('LLPhotos.open(); 1');
    if (!(await b.ev(`document.querySelector('[data-pw-moreviews]').getAttribute('aria-expanded') === 'true'`))) await b.ev(`(document.querySelector('[data-pw-moreviews]').click(), 1)`); // the imports are under More views
    const rows = () => b.ev(`[...document.querySelectorAll('.pw-imp')].map((r) => +(r.querySelector('.pw-view').textContent.match(/(\\d+)\\s*$/) || [])[1])`);
    await b.waitFor(`document.querySelectorAll('.pw-imp').length === 2`, 5000).catch(async () => { throw new Error(`the imports in the library: ${JSON.stringify(await rows())}`); });
    expect((await rows()).includes(1), `the photo both imports have: ${JSON.stringify(await rows())}`);
    expect(!(await b.ev(`!!document.querySelector('[data-imp-more]')`)), 'a browser offers what only the desktop app can do with an import');
    await b.ev('LLPhotos.close(); 1');
    // The first one taken back: the photo stays, with the second import, and the first has no row left.
    const firstImp = imported.origin.slice(7);
    const twinImp = L.library(dir).imports.map((x) => x.id).find((x) => x !== firstImp);
    const only = async (id) => c.api('POST', '/import/remove', { id });
    const gone = await only(firstImp);
    eq(gone.status, 200, 'taking the first import back');
    await b.reload();
    await b.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded', 12000);
    await b.ev('LLPhotos.open(); 1');
    const ids = () => b.ev(`[...document.querySelectorAll('.pw-imp')].map((r) => r.dataset.imp)`);
    await b.waitFor(`document.querySelectorAll('.pw-imp').length === 1`, 5000).catch(async () => { throw new Error(`the imports after the first was taken back: ${JSON.stringify(await ids())}`); });
    eq(await ids(), [twinImp], 'the import that is left');
    await b.ev('LLPhotos.close(); 1');
    eq((await c.api('POST', '/import/putback', { id: firstImp })).status, 200, 'putting the first import back');
    await b.reload();
    await b.waitFor('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded', 12000);
    expect(await b.ev(`__allmylifeUndo.lib.change('Caption', [['set', 'pa000001', 'caption', 'Before']])`), 'a caption');
    await b.ev('__allmylifeUndo.save()');
    await close();
    const saved = () => D.savedFile(dir);
    const evId = saved().events.find((e) => (e.items || []).length).id;
    const count = 5; // three photos and a video of its own, and the imported one

    // A newer version was here, and put the imported picture and a document in the memory's list.
    makeNewer(lib, 'scan00001');
    const tl = saved();
    const papers = { docs: ['scan00001', 'doc000002'], docOwn: { scan00001: { cap: 'Page one' } } }; // what such a memory has besides
    Object.assign(tl.events.find((e) => e.id === evId), papers).items.push(imported.id, 'doc000001');
    fs.writeFileSync(file, JSON.stringify(tl));
    // (Its Undo history names the bytes it goes with, as every version's does that saves both.)
    const undo = path.join(dir, 'undo-history.json');
    fs.writeFileSync(undo, JSON.stringify({ ...JSON.parse(fs.readFileSync(undo, 'utf8')), print: require('crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex') }));
    const libBytes = fs.readFileSync(lib);
    const pvWas = L.tree(pv);
    const untouched = (what) => {
      expect(fs.readFileSync(lib).equals(libBytes), `${what}: the newer library was changed`);
      eq(L.tree(pv), pvWas, `${what}: Photos and Videos`);
    };

    await open();
    const st = await b.ev('__allmylifeUndo.lib.state()');
    eq([st.state, st.loaded], ['newer', true], 'the library a newer version used');
    untouched('at the start');
    const shown = () => b.ev(`(() => { const p = __allmylifeUndo.pics.shown()[${JSON.stringify(evId)}]; return p.photos.length + p.videos.length; })()`);
    eq(await shown(), count, 'the pictures the memory shows');
    // The files themselves, the one in Photos and Videos too.
    const pic = await D.request(b.port, 'GET', `/${imported.file.split('/').map(encodeURIComponent).join('/')}`);
    eq(pic.status, 200, 'an imported picture');
    eq(await b.ev(`[__allmylifeUndo.lib.item('doc000001')].map((x) => x || null)[0]`), null, 'a kind of item this version does not know');
    eq(await b.ev(`__allmylifeUndo.lib.item('scan00001').shelf`), 'doc', 'a picture kept with the documents');

    // The photo library's window: the pictures, why nothing can be changed, and no unknown kinds.
    await b.ev(`LLPhotos.open(); 1`);
    await b.waitFor(`document.querySelector("[data-pw-note]") && /update AllMyLife/i.test(document.querySelector("[data-pw-note]").textContent)`, 8000).catch(() => { throw new Error('the library window does not say why nothing can be changed'); });
    const win = await b.ev(`document.querySelector("[data-pw-note]").parentElement.textContent`);
    expect(!/House papers/.test(win), 'an album of a kind this version does not know is shown');
    if (shots) await b.shot(path.join(shots, 'newer-library.png'));
    expect(!(await b.ev(`__allmylifeUndo.lib.change('Caption', [['set', 'pa000001', 'caption', 'No']])`)), 'the newer library took a change');
    await b.waitFor(`/update AllMyLife/i.test((document.querySelector('#toast') || {}).textContent || '')`, 4000).catch(() => { throw new Error('a refused change does not say why'); });

    // Nor does anything else: not Undo of a step from before, nor a request a page of before may still send.
    await b.ev('LLPhotos.close(); 1');
    await b.ev(`document.querySelector('#toast').hidden = true, 1`);
    await b.key('z', { ctrl: true });
    await b.waitFor(`/can’t be undone here.*Update AllMyLife/.test((document.querySelector('#toast') || {}).textContent || '')`, 4000).catch(async () => { throw new Error(`Undo of a step from before says ${await b.ev(`document.querySelector('#toast').textContent`)}`); });
    const c2 = L.client(b.port);
    const imp = imported.origin.slice(7);
    for (const [url, body] of [['/keep/cancel', { id: 'x' }], ['/keep/mirror/run', {}], ['/keep/optimize', { anyway: true }], ['/keep/optimize/end', {}], ['/import/remove', { id: imp }], ['/import/putback', { id: imp }]]) {
      const r = await c2.api('POST', url, body);
      expect(r.status === 423 && /Update AllMyLife/.test(r.json.error), `${url} with a newer library answered ${r.status} ${JSON.stringify(r.json)}`);
    }
    untouched('after requests that would change it');

    // The backup holds the library as it is.
    const zip = await D.request(b.port, 'GET', '/api/backup.zip');
    const z = D.zipFile(zip.buf, 'library.db');
    expect(z, 'the backup left the newer library out');
    const inside = path.join(t.box, 'from-zip.db');
    fs.writeFileSync(inside, z);
    eq(sql(inside, (db) => [db.prepare("SELECT value FROM meta WHERE key = 'schema'").get().value, db.prepare('SELECT mood FROM items WHERE id = ?').get('doc000001').mood], true), ['4', 12], 'the library in the backup');

    // Restoring into it is refused, with a reason.
    const mine = path.join(dir, 'photos', fs.readdirSync(path.join(dir, 'photos')).find((f) => /\.(jpg|png)$/.test(f)));
    const mineWas = fs.readFileSync(mine);
    const sent = await D.request(b.port, 'PUT', `/api/photos/${path.basename(mine)}`, { body: Buffer.from('another picture'), headers: { 'Content-Type': 'image/jpeg' } });
    expect(sent.status === 200 && fs.readFileSync(mine).equals(mineWas), `a picture sent again under the name of one the newer library has: ${sent.status}`);
    const put = await D.request(b.port, 'PUT', '/api/library/restore', { body: z, headers: { 'Content-Type': 'application/octet-stream' } });
    expect(put.status === 423 && /Update AllMyLife/.test(put.body), `restoring over a newer library answered ${put.status} ${put.body}`);

    // A memory changed here keeps every picture, after a restart too, and what this version doesn't know.
    await b.ev(`__allmylifeUndo.change((d) => { d.events.find((e) => e.id === ${JSON.stringify(evId)}).title = 'Changed here'; }, 'Rename'); 1`);
    await b.ev('__allmylifeUndo.save()');
    await b.reload();
    await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded`, 12000);
    eq(await shown(), count, 'the pictures after a change and a reload');
    const ev = saved().events.find((e) => e.id === evId);
    expect(ev.title === 'Changed here' && ev.items.includes('doc000001'), `the memory lost what this version doesn't know: ${JSON.stringify(ev.items)}`);
    eq({ docs: ev.docs, docOwn: ev.docOwn }, papers, 'the documents the memory has in the newer version');
    untouched('after a change to a memory');
    await close();
    untouched('after closing');
    // Its Undo history is a newer one too: this version can't read it and begins one of its own.
    const hist = path.join(dir, 'undo-history.json');
    const steps = D.savedFile(dir, 'undo-history.json');
    fs.writeFileSync(hist, JSON.stringify({ ...steps, version: 5, stamp: saved().updatedAt, past: [{ label: 'Move to Documents', diff: { lib: { ops: [['set', 'i:scan00001', 'shelf', null, 'doc']], at: {} } } }], future: [] }));
    await open();
    await b.waitFor('__allmylifeUndo.lib.state().loaded', 12000);
    eq([await b.ev('__allmylifeUndo.steps().past'), await shown()], [0, count], 'a newer version\'s Undo history: steps taken from it, pictures shown');
    await close();
    untouched('after a start with a newer Undo history');

    // A backup of a newer library, restored into a folder this version owns: refused, nothing changes there.
    const own = D.seedDir('libnewer-own');
    let s;
    try {
      s = await D.startServer(own);
      const mine = JSON.parse((await D.request(s.port, 'GET', '/api/library')).body).libraryId;
      const r = await D.request(s.port, 'PUT', '/api/library/restore', { body: z, headers: { 'Content-Type': 'application/octet-stream' } });
      expect(r.status === 422 && /newer AllMyLife/.test(r.body), `a newer version's backup answered ${r.status} ${r.body}`);
      expect(!fs.existsSync(path.join(own, 'library.restore.db')), 'a newer library was left waiting to go in');
      eq(D.readDb(own).meta.libraryId, mine, 'the library after a refused restore');
    } finally {
      if (s) await s.stop();
      D.rm(own);
    }

    // The newer version stopped halfway through a restore: the library waiting to go in stays for it, unchanged.
    const waiting = path.join(dir, 'library.restore.db');
    fs.copyFileSync(lib, waiting);
    sql(waiting, (db) => db.exec("INSERT INTO meta(key, value) VALUES('restoreMark', 'rnewer1')"));
    const waits = fs.readFileSync(waiting);
    fs.writeFileSync(file, JSON.stringify({ ...saved(), libRestore: 'rnewer1' }));
    s = await D.startServer(dir);
    try {
      const got = await D.request(s.port, 'GET', '/api/library');
      eq([got.headers['x-allmylife-library'], JSON.parse(got.body).items.length > 0], ['newer', true], 'a newer version\'s restore left half done');
    } finally {
      await s.stop();
    }
    expect(fs.existsSync(waiting) && fs.readFileSync(waiting).equals(waits), 'the library waiting to go in was changed or thrown away');
    untouched('beside a restore left half done');
    expect(!errors.length, `the page reported errors: ${errors.join(' | ').slice(0, 300)}`);
  } finally {
    if (b) await b.close();
    t.end();
  }
}

module.exports = { check };
