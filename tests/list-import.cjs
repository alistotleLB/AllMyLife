#!/usr/bin/env node
/*
 * Adding a list of titles (listimport.js, listfilms.js, listui.js): reading a text file, deciding which game,
 * movie or series a title means, the wall, the questions, adding in one Undo step, plain entries and their details later, Pause,
 * RAWG busy or a key refused, and carrying on after closing. Never goes online: small stand-ins for RAWG and
 * TMDB answer, and every picture address is blocked in the test browser.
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

// ── From the audit of 19 Dec 2026: each of these went wrong before ────────
const tried = [];
const check1 = (what, ok, got) => { if (!ok) tried.push(`${what}${got === undefined ? '' : ` (${got})`}`); };
function auditRules() {
  const L = require('../public/listimport.js');
  const g = (id, title, year, added) => ({ id: String(id), title, year: String(year || ''), added });
  const lib = [g(1, 'DOOM (2016)', 2016, 20000), g(2, 'DOOM', 1993, 5000), g(3, 'Prey (2017)', 2017, 9000), g(4, 'God of War (2018)', 2018, 15000), g(5, 'Dead Space (2008)', 2008, 9000), g(6, 'Dead Space', 2023, 3000), g(7, 'Battlefield 2042', 2021, 900), g(8, 'Football Manager', 2004, 60), g(9, 'Football Manager 2005 Deluxe', 2004, 50)];
  const say = (line) => { const d = L.decide({ line, n: 1, year: '' }, lib.filter((x) => L.nameKey(x.title).split(' ')[0] === L.nameKey(line).split(' ')[0])); return `${d.st}:${d.pick ? d.pick.id : (d.opts || []).map((x) => x.id).join()}`; };
  // A5: a year without brackets chooses the version, but never when it is part of a name.
  for (const [line, want] of Object.entries({ 'Doom 2016': 'ok:1', 'Prey 2017': 'ok:3', 'God of War 2018': 'ok:4', 'Dead Space, 2023': 'ok:6', 'Battlefield 2042': 'ok:7', 'Football Manager 2005': 'ask:9' })) check1(`“${line}” as a game`, say(line).startsWith(want), say(line));
  check1('“Doom 1999”, a year no version has', !say('Doom 1999').startsWith('ok'), say('Doom 1999'));
  check1('the title of “Doom 2016”', L.titleFor('Doom 2016', lib[0], 'name') === 'DOOM', L.titleFor('Doom 2016', lib[0], 'name'));
  // A14: the name of the game that was picked, not a note it doesn't have.
  check1('Doom picked for “Doom (VR)”', L.titleFor('Doom (VR)', { title: 'DOOM' }, 'chosen') === 'DOOM', L.titleFor('Doom (VR)', { title: 'DOOM' }, 'chosen'));
  // A13: a title of signs only stays, a line drawn between titles goes; two long lines are two.
  const lines = (t) => L.parse(t).titles.map((x) => x.line).join('|');
  check1('titles of signs only', lines('$\n!!!\n---\n* * *\n=====\n•\nDune') === '$|!!!|Dune', lines('$\n!!!\n---\n* * *\n=====\n•\nDune'));
  check1('“$” as a game', L.decide({ line: '$', n: 1, year: '' }, lib).st === 'none');
  check1('two long lines that start the same', L.parse(`${'x'.repeat(200)} one\n${'x'.repeat(200)} two`).titles.length === 2);
  // A19: numbers with a gap, “1-”, and tick boxes.
  check1('a numbered list with a gap', lines('1. Heat\n2. Ronin\n4. Fargo') === 'Heat|Ronin|Fargo', lines('1. Heat\n2. Ronin\n4. Fargo'));
  check1('“1- ” in front', lines('1- Heat\n2- Ronin') === 'Heat|Ronin', lines('1- Heat\n2- Ronin'));
  check1('tick boxes', lines('- [x] Heat\n[ ] Ronin\n☑ Fargo') === 'Heat|Ronin|Fargo', lines('- [x] Heat\n[ ] Ronin\n☑ Fargo'));
  check1('numbers that are names', lines('13 Sentinels\n50 Cent\n1942') === '13 Sentinels|50 Cent|1942' && lines('7. Zinc\n2. Other') === '7. Zinc|2. Other');
  // A19: Arabic in Windows' own letters, beside French.
  const arabic = Uint8Array.from([0xc7, 0xe1, 0xdd, 0xed, 0xe1, 0x20, 0xc7, 0xe1, 0xc3, 0xd2, 0xd1, 0xde, 10, 0x44, 0x75, 0x6e, 0x65]).buffer;
  check1('an Arabic Windows file', L.decode(arabic).startsWith('الفيل الأزرق'), L.decode(arabic));
  check1('a French Windows file', L.decode(Uint8Array.from([0x41, 0x6d, 0xe9, 0x6c, 0x69, 0x65, 10, 0xc9, 0x74, 0xe9]).buffer) === 'Amélie\nÉté');
  // A19: a table from another app.
  const table = (t) => (L.table ? L.table(t) : t);
  const box = table('Date,Name,Year,Letterboxd URI\n2024-01-02,"Dune, Part One",2021,https://boxd.it/a\n2024-01-03,Parasite,2019,https://boxd.it/b');
  check1('a Letterboxd file', box === 'Dune, Part One (2021)\nParasite (2019)', box);
  const imdb = table('Const,Your Rating,Title,Title Type,Year\ntt1,9,Heat,Movie,1995\ntt2,10,Breaking Bad,TV Series,2008');
  check1('an IMDb file', imdb === 'Movies\nHeat (1995)\nSeries\nBreaking Bad (2008)', imdb);
  // A table of one type only says so to a list of movies or series; a list of games reads it as before (no heading).
  const shows = 'Title,Title Type,Year\nBreaking Bad,TV Series,2008\nThe Wire,TV Mini Series,2002';
  const heads = [L.table(shows, true), L.table('Title,Title Type\nHeat,Movie', true), L.table(shows), L.table(shows, false)];
  const plainShows = 'Breaking Bad (2008)\nThe Wire (2002)';
  check1('a table of series only, and of movies only', heads[0] === `Series\n${plainShows}` && heads[1] === 'Movies\nHeat' && heads[2] === plainShows && heads[3] === plainShows, JSON.stringify(heads));
  check1('its kind', require('../public/listfilms.js').parse(heads[0]).titles.every((t) => t.kind === 'series'));
  const comma = 'Game, The\nThe Good, the Bad and the Ugly';
  check1('a list that starts with “Game, The”', table(comma) === comma, table(comma));
  const dates = 'The Perfect Date, Movie\nHeat\nRonin';
  check1('a list that starts with “The Perfect Date, Movie”', table(dates) === dates, table(dates));
  check1('a sheet of games', table('Game,Console\nHades II,PC\nPortal 2,PC') === 'Hades II\nPortal 2', table('Game,Console\nHades II,PC\nPortal 2,PC'));
  check1('a spreadsheet', table('Title;Rating\nHeat;9') === 'Heat', table('Title;Rating\nHeat;9'));
  check1('a plain list with commas', table('Dune, Part One\nThe Good, the Bad and the Ugly') === 'Dune, Part One\nThe Good, the Bad and the Ugly');
  // A17: one RAWG entry for several games: each is a game of its own everywhere.
  const T = require('../public/titles.js');
  const red = { kind: 'game', title: 'Pokémon Red', ids: { rawg: '9' }, shared: true };
  check1('Pokémon Red and Blue', !T.sameTitle(red, { ...red, title: 'Pokémon Blue' }) && T.sameTitle(red, { ...red }) && T.sameTitle({ kind: 'game', title: 'Hades 2', ids: { rawg: '8' } }, { kind: 'game', title: 'Hades II', ids: { rawg: '8' } }) && T.clean(red).shared === true);
}
async function auditFilms() {
  const F = require('../public/listfilms.js');
  const f = (kind, id, title, year, added) => ({ id: `${kind}:${id}`, kind, title, year: String(year), added });
  const tok = (s) => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').split(' ');
  const run = async (line, list, kinds = ['movie', 'series'], more = {}) => {
    const d = await F.find({ ...F.parse(line).titles[0], ...more }, kinds, { search: async (k, q, y) => (more.search ? more.search(k, q, y) : list.filter((g) => g.kind === k && (!y || g.year === y) && tok(q).every((w) => tok(g.title).includes(w)))), alts: async () => [], known: async () => list });
    return `${d.st}:${d.pick ? d.pick.id : (d.opts || []).map((g) => g.id).join()}`;
  };
  // A2: the end of a name that reads like a remark.
  const bad = [f('movie', 1, 'Breaking', 2022, 600), f('movie', 2, 'El Camino: A Breaking Bad Movie', 2019, 5000), f('series', 3, 'Breaking Bad', 2008, 15000), f('movie', 4, 'Here We Go', 2020, 50), f('movie', 5, 'Mamma Mia! Here We Go Again', 2018, 4500), f('movie', 6, 'Dune', 2021, 16000)];
  for (const line of ['Breaking Bad', 'Here We Go Again']) { const got = await run(line, bad, ['movie']); check1(`“${line}” on a list of movies`, got.startsWith('ask:'), got); }
  check1('a remark after a title still finds it', /^(ok|ask):movie:6/.test(await run('Dune great', bad, ['movie'])), await run('Dune great', bad, ['movie']));
  // A3: one name, a movie and a series: asked about, however well known one is.
  for (const votes of [20, 99]) { const got = await run('Heat', [f('movie', 1, 'Heat', 1995, 10000), f('series', 2, 'Heat', 2005, votes)]); check1(`Heat, and a series with ${votes} votes`, got === 'ask:movie:1,series:2', got); }
  const twins = [f('movie', 1, 'Fargo', 2014, 5000), f('series', 2, 'Fargo', 2014, 30)];
  check1('a movie and a series of one name and year', (await run('Fargo (2014)', twins)) === 'ask:movie:1,series:2', await run('Fargo (2014)', twins));
  check1('a series hardly anyone knows', (await run('Heat', [f('movie', 1, 'Heat', 1995, 10000), f('series', 2, 'Heat', 2005, 2)])) === 'ok:movie:1');
  // A7: the year that was written, when TMDB's first answer is a year off.
  const off = await run('Sample (2020)', [], ['movie'], { search: (k, q, y) => (y === '2020' ? [f('movie', 2, 'Sample', 2020, 900)] : [f('movie', 1, 'Sample', 2019, 900)]) });
  check1('“Sample (2020)”', off === 'ok:movie:2', off);
  const spelled = await run('Sampel (2020)', [f('movie', 1, 'Sample', 2019, 900)], ['movie'], { search: (k, q, y) => (/sampel/i.test(q) ? [] : y === '2020' ? [f('movie', 2, 'Sample', 2020, 900)] : [f('movie', 1, 'Sample', 2019, 900)]) });
  check1('“Sampel (2020)”', spelled === 'ok:movie:2', spelled);
  // N3: a part of another name never goes before the name itself.
  const crash = await run('Crash (2005)', [f('movie', 1, 'Crash', 2004, 3000), f('movie', 2, 'Ultimate Fights: Crash', 2005, 200)], ['movie']);
  check1('“Crash (2005)”', crash === 'ok:movie:1' || crash.startsWith('ask:movie:1'), crash);
}

// ── What would be added, against a library of its own ────────────────────
function plans() {
  const window = { LLList: require('../public/listimport.js'), LLFilms: require('../public/listfilms.js'), LLTitles: require('../public/titles.js') };
  require('vm').runInNewContext(fs.readFileSync(path.join(ROOT, 'public/listui.js'), 'utf8'), { window, document: { querySelector: () => null }, navigator: {}, Promise, setTimeout, clearTimeout, AbortController, Blob });
  let titles = [];
  window.LLListUI.init({ server: () => false, data: () => ({ titles, events: [{ titles: titles.map((t) => t.id) }] }) });
  const had = (id, title, year = '', rawg = '') => ({ id, kind: 'game', title, year, ...(rawg ? { ids: { rawg } } : { byHand: true }) });
  const game = (id, title, year) => ({ id, title, year, platforms: [], added: 100 });
  const bare = (line, year = '', more) => ({ line, year, st: 'plain', pick: [], opts: [], ...more });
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

  // 5. Movies and series: one name can be both, and TMDB's numbers are per kind.
  const film = (kind, id, title, year) => ({ id: `${kind}:${id}`, kind, title, year, cover: '' });
  const hadFilm = (id, kind, title, year = '', tmdb = '') => ({ id, kind, title, year, ...(tmdb ? { ids: { tmdb } } : { byHand: true }) });
  const planFilms = (lib, items) => {
    titles = lib;
    const p = window.LLListUI.plan(items, 'film');
    return [p.adds.map((a) => `${a.kind}:${a.title}/${a.g ? a.g.year : a.year}`).join(), p.updates.map((u) => `${u.rec}>${u.kind}:${u.title}`).join(), p.have, p.twice].join('|');
  };
  const fargo = [film('movie', '275', 'Fargo', '1996'), film('series', '60622', 'Fargo', '2014')];
  is('the movie there, the series listed', planFilms([hadFilm('a', 'movie', 'Fargo', '1996', '275')], [found('Fargo', fargo[1])]), 'series:Fargo/2014||0|0');
  is('both, with one number', planFilms([], [found('One', film('movie', '7', 'One', '2001')), found('Two', film('series', '7', 'Two', '2002'))]), 'movie:One/2001,series:Two/2002||0|0');
  is('names only, as what they are', planFilms([hadFilm('a', 'movie', 'Fargo')], [bare('Fargo', '', { as: 'series' }), bare('Fargo', '', { as: 'movie' })]), 'series:Fargo/||1|0');
  is('a misspelled name there gets its details', planFilms([hadFilm('a', 'movie', 'Intersteller')], [found('Intersteller', film('movie', '1', 'Interstellar', '2014'), { why: 'spelling' })]), '|a>movie:Interstellar|0|0');
  is('its own name is there', planFilms([hadFilm('a', 'series', 'The Crown')], [found('The Crown S02', film('series', '2', 'The Crown', '2016'))]), '|a>series:The Crown|0|0');
  is('found by hand under another name', planFilms([hadFilm('a', 'movie', 'Fargo')], [found('Fargo', film('movie', '3', 'Heat', '1995'), { why: 'searched' })]), 'movie:Heat/1995||0|0');
  is('a movie by name turns out to be a series', planFilms([hadFilm('a', 'movie', 'Fargo')], [found('Fargo', fargo[1], { rec: 'a', as: 'movie', why: 'chosen' })]), '|a>series:Fargo|0|0');
  is('a guessed movie, there as a series', planFilms([hadFilm('a', 'series', 'Breaking Bad', '2008', '1396')], [bare('Breaking Bad', '', { as: 'movie' })]), '||1|0');
  is('said to be a movie, there as a series', planFilms([hadFilm('a', 'series', 'Fargo', '2014', '60622')], [bare('Fargo', '', { as: 'movie', kind: 'movie' })]), 'movie:Fargo/||0|0');
  is('there as a guessed movie, found as a series', planFilms([hadFilm('a', 'movie', 'Breaking Bad')], [found('Breaking Bad', film('series', '1396', 'Breaking Bad', '2008'), { as: 'movie' })]), '|a>series:Breaking Bad|0|0');
  is('the series picked beside a movie by name', planFilms([hadFilm('a', 'movie', 'Fargo')], [found('Fargo', fargo[1], { as: 'movie', why: 'chosen' })]), 'series:Fargo/2014||0|0');
  is('names without letters', planFilms([], [bare('$'), bare('!!!')]), 'movie:$/,movie:!!!/||0|0');

  // From the audit. A1: another title picked for a line is a new one; the memory by the line's name stays as it is.
  const isnt = (what, got, want) => check1(what, got === want, `${got}, not ${want}`);
  const heat = film('movie', '120', 'Heat: Part Two', '2024');
  isnt('another movie picked', planFilms([hadFilm('a', 'movie', 'Heat')], [found('Heat', heat, { why: 'chosen' })]), 'movie:Heat: Part Two/2024||0|0');
  isnt('the same movie picked', planFilms([hadFilm('a', 'movie', 'Heat')], [found('Heat', film('movie', '119', 'Heat', '1972'), { why: 'chosen' })]), '|a>movie:Heat|0|0');
  isnt('the right one of two picked for a misspelled line', planFilms([hadFilm('a', 'movie', 'Scarfce')], [found('Scarfce', film('movie', '9', 'Scarface', '1983'), { why: 'chosen', means: 'Scarface' })]), '|a>movie:Scarface|0|0');
  isnt('another movie with nearly the name', planFilms([hadFilm('a', 'movie', 'The Room')], [found('The Room', film('movie', '7', 'Room', '2015'), { why: 'searched' })]), 'movie:Room/2015||0|0');
  isnt('another movie, its name without the year in it', planFilms([hadFilm('a', 'movie', 'Wonder Woman 1984')], [found('Wonder Woman 1984', film('movie', '8', 'Wonder Woman', '2017'), { why: 'chosen' })]), 'movie:Wonder Woman/2017||0|0');
  for (const l of [[fargo[1], fargo[0]], [fargo[0], fargo[1]]]) isnt('both picked for a movie by name', planFilms([hadFilm('a', 'movie', 'Fargo')], [{ ...found('Fargo', l[0], { rec: 'a', as: 'movie', why: 'chosen' }), pick: l }]), 'series:Fargo/2014|a>movie:Fargo|0|0');
  // That movie is there already: the series is new, and the memory by name stays a movie.
  isnt('both picked, the movie there already', planFilms([hadFilm('a', 'movie', 'Fargo'), hadFilm('b', 'movie', 'Fargo', '1996', fargo[0].id.split(':')[1])], [{ ...found('Fargo', fargo[1], { rec: 'a', as: 'movie', why: 'chosen' }), pick: fargo }]), 'series:Fargo/2014||1|0');
  // A6: a movie by name is the movie's on the list, whatever the order.
  const both = [found('Fargo', fargo[1], { year: '2014', as: 'movie', why: 'year' }), found('Fargo', fargo[0], { year: '1996', as: 'movie', why: 'year' })];
  for (const l of [both, [...both].reverse()]) { const got = planFilms([hadFilm('a', 'movie', 'Fargo')], l); check1('Fargo, the movie and the series', /^series:Fargo\/2014\|a>movie:Fargo\|/.test(got), got); }
  // A4: a series under its heading on a list of movies keeps its match. A16: games stay games whatever was chosen here before.
  const series = { id: 'series:1396', kind: 'series', title: 'Breaking Bad', year: '2008', cover: '', added: 9 };
  const back = window.LLListUI.clean({ version: 1, id: 'x', kind: 'movie', items: [{ line: 'Breaking Bad', kind: 'series', as: 'series', st: 'ok', why: 'chosen', opts: [series], pick: [series] }] });
  check1('a series on a list of movies, read back', back.items[0].st === 'ok' && back.items[0].pick.length === 1, back.items[0].st);
  window.LLListUI.state().view.kind = 'movie';
  const game1 = window.LLListUI.clean({ version: 1, id: 'x', kind: 'game', items: [{ line: 'Celeste', st: 'ok', why: 'name', opts: [], pick: [{ ...celeste, slug: 's' }] }] }).items[0].pick[0];
  window.LLListUI.state().view.kind = '';
  check1('a list of games read where Movies was chosen', game1 && game1.id === '1' && game1.slug === 's', game1 && game1.id);
  // The switch for release dates, and the dates, come back with a kept list; a damaged date doesn't.
  const dated = (released, dates) => window.LLListUI.clean({ version: 1, id: 'x', kind: 'game', dates, items: [{ line: 'Celeste', st: 'ok', why: 'name', opts: [], pick: [{ ...celeste, released }] }] });
  check1('release dates in a kept list', dated('2018-01-25', true).dates === true && dated('2018-01-25', true).items[0].pick[0].released === '2018-01-25' && !('dates' in dated('2018-02-31', 'yes')) && dated('2018-02-31').items[0].pick[0].released === '');
  // A10: a damaged value is repaired, not thrown over.
  let odd = null;
  try { odd = window.LLListUI.clean({ version: 1, id: 'x', kind: 'game', items: [{ line: 'x', n: { valueOf: null, toString: null } }] }); } catch { /* reported */ }
  check1('a damaged number in a kept list', !!odd && odd.items[0].n === 1);
  // A18: the ones that were tried last time wait behind those that weren't.
  titles = Array.from({ length: 5001 }, (_, i) => had(`t${i}`, `G${i}`));
  check1('more than 5,000 plain titles are counted', window.LLListUI.plain('game').length === 5001, window.LLListUI.plain('game').length);
  // The switch, for games in Your library without a date: the day RAWG gives, else the year known or on the list; one
  // that gets its details from this list counts once; one with a date, or only in a memory, is left alone.
  const move = (lib, ev, items) => {
    window.LLListUI.init({ server: () => false, data: () => ({ titles: lib, events: lib.map((t) => ({ titles: [t.id], start: '', ...ev })) }) });
    return window.LLListUI.moves(items, 'game').map((m) => `${m.rec}/${m.day}`).join();
  };
  const own = { solo: true };
  const hit = found('Celeste', { ...celeste, released: '2018-01-25' });
  is('a game from before, found', move([had('a', 'Celeste', '2018', '1')], own, [hit]), 'a/2018-01-25');
  is('a name there, its year on the list', move([had('a', 'Qqqq')], own, [bare('Qqqq', '2001')]), 'a/2001');
  is('one that gets its details too', move([had('a', 'Celeste', '2018')], own, [hit, bare('Celeste', '2018')]), '');
  is('one with a date', move([had('a', 'Celeste', '2018', '1')], { ...own, start: '2020' }, [hit]), '');
  is('one with a status and no date', move([had('a', 'Celeste', '2018', '1')], { ...own, status: 'completed' }, [hit]), '');
  // A series looked up as a movie: a movie has no status, and its dates and notes stay.
  const D = { layers: [{ id: 'S', holds: 'series' }], titles: [hadFilm('a', 'series', 'Fargo')], events: [{ solo: true, titles: ['a'], title: 'Fargo', start: '2020-05-01', status: 'completed', notes: 'Cold.', layerId: 'S' }, { solo: true, titles: ['a'], title: 'Fargo', start: '', status: 'unwatched', layerId: 'S' }] };
  window.LLListUI.init({ server: () => false, data: () => D, blocked: () => false, fits: () => true, nowIso: () => 'now', homeLayer: (k) => k, uid: () => 'u', commit() {}, details() {}, toast() {} });
  window.LLListUI.apply([found('Fargo', { ...film('movie', '275', 'Fargo', '1996'), released: '1996-03-08' }, { rec: 'a', as: 'series', why: 'chosen' })], 'film');
  is('a series that is a movie', D.titles[0].kind + D.events.map((e) => `|${e.start}/${e.status}/${e.notes}/${e.released}`).join(''), 'movie|2020-05-01/undefined/Cold./undefined|/undefined/undefined/undefined');
  is('one in a memory only', move([had('a', 'Celeste', '2018', '1')], {}, [hit]), '');
}

