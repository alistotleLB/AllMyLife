#!/usr/bin/env node
/*
 * AllMyLife checks. Nothing opens on screen and your real data is never touched.
 *
 *   npm test                         every check
 *   npm test -- --only server        one check (syntax, server, tidy, faults, lost, lostapp, carried, salvage, leftovers, storage, missing, safety, undo, tour, whatcan, whatcanapp, flags,
 *                                    askfirst, menufresh, welcomeback, example, questions, keepsake, unopened, postback, everything, everyfault, restorelate, addsplit, explore, areas, barwords, peoplewin, mapwin, tlnames, tlkeys, layerwin, layermenu, chaptint, tlday, tledges, maptowns, mappins, mapplaces, mapempty, townfaults, mapfaults, listfaults, mapdays, linefaults, seenfaults, playwords, listsmall, byhand, lookupset, numbers, helptabs, otdalways, photosrow, libbar, libside, libpeople, viewmem, daymem, samename, personwhen, dayfaults, stackfaults, peoplefaults, datefaults, datetick, add, memform, formenter, formleft, formdays, formname, formlook, meaning, itemdate, birthday, cardpeople, formfaults, formagain, dates, drag, undokeys, unsaved, keyboard, view, focus, search, searchwords, searchgroups, searchhidden, searchboth, searchchapter, searchmany, searchlate, searchfaults, searchstay, searchstayfaults, startover, backup, bigbackup,
 *                                    reader, media, import, daysheet, daylayer, importscreen, instagram, x, tumblr, desktop, health, lifeline, dblclick, card, photoimport,
 *                                    bigsave, songs, titles, items, progress, library, list, onthisday, people, oldprofiles, scrub, map, audit, design, photos, degree, lanenames, layermove, settings,
 *                                    libundo, libcrash, libwindows, libbeacon, libimport, libconvert, libforeign, libnewer, librestore, libstall, libempty, libyear, meta, optimizer, optimport, optdrawer, optcrash, optlibrary, optkill, optbacked, optlast, optrestore, optolder, opttrim, optsettings,
 *                                    auditforms, auditdrag, auditimport, auditload, auditmap, auditspeed,
 *                                    memadd, memimport, memdelete, memstartover, memalbums, memshows, memunused, memrestore,
 *                                    impfolder, impflow, implist, impcrash, imppause, impbackup, impremove, impempty, impguard, impaudit, implooks, drawer, drawerlist, drawerstops, drawercounts, drawerdocs, drawerdocslate, drawerways, drawerapp,
 *                                    restoreroom, restorestops, restorewindow, restorefaults, restoremends, docrestore, restoreapp, restoretwo, restorepages, pvmove, pvkill, pvmirror, pvbring, pvcheck, pvprogress, pvsettings, pvtruth, pvways, pvsmall, docsreader, docpages, officeread, officesafe, officedamaged, officebombs, officestops, officepages, officelong, officecharts, officekept, officearea, officeold, officeoldbad, officeoldshow, docschema, docrules, tagkeep, tagundo, tagpanel, tagdocs, docimport, docadd, docshrink, doctwin, docedit, docmirror, docdamage, docempty, dilist, disame, diold, dicrash, distops, dilooks, dilate, diroutes, difaults, dislow, diapp,
 *                                    docdata, docmove, docfolder, docdelete, docstart, docattach, docrace, docsides, docfaults, doccross,
 *                                    docfocus, docaround, docform, docformlate, docsheet, docsearch, docwords, docnocopy, docmemapp,
 *                                    docwindow, doclist, docspeed, docpagearea, docdetails, docbar, docnotes, doclate, docapp,
 *                                    foldermove, folderkill, foldermeddled, folderbusy, folderlost, folderdialog, lifelinestart, folderlinks, folderother, foldermany, lifelinesafe, appsecret, latehistory, backupcodes,
 *                                    dupmatch, dupmerge, duprules, dupjoin, dupsure, dupagreed, dupcheck, dupfaults, dupview, dupfilms, dupspeed, dupapp)
 *   node tests/import-reader.cjs     the Facebook reader, the media server and the import also run alone
 *   node tests/server-media.cjs      (import-flow.cjs --alone skips the part that needs the fixture)
 *   node tests/import-flow.cjs
 *   node tests/import-instagram.cjs   the Instagram reader, layers and screen
 *   node tests/import-x.cjs           the X (Twitter) reader, layer and screen
 *   node tests/import-tumblr.cjs      the Tumblr reader, layer and screen
 *   node tests/songs.cjs [--shots <dir>]  songs in memories, against a local stub of Apple and MusicBrainz
 *   node tests/titles.cjs [--shots <dir>] movies, series and games, and Your library, against a stub of TMDB and RAWG
 *   node tests/list-import.cjs [--shots <dir>] adding a list of games, movies or series from a text file, against stubs of RAWG and TMDB
 *   node tests/items.cjs [--shots <dir>]  movies, series, songs and games on their own, against the same stub
 *   node tests/progress.cjs [--shots <dir>] the statuses of games and series (Playing, Completed…), against the same stub
 *   node tests/library.cjs [--shots <dir>] Your library: opening a row in place, the order, ticking and deleting several
 *   npm test -- --only tour,whatcan --shots <folder>
 *                                    also save a picture of each tour step (ALLMYLIFE_TEST_DARK=1: in dark mode,
 *                                    for the checks on the example life, withDemo)
 *   npm test -- --built              run the desktop checks (desktop, drawerapp, restoreapp, whatcanapp) on the built app
 *                                    (release/win-unpacked/resources/app.asar)
 */
'use strict';
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
// (A slip such as --list isn't the full set, which takes most of an hour.)
{
  const odd = args.filter((a, i) => !['--only', '--built', '--shots'].includes(a) && !['--only', '--shots'].includes(args[i - 1]));
  if (odd.length) {
    console.error(`  Unknown option: ${odd.join(' ')}. Nothing was run. Options: --only <names>, --built, --shots <folder>.`);
    process.exit(2);
  }
}
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const BUILT = args.includes('--built');
const SHOTS = args.includes('--shots') ? path.resolve(args[args.indexOf('--shots') + 1]) : null;
const VERSION = require('../package.json').version;

const results = [];
function tmpDir(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `allmylife-test-${name}-`));
}
function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}

// Waits for the desktop app to close by itself. Its report is written before it closes, so a report alone
// doesn't show that it can: callers also expect 0 (closed) here, not 'still open' or a crash's number.
function ended(child, ms) {
  return new Promise((resolve) => {
    const t = setTimeout(() => (child.kill(), resolve('still open')), ms);
    child.on('exit', (code) => (clearTimeout(t), resolve(code)));
  });
}
const closedWell = (code, what) => expect(code === 0, `${what} did not close by itself: ${code === 'still open' ? 'it was still open and had to be stopped' : `it ended with ${code}`}`);

// ---------- syntax ----------
async function syntax() {
  for (const f of ['server.js', 'electron/main.cjs', 'electron/preload.cjs', 'electron/quiet.cjs', 'electron/storage.cjs', 'electron/health.cjs', 'public/app.js', 'public/fbimport.js', 'public/igimport.js', 'public/ximport.js', 'public/tmimport.js', 'public/import.js', 'public/platforms.js', 'public/songs.js', 'public/titles.js', 'public/listimport.js', 'public/listfilms.js', 'public/listui.js', 'public/whatcanido.js', 'public/photos.js', 'public/docpages.js', 'public/documents.js', 'tests/doc-pages.cjs', 'tests/documents-page.cjs', 'tests/documents-window.cjs', 'scripts/publish.cjs', 'tools/make-fb-fixture.cjs', 'tools/make-fb-stress.cjs', 'tools/stress-import.cjs', 'tools/bench-save.cjs', 'tools/bench-page.cjs', 'lib/whole.cjs', 'tests/restore-mends.cjs', 'tests/browser.cjs', 'tests/edge.cjs', 'tests/import-reader.cjs', 'tests/server-media.cjs', 'tests/import-flow.cjs', 'tests/memory-form.cjs', 'tests/search.cjs', 'tests/day-sheet.cjs', 'tests/day-layer.cjs', 'tests/import-screen.cjs', 'tests/import-instagram.cjs', 'tests/import-x.cjs', 'tests/songs.cjs', 'tests/titles.cjs', 'tests/items.cjs', 'tests/library.cjs', 'tests/library-dates.cjs', 'tests/progress.cjs', 'lib/job-process.cjs', 'lib/keep.cjs', 'lib/keep-engine.cjs', 'lib/library-keep.cjs', 'tests/library-keep.cjs', 'tests/library-restore.cjs', 'tests/big-backup.cjs', 'tests/faults.cjs', 'tests/photos.cjs', 'tests/library-db.cjs', 'tests/pics-view.cjs', 'lib/library.cjs', 'lib/library-worker.cjs', 'lib/library-import.cjs', 'lib/import-engine.cjs', 'lib/imports.cjs', 'lib/import-host.cjs', 'lib/pvfolder.cjs', 'lib/places.cjs', 'electron/library-worker.cjs', 'electron/looks.cjs', 'electron/thumbs.js', 'public/libimport.js', 'tests/library-import.cjs', 'public/importdrawer.js', 'public/keep.js', 'public/autobackup.js', 'electron/autobackup.cjs', 'tests/autobackup.cjs', 'tests/look.cjs', 'lib/import-preview.cjs', 'tests/import-drawer.cjs', 'tests/memories-library.cjs', 'tools/screenshot-shots.cjs', 'tools/match-films.cjs', 'public/mediameta.js', 'lib/scan.cjs', 'tools/make-photo-archive.cjs', 'tests/meta.cjs', 'lib/optimizer.cjs', 'tests/optimizer.cjs', 'tests/optimize.cjs', 'lib/keep-optimize.cjs', 'tests/optimize-library.cjs', 'tools/make-real-photos.cjs', 'lib/docs.cjs', 'tests/docs-reader.cjs', 'lib/library-sides.cjs', 'tests/documents-keep.cjs', 'tools/make-documents.cjs', 'lib/office-view.cjs', 'lib/office.cjs', 'lib/office-worker.cjs', 'public/officepages.js', 'public/officecharts.js', 'tests/office-pages.cjs', 'tools/make-office.cjs', 'tests/folders.cjs', 'public/lookalike.js', 'public/dupes.js', 'public/dupes-worker.js', 'public/dupes-films.js', 'tests/duplicates.cjs', 'tools/make-films.cjs']) {
    execFileSync(process.execPath, ['--check', path.join(ROOT, f)], { stdio: 'pipe' });
  }
  // Two page scripts that set the same name of the window: the later one takes the other's place, and what used it breaks.
  const owner = new Map();
  for (const [, f] of fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8').matchAll(/<script src="([\w-]+\.js)"/g)) {
    for (const name of new Set([...fs.readFileSync(path.join(ROOT, 'public', f), 'utf8').matchAll(/\b(?:window|root)\.(LL\w+) = /g)].map((m) => m[1]))) {
      expect(!owner.has(name), `window.${name} is set by both ${owner.get(name)} and ${f}`);
      owner.set(name, f);
    }
  }
  expect(owner.size > 8, `only ${owner.size} names of the window were found, so this looks in the wrong place`);
  // Two functions with the same name in one scope pass --check, but the later one silently replaces the
  // earlier one everywhere: 1.7.0 shipped with every memory's date reading "Invalid Date at Invalid Date"
  // because a new whenText(ms) for Settings replaced the timeline's whenText(ev). Check each file's
  // shared scope: the top level, or two spaces in for the page scripts, which are one big function.
  const scopes = [['public/app.js', '  '], ['public/flags.js', '  '], ['server.js', ''], ['electron/main.cjs', ''], ['electron/storage.cjs', ''], ['electron/quiet.cjs', ''], ['lib/library-worker.cjs', ''], ['lib/imports.cjs', '  '], ['lib/keep.cjs', '  '], ['lib/keep-engine.cjs', '  '], ['lib/import-engine.cjs', '  '], ['lib/pvfolder.cjs', '']];
  for (const [f, indent] of scopes) {
    const seen = new Map();
    fs.readFileSync(path.join(ROOT, f), 'utf8').split(/\r?\n/).forEach((line, i) => {
      const m = line.match(/^([ \t]*)(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/);
      if (!m || m[1] !== indent) return;
      expect(!seen.has(m[2]), `${f}: function ${m[2]} is declared twice (lines ${seen.get(m[2])} and ${i + 1}), so the second one silently replaces the first`);
      seen.set(m[2], i + 1);
    });
    expect(seen.size > 2, `${f}: found no functions at its top level, so the duplicate check is looking in the wrong place`);
  }
  // Only tests/edge.cjs may know where Edge is: it keeps the test browser off the internet. Started any other way, a
  // fresh Edge downloads its own extras on every run, which cost Ali gigabytes a day (20 Dec 2026).
  const marker = 'msedge' + '.exe';
  for (const dir of ['tests', 'tools', 'scripts']) {
    for (const f of fs.readdirSync(path.join(ROOT, dir)).filter((n) => /\.[cm]?js$/.test(n) && !(dir === 'tests' && n === 'edge.cjs'))) {
      const text = fs.readFileSync(path.join(ROOT, dir, f), 'utf8');
      expect(!text.includes(marker), `${dir}/${f} finds Edge by itself: use launch(), or findEdge() with ...OFFLINE, from tests/edge.cjs`);
      expect(!/findEdge\(\)/.test(text) || /OFFLINE/.test(text) || f === 'browser.cjs', `${dir}/${f} starts Edge without OFFLINE from tests/edge.cjs, so it would download Edge's extras`);
    }
  }
}

// ---------- server ----------
function request(port, method, url, { body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: { Host: `localhost:${port}`, ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, buf: Buffer.concat(chunks), body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}
// The start-up clean-up: photos and videos nothing names, over a week old, are removed; anything named
// by the timeline, the Undo history or a daily copy, anything newer, and anything else in the folder stays.
// When a file it needs can't be read whole, nothing at all is removed.
// Runs `body` (an async function's text, given the server module as `s`) in a server of its own on
// folder dir, and gives back what it returns. For checks of server functions no route reaches yet.
async function serverEval(dir, body, port) {
  const code = `const s = require(${JSON.stringify(path.join(ROOT, 'server.js'))});
s.start(${port}).then(async () => { let out; try { out = await (async (s) => { ${body} })(s); } catch (err) { out = { error: err.message }; }
  await s.whenIdle(); await s.closeLibrary(); process.stdout.write('\\nRESULT ' + JSON.stringify(out) + '\\n'); process.exit(0); });`;
  const child = spawn(process.execPath, ['-e', code], { env: { ...process.env, ALLMYLIFE_DATA_DIR: dir }, stdio: 'pipe', windowsHide: true });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (err += d));
  await new Promise((resolve) => {
    const t = setTimeout(() => (child.kill(), resolve()), 60000);
    child.on('exit', () => (clearTimeout(t), resolve()));
  });
  const m = out.match(/\nRESULT (.*)\n/);
  expect(m, `the server gave no answer: ${out} ${err}`);
  return JSON.parse(m[1]);
}

async function tidyCheck() {
  const port = 4797;
  const run = async (dir) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...process.env, ALLMYLIFE_PORT: String(port), ALLMYLIFE_DATA_DIR: dir }, stdio: 'pipe', windowsHide: true });
    let out = '';
    try {
      await new Promise((resolve, reject) => {
        child.stdout.on('data', (d) => {
          out += String(d);
          if (out.includes('AllMyLife is running')) resolve();
        });
        child.on('exit', () => reject(new Error('server stopped')));
        setTimeout(() => reject(new Error('server did not start')), 8000);
      });
      await new Promise((r) => setTimeout(r, 200)); // the rest of the start-up lines
    } finally {
      child.kill();
    }
    return out;
  };
  const make = (dir, { timeline, history, copy }) => {
    const photos = path.join(dir, 'photos');
    fs.mkdirSync(photos, { recursive: true });
    fs.mkdirSync(path.join(dir, 'backups'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'allmylife.json'), timeline);
    if (history != null) fs.writeFileSync(path.join(dir, 'undo-history.json'), history);
    if (copy != null) fs.writeFileSync(path.join(dir, 'backups', 'allmylife-2026-12-01.json'), copy);
    const old = (Date.now() - 8 * 24 * 3600 * 1000) / 1000;
    const files = {
      'fbaaaaaaaaaaaaaaaaaaaaaa.jpg': old, 'fbaaaaaaaaaaaaaaaaaaaaaa.thumb.jpg': old, // named by the timeline (its thumbnail by the same id)
      'fbbbbbbbbbbbbbbbbbbbbbbb.mp4': old, 'fbbbbbbbbbbbbbbbbbbbbbbb.thumb.jpg': old, // named only by the Undo history (Redo)
      'fbcccccccccccccccccccccc.png': old, // named only by a daily copy
      'fbdddddddddddddddddddddd.jpg': old, 'fbdddddddddddddddddddddd.thumb.jpg': old, // named by nothing: goes
      'fbeeeeeeeeeeeeeeeeeeeeee.mp4': old, // named by nothing: goes
      'fbffffffffffffffffffffff.jpg': Date.now() / 1000, // named by nothing but new: stays a week
      'notes.txt': old, // not a photo or video: never touched
    };
    for (const [n, at] of Object.entries(files)) {
      fs.writeFileSync(path.join(photos, n), 'x'.repeat(1000));
      fs.utimesSync(path.join(photos, n), at, at);
    }
    return photos;
  };
  const timeline = JSON.stringify({ updatedAt: 'a', layers: [], events: [{ id: 'e1', photos: [{ id: 'p1', file: 'fbaaaaaaaaaaaaaaaaaaaaaa.jpg', thumb: 'fbaaaaaaaaaaaaaaaaaaaaaa.thumb.jpg' }] }] });
  const history = JSON.stringify({ version: 1, past: [], future: [{ label: 'Import 1 day from Facebook', diff: { videos: [{ file: 'fbbbbbbbbbbbbbbbbbbbbbbb.mp4', poster: 'fbbbbbbbbbbbbbbbbbbbbbbb.thumb.jpg' }] } }] });
  const copy = JSON.stringify({ updatedAt: 'z', layers: [], events: [{ id: 'e9', photos: [{ file: 'fbcccccccccccccccccccccc.png' }] }] });

  // From 2.14.0 nothing is deleted in the background (Ali, 21 Dec 2026): starting leaves every file,
  // and the clean-up only reports what nothing uses (the Check library screen will show it).
  const dir = tmpDir('tidy');
  const photos = make(dir, { timeline, history, copy });
  const out = await run(dir);
  expect(fs.readdirSync(photos).length === 10, `starting AllMyLife removed files: ${fs.readdirSync(photos).join(', ')}`);
  expect(!/Removed/.test(out), `the start-up lines speak of a clean-up: ${out}`);
  const report = await serverEval(dir, 'return s.tidyPhotos();', port);
  const unused = (report.unused || []).map((f) => f.name).sort();
  const want = ['fbdddddddddddddddddddddd.jpg', 'fbdddddddddddddddddddddd.thumb.jpg', 'fbeeeeeeeeeeeeeeeeeeeeee.mp4', 'fbffffffffffffffffffffff.jpg'];
  expect(unused.join() === want.join(), `the report lists ${JSON.stringify(report)} instead of ${want.join(', ')}`);
  expect(report.bytes === 4000, `the report adds up ${report.bytes} bytes instead of 4000`);
  expect(fs.readdirSync(photos).length === 10, 'the report removed files');

  // A daily copy cut short (or an unreadable timeline): nothing is reported, and nothing removed.
  for (const [what, files] of [['a daily copy cut short', { timeline, history, copy: copy.slice(0, -5) }], ['a timeline that isn’t whole', { timeline: timeline.slice(0, -5), history, copy }], ['an Undo history cut short', { timeline, history: history.slice(0, -5), copy }],
    // Damaged but still JSON: it names nothing, which must not read as "nothing is used".
    ['an empty object for a timeline', { timeline: '{}', history, copy }], ['a timeline without its memories', { timeline: '{"updatedAt":"a","layers":[],"events":null}', history, copy }], ['an empty object for an Undo history', { timeline, history: '{}', copy }], ['an empty object for a daily copy', { timeline, history, copy: '{}' }], ['a timeline in the place of the Undo history', { timeline, history: JSON.stringify({ updatedAt: 'a', layers: [], events: [] }), copy }], ['an Undo history in the place of the timeline', { timeline: JSON.stringify({ past: [], future: [] }), history, copy }]]) {
    const d = tmpDir('tidy');
    const ph = make(d, files);
    await run(d);
    const r = await serverEval(d, 'return s.tidyPhotos();', port);
    expect(!(r.unused && r.unused.length), `with ${what}, the report still listed files: ${JSON.stringify(r)}`);
    expect(fs.readdirSync(ph).length === 10, `with ${what}, every file should stay: ${fs.readdirSync(ph).join(', ')}`);
  }
}

async function server() {
  const port = 4791;
  const dir = tmpDir('server');
  const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...process.env, ALLMYLIFE_PORT: String(port), ALLMYLIFE_DATA_DIR: dir }, stdio: 'pipe', windowsHide: true });
  try {
    await new Promise((resolve, reject) => {
      child.stdout.on('data', (d) => String(d).includes('AllMyLife is running') && resolve());
      child.on('exit', () => reject(new Error('server stopped')));
      setTimeout(() => reject(new Error('server did not start')), 8000);
    });
    const json = { 'Content-Type': 'application/json' };
    expect((await request(port, 'GET', '/')).status === 200, 'home page not served');
    expect(JSON.parse((await request(port, 'GET', '/api/version')).body).version === VERSION, 'wrong version');
    const wn = JSON.parse((await request(port, 'GET', '/api/whats-new')).body);
    expect(wn.version === VERSION && wn.changes.length === 1 && wn.changes[0].version === VERSION && wn.changes[0].items.length >= 1 && wn.changes[0].items.length <= 6, `What's new for ${VERSION} missing in CHANGELOG.md: ${JSON.stringify(wn)}`);
    // Since an older version: every version after it up to this one, none left out, newest first (a newer one may be written down already).
    const headings = [...fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8').matchAll(/^## (\S+)/gm)].map((m) => m[1]);
    const since = JSON.parse((await request(port, 'GET', '/api/whats-new?since=2.1.0')).body).changes.map((c) => c.version);
    expect(since.join() === headings.slice(headings.indexOf(VERSION), headings.indexOf('2.1.0')).join() && since.includes('2.8.0'), `What's new since 2.1.0 lists ${since.join()}`);
    // 2.1.1 to 2.7.1 were internal numbers, never published: everything in them is under 2.8.0 (Ali, 18 Dec 2026).
    expect(!headings.some((v) => /^2\.(1\.1|[2-7]\.\d+)$/.test(v)), `CHANGELOG.md lists a version that was never published: ${headings.join()}`);
    expect(JSON.parse((await request(port, 'GET', `/api/whats-new?since=${VERSION}`)).body).changes.length === 0, `What's new since ${VERSION} should be empty`);
    const { changesSince } = require('../server.js');
    const log = '# x\n- no\n## 1.10.0 (a)\n- A: a\n## 1.9.0\n- B: b\n- C: c\n## Notes\n- no\n## 1.2.0 (b)\n- D: d\n';
    expect(JSON.stringify(changesSince(log, '1.2.0', '1.10.0')) === JSON.stringify([{ version: '1.10.0', items: ['A: a'] }, { version: '1.9.0', items: ['B: b', 'C: c'] }]) && changesSince(log, '1.2.0', '1.9.0').length === 1 && changesSince(log, '<b>', '1.9.0')[0].version === '1.9.0' && !changesSince(log, '', 'x').length, 'changesSince mixed up the versions');
    expect((await request(port, 'GET', '/api/data')).status === 204, 'new data folder should be empty');
    const t1 = { updatedAt: 'a', layers: [], events: [] };
    expect((await request(port, 'PUT', '/api/data', { body: JSON.stringify(t1), headers: { ...json, 'x-allmylife-base': '' } })).status === 200, 'first save failed');
    expect(JSON.parse((await request(port, 'GET', '/api/data')).body).updatedAt === 'a', 'save not read back');
    const t2 = { updatedAt: 'b', layers: [], events: [] };
    expect((await request(port, 'PUT', '/api/data', { body: JSON.stringify(t2), headers: { ...json, 'x-allmylife-base': 'stale' } })).status === 409, 'stale save not refused');
    expect((await request(port, 'PUT', '/api/data', { body: '{"x":1}', headers: json })).status === 400, 'bad timeline accepted');
    expect((await request(port, 'GET', '/api/data', { headers: { Host: 'evil.example' } })).status === 403, 'foreign host allowed');
    expect((await request(port, 'GET', '/../package.json')).status !== 200, 'path escape allowed');
    expect(fs.existsSync(path.join(dir, 'allmylife.json')), 'no file written');
    expect(fs.readdirSync(path.join(dir, 'backups')).length === 1, 'no daily backup');
    // The page may only run AllMyLife's own scripts.
    const home = await new Promise((resolve) => http.get({ host: '127.0.0.1', port, path: '/', headers: { Host: `localhost:${port}` } }, (res) => { res.resume(); resolve(res.headers); }));
    expect(/script-src 'self'/.test(home['content-security-policy'] || ''), 'the page has no content security policy');
    // A stamp saved as a number still matches the same stamp sent back as text.
    const t3 = { updatedAt: 5, layers: [], events: [] };
    expect((await request(port, 'PUT', '/api/data', { body: JSON.stringify(t3), headers: { ...json, 'x-allmylife-force': '1' } })).status === 200, 'forced save failed');
    expect((await request(port, 'PUT', '/api/data', { body: JSON.stringify({ ...t3, updatedAt: 'c' }), headers: { ...json, 'x-allmylife-base': '5' } })).status === 200, 'a numeric stamp was taken for another window');
    // The close-time save may name two versions (one confirmed, one still on its way): either counts.
    expect((await request(port, 'POST', '/api/data?base=old&base=c', { body: JSON.stringify({ ...t3, updatedAt: 'c' }), headers: json })).status === 200, 'a close-time save with two versions was refused');
    expect((await request(port, 'POST', '/api/data?base=old&base=older', { body: JSON.stringify({ ...t3, updatedAt: 'z' }), headers: json })).status === 409, 'a stale close-time save was accepted');
    // Backups hold only the photos the timeline still uses.
    const img = { 'Content-Type': 'image/jpeg' };
    for (const n of ['keep01.jpg', 'keep01.thumb.jpg', 'gone01.jpg', 'gone01.thumb.jpg']) {
      expect((await request(port, 'PUT', `/api/photos/${n}`, { body: 'x'.repeat(50), headers: img })).status === 200, `photo ${n} not stored`);
    }
    const t4 = { updatedAt: 'd', layers: [], events: [{ id: 'e1', photos: [{ id: 'p1', file: 'keep01.jpg', thumb: 'keep01.thumb.jpg' }] }] };
    expect((await request(port, 'PUT', '/api/data', { body: JSON.stringify(t4), headers: { ...json, 'x-allmylife-base': 'c' } })).status === 200, 'save with a photo failed');
    // The undo history is kept only for the timeline as it is on disk.
    const hist = (stamp) => JSON.stringify({ version: 1, stamp, past: [], future: [] });
    expect((await request(port, 'PUT', '/api/history', { body: hist('d'), headers: json })).status === 200, 'the undo history was not saved');
    expect((await request(port, 'PUT', '/api/history', { body: hist('old'), headers: json })).status === 409, 'an undo history for an older timeline replaced the newer one');
    expect(JSON.parse((await request(port, 'GET', '/api/history')).body).stamp === 'd', 'the undo history did not read back');
    const zip = (await request(port, 'GET', '/api/backup.zip')).body;
    expect(zip.includes('photos/keep01.jpg') && zip.includes('photos/keep01.thumb.jpg'), 'a photo in use is missing from the backup');
    expect(!zip.includes('gone01'), 'a photo no memory uses went into the backup');
    expect(JSON.stringify(JSON.parse((await request(port, 'GET', '/api/backup.zip?check=1')).body).missing) === '{"photos":0,"videos":0}', 'the backup check misses photos that are there');
    // A photo the timeline names whose file is gone (its thumbnail still there): the backup's check says so.
    fs.renameSync(path.join(dir, 'photos', 'keep01.jpg'), path.join(dir, 'away.jpg'));
    const lacks = JSON.parse((await request(port, 'GET', '/api/backup.zip?check=1')).body);
    expect(lacks.photos === 0 && lacks.missing.photos === 1 && lacks.missing.videos === 0, `a backup without a photo's original does not say so: ${JSON.stringify(lacks)}`);
    // Start over's backup names how many the person was told of: one more gone by then, and there is no backup.
    expect((await request(port, 'GET', '/api/backup.zip?lacks=0')).status === 409, 'a backup went ahead with more photos missing than the person was told');
    expect((await request(port, 'GET', '/api/backup.zip?lacks=1')).status === 200, 'a backup without the photo the person was told of was refused');
    fs.renameSync(path.join(dir, 'away.jpg'), path.join(dir, 'photos', 'keep01.jpg'));
    // Photos that can't be read stop a backup: one without them must never look complete.
    fs.renameSync(path.join(dir, 'photos'), path.join(dir, 'photos-away'));
    fs.writeFileSync(path.join(dir, 'photos'), 'not a folder');
    expect((await request(port, 'GET', '/api/backup.zip?check=1')).status === 500, 'a backup went ahead without the photos it could not read');
    fs.rmSync(path.join(dir, 'photos'));
    fs.renameSync(path.join(dir, 'photos-away'), path.join(dir, 'photos'));
  } finally {
    child.kill();
  }
}

// ---------- bigsave: one limit everywhere, and what a timeline near it costs the server ----------
// The server runs in the desktop app's main process, which also keeps the windows responsive. Until
// 13 Dec 2026 it read every save as objects and wrote it back indented (about 360 ms held at 43 MB), and its
// start-up clean-up searched every file once per leftover photo (minutes after a cancelled import).
async function bigSaveCheck() {
  const limitIn = (file, re) => {
    const m = fs.readFileSync(path.join(ROOT, file), 'utf8').match(re);
    expect(m, `${file}: its copy of the limit wasn't found`);
    return Function(`return (${m[1]});`)();
  };
  const limit = limitIn('server.js', /const MAX_JSON = ([^;]+);/);
  const inImport = limitIn('public/import.js', /const MAX_JSON = ([^;]+);/);
  const inPage = limitIn('public/app.js', /const MAX_SAVE = ([^;]+);/);
  expect(limit === inImport && limit === inPage, `the limit differs: server.js ${limit}, import.js ${inImport}, app.js ${inPage}`);
  expect(limit === 50 * 1024 * 1024, `the timeline limit is ${limit / 1048576} MB, not 50`);

  const root = tmpDir('bigsave');
  // Notes every gap over 40 ms in the server's own process, with the time it ended, and tells them when
  // asked (a line on its input). Writing each one at once made the measuring itself hold the process.
  const tick = path.join(root, 'tick.cjs');
  fs.writeFileSync(tick, "const seen = []; let last = Date.now(); setInterval(() => { const now = Date.now(); if (now - last > 40) seen.push([now - last, now]); last = now; }, 5).unref(); process.stdin.on('data', () => process.stderr.write(`stalls ${JSON.stringify(seen)}\\n`));\n");
  const startServer = async (dir, port) => {
    const t0 = Date.now();
    const child = spawn(process.execPath, ['--require', tick, path.join(ROOT, 'server.js')], { env: { ...process.env, ALLMYLIFE_PORT: String(port), ALLMYLIFE_DATA_DIR: dir }, stdio: 'pipe', windowsHide: true });
    child.stdin.on('error', () => {});
    let err = '';
    child.stderr.on('data', (d) => (err += d));
    const stalls = async () => {
      err = '';
      child.stdin.write('?\n');
      for (let i = 0; i < 100 && !/stalls .*\n/.test(err); i++) await new Promise((r) => setTimeout(r, 20));
      const m = err.match(/stalls (.*)\n/);
      expect(m, 'the server did not say how long it stalled');
      return JSON.parse(m[1]).map(([ms, at]) => ({ ms, at }));
    };
    await new Promise((resolve, reject) => {
      child.stdout.on('data', (d) => String(d).includes('AllMyLife is running') && resolve());
      child.on('exit', () => reject(new Error('server stopped')));
      setTimeout(() => reject(new Error('server did not start')), 60000);
    });
    return { child, stalls, startMs: Date.now() - t0 };
  };
  const json = { 'Content-Type': 'application/json' };
  const dir = path.join(root, 'data');
  fs.mkdirSync(dir);
  const s = await startServer(dir, 4796);
  try {
    // A made-up timeline at about 85% of the limit (about 44 MB), shaped like imported days.
    const events = [];
    const text = 'A made-up walk by the sea. ';
    const file = (n, j) => `fb${String(n * 4 + j).padStart(22, '0')}`;
    let size = 0;
    for (let n = 0; size < 0.85 * limit; n++) {
      const day = `20${String(n % 20).padStart(2, '0')}-0${(n % 9) + 1}-1${n % 9}`;
      const photos = [0, 1, 2].map((j) => ({ id: `ph${n}x${j}`, file: `${file(n, j)}.jpg`, thumb: `${file(n, j)}.thumb.jpg`, key: `fbm-${n}${j}`, time: `${day}T1${j}:00:00`, cap: j ? '' : text }));
      const posts = [0, 1, 2].map((j) => ({ id: `p${n}x${j}`, key: `fbp-${n}-${j}`, time: `${day}T1${j}:30:00`, text: text.repeat(j + 1), photos: [`ph${n}x${j}`], place: j === 1 ? { name: 'Made-up Bay', lat: 51.5, lng: -0.1, cc: 'GB' } : undefined, url: 'https://www.facebook.com/dyi/l/?l=x' }));
      const ev = { id: `ev${n}`, layerId: 'l1', title: `Day ${n}`, start: day, notes: text, tags: ['Facebook'], source: { kind: 'facebook', part: 'posts', day }, posts, photos };
      size += JSON.stringify(ev).length + 1;
      events.push(ev);
    }
    const body = Buffer.from(JSON.stringify({ app: 'AllMyLife', version: 3, updatedAt: 'big1', settings: {}, layers: [{ id: 'l1', name: 'Days', color: '#336699', kind: 'moment' }], events }));
    const t0 = Date.now();
    const r = await request(4796, 'PUT', '/api/data', { body, headers: { ...json, 'x-allmylife-base': '' } });
    const t1 = Date.now();
    expect(r.status === 200, `a ${(body.length / 1048576).toFixed(0)} MB timeline wasn't saved: ${r.status} ${r.body}`);
    const during = (await s.stalls()).filter((x) => x.at >= t0 && x.at - x.ms <= t1 + 50).map((x) => x.ms);
    const worst = Math.max(0, ...during);
    const held = during.reduce((a, b) => a + b, 0);
    expect(worst < 100 && held < 150, `saving ${(body.length / 1048576).toFixed(0)} MB held the server's process for ${held} ms (${worst} ms in one go)`);
    // Written as it came (compact), the daily copy too: still plain JSON, so older versions open it.
    expect(fs.readFileSync(path.join(dir, 'allmylife.json')).equals(body), 'the saved file is not the timeline as the page sent it');
    const copies = fs.readdirSync(path.join(dir, 'backups'));
    expect(copies.length === 1 && fs.readFileSync(path.join(dir, 'backups', copies[0])).equals(body), 'the daily copy is not the timeline as saved');
    expect((await request(4796, 'GET', '/api/data')).buf.equals(body), 'the large timeline did not read back');
    // The server remembers the version it saved, but not when the file changed behind its back.
    const small = (stamp) => JSON.stringify({ updatedAt: stamp, layers: [], events: [] });
    fs.writeFileSync(path.join(dir, 'allmylife.json'), small('outside'));
    expect((await request(4796, 'PUT', '/api/data', { body: small('mine'), headers: { ...json, 'x-allmylife-base': 'big1' } })).status === 409, 'a save over a file changed by someone else was accepted');
    expect((await request(4796, 'PUT', '/api/history', { body: JSON.stringify({ version: 1, stamp: 'big1', past: [], future: [] }), headers: json })).status === 409, 'an Undo history for a version no longer on disk was accepted');
    expect((await request(4796, 'PUT', '/api/data', { body: small('mine'), headers: { ...json, 'x-allmylife-base': 'outside' } })).status === 200, 'a save over the version on disk was refused');
    expect((await request(4796, 'PUT', '/api/history', { body: JSON.stringify({ version: 1, stamp: 'mine', past: [], future: [] }), headers: json })).status === 200, 'the Undo history of the version on disk was refused');
    expect((await request(4796, 'PUT', '/api/history', { body: '{"version":1,"stamp":"mine","past":[]', headers: json })).status === 400, 'an Undo history cut short was accepted');
    expect((await request(4796, 'PUT', '/api/data', { body: '{"updatedAt":"x","layers":[],"events":[]', headers: { ...json, 'x-allmylife-force': '1' } })).status === 400, 'a timeline cut short was accepted');
    const over = await request(4796, 'PUT', '/api/data', { body: Buffer.alloc(limit + 10, 32), headers: { ...json, 'x-allmylife-force': '1' } }).catch(() => ({ status: 413 }));
    expect(over.status === 413, `a timeline over the limit got ${over.status}`);
    // The server cuts the connection on it, which the line above takes for a refusal: it must still be running.
    expect((await request(4796, 'GET', '/api/data').catch(() => ({}))).status === 200, 'the server stopped on a timeline over the limit');
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8')).updatedAt === 'mine', 'a refused save changed the file');
  } finally {
    s.child.kill();
  }

  // After a cancelled import: 2,000 leftover photos over a week old, one 8 MB timeline (and its history)
  // naming 100 of them and 32,000 others. Starting (which fills the library from the memories) stays
  // quick and removes nothing; the report of unused files searches each file once, not once per photo.
  const dir2 = path.join(root, 'tidy');
  const photos = path.join(dir2, 'photos');
  fs.mkdirSync(photos, { recursive: true });
  const old = (Date.now() - 8 * 24 * 3600 * 1000) / 1000;
  const names = Array.from({ length: 2000 }, (_, i) => `fb${String(i).padStart(22, '0')}`);
  for (const n of names) {
    fs.writeFileSync(path.join(photos, `${n}.jpg`), 'x');
    fs.utimesSync(path.join(photos, `${n}.jpg`), old, old);
  }
  // Other memories with their own photos, named as an import names them (fb + 22 hex digits).
  const hex = (i) => require('crypto').createHash('sha256').update(String(i)).digest('hex').slice(0, 22);
  const filler = Array.from({ length: 16000 }, (_, i) => ({ id: `e${i}`, title: `Day ${i}`, notes: 'A made-up walk by the sea. '.repeat(10), photos: [0, 1].map((j) => ({ id: `q${i}x${j}`, file: `fb${hex(i * 2 + j)}.jpg`, thumb: `fb${hex(i * 2 + j)}.thumb.jpg` })) }));
  const kept = names.slice(0, 100).map((n, i) => ({ id: `k${i}`, photos: [{ id: `p${i}`, file: `${n}.jpg`, thumb: `${n}.jpg` }] }));
  const tl = JSON.stringify({ updatedAt: 'a', layers: [], events: [...filler, ...kept] });
  fs.writeFileSync(path.join(dir2, 'allmylife.json'), tl);
  fs.writeFileSync(path.join(dir2, 'undo-history.json'), JSON.stringify({ version: 1, stamp: 'a', past: [{ label: 'x', diff: { lists: { events: { ch: [['e1', JSON.stringify(filler)]] } } } }], future: [] }));
  const s2 = await startServer(dir2, 4794);
  s2.child.kill();
  expect(fs.readdirSync(photos).length === 2000, `starting removed photos: ${fs.readdirSync(photos).length} of 2,000 left`);
  expect(s2.startMs < 2000, `with 2,000 leftover photos and 32,000 in memories AllMyLife took ${s2.startMs} ms to start`);
  const rep = await serverEval(dir2, 'const t0 = Date.now(); const r = await s.tidyPhotos(); return { n: r.unused.length, ms: Date.now() - t0 };', 4794);
  expect(rep.n === 1900, `the report found ${rep.n} unused photos instead of 1,900`);
  expect(rep.ms < 2000, `the report of unused photos took ${rep.ms} ms (searching each file once per photo took 4.5 s)`);
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

// ---------- desktop (Electron, quiet) ----------
// Polls the window in front while the app runs, so we can prove AllMyLife never jumps forward. It records
// each program's path: only this project's own Electron counts, not another Electron app Ali has open.
// This project's own Electron (the test windows), among the program paths watchForeground saw.
const OWN_ELECTRON = path.dirname(require('electron')).toLowerCase();
const testWindowInFront = (seen) => seen.split('|').some((p) => p.trim().toLowerCase().startsWith(OWN_ELECTRON));
function watchForeground(seconds) {
  const ps = `
Add-Type @"
using System; using System.Runtime.InteropServices;
public class FG { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); }
"@
$end = (Get-Date).AddSeconds(${seconds}); $seen = @{}
while ((Get-Date) -lt $end) { $p = 0; [void][FG]::GetWindowThreadProcessId([FG]::GetForegroundWindow(), [ref]$p)
  try { $seen[(Get-Process -Id $p).Path] = 1 } catch {}; Start-Sleep -Milliseconds 150 }
$seen.Keys -join '|'`;
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'pipe', windowsHide: true });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  return { stop: () => new Promise((r) => (child.exitCode !== null ? r(out) : child.on('exit', () => r(out)))), kill: () => child.kill() };
}
// ---------- storage (electron/storage.cjs, plain Node) ----------
async function storageCheck() {
  const st = require('../electron/storage.cjs');
  const root = tmpDir('storage');
  const cur = path.join(root, 'current');
  fs.mkdirSync(path.join(cur, 'photos'), { recursive: true });
  fs.mkdirSync(path.join(cur, 'backups'), { recursive: true });
  fs.writeFileSync(path.join(cur, 'allmylife.json'), JSON.stringify({ updatedAt: 'x', layers: [], events: [{ id: 'a' }, { id: 'b' }] }));
  fs.writeFileSync(path.join(cur, 'photos', 'abc123.jpg'), Buffer.alloc(5000, 1));
  fs.writeFileSync(path.join(cur, 'photos', 'abc123.thumb.jpg'), Buffer.alloc(500, 2));
  fs.writeFileSync(path.join(cur, 'backups', 'allmylife-2026-11-30.json'), '{}');
  fs.writeFileSync(path.join(cur, 'allmylife.json.tmp'), 'half');
  // A restore a stop left half done: its library, and the timeline to go back to if that can't be used.
  fs.writeFileSync(path.join(cur, 'library.restore.db'), 'the backup’s library');
  fs.writeFileSync(path.join(cur, 'allmylife.before-a1_B-2.json'), '{"title":"before"}');
  // Which folder a pick turns into
  const empty = path.join(root, 'empty');
  fs.mkdirSync(empty);
  const busy = path.join(root, 'Documents');
  fs.mkdirSync(busy);
  fs.writeFileSync(path.join(busy, 'letter.docx'), 'x');
  expect(st.resolveTarget(empty) === empty, 'an empty folder should be used as it is');
  expect(st.resolveTarget(busy) === path.join(busy, 'AllMyLife'), 'a busy folder should get an AllMyLife folder inside');
  expect(st.resolveTarget(cur) === cur, 'a folder with a timeline should be used as it is');
  expect(st.timelineInfo(cur).memories === 2 && st.timelineInfo(cur).photos === 1, 'timeline info is wrong');
  // Videos share the photos folder but are counted apart (and their stills not at all).
  const withVideo = path.join(root, 'with-video');
  fs.mkdirSync(path.join(withVideo, 'photos'), { recursive: true });
  fs.writeFileSync(path.join(withVideo, 'allmylife.json'), JSON.stringify({ updatedAt: 'v', layers: [], events: [] }));
  for (const n of ['abc123.jpg', 'abc123.thumb.jpg', 'fbaa11.mp4', 'fbaa11.thumb.jpg', 'fbbb22.webm', 'fbcc33.mp4.1-1.tmp']) fs.writeFileSync(path.join(withVideo, 'photos', n), 'x');
  const vi = st.timelineInfo(withVideo);
  expect(vi.photos === 1 && vi.videos === 2, `videos were counted as photos: ${JSON.stringify(vi)}`);
  // Folders it refuses
  expect(st.problemWith(cur, { current: cur }), 'the same folder should be refused');
  expect(st.problemWith(path.join(cur, 'photos'), { current: cur }), 'a folder inside the current one should be refused');
  expect(st.problemWith(path.join(root, 'app', 'x'), { current: cur, appDirs: [path.join(root, 'app')] }), 'the app folder should be refused');
  expect(!st.problemWith(empty, { current: cur }), 'an empty folder should be fine');
  // Move: everything copied and checked, the old folder untouched, the half-written file left out
  const to = path.join(busy, 'AllMyLife');
  let last = 0;
  const r = await st.switchTo({ from: cur, to, mode: 'move', onProgress: (p) => (last = p) });
  expect(r.files === 6 && last === 100, `move copied ${r.files} files, progress ${last}`);
  for (const f of ['allmylife.json', 'library.restore.db', 'allmylife.before-a1_B-2.json', 'photos/abc123.jpg', 'photos/abc123.thumb.jpg', 'backups/allmylife-2026-11-30.json']) {
    expect(fs.existsSync(path.join(to, f)), `${f} missing after the move`);
    expect(fs.existsSync(path.join(cur, f)), `${f} gone from the old folder`);
  }
  expect(!fs.existsSync(path.join(to, 'allmylife.json.tmp')), 'a half-written file was copied');
  // Replace: the other timeline is kept in its backups
  const other = path.join(root, 'other');
  fs.mkdirSync(path.join(other, 'backups'), { recursive: true });
  fs.writeFileSync(path.join(other, 'allmylife.json'), JSON.stringify({ updatedAt: 'theirs', layers: [], events: [] }));
  fs.writeFileSync(path.join(other, 'backups', 'allmylife-2026-11-30.json'), 'their backup');
  // Move refuses a folder where a timeline appeared after it was chosen
  let refused = false;
  try {
    await st.switchTo({ from: cur, to: other, mode: 'move' });
  } catch {
    refused = true;
  }
  expect(refused && JSON.parse(fs.readFileSync(path.join(other, 'allmylife.json'), 'utf8')).updatedAt === 'theirs', 'move overwrote a timeline');
  fs.writeFileSync(path.join(other, 'list-import.json'), '{}'); // a list half added to the timeline that was there
  await st.switchTo({ from: cur, to: other, mode: 'replace' });
  expect(!fs.existsSync(path.join(other, 'list-import.json')), 'a replaced timeline left its unfinished list behind');
  expect(fs.readFileSync(path.join(other, 'backups', 'allmylife-2026-11-30.json'), 'utf8') === 'their backup', 'replace overwrote their daily backup');
  expect(JSON.parse(fs.readFileSync(path.join(other, 'allmylife.json'), 'utf8')).updatedAt === 'x', 'replace did not copy ours');
  const kept = fs.readdirSync(path.join(other, 'backups')).filter((n) => n.startsWith('replaced-'));
  expect(kept.length === 1 && JSON.parse(fs.readFileSync(path.join(other, 'backups', kept[0]), 'utf8')).updatedAt === 'theirs', 'replace lost their timeline');
  // The remembered choice
  const ud = path.join(root, 'userdata');
  expect(st.readConfig(ud).custom === false && st.readConfig(ud).dataDir === path.join(ud, 'data'), 'default folder is wrong');
  st.writeConfig(ud, to);
  expect(st.readConfig(ud).custom && st.samePath(st.readConfig(ud).dataDir, to), 'chosen folder not remembered');
  st.writeConfig(ud, path.join(ud, 'data'));
  expect(st.readConfig(ud).custom === false, 'going back to the standard folder did not stick');
  expect(!st.isFolder(path.join(root, 'nope')) && st.isFolder(cur), 'isFolder is wrong');
  // When AllMyLife must not start on the chosen folder
  st.writeConfig(ud, to);
  expect(st.readConfig(ud).hasTimeline && !st.isMissing(st.readConfig(ud)), 'a folder with its timeline should open');
  fs.renameSync(to, `${to} away`);
  fs.mkdirSync(to);
  expect(st.isMissing(st.readConfig(ud)), 'a folder with nothing in it any more (OneDrive not synced) should count as missing');
  fs.rmdirSync(to);
  fs.renameSync(`${to} away`, to);
  fs.writeFileSync(path.join(ud, 'folder.json'), '{ broken');
  expect(st.readConfig(ud).broken && st.isMissing(st.readConfig(ud)), 'an unreadable folder setting should not fall back silently');
  expect(!fs.existsSync(path.join(ud, 'folder.json.tmp')), 'folder setting left a temporary file');
  // 'use' needs a real timeline, except the standard folder
  let noUse = false;
  try {
    await st.switchTo({ from: cur, to: empty, mode: 'use' });
  } catch {
    noUse = true;
  }
  expect(noUse, "'use' accepted a folder without a timeline");
  await st.switchTo({ from: cur, to: path.join(root, 'standard'), mode: 'use', allowEmpty: true });
  // A brand-new AllMyLife with nothing saved yet can still switch folders
  const fresh = path.join(root, 'fresh');
  fs.mkdirSync(fresh);
  const r2 = await st.switchTo({ from: fresh, to: path.join(root, 'fresh-target'), mode: 'move' });
  expect(r2.files === 0 && st.isFolder(path.join(root, 'fresh-target')), 'a new AllMyLife could not switch folders');
}

// The missing-folder screen: a chosen folder that's gone must not get an empty timeline.
async function missing() {
  const electronExe = require('electron');
  const appPath = BUILT ? path.join(ROOT, 'release', 'win-unpacked', 'resources', 'app.asar') : ROOT;
  const dir = tmpDir('missing');
  const gone = path.join(dir, 'USB drive', 'AllMyLife');
  fs.mkdirSync(path.join(dir, 'userdata'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'userdata', 'folder.json'), JSON.stringify({ dataDir: gone }));
  const report = path.join(dir, 'report.json');
  const child = spawn(electronExe, [appPath], {
    env: { ...process.env, ALLMYLIFE_TEST_QUIET: '1', ALLMYLIFE_DATA_DIR: path.join(dir, 'data'), ALLMYLIFE_TEST_USE_CONFIG: '1', ALLMYLIFE_TEST_REPORT: report },
    stdio: 'ignore',
    windowsHide: true,
  });
  const code1 = await ended(child, 40000);
  expect(fs.existsSync(report), 'the app wrote no report');
  const r = JSON.parse(fs.readFileSync(report, 'utf8'));
  if (r.error) throw new Error(r.error);
  closedWell(code1, 'the missing-folder screen');
  const m = r.checks.missing || {};
  expect(/can’t find your memories folder/.test(m.text) && m.text.includes(gone), `missing-folder screen says: ${m.text}`);
  expect(/Try again/.test(m.text) && /Find the folder/.test(m.text) && /Use the standard folder/.test(m.text), 'missing-folder screen lacks its buttons');
  expect(!m.serverStarted && !m.folderCreated, 'AllMyLife started a timeline in the missing folder');
  // Plug the "drive" back in: the next start must open that folder.
  fs.mkdirSync(gone, { recursive: true });
  fs.writeFileSync(path.join(gone, 'allmylife.json'), JSON.stringify({ version: 2, updatedAt: 'usb', settings: { seenVersion: VERSION }, layers: [{ id: 'l1', name: 'Home', color: '#e8892d', kind: 'period' }], events: [] }));
  fs.rmSync(report, { force: true });
  const again = spawn(electronExe, [appPath], {
    env: { ...process.env, ALLMYLIFE_TEST_QUIET: '1', ALLMYLIFE_DATA_DIR: path.join(dir, 'data'), ALLMYLIFE_TEST_USE_CONFIG: '1', ALLMYLIFE_TEST_REPORT: report },
    stdio: 'ignore',
    windowsHide: true,
  });
  const code2 = await ended(again, 40000);
  const r2 = JSON.parse(fs.readFileSync(report, 'utf8'));
  if (r2.error) throw new Error(r2.error);
  closedWell(code2, 'AllMyLife, with its folder back,');
  expect(r2.checks && r2.checks.dataDir && path.resolve(r2.checks.dataDir) === path.resolve(gone), `after the folder came back, AllMyLife opened ${r2.checks && r2.checks.dataDir}`);
  // Its Back up now stayed in the test's own folder: no Save window on the screen.
  expect(fs.readdirSync(dir).some((f) => /^AllMyLife backup .*\.zip$/.test(f)), 'the backup of a test run did not stay in its own folder');
}

// ---------- coming from LifeLine (the app's name up to 1.15.0) ----------
// A made-up LifeLine on this "computer": its settings folder, its memories folder and search keys.
function fakeLifeLine(root) {
  const ud = path.join(root, 'LifeLine');
  const data = path.join(ud, 'data');
  fs.mkdirSync(path.join(data, 'photos'), { recursive: true });
  fs.mkdirSync(path.join(data, 'backups'), { recursive: true });
  const timeline = { app: 'LifeLine', version: 3, updatedAt: 'll1', settings: { name: 'Sample', tourDone: true, seenVersion: '1.15.0' }, layers: [{ id: 'l1', name: 'Home', color: '#e8892d', kind: 'period' }],
    events: [{ id: 'e1', layerId: 'l1', title: 'First flat', start: '2001-05-01', end: '2004-09-01', photos: [{ id: 'p1', file: 'aa11.jpg', thumb: 'aa11.thumb.jpg' }] }, { id: 'e2', layerId: 'l1', title: 'Beach trip', start: '2010-07-01' }] };
  fs.writeFileSync(path.join(data, 'lifeline.json'), JSON.stringify(timeline));
  fs.writeFileSync(path.join(data, 'undo-history.json'), JSON.stringify({ version: 1, stamp: 'll1', past: [], future: [] }));
  fs.writeFileSync(path.join(data, 'photos', 'aa11.jpg'), 'photo');
  fs.writeFileSync(path.join(data, 'photos', 'aa11.thumb.jpg'), 'thumb');
  fs.writeFileSync(path.join(data, 'photos', 'bb22.mp4'), 'video');
  fs.writeFileSync(path.join(data, 'photos', 'bb22.thumb.jpg'), 'still');
  fs.writeFileSync(path.join(data, 'backups', 'lifeline-2026-12-01.json'), JSON.stringify(timeline));
  fs.writeFileSync(path.join(ud, 'search-keys.json'), JSON.stringify({ tmdb: 'made-up' }));
  return { ud, data };
}
const listAll = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map(String).sort() : []);

async function lifelineCheck() {
  const st = require('../electron/storage.cjs');
  // 1. Storage: what's found, and the copy under AllMyLife's names.
  const root = tmpDir('lifeline');
  expect(st.lifelineFolder(path.join(root, 'nothing')) === null, 'no LifeLine on the computer should give null');
  const ll = fakeLifeLine(root);
  const before = listAll(ll.data).map((f) => [f, fs.statSync(path.join(ll.data, f)).mtimeMs]);
  const found = st.lifelineFolder(ll.ud);
  expect(found && found.dir === ll.data && found.memories === 2 && found.photos === 1 && found.videos === 1, `LifeLine's folder read as ${JSON.stringify(found)}`);
  const to = path.join(root, 'allmylife');
  let space = null;
  await st.copyFromLifeLine(ll.data, to, { free: () => 1000 }).catch((e) => (space = e));
  expect(space && space.code === 'SPACE' && /free space/.test(space.message) && !fs.existsSync(path.join(to, 'allmylife.json')), `a nearly full disk: ${space && space.message}`);
  const r = await st.copyFromLifeLine(ll.data, to);
  expect(r.files === 7, `copied ${r.files} files, expected 7`);
  expect(JSON.stringify(listAll(to)) === JSON.stringify(['allmylife.json', 'backups', 'backups\\allmylife-2026-12-01.json', 'photos', 'photos\\aa11.jpg', 'photos\\aa11.thumb.jpg', 'photos\\bb22.mp4', 'photos\\bb22.thumb.jpg', 'undo-history.json']), `AllMyLife's folder after the copy: ${listAll(to)}`);
  expect(JSON.stringify(before) === JSON.stringify(listAll(ll.data).map((f) => [f, fs.statSync(path.join(ll.data, f)).mtimeMs])), "LifeLine's folder changed during the copy");
  let again = null;
  await st.copyFromLifeLine(ll.data, to).catch((e) => (again = e));
  expect(again && /already has a timeline/.test(again.message), 'a second copy over a timeline with memories was not refused');
  // An empty AllMyLife timeline (opened once, Not now) may be replaced.
  const empty = path.join(root, 'empty');
  fs.mkdirSync(empty, { recursive: true });
  fs.writeFileSync(path.join(empty, 'allmylife.json'), JSON.stringify({ version: 3, updatedAt: 'x', settings: {}, layers: [], events: [] }));
  await st.copyFromLifeLine(ll.data, empty);
  expect(JSON.parse(fs.readFileSync(path.join(empty, 'allmylife.json'), 'utf8')).events.length === 2, 'an empty AllMyLife timeline was not replaced');
  expect(fs.readdirSync(path.join(empty, 'backups')).some((f) => /^replaced-.*\.json$/.test(f)), 'the empty AllMyLife timeline was not kept in backups/ before being replaced');
  // A photos folder that is a junction to another drive is followed.
  const linked = fakeLifeLine(path.join(root, 'linked'));
  const elsewhere = path.join(root, 'other drive photos');
  fs.renameSync(path.join(linked.data, 'photos'), elsewhere);
  fs.symlinkSync(elsewhere, path.join(linked.data, 'photos'), 'junction');
  const viaLink = path.join(root, 'via-link');
  await st.copyFromLifeLine(linked.data, viaLink);
  expect(fs.existsSync(path.join(viaLink, 'photos', 'bb22.mp4')) && !fs.lstatSync(path.join(viaLink, 'photos')).isSymbolicLink(), 'photos behind a junction were not copied');
  let same = null;
  await st.copyFromLifeLine(linked.data, linked.data).catch((e) => (same = e));
  expect(same && /same folder/.test(same.message), 'copying a folder onto itself was not refused');
  // A copy that fails half-way leaves nothing behind.
  const broken = path.join(root, 'broken');
  fs.mkdirSync(path.join(broken, 'undo-history.json'), { recursive: true }); // a folder where a file goes: that copy fails
  let failed = null;
  await st.copyFromLifeLine(ll.data, broken).catch((e) => (failed = e));
  expect(failed && JSON.stringify(listAll(broken)) === JSON.stringify(['undo-history.json']), `a failed copy left ${listAll(broken)}`);
  // A chosen folder that's gone, and an unreadable folder.json.
  fs.writeFileSync(path.join(ll.ud, 'folder.json'), JSON.stringify({ dataDir: path.join(root, 'USB drive', 'LifeLine'), hasTimeline: true }));
  const gone = st.lifelineFolder(ll.ud);
  expect(gone && gone.missing && gone.dir === path.join(root, 'USB drive', 'LifeLine'), `an unplugged drive read as ${JSON.stringify(gone)}`);
  fs.writeFileSync(path.join(ll.ud, 'folder.json'), '{oops');
  expect(st.lifelineFolder(ll.ud).missing, 'an unreadable folder.json should count as missing');

  // 2. The desktop app's first start: unplugged drive, full disk, the copy and the welcome, a second start.
  const electronExe = require('electron');
  const appPath = BUILT ? path.join(ROOT, 'release', 'win-unpacked', 'resources', 'app.asar') : ROOT;
  const dir = tmpDir('lifeline-desktop');
  const lld = fakeLifeLine(dir);
  const data = path.join(dir, 'data');
  const report = path.join(dir, 'report.json');
  const start = async (act, extra = {}) => {
    fs.rmSync(report, { force: true });
    const child = spawn(electronExe, [appPath], {
      env: { ...process.env, ALLMYLIFE_TEST_QUIET: '1', ALLMYLIFE_DATA_DIR: data, ALLMYLIFE_TEST_REPORT: report, ALLMYLIFE_TEST_LIFELINE_DIR: lld.ud, ALLMYLIFE_TEST_LIFELINE_ACT: act, ALLMYLIFE_TEST_LIFELINE_SHOT: `lifeline-${act}-${extra.ALLMYLIFE_TEST_LIFELINE_FREE ? 'space' : 'run'}`, ...(SHOTS ? { ALLMYLIFE_TEST_SHOTS: SHOTS } : {}), ...extra, ELECTRON_ENABLE_LOGGING: '' },
      stdio: 'ignore',
      windowsHide: true,
    });
    const code = await ended(child, 45000);
    expect(fs.existsSync(report), 'the app wrote no report');
    const out = JSON.parse(fs.readFileSync(report, 'utf8'));
    if (out.error) throw new Error(out.error);
    closedWell(code, 'AllMyLife');
    return out.checks.lifeline;
  };
  // An unplugged drive: say so, and Not now starts AllMyLife empty.
  fs.writeFileSync(path.join(lld.ud, 'folder.json'), JSON.stringify({ dataDir: path.join(dir, 'USB drive', 'LifeLine'), hasTimeline: true }));
  let c = await start('notnow');
  expect(c.first && c.first.title === 'AllMyLife can’t reach your LifeLine memories' && c.first.text.includes(path.join(dir, 'USB drive', 'LifeLine')), `unplugged drive: ${JSON.stringify(c.first)}`);
  expect(!c.record && !listAll(path.join(data, 'photos')).length, 'something was copied from an unplugged drive');
  fs.rmSync(path.join(lld.ud, 'folder.json'));
  // A full disk: say so, copy nothing.
  c = await start('notnow', { ALLMYLIFE_TEST_LIFELINE_FREE: '1000' });
  expect(c.first && c.first.title === 'Your LifeLine timeline couldn’t be copied' && /free space/.test(c.first.text) && /Nothing in LifeLine’s folder was changed/.test(c.first.text), `full disk: ${JSON.stringify(c.first)}`);
  expect(!c.record && !listAll(path.join(data, 'photos')).length, 'something was copied onto a full disk');
  // The copy, then the welcome with what came across.
  c = await start('welcome');
  expect(c.first && c.first.title === 'LifeLine is now AllMyLife' && /2 memories, 1 photo and 1 video/.test(c.first.text) && /untouched, as a backup/.test(c.first.text), `welcome: ${JSON.stringify(c.first)}`);
  expect(c.events === 2 && c.keys && c.record && c.record.welcomed === true && !c.after, `after the welcome: ${JSON.stringify({ events: c.events, keys: c.keys, record: c.record, after: c.after })}`);
  expect(fs.existsSync(path.join(data, 'photos', 'bb22.mp4')) && fs.existsSync(path.join(data, 'backups', 'allmylife-2026-12-01.json')), 'photos, videos or daily copies did not come across');
  expect(fs.existsSync(path.join(lld.data, 'lifeline.json')) && fs.existsSync(path.join(lld.data, 'photos', 'aa11.jpg')), "LifeLine's folder lost files");
  // The next start: no dialog, no second copy.
  c = await start('none');
  expect(!c.first && c.events === 2, `second start: ${JSON.stringify(c)}`);
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

// Snapshot → Save picture… in the desktop app: the file is saved and the toast says where, with Show.
function desktopSnapshot(sn, pictures) {
  sn = sn || {};
  const pngs = fs.readdirSync(pictures).filter((f) => /^AllMyLife snapshot .*\.png$/.test(f));
  expect(sn.label === 'Save picture…', `Snapshot button: "${sn.label}"`);
  expect(pngs.length === 1 && fs.statSync(path.join(pictures, pngs[0])).size > 1000, `snapshot file: ${pngs.join(', ') || 'none'}`);
  expect(sn.last && path.resolve(sn.last) === path.resolve(pictures, pngs[0] || ''), `snapshot path main recorded: ${sn.last}`);
  expect(/^Picture saved in .*Pictures\s*Show$/.test(sn.toast || ''), `snapshot toast: "${sn.toast}"`);
}

async function desktop() {
  const electronExe = require('electron'); // path to the dev Electron binary
  const appPath = BUILT ? path.join(ROOT, 'release', 'win-unpacked', 'resources', 'app.asar') : ROOT;
  expect(fs.existsSync(appPath), `not found: ${appPath} (run npm run dist:win first)`);
  const dir = tmpDir('desktop');
  const report = path.join(dir, 'report.json');
  // "Change folder…" picks this (instead of opening the folder picker). It has a file in it,
  // so AllMyLife should make an AllMyLife folder inside.
  const picked = path.join(dir, 'My Documents');
  fs.mkdirSync(picked);
  fs.writeFileSync(path.join(picked, 'notes.txt'), 'x');
  // Settings → Back up now saves here (instead of opening the Save window).
  const backups = path.join(dir, 'Backups');
  fs.mkdirSync(backups);
  // Snapshot → Save picture… saves here (instead of opening the Save window).
  const pictures = path.join(dir, 'Pictures');
  fs.mkdirSync(pictures);
  const realConfig = path.join(process.env.APPDATA || '', 'AllMyLife', 'folder.json');
  const realConfigBefore = fs.existsSync(realConfig) ? fs.readFileSync(realConfig, 'utf8') : null;
  // A timeline last opened in 1.0.0, so this version's What's new should open by itself.
  fs.mkdirSync(path.join(dir, 'data'));
  fs.writeFileSync(path.join(dir, 'data', 'allmylife.json'), JSON.stringify({ version: 2, updatedAt: 'seed', settings: { seenVersion: '1.0.0' }, layers: [{ id: 'l1', name: 'Home', color: '#e8892d', kind: 'period' }], events: [{ id: 'seed1', layerId: 'l1', title: 'First flat', start: '2001-05-01', end: '2004-09-01' }] }));
  const fg = watchForeground(12);
  const child = spawn(electronExe, [appPath], {
    env: { ...process.env, ALLMYLIFE_TEST_QUIET: '1', ALLMYLIFE_DATA_DIR: path.join(dir, 'data'), ALLMYLIFE_TEST_REPORT: report, ALLMYLIFE_TEST_PICK: picked, ALLMYLIFE_TEST_BACKUP_TO: backups, ALLMYLIFE_TEST_SNAPSHOT_TO: pictures, ELECTRON_ENABLE_LOGGING: '' },
    stdio: 'ignore',
    windowsHide: true,
  });
  const code = await ended(child, 60000);
  const front = (await fg.stop()).trim();
  expect(fs.existsSync(report), 'the app wrote no report (it may have crashed)');
  const r = JSON.parse(fs.readFileSync(report, 'utf8'));
  if (r.error) throw new Error(r.error);
  closedWell(code, 'AllMyLife');
  const c = r.checks;
  // Test windows open at full size behind Ali's windows (fully drawn), never taking focus.
  expect(c.quiet.quietMode && c.quiet.opacity === 1 && !c.quiet.focused, `the test window took focus or stayed see-through: ${JSON.stringify(c.quiet)}`);
  expect(c.page.title === 'AllMyLife' || /AllMyLife/.test(c.page.title), `unexpected title ${c.page.title}`);
  expect(c.page.hasTimeline, 'timeline did not load');
  expect(c.page.desktopBridge, 'update bridge missing');
  expect(c.page.safeClose, 'save-before-close step missing');
  expect(c.page.updateState && c.page.updateState.status === 'dev', `update state: ${JSON.stringify(c.page.updateState)}`);
  expect(c.page.updateRowInAbout, 'About shows no update row');
  // Everything since 1.0.0, which this timeline was last opened in, version by version; About opens the same again.
  const wnText = c.whatsNewOnStart || '';
  expect(wnText.startsWith(`What’s new in AllMyLife ${VERSION}`) && /Everything that’s changed since 1\.0\.0:/.test(wnText) && [VERSION, '2.1.0', '1.15.0', '1.2.0'].every((v) => wnText.includes(`AllMyLife ${v}\n`)) && !/AllMyLife 1\.0\.0\n/.test(wnText) && wnText.split('General performance and stability improvements.').length === 2, `What's new after updating: "${wnText}"`);
  expect(c.whatsNewFromAbout === wnText, `What's new from About: "${c.whatsNewFromAbout}"`);
  const d = c.updateDialog || '';
  expect(/AllMyLife 9\.9\.9 is available/.test(d) && d.includes(`You have ${VERSION}`) && /AllMyLife 9\.9\.9\s+Test item: it works/.test(d) && /AllMyLife 9\.8\.0\s+Older item: also listed/.test(d) && !/not this/.test(d) && /Update later/.test(d) && /Update now/.test(d), `Update dialog: "${d}"`);
  expect(/Downloading in the background… 60%/.test(c.updateDialogDownloading || ''), `Update dialog while downloading: "${c.updateDialogDownloading}"`);
  expect(/is ready/.test(c.whatsNewBeforeUpdate) && /Older item/.test(c.whatsNewBeforeUpdate) && /saves your timeline and restarts/.test(c.whatsNewBeforeUpdate), `Update dialog when ready: "${c.whatsNewBeforeUpdate}"`);
  const rows = c.updateRows || {};
  const want = { checking: 'Checking for updates', latest: 'Check for updates', available: 'Update now', downloading: '42%', ready: 'Restart to update', error: 'Try again', portable: 'doesn’t update itself' };
  for (const [s, text] of Object.entries(want)) expect((rows[s] || '').includes(text), `About, update "${s}": shows "${rows[s]}"`);
  const shown = c.updateButton || {};
  for (const s of Object.keys(want)) expect(shown[s] === ['available', 'downloading', 'ready'].includes(s), `"Update available" button ${shown[s] ? 'shown' : 'hidden'} when "${s}"`);
  const st = c.settings || {};
  expect(!st.hasX && st.heads && st.heads.join('|') === 'You|Your timeline|Keeping your memories safe|Movie and game lookup|The app|Start over…', `Settings rows: ${JSON.stringify(st.heads)}, × shown: ${st.hasX}`);
  expect(/All changes saved/.test(st.status || ''), `Settings header: "${st.status}"`);
  expect(st.update && st.update.includes(`AllMyLife ${VERSION} is up to date`) && /Checked 5 minutes ago/.test(st.update) && /Check for updates/.test(st.update), `Settings, updates: "${st.update}"`);
  expect(/Timeline\s*No backup yet/.test(st.backupBefore || '') && /Back up everything/.test(st.backupBefore), `Settings, backup before: "${st.backupBefore}"`);
  expect(/Timeline\s*today at/.test(st.backupAfter || '') && (st.backupAfter || '').includes('Backups'), `Settings, backup after: "${st.backupAfter}"`);
  expect(/All changes saved .*Last backup: today at/.test(st.pillTitle || ''), `the Saved chip's tooltip after a backup: "${st.pillTitle}"`);
  const zips = fs.readdirSync(backups).filter((f) => /^AllMyLife backup \d{4}-\d\d-\d\d \d\d\.\d\d\.zip$/.test(f));
  expect(zips.length === 1 && st.backupFile && path.resolve(st.backupFile.path) === path.resolve(backups, zips[0]), `backup file: ${zips.join(', ')} / backup.json ${JSON.stringify(st.backupFile)}`);
  expect(/Today’s backup wasn’t made/.test(st.failed || '') && /Plug the drive in/.test(st.failed) && /Last good backup: today at/.test(st.failed) && /Try again/.test(st.failed), `Settings, failed backup: "${st.failed}"`);
  // Start over erases only once its backup file is written (the Save window faked as Cancel, a failed save, a saved one).
  const so = c.startOver || {};
  const sc = so.cancelled || {}, sf = so.failed || {}, ss = so.saved || {};
  expect(sc.ticked && sc.open && sc.kept && /No backup was saved/.test(sc.msg) && /Nothing was erased/.test(sc.msg) && sc.yes === 'Back up and erase', `Start over, Save window cancelled: ${JSON.stringify(sc)}`);
  expect(sf.ticked && sf.open && sf.kept && /couldn’t be saved/.test(sf.msg) && /not-a-folder/.test(sf.msg) && /Plug the drive in, or pick another place/.test(sf.msg), `Start over, backup failed: ${JSON.stringify(sf)}`);
  expect(ss.ticked && !ss.open && !ss.kept && /^Backup saved in .*Start over · Your timeline is empty again\s*Undo$/.test(ss.toast) && !/Downloads/.test(ss.toast), `Start over, backup saved: ${JSON.stringify(ss)}`);
  const soZips = fs.existsSync(path.join(backups, 'Start over')) ? fs.readdirSync(path.join(backups, 'Start over')).filter((f) => /^AllMyLife backup .*\.zip$/.test(f)) : [];
  expect(soZips.length === 1 && zipEntries(fs.readFileSync(path.join(backups, 'Start over', soZips[0]))).some((e) => e.startsWith('allmylife.json ')), `Start over's backup file: ${soZips.join(', ') || 'none'}`);
  // The memories themselves, not only a file of that name: an erase that ran before the backup would leave it empty.
  const soSaved = JSON.parse(zipText(fs.readFileSync(path.join(backups, 'Start over', soZips[0])), 'allmylife.json')).events;
  expect(soSaved.some((e) => e.id === 'seed1' && e.title === 'First flat'), `Start over's backup does not hold the memory it erased: ${JSON.stringify(soSaved).slice(0, 200)}`);
  expect(so.undo && so.undo.clicked && so.undo.kept, `Undo after Start over: ${JSON.stringify(so.undo)}`);
  desktopSnapshot(c.snapshot, pictures);
  const rs = c.restore || {};
  const lastBackupDir = fs.existsSync(path.join(backups, 'Start over')) ? path.join(backups, 'Start over') : backups; // Start over saved the last backup there
  expect(rs.cancelAskedIn && path.resolve(rs.cancelAskedIn) === path.resolve(lastBackupDir), `Restore from backup: the Open window started in "${rs.cancelAskedIn}", not the last backup's folder`);
  expect(rs.afterCancel && !rs.afterCancel.modalOpen && !rs.afterCancel.toast, `Restore from backup, cancelled: ${JSON.stringify(rs.afterCancel)}`);
  expect(rs.askedIn && path.resolve(rs.askedIn) === path.resolve(lastBackupDir), `Restore from backup: asked in "${rs.askedIn}"`);
  expect(/Replace your timeline with this backup\?/.test(rs.confirm || '') && /Saved [^.]*\d{4}\./.test(rs.confirm) && /You can undo right after/.test(rs.confirm), `Restore from backup, confirm: "${rs.confirm}"`);
  expect(/Backup restored/.test(rs.done || '') && /Undo/.test(rs.done) && rs.saved, `Restore from backup, after Replace: "${rs.done}"`);
  expect(/AllMyLife 9\.9\.9 is ready to install/.test(st.ready || '') && st.ready.includes(`You have ${VERSION}`) && /Restart to update/.test(st.ready), `Settings, update ready: "${st.ready}"`);
  // A download that fails after "Update now": the dialog says so, "Update available" stays, Settings
  // doesn't say "Couldn't check", and keyboard focus stays on the update buttons.
  const uf = c.updateFailed || {};
  expect(c.updateFocus === 'Update later', `keyboard focus after "Update now" greyed out: ${c.updateFocus}`);
  expect(/The download didn’t finish/.test(uf.dialog || '') && /Try again/.test(uf.dialog) && uf.button, `the update dialog after a failed download: ${JSON.stringify(uf)}`);
  expect(/The download didn’t finish/.test(uf.settings || '') && !/Couldn’t check/.test(uf.settings) && /Try again/.test(uf.settings), `Settings after a failed download: "${uf.settings}"`);
  expect(uf.focusAfterRedraw === 'now', `keyboard focus after Settings redrew its updates: ${uf.focusAfterRedraw}`);
  const a = c.autoDownload || {};
  expect(a.shown && a.before === true && a.after === false && a.stateAfter === false, `Download updates automatically: ${JSON.stringify(a)}`);
  expect(a.file && a.file.autoDownload === false && a.fileBack && a.fileBack.autoDownload === true, `updates.json: ${JSON.stringify(a)}`);
  expect(c.withoutSecret === 403, `a program without the secret got ${c.withoutSecret} from the app's server`);
  expect(c.version.version === VERSION, `version ${c.version.version} ≠ ${VERSION}`);
  expect(c.save.putStatus === 200 && c.save.savedBack, `save failed: ${JSON.stringify(c.save)}`);
  // Your photos → Save copies (the folder picker faked as "My Documents").
  const pc = c.photoCopies || {};
  const copies = fs.readdirSync(picked).filter((f) => /\.jpg$/.test(f)).sort();
  expect(pc.first && pc.first.saved === 2 && pc.first.failed === 0 && pc.again && pc.again.saved === 1 && pc.none && pc.none.saved === 0 && pc.none.failed === 1, `Save copies answered ${JSON.stringify(pc)}`);
  expect(copies.join('|') === '2020-01-02 Beach day.jpg|2020-01-02 Beach day (2).jpg|2021-06-05 Lisbon.jpg|con photo.jpg'.split('|').sort().join('|') && copies.every((f) => fs.readFileSync(path.join(picked, f), 'utf8') === (f.startsWith('2021') ? 'copy-me-too' : 'copy-me')), `Save copies made: ${copies.join(', ')}`);
  expect(c.pvCopies && c.pvCopies.saved === 1 && c.pvCopies.failed === 2, `Save copies of the Photos and Videos folder (${c.pvFolderSet}) answered ${JSON.stringify(c.pvCopies)}`);
  expect(c.linksOpenOutside.includes('https://github.com/alistotleLB/AllMyLife'), 'links do not open in the normal browser');
  expect(path.resolve(c.dataDir) === path.resolve(dir, 'data'), 'wrong data folder');
  const s = c.storage || {};
  expect(s.shown && path.resolve(s.shown.path) === path.resolve(dir, 'data'), `Settings shows the folder as "${s.shown && s.shown.path}"`);
  expect(s.shown.buttons.join('|') === 'Show in File Explorer|Move to another folder…', `Settings folder buttons: ${s.shown.buttons}`);
  const target = path.join(picked, 'AllMyLife');
  expect(/Move your memories here\?/.test(s.confirm) && s.confirm.includes(target), `Change folder asked: ${s.confirm}`);
  expect(/Restarting/.test(s.after) && s.result && s.result.files >= 1, `Move did not finish: ${s.after}`);
  expect(fs.existsSync(path.join(target, 'allmylife.json')) && fs.existsSync(path.join(dir, 'data', 'allmylife.json')), 'the move lost or did not copy allmylife.json');
  expect(s.config && s.config.custom && path.resolve(s.config.dataDir) === path.resolve(target), 'the new folder was not remembered');
  const realConfigAfter = fs.existsSync(realConfig) ? fs.readFileSync(realConfig, 'utf8') : null;
  expect(realConfigAfter === realConfigBefore, 'the test changed your real AllMyLife settings');
  expect(fs.existsSync(path.join(dir, 'data', 'allmylife.json')), 'nothing saved to disk');
  // Only the test windows count (this project's own Electron); your installed AllMyLife or another Electron app may be in front.
  expect(!testWindowInFront(front), `a test window came to the front (seen: ${front})`);
}

// ---------- health: the problem log, the watch on the app, and "AllMyLife stopped responding" ----------
async function healthCheck() {
  const h = require('../electron/health.cjs');
  const dir = tmpDir('health');
  // The log: one line each, no line breaks, moved aside when full.
  const log = h.createLog(dir, { max: 400 });
  for (let i = 0; i < 12; i++) log.write(`line ${i}\nsecond half`);
  const text = fs.readFileSync(log.file, 'utf8');
  expect(fs.existsSync(path.join(dir, h.OLD_NAME)), 'the log was not moved to allmylife-log.old.txt when full');
  expect(text.split('\n').filter(Boolean).every((l) => /^\d{4}-\d\d-\d\dT[\d:.]+Z  line \d+ second half$/.test(l)), `log lines: ${text}`);
  // Only known steps and numbers from the page.
  expect(h.describeImport({ phase: 'photos', done: 2345, total: 10000 }) === 'import: copying photos, file 2,345 of 10,000', h.describeImport({ phase: 'photos', done: 2345, total: 10000 }));
  expect(h.importState({ phase: '<b>x</b>', done: 1 }) === null && h.describeImport(null) === 'no import running', 'an unknown import step was accepted');
  expect(JSON.stringify(h.importState({ phase: 'videos', done: 'x', total: 3.6, name: 'Maya' })) === '{"phase":"videos","done":0,"total":4}', 'the import state kept something it should not');
  expect(/^memory: app 100 MB, page 200 MB, graphics 50 MB, app heap 8 MB$/.test(h.describeMemory([{ type: 'Browser', memory: { privateBytes: 102400 } }, { type: 'Tab', memory: { privateBytes: 204800 } }, { type: 'GPU', memory: { workingSetSize: 51200 } }], 8 * 1048576)), 'memory line');
  // The watch: this thread stuck for 1.5 s is written down by the worker, with the last known step.
  const file = path.join(dir, 'watch.txt');
  const w = h.watchMainThread(file, () => 'import: copying photos, file 7 of 9', { stallMs: 400 });
  await new Promise((r) => setTimeout(r, 1300));
  for (const end = Date.now() + 1500; Date.now() < end; );
  await new Promise((r) => setTimeout(r, 1300));
  w.stop();
  const watched = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  expect(/The app stopped answering .*Last known: import: copying photos, file 7 of 9/.test(watched) && /The app answered again after [12] s/.test(watched), `the watch wrote: "${watched}"`);

  // The desktop app: the window stopping (faked) and the page quitting (really), with AllMyLife's own message.
  const electronExe = require('electron');
  const report = path.join(dir, 'report.json');
  fs.mkdirSync(path.join(dir, 'data'));
  fs.writeFileSync(path.join(dir, 'data', 'allmylife.json'), JSON.stringify({ version: 2, updatedAt: 'seed', settings: { seenVersion: VERSION, tourDone: true }, layers: [{ id: 'l1', name: 'Home', color: '#e8892d', kind: 'period' }], events: [] }));
  const child = spawn(electronExe, [ROOT], {
    env: { ...process.env, ALLMYLIFE_TEST_QUIET: '1', ALLMYLIFE_DATA_DIR: path.join(dir, 'data'), ALLMYLIFE_TEST_REPORT: report, ALLMYLIFE_TEST_HEALTH: '1', ELECTRON_ENABLE_LOGGING: '' },
    stdio: 'ignore',
    windowsHide: true,
  });
  const code = await ended(child, 60000);
  expect(fs.existsSync(report), 'the app wrote no report (it may have crashed)');
  const r = JSON.parse(fs.readFileSync(report, 'utf8'));
  if (r.error) throw new Error(r.error);
  closedWell(code, 'AllMyLife');
  const c = r.checks.health || {};
  expect(c.hangShown && c.hangParent && /AllMyLife stopped responding/.test(c.hangText) && /Wait/.test(c.hangText) && /Reopen/.test(c.hangText), `the message when the window stops responding: ${JSON.stringify(c.hangText)}`);
  expect(c.hangClosedWhenBack, 'the message stayed when the window responded again');
  expect(c.waitCloses, 'Wait did not close the message');
  // While an import runs, a covered or minimised window isn't slowed down (it was 45 photos a second against 3).
  expect(c.throttledBefore === true && c.throttledWhileImporting === false && c.throttledAfterReopen === false && c.throttledAfter === true, `slowing down a hidden window: ${JSON.stringify([c.throttledBefore, c.throttledWhileImporting, c.throttledAfterReopen, c.throttledAfter])}`);
  expect(c.goneShown && /AllMyLife stopped/.test(c.goneText) && /Close AllMyLife/.test(c.goneText) && /Reopen/.test(c.goneText) && !/responding|Wait/.test(c.goneText), `the message when the page stops: ${JSON.stringify(c.goneText)}`);
  expect(c.reopened && c.messageGone, `Reopen did not bring AllMyLife back: ${JSON.stringify({ reopened: c.reopened, messageGone: c.messageGone })}`);
  const l = c.log || '';
  expect(/AllMyLife \d+\.\d+\.\d+ started/.test(l), `log: no start line\n${l}`);
  expect(/Import started\. import: copying photos, file 1,234 of 10,000; memory: app \d+ MB/.test(l), `log: no import start\n${l}`);
  expect(/The window stopped responding\. import: copying photos, file 1,234 of 10,000; memory: .*page \d+ MB/.test(l), `log: no hang line\n${l}`);
  expect(/The window responds again/.test(l) && /Chose Wait\./.test(l), `log: no "responds again" or Wait\n${l}`);
  expect(/The page stopped \([a-z-]+, code -?\d+\)\. import: copying photos, file 1,234 of 10,000/.test(l) && /Chose Reopen\./.test(l), `log: no "page stopped" or Reopen\n${l}`);
  expect(/Import ended \(done\) after \d+ s/.test(l), `log: no import end\n${l}`);
  expect(!/not logged/.test(l), 'the log kept a field it should not');
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

// ---------- tour (headless Edge, nothing opens on screen) ----------
const STEPS = ['add', 'title', 'year', 'done', 'memory'];
async function tour() {
  const browser = require('./browser.cjs');
  const TITLE = 'Our first flat';
  const YEAR = '1999';
  const readSaved = (dir) => {
    try { return require('./pics-view.cjs').oldShape(JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8')), dir); } catch { return null; }
  };
  const waitSaved = async (dir, test, what, ms = 6000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const d = readSaved(dir);
      if (d && test(d)) return d;
      await browser.sleep(100);
    }
    throw new Error(`the saved file never showed: ${what}`);
  };
  const tourDone = (d) => d.settings && d.settings.tourDone;
  const noErrors = (b, label) => expect(!b.errors.length, `${label}: the page reported errors: ${b.errors.join(' | ').slice(0, 400)}`);
  const whatCan = `(() => ({ open: LLWhatCan.isOpen(), at: LLWhatCan.state().at, lead: document.querySelector('.wc-lead:not([hidden])')?.textContent ?? null }))()`;
  const tourHidden = (b) => b.waitFor(`document.querySelector('#tour').hidden`, 4000).catch(() => { throw new Error('the tour did not close'); });
  const visibleStep = (b, step, ms = 5000) =>
    b.waitFor(`!document.querySelector('#tour').hidden && document.querySelector('#tour').dataset.step === ${JSON.stringify(step)}`, ms)
      .catch(async () => { throw new Error(`the tour did not reach the "${step}" step (it is on "${await b.ev(`document.querySelector('#tour').hidden ? 'nothing' : document.querySelector('#tour').dataset.step`)}")`); });
  // The card must sit fully on screen and stay clear of the spotlight ring.
  const GEOM = `(() => {
    const c = document.querySelector('#tourCard').getBoundingClientRect();
    const ringEl = document.querySelector('#tourRing');
    const r = ringEl.getBoundingClientRect();
    const cs = getComputedStyle(ringEl);
    const ringShown = r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
    const inside = c.left >= -0.5 && c.top >= -0.5 && c.right <= innerWidth + 0.5 && c.bottom <= innerHeight + 0.5 && c.width > 0;
    const overlap = ringShown && c.left < r.right && c.right > r.left && c.top < r.bottom && c.bottom > r.top;
    return { inside, overlap, card: [c.left, c.top, c.right, c.bottom].map(Math.round), ring: ringShown ? [r.left, r.top, r.right, r.bottom].map(Math.round) : null, vp: [innerWidth, innerHeight] };
  })()`;
  async function atStep(b, step, shotFile) {
    await visibleStep(b, step);
    const n = STEPS.indexOf(step) + 1;
    expect(await b.ev(`document.querySelector('#tourCard .tour-progress').textContent.includes('Step ${n} of 5')`), `the "${step}" step does not say "Step ${n} of 5"`);
    // The card may slide into place, so give its position a moment to settle.
    let g;
    for (let i = 0; i < 20; i++) {
      g = await b.ev(GEOM);
      if (g.inside && !g.overlap) break;
      await browser.sleep(100);
    }
    expect(g.inside, `at the "${step}" step the tour card runs off the screen: ${JSON.stringify(g)}`);
    expect(!g.overlap, `at the "${step}" step the tour card covers the highlighted spot: ${JSON.stringify(g)}`);
    if (SHOTS && shotFile) await b.shot(path.join(SHOTS, `${shotFile}.png`));
  }
  async function startFresh(b) {
    await b.waitFor(`document.querySelector('#modalCard [data-skip]')`, 8000).catch(() => { throw new Error('the Welcome box did not appear on a new data folder'); });
    expect(await b.ev(`/Start my timeline/.test(document.querySelector('#modalCard button[type="submit"]')?.textContent || '')`), 'the Welcome box has no "Start my timeline" button');
    await b.click('#modalCard [data-skip]');
    await b.waitFor(`document.querySelector('#modal').hidden || !document.querySelector('#modalCard [data-skip]')`, 3000).catch(() => { throw new Error('"Skip for now" did not close the Welcome box'); });
  }
  const next = (b) => b.click('[data-tour="next"]');
  async function openForm(b) {
    await b.click('#addBtn');
    await b.waitFor(`document.querySelector('#popover form.ev-form')`, 4000).catch(() => { throw new Error('"Add" did not open the memory form'); });
  }
  async function toTitle(b) {
    await startFresh(b);
    await visibleStep(b, 'add');
    await openForm(b);
    await visibleStep(b, 'title');
  }
  async function typeTitle(b) {
    await b.click('.ev-form [name="title"]');
    await b.type(TITLE);
  }

  // ----- run 1: the full walk at 1400x900 -----
  {
    const b = await browser.open({ width: 1400, height: 900 });
    try {
      await startFresh(b);
      await atStep(b, 'add', 'tour-1-add');
      await waitSaved(b.dataDir, (d) => d.settings && d.settings.tourDone === false, 'tourDone false after Welcome closed');
      await openForm(b);
      await atStep(b, 'title', 'tour-2-title');

      // Clicking the dimmed background must not close the form or move the tour on.
      await b.click({ x: 6, y: 900 - 6 });
      await browser.sleep(300);
      expect(await b.ev(`!!document.querySelector('form.ev-form')`), 'clicking the dimmed background closed the memory form');
      expect(await b.ev(`document.querySelector('#tour').dataset.step === 'title' && !document.querySelector('#tour').hidden`), 'clicking the dimmed background changed the tour step');

      // A blank title is refused.
      await next(b);
      await browser.sleep(300);
      expect(await b.ev(`document.querySelector('#tour').dataset.step === 'title'`), 'Next moved on although the title was blank');
      expect(await b.ev(`(() => { const n = document.querySelector('#tourCard .tour-note'); return !!n && !n.hidden && getComputedStyle(n).display !== 'none' && n.textContent.trim().length > 0; })()`), 'a blank title gave no note');

      await typeTitle(b);
      await next(b);
      await atStep(b, 'year', 'tour-3-year');
      expect(await b.ev(`!!document.querySelector('#tourCard [data-tour="alt"]')`), 'the year step has no "I don’t remember" button');
      await b.click('.ev-form .yr');
      await b.type(YEAR);
      await next(b);
      await atStep(b, 'done', 'tour-4-done');
      await b.click('.ev-form button[type="submit"]');
      await b.waitFor(`!document.querySelector('form.ev-form')`, 4000).catch(() => { throw new Error('the memory form did not close after Done'); });
      await atStep(b, 'memory', 'tour-5-memory');
      expect(await b.ev(`document.querySelector('#tourCard .tour-body').textContent.includes(${JSON.stringify(TITLE)})`), 'the memory step does not show the title that was typed');
      expect(await b.ev(`document.querySelector('#tourCard .tour-body').textContent.includes('Next time, click straight on a layer at the year you want.')`), 'the memory step does not teach clicking on a layer');
      expect(await b.ev(`!!document.querySelector('#lanes [data-ev]')`), 'no memory appears on the timeline');
      expect(await b.ev(`document.querySelector('[data-tour="next"]').textContent.trim() === 'See what else I can do' && !document.querySelector('[data-tour="skip"]').offsetParent`), 'the last step does not lead to What can I do?, or still offers to skip');
      await next(b);
      await tourHidden(b);
      // The tour ends on What can I do?, on the feature after the one just tried.
      expect(JSON.stringify(await b.ev(whatCan)) === JSON.stringify({ open: true, at: 'photos', lead: 'Your first memory is on your timeline. Here is what else you can do.' }), `after the tour: ${JSON.stringify(await b.ev(whatCan))}`);
      if (SHOTS) await b.shot(path.join(SHOTS, 'tour-6-whatcan.png'));

      const d = await waitSaved(b.dataDir, (x) => tourDone(x) === true && (x.events || []).some((e) => e.title === TITLE), 'the memory and tourDone true');
      const saved = d.events.find((e) => e.title === TITLE);
      expect(JSON.stringify(saved).includes(YEAR), `the saved memory does not have the year ${YEAR}: ${JSON.stringify(saved).slice(0, 200)}`);

      await b.reload();
      await browser.sleep(1200);
      expect(await b.ev(`document.querySelector('#tour').hidden`), 'the tour started again after it was finished');
      expect(!(await b.ev(whatCan)).open, 'What can I do? opened by itself at the next start');

      // Replay from What can I do?, then skip: straight to the timeline, with a note saying where to find it.
      await b.click('#menuBtn');
      await b.click('#menu [data-act="whatcan"]');
      expect((await b.ev(whatCan)).open && (await b.ev(whatCan)).lead === null, `opened from the menu: ${JSON.stringify(await b.ev(whatCan))}`);
      await b.click('[data-wc-go="tour"]');
      await atStep(b, 'add');
      expect(!(await b.ev(whatCan)).open, 'What can I do? stayed open under the tour');
      await b.click('[data-tour="skip"]');
      await tourHidden(b);
      expect(await b.ev(`/What can I do\\?.*menu/.test(document.querySelector('#toast:not([hidden])')?.textContent || '')`), 'skipping the tour did not say where to find What can I do?');
      expect(!(await b.ev(whatCan)).open, 'skipping the tour opened What can I do?');
      // Skipped with the form open: the form closes too, and what was typed is kept.
      await b.ev('__allmylifeTour.start(), 1');
      await openForm(b);
      await visibleStep(b, 'title');
      await b.click('.ev-form [name="title"]');
      await b.type('Skipped halfway');
      await b.click('[data-tour="skip"]');
      await tourHidden(b);
      await b.waitFor(`!document.querySelector('form.ev-form')`, 3000).catch(() => { throw new Error('skipping the tour left the memory form open'); });
      expect(await b.ev(`__allmylifeUndo.data().events.filter((e) => e.title === 'Skipped halfway').length`) === 1, 'skipping the tour lost what was typed');
      noErrors(b, 'full walk');
    } finally {
      await b.close();
    }
  }

  // ----- run 2: a small window, Esc, reload -----
  {
    const b = await browser.open({ width: 800, height: 560 });
    try {
      await toTitle(b);
      await atStep(b, 'title', 'tour-small-2-title');
      const covers = await b.ev(`(() => { const c = document.querySelector('#tourCard').getBoundingClientRect(); const i = document.querySelector('.ev-form [name="title"]').getBoundingClientRect(); return c.left < i.right && c.right > i.left && c.top < i.bottom && c.bottom > i.top; })()`);
      expect(!covers, 'in a small window the tour card covers the title box');
      await tourEscInForm(b, { visibleStep, typeTitle, title: TITLE });
      await b.key('Escape');
      await tourHidden(b);
      await waitSaved(b.dataDir, (d) => tourDone(d) === true, 'tourDone true after Esc');
      await b.reload();
      await browser.sleep(1200);
      expect(await b.ev(`document.querySelector('#tour').hidden`), 'the tour came back after it was skipped');
      noErrors(b, 'small window');
    } finally {
      await b.close();
    }
  }

  // ----- run 3: dark mode, "I don’t remember" -----
  {
    const b = await browser.open({ width: 1400, height: 900, dark: true });
    try {
      await toTitle(b);
      await typeTitle(b);
      await next(b);
      await atStep(b, 'year');
      await b.click('[data-tour="alt"]');
      await atStep(b, 'done');
      await b.click('.ev-form button[type="submit"]');
      await atStep(b, 'memory', 'tour-dark-5-memory');
      await next(b);
      await tourHidden(b);
      expect((await b.ev(whatCan)).lead === 'Your first memory is waiting in Unplaced. Here is what else you can do.', `after a memory without a year: ${JSON.stringify(await b.ev(whatCan))}`);
      noErrors(b, 'dark mode');
    } finally {
      await b.close();
    }
  }
}

// Esc in the memory form during the tour closes only the form, as a click outside does: with nothing typed
// the tour goes back to "click Add memory"; with a title typed the memory is kept (once) and the tour shows it.
// Called from tour() with the form open, empty, at the title step.
async function tourEscInForm(b, { visibleStep, typeTitle, title }) {
  const browser = require('./browser.cjs');
  const count = `__allmylifeUndo.data().events.filter((e) => e.title === ${JSON.stringify(title)}).length`;
  await b.key('Escape');
  await b.waitFor(`!document.querySelector('form.ev-form')`, 3000).catch(() => { throw new Error('Esc in the memory form during the tour did not close the form'); });
  await visibleStep(b, 'add');
  expect(await b.ev(`window.__allmylifeTour.step === 'add'`), 'Esc in the empty memory form ended the whole tour');
  expect((await b.ev(count)) === 0, 'Esc in the empty memory form saved a memory');
  // Again, with a title typed: the memory is kept and the tour moves on to it, not back to a new form.
  await b.click('#addBtn');
  await visibleStep(b, 'title');
  await typeTitle(b);
  await browser.sleep(700); // typing saves after a short pause
  await b.key('Escape');
  await b.waitFor(`!document.querySelector('form.ev-form')`, 3000).catch(() => { throw new Error('Esc in the memory form during the tour did not close the form'); });
  await visibleStep(b, 'memory');
  expect((await b.ev(count)) === 1, 'Esc in the memory form during the tour lost what was typed, or saved it twice');
}

// ---------- safety: files that are odd, broken or crafted to attack ----------
async function safety() {
  const browser = require('./browser.cjs');
  // 1. A shared timeline with script hidden in its ids, a numeric stamp, bad dates and a repeated id.
  const bad = (n) => `x${n}"><img src=x onerror="window.__xss=(window.__xss||[]).concat('${n}')">`;
  const dir = tmpDir('safety');
  const lid = bad('layer');
  const odd = '__ODD__';
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify({
    app: 'AllMyLife', version: 2, updatedAt: 5,
    settings: { name: 'Sample', birth: '1990', theme: 'auto', tourDone: true, seenVersion: VERSION },
    layers: [{ id: lid, name: 'Life', color: '#336699', kind: 'moment' }, { id: 'l2', name: 'Work', color: '#2aa7bf', kind: 'period' }, { id: 'l3', name: odd, icon: odd, glyph: odd, from: odd, size: odd, color: '#555555', kind: 'moment' }],
    colors: [{ id: bad('color'), name: 'Code', hex: '#e05577' }, { id: 'c2', name: odd, hex: '#123456' }],
    chapters: [{ id: bad('chapter'), name: 'School', start: '2005', end: '2010', color: '#7b62e0' }, { id: 'ch2', name: odd, start: '2011', end: odd, notes: odd }],
    people: [{ id: bad('person'), name: 'Sam' }, { id: 'pp2', name: odd }],
    events: [
      { id: bad('event'), layerId: lid, title: 'Hello', start: '2010-05-01', colorId: bad('color'), people: [bad('person')] },
      { id: 'twin', layerId: 'l2', title: 'First twin', start: '2012-01-01', end: '2013-01-01' },
      { id: 'twin', layerId: 'l2', title: 'Second twin', start: '2014-01-01', end: '2015-01-01' },
      { id: 'bad-month', layerId: 'l2', title: 'Month 13', start: '2020-13' },
      { id: 'tiny-year', layerId: 'l2', title: 'Year 50', start: '0050' },
      // Values String() or Number() can't turn into text (an object with a null toString): read as empty.
      { id: 'odd', layerId: 'l3', title: odd, notes: odd, degree: odd, start: odd, end: odd, tags: [odd], photos: [{ id: 'p1', file: odd, thumb: odd, w: odd }], videos: [{ id: 'v1', file: odd }], links: [{ url: odd, label: odd }], place: { name: odd, lat: odd, lon: odd, cc: odd } },
      { id: 'odd2', layerId: 'l3', title: 'Odd values', start: '2016-03-01', notes: odd, degree: odd, place: { name: 'Lagos', lat: odd, lon: 3.4, cc: odd } },
    ],
  }).replace(/"__ODD__"/g, '{"toString":null,"valueOf":null}'));
  let b = await browser.open({ dataDir: dir, width: 1400, height: 900 });
  try {
    await b.waitFor(`document.querySelectorAll('#lanes [data-ev]').length >= 3`, 8000).catch(() => { throw new Error('the timeline did not draw'); });
    await browser.sleep(500);
    expect(!(await b.ev('window.__xss')), 'script hidden in a timeline file ran');
    const ids = await b.ev(`[...document.querySelectorAll('[data-ev],[data-lane]')].map((e) => e.dataset.ev || e.dataset.lane)`);
    expect(ids.every((id) => /^[A-Za-z0-9_-]+$/.test(id)), `unsafe ids reached the page: ${ids.join(', ')}`);
    const twins = await b.ev(`[...document.querySelectorAll('#lanes [data-ev]')].map((e) => e.dataset.ev).filter((id) => id === 'twin').length`);
    expect(twins === 1, `a repeated id was kept (${twins} memories have it)`);
    const labels = await b.ev(`document.querySelector('#lanes').textContent`);
    expect(!/undefined/.test(labels), 'a bad date was drawn as "undefined"');
    const oddEv = await b.ev(`(() => { const d = __allmylifeUndo.data(); const e = d.events.find((x) => x.id === 'odd2'); return { title: e.title, notes: e.notes, degree: e.degree, place: e.place, layer: d.layers.find((l) => l.id === 'l3').name, untitled: (d.events.find((x) => x.id === 'odd') || {}).title, drawn: !!document.querySelector('#lanes [data-ev="odd2"]') }; })()`);
    expect(oddEv.title === 'Odd values' && oddEv.notes === '' && oddEv.degree === undefined && oddEv.place && oddEv.place.name === 'Lagos' && oddEv.place.lat === null && oddEv.place.cc === '' && oddEv.layer === 'Layer' && oddEv.untitled === 'Untitled' && oddEv.drawn, `values that can't be text were not read as empty: ${JSON.stringify(oddEv)}`);
    // The first change saves normally: a numeric stamp is not "changed in another window".
    await b.click('#lanes .lane-hide');
    await browser.sleep(900);
    const modalText = await b.ev(`document.querySelector('#modal').hidden ? '' : document.querySelector('#modal').innerText`);
    expect(!/another window/.test(modalText), 'the first save was refused as changed in another window');
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8'));
    expect(typeof saved.updatedAt === 'string' && saved.updatedAt !== '5', 'the change was not saved');
    expect(saved.events.find((e) => e.title === 'Hello').people.length === 1, 'a fixed id lost its link to a person');
    expect(saved.events.find((e) => e.title === 'Hello').colorId, 'a fixed id lost its link to a color code');
    // 2. Nothing the page uses is blocked by the security policy.
    await b.ev(`window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI)); 1`);
    for (const act of ['stats', 'map', 'settings', 'about']) {
      await b.ev(`document.querySelector('#modal [data-close]')?.click(); ${act === 'stats' ? `document.querySelector('#exploreBtn').click(); [...document.querySelectorAll('#ctxMenu button')].find((x) => /in numbers/.test(x.textContent)).click()` : act === 'map' ? `document.querySelector('#mapBtn').click()` : `document.querySelector('#menu [data-act="${act}"]').click()`}; 1`);
      await browser.sleep(act === 'map' ? 2500 : 500);
    }
    const blocked = await b.ev('window.__csp');
    expect(!blocked.length, `the security policy blocked: ${blocked.join(' | ')}`);
    // 3. A drag whose mouse button was let go out of sight stops instead of following the pointer.
    await b.ev(`document.querySelector('#modal [data-close]')?.click(); 1`);
    const at = await b.ev(`(() => { const r = document.querySelector('#lanes [data-ev="twin"] .shape').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await b.ev(`(() => {
      const fire = (type, x, buttons) => window.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: ${at.y}, buttons, button: 0, pointerType: 'mouse', bubbles: true }));
      document.querySelector('#lanes [data-ev="twin"] .shape').dispatchEvent(new PointerEvent('pointerdown', { clientX: ${at.x}, clientY: ${at.y}, buttons: 1, button: 0, pointerType: 'mouse', bubbles: true }));
      fire('pointermove', ${at.x} + 40, 1);
      fire('pointermove', ${at.x} + 80, 0);
      return 1;
    })()`);
    await browser.sleep(200);
    expect(!(await b.ev(`document.body.classList.contains('moving')`)), 'a drag kept following the mouse after its button was let go');
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 400)}`);
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  // 3. A timeline the server can't read shows a warning, never a fresh "Welcome".
  const dir2 = tmpDir('safety-read');
  fs.mkdirSync(path.join(dir2, 'allmylife.json')); // a folder where the file should be: reading it fails
  b = await browser.open({ dataDir: dir2, width: 1200, height: 800 });
  try {
    await b.waitFor(`!document.querySelector('#modal').hidden`, 8000).catch(() => { throw new Error('no dialog after a failed read'); });
    const text = await b.ev(`document.querySelector('#modal').innerText`);
    expect(/couldn’t be opened/.test(text) && !/Welcome/.test(text), `a failed read showed the wrong dialog: ${text.slice(0, 120)}`);
  } finally {
    await b.close();
    fs.rmSync(dir2, { recursive: true, force: true });
  }
}

// ---------- undo: steps keep only what changed, survive closing, and show what they changed ----------
async function undoCheck() {
  const browser = require('./browser.cjs');
  const dir = tmpDir('undo');
  const demo = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/demo-timeline.json'), 'utf8'));
  demo.settings = { ...demo.settings, tourDone: true, seenVersion: VERSION };
  // A long life (about 1,000 memories), so a full copy per step would show in the size check.
  const extra = [];
  for (let i = 0; i < 1000; i++) extra.push({ ...demo.events[i % demo.events.length], id: `x${i}`, title: `Extra memory ${i}` });
  demo.events = demo.events.concat(extra);
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify(demo));
  const fullSize = fs.statSync(path.join(dir, 'allmylife.json')).size;
  const b = await browser.open({ dataDir: dir, width: 1400, height: 900 });
  // The timeline as text with sorted keys and no save stamp, to compare states exactly.
  const state = () => b.ev(`(() => { const sort = (v) => Array.isArray(v) ? v.map(sort) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v; return JSON.stringify(sort({ ...__allmylifeUndo.data(), updatedAt: '' })); })()`);
  const change = (code, label, group) => b.ev(`__allmylifeUndo.change((d) => { ${code} }, ${JSON.stringify(label)}${group ? `, ${JSON.stringify(group)}` : ''}); 1`);
  try {
    await b.waitFor(`window.__allmylifeUndo && document.querySelectorAll('#lanes [data-ev]').length > 5`, 10000).catch(() => { throw new Error('the timeline did not draw'); });
    const states = [await state()];
    const steps = [
      ['d.events[0].title = "Renamed"', 'Rename'],
      ['d.events[1].start = "1999-03"; d.events[1].end = "2001"', 'Move'],
      ['d.events.splice(2, 1)', 'Delete one'],
      ['d.events.push({ ...JSON.parse(JSON.stringify(d.events[3])), id: "new1", title: "Added at the end" })', 'Add'],
      ['d.events.splice(5, 0, { ...JSON.parse(JSON.stringify(d.events[6])), id: "new2", title: "Added in the middle" })', 'Insert'],
      ['d.layers.reverse()', 'Reorder layers'],
      ['d.chapters.pop()', 'Delete a chapter'],
      ['d.settings.name = "Someone else"', 'Rename the life'],
      ['d.events.splice(10, 3)', 'Delete three'],
    ];
    for (const [code, label] of steps) {
      await change(code, label);
      states.push(await state());
    }
    // Typing in a form: many changes, one step.
    for (const t of ['A', 'Ab', 'Abc']) await change(`d.events[4].title = "${t}"`, 'Edit a memory', 'form-1');
    states.push(await state());
    const n = states.length - 1;
    const st = await b.ev('__allmylifeUndo.steps()');
    expect(st.past === n, `expected ${n} undo steps, found ${st.past}`);
    expect(st.bytes < fullSize / 4, `the history is too big: ${st.bytes} bytes for ${n} steps of a ${fullSize}-byte timeline`);
    for (let i = n - 1; i >= 0; i--) {
      await b.ev('__allmylifeUndo.undo(); 1');
      expect((await state()) === states[i], `undo did not bring back the state before step ${i + 1}`);
    }
    for (let i = 1; i <= n; i++) {
      await b.ev('__allmylifeUndo.redo(); 1');
      expect((await state()) === states[i], `redo did not bring back the state after step ${i}`);
    }
    // Undoing one thing never tidies away something else: a person left in no memory stays,
    // so undoing the unlink brings the link back.
    const withPerson = await b.ev(`(() => { const d = __allmylifeUndo.data(); const e = d.events.find((x) => x.people && x.people.length); return e ? { id: e.id, person: e.people[0] } : null; })()`);
    expect(withPerson, 'the demo has no memory with a person');
    await b.ev(`(() => { const d = __allmylifeUndo.data(); const p = '${withPerson.person}'; __allmylifeUndo.change(() => { for (const e of d.events) e.people = (e.people || []).filter((x) => x !== p); }, 'Unlink'); return 1; })()`);
    const linked = await state();
    await change('d.events[0].title = "Another rename"', 'Rename again');
    await b.ev('__allmylifeUndo.undo(); 1');
    expect((await state()) === linked, 'undoing a rename changed something else (a person was tidied away)');
    await b.ev('__allmylifeUndo.undo(); 1');
    expect(await b.ev(`__allmylifeUndo.data().events.find((x) => x.id === '${withPerson.id}').people.includes('${withPerson.person}')`), 'undoing the unlink did not bring the person back');
    expect((await state()) === states[n], 'undoing the unlink did not restore the timeline exactly');
    // A form edit that ends where it began leaves no step, and the next change is a step of its own.
    const stepsBefore = (await b.ev('__allmylifeUndo.steps()')).past;
    const t0 = await b.ev('__allmylifeUndo.data().events[7].title');
    await change('d.events[7].title = "Typing"', 'Edit', 'form-2');
    await change(`d.events[7].title = ${JSON.stringify(t0)}`, 'Edit', 'form-2');
    expect((await b.ev('__allmylifeUndo.steps()')).past === stepsBefore, 'an edit that changed nothing left a step');
    await change('d.events[8].title = "Separate"', 'Edit', 'form-2');
    expect((await b.ev('__allmylifeUndo.steps()')).past === stepsBefore + 1, 'a change joined an unrelated earlier step');
    await b.ev('__allmylifeUndo.undo(); 1');
    expect((await state()) === states[n], 'undo after a cancelled edit went too far');
    // Undo shows what it changed: a memory moved far out of view comes back into view and glows.
    await b.ev(`(() => { const d = __allmylifeUndo.data(); const e = d.events.find((x) => x.id === 'x5'); __allmylifeUndo.change(() => { e.start = '1850'; e.end = '1851'; }, 'Move “Extra memory 5”'); return 1; })()`);
    await b.ev('__allmylifeUndo.undo(); 1');
    const toastText = await b.ev(`document.querySelector('#toast').textContent`);
    expect(/Undid: Move “Extra memory 5” — now /.test(toastText), `the undo message doesn't say where the memory is now: ${toastText}`);
    expect((await b.ev('__allmylifeUndo.flash()')).includes('x5'), 'the memory an undo changed does not glow');
    await browser.sleep(700);
    const onScreen = await b.ev(`(() => { const el = document.querySelector('#lanes [data-ev="x5"] .shape'); if (!el) return false; const r = el.getBoundingClientRect(); const w = document.querySelector('#lanesWrap').getBoundingClientRect(); return r.right > w.left && r.left < w.right && r.bottom > w.top && r.top < w.bottom; })()`);
    expect(onScreen, 'the memory an undo changed is not brought into view');
    // Closing and opening again: Undo carries on.
    await b.ev('__allmylifeUndo.save()');
    const before = await b.ev('__allmylifeUndo.steps()');
    expect(fs.existsSync(path.join(dir, 'undo-history.json')), 'the undo history was not saved');
    await b.reload();
    await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.steps().past > 0`, 8000).catch(() => { throw new Error('Undo was forgotten after reopening'); });
    const after = await b.ev('__allmylifeUndo.steps()');
    expect(after.past === before.past && after.future === before.future, `reopening changed the history: ${JSON.stringify(before)} → ${JSON.stringify(after)}`);
    expect((await state()) === states[n], 'reopening did not load the same timeline');
    await b.ev('__allmylifeUndo.undo(); 1');
    expect((await state()) === states[n - 1], 'undo after reopening did not bring back the right state');
    // A damaged history file never loses a memory: a step that doesn't fit is refused.
    await b.ev('__allmylifeUndo.save()');
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8'));
    const count = saved.events.length;
    fs.writeFileSync(path.join(dir, 'undo-history.json'), JSON.stringify({ version: 1, stamp: saved.updatedAt, future: [],
      past: [{ label: 'Damaged', diff: { lists: { events: { ch: [], order: [['x1'], ['x1']] } } } }] }));
    await b.reload();
    await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.steps().past === 1`, 8000).catch(() => { throw new Error('the test history was not loaded'); });
    await b.ev('__allmylifeUndo.undo(); 1');
    expect((await b.ev('__allmylifeUndo.data().events.length')) === count, 'a damaged undo step lost memories');
    expect(/can’t be undone/.test(await b.ev(`document.querySelector('#toast').textContent`)), 'a damaged undo step gave no message');
    // A timeline changed somewhere else since: the old steps no longer apply and are dropped.
    await b.ev('__allmylifeUndo.save()');
    const file = JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8'));
    file.updatedAt = 'changed-elsewhere';
    fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify(file));
    await b.reload();
    await browser.sleep(1200);
    expect((await b.ev('__allmylifeUndo.steps()')).past === 0, 'old undo steps were kept for a timeline changed elsewhere');
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 400)}`);
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// ---------- flags: a country shows its flag alone; its name comes in on hover, inside the bar ----------
async function flags() {
  // Every flag draws at every bar shape, from a sliver to a wide card, with no impossible sizes.
  const sandbox = { window: {} };
  require('vm').runInNewContext(fs.readFileSync(path.join(ROOT, 'public/flags.js'), 'utf8'), sandbox);
  const F = sandbox.window.LLFlags;
  for (const cc of F.list()) {
    for (const [w, h] of [[1, 102], [5, 40], [8, 14], [20, 102], [150, 40], [600, 340], [2000, 14]]) {
      const s = F.svg(cc, w, h);
      expect(s && !/(width|height|r)="-|NaN|Infinity/.test(s), `the ${cc} flag draws badly on a ${w}x${h} bar`);
    }
  }
  const browser = require('./browser.cjs');
  const dir = tmpDir('flags');
  const ev = (id, title, cc, start, end) => ({ id, layerId: 'l_c', title, start, end, ongoing: false, photos: [], place: { name: title, cc } });
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify({
    app: 'AllMyLife', version: 2,
    settings: { name: 'Sample', birth: '1990-01-01', theme: 'dark', tourDone: true, seenVersion: VERSION },
    layers: [{ id: 'l_c', name: 'Countries', kind: 'period', places: 'country', size: 64, color: '#4f86e8' }, { id: 'l_w', name: 'Work', kind: 'period', size: 64, color: '#2aa7bf' }],
    events: [ev('e1', 'Lebanon', 'LB', '1990-01-01', '2009-08-02'), ev('e2', 'France', 'FR', '2009-09-01', '2010-09-01'), ev('e3', 'Canada', 'CA', '2010-09-02', '2020-01-01'),
      { ...ev('w1', 'Freelance writer', '', '1995-01-01', '2008-01-01'), layerId: 'l_w', place: null },
      { ...ev('w2', 'Barista on Brick Lane, then nights at the bakery round the corner', '', '2008-02-01', '2009-02-01'), layerId: 'l_w', place: null },
      { ...ev('w3', 'Editor', '', '2009-02-15', '2019-01-01'), layerId: 'l_w', place: null }],
  }));
  const b = await browser.open({ dataDir: dir, width: 1400, height: 900, dark: true });
  try {
    await b.waitFor(`document.querySelectorAll('#lanes .ev[data-ev] .flag-label').length >= 3`, 8000)
      .catch(() => { throw new Error('the country bars have no hidden name labels'); });
    const op = (id) => `+getComputedStyle(document.querySelector('#lanes .ev[data-ev="${id}"] .flag-label')).opacity`;
    expect(await b.ev(op('e1')) === 0, 'a country name shows on its flag without hovering');
    const flagBox = `#lanes .ev[data-ev="e1"] .shape`;
    await b.hover(flagBox);
    await b.waitFor(`${op('e1')} === 1`, 2000).catch(() => { throw new Error('hovering a country did not show its name'); });
    expect(await b.ev(`document.querySelector('#tooltip').hidden`), 'a country whose name fits still shows a tooltip');
    // A stay too short for its name and dates gets a short tooltip: name, dates and age only.
    await b.hover(`#lanes .ev[data-ev="e2"] .shape`);
    const tip = await b.ev(`(() => { const t = document.querySelector('#tooltip'); return { shown: !t.hidden, lines: t.children.length, text: t.textContent }; })()`);
    expect(tip.shown && tip.lines === 2 && !/click|Locked/.test(tip.text), `a short country's tooltip is not just its name and dates: ${JSON.stringify(tip)}`);
    await b.hover({ x: 5, y: 5 });
    await b.waitFor(`${op('e1')} === 0`, 2000).catch(() => { throw new Error('the country name stayed after the mouse left'); });
    // A short stay: its words are cut at the bar's end, with a fade, and never spill past it.
    const short = await b.ev(`(() => {
      const g = document.querySelector('#lanes .ev[data-ev="e2"]');
      const bar = g.querySelector('.shape').getBBox();
      const lab = g.querySelector('.flag-label');
      const clip = lab.querySelector('clipPath rect').getBBox();
      return { w: bar.width, masked: !!lab.querySelector('.flag-words[mask]'), inside: clip.x >= bar.x - 1 && clip.x + clip.width <= bar.x + bar.width + 1 };
    })()`);
    expect(short.w > 15 && short.w < 80, `the short stay is not short enough to test (${Math.round(short.w)}px)`);
    expect(short.masked && short.inside, `a short stay's name is not cut inside its bar: ${JSON.stringify(short)}`);
    // Other memories: no tooltip when the name and dates are on screen; a short one when they're cut.
    const tipNow = `(() => { const t = document.querySelector('#tooltip'); return { shown: !t.hidden, lines: t.children.length, text: t.textContent }; })()`;
    await b.hover(`#lanes .ev[data-ev="w1"] .shape`);
    expect(!(await b.ev(tipNow)).shown, 'a memory whose name and dates show still gets a tooltip');
    await b.hover(`#lanes .ev[data-ev="w2"] .shape`);
    const cutTip = await b.ev(tipNow);
    cutTip.drawn = await b.ev(`[...document.querySelectorAll('#lanes .ev[data-ev^="w"]')].map((g) => g.dataset.ev + (g.dataset.full ? ' full: ' : ': ') + [...g.querySelectorAll('text')].map((t) => t.textContent).join(' / '))`);
    expect(cutTip.shown && cutTip.lines === 2 && /Barista on Brick Lane/.test(cutTip.text) && !/click|drag/i.test(cutTip.text), `a cut memory's tooltip is not just its name and dates: ${JSON.stringify(cutTip)}`);
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 400)}`);
    if (SHOTS) { await b.hover(flagBox); await browser.sleep(300); await b.shot(path.join(SHOTS, 'flags-hover.png')); }
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// ---------- UI flows (headless Edge, on the made-up life in demo/): add, drag, undo keys, save warning, keyboard, dialog focus ----------
// A temp data folder holding the demo timeline, with the tour and What's new already seen.
function demoDir(name, tweak) {
  const dir = tmpDir(name);
  const demo = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/demo-timeline.json'), 'utf8'));
  demo.settings = { ...demo.settings, tourDone: true, seenVersion: VERSION };
  if (tweak) tweak(demo);
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify(demo));
  return dir;
}
// The saved timeline, its memories' pictures in the old shape (tests/pics-view.cjs).
const savedFile = (dir, file = 'allmylife.json') => {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    return file === 'allmylife.json' ? require('./pics-view.cjs').oldShape(d, dir) : d;
  } catch { return null; }
};
async function waitSavedFile(dir, test, what, ms = 8000, file = 'allmylife.json') {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const d = savedFile(dir, file);
    if (d && test(d)) return d;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`the saved file never showed: ${what}`);
}
// Opens the demo life in headless Edge and runs fn(b, dir); always closes Edge and removes the folder.
async function withDemo(name, fn, opts = {}) {
  const browser = require('./browser.cjs');
  const dir = demoDir(name, opts.tweak);
  const b = await browser.open({ dataDir: dir, width: 1400, height: 900, env: opts.env || {}, dark: opts.dark ?? process.env.ALLMYLIFE_TEST_DARK === '1' });
  try {
    await b.waitFor(`window.__allmylifeUndo && document.querySelectorAll('#lanes [data-ev]').length > 5`, 10000).catch(() => { throw new Error('the timeline did not draw'); });
    await browser.sleep(300);
    await fn(b, dir);
    if (!opts.allowErrors) expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 400)}`);
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
const evIn = (d, id) => (d.events || []).find((e) => e.id === id);
const dayMs = (s) => Date.parse(`${s}-01-01`.slice(0, 10));
// The widest bar with an end date that sits fully on screen, clear of the layer names on the left.
const WIDE_BAR = `(() => {
  const d = __allmylifeUndo.data();
  const w = document.querySelector('#lanesWrap').getBoundingClientRect();
  let best = null;
  for (const e of d.events) {
    const layer = d.layers.find((l) => l.id === e.layerId);
    if (!e.end || e.ongoing || e.locked || !layer || layer.locked) continue;
    const el = document.querySelector('#lanes [data-ev="' + CSS.escape(e.id) + '"] .shape');
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 60 || r.left < w.left + 200 || r.right > w.right - 200 || r.top < w.top + 4 || r.bottom > w.bottom - 4) continue;
    if (!best || r.width > best.w) best = { id: e.id, title: e.title, start: e.start, end: e.end, layerId: e.layerId, x: r.left + r.width / 2, y: r.top + r.height / 2, left: r.left, right: r.right, w: r.width };
  }
  return best;
})()`;
async function wideBar(b) {
  const bar = await b.ev(WIDE_BAR);
  expect(bar, 'no memory bar is wide enough on screen to drag');
  return bar;
}
const toastText = (b) => b.ev(`document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').textContent`);
const memoryCount = (b) => b.ev('__allmylifeUndo.data().events.length');

// Adding a memory with the Add button and its form.
async function addFlow() {
  await withDemo('add', async (b, dir) => {
    const before = await memoryCount(b);
    // Opening the form and closing it with nothing typed adds nothing.
    await b.click('#addBtn');
    await b.waitFor(`document.querySelector('#popover form.ev-form')`, 4000).catch(() => { throw new Error('"Add" did not open the memory form'); });
    await b.key('Escape');
    await b.waitFor(`!document.querySelector('#popover form.ev-form')`, 3000).catch(() => { throw new Error('Esc did not close an empty memory form'); });
    expect((await memoryCount(b)) === before, 'an empty form that was closed still added a memory');
    // A real one.
    await b.click('#addBtn');
    await b.waitFor(`document.querySelector('#popover form.ev-form')`, 4000);
    await b.click('.ev-form [name="title"]');
    await b.type('Learned to sail');
    // Layer: one button in the layer's own color that opens the form's own list (never a native select) of every layer but Countries.
    const lp = `(() => { const f = document.querySelector('.ev-form'); const btn = f.querySelector('[data-layer-btn]'); const m = f.querySelector('[data-layer-menu]'); const os = [...m.querySelectorAll('[role="option"]')]; const ae = document.activeElement; const layer = f.querySelector('[name="layer"]').value; return { pop: btn.getAttribute('aria-haspopup'), exp: btn.getAttribute('aria-expanded'), open: !m.hidden, role: m.getAttribute('role'), ids: os.map((x) => x.dataset.layerPick), on: os.filter((x) => x.getAttribute('aria-selected') === 'true').map((x) => x.dataset.layerPick), name: btn.textContent.trim(), lname: __allmylifeUndo.data().layers.find((l) => l.id === layer).name, layer, kind: f.dataset.kind, focus: ae ? ae.dataset.layerPick || (ae.matches('[data-layer-btn]') ? 'button' : ae.name || ae.tagName) : null, natives: f.querySelectorAll('select[name="layer"], .layer-pick').length, h: Math.round(btn.getBoundingClientRect().height) }; })()`;
    let st = await b.ev(lp);
    expect(st.pop === 'listbox' && st.exp === 'false' && !st.open && st.role === 'listbox' && st.ids.length === 7 && !st.ids.includes('l_countries') && !st.natives, `the Layer button and its list are not right: ${JSON.stringify(st)}`);
    expect(st.on.length === 1 && st.on[0] === st.layer && st.name === st.lname && st.h >= 30 && st.h <= 38, `the Layer button does not show the one chosen layer: ${JSON.stringify(st)}`);
    // The hidden "layer" box still works with a 'change' event, and the button and list follow it.
    await b.ev(`(() => { const s = document.querySelector('.ev-form [name="layer"]'); s.value = 'l_hobby'; s.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    st = await b.ev(lp);
    expect(st.on.join() === 'l_hobby' && st.name === 'Hobbies' && st.kind === 'moment', `setting the layer box to Hobbies left ${JSON.stringify(st)}`);
    // A click opens the list on the chosen layer; a click on another picks it, closes the list, and a new memory's kind follows.
    await b.click('.ev-form [data-layer-btn]');
    st = await b.ev(lp);
    expect(st.open && st.exp === 'true' && st.focus === 'l_hobby', `clicking the Layer button did not open its list on Hobbies: ${JSON.stringify(st)}`);
    await b.click('.ev-form [data-layer-pick="l_travel"]');
    st = await b.ev(lp);
    expect(st.layer === 'l_travel' && st.on.join() === 'l_travel' && st.name === 'Travel' && st.kind === 'period' && !st.open && st.focus === 'button', `clicking Travel left ${JSON.stringify(st)}`);
    // The keyboard: ↓ opens the list; in it, arrows and a first letter only move (passing a hidden layer must not show it); Enter picks.
    await b.key('ArrowDown');
    st = await b.ev(lp);
    expect(st.open && st.focus === 'l_travel' && st.layer === 'l_travel', `↓ on the Layer button left ${JSON.stringify(st)}`);
    await b.key('ArrowDown');
    st = await b.ev(lp);
    expect(st.layer === 'l_travel' && st.focus === 'l_hobby' && st.open, `↓ from Travel picked instead of only moving: ${JSON.stringify(st)}`);
    await b.key('Enter');
    st = await b.ev(lp);
    expect(st.layer === 'l_hobby' && !st.open && st.focus === 'button' && st.kind === 'moment', `Enter on Hobbies left ${JSON.stringify(st)}`);
    // The button keeps the layer's own color (Hobbies is a light one), and its name reads on it at 4.5:1.
    await new Promise((r) => setTimeout(r, 250)); // past the color transition
    const fill = await b.ev(`(() => { const x = document.querySelector('.ev-form [data-layer-btn]'); const rgb = (c) => c.match(/\\d+/g).slice(0, 3).map(Number); const lum = (c) => { const [r, g, bl] = rgb(c).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; }; const cs = getComputedStyle(x); const a = lum(cs.backgroundColor); const t = lum(cs.color); const hex = '#' + rgb(cs.backgroundColor).map((v) => v.toString(16).padStart(2, '0')).join(''); return { hex, color: __allmylifeUndo.data().layers.find((l) => l.id === 'l_hobby').color, ratio: Math.round(((Math.max(a, t) + 0.05) / (Math.min(a, t) + 0.05)) * 100) / 100 }; })()`);
    expect(fill.hex === fill.color.toLowerCase() && fill.ratio >= 4.5, `the Layer button is not in Hobbies' own color with readable text: ${JSON.stringify(fill)}`);
    await b.key('ArrowDown');
    await b.key('ArrowUp');
    st = await b.ev(lp);
    expect(st.open && st.layer === 'l_hobby' && st.focus === 'l_travel', `↑ from Hobbies left ${JSON.stringify(st)}`);
    await b.key('w');
    st = await b.ev(lp);
    expect(st.layer === 'l_hobby' && st.focus === 'l_work' && (await b.ev(`document.querySelectorAll('#popover form.ev-form').length`)) === 1, `typing "w" in the list left ${JSON.stringify(st)}`);
    // Esc closes only the list; the focus goes back to the button. There a first letter still picks.
    await b.key('Escape');
    st = await b.ev(lp);
    expect(!st.open && st.focus === 'button' && st.layer === 'l_hobby' && (await b.ev(`!!document.querySelector('#popover form.ev-form')`)), `Esc in the Layer list left ${JSON.stringify(st)} (it must close without a change)`);
    await b.key('t');
    st = await b.ev(lp);
    expect(st.layer === 'l_travel' && !st.open && st.focus === 'button', `typing "t" on the Layer button left ${JSON.stringify(st)}`);
    await b.key('h');
    // A press elsewhere in the form closes an open list.
    await b.click('.ev-form [data-layer-btn]');
    await b.click('.ev-form [name="title"]');
    st = await b.ev(lp);
    expect(!st.open && st.layer === 'l_hobby', `a click on the title left the Layer list ${JSON.stringify(st)}`);
    // Switching to a moment reshapes the form; let it settle before clicking into the date, as a person would.
    await new Promise((r) => setTimeout(r, 400));
    await b.click('.ev-form .yr');
    await b.type('2015');
    await b.click('.ev-form button[type="submit"]');
    await b.waitFor(`!document.querySelector('#popover form.ev-form')`, 4000).catch(() => { throw new Error('the memory form did not close after Done'); });
    const d = await waitSavedFile(dir, (x) => x.events.some((e) => e.title === 'Learned to sail'), 'the new memory');
    const ev = d.events.find((e) => e.title === 'Learned to sail');
    expect(ev.layerId === 'l_hobby' && String(ev.start).startsWith('2015'), `the new memory was saved as ${JSON.stringify({ layer: ev.layerId, start: ev.start })}`);
    expect(d.events.length === before + 1, `adding one memory changed the count from ${before} to ${d.events.length}`);
    expect(await b.ev(`!!document.querySelector('#lanes [data-ev="${ev.id}"]')`), 'the new memory does not appear on the timeline');
    expect(await b.ev(`document.querySelector('#savePill').classList.contains('saved')`), 'the save pill does not say Saved');
  });
  await addFormSteady();
}

// The New memory form: Add memory always starts on Events as a moment, the kind follows the layer,
// the "Saved as a moment for now" note waits until Until is left empty, the form never runs past the
// window (Done stays reachable with every detail shown), Done says where the memory went, the Layer
// list has every layer's name, and an undated memory opens with the cursor in its Year box.
async function addFormSteady() {
  const browser = require('./browser.cjs');
  const events = (d) => d.layers.push({ id: 'l_events', name: 'Events', icon: '⭐', color: '#e2a614', kind: 'moment' });
  await withDemo('addform', async (b) => {
    await b.setSize(1384, 861);
    await browser.sleep(300);
    const formState = `(() => { const f = document.querySelector('#popover form.ev-form'); return f && { layer: f.querySelector('[name="layer"]').value, kind: f.dataset.kind }; })()`;
    const openAdd = async () => {
      await b.click('#addBtn');
      await b.waitFor(`document.querySelector('#popover form.ev-form')`, 4000).catch(() => { throw new Error('"Add" did not open the memory form'); });
      await browser.sleep(200);
    };
    const setLayer = (id) => b.ev(`(() => { const s = document.querySelector('.ev-form [name="layer"]'); s.value = '${id}'; s.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await openAdd();
    let st = await b.ev(formState);
    expect(st.layer === 'l_events' && st.kind === 'moment', `Add memory opened on ${JSON.stringify(st)}, not Events as a moment`);
    const names = await b.ev(`[...document.querySelectorAll('.ev-form [data-layer-menu] [data-layer-pick]')].map((o) => [o.title, o.dataset.layerPick])`);
    const d0 = await b.ev(`__allmylifeUndo.data().layers.map((l) => [l.id, l.name])`);
    const bad = names.filter(([t, v]) => { const l = d0.find((x) => x[0] === v); return !l || t !== l[1]; });
    expect(names.length && !bad.length, `Layer list rows whose title isn't the layer's name: ${bad.map((x) => x[0]).join(' / ')}`);
    const top0 = await b.ev(`document.querySelector('#popover').getBoundingClientRect().top`);
    // The kind follows the layer while she hasn't picked one.
    await setLayer('l_home');
    st = await b.ev(formState);
    expect(st.kind === 'period', `switching a new memory to Home left it as a ${st.kind}`);
    await b.click('.ev-form [name="title"]');
    await b.type('Moved to the coast');
    await b.click('.ev-form [name="sy"]');
    await b.type('2010');
    await browser.sleep(900); // typing saves after a short pause
    expect(await b.ev(`document.querySelector('.ev-form [data-note]').hidden`), 'the "Saved as a moment for now" note showed before the Until row was reached');
    await setLayer('l_events');
    expect((await b.ev(formState)).kind === 'moment', 'switching back to Events did not make it a moment again');
    await setLayer('l_home');
    expect((await b.ev(formState)).kind === 'period', 'switching to Home again did not make it a period');
    await b.click('.ev-form [name="ey"]');
    await browser.sleep(200);
    expect(await b.ev(`document.querySelector('.ev-form [data-note]').hidden`), 'the "Saved as a moment for now" note showed while the Until row was in use');
    await b.click('.ev-form [name="notes"]');
    await browser.sleep(300);
    expect(await b.ev(`!document.querySelector('.ev-form [data-note]').hidden`), 'leaving Until empty did not say it was saved as a moment for now');
    // Every detail shown with its chip: the form keeps its top edge and Done is fully inside the window.
    // (The form can be taller than the window, so each chip is scrolled into view first, as she would.)
    await b.click('.ev-form [data-more]');
    for (const k of ['people', 'place', 'meaning', 'media', 'tags', 'links', 'related']) {
      await b.ev(`document.querySelector('.ev-form [data-reveal="${k}"]').scrollIntoView({ block: 'center' }), 1`);
      await b.click(`.ev-form [data-reveal="${k}"]`);
      await b.ev('document.activeElement.blur(), 1'); // its suggestions close, as when she moves on
      await browser.sleep(250);
    }
    await browser.sleep(400);
    const fit = await b.ev(`(() => { const p = document.querySelector('#popover').getBoundingClientRect(); const d = document.querySelector('.ev-form button[type="submit"]').getBoundingClientRect(); return { shown: [...document.querySelectorAll('.ev-form [data-extra]')].filter((f) => !f.hidden).length, left: [...document.querySelectorAll('.ev-form [data-reveal]')].filter((c) => !c.hidden).map((c) => c.dataset.reveal).join(), top: p.top, bottom: p.bottom, dTop: d.top, dBottom: d.bottom, vh: innerHeight }; })()`);
    expect(fit.shown === 7 && fit.left === 'photos,docs', `the chips did not show all seven details (only Photos and Documents, which open a menu, stay): ${JSON.stringify(fit)}`);
    expect(Math.abs(fit.top - top0) < 1, `the form moved from ${top0} to ${fit.top} while filling it in`);
    expect(fit.bottom <= fit.vh && fit.dTop >= 0 && fit.dBottom <= fit.vh, `with every detail shown, Done is not inside the window: ${JSON.stringify(fit)}`);
    await b.click('.ev-form button[type="submit"]');
    await b.waitFor(`!document.querySelector('#popover form.ev-form')`, 4000).catch(() => { throw new Error('the memory form did not close after Done'); });
    await browser.sleep(200);
    const said = await toastText(b);
    expect(said.includes('Added “Moved to the coast” to Home') && /Undo$|Show me$/.test(said), `after Done the message said "${said}"`);
    // A message's Undo must never take back a later change: a new step takes an Undo message away.
    await b.ev(`(() => { const t = document.querySelector('#toast'); t.innerHTML = ''; return 1; })()`);
    await b.ev(`__allmylifeUndo.undo(), 1`);
    await browser.sleep(100);
    await b.ev(`__allmylifeUndo.redo(), 1`); // "Redid …" with Undo, and the memory is back
    await browser.sleep(150);
    const redoShown = await toastText(b);
    await b.ev(`__allmylifeUndo.change((d) => { d.events[0].title += ' (renamed)'; }, 'Rename'), 1`);
    await browser.sleep(150);
    const afterChange = await b.ev(`(() => { const t = document.querySelector('#toast'); return t.hidden ? '' : t.textContent; })()`);
    expect(/Undo$/.test(redoShown) && !/Redo|Undo/.test(afterChange), `an Undo message stayed after a new change: "${redoShown}" then "${afterChange}"`);
    await b.ev(`__allmylifeUndo.undo(), 1`); // take the rename back so the rest of the check starts as before
    // Adding to Home does not change where the next Add memory starts.
    await openAdd();
    st = await b.ev(formState);
    expect(st.layer === 'l_events' && st.kind === 'moment', `after adding to Home, Add memory opened on ${JSON.stringify(st)}`);
    // An undated memory goes to Unplaced; opening it there puts the cursor in its Year box.
    await b.click('.ev-form [name="title"]');
    await b.type('A day at the fair');
    await b.click('.ev-form button[type="submit"]');
    await b.waitFor(`!document.querySelector('#popover form.ev-form')`, 4000);
    await browser.sleep(200);
    await b.click('#moreBtn');
    await b.click('#ctxMenu [data-ctx="unplaced"]');
    await b.waitFor(`document.querySelector('#popover .lens-pop [data-id]')`, 3000).catch(() => { throw new Error('the Unplaced list did not open'); });
    const id = await b.ev(`__allmylifeUndo.data().events.find((e) => e.title === 'A day at the fair').id`);
    await b.click(`#popover [data-id="${id}"] button`);
    await b.waitFor(`document.querySelector('#popover form.ev-form')`, 3000).catch(() => { throw new Error('Add date did not open the memory'); });
    expect(await b.ev(`document.activeElement && document.activeElement.name === 'sy'`), 'Add date did not put the cursor in the Year box');
    await b.key('Escape');
    await b.waitFor(`!document.querySelector('#popover form.ev-form')`, 3000);
    await addFormFitsAfterRender(b);
  }, { tweak: events });
}

// A memory with many links opened (menu → Edit) low in the window: the form is placed after its links are drawn,
// so it moves up and shows all of itself instead of keeping the top it had before they were drawn.
async function addFormFitsAfterRender(b) {
  const browser = require('./browser.cjs');
  // A tall window, so the whole form fits once it is placed with its links.
  await b.setSize(1384, 1800);
  await browser.sleep(400);
  // The lowest memory on screen gets three links (a memory's links show as a field of their own).
  const low = await b.ev(`(() => { const els = [...document.querySelectorAll('#lanes [data-ev]')].map((el) => ({ id: el.dataset.ev, r: el.getBoundingClientRect() })).filter((x) => x.r.width > 6 && x.r.height > 4 && x.r.top > 0 && x.r.bottom < innerHeight && x.r.left > 0 && x.r.right < innerWidth); els.sort((p, q) => q.r.bottom - p.r.bottom); const x = els[0]; return x && { id: x.id, x: x.r.left + Math.min(x.r.width / 2, 20), y: x.r.top + x.r.height / 2 }; })()`);
  expect(low, 'no memory is on screen to open');
  await b.ev(`__allmylifeUndo.change((d) => { d.events.find((e) => e.id === ${JSON.stringify(low.id)}).links = Array.from({ length: 3 }, (_, i) => ({ url: 'https://example.com/page' + i, label: 'Example page ' + i })); }, 'Test links')`);
  await browser.sleep(300);
  // Right-click it and choose Edit: the form opens anchored where the menu was asked for.
  await b.ev(`document.querySelector('#lanes [data-ev="${low.id}"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: ${low.x}, clientY: ${low.y} }))`);
  await b.waitFor(`!document.querySelector('#ctxMenu').hidden`, 3000).catch(() => { throw new Error('right-click did not open the memory menu'); });
  await b.ev(`[...document.querySelectorAll('#ctxMenu button')].find((x) => /^Edit/.test(x.textContent.trim())).click()`);
  await b.waitFor(`document.querySelector('#popover form.ev-form')`, 3000).catch(() => { throw new Error('Edit in the memory menu did not open the memory form'); });
  await browser.sleep(400);
  const fit = await b.ev(`(() => { const p = document.querySelector('#popover'); const r = p.getBoundingClientRect(); return { y: ${low.y}, top: r.top, bottom: r.bottom, vh: innerHeight, scroll: p.scrollHeight - p.clientHeight, links: document.querySelectorAll('.ev-form .link-list li').length }; })()`);
  expect(fit.links === 3, `the form shows ${fit.links} links, not 3`);
  expect(fit.scroll <= 1, `the form kept a top edge from before its links were drawn and scrolls by ${fit.scroll}px with room above it: ${JSON.stringify(fit)}`);
  expect(fit.bottom <= fit.vh, `the form runs past the window: ${JSON.stringify(fit)}`);
  await b.key('Escape');
}

// The memory form, "refined B" (docs/mockups/memory-form/plan.md, 15 Dec 2026): "Saves as you type" as plain text;
// the Year box "(optional)" with the Unplaced hint as its tooltip; "+ Add an end date", Until's "Still going on"
// switch and its ×; Notes that grow; the "+" photo tile; the search box's extras only while searching; the
// details that hold something as fields and the rest as chips; the map pin in Place; the Color menu; a country.
async function memFormCheck() {
  const browser = require('./browser.cjs');
  const tweak = (d) => {
    const e = d.events.find((x) => x.id === 'e12'); // a home: with a place and a person, nothing else
    Object.assign(e, { place: { name: 'Hackney, London', lat: 51.545, lon: -0.055, cc: 'GB' }, people: [d.people[0].id], tags: [], links: [], related: [], colorId: null, hex: null });
    for (const x of d.events) if (x !== e && Array.isArray(x.related)) x.related = x.related.filter((id) => id !== 'e12');
  };
  await withDemo('memform', async (b, dir) => {
    await b.setSize(1384, 900);
    await browser.sleep(300);
    const open = async (sel) => {
      await b.click(sel);
      await b.waitFor(`document.querySelector('#popover form.ev-form')`, 4000).catch(() => { throw new Error(`${sel} did not open the memory form`); });
      await browser.sleep(200);
    };
    const look = `(() => { const f = document.querySelector('.ev-form'); const vis = (q) => { const el = f.querySelector(q); return !!el && !el.closest('[hidden]') && el.getClientRects().length > 0; }; const sy = f.querySelector('[name="sy"]'); const note = getComputedStyle(f.querySelector('.autosave-note'));
      return { ph: sy.placeholder, tip: sy.title, old: f.querySelectorAll('.form-hint, details, summary, .seg, [data-kind], .layer-pick').length, noteBg: note.backgroundColor, noteSize: parseFloat(note.fontSize),
        chips: [...f.querySelectorAll('[data-reveal]')].map((c) => c.textContent.trim()), chipsShown: vis('[data-add-chips]'), shown: [...f.querySelectorAll('[data-extra]')].filter((x) => !x.hidden).map((x) => x.dataset.extra),
        addEnd: vis('[data-add-end]'), until: vis('[data-until]'), kind: f.dataset.kind, focus: document.activeElement && (document.activeElement.name || document.activeElement.dataset.reveal || document.activeElement.className),
        extras: vis('[data-media-extras]'), tile: (f.querySelector('.ph.add') || {}).ariaLabel || null, rows: f.querySelector('[name="notes"]').rows, labels: [...f.querySelectorAll('.field > span')].filter((x) => x.getClientRects().length).map((x) => parseFloat(getComputedStyle(x).fontSize)) }; })()`;
    // 1. A new memory: plain "Saves as you type", Year (optional) with the hint under it (formlook), nothing of the old form.
    await open('#addBtn');
    let st = await b.ev(look);
    expect(st.ph === 'Year (optional)' && !st.tip && st.old === 0, `the new form's Year box or leftovers: ${JSON.stringify(st)}`);
    expect(/^rgba\(0, 0, 0, 0\)$|transparent/.test(st.noteBg) && st.noteSize >= 13 && st.labels.every((x) => x >= 13), `"Saves as you type" is not plain text, or a label is under 13 px: ${JSON.stringify(st)}`);
    expect(st.chips.join('|') === 'Photos|People|Place|Meaning|Songs, movies, games|Documents|Tags|Link|Linked memory' && st.chipsShown && !st.shown.length, `an empty memory's details: ${JSON.stringify(st)}`);
    expect(st.addEnd && !st.until && st.kind === 'moment' && st.rows === 2 && !st.extras, `the new form's dates, notes or search extras: ${JSON.stringify(st)}`);
    // 2. The search box's "Can't find it?" and credit show only while she searches (2 letters or more).
    await b.click('.ev-form [data-more]');
    await b.click('.ev-form [data-reveal="media"]');
    const q = (v) => b.ev(`(() => { const q = document.querySelector('[data-media-q]'); q.value = ${JSON.stringify(v)}; q.dispatchEvent(new Event('input', { bubbles: true })); return !document.querySelector('[data-media-extras]').hidden; })()`);
    expect(!(await q('d')) && (await q('do')) && !(await q('')), 'the search box\'s extras do not follow what is typed (hidden, shown from 2 letters, hidden again)');
    // 3. Notes grow with the words, to about 10 lines, then scroll.
    const notesH = (v) => b.ev(`(() => { const t = document.querySelector('.ev-form [name="notes"]'); t.value = ${JSON.stringify(v)}; t.dispatchEvent(new Event('input', { bubbles: true })); return { h: t.offsetHeight, scroll: getComputedStyle(t).overflowY }; })()`);
    const h2 = await notesH('');
    const h4 = await notesH('one\ntwo\nthree\nfour');
    const h30 = await notesH(Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n'));
    expect(h4.h > h2.h + 20 && h30.h > h4.h && h30.h < h2.h * 6 && h30.scroll === 'auto' && h2.scroll === 'hidden', `Notes do not grow, then scroll: ${JSON.stringify([h2, h4, h30])}`);
    await notesH('');
    // 4. "+ Add an end date" shows Until and puts the cursor in its year; "Still going on" is a switch; × makes it a moment again.
    await b.click('.ev-form [name="title"]');
    await b.type('Lived by the sea');
    await b.click('.ev-form [name="sy"]');
    await b.type('2015');
    await b.click('.ev-form [data-add-end]');
    st = await b.ev(look);
    expect(st.until && !st.addEnd && st.kind === 'period' && st.focus === 'ey', `+ Add an end date left ${JSON.stringify(st)}`);
    const row = await b.ev(`(() => { const f = document.querySelector('.ev-form'); const s = (n) => [...f.querySelectorAll('[name^="' + n + '"], [data-today="' + n + '"]')].map((x) => x.tagName + ':' + (x.placeholder || '')); const sw = f.querySelector('[name="ongoing"]'); const x = f.querySelector('[data-end-remove]'); return { s: s('s').length, e: s('e').length, sw: sw.getAttribute('role'), x: [x.getAttribute('aria-label'), x.title].join('|'), head: sw.closest('.until-head') === x.closest('.until-head') }; })()`);
    expect(row.s === row.e && row.e === 4 && row.sw === 'switch' && row.x === 'Remove end date|Remove end date' && row.head, `Until's row, switch or × are not right: ${JSON.stringify(row)}`);
    await b.type('2019');
    await b.click('.ev-form [name="ongoing"]');
    expect(await b.ev(`document.querySelector('.ev-form [name="ey"]').disabled && document.querySelector('.ev-form [name="ongoing"]').checked`), '"Still going on" did not switch on');
    await b.click('.ev-form [name="ongoing"]');
    await waitSavedFile(dir, (d) => d.events.some((e) => e.title === 'Lived by the sea' && String(e.end).startsWith('2019')), 'the memory with its end date');
    await b.click('.ev-form [data-end-remove]');
    st = await b.ev(look);
    expect(!st.until && st.addEnd && st.kind === 'moment' && st.focus === 'link-btn add-end', `× (Remove end date) left ${JSON.stringify(st)}`);
    expect((await b.ev(`document.querySelector('.ev-form [name="ey"]').value`)) === '', '× left the end year in its box');
    await waitSavedFile(dir, (d) => d.events.some((e) => e.title === 'Lived by the sea' && !e.end && !e.ongoing), 'the memory as a moment again');
    // 5. A chip shows its field in its place, with the cursor in it, and goes; the field stays.
    await b.click('.ev-form [data-reveal="tags"]');
    st = await b.ev(look);
    expect(st.shown.join() === 'media,tags' && st.chips.join('|') === 'Photos|People|Place|Meaning|Documents|Link|Linked memory' && st.focus === '', `+ Tags left ${JSON.stringify(st)}`);
    expect(await b.ev(`document.activeElement === document.querySelector('.ev-form [data-chips="tags"] input')`), '+ Tags did not put the cursor in the Tags box');
    await b.ev('document.activeElement.blur(), 1'); // its suggestions close, as when she moves on
    await browser.sleep(250);
    await b.click('.ev-form [data-reveal="place"]');
    const pin = await b.ev(`(() => { const f = document.querySelector('.ev-form'); const box = f.querySelector('[data-place-field] .chip-input'); const pin = box && box.querySelector('[data-pick]'); const r = pin && pin.getBoundingClientRect(); const br = box && box.getBoundingClientRect(); return pin && { label: pin.getAttribute('aria-label'), title: pin.title, inside: r.right <= br.right && r.right > br.right - 40 && r.top >= br.top, focus: document.activeElement === box.querySelector('input'), order: [...f.querySelectorAll('[data-extra]')].filter((x) => !x.hidden).map((x) => x.dataset.extra).join() }; })()`);
    expect(pin && pin.label === 'Pick it on the map' && pin.title === 'Pick it on the map' && pin.inside && pin.focus && pin.order === 'place,media,tags', `Place and its map pin: ${JSON.stringify(pin)}`);
    // 6. Meaning: its chip opens the form's own list at once (a button with the code's dot and name); Esc closes just the list.
    const colorSt = `(() => { const f = document.querySelector('.ev-form'); const m = f.querySelector('[data-color-menu]'); const btn = f.querySelector('[data-color-btn]'); return { name: btn.textContent.trim(), open: !m.hidden, exp: btn.getAttribute('aria-expanded'), opts: [...m.querySelectorAll('[role="option"]')].map((o) => o.textContent.trim()), on: [...m.querySelectorAll('[aria-selected="true"]')].map((o) => o.textContent.trim()), focus: document.activeElement && document.activeElement.textContent.trim() }; })()`;
    await b.click('.ev-form [data-reveal="meaning"]');
    let cs = await b.ev(colorSt);
    const codes = await b.ev(`__allmylifeUndo.data().colors.map((c) => c.name)`);
    expect(cs.open && cs.exp === 'true' && cs.opts.join('|') === ['None', ...codes, 'Own fill color…'].join('|') && cs.on.join() === 'None' && cs.focus === 'None', `the Color list: ${JSON.stringify(cs)}`);
    await b.key('ArrowDown');
    await b.key('Enter');
    cs = await b.ev(colorSt);
    expect(!cs.open && cs.name === codes[0], `↓ and Enter in the Color list left ${JSON.stringify(cs)}`);
    await waitSavedFile(dir, (d) => { const e = d.events.find((x) => x.title === 'Lived by the sea'); return e && e.colorId === d.colors[0].id; }, 'the color code');
    await b.click('.ev-form [data-color-btn]');
    await b.key('Escape');
    cs = await b.ev(colorSt);
    expect(!cs.open && (await b.ev(`!!document.querySelector('#popover form.ev-form')`)), `Esc in the Color list closed the form, or not the list: ${JSON.stringify(cs)}`);
    await b.key('Escape');
    await b.waitFor(`!document.querySelector('#popover form.ev-form')`, 3000).catch(() => { throw new Error('Esc did not close the memory form'); });
    // 7. A memory with a place and a person: those show as fields, the rest as chips.
    await b.ev(`document.querySelector('#lanes [data-ev="e12"] .shape').scrollIntoView({ block: 'center' }); 1`);
    await b.click('#lanes [data-ev="e12"] .shape');
    await b.waitFor(`document.querySelector('#popover [data-edit]')`, 3000).catch(() => { throw new Error('clicking the home did not open its card'); });
    await open('#popover [data-edit]');
    st = await b.ev(look);
    expect(st.shown.join() === 'people,place' && st.chips.join('|') === 'Photos|Meaning|Songs, movies, games|Documents|Tags|Link|Linked memory' && st.until && !st.addEnd && !st.extras, `a memory with a place and a person: ${JSON.stringify(st)}`);
    await b.key('Escape');
    // 8. A country: no Meaning and no "+ Place" (the country is its place).
    const country = await b.ev(`__allmylifeUndo.data().events.find((e) => e.layerId === 'l_countries' && document.querySelector('#lanes [data-ev="' + e.id + '"] .shape')).id`);
    await b.ev(`document.querySelector('#lanes [data-ev="${country}"] .shape').scrollIntoView({ block: 'center' }); 1`);
    await b.click(`#lanes [data-ev="${country}"] .shape`);
    await b.waitFor(`document.querySelector('#popover [data-edit]')`, 3000).catch(() => { throw new Error('clicking a country did not open its card'); });
    await open('#popover [data-edit]');
    st = await b.ev(look);
    const cf = await b.ev(`(() => { const f = document.querySelector('.ev-form'); return { color: f.querySelector('.color-field').hidden, layer: !!f.querySelector('[data-layer-btn]'), head: f.querySelector('h3').textContent }; })()`);
    expect(cf.color && !cf.layer && /country/.test(cf.head) && !st.chips.includes('Place') && !st.chips.includes('Meaning'), `a country's form: ${JSON.stringify({ ...cf, chips: st.chips })}`);
    await b.key('Escape');
    // 9. An end typed (or "Still going on" ticked) on a period layer stays when a moment layer is picked after.
    const pickLayer = (id) => b.ev(`(() => { const l = document.querySelector('.ev-form [name="layer"]'); l.value = '${id}'; l.dispatchEvent(new Event('change', { bubbles: true })); return document.querySelector('.ev-form').dataset.kind; })()`);
    for (const [title, how] of [['Worked at the docks', 'end'], ['Learning the cello', 'ongoing']]) {
      await b.waitFor(`!document.querySelector('#popover form.ev-form')`, 3000).catch(() => {});
      await open('#addBtn');
      expect((await pickLayer('l_work')) === 'period', 'a new memory on a period layer did not become a period');
      await b.click('.ev-form [name="title"]');
      await b.type(title);
      await b.click('.ev-form [name="sy"]');
      await b.type('2016');
      if (how === 'end') {
        await b.click('.ev-form [name="ey"]');
        await b.type('2018');
      } else await b.click('.ev-form [name="ongoing"]');
      const kind = await pickLayer('l_hobby');
      st = await b.ev(look);
      expect(kind === 'period' && st.until, `picking a moment layer after ${how === 'end' ? 'typing an end' : 'ticking Still going on'} hid Until: ${JSON.stringify(st)}`);
      await waitSavedFile(dir, (d) => d.events.some((e) => e.title === title && e.layerId === 'l_hobby' && (how === 'end' ? String(e.end).startsWith('2018') : e.ongoing === true)), `${title} on Hobbies, still a period`);
      await b.key('Escape');
    }
  }, { tweak });
}

// An Education memory's degree (Ali's request, 15 Dec 2026): the Degree box shows on an Education layer
// only, what's typed is saved, and the timeline shows it under the name (after it on a one-line layer).
async function degreeCheck() {
  const tweak = (d) => {
    const ma = d.events.find((x) => x.id === 'e20');
    ma.title = 'City';
    ma.degree = '  MA Journalism  '; // the loader trims it
  };
  await withDemo('degree', async (b, dir) => {
    const label = (id) => b.ev(`[...document.querySelectorAll('#lanes [data-ev="${id}"] text')].map((t) => t.textContent)`);
    expect((await b.ev(`__allmylifeUndo.data().events.find((x) => x.id === 'e20').degree`)) === 'MA Journalism', 'the loader did not keep (and trim) a degree');
    const one = await label('e20');
    expect(one.length === 1 && /^City · MA Journ/.test(one[0]), `on a one-line layer the degree is not after the name: ${JSON.stringify(one)}`);
    const shot = async (f) => { if (SHOTS) await b.shot(path.join(SHOTS, `${f}.png`)); };
    await shot('degree-1-one-line');
    // A taller Education layer: the degree goes under the name, before the dates.
    await b.ev(`__allmylifeUndo.change((d) => { d.layers.find((l) => l.id === 'l_edu').size = 56; }, 'Taller'); 1`);
    await b.waitFor(`document.querySelectorAll('#lanes [data-ev="e20"] text').length === 2`, 3000).catch(async () => { throw new Error(`a taller layer did not give the degree its own line: ${JSON.stringify(await label('e20'))}`); });
    const two = await label('e20');
    expect(two[0] === 'City' && /^MA Journalism · /.test(two[1]), `the degree is not under the name: ${JSON.stringify(two)}`);
    await shot('degree-2-under-the-name');
    // The form: the Degree box on an Education memory, typed and saved; its card shows it.
    await b.ev(`document.querySelector('#lanes [data-ev="e19"] .shape').scrollIntoView({ block: 'center' }); 1`);
    await b.click('#lanes [data-ev="e19"] .shape');
    await b.waitFor(`document.querySelector('#popover [data-edit]')`, 3000).catch(() => { throw new Error('clicking an Education memory did not open its card'); });
    await b.click('#popover [data-edit]');
    await b.waitFor(`document.querySelector('#popover form.ev-form')`, 3000).catch(() => { throw new Error('Edit did not open the memory form'); });
    expect(await b.ev(`!document.querySelector('.ev-form [data-degree]').hidden`), 'an Education memory\'s form has no Degree box');
    await b.click('.ev-form [name="degree"]');
    await b.type('BA English & Media');
    await waitSavedFile(dir, (d) => (evIn(d, 'e19') || {}).degree === 'BA English & Media', 'the typed degree');
    await shot('degree-3-form');
    await b.key('Escape');
    await b.waitFor(`!document.querySelector('#popover form.ev-form')`, 3000).catch(() => { throw new Error('Esc did not close the memory form'); });
    await b.click('#lanes [data-ev="e19"] .shape');
    await b.waitFor(`document.querySelector('#popover .card-degree')`, 3000).catch(() => { throw new Error('the card does not show the degree'); });
    expect((await b.ev(`document.querySelector('#popover .card-degree').textContent`)) === 'BA English & Media', 'the card shows the wrong degree');
    await new Promise((r) => setTimeout(r, 400));
    await shot('degree-4-card');
    await b.key('Escape');
    // A Work memory's form has no Degree box.
    const work = await b.ev(`(() => { const d = __allmylifeUndo.data(); const e = d.events.find((x) => x.layerId === 'l_work' && x.end && document.querySelector('#lanes [data-ev="' + x.id + '"] .shape')); return e ? e.id : null; })()`);
    expect(work, 'no Work memory on screen');
    await b.ev(`document.querySelector('#lanes [data-ev="${work}"] .shape').scrollIntoView({ block: 'center' }); 1`);
    await b.click(`#lanes [data-ev="${work}"] .shape`);
    await b.waitFor(`document.querySelector('#popover [data-edit]')`, 3000);
    await b.click('#popover [data-edit]');
    await b.waitFor(`document.querySelector('#popover form.ev-form')`, 3000);
    expect(await b.ev(`document.querySelector('.ev-form [data-degree]').hidden`), 'a Work memory\'s form shows the Degree box');
    await b.key('Escape');
  }, { tweak });
}

// Layer names fit their layer (Ali's request, 15 Dec 2026): one line, cut with "…", at the usual height;
// more lines (up to 3) on a taller layer, all inside it.
async function laneNamesCheck() {
  const LONG = 'Hobbies, music and the long weekend walks by the river';
  // A layer with one memory: one row high at the usual size.
  const id = 'l_one';
  const tweak = (d) => {
    d.layers.unshift({ id, name: 'Pets', glyph: 'paw', color: '#2f8f6a', kind: 'period' });
    d.events.push({ id: 'one1', layerId: id, title: 'Biscuit the cat', start: '2015-03', end: '2020-08' });
  };
  await withDemo('lanenames', async (b) => {
    const lane = await b.ev(`__allmylifeDayLayer.lanes().find((x) => x.id === '${id}')`);
    expect(lane && lane.rows === 1 && lane.h < 58, `the one-memory layer is not one row high: ${JSON.stringify(lane)}`);
    const name = () => b.ev(`(() => {
      const g = document.querySelector('#lanes [data-layer-label="${id}"]');
      const t = g.querySelector('.lane-name');
      const lane = g.querySelector('rect').getBBox();
      const box = t.getBBox();
      return { lines: t.querySelectorAll('tspan').length + 1, text: t.textContent, inside: box.y >= lane.y && box.y + box.height <= lane.y + lane.height };
    })()`);
    await b.ev(`__allmylifeUndo.change((d) => { d.layers.find((l) => l.id === '${id}').name = ${JSON.stringify(LONG)}; }, 'Long name'); 1`);
    await b.waitFor(`document.querySelector('#lanes [data-layer-label="${id}"] .lane-name').textContent.startsWith('Hobbies')`, 3000);
    const usual = await name();
    expect(usual.lines === 1 && usual.text.endsWith('…') && usual.inside, `a long name at the usual height: ${JSON.stringify(usual)}`);
    await b.ev(`__allmylifeUndo.change((d) => { d.layers.find((l) => l.id === '${id}').size = 72; }, 'Taller'); 1`);
    await b.waitFor(`document.querySelectorAll('#lanes [data-layer-label="${id}"] .lane-name tspan').length >= 1`, 3000).catch(async () => { throw new Error(`a taller layer did not wrap its name: ${JSON.stringify(await name())}`); });
    const tall = await name();
    if (SHOTS) await b.shot(path.join(SHOTS, 'lanenames-tall.png'));
    expect(tall.lines >= 2 && tall.lines <= 3 && tall.inside, `a long name on a taller layer: ${JSON.stringify(tall)}`);
    // A short name stays on one line on a tall layer.
    await b.ev(`__allmylifeUndo.change((d) => { d.layers.find((l) => l.id === '${id}').name = 'Walks'; }, 'Short name'); 1`);
    await b.waitFor(`document.querySelector('#lanes [data-layer-label="${id}"] .lane-name').textContent === 'Walks'`, 3000).catch(() => { throw new Error('a short name on a tall layer is not one plain line'); });
    expect((await name()).lines === 1, 'a short name was broken into lines');
  }, { tweak });
}

// Layers: drag a name up or down to move the layer; right-click a name to delete it. The memory form
// moves by its title bar and stays where it was put.
async function layerMoveCheck() {
  const { sleep } = require('./browser.cjs');
  await withDemo('layermove', async (b) => {
    const order = () => b.ev(`__allmylifeUndo.data().layers.filter((l) => !l.hidden).map((l) => l.id)`);
    const label = (id) => b.ev(`(() => { const r = document.querySelector('#lanes [data-layer-label="${id}"] rect').getBoundingClientRect(); return { x: r.left + 40, y: r.top + r.height / 2, top: r.top, bottom: r.bottom }; })()`);
    const o0 = await order();
    expect(o0.length >= 3, `the demo has too few layers: ${o0.join()}`);
    // 1. Drag the first layer's name to just above the third layer's lower half: it goes after the second... and third.
    const a = await label(o0[0]);
    const c = await label(o0[2]);
    await b.drag({ x: a.x, y: a.y }, { x: a.x, y: c.bottom - 3 }, 16);
    const o1 = await order();
    expect(o1.slice(0, 3).join() === [o0[1], o0[2], o0[0]].join(), `dragging the first layer below the third gave ${o1.join()} (was ${o0.join()})`);
    expect((await b.ev('__allmylifeUndo.labels()')).slice(-1)[0].startsWith('Move the “'), 'moving a layer is not one Undo step');
    expect(await b.ev(`document.querySelector('#layerDrop').hidden && document.querySelector('#popover').hidden && !document.body.classList.contains('moving')`), 'after the layer drag, the drop line stayed or something opened');
    {
      // Mid-drag (the screenshot with --shots: the line shows where it will go), then cancelled.
      const f = await label(o1[0]);
      const t = await label(o1[2]);
      await b.ev(`(() => { const el = document.querySelector('#lanes [data-layer-label="${o1[0]}"]'); el.dispatchEvent(new PointerEvent('pointerdown', { clientX: ${f.x}, clientY: ${f.y}, button: 0, buttons: 1, pointerType: 'mouse', bubbles: true })); window.dispatchEvent(new PointerEvent('pointermove', { clientX: ${f.x}, clientY: ${t.bottom - 3}, buttons: 1, pointerType: 'mouse', bubbles: true })); return 1; })()`);
      if (SHOTS) await b.shot(path.join(SHOTS, 'layer-drag.png'));
      await b.ev(`(window.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true })), 1)`);
      expect((await order()).join() === o1.join(), 'a cancelled layer drag moved the layer');
      expect(await b.ev(`document.querySelector('#layerDrop').hidden && !document.body.classList.contains('moving')`), 'a cancelled layer drag left its drop line or the moving cursor');
    }
    // 2. A plain click on the name still opens the layer's editor.
    await b.click(await label(o1[0]));
    expect(await b.ev(`!document.querySelector('#popover').hidden && /Edit layer/.test(document.querySelector('#popover h3').textContent)`), 'a click on a layer name no longer opens its editor');
    await b.key('Escape');
    // 3. Right-click a name: Delete this layer, after asking; Undo brings it back.
    const gone = o1[0];
    const goneIds = await b.ev(`__allmylifeUndo.data().events.filter((e) => e.layerId === '${gone}').map((e) => e.id)`);
    const keep = await b.ev(`__allmylifeUndo.data().events.find((e) => e.layerId !== '${gone}').id`);
    expect(goneIds.length >= 2, `the layer to delete has ${goneIds.length} memories`);
    await b.ev(`__allmylifeOnThisDay.multi(${JSON.stringify([...goneIds.slice(0, 2), keep])}); 1`);
    const g = await label(gone);
    await b.ev(`(document.querySelector('#lanes [data-layer-label="${gone}"] rect').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: ${g.x}, clientY: ${g.y} })), 1)`);
    const del = await b.ev(`(() => { const x = [...document.querySelectorAll('#ctxMenu button')].find((el) => el.textContent.trim() === 'Delete this layer'); return x ? x.getAttribute('data-ci') : null; })()`);
    expect(del != null, 'right-clicking a layer name has no Delete this layer');
    if (SHOTS) await b.shot(path.join(SHOTS, 'layer-menu.png'));
    await b.click(`#ctxMenu [data-ci="${del}"]`);
    await b.waitFor(`!document.querySelector('#modal').hidden && document.querySelector('#modal [data-yes]')`, 3000).catch(() => { throw new Error('Delete this layer did not ask first'); });
    await b.click('#modal [data-yes]');
    expect(!(await order()).includes(gone), 'Delete this layer did not delete it');
    const bar = await b.ev(`document.querySelector('#selBar').hidden ? '' : document.querySelector('#selBar .sb-n').textContent`);
    expect(bar === '1 memory selected', `after deleting a layer, the selection bar says "${bar}" (only the memory left should count)`);
    await b.ev(`__allmylifeOnThisDay.multi([]); 1`);
    await b.key('z', { ctrl: true });
    await b.waitFor(`__allmylifeUndo.data().layers.some((l) => l.id === '${gone}')`, 3000).catch(() => { throw new Error('Undo did not bring the deleted layer back'); });
    const back = await b.ev(`__allmylifeUndo.data().events.filter((e) => e.layerId === '${gone}').map((e) => e.id)`);
    expect(back.sort().join() === goneIds.sort().join(), `Undo brought back ${back.length} of the layer's ${goneIds.length} memories`);
    // 4. The memory form moves by its title bar and stays put while you type.
    await b.click('#addBtn');
    await b.waitFor(`document.querySelector('#popover form.ev-form')`, 4000).catch(() => { throw new Error('"Add" did not open the memory form'); });
    await sleep(300);
    const box = () => b.ev(`(() => { const r = document.querySelector('#popover').getBoundingClientRect(); return { x: r.left, y: r.top }; })()`);
    const p0 = await box();
    const h = await b.ev(`(() => { const r = document.querySelector('#popover .pop-head h3').getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2 }; })()`);
    await b.drag(h, { x: h.x - 220, y: h.y + 70 }, 10);
    const p1 = await box();
    expect(Math.abs(p1.x - (p0.x - 220)) < 3 && Math.abs(p1.y - (p0.y + 70)) < 3, `the form moved to ${JSON.stringify(p1)}, not 220 left and 70 down from ${JSON.stringify(p0)}`);
    await b.click('#popover .ev-form [name="title"]');
    await b.type('Moved form');
    await sleep(900);
    const p2 = await box();
    expect(Math.abs(p2.x - p1.x) < 1 && Math.abs(p2.y - p1.y) < 1, `the moved form jumped back while typing: ${JSON.stringify(p2)}`);
    if (SHOTS) await b.shot(path.join(SHOTS, 'form-moved.png'));
    // Esc with the mouse still held on the title bar: the form closes and the drag ends with it.
    const h2 = await b.ev(`(() => { const r = document.querySelector('#popover .pop-head h3').getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2 }; })()`);
    await b.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: h2.x, y: h2.y, button: 'left', buttons: 1, clickCount: 1 });
    await b.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: h2.x + 15, y: h2.y + 5, button: 'left', buttons: 1 });
    expect(await b.ev(`document.body.classList.contains('pop-moving')`), 'pressing on the title bar did not start moving the form');
    await b.key('Escape');
    const stuck = await b.ev(`({ hidden: document.querySelector('#popover').hidden, moving: document.body.classList.contains('pop-moving') })`);
    await b.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: h2.x + 15, y: h2.y + 5, button: 'left', buttons: 0, clickCount: 1 });
    expect(stuck.hidden && !stuck.moving, `Esc while moving the form: ${JSON.stringify(stuck)}`);
  });
}

// Every memory shows its own dates: in what the timeline says about each memory, and on its card.
async function datesCheck() {
  await withDemo('dates', async (b) => {
    const broken = await b.ev(`(() => {
      const said = [...document.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label'));
      const text = [document.body.innerText, document.querySelector('#lanes').textContent, ...said].join(' | ');
      const m = text.match(/.{0,50}(Invalid Date|NaN).{0,20}/);
      return m ? m[0] : '';
    })()`);
    expect(!broken, `the timeline shows a broken date: "${broken}"`);
    const labels = await b.ev(`(() => {
      const d = __allmylifeUndo.data();
      const els = [...document.querySelectorAll('#lanes [data-ev][aria-label]')];
      const wrong = els.filter((el) => {
        const e = d.events.find((x) => x.id === el.dataset.ev);
        return e && e.start && !el.getAttribute('aria-label').includes(String(e.start).slice(0, 4));
      }).map((el) => el.getAttribute('aria-label'));
      return { n: els.length, wrong };
    })()`);
    expect(labels.n > 5, `only ${labels.n} memories on the timeline have a spoken label`);
    expect(!labels.wrong.length, `memories whose label doesn't name the year they started: ${labels.wrong.slice(0, 3).join(' / ')}`);
    // The card of a memory that lasted a while says when it started and ended.
    const bar = await wideBar(b);
    await b.click({ x: bar.x, y: bar.y });
    await b.waitFor(`document.querySelector('.card-when')`, 4000).catch(() => { throw new Error('clicking a memory did not open its card'); });
    const when = await b.ev(`document.querySelector('.card-when').textContent`);
    const y1 = String(bar.start).slice(0, 4);
    const y2 = String(bar.end).slice(0, 4);
    expect(when.includes(y1) && when.includes(y2) && when.includes('–') && !/Invalid|NaN/.test(when), `the card of "${bar.title}" (${bar.start} to ${bar.end}) says "${when}"`);
    await b.key('Escape');
    // Today, beside the date boxes of a new memory: fills them with today's date, on the same row.
    await b.click('#addBtn');
    await b.waitFor(`document.querySelector('.ev-form [data-today="s"]')`, 4000).catch(() => { throw new Error('the new memory form has no Today button'); });
    const today = await b.ev(`(() => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join('-'); })()`);
    const row = await b.ev(`(() => {
      const r = (el) => el.getBoundingClientRect();
      const f = document.querySelector('.ev-form');
      const y = r(f.querySelector('[name="sy"]')), t = r(f.querySelector('[data-today="s"]')), row = r(f.querySelector('[data-today="s"]').parentElement);
      return { same: Math.abs(y.top - t.top) < 4, inside: t.right <= row.right + 0.5 && t.left > y.right };
    })()`);
    expect(row.same && row.inside, `Today is not beside the date boxes on their row: ${JSON.stringify(row)}`);
    await b.click('.ev-form [data-today="s"]');
    const val = (p) => b.ev(`['${p}y', '${p}m', '${p}d'].map((n) => document.querySelector('.ev-form [name="' + n + '"]').value).join('-')`);
    expect((await val('s')) === today, `Today filled in ${await val('s')}, not ${today}`);
    await b.click('.ev-form [data-add-end]');
    await b.click('.ev-form [name="ongoing"]');
    expect(await b.ev(`document.querySelector('.ev-form [data-today="e"]').disabled`), "Until's Today stays usable while 'Still going on' is ticked");
    await b.click('.ev-form [name="ongoing"]');
    await b.click('.ev-form [data-today="e"]');
    expect((await val('e')) === today, `Until's Today filled in ${await val('e')}, not ${today}`);
    await b.key('Escape');
  });
}

// The memory card shows what's inside in its header: the note's first lines, the other photos and
// "More ›". A memory with nothing to peek at keeps the plain card with its ⌄ button.
async function cardCheck() {
  const NOTE = 'We filled the garden with fairy lights and Grandma danced with every one of her grandchildren, then made a speech nobody will forget, and the little ones fell asleep on the cushions.';
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const PHOTOS = ['peekaa1', 'peekaa2', 'peekaa3', 'peekaa4', 'peekaa5', 'peekaa6'];
  let plain = null;
  const tweak = (d) => {
    const e = d.events.find((x) => x.id === 'e65');
    e.notes = NOTE;
    e.noCover = true;
    e.photos = ['peekaa1', 'peekaa2'].map((n, i) => ({ id: `pk${i}`, file: `${n}.png`, thumb: `${n}.thumb.png`, w: 1, h: 1 }));
    // A photo-cover memory with 6 photos (its open-photo button makes the round buttons three tall),
    // and a country (flag) card with a note and 2 photos.
    const big = d.events.find((x) => x.id === 'e9');
    big.notes = NOTE;
    big.noCover = false;
    big.photos = PHOTOS.map((n, i) => ({ id: `pc${i}`, file: `${n}.png`, thumb: `${n}.thumb.png`, w: 1, h: 1 }));
    const uk = d.events.find((x) => x.id === 'e2');
    uk.notes = 'Ten years of rain, friends for life, and the job that started everything. I still miss the Sunday markets.';
    uk.noCover = true;
    uk.photos = e.photos.map((p) => ({ ...p, id: `uk${p.id}` }));
    // A memory with no note and no photos, on screen at the start.
    plain = d.events.find((x) => !x.notes && !(x.photos || []).length && x.start && x.layerId !== 'l_countries' && x.id !== 'e65');
    if (plain) plain.title = 'Plain memory for the card check';
  };
  await withDemo('card', async (b, dir) => {
    fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
    for (const n of PHOTOS) for (const f of [`${n}.png`, `${n}.thumb.png`]) fs.writeFileSync(path.join(dir, 'photos', f), PNG);
    // Opens a memory's card with the keyboard (or from the search when its bar is off screen).
    const openCard = async (id) => {
      await b.ev(`(async () => {
        if (!document.querySelector('#popover').hidden) document.querySelector('#popover [data-close]')?.click();
        const bar = document.querySelector('#lanes [data-ev="${id}"]');
        if (bar) { bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return 1; }
        const s = document.querySelector('#search');
        s.focus(); s.value = __allmylifeUndo.data().events.find((x) => x.id === '${id}').title.slice(0, 12);
        s.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 500));
        document.querySelector('#searchResults button[data-id="${id}"]').click();
        return 1;
      })()`);
      await b.waitFor(`document.querySelector('#popover .ev-card')`, 4000).catch(() => { throw new Error(`the card of ${id} did not open`); });
      await new Promise((r) => setTimeout(r, 300));
    };
    // What the header shows, and whether anything in it overlaps or runs out of the card.
    const LOOK = `(() => {
      const card = document.querySelector('#popover .ev-card');
      const peek = card.querySelector('[data-peek]');
      const shown = (el) => !!el && el.offsetParent !== null && !el.hidden;
      const stage = card.querySelector('.card-stage');
      const hero = card.querySelector('.card-hero');
      const note = card.querySelector('.peek-note');
      const rects = (el) => { const r = document.createRange(); r.selectNodeContents(el); return [...r.getClientRects()]; };
      const words = [...card.querySelectorAll('.hero-text .card-layer, .hero-text h3, .hero-text .card-when')].flatMap(rects).concat([...card.querySelectorAll('.card-facts li, .peek-thumb, .peek-count, .peek-more')].filter(shown).map((li) => li.getBoundingClientRect()), note && shown(note) ? rects(note) : []);
      const tools = [...card.querySelectorAll('.card-x, .hero-tools .hero-btn')].map((x) => x.getBoundingClientRect());
      const hit = (a, c) => a.left < c.right && a.right > c.left && a.top < c.bottom && a.bottom > c.top;
      const pr = shown(peek) ? peek.getBoundingClientRect() : null;
      const textBottom = card.querySelector('.hero-text').getBoundingClientRect().bottom;
      // The peek sits under the title block, or (when room is short) in the title's column beside the facts.
      const beside = !!(peek && peek.closest('.hero-main'));
      const facts = card.querySelector('.card-facts');
      const fr = facts ? facts.getBoundingClientRect() : null;
      const clash = pr && (beside ? !!fr && hit(pr, fr) : pr.top < textBottom - 1);
      const spills = [...card.querySelectorAll('.peek-row, .peek-count')].some((el) => shown(el) && el.scrollWidth > el.clientWidth + 1);
      return {
        peek: shown(peek),
        note: shown(note) ? note.textContent : '',
        noteLines: shown(note) ? Math.round(note.clientHeight / parseFloat(getComputedStyle(note).lineHeight)) : 0,
        thumbs: [...card.querySelectorAll('.peek-thumb')].filter(shown).length,
        count: shown(card.querySelector('.peek-count')) ? card.querySelector('.peek-count').textContent : '',
        more: shown(card.querySelector('.peek-more')),
        arrow: shown(card.querySelector('.card-more')),
        fits: hero.offsetHeight <= stage.clientHeight + 1,
        beside,
        overlap: words.some((w) => tools.some((t) => hit(w, t))) || !!clash || spills,
      };
    })()`;
    await openCard('e65');
    let s = await b.ev(LOOK);
    if (SHOTS) await b.shot(path.join(SHOTS, 'card-e65.png'));
    expect(s.peek && s.note.startsWith('We filled the garden'), `a memory with a note does not show it in its card's header: ${JSON.stringify(s)}`);
    expect(s.noteLines <= 2, `the note in the card's header runs past two lines: ${JSON.stringify(s)}`);
    expect(s.thumbs === 2 && s.count === '2 photos', `a memory with 2 photos does not show them and their count in its header: ${JSON.stringify(s)}`);
    expect(s.more && !s.arrow, `the card shows "More" ${s.more} and the ⌄ button ${s.arrow}`);
    expect(s.fits && !s.overlap, `the card's header overlaps or overflows: ${JSON.stringify(s)}`);
    // A thumbnail opens that photo in the viewer.
    await b.click('#popover .peek-thumb:nth-of-type(2)');
    await b.waitFor(`!document.querySelector('#lightbox').hidden`, 3000).catch(() => { throw new Error('clicking a thumbnail in the card did not open the photo'); });
    const cap = await b.ev(`document.querySelector('#lbCap').textContent`);
    expect(/2 of 2/.test(cap), `the second thumbnail opened the wrong photo: "${cap}"`);
    await b.key('Escape');
    await b.waitFor(`document.querySelector('#lightbox').hidden`, 3000).catch(() => { throw new Error('Esc did not close the photo'); });
    // By keyboard: Tab from the last round button reaches the first thumbnail, and Space opens it (a real
    // button, so Enter does too; the test's key presses send no keypress, which Enter on a button needs).
    if (await b.ev(`document.querySelector('#popover').hidden`)) await openCard('e65');
    await b.ev(`[...document.querySelectorAll('#popover .hero-tools .hero-btn')].pop().focus()`);
    for (let i = 0; i < 5; i++) { // past the people and the place
      await b.key('Tab');
      if (!(await b.ev(`document.activeElement.matches('#popover .cw-name')`))) break;
    }
    expect(await b.ev(`document.activeElement.matches('#popover .peek-thumb')`), `Tab from the card's buttons does not reach the thumbnails: ${await b.ev('document.activeElement.className')}`);
    await b.key(' ');
    await b.waitFor(`!document.querySelector('#lightbox').hidden`, 3000).catch(() => { throw new Error('Space on a thumbnail in the card did not open the photo'); });
    expect(/1 of 2/.test(await b.ev(`document.querySelector('#lbCap').textContent`)), 'Space on the first thumbnail opened the wrong photo');
    await b.key('Escape');
    await b.waitFor(`document.querySelector('#lightbox').hidden`, 3000).catch(() => { throw new Error('Esc did not close the photo'); });
    // "More" scrolls to the details.
    if (await b.ev(`document.querySelector('#popover').hidden`)) await openCard('e65');
    await b.click('#popover .peek-more');
    await b.waitFor(`document.querySelector('#popover .card-stage').scrollTop > 40`, 3000).catch(() => { throw new Error('"More" in the card did not scroll to the details'); });
    // No note and no photos: no peek, the card looks as before.
    expect(plain, 'the demo life has no memory without a note to check');
    await openCard(plain.id);
    s = await b.ev(LOOK);
    expect(!s.peek && !s.note && !s.thumbs && !s.more, `a memory without a note or photos shows a peek: ${JSON.stringify(s)}`);
    expect(!(await b.ev(`document.querySelector('#popover .ev-card').classList.contains('has-peek')`)), 'a card without a peek has its fade moved');
    // A photo-cover card (long title, three round buttons) and a flag card: still the note and, with or
    // without thumbnails, the photo count, so the card always says it has photos.
    await openCard('e9');
    s = await b.ev(LOOK);
    expect(s.fits && !s.overlap, `the photo-cover card's header overlaps or overflows: ${JSON.stringify(s)}`);
    expect(s.peek && s.note && s.count === '5 more photos' && s.more, `the photo-cover card with 6 photos does not show its note, photo count and "More": ${JSON.stringify(s)}`);
    // A long title: the peek gives way (thumbnails, then the note's second line, then all of it) and
    // nothing overlaps.
    await b.ev(`__allmylifeUndo.change((d) => { d.events.find((x) => x.id === 'e9').title = 'Family flat in Surulere, with the balcony, the mango tree and the noisy neighbours'; })`);
    await openCard('e9');
    s = await b.ev(LOOK);
    expect(s.fits && !s.overlap, `a card with a long title overlaps or overflows: ${JSON.stringify(s)}`);
    expect(s.peek || s.arrow, `a card with a long title and no room for its peek has no way to the details: ${JSON.stringify(s)}`);
    await openCard('e2');
    s = await b.ev(LOOK);
    expect(s.fits && !s.overlap, `the flag card's header overlaps or overflows: ${JSON.stringify(s)}`);
    expect(s.peek && s.note && s.count === '2 photos', `the flag card does not show its note and photo count: ${JSON.stringify(s)}`);
    expect(!s.more, `the flag card shows "More" with nothing more to see: ${JSON.stringify(s)}`);
    // A small window, a narrow one and one under 500 px (the facts sit under the title): the header still
    // fits, nothing overlaps, and the note and the photo count stay.
    for (const [w, h] of [[1100, 700], [520, 700], [460, 700]]) {
      await b.setSize(w, h);
      await new Promise((r) => setTimeout(r, 400));
      for (const id of ['e65', 'e9', 'e2']) {
        await openCard(id);
        s = await b.ev(LOOK);
        // With no room for a peek the card is as it always was, with its ⌄ button (a very long title in
        // a very narrow window may then scroll or reach the round buttons, as before the peek).
        expect(s.peek ? s.fits && !s.overlap : s.arrow, `in a ${w}×${h} window the card of ${id} overlaps or overflows: ${JSON.stringify(s)}`);
        if (SHOTS && w === 460) await b.shot(path.join(SHOTS, `card-460-${id}.png`));
        if (id === 'e65' && w === 1100) expect(s.noteLines === 1 && s.thumbs === 2, `with little room the card drops its pictures before the note's second line: ${JSON.stringify(s)}`);
        if (id === 'e65') expect(s.peek && s.more && s.note && s.count, `in a ${w}×${h} window the card ${id} lost its note, photo count or "More": ${JSON.stringify(s)}`);
      }
    }
  }, { tweak });
}

// Dragging a bar moves it in time; dragging its end changes only when it ended.
async function dragFlow() {
  await withDemo('drag', async (b, dir) => {
    const bar = await wideBar(b);
    await b.drag({ x: bar.x, y: bar.y }, { x: bar.x + 160, y: bar.y });
    let d = await waitSavedFile(dir, (x) => evIn(x, bar.id).start !== bar.start, `“${bar.title}” moved`);
    let e = evIn(d, bar.id);
    expect(dayMs(e.start) > dayMs(bar.start) && dayMs(e.end) > dayMs(bar.end), `dragging right did not move “${bar.title}” later: ${bar.start}–${bar.end} → ${e.start}–${e.end}`);
    expect(e.layerId === bar.layerId, 'a sideways drag moved the memory to another layer');
    expect(/^Moved “/.test(await toastText(b)), `no "Moved" message after the drag: ${await toastText(b)}`);
    // The end of the bar: only the end date changes.
    const moved = await b.ev(`(() => { const r = document.querySelector('#lanes [data-ev="${bar.id}"] .shape').getBoundingClientRect(); return { right: r.right, y: r.top + r.height / 2 }; })()`);
    const was = { start: e.start, end: e.end };
    await b.drag({ x: moved.right - 3, y: moved.y }, { x: moved.right - 90, y: moved.y });
    d = await waitSavedFile(dir, (x) => evIn(x, bar.id).end !== was.end, `the end of “${bar.title}” changed`);
    e = evIn(d, bar.id);
    expect(e.start === was.start && dayMs(e.end) < dayMs(was.end), `dragging the end changed ${was.start}–${was.end} to ${e.start}–${e.end}`);
    expect(/is now/.test(await toastText(b)), `no "is now" message after changing the end: ${await toastText(b)}`);
    // Pressing a bar without moving it opens its card and changes nothing.
    const now = await b.ev(`(() => { const r = document.querySelector('#lanes [data-ev="${bar.id}"] .shape').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await b.click(now);
    await b.waitFor(`document.querySelector('#popover .ev-card')`, 3000).catch(() => { throw new Error('clicking a bar did not open its card'); });
    await new Promise((r) => setTimeout(r, 600));
    const after = evIn(savedFile(dir), bar.id);
    expect(after.start === e.start && after.end === e.end, 'clicking a bar changed its dates');
  });
}

// Ctrl+Z / Ctrl+Y on real changes, and Undo still working after the page is opened again (undo-history.json).
async function undoKeys() {
  await withDemo('undokeys', async (b, dir) => {
    const bar = await wideBar(b);
    await b.drag({ x: bar.x, y: bar.y }, { x: bar.x + 160, y: bar.y });
    const moved = evIn(await waitSavedFile(dir, (x) => evIn(x, bar.id).start !== bar.start, 'the drag'), bar.id);
    await b.key('z', { ctrl: true });
    await waitSavedFile(dir, (x) => evIn(x, bar.id).start === bar.start && evIn(x, bar.id).end === bar.end, 'Ctrl+Z putting the bar back');
    expect(/^Undid: Move “/.test(await toastText(b)), `Ctrl+Z gave the message: ${await toastText(b)}`);
    await b.key('y', { ctrl: true });
    await waitSavedFile(dir, (x) => evIn(x, bar.id).start === moved.start && evIn(x, bar.id).end === moved.end, 'Ctrl+Y moving it again');
    await b.key('z', { ctrl: true, shift: true });
    await new Promise((r) => setTimeout(r, 400));
    expect(evIn(savedFile(dir), bar.id).start === moved.start, 'Ctrl+Shift+Z with nothing to redo changed something');
    await b.key('z', { ctrl: true });
    await waitSavedFile(dir, (x) => evIn(x, bar.id).start === bar.start, 'the second Ctrl+Z');
    // Delete a memory from its card with the Delete key.
    await b.click({ x: bar.x, y: bar.y });
    await b.waitFor(`document.querySelector('#popover .ev-card')`, 3000).catch(() => { throw new Error('clicking a bar did not open its card'); });
    await b.key('Delete');
    let d = await waitSavedFile(dir, (x) => !evIn(x, bar.id), 'the Delete key removing the memory');
    // The undo history on disk must match the timeline on disk before we reopen.
    await waitSavedFile(dir, (h) => h.stamp === String(savedFile(dir).updatedAt) && h.past.length >= 1, 'undo-history.json for the latest timeline', 8000, 'undo-history.json');
    const steps = await b.ev('__allmylifeUndo.steps()');
    await b.reload();
    await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.steps().past === ${steps.past}`, 8000)
      .catch(async () => { throw new Error(`after reopening, Undo has ${JSON.stringify(await b.ev('window.__allmylifeUndo && __allmylifeUndo.steps()'))} steps instead of ${steps.past}`); });
    await b.key('z', { ctrl: true });
    d = await waitSavedFile(dir, (x) => !!evIn(x, bar.id), 'Ctrl+Z after reopening bringing the deleted memory back');
    expect(evIn(d, bar.id).title === bar.title && evIn(d, bar.id).start === bar.start, 'the memory came back changed');
    expect(await b.ev(`!!document.querySelector('#lanes [data-ev="${bar.id}"]')`), 'the memory brought back is not drawn');
    // Ctrl+Z while typing in a box is the box's own undo, not the timeline's.
    await b.click('#search');
    const count = (await b.ev('__allmylifeUndo.steps()')).past;
    await b.key('z', { ctrl: true });
    expect((await b.ev('__allmylifeUndo.steps()')).past === count, 'Ctrl+Z in the search box undid a timeline change');
    await b.key('Escape');
    await toastHold(b);
  });
}

// A message with Undo stays while the mouse is over it, and a plain message waits for it instead
// of replacing it. The plain message here is the "Saved" chip's, which also says when the last backup was.
async function toastHold(b) {
  const bar = await wideBar(b);
  await b.drag({ x: bar.x, y: bar.y }, { x: bar.x + 120, y: bar.y });
  await b.waitFor(`/^Moved “/.test(document.querySelector('#toast').textContent) && !!document.querySelector('#toast button')`, 3000)
    .catch(async () => { throw new Error(`no "Moved" message with Undo after a drag: ${await toastText(b)}`); });
  await b.hover('#toast span');
  await b.waitFor(`document.querySelector('#savePill').classList.contains('saved')`, 5000);
  await b.ev(`(document.querySelector('#savePill').click(), 1)`); // a plain message
  expect(/^Moved “/.test(await toastText(b)), `a plain message replaced the Undo message: ${await toastText(b)}`);
  await new Promise((r) => setTimeout(r, 11000)); // longer than the message would stay
  expect(/^Moved “.*Undo$/.test(await toastText(b)), `the Undo message went while the mouse was over it: "${await toastText(b)}"`);
  await b.hover({ x: 700, y: 30 }); // with a message waiting, the Undo message goes after a few seconds
  await b.waitFor(`/^All changes saved .*No backup of your own yet/.test(document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').textContent)`, 6000)
    .catch(async () => { throw new Error(`the plain message didn't show within a few seconds of the Undo message going: "${await toastText(b)}"`); });
  // Clicking Undo drops a message that was waiting: it was about what came before.
  await b.waitFor(`document.querySelector('#toast').hidden`, 6000);
  const bar2 = await wideBar(b);
  await b.drag({ x: bar2.x, y: bar2.y }, { x: bar2.x - 120, y: bar2.y });
  await b.waitFor(`/^Moved “/.test(document.querySelector('#toast').textContent) && !!document.querySelector('#toast button')`, 3000);
  await b.ev(`(document.querySelector('#savePill').click(), 1)`);
  await b.click('#toast button');
  await b.waitFor(`/^Undid: /.test(document.querySelector('#toast').textContent)`, 3000)
    .catch(async () => { throw new Error(`clicking Undo in the message gave: "${await toastText(b)}"`); });
  await b.hover({ x: 700, y: 30 });
  await b.waitFor(`document.querySelector('#toast').hidden`, 13000).catch(async () => { throw new Error(`the Undid message did not go: "${await toastText(b)}"`); });
  await new Promise((r) => setTimeout(r, 600));
  expect(!(await toastText(b)), `a message from before Undo showed after it: "${await toastText(b)}"`);
}

// Double-clicking a memory opens its edit form, quick or a little slower; one click opens its card.
async function dblclickFlow() {
  await withDemo('dblclick', async (b, dir) => {
    const bar = await wideBar(b);
    const form = `document.querySelector('#popover form.ev-form') && document.querySelector('#popover form.ev-form [name="title"]').value === ${JSON.stringify(bar.title)}`;
    await b.click({ x: bar.x, y: bar.y });
    await b.waitFor(`document.querySelector('#popover .ev-card')`, 3000).catch(() => { throw new Error('one click on a memory did not open its card'); });
    await new Promise((r) => setTimeout(r, 600));
    expect(await b.ev(`!!document.querySelector('#popover .ev-card') && !document.querySelector('#popover form.ev-form')`), 'one click on a memory did not keep its card open');
    await b.key('Escape');
    await b.waitFor(`document.querySelector('#popover').hidden`, 2000);
    await new Promise((r) => setTimeout(r, 600));
    for (const [how, opts] of [['quick', 2], ['slower', { count: 2, gap: 400 }]]) {
      await b.click({ x: bar.x, y: bar.y }, opts);
      await b.waitFor(form, 3000).catch(async () => { throw new Error(`a ${how} double-click on “${bar.title}” did not open its edit form (open: ${await b.ev(`document.querySelector('#popover').className`)})`); });
      await b.key('Escape');
      await b.waitFor(`document.querySelector('#popover').hidden`, 2000).catch(() => { throw new Error('Esc did not close the edit form'); });
      await new Promise((r) => setTimeout(r, 600));
    }
    const after = evIn(savedFile(dir), bar.id);
    expect(after.start === bar.start && after.end === bar.end && after.title === bar.title, 'double-clicking a memory changed it');
    await dblclickUnderCard(b);
  });
}

// In a narrow window the card that opens on the first click can cover the memory, so the second
// press lands on the card: that must still edit the memory.
async function dblclickUnderCard(b) {
  await b.setSize(760, 700);
  await new Promise((r) => setTimeout(r, 500));
  const spots = await b.ev(`(() => {
    const d = __allmylifeUndo.data();
    const w = document.querySelector('#lanesWrap').getBoundingClientRect();
    const out = [];
    for (const e of d.events) {
      const layer = d.layers.find((l) => l.id === e.layerId);
      if (e.locked || !layer || layer.locked) continue;
      const el = document.querySelector('#lanes [data-ev="' + CSS.escape(e.id) + '"] .shape');
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const x = r.left + Math.min(r.width / 2, 20), y = r.top + r.height / 2;
      if (x < w.left + 120 || x > w.right - 10 || y < w.top + 4 || y > w.bottom - 4) continue;
      const hit = document.elementFromPoint(x, y);
      if (!hit || !hit.closest('[data-ev="' + CSS.escape(e.id) + '"]')) continue;
      out.push({ id: e.id, title: e.title, x, y });
    }
    return out.sort((a, b) => b.y - a.y).slice(0, 12);
  })()`);
  let covered = null;
  for (const s of spots) {
    await b.click({ x: s.x, y: s.y });
    await b.waitFor(`document.querySelector('#popover .ev-card')`, 3000).catch(() => { throw new Error(`one click on “${s.title}” in a narrow window did not open its card`); });
    const under = await b.ev(`document.querySelector('#popover').contains(document.elementFromPoint(${s.x}, ${s.y}))`);
    await b.key('Escape');
    await b.waitFor(`document.querySelector('#popover').hidden`, 2000);
    await new Promise((r) => setTimeout(r, 600));
    if (under) { covered = s; break; }
  }
  expect(covered, 'in a 760 px window no memory card covered its memory, so the check could not run');
  await b.click({ x: covered.x, y: covered.y }, 2);
  const form = `document.querySelector('#popover form.ev-form') && document.querySelector('#popover form.ev-form [name="title"]').value === ${JSON.stringify(covered.title)}`;
  await b.waitFor(form, 3000).catch(async () => { throw new Error(`a double-click on “${covered.title}”, under its own card, did not open its edit form (open: ${await b.ev(`document.querySelector('#popover').className`)})`); });
  await b.key('Escape');
  await b.waitFor(`document.querySelector('#popover').hidden`, 2000);
  await b.setSize(1400, 900);
}

// Photo import: a group of photos on the day of a memory you already have offers "Add to" that memory
// (chosen first); adding puts the photos into it with no duplicate, and one Ctrl+Z undoes the whole import.
// A long period (a home over years), an ongoing memory and a span longer than 7 days are never offered.
// The photos are tiny JPEGs drawn in the page, each with its own EXIF "taken on" date, dropped on the timeline.
const PHOTO_DROP = (dates) => `(async () => {
  const exif = (date) => {
    // TIFF, little-endian: IFD0 points to the Exif IFD, which holds DateTimeOriginal (0x9003).
    const s = date.replace(/-/g, ':') + ' 12:00:00\\0';
    const b = new Uint8Array(44 + s.length);
    const v = new DataView(b.buffer);
    b.set([0x49, 0x49]); v.setUint16(2, 42, true); v.setUint32(4, 8, true);
    v.setUint16(8, 1, true); v.setUint16(10, 0x8769, true); v.setUint16(12, 4, true); v.setUint32(14, 1, true); v.setUint32(18, 26, true); v.setUint32(22, 0, true);
    v.setUint16(26, 1, true); v.setUint16(28, 0x9003, true); v.setUint16(30, 2, true); v.setUint32(32, s.length, true); v.setUint32(36, 44, true); v.setUint32(40, 0, true);
    for (let i = 0; i < s.length; i++) b[44 + i] = s.charCodeAt(i);
    return b;
  };
  const dt = new DataTransfer();
  let n = 0;
  for (const date of ${JSON.stringify(dates)}) {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 48;
    const g = c.getContext('2d');
    g.fillStyle = ['#f6b04a', '#7cc3e8', '#f08a7e', '#c9e07a'][n % 4]; g.fillRect(0, 0, 64, 48);
    const jpg = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8))).arrayBuffer());
    const t = exif(date);
    const app1 = new Uint8Array(10 + t.length);
    const av = new DataView(app1.buffer);
    av.setUint16(0, 0xffe1); av.setUint16(2, 8 + t.length);
    app1.set([0x45, 0x78, 0x69, 0x66, 0, 0], 4); app1.set(t, 10);
    const out = new Uint8Array(jpg.length + app1.length);
    out.set(jpg.subarray(0, 2)); out.set(app1, 2); out.set(jpg.subarray(2), 2 + app1.length);
    dt.items.add(new File([out], 'photo' + ++n + '.jpg', { type: 'image/jpeg' }));
  }
  const w = document.querySelector('#lanesWrap');
  const r = w.getBoundingClientRect();
  // As the pointer does: to what really is there, first over it and then let go.
  const y = r.top + 40;
  const x = [0.5, 0.05, 0.95].map((k) => r.left + r.width * k).find((v) => !document.elementFromPoint(v, y).closest('#popover'));
  for (const type of ['dragover', 'dragover', 'drop']) document.elementFromPoint(x, y).dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true, clientX: x, clientY: y }));
  return n;
})()`;
async function photoImportFlow() {
  const tweak = (d) => {
    d.events.push(
      { id: 'pi_wed', layerId: 'l_love', title: 'Our wedding', start: '2021-08-14', end: '', photos: [] },
      { id: 'pi_home', layerId: 'l_home', title: 'House on Rua Verde', start: '2020-01-10', end: '2023-05-20', photos: [] },
      { id: 'pi_ongo', layerId: 'l_hobby', title: 'Learning Portuguese', start: '2022-03-01', end: '', ongoing: true, photos: [] },
      { id: 'pi_ski', layerId: 'l_travel', title: 'Ski fortnight', start: '2022-02-28', end: '2022-03-09', photos: [] },
      { id: 'pi_gap', layerId: 'l_travel', title: 'Gap weekend', start: '2019-02-03', end: '2019-02-04', photos: [] },
    );
    // The wedding's layer is hidden.
    d.layers.find((l) => l.id === 'l_love').hidden = true;
  };
  await withDemo('photoimport', async (b, dir) => {
    const ROW = (i) => `.ph-import [data-g="${i}"]`;
    const open = async () => {
      expect((await b.ev(PHOTO_DROP(['2021-08-14', '2021-08-14', '2022-03-05', '2022-06-12']))) === 4, 'the test photos were not made');
      await b.waitFor(`document.querySelectorAll('.ph-import .ph-group').length === 3`, 8000)
        .catch(async () => { throw new Error(`dropping photos did not show 3 groups: ${await b.ev(`((document.querySelector('#modal') || {}).innerText || 'no dialog') + ' / ' + document.querySelector('#toast').textContent + ' / ' + document.querySelectorAll('.ph-import').length`)}`); });
    };
    // Porto already has a photo and shows no cover on purpose (noCover needs a photo to stick).
    await b.ev(`(async () => {
      const c = document.createElement('canvas');
      c.width = 32; c.height = 24;
      c.getContext('2d').fillRect(0, 0, 32, 24);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
      for (const f of ['piold1.jpg', 'piold1.thumb.jpg']) await fetch('api/photos/' + f, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
      __allmylifeUndo.change((d) => Object.assign(d.events.find((e) => e.id === 'e43'), { photos: [{ id: 'piold1', file: 'piold1.jpg', thumb: 'piold1.thumb.jpg', w: 32, h: 24 }], cover: null, noCover: true }), 'Porto with a photo, no cover');
      return 1;
    })()`);
    const before = await b.ev('__allmylifeUndo.data().events.length');
    const porto = await b.ev("(__allmylifeUndo.data().events.find((e) => e.id === 'e43').photos || []).length");
    await open();
    const rows = await b.ev(`[...document.querySelectorAll('.ph-import .ph-group')].map((r) => ({
      add: (r.querySelector('[data-choice="add"]') || {}).textContent || '',
      chosen: (r.querySelector('[role=radio][aria-checked=true]') || {}).dataset?.choice || '',
      fixed: (r.querySelector('.ph-fixed') || {}).textContent || '',
      input: !!r.querySelector('[data-title]'),
      pencil: !!r.querySelector('[data-pencil] svg'),
      sub: r.querySelector('.ph-sub').textContent,
    }))`);
    // 14 Aug 2021: the wedding, chosen, its name not editable.
    expect(/Add to .Our wedding./.test(rows[0].add) && rows[0].chosen === 'add', `the wedding day's photos offer ${JSON.stringify(rows[0])}`);
    expect(rows[0].fixed === 'Our wedding' && !rows[0].input && !rows[0].pencil, `while "Add to" is chosen the row shows ${JSON.stringify(rows[0])}`);
    expect(/same day as a memory you already have/.test(rows[0].sub), `the wedding row says: ${rows[0].sub}`);
    // 5 Mar 2022: inside a long home, an ongoing memory and a 10-day trip, so nothing is offered.
    expect(!rows[1].add && rows[1].input && rows[1].pencil, `a day inside a long period, an ongoing memory or a long trip was offered: ${JSON.stringify(rows[1])}`);
    // 12 Jun 2022: inside "Porto with Mum and Dad" (a 5-day trip): offered, "close to".
    expect(/Porto with Mum and Dad/.test(rows[2].add) && /close to a memory you already have/.test(rows[2].sub), `a day in a short trip offers ${JSON.stringify(rows[2])}`);
    const go = () => b.ev(`document.querySelector('.ph-import [data-go]').textContent.trim()`);
    // "Put them all in one memory" makes one group over months: no one-day memory is offered for it.
    const setGap = (v) => b.ev(`(() => { const s = document.querySelector('.ph-import [data-gap]'); s.value = '${v}'; s.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await setGap(100000);
    expect(await b.ev(`document.querySelectorAll('.ph-import .ph-group').length === 1 && !document.querySelector('.ph-import [data-choice]')`), 'a group running over months was offered a one-day memory');
    await setGap(3);
    expect(await b.ev(`document.querySelectorAll('.ph-import .ph-group').length === 3 && document.querySelector('${ROW(0)} [data-choice="add"]').getAttribute('aria-checked') === 'true'`), 'going back to 3 days did not offer the wedding again');
    expect((await go()) === 'Add 1 memory, 3 photos to 2 memories', `the button says "${await go()}"`);
    // The pencil puts the cursor in the name.
    await b.click(`${ROW(1)} [data-pencil]`);
    expect(await b.ev(`document.activeElement === document.querySelector('${ROW(1)} [data-title]')`), 'the pencil did not put the cursor in the name');
    // Keyboard: an arrow picks "New memory" (the name can then be edited), another picks "Add to" again.
    await b.ev(`(document.querySelector('${ROW(2)} [data-choice="add"]').focus(), 1)`);
    await b.key('ArrowRight');
    expect(await b.ev(`document.querySelector('${ROW(2)} [data-choice="new"]').getAttribute('aria-checked') === 'true' && document.activeElement === document.querySelector('${ROW(2)} [data-choice="new"]') && !!document.querySelector('${ROW(2)} [data-title]')`), 'the right arrow did not pick "New memory"');
    expect((await go()) === 'Add 2 memories, 2 photos to Our wedding', `with one "Add to" the button says "${await go()}"`);
    await b.key('ArrowLeft');
    expect(await b.ev(`document.querySelector('${ROW(2)} [data-choice="add"]').getAttribute('aria-checked') === 'true'`), 'the left arrow did not pick "Add to" again');
    // A new grouping that gives a row exactly the same photos keeps its choice and its name.
    await b.ev(`(document.querySelector('${ROW(0)} [data-choice="new"]').click(), 1)`);
    await b.ev(`(() => { const i = document.querySelector('${ROW(0)} [data-title]'); i.value = 'Wedding photos'; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await setGap(0);
    expect(await b.ev(`document.querySelector('${ROW(0)} [data-choice="new"]').getAttribute('aria-checked') === 'true' && document.querySelector('${ROW(0)} [data-title]').value === 'Wedding photos'`), 'a new grouping with the same photos lost the row\'s "New memory" choice or its name');
    await setGap(3);
    await b.ev(`(document.querySelector('${ROW(0)} [data-choice="add"]').click(), 1)`);
    // Leave out the middle row and add.
    await b.click(`${ROW(1)} [data-inc]`);
    expect((await go()) === 'Add 3 photos to 2 memories', `with only "Add to" rows the button says "${await go()}"`);
    const steps = (await b.ev('__allmylifeUndo.steps()')).past;
    await b.click('.ph-import [data-go]');
    let d = await waitSavedFile(dir, (x) => (evIn(x, 'pi_wed').photos || []).length === 2 && (evIn(x, 'e43').photos || []).length === porto + 1, 'the photos in the wedding and the Porto trip');
    const wed = evIn(d, 'pi_wed');
    expect(wed.title === 'Our wedding' && wed.start === '2021-08-14' && wed.layerId === 'l_love' && wed.cover === wed.photos[0].id, `the wedding after adding: ${JSON.stringify({ title: wed.title, start: wed.start, layer: wed.layerId, cover: wed.cover })}`);
    expect(d.events.length === before, `adding to memories you already have changed the count from ${before} to ${d.events.length}`);
    const porto2 = evIn(d, 'e43');
    expect(porto2.noCover === true && !porto2.cover, `Porto (no cover) got a cover: ${JSON.stringify({ noCover: porto2.noCover, cover: porto2.cover })}`);
    expect(d.layers.find((l) => l.id === 'l_love').hidden && (await b.ev(`!!document.querySelector('#lanes [data-ev="pi_wed"]')`)), 'the wedding isn’t shown alone in its hidden layer'); // (3.0.0)
    expect(!d.events.some((e) => /^Photos from/.test(e.title)), 'a duplicate memory was made');
    expect((await b.ev('__allmylifeUndo.steps()')).past === steps + 1, 'the import was not one undo step');
    expect(/^Added 3 photos to 2 memories/.test(await toastText(b)), `the message says: ${await toastText(b)}`);
    // One Ctrl+Z undoes it all.
    await b.ev(`(document.activeElement && document.activeElement.blur(), 1)`);
    await b.key('Escape');
    await b.key('z', { ctrl: true });
    d = await waitSavedFile(dir, (x) => !(evIn(x, 'pi_wed').photos || []).length && (evIn(x, 'e43').photos || []).length === porto && x.events.length === before && !(evIn(x, 'pi_wed').cover) && x.layers.find((l) => l.id === 'l_love').hidden === true, 'one Ctrl+Z taking the photos out again');
    expect(d.layers.find((l) => l.id === 'l_love').hidden === true, 'one Ctrl+Z did not hide the wedding layer again');
    // Redo, then add 2 more photos to the wedding: it keeps the cover it has.
    await b.ev('(__allmylifeUndo.redo(), 1)');
    d = await waitSavedFile(dir, (x) => (evIn(x, 'pi_wed').photos || []).length === 2, 'the wedding photos back after redo');
    const cover = evIn(d, 'pi_wed').cover;
    await open();
    await b.click(`${ROW(1)} [data-inc]`);
    await b.click(`${ROW(2)} [data-inc]`);
    expect((await go()) === 'Add 2 photos to Our wedding', `with one "Add to" row the button says "${await go()}"`);
    await b.click('.ph-import [data-go]');
    d = await waitSavedFile(dir, (x) => (evIn(x, 'pi_wed').photos || []).length === 4, 'two more photos in the wedding');
    expect(evIn(d, 'pi_wed').cover === cover, 'adding photos changed the cover the wedding already had');
    // Again, now choosing "New memory" for the wedding day.
    // (The wedding's card opened by itself after the last ones: a drop on the timeline still opens the dialog.)
    await b.waitFor(`!!document.querySelector('.card-actions') && document.querySelector('.card-actions').offsetParent !== null`, 6000);
    await open();
    await b.click(`${ROW(0)} [data-choice="new"]`);
    await b.click(`${ROW(1)} [data-inc]`);
    await b.click(`${ROW(2)} [data-inc]`);
    expect((await go()) === 'Add 1 memory', `with "New memory" the button says "${await go()}"`);
    await b.click('.ph-import [data-go]');
    d = await waitSavedFile(dir, (x) => x.events.length === before + 1, 'a new memory from the wedding photos');
    const made = d.events.find((e) => e.start === '2021-08-14' && e.id !== 'pi_wed');
    expect(made && made.photos.length === 2, 'choosing "New memory" did not make a memory with the 2 photos');
    expect((evIn(d, 'pi_wed').photos || []).length === 4, '"New memory" still added the photos to the wedding');
    // The wedding is deleted (as from another window) while the photos upload: they make a new memory.
    await open();
    await b.click(`${ROW(1)} [data-inc]`);
    await b.click(`${ROW(2)} [data-inc]`);
    await b.ev(`(() => {
      const orig = window.createImageBitmap;
      window.createImageBitmap = (...a) => {
        window.createImageBitmap = orig;
        __allmylifeUndo.change((x) => x.events.splice(x.events.findIndex((e) => e.id === 'pi_wed'), 1), 'Delete the wedding');
        return orig(...a);
      };
      return 1;
    })()`);
    await b.click('.ph-import [data-go]');
    d = await waitSavedFile(dir, (x) => !x.events.some((e) => e.id === 'pi_wed') && x.events.filter((e) => e.start === '2021-08-14').length === 2, 'a new memory after the wedding was deleted during the upload');
    expect(d.events.filter((e) => e.start === '2021-08-14').every((e) => e.photos.length === 2), 'the fallback memory does not hold the 2 photos');
    expect(/^Added 1 memory with 2 photos/.test(await toastText(b)), `after the fallback the message says: ${await toastText(b)}`);
    // Photos the day before and the day after a short memory, none on its own days: not offered.
    expect((await b.ev(PHOTO_DROP(['2019-02-02', '2019-02-05']))) === 2, 'the test photos were not made');
    await b.waitFor(`document.querySelectorAll('.ph-import .ph-group').length === 1`, 8000);
    const around = await b.ev(`(document.querySelector('.ph-import [data-choice="add"]') || {}).textContent || ''`);
    expect(!/Gap weekend/.test(around), `photos only around a memory's days were offered it: ${around}`);
    await b.click('.ph-import [data-close]');
  }, { tweak });
}

// The server goes away: a change shows "Not saved", then a bar across the window, leaving the page warns,
// and everything saves once the server is back.
async function unsavedFlow() {
  await withDemo('unsaved', async (b, dir) => {
    const bar = await wideBar(b);
    await b.stopServer();
    await b.drag({ x: bar.x, y: bar.y }, { x: bar.x + 160, y: bar.y });
    await b.waitFor(`document.querySelector('#savePill').classList.contains('error')`, 5000).catch(() => { throw new Error('the save pill did not show a problem with the server gone'); });
    expect(/Not saved/.test(await b.ev(`document.querySelector('#savePill').textContent`)), 'the save pill does not say "Not saved"');
    expect(evIn(savedFile(dir), bar.id).start === bar.start, 'the file changed although the server was gone');
    const warns = await b.ev(`(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })()`);
    expect(warns, 'closing or reloading the page would not warn about the unsaved change');
    await b.waitFor(`!document.querySelector('#saveBanner').hidden`, 9000).catch(() => { throw new Error('no warning bar across the window after 5 seconds'); });
    const banner = await b.ev(`document.querySelector('#saveBanner').textContent`);
    expect(/aren’t saved yet/.test(banner) && /keeps trying/.test(banner), `the warning bar says: ${banner}`);
    await b.startServer();
    await waitSavedFile(dir, (x) => evIn(x, bar.id).start !== bar.start, 'the change once the server was back', 12000);
    await b.waitFor(`document.querySelector('#savePill').classList.contains('saved') && document.querySelector('#saveBanner').hidden`, 5000)
      .catch(() => { throw new Error('the save pill or the warning bar did not clear after saving'); });
    expect(!(await b.ev(`(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })()`)), 'the page still warns after everything was saved');
  }, { allowErrors: true }); // a fetch to a stopped server is expected to fail
}

// Browser version: Start over with its backup ticked hands the file over, erases, says where it
// went with Undo in one toast, and Settings then shows when the last backup was made.
async function startOverFlow() {
  await withDemo('startover', async (b, dir) => {
    await catchDownloads(b);
    expect(!(await b.ev(`localStorage.getItem('allmylife.lastBackup')`)), 'a last backup time was there before any backup');
    // A memory moved just before, on a slow disk: its save takes 1.5 s, and the backup must wait for it.
    const bar = await wideBar(b);
    await b.ev(`(() => { const f = window.fetch; window.fetch = (u, o) => (o && o.method === 'PUT' && String(u).startsWith('api/data') ? new Promise((r) => setTimeout(r, 1500)).then(() => f(u, o)) : f(u, o)); return 1; })()`);
    await b.drag({ x: bar.x, y: bar.y }, { x: bar.x + 160, y: bar.y });
    const moved = await b.ev(`__allmylifeUndo.data().events.find((e) => e.id === '${bar.id}').start`);
    expect(moved !== bar.start && evIn(savedFile(dir), bar.id).start === bar.start, 'the memory was not moved, or was saved before Start over began');
    await b.ev(`(document.querySelector('#menu [data-act="settings"]').click(), 1)`);
    await b.waitFor(`document.querySelector('#modal [data-erase]')`, 3000).catch(() => { throw new Error('Settings has no Start over'); });
    await b.ev(`(document.querySelector('#modal [data-erase]').click(), 1)`);
    await b.waitFor(`document.querySelector('#modal [data-yes]') && document.querySelector('#modal [data-backup]').checked`, 3000).catch(() => { throw new Error('Start over did not offer a ticked backup'); });
    await b.ev(`(document.querySelector('#modal [data-yes]').click(), 1)`);
    await b.waitFor(`document.querySelector('#modal').hidden && !document.querySelector('#toast').hidden`, 8000).catch(() => { throw new Error('Start over did not finish'); });
    const toastText = await b.ev(`document.querySelector('#toast').innerText`);
    expect(/^Backup sent to your browser’s downloads · Your timeline is empty again\s*Undo$/.test(toastText), `the toast after Start over says: ${toastText}`);
    const downloads = await b.ev(`window.__downloads`);
    await b.waitFor('window.__files[0]', 5000);
    expect(downloads.length === 1 && /^AllMyLife backup \d{4}-\d\d-\d\d \d\d\.\d\d\.zip$/.test(downloads[0]), `downloads: ${JSON.stringify(downloads)}`);
    const inBackup = JSON.parse(zipText(Buffer.from(await b.ev('window.__files[0]'), 'base64'), 'allmylife.json')).events;
    expect(inBackup.length > 5 && (evIn({ events: inBackup }, bar.id) || {}).start === moved, `Start over's backup holds ${inBackup.length} memories, and the one just moved starts ${(evIn({ events: inBackup }, bar.id) || {}).start}, not ${moved}`);
    await waitSavedFile(dir, (x) => !x.events.some((e) => e.id === 'e1'), 'the erased timeline');
    const at = Number(await b.ev(`localStorage.getItem('allmylife.lastBackup')`));
    expect(at > Date.now() - 60000, 'Start over did not record when the backup was made');
    await b.waitFor(`!/Saving/.test(document.querySelector('#savePill').title)`, 4000).catch(() => {}); // the page hears of the save just after the file is there
    const pill = await b.ev(`document.querySelector('#savePill').title`);
    expect(/Last backup: today at/.test(pill), `the Saved chip's tooltip after Start over's backup: "${pill}"`);
    await b.ev(`(document.querySelector('#menu [data-act="settings"]').click(), 1)`);
    await b.waitFor(`document.querySelector('#modal [data-backup-row]')`, 3000);
    const row = await b.ev(`document.querySelector('#modal [data-backup-row]').innerText`);
    expect(/Timeline\s*today at/.test(row) && !/missing/.test(row), `Settings after Start over says: ${row}`);
  });
  // Two photos and a video on the timeline whose files are gone: the backup can't hold them, so Start over
  // stops and says so before erasing anything, and goes on only when asked again.
  const tweak = (d) => {
    const pic = (id) => ({ id, file: `${id}.jpg`, thumb: `${id}.thumb.jpg`, w: 4, h: 3 });
    d.events[0].photos = [pic('gone01'), pic('gone02')];
    d.events[0].videos = [{ id: 'v1', file: 'gone03.mp4' }];
    d.events[1].photos = [pic('here01')]; // this one is there
  };
  await withDemo('startover', async (b, dir) => {
    await catchDownloads(b);
    fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
    for (const n of ['here01.jpg', 'here01.thumb.jpg']) fs.writeFileSync(path.join(dir, 'photos', n), 'a photo');
    const count = await memoryCount(b);
    const open = async (sel) => {
      await b.ev(`(document.querySelector('#menu [data-act="settings"]').click(), 1)`);
      await b.waitFor(`document.querySelector('#modal ${sel}')`, 3000);
    };
    await open('[data-erase]');
    await b.ev(`(document.querySelector('#modal [data-erase]').click(), 1)`);
    await b.waitFor(`document.querySelector('#modal [data-yes]')`, 3000);
    await b.ev(`(document.querySelector('#modal [data-yes]').click(), 1)`);
    await b.waitFor(`!document.querySelector('#modal [data-erase-msg]').hidden`, 8000).catch(() => { throw new Error('Start over said nothing about the missing photos'); });
    const said = await b.ev(`({ msg: document.querySelector('#modal [data-erase-msg]').textContent, yes: document.querySelector('#modal [data-yes]').textContent, files: window.__downloads.length })`);
    expect(/^2 photos and 1 video are missing from your memories folder/.test(said.msg) && /Nothing was erased\.$/.test(said.msg) && said.yes === 'Back up the rest and erase' && !said.files, `Start over with missing photos: ${JSON.stringify(said)}`);
    expect((await memoryCount(b)) === count, 'Start over erased the timeline although photos were missing from its backup');
    await picture(b, 'start-over-missing');
    // Unticked and ticked again: it asks afresh.
    await b.ev(`(document.querySelector('#modal [data-backup]').click(), document.querySelector('#modal [data-backup]').click(), 1)`);
    expect((await b.ev(`document.querySelector('#modal [data-yes]').textContent`)) === 'Back up and erase', 'ticking the backup again did not start afresh');
    await b.ev(`(document.querySelector('#modal [data-yes]').click(), 1)`);
    await b.waitFor(`/the rest/.test(document.querySelector('#modal [data-yes]').textContent) && !document.querySelector('#modal [data-yes]').disabled`, 8000);
    await b.ev(`(document.querySelector('#modal [data-no]').click(), 1)`);
    // Back up now goes ahead and says it, in the message and in Settings.
    await open('[data-backup-row]');
    await b.ev(`(document.querySelector('#modal [data-backup-row] [data-backup]').click(), 1)`);
    await b.waitFor(`document.querySelector('#modal [data-backup-missing]')`, 8000).catch(() => { throw new Error('Settings does not say that photos are missing'); });
    await b.waitFor(`/^Backing up/.test(document.querySelector('#toast').innerText)`, 5000).catch(() => {}); // (once it is known what the file lacks)
    const now = await b.ev(`({ row: document.querySelector('#modal [data-backup-missing]').textContent, toast: document.querySelector('#toast').innerText })`);
    expect(/^2 photos and 1 video are missing/.test(now.row) && /Not in it: 2 photos and 1 video missing from your memories folder/.test(now.toast), `Back up now with missing photos: ${JSON.stringify(now)}`);
    await b.ev(`(document.querySelector('#modal [data-set-tab="safe"]').click(), 1)`);
    await picture(b, 'settings-missing');
    await b.key('Escape');
    // Asked twice, Start over goes ahead without them.
    await open('[data-erase]');
    await b.ev(`(document.querySelector('#modal [data-erase]').click(), 1)`);
    await b.waitFor(`document.querySelector('#modal [data-yes]')`, 3000);
    await b.ev(`(document.querySelector('#modal [data-yes]').click(), 1)`);
    const told = (n) => b.waitFor(`document.querySelector('#modal [data-erase-msg]').textContent.startsWith('${n} photos and 1 video are missing') && !document.querySelector('#modal [data-erase-msg]').hidden && /the rest/.test(document.querySelector('#modal [data-yes]').textContent) && !document.querySelector('#modal [data-yes]').disabled`, 8000).catch(async () => { throw new Error(`Start over did not say that ${n} photos are missing: ${await b.ev(`document.querySelector('#modal').innerText`)}`); });
    await told(2);
    const here = (on) => (on ? fs.renameSync(path.join(dir, 'here01.away'), path.join(dir, 'photos', 'here01.jpg')) : fs.renameSync(path.join(dir, 'photos', 'here01.jpg'), path.join(dir, 'here01.away')));
    // One more gone since it was said: the yes was for two, so it asks again.
    here(false);
    await b.ev(`(document.querySelector('#modal [data-yes]').click(), 1)`);
    await told(3);
    expect((await memoryCount(b)) === count && (await b.ev('window.__downloads.length')) === 1, 'Start over went ahead with more photos missing than it had said');
    // …and when it goes between the look and the backup itself: the server refuses, and it asks again.
    here(true);
    await b.ev(`(document.querySelector('#modal [data-backup]').click(), document.querySelector('#modal [data-backup]').click(), 1)`);
    await b.ev(`(document.querySelector('#modal [data-yes]').click(), 1)`);
    await told(2);
    await b.ev(`(() => { const f = window.fetch; window.__f = f; window.__held = null; window.fetch = (u, o) => (/lacks=/.test(u) ? new Promise((r) => { window.__held = r; }).then(() => { window.fetch = f; return f(u, o); }) : f(u, o)); return 1; })()`);
    await b.ev(`(document.querySelector('#modal [data-yes]').click(), 1)`);
    await b.waitFor('window.__held', 8000);
    here(false);
    await b.ev('(window.__held(), 1)');
    await told(3);
    expect((await memoryCount(b)) === count && (await b.ev('window.__downloads.length')) === 1, 'Start over went ahead although a photo went missing at the last moment');
    here(true);
    await b.ev(`(document.querySelector('#modal [data-yes]').click(), 1)`);
    await waitSavedFile(dir, (x) => !x.events.some((e) => e.id === 'e1'), 'the timeline erased after asking twice');
    // …with a backup of all there was: Back up now's download, then this one. The library stayed, so Settings still
    // says what is missing.
    expect((await b.ev('window.__downloads.length')) === 2, 'Start over erased without handing over its backup');
    await b.waitFor('window.__files[1]', 5000);
    const rest = Buffer.from(await b.ev('window.__files[1]'), 'base64');
    expect(JSON.parse(zipText(rest, 'allmylife.json')).events.length === count && zipText(rest, 'photos/here01.jpg') === 'a photo', 'the backup made without the missing photos does not hold the rest');
    await open('[data-backup-row]');
    expect(await b.ev(`!!document.querySelector('#modal [data-backup-missing]')`), 'Settings no longer says that photos of the library, which stayed, are missing');
    expect(/not in this file: photos: 2, videos: 1/.test(zipText(rest, 'README.txt')), `the backup's README does not say what is missing: ${zipText(rest, 'README.txt')}`);
  }, { tweak, allowErrors: true }); // the page asks for the missing pictures
}
// With --shots: a picture of the window as it stands, in light and in dark.
async function picture(b, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  const was = await b.ev('document.documentElement.dataset.theme');
  for (const theme of ['light', 'dark']) {
    await b.ev(`document.documentElement.dataset.theme = '${theme}'`);
    await new Promise((r) => setTimeout(r, 500)); // a dialog still fading in
    await b.shot(path.join(SHOTS, `${name}-${theme}.png`));
  }
  await b.ev(was ? `document.documentElement.dataset.theme = '${was}'` : 'delete document.documentElement.dataset.theme');
}
// Notes each download and keeps its bytes instead of letting it land in a Downloads folder.
// (The page may not fetch a blob: address, so the blob is noted when it gets one.)
const catchDownloads = (b) => b.ev(`(() => {
  const blobs = new Map();
  const make = URL.createObjectURL;
  URL.createObjectURL = (x) => { const u = make.call(URL, x); blobs.set(u, x); return u; };
  window.__downloads = [];
  window.__files = [];
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[download]');
    if (!a) return;
    e.preventDefault();
    const n = window.__downloads.push(a.download) - 1;
    if (!blobs.has(a.href)) return;
    const f = new FileReader();
    f.onload = () => { window.__files[n] = f.result.split(',')[1]; };
    f.readAsDataURL(blobs.get(a.href));
  }, true);
  return 1;
})()`);

// The app without a mouse: shortcuts, Tab to a memory, Enter, the menu key, Esc.
async function keyboardFlow() {
  await withDemo('keyboard', async (b, dir) => {
    const width = (id) => b.ev(`document.querySelector('#lanes [data-ev="${id}"] .shape').getBoundingClientRect().width`);
    const bar = await wideBar(b);
    // N opens a new memory with the cursor in its title; Ctrl+Enter saves it.
    await b.key('n');
    await b.waitFor(`document.querySelector('#popover form.ev-form')`, 3000).catch(() => { throw new Error('N did not open a new memory'); });
    await b.waitFor(`document.activeElement && document.activeElement.name === 'title'`, 2000).catch(() => { throw new Error('N did not put the cursor in the title'); });
    await b.type('Typed without a mouse');
    await b.key('Enter', { ctrl: true });
    await b.waitFor(`!document.querySelector('#popover form.ev-form')`, 3000).catch(() => { throw new Error('Ctrl+Enter did not save and close the form'); });
    await waitSavedFile(dir, (x) => x.events.some((e) => e.title === 'Typed without a mouse'), 'the memory made with the keyboard');
    // + zooms in, F fits the whole life again.
    const w0 = await width(bar.id);
    await b.key('+');
    await new Promise((r) => setTimeout(r, 700));
    const w1 = await b.ev(`(() => { const s = document.querySelector('#lanes [data-ev="${bar.id}"] .shape'); return s ? s.getBoundingClientRect().width : Infinity; })()`);
    expect(w1 > w0 * 1.3, `+ did not zoom in (bar ${Math.round(w0)}px → ${Math.round(w1)}px)`);
    await b.key('f');
    await new Promise((r) => setTimeout(r, 700));
    expect(Math.abs((await width(bar.id)) - w0) < 3, 'F did not show the whole life again');
    // / jumps to search; Esc leaves it.
    await b.key('/');
    expect(await b.ev(`document.activeElement === document.querySelector('#search')`), '/ did not put the cursor in search');
    await b.key('Escape');
    expect(await b.ev(`document.activeElement !== document.querySelector('#search')`), 'Esc did not leave the search box');
    // ? opens the help; Esc closes it.
    await b.key('?');
    await b.waitFor(`!document.querySelector('#modal').hidden`, 3000).catch(() => { throw new Error('? did not open the help'); });
    await b.key('Escape');
    await b.waitFor(`document.querySelector('#modal').hidden`, 3000).catch(() => { throw new Error('Esc did not close the help'); });
    // Tab reaches the memories on the timeline.
    await b.ev(`document.activeElement && document.activeElement.blur(); 1`);
    let onMemory = false;
    for (let i = 0; i < 120 && !onMemory; i++) {
      await b.key('Tab');
      onMemory = await b.ev(`!!(document.activeElement && document.activeElement.closest && document.activeElement.closest('#lanes [data-ev]'))`);
    }
    expect(onMemory, 'Tab never reached a memory on the timeline');
    const id = await b.ev(`document.activeElement.closest('[data-ev]').dataset.ev`);
    const label = await b.ev(`document.activeElement.closest('[data-ev]').getAttribute('aria-label') || ''`);
    expect(label.length > 3, 'a memory reached with Tab has no name for screen readers');
    await b.key('Tab');
    const id2 = await b.ev(`(document.activeElement.closest && document.activeElement.closest('#lanes [data-ev]') || {}).dataset?.ev || ''`);
    expect(id2 && id2 !== id, 'Tab did not go on to the next memory');
    await b.key('Enter');
    await b.waitFor(`document.querySelector('#popover .ev-card')`, 3000).catch(() => { throw new Error('Enter on a memory did not open its card'); });
    await b.key('Escape');
    await b.waitFor(`document.querySelector('#popover').hidden`, 3000).catch(() => { throw new Error('Esc did not close the memory card'); });
    // The menu key gives the memory's right-click menu, and the arrows move through it.
    await b.ev(`document.querySelector('#lanes [data-ev="${id2}"]').focus(); 1`);
    await b.key('ContextMenu');
    await b.waitFor(`!document.querySelector('#ctxMenu').hidden`, 3000).catch(() => { throw new Error('the menu key did not open the memory menu'); });
    await b.key('ArrowDown');
    expect(await b.ev(`document.querySelector('#ctxMenu').contains(document.activeElement)`), 'the arrow keys do not move into the memory menu');
    await b.key('Escape');
    await b.waitFor(`document.querySelector('#ctxMenu').hidden`, 3000).catch(() => { throw new Error('Esc did not close the memory menu'); });
    await playEscape(b);
  });
}

// Esc leaves Play, also after using the "Your whole life" list (and with that list focused).
async function playEscape(b) {
  // Closing Play goes back to the view from before it, with no card open.
  await new Promise((r) => setTimeout(r, 600));
  const v0 = await b.ev(`JSON.parse(localStorage.getItem('allmylife.view.v1'))`);
  await b.click('#exploreBtn');
  await b.click('#ctxMenu [data-ctx="play"]');
  await b.waitFor(`!document.querySelector('#player').hidden && document.querySelector('#player .pl-scope')`, 3000).catch(() => { throw new Error('Play did not start'); });
  const changed = await b.ev(`(() => {
    const s = document.querySelector('#player .pl-scope');
    if (s.options.length < 2) return false;
    s.focus();
    s.value = '1';
    s.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  expect(changed, 'the "What to play" list has only one choice');
  expect(await b.ev(`document.activeElement === document.querySelector('#player .pl-scope')`), 'focus left the "What to play" list after choosing');
  await b.key('Escape');
  await b.waitFor(`document.querySelector('#player').hidden`, 3000).catch(() => { throw new Error('Esc did not leave Play after choosing what to play'); });
  await new Promise((r) => setTimeout(r, 1000));
  const v1 = await b.ev(`JSON.parse(localStorage.getItem('allmylife.view.v1'))`);
  const near = (a, c) => Math.abs(a - c) < 86400000 * 2;
  expect(v0 && v1 && near(v0.start, v1.start) && near(v0.end, v1.end), `after Play the view moved from ${JSON.stringify(v0)} to ${JSON.stringify(v1)}`);
  expect(await b.ev(`document.querySelector('#popover').hidden`), 'after Play a card was left open');
  // With the list itself focused.
  await b.click('#exploreBtn');
  await b.click('#ctxMenu [data-ctx="play"]');
  await b.waitFor(`!document.querySelector('#player').hidden && document.querySelector('#player .pl-scope')`, 3000);
  await b.ev(`document.querySelector('#player .pl-scope').focus(); 1`);
  await b.key('Escape');
  await b.waitFor(`document.querySelector('#player').hidden`, 3000).catch(() => { throw new Error('Esc did not leave Play with the "What to play" list focused'); });
  // The ⋯ menu offers Back up…, and Whole life keeps its word in a smaller window.
  expect(await b.ev(`(document.querySelector('#menu [data-act="export"]') || {}).textContent === 'Back up…'`), 'the ⋯ menu has no "Back up…"');
  await b.setSize(1100, 760);
  await new Promise((r) => setTimeout(r, 300));
  const words = await b.ev(`[...document.querySelectorAll('.actions .btn .lbl')].filter((l) => l.offsetParent !== null).map((l) => l.textContent.trim())`);
  expect(words.includes('Whole life') && !words.includes('Snapshot') && !words.includes('Play'), `at 1100 px the buttons show: ${words.join(', ')}`);
}

// The mouse wheel stops a little after today (or the last memory), not in 2200; an end year in Settings still wins.
async function viewCheck() {
  await withDemo('view', async (b) => {
    const wheelToEnd = async () => {
      await b.ev(`(() => {
        const tl = document.querySelector('#timeline');
        const r = document.querySelector('#lanesWrap').getBoundingClientRect();
        for (let i = 0; i < 400; i++) tl.dispatchEvent(new WheelEvent('wheel', { deltaY: 2000, clientX: r.left + r.width * 0.6, clientY: r.top + 40, bubbles: true, cancelable: true }));
        return 1;
      })()`);
      await new Promise((r) => setTimeout(r, 700)); // the view is saved 400 ms after it stops
      return b.ev(`JSON.parse(localStorage.getItem('allmylife.view.v1'))`);
    };
    const last = await b.ev(`(() => {
      let t = Date.now();
      for (const e of __allmylifeUndo.data().events) for (const d of [e.start, e.end]) if (d) t = Math.max(t, Date.parse(String(d).length === 4 ? d + '-12-31' : d));
      return t;
    })()`);
    const v = await wheelToEnd();
    const span = v.end - v.start;
    const yr = (t) => new Date(t).getUTCFullYear();
    expect(v.end >= last && v.end <= last + span * 0.06 + 400 * 86400000, `the wheel stopped at ${yr(v.end)} (today or the last memory: ${yr(last)})`);
    // An end year in Settings: the wheel goes as far as it, and no further.
    await b.ev(`__allmylifeUndo.change((d) => { d.settings.endYear = 2060; }, 'End year'); 1`);
    await new Promise((r) => setTimeout(r, 300));
    const v2 = await wheelToEnd();
    expect(Math.abs(v2.end - Date.UTC(2061, 0, 1)) < 86400000, `with the end year 2060 the wheel stopped at ${new Date(v2.end).toISOString().slice(0, 10)}`);
    // A start year after today with no end year: the view must not turn inside out.
    await b.ev(`__allmylifeUndo.change((d) => { d.settings.endYear = null; d.settings.startYear = 2040; }, 'Start year'); 1`);
    await new Promise((r) => setTimeout(r, 300));
    const v3 = await wheelToEnd();
    expect(v3.end > v3.start && v3.start >= Date.UTC(2040, 0, 1) - 86400000, `with the start year 2040 the view went from ${new Date(v3.start).toISOString().slice(0, 10)} to ${new Date(v3.end).toISOString().slice(0, 10)}`);
  });
}

// Settings: the groups on the left, one shown at a time. It opens on You, ↓ shows the next group,
// the years preview redraws as you type, "All changes saved" shows and then fades, and it opens
// again on the group last used. The birthday link on the timeline opens You.
async function settingsFlow() {
  await withDemo('settings', async (b) => {
    const shown = () => b.ev(`(document.querySelector('#modal [role="tabpanel"]:not([hidden]) h3') || {}).textContent`);
    const open = async () => {
      await b.click('#menuBtn');
      await b.click('#menu [data-act="settings"]');
      await b.waitFor(`document.querySelector('#modal [data-set-tab]')`, 3000).catch(() => { throw new Error('Settings did not open'); });
    };
    await open();
    const first = await b.ev(`({ shown: document.querySelector('#modal [role="tabpanel"]:not([hidden]) h3').textContent, tabs: [...document.querySelectorAll('#modal [data-set-tab]')].map((t) => t.dataset.setTab).join(), quiet: document.querySelector('[data-set-status]').classList.contains('gone'), flags: document.querySelectorAll('#modal .set-flag:not([hidden])').length })`);
    expect(first.shown === 'You' && first.quiet && !first.flags, `Settings first opens: ${JSON.stringify(first)}`);
    await b.click('[data-set-tab="you"]');
    await b.key('ArrowDown');
    expect((await shown()) === 'Your timeline' && (await b.ev(`document.activeElement.dataset.setTab`)) === 'timeline', `↓ in the list shows: ${await shown()}`);
    await b.waitFor(`document.querySelector('[data-preview] svg')`, 2000).catch(() => { throw new Error('the years preview did not draw'); });
    const pv = await b.ev(`(() => { const s = document.querySelector('[data-preview] svg'); return { label: s.getAttribute('aria-label'), marks: s.querySelectorAll('rect[fill], circle').length, ages: [...s.querySelectorAll('text.age')].map((t) => t.textContent).join('|'), cut: s.querySelectorAll('.pv-cut').length }; })()`);
    expect(/^Your timeline shows \d{4} to today$/.test(pv.label) && pv.marks > 5 && /Age \d+/.test(pv.ages) && !pv.cut, `the years preview: ${JSON.stringify(pv)}`);
    await b.click('[name="startYear"]');
    await b.type('2008');
    await b.waitFor(`document.querySelector('[data-preview] svg').getAttribute('aria-label') === 'Your timeline shows 2008 to today' && document.querySelectorAll('[data-preview] .pv-cut').length === 1`, 2000).catch(() => { throw new Error('typing a start year did not redraw the preview'); });
    await b.waitFor(`__allmylifeUndo.data().settings.startYear === 2008`, 3000).catch(() => { throw new Error('the start year was not saved'); });
    await b.waitFor(`!document.querySelector('[data-set-status]').classList.contains('gone') && /All changes saved/.test(document.querySelector('[data-set-status]').textContent)`, 2000).catch(() => { throw new Error('"All changes saved" did not show after a change'); });
    await b.waitFor(`document.querySelector('[data-set-status]').classList.contains('gone')`, 5000).catch(() => { throw new Error('"All changes saved" did not fade'); });
    await b.click('#modal .set-foot [type="submit"]');
    await b.waitFor(`document.querySelector('#modal').hidden`, 2000);
    await open();
    expect((await shown()) === 'Your timeline', `Settings opened again on: ${await shown()}`);
    // A year that can't be saved, then another page: Done brings its page back, with the keyboard on it.
    await b.click('[name="endYear"]');
    await b.type('1500');
    await b.waitFor(`!document.querySelector('[data-err="years"]').hidden`, 3000).catch(() => { throw new Error('a year of 1500 gave no message'); });
    await b.click('[data-set-tab="you"]');
    await b.click('#modal .set-foot [type="submit"]');
    const held = await b.ev(`({ open: !document.querySelector('#modal').hidden, focus: document.activeElement && document.activeElement.name })`);
    expect(held.open && (await shown()) === 'Your timeline' && held.focus === 'endYear', `Done with a year that can't be saved: ${JSON.stringify(held)}, showing ${await shown()}`);
    await b.ev(`(() => { const i = document.querySelector('[name="endYear"]'); i.value = ''; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await b.click('#modal .set-foot [type="submit"]');
    await b.waitFor(`document.querySelector('#modal').hidden`, 2000);
    await b.ev(`(__allmylifeUndo.change((d) => { d.settings.birth = ''; }, 'Birthday'), 1)`);
    await b.waitFor(`document.querySelector('#axisWrap [data-act="settings"]')`, 2000).catch(() => { throw new Error('no birthday link without a birthday'); });
    await b.click('#axisWrap [data-act="settings"]');
    await b.waitFor(`!document.querySelector('#modal').hidden`, 2000).catch(() => { throw new Error('the birthday link did not open Settings'); });
    expect((await shown()) === 'You', `the birthday link opened: ${await shown()}`);
  });
}

// Tab and Shift+Tab stay inside an open dialog; Esc closes it.
async function focusFlow() {
  await withDemo('focus', async (b) => {
    const dialogs = [
      ['About', async () => { await b.click('#menuBtn'); await b.click('#menu [data-sub="help"]'); await b.click('#menu [data-act="about"]'); }],
      ['Settings', async () => { await b.click('#menuBtn'); await b.click('#menu [data-act="settings"]'); }],
      ['Help', async () => { await b.key('?'); }],
    ];
    for (const [name, open] of dialogs) {
      await open();
      await b.waitFor(`!document.querySelector('#modal').hidden && document.querySelector('#modalCard').contains(document.activeElement)`, 3000)
        .catch(() => { throw new Error(`${name}: the dialog did not open with the focus inside it`); });
      const stops = await b.ev(`[...document.querySelectorAll('#modalCard button, #modalCard [href], #modalCard input, #modalCard select, #modalCard textarea')].filter((e) => e.offsetParent !== null && !e.disabled).length`);
      expect(stops >= 1, `${name}: the dialog has no controls`);
      const seen = new Set();
      for (const shift of [false, true]) {
        for (let i = 0; i < stops + 3; i++) {
          await b.key('Tab', { shift });
          const where = await b.ev(`(() => { const a = document.activeElement; return { inside: document.querySelector('#modalCard').contains(a), what: a ? (a.textContent || a.getAttribute('aria-label') || a.name || a.tagName).trim().slice(0, 30) : 'nothing' }; })()`);
          expect(where.inside, `${name}: ${shift ? 'Shift+' : ''}Tab left the dialog (focus went to "${where.what}")`);
          seen.add(where.what);
        }
      }
      if (stops >= 2) expect(seen.size >= 2, `${name}: Tab did not move between controls`);
      await b.key('Escape');
      await b.waitFor(`document.querySelector('#modal').hidden`, 3000).catch(() => { throw new Error(`${name}: Esc did not close the dialog`); });
    }
  });
}

// Searching fades the rest of the timeline: a bar says so and gives a way out; Esc, the × in the box and the × in the bar all clear it.
async function searchFlow() {
  await withDemo('search', async (b) => {
    const faded = () => b.ev(`document.querySelectorAll('#lanes [data-ev][opacity]').length`);
    const barText = () => b.ev(`(() => { const f = document.querySelector('#filterBar'); return f.hidden ? '' : f.innerText; })()`);
    const boxX = `(() => { const x = document.querySelector('#searchClear'); return !!x && x.offsetParent !== null; })()`;
    expect(!(await b.ev(boxX)), 'the × in the search box shows while the box is empty');
    // Search a word, open the memory it finds, close its card: the bar still says what is going on.
    await b.click('#search');
    await b.type('japan');
    await b.waitFor(`!document.querySelector('#searchResults').hidden && document.querySelector('#searchResults button[data-id]')`, 3000).catch(() => { throw new Error('searching "japan" showed no results'); });
    expect(await b.ev(boxX), 'the × in the search box does not show while there is text');
    await b.click('#searchResults button[data-id]');
    await b.waitFor(`document.querySelector('#popover .ev-card')`, 4000).catch(() => { throw new Error('opening a search result did not open its card'); });
    await b.key('Escape');
    await b.waitFor(`document.querySelector('#popover').hidden`, 3000).catch(() => { throw new Error('Esc did not close the card'); });
    const t = await barText();
    expect(/Search: japan/.test(t) && /\d+ memor(y matches|ies match) · the rest are faded/.test(t) && /Show them all/.test(t), `with a search on, the bar says: "${t}"`);
    expect(/Play these \d+/.test(t), `the search bar has no way to play what was found: "${t}"`);
    expect((await faded()) > 3, 'the search did not fade the other memories');
    // "Show them all" fits the timeline to the memories the search found.
    await b.click('#filterBar [data-fb="fit"]');
    await new Promise((r) => setTimeout(r, 700));
    const seen = await b.ev(`(() => { const w = document.querySelector('#lanesWrap').getBoundingClientRect(); const d = __allmylifeUndo.data(); return d.events.filter((e) => e.start && JSON.stringify(e).toLowerCase().includes('japan')).every((e) => { const el = document.querySelector('#lanes [data-ev="' + CSS.escape(e.id) + '"] .shape'); if (!el) return false; const r = el.getBoundingClientRect(); return r.right > w.left && r.left < w.right; }); })()`);
    expect(seen, '"Show them all" did not bring every match into view');
    // The × in the bar brings everything back.
    await b.click('#filterBar [data-fb="clear"]');
    await b.waitFor(`document.querySelector('#filterBar').hidden`, 3000).catch(() => { throw new Error('the × in the bar did not close it'); });
    expect((await faded()) === 0 && (await b.ev(`document.querySelector('#search').value`)) === '', 'the × in the bar did not clear the search');
    // Esc clears a search even when the box is not focused and its list is closed.
    await b.click('#search');
    await b.type('japan');
    await b.ev(`(document.activeElement.blur(), document.querySelector('#searchResults').hidden = true, 1)`);
    await b.waitFor(`!document.querySelector('#filterBar').hidden`, 2000).catch(() => { throw new Error('the bar did not show for a search'); });
    await b.key('Escape');
    await b.waitFor(`document.querySelector('#filterBar').hidden && document.querySelector('#search').value === ''`, 2000).catch(() => { throw new Error('Esc with the search box unfocused did not clear the search'); });
    expect((await faded()) === 0, 'memories stay faded after Esc cleared the search');
    // The × in the box clears it too, and leaves the cursor there.
    await b.click('#search');
    await b.type('japan');
    await b.click('#searchClear');
    expect((await b.ev(`document.querySelector('#search').value === '' && document.activeElement === document.querySelector('#search') && document.querySelector('#filterBar').hidden`)), 'the × in the search box did not clear the search');
    // A bare number keeps its word matches and also offers its age.
    await b.type('32');
    await b.waitFor(`!document.querySelector('#searchResults').hidden`, 2000);
    const go = await b.ev(`(() => { const g = document.querySelector('#searchResults [data-go="age"]'); return g ? g.innerText : ''; })()`);
    expect(/Go to age 32/.test(go), `typing "32" did not offer "Go to age 32" (list: ${await b.ev(`document.querySelector('#searchResults').innerText`)})`);
    await b.click('#searchResults [data-go="age"]');
    await b.waitFor(`document.querySelector('#searchResults').hidden`, 2000).catch(() => { throw new Error('"Go to age 32" did not go'); });
    // It does what typing "age 32" does: the search becomes that age, so those memories are not faded.
    const ageBar = await barText();
    expect((await b.ev(`document.querySelector('#search').value`)) === 'age 32', '"Go to age 32" did not turn the search into "age 32"');
    expect(/Search: age 32/.test(ageBar) && !/Nothing found/.test(ageBar), `after "Go to age 32" the bar says: "${ageBar}"`);
    expect((await b.ev(`document.querySelectorAll('#lanes [data-ev]:not([opacity])').length`)) > 0, 'after "Go to age 32" every memory is still faded');
    // A long search with no spaces is shortened, so the bar's way out stays on screen.
    await b.ev(`(() => { const s = document.querySelector('#search'); s.value = 'https://example.com/' + 'x'.repeat(300); s.dispatchEvent(new Event('input')); return 1; })()`);
    const fits = await b.ev(`(() => { const bar = document.querySelector('#filterBar').getBoundingClientRect(); const x = document.querySelector('#filterBar [data-fb="clear"]').getBoundingClientRect(); return x.width > 0 && x.right <= bar.right + 1 && x.right <= innerWidth; })()`);
    expect(fits, 'a long search pushed the bar\'s × off screen');
    // Words that hold an age point to the way that searches for it.
    await b.ev(`(document.querySelector('#search').value = '', document.querySelector('#search').focus(), 1)`);
    await b.type('zzqq 45');
    const none = await b.ev(`document.querySelector('#searchResults').innerText`);
    expect(/Nothing found/.test(none) && /For an age, type “age 45”/.test(none), `a search with an age in it says: "${none}"`);
    await b.key('Escape');
  });
}

// ---------- backup: AllMyLife.exe --backup-to <file> saves the same .zip as Settings → Back up now ----------
// The files in a .zip, from its table of contents: name, checksum and size of each.
// ---------- On this day ----------
// The panel docked on the right: what matches a day (and what never does), 29 February, the order and
// labels, its ways in (T, ⋯ menu, lens bar), the keyboard, click-through to the timeline and the day
// sheet (and back), the empty state, and that it never saves or adds an Undo step. "Today" is passed
// in, so nothing depends on the clock (except the midnight move, which fakes it). Then the speed with
// 36,000 made-up memories.
function otdSeed(d) {
  const ev = (id, layerId, title, start, end = '', extra = {}) => ({ id, layerId, title, start, end, photos: [], links: [], notes: '', ...extra });
  d.layers.push({ id: 'l_hid', name: 'Hidden things', color: '#888888', kind: 'moment', hidden: true });
  d.layers.push({ id: 'l_fb', name: 'Facebook posts', icon: '💬', color: '#6b7fd7', kind: 'moment' });
  d.events.push(
    ev('o_market', 'l_hobby', 'Winter market on Southbank', '2025-12-13', '', { notes: 'Mulled wine with Tobi.' }),
    ev('o_keys', 'l_home', 'Got the keys to the Peckham flat', '2019-12-13', '2021-05-01'),
    ev('o_choir', 'l_travel', 'Choir trip to Accra', '2010-12-10', '2010-12-16'),
    ev('o_year', 'l_hobby', 'Dated by its year only', '2014'),
    ev('o_month', 'l_hobby', 'Dated by its month only', '2014-12'),
    ev('o_fuzzyend', 'l_work', 'Temp job ended', '2016-11', '2016-12-13'),
    ev('o_fuzzy', 'l_work', 'Fuzzy start, ends next day', '2017-12', '2017-12-14'), // read as 1–14 Dec, it would cover the 13th
    ev('o_ongoing', 'l_hobby', 'Still learning Portuguese', '2015-06-01', '', { ongoing: true }),
    ev('o_ongoing2', 'l_hobby', 'Started running', '2018-12-13', '', { ongoing: true }), // began that day, still going on
    ev('o_thisyear', 'l_hobby', 'Added today', '2026-12-13'), // this year: never "an earlier year"
    ev('o_hidden', 'l_hid', 'On a hidden layer', '2014-12-13'),
    ev('o_future', 'l_hobby', 'A plan for next week', '2026-12-20'),
    ev('o_past20', 'l_hobby', 'Carols at the Albert Hall', '2019-12-20'),
    ev('o_leap', 'l_hobby', 'Leap day party', '2016-02-29'),
    ev('o_leaptrip', 'l_travel', 'Weekend in Bath', '2024-02-28', '2024-02-29'), // over 28 and 29 February: counts once
    ev('o_fb2', 'l_fb', 'A late day from facebook', '2012-12-13', '', { source: { kind: 'facebook', part: 'posts', day: '2012-12-13' }, posts: [{ id: 'op3', time: '2012-12-13T23:10:00', text: 'Late post' }] }), // the 9th that day, behind "Show 3 more"
    ev('o_fb', 'l_fb', 'A day from facebook', '2014-12-13', '', { songs: ['s_kettle'], source: { kind: 'facebook', part: 'posts', day: '2014-12-13' }, posts: [{ id: 'op1', time: '2014-12-13T09:12:00', text: 'I left the kettle out because I still have to make tea tomorrow' }, { id: 'op2', time: '2014-12-13T18:40:00', text: 'Second post' }] }),
  );
  // A song on the imported day (added by hand, so nothing is looked up): the day sheet shows it under "Added by you".
  d.songs = [...(d.songs || []), { id: 's_kettle', title: 'Kettle song', artist: 'The Teapots', album: '', year: '', length: 0, kind: 'Studio', ids: { apple: '', isrc: '', musicbrainz: '' }, byHand: true }];
  for (let i = 1; i <= 8; i++) d.events.push(ev(`o_busy${i}`, 'l_hobby', `Busy day, part ${i}`, '2012-12-13'));
  d.events.push(ev('o_onlynow', 'l_hobby', 'Only this year', '2026-03-03')); // 3 March: nothing in earlier years
  d.events.push(ev('o_anniv', 'l_work', 'Two years at the paper', '2020-06-05', '2022-06-05')); // began and ended on 5 June: one memory
  d.chapters.push({ id: 'ch_only', name: 'Summer in Porto', start: '2011-07-09', end: '2011-09-30', ongoing: false, color: '#5a8f6a', notes: '' }); // 9 July: a chapter alone
  // The real today's month-day last year, so Explore and the midnight move always have something.
  const now = new Date();
  const md = `${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  d.events.push(ev('o_realtoday', 'l_hobby', 'A year ago today', `${now.getFullYear() - 1}-${md === '02-29' ? '02-28' : md}`));
}
// Highlights (or lets go of) a color code from ⋯ → Color codes: `id`, or the first one.
async function lightColor(b, id = '') {
  await b.click('#menuBtn');
  await b.click('#menu [data-act="colors"]');
  await b.click(`#popover .lens-pop li[data-id${id ? `="${id}"` : ''}] [data-pick]`);
}
async function onThisDayCheck() {
  const T0 = '2026-12-13';
  await withDemo('onthisday', async (b, dir) => {
    const find = (md, today = T0) => b.ev(`__allmylifeOnThisDay.find(${JSON.stringify(md)}, ${JSON.stringify(today)})`);
    const st = () => b.ev('__allmylifeOnThisDay.state()');
    const ids = (r) => r.years.flatMap((g) => g.items.map((x) => x.id));
    // A click on something in the panel, scrolled into view first (the page scrolls on its own).
    const pclick = async (sel) => {
      await b.ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const page = el.closest('.otd-page'); if (page) { const a = el.getBoundingClientRect(); const p = page.getBoundingClientRect(); page.scrollTop += a.top - p.top - p.height / 3; } return 1; })()`);
      await b.click(sel);
    };
    // 1. What matches 13 December, and what never does.
    const r = await find('12-13');
    const got = ids(r);
    for (const id of ['o_market', 'o_keys', 'o_choir', 'o_fuzzyend', 'o_fb', 'o_busy1', 'o_busy8', 'o_ongoing2']) expect(got.includes(id), `On this day (13 December) left out ${id}: ${got.join(', ')}`);
    for (const id of ['o_year', 'o_month', 'o_fuzzy', 'o_ongoing', 'o_hidden', 'o_thisyear']) expect(!got.includes(id), `On this day (13 December) showed ${id}, which can't match a day`);
    const item = (id) => r.years.flatMap((g) => g.items).find((x) => x.id === id);
    expect(item('o_keys').how === 'Began this day', `a period starting that day says "${item('o_keys').how}"`);
    expect(item('o_choir').how === 'day 4 of 7', `a 7-day trip on its fourth day says "${item('o_choir').how}"`);
    expect(item('o_ongoing2').how === 'Began this day' && !ids(await find('12-14')).includes('o_ongoing2'), 'something still going on should show on the day it began, and on no other day');
    expect(item('o_fuzzyend').how === 'Ended this day', `a span ending that day (with a fuzzy start) says "${item('o_fuzzyend').how}"`);
    // Order and labels: newest year first, "Last year", "N years ago", the weekday and the age.
    const ys = r.years.map((g) => g.year);
    expect(JSON.stringify(ys) === JSON.stringify([...ys].sort((a, c) => c - a)), `the years are not newest first: ${ys.join(', ')}`);
    const y = (n) => r.years.find((g) => g.year === n);
    expect(y(2025).ago === 'Last year' && y(2025).age === 'age 35', `2025 is labelled "${y(2025).ago} · ${y(2025).age}"`);
    expect(y(2019).ago === '7 years ago' && y(2019).age === 'age 29', `2019 is labelled "${y(2019).ago} · ${y(2019).age}"`);
    expect(y(2014).weekday === 'Saturday', `13 December 2014 should be a Saturday, not ${y(2014).weekday}`);
    expect(/Lisbon years/.test(y(2019).context) && /Portugal/.test(y(2019).context), `2019's context line misses the chapter or the country: "${y(2019).context}"`);
    expect(!/Got the keys/.test(y(2019).context), 'a memory listed that year also shows in its context line');
    const born = await find('03-14');
    const y1990 = born.years.find((g) => g.year === 1990);
    expect(y1990 && y1990.age === 'the day you were born' && y1990.items.some((x) => x.chapter && x.how === 'Began this day'), `the day of birth reads wrong: ${JSON.stringify(y1990 || null).slice(0, 200)}`);
    // Never a future day; 29 February shows on 28 February of a non-leap year only.
    const dec20 = ids(await find('12-20'));
    expect(dec20.includes('o_past20') && !dec20.includes('o_future'), `20 December: ${dec20.join(', ')} (a future memory must not show)`);
    const feb = await find('02-28');
    const leap = feb.years.flatMap((g) => g.items).find((x) => x.id === 'o_leap');
    expect(leap && leap.date === '2016-02-29', 'on 28 February of a non-leap year, 29 February memories should show (under their own date)');
    expect(!ids(await find('02-28', '2028-12-13')).includes('o_leap'), 'in a leap year, 29 February memories should wait for 29 February');
    const tripN = ids(feb).filter((x) => x === 'o_leaptrip').length;
    const febN = await b.ev(`__allmylifeOnThisDay.count('02-28', '${T0}')`);
    expect(tripN === 1 && febN === feb.count, `a trip over 28 and 29 February shows ${tripN} times, and 28 February counts ${febN} on the lens bar against ${feb.count} in the panel`);
    // Counts are memories, not rows; chapters are counted apart.
    const jun5 = await find('06-05');
    expect(jun5.count === 1 && ids(jun5).filter((x) => x === 'o_anniv').length === 2, `5 June (a span that began and ended that day) counts ${jun5.count} memories`);
    const jul9 = await find('07-09');
    expect(jul9.count === 0 && jul9.chapters === 1, `9 July (a chapter alone) counts ${jul9.count} memories and ${jul9.chapters} chapters`);
    // "Add a memory" on 29 February before this year's: the most recent real 29 February.
    const add29 = await b.ev(`__allmylifeOnThisDay.addDay('2028-02-29', '2028-01-10')`);
    expect(add29 === '2024-02-29', `"Add a memory" on 29 February 2028 (before it comes) starts on ${add29}, not 2024-02-29`);

    // 2. Read-only: nothing below may save or add an Undo step.
    await b.ev('__allmylifeUndo.save()');
    const steps0 = await b.ev('__allmylifeUndo.steps().past');
    const stamp0 = await b.ev('__allmylifeUndo.data().updatedAt');
    const mtime0 = fs.statSync(path.join(dir, 'allmylife.json')).mtimeMs;

    // 3. T opens it on the real today; Esc closes it and the keyboard comes back.
    await b.ev('document.activeElement && document.activeElement.blur(); 1');
    await b.key('t');
    await b.waitFor('__allmylifeOnThisDay.state().shown', 3000).catch(() => { throw new Error('T did not open On this day'); });
    expect(await b.ev(`document.querySelector('#otdPanel').contains(document.activeElement)`), 'T did not put the keyboard in the panel');
    const realToday = await b.ev(`(() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })()`);
    expect((await st()).date === realToday, `T opened on ${(await st()).date}, not today (${realToday})`);
    // A second T closes it again (Ali's request, 15 Dec 2026), and a third opens it.
    await b.key('t');
    await b.waitFor('!__allmylifeOnThisDay.state().open', 3000).catch(() => { throw new Error('a second T did not close On this day'); });
    expect(await b.ev(`document.querySelector('#otdPanel').hidden`), 'the panel stayed after the second T');
    await b.key('t');
    await b.waitFor('__allmylifeOnThisDay.state().shown', 3000).catch(() => { throw new Error('a third T did not open On this day again'); });
    await b.key('Escape');
    await b.waitFor('!__allmylifeOnThisDay.state().open', 3000).catch(() => { throw new Error('Esc did not close On this day'); });
    expect(await b.ev(`document.querySelector('#otdPanel').hidden && !document.querySelector('#otdPanel').contains(document.activeElement)`), 'the panel stayed, or kept the keyboard, after Esc');
    // Explore says how many memories today has.
    const nToday = (await find(realToday.slice(5), realToday)).count;
    const btnNow = () => b.ev(`(() => { document.querySelector('#exploreBtn').click(); const m = document.querySelector('#ctxMenu'); const n = (m.querySelector('[data-ctx="otd"] small') || {}).textContent || ''; m.hidden = true; return { n }; })()`);
    const btn = await btnNow();
    expect(nToday > 0 && btn.n === String(nToday), `Explore shows ${JSON.stringify(btn)} for ${nToday} memories today`);
    // An edit with the panel closed counts again at once (these do add Undo steps: counted back below).
    const md0 = realToday.slice(5) === '02-29' ? '02-28' : realToday.slice(5);
    await b.ev(`__allmylifeUndo.change((d) => { d.events.push({ id: 'o_today2', layerId: 'l_hobby', title: 'Two years ago today', start: '${+realToday.slice(0, 4) - 2}-${md0}', end: '', photos: [], links: [], notes: '' }); }, 'Add'); 1`);
    await b.ev('new Promise((r) => requestAnimationFrame(() => r(1)))');
    expect((await btnNow()).n === String(nToday + 1), `after adding a memory on today's date, Explore says ${(await btnNow()).n}, not ${nToday + 1}`);
    await b.ev('__allmylifeUndo.undo(); 1');
    await b.ev('new Promise((r) => requestAnimationFrame(() => r(1)))');
    expect((await btnNow()).n === String(nToday), 'after undoing that memory, Explore did not count back');
    await b.ev('__allmylifeUndo.save()');
    const steps1 = await b.ev('__allmylifeUndo.steps().past');
    const stamp1 = await b.ev('__allmylifeUndo.data().updatedAt');
    const mtime1 = fs.statSync(path.join(dir, 'allmylife.json')).mtimeMs;
    // ⋯ → On this day.
    await b.click('#exploreBtn');
    await b.click('#ctxMenu [data-ctx="otd"]');
    await b.waitFor('__allmylifeOnThisDay.state().shown', 3000).catch(() => { throw new Error('⋯ → On this day did not open it'); });
    await b.click('[data-otd-close]');
    await b.waitFor('!__allmylifeOnThisDay.state().open', 3000).catch(() => { throw new Error('✕ did not close On this day'); });
    // A highlight (a color code) picked before opening comes back on close, and one picked while open stays.
    await lightColor(b); // a highlight from ⋯ → Color codes
    const pf = (await st()).filter;
    expect(/^color:/.test(pf), `picking a color code gave the highlight "${pf}"`);
    await b.ev(`__allmylifeOnThisDay.open('12-13', '${T0}'); 1`);
    expect((await st()).filter === `otd:${T0}`, 'opening On this day did not take the highlight');
    await b.ev(`document.querySelector('[data-otd-close]').click(); 1`);
    expect((await st()).filter === pf, `closing On this day did not give back the person highlight (got "${(await st()).filter}")`);
    await b.ev(`__allmylifeOnThisDay.open('12-13', '${T0}'); 1`);
    await lightColor(b); // a highlight from ⋯ → Color codes
    await b.ev(`document.querySelector('#otdPanel [data-otd-step="1"]').click(); 1`);
    expect((await st()).filter === pf, `stepping a day swapped the person picked while the panel was open for "${(await st()).filter}"`);
    await b.ev(`document.querySelector('[data-otd-close]').click(); 1`);
    expect((await st()).filter === pf, 'closing On this day dropped the person picked while it was open');
    await b.ev(`(document.querySelector('#filterBar [data-fb="clear"]').click(), 1)`);
    expect((await st()).filter === '', 'the highlight did not clear');

    // 4. The panel on 13 December 2026: years, labels, the count, the highlight.
    await b.ev(`__allmylifeOnThisDay.open('12-13', '${T0}'); 1`);
    await b.waitFor('__allmylifeOnThisDay.state().shown', 3000);
    const panel = await b.ev(`(() => { const p = document.querySelector('#otdPanel'); return { years: [...p.querySelectorAll('.otd-y')].map((e) => e.textContent), date: p.querySelector('.otd-date').textContent, count: p.querySelector('.otd-count').textContent, today: !!p.querySelector('[data-otd-today]'), play: !!p.querySelector('[data-otd-play]'), more: (p.querySelector('[data-otd-more]') || {}).textContent || '', ago: p.querySelector('.otd-ago').textContent }; })()`);
    expect(panel.date === '13 December' && panel.years[0] === '2025' && panel.years.length === r.years.length, `the panel shows ${JSON.stringify(panel)}`);
    expect(panel.count === `${r.count} memories in ${r.years.length} years`, `the count reads "${panel.count}"`);
    expect(panel.ago === 'Last year · age 35', `the first year's line reads "${panel.ago}"`);
    expect(!panel.today && panel.play, 'on today, the panel should have Play these and no Today button');
    expect(panel.more === 'Show 3 more', `a year with 9 memories should show 6, then "Show 3 more" (got "${panel.more}")`);
    await pclick('[data-otd-more]');
    const rows2012 = `[...document.querySelectorAll('#otdPanel .otd-year')].find((s) => s.querySelector('.otd-y').textContent === '2012').querySelectorAll('[data-otd-open]').length`;
    expect(await b.ev(rows2012) === 9, '"Show 3 more" did not show the other three');
    // Picked memories can't be deleted from the panel (it is read-only): Delete and Backspace do nothing there.
    await b.ev(`__allmylifeOnThisDay.multi(['o_market', 'o_keys']); document.querySelector('#otdPanel .otd-page').focus(); 1`);
    await b.key('Delete');
    await b.key('Backspace');
    expect(await b.ev(`['o_market', 'o_keys'].every((id) => __allmylifeUndo.data().events.some((e) => e.id === id))`), 'Delete in On this day deleted the picked memories');
    await b.ev(`__allmylifeOnThisDay.multi([]); 1`);
    // The 9th (imported) memory opens in the day sheet; "‹ On this day" comes back with the year still open.
    await pclick('[data-otd-open="o_fb2"]');
    await b.waitFor(`!document.querySelector('#daySheet').hidden`, 3000).catch(() => { throw new Error('the 9th memory of a year did not open the day sheet'); });
    await b.click('#daySheet [data-ds-otd]');
    await b.waitFor(`__allmylifeOnThisDay.state().shown`, 3000);
    expect(await b.ev(rows2012) === 9 && await b.ev(`document.activeElement === document.querySelector('#otdPanel [data-otd-open="o_fb2"]')`), 'coming back from a day opened under "Show 3 more" closed the year or lost the keyboard');
    const s1 = await st();
    expect(s1.filter === `otd:${T0}` && s1.ids.includes('o_keys'), `the timeline highlight is "${s1.filter}"`);
    await b.waitFor(`(() => { const g = document.querySelector('#lanes [data-ev="o_keys"]'); return g && g.getAttribute('opacity') !== '0.16'; })()`, 3000).catch(() => { throw new Error('a memory from that day is faded on the timeline'); });
    expect(await b.ev(`[...document.querySelectorAll('#lanes [data-ev]')].some((g) => g.getAttribute('opacity') === '0.16')`), 'the rest of the timeline is not faded while On this day is open');
    expect(await b.ev(`document.querySelector('#filterBar').hidden`), 'the filter bar shows over the panel');
    expect(await b.ev(`document.querySelectorAll('#overview .otd-tick').length`) > 0, 'the Whole life strip does not show where the day\'s memories are');

    // 5. Keyboard: ← → step days (list, count and highlight together); Today comes back.
    await b.ev(`document.querySelector('#otdPanel .otd-page').focus(); 1`);
    await b.key('ArrowRight');
    let s2 = await st();
    expect(s2.date === '2026-12-14' && s2.filter === (s2.ids.length ? 'otd:2026-12-14' : ''), `→ went to ${s2.date} (highlight "${s2.filter}")`);
    expect(await b.ev(`document.querySelector('#otdPanel .otd-date').textContent`) === '14 December', '→ did not change the date shown');
    expect(await b.ev(`!!document.querySelector('#otdPanel [data-otd-today]')`), 'away from today there is no Today button');
    await b.key('ArrowLeft');
    await b.key('ArrowLeft');
    expect((await st()).date === '2026-12-12', '← did not go to the day before');
    await b.click('[data-otd-today]');
    expect((await st()).date === T0, 'Today did not come back to today');
    expect(await b.ev(`document.querySelector('#otdLive').textContent`) === `13 December: ${r.count} memories in ${r.years.length} years`, `the screen reader line reads "${await b.ev(`document.querySelector('#otdLive').textContent`)}"`);
    // ‹ › wrap round the year: never a year in the header, never a future year.
    await b.ev(`__allmylifeOnThisDay.open('01-01', '${T0}'); 1`);
    await b.ev(`document.querySelector('#otdPanel .otd-page').focus(); 1`);
    await b.key('ArrowLeft');
    const wrap = await b.ev(`({ s: __allmylifeOnThisDay.state(), d: document.querySelector('#otdPanel .otd-date').textContent })`);
    expect(wrap.s.date === '2026-12-31' && wrap.d === '31 December', `← from 1 January went to ${wrap.s.date} ("${wrap.d}")`);
    await b.key('ArrowRight');
    await b.key('ArrowRight');
    expect((await st()).date === '2026-01-02', `→ past 31 December went to ${(await st()).date}`);
    await b.ev(`__allmylifeOnThisDay.open('12-13', '${T0}'); 1`);

    // 6. Click-through: a memory glides into view and opens its card; the panel stays.
    await pclick('[data-otd-open="o_keys"]');
    await b.waitFor(`document.querySelector('#popover .ev-card')`, 4000).catch(() => { throw new Error('clicking a memory in On this day did not open its card'); });
    expect((await st()).shown, 'the panel closed when a memory was opened from it');
    await b.key('Escape');
    await b.waitFor(`document.querySelector('#popover').hidden`, 3000);
    expect((await st()).shown, 'Esc on the card also closed On this day');
    // An imported day opens the day sheet in the same slot, with the way back (button and Esc).
    await b.ev(`document.querySelector('#otdPanel .otd-page').scrollTop = 120; 1`);
    await pclick('[data-otd-open="o_fb"]');
    await b.waitFor(`!document.querySelector('#daySheet').hidden`, 3000).catch(() => { throw new Error('an imported day did not open the day sheet'); });
    let s3 = await st();
    expect(s3.open && !s3.shown && s3.back, `with the day sheet open, On this day should wait behind it: ${JSON.stringify(s3)}`);
    expect(await b.ev(`/Kettle song/.test((document.querySelector('#daySheet .ds-songs') || {}).textContent || '') && !!document.querySelector('#daySheet [data-ds-otd]')`), 'a day opened from On this day lost its song or its way back');
    await b.click('#daySheet [data-ds-otd]');
    await b.waitFor(`__allmylifeOnThisDay.state().shown && document.querySelector('#daySheet').hidden`, 3000).catch(() => { throw new Error('"‹ On this day" did not come back'); });
    expect((await st()).date === T0, 'the way back came to another day');
    await pclick('[data-otd-open="o_fb"]');
    await b.waitFor(`!document.querySelector('#daySheet').hidden`, 3000);
    await b.key('Escape');
    await b.waitFor(`__allmylifeOnThisDay.state().shown && document.querySelector('#daySheet').hidden`, 3000).catch(() => { throw new Error('Esc in a day opened from On this day did not go back to it'); });
    // A memory, then quickly an imported day: the first one's card must not open over (and close) the day sheet.
    await b.ev(`(() => { document.querySelector('[data-otd-open="o_keys"]').click(); document.querySelector('[data-otd-open="o_fb"]').click(); return 1; })()`);
    await new Promise((res) => setTimeout(res, 900));
    const race = await b.ev(`({ sheet: !document.querySelector('#daySheet').hidden, card: !!document.querySelector('#popover:not([hidden]) .ev-card'), s: __allmylifeOnThisDay.state() })`);
    expect(race.sheet && !race.card && race.s.open && race.s.back, `a memory then an imported day, clicked quickly: ${JSON.stringify(race)}`);
    await b.key('Escape');
    await b.waitFor(`__allmylifeOnThisDay.state().shown && document.querySelector('#daySheet').hidden`, 3000);
    // The day sheet's ✕ ends both: one slot on the right.
    await pclick('[data-otd-open="o_fb"]');
    await b.waitFor(`!document.querySelector('#daySheet').hidden`, 3000);
    await b.click('#daySheet [data-ds-close]');
    s3 = await st();
    expect(!s3.open && s3.filter === '', `closing the day sheet left On this day open: ${JSON.stringify(s3)}`);

    // 7. Play these plays only the matches.
    await b.ev(`__allmylifeOnThisDay.open('12-13', '${T0}'); 1`);
    await b.click('[data-otd-play]');
    await b.waitFor(`!document.querySelector('#player').hidden`, 3000).catch(() => { throw new Error('Play these did not start Play'); });
    const count = await b.ev(`document.querySelector('#player .pl-count').textContent`);
    const nIds = (await st()).ids.length;
    expect(new RegExp(`of ${nIds}\\b`).test(count), `Play these plays "${count}", not the day's ${nIds} memories`);
    // The scope list says what is playing, and "Your whole life" switches to everything.
    const scope = await b.ev(`(() => { const s = document.querySelector('#player .pl-scope'); return s.options[s.selectedIndex].textContent; })()`);
    expect(scope === 'On this day: 13 December', `while playing On this day, the scope list says "${scope}"`);
    await b.ev(`(() => { const s = document.querySelector('#player .pl-scope'); s.value = [...s.options].find((o) => o.textContent === 'Your whole life').value; s.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    const all = await b.ev(`({ c: document.querySelector('#player .pl-count').textContent, otd: [...document.querySelector('#player .pl-scope').options].some((o) => /^On this day/.test(o.textContent)) })`);
    expect(!new RegExp(`of ${nIds}\\b`).test(all.c) && all.otd, `"Your whole life" still plays "${all.c}" (On this day still offered: ${all.otd})`);
    await b.key('Escape');
    await b.waitFor(`document.querySelector('#player').hidden`, 3000);

    // Nothing so far saved or added an Undo step.
    await new Promise((res) => setTimeout(res, 1200));
    expect((await b.ev('__allmylifeUndo.steps().past')) === steps1, 'On this day added an Undo step');
    expect((await b.ev('__allmylifeUndo.data().updatedAt')) === stamp1, 'On this day changed the timeline');
    expect(fs.statSync(path.join(dir, 'allmylife.json')).mtimeMs === mtime1, 'On this day saved the file');

    // 8. The empty state: why, the nearest days, and "Add a memory for today".
    let empty = null;
    for (let i = 0; i < 366 && !empty; i++) {
      const dt = new Date(Date.UTC(2026, 0, 1) + i * 864e5).toISOString().slice(0, 10);
      if (!(await find(dt.slice(5), T0)).count && dt < T0) empty = dt;
    }
    expect(empty, 'the test life has no empty day to try');
    await b.ev(`__allmylifeOnThisDay.open('${empty.slice(5)}', '${empty}'); 1`);
    const e = await b.ev(`(() => { const p = document.querySelector('#otdPanel'); return { h: (p.querySelector('.otd-empty-h') || {}).textContent || '', why: (p.querySelector('.otd-empty-p') || {}).textContent || '', near: p.querySelectorAll('[data-otd-go]').length, add: (p.querySelector('[data-otd-add]') || {}).textContent || '', play: !!p.querySelector('[data-otd-play]') }; })()`);
    expect(e.h === 'Nothing from earlier years on this day.' && /year or month/.test(e.why), `the empty state reads "${e.h}" / "${e.why}"`);
    expect(e.near > 0 && e.add === 'Add a memory for today' && !e.play, `the empty state: ${JSON.stringify(e)}`);
    await pclick('[data-otd-go]');
    expect((await st()).count > 0, 'a nearest day had nothing on it');
    await b.ev(`__allmylifeOnThisDay.open('${empty.slice(5)}', '${empty}'); 1`);
    await pclick('[data-otd-add]');
    await b.waitFor(`document.querySelector('#popover form.ev-form')`, 3000).catch(() => { throw new Error('"Add a memory for today" did not open the form'); });
    const pre = await b.ev(`(() => { const f = document.querySelector('#popover form.ev-form'); return [f.sy.value, f.sm.value, f.sd.value].join('-'); })()`);
    const [py, pm, pd] = empty.split('-').map(Number);
    expect(pre === `${py}-${pm}-${pd}`, `"Add a memory for today" started on ${pre}, not ${empty}`);
    await b.key('Escape');
    // A day still to come this year starts the new memory last year, never in the future.
    await b.ev(`__allmylifeOnThisDay.open('12-31', '${T0}'); 1`);
    if (await b.ev(`!!document.querySelector('#otdPanel [data-otd-add]')`)) {
      await pclick('[data-otd-add]');
      await b.waitFor(`document.querySelector('#popover form.ev-form')`, 3000);
      const pre2 = await b.ev(`(() => { const f = document.querySelector('#popover form.ev-form'); return [f.sy.value, f.sm.value, f.sd.value].join('-'); })()`);
      expect(pre2 === '2025-12-31', `"Add a memory on 31 December" started on ${pre2}, a day still to come`);
      await b.key('Escape');
    }

    // T in an ordinary day sheet: On this day takes the slot and keeps the keyboard.
    await b.ev(`localStorage.setItem('allmylife.view.v1', JSON.stringify({ start: Date.UTC(2014, 10, 27), end: Date.UTC(2015, 0, 4) })); 1`);
    await b.reload();
    await b.waitFor(`document.querySelector('#lanes [data-ev="o_fb"] .shape')`, 10000).catch(() => { throw new Error('the imported day is not on the timeline'); });
    await b.ev(`document.querySelector('#lanes [data-ev="o_fb"] .shape').scrollIntoView({ block: 'center' }); 1`);
    await new Promise((res) => setTimeout(res, 150));
    await b.click('#lanes [data-ev="o_fb"] .shape');
    await b.waitFor(`!document.querySelector('#daySheet').hidden`, 3000).catch(() => { throw new Error('clicking an imported day on the timeline did not open the day sheet'); });
    await b.ev(`document.querySelector('#daySheet .ds-page').focus(); 1`);
    await b.key('t');
    await b.waitFor(`__allmylifeOnThisDay.state().shown && document.querySelector('#daySheet').hidden`, 3000).catch(() => { throw new Error('T in a day sheet did not open On this day'); });
    await new Promise((res) => setTimeout(res, 150));
    expect(await b.ev(`document.querySelector('#otdPanel').contains(document.activeElement)`), 'T in a day sheet opened On this day without the keyboard');
    await b.key('Escape');

    // 9. Changes while the panel is open (these do add Undo steps): delete, undo, redo, hide a layer.
    await b.ev(`__allmylifeOnThisDay.open('12-13', '${T0}'); 1`);
    await b.ev(`__allmylifeUndo.change((d) => { d.events = d.events.filter((e) => e.id !== 'o_market'); }, 'Delete'); 1`);
    await b.waitFor(`!__allmylifeOnThisDay.state().ids.includes('o_market')`, 3000).catch(() => { throw new Error('a deleted memory stayed in On this day'); });
    await b.ev('__allmylifeUndo.undo(); 1');
    await b.waitFor(`__allmylifeOnThisDay.state().ids.includes('o_market')`, 3000).catch(() => { throw new Error('undoing the delete did not bring the memory back to On this day'); });
    await b.ev('__allmylifeUndo.redo(); 1');
    await b.waitFor(`!__allmylifeOnThisDay.state().ids.includes('o_market')`, 3000).catch(() => { throw new Error('redoing the delete left the memory in On this day'); });
    await b.ev(`__allmylifeUndo.change((d) => { d.layers.find((l) => l.id === 'l_fb').hidden = true; }, 'Hide'); 1`);
    await b.waitFor(`!__allmylifeOnThisDay.state().ids.includes('o_fb')`, 3000).catch(() => { throw new Error('hiding a layer left its memories in On this day'); });
    const s9 = await st();
    expect(s9.open && s9.filter === `otd:${T0}` && s9.date === T0, `after the changes On this day shows ${JSON.stringify(s9)}`);
    await b.ev('__allmylifeUndo.undo(); 1');
    await b.waitFor(`__allmylifeOnThisDay.state().ids.includes('o_fb')`, 3000);

    // 10. Behind a day sheet opened from it, a change still moves the highlight (not the old day's results).
    await pclick('[data-otd-open="o_fb"]');
    await b.waitFor(`!document.querySelector('#daySheet').hidden`, 3000);
    await b.ev(`__allmylifeUndo.change((d) => { d.events = d.events.filter((e) => e.id !== 'o_keys'); }, 'Delete'); 1`);
    const s10 = await st();
    expect(!s10.shown && s10.back && !s10.ids.includes('o_keys') && s10.filter === `otd:${T0}`, `behind the day sheet, a deleted memory stays in the highlight: ${JSON.stringify(s10)}`);
    expect(await b.ev(`(() => { const g = document.querySelector('#lanes [data-ev="o_keys"]'); return !g; })()`), 'the deleted memory is still drawn');
    const same = (a, c) => JSON.stringify([...a].sort()) === JSON.stringify([...c].sort());
    expect(same(s10.filterIds, s10.ids), `behind the day sheet, the highlight lights ${s10.filterIds.length} memories, not the day's ${s10.ids.length}`);
    await b.ev('__allmylifeUndo.undo(); 1');
    const s10u = await st();
    expect(s10u.filterIds.includes('o_keys') && same(s10u.filterIds, s10u.ids), `behind the day sheet, undo did not light the memory again: ${JSON.stringify(s10u.filterIds)}`);
    const search = (q) => b.ev(`(() => { const i = document.querySelector('#search'); i.value = ${JSON.stringify(q)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    const matches = async () => { const t = await b.ev(`(() => { const f = document.querySelector('#filterBar'); return f.hidden ? '' : f.innerText; })()`); const m = /(\d+) memor(?:y matches|ies match)/.exec(t); return m ? +m[1] : / found$/.test(t.trim()) ? 0 : -1; };
    await search('Peckham');
    const n10 = await matches();
    await b.ev(`__allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'o_keys').start = '2019-12-20'; }, 'Move'); 1`);
    const n10m = await matches();
    // A search goes before the day's highlight: it counts and lights up everything it found, as its own list does.
    const found10 = await b.ev(`__allmylifeUndo.data().events.filter((e) => e.start && JSON.stringify(e).toLowerCase().includes('peckham')).length`);
    expect(n10 >= 1 && n10m === n10 && n10 === found10, `a search with a day open counts ${n10}, then ${n10m} after a memory left the day; ${found10} hold the word`);
    await b.ev('__allmylifeUndo.undo(); 1');
    expect((await matches()) === n10, `behind the day sheet, undoing the move left the search bar at ${await matches()}, not ${n10}`);
    await search('');
    await b.key('Escape');
    await b.waitFor(`__allmylifeOnThisDay.state().shown && __allmylifeOnThisDay.state().ids.includes('o_keys')`, 3000).catch(() => { throw new Error('after undo behind the day sheet, On this day came back without the memory'); });

    // 11. Highlights picked while it is open: turning yours off gives back the day's (and the one from
    // before it opened is not given back on close); a highlight whose person is gone lights nothing.
    await b.ev(`document.querySelector('[data-otd-close]').click(); 1`);
    await lightColor(b); // a highlight from ⋯ → Color codes
    await b.ev(`__allmylifeOnThisDay.open('12-13', '${T0}'); 1`);
    await lightColor(b); // a highlight from ⋯ → Color codes
    await b.ev(`(document.querySelector('#filterBar [data-fb="clear"]').click(), 1)`);
    const s11 = await st();
    expect(s11.filter === `otd:${T0}` && await b.ev(`document.querySelector('#filterBar').hidden`), `turning a person off with the panel open left the highlight "${s11.filter}"`);
    await b.ev(`document.querySelector('[data-otd-close]').click(); 1`);
    expect((await st()).filter === '', `closing On this day gave back a highlight you had turned off: "${(await st()).filter}"`);
    await b.click('#peopleBtn'); // People, then a profile: lights up that person's memories
    await b.click('#peopleWin [data-pp-open]');
    await b.click('#pplPanel [data-pp-showtl]');
    expect(/^person:/.test((await st()).filter), `opening a profile gave the highlight "${(await st()).filter}"`);
    const pid = (await st()).filter.slice(7);
    await b.ev(`__allmylifeOnThisDay.open('12-13', '${T0}'); 1`);
    await b.ev(`__allmylifeUndo.change((d) => { d.people = d.people.filter((p) => p.id !== '${pid}'); }, 'Delete'); 1`);
    await b.ev(`document.querySelector('[data-otd-close]').click(); 1`);
    expect((await st()).filter === '' && !(await b.ev(`document.querySelector('#peopleBtn').classList.contains('on')`)), 'after deleting the highlighted person, their highlight stays');
    await b.ev('__allmylifeUndo.undo(); 1');

    // 12. Esc with a search open clears the search first; the panel stays. The search bar shows over it.
    await b.ev(`__allmylifeOnThisDay.open('12-13', '${T0}'); 1`);
    await b.ev(`(() => { const s = document.querySelector('#search'); s.value = 'keys'; s.dispatchEvent(new Event('input')); return 1; })()`);
    await b.waitFor(`!document.querySelector('#filterBar').hidden && /Search: keys/.test(document.querySelector('#filterBar').textContent)`, 3000).catch(() => { throw new Error('a search with On this day open shows no search bar'); });
    await b.ev(`document.querySelector('#otdPanel .otd-page').focus(); 1`);
    await b.key('Escape');
    const s12 = await st();
    expect(s12.shown && (await b.ev(`document.querySelector('#search').value`)) === '' && s12.filter === `otd:${T0}`, `Esc with a search open: ${JSON.stringify(s12)}`);
    expect(await b.ev(`document.querySelector('#filterBar').hidden`), 'the search bar stayed after the search was cleared');
    await b.key('Escape');
    expect(!(await st()).open, 'the second Esc did not close On this day');

    // 13. The tour closes the panel, and T does nothing while it is on.
    await b.ev(`__allmylifeOnThisDay.open('12-13', '${T0}'); 1`);
    await b.ev('__allmylifeTour.start(); 1');
    expect(!(await st()).open, 'the tour started over On this day');
    await b.ev('document.activeElement && document.activeElement.blur(); 1');
    await b.key('t');
    expect(!(await st()).open, 'T opened On this day during the tour');
    await b.ev('__allmylifeTour.stop(); 1');

    // 13b. The count line: one memory over two years; a chapter alone; memories and a chapter.
    const countOn = async (md) => {
      await b.ev(`__allmylifeOnThisDay.open('${md}', '${T0}'); 1`);
      return b.ev(`({ c: document.querySelector('#otdPanel .otd-count').textContent, play: !!document.querySelector('#otdPanel [data-otd-play]') })`);
    };
    const c1 = await countOn('06-05');
    expect(c1.c === '1 memory in 2 years' && c1.play, `5 June's count reads "${c1.c}"`);
    const c2 = await countOn('07-09');
    expect(c2.c === '1 chapter in 1 year' && !c2.play, `9 July (a chapter alone) reads "${c2.c}" (Play these: ${c2.play})`);
    const born2 = await find('03-14');
    const c3 = await countOn('03-14');
    expect(c3.c === `${born2.count ? `${born2.count} ${born2.count === 1 ? 'memory' : 'memories'} and ` : ''}${born2.chapters} chapter${born2.chapters === 1 ? '' : 's'} in ${born2.years.length} year${born2.years.length === 1 ? '' : 's'}`, `14 March reads "${c3.c}"`);
    await b.ev(`document.querySelector('[data-otd-close]').click(); 1`);

    // 14. A day whose only memory is this year's says so, and offers no "Add" (it would add another).
    await b.ev(`__allmylifeOnThisDay.open('03-03', '${T0}'); 1`);
    const e14 = await b.ev(`(() => { const p = document.querySelector('#otdPanel'); return { h: p.querySelector('.otd-empty-h').textContent, why: p.querySelector('.otd-empty-p').textContent, add: !!p.querySelector('[data-otd-add]'), count: p.querySelector('.otd-count').textContent }; })()`);
    if (realToday.slice(5) !== '03-03') expect(e14.h === 'Nothing from earlier years on this day.' && /^One memory is dated 3 March this year\. It will show here from next year\.$/.test(e14.why) && !e14.add && !e14.count, `3 March (only this year's memory): ${JSON.stringify(e14)}`);
    await b.ev(`document.querySelector('[data-otd-close]').click(); 1`);

    // 15. Midnight with the panel open and Play these playing: the panel moves to the new day, the
    // count in Explore follows, and the player's "On this day" scope still plays the old day's memories.
    await b.ev('__allmylifeOnThisDay.open(); 1');
    await b.click('[data-otd-play]');
    await b.waitFor(`!document.querySelector('#player').hidden`, 3000);
    const n15 = (await st()).ids.length;
    await b.ev(`(() => { const RD = Date; window.__realDate = RD; window.Date = class extends RD { constructor(...a) { if (a.length) super(...a); else super(RD.now() + 864e5); } static now() { return RD.now() + 864e5; } }; window.dispatchEvent(new Event('focus')); return 1; })()`);
    const tomorrow = await b.ev(`(() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })()`);
    const s15 = await st();
    expect(s15.date === tomorrow && s15.today === tomorrow, `at midnight the panel stayed on ${s15.date} (today ${s15.today}), not ${tomorrow}`);
    const nTom = (await find(tomorrow.slice(5), tomorrow)).count;
    expect((await btnNow()).n === (nTom ? String(nTom) : ''), `after midnight Explore says "${(await btnNow()).n}", not ${nTom}`);
    const pick = (re) => b.ev(`(() => { const s = document.querySelector('#player .pl-scope'); s.value = [...s.options].find((o) => ${re}.test(o.textContent)).value; s.dispatchEvent(new Event('change', { bubbles: true })); return document.querySelector('#player .pl-count').textContent; })()`);
    const t15 = Date.now();
    await pick('/^Your whole life$/');
    const back15 = await pick('/^On this day/');
    expect(Date.now() - t15 < 2000 && new RegExp(`of ${n15}\\b`).test(back15), `after midnight, switching Play back to On this day plays "${back15}" (${Date.now() - t15} ms), not the ${n15} memories`);
    await b.ev(`(() => { window.Date = window.__realDate; window.dispatchEvent(new Event('focus')); return 1; })()`);
    await b.key('Escape');
    await b.waitFor(`document.querySelector('#player').hidden`, 3000);
    await b.ev(`document.querySelector('[data-otd-close]').click(); 1`);

    // 15b. Midnight behind a day sheet opened from the panel: the highlight moves to the new day too.
    if (realToday.slice(5) !== '02-29') {
      const fbDay = `${+realToday.slice(0, 4) - 2}${realToday.slice(4)}`;
      await b.ev(`__allmylifeUndo.change((d) => { d.events.push({ id: 'o_realfb', layerId: 'l_fb', title: 'Facebook, two years ago today', start: '${fbDay}', end: '', photos: [], links: [], notes: '', source: { kind: 'facebook', part: 'posts', day: '${fbDay}' }, posts: [{ id: 'op9', time: '${fbDay}T10:00:00', text: 'Two years ago' }] }); }, 'Add'); 1`);
      await b.ev('__allmylifeOnThisDay.open(); 1');
      await pclick('[data-otd-open="o_realfb"]');
      await b.waitFor(`!document.querySelector('#daySheet').hidden`, 3000).catch(() => { throw new Error('the Facebook day from today did not open its day sheet'); });
      await b.ev(`(() => { const RD = Date; window.__realDate = RD; window.Date = class extends RD { constructor(...a) { if (a.length) super(...a); else super(RD.now() + 864e5); } static now() { return RD.now() + 864e5; } }; window.dispatchEvent(new Event('focus')); return 1; })()`);
      const s15b = await st();
      const ok15b = !s15b.shown && s15b.back && s15b.date === tomorrow && s15b.filter === (s15b.ids.length ? `otd:${tomorrow}` : '') && JSON.stringify([...s15b.filterIds].sort()) === JSON.stringify([...s15b.ids].sort());
      await b.ev(`(() => { window.Date = window.__realDate; window.dispatchEvent(new Event('focus')); return 1; })()`);
      expect(ok15b, `at midnight behind a day sheet, the highlight stayed on the old day: ${JSON.stringify(s15b)}`);
      await b.key('Escape');
      await b.ev(`(() => { const x = document.querySelector('[data-otd-close]'); if (x) x.click(); return 1; })()`);
      await b.ev('__allmylifeUndo.undo(); 1');
    }
    // 15c. A Play scope worked out before a change plays the day as the timeline has it after it.
    await b.ev(`__allmylifeOnThisDay.open('12-13', '${T0}'); 1`);
    const p15 = await b.ev(`(() => { const f = __allmylifeOnThisDay.scope(); const before = __allmylifeOnThisDay.play({ filter: f }); __allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'o_keys').start = '2019-12-20'; }, 'Move'); const after = __allmylifeOnThisDay.play({ filter: f }); __allmylifeUndo.undo(); return { before: before.includes('o_keys'), after: after.includes('o_keys') }; })()`);
    expect(p15.before && !p15.after, `a Play scope from before a change still plays the memory moved off the day: ${JSON.stringify(p15)}`);
    await b.ev('__allmylifeUndo.save()'); // the move and its undo are saved, or the reload below would ask "Leave this page?"
    await b.ev(`document.querySelector('[data-otd-close]').click(); 1`);

    // 16. A drag moves a memory's dates in place until it saves; one cancelled with Esc must not leave
    // On this day counting the dates it passed through (even when the timeline changed just before).
    await b.ev(`localStorage.setItem('allmylife.view.v1', JSON.stringify({ start: Date.UTC(2019, 0, 1), end: Date.UTC(2022, 0, 1) })); 1`);
    await b.reload();
    await b.waitFor(`document.querySelector('#lanes [data-ev="o_keys"] .shape')`, 10000).catch(() => { throw new Error('"Got the keys" is not on the timeline'); });
    const before16 = ids(await find('12-13'));
    const keep16 = await b.ev(`__allmylifeUndo.data().updatedAt`);
    await b.ev(`__allmylifeUndo.data().updatedAt = 'n1-' + Date.now(); 1`); // as if an edit had just been saved
    const kr = await b.ev(`(() => { const r = document.querySelector('#lanes [data-ev="o_keys"] .shape').getBoundingClientRect(); return { x: Math.round(r.left + Math.min(40, r.width / 2)), y: Math.round(r.top + r.height / 2) }; })()`);
    await b.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: kr.x, y: kr.y });
    await b.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: kr.x, y: kr.y, button: 'left', buttons: 1, clickCount: 1 });
    for (let i = 1; i <= 10; i++) await b.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: kr.x + i * 25, y: kr.y, button: 'left', buttons: 1 });
    await new Promise((res) => setTimeout(res, 100));
    const moving = await b.ev(`__allmylifeUndo.data().events.find((e) => e.id === 'o_keys').start`);
    await find('12-13'); // something asks On this day mid-drag
    await b.key('Escape');
    await b.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: kr.x + 250, y: kr.y, button: 'left', buttons: 0, clickCount: 1 });
    await new Promise((res) => setTimeout(res, 200));
    const back16 = await b.ev(`__allmylifeUndo.data().events.find((e) => e.id === 'o_keys').start`);
    const after16 = ids(await find('12-13'));
    expect(moving !== '2019-12-13' && back16 === '2019-12-13', `the drag test did not move and put back "Got the keys" (${moving}, then ${back16})`);
    expect(JSON.stringify(after16) === JSON.stringify(before16), `after a drag cancelled with Esc, 13 December lists ${after16.join(', ')} instead of ${before16.join(', ')}`);
    await b.ev(`__allmylifeUndo.data().updatedAt = ${JSON.stringify(keep16)}; 1`);
  }, { tweak: otdSeed });

  // 16. Speed: a life of 36,000 made-up memories (with periods, short trips, imported days with posts,
  // chapters and something still going on). The index is built once (timed from cold); then each day
  // is a lookup plus its context lines. Steps and opening are timed to the end of the frame they draw.
  await withDemo('onthisday-speed', async (b) => {
    const t = await b.ev(`(async () => {
      const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
      __allmylifeUndo.data().updatedAt = 'cold-' + Date.now(); // the index was built at start-up: time a fresh build
      const t0 = performance.now();
      __allmylifeOnThisDay.find('12-13', '2026-12-13');
      const first = performance.now() - t0;
      const t1 = performance.now();
      for (let i = 0; i < 60; i++) __allmylifeOnThisDay.find(String(1 + (i % 12)).padStart(2, '0') + '-' + String(1 + (i % 28)).padStart(2, '0'), '2026-12-13');
      const each = (performance.now() - t1) / 60;
      await frame();
      const t2 = performance.now();
      __allmylifeOnThisDay.open('12-13', '2026-12-13');
      await frame();
      const open = performance.now() - t2;
      // Real steps in the panel, as → does them (list, count, highlight, lens bar and the drawn frame).
      const strip = document.querySelector('#overview').firstElementChild;
      const ticks = () => [...document.querySelectorAll('#overview .otd-tick')].map((l) => l.getAttribute('x1')).join(',');
      const ticks0 = ticks();
      const next = () => document.querySelector('#otdPanel [data-otd-step="1"]');
      let step = 0;
      for (let i = 0; i < 30; i++) {
        const t3 = performance.now();
        next().click();
        await frame();
        step += performance.now() - t3;
      }
      step /= 30;
      const kept = document.querySelector('#overview').firstElementChild === strip && document.querySelectorAll('#overview .otd-tick').length > 0;
      const moved = ticks() !== ticks0;
      // Play with an "On this day" scope that carries no ids (the slow path that once froze).
      __allmylifeOnThisDay.open('12-13', '2026-12-13');
      const dayIds = __allmylifeOnThisDay.state().ids.slice().sort();
      const t5 = performance.now();
      const bare = __allmylifeOnThisDay.play({ filter: { type: 'otd', id: '2026-12-13' } }).sort();
      const fallback = performance.now() - t5;
      const exact = JSON.stringify(bare) === JSON.stringify(dayIds);
      // Play these, then the panel moves to another day (as at midnight); Play's scope away and back.
      __allmylifeOnThisDay.open('12-13', '2026-12-13');
      const n = __allmylifeOnThisDay.state().count;
      document.querySelector('#otdPanel [data-otd-play]').click();
      await frame();
      __allmylifeOnThisDay.open('12-14', '2026-12-13');
      await frame();
      const sel = () => document.querySelector('#player .pl-scope');
      const pick = (re) => { const s = sel(); s.value = [...s.options].find((o) => re.test(o.textContent)).value; s.dispatchEvent(new Event('change', { bubbles: true })); };
      const t4 = performance.now();
      pick(/^Your whole life$/);
      await frame();
      pick(/^On this day/);
      await frame();
      const scope = performance.now() - t4;
      const plays = document.querySelector('#player .pl-count').textContent;
      document.querySelector('#player [data-pl="close"]').click();
      return { first, each, open, step, scope, n, plays, kept, moved, fallback, exact };
    })()`);
    console.log(`    On this day with 36,000 memories: index ${Math.round(t.first)} ms, a lookup ${t.each.toFixed(1)} ms, open ${Math.round(t.open)} ms, a step ${t.step.toFixed(1)} ms, Play scope there and back ${Math.round(t.scope)} ms`);
    expect(t.n > 10, `with 36,000 memories, 13 December found only ${t.n}`);
    expect(new RegExp(`of ${t.n}\\b`).test(t.plays), `after the panel moved, Play's On this day plays "${t.plays}", not 13 December's ${t.n}`);
    // Limits are about 5 times what a normal machine measures (index 20, lookup 3, open 450, step 260, Play scope 550 ms).
    expect(t.kept, 'stepping a day redrew the Whole life strip (or lost its ticks)');
    expect(t.moved, "stepping 30 days left the Whole life strip's ticks where they were");
    expect(t.exact, "Play's On this day without the day's ids plays other memories than the panel lists");
    expect(t.fallback < 1500, `Play's On this day without the day's ids took ${Math.round(t.fallback)} ms with 36,000 memories`);
    expect(t.first < 150, `building the On this day index for 36,000 memories took ${Math.round(t.first)} ms`);
    expect(t.each < 20, `each day took ${t.each.toFixed(1)} ms to look up with 36,000 memories`);
    expect(t.open < 2000, `opening the panel took ${Math.round(t.open)} ms with 36,000 memories`);
    expect(t.step < 1200, `each step to the next day took ${t.step.toFixed(1)} ms with 36,000 memories`);
    expect(t.scope < 3000, `switching Play's scope away from On this day and back took ${Math.round(t.scope)} ms`);
  }, {
    tweak: (d) => {
      d.layers.push({ id: 'l_many', name: 'Many days', color: '#6b7fd7', kind: 'moment' });
      let seed = 7;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const day = (k = 0) => new Date(Date.UTC(1990, 0, 1) + (Math.floor(rnd() * 36 * 365) + k) * 864e5).toISOString().slice(0, 10);
      for (let i = 0; i < 32000; i++) d.events.push({ id: `m${i}`, layerId: 'l_many', title: `Day ${i}`, start: day(), end: '', photos: [], links: [], notes: '' });
      // About 10% periods (weeks to a year long) and 400 chapters, so every year has context lines to work out.
      for (let i = 0; i < 3600; i++) {
        const a = day();
        const b = new Date(Date.parse(a) + (15 + Math.floor(rnd() * 350)) * 864e5).toISOString().slice(0, 10);
        d.events.push({ id: `p${i}`, layerId: 'l_many', title: `Period ${i}`, start: a, end: b, photos: [], links: [], notes: '' });
      }
      for (let i = 0; i < 400; i++) {
        const a = day();
        d.chapters.push({ id: `c${i}`, name: `Chapter ${i}`, start: a, end: new Date(Date.parse(a) + (60 + Math.floor(rnd() * 900)) * 864e5).toISOString().slice(0, 10), color: '#7a8fb0' });
      }
      d.events.push({ id: 'p_on', layerId: 'l_many', title: 'Still going', start: '2012-12-13', end: '', ongoing: true, photos: [], links: [], notes: '' });
      // About 1,000 trips of 2 to 14 days (each shows on every one of its days) and 500 imported days with posts.
      for (let i = 0; i < 1000; i++) {
        const a = day();
        const b = new Date(Date.parse(a) + (1 + Math.floor(rnd() * 13)) * 864e5).toISOString().slice(0, 10);
        d.events.push({ id: `t${i}`, layerId: 'l_many', title: `Trip ${i}`, start: a, end: b, photos: [], links: [], notes: '' });
      }
      d.layers.push({ id: 'l_fbmany', name: 'Facebook posts', icon: '💬', color: '#6b7fd7', kind: 'moment' });
      for (let i = 0; i < 500; i++) {
        const a = day(); // an imported layer has one memory per day: repeats are skipped
        if (d.events.some((e) => e.layerId === 'l_fbmany' && e.start === a)) continue;
        d.events.push({ id: `f${i}`, layerId: 'l_fbmany', title: `Posts ${i}`, start: a, end: '', photos: [], links: [], notes: '', source: { kind: 'facebook', part: 'posts', day: a }, posts: [{ id: `fp${i}a`, time: `${a}T09:00:00`, text: `Morning ${i}` }, { id: `fp${i}b`, time: `${a}T21:30:00`, text: `Evening ${i}` }] });
      }
    },
  });
}

// One small file out of a backup, as text.
function zipText(buf, name) {
  let p = buf.readUInt32LE(buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])) + 16);
  while (buf.readUInt32LE(p) === 0x02014b50) {
    const n = buf.readUInt16LE(p + 28);
    if (buf.subarray(p + 46, p + 46 + n).toString('utf8') === name) {
      const at = buf.readUInt32LE(p + 42);
      const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
      const raw = buf.subarray(start, start + buf.readUInt32LE(p + 20));
      return (buf.readUInt16LE(p + 10) === 8 ? require('zlib').inflateRawSync(raw) : raw).toString('utf8');
    }
    p += 46 + n + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return '';
}
function zipEntries(buf) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  expect(eocd >= 0, 'not a .zip file');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = [];
  for (let i = 0; i < count; i++) {
    expect(buf.readUInt32LE(p) === 0x02014b50, 'a damaged .zip table of contents');
    const n = buf.readUInt16LE(p + 28);
    out.push(`${buf.subarray(p + 46, p + 46 + n).toString('utf8')} crc=${buf.readUInt32LE(p + 16)} size=${buf.readUInt32LE(p + 24)}`);
    p += 46 + n + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return out;
}
async function backupCheck() {
  const electronExe = require('electron');
  const appPath = BUILT ? path.join(ROOT, 'release', 'win-unpacked', 'resources', 'app.asar') : ROOT;
  const root = tmpDir('backup');
  const run = (dataDir, out, extraEnv = {}) => new Promise((resolve) => {
    const child = spawn(electronExe, [appPath, '--backup-to', out], {
      env: { ...process.env, ALLMYLIFE_TEST_QUIET: '1', ALLMYLIFE_DATA_DIR: dataDir, ...extraEnv },
      stdio: 'ignore',
      windowsHide: true,
    });
    const t = setTimeout(() => (child.kill(), resolve('timed out')), 40000);
    child.on('exit', (code) => (clearTimeout(t), resolve(code)));
  });
  const fg = watchForeground(25);
  let server;
  try {
    // The demo life with two photos in use and one left over from a deleted memory.
    const data = path.join(root, 'life', 'data');
    fs.mkdirSync(path.join(data, 'photos'), { recursive: true });
    const demo = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/demo-timeline.json'), 'utf8'));
    demo.events[0].photos = [{ id: 'p1', file: 'keep01.jpg', thumb: 'keep01.thumb.jpg' }];
    demo.people[0].photo = { id: 'f1', file: 'face01.jpg', thumb: 'face01.thumb.jpg' }; // a profile picture (2.3.0)
    demo.people[0].cover = { id: 'f2', file: 'cover01.jpg', thumb: 'cover01.thumb.jpg' }; // and a header photo
    fs.writeFileSync(path.join(data, 'allmylife.json'), JSON.stringify(demo));
    for (const [n, size] of [['keep01.jpg', 4000], ['keep01.thumb.jpg', 300], ['face01.jpg', 3000], ['face01.thumb.jpg', 200], ['cover01.jpg', 3000], ['cover01.thumb.jpg', 200], ['gone01.jpg', 2000]]) fs.writeFileSync(path.join(data, 'photos', n), Buffer.alloc(size, n.length));
    const out = path.join(root, 'My backup.zip');
    const code = await run(data, out);
    expect(code === 0, `--backup-to ended with ${code} instead of 0`);
    expect(fs.existsSync(out) && !fs.existsSync(`${out}.part`), '--backup-to did not leave a finished .zip');
    const fromExe = zipEntries(fs.readFileSync(out));
    // The same folder through Settings → Back up now (GET /api/backup.zip).
    const port = 4793;
    const serve = () => {
      server = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...process.env, ALLMYLIFE_PORT: String(port), ALLMYLIFE_DATA_DIR: data }, stdio: 'pipe', windowsHide: true });
      return new Promise((resolve, reject) => {
        server.stdout.on('data', (d) => String(d).includes('AllMyLife is running') && resolve());
        server.on('exit', () => reject(new Error('server stopped')));
        setTimeout(() => reject(new Error('server did not start')), 8000);
      });
    };
    await serve();
    const r = await request(port, 'GET', '/api/backup.zip');
    expect(r.status === 200, `Back up now answered ${r.status}`);
    const fromMenu = zipEntries(r.buf);
    // The library database is a live file (each opening logs its own start), so it is
    // compared by name only; library-db.cjs checks that a backup's copy matches its timeline.
    const sameish = (list) => list.map((e) => (e.startsWith('library.db ') ? 'library.db' : e)).join('\n');
    expect(fromExe.some((e) => e.startsWith('library.db ')), `--backup-to left out the library database: ${fromExe.join(' | ')}`);
    expect(sameish(fromExe) === sameish(fromMenu), `--backup-to and Back up now differ:\n    exe:  ${fromExe.join(' | ')}\n    menu: ${fromMenu.join(' | ')}`);
    expect(fromExe.some((e) => e.startsWith('allmylife.json ')) && fromExe.some((e) => e.startsWith('README.txt ')), `the backup lacks the timeline or its README: ${fromExe.join(' | ')}`);
    expect(fromExe.some((e) => e.startsWith('photos/keep01.jpg ')) && fromExe.some((e) => e.startsWith('photos/keep01.thumb.jpg ')), 'a photo in use is missing from the --backup-to file');
    expect(fromExe.some((e) => e.startsWith('photos/face01.jpg ')) && fromExe.some((e) => e.startsWith('photos/face01.thumb.jpg ')), 'a person\'s profile photo is missing from the backup');
    expect(fromExe.some((e) => e.startsWith('photos/cover01.jpg ')) && fromExe.some((e) => e.startsWith('photos/cover01.thumb.jpg ')), 'a person\'s header photo is missing from the backup');
    expect(!fromExe.some((e) => e.includes('gone01')), 'a photo no memory uses went into the --backup-to file');
    // Nothing saved yet: exit code 2 and no file.
    const empty = path.join(root, 'empty', 'data');
    fs.mkdirSync(empty, { recursive: true });
    const out2 = path.join(root, 'empty.zip');
    const code2 = await run(empty, out2);
    expect(code2 === 2 && !fs.existsSync(out2) && !fs.existsSync(`${out2}.part`), `with nothing saved, --backup-to ended with ${code2} and ${fs.existsSync(out2) ? 'made' : 'made no'} file`);
    // The chosen memories folder is gone (a USB drive unplugged): exit code 3.
    const gone = path.join(root, 'gone');
    fs.mkdirSync(path.join(gone, 'userdata'), { recursive: true });
    fs.writeFileSync(path.join(gone, 'userdata', 'folder.json'), JSON.stringify({ dataDir: path.join(gone, 'USB drive', 'AllMyLife') }));
    const code3 = await run(path.join(gone, 'data'), path.join(root, 'gone.zip'), { ALLMYLIFE_TEST_USE_CONFIG: '1' });
    expect(code3 === 3 && !fs.existsSync(path.join(root, 'gone.zip')), `with the memories folder gone, --backup-to ended with ${code3}`);
    await new Promise((resolve) => (server.once('exit', resolve), server.kill()));
    // AllMyLife was stopped while files were being put in the folder: that is put right first (storage.settle), so the backup is of a whole folder.
    const stamp = '2026-12-01T10-00-00-000Z';
    const incoming = path.join(data, `allmylife-incoming-${stamp}`);
    const halfway = () => {
      fs.mkdirSync(incoming);
      fs.writeFileSync(path.join(incoming, 'allmylife.json'), '{"updatedAt":"other","layers":[],"events":[]}');
      fs.writeFileSync(path.join(data, 'list-import.json'), 'theirs');
      const at = (f) => fs.statSync(f).mtimeMs;
      const print = require('crypto').createHash('sha256').update(fs.readFileSync(path.join(incoming, 'allmylife.json'))).digest('hex');
      fs.writeFileSync(path.join(data, 'allmylife-placing.json'), JSON.stringify({ version: 1, stamp, back: false, print, folders: [], steps: [{ file: 'list-import.json', comes: true, size: 6, at: at(path.join(data, 'list-import.json')), aside: null }, { file: 'allmylife.json', comes: true, size: 45, at: at(path.join(incoming, 'allmylife.json')), aside: `backups\\replaced-${stamp}.json` }] }));
    };
    const whole = () => !fs.existsSync(incoming) && !fs.existsSync(path.join(data, 'list-import.json')) && !fs.existsSync(path.join(data, 'allmylife-placing.json')) && fs.readFileSync(path.join(data, 'allmylife.json'), 'utf8') === JSON.stringify(demo);
    halfway();
    const code0 = await run(data, path.join(root, 'half.zip'));
    expect(code0 === 0 && whole(), `after a stop halfway, --backup-to ended with ${code0} and left ${fs.readdirSync(data)}`);
    // The browser version puts it right too, before it opens anything.
    halfway();
    await serve();
    const opened = (await request(port, 'GET', '/api/data')).buf.toString('utf8');
    await new Promise((resolve) => (server.once('exit', resolve), server.kill()));
    expect(opened === JSON.stringify(demo) && whole(), `after a stop halfway, the browser version left ${fs.readdirSync(data)}`);
    // A photo in a memory is missing: 5. The timeline is damaged: 6. Both leave a file with what there is.
    fs.rmSync(path.join(data, 'photos', 'keep01.jpg'));
    const out5 = path.join(root, 'missing.zip');
    const code5 = await run(data, out5);
    expect(code5 === 5 && zipEntries(fs.readFileSync(out5)).some((e) => e.startsWith('photos/face01.jpg ')), `with a photo missing, --backup-to ended with ${code5}`);
    fs.writeFileSync(path.join(data, 'allmylife.json'), JSON.stringify(demo).slice(0, 5000));
    const out6 = path.join(root, 'damaged.zip');
    const code6 = await run(data, out6);
    expect(code6 === 6 && zipEntries(fs.readFileSync(out6)).some((e) => e.startsWith('photos/face01.jpg ')), `with a damaged timeline, --backup-to ended with ${code6}`);
  } finally {
    if (server) server.kill();
    fg.kill();
  }
  const front = (await fg.stop()).trim();
  expect(!testWindowInFront(front), `a test window came to the front (seen: ${front})`);
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

// ---------- People (2.3.0) ----------
// A timeline saved by an AllMyLife before 2.3.0 after a newer one: people are a name only, and those in
// no memory are gone, but the `profiles` copy it kept brings them back; the next save writes both again.
async function oldProfilesCheck() {
  const tweak = (d) => {
    const used = new Set(d.events.flatMap((e) => [...(e.people || []), ...(e.posts || []).flatMap((p) => p.people || [])]));
    const first = d.people.find((p) => used.has(p.id));
    const second = d.people.find((p) => used.has(p.id) && p !== first);
    Object.assign(first, { rel: 'family', how: 'Taught me to cook.' });
    d.people.push({ id: 'pzoe', name: 'Zoe Lane', cc: 'GB', met: '1999-05' });
    d.profiles = Object.fromEntries(d.people.map(({ id, ...rest }) => [id, rest]));
    // What the older build saves: { id, name } for those in a memory, with one renamed there.
    d.people = d.people.filter((p) => used.has(p.id)).map((p) => ({ id: p.id, name: p === second ? 'Renamed there' : p.name }));
    d._check = { first: first.id, second: second.id };
  };
  await withDemo('oldprofiles', async (b, dir) => {
    const ids = await b.ev(`JSON.stringify(__allmylifeUndo.data()._check || null)`).then(JSON.parse);
    const P = (id) => b.ev(`JSON.stringify(__allmylifeUndo.data().people.find((p) => p.id === ${JSON.stringify(id)}) || null)`).then(JSON.parse);
    const zoe = await P('pzoe');
    const first = await P(ids.first);
    const second = await P(ids.second);
    expect(zoe && zoe.name === 'Zoe Lane' && zoe.cc === 'GB' && zoe.met === '1999-05', `a person in no memory did not come back from "profiles": ${JSON.stringify(zoe)}`);
    expect(first && first.rel === 'family' && first.how === 'Taught me to cook.', `a profile was not filled in from "profiles": ${JSON.stringify(first)}`);
    expect(second && second.name === 'Renamed there', `the name the older build saved should win: ${JSON.stringify(second)}`);
    expect(!(await b.ev(`'profiles' in __allmylifeUndo.data()`)), 'the timeline kept "profiles" as data of its own');
    await b.ev(`__allmylifeUndo.change((d) => { d.settings.name = 'Sample two'; })`);
    const saved = await waitSavedFile(dir, (d) => d.settings.name === 'Sample two', 'the change');
    const sz = saved.people.find((p) => p.id === 'pzoe');
    expect(sz && sz.cc === 'GB' && saved.profiles && saved.profiles.pzoe && saved.profiles.pzoe.cc === 'GB' && saved.profiles.pzoe.name === 'Zoe Lane' && !('id' in saved.profiles.pzoe), `the saved file should hold Zoe in "people" and "profiles": ${JSON.stringify({ sz, pz: saved.profiles && saved.profiles.pzoe })}`);
    expect(Object.keys(saved.profiles).length === saved.people.length && saved.profiles[ids.first].how === 'Taught me to cook.', 'the saved "profiles" does not match the people');
  }, { tweak });
}

// Someone with no memories is kept; their profile's fields are checked on load; People lists everyone
// (grouped once anyone has a relationship); + Add person; the edit form saves as you type (one Undo step);
// a profile lights up their memories (not for someone in none), lists them in date order after How you
// met, and pointing at one outlines it on the timeline; Undo in the form; deleting and Undo; Esc.
async function peopleCheck() {
  const browser = require('./browser.cjs');
  await withDemo('people', async (b, dir) => {
    const P = () => b.ev('JSON.stringify(__allmylifePeople.state())').then(JSON.parse);
    const person = (name) => b.ev(`JSON.stringify(__allmylifeUndo.data().people.find((p) => p.name === ${JSON.stringify(name)}) || null)`).then(JSON.parse);
    const filter = () => b.ev(`(() => { const s = __allmylifeOnThisDay.state(); return s.filter; })()`);
    // 1. The loader: a person in no memory stays; bad fields go, good ones are kept, an unknown one is kept as it is.
    const zoe = await person('Zoe Lane');
    expect(zoe && zoe.how === 'Next door, 1999.' && zoe.cc === 'GB' && zoe.met === '1999-05' && zoe.future === 7 && !zoe.rel && !zoe.photo && zoe.notes.length === 4000 && !('phone' in zoe), `the loader's view of a person with no memories: ${JSON.stringify(zoe)}`);
    const yan = await person('Yan Li');
    expect(yan && !yan.met && !yan.cc && yan.rel === 'teacher', `a person's bad date or country was kept: ${JSON.stringify(yan)}`);
    // 2. People opens the panel: everyone, grouped (Yan is a Teacher), Zoe with "No memories yet".
    await b.click('#peopleBtn');
    await b.waitFor(`__allmylifePeople.state().open`, 3000).catch(() => { throw new Error('People did not open its panel'); });
    let list = await b.ev(`(() => { const p = document.querySelector('#peopleWin'); return { heads: [...p.querySelectorAll('.pp-group h3 span')].map((h) => h.textContent), rows: p.querySelectorAll('[data-pp-open]').length, zoe: [...p.querySelectorAll('[data-pp-open]')].find((x) => x.textContent.includes('Zoe')).textContent, count: document.querySelector('#peopleCount').textContent, people: __allmylifeUndo.data().people.length, exp: document.querySelector('#peopleBtn').getAttribute('aria-expanded'), focus: document.activeElement && document.activeElement.matches('[data-pp-q]') }; })()`);
    expect(list.heads.join('|') === 'Teachers|Everyone else' && list.rows === list.people && +list.count === list.people && /No memories yet/.test(list.zoe) && list.focus, `the People list: ${JSON.stringify(list)}`);
    // Find: no match offers to add that name.
    await b.type('Nobody Here');
    expect(await b.ev(`!!document.querySelector('#peopleWin [data-pp-addname="Nobody Here"]') && !document.querySelector('#peopleWin [data-pp-open]')`), 'finding no one did not offer to add them');
    await b.key('Escape');
    expect((await P()).open && (await b.ev(`document.querySelectorAll('#peopleWin [data-pp-open]').length`)) === list.rows, 'Esc in the find box did not just empty it');
    // 3. + Add person: a name, then the edit form with the cursor on Relationship.
    await b.click('#peopleWin [data-pp-add]');
    await b.type('Hannah Cole');
    await b.key('Enter');
    await b.waitFor(`__allmylifePeople.state().view === 'edit'`, 3000).catch(() => { throw new Error('+ Add person did not open the new person'); });
    expect(await b.ev(`document.activeElement && document.activeElement.name === 'rel'`), 'the new person\'s form did not put the cursor on Relationship');
    await waitSavedFile(dir, (d) => d.people.some((p) => p.name === 'Hannah Cole'), 'the new person');
    expect(!(await filter()), 'opening someone in no memory lit up the timeline');
    // 4. The form saves as you type, all in one Undo step.
    const steps0 = await b.ev('__allmylifeUndo.steps().past');
    await b.ev(`(() => { const f = document.querySelector('.pp-form'); const set = (n, v) => { const el = f.querySelector('[name="' + n + '"]'); el.value = v; el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); }; set('rel', 'coworker'); set('my', '2019'); set('mm', '3'); set('how', 'A conference in Porto.'); set('phone', '+351 912 345 678'); set('email', 'hannah@example.com'); set('notes', 'Line one\\nLine two'); return 1; })()`);
    let saved = await waitSavedFile(dir, (d) => { const h = d.people.find((p) => p.name === 'Hannah Cole'); return h && h.notes === 'Line one\nLine two' && h.rel === 'coworker' && h.met === '2019-03'; }, 'the profile fields');
    expect((await b.ev('__allmylifeUndo.steps().past')) - steps0 === 1, 'editing a profile made more than one Undo step');
    // A name already taken is refused, and the old name stays.
    await b.ev(`(() => { const n = document.querySelector('.pp-form [name="pname"]'); n.value = 'Zoe Lane'; n.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await b.waitFor(`!document.querySelector('[data-pp-err]').hidden`, 2000).catch(() => { throw new Error('a name already taken was not refused'); });
    expect(!!(await person('Hannah Cole')), 'a name already taken replaced the person\'s name');
    await b.ev(`(() => { const n = document.querySelector('.pp-form [name="pname"]'); n.value = 'Hannah Cole'; n.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    // 5. Undo while the form is open puts its boxes back.
    await b.ev('__allmylifeUndo.undo(); 1');
    await b.waitFor(`!__allmylifeUndo.data().people.find((p) => p.name === 'Hannah Cole').rel && document.querySelector('.pp-form [name="rel"]').value === ''`, 3000).catch(() => { throw new Error('Undo did not put the form back'); });
    await b.ev('__allmylifeUndo.redo(); 1');
    // An unrelated change undone while the form is open (Undo replaces every object): typing still saves.
    await b.ev(`(() => { __allmylifeUndo.change((d) => { d.events[0].title += ' x'; }); __allmylifeUndo.undo(); const n = document.querySelector('.pp-form [name="notes"]'); n.value = 'After an Undo'; n.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await waitSavedFile(dir, (d) => (d.people.find((p) => p.name === 'Hannah Cole') || {}).notes === 'After an Undo', 'an edit made after an unrelated Undo');
    await b.ev(`(() => { const n = document.querySelector('.pp-form [name="notes"]'); n.value = 'Line one\\nLine two'; n.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await waitSavedFile(dir, (d) => (d.people.find((p) => p.name === 'Hannah Cole') || {}).notes === 'Line one\nLine two', 'the notes put back');
    // A profile picture and a header photo, each in its own slot; removing the header photo keeps the picture.
    const addPic = (kind, color) => b.ev(`(async () => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const x = c.getContext('2d'); x.fillStyle = '${color}'; x.fillRect(0, 0, 400, 300); const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9)); const dt = new DataTransfer(); dt.items.add(new File([blob], '${kind}.jpg', { type: 'image/jpeg' })); const inp = document.querySelector('.pp-form [data-pp-file]'); inp.dataset.kind = '${kind}'; inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await addPic('photo', '#c05030');
    await waitSavedFile(dir, (d) => { const h = d.people.find((p) => p.name === 'Hannah Cole'); return h && h.photo && !h.cover; }, 'the profile picture');
    await addPic('cover', '#3060a0');
    await waitSavedFile(dir, (d) => { const h = d.people.find((p) => p.name === 'Hannah Cole'); return h && h.photo && h.cover && h.cover.file !== h.photo.file; }, 'the header photo');
    await b.waitFor(`document.querySelector('.pp-form [data-pp-photo="cover"] [data-pp-rmphoto]') && document.querySelector('.pp-form [data-pp-photo="photo"] img')`, 3000).catch(() => { throw new Error('the form does not show both photos'); });
    await b.click('.pp-form [data-pp-photo="cover"] [data-pp-rmphoto]');
    await waitSavedFile(dir, (d) => { const h = d.people.find((p) => p.name === 'Hannah Cole'); return h && h.photo && !h.cover; }, 'the header photo removed');
    // Esc leaves the form for the profile; the profile shows the details, How you met and "No memories together yet".
    await b.ev(`document.querySelector('#pplPanel .pp-page').focus(), 1`);
    await b.key('Escape');
    await b.waitFor(`__allmylifePeople.state().view === 'profile'`, 3000).catch(() => { throw new Error('Esc did not leave the edit form'); });
    let prof = await b.ev(`(() => { const p = document.querySelector('#pplPanel'); return { name: p.querySelector('.pp-hero h2').textContent, facts: p.querySelector('.pp-hero p').textContent, dts: [...p.querySelectorAll('.pp-facts dt')].map((x) => x.textContent), mail: (p.querySelector('.pp-facts a') || {}).href, chips: [...p.querySelectorAll('[data-pp-reveal]')].map((x) => x.dataset.ppReveal), how: (p.querySelector('.pp-how') || {}).textContent, none: !!p.querySelector('.pp-none-yet'), spot: !!p.querySelector('.pp-spot img'), blur: !!p.querySelector('.pp-cover.blur') }; })()`);
    expect(prof.name === 'Hannah Cole' && /^Coworker.*Met Mar 2019/.test(prof.facts) && prof.dts.join() === 'Phone,Email,Notes' && prof.mail === 'mailto:hannah@example.com' && prof.chips.join() === 'photo,country' && prof.spot && prof.blur && /How you met.*A conference in Porto\./.test(prof.how) && prof.none, `Hannah's profile: ${JSON.stringify(prof)}`);
    // Editing someone keeps a field a newer version wrote (Zoe's "future").
    await b.click('#pplPanel [data-pp-close]');
    await b.ev(`[...document.querySelectorAll('#peopleWin [data-pp-open]')].find((x) => x.textContent.includes('Zoe')).click(), 1`);
    await b.click('#pplPanel [data-pp-edit]');
    await b.ev(`(() => { const n = document.querySelector('.pp-form [name="how"]'); n.value = 'Next door, from 1999.'; n.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await waitSavedFile(dir, (d) => { const z = d.people.find((p) => p.name === 'Zoe Lane'); return z && z.how === 'Next door, from 1999.'; }, 'Zoe\'s edit');
    expect((await person('Zoe Lane')).future === 7, 'editing a person dropped a field a newer version wrote');
    await b.click('#pplPanel .pp-bar [data-pp-done]');
    await b.waitFor(`__allmylifePeople.state().view === 'profile'`, 3000).catch(() => { throw new Error('Done did not leave Zoe\'s form'); });
    // 6. Someone with memories: lit up, in date order, pointing at one outlines it on the timeline.
    await b.click('#pplPanel [data-pp-close]');
    await b.ev(`[...document.querySelectorAll('#peopleWin [data-pp-open]')].find((x) => x.textContent.includes('Chidinma')).click(), 1`);
    expect(!(await filter()), 'looking at someone in the People window lit up the timeline under it');
    await b.click('#pplPanel [data-pp-showtl]');
    const pid = (await P()).id;
    expect((await filter()) === `person:${pid}`, `a profile did not light up their memories (${await filter()})`);
    const story = await b.ev(`(() => { const d = __allmylifeUndo.data(); const want = d.events.filter((e) => (e.people || []).includes('${pid}') || (e.posts || []).some((p) => (p.people || []).includes('${pid}'))).length; const ids = [...document.querySelectorAll('#pplPanel [data-pp-hover]')].map((x) => x.dataset.ppHover); const starts = ids.map((id) => d.events.find((e) => e.id === id).start || '9999'); return { want, n: ids.length, sorted: starts.every((s, i) => !i || starts[i - 1] <= s), first: ids[0] }; })()`);
    expect(story.n === story.want && story.n > 1 && story.sorted, `the story lists ${JSON.stringify(story)}`);
    const before = await b.ev(`(() => { const el = document.querySelector('#lanes [data-ev="${story.first}"], #lanes [data-evs~="${story.first}"]'); return el ? el.outerHTML : ''; })()`);
    await b.ev(`document.querySelector('#pplPanel [data-pp-hover="${story.first}"]').scrollIntoView({ block: 'nearest' }), 1`);
    await b.hover(`#pplPanel [data-pp-hover="${story.first}"]`); // the mouse itself: left on Back, a late event there took the outline away again
    await b.waitFor(`__allmylifePeople.state().ring === '${story.first}'`, 2000).catch(() => { throw new Error('pointing at a memory in the story did not outline it'); });
    await browser.sleep(150); // the next frame draws it
    const after = await b.ev(`(() => { const el = document.querySelector('#lanes [data-ev="${story.first}"], #lanes [data-evs~="${story.first}"]'); return el ? el.outerHTML : ''; })()`);
    expect(before && after && before !== after, 'the pointed-at memory is not outlined on the timeline ' + JSON.stringify([story.first, before.slice(0, 300), after.slice(0, 300)]));
    // 7. Esc closes the panel; the highlight stays (the next Esc clears it).
    await b.ev(`document.querySelector('#pplPanel .pp-page').focus(), 1`);
    await b.key('Escape');
    expect(!(await P()).open && (await P()).ring === null && (await filter()) === `person:${pid}`, 'Esc did not close People, or took the highlight or the outline with it');
    await b.key('Escape');
    expect(!(await filter()), 'the second Esc did not clear the highlight');
    // 8. Deleting someone takes them off their memories; Undo brings both back.
    await b.click('#peopleBtn');
    await b.ev(`[...document.querySelectorAll('#peopleWin [data-pp-open]')].find((x) => x.textContent.includes('Chidinma')).click(), 1`);
    await b.click('#pplPanel [data-pp-edit]');
    await b.ev(`document.querySelector('#pplPanel [data-pp-del]').scrollIntoView({ block: 'center' }), 1`);
    await b.click('#pplPanel [data-pp-del]');
    await b.waitFor(`/Delete Chidinma/.test(document.querySelector('#modalCard').textContent)`, 3000).catch(() => { throw new Error('Delete person asked nothing'); });
    await b.click('#modal [data-yes]');
    saved = await waitSavedFile(dir, (d) => !d.people.some((p) => p.id === pid) && !d.events.some((e) => (e.people || []).includes(pid)), 'the deleted person');
    expect((await P()).view === 'list' && /Deleted Chidinma/.test(await toastText(b)), `after Delete person: ${JSON.stringify(await P())} / ${await toastText(b)}`);
    await b.ev('__allmylifeUndo.undo(); 1');
    await waitSavedFile(dir, (d) => d.people.some((p) => p.id === pid) && d.events.filter((e) => (e.people || []).includes(pid)).length === story.want, 'the person and their memories back after Undo');
    // Delete typed in a People box never removes the memory selected on the timeline.
    const n0 = await memoryCount(b);
    await b.click('#lensBar [data-area="time"]');
    await b.click('#lanes [data-ev] .shape'); // a memory selected, its card open
    await b.waitFor(`document.querySelector('#popover .ev-card')`, 3000).catch(() => { throw new Error('clicking a memory did not open its card'); });
    await b.ev(`(document.querySelector('#peopleBtn').click(), 1)`); // (the card dims the page: a mouse click would only close it)
    await b.waitFor(`document.querySelector('#peopleWin [data-pp-q]')`, 3000);
    const diag = await b.ev(`(() => { const q = document.querySelector('#peopleWin [data-pp-q]'); q.focus(); q.value = 'ab'; return document.activeElement === q; })()`);
    expect(diag, 'the People find box could not take the keyboard with a card open');
    await b.key('Delete');
    await b.key('Backspace');
    expect((await memoryCount(b)) === n0, 'Delete in the People find box removed a memory');
    // Picked memories (Shift + click) and the keyboard on a person in the panel: Delete never removes them there.
    await b.ev(`(() => { const q = document.querySelector('#peopleWin [data-pp-q]'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    const picks = await b.ev(`__allmylifeUndo.data().events.slice(0, 2).map((e) => e.id)`);
    await b.ev(`__allmylifeOnThisDay.multi(${JSON.stringify(picks)}); document.querySelector('#popover [data-close]')?.click(); 1`);
    const onRow = await b.ev(`(() => { const r = document.querySelector('#peopleWin [data-pp-open]'); if (!r) return 'no row'; r.focus(); return document.activeElement === r && document.querySelector('#popover').hidden ? 'ok' : 'focus ' + (document.activeElement && document.activeElement.outerHTML.slice(0, 60)); })()`);
    expect(onRow === 'ok', `the keyboard could not rest on a person in People: ${onRow}`);
    await b.key('Delete');
    await b.key('Backspace');
    expect((await memoryCount(b)) === n0 && (await b.ev(`${JSON.stringify(picks)}.every((id) => __allmylifeUndo.data().events.some((e) => e.id === id))`)), 'Delete with the keyboard in People removed the picked memories');
    await b.ev(`__allmylifeOnThisDay.multi([]); 1`);
    // 9. Other panels take the slot: On this day closes People.
    await b.ev(`__allmylifeOnThisDay.open(); 1`);
    expect(!(await P()).open, 'On this day did not close People');
    // Saving and opening again keeps every field (a reload).
    await b.ev('location.reload(), 1');
    await b.waitFor(`window.__allmylifeUndo && document.querySelectorAll('#lanes [data-ev]').length > 5`, 10000);
    const h = await person('Hannah Cole');
    expect(h && h.rel === 'coworker' && h.met === '2019-03' && h.email === 'hannah@example.com' && h.phone === '+351 912 345 678', `Hannah after a reload: ${JSON.stringify(h)}`);
  }, {
    tweak: (d) => {
      d.people.push(
        { id: 'pz', name: 'Zoe Lane', rel: 'enemy', met: '1999-05', cc: 'gb', how: '  Next door, 1999.  ', phone: '   ', notes: 'x'.repeat(5000), photo: { file: '../evil.jpg', thumb: 'x' }, future: 7 },
        { id: 'py', name: 'Yan Li', rel: 'teacher', met: '1700', cc: 'Spain' },
      );
    },
  });
}

// ---------- Scrubber ----------
// Dragging along the date ruler: the line and card follow the pointer (no panning), the age, the
// country lived in (and a visit), one post from that month (a picture first, then words, then your
// own memories with photos, then the nearest month within a year), Another post, the keyboard, Esc,
// the ⋯ menu, opening the post, never past today, never a save or an Undo step, and its speed.
function scrubSeed(d) {
  const ev = (id, layerId, title, start, extra = {}) => ({ id, layerId, title, start, end: '', photos: [], links: [], notes: '', ...extra });
  const ph = (id) => ({ id, file: `scrub${id}.jpg`, thumb: `scrub${id}.thumb.jpg`, w: 400, h: 300 }); // names only: no file is needed
  const day = (id, layerId, kind, date, posts, media = {}) => ev(id, layerId, `A day from ${kind}`, date, { source: { kind, part: 'posts', day: date }, posts, ...media });
  d.settings.photoPosts = true; // posts with pictures already sit on the photos layer (no start-up move)
  d.layers.push({ id: 'l_ig', name: 'Instagram photos', color: '#c13584', kind: 'moment' });
  d.layers.push({ id: 'l_fbp', name: 'Facebook posts', color: '#6b7fd7', kind: 'moment' });
  d.layers.push({ id: 'l_hid', name: 'Hidden things', color: '#888888', kind: 'moment', hidden: true });
  d.events.push(
    // March 2013: three posts with photos (on two days) and one with words only.
    day('s_ig1', 'l_ig', 'instagram', '2013-02-28', [{ id: 'sp1', time: '2013-02-28T14:00:00', text: 'First proper spring day on Peckham Rye.', photos: ['sph1'] }], { photos: [ph('sph1')] }),
    day('s_ig2', 'l_ig', 'instagram', '2013-03-09', [{ id: 'sp2', time: '2013-03-09T10:00:00', text: 'Market morning', photos: ['sph2'] }, { id: 'sp3', time: '2013-03-09T18:00:00', text: 'Dinner at Tobi’s', photos: ['sph3'] }], { photos: [ph('sph2'), ph('sph3')] }),
    day('s_ig3', 'l_ig', 'instagram', '2013-03-22', [{ id: 'sp4', time: '2013-03-22T12:00:00', text: 'Reading at the library', photos: ['sph4'] }], { photos: [ph('sph4')] }),
    day('s_fb1', 'l_fbp', 'facebook', '2013-03-15', [{ id: 'sp5', time: '2013-03-15T09:00:00', text: 'Words only in March' }]),
    // June 2014: words only.
    day('s_fb2', 'l_fbp', 'facebook', '2014-06-11', [{ id: 'sp6', time: '2014-06-11T09:00:00', text: 'World Cup starts tomorrow' }]),
    // July 2012: a video.
    day('s_vid', 'l_ig', 'instagram', '2012-07-04', [{ id: 'sp7', time: '2012-07-04T20:00:00', text: 'Fireworks', videos: ['sv1'] }], { videos: [{ id: 'sv1', file: 'scrubsv1.mp4', poster: 'scrubsv1.thumb.jpg', dur: 42, w: 640, h: 360 }] }),
    // August 2016: no posts, one of your own memories with a photo (and a long period with photos, which never counts).
    ev('s_own', 'l_hobby', 'Pottery class open day', '2016-08-20', { photos: [ph('sph9')], cover: 'sph9' }),
    ev('s_long', 'l_hobby', 'Summer of pottery', '2016-06-01', { end: '2016-09-30', photos: [ph('sph10')] }),
    // May 2011: a post on a hidden layer only.
    day('s_hid', 'l_hid', 'facebook', '2011-05-05', [{ id: 'sp8', time: '2011-05-05T09:00:00', text: 'Hidden post', photos: ['sph11'] }], { photos: [ph('sph11')] }),
  );
}
async function scrubCheck() {
  await withDemo('scrub', async (b, dir) => {
    const st = () => b.ev('__allmylifeScrub.state()');
    const open = async (date) => { await b.ev(`__allmylifeScrub.open(${JSON.stringify(date)}); 1`); return st(); };
    await b.ev('__allmylifeUndo.save()');
    const steps0 = await b.ev('__allmylifeUndo.steps().past');
    const stamp0 = await b.ev('__allmylifeUndo.data().updatedAt');

    // 1. A real drag along the ruler scrubs: the line ends where the mouse let go, and the view stays put.
    const x2010 = (await open('2010-01-01')).x;
    await b.ev('__allmylifeScrub.close(); 1');
    const r = await b.ev(`(() => { const a = document.querySelector('#axisWrap').getBoundingClientRect(); const t = document.querySelector('#timeline').getBoundingClientRect(); return { y: a.top + 20, x1: a.left + a.width * 0.35, x2: a.left + a.width * 0.6, tl: t.left }; })()`);
    await b.drag({ x: r.x1, y: r.y }, { x: r.x2, y: r.y });
    let s = await st();
    expect(s.open, 'dragging along the ruler did not open the scrubber');
    expect(Math.abs(s.x - (r.x2 - r.tl)) < 2, `the line sits at ${s.x}, not where the mouse let go (${r.x2 - r.tl})`);
    expect(Math.abs((await b.ev(`(__allmylifeScrub.to('2010-01-01'), __allmylifeScrub.state().x)`)) - x2010) < 1, 'dragging along the ruler also moved the timeline');
    expect(!(await b.ev(`document.body.classList.contains('scrubbing')`)), 'the page still looks mid-scrub after letting go');
    // A quick flick: let go before the next frame, and the line still ends where the mouse let go.
    const flick = await b.ev(`(() => {
      const k = document.querySelector('#scrubKnob').getBoundingClientRect();
      const x0 = k.left + k.width / 2;
      const x1 = ${r.x1};
      document.querySelector('#scrubKnob').dispatchEvent(new PointerEvent('pointerdown', { clientX: x0, clientY: k.top + k.height / 2, button: 0, buttons: 1, pointerType: 'mouse', bubbles: true }));
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: x1, clientY: k.top + k.height / 2, button: 0, buttons: 0, pointerType: 'mouse', bubbles: true }));
      return __allmylifeScrub.state().x;
    })()`);
    expect(Math.abs(flick - (r.x1 - r.tl)) < 2, `after a quick flick the line sits at ${flick}, not where the mouse let go (${r.x1 - r.tl})`);
    const card = await b.ev(`(() => { const c = document.querySelector('#scrubCard').getBoundingClientRect(); const t = document.querySelector('#timeline').getBoundingClientRect(); return { l: c.left - t.left, r: c.right - t.left, w: t.width, top: c.top, bottom: c.bottom, h: innerHeight }; })()`);
    expect(card.l >= 0 && card.r <= card.w && card.bottom <= card.h, `the card is off the timeline: ${JSON.stringify(card)}`);

    // 2. Age, date, country, and a post with a picture from that month; the same pick while you stay in it.
    s = await open('2013-03-02');
    expect(/Age\s*22/.test(s.text) && /2 March 2013/.test(s.text), `2 March 2013 reads: ${s.text}`);
    expect(/United Kingdom/.test(s.text) && /since Sep 2008/.test(s.text), `2 March 2013 should be in the United Kingdom since Sep 2008: ${s.text}`);
    expect(s.pick && ['sp2', 'sp3', 'sp4'].includes(s.pick.post) && s.pick.n === 3 && !s.pick.near, `March 2013 should pick one of its 3 posts with pictures: ${JSON.stringify(s.pick)}`);
    expect(await b.ev(`!!document.querySelector('#scrubCard .scrub-media img') && !!document.querySelector('#scrubCard .scrub-flag svg')`), 'the card shows no photo or no flag');
    const first = s.pick.post;
    expect((await b.ev(`(__allmylifeScrub.to('2013-03-28'), __allmylifeScrub.state().pick.post)`)) === first, 'the post changed while staying in the same month');
    await b.click('#scrubCard [data-scrub-next]');
    s = await st();
    expect(s.pick.post !== first && s.pick.n === 3, `Another post kept ${first}`);
    expect(/of 3 · From March 2013/.test(s.text), `the count line reads: ${s.text}`);
    // A visit inside a longer stay; before birth; words only; your own memory; the nearest month; nothing.
    s = await open('2015-04-10');
    expect(/Visiting\s*Japan/.test(s.text) && /United Kingdom/.test(s.text), `10 April 2015 (a trip to Japan) reads: ${s.text}`);
    s = await open('1989-06-01');
    expect(/Before you were born/.test(s.text), `before the birthday the card reads: ${s.text}`);
    s = await open('2014-06-20');
    expect(s.pick && s.pick.post === 'sp6' && !(await b.ev(`!!document.querySelector('#scrubCard .scrub-media')`)), `June 2014 should show its words-only post: ${JSON.stringify(s.pick)}`);
    s = await open('2012-07-10');
    expect(s.pick && s.pick.post === 'sp7' && (await b.ev(`!!document.querySelector('#scrubCard .scrub-play')`)), 'July 2012 should show the video with its play mark');
    s = await open('2016-08-02');
    expect(s.pick && s.pick.own && s.pick.id === 's_own', `August 2016 should fall back to your own memory with a photo: ${JSON.stringify(s.pick)}`);
    s = await open('2013-05-02');
    expect(s.pick && s.pick.near && /Nearest: March 2013/.test(s.text), `May 2013 should offer the nearest month: ${s.text}`);
    s = await open('1995-06-01');
    expect(!s.pick && /Nothing posted within a year/.test(s.text), `1995 should have nothing: ${s.text}`);
    s = await open('2011-05-10');
    expect(!s.pick || s.pick.id !== 's_hid', 'a post on a hidden layer was picked');
    // Never past today.
    s = await open('2040-01-01');
    const today = await b.ev(`(() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })()`);
    expect(s.date === today, `scrubbing into the future stopped on ${s.date}, not today (${today})`);

    // 3. Keyboard: the knob is a slider (← → a month, Shift a year), Esc and × close it.
    await open('2013-03-02');
    await b.ev(`document.querySelector('#scrubKnob').focus(); 1`);
    await b.key('ArrowRight');
    expect((await st()).date === '2013-04-02', `→ on the knob went to ${(await st()).date}`);
    await b.key('ArrowLeft', { shift: true });
    expect((await st()).date === '2012-04-02', `Shift + ← on the knob went to ${(await st()).date}`);
    const vt = await b.ev(`document.querySelector('#scrubKnob').getAttribute('aria-valuetext')`);
    expect(/Age 22/.test(vt) && /2 April 2012/.test(vt), `the knob reads out "${vt}"`);
    // A step keeps the day, or lands on the last day of a shorter month (never the 28th of every month).
    for (const [from, key, shift, want] of [['2013-12-31', 'ArrowRight', true, '2014-12-31'], ['2013-01-31', 'ArrowRight', false, '2013-02-28'], ['2012-01-31', 'ArrowRight', false, '2012-02-29'], ['2013-05-31', 'ArrowLeft', false, '2013-04-30'], ['2012-02-29', 'PageDown', false, '2013-02-28']]) {
      await open(from);
      await b.ev(`document.querySelector('#scrubKnob').focus(); 1`);
      await b.key(key, shift ? { shift: true } : {});
      const got = (await st()).date;
      expect(got === want, `${shift ? 'Shift + ' : ''}${key} on the knob from ${from} went to ${got}, not ${want}`);
    }
    await b.key('Escape');
    expect(!(await st()).open && (await b.ev(`document.querySelector('#scrub').hidden`)), 'Esc did not close the scrubber');
    await open('2013-03-20');
    await b.click('#scrubCard [data-scrub-close]');
    expect(!(await st()).open, '× did not close the scrubber');
    // A press anywhere outside the card closes it too, and only closes it (no new memory form there).
    await open('2013-03-20');
    const outside = await b.ev(`(() => { const r = document.querySelector('#lanesWrap').getBoundingClientRect(); const c = document.querySelector('#scrubCard').getBoundingClientRect(); return { x: c.left > r.left + r.width / 2 ? r.left + 260 : r.right - 40, y: r.bottom - 12 }; })()`);
    await b.click(outside);
    expect(!(await st()).open, 'a click outside the scrub card did not close it');
    expect(await b.ev(`document.querySelector('#popover').hidden`), 'the click that closed the scrubber also opened something');

    // 4. Opening the post opens its day in the day sheet.
    await open('2014-06-20');
    await b.click('#scrubCard [data-scrub-open]');
    await b.waitFor(`!document.querySelector('#daySheet').hidden`, 3000).catch(() => { throw new Error('opening the post did not open its day'); });
    expect(!(await st()).open, 'the scrubber stayed open over the day sheet');
    await b.key('Escape');

    // 5. Read-only: nothing above saved or added an Undo step.
    await b.ev('__allmylifeUndo.save()');
    expect((await b.ev('__allmylifeUndo.steps().past')) === steps0 && (await b.ev('__allmylifeUndo.data().updatedAt')) === stamp0, 'scrubbing saved the timeline or added an Undo step');

    // Pictures of the card in each state (npm test -- --only scrub --shots <folder>), with made-up photos.
    if (SHOTS) {
      const jpg = path.join(__dirname, 'fixtures', 'facebook-html', 'your_activity_across_facebook', 'posts', 'media', 'Lagosweekend_k3J9aQ', '53400011_10150000000000101.jpg');
      fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
      for (const n of ['sph1', 'sph2', 'sph3', 'sph4', 'sph9', 'sv1']) fs.copyFileSync(jpg, path.join(dir, 'photos', `scrub${n}.thumb.jpg`));
      const shotAt = async (name, date) => { await b.ev(`(__allmylifeScrub.close(), __allmylifeScrub.open(${JSON.stringify(date)}), 1)`); await b.ev('new Promise((r) => setTimeout(r, 300))'); await b.shot(path.join(SHOTS, `scrub-${name}.png`)); };
      await b.ev(`(__allmylifeUndo.change((d) => { d.settings.theme = 'dark'; }, 'Theme'), 1)`);
      await shotAt('01-photo', '2013-03-02');
      await shotAt('02-video', '2012-07-10');
      await shotAt('03-words', '2014-06-20');
      await shotAt('04-own', '2016-08-02');
      await shotAt('05-nothing', '1995-06-01');
      await shotAt('06-visit', '2015-04-10');
      await shotAt('07-before-birth', '1990-01-20');
      await shotAt('08-flipped', '2025-06-01');
      await b.ev(`(__allmylifeUndo.change((d) => { d.settings.theme = 'light'; }, 'Theme'), 1)`);
      await shotAt('09-light', '2013-03-02');
      await b.setSize(900, 620);
      await shotAt('10-small', '2013-03-02');
      await b.setSize(1400, 900);
      await b.ev('__allmylifeScrub.close(); 1');
    }

    // 6. Speed: 6,000 imported days; moving the line across months stays quick.
    await b.ev(`__allmylifeUndo.change((d) => { for (let i = 0; i < 6000; i++) { const t = new Date(Date.UTC(2009, 0, 1) + i * 86400000); const day = t.toISOString().slice(0, 10); d.events.push({ id: 'many' + i, layerId: 'l_ig', title: 'Day', start: day, end: '', photos: [{ id: 'm' + i, file: 'many' + (100000 + i) + '.jpg', thumb: 'many' + (100000 + i) + '.thumb.jpg', w: 4, h: 3 }], links: [], notes: '', source: { kind: 'instagram', part: 'posts', day }, posts: [{ id: 'p1', time: day + 'T10:00:00', text: 'Post ' + i, photos: ['m' + i] }] }); } }, 'Add many'); 1`);
    const ms = await b.ev(`(() => { __allmylifeScrub.open('2009-01-01'); const t0 = performance.now(); for (let i = 0; i < 120; i++) __allmylifeScrub.to(new Date(Date.UTC(2009, i, 15)).toISOString().slice(0, 10)); return (performance.now() - t0) / 120; })()`);
    expect(ms < 15, `moving the line to a new month took ${ms.toFixed(1)} ms with 6,000 imported days`);
  }, { tweak: scrubSeed, allowErrors: false });
}


// Your map's drawer (Direction C, "film strip"): the places as chips; a place's memories as cards in
// date order under a year axis with a band over the cards in view; the photo callout on the pin;
// keys; Show on the timeline (a place highlight); the scope keeping the place; See on map from a card.
async function mapCheck() {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const NAMES = ['mapsamp1', 'mapsamp2', 'mapsamp3', 'mapsamp4'];
  // Photos on four Lisbon memories (e14 Alfama flat, e46 Sintra 30th, e54 market, e74 moving day).
  const tweak = (d) => {
    const give = { e14: [0], e46: [1, 2], e54: [3], e74: [0, 3] };
    for (const ev of d.events) if (give[ev.id]) ev.photos = give[ev.id].map((n, i) => ({ id: `mp${ev.id}${i}`, file: `${NAMES[n]}.png`, thumb: `${NAMES[n]}.thumb.png`, w: 1, h: 1 }));    // One more Lisbon memory has only a video: its card and the callout show the video's still.
    const vid = d.events.find((ev) => !give[ev.id] && ev.place && /Lisbon/.test(ev.place.name || '') && !(ev.photos || []).length);
    if (vid) vid.videos = [{ id: 'mpvid1', file: 'mapvid01.mp4', poster: 'mapsamp2.thumb.png', w: 1, h: 1, dur: 5 }];
  };
  const browser = require('./browser.cjs');
  await withDemo('map', async (b, dir) => {
    fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
    for (const n of NAMES) for (const f of [`${n}.png`, `${n}.thumb.png`]) fs.writeFileSync(path.join(dir, 'photos', f), PNG);
    const openMapNow = async () => {
      await b.ev(`document.querySelector('#mapWin [data-close]')?.click(); document.querySelector('#mapBtn').click(); 1`);
      await b.waitFor(`document.querySelector('.map-drawer .md-place')`, 8000).catch(() => { throw new Error('Your map did not open with its drawer'); });
      await browser.sleep(300);
    };
    await openMapNow();
    // 1. The places: one chip per pin (a town, Hackney is in London), biggest first, short names (the flag says the country), nothing at the side.
    const places = await b.ev(`(() => { const d = document.querySelector('.map-drawer'); return { total: document.querySelector('[data-map-total]').textContent, chips: [...d.querySelectorAll('.md-place')].map((c) => c.querySelector('span').textContent + '|' + c.querySelector('small').textContent), pins: document.querySelectorAll('.m-pin').length, side: !document.querySelector('.map-place').hidden, callout: document.querySelector('.map-callout').hidden }; })()`);
    expect(/^\d+ places$/.test(places.total) && places.chips.length === places.pins && !places.side && places.callout, `the map should open on the places: ${JSON.stringify(places)}`);
    expect(places.chips[0] === 'London|22' && places.chips[1] === 'Lisbon|20', `the first place chips should be "London 22" and "Lisbon 20" (short names, biggest first), not ${places.chips.slice(0, 2)}`);
    const LISBON = `.md-place[data-key="${await b.ev(`document.querySelectorAll('.md-place[data-key]')[1].dataset.key`)}"]`;
    // A real mouse click on a pin picks its place (the map holds the pointer while it's down).
    const london = await b.ev(`document.querySelector('.md-place[data-key]').dataset.key`);
    await b.click(`.m-pin[data-pin="${london}"] .m-dot`);
    await browser.sleep(300);
    const byPin = await b.ev(`({ open: !document.querySelector('.map-place').hidden, h: document.querySelector('.md-head h3').textContent.trim() })`);
    expect(byPin.open && byPin.h === 'London', `clicking the London pin did not show its memories: ${JSON.stringify(byPin)}`);
    await b.click('[data-back]');
    // 2. Pick Lisbon: its memories as cards in date order, a mark per dated memory, the callout on the pin.
    await b.click(LISBON);
    await browser.sleep(400);
    const st = await b.ev(`(() => {
      const d = __allmylifeUndo.data();
      const ids = [...document.querySelectorAll('.md-card')].map((c) => c.dataset.ev);
      const starts = ids.map((id) => d.events.find((e) => e.id === id).start);
      const sorted = starts.every((s, i) => !i || (s || '9999') >= (starts[i - 1] || '0000'));
      const co = document.querySelector('.map-callout').getBoundingClientRect();
      const pin = document.querySelector('.m-pin.on .m-dot').getBoundingClientRect();
      const stage = document.querySelector('.map-stage').getBoundingClientRect();
      return { h: document.querySelector('.md-head h3').textContent.trim(), sub: document.querySelector('.md-sub').textContent, n: ids.length, sorted,
        marks: document.querySelectorAll('.md-axis [data-mark]').length, imgs: document.querySelectorAll('.md-card img').length, icons: document.querySelectorAll('.md-card .md-icon').length,
        label: document.querySelector('.mc-label').textContent, photos: document.querySelectorAll('.mc-photos img').length,
        above: co.bottom <= pin.top + 1, inside: co.left >= stage.left && co.right <= stage.right && co.top >= stage.top,
        focus: document.activeElement && document.activeElement.className };
    })()`);
    expect(st.h === 'Lisbon' && st.sub === '20 memories · 2018 to now', `the Lisbon head says "${st.h}" / "${st.sub}"`);
    expect(st.n === 20 && st.sorted && st.marks === 20, `Lisbon should show 20 cards in date order with 20 marks: ${JSON.stringify(st)}`);
    expect(st.imgs === 5 && st.icons === 15, `cards with a photo show it and the rest their layer's icon: ${st.imgs} photos, ${st.icons} icons`);
    expect(st.label === 'Lisbon · 20' && st.photos === 3 && st.above && st.inside, `the pin's callout: ${JSON.stringify(st)}`);
    expect(!/md-card/.test(st.focus || ''), 'a mouse click on a place moved the keyboard into its cards');
    // 3. Hovering a card lights its mark; the wheel and the axis move the cards, and the band follows.
    await b.hover('.md-card:nth-child(3)');
    const hot = await b.ev(`(() => { const c = document.querySelector('.md-card:nth-child(3)'); const m = document.querySelector('.md-axis .hot'); return m && m.dataset.mark === c.dataset.ev; })()`);
    expect(hot, "hovering a card did not light up its mark on the axis");
    const band = () => b.ev(`(() => { const s = document.querySelector('.md-strip'); return { left: parseFloat(document.querySelector('.md-band').style.left), scroll: s.scrollTop, end: s.scrollTop + s.clientHeight >= s.scrollHeight - 1 }; })()`);
    const b0 = await band();
    await b.ev(`(document.querySelector('.md-strip').scrollTop = 500, 1)`);
    await browser.sleep(400);
    const b1 = await band();
    expect(b0.scroll === 0 && b1.scroll > 100 && b1.left > b0.left, `scrolling the cards should move the band: ${JSON.stringify([b0, b1])}`);
    const ax = await b.ev(`(() => { const r = document.querySelector('.md-axis').getBoundingClientRect(); return { x: r.right - 3, y: r.top + 6 }; })()`);
    await b.click(ax);
    await browser.sleep(900);
    const b2 = await band();
    expect(b2.scroll > b1.scroll && b2.end, `a click at the end of the axis should bring the latest memories into view: ${JSON.stringify([b1, b2])}`);
    // In the middle of the years: what starts around then, though two memories from before are still going on.
    const mid = await b.ev(`(() => { const r = document.querySelector('.md-axis').getBoundingClientRect(); const y = new Date().getFullYear(); const t0 = Date.UTC(2018, 0, 1); return { x: r.left + ((Date.UTC(2022, 2, 10) - t0) / (Date.UTC(y + 1, 0, 1) - t0)) * r.width, y: r.top + 6 }; })()`);
    await b.click(mid);
    await browser.sleep(900);
    const essay = await b.ev(`(() => { const s = document.querySelector('.md-strip').getBoundingClientRect(); const c = [...document.querySelectorAll('.md-card')].find((x) => /essay collection/.test(x.innerText)).getBoundingClientRect(); return c.top >= s.top - 1 && c.bottom <= s.bottom + 1; })()`);
    expect(essay, 'a click on March 2022 did not bring the memory of that month into view');
    // 4. Keys: → to the next card, ↓ to the one under it.
    await b.ev(`document.querySelector('.md-card:nth-child(2)').focus(); 1`);
    const at = () => b.ev(`[...document.querySelectorAll('.md-card')].indexOf(document.activeElement)`);
    await b.key('ArrowRight');
    const k = await at();
    await b.key('ArrowDown');
    expect(k === 2 && (await at()) === 4, `→ then ↓ on the second card should go to the third and the fifth, went to ${k} and ${await at()}`);
    // 5. The callout stays on its pin while the map zooms.
    const z = await b.ev(`(() => { const s = document.querySelector('.map-svg').getBoundingClientRect(); return { x: s.left + s.width / 2, y: s.top + s.height / 2 }; })()`);
    await b.ev(`document.querySelector('.map-svg').dispatchEvent(new WheelEvent('wheel', { deltaY: 200, clientX: ${z.x}, clientY: ${z.y}, bubbles: true, cancelable: true })); 1`);
    await browser.sleep(200);
    const still = await b.ev(`(() => { const co = document.querySelector('.map-callout'); const r = co.getBoundingClientRect(); const pin = document.querySelector('.m-pin.on .m-dot').getBoundingClientRect(); const tail = parseFloat(co.style.getPropertyValue('--tail')); return co.style.visibility === 'hidden' || Math.abs(r.left + tail - (pin.left + pin.width / 2)) < 3; })()`);
    expect(still, 'the callout did not follow its pin when the map zoomed');
    // 6. The scope: Lisbon stays picked under "Layer: Work" (3 memories there); a chapter without it goes back to the places.
    const scopeTo = (label) => b.ev(`(() => { const s = document.querySelector('.map-scope'); const o = [...s.options].find((x) => x.textContent === ${JSON.stringify(label)}); if (!o) return 'missing'; s.value = o.value; s.dispatchEvent(new Event('change')); return (document.querySelector('.map-place').hidden ? 'places' : 'place') + '|' + (document.querySelector('.md-sub') || {}).textContent; })()`);
    const work = await scopeTo('Layer: Work');
    expect(/^place\|/.test(work) && work.includes('3 memories'), `Lisbon should stay picked under Layer: Work with 3 memories: ${work}`);
    const back = await scopeTo('Your whole life');
    expect(/^place\|/.test(back) && back.includes('20 memories'), `back to the whole life, Lisbon should show 20 again: ${back}`);
    // 7. Show on the timeline: the map closes and the timeline highlights Lisbon's memories.
    await b.click('[data-show-tl]');
    await browser.sleep(500);
    const fb = await b.ev(`({ modal: document.querySelector('#mapWin').hidden, bar: document.querySelector('#filterBar').hidden ? '' : document.querySelector('#filterBar').textContent })`);
    expect(fb.modal && fb.bar.includes('Lisbon') && fb.bar.includes('20 memories here'), `Show on the timeline: ${JSON.stringify(fb)}`);
    await b.click('#filterBar [data-fb="clear"]');
    // 7b. Under "Layer: Work", Show on the timeline lights up only Lisbon's Work memories.
    await openMapNow();
    await b.click(LISBON);
    await browser.sleep(300);
    await scopeTo('Layer: Work');
    await b.click('[data-show-tl]');
    await browser.sleep(500);
    const fbWork = await b.ev(`({ bar: document.querySelector('#filterBar').hidden ? '' : document.querySelector('#filterBar').textContent, lit: [...document.querySelectorAll('#lanes [data-ev]')].filter((el) => !el.classList.contains('dim')).length })`);
    expect(fbWork.bar.includes('Lisbon · Layer: Work') && fbWork.bar.includes('3 memories here'), `Show on the timeline under Layer: Work: ${JSON.stringify(fbWork)}`);
    // 7c. The same place again under the whole life replaces the scoped highlight (it doesn't stay, or turn off).
    await openMapNow();
    await b.click(LISBON);
    await browser.sleep(300);
    await scopeTo('Your whole life');
    await b.click('[data-show-tl]');
    await browser.sleep(500);
    const fbAll = await b.ev(`document.querySelector('#filterBar').hidden ? '' : document.querySelector('#filterBar').textContent`);
    expect(fbAll.includes('Lisbon') && !fbAll.includes('Layer: Work') && fbAll.includes('20 memories here'), `Show on the timeline again under the whole life: ${fbAll}`);
    await b.click('#filterBar [data-fb="clear"]');
    // 8. See on map from a memory's card: its place is picked and its card marked in view.
    await b.ev(`(async () => { const s = document.querySelector('#search'); s.focus(); s.value = 'Surprise 30th'; s.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((r) => setTimeout(r, 500)); document.querySelector('#searchResults button[data-id="e46"]').click(); return 1; })()`);
    await b.waitFor(`document.querySelector('#popover [data-place]')`, 4000).catch(() => { throw new Error('the card of e46 did not open with its place'); });
    await b.ev(`document.querySelector('#popover [data-place]').click(); 1`); // the card's dim layer is still fading in
    await b.waitFor(`document.querySelector('.md-card.on')`, 8000).catch(() => { throw new Error('See on map did not mark the memory in the drawer'); });
    await browser.sleep(300);
    const seen = await b.ev(`(() => { const c = document.querySelector('.md-card.on'); const s = document.querySelector('.md-strip').getBoundingClientRect(); const r = c.getBoundingClientRect(); return { id: c.dataset.ev, h: document.querySelector('.md-head h3').textContent.trim(), inView: r.top >= s.top - 1 && r.bottom <= s.bottom + 1 }; })()`);
    expect(seen.id === 'e46' && seen.h === 'Lisbon' && seen.inView, `See on map: ${JSON.stringify(seen)}`);
    // 9. All places goes back, with the keyboard on Lisbon's chip.
    await b.click('[data-back]');
    const chip = await b.ev(`document.activeElement && document.activeElement.matches('.md-place') ? document.activeElement.querySelector('span').textContent : null`);
    expect(chip === 'Lisbon', `All places should go back with Lisbon's chip focused, got ${chip}`);
  }, { tweak });
}

(async () => {
  const checks = { syntax, server, tidy: tidyCheck, storage: storageCheck, missing, safety, undo: undoCheck, tour, flags, add: addFlow, memform: memFormCheck, askfirst: () => require('./safekeeping.cjs').askFirst({ withDemo, shots: SHOTS }), menufresh: () => require('./safekeeping.cjs').menuFresh({ withDemo, shots: SHOTS }), welcomeback: () => require('./safekeeping.cjs').welcomeBack({ shots: SHOTS }), unopened: () => require('./safekeeping.cjs').unopened({ shots: SHOTS }), postback: () => require('./safekeeping.cjs').postBack({ shots: SHOTS }), everything: () => require('./safekeeping.cjs').everything({ shots: SHOTS }), everyfault: () => require('./safekeeping.cjs').everyFault({ shots: SHOTS }), restorelate: () => require('./safekeeping.cjs').restoreLate({ shots: SHOTS }), formenter: () => require('./memory-form.cjs').enter({ withDemo, shots: SHOTS }), formleft: () => require('./memory-form.cjs').left({ withDemo, shots: SHOTS }), formdays: () => require('./memory-form.cjs').days({ withDemo, shots: SHOTS }), formname: () => require('./memory-form.cjs').named({ withDemo, shots: SHOTS }), formlook: () => require('./memory-form.cjs').look({ withDemo, shots: SHOTS }), meaning: () => require('./memory-form.cjs').meaning({ withDemo, shots: SHOTS }), itemdate: () => require('./memory-form.cjs').itemDate({ withDemo, shots: SHOTS }), birthday: () => require('./memory-form.cjs').birthday({ withDemo, shots: SHOTS }), cardpeople: () => require('./memory-form.cjs').card({ withDemo, shots: SHOTS }), formfaults: () => require('./memory-form.cjs').faults({ withDemo, shots: SHOTS }), formagain: () => require('./memory-form.cjs').again({ withDemo, shots: SHOTS }), dates: datesCheck, degree: degreeCheck, lanenames: laneNamesCheck, layermove: layerMoveCheck, card: cardCheck, drag: dragFlow, undokeys: undoKeys, unsaved: unsavedFlow, keyboard: keyboardFlow, view: viewCheck, focus: focusFlow, settings: settingsFlow, search: searchFlow, startover: startOverFlow, backup: backupCheck,
    // A 5 GB, 70,000-file backup (ZIP64): saved both ways, restored byte for byte, old backups still restore.
    // Nearly all zeros in a compressed folder: about 2 GB of SSD writes per run, not 23.
    bigbackup: () => require('./big-backup.cjs').check(),
    // Getting around: Add memory, Explore, the bar in every area, People and the map as windows, On this day on an empty day.
    ...Object.fromEntries(Object.entries({ addsplit: 'addSplit', explore: 'explore', areas: 'areas', barwords: 'barWords', peoplewin: 'peopleWin', mapwin: 'mapWin', otdalways: 'otdAlways', aroundfaults: 'aroundFaults', mapfresh: 'mapFresh' }).map(([k, f]) => [k, () => require('./getting-around.cjs')[f]({ withDemo, shots: SHOTS })])),
    // What can I do?: the features, their buttons and the way back, the keys, small windows, and that it opens only when asked.
    ...Object.fromEntries(['stay', 'stayfaults', 'words', 'groups', 'hidden', 'both', 'chapter', 'many', 'late', 'faults'].map((f) => [`search${f}`, () => require('./search.cjs')[f]({ withDemo, shots: SHOTS })])),
    // Photos and people: the photos on the timeline.
    ...Object.fromEntries(Object.entries({ photosrow: 'row', libbar: 'bar', libside: 'side', libpeople: 'folk', viewmem: 'viewer', daymem: 'day', samename: 'same', personwhen: 'since', dayfaults: 'dayFaults', stackfaults: 'stackFaults', peoplefaults: 'peopleFaults', datefaults: 'dateFaults', datetick: 'tick' }).map(([k, f]) => [k, () => require('./photos-people.cjs')[f]({ withDemo, shots: SHOTS })])),
    // The timeline, its layers and the map.
    ...Object.fromEntries(Object.entries({ tlnames: 'names', tlkeys: 'keys', layerwin: 'win', layermenu: 'menus', chaptint: 'tint', tlday: 'day', tledges: 'edges', maptowns: 'towns', mappins: 'pins', mapplaces: 'places', mapempty: 'empty', townfaults: 'townFaults', mapfaults: 'mapFaults', listfaults: 'listFaults', mapdays: 'dayFaults', linefaults: 'lineFaults', seenfaults: 'seenFaults', mapagain: 'mapAgain', maplast: 'mapLast', lineagain: 'lineAgain' }).map(([k, f]) => [k, () => require('./timeline-map.cjs')[f]({ withDemo, shots: SHOTS })])),
    // Lists, words and numbers.
    // Looking back: a year, month or day of your life, a chapter's page, photo days as a memory, On this day looking around.
    example: () => require('./first-steps.cjs').example({ shots: SHOTS }),
    questions: () => require('./first-steps.cjs').questions({ withDemo, shots: SHOTS }),
    keepsake: () => require('./first-steps.cjs').keepsake({ shots: SHOTS }),
    ...Object.fromEntries(Object.entries({ lifepage: 'life', lifehard: 'hard', chapterpage: 'chapter', otdaround: 'around', tripmem: 'trip', lookfaults: 'faults' }).map(([k, f]) => [k, () => require('./looking-back.cjs')[f]({ withDemo, shots: SHOTS })])),
    playwords: () => require('./lists-words.cjs').play({ withDemo, shots: SHOTS }),
    listsmall: () => require('./lists-words.cjs').list({ withDemo, shots: SHOTS }),
    byhand: () => require('./lists-words.cjs').byhand({ withDemo, shots: SHOTS }),
    lookupset: () => require('./lists-words.cjs').lookupset({ withDemo, shots: SHOTS }),
    numbers: () => require('./lists-words.cjs').numbers({ withDemo, shots: SHOTS }),
    helptabs: () => require('./lists-words.cjs').helptabs({ withDemo, shots: SHOTS }),
    ...Object.fromEntries(['handfaults', 'numfaults', 'listlate'].map((f) => [f, () => require('./lists-words.cjs')[f]({ withDemo, shots: SHOTS })])),
    whatcan: () => require('./whatcan.cjs').check({ withDemo, shots: SHOTS }),
    // The same in the desktop app: from Welcome through the tour to it, its import button, and the next start.
    whatcanapp: () => require('./whatcan.cjs').app({ appPath: BUILT ? path.join(ROOT, 'release', 'win-unpacked', 'resources', 'app.asar') : ROOT, shots: SHOTS }),
    // The Facebook import: reader, video serving and the engine. Each module also runs alone.
    reader: () => require('./import-reader.cjs').check(), media: () => require('./server-media.cjs').check(), import: () => require('./import-flow.cjs').check(),
    // The day sheet for imported days, and the platform logos (Twitter → X on 24 July 2023).
    daysheet: () => require('./day-sheet.cjs').check(),
    // A crowded imported layer: one row of days or month columns, and how fast it redraws.
    daylayer: () => require('./day-layer.cjs').check(),
    // The guided import screen (⋯ → Import from Facebook…): the drawer, the preview, Cancel, Done and Undo.
    importscreen: () => require('./import-screen.cjs').check(),
    // The Instagram import: its reader, its own layers, and the screen in its Instagram mode.
    instagram: () => require('./import-instagram.cjs').check(),
    // The X (Twitter) import: its reader, its layer, the screen in its X mode and the day sheet.
    x: () => require('./import-x.cjs').check(),
    tumblr: () => require('./import-tumblr.cjs').check(),
    // A save Windows refuses, a disk that fills up during a restore, photos cut short on disk.
    faults: () => require('./faults.cjs').check(),
    lostapp: () => require('./faults.cjs').lostApp({ appPath: BUILT ? path.join(ROOT, 'release', 'win-unpacked', 'resources', 'app.asar') : ROOT, shots: SHOTS }),
    lost: () => require('./faults.cjs').lost(), // no timeline file, or a damaged one: never a first start, never over a daily copy
    carried: () => require('./faults.cjs').carried(), // a save that lacks its library changes, or goes over another program's, isn't saved
    salvage: () => require('./faults.cjs').salvage(), // a backup or a restore that lacks something says so
    leftovers: () => require('./faults.cjs').leftovers(),
    // The memories folder moved, replaced and brought over from LifeLine, also when it fails halfway; who may ask the
    // desktop app's server; a late Undo history; what --backup-to says isn't in the file.
    foldermove: () => require('./folders.cjs').moving(),
    folderkill: () => require('./folders.cjs').killed(),
    foldermeddled: () => require('./folders.cjs').meddled(),
    folderbusy: () => require('./folders.cjs').busy(),
    folderlost: () => require('./folders.cjs').lost(),
    folderdialog: () => require('./folders.cjs').dialog(),
    lifelinestart: () => require('./folders.cjs').lifelineStart(),
    folderlinks: () => require('./folders.cjs').links(),
    folderother: () => require('./folders.cjs').others(),
    foldermany: () => require('./folders.cjs').many(),
    lifelinesafe: () => require('./folders.cjs').lifeline(),
    appsecret: () => require('./folders.cjs').secret(),
    latehistory: () => require('./folders.cjs').lateHistory(),
    backupcodes: () => require('./folders.cjs').backupCodes(),
    desktop, health: healthCheck,
    // Coming from LifeLine: its folder found, copied under AllMyLife's names, and the first start's dialogs.
    lifeline: lifelineCheck, dblclick: dblclickFlow, photoimport: photoImportFlow,
    // A timeline near the limit: what saving it costs the server, and the start-up clean-up with many leftover photos.
    bigsave: bigSaveCheck,
    // The photo library's foundations (docs/plans/photo-library-foundations.md, tests 1 to 9, and emptying Recently deleted).
    libundo: () => require('./library-db.cjs').undoBoth(),
    libcrash: () => require('./library-db.cjs').crashSteps(),
    libwindows: () => require('./library-db.cjs').twoWindows(),
    libbeacon: () => require('./library-db.cjs').beacon(),
    libimport: () => require('./library-db.cjs').importRefuses(),
    libconvert: () => require('./library-db.cjs').convert(),
    libforeign: () => require('./library-db.cjs').missingForeign(),
    librestore: () => require('./library-db.cjs').restoreRoundTrip(),
    libstall: () => require('./library-db.cjs').stalls(),
    libempty: () => require('./library-db.cjs').emptyRule(),
    libyear: () => require('./library-db.cjs').yearOnly(),
    // Going back to this version after a newer one changed the library.
    libnewer: () => require('./library-newer.cjs').check({ shots: SHOTS }),
    // Importing photos and videos (tests/library-import.cjs, design test 10).
    impfolder: () => require('./library-import.cjs').folderRules(),
    impflow: () => require('./library-import.cjs').flow(),
    implist: () => require('./library-import.cjs').sourceList().then(() => require('./library-import.cjs').listEngine()),
    impcrash: () => require('./library-import.cjs').crashes(),
    imppause: () => require('./library-import.cjs').pauses(),
    impbackup: () => require('./library-import.cjs').backups(),
    impremove: () => require('./library-import.cjs').removing(),
    impempty: () => require('./library-import.cjs').emptied({ shots: SHOTS }),
    impaudit: () => require('./library-import.cjs').audited(),
    impguard: () => require('./library-import.cjs').guards(),
    implooks: () => require('./library-import.cjs').desktopLooks(),
    // …and its drawer: end to end, what can go wrong on the way, and in the desktop app (--built: the packed one).
    drawer: () => require('./import-drawer.cjs').drawer({ shots: SHOTS }),
    drawerlist: () => require('./import-drawer.cjs').folders({ shots: SHOTS }),
    drawerstops: () => require('./import-drawer.cjs').stops({ shots: SHOTS }),
    drawercounts: () => require('./import-drawer.cjs').counts({ shots: SHOTS }),
    drawerdocs: () => require('./import-drawer.cjs').docs({ shots: SHOTS }),
    drawerways: () => require('./import-drawer.cjs').ways({ shots: SHOTS }),
    drawerdocslate: () => require('./import-drawer.cjs').docsLate(),
    drawerapp: () => require('./import-drawer.cjs').drawerApp({ appPath: BUILT ? path.join(ROOT, 'release', 'win-unpacked', 'resources', 'app.asar') : ROOT, shots: SHOTS }),
    // Songs in memories: the search through the server (limits, stub), the form, Undo, the ISRC lookup, Your library.
    songs: () => require('./songs.cjs').check({ shots: SHOTS }),
    // Movies, series and games: the keys, the search through the server (stub), the form, Undo, the card, Your library.
    titles: () => require('./titles.cjs').check({ shots: SHOTS }),
    items: () => require('./items.cjs').check({ shots: SHOTS }),
    // The statuses of games and series: the form, the marks, the card, the library's rows.
    progress: () => require('./progress.cjs').check({ shots: SHOTS }),
    // Your library: ticking rows and deleting them together.
    library: () => require('./library.cjs').check({ shots: SHOTS }),
    libdates: () => require('./library-dates.cjs').check({ shots: SHOTS }),
    // A list of titles from a text file: reading it, matching (stub), the wall, the questions, adding, carrying on.
    list: () => require('./list-import.cjs').check({ shots: SHOTS }),
    // On this day: what matches a day, the panel, its keys and ways in, and that it never saves.
    onthisday: onThisDayCheck,
    // People: everyone, + Add person, profiles (saving, the story, the highlight, the outline), deleting.
    people: peopleCheck,
    // A file an AllMyLife before 2.3.0 saved: the profiles it dropped come back from the copy it kept.
    oldprofiles: oldProfilesCheck,
    // The scrubber: dragging along the ruler, the card's age, country and post, its keys, and that it never saves.
    scrub: scrubCheck,
    // Your map: the places, a place's memories as a film strip with its year axis, the pin's callout, Show on the timeline.
    map: mapCheck,
    // What the audit of 20 Dec 2026 found, fixed in 2.13.0.
    audit: () => require('./audit.cjs').check({ withDemo }),
    // …and of 27 December: dates that can't be right, drags, the import's timeline, damaged photo days, the map, speed.
    auditforms: () => require('./audit.cjs').forms({ withDemo }),
    auditdrag: () => require('./audit.cjs').dragging({ withDemo }),
    auditimport: () => require('./audit.cjs').importing(),
    auditload: () => require('./audit.cjs').loading({ withDemo }),
    auditmap: () => require('./audit.cjs').mapped({ withDemo }),
    auditspeed: () => require('./audit.cjs').speed({ withDemo }),
    // What the design audit of 20 Dec 2026 found, fixed in 2.13.1.
    design: () => require('./design.cjs').check({ withDemo, shots: SHOTS }),
    // Your photos: the window, its views, finding, the viewer, picking and what picks do in memories.
    photos: () => require('./photos.cjs').check({ withDemo, PHOTO_DROP, waitSavedFile, shots: SHOTS }),
    // …every change to the library with Undo and Redo; the days of the Photos layer; Check library and emptying; 20,000 pictures.
    photobulk: () => require('./photos.cjs').bulk({ withDemo }),
    photodays: () => require('./photos.cjs').days({ withDemo }),
    photoempty: () => require('./photos.cjs').emptying({ withDemo, shots: SHOTS }),
    memadd: () => require('./memories-library.cjs').adding({ withDemo, shots: SHOTS }),
    // Upload or choose from the Personal Media Library, wherever a photo can be added.
    photosource: () => require('./photo-source.cjs').check({ withDemo, shots: SHOTS }),
    memimport: () => require('./memories-library.cjs').whileImporting({ withDemo }),
    memdelete: () => require('./memories-library.cjs').deleting({ withDemo, shots: SHOTS }),
    memstartover: () => require('./memories-library.cjs').startingOver({ withDemo, shots: SHOTS }),
    memalbums: () => require('./memories-library.cjs').platformAlbums({ withDemo, shots: SHOTS }),
    memunused: () => require('./memories-library.cjs').unused({ withDemo, shots: SHOTS }),
    memrestore: () => require('./memories-library.cjs').whileRestoring(),
    // Looking after the library (tests/library-keep.cjs): the folder moved, its mirror backup, the full check, two backups restored at once.
    restoreroom: () => require('./library-restore.cjs').check('restoreroom'),
    restorestops: () => require('./library-restore.cjs').check('restorestops'),
    restorewindow: () => require('./library-restore.cjs').check('restorewindow'),
    restorefaults: () => require('./library-restore.cjs').check('restorefaults'),
    restoremends: () => require('./restore-mends.cjs').check(),
    restoreapp: () => require('./library-restore.cjs').app({ appPath: BUILT ? path.join(ROOT, 'release', 'win-unpacked', 'resources', 'app.asar') : ROOT, shots: SHOTS }),
    // What the page keeps of documents, when a backup takes the library's place: here, from another window, answers late or failed.
    docrestore: () => require('./documents-window.cjs').restored(),
    restoretwo: () => require('./library-keep.cjs').restoreTwo(),
    // Backing up by itself (electron/autobackup.cjs, public/autobackup.js).
    // Text size, the timeline's rows, and what AllMyLife opens with (tests/look.cjs).
    textsize: () => require('./look.cjs').textSize({ shots: SHOTS }),
    look: () => require('./look.cjs').look({ shots: SHOTS }),
    autokeep: () => require('./autobackup.cjs').autoKeep(),
    autobackup: () => require('./autobackup.cjs').autoBackup({ shots: SHOTS }),
    autokill: () => require('./autobackup.cjs').autoKill(),
    autofirst: () => require('./autobackup.cjs').autoFirst({ shots: SHOTS }),
    pvmove: () => require('./library-keep.cjs').move(),
    pvkill: () => require('./library-keep.cjs').kills(),
    pvmirror: () => require('./library-keep.cjs').mirror(),
    pvbring: () => require('./library-keep.cjs').bring(),
    pvcheck: () => require('./library-keep.cjs').check(),
    pvprogress: () => require('./library-keep.cjs').large({ withDemo, shots: SHOTS }),
    pvsettings: () => require('./library-keep.cjs').settings({ shots: SHOTS }),
    pvtruth: () => require('./library-keep.cjs').truth({ shots: SHOTS }),
    pvways: () => require('./library-keep.cjs').wayIn({ shots: SHOTS }),
    pvsmall: () => require('./library-keep.cjs').small({ withDemo, shots: SHOTS }),
    restorepages: () => require('./library-keep.cjs').restorePages({ shots: SHOTS }),
    memshows: () => require('./memories-library.cjs').unshowable({ withDemo, shots: SHOTS }),
    photoimported: () => require('./photos.cjs').imported({ withDemo, shots: SHOTS }),
    photodates: () => require('./photos.cjs').dates({ withDemo, shots: SHOTS }),
    photofixes: () => require('./photos.cjs').fixes({ withDemo, shots: SHOTS }),
    photospeed: () => require('./photos.cjs').speed({ withDemo }),
    photocopies: () => require('./photos.cjs').copies(),
    // Documents: what a file really is and the first look inside it (lib/docs.cjs).
    docsreader: () => require('./docs-reader.cjs').docsReader(),
    // …and how they are kept (tests/documents-keep.cjs).
    docpages: () => require('./doc-pages.cjs').check({ shots: SHOTS }),
    // Word and PowerPoint, close to how they look: the reader, its process, the pages, the charts (tests/office-pages.cjs).
    officeread: () => require('./office-pages.cjs').read({ shots: SHOTS }),
    officesafe: () => require('./office-pages.cjs').safe({ shots: SHOTS }),
    officedamaged: () => require('./office-pages.cjs').damaged({ shots: SHOTS }),
    officebombs: () => require('./office-pages.cjs').bombs({ shots: SHOTS }),
    officestops: () => require('./office-pages.cjs').stops({ shots: SHOTS }),
    officepages: () => require('./office-pages.cjs').pages({ shots: SHOTS }),
    officelong: () => require('./office-pages.cjs').long({ shots: SHOTS }),
    officecharts: () => require('./office-pages.cjs').charts({ shots: SHOTS }),
    officekept: () => require('./office-pages.cjs').kept({ shots: SHOTS }),
    officearea: () => require('./office-pages.cjs').area({ shots: SHOTS }),
    officeold: () => require('./office-old.cjs').read(),
    officeoldbad: () => require('./office-old.cjs').bad(),
    officeoldshow: () => require('./office-old.cjs').show({ shots: SHOTS }),
    docschema: () => require('./documents-keep.cjs').schema(),
    docrules: () => require('./documents-keep.cjs').rules(),
    // People, and a place, on photos and documents (tests/people-tags.cjs).
    tagkeep: () => require('./people-tags.cjs').kept(),
    tagundo: () => require('./people-tags.cjs').undone(),
    tagpanel: () => require('./people-tags.cjs').panel({ withDemo, shots: SHOTS }),
    tagdocs: () => require('./people-tags.cjs').documents({ shots: SHOTS }),
    docimport: () => require('./documents-keep.cjs').imported(),
    docadd: () => require('./documents-keep.cjs').added(),
    docshrink: () => require('./documents-keep.cjs').shrink(),
    doctwin: () => require('./documents-keep.cjs').twins(),
    docedit: () => require('./documents-keep.cjs').edited(),
    docmirror: () => require('./documents-keep.cjs').mirrored(),
    docdamage: () => require('./documents-keep.cjs').damaged(),
    docempty: () => require('./documents-keep.cjs').emptied(),
    // …and how they come in with an import (tests/documents-import.cjs).
    dilist: () => require('./documents-import.cjs').list(),
    disame: () => require('./documents-import.cjs').same(),
    diold: () => require('./documents-import.cjs').olds(),
    dicrash: () => require('./documents-import.cjs').crashes(),
    distops: () => require('./documents-import.cjs').stops(),
    dilooks: () => require('./documents-import.cjs').looks(),
    dilate: () => require('./documents-import.cjs').lateLook(),
    diroutes: () => require('./documents-import.cjs').routes(),
    difaults: () => require('./documents-import.cjs').faults(),
    dislow: () => require('./documents-import.cjs').slow(),
    diapp: () => require('./documents-import.cjs').desktopApp({ appPath: BUILT ? path.join(ROOT, 'release', 'win-unpacked', 'resources', 'app.asar') : ROOT, shots: SHOTS }),
    // …and what the page does with them (tests/documents-page.cjs).
    docdata: () => require('./documents-page.cjs').data(),
    docmove: () => require('./documents-page.cjs').move(),
    docfolder: () => require('./documents-page.cjs').folders(),
    docdelete: () => require('./documents-page.cjs').deleting(),
    docstart: () => require('./documents-page.cjs').starting(),
    docattach: () => require('./documents-page.cjs').attaching(),
    docrace: () => require('./documents-page.cjs').racing(),
    docsides: () => require('./documents-page.cjs').sides(),
    docfocus: () => require('./documents-page.cjs').looking(),
    docaround: () => require('./documents-page.cjs').around(),
    // …on memories and in what the timeline says about them (tests/documents-memories.cjs)…
    docform: () => require('./documents-memories.cjs').TESTS.form(),
    docformlate: () => require('./documents-memories.cjs').TESTS.late(),
    docfaults: () => require('./documents-memories.cjs').TESTS.faults(),
    doccross: () => require('./documents-memories.cjs').TESTS.crossings(),
    docsheet: () => require('./documents-memories.cjs').TESTS.cards(),
    docsearch: () => require('./documents-memories.cjs').TESTS.search(),
    docwords: () => require('./documents-memories.cjs').TESTS.words(),
    docnocopy: () => require('./documents-memories.cjs').TESTS.noCopy(),
    docmemapp: () => require('./documents-memories.cjs').TESTS.inTheApp({ shots: SHOTS }),
    // …and the Documents side of the library's window (tests/documents-window.cjs).
    docwindow: () => require('./documents-window.cjs').windowed(),
    doclist: () => require('./documents-window.cjs').listed(),
    docspeed: () => require('./documents-window.cjs').speed(),
    docpagearea: () => require('./documents-window.cjs').pageArea(),
    docdetails: () => require('./documents-window.cjs').detailed(),
    docbar: () => require('./documents-window.cjs').bar({ shots: SHOTS }),
    docnotes: () => require('./documents-window.cjs').words(),
    doclate: () => require('./documents-window.cjs').late(),
    docapp: () => require('./documents-window.cjs').desktopApp({ appPath: BUILT ? path.join(ROOT, 'release', 'win-unpacked', 'resources', 'app.asar') : ROOT, shots: SHOTS }),
    // Find duplicates (public/dupes.js, dupes-worker.js, lookalike.js).
    dupmatch: () => require('./duplicates.cjs').matching({ withDemo }),
    dupmerge: () => require('./duplicates.cjs').merging({ withDemo }),
    duprules: () => require('./duplicates.cjs').rules({ withDemo }),
    dupjoin: () => require('./duplicates.cjs').joining({ withDemo }),
    dupsure: () => require('./duplicates.cjs').surer({ withDemo, shots: SHOTS }),
    dupagreed: () => require('./duplicates.cjs').agreed({ withDemo }),
    dupcheck: () => require('./duplicates.cjs').checking({ withDemo }),
    dupfaults: () => require('./duplicates.cjs').faults({ withDemo }),
    dupview: () => require('./duplicates.cjs').viewing({ withDemo, shots: SHOTS }),
    dupspeed: () => require('./duplicates.cjs').speed({ withDemo }),
    dupfilms: () => require('./duplicates.cjs').filming({ withDemo, shots: SHOTS }),
    dupapp: () => require('./duplicates.cjs').desktopApp({ appPath: BUILT ? path.join(ROOT, 'release', 'win-unpacked', 'resources', 'app.asar') : ROOT, shots: SHOTS }),
    // The photo optimizer (lib/optimizer.cjs, vendor/avif).
    optimizer: () => require('./optimizer.cjs').check(),
    optimport: () => require('./optimize.cjs').importing(),
    optdrawer: () => require('./optimize.cjs').drawer({ shots: SHOTS }),
    optcrash: () => require('./optimize.cjs').crashes(),
    optlibrary: () => require('./optimize-library.cjs').library(),
    optscans: () => require('./optimize-library.cjs').scans(),
    optkill: () => require('./optimize-library.cjs').kills(),
    optbacked: () => require('./optimize-library.cjs').backed({ shots: SHOTS }),
    optlast: () => require('./optimize-library.cjs').lastLooks(),
    optrestore: () => require('./optimize-library.cjs').restores(),
    optolder: () => require('./optimize-library.cjs').older(),
    opttrim: () => require('./optimize-library.cjs').trims({ shots: SHOTS }),
    optsettings: () => require('./optimize-library.cjs').settings({ shots: SHOTS }),
    // The photo library's foundations: the metadata reader, the date rules, the scan (a made-up archive), and "Add photos" under the new rules.
    meta: () => require('./meta.cjs').check({ withDemo }) };
  const unknown = only ? only.split(',').filter((n) => !Object.hasOwn(checks, n)) : [];
  if (unknown.length) {
    console.error(`  No check is called ${unknown.join(', ')}. The names are at the top of tests/run.cjs.`);
    process.exit(1);
  }
  for (const [name, fn] of Object.entries(checks)) {
    if (only && !only.split(',').includes(name)) continue;
    const t = Date.now();
    // A check that stops answering (a page waiting on a question no one can answer, say) fails after
    // 8 minutes instead of holding up the whole run.
    let timer;
    const limit = new Promise((_, no) => { timer = setTimeout(() => no(new Error('it stopped answering for 8 minutes')), 8 * 60e3); });
    try {
      await Promise.race([fn(), limit]);
      results.push([name, 'ok', Date.now() - t]);
    } catch (err) {
      results.push([name, `FAILED: ${err.message}`, Date.now() - t]);
    } finally { clearTimeout(timer); }
    const [n, st, ms] = results[results.length - 1];
    console.log(`  ${st === 'ok' ? '✓' : '✗'} ${n.padEnd(9)} ${st === 'ok' ? '' : st} (${ms} ms)`);
  }
  const failed = results.filter((r) => r[1] !== 'ok').length;
  console.log(failed ? `\n  ${failed} failed` : `\n  All ${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
