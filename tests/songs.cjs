#!/usr/bin/env node
/*
 * Songs in memories: Apple's song search through AllMyLife's server, the one search box in the memory form,
 * Undo, saving and reopening, the card, the music note on the timeline, Your library, and the quiet ISRC
 * lookup. Never goes online: a local stub stands in for Apple and MusicBrainz (ALLMYLIFE_SONGS_API), and
 * Apple's covers are blocked in the test browser.
 *
 *   node tests/songs.cjs                 or   npm test -- --only songs
 *   node tests/songs.cjs --shots <dir>   also save pictures of the form, the card and Your library
 *
 * Exports check({ shots }), which resolves, or throws an Error with a plain-English message.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const VERSION = require('../package.json').version;
function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── Made-up songs, in Apple's shape ─────────────────────────────────────
const T = (id, name, artist, artistId, album, date, ms, extra = {}) => ({ kind: 'song', trackId: id, trackName: name, artistName: artist, artistId, collectionName: album, collectionId: id + 50000, releaseDate: `${date}T07:00:00Z`, trackTimeMillis: ms, artworkUrl100: `https://is1-ssl.mzstatic.com/image/thumb/test/${id}/100x100bb.jpg`, trackViewUrl: `https://music.apple.com/us/album/test/${id + 50000}?i=${id}`, ...extra });
const LANTERNS = [
  // Apple sometimes puts a sound-alike first: it must go to the end.
  T(2001, 'Paper Lanterns (Karaoke Version)', 'Karaoke Stars', 222, 'Sing the Hits, Vol. 4', '2016-02-01', 240000),
  T(1001, 'Paper Lanterns', 'The Harbour Lights', 111, 'Low Tide', '2009-05-04', 241000),
  T(1002, 'Paper Lanterns (Live at the Pier)', 'The Harbour Lights', 111, 'Live at the Pier', '2012-08-20', 268000),
  T(1003, 'Paper Lanterns (2019 Remaster)', 'The Harbour Lights', 111, 'Low Tide (Deluxe Edition)', '2019-05-04', 241500),
  T(1004, 'Paper Lanterns', 'The Harbour Lights', 111, 'Low Tide', '2009-05-04', 241000), // the same album listed twice
  T(1005, 'Paper Lanterns', 'The Harbour Lights', 111, 'The Very Best of The Harbour Lights', '2015-11-13', 241000),
  T(3001, 'Paper Lanterns', 'Mira Sol', 333, 'Paper Lanterns - Single', '2021-03-12', 198000),
  { kind: 'music-video', trackId: 9, trackName: 'Paper Lanterns (Video)', artistName: 'The Harbour Lights' }, // not a song
];
const MBID = '1b2c3d4e-5f60-4718-9abc-def012345678';
const ISRC = 'GBAAA0900001';

// The stub: /search (Apple) and /ws/2/recording (MusicBrainz). `state` sets how it answers next.
function stub() {
  const state = { appleBusy: 0, appleDrop: 0, mbBusy: 0, mbHold: 0, mbAnswered: 0, terms: [], mb: [], mbQueries: [], countries: [] };
  const srv = http.createServer((req, res) => {
    // mbHold: MusicBrainz answers that many ms late (to land in the middle of a drag).
    if (state.mbHold && !req.held && req.url.startsWith('/ws/2/recording')) {
      req.held = true;
      return setTimeout(() => srv.emit('request', req, res), state.mbHold);
    }
    if (req.url.startsWith('/ws/2/recording')) res.on('finish', () => state.mbAnswered++);
    const u = new URL(req.url, 'http://x');
    const json = (status, obj) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(obj));
    };
    if (u.pathname === '/search') {
      state.terms.push(u.searchParams.get('term'));
      state.countries.push(u.searchParams.get('country'));
      if (state.appleDrop > 0) {
        state.appleDrop--;
        return req.socket.destroy();
      }
      if (state.appleBusy > 0) {
        state.appleBusy--;
        return json(503, {});
      }
      const term = String(u.searchParams.get('term') || '').toLowerCase();
      const results = /paper|lantern/.test(term) ? LANTERNS : [];
      return json(200, { resultCount: results.length, results });
    }
    if (u.pathname.startsWith('/ws/2/recording')) {
      state.mb.push(req.headers['user-agent'] || '');
      if (state.mbBusy > 0) {
        state.mbBusy--;
        return json(503, { error: 'busy' });
      }
      if (u.pathname === `/ws/2/recording/${MBID}`) return json(200, { id: MBID, isrcs: [ISRC] });
      if (u.pathname.startsWith('/ws/2/recording/')) return json(200, { isrcs: ['GBAAA0900099'] }); // never the one to pick
      // Like MusicBrainz's search: `dur:[a TO b]` keeps lengths in range, `isrc:*` only recordings with an ISRC.
      const q = String(u.searchParams.get('query') || '');
      state.mbQueries.push(q);
      if (/Paper Lanterns/.test(q) && /Harbour Lights/.test(q)) {
        const d = /dur:\[(\d+) TO (\d+)\]/.exec(q);
        const all = [
          { id: 'aaaaaaaa-0000-4000-8000-000000000001', score: 100, length: 268000, isrc: true, releases: [{ title: 'Live at the Pier' }] }, // too long: another version
          { id: 'aaaaaaaa-0000-4000-8000-000000000002', score: 100, length: 241000, isrc: true, disambiguation: 'live, 2009-06-01: The Pier', releases: [{ title: 'Pier Nights' }] },
          { id: 'aaaaaaaa-0000-4000-8000-000000000003', score: 100, length: 241100, isrc: true, video: true, releases: [{ title: 'Low Tide' }] },
          { id: 'aaaaaaaa-0000-4000-8000-000000000004', score: 100, length: 241050, isrc: false, releases: [{ title: 'Low Tide' }] },
          { id: MBID, score: 98, length: 241200, isrc: true, releases: [{ title: 'Low Tide' }] },
        ].filter((r) => (!d || (r.length >= +d[1] && r.length <= +d[2])) && (!/isrc:\*/.test(q) || r.isrc));
        return json(200, { recordings: all });
      }
      return json(200, { recordings: [] });
    }
    json(404, {});
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve({ state, url: `http://127.0.0.1:${srv.address().port}`, close: () => new Promise((r) => srv.close(r)) })));
}