// ── Movies and series, in Node: the rules on a small TMDB of its own ─────
// kind, id, name, year, votes, its original name, its other names
const FILMS = [
  ['movie', 101, 'Dune', 2021, 16000], ['movie', 102, 'Dune', 1984, 3700], ['movie', 103, 'The Matrix', 1999, 29000], ['movie', 104, 'Interstellar', 2014, 42000],
  ['movie', 105, 'Caramel', 2007, 261, 'سكر بنات'], ['movie', 106, 'Fargo', 1996, 8000], ['movie', 107, 'Daredevil', 2003, 5700], ['movie', 108, 'SVU', 0, 0],
  ['movie', 109, 'The Lord of the Rings: The Two Towers', 2002, 25000], ['movie', 110, 'Kill Bill: Vol. 2', 2004, 15800], ['movie', 111, 'Blade Runner', 1982, 15800], ['movie', 112, 'Blade Runner 2049', 2017, 16200],
  ['movie', 113, 'Avatar', 2009, 33000], ['movie', 114, 'Aliens', 1986, 10000], ['movie', 115, 'Alien 2: On Earth', 1980, 82], ['movie', 116, 'Spider-Man', 2002, 22000], ['movie', 117, 'SILO', 2024, 0], ['movie', 119, 'Heat', 1972, 20], ['movie', 120, 'Heat: Part Two', 2024, 1000],
  ['movie', 121, 'Parasite', 2019, 18000], ['movie', 122, 'Parasite', 2020, 5], ['movie', 123, '$', 1971, 60],
  ['series', 101, 'Breaking Bad', 2008, 19000], ['series', 202, 'The Crown', 2016, 5000], ['series', 203, 'Fargo', 2014, 3600], ['series', 204, 'Marvel’s Daredevil', 2015, 5500, '', ['Daredevil']],
  ['series', 205, 'How I Met Your Mother', 2005, 6100], ['series', 206, 'Silo', 2023, 3000], ['series', 207, '24', 2001, 1900], ['series', 208, 'The Fugitive', 1963, 70], ['movie', 118, 'The Fugitive', 1993, 5100],
].map(([kind, id, name, year, votes, original = '', names = []]) => ({ kind, id, name, year, votes, original: original || name, names }));
// As TMDB searches: every word somewhere in its names, the last one may be only a start.
const tokens = (s) => s.toLowerCase().normalize('NFKD').replace(/[’'.]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ');
const searchFilms = (kind, q, year) => FILMS.filter((f) => {
  const have = [f.name, f.original, ...f.names].flatMap(tokens);
  return f.kind === kind && (!year || f.year === Number(year)) && tokens(q).every((w, i, all) => have.some((h) => h === w || (i === all.length - 1 && h.startsWith(w))));
});
async function filmRules() {
  const F = require('../public/listfilms.js');
  const p = F.parse('# Movies\n1. Dune (2021)\n2. Heat\n\nTV Series:\n- The Crown\n- The Crown\nMy list of things');
  expect(p.lines === 5 && p.headings === 2 && p.titles.map((t) => `${t.line}|${t.year}|${t.kind}|${t.n}`).join(';') === 'Dune|2021|movie|1;Heat||movie|1;The Crown||series|2;My list of things||series|1', `headings were read as ${JSON.stringify(p)}`);
  expect(F.parse('The Movies\nSeries 7: The Contenders').titles.length === 2 && require('../public/listimport.js').parse('Series\nMovies').titles.length === 2, 'a title was taken for a heading');
  expect(F.kindOf('The Crown S02') === 'series' && F.kindOf('Fargo (movie)') === 'movie' && F.kindOf('The Truman Show') === '', 'what a line says it is was read wrong');
  const shape = (f) => ({ id: `${f.kind}:${f.id}`, kind: f.kind, title: f.name, original: f.original, year: f.year ? String(f.year) : '', added: f.votes });
  const api = { search: async (k, q, y) => searchFilms(k, q, y).map(shape), alts: async (g) => FILMS.find((f) => `${f.kind}:${f.id}` === g.id).names, known: async () => FILMS.filter((f) => f.votes > 250).map(shape) };
  const say = async (line, kinds = ['movie', 'series'], more = {}) => {
    const d = await F.find({ ...F.parse(line).titles[0], ...more }, kinds, api);
    return `${d.st}:${d.pick ? d.pick.id : (d.opts || []).map((g) => g.id).join()}`;
  };
  const want = {
    Interstellar: 'ok:movie:104', 'Matrix, The': 'ok:movie:103', 'سكر بنات': 'ok:movie:105', 'The Two Towers': 'ok:movie:109', // sure
    Intersteller: 'ok:movie:104', 'Kill Bill part two': 'ok:movie:110', '24 season one': 'ok:series:207', 'The Crown S02 - loved it': 'ok:series:202', 'Breaking Bad 10/10': 'ok:series:101',
    'Blade Runner 2049': 'ok:movie:112', 'Dune 2021': 'ok:movie:101', 'Dune (1985)': 'ok:movie:102',
    Dune: 'ask:movie:101,movie:102', Fargo: 'ask:movie:106,series:203', Daredevil: 'ask:movie:107,series:204', 'The Fugitive': 'ask:movie:118,series:208', // could be several
    HIMYM: 'ask:series:205', 'Avatar (cartoon)': 'ask:movie:113', SVU: 'ask:movie:108', // never quietly: initials, a note, one nobody knows
    'Nothing Like That Here': 'none:',
  };
  const got = await Promise.all(Object.keys(want).map((line) => say(line)));
  Object.entries(want).forEach(([line, w], i) => expect(got[i] === w, `“${line}” came out as ${got[i]}, not ${w}`));
  expect((await say('Fargo', ['series'])) === 'ok:series:203' && (await say('Fargo', ['movie', 'series'], { kind: 'movie' })) === 'ok:movie:106' && (await say('Fargo season 2')) === 'ok:series:203', 'what the list or the line says it is was not followed');
  expect((await say('Breaking Bad S01', ['movie'])) === 'none:' && (await say('Fargo S02', ['movie'])) === 'ask:movie:106' && (await say('Fargo (movie)', ['series'])) === 'ask:series:203', 'a line that says it is the other kind was matched quietly');
  expect((await say('Heat')) === 'ask:movie:120,movie:119' && (await say('Parasite (2020)')) === 'ask:movie:121,movie:122', 'a far better known namesake was passed over, or took a name that is another one’s');
  expect((await say('$ (1971)')) === 'ask:movie:123' && (await say('!!! (1999)')) === 'none:', 'a name without letters broke the rules');
  expect((await say('Silo 2024')).startsWith('ask:series:206') && !(await say('alien part 2')).startsWith('ok') && !(await say('Spiderman NWH', ['movie'])).startsWith('ok'), 'a wrong one was taken quietly');
}

// ── A stand-in for RAWG ──────────────────────────────────────────────────
function stub() {
  const state = { busy: 0, refuse: false, fail: '', delay: 30, calls: 0, details: 0 };
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const json = (status, obj) => setTimeout(() => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(obj));
    }, state.delay);
    if (u.pathname.startsWith('/tmdb/')) return tmdb(u, json, state);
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

