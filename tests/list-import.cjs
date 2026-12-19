#!/usr/bin/env node
/*
 * Adding a list of titles (listimport.js, listui.js): reading a text file, deciding which game a title
 * means, the wall, the questions, adding in one Undo step, plain entries and their details later, Pause,
 * RAWG busy or a key refused, and carrying on after closing. Never goes online: a small stand-in for RAWG
 * answers, and every picture address is blocked in the test browser.
 *
 *   node tests/list-import.cjs           or   npm test -- --only list
 *
 * Exports check({ shots }), which resolves, or throws an Error with a plain-English message.
 */
'use strict';
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const VERSION = require('../package.json').version;
const KEY = '0123456789abcdef0123456789abcdef';
function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// id, name, year, how many people have it
const GAMES = [
  [1, 'Celeste', 2018, 9000], [2, 'Hollow Knight', 2017, 9500], [3, 'God of War (2018)', 2018, 12000], [4, 'God of War I', 2005, 2500],
  [5, 'God of War II', 2007, 2400], [6, 'Dead Space (2008)', 2008, 8000], [7, 'Dead Space', 2023, 3000], [8, 'Hades II', 2025, 900],
  [9, 'Pokémon Red, Blue, Yellow', 1996, 1200], [10, 'Pokemon Red', 2016, 2], [11, 'Deadlock', 2016, 20], [12, 'Deadlock (Valve)', 0, 60],
  [13, 'Crash Bandicoot 3: Warped', 1998, 900], [14, 'Crash Bandicoot: Warped (itch)', 2020, 1], [15, 'Portal 2', 2011, 18000], [16, 'Portal 2 Open Beta', 2011, 30],
  [17, 'Assassin’s Creed® Brotherhood', 2010, 8000], [18, 'Skyward Tower', 2011, 40], [19, 'Sonic and Knuckles', 1994, 900], [20, 'Doom', 2016, 9000], [21, 'Halo: Reach', 2010, 5000],
].map(([id, name, year, added]) => ({ id, name, year, added }));
const asResult = (g) => ({ id: String(g.id), title: g.name, year: g.year ? String(g.year) : '', added: g.added, cover: '', platforms: ['PC'], slug: 's' });