// ── Part 1, in Node: grouping and checking saved songs ──────────────────
function logic() {
  const L = require('../public/songs.js');
  const g = L.group(LANTERNS.filter((t) => t.kind === 'song'));
  expect(g.length === 3, `the made-up tracks should fold into 3 songs, not ${g.length}`);
  expect(g[0].artist === 'The Harbour Lights' && g[0].title === 'Paper Lanterns' && g[1].artist === 'Mira Sol' && g[2].artist === 'Karaoke Stars', `the songs are in the wrong order: ${g.map((x) => x.artist).join(', ')}`);
  const vs = g[0].versions.map((v) => `${v.kind}|${v.release.title}`);
  expect(vs.join(' / ') === 'Studio|Low Tide / Studio|The Very Best of The Harbour Lights / Remastered|Low Tide (Deluxe Edition) / Live|Live at the Pier', `the versions are wrong: ${vs.join(' / ')}`);
  expect(g[0].year === '2009', `the song's year should be the original's: ${g[0].year}`);
  const r = L.record(g[0].best, g[0]);
  expect(r.title === 'Paper Lanterns' && r.album === 'Low Tide' && r.year === '2009' && r.length === 241000 && r.kind === 'Studio' && r.ids.apple === '1001' && r.ids.isrc === '' && /300x300bb/.test(r.cover) && /^https:\/\/music\.apple\.com\//.test(r.link), `a picked song saves ${JSON.stringify(r)}`);
  const live = L.record(g[0].versions[3], g[0]);
  expect(live.versionTitle === 'Paper Lanterns (Live at the Pier)' && live.kind === 'Live', `a live version saves ${JSON.stringify(live)}`);
  // Checking a saved song: bad values go, IDs for later players stay, an address that isn't Apple's goes.
  const c = L.clean({ title: 'x'.repeat(300), artist: 7, year: '20x9', length: -5, kind: '<b>', ids: { apple: 'abc', isrc: ISRC, musicbrainz: MBID, youtube: 'dQw4w9WgXcQ', __proto__: { evil: 1 }, Bad: 'x' }, cover: 'https://evil.example/a.jpg', link: 'javascript:alert(1)', byHand: 'yes', idsChecked: '2026-12-14' });
  expect(c.title.length === 200 && c.artist === '' && c.year === '' && c.length === 0 && c.kind === 'Studio' && c.ids.apple === '' && c.ids.isrc === ISRC && c.ids.musicbrainz === MBID && c.ids.youtube === 'dQw4w9WgXcQ' && !('Bad' in c.ids) && !('evil' in c.ids) && !c.cover && !c.link && !c.byHand && c.idsChecked === '2026-12-14', `a damaged song was checked as ${JSON.stringify(c)}`);
  // A crafted file whose values can't become text must not stop the timeline opening.
  const odd = JSON.parse('{"toString":1,"valueOf":1}');
  let hostile = null;
  try { hostile = L.clean({ title: odd, year: odd, length: odd, kind: odd, idsChecked: odd, cover: odd, link: odd, ids: { apple: odd, isrc: odd } }); } catch (e) { hostile = String(e); }
  expect(hostile && hostile.title === 'Untitled song' && hostile.year === '' && hostile.length === 0, `a song with values that can't become text was checked as ${JSON.stringify(hostile)}`);
  expect(L.sameSong(r, { ...r, title: 'Other' }) && !L.sameSong(r, L.record(g[1].best, g[1])) && L.sameSong(L.byHand('Song', 'Me'), L.byHand('song', 'me')), 'the same song is not recognised');
  expect(L.fmtLen(241000) === '4:01' && L.fmtLen(0) === '', 'song lengths read wrong');
}

// ── Part 2, the server: limits, the stub address, and who may ask ───────
async function serverLimits(api) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-songs-srv-'));
  const port = 4799;
  const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...process.env, ALLMYLIFE_PORT: String(port), ALLMYLIFE_DATA_DIR: dir, ALLMYLIFE_SONGS_API: api.url, ALLMYLIFE_SONGS_PER_MINUTE: '3' }, stdio: 'pipe', windowsHide: true });
  try {
    await new Promise((resolve, reject) => {
      child.stdout.on('data', (d) => String(d).includes('AllMyLife is running') && resolve());
      child.on('exit', () => reject(new Error('the songs test server stopped')));
      setTimeout(() => reject(new Error('the songs test server did not start')), 8000);
    });
    const get = (url, headers = {}) => new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: url, headers: { Host: `localhost:${port}`, 'Sec-Fetch-Site': 'same-origin', ...headers } }, (res) => {
        let b = '';
        res.on('data', (c) => (b += c));
        res.on('end', () => resolve({ status: res.statusCode, body: b, json: (() => { try { return JSON.parse(b); } catch { return null; } })() }));
      }).on('error', reject);
    });
    let r = await get('/api/songs/search?term=paper%20lanterns&country=GB');
    expect(r.status === 200 && r.json.results.length === 7 && r.json.results.every((t) => t.kind === 'song' && t.trackTimeMillis > 0), `a search through the server answered ${r.status} ${r.body.slice(0, 200)}`);
    expect(api.state.countries.pop() === 'GB', 'the store country the page asked for was not used');
    r = await get('/api/songs/search?term=p');
    expect(r.status === 400, 'a one-letter search was passed on to Apple');
    r = await get('/api/songs/search?term=paper', { Origin: 'https://evil.example' });
    expect(r.status === 403, `a song search from another site was answered (${r.status})`);
    r = await get('/api/songs/search?term=paper', { 'Sec-Fetch-Site': 'cross-site' });
    expect(r.status === 403, `a song search started by another site's link was answered (${r.status})`);
    r = await get('/api/songs/search?term=paper', { 'Sec-Fetch-Site': '' , Referer: 'https://evil.example/page' });
    expect(r.status === 403, `a song search from an older browser on another site was answered (${r.status})`);
    api.state.appleBusy = 1;
    r = await get('/api/songs/search?term=paper');
    expect(r.status === 503 && r.json.error === 'busy', `Apple's "busy" came back as ${r.status} ${r.body}`);
    r = await get('/api/songs/search?term=paper');
    expect(r.status === 200, `the 3rd search in a minute (limit 3) answered ${r.status}`);
    r = await get('/api/songs/search?term=paper');
    expect(r.status === 429 && r.json.error === 'slow' && r.json.retryIn > 50000 && r.json.retryIn <= 60050, `the 4th search in a minute (limit 3) answered ${r.status} ${r.body.slice(0, 100)}`);
    const asked = api.state.terms.length;
    await get('/api/songs/search?term=paper');
    expect(api.state.terms.length === asked, 'a search over the limit still reached Apple');
    // MusicBrainz: the ISRC through the stub, with AllMyLife's own User-Agent; busy is passed on.
    r = await get(`/api/songs/ids?title=Paper%20Lanterns&artist=The%20Harbour%20Lights&album=Low%20Tide&length=241000`);
    expect(r.status === 200 && r.json.isrc === ISRC && r.json.musicbrainz === MBID, `the ISRC lookup answered ${r.status} ${r.body}`);
    expect(/dur:\[238000 TO 244000\] AND isrc:\*$/.test(api.state.mbQueries[0] || ''), `MusicBrainz was asked ${api.state.mbQueries[0]}`);
    expect(api.state.mb.every((ua) => ua.startsWith(`AllMyLife/${VERSION} (`)), `MusicBrainz was asked without AllMyLife's User-Agent: ${api.state.mb[0]}`);
    api.state.mbBusy = 2; // "busy, try again in a second" twice: the server waits and asks again
    r = await get(`/api/songs/ids?title=Paper%20Lanterns&artist=The%20Harbour%20Lights&length=241000`);
    expect(r.status === 200 && r.json.isrc === ISRC, `MusicBrainz busy twice, then free, answered ${r.status} ${r.body}`);
    api.state.mbBusy = 3;
    r = await get(`/api/songs/ids?title=Paper%20Lanterns&artist=The%20Harbour%20Lights&length=241000`);
    expect(r.status === 503 && r.json.error === 'busy', `a busy MusicBrainz answered ${r.status} ${r.body}`);
    api.state.mbBusy = 0;
    r = await get(`/api/songs/ids?title=Nothing&artist=Nobody`);
    expect(r.status === 200 && r.json.isrc === '' && r.json.musicbrainz === '', `a song MusicBrainz doesn't know answered ${r.body}`);
    // A live version is matched to the live recording of that length, never the studio one.
    r = await get(`/api/songs/ids?title=Paper%20Lanterns&artist=The%20Harbour%20Lights&length=241000&kind=Live`);
    expect(r.status === 200 && r.json.musicbrainz === 'aaaaaaaa-0000-4000-8000-000000000002', `a live version was matched to ${r.body}`);
    r = await get(`/api/songs/ids?title=Paper%20Lanterns&artist=The%20Harbour%20Lights&length=241000&kind=constructor`);
    expect(r.status === 200 && r.json.musicbrainz === MBID, `a song whose kind is "constructor" answered ${r.status} ${r.body}`);
    // The page may show Apple's covers and nothing else from outside.
    const page = await new Promise((resolve) => http.get({ host: '127.0.0.1', port, path: '/', headers: { Host: `localhost:${port}` } }, (res) => { res.resume(); resolve(res.headers['content-security-policy'] || ''); }));
    expect(/img-src 'self' data: blob: https:\/\/\*\.mzstatic\.com[^;]*;/.test(page) && /connect-src 'self';/.test(page), `the page's security policy is ${page}`);
  } finally {
    child.kill();
    await sleep(300);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

// ── Part 3, the app ─────────────────────────────────────────────────────
async function app(api, shots) {
  const browser = require('./browser.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-songs-'));
  // The demo life as an older file, plus fields a newer AllMyLife might write: they must survive a save.
  const demo = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/demo-timeline.json'), 'utf8'));
  demo.settings = { ...demo.settings, tourDone: true, seenVersion: VERSION, futureSetting: 'on' };
  demo.futureList = [{ a: 1 }];
  const ordinary = demo.events.find((e) => !e.end && e.start);
  ordinary.mood = { label: 'happy', level: 3 };
  delete demo.songs;
  // Keys that could reach JavaScript's object prototype, at the top, in the settings and on a memory.
  const BAD = '"__proto__":{"polluted":true},"constructor":{"polluted":true},"prototype":{"polluted":true},';
  ordinary.marker = 'ordinary';
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify(demo).replace(/^\{/, `{${BAD}`).replace('"settings":{', `"settings":{${BAD}`).replace('"marker":"ordinary"', `${BAD}"marker":"ordinary"`));
  const saved = () => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8')); } catch { return null; } };
  async function waitSaved(test, what, ms = 8000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const d = saved();
      if (d && test(d)) return d;
      await sleep(100);
    }
    throw new Error(`the saved file never showed: ${what}`);
  }
  const b = await browser.open({ dataDir: dir, width: 1400, height: 900, env: { ALLMYLIFE_SONGS_API: api.url } });
  try {
    await b.cdp('Network.enable');
    await b.cdp('Network.setBlockedURLs', { urls: ['*mzstatic.com*', '*apple.com*', '*musicbrainz.org*'] }); // never online
    await b.waitFor(`window.__allmylifeUndo && window.LLSongs && document.querySelectorAll('#lanes [data-ev]').length > 5`, 10000).catch(() => { throw new Error('the timeline did not draw'); });
    await sleep(300);
    // A bar on screen to put songs on.
    const target = await b.ev(`(() => { const w = document.querySelector('#lanesWrap').getBoundingClientRect(); const D = __allmylifeUndo.data(); for (const e of D.events) { const lay = D.layers.find((l) => l.id === e.layerId); if (!e.end || e.ongoing || !lay || lay.places === 'country') continue; const el = document.querySelector('#lanes [data-ev="' + CSS.escape(e.id) + '"] .shape'); if (!el) continue; const r = el.getBoundingClientRect(); if (r.width > 60 && r.left > w.left + 200 && r.right < w.right - 200 && r.top > w.top + 4 && r.bottom < w.bottom - 4) return { id: e.id, title: e.title, x: r.left + r.width / 2, y: r.top + r.height / 2 }; } return null; })()`);
    expect(target, 'no memory bar on screen to add songs to');
    const openForm = async () => {
      await b.ev(`(() => { const p = document.querySelector('#popover'); if (!p.hidden) document.querySelector('#popover [data-close]').click(); return 1; })()`);
      await sleep(150);
      await b.click(`#lanes [data-ev="${target.id}"] .shape`);
      await b.waitFor(`document.querySelector('#popover [data-edit]')`, 4000).catch(() => { throw new Error('clicking the memory did not open its card'); });
      await b.click('#popover [data-edit]');
      await b.waitFor(`document.querySelector('#popover form.ev-form [data-media-q]')`, 4000).catch(() => { throw new Error('the memory form has no song box'); });
      await b.ev(`(() => { const c = document.querySelector('#popover [data-reveal="media"]'); if (c) c.click(); return 1; })()`); // (behind + More while there are none)
    };
    // The form scrolls inside its popover: bring a control into view before clicking it, as a person would.
    const tap = async (sel) => {
      await b.ev(`(document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'center' }), 1)`);
      await sleep(80);
      await b.click(sel);
    };
    const status = () => b.ev(`(document.querySelector('[data-media-status]') || {}).textContent || ''`);
    const rows = () => b.ev(`[...document.querySelectorAll('[data-media-results] .song-row[data-pick^="s:"][data-pick$=":0"]')].map((r) => r.querySelector('b').textContent + ' | ' + r.querySelector('.song-meta').textContent)`);
    const listed = () => b.ev(`[...document.querySelectorAll('[data-media-list] .song b')].map((x) => x.textContent)`);
    const search = async (text) => {
      await b.ev(`(() => { const q = document.querySelector('[data-media-q]'); q.value = ''; q.focus(); return 1; })()`);
      await b.type(text);
    };

    // 1. Results while you type: one row per song, the sound-alike last, other versions under the first.
    await openForm();
    expect(await b.ev(`(() => { const f = [...document.querySelectorAll('.ev-form .field:not([hidden]) > span')].map((s) => s.textContent); return f.includes('Songs, movies, series and games') && f.indexOf('Songs, movies, series and games') > f.indexOf('Notes') && document.querySelectorAll('.ev-form .media-field').length === 1; })()`), 'the one "Songs, movies, series and games" box does not show after the notes');
    await search('paper lanterns');
    await b.waitFor(`document.querySelectorAll('[data-media-results] .song-row').length === 3`, 4000).catch(async () => { throw new Error(`the search showed no results (status: ${await status()})`); });
    const r1 = await rows();
    expect(/^Paper Lanterns \| The Harbour Lights·2009·4:01$/.test(r1[0]) && /Mira Sol/.test(r1[1]) && /Karaoke Stars/.test(r1[2]), `the results read ${JSON.stringify(r1)}`);
    expect(/^3 results\. Press Enter to add the first, or ↓ to choose\.$/.test(await status()), `the status line reads "${await status()}"`);
    // All is the open tab; Songs counts 3, and with no keys saved the other kinds show no count and say how to get keys.
    const tabState = await b.ev(`[...document.querySelectorAll('[data-media-tab]:not([hidden])')].map((t) => t.dataset.mediaTab + (t.getAttribute('aria-selected') === 'true' ? '*' : '') + '=' + t.querySelector('[data-media-count]').textContent).join(' ')`);
    expect(tabState === 'songs*=3', `the tabs read ${tabState}`);
    expect(await b.ev(`document.querySelector('[data-media-tabs]').hidden && !document.querySelector('[data-media-results] .title-group, [data-media-results] .title-note') && document.querySelector('[data-media-status]').classList.contains('sr-only') && document.querySelector('[data-media-from]').textContent === 'Also search movies, series and games'`), 'with no keys the box shows tabs, groups, a keys note or the count line, or lacks the one Settings link');
    expect(await b.ev(`document.querySelector('[data-more="0"]').textContent === 'Other versions (3)'`), 'the first song does not offer its 3 other versions');
    expect(await b.ev(`!document.querySelector('#popover form.ev-form').querySelector('[data-media-results] img') || [...document.querySelectorAll('[data-media-results] .song-cover')].every((c) => c.classList.contains('none') || c.querySelector('img'))`), 'a cover is neither a picture nor the music note');
    await tap('[data-more="0"]');
    const versions = await b.ev(`[...document.querySelectorAll('.song-versions .song-row')].map((r) => r.querySelector('.song-meta').textContent)`);
    expect(versions.length === 3 && /^Studio/.test(versions[0]) && /^Remastered/.test(versions[1]) && /^Live/.test(versions[2]), `the other versions read ${JSON.stringify(versions)}`);
    if (shots) await b.shot(path.join(shots, 'songs-1-results.png'));

    // 2. Enter adds the top result, as its own Undo step; the box empties and says so.
    api.state.mbBusy = 3; // the first lookup stays busy after the server's own two tries: the page asks again later
    await b.ev(`document.querySelector('[data-media-q]').focus()`);
    await b.key('Enter');
    await b.waitFor(`document.querySelectorAll('[data-media-list] .song').length === 1`, 3000).catch(() => { throw new Error('Enter did not add the first song'); });
    expect(await b.ev(`!!document.querySelector('#popover form.ev-form')`), 'Enter in the song box closed the form');
    expect(/^Song·/.test(await b.ev(`document.querySelector('[data-media-list] .song .song-meta').textContent`)), 'a saved song\'s line does not start with "Song"');
    expect(/^Added “Paper Lanterns” by The Harbour Lights\.$/.test(await status()) && (await b.ev(`document.querySelector('[data-media-q]').value`)) === '', `after adding, the status reads "${await status()}"`);
    let d = await waitSaved((x) => (x.events.find((e) => e.id === target.id) || {}).songs, 'the song on the memory');
    let song = d.songs.find((s) => s.id === d.events.find((e) => e.id === target.id).songs[0]);
    expect(song && song.title === 'Paper Lanterns' && song.artist === 'The Harbour Lights' && song.album === 'Low Tide' && song.year === '2009' && song.length === 241000 && song.kind === 'Studio' && song.ids.apple === '1001' && /mzstatic/.test(song.cover) && /music\.apple\.com/.test(song.link), `the saved song is ${JSON.stringify(song)}`);
    expect(await b.ev(`__allmylifeUndo.labels().slice(-1)[0]`) === `Add “Paper Lanterns” to “${target.title.length > 40 ? `${target.title.slice(0, 39)}…` : target.title}”`, `the Undo step is called "${await b.ev(`__allmylifeUndo.labels().slice(-1)[0]`)}"`);
    // Its row now says Added when searched again, and adding it again does nothing.
    await search('paper');
    await b.waitFor(`document.querySelectorAll('[data-media-results] .song-row').length === 3`, 4000);
    expect(await b.ev(`document.querySelector('[data-media-results] .song-row').getAttribute('aria-disabled') === 'true' && /Added/.test(document.querySelector('[data-media-results] .song-row').textContent)`), 'a song already in the memory still offers Add');
    // ↓ moves into the list; a key typed there goes back to the box.
    await b.key('ArrowDown');
    expect(await b.ev(`document.activeElement.matches('.song-row')`), '↓ did not move into the results');
    await b.key('ArrowDown'); // Other versions (3)
    await b.key('ArrowDown'); // Mira Sol
    expect(await b.ev(`document.activeElement.matches('.song-row') && /Mira Sol/.test(document.activeElement.textContent)`), '↓ did not move through the results');
    await b.key('Enter');
    await b.waitFor(`document.querySelectorAll('[data-media-list] .song').length === 2`, 3000).catch(() => { throw new Error('Enter on the second result did not add it'); });
    // A letter typed on a result lands in the box, as typed (a real key press, with its character).
    await search('paper');
    await b.waitFor(`document.querySelectorAll('[data-media-results] .song-row').length === 3`, 4000);
    await b.key('ArrowDown');
    for (const type of ['keyDown', 'keyUp']) await b.cdp('Input.dispatchKeyEvent', { type, key: 's', code: 'KeyS', windowsVirtualKeyCode: 83, ...(type === 'keyDown' ? { text: 's' } : {}) });
    await sleep(150);
    expect(await b.ev(`document.activeElement === document.querySelector('[data-media-q]') && document.activeElement.value === 'papers'`), `a letter typed on a result left the box reading "${await b.ev(`document.querySelector('[data-media-q]').value`)}"`);
    await b.key('Escape');

    // 3. The quiet ISRC lookup: MusicBrainz busy once, then found; never an Undo step.
    d = await waitSaved((x) => x.songs.some((s) => s.ids.isrc === ISRC), 'the ISRC after MusicBrainz was busy', 15000);
    song = d.songs.find((s) => s.ids.apple === '1001');
    expect(song.ids.musicbrainz === MBID && /^\d{4}-\d\d-\d\d$/.test(song.idsChecked), `the looked-up IDs are ${JSON.stringify(song.ids)}`);

    // 4. Remove, with Undo in the message; the form comes back with the song.
    const steps = await b.ev(`__allmylifeUndo.labels().length`);
    await tap('[data-media-list] [data-song-remove="1"]');
    await b.waitFor(`document.querySelectorAll('[data-media-list] .song').length === 1`, 3000);
    d = await waitSaved((x) => x.events.find((e) => e.id === target.id).songs.length === 1 && !x.songs.some((s) => s.artist === 'Mira Sol'), 'the removed song gone');
    expect(/^Removed “Paper Lanterns”Undo$/.test(await b.ev(`document.querySelector('#toast').textContent`)), `the remove message reads "${await b.ev(`document.querySelector('#toast').textContent`)}"`);
    await b.click('#toast button');
    await b.waitFor(`document.querySelectorAll('#popover [data-media-list] .song').length === 2`, 4000).catch(() => { throw new Error('Undo did not bring the song back into the open form'); });
    d = await waitSaved((x) => x.events.find((e) => e.id === target.id).songs.length === 2 && x.songs.some((s) => s.artist === 'Mira Sol'), 'the song back after Undo');
    expect((await b.ev(`__allmylifeUndo.labels().length`)) === steps, 'Undo of a removed song left an extra step');

    // 5. Add it by hand, from a search that finds nothing.
    await search('zzzz nothing');
    await b.waitFor(`/Nothing found for “zzzz nothing”/.test(document.querySelector('[data-media-status]').textContent)`, 4000).catch(async () => { throw new Error(`an empty search reads "${await status()}"`); });
    await tap('[data-media-status] [data-media-hand-open]');
    expect(await b.ev(`document.activeElement.matches('[data-hand-title]') && document.activeElement.value === 'zzzz nothing' && document.querySelector('[data-hand-kind]').value === 'song' && !document.querySelector('[data-hand-artist]').closest('label').hidden && document.querySelector('[data-hand-year]').closest('label').hidden`), 'Add it by hand did not start from what was typed, as a song with an artist');
    await b.ev(`(() => { const t = document.querySelector('[data-hand-title]'); t.value = 'Grandma’s kitchen song'; document.querySelector('[data-hand-artist]').value = 'Grandma'; t.focus(); return 1; })()`);
    await b.key('Enter');
    await b.waitFor(`document.querySelectorAll('[data-media-list] .song').length === 3`, 3000).catch(() => { throw new Error('a song added by hand did not join the list'); });
    d = await waitSaved((x) => x.songs.some((s) => s.byHand && s.title === 'Grandma’s kitchen song' && s.artist === 'Grandma'), 'the song added by hand');

    // 6. Apple busy: the countdown, then the results; offline and unreachable: words, never an empty list.
    await b.ev(`(LLSongs._cache.clear(), 1)`);
    api.state.appleBusy = 1;
    await search('lanterns');
    await b.waitFor(`/Apple’s song search is busy\\. Trying again in \\d s…/.test(document.querySelector('[data-media-status]').textContent)`, 4000).catch(async () => { throw new Error(`a busy Apple reads "${await status()}"`); });
    await b.waitFor(`document.querySelectorAll('[data-media-results] .song-row').length === 3`, 6000).catch(async () => { throw new Error(`after busy, no results came (status: ${await status()})`); });
    await b.cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await search('harbour');
    await b.waitFor(`/You’re offline\\. Connect to the internet to search for songs\\./.test((document.querySelector('[data-media-results] .title-note.bad') || {}).textContent)`, 4000).catch(async () => { throw new Error(`offline reads "${await b.ev(`document.querySelector('[data-media-results]').textContent`)}" (status: ${await status()})`); });
    expect(await b.ev(`document.querySelectorAll('[data-media-results] .song-row').length === 0 && !!document.querySelector('[data-media-results] .title-note.bad [data-media-retry="songs"]') && !!document.querySelector('.song-credit [data-media-hand-open]')`), 'a failed search still shows a list, or offers no way on');
    await b.cdp('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    api.state.appleDrop = 2; // cut twice: the server tries a cut connection once more
    await search('paper lanterns live');
    await b.waitFor(`/Couldn’t reach Apple’s song search\\./.test(document.querySelector('[data-media-results]').textContent)`, 9000).catch(async () => { throw new Error(`Apple unreachable reads "${await b.ev(`document.querySelector('[data-media-results]').textContent`)}"`); });
    await tap('[data-media-retry="songs"]');
    await b.waitFor(`document.querySelectorAll('[data-media-results] .song-row').length === 3`, 4000).catch(async () => { throw new Error(`Try again found nothing (status: ${await status()}; Apple was asked: ${api.state.terms.join(", ")}; drops left ${api.state.appleDrop})`); });
    // Esc in the box clears it, and the next Esc closes the form.
    await b.ev(`document.querySelector('[data-media-q]').focus()`);
    await b.key('Escape');
    expect(await b.ev(`!!document.querySelector('#popover form.ev-form') && document.querySelector('[data-media-q]').value === '' && !document.querySelector('[data-media-results] .song-row')`), 'Esc in the song box did not just clear it');
    if (shots) {
      await b.ev(`document.querySelector('#popover .media-field').scrollIntoView({ block: 'center' })`);
      await b.shot(path.join(shots, 'songs-2-form.png'));
    }
    await b.key('Escape');
    await b.waitFor(`document.querySelector('#popover').hidden`, 3000).catch(() => { throw new Error('the second Esc did not close the form'); });

    // 7. Ctrl+Z takes back the last song step; Ctrl+Y puts it back.
    await b.key('z', { ctrl: true });
    d = await waitSaved((x) => x.events.find((e) => e.id === target.id).songs.length === 2 && !x.songs.some((s) => s.byHand), 'the hand-added song undone');
    await b.key('y', { ctrl: true });
    d = await waitSaved((x) => x.events.find((e) => e.id === target.id).songs.length === 3, 'the hand-added song redone');

    // 7b. A new memory with no name yet: Undo in "Removed" (a real click) puts the song back in the open form.
    const nEv = await b.ev(`__allmylifeUndo.data().events.length`);
    const nSongs = await b.ev(`__allmylifeUndo.data().songs.length`);
    await b.click('#addBtn');
    await b.waitFor(`document.querySelector('#popover form.ev-form')`, 4000);
    await b.ev(`(document.querySelector('#popover [data-reveal="media"]').click(), 1)`);
    await search('paper lanterns');
    await b.waitFor(`document.querySelectorAll('[data-media-results] .song-row').length === 3`, 4000).catch(async () => { throw new Error(`a new memory's song search found nothing (${await status()})`); });
    await b.key('Enter');
    await b.waitFor(`document.querySelectorAll('[data-media-list] .song').length === 1`, 3000).catch(() => { throw new Error('Enter in a new memory did not add the song'); });
    await tap('[data-media-list] [data-song-remove="0"]');
    await b.waitFor(`!document.querySelector('[data-media-list] .song') && !document.querySelector('#toast').hidden`, 3000);
    await b.click('#toast button');
    await b.waitFor(`document.querySelectorAll('#popover [data-media-list] .song').length === 1`, 3000).catch(() => { throw new Error('Undo in a new memory with no name lost the song or the form'); });
    await tap('[data-media-list] [data-song-remove="0"]');
    await b.key('Escape');
    await b.waitFor(`document.querySelector('#popover').hidden`, 3000).catch(() => { throw new Error('Esc did not close the new memory form'); });
    expect((await b.ev(`__allmylifeUndo.data().events.length`)) === nEv && (await b.ev(`__allmylifeUndo.data().songs.length`)) === nSongs, 'a new memory with no name that was closed left a memory or a song behind');

    // 8. Reopen: the songs are still there, on the card, as a note on the mark, and in Your library.
    await b.reload();
    await b.waitFor(`window.__allmylifeUndo && document.querySelectorAll('#lanes [data-ev]').length > 5`, 10000);
    await sleep(300);
    expect(await b.ev(`!!document.querySelector('#lanes [data-ev="${target.id}"] .song-badge')`), 'the memory has no music note on the timeline');
    await b.click(`#lanes [data-ev="${target.id}"] .shape`);
    await b.waitFor(`document.querySelector('#popover .card-songs')`, 4000).catch(() => { throw new Error('the memory card shows no songs'); });
    const lines = await b.ev(`[...document.querySelectorAll('#popover .card-songs li')].map((l) => l.textContent.replace(/\\s+/g, ' ').trim())`);
    expect(lines.length === 3 && /^Paper LanternsThe Harbour Lights·Low Tide \(2009\)·4:01 Open in Apple Music$/.test(lines[0]) && /^Grandma’s kitchen songGrandma$/.test(lines[2]), `the card's song lines read ${JSON.stringify(lines)}`);
    if (shots) {
      await b.ev(`(() => { const st = document.querySelector('#popover .card-stage'); st.scrollTop = st.scrollHeight; return 1; })()`);
      await sleep(400);
      await b.shot(path.join(shots, 'songs-3-card.png'));
    }
    await b.ev(`document.querySelector('#popover [data-close]').click()`);
    // Your library (it replaced Your music): the three songs, each with its memory; its find box narrows them.
    await b.click('#libraryBtn');
    await b.waitFor(`!document.querySelector('#libPanel').hidden && document.querySelectorAll('#libPanel [data-lib-item^="s:"]').length === 3`, 3000).catch(() => { throw new Error('Your library does not show the three songs'); });
    expect(await b.ev(`[...document.querySelectorAll('#libPanel .lib-item')].every((li) => (li.querySelector('.lib-sub') || {}).textContent)`), 'a song does not say who sings it');
    await b.click('#libPanel [data-lib-item^="s:"]');
    expect(await b.ev(`document.querySelector('#libPanel .lib-side .ml-mem span').textContent === ${JSON.stringify(target.title)}`), 'a song opened in Your library does not show its memory');
    expect(await b.ev(`__allmylifeUndo.data().songs.some((x) => x.ids.isrc === '${ISRC}')`), 'the ISRC was not saved');
    await b.ev(`(() => { const q = document.querySelector('[data-lib-q]'); q.value = 'grandma'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    expect(await b.ev(`document.querySelectorAll('#libPanel .lib-item').length === 1`), 'finding a song in Your library did not narrow the list');
    if (shots) await b.shot(path.join(shots, 'songs-4-music.png'));
    await b.click('[data-lib-close]');
    await b.waitFor(`document.querySelector('#libPanel').hidden`, 3000).catch(() => { throw new Error('Your library did not close'); });
    expect(await b.ev(`!document.querySelector('#menu [data-act="music"]')`), 'the menu still has Your music');

    // 9. The search box finds memories by their songs.
    await b.click('#search');
    await b.type('kitchen song');
    await b.waitFor(`!document.querySelector('#searchResults').hidden && document.querySelector('#searchResults').textContent.includes(${JSON.stringify(target.title)})`, 3000).catch(() => { throw new Error('searching for a song does not find its memory'); });
    await b.key('Escape');
    // 10. The older file: everything it had, plus fields AllMyLife doesn't know, is still in the saved file.
    d = saved();
    const o = d.events.find((e) => e.id === ordinary.id);
    expect(d.futureList && d.futureList[0].a === 1 && d.settings.futureSetting === 'on' && o && o.mood && o.mood.level === 3, `fields AllMyLife doesn't know were dropped: ${JSON.stringify({ futureList: d.futureList, futureSetting: d.settings.futureSetting, mood: o && o.mood })}`);
    const raw = fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8');
    expect(!/"(__proto__|constructor|prototype)"\s*:/.test(raw) && !(await b.ev(`({}).polluted === undefined ? 0 : 1`)) && !Object.prototype.polluted, 'a __proto__, constructor or prototype key reached the saved file or the page');
    expect(d.events.length === demo.events.length && demo.events.every((e) => d.events.some((x) => x.id === e.id && x.title === e.title && x.start === e.start)), 'memories of the older file changed or went missing');
    expect(d.events.filter((e) => e.songs).length === 1, 'memories that have no songs were given a songs field');
    // 11. Deleting the memory takes its songs with it, in the same step; Undo brings both back.
    const gone = await b.ev(`(() => { __allmylifeUndo.change((D) => { D.events = D.events.filter((e) => e.id !== ${JSON.stringify(target.id)}); }, 'Delete'); return __allmylifeUndo.data().songs.length; })()`);
    expect(gone === 0, `deleting the only memory with songs left ${gone} songs behind`);
    const back = await b.ev(`(() => { __allmylifeUndo.undo(); const D = __allmylifeUndo.data(); return D.songs.length + ' ' + D.events.find((e) => e.id === ${JSON.stringify(target.id)}).songs.length; })()`);
    expect(back === '3 3', `Undo after deleting the memory brought back ${back} (songs, the memory's songs)`);

    // 12. IDs that arrive in the middle of a drag wait until it ends: the memory is never saved half-moved,
    // and a cancelled drag leaves Undo as it was. A live version gets the live recording's IDs.
    await b.ev(`(() => { __allmylifeUndo.change((D) => { D.songs.push({ id: 's_live', title: 'Paper Lanterns', versionTitle: 'Paper Lanterns (Live at the Pier)', artist: 'The Harbour Lights', album: 'Live at the Pier', year: '2012', length: 268000, kind: 'Live', ids: { apple: '1002', isrc: '', musicbrainz: '' } }); D.events.find((e) => e.id === ${JSON.stringify(target.id)}).songs.push('s_live'); }, 'Add a live song'); return 1; })()`);
    await waitSaved((x) => x.songs.some((s) => s.id === 's_live'), 'the live song');
    const orig = (({ start, end }) => ({ start, end }))(saved().events.find((e) => e.id === target.id));
    api.state.mbHold = 1500;
    const answered = api.state.mbAnswered;
    await b.reload();
    await b.waitFor(`window.__allmylifeUndo && document.querySelectorAll('#lanes [data-ev]').length > 5`, 10000);
    const bar = await b.ev(`(() => { const r = document.querySelector('#lanes [data-ev="${target.id}"] .shape').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    const mouse = (type, x, buttons) => b.cdp('Input.dispatchMouseEvent', { type, x, y: bar.y, button: 'left', buttons, clickCount: 1 });
    await mouse('mouseMoved', bar.x, 0);
    await mouse('mousePressed', bar.x, 1);
    for (let i = 1; i <= 8; i++) await mouse('mouseMoved', bar.x + i * 10, 1);
    expect(await b.ev(`__allmylifeUndo.data().events.find((e) => e.id === ${JSON.stringify(target.id)}).start !== ${JSON.stringify(orig.start)}`), 'the drag did not move the memory');
    // The lookup starts 4 s after opening; MusicBrainz answers its two requests late, while the drag goes on.
    const until = Date.now() + 15000;
    while (api.state.mbAnswered < answered + 2 && Date.now() < until) await sleep(100);
    expect(api.state.mbAnswered >= answered + 2, 'MusicBrainz was never asked during the drag');
    await sleep(600);
    let mid = saved();
    expect(mid.events.find((e) => e.id === target.id).start === orig.start, 'IDs found during a drag saved the memory half-moved');
    await b.key('Escape'); // put it back
    await mouse('mouseReleased', bar.x + 80, 0);
    api.state.mbHold = 0;
    d = await waitSaved((x) => (x.songs.find((s) => s.id === 's_live') || { ids: {} }).ids.musicbrainz, 'the live song\'s IDs after the drag');
    const live = d.songs.find((s) => s.id === 's_live');
    expect(live.ids.musicbrainz === 'aaaaaaaa-0000-4000-8000-000000000001' && live.ids.isrc === 'GBAAA0900099', `the live song got ${JSON.stringify(live.ids)}`);
    expect(d.events.find((e) => e.id === target.id).start === orig.start && d.events.find((e) => e.id === target.id).end === orig.end, 'a cancelled drag left the memory moved in the saved file');
    // An unrelated change and its Undo leave the memory where it was.
    const other = await b.ev(`__allmylifeUndo.data().events.find((e) => e.id !== ${JSON.stringify(target.id)} && e.start).id`);
    await b.ev(`(() => { __allmylifeUndo.change((D) => { D.events.find((e) => e.id === ${JSON.stringify(other)}).title += ' (renamed)'; }, 'Rename'); __allmylifeUndo.undo(); return 1; })()`);
    const after = await b.ev(`(({ start, end }) => ({ start, end }))(__allmylifeUndo.data().events.find((e) => e.id === ${JSON.stringify(target.id)}))`);
    expect(after.start === orig.start && after.end === orig.end, `after an unrelated Undo the dragged memory reads ${JSON.stringify(after)}, not ${JSON.stringify(orig)}`);
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 400)}`);
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

// AllMyLife's own search limit: wait for room twice, then say so (never "Apple is busy").
async function slowLimit() {
  const L = require('../public/songs.js');
  const real = global.fetch;
  let calls = 0;
  const seen = [];
  global.fetch = async () => (calls++, { status: 429, ok: false, json: async () => ({ error: 'slow', retryIn: 500 }) });
  try {
    let err = null;
    try {
      await L.search('a slow limit check', { onStatus: (st) => seen.push(st.kind) });
    } catch (e) {
      err = e;
    }
    expect(err && err.kind === 'slow' && calls === 3 && seen.join(',') === 'slow,slow', `over AllMyLife's limit: ${err && err.kind}, ${calls} requests, waits ${seen.join(',')}`);
    expect(/a lot of searches/.test(L.failText(err)) && !/Apple/.test(L.failText(err)), `over AllMyLife's limit it says "${L.failText(err)}"`);
  } finally {
    global.fetch = real;
  }
}

async function check({ shots = null } = {}) {
  logic();
  await slowLimit();
  const api = await stub();
  try {
    await serverLimits(api);
    await app(api, shots);
  } finally {
    await api.close();
  }
}

module.exports = { check };
if (require.main === module) {
  const args = process.argv.slice(2);
  const shots = args.includes('--shots') ? path.resolve(args[args.indexOf('--shots') + 1]) : null;
  check({ shots }).then(() => console.log('  ✓ songs'), (err) => {
    console.error(`  ✗ songs: ${err.message}`);
    process.exit(1);
  });
}