// TMDB's part of the stand-in: searches, other names, the best known ones, and details.
function tmdb(u, json, state) {
  if (state.refuse || u.searchParams.get('api_key') !== KEY) return json(401, {});
  state.calls++;
  if (state.busy > 0) return (state.busy--, json(503, {}));
  if (state.noSeries && u.pathname.endsWith('/search/tv')) return json(500, {});
  const at = u.pathname.replace('/tmdb/3', '');
  const asFilm = (f) => ({ id: f.id, ...(f.kind === 'movie' ? { title: f.name, original_title: f.original, release_date: f.year ? `${f.year}-05-01` : '' } : { name: f.name, original_name: f.original, first_air_date: `${f.year}-05-01` }), vote_count: f.votes, poster_path: `/p${f.id}.jpg`, overview: `About ${f.name}.` });
  let m;
  if ((m = /^\/search\/(movie|tv)$/.exec(at))) return json(200, { results: searchFilms(m[1] === 'tv' ? 'series' : 'movie', u.searchParams.get('query'), u.searchParams.get('primary_release_year') || u.searchParams.get('first_air_date_year')).map(asFilm) });
  if ((m = /^\/(?:discover\/(movie|tv)|(movie|tv)\/top_rated)$/.exec(at))) return json(200, { total_pages: 1, results: FILMS.filter((f) => f.kind === ((m[1] || m[2]) === 'tv' ? 'series' : 'movie') && f.votes > 250).map(asFilm) });
  if ((m = /^\/(movie|tv)\/(\d+)(\/alternative_titles)?$/.exec(at))) {
    const f = FILMS.find((x) => x.id === Number(m[2]) && x.kind === (m[1] === 'tv' ? 'series' : 'movie'));
    if (!f) return json(404, {});
    if (m[3]) return json(200, state.noNames ? {} : { [m[1] === 'tv' ? 'results' : 'titles']: f.names.map((title) => ({ title })) });
    state.details++;
    return json(200, f.kind === 'movie' ? { runtime: 120, overview: `About ${f.name}.`, credits: { cast: [{ name: 'Maya Okafor' }], crew: [] } } : { number_of_seasons: 3, overview: `About ${f.name}.`, aggregate_credits: { cast: [] } });
  }
  return json(200, {}); // the key is tried with /configuration
}