// ── Part 1, in Node: reading the file and the rules ──────────────────────
function logic() {
  const L = require('../public/listimport.js');
  const bytes = (...a) => Uint8Array.from(a).buffer;
  expect(L.decode(new TextEncoder().encode('\ufeffPokémon').buffer).includes('Pokémon'), 'a UTF-8 file with its mark was misread');
  expect(L.decode(bytes(0x50, 0x6f, 0x6b, 0xe9)) === 'Poké', 'a file in Windows’ own letters was misread');
  expect(L.decode(bytes(0xff, 0xfe, 0x50, 0, 0xe9, 0)).endsWith('Pé'), 'a UTF-16 file was misread');
  let kind = '';
  try { L.decode(bytes(0x50, 0x4b, 3, 4, 0, 0)); } catch (e) { kind = e.kind; }
  expect(kind === 'document', 'a Word file was taken for text');

  const p = L.parse('Celeste\r\n\r\n- Hades 2\n  God of War (2018) \n13 Sentinels: Aegis Rim\nCeleste\n---\n');
  expect(p.lines === 5 && p.repeats === 1 && p.titles.map((t) => `${t.line}|${t.year}|${t.n}`).join(';') === 'Celeste||2;Hades 2||1;God of War|2018|1;13 Sentinels: Aegis Rim||1', `a list was read as ${JSON.stringify(p)}`);
  expect(L.parse('1. Portal\n2. Portal 2').titles.map((t) => t.line).join() === 'Portal,Portal 2' && L.parse('1. Portal\n7. Other').titles[0].line === '1. Portal', 'numbers in front of titles were handled wrong');

  const all = GAMES.map(asResult);
  const near = (line) => all.filter((g) => L.nameKey(g.title).split(' ')[0] === L.nameKey(line).split(' ')[0]);
  const say = (line, n = 1, year = '') => {
    const d = L.decide({ line, n, year }, near(line));
    return `${d.st}:${d.pick ? d.pick.id : (d.opts || []).map((g) => g.id).join(',')}`;
  };
  const want = {
    Celeste: 'ok:1', 'Assassin\'s Creed Brotherhood': 'ok:17', 'Hades 2': 'ok:8', 'Portal 2': 'ok:15', 'Pokémon Red': 'ok:9', // sure
    'Dead Space': 'ask:6,7', Deadlock: 'ask:12,11', 'Crash Bandicoot: Warped': 'ask:13', // versions, a namesake, another number
    'Celeste Chronicles Forever': 'none:', Skate: 'none:', // never an unrelated game
  };
  for (const [line, w] of Object.entries(want)) expect(say(line) === w, `“${line}” came out as ${say(line)}, not ${w}`);
  expect(say('God of War', 2).startsWith('ask:3,4'), `a title listed twice came out as ${say('God of War', 2)}`);
  expect(say('Dead Space', 1, '2023') === 'ok:7', 'the year in brackets did not choose the version');
  // Never quietly: an older game of the same name, another year than the line says, a note that says which one.
  expect(say('God of War').startsWith('ask:3,4') && say('Sonic', 1, '1991') === 'ask:19' && say('Doom (VR)') === 'ask:20' && say('Doom') === 'ok:20', `not asked about: ${say('God of War')} ${say('Sonic', 1, '1991')} ${say('Doom (VR)')}`);
  expect(L.titleFor('Pokémon Red', all[8], 'pair') === 'Pokémon Red' && L.titleFor('celeste', all[0], 'name') === 'Celeste' && L.titleFor('God of War', all[2], 'name') === 'God of War', 'a game got the wrong title');
  // A game whose own name carries a note is asked about; letters that differ only by a mark are other letters.
  const one = (line, title) => L.decide({ line, n: 1, year: '' }, [{ id: '1', title, year: '2017', added: 9000 }]).st;
  expect(one('Doom', 'Doom (VR)') === 'ask' && one('Doom (VR)', 'Doom (VR)') === 'ok' && one('Prey', 'Prey (2017)') === 'ok', 'a note in a game’s name was passed over');
  // A shared entry only for a title that is one of its games: not one word, not a sequel.
  expect(one('Ratchet and Clank', 'Ratchet and Clank 2') === 'ask' && one('Sonic', 'Sonic and Knuckles') === 'ask' && one('Pokémon Y', 'Pokémon X, Y') === 'ok' && one('Max Moe', 'Max, Moe 2') === 'ask' && one('Max Moe', 'Max, Moe V') === 'ask' && one('Warhammer 40,000', 'Warhammer 40,000: Space Marine') === 'ask', 'a shared entry was taken for the wrong title');
  const fifa = [2004, 2005].map((y) => ({ id: String(y), title: 'Fifa', year: String(y), added: 9000 - y }));
  expect(L.decide({ line: 'Fifa', n: 1, year: '2005' }, fifa).pick.id === '2005', 'a year on the list gave way to a better known year');
  const same = (a, b) => L.nameKey(a) === L.nameKey(b);
  expect(!same('パズル', 'バズル') && !same('й', 'и') && same('Pokémon', 'POKEMON') && same('Ёлка', 'елка') && same('ﾊﾟズル', 'パズル'), 'letters with marks are compared wrong');
  expect(encodeURIComponent(L.parse(`${'a'.repeat(199)}😀😀`).titles[0].line) === 'a'.repeat(199) && encodeURIComponent(L.parse('Doom \ud83d').titles[0].line) === 'Doom', 'a long line was cut inside an emoji');
}

