#!/usr/bin/env node
/*
 * Movies, series and games in memories, and Your library: each person's own search keys, the search
 * through AllMyLife's server (TMDB and RAWG), the one search box in the memory form (its All, Songs, Movies,
 * Series and Games tabs), Undo, saving and reopening, the card, and the Your library panel. Never goes
 * online: a local stub stands in for TMDB and RAWG (ALLMYLIFE_TITLES_API) and for Apple's song search
 * (ALLMYLIFE_SONGS_API, as the All tab asks it too), and their pictures are blocked in the test browser.
 *
 *   node tests/titles.cjs                 or   npm test -- --only titles
 *   node tests/titles.cjs --shots <dir>   also save pictures of the form, the keys, the card and Your library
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

// ── Made-up keys and answers, in TMDB's and RAWG's shapes ────────────────
const TMDB_KEY = 'aaaabbbbccccdddd0000111122223333'; // TMDB's short key (sent in the address)
const TMDB_TOKEN = `eyJ${'x'.repeat(120)}.yyyy.zzzz`; // its long read access token (sent as a header)
const RAWG_KEY = '0123456789abcdef0123456789abcdef';
const MOVIES = [
  { media_type: 'movie', id: 116149, title: 'Paddington', original_title: 'Paddington', release_date: '2014-11-24', poster_path: '/padd1.jpg' },
  { media_type: 'person', id: 5, name: 'Paddy Considine' }, // not a movie or series
  { media_type: 'movie', id: 346648, title: 'Paddington 2', original_title: 'Paddington 2', release_date: '2017-11-09', poster_path: '/padd2.jpg', backdrop_path: '/padd2wide.jpg', overview: 'Paddington takes on odd jobs to buy Aunt Lucy a pop-up book. When it is stolen, he and the Browns set out to catch the thief.' },
  { media_type: 'tv', id: 90001, name: 'The Adventures of Paddington', original_name: 'The Adventures of Paddington', first_air_date: '2019-12-20', poster_path: '/paddtv.jpg' },
  { media_type: 'movie', id: 516486, title: 'Paddington in Peru', original_title: 'Paddington in Peru', release_date: '2024-11-08', poster_path: 'javascript:alert(1)' }, // a bad poster address goes
];
const GAMES = [{ id: 58175, slug: 'paddington-adventures-in-london', name: 'Paddington: Adventures in London', released: '2023-11-03', background_image: 'https://media.rawg.io/media/games/abc/def.jpg', platforms: [{ platform: { name: 'PC' } }, { platform: { name: 'Nintendo Switch' } }, { platform: { name: 'PlayStation 4' } }, { platform: { name: 'Xbox One' } }] }];

// Four songs for the All tab (one more than it shows, so it offers "See all"), in Apple's shape.
const S = (id, name, artist) => ({ kind: 'song', trackId: id, trackName: name, artistName: artist, artistId: id + 100, collectionName: `${name} - Single`, collectionId: id + 50000, releaseDate: '2015-03-01T07:00:00Z', trackTimeMillis: 200000 + id, artworkUrl100: `https://is1-ssl.mzstatic.com/image/thumb/test/${id}/100x100bb.jpg`, trackViewUrl: `https://music.apple.com/us/album/test/${id + 50000}?i=${id}` });
const SONGS = [S(701, 'Paddington Bear', 'Mira Sol'), S(702, 'Paddle Out', 'The Harbour Lights'), S(703, 'Paddy Fields', 'Low Tide Band'), S(704, 'Padded Room', 'North Pier')];

function stub() {
  // slowDetails: ms before Paddington 2's details come; peruBusy: how many times Paddington in Peru's
  // details are refused as busy; rawgSlow: ms before RAWG answers a key check.
  const state = { tmdbBusy: 0, rawgBusy: 0, slowDetails: 0, peruBusy: 0, rawgSlow: 0, calls: [] };
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const json = (status, obj) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(obj));
    };
    state.calls.push({ path: u.pathname, q: Object.fromEntries(u.searchParams), auth: req.headers.authorization || '' });
    if (u.pathname.startsWith('/tmdb/3/')) {
      const ok = u.searchParams.get('api_key') === TMDB_KEY || req.headers.authorization === `Bearer ${TMDB_TOKEN}`;
      if (!ok) return json(401, { status_message: 'Invalid API key' });
      const p = u.pathname.slice(7);
      if (p === '/configuration') return json(200, { images: {} });
      if (p === '/search/multi' || p === '/search/movie' || p === '/search/tv') {
        if (state.tmdbBusy > 0) return (state.tmdbBusy--, json(429, {}));
        const hits = /padd/i.test(u.searchParams.get('query') || '') ? MOVIES : [];
        if (p === '/search/multi') return json(200, { results: hits });
        // The movie and TV searches give only their kind, without media_type.
        const want = p === '/search/movie' ? 'movie' : 'tv';
        return json(200, { results: hits.filter((t) => t.media_type === want).map(({ media_type, ...t }) => t) });
      }
      if (p === '/movie/346648') return setTimeout(() => json(200, { id: 346648, runtime: 103, imdb_id: 'tt4468740', credits: { crew: [{ job: 'Director', name: 'Paul King' }], cast: [{ name: 'Hugh Grant', order: 1 }, { name: 'Ben Whishaw', order: 0 }] } }), state.slowDetails);
      if (p === '/movie/516486') {
        if (state.peruBusy > 0) return (state.peruBusy--, json(503, {}));
        return json(200, { id: 516486, runtime: 106, imdb_id: 'tt5822536', overview: 'Paddington looks for Aunt Lucy.', credits: { crew: [{ job: 'Director', name: 'Dougal Wilson' }] } });
      }
      if (p === '/movie/116149') return json(200, { id: 116149, release_date: '2014-11-24', runtime: 95, imdb_id: 'tt1109624', credits: { crew: [{ job: 'Producer', name: 'David Heyman' }, { job: 'Director', name: 'Paul King' }] } });
      if (p === '/tv/90001') return json(200, { id: 90001, first_air_date: state.noDay ? '' : '2019-12-20', number_of_seasons: 3, in_production: true, last_air_date: '2024-02-01', created_by: [{ name: 'Jon Foster' }] });
      return json(404, {});
    }
    if (u.pathname === '/search') return json(200, { results: /padd/i.test(u.searchParams.get('term') || '') ? SONGS : [] }); // Apple
    if (u.pathname.startsWith('/ws/2/recording')) return json(200, { recordings: [] }); // MusicBrainz
    if (u.pathname.startsWith('/rawg/api/')) {
      if (u.searchParams.get('key') !== RAWG_KEY) return json(401, { error: 'The key parameter is not provided' });
      const p = u.pathname.slice(9);
      if (p === '/platforms/lists/parents') return setTimeout(() => json(200, { results: [] }), state.rawgSlow);
      if (p === '/games') {
        if (state.rawgBusy > 0) return (state.rawgBusy--, json(503, {}));
        return json(200, { results: /padd/i.test(u.searchParams.get('search') || '') ? GAMES : [] });
      }
      if (p === '/games/58175') return setTimeout(() => json(200, { id: 58175, released: state.noDay ? null : GAMES[0].released }), state.dayWait || 0);
      return json(404, {});
    }
    json(404, {});
  });
  state.titleCalls = () => state.calls.filter((c) => c.path.startsWith('/tmdb/') || c.path.startsWith('/rawg/'));
  state.songCalls = () => state.calls.filter((c) => c.path === '/search');
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve({ state, url: `http://127.0.0.1:${srv.address().port}`, close: () => new Promise((r) => srv.close(r)) })));
}

// ── Part 1, in Node: what a pick saves, and checking saved records ──────
async function logic() {
  const L = require('../public/titles.js');
  const movie = L.record({ kind: 'movie', id: '116149', title: 'Paddington', year: '2014', cover: 'https://image.tmdb.org/t/p/w185/padd1.jpg' }, { by: 'Paul King', length: 95, imdb: 'tt1109624' });
  expect(movie.kind === 'movie' && movie.ids.tmdb === '116149' && movie.ids.imdb === 'tt1109624' && movie.by === 'Paul King' && movie.length === 95 && movie.link === 'https://www.themoviedb.org/movie/116149' && /image\.tmdb\.org/.test(movie.cover), `a picked movie saves ${JSON.stringify(movie)}`);
  expect(L.metaParts(movie).join(' · ') === 'Movie · 2014 · 1h 35m', `a movie reads ${L.metaParts(movie).join(' · ')}`);
  const series = L.record({ kind: 'series', id: '90001', title: 'The Adventures of Paddington', year: '2019' }, { by: 'Jon Foster', seasons: 3, ongoing: true });
  expect(L.metaParts(series).join(' · ') === 'Series · 2019– · 3 seasons' && series.link === 'https://www.themoviedb.org/tv/90001', `a series reads ${L.metaParts(series).join(' · ')}`);
  const game = L.record({ kind: 'game', id: '58175', slug: 'paddington-adventures-in-london', title: 'Paddington: Adventures in London', year: '2023', platforms: ['PC', 'Nintendo Switch', 'PlayStation 4', 'Xbox One'], cover: 'https://media.rawg.io/media/crop/600/400/games/abc/def.jpg' });
  expect(L.metaParts(game).join(' · ') === 'Game · 2023 · PC, Switch, PS4 +1' && game.ids.rawg === '58175' && game.link === 'https://rawg.io/games/paddington-adventures-in-london', `a game reads ${L.metaParts(game).join(' · ')} ${JSON.stringify(game)}`);
  expect(L.sameTitle(movie, { ...movie, title: 'Other' }) && !L.sameTitle(movie, series) && !L.sameTitle(movie, { kind: 'movie', ids: { tmdb: '1' } }) && L.sameTitle(L.byHand('Quiz Night', 'series', '1995'), L.byHand('quiz night', 'series', '1995')) && !L.sameTitle(L.byHand('Quiz Night', 'series', '1995'), L.byHand('Quiz Night', 'movie', '1995')), 'the same movie, series or game is not recognised');
  // A damaged record: bad values go, IDs for later services stay, addresses that aren't TMDB's, RAWG's or their pages go.
  for (const released of [{ toString: null }, ['2018-04-20'], '2018-02-31', 20180420]) expect(!('released' in L.clean({ kind: 'game', title: 'x', ids: {}, released })), `a damaged release date was kept, or stopped the file: ${typeof released}`);
  expect(L.clean({ kind: 'game', title: 'x', ids: {}, released: '2018-04-20' }).released === '2018-04-20', 'a release date was dropped');
  const c = L.clean({ kind: 'book', title: 'x'.repeat(300), year: '20x4', endYear: 'soon', by: 7, length: -3, seasons: 1e9, platforms: ['PC', 5, ''], ids: { tmdb: 'abc', rawg: '42', imdb: 'nope', letterboxd: 'paddington', __proto__: { evil: 1 }, Bad: 'x' }, cover: 'https://evil.example/a.jpg', link: 'javascript:alert(1)', byHand: 'yes' });
  expect(c.kind === 'movie' && c.title.length === 200 && c.year === '' && c.endYear === undefined && c.by === undefined && !c.length && !c.seasons && c.platforms.join() === 'PC' && c.ids.rawg === '42' && !c.ids.tmdb && !c.ids.imdb && c.ids.letterboxd === 'paddington' && !('Bad' in c.ids) && !('evil' in c.ids) && !c.cover && !c.link && !c.byHand, `a damaged record was checked as ${JSON.stringify(c)}`);
  const odd = JSON.parse('{"toString":1,"valueOf":1}');
  let hostile = null;
  try { hostile = L.clean({ title: odd, year: odd, kind: odd, by: odd, cover: odd, link: odd, platforms: odd, ids: { tmdb: odd } }); } catch (e) { hostile = String(e); }
  expect(hostile && hostile.title === 'Untitled' && hostile.kind === 'movie' && hostile.year === '', `a record with values that can't become text was checked as ${JSON.stringify(hostile)}`);
  // Saved before TMDB's details came: marked, kept through a check, and unmarked once they come.
  const early = L.record({ kind: 'movie', id: '116149', title: 'Paddington', year: '2014' });
  expect(early.needsDetails === true && !early.by && !L.record({ kind: 'game', id: '1', title: 'G' }).needsDetails && !movie.needsDetails, `a movie without its details saves ${JSON.stringify(early)}`);
  expect(L.clean(early).needsDetails === true && !L.clean({ ...early, needsDetails: 'yes' }).needsDetails && !L.clean({ kind: 'game', title: 'G', ids: { rawg: '1' }, needsDetails: true }).needsDetails, 'the details mark is not checked on loading');
  const filled = L.withDetails({ id: 't_1', ...early, rating: 5 }, { by: 'Paul King', length: 95, imdb: 'tt1109624' });
  expect(!('needsDetails' in filled) && filled.by === 'Paul King' && filled.length === 95 && filled.ids.imdb === 'tt1109624' && filled.ids.tmdb === '116149' && filled.id === 't_1' && filled.rating === 5, `details put on a saved movie give ${JSON.stringify(filled)}`);
  // details(): AllMyLife's limit (429) or a busy TMDB (503) is waited out once; then null, never {}.
  const realFetch = global.fetch;
  const replies = [];
  let asked = 0;
  global.fetch = async () => {
    asked++;
    const [status, body] = replies.shift() || [500, {}];
    return { ok: status === 200, status, json: async () => body };
  };
  try {
    replies.push([503, { retryIn: 1 }], [200, { by: 'Paul King', length: 95 }]);
    let got = await L.details('movie', '116149');
    expect(got && got.by === 'Paul King' && asked === 2, `after one busy answer the details came back as ${JSON.stringify(got)} (${asked} asks)`);
    asked = 0;
    replies.push([429, { retryIn: 1 }], [429, { retryIn: 1 }], [200, { by: 'x' }]);
    got = await L.details('movie', '116149');
    expect(got === null && asked === 2, `two limits in a row gave ${JSON.stringify(got)} after ${asked} asks`);
    replies.length = 0;
    asked = 0;
    replies.push([502, { error: 'server' }]);
    got = await L.details('movie', '116149');
    expect(got === null && asked === 1, `a failed service gave ${JSON.stringify(got)} after ${asked} asks`);
  } finally {
    global.fetch = realFetch;
  }
}

// ── Part 2, the server: keys, search, details, limits, who may ask ──────
async function serverPart(api) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-titles-srv-'));
  const keysFile = path.join(dir, 'elsewhere', 'search-keys.json');
  const port = 4798;
  const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...process.env, ALLMYLIFE_PORT: String(port), ALLMYLIFE_DATA_DIR: dir, ALLMYLIFE_KEYS_FILE: keysFile, ALLMYLIFE_TITLES_API: api.url, ALLMYLIFE_TITLES_PER_MINUTE: '16' }, stdio: 'pipe', windowsHide: true });
  try {
    await new Promise((resolve, reject) => {
      child.stdout.on('data', (d) => String(d).includes('AllMyLife is running') && resolve());
      child.on('exit', () => reject(new Error('the titles test server stopped')));
      setTimeout(() => reject(new Error('the titles test server did not start')), 8000);
    });
    const ask = (method, url, body, headers = {}) => new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: { Host: `localhost:${port}`, 'Sec-Fetch-Site': 'same-origin', ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers } }, (res) => {
        let b = '';
        res.on('data', (c) => (b += c));
        res.on('end', () => resolve({ status: res.statusCode, body: b, json: (() => { try { return JSON.parse(b); } catch { return null; } })() }));
      });
      req.on('error', reject);
      req.end(body ? JSON.stringify(body) : undefined);
    });
    let r = await ask('GET', '/api/titles/keys');
    expect(r.status === 200 && r.json.tmdb === false && r.json.rawg === false, `with no keys, the keys answer ${r.body}`);
    r = await ask('GET', '/api/titles/search?term=paddington');
    expect(r.status === 200 && r.json.missing.join() === 'tmdb,rawg' && !api.state.calls.length, `a search with no keys answered ${r.body} and asked the services ${api.state.calls.length} times`);
    // A key is checked before it is kept; a refused one is never saved.
    r = await ask('PUT', '/api/titles/keys', { service: 'tmdb', key: 'wrongwrongwrongwrongwrong' });
    expect(r.status === 400 && r.json.error === 'key' && !fs.existsSync(keysFile), `a refused TMDB key answered ${r.status} ${r.body}`);
    r = await ask('PUT', '/api/titles/keys', { service: 'tmdb', key: '<script>' });
    expect(r.status === 400 && r.json.error === 'key', `a key with odd characters answered ${r.status}`);
    r = await ask('PUT', '/api/titles/keys', { service: 'tmdb', key: TMDB_KEY }, { 'Sec-Fetch-Site': 'cross-site' });
    expect(r.status === 403, `another site could set a key (${r.status})`);
    r = await ask('PUT', '/api/titles/keys', { service: 'tmdb', key: TMDB_KEY });
    expect(r.status === 200 && r.json.tmdb === true && r.json.rawg === false, `a good TMDB key answered ${r.status} ${r.body}`);
    r = await ask('PUT', '/api/titles/keys', { service: 'rawg', key: RAWG_KEY });
    expect(r.status === 200 && r.json.rawg === true, `a good RAWG key answered ${r.status} ${r.body}`);
    expect(JSON.parse(fs.readFileSync(keysFile, 'utf8')).rawg === RAWG_KEY && !fs.existsSync(path.join(dir, 'search-keys.json')), 'the keys were not kept in the keys file (or went into the memories folder)');
    r = await ask('GET', '/api/titles/keys');
    expect(!r.body.includes(TMDB_KEY) && !r.body.includes(RAWG_KEY), 'the page was sent a key back');
    // One search asks both; only the fields the page needs come back.
    api.state.calls.length = 0;
    r = await ask('GET', '/api/titles/search?term=padd&lang=en-GB');
    expect(r.status === 200 && r.json.movies.length === 3 && r.json.series.length === 1 && r.json.games.length === 1 && !r.json.missing.length, `a search through the server answered ${r.status} ${r.body.slice(0, 300)}`);
    const [m1] = r.json.movies;
    expect(m1.title === 'Paddington' && m1.year === '2014' && m1.cover === 'https://image.tmdb.org/t/p/w185/padd1.jpg' && !r.json.movies[2].cover, `the first movie came back as ${JSON.stringify(m1)} (and a bad poster as ${r.json.movies[2].cover})`);
    expect(r.json.games[0].cover === 'https://media.rawg.io/media/crop/600/400/games/abc/def.jpg' && r.json.games[0].platforms.length === 4, `the game came back as ${JSON.stringify(r.json.games[0])}`);
    const tm = api.state.calls.find((c) => c.path === '/tmdb/3/search/multi');
    const rg = api.state.calls.find((c) => c.path === '/rawg/api/games');
    expect(tm && tm.q.query === 'padd' && tm.q.api_key === TMDB_KEY && tm.q.language === 'en-GB' && rg && rg.q.search === 'padd', `the services were asked ${JSON.stringify(api.state.calls)}`);
    // One service busy: the other's results still come.
    api.state.rawgBusy = 1;
    r = await ask('GET', '/api/titles/search?term=padd');
    expect(r.status === 200 && r.json.failed.rawg === 'busy' && r.json.movies.length === 3 && !r.json.games.length, `RAWG busy answered ${r.body.slice(0, 200)}`);
    // Details once picked.
    r = await ask('GET', '/api/titles/details?kind=movie&id=116149');
    expect(r.status === 200 && r.json.by === 'Paul King' && r.json.length === 95 && r.json.imdb === 'tt1109624', `a movie's details answered ${r.body}`);
    r = await ask('GET', '/api/titles/details?kind=series&id=90001');
    expect(r.status === 200 && r.json.seasons === 3 && r.json.ongoing === true && r.json.by === 'Jon Foster', `a series' details answered ${r.body}`);
    r = await ask('GET', '/api/titles/details?kind=movie&id=../../x');
    expect(r.status === 400, `a crafted id was passed on (${r.status})`);
    // TMDB's long token goes as a header, never in the address.
    r = await ask('PUT', '/api/titles/keys', { service: 'tmdb', key: TMDB_TOKEN });
    expect(r.status === 200, `TMDB's read access token answered ${r.status} ${r.body}`);
    const viaToken = api.state.calls.filter((c) => c.path === '/tmdb/3/configuration').pop();
    expect(viaToken.auth === `Bearer ${TMDB_TOKEN}` && !viaToken.q.api_key, 'the long token was not sent as a header');
    // The Movies and Series tabs ask TMDB's movie or TV search, so people and the other kind take no places.
    api.state.calls.length = 0;
    r = await ask('GET', '/api/titles/search?term=padd&only=tmdb&kind=movie');
    expect(r.status === 200 && r.json.movies.length === 3 && !r.json.series.length && r.json.movies[0].title === 'Paddington' && api.state.calls.length === 1 && api.state.calls[0].path === '/tmdb/3/search/movie', `a Movies tab search answered ${r.body.slice(0, 200)} after asking ${JSON.stringify(api.state.calls.map((c) => c.path))}`);
    r = await ask('GET', '/api/titles/search?term=padd&only=tmdb&kind=tv');
    expect(r.status === 200 && r.json.series.length === 1 && !r.json.movies.length && api.state.calls[1].path === '/tmdb/3/search/tv', `a Series tab search answered ${r.body.slice(0, 200)}`);
    // Two saves at once: one waiting on RAWG to check its key, one removing TMDB's. Neither undoes the other.
    api.state.rawgSlow = 800;
    const slowSave = ask('PUT', '/api/titles/keys', { service: 'rawg', key: RAWG_KEY });
    await sleep(250);
    r = await ask('PUT', '/api/titles/keys', { service: 'tmdb', key: '' });
    const r2 = await slowSave;
    api.state.rawgSlow = 0;
    const kept = JSON.parse(fs.readFileSync(keysFile, 'utf8'));
    expect(r.status === 200 && r2.status === 200 && r2.json.tmdb === false && r2.json.rawg === true && !('tmdb' in kept) && kept.rawg === RAWG_KEY, `two overlapping key saves left ${JSON.stringify(Object.keys(kept))} (answers ${r.body} and ${r2.body})`);
    // Who may ask, and AllMyLife's own limit (16 calls a minute; a search is 2, or 1 with one key).
    r = await ask('GET', '/api/titles/search?term=padd', null, { Origin: 'https://evil.example' });
    expect(r.status === 403, `a search from another site was answered (${r.status})`);
    let last = null;
    for (let i = 0; i < 8 && (!last || last.status === 200); i++) last = await ask('GET', `/api/titles/search?term=padd${i}`);
    expect(last.status === 429 && last.json.error === 'slow' && last.json.retryIn > 0, `over AllMyLife's limit a search answered ${last.status} ${last.body.slice(0, 100)}`);
    // Removing a key.
    r = await ask('PUT', '/api/titles/keys', { service: 'rawg', key: '' });
    expect(r.status === 200 && r.json.rawg === false && !('rawg' in JSON.parse(fs.readFileSync(keysFile, 'utf8'))), `removing the RAWG key answered ${r.body}`);
    // The page may show TMDB's posters and RAWG's pictures, and connect to nothing but AllMyLife.
    const page = await new Promise((resolve) => http.get({ host: '127.0.0.1', port, path: '/', headers: { Host: `localhost:${port}` } }, (res) => { res.resume(); resolve(res.headers['content-security-policy'] || ''); }));
    expect(/img-src [^;]*https:\/\/image\.tmdb\.org https:\/\/media\.rawg\.io;/.test(page) && /connect-src 'self';/.test(page), `the page's security policy is ${page}`);
  } finally {
    child.kill();
    await sleep(300);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

// ── Part 3, the app ─────────────────────────────────────────────────────
async function app(api, shots) {
  const browser = require('./browser.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-titles-'));
  const demo = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/demo-timeline.json'), 'utf8'));
  demo.settings = { ...demo.settings, tourDone: true, seenVersion: VERSION };
  // A record a newer AllMyLife wrote, with a field this one doesn't know: it must survive a save.
  const kept = demo.events.find((e) => e.start && !e.end);
  kept.titles = ['t_quiz'];
  demo.titles = [{ id: 't_quiz', kind: 'series', title: 'Quiz Night', year: '1996', ids: {}, byHand: true, rating: 5 }];
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify(demo));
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
  const b = await browser.open({ dataDir: dir, width: 1400, height: 900, env: { ALLMYLIFE_TITLES_API: api.url, ALLMYLIFE_SONGS_API: api.url, ALLMYLIFE_KEYS_FILE: path.join(dir, 'keys', 'search-keys.json') } });
  try {
    await b.cdp('Network.enable');
    await b.cdp('Network.setBlockedURLs', { urls: ['*tmdb.org*', '*themoviedb.org*', '*rawg.io*', '*mzstatic.com*', '*apple.com*', '*musicbrainz.org*'] }); // never online
    await b.waitFor(`window.__allmylifeUndo && window.LLTitles && document.querySelectorAll('#lanes [data-ev]').length > 5`, 10000).catch(() => { throw new Error('the timeline did not draw'); });
    await sleep(300);
    const target = await b.ev(`(() => { const w = document.querySelector('#lanesWrap').getBoundingClientRect(); const D = __allmylifeUndo.data(); for (const e of D.events) { const lay = D.layers.find((l) => l.id === e.layerId); if (!e.end || e.ongoing || !lay || lay.places === 'country') continue; const el = document.querySelector('#lanes [data-ev="' + CSS.escape(e.id) + '"] .shape'); if (!el) continue; const r = el.getBoundingClientRect(); if (r.width > 60 && r.left > w.left + 200 && r.right < w.right - 200 && r.top > w.top + 4 && r.bottom < w.bottom - 4) return { id: e.id, title: e.title }; } return null; })()`);
    expect(target, 'no memory bar on screen to add to');
    const short = target.title.length > 40 ? `${target.title.slice(0, 39)}…` : target.title;
    const openForm = async () => {
      await b.ev(`(() => { const p = document.querySelector('#popover'); if (!p.hidden) document.querySelector('#popover [data-close]').click(); return 1; })()`);
      await sleep(150);
      await b.click(`#lanes [data-ev="${target.id}"] .shape`);
      await b.waitFor(`document.querySelector('#popover [data-edit]')`, 4000).catch(() => { throw new Error('clicking the memory did not open its card'); });
      await b.click('#popover [data-edit]');
      await b.waitFor(`document.querySelector('#popover form.ev-form [data-media-q]')`, 4000).catch(() => { throw new Error('the memory form has no search box'); });
    };
    const tap = async (sel) => {
      await b.ev(`(document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'center' }), 1)`);
      await sleep(80);
      await b.click(sel);
    };
    const status = () => b.ev(`(document.querySelector('[data-media-status]') || {}).textContent || ''`);
    const listed = () => b.ev(`[...document.querySelectorAll('[data-media-list] .song')].map((x) => x.querySelector('b').textContent + ' | ' + x.querySelector('.song-meta').textContent)`);
    const search = async (text) => {
      await b.ev(`(() => { const q = document.querySelector('[data-media-q]'); q.value = ''; q.scrollIntoView({ block: 'center' }); q.focus(); return 1; })()`);
      await b.type(text);
    };
    const label = () => b.ev(`__allmylifeUndo.labels().slice(-1)[0]`);
    // The tabs as "kind=count", the open one marked *; the rows' picks; how the groups read.
    const tabState = () => b.ev(`[...document.querySelectorAll('[data-media-tab]:not([hidden])')].map((t) => t.dataset.mediaTab + (t.getAttribute('aria-selected') === 'true' ? '*' : '') + '=' + t.querySelector('[data-media-count]').textContent).join(' ')`);
    const picks = () => b.ev(`[...document.querySelectorAll('[data-media-results] .song-row')].map((r) => r.dataset.pick)`);
    const groupsRead = () => b.ev(`[...document.querySelectorAll('[data-media-results] .title-group')].map((g) => g.querySelector('h4').textContent.trim() + ':' + g.querySelectorAll('.song-row').length).join(' ')`);
    const titleRowsN = () => b.ev(`document.querySelectorAll('[data-media-results] .song-row[data-pick^="t:"]').length`);

    // 1. No keys yet: the box says how to get them, and asks nobody.
    await openForm();
    expect(await b.ev(`document.querySelectorAll('.ev-form .media-field').length === 1 && [...document.querySelectorAll('.ev-form .field > span')].filter((s) => s.textContent === 'Songs, movies, series and games').length === 1 && !document.querySelector('[data-song-q], [data-title-q]')`), 'the form does not have exactly one "Songs, movies, series and games" box');
    api.state.calls.length = 0;
    await search('padd');
    await b.waitFor(`document.querySelector('[data-media-from]').textContent === 'Also search movies, series and games'`, 4000).catch(async () => { throw new Error(`with no keys the line under the results reads "${await b.ev(`document.querySelector('[data-media-extras]').textContent`)}" (status: ${await status()})`); });
    await b.waitFor(`document.querySelectorAll('[data-media-results] .song-row').length === 4`, 4000).catch(async () => { throw new Error(`with no keys the songs did not show (status: ${await status()})`); });
    expect(!api.state.titleCalls().length, 'a search with no keys reached TMDB or RAWG');
    // All is open by default; a kind with no key shows no count.
    expect(await tabState() === 'songs*=4' && (await b.ev(`document.querySelector('[data-media-tabs]').hidden && document.querySelector('[data-media-q]').placeholder === 'Add a song'`)), `with no keys the tabs read ${await tabState()} (only songs, no tab row)`);
    expect(/^4 results\. Press Enter to add the first, or ↓ to choose\.$/.test(await status()), `with no keys the status reads "${await status()}"`);

    // 2. The keys live in Settings: the form's button opens it at the keys and the form closes, keeping
    // what was typed. A wrong key is refused, a good one is kept.
    await tap('[data-media-from] [data-title-keys]');
    await b.waitFor(`document.querySelector('.settings [data-set-keys] [data-tk="tmdb"] [data-tk-key]')`, 3000).catch(() => { throw new Error('the form\'s button did not open Settings at the keys'); });
    await b.waitFor(`document.activeElement === document.querySelector('.settings [data-tk="tmdb"] [data-tk-key]')`, 2000).catch(() => { throw new Error('Settings left the keyboard away from the first key box'); });
    expect(await b.ev(`!document.querySelector('#popover form.ev-form')`), 'the memory form stayed open behind Settings');
    expect(await b.ev(`document.querySelectorAll('.settings [data-tk] ol').length === 2`), 'Settings does not show how to get each key');
    if (shots) await b.shot(path.join(shots, 'titles-1-keys.png'));
    const putKey = async (s, key) => {
      await b.ev(`(() => { const i = document.querySelector('.settings [data-tk="${s}"] [data-tk-key]'); i.value = ${JSON.stringify(key)}; i.focus(); return 1; })()`);
      await b.key('Enter');
    };
    await putKey('tmdb', 'wrongwrongwrongwrongwrong');
    await b.waitFor(`/didn’t accept this key/.test(document.querySelector('.settings [data-tk="tmdb"] [data-tk-msg]').textContent)`, 4000).catch(() => { throw new Error('a refused key did not say so'); });
    expect(await b.ev(`!!document.querySelector('.settings')`), 'Enter in the key box closed Settings');
    await putKey('tmdb', TMDB_KEY);
    await b.waitFor(`/Saved\\. TMDB accepted/.test(document.querySelector('.settings [data-tk="tmdb"] [data-tk-msg]').textContent)`, 4000).catch(() => { throw new Error('a good TMDB key was not saved'); });
    expect(await b.ev(`!document.querySelector('.settings [data-tk="tmdb"] ol') && !!document.querySelector('.settings [data-tk="rawg"] ol')`), 'a saved key still shows how to get one');
    await putKey('rawg', RAWG_KEY);
    await b.waitFor(`/Saved\\. RAWG accepted/.test(document.querySelector('.settings [data-tk="rawg"] [data-tk-msg]').textContent)`, 4000).catch(() => { throw new Error('a good RAWG key was not saved'); });
    expect(!JSON.stringify(saved()).includes(TMDB_KEY) && !fs.existsSync(path.join(dir, 'search-keys.json')), 'a key went into the timeline or the memories folder');
    await b.click('.settings .set-foot [type="submit"]');
    await b.waitFor(`document.querySelector('#modal').hidden`, 2000);
    await openForm();
    await search('padd');

    // 3. With keys, the All tab shows each kind under its name: at most 3 rows, the count, and "See all".
    await b.waitFor(`document.querySelectorAll('[data-media-results] .song-row').length === 8`, 4000).catch(async () => { throw new Error(`after setting the keys the search showed ${await b.ev(`document.querySelectorAll('[data-media-results] .song-row').length`)} results (status: ${await status()})`); });
    expect(await groupsRead() === 'Songs:3 Movies:3 Series:1 Games:1', `the All tab's groups read ${await groupsRead()}`);
    expect(await tabState() === 'all*= songs=4 movies=3 series=1 games=1', `the tabs read ${await tabState()}`);
    expect(/^9 results\. Press Enter to add the first, or ↓ to choose\.$/.test(await status()), `the status reads "${await status()}"`);
    expect(await b.ev(`document.querySelectorAll('[data-media-go]').length === 1 && document.querySelector('[data-media-go="songs"]').textContent === 'See all 4 songs'`), 'the All tab does not offer "See all 4 songs" (and only that)');
    expect(await b.ev(`/^2023·PC, Switch, PS4 \\+1$/.test(document.querySelector('[data-pick="t:games:0"] .song-meta').textContent)`), 'the game row does not show its platforms');
    if (shots) await b.shot(path.join(shots, 'titles-2-results-all.png'));
    // ← → Home End move between the tabs (a kind's tab already answered asks nobody again).
    const asked = api.state.calls.length;
    await b.ev(`document.querySelector('[data-media-tab="all"]').focus()`);
    const onTab = (k) => b.ev(`document.activeElement === document.querySelector('[data-media-tab="${k}"]') && document.activeElement.getAttribute('aria-selected') === 'true'`);
    await b.key('ArrowRight');
    expect(await onTab('songs'), '→ did not move to the Songs tab');
    expect(await b.ev(`document.querySelectorAll('[data-media-results] .song-row').length === 4 && !document.querySelector('[data-media-results] [data-pick^="t:"]')`), 'the Songs tab does not show just the 4 songs');
    await b.key('ArrowLeft');
    expect(await onTab('all'), '← did not move back to All');
    await b.key('ArrowLeft');
    expect(await onTab('games'), '← on All did not wrap to Games');
    await b.key('Home');
    expect(await onTab('all'), 'Home did not move to All');
    await b.key('End');
    expect(await onTab('games'), 'End did not move to Games');
    expect((await picks()).join() === 't:games:0', `the Games tab shows ${(await picks()).join()}`);
    expect(api.state.calls.length === asked, 'moving between tabs that already answered asked the services again');
    await b.click('[data-media-tab="all"]');
    // "See all 4 songs" opens the Songs tab.
    await tap('[data-media-go="songs"]');
    expect(await b.ev(`document.querySelector('[data-media-tab="songs"]').getAttribute('aria-selected') === 'true' && document.querySelectorAll('[data-media-results] .song-row').length === 4 && document.activeElement.matches('.song-row')`), '"See all 4 songs" did not open the Songs tab with the keyboard on its first row');
    // The Movies tab shows only movies, and a search there asks only TMDB and RAWG, never Apple.
    await tap('[data-media-tab="movies"]');
    api.state.calls.length = 0;
    await search('padding');
    await b.waitFor(`/^3 results\\./.test(document.querySelector('[data-media-status]').textContent)`, 4000).catch(async () => { throw new Error(`a search on the Movies tab reads "${await status()}"`); });
    expect((await picks()).join() === 't:movies:0,t:movies:1,t:movies:2' && !(await b.ev(`document.querySelector('[data-media-results] .title-group')`)), `the Movies tab shows ${(await picks()).join()}`);
    expect(await b.ev(`document.querySelector('[data-media-tab="movies"]').getAttribute('aria-selected') === 'true'`), 'the Movies tab is not the open one');
    expect(api.state.titleCalls().some((c) => c.path === '/tmdb/3/search/movie' && c.q.query === 'padding') && !api.state.titleCalls().some((c) => c.path === '/tmdb/3/search/multi') && !api.state.songCalls().length, `a search on the Movies tab asked ${JSON.stringify(api.state.calls.map((c) => c.path))}`);
    if (shots) await b.shot(path.join(shots, 'titles-2b-results-movies.png'));

    // 4. Enter adds the open tab's top result (with TMDB's details), as its own Undo step.
    await b.ev(`document.querySelector('[data-media-q]').focus()`);
    await b.key('Enter');
    await b.waitFor(`document.querySelectorAll('[data-media-list] .song').length === 1`, 4000).catch(() => { throw new Error('Enter did not add the first result'); });
    expect(await b.ev(`!!document.querySelector('#popover form.ev-form')`), 'Enter in the box closed the form');
    expect(/^Added “Paddington”\.$/.test(await status()), `after adding, the status reads "${await status()}"`);
    // TMDB's details follow on their own, without an Undo step of their own.
    await b.waitFor(`[...document.querySelectorAll('[data-media-list] .song')].some((x) => x.querySelector('b').textContent + ' | ' + x.querySelector('.song-meta').textContent === 'Paddington | Movie·2014·1h 35m')`, 4000).catch(async () => { throw new Error(`the added movie reads ${JSON.stringify(await listed())}`); });
    expect(await label() === `Add “Paddington” to “${short}”`, `the Undo step is called "${await label()}"`);
    const titleOn = (x, tmdb) => { const ev = x.events.find((e) => e.id === target.id) || {}; return (x.titles || []).find((t) => (ev.titles || []).includes(t.id) && t.ids.tmdb === tmdb) || null; };
    let d = await waitSaved((x) => (titleOn(x, '116149') || {}).by, 'the movie, with its details, on the memory');
    let rec = titleOn(d, '116149');
    expect(rec && rec.kind === 'movie' && rec.title === 'Paddington' && rec.year === '2014' && rec.by === 'Paul King' && rec.length === 95 && rec.ids.tmdb === '116149' && rec.ids.imdb === 'tt1109624' && rec.link === 'https://www.themoviedb.org/movie/116149' && !('needsDetails' in rec), `the saved movie is ${JSON.stringify(rec)}`);
    // Back on All: ↓ goes through 3 songs, "See all", 3 movies and the series to the game; Enter there adds it.
    await search('padd');
    await b.waitFor(`document.querySelectorAll('[data-media-results] .song-row').length === 3`, 4000);
    await tap('[data-media-tab="all"]');
    await b.waitFor(`document.querySelectorAll('[data-media-results] .song-row').length === 8`, 4000);
    expect(await b.ev(`document.querySelector('[data-pick="t:movies:0"]').getAttribute('aria-disabled') === 'true'`), 'a movie already in the memory still offers Add');
    await b.ev(`document.querySelector('[data-media-q]').focus()`);
    for (let i = 0; i < 9; i++) await b.key('ArrowDown');
    expect(await b.ev(`document.activeElement.matches('.song-row') && /Adventures in London/.test(document.activeElement.textContent)`), '↓ did not reach the game');
    await b.key('Enter');
    await b.waitFor(`document.querySelectorAll('[data-media-list] .song').length === 2`, 3000).catch(() => { throw new Error('Enter on the game did not add it'); });

    // 5. One service busy: its group says so and offers Try again; the other's results stay.
    api.state.rawgBusy = 1;
    await search('paddington');
    await b.waitFor(`/RAWG isn’t answering/.test(document.querySelector('[data-media-results]').textContent)`, 4000).catch(async () => { throw new Error(`a busy RAWG showed "${await b.ev(`document.querySelector('[data-media-results]').textContent`)}"`); });
    expect(await titleRowsN() === 4, 'a busy RAWG hid the movies and series');
    expect(/ movies=3 series=1 games=$/.test(await tabState()), `with RAWG busy the tabs read ${await tabState()} (a failed kind shows no count)`);
    await tap('[data-media-results] [data-media-retry="rawg"]');
    await b.waitFor(`document.querySelectorAll('[data-media-results] .song-row[data-pick^="t:"]').length === 5`, 4000).catch(() => { throw new Error('Try again did not search again'); });
    // TMDB failing on the Movies tab says so, and never "Nothing found".
    await tap('[data-media-tab="movies"]');
    await b.waitFor(`/^3 results\./.test(document.querySelector('[data-media-status]').textContent)`, 4000);
    api.state.tmdbBusy = 1;
    await search('paddock');
    await b.waitFor(`/TMDB isn’t answering/.test(document.querySelector('[data-media-results]').textContent)`, 4000).catch(async () => { throw new Error(`a busy TMDB on the Movies tab showed "${await b.ev(`document.querySelector('[data-media-results]').textContent`)}"`); });
    expect(!/Nothing found/.test(await status()), `with TMDB failing the status reads "${await status()}"`);
    api.state.tmdbBusy = 0;
    await tap('[data-media-tab="all"]');
    await b.ev(`document.querySelector('[data-media-q]').focus()`);
    await b.key('Escape');

    // 6. Add it by hand: a title, its kind and a year (a wrong year is refused). The way in shows while searching.
    expect(await b.ev(`document.querySelector('.song-credit').hidden`), '"Can’t find it?" shows under an empty search box');
    await search('gr');
    expect(await b.ev(`!document.querySelector('.song-credit').hidden`), '"Can’t find it?" does not show while searching');
    await tap('.song-credit [data-media-hand-open]');
    await b.waitFor(`document.querySelector('[data-media-hand] [data-hand-title]')`, 2000);
    expect(await b.ev(`(() => { const h = document.querySelector('[data-media-hand]'); const f = [...h.querySelectorAll('input, select')].map((x) => Object.keys(x.dataset)[0]); return f.join() === 'handTitle,handKind,handArtist,handYear' && h.querySelector('[data-hand-kind]').value === 'song' && [...h.querySelectorAll('[data-hand-kind] option')].map((o) => o.value).join() === 'song,movie,series,game' && h.querySelector('[data-hand-add]').textContent === 'Add'; })()`), 'Add it by hand does not start on a song, with the title first and the four kinds');
    await b.ev(`(() => { const h = document.querySelector('[data-media-hand]'); h.querySelector('[data-hand-title]').value = 'Grandma’s quiz show'; const k = h.querySelector('[data-hand-kind]'); k.value = 'series'; k.dispatchEvent(new Event('change', { bubbles: true })); h.querySelector('[data-hand-year]').value = '95'; return 1; })()`);
    expect(await b.ev(`(() => { const h = document.querySelector('[data-media-hand]'); return !h.querySelector('[data-hand-year]').closest('label').hidden && h.querySelector('[data-hand-artist]').closest('label').hidden; })()`), 'choosing "series" did not swap the artist for the year');
    await tap('[data-media-hand] [data-hand-add]');
    expect(/4 numbers/.test(await b.ev(`document.querySelector('[data-media-hand] [data-hand-err]').textContent`)), 'a two-digit year was not refused');
    await b.ev(`(document.querySelector('[data-media-hand] [data-hand-year]').value = '1995', 1)`);
    await tap('[data-media-hand] [data-hand-add]');
    await b.waitFor(`document.querySelectorAll('[data-media-list] .song').length === 3`, 3000).catch(() => { throw new Error('Add it by hand did not add it'); });
    expect((await listed())[2] === 'Grandma’s quiz show | Series·1995·Added by hand', `the hand-added series reads ${(await listed())[2]}`);
    if (shots) await b.shot(path.join(shots, 'titles-3-form.png'));

    // 7. Remove, then the message's Undo: back in the form, which stays open.
    await tap('[data-media-list] [data-title-remove="1"]');
    await b.waitFor(`document.querySelectorAll('[data-media-list] .song').length === 2`, 3000);
    expect(await label() === `Remove “Paddington: Adventures in London” from “${short}”`, `the removal's Undo step is "${await label()}"`);
    await b.click('#toast button');
    await b.waitFor(`document.querySelector('#popover form.ev-form') && document.querySelectorAll('[data-media-list] .song').length === 3`, 3000).catch(() => { throw new Error('Undo did not put the game back in the open form'); });
    d = await waitSaved((x) => (x.events.find((e) => e.id === target.id).titles || []).length === 3 && x.titles.length === 4, 'three on the memory and four records');
    expect(d.titles.find((t) => t.id === 't_quiz').rating === 5, 'a field this AllMyLife does not know was lost on saving');
    await b.ev(`document.querySelector('#popover [data-close]').click()`);
    await sleep(200);

    // 8. The card lists them; search finds the memory by a movie.
    await b.click(`#lanes [data-ev="${target.id}"] .shape`);
    await b.waitFor(`document.querySelector('#popover .card-titles')`, 3000).catch(() => { throw new Error('the card does not list the movies, series and games'); });
    expect(await b.ev(`document.querySelectorAll('#popover .card-titles li').length === 3 && !/Open on TMDB/.test(document.querySelector('#popover .card-titles').textContent) && !/Open on RAWG/.test(document.querySelector('#popover .card-titles').textContent)`), 'the card lines are wrong');
    if (shots) {
      await b.ev(`(() => { const st = document.querySelector('#popover .card-stage'); st.scrollTop = st.scrollHeight; return 1; })()`);
      await sleep(400);
      await b.shot(path.join(shots, 'titles-4-card.png'));
    }
    await b.key('Escape');

    // 9. Your library: ⋯ → Your library, grouped by chapter, rows light up their memories.
    // Everything added to the memory is listed under the name of the chapter it falls in (the demo's
    // latest-starting chapter that covers the memory's start).
    const span = await b.ev(`(() => { const e = __allmylifeUndo.data().events.find((x) => x.id === ${JSON.stringify(target.id)}); return { start: e.start, end: e.end }; })()`);
    const covers = (c) => c.start <= span.start && (c.ongoing || span.start.slice(0, c.end.length) <= c.end);
    const chapter = demo.chapters.filter(covers).sort((a, z) => (a.start < z.start ? 1 : -1))[0];
    expect(chapter, `no demo chapter covers the memory (${span.start})`);
    await b.click('#menuBtn');
    await b.click('[data-act="library"]');
    await b.waitFor(`!document.querySelector('#libPanel').hidden && document.querySelectorAll('#libPanel .lib-item').length > 3`, 3000).catch(() => { throw new Error('Your library did not open'); });
    const counts = await b.ev(`[...document.querySelectorAll('#libPanel [data-lib-kind]')].map((x) => x.textContent).join('|')`);
    expect(counts === 'All 4|Movies 1|Series 2|Games 1|Music', `the kinds read ${counts}`);
    const inChapter = await b.ev(`(() => { const g = [...document.querySelectorAll('#libPanel .lib-group')].find((x) => x.querySelector('h3 span').textContent === ${JSON.stringify(chapter.name)}); return g ? [...g.querySelectorAll('.lib-item b')].map((x) => x.textContent).sort().join('|') : null; })()`);
    expect(inChapter && ['Grandma’s quiz show', 'Paddington', 'Paddington: Adventures in London'].every((t) => inChapter.split('|').includes(t)), `the group “${chapter.name}” holds ${inChapter}`);
    expect(await b.ev(`document.activeElement === document.querySelector('#libPanel [data-lib-q]')`), 'the keyboard is not in the find box');
    const before = await b.ev(`__allmylifeUndo.labels().length`);
    await b.click(`#libPanel .lib-item [data-lib-item^="t:"]`);
    expect(await b.ev(`!!document.querySelector('#libPanel .lib-item.on [data-lib-item][aria-expanded="true"]')`), 'clicking a row did not open it');
    // Its memories stay bright and the rest fade, on the next frame.
    await b.waitFor(`(() => { const ids = [...document.querySelectorAll('#libPanel .lib-item.on .ml-mem')].map((m) => m.dataset.ev); const faded = document.querySelectorAll('#lanes [data-ev][opacity="0.16"]').length; const lit = ids.every((id) => { const g = document.querySelector('#lanes [data-ev="' + CSS.escape(id) + '"]'); return !!g && !g.hasAttribute('opacity'); }); return ids.length > 0 && faded > 3 && lit; })()`, 3000).catch(() => { throw new Error('picking a row did not light up its memories and fade the rest'); });
    expect(await b.ev(`document.querySelector('#filterBar').hidden`), 'the library highlight showed the filter bar');
    await b.click(`#libPanel .lib-item.on [data-lib-item]`);
    await b.waitFor(`!document.querySelector('#libPanel .lib-item.on') && !document.querySelectorAll('#lanes [data-ev][opacity="0.16"]').length`, 3000).catch(() => { throw new Error('clicking the picked row again did not stop the highlight'); });
    await b.click(`#libPanel .lib-item [data-lib-item^="t:"]`);
    await b.click(`#libPanel [data-lib-kind="game"]`);
    expect(await b.ev(`document.querySelectorAll('#libPanel .lib-item').length === 1 && /Adventures in London/.test(document.querySelector('#libPanel .lib-item').textContent)`), 'the Games choice does not show only the game');
    await b.click(`#libPanel [data-lib-kind="all"]`);
    await b.ev(`(() => { const i = document.querySelector('#libPanel [data-lib-q]'); i.value = 'quiz'; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    expect(await b.ev(`document.querySelectorAll('#libPanel .lib-item').length === 2`), 'finding "quiz" does not show the two quiz shows');
    await b.ev(`(() => { const i = document.querySelector('#libPanel [data-lib-q]'); i.value = 'zzzz'; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    expect(/Nothing matches “zzzz”/.test(await b.ev(`document.querySelector('#libPanel .lib-page').textContent`)), 'finding nothing does not say so');
    await b.ev(`(() => { const i = document.querySelector('#libPanel [data-lib-q]'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    if (shots) await b.shot(path.join(shots, 'titles-5-library.png'));
    expect(await b.ev(`__allmylifeUndo.labels().length`) === before, 'Your library added an Undo step');
    // A memory's pill brings it into view and closes nothing else; Esc closes the panel.
    await b.ev(`[...document.querySelectorAll('#libPanel .lib-row')].find((r) => r.querySelector('b').textContent === 'Paddington').click()`);
    await sleep(400);
    await b.click(`#libPanel .ml-mem[data-ev="${target.id}"]`);
    await sleep(400);
    expect(await b.ev(`!document.querySelector('#libPanel').hidden`), 'a memory pill closed Your library');
    if (await b.ev(`!document.querySelector('#popover').hidden`)) await b.key('Escape'); // the memory's card, if it opened
    await b.ev(`document.querySelector('#libPanel [data-lib-q]').focus()`);
    await b.key('Escape');
    await b.waitFor(`document.querySelector('#libPanel').hidden`, 2000).catch(() => { throw new Error('Esc did not close Your library'); });
    await b.waitFor(`!document.querySelectorAll('#lanes [data-ev][opacity="0.16"]').length`, 2000).catch(() => { throw new Error('closing Your library left its highlight on'); });
    // One slot on the right: opening On this day closes the library.
    await b.click('#menuBtn');
    await b.click('[data-act="library"]');
    await b.waitFor(`!document.querySelector('#libPanel').hidden`, 2000);
    await b.click('#menuBtn');
    await b.click('[data-act="otd"]');
    await b.waitFor(`document.querySelector('#libPanel').hidden && !document.querySelector('#otdPanel').hidden`, 2000).catch(() => { throw new Error('On this day and Your library were open together'); });
    await b.key('Escape');
    // A tag picked while a row is lit: the row lets go, and closing the panel keeps the tag's highlight.
    const openLib = async () => {
      await b.click('#menuBtn');
      await b.click('[data-act="library"]');
      await b.waitFor(`!document.querySelector('#libPanel').hidden && document.querySelector('#libPanel .lib-row')`, 2000);
    };
    await openLib();
    await b.click(`#libPanel .lib-item [data-lib-item^="t:"]`);
    await b.waitFor(`document.querySelector('#libPanel .lib-item.on')`, 2000);
    await b.click('#tagsBtn');
    await b.waitFor(`document.querySelector('#popover .tag-cloud [data-tag]')`, 2000).catch(() => { throw new Error('the Tags menu did not open'); });
    await b.click('#popover .tag-cloud [data-tag]');
    expect(await b.ev(`!document.querySelector('#libPanel .lib-item.on') && !document.querySelector('#libPanel [data-lib-item][aria-expanded="true"]')`), 'picking a tag left the library row open');
    await b.ev(`document.querySelector('#libPanel [data-lib-q]').focus()`);
    await b.key('Escape');
    await b.waitFor(`document.querySelector('#libPanel').hidden`, 2000);
    expect(await b.ev(`!document.querySelector('#filterBar').hidden && document.querySelectorAll('#lanes [data-ev][opacity]').length > 0`), 'closing Your library dropped the tag picked while it was open');
    await b.click('#filterBar [data-fb="clear"]');
    await b.waitFor(`document.querySelector('#filterBar').hidden`, 2000).catch(() => { throw new Error('the tag highlight did not clear'); });
    // Delete and Backspace in Your library or on the scrubber never remove the memories picked on the timeline.
    const others = await b.ev(`__allmylifeUndo.data().events.filter((e) => e.start && e.id !== ${JSON.stringify(target.id)}).slice(0, 2).map((e) => e.id)`);
    const nEv = () => b.ev(`__allmylifeUndo.data().events.length`);
    const n1 = await nEv();
    await openLib();
    await b.ev(`__allmylifeOnThisDay.multi(${JSON.stringify(others)}); document.querySelector('#libPanel .lib-row').focus(); 1`);
    await b.key('Delete');
    await b.key('Backspace');
    expect(await nEv() === n1, 'Delete in Your library removed the memories picked on the timeline');
    await b.ev(`__allmylifeOnThisDay.multi([]); 1`);
    await b.click(`#lanes [data-ev="${target.id}"] .shape`);
    await b.waitFor(`document.querySelector('#popover .ev-card')`, 3000).catch(() => { throw new Error('clicking the memory did not open its card'); });
    await b.ev(`document.querySelector('#libPanel .lib-row').focus(), 1`);
    await b.key('Delete');
    expect(await nEv() === n1, 'Delete in Your library removed the memory open in its card');
    await b.ev(`(() => { const p = document.querySelector('#popover'); if (!p.hidden) document.querySelector('#popover [data-close]').click(); return 1; })()`);
    await b.ev(`document.querySelector('#libPanel [data-lib-q]').focus()`);
    await b.key('Escape');
    await b.waitFor(`document.querySelector('#libPanel').hidden`, 2000);
    await b.ev(`__allmylifeScrub.open(${JSON.stringify(span.start.length === 4 ? `${span.start}-06-01` : span.start.length === 7 ? `${span.start}-15` : span.start)}); 1`);
    await b.waitFor(`__allmylifeScrub.state().open`, 2000).catch(() => { throw new Error('the scrubber did not open'); });
    await b.ev(`__allmylifeOnThisDay.multi(${JSON.stringify(others)}); document.querySelector('#scrubKnob').focus(); 1`);
    await b.key('Delete');
    await b.key('Backspace');
    expect(await nEv() === n1, 'Delete on the scrubber removed the memories picked on the timeline');
    await b.ev(`__allmylifeOnThisDay.multi([]); __allmylifeScrub.close(); 1`);
    await sleep(200);

    // 10. Undo and Redo with the keyboard; a deleted memory takes its records along.
    const n0 = (saved().titles || []).length;
    await b.ev(`__allmylifeUndo.undo()`);
    await sleep(200);
    await b.ev(`__allmylifeUndo.redo()`);
    await waitSaved((x) => (x.titles || []).length === n0, 'the records back after Undo and Redo');

    // 12. Done straight after picking a movie keeps it; its details follow once TMDB answers.
    const pickThenDone = async (pick) => {
      await openForm();
      await search('padd');
      await b.waitFor(`document.querySelector('[data-pick="${pick}"]')`, 4000).catch(async () => { throw new Error(`no ${pick} to pick (status: ${await status()})`); });
      await b.ev(`(() => { document.querySelector('[data-pick="${pick}"]').click(); document.querySelector('#popover form.ev-form [type="submit"]').click(); return 1; })()`);
      expect(await b.ev(`!document.querySelector('#popover form.ev-form')`), 'Done did not close the form');
    };
    api.state.slowDetails = 1500;
    await pickThenDone('t:movies:1');
    d = await waitSaved((x) => titleOn(x, '346648'), 'Paddington 2 on the memory after Done');
    d = await waitSaved((x) => (titleOn(x, '346648') || {}).by === 'Paul King', 'Paddington 2’s details, after Done', 8000);
    expect(!('needsDetails' in titleOn(d, '346648')) && titleOn(d, '346648').length === 103, `Paddington 2 was saved as ${JSON.stringify(titleOn(d, '346648'))}`);
    api.state.slowDetails = 0;
    // TMDB busy for its details (twice, so the one wait-and-retry also fails): saved without them, marked,
    // then filled in a little later.
    api.state.peruBusy = 2;
    await pickThenDone('t:movies:2');
    d = await waitSaved((x) => (titleOn(x, '516486') || {}).needsDetails === true, 'Paddington in Peru saved without its details, marked');
    expect(!titleOn(d, '516486').by, `Paddington in Peru was saved as ${JSON.stringify(titleOn(d, '516486'))}`);
    d = await waitSaved((x) => (titleOn(x, '516486') || {}).by === 'Dougal Wilson', 'Paddington in Peru’s details, later', 20000);
    expect(!('needsDetails' in titleOn(d, '516486')) && api.state.calls.filter((c) => c.path === '/tmdb/3/movie/516486').length === 3, `Paddington in Peru was saved as ${JSON.stringify(titleOn(d, '516486'))} after ${api.state.calls.filter((c) => c.path === '/tmdb/3/movie/516486').length} asks`);
    expect(!b.errors.length, `the page had errors: ${b.errors.join(' | ')}`);

    // 11. Pictures only (--shots): the Settings dialog, dark, a small window, and the empty library.
    if (shots) {
      await b.click('#menuBtn');
      await b.click('[data-act="settings"]');
      await b.waitFor(`document.querySelector('.settings [data-set-keys] [data-tk="rawg"]')`, 3000).catch(() => { throw new Error('Settings has no search keys'); });
      await b.click('[data-set-tab="keys"]');
      await b.ev(`(document.querySelector('[data-set-keys]').scrollIntoView({ block: 'start' }), 1)`);
      await sleep(300);
      await b.shot(path.join(shots, 'titles-6-settings-keys.png'));
      await b.key('Escape');
      await sleep(300);
      if (await b.ev(`!document.querySelector('#modal').hidden`)) await b.key('Escape');
      await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
      await b.click('#menuBtn');
      await b.click('[data-act="library"]');
      await b.waitFor(`!document.querySelector('#libPanel').hidden`, 2000);
      await b.click(`#libPanel .lib-item [data-lib-item^="t:"]`);
      await sleep(400);
      await b.shot(path.join(shots, 'titles-7-library-dark.png'));
      await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
      await b.setSize(900, 620);
      await sleep(500);
      await b.shot(path.join(shots, 'titles-8-library-small.png'));
      await b.setSize(1400, 900);
      await b.ev(`__allmylifeUndo.change((d) => d.events.forEach((e) => { delete e.titles; }), 'Clear for the picture')`);
      await sleep(400);
      await b.shot(path.join(shots, 'titles-9-library-empty.png'));
    }
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

async function check({ shots = null } = {}) {
  await logic();
  const api = await stub();
  try {
    await serverPart(api);
    await app(api, shots);
  } finally {
    await api.close();
  }
}

module.exports = { check, stub, TMDB_KEY, RAWG_KEY };
if (require.main === module) {
  const args = process.argv.slice(2);
  const shots = args.includes('--shots') ? path.resolve(args[args.indexOf('--shots') + 1]) : null;
  if (shots) fs.mkdirSync(shots, { recursive: true });
  check({ shots }).then(() => console.log('  ✓ titles'), (err) => {
    console.error(`  ✗ titles: ${err.message}`);
    process.exit(1);
  });
}