// ── Part 2, the app ──────────────────────────────────────────────────────
// Entertainment Library → Add a title → A list of movies, series or games…
async function addList(b) {
  await b.click('[data-lib-act="add"]');
  await b.waitFor(`!document.querySelector('#ctxMenu').hidden`, 2000);
  await b.ev(`([...document.querySelectorAll('#ctxMenu [data-ci]')].find((x) => /^A list of/.test(x.textContent)).click(), 1)`);
}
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
      await b.click('#addMore');
      await b.click('#ctxMenu [data-ctx="list"]');
      await b.waitFor(`document.querySelector('.lw [data-text]')`, 4000);
      await b.click('.lw [data-kind="game"]');
    };
    const shot = (n) => shots && b.shot(path.join(shots, `list-${n}.png`));
    await ready();

    // 1. No key: the box to connect RAWG, or a plain list in one Undo step.
    await menu();
    await b.waitFor(`document.querySelector('[data-lw="start"]')`, 4000);
    await type('Celeste\nHades 2\nCeleste\nSome Unknown Thing');
    await b.waitFor(`document.querySelector('.lw-sum b').textContent === '4'`, 3000);
    expect(!(await b.ev(`document.querySelector('[data-lw="plain"]').disabled`)), 'without a key, the list can not be added by name');
    await shot('1-nokey');
    await b.click('[data-lw="plain"]');
    await b.waitFor(`document.querySelector('#modal').hidden && !document.querySelector('[data-lib-more]').hidden`, 4000);
    let g = await games();
    expect(g.map((t) => t.title).join() === 'Celeste,Hades 2,Some Unknown Thing' && g.every((t) => t.byHand), `a plain list saved as ${JSON.stringify(g)}`);
    expect((await b.ev('__allmylifeUndo.labels()')).slice(-1)[0] === 'Add a list of 3 games', 'a plain list has the wrong Undo step');
    expect(/Find details for 3 games/.test(await text('[data-lib-more]')), `Your library offers “${await text('[data-lib-more]')}”`);

    // 2. A key saved in the window; then the plain games get their details, keeping their records.
    await b.click('[data-lib-add="game"]');
    await b.waitFor(`document.querySelector('.lw-key [data-tk-key]')`, 4000);
    await b.ev(`document.querySelector('.lw-key [data-tk-key]').value = '${KEY}'`);
    await b.click('.lw-key [data-tk-save]');
    await settled(); // (it starts by itself once the key is accepted)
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
    // The second click of a double-click lands on the question that has just come: it answers nothing.
    expect((await text('.lw-answers [data-lw="skip"]')) === 'Add by name only' && /You can still choose until you add the list/.test(await text('.lw-hint')), `leaving a title for now reads “${await text('.lw-answers [data-lw="skip"]')}”, “${await text('.lw-hint')}”`);
    await b.ev(`document.querySelector('.lw-answers [data-lw="skip"]').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }))`);
    expect(/Which “Dead Space” did you play/.test(await text('.lw-q')), 'a double-click answered the next question too');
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
    await b.waitFor(`document.querySelector('#savePill').classList.contains('saved')`, 40000);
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

    // 7b. The switch: on the timeline too, on their release dates. A name with a year goes to that year, one without
    // stays in Your library only, and one that was there by name is dated as well. The choice outlives a restart.
    await menu();
    await type('Portal 2');
    await sleep(400);
    await b.click('[data-lw="plain"]');
    await b.waitFor(`document.querySelector('#modal').hidden`, 4000);
    await b.waitFor(`document.querySelector('#savePill').classList.contains('saved')`, 40000);
    await menu();
    await b.waitFor(`document.querySelector('[data-lw="start"]')`, 4000);
    await type('Hollow Knight\nPortal 2\nQqqq (2001)\nWwww');
    await sleep(400);
    await b.click('[data-lw="start"]');
    await settled();
    expect(await b.ev(`!document.querySelector('[data-dates]').hidden && !document.querySelector('[data-lw="dates"]').checked`) && (await text('#lwDates')) === '3 of 4 can go there, from 2001 to 2017. The rest stay in your Entertainment Library.', `the switch reads “${await text('[data-dates]')}”`);
    expect((await text('[data-lw="add"]')) === 'Add 3 and update 1', `with the switch off the button reads “${await text('[data-lw="add"]')}”`);
    await shot('7-dates-off');
    await b.click('.lw-dates .switch');
    expect((await text('[data-lw="add"]')) === 'Add 3 and update 1', `with the switch on the button reads “${await text('[data-lw="add"]')}”`);
    await shot('8-dates-on');
    await sleep(500);
    expect(onDisk().dates === true, 'the choice was not kept with the list');
    await b.reload();
    await ready();
    await b.waitFor(`!document.querySelector('#listPill').hidden`, 4000);
    await b.click('#listPill');
    await b.waitFor(`document.querySelector('[data-lw="dates"]') && document.querySelector('[data-lw="dates"]').checked`, 4000).catch(() => { throw new Error('after a restart the switch was off again'); });
    // Many layers: the new one comes far below what is drawn.
    await b.ev(`(() => { const d = __allmylifeUndo.data(); for (let i = 0; i < 20; i++) d.layers.push({ ...d.layers.find((l) => l.id === 'l_hobby'), id: 'l_x' + i, name: 'Extra ' + i }); return 1; })()`);
    await b.click('[data-lw="add"]');
    await b.waitFor(`document.querySelector('#modal').hidden`, 4000);
    const tl = await b.ev('__allmylifeUndo.data()');
    const put = tl.events.filter((e) => e.solo).slice(3).map((e) => `${e.title}/${e.start}/${e.released || ''}`).join('|');
    expect(put === 'Portal 2/2011-05-01/2011-05-01|Hollow Knight/2017-05-01/2017-05-01|Qqqq/2001/2001|Wwww//', `the dated list saved as ${put}`);
    const own = tl.layers.find((l) => l.holds === 'game');
    expect(own && tl.events.filter((e) => e.solo && e.start).every((e) => e.layerId === own.id), 'the dated games are not on the Games layer');
    expect(/^Added 3 and updated 1 game: 3 on your timeline/.test(await text('#toast')), `the message reads “${await text('#toast')}”`);
    await sleep(700);
    const marks = await b.ev(`(() => { const w = document.querySelector('#lanesWrap'); const r = w.getBoundingClientRect(); return __allmylifeUndo.data().events.filter((e) => e.solo && e.start).filter((e) => { const m = document.querySelector('#lanes [data-ev="' + e.id + '"], #lanes [data-evs~="' + e.id + '"]'); if (!m) return false; const b = m.getBoundingClientRect(); return b.left >= r.left - 2 && b.right <= r.right + 2 && b.top >= r.top - 2 && b.top < r.bottom; }).length; })()`);
    expect(marks === 3, `${marks} of the 3 dated games are in view`);
    await shot('9-timeline');
    await b.ev('__allmylifeUndo.undo()');
    expect((await games()).length === 4 && !(await b.ev('__allmylifeUndo.data()')).events.some((e) => e.solo && e.start), 'one Undo did not take the dated list back');
    await b.ev('__allmylifeUndo.undo()');
    await b.waitFor(`document.querySelector('#savePill').classList.contains('saved')`, 40000);
    await sleep(800);

    // 7c. Added before without dates: the switch puts those on the timeline, as the same entries. One that is there
    // twice counts once.
    await b.ev(`(() => { const d = __allmylifeUndo.data(); const e = d.events.find((x) => x.solo && x.title === 'Celeste'); d.events.push({ ...e, id: 'e_twice' }); return 1; })()`);
    await menu();
    await b.waitFor(`document.querySelector('[data-lw="start"]')`, 4000);
    await type('Celeste\nHades 2');
    await sleep(400);
    await b.click('[data-lw="start"]');
    await settled();
    expect((await text('[data-lw="add"]')) === 'Done', `with nothing to add the button reads “${await text('[data-lw="add"]')}”`);
    await b.click('.lw-dates .switch');
    expect((await text('[data-lw="add"]')) === 'Put 2 on timeline', `for games that only miss their date the button reads “${await text('[data-lw="add"]')}”`);
    const had = (await b.ev('__allmylifeUndo.data()')).events.length;
    await b.click('[data-lw="add"]');
    await b.waitFor(`document.querySelector('#modal').hidden`, 4000);
    const after = await b.ev('__allmylifeUndo.data()');
    const on = after.events.filter((e) => e.solo && e.start);
    expect(after.events.length === had && on.length === 3 && on.every((e) => e.released === e.start && e.start.length === 10), `games from before were dated as ${JSON.stringify(on.map((e) => [e.title, e.start]))}`);
    expect(/^Put 2 games on your timeline/.test(await text('#toast')), `the message reads “${await text('#toast')}”`);
    await b.ev('__allmylifeUndo.undo()');
    await b.ev(`(() => { const d = __allmylifeUndo.data(); d.events = d.events.filter((e) => e.id !== 'e_twice'); return 1; })()`);
    expect((await games()).length === 3 && !(await b.ev('__allmylifeUndo.data()')).events.some((e) => e.solo && e.start), 'one Undo did not take the dates off again');
    await b.waitFor(`document.querySelector('#savePill').classList.contains('saved')`, 40000);
    await sleep(800);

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
    await addList(b);
    await b.waitFor(`document.querySelector('.lw [data-text]')`, 4000);
    expect((await locks()) === 1, 'the window for a new list does not hold its place');
    await b.ev(`document.querySelector('#menu [data-act="about"]').click()`);
    await sleep(400);
    expect((await locks()) === 0, 'a window that was replaced keeps other windows from adding a list');
    await b.key('Escape');
    await b.ev(`(() => { const q = document.querySelector('[data-lib-q]'); q.value = 'zzz'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await addList(b);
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

// ── Part 3, movies and series in the app ─────────────────────────────────
async function filmsApp(api, shots) {
  const browser = require('./browser.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-films-'));
  const demo = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/demo-timeline.json'), 'utf8'));
  demo.settings = { ...demo.settings, tourDone: true, seenVersion: VERSION };
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify(demo));
  const kept = path.join(dir, 'list-import.json');
  const b = await browser.open({ dataDir: dir, width: 1400, height: 900, env: { ALLMYLIFE_TITLES_API: api.url, ALLMYLIFE_KEYS_FILE: path.join(dir, 'search-keys.json') } });
  try {
    await b.cdp('Network.enable');
    await b.cdp('Network.setBlockedURLs', { urls: ['*rawg.io*', '*tmdb.org*'] });
    const ready = () => b.waitFor('window.__allmylifeUndo && window.LLListUI && document.querySelectorAll("#lanes [data-ev]").length > 5', 10000);
    await ready();
    const before = new Set((await b.ev('__allmylifeUndo.data()')).titles.map((t) => t.id));
    const films = async () => (await b.ev('__allmylifeUndo.data()')).titles.filter((t) => !before.has(t.id));
    const layerOf = async (id) => {
      const d = await b.ev('__allmylifeUndo.data()');
      const e = d.events.find((x) => x.solo && x.titles[0] === id);
      return d.layers.find((l) => l.id === e.layerId).name;
    };
    const type = (text) => b.ev(`(() => { const t = document.querySelector('.lw [data-text]'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    const settled = () => b.waitFor('!LLListUI.state().list.items.some((x) => x.st === "wait") && !LLListUI.state().run.on', 15000);
    const text = (sel) => b.ev(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`);
    const states = () => b.ev(`LLListUI.state().list.items.map((x) => x.line + ':' + x.st + (x.pick[0] ? '=' + x.pick[0].id : '')).join('|')`);
    const menu = async () => {
      await b.click('#addMore');
      await b.click('#ctxMenu [data-ctx="list"]');
      await b.waitFor(`document.querySelector('.lw [data-text]')`, 4000);
    };
    const shot = (n) => shots && b.shot(path.join(shots, `films-${n}.png`));

    // 1. What is on the list comes first; without a key: connect TMDB, or names only, each as its heading says.
    await menu();
    await type('Movies\nInterstellar\nFargo\nSeries\nThe Crown');
    await b.waitFor(`/Choose what’s on the list first/.test(document.querySelector('[data-side]').textContent)`, 3000);
    expect(await b.ev(`document.querySelector('[data-lw="start"]').disabled && document.querySelector('[data-lw="plain"]').disabled`), 'a list could start before its kind was chosen');
    await shot('0-kind');
    // A table dropped in before its kind is chosen is read for the kind chosen after it.
    await b.ev(`(() => { const d = new DataTransfer(); d.items.add(new File(['Title,Title Type,Year\\nThe Crown,TV Series,2016'], 'seen.csv')); document.querySelector('.lw-paper').dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })); return 1; })()`);
    const boxText = () => b.ev(`document.querySelector('.lw [data-text]').value`);
    await b.waitFor(`document.querySelector('.lw [data-text]').value === 'The Crown (2016)'`, 4000).catch(async () => { throw new Error(`a dropped table was read as ${await boxText()}`); });
    const read = [];
    for (const kind of ['series', 'game', 'movie']) {
      await b.click(`.lw [data-kind="${kind}"]`);
      read.push(await boxText());
    }
    expect(read.join('|') === 'Series\nThe Crown (2016)|The Crown (2016)|Series\nThe Crown (2016)', `a table of series, as series, games and movies: ${JSON.stringify(read)}`);
    await type('Movies\nInterstellar\nFargo\nSeries\nThe Crown');
    await b.click('.lw [data-kind="film"]');
    await b.waitFor(`document.querySelector('.lw-sum b').textContent === '3'`, 4000).catch(() => { throw new Error('headings were counted'); });
    await b.click('[data-lw="start"]');
    await b.waitFor(`document.querySelector('.lw-key [data-tk="tmdb"] [data-tk-key]')`, 4000).catch(() => { throw new Error('movies and series did not ask for TMDB'); });
    await shot('1-nokey');
    await b.click('[data-lw="plain"]');
    await b.waitFor(`document.querySelector('#modal').hidden && !document.querySelector('[data-lib-more]').hidden`, 4000);
    let g = await films();
    expect(g.map((t) => `${t.kind}:${t.title}`).join() === 'movie:Interstellar,movie:Fargo,series:The Crown' && g.every((t) => t.byHand), `a plain list saved as ${JSON.stringify(g)}`);
    expect((await b.ev('__allmylifeUndo.labels()')).slice(-1)[0] === 'Add a list of 3 titles', 'a plain list has the wrong Undo step');

    // One of them has a date, on a movies layer; there is no series layer yet.
    await b.ev(`(() => { const d = __allmylifeUndo.data(); const t = d.titles.find((x) => x.title === 'Fargo' && x.byHand); const e = d.events.find((x) => x.solo && x.titles[0] === t.id); d.layers.push({ ...d.layers.find((l) => l.id === 'l_hobby'), id: 'l_movies', name: 'Movies', holds: 'movie' }); Object.assign(e, { layerId: 'l_movies', start: '2015-03-01' }); return 1; })()`);

    // 2. TMDB connected there; the plain ones get their details. Each is looked for as either kind, and one that
    // turns out to be the other kind changes, layer included.
    await b.click('[data-lib-add="film"]');
    await b.waitFor(`document.querySelector('.lw-key [data-tk-key]')`, 4000);
    await b.ev(`document.querySelector('.lw-key [data-tk-key]').value = '${KEY}'`);
    await b.click('.lw-key [data-tk-save]');
    await settled(); // (it starts by itself once the key is accepted)
    expect((await states()) === 'Interstellar:ok=movie:104|Fargo:ask|The Crown:ok=series:202', `the plain ones came out as ${await states()}`);
    await b.click('[data-lw="choose"]');
    expect(/Which “Fargo” did you watch/.test(await text('.lw-q')) && /Movie · 1996/.test(await text('.lw-opts')) && /Series · 2014/.test(await text('.lw-opts')), `the question reads “${await text('.lw-ask')}”`);
    await shot('2-question');
    await b.click('.lw-opt[data-id="series:203"]');
    await b.waitFor(`LLListUI.state().list.items[1].det`, 4000).catch(() => { throw new Error('a pick by hand did not get its details'); });
    await b.click('[data-lw="add"]');
    await b.waitFor(`document.querySelector('#modal').hidden`, 4000);
    const ids = g.map((t) => t.id);
    g = await films();
    expect(g.map((t) => `${t.kind}:${t.ids.tmdb}/${t.year}`).join() === 'movie:104/2014,series:203/2014,series:202/2016' && g.every((t, i) => t.id === ids[i] && !t.byHand && !t.needsDetails), `looking up plain ones saved ${JSON.stringify(g)}`);
    expect(g[0].length === 120 && g[0].cast[0] === 'Maya Okafor' && g[2].seasons === 3 && /About The Crown/.test(g[2].synopsis), 'the details were not saved');
    expect((await layerOf(g[1].id)) === 'Series', `a dated movie that is a series is on the layer ${await layerOf(g[1].id)}`);

    // 3. A mixed list: the mess people type, one series on several lines, and what is there already.
    await menu();
    await b.click('.lw [data-kind="film"]');
    await type('Matrix, The\nDune\nBreaking Bad S01\nBreaking Bad S02\nIntersteller\nسكر بنات\nHIMYM\nFargo\nQuite Another Thing\nUnknown Show (tv series)');
    await b.waitFor(`document.querySelector('[data-lw="start"]') && !document.querySelector('[data-lw="start"]').disabled`, 4000);
    await shot('3-ready');
    api.state.delay = 200;
    api.state.busy = 8;
    await b.click('[data-lw="start"]');
    await b.waitFor(`/TMDB is busy/.test(document.querySelector('[data-count]').textContent)`, 5000).catch(() => { throw new Error('a busy TMDB was not mentioned'); });
    await shot('4-busy');
    await b.key('Escape');
    expect(/^Looking up movies and series/.test(await text('#listPill')), `the closed window's bar reads “${await text('#listPill')}”`);
    await b.reload();
    await ready();
    await b.waitFor(`!document.querySelector('#listPill').hidden`, 4000);
    api.state.delay = 10;
    await b.click('#listPill');
    await settled();
    const st = await states();
    expect(/^Matrix, The:ok=movie:103\|Dune:ask\|Breaking Bad S0\d:(ok=series:101|same)\|Breaking Bad S0\d:(ok=series:101|same)\|Intersteller:ok=movie:104\|سكر بنات:ok=movie:105\|HIMYM:ask\|Fargo:ask\|Quite Another Thing:none\|Unknown Show \(tv series\):none$/.test(st) && (st.match(/:same/g) || []).length === 1, `the list came out as ${st}`);
    await shot('5-wall');
    expect(/you wrote “سكر بنات”/.test(await b.ev(`document.querySelector('.lw-tile[data-i="5"]').textContent`)), 'a title found under another name does not say what was typed');
    await b.click('[data-lw="choose"]');
    await b.click('.lw-opt[data-id="movie:102"]');
    expect(/Is “HIMYM” this one/.test(await text('.lw-q')), `the second question reads “${await text('.lw-q')}”`);
    await b.key('1');
    await b.click('.lw-opt[data-id="movie:106"]');
    await b.waitFor(`document.querySelector('.lw-wall')`, 3000);
    // One not found: kept as a movie or a series, or searched for in both.
    await b.ev(`document.querySelector('.lw-tile[data-i="8"]').click()`);
    await b.ev(`document.querySelector('[data-q]').value = 'blade runner'`);
    await b.click('.lw-search button');
    await b.waitFor(`document.querySelector('.lw-opt[data-id="movie:111"]')`, 4000);
    await shot('6-search');
    await b.click('[data-lw="keep"][data-as="series"]');
    expect(/Name only, as a series/.test(await b.ev(`document.querySelector('.lw-tile[data-i="8"]').textContent`)), 'a name kept as a series does not say so');
    await shot('7-review');
    const label = await text('[data-lw="add"]');
    expect(label === 'Add 8 to library', `the button reads “${label}”`);
    await b.waitFor(`LLListUI.state().list.items.every((x) => x.st !== 'ok' || x.det)`, 4000);
    await b.click('[data-lw="add"]');
    await b.waitFor(`document.querySelector('#modal').hidden`, 4000);
    g = (await films()).slice(3);
    const names = g.map((t) => `${t.kind}:${t.title}/${t.ids.tmdb || '-'}`).join('|');
    expect(names === 'movie:The Matrix/103|movie:Dune/102|series:Breaking Bad/101|movie:Caramel/105|series:How I Met Your Mother/205|movie:Fargo/106|series:Quite Another Thing/-|series:Unknown Show (tv series)/-', `the list saved as ${names}`);
    expect(g[3].original === 'سكر بنات' && g.filter((t) => t.ids.tmdb).every((t) => !t.needsDetails), 'an original title or the details were lost');
    expect(/1 was there already/.test(await text('#toast')), `the message reads “${await text('#toast')}”`);
    await b.ev('__allmylifeUndo.undo()');
    expect((await films()).length === 3, 'one Undo did not take the whole list back');
    await sleep(1200);
    expect(!fs.existsSync(kept), 'the finished list was kept');

    // 4. From the Series view: series, at once. Details that don't come now are looked up by the app later.
    await b.click('[data-lib-view="series"]');
    await addList(b);
    await b.waitFor(`document.querySelector('.lw [data-kind="series"][aria-pressed="true"]')`, 4000).catch(() => { throw new Error('the Series view did not choose Series'); });
    await type('Silo');
    await b.waitFor(`document.querySelector('[data-lw="start"]') && !document.querySelector('[data-lw="start"]').disabled`, 4000);
    await b.ev(`(() => { window.__fetch = window.fetch; window.fetch = (u, o) => (/titles\\/details/.test(u) ? Promise.reject(new Error('net')) : window.__fetch(u, o)); return 1; })()`);
    await b.click('[data-lw="start"]');
    await settled();
    expect((await states()) === 'Silo:ok=series:206' && /Add 1 to library/.test(await text('[data-lw="add"]')), `a series list came out as ${await states()}`);
    await b.click('[data-lw="add"]');
    await b.waitFor(`document.querySelector('#modal').hidden`, 4000);
    expect((await films())[3].needsDetails === true, 'missing details were not marked for later');
    // 5. Movies answer and series don't: half an answer is not a match. Then a saved list that was changed by hand.
    await b.ev('window.fetch = window.__fetch, 1');
    await b.click('[data-lib-view="all"]');
    await addList(b);
    await b.waitFor(`document.querySelector('.lw [data-text]')`, 4000);
    await b.click('.lw [data-kind="film"]');
    await type('The Matrix');
    await b.waitFor(`document.querySelector('[data-lw="start"]') && !document.querySelector('[data-lw="start"]').disabled`, 4000);
    api.state.noSeries = true;
    await b.click('[data-lw="start"]');
    await b.waitFor('LLListUI.state().list.items[0].st !== "wait"', 60000);
    expect((await b.ev('LLListUI.state().list.items[0].why')) === 'failed', `with no answer about series, The Matrix came out as ${await states()}`);
    api.state.noSeries = false;
    await b.waitFor('!LLListUI.state().run.on', 5000);
    const was = await b.ev('LLListUI.state().list');
    const matrix = { id: 'movie:103', kind: 'movie', title: 'The Matrix', year: '1999', cover: '', added: 5 };
    const clean = await b.ev(`LLListUI.clean(${JSON.stringify({ ...was, items: [{ line: '$', year: '', n: 1, st: 'ok', why: 'chosen', opts: [], pick: [matrix] }, { line: 'Fargo', year: '', n: 1, st: 'ok', why: 'name', opts: [], pick: [{ ...matrix, id: 'series:203' }] }] })})`);
    expect(clean.items[0].pick.length === 1 && !clean.items[1].pick.length, 'a saved pick that says two kinds was kept');
    const bad = b.errors.filter((e) => !/ERR_BLOCKED|Failed to load/.test(e));
    expect(!bad.length, `the page reported ${bad[0]}`);
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

// ── Part 4, from the audit of 19 Dec 2026, in the app ────────────────────
async function auditApp(api, shots) {
  const browser = require('./browser.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-audit-'));
  const demo = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/demo-timeline.json'), 'utf8'));
  demo.settings = { ...demo.settings, tourDone: true, seenVersion: VERSION };
  // A movie by name, with a date and notes of its own; and a match whose details never came.
  const own = { ...demo.events[0], layerId: demo.layers[0].id, end: '', photos: [], cover: null, solo: true, posts: undefined, source: undefined };
  demo.titles = [...(demo.titles || []), { id: 'heat', kind: 'movie', title: 'Heat', year: '', ids: {}, byHand: true }];
  demo.events.push({ ...own, id: 'ev_heat', title: 'Heat', start: '2019-05-04', notes: 'With Sam', titles: ['heat'] });
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify(demo));
  const kept = path.join(dir, 'list-import.json');
  const keys = path.join(dir, 'search-keys.json');
  fs.writeFileSync(keys, JSON.stringify({ tmdb: KEY, rawg: KEY }));
  // A list from a newer version is waiting.
  const newer = JSON.stringify({ id: 'later', rev: 4, by: 'x', list: { version: 2, id: 'later', kind: 'song', items: [{ line: 'Yesterday' }] } });
  fs.writeFileSync(kept, newer);
  const b = await browser.open({ dataDir: dir, width: 1400, height: 900, env: { ALLMYLIFE_TITLES_API: api.url, ALLMYLIFE_KEYS_FILE: keys, ALLMYLIFE_LIST_PER_MINUTE: '60' } });
  try {
    await b.cdp('Network.enable');
    await b.cdp('Network.setBlockedURLs', { urls: ['*rawg.io*', '*tmdb.org*'] });
    const ready = () => b.waitFor('window.__allmylifeUndo && window.LLListUI && document.querySelectorAll("#lanes [data-ev]").length > 5', 10000);
    const text = (sel) => b.ev(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`);
    const settled = () => b.waitFor('LLListUI.state().list && !LLListUI.state().list.items.some((x) => x.st === "wait") && !LLListUI.state().run.on', 15000);
    const shot = (n) => shots && b.shot(path.join(shots, `audit-${n}.png`));
    const open = async (kind, list) => {
      await b.ev(`void LLListUI.open('${kind}')`);
      await b.waitFor(`document.querySelector('.lw [data-text]')`, 6000);
      await b.ev(`(() => { const t = document.querySelector('.lw [data-text]'); t.value = ${JSON.stringify(list)}; t.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
      await b.waitFor(`document.querySelector('[data-lw="start"]') && !document.querySelector('[data-lw="start"]').disabled`, 4000);
    };
    const data = () => b.ev('__allmylifeUndo.data()');
    await ready();

    // A10. A list this version can't open is left alone until you say so.
    await sleep(600);
    expect(fs.existsSync(kept) && fs.readFileSync(kept, 'utf8') === newer, 'a newer version’s list was deleted at the start');
    await b.ev(`void LLListUI.open('movie')`);
    await b.waitFor(`/Throw away the unfinished list/.test(document.querySelector('#modalCard').textContent)`, 4000);
    await shot('1-strange');
    await b.click('[data-no]');
    await sleep(300);
    expect(fs.existsSync(kept) && !(await b.ev(`!!document.querySelector('.lw')`)), 'Cancel removed a newer version’s list, or opened a new one over it');
    await b.ev(`void LLListUI.open('movie')`);
    await b.waitFor(`document.querySelector('[data-yes]')`, 4000);
    await b.click('[data-yes]');
    await b.waitFor(`document.querySelector('.lw [data-text]')`, 6000).catch(() => { throw new Error('after throwing the old list away, no new one could be added'); });
    expect(!fs.existsSync(kept), 'the old list stayed');
    await b.key('Escape');
    await sleep(200);

    // A damaged file isn't written over either, and its list can only be thrown away by you.
    await b.stopServer();
    fs.writeFileSync(kept, '{"id":"half","rev":2,"list":{"version":1,"items":[{"li'); // cut off
    await b.startServer();
    const putNew = () => b.ev(`fetch('/api/list-import?id=new1&rev=0&by=x&start=1', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then((r) => r.status)`);
    expect((await putNew()) === 409, 'a new list went over one that was cut off');
    await b.stopServer();
    fs.writeFileSync(kept, JSON.stringify({ rev: 2, list: { version: 1, id: 'half', kind: 'movie', items: [{ line: 'Heat' }] } })); // whose list it is, is gone
    await b.startServer();
    expect((await putNew()) === 409, 'a new list went over a damaged one');
    await b.reload();
    await ready();
    await sleep(600);
    await b.ev(`void LLListUI.open('movie')`);
    await b.waitFor(`document.querySelector('[data-yes]')`, 4000).catch(() => { throw new Error('a damaged list was not mentioned'); });
    await b.click('[data-yes]');
    await b.waitFor(`document.querySelector('.lw [data-text]')`, 6000);
    await b.key('Escape');
    await sleep(200);
    // No list of other names is no answer, not "no other names".
    api.state.noNames = true;
    expect((await b.ev(`fetch('/api/titles/names?kind=movie&id=120').then((r) => r.status)`)) === 502, 'an answer without its names counted as one');
    api.state.noNames = false;

    // A1. Another movie picked for "Heat" is a new one; the memory of Heat stays as it was.
    await open('movie', 'Heat');
    await b.click('[data-lw="start"]');
    await settled();
    await b.click('[data-lw="choose"]');
    await b.click('.lw-opt[data-id="movie:120"]');
    expect((await text('[data-lw="add"]')) === 'Add 1 to library', `the button reads “${await text('[data-lw="add"]')}”`);
    await b.click('[data-lw="add"]');
    await b.waitFor(`document.querySelector('#modal').hidden`, 4000);
    let d = await data();
    const heat = d.events.find((e) => e.id === 'ev_heat');
    expect(heat.title === 'Heat' && heat.notes === 'With Sam' && d.titles.find((t) => t.id === 'heat').byHand && d.titles.some((t) => t.title === 'Heat: Part Two'), `picking another movie changed a memory: ${JSON.stringify(heat.title)}`);
    await sleep(800);

    // A4. A "Series" heading on a list of movies: it says so, finds series by hand too, and an answer outlives a restart.
    await open('movie', 'Movies\nInterstellar\nSeries\nFargo\nQuite Another Thing');
    expect(/some are series/.test(await text('[data-side]')), 'a heading for the other kind is not mentioned');
    expect(/^Look them up$/.test(await text('[data-lw="start"]')), `the button reads “${await text('[data-lw="start"]')}”`);
    await shot('2-heading');
    await b.click('[data-lw="start"]');
    await settled();
    await b.ev(`document.querySelector('.lw-tile[data-i="2"]').click()`);
    await b.ev(`document.querySelector('[data-q]').value = 'silo'`);
    await b.click('.lw-search button');
    await b.waitFor(`document.querySelector('.lw-opt[data-id="series:206"]')`, 4000).catch(() => { throw new Error('under a Series heading, a search by hand finds no series'); });
    await b.click('.lw-opt[data-id="series:206"]');
    await b.waitFor(`!LLListUI.unsaved()`, 4000);
    await b.reload();
    await ready();
    await settled();
    const st = await b.ev(`LLListUI.state().list.items.map((x) => x.st + ':' + x.why + ':' + (x.pick[0] || {}).id).join('|')`);
    expect(/^ok:name:movie:104\|ok:name:series:203\|ok:searched:series:206$/.test(st), `after a restart the list came back as ${st}`);
    await b.click('#listPill');
    await shot('3-review');
    expect(/Series · 2023/.test(await b.ev(`document.querySelector('.lw-tile[data-i="2"]').textContent`)), 'a series on a list of movies does not say it is one');

    // A9. Details that don't come while matching are asked for right after adding, not at the next start.
    await b.waitFor('performance.now() > 6500', 8000); // the app's own look at its start (after 5 s) is over
    await b.ev(`(() => { const l = LLListUI.state().list; l.items.forEach((x) => { delete x.det; }); return 1; })()`);
    await b.click('[data-lw="add"]');
    await b.waitFor(`document.querySelector('#modal').hidden`, 4000);
    await b.waitFor(`!__allmylifeUndo.data().titles.some((t) => t.needsDetails)`, 6000).catch(() => { throw new Error('missing details were not looked up after adding'); });
    d = await data();
    expect(d.titles.find((t) => t.title === 'Silo').seasons === 3, 'the details that came later were not saved');
    expect((await b.ev('__allmylifeUndo.labels()')).slice(-1)[0] === 'Add a list of 3 titles', 'the later details became an Undo step of their own');
    await b.ev('__allmylifeUndo.undo()');
    expect(!(await data()).titles.some((t) => t.title === 'Silo'), 'Undo after the details came did not take the list back');
    await sleep(800);

    // A12. A list added from the Music view isn't taken for a list of songs: it asks what it holds.
    await b.ev(`document.querySelector('[data-lib-view="music"]').click()`);
    await addList(b);
    await b.waitFor(`document.querySelector('.lw [data-kind]')`, 4000);
    expect(!(await b.ev(`!!document.querySelector('.lw [data-kind][aria-pressed="true"]')`)), 'a list added from the Music view has a kind already');
    await b.key('Escape');

    // A list finished or thrown away elsewhere is not added here as well.
    await open('game', 'Celeste');
    await b.click('[data-lw="start"]');
    await settled();
    await b.waitFor(`!LLListUI.state().run.unsaved`, 3000);
    await sleep(400);
    const steps = (await b.ev('__allmylifeUndo.labels()')).length;
    await b.ev(`fetch('/api/list-import', { method: 'DELETE' }).then((r) => r.status)`);
    await b.click('[data-lw="add"]');
    await b.waitFor(`LLListUI.state().list === null`, 4000);
    expect((await b.ev('__allmylifeUndo.labels()')).length === steps, 'a list thrown away in another window was still added');

    // Add without an answer from the list's file: nothing is added until it is saved. Then closing at once waits for it.
    await open('game', 'Celeste');
    await b.click('[data-lw="start"]');
    await settled();
    await sleep(400);
    await b.ev(`(() => { window.__fetch = window.fetch; window.fetch = (u, o) => (/list-import/.test(u) ? Promise.reject(new Error('net')) : window.__fetch(u, o)); return 1; })()`);
    await b.click('[data-lw="add"]');
    await b.waitFor(`/nothing was added yet/.test(document.querySelector('#toast').textContent)`, 4000).catch(() => { throw new Error('a list was added without knowing it was still this window’s'); });
    expect((await b.ev('__allmylifeUndo.labels()')).length === steps, 'a list that couldn’t be saved was added');
    await b.ev(`(() => { window.fetch = async (u, o) => { if (/list-import/.test(u) && o && o.method === 'PUT') await new Promise((r) => setTimeout(r, 900)); return window.__fetch(u, o); }; return 1; })()`);
    await b.click('[data-lw="add"]');
    expect((await b.ev('__allmylifePrepareToClose()')) === true, 'closing right after Add was refused');
    expect(/"Celeste"/.test(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8')) && !fs.existsSync(kept), 'closing right after Add lost the list');
    await b.ev('(() => { window.fetch = window.__fetch; return 1; })()');
    await b.ev('__allmylifeUndo.undo()');

    // A8 and A15. A search by hand has its own turn while a long list is looked up; an answer not saved yet is known.
    await open('game', Array.from({ length: 60 }, (_, i) => `Qwerty ${String.fromCharCode(97 + (i % 26))}${i}`).join('\n'));
    await b.click('[data-lw="start"]');
    await b.waitFor(`LLListUI.state().list.items.some((x) => x.st === 'none')`, 9000);
    await sleep(1500);
    await b.ev(`document.querySelector('.lw-tile.none').click()`);
    await b.ev(`document.querySelector('[data-q]').value = 'celeste'`);
    await b.click('.lw-search button');
    await b.waitFor(`document.querySelector('.lw-opt[data-id="1"]')`, 4000).catch(async () => { throw new Error(`a search by hand during a lookup says “${await text('.lw-empty')}”`); });
    await b.ev(`(() => { window.__fetch = window.fetch; window.fetch = (u, o) => (/list-import/.test(u) ? Promise.reject(new Error('disk')) : window.__fetch(u, o)); return 1; })()`);
    await b.click('.lw-opt[data-id="1"]');
    await sleep(300);
    expect(await b.ev('LLListUI.unsaved()'), 'an answer that isn’t saved goes unnoticed when the tab is closed');
    await b.ev('(() => { window.fetch = window.__fetch; return 1; })()');
    await b.waitFor('!LLListUI.unsaved()', 8000);
    await b.ev('LLListUI.forget()');
    await sleep(500);
    const bad = b.errors.filter((e) => !/ERR_BLOCKED|Failed to load/.test(e));
    expect(!bad.length, `the page reported ${bad[0]}`);
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

async function check({ shots, only } = {}) {
  logic();
  tried.length = 0;
  auditRules();
  plans();
  await filmRules();
  await auditFilms();
  expect(!tried.length, `${tried.length} wrong: ${tried.join(' · ')}`);
  // Three windows side by side, each with a stand-in of its own.
  const apis = [await stub(), await stub(), await stub()];
  try {
    const done = await Promise.allSettled([app, filmsApp, auditApp].map((part, i) => (only && part.name !== only ? null : part(apis[i], shots))));
    const failed = done.filter((d) => d.status === 'rejected').map((d) => d.reason.message);
    expect(!failed.length, failed.join(' / '));
  } finally {
    apis.forEach((a) => a.close());
  }
}

module.exports = { check };
if (require.main === module) {
  const i = process.argv.indexOf('--shots');
  const part = process.argv.indexOf('--part'); // app, filmsApp or auditApp alone
  check({ shots: i > 0 ? process.argv[i + 1] : null, only: part > 0 ? process.argv[part + 1] : '' }).then(() => console.log('list: ok'), (e) => {
    console.error(`list: FAILED: ${e.message}`);
    process.exit(1);
  });
}