// ── What would be added, against a library of its own ────────────────────
function plans() {
  const window = { LLList: require('../public/listimport.js') };
  require('vm').runInNewContext(fs.readFileSync(path.join(ROOT, 'public/listui.js'), 'utf8'), { window, document: { querySelector: () => null }, navigator: {}, Promise, setTimeout, clearTimeout });
  let titles = [];
  window.LLListUI.init({ server: () => false, data: () => ({ titles, events: [{ titles: titles.map((t) => t.id) }] }) });
  const had = (id, title, year = '', rawg = '') => ({ id, kind: 'game', title, year, ...(rawg ? { ids: { rawg } } : { byHand: true }) });
  const game = (id, title, year) => ({ id, title, year, platforms: [], added: 100 });
  const bare = (line, year = '') => ({ line, year, st: 'plain', pick: [], opts: [] });
  const found = (line, pick, more = {}) => ({ line, year: '', st: 'ok', why: 'name', pick: [].concat(pick), opts: [], ...more });
  const plan = (lib, items) => {
    titles = lib;
    const p = window.LLListUI.plan(items);
    return [p.adds.map((a) => `${a.title}/${a.g ? a.g.year : a.year}`).join(), p.updates.map((u) => `${u.rec}>${u.title}`).join(), p.have, p.twice].join('|');
  };
  const is = (what, got, want) => expect(got === want, `${what}: ${got}, not ${want}`);
  // 1. The order on the list changes nothing, and two years are two games, even one apart.
  for (const l of [['', '1993', '2016'], ['1993', '', '2016'], ['1993', '2016', '']]) is(`Dooms as ${l}`, plan([], l.map((y) => bare('Doom', y))), 'Doom/1993,Doom/2016||0|1');
  is('years one apart', plan([], [bare('Fifa', '2004'), bare('Fifa', '2005')]), 'Fifa/2004,Fifa/2005||0|0');
  is('a library game without a year', plan([had('a', 'Doom')], [bare('Doom', '1993')]), '||1|0');
  is('a library game without a year, two on the list', plan([had('a', 'Doom')], [bare('Doom', '1993'), bare('Doom', '2016')]), 'Doom/1993,Doom/2016||0|0');
  is('a RAWG year one off', plan([had('a', 'Doom', '2016', '20')], [bare('Doom', '2017'), bare('Doom', '2019')]), 'Doom/2019||1|0');
  const celeste = game('1', 'Celeste', '2018');
  for (const l of [[bare('Celeste'), found('Celeste', celeste, { year: '2018' })], [found('Celeste', celeste), bare('Celeste', '2018')]]) for (const o of [l, [...l].reverse()]) is('a name and its match', plan([], o), 'Celeste/2018||0|1');
  // 2. A line changed to another game leaves the game of its old name alone.
  is('a changed line', plan([had('a', 'Doom')], [found('Doom', celeste, { why: 'chosen' })]), 'Celeste/2018||0|0');
  is('a changed line, and its name again', plan([], [found('Doom', celeste, { why: 'chosen' }), bare('Doom')]), 'Celeste/2018,Doom/||0|0');
  is('a match for the same name', plan([had('a', 'Doom')], [found('Doom', game('20', 'Doom', '2016'))]), '|a>Doom|0|0');
  is('a match and a name, for a library game without a year', plan([had('a', 'Doom')], [found('Doom', game('20', 'Doom', '2016'), { year: '2016' }), bare('Doom', '1993')]), 'Doom/1993|a>Doom|0|0');
  is('the nearest year', plan([had('a', 'Celeste', '2017'), had('b', 'Celeste', '2018')], [found('Celeste', celeste)]), '|b>Celeste|0|0');
  const fifa = (y) => found('Fifa', game(y, 'Fifa', y), { year: y });
  for (const o of [['2004', '2005'], ['2005', '2004']]) is(`a year kept for its own match, as ${o}`, plan([had('a', 'Fifa', '2005')], o.map(fifa)), 'Fifa/2004|a>Fifa|0|0');
  is('a game with a note in its name', plan([had('a', 'Deadlock', '2016')], [found('Deadlock', game('12', 'Deadlock (Valve)', ''), { why: 'chosen' })]), 'Deadlock/||0|0');
  // 3 and 4. Details only for a record that is still that game, and never a new game instead of it.
  const up = (line, pick, more) => found(line, pick, { rec: 'a', ...more });
  is('details', plan([had('a', 'Celeste')], [up('Celeste', celeste)]), '|a>Celeste|0|0');
  is('details, changed by hand to another game', plan([had('a', 'Doom')], [up('Doom', celeste, { why: 'chosen' })]), '|a>Celeste|0|0');
  is('a restored backup with another game there', plan([had('a', 'Hades')], [up('Celeste', celeste)]), '||0|0');
  const two = [game('3', 'God of War (2018)', '2018'), game('4', 'God of War I', '2005')];
  is('two versions', plan([had('a', 'God of War')], [up('God of War', two)]), 'God of War I/2005|a>God of War|0|0');
  is('two versions, the game undone', plan([], [up('God of War', two)]), '||0|0');
}

// ── A stand-in for RAWG ──────────────────────────────────────────────────
function stub() {
  const state = { busy: 0, refuse: false, fail: '', delay: 30, calls: 0 };
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const json = (status, obj) => setTimeout(() => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(obj));
    }, state.delay);
    if (state.refuse || u.searchParams.get('key') !== KEY) return json(401, {});
    if (!u.pathname.endsWith('/games')) return json(200, { results: [] });
    state.calls++;
    if (state.busy > 0) return (state.busy--, json(503, {}));
    if (state.fail && (u.searchParams.get('search') || '').includes(state.fail)) return json(500, {});
    const t = (u.searchParams.get('search') || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, '').split(' ');
    json(200, { results: GAMES.filter((g) => g.name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, '').includes(t[0])).map((g) => ({ id: g.id, slug: `g${g.id}`, name: g.name, released: g.year ? `${g.year}-05-01` : null, added: g.added, background_image: `https://media.rawg.io/media/games/${g.id}.jpg`, parent_platforms: [{ platform: { name: 'PC' } }], platforms: [{ platform: { name: 'PC' } }] })) });
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve({ state, url: `http://127.0.0.1:${srv.address().port}`, close: () => srv.close() })));
}

// ── Part 2, the app ──────────────────────────────────────────────────────
async function app(api, shots) {
  const browser = require('./browser.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-list-'));
  const demo = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/demo-timeline.json'), 'utf8'));
  demo.settings = { ...demo.settings, tourDone: true, seenVersion: VERSION };
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify(demo));
  const keys = path.join(dir, 'search-keys.json');
  const kept = path.join(dir, 'list-import.json');
  const onDisk = () => JSON.parse(fs.readFileSync(kept, 'utf8')).list;
  const b = await browser.open({ dataDir: dir, width: 1400, height: 900, env: { ALLMYLIFE_TITLES_API: api.url, ALLMYLIFE_KEYS_FILE: keys } });
  try {
    await b.cdp('Network.enable');
    await b.cdp('Network.setBlockedURLs', { urls: ['*rawg.io*', '*tmdb.org*'] });
    const ready = () => b.waitFor('window.__allmylifeUndo && window.LLListUI && document.querySelectorAll("#lanes [data-ev]").length > 5', 10000);
    const games = async () => (await b.ev('__allmylifeUndo.data()')).titles.filter((t) => t.kind === 'game');
    const type = (text) => b.ev(`(() => { const t = document.querySelector('.lw [data-text]'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    const settled = () => b.waitFor('!LLListUI.state().list.items.some((x) => x.st === "wait") && !LLListUI.state().run.on', 15000);
    const text = (sel) => b.ev(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`);
    const menu = async () => {
      await b.click('#menuBtn');
      await b.click('#menu [data-act="list"]');
      await b.waitFor(`document.querySelector('.lw [data-text]')`, 4000);
    };
    const shot = (n) => shots && b.shot(path.join(shots, `list-${n}.png`));
    await ready();

    // 1. No key: the box to connect RAWG, or a plain list in one Undo step.
    await menu();
    await b.waitFor(`document.querySelector('.lw-key [data-tk-key]')`, 4000);
    await type('Celeste\nHades 2\nCeleste\nSome Unknown Thing');
    await b.waitFor(`document.querySelector('.lw-sum b').textContent === '4'`, 3000);
    expect(!(await b.ev(`!!document.querySelector('[data-lw="start"]')`)) && !(await b.ev(`document.querySelector('[data-lw="plain"]').disabled`)), 'without a key, only the plain list should be offered');
    await shot('1-nokey');
    await b.click('[data-lw="plain"]');
    await b.waitFor(`document.querySelector('#modal').hidden && !document.querySelector('[data-lib-more]').hidden`, 4000);
    let g = await games();
    expect(g.map((t) => t.title).join() === 'Celeste,Hades 2,Some Unknown Thing' && g.every((t) => t.byHand), `a plain list saved as ${JSON.stringify(g)}`);
    expect((await b.ev('__allmylifeUndo.labels()')).slice(-1)[0] === 'Add a list of 3 games', 'a plain list has the wrong Undo step');
    expect(/Look up 3 games without details/.test(await text('[data-lib-more]')), `Your library offers “${await text('[data-lib-more]')}”`);

    // 2. A key saved in the window; then the plain games get their details, keeping their records.
    await b.click('[data-lib-add="plain"]');
    await b.waitFor(`document.querySelector('.lw-key [data-tk-key]')`, 4000);
    await b.ev(`document.querySelector('.lw-key [data-tk-key]').value = '${KEY}'`);
    await b.click('.lw-key [data-tk-save]');
    await b.waitFor(`document.querySelector('[data-lw="start"]') && !document.querySelector('[data-lw="start"]').disabled`, 5000);
    await b.click('[data-lw="start"]');
    await settled();
    await b.click('[data-lw="add"]');
    await b.waitFor(`document.querySelector('#modal').hidden`, 4000);
    const was = g.map((t) => t.id).join();
    g = await games();
    expect(g.map((t) => t.id).join() === was && g[0].ids.rawg === '1' && g[0].year === '2018' && !g[0].byHand && g[1].ids.rawg === '8' && g[2].byHand, `looking up plain games saved ${JSON.stringify(g)}`);

    // 3. A list with everything in it: the count, Pause, RAWG busy, the window closed and opened again.
    await menu();
    await b.waitFor(`document.querySelector('[data-lw="start"]')`, 4000);
    await type('Celeste\nHollow Knight\nGod of War\nGod of War\nDead Space\nHades II\nPokémon Red\nPortal 2\nAn Unknown Game\nhollow  knight');
    await sleep(400);
    api.state.delay = 350;
    api.state.busy = 999;
    await b.click('[data-lw="start"]');
    await b.waitFor(`/RAWG is busy/.test(document.querySelector('[data-count]').textContent)`, 5000).catch(() => { throw new Error('a busy RAWG was not mentioned'); });
    await b.click('[data-lw="pause"]');
    await b.waitFor(`/Paused/.test(document.querySelector('[data-count]').textContent) && !LLListUI.state().run.on`, 5000);
    await shot('6-paused');
    api.state.busy = 0;
    const before = api.state.calls;
    await b.key('Escape');
    await sleep(600);
    expect(api.state.calls === before && /^Paused · \d of 8/.test(await text('#listPill')), `the closed window's bar reads “${await text('#listPill')}”`);

    // 4. Closing AllMyLife: the list comes back, still paused, and carries on.
    expect(onDisk().items.length === 8, 'the list was not kept beside the timeline');
    await b.reload();
    await ready();
    await b.waitFor(`!document.querySelector('#listPill').hidden`, 4000);
    api.state.delay = 10;
    await b.click('#listPill');
    await b.click('[data-lw="resume"]');
    await settled();
    const st = await b.ev(`LLListUI.state().list.items.map((x) => x.line + ':' + x.st).join('|')`);
    expect(st === 'Celeste:ok|Hollow Knight:ok|God of War:ask|Dead Space:ask|Hades II:ok|Pokémon Red:ok|Portal 2:ok|An Unknown Game:none', `the list came out as ${st}`);
    await shot('2-wall');

    // 5. The questions: two versions of God of War, Dead Space by its number key, back and again.
    await b.click('[data-lw="choose"]');
    expect(/God of War” is on your list twice/.test(await text('.lw-q')) && (await b.ev(`document.querySelector('[data-lw="these"]').disabled`)), `the first question reads “${await text('.lw-q')}”`);
    await shot('3-twice');
    await b.click('.lw-opt[data-id="3"]');
    await b.click('.lw-opt[data-id="4"]');
    await b.click('[data-lw="these"]');
    expect(/Which “Dead Space” did you play/.test(await text('.lw-q')), `the second question reads “${await text('.lw-q')}”`);
    await b.click('[data-lw="back"]');
    expect(/God of War/.test(await text('.lw-q')) && (await b.ev(`document.querySelectorAll('.lw-opt.on').length`)) === 2, 'Back did not bring the last answer back');
    await b.click('[data-lw="these"]');
    await b.key('2');
    await b.waitFor(`document.querySelector('.lw-wall')`, 3000).catch(() => { throw new Error('the last answer did not go back to the wall'); });
    expect(await b.ev(`LLListUI.state().list.items[3].pick[0].id`) === '7', 'the key 2 did not pick the second version');

    // 6. One not found: searched for under another name.
    await b.ev(`document.querySelector('.lw-tile.none').click()`);
    await b.ev(`document.querySelector('[data-q]').value = 'skyward'`);
    await b.click('.lw-search button');
    await b.waitFor(`document.querySelector('.lw-opt[data-id="18"]')`, 4000);
    await b.click('.lw-opt[data-id="18"]');
    await shot('4-review');

    // 7. Added in one Undo step: what was there already isn't added again, and the progress is gone.
    const label = await text('[data-lw="add"]');
    expect(label === 'Add 7 to library', `the button reads “${label}”`);
    const block = (re) => b.ev(`(() => { window.__fetch = window.__fetch || window.fetch; window.fetch = (u, o) => (${re}.test(u) && o && o.method === 'PUT' ? Promise.reject(new Error('disk')) : window.__fetch(u, o)); return 1; })()`);
    const unblock = () => b.ev('(() => { window.fetch = window.__fetch; return 1; })()');
    await block('/api\\/data/');
    await b.click('[data-lw="add"]');
    await b.waitFor(`document.querySelector('#modal').hidden`, 4000);
    await sleep(1500);
    expect(fs.existsSync(kept) && onDisk().items[7].pick[0].id === '18', 'the list, or its last answer, was gone before the timeline was saved');
    await unblock();
    await b.waitFor(`/^Saved/.test(document.querySelector('#savePill').textContent.trim())`, 40000).catch(() => {});
    g = await games();
    const names = g.slice(3).map((t) => `${t.title}/${t.year}/${t.ids.rawg}`).join('|');
    expect(names === 'Hollow Knight/2017/2|God of War/2018/3|God of War I/2005/4|Dead Space/2023/7|Pokémon Red/1996/9|Portal 2/2011/15|Skyward Tower/2011/18', `the list saved as ${names}`);
    const evs = (await b.ev('__allmylifeUndo.data()')).events.filter((e) => e.solo);
    expect(evs.length === 10 && evs.every((e) => e.start === '' && e.titles.length === 1), 'the games are not undated entries of their own');
    expect(/2 were there already/.test(await text('#toast')), `the message reads “${await text('#toast')}”`);
    await sleep(1200);
    expect(!fs.existsSync(kept), 'the finished list was kept');
    await b.ev('__allmylifeUndo.undo()');
    expect((await games()).length === 3, 'one Undo did not take the whole list back');

    // 8. A refused key stops the list, keeps what it has, and offers names only. Discard forgets it.
    api.state.refuse = true;
    await menu();
    await b.waitFor(`document.querySelector('[data-lw="start"]')`, 4000);
    await type('Portal 2\nCeleste');
    await sleep(400);
    await b.click('[data-lw="start"]');
    await b.waitFor(`!document.querySelector('[data-trouble]').hidden`, 5000).catch(() => { throw new Error('a refused key was not mentioned'); });
    expect(/didn’t accept your key/.test(await text('[data-trouble]')), `a refused key reads “${await text('[data-trouble]')}”`);
    await b.click('[data-lw="rest"]');
    await b.click('[data-lw="discard"]');
    await b.click('[data-yes]');
    await sleep(400);
    expect((await b.ev('LLListUI.state().list')) === null && !fs.existsSync(kept) && (await games()).length === 3, 'a discarded list left something behind');

    // 8b. Plain titles of one name and two years are two games; a title RAWG can't answer for isn't "not found".
    api.state.refuse = false;
    await menu();
    await b.waitFor(`document.querySelector('[data-lw="start"]')`, 4000);
    await type('Doom (1993)\nDoom\nDoom (2016)\nDoom (VR)');
    await sleep(400);
    await b.click('[data-lw="plain"]');
    await sleep(400);
    g = (await games()).slice(3);
    expect(g.map((t) => t.title + t.year).join() === 'Doom1993,Doom2016,Doom (VR)', `the Dooms saved as ${JSON.stringify(g)}`);
    api.state.fail = 'Halo';
    await menu();
    await b.waitFor(`document.querySelector('[data-lw="start"]')`, 4000);
    await type('Doom (2016)\nHalo: Reach\nHades 2\nHades II');
    await sleep(400);
    await b.click('[data-lw="start"]');
    await b.waitFor(`LLListUI.state().run.trouble || LLListUI.state().list.items[1].why === 'failed'`, 8000);
    await b.waitFor(`LLListUI.state().list.items.every((x) => x.st !== 'wait')`, 60000).catch(() => { throw new Error('a title RAWG keeps failing on held up the list'); });
    expect(/couldn’t answer for 1 title/.test(await text('[data-trouble]')), `a failed title reads “${await text('[data-trouble]')}”`);
    api.state.fail = '';
    await b.click('[data-lw="retry"]');
    await settled();
    expect(await b.ev(`LLListUI.state().list.items[1].pick[0].id`) === '21', 'Try again did not find the failed title');

    // An answer given while a retry is on its way stays; the server starting again doesn't lose the list.
    await b.stopServer();
    await b.startServer();
    await b.ev(`document.querySelector('.lw-tile[data-i="1"]').click()`);
    await b.click('[data-lw="none"]');
    await b.click('[data-lw="keep"]');
    await sleep(1200);
    expect((await b.ev('LLListUI.state().list && LLListUI.state().list.items[1].st')) === 'plain' && onDisk().items[1].st === 'plain', 'after the server started again, an answer was lost');
    const p = await b.ev('LLListUI.plan()');
    expect(p.updates.length === 1 && g.find((t) => t.id === p.updates[0].rec).year === '2016', `Doom (2016) would fill in ${JSON.stringify(p)}`);

    // A save that arrived, though the answer to it got lost: the next one isn't taken for another window's.
    await b.ev(`(() => { window.__fetch = window.__fetch || window.fetch; let once = true; window.fetch = async (u, o) => { const r = await window.__fetch(u, o); if (once && /list-import/.test(u)) { once = false; throw new Error('lost'); } return r; }; return 1; })()`);
    for (const back of ['18', '21']) {
      await b.ev(`document.querySelector('.lw-tile[data-i="1"]').click()`);
      await b.click('[data-lw="none"]');
      await b.ev(`document.querySelector('[data-q]').value = '${back === '18' ? 'skyward' : 'halo'}'`);
      await b.click('.lw-search button');
      await b.waitFor(`document.querySelector('.lw-opt[data-id="${back}"]')`, 4000);
      await b.click(`.lw-opt[data-id="${back}"]`);
      await sleep(500);
    }
    await unblock();
    await b.waitFor(`LLListUI.state().list && !LLListUI.state().run.unsaved`, 8000).catch(() => { throw new Error('a lost reply to its own save cost the window its list'); });
    expect(onDisk().items[1].pick[0].id === '21', 'the answer after a lost reply was not saved');

    // 8c. "The same game" follows its twin: change the twin, and the line counts on its own again.
    await b.click('[data-lw="choose"]');
    await b.click('[data-lw="same"]');
    const twin = await b.ev(`LLListUI.state().list.items.findIndex((x) => x.line.startsWith('Hades') && x.st === 'ok')`);
    await b.ev(`document.querySelector('.lw-tile[data-i="${twin}"]').click()`);
    await b.click('[data-lw="none"]');
    await b.ev(`document.querySelector('[data-q]').value = 'skyward'`);
    await b.click('.lw-search button');
    await b.waitFor(`document.querySelector('.lw-opt[data-id="18"]')`, 4000);
    await b.click('.lw-opt[data-id="18"]');
    expect((await b.ev(`LLListUI.state().list.items.filter((x) => x.line.startsWith('Hades')).map((x) => x.st + x.pick[0].id).sort().join()`)) === 'ok18,ok8', 'a line marked the same as another one was lost when the other one changed');

    // 8d. A window that has fallen behind can't bring a list back; Start over takes any list with it.
    await sleep(500);
    const call = (q, method) => b.ev(`fetch('/api/list-import${q}', { method: '${method}', headers: { 'Content-Type': 'application/json' }, body: ${method === 'PUT' ? "'{}'" : 'undefined'} }).then((r) => r.status)`);
    const id = await b.ev('LLListUI.state().list.id');
    expect((await call(`?id=${id}&rev=0&by=old`, 'DELETE')) === 409, 'a window that had fallen behind removed the list');
    expect((await call(`?id=${id}&rev=0&by=old&start=1`, 'PUT')) === 409, 'a first save that came late went over newer answers');
    expect((await call('?id=other&start=1', 'PUT')) === 409 && (await call(`?id=${id}&rev=0`, 'PUT')) === 409 && (await call('?id=other', 'DELETE')) === 409, 'another window could replace or remove the list');
    await b.stopServer();
    await b.startServer();
    expect((await call(`?id=${id}&rev=0&by=old`, 'DELETE')) === 409, 'after the server started again, a window that had fallen behind removed the list');
    expect((await call('', 'DELETE')) === 200, 'Start over could not remove the list');
    expect((await call(`?id=${id}&rev=0&by=old&start=1`, 'PUT')) === 409 && !fs.existsSync(kept), 'a late save brought a removed list back');
    await b.ev(`document.querySelector('.lw-tile').click()`);
    await b.click('[data-lw="keep"], [data-lw="pick"]');
    await b.waitFor(`LLListUI.state().list === null && document.querySelector('#modal').hidden`, 4000).catch(() => { throw new Error('a removed list went on in its window'); });
    expect(!fs.existsSync(kept), 'a removed list was written again');
    await b.ev('__allmylifeUndo.undo()');

    // 8e. RAWG is out: the list can be finished with what it has. A list from Your library shows there, whatever was searched before.
    const locks = () => b.ev('navigator.locks.query().then((q) => q.held.filter((l) => l.name === "allmylife-list").length)');
    await sleep(300);
    expect((await locks()) === 0, 'a window without a list keeps other windows from adding one');
    await b.click('[data-lib-add="list"]');
    await b.waitFor(`document.querySelector('.lw [data-text]')`, 4000);
    expect((await locks()) === 1, 'the window for a new list does not hold its place');
    await b.ev(`document.querySelector('#menu [data-act="about"]').click()`);
    await sleep(400);
    expect((await locks()) === 0, 'a window that was replaced keeps other windows from adding a list');
    await b.key('Escape');
    await b.ev(`(() => { const q = document.querySelector('[data-lib-q]'); q.value = 'zzz'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await b.click('[data-lib-add="list"]');
    await b.waitFor(`document.querySelector('[data-lw="start"]')`, 4000);
    await type('Portal 2\nHollow Knight');
    await sleep(400);
    api.state.busy = 999;
    await b.click('[data-lw="start"]');
    await b.waitFor(`document.querySelector('[data-trouble] [data-lw="rest"]')`, 15000).catch(() => { throw new Error('no way to finish while RAWG is out'); });
    await shot('5-down');
    expect((await locks()) === 1, 'the window with the list does not hold it');
    await b.click('[data-trouble] [data-lw="rest"]');
    await b.waitFor(`!LLListUI.state().run.on && document.querySelector('[data-lw="add"]')`, 4000);
    expect(await b.ev(`document.querySelector('[data-trouble]').hidden`), 'the finished list still says RAWG is out');
    api.state.busy = 0;
    await b.click('[data-lw="add"]');
    await b.waitFor(`document.querySelector('#modal').hidden`, 4000);
    expect(/Portal 2/.test(await text('[data-lib-list]')), 'an old search hid the games just added');
    await b.ev('__allmylifeUndo.undo()');
    await sleep(1200);

    // Discarded while a save is slow, and the window opened again at once: the list stays gone. A year on a line shows.
    await menu();
    await b.waitFor(`document.querySelector('[data-lw="start"]')`, 4000);
    await type('An Unknown Game (2001)\nSonic (1991)\nDoom (2015)');
    await sleep(400);
    await b.click('[data-lw="start"]');
    await settled();
    expect(/An Unknown Game \(2001\)/.test(await text('.lw-tile')), `a title with a year reads “${await text('.lw-tile')}”`);
    await shot('7-years');
    await sleep(300);
    await b.ev(`(() => { window.fetch = async (u, o) => { if (/list-import/.test(u) && o && o.method === 'PUT') await new Promise((r) => setTimeout(r, 900)); return window.__fetch(u, o); }; document.querySelector('.lw-tile').click(); return 1; })()`);
    await b.click('[data-lw="keep"]');
    await sleep(100);
    await b.click('[data-lw="discard"]');
    await b.click('[data-yes]');
    await menu().catch(() => { throw new Error('a discarded list came back'); });
    await unblock();
    expect((await b.ev('LLListUI.state().list')) === null && !fs.existsSync(kept), 'a discarded list came back');
    await b.key('Escape');
    await sleep(300);

    // Discarded while the file can't be deleted: not offered again, and gone the next time the window opens.
    await menu();
    await b.waitFor(`document.querySelector('[data-lw="start"]')`, 4000);
    await type('Celeste');
    await sleep(400);
    await b.click('[data-lw="start"]');
    await settled();
    await sleep(400);
    await b.ev(`(() => { window.fetch = (u, o) => (/list-import/.test(u) && o && o.method === 'DELETE' ? Promise.reject(new Error('disk')) : window.__fetch(u, o)); return 1; })()`);
    await b.click('[data-lw="discard"]');
    await b.click('[data-yes]');
    await sleep(3600);
    expect(fs.existsSync(kept), 'the test did not keep the file');
    await unblock();
    await menu().catch(() => { throw new Error('a discarded list was offered again'); });
    expect(!fs.existsSync(kept), 'a discarded list whose file could not be deleted stayed');
    await b.key('Escape');
    await sleep(300);

    // 8f. Closing the app while the newest answers can't be saved: it says so.
    await menu();
    await b.waitFor(`document.querySelector('[data-lw="start"]')`, 4000);
    await type('Portal 2');
    await sleep(400);
    await b.click('[data-lw="start"]');
    await settled();
    await sleep(400);
    expect((await b.ev('__allmylifePrepareToClose()')) === true, 'a saved list kept the app from closing');
    await b.ev(`(() => { window.__fetch = window.fetch; window.fetch = (u, o) => (/list-import/.test(u) ? Promise.reject(new Error('disk')) : window.__fetch(u, o)); document.querySelector('.lw-tile').click(); return 1; })()`);
    await b.click('[data-lw="none"]');
    await b.click('[data-lw="keep"]');
    const shut = await b.ev('__allmylifePrepareToClose()');
    expect(shut === false, 'the app closed over answers that were not saved');
    await b.waitFor(`/aren’t saved yet/.test(document.querySelector('#toast').textContent)`, 6000).catch(() => { throw new Error('closing over unsaved answers was not explained'); });
    await b.ev('(() => { window.fetch = window.__fetch; return 1; })()');
    await b.click('[data-lw="discard"]');
    await b.click('[data-yes]');
    await sleep(800);
    expect(!fs.existsSync(kept) && (await locks()) === 0, 'a discarded list left something behind');

    // 9. A Word file says what to do; a text file fills the box.
    await menu();
    await b.ev(`(() => { const i = document.querySelector('.lw input[type=file]'); const d = new DataTransfer(); d.items.add(new File([new Uint8Array([80, 75, 3, 4, 0])], 'My games.docx')); i.files = d.files; i.dispatchEvent(new Event('change')); return 1; })()`);
    await b.waitFor(`document.querySelector('.lw-bad')`, 3000);
    expect(/isn’t a plain text file/.test(await text('.lw-bad')), 'a Word file was not explained');
    await b.ev(`(() => { const i = document.querySelector('.lw input[type=file]'); const d = new DataTransfer(); d.items.add(new File(['Celeste\\r\\nPortal 2\\r\\n'], 'My games.txt')); i.files = d.files; i.dispatchEvent(new Event('change')); return 1; })()`);
    await b.waitFor(`document.querySelector('.lw-sum b').textContent === '2' && !document.querySelector('.lw-bad')`, 3000).catch(() => { throw new Error('a text file did not fill the box'); });
    const bad = b.errors.filter((e) => !/ERR_BLOCKED|Failed to load/.test(e));
    expect(!bad.length, `the page reported ${bad[0]}`);
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

async function check({ shots } = {}) {
  logic();
  plans();
  const api = await stub();
  try {
    await app(api, shots);
  } finally {
    api.close();
  }
}

module.exports = { check };
if (require.main === module) {
  const i = process.argv.indexOf('--shots');
  check({ shots: i > 0 ? process.argv[i + 1] : null }).then(() => console.log('list: ok'), (e) => {
    console.error(`list: FAILED: ${e.message}`);
    process.exit(1);
  });
}
