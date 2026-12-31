#!/usr/bin/env node
/*
 * The statuses of games and series (Playing, Completed, 100%… / Watching, Completed…): adding them in the short
 * form, each with a date or without, a dated one as its own mark on the kind's layer, one Undo step, the card, the
 * same stars at every status, the library's row and open row, taking one away (nothing with notes goes unsaid),
 * adding a game that has a status already, Delete, and what a damaged file keeps. Never goes online.
 *
 *   node tests/progress.cjs                 or   npm test -- --only progress
 *   node tests/progress.cjs --shots <dir>   also save pictures
 *
 * Exports check({ shots }), which resolves, or throws an Error with a plain-English message.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { stub, TMDB_KEY, RAWG_KEY } = require('./titles.cjs');

const ROOT = path.join(__dirname, '..');
const VERSION = require('../package.json').version;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function app(api, shots) {
  const browser = require('./browser.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-progress-'));
  const demo = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/demo-timeline.json'), 'utf8'));
  demo.settings = { ...demo.settings, tourDone: true, seenVersion: VERSION };
  const lay = demo.layers[0].id;
  const t = (id, kind, title) => ({ id, kind, title, year: '2015', ids: {}, byHand: true });
  const solo = (id, title, start, more) => ({ id, title, start, layerId: lay, solo: true, titles: [title], ...more });
  // Damaged statuses: on a movie, one a series can't have, one that doesn't exist, on an ordinary memory.
  demo.titles = [t('mv', 'movie', 'mv'), t('sr', 'series', 'sr'), t('gm', 'game', 'gm'), t('old', 'game', 'Deep Signal'), t('list', 'game', 'Moss & Iron')];
  demo.events.push(solo('x1', 'mv', '2016', { status: 'completed' }), solo('x2', 'sr', '2016', { status: 'shelved' }), solo('x3', 'gm', '2016', { status: 'constructor' }), solo('x4', 'gm', '2017', { status: 'full' }), solo('x5', 'gm', '2018', { status: { toString: null } }));
  demo.events.push({ ...solo('o1', 'Deep Signal', '2017-05', { end: '2017-08', notes: 'On the train.' }), titles: ['old'] }, { ...solo('l1', 'Moss & Iron', '', { status: 'completed' }), titles: ['list'] });
  const plain = demo.events.find((e) => e.start && !e.solo);
  plain.status = 'playing';
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify(demo));
  fs.mkdirSync(path.join(dir, 'keys'));
  fs.writeFileSync(path.join(dir, 'keys', 'search-keys.json'), JSON.stringify({ tmdb: TMDB_KEY, rawg: RAWG_KEY }));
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
  const shot = async (name) => { if (shots) { await sleep(250); await b.shot(path.join(shots, `progress-${name}.png`)); } };
  try {
    await b.cdp('Network.enable');
    await b.cdp('Network.setBlockedURLs', { urls: ['*tmdb.org*', '*themoviedb.org*', '*rawg.io*', '*mzstatic.com*', '*apple.com*', '*musicbrainz.org*'] });
    await b.waitFor(`window.__allmylifeUndo && window.LLTitles && document.querySelectorAll('#lanes [data-ev]').length > 5`, 10000);
    await sleep(300);
    const D = () => b.ev('__allmylifeUndo.data()');
    const labels = () => b.ev('__allmylifeUndo.labels()');
    const NAME = 'Paddington: Adventures in London';
    // The game's memories in the order of their dates: "playing 2020-03-01".
    const of = (d, title = NAME) => d.events.filter((e) => e.solo && e.title === title).map((e) => `${e.status || '-'} ${e.start || '-'}`).sort().join(' | ');
    const one = (d, status, title = NAME) => d.events.find((e) => e.solo && e.title === title && e.status === status) || {};
    const rows = () => b.ev(`[...document.querySelectorAll('.item-form .st-row')].map((x) => x.querySelector('b').textContent + (x.querySelector('.date-row').hidden ? '' : ' ' + [...x.querySelectorAll('input,select')].map((i) => i.value).join('-'))).join(' | ')`);
    const add = (status) => b.click(`.item-form [data-st-add="${status}"]`);
    const line = (name) => `[...document.querySelectorAll('.item-form .st-row')].find((x) => x.querySelector('b').textContent === '${name}')`;
    const press = (name, sel) => b.ev(`(${line(name)}.querySelector('${sel}').click(), 1)`);
    const setDate = (name, y, m, day) => b.ev(`(() => { const r = ${line(name)}; const set = (n, v) => { const el = r.querySelector(n); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }; set('input', '${y}'); set('select[name$=m]', '${m}'); set('select[name$=d]', '${day}'); return 1; })()`);
    const newForm = async (ci) => {
      await b.click('#addMore');
      await b.waitFor(`!document.querySelector('#ctxMenu').hidden`, 3000);
      await b.click(`#ctxMenu [data-ci="${ci - 1}"]`);
      await b.waitFor(`document.querySelector('.item-form [data-media-q]')`, 4000);
    };
    const find = async () => {
      await b.type('padd');
      await b.waitFor(`document.querySelectorAll('[data-media-results] .song-row').length === 1`, 5000);
      await b.key('Enter');
    };
    const picked = () => b.waitFor(`document.querySelector('.item-form').classList.contains('has-pick')`, 4000);
    const closeForm = async () => {
      await b.click('.item-form button[type="submit"]');
      await b.waitFor(`document.querySelector('#popover').hidden`, 3000);
    };

    // 1. What a damaged file keeps: only a status the kind of title can have.
    let d = await D();
    const st = (id) => d.events.find((e) => e.id === id).status;
    expect(!st('x1') && !st('x2') && !st('x3') && st('x4') === 'full' && !st('x5') && !st(plain.id), `a damaged file kept the statuses ${JSON.stringify(['x1', 'x2', 'x3', 'x4', plain.id].map(st))}`);

    // 2. A new game: its six statuses, in Ali's order; the first goes on the memory itself, the next ones beside it.
    const before = (await labels()).length;
    await newForm(4);
    expect(await b.ev(`!document.querySelector('.st-field').offsetParent`), 'the statuses show before a game is picked');
    await find();
    await picked();
    expect((await b.ev(`[...document.querySelectorAll('.item-form [data-st-add]')].map((x) => x.textContent).join()`)) === 'Playing,Completed,100%,Abandoned,Shelved,Unplayed', 'a game offers the wrong statuses');
    await shot('1-new');
    await add('playing');
    d = await waitSaved((x) => of(x) === 'playing -', 'Playing, with no date');
    expect(await b.ev(`document.querySelector('.item-form [data-add-date-row]').hidden && document.querySelector('.item-form [data-dated]').hidden`), 'a game with a status still offers a date without one');
    await add('playing');
    expect((await rows()) === 'Playing', 'a second click on a status that waits for its date added it twice');
    await press('Playing', '[data-st-date]');
    await setDate('Playing', 2020, 3, 1);
    await add('completed');
    await press('Completed', '[data-st-date]');
    await setDate('Completed', 2020, 6, 10);
    await add('full');
    d = await waitSaved((x) => of(x) === 'completed 2020-06-10 | full - | playing 2020-03-01', 'three statuses, two with dates');
    const gameLayer = d.layers.find((l) => l.holds === 'game');
    expect(gameLayer && ['playing', 'completed'].every((k) => one(d, k).layerId === gameLayer.id), 'a status with a date is not on the Games layer');
    expect(d.titles.filter((x) => x.title === NAME).length === 1, 'the game was saved more than once');
    await shot('2-three');
    const fit = await b.ev(`(() => { const p = document.querySelector('.item-form').getBoundingClientRect(); return [...document.querySelectorAll('.st-row, .st-row *')].filter((x) => x.offsetParent && x.getBoundingClientRect().right > p.right + 0.5).length + [...document.querySelectorAll('.st-row b')].filter((x) => x.scrollWidth > x.clientWidth).length; })()`);
    expect(fit === 0, 'the lines of statuses run out of the form');
    await closeForm();
    expect((await labels()).length === before + 1, `one form made the steps ${JSON.stringify((await labels()).slice(before))}`);

    // 3. On the timeline: a mark for each date, none for the one without, with its status in words.
    const ids = { playing: one(d, 'playing').id, completed: one(d, 'completed').id, full: one(d, 'full').id };
    const mark = (id) => b.ev(`(document.querySelector('#lanes [data-ev="${id}"]') || { getAttribute: () => '' }).getAttribute('aria-label')`);
    await b.ev(`(document.querySelector('#lanes [data-lane="${gameLayer.id}"]').scrollIntoView({ block: 'center' }), 1)`);
    await sleep(250);
    expect(/, Completed, 10 Jun 2020, Games layer$/.test(await mark(ids.completed)) && /, Playing, 1 Mar 2020, /.test(await mark(ids.playing)) && !(await mark(ids.full)), `the marks read ${JSON.stringify([await mark(ids.playing), await mark(ids.completed), await mark(ids.full)])}`);
    await shot('3-timeline');

    // 4. The card, and stars that are the game's own: whatever the status they were given at (one Undo step).
    const openCard = async (id) => {
      await b.ev(`(document.querySelector('#lanes [data-ev="${id}"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })), 1)`);
      await b.waitFor(`document.querySelector('#popover .item-card')`, 3000);
    };
    await openCard(ids.completed);
    const when = await b.ev(`document.querySelector('#popover .card-when').textContent.trim()`);
    expect(/^Completed · 10 Jun 2020( · Age \d+)?$/.test(when), `the card reads "${when}"`);
    await b.ev(`(document.querySelector('#popover [data-stars]').dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })), 1)`);
    const stars = (x, name = NAME) => (x.titles.find((t) => t.title === name) || {}).rating;
    await waitSaved((x) => stars(x) === 5 && ['playing', 'completed', 'full'].every((k) => !('rating' in one(x, k))), 'five stars, the game’s own');
    await shot('4-card');
    await b.click('#popover [data-edit]');
    await b.waitFor(`document.querySelector('.item-form .st-row')`, 3000);
    expect((await rows()) === 'Playing 2020-3-1 | Completed 2020-6-10 | 100%', `Edit shows the statuses ${await rows()}`);
    expect((await b.ev(`document.querySelector('.item-form [data-own-name]').textContent`)) === ' · Completed, 10 Jun 2020', 'the form does not say whose notes these are');

    // 5. Notes on Completed; from Playing's own form, taking Completed away says so and can be undone at once.
    await b.ev(`(() => { const n = document.querySelector('.item-form [name="notes"]'); n.value = 'What an ending.'; n.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await waitSaved((x) => one(x, 'completed').notes === 'What an ending.' && !one(x, 'playing').notes, 'notes on Completed only');
    await closeForm();
    await openCard(ids.playing);
    await b.click('#popover [data-edit]');
    await b.waitFor(`document.querySelector('.item-form .st-row')`, 3000);
    await press('Completed', '[data-st-del]');
    await waitSaved((x) => of(x) === 'full - | playing 2020-03-01', 'Completed taken away');
    expect(/Removed Completed .*notes/.test(await b.ev(`document.querySelector('.toast, #toast, .toasts').textContent`)), 'taking away a status with notes says nothing');
    // The form's own status goes while another has nothing of its own: that one stays, nothing is left over.
    await press('Playing', '[data-st-del]');
    await waitSaved((x) => of(x) === 'full -', 'only 100% left');
    // The last one goes: the game stays in the library, with no status and no date.
    await press('100%', '[data-st-del]');
    d = await waitSaved((x) => of(x) === '- -', 'the game with no status');
    expect(await b.ev(`!document.querySelector('.item-form [data-add-date-row]').hidden`), 'with no status left the form offers no date');
    await b.key('Escape');
    await b.key('z', { ctrl: true });
    await b.key('z', { ctrl: true });
    d = await D();
    expect(of(d) === 'completed 2020-06-10 | full - | playing 2020-03-01' && one(d, 'completed').notes === 'What an ending.' && stars(d) === 5, `Undo brought back ${of(d)}`);

    // 6. The form's own status goes while the others have notes: they keep them, and none is left without a status.
    // They also keep their own layer.
    const other = d.layers.find((l) => l.id !== gameLayer.id && !l.places && !l.country && l.name === 'Hobbies').id;
    await b.ev(`(() => { const x = __allmylifeUndo.data().events.find((e) => e.id === '${ids.full}'); x.notes = 'Every bear found.'; __allmylifeUndo.data().events.find((e) => e.id === '${ids.playing}').layerId = '${other}'; return 1; })()`);
    await openCard(ids.playing);
    await b.click('#popover [data-edit]');
    await b.waitFor(`document.querySelector('.item-form .st-row')`, 3000);
    await press('Playing', '[data-st-del]');
    d = await waitSaved((x) => of(x) === 'completed 2020-06-10 | full -', 'Playing taken away');
    expect(one(d, 'completed').notes === 'What an ending.' && one(d, 'full').notes === 'Every bear found.' && one(d, 'completed').layerId === gameLayer.id && (await b.ev(`document.querySelector('.item-form [name="notes"]').value`)) === 'Every bear found.', 'the notes of the other statuses changed, or the form shows the wrong ones');
    await b.key('Escape');
    await b.key('z', { ctrl: true });

    // 7. The library: the status it has now under its cover, every one in its details, in order.
    await b.click('#libraryBtn');
    await b.waitFor(`document.querySelector('#libPanel .lib-item')`, 3000);
    const key = `t:${one(await D(), 'full').titles[0]}`;
    const row = await b.ev(`(() => { const r = document.querySelector('[data-lib-item="${key}"]'); return { when: (r.querySelector('.lib-sub') || {}).textContent, stars: !!r.querySelector('.lib-stars') }; })()`);
    expect(row.when === '100%' && row.stars, `the library's title reads ${JSON.stringify(row)}`);
    await b.click(`[data-lib-item="${key}"]`);
    await b.waitFor(`document.querySelector('.lib-side .lib-own')`, 3000);
    const open = await b.ev(`[...document.querySelectorAll('.lib-side .lib-body .lib-own')].map((x) => x.querySelector('.lib-date > span').textContent.replace(/ · Age \\d+/, '')).join(' | ')`);
    expect(open === 'Playing · 1 Mar 2020 | Completed · 10 Jun 2020 | 100%', `the details read ${open}`);
    expect((await b.ev(`document.querySelectorAll('.lib-side [data-stars]').length`)) === 1, 'the details have stars for each status');
    await shot('5-library');
    // A date for the one without: never the day the game came out.
    await b.click('.lib-side [data-lib-do="when"]');
    expect((await b.ev(`[...document.querySelectorAll('#ctxMenu [data-ci]')].map((x) => x.textContent.trim()).join()`)) === 'Today,Another date…', 'a status offers the release date');
    await b.click('#ctxMenu [data-ci="1"]');
    await b.waitFor(`document.querySelector('.item-form .st-row')`, 3000);
    await sleep(50);
    expect(await b.ev(`${line('100%')}.querySelector('input') === document.activeElement`), 'Another date… does not go to that status’s date');
    await setDate('100%', 2021, 1, 5);
    await waitSaved((x) => one(x, 'full').start === '2021-01-05', '100% with a date');
    await closeForm();

    // 8. Adding the same game again: its next status goes with the others.
    await newForm(4);
    await find();
    await b.waitFor(`document.querySelectorAll('.item-form .st-row').length === 3`, 4000).catch(() => { throw new Error('a game that has statuses was added a second time'); });
    await add('playing');
    await waitSaved((x) => of(x) === 'completed 2020-06-10 | full 2021-01-05 | playing - | playing 2020-03-01', 'playing it again');
    expect(stars(await D()) === 5, 'a new status changed the game’s stars');

    // 9. Delete in the form: every status, after a question; one Undo.
    await b.click('.item-form [data-del]');
    await b.waitFor(`!document.querySelector('#modal').hidden`, 3000).catch(() => { throw new Error('deleting a game with four statuses asks nothing'); });
    await shot('6-delete');
    const ask = await b.ev(`document.querySelector('#modal [data-stay]').textContent`);
    expect(/^Playing \(1 Mar 2020\), Completed \(10 Jun 2020\), 100% \(5 Jan 2021\) and Playing are deleted/.test(ask) || /Playing/.test(ask) && /100% \(5 Jan 2021\)/.test(ask), `the question reads "${ask}"`);
    await b.ev(`(document.querySelector('#modal [data-yes]').click(), 1)`);
    await waitSaved((x) => of(x) === '', 'the game deleted');
    await b.key('z', { ctrl: true });
    expect((await D()).events.filter((e) => e.solo && e.title === NAME).length === 4, 'one Undo did not bring the game back');

    // 10. "Played May to Aug 2017" from before stays what it was; its next status goes beside it.
    await b.ev(`(document.querySelector('[data-lib-item="t:old"]').click(), 1)`);
    await b.waitFor(`document.querySelector('.lib-item.open [data-lib-item="t:old"]')`, 3000);
    await b.click('.lib-side [data-lib-do="edit"]');
    await b.waitFor(`document.querySelector('.item-form [data-st-add]')`, 3000);
    await add('completed');
    await waitSaved((x) => of(x, 'Deep Signal') === '- 2017-05 | completed -', 'Completed beside the dates it was played');
    expect(await b.ev(`!document.querySelector('.item-form [data-dated]').hidden`), 'its old dates are gone from the form');
    await shot('7-played-before');
    // Delete names the old dates too, and No keeps everything.
    await b.click('.item-form [data-del]');
    await b.waitFor(`!document.querySelector('#modal').hidden`, 3000);
    expect((await b.ev(`document.querySelector('#modal [data-stay]').textContent`)) === 'Played May 2017 – Aug 2017 and Completed are deleted, with their stars and notes.', `the question about a game played before reads "${await b.ev(`document.querySelector('#modal [data-stay]').textContent`)}"`);
    await b.click('#modal [data-close]');
    expect(of(await D(), 'Deep Signal') === '- 2017-05 | completed -', 'No deleted something');
    const again = async () => {
      await b.click('.lib-side [data-lib-do="edit"]');
      await b.waitFor(`document.querySelector('.item-form [data-st-add]')`, 3000);
    };
    await again();
    await add('full');
    await waitSaved((x) => one(x, 'full', 'Deep Signal').id, '100% beside Completed');
    await press('100%', '[data-st-del]');
    await waitSaved((x) => of(x, 'Deep Signal') === '- 2017-05 | completed -', '100% taken away again');
    // Its dates go: the status takes its place, with its notes.
    await b.click('.item-form [data-clear-date]');
    d = await waitSaved((x) => of(x, 'Deep Signal') === 'completed -', 'only Completed');
    expect(one(d, 'completed', 'Deep Signal').notes === 'On the train.', 'the notes went with the old dates');
    await b.key('Escape');

    await b.click('#libPanel [data-lib-close]');

    // 11. A click on the Games layer: its date goes to the status.
    await b.ev(`(document.querySelector('#lanes [data-lane="${gameLayer.id}"]').scrollIntoView({ block: 'center' }), 1)`);
    await sleep(250);
    const pt = await b.ev(`(() => { const r = document.querySelector('#lanes [data-lane="${gameLayer.id}"]').getBoundingClientRect(); return { x: r.left + r.width * 0.4, y: r.top + r.height / 2 }; })()`);
    await b.click(pt);
    await b.waitFor(`document.querySelector('#popover form.item-form[data-item-kind="game"]')`, 3000);
    const at = await b.ev(`document.querySelector('.item-form [name="sy"]').value`);
    await find();
    await b.waitFor(`document.querySelectorAll('.item-form .st-row').length === 4`, 4000);
    // The day clicked goes to the status that was waiting for its date.
    await add('playing');
    d = await waitSaved((x) => x.events.filter((e) => e.title === NAME && e.status === 'playing' && e.start).length === 2, 'the waiting Playing on the day clicked');
    expect(d.events.some((e) => e.title === NAME && e.status === 'playing' && e.start.startsWith(at)), 'the waiting status got another day');
    await b.key('Escape');
    await b.key('z', { ctrl: true });
    await b.click(pt);
    await b.waitFor(`document.querySelector('#popover form.item-form[data-item-kind="game"]')`, 3000);
    await find();
    await b.waitFor(`document.querySelectorAll('.item-form .st-row').length === 4`, 4000);
    await add('shelved');
    d = await waitSaved((x) => one(x, 'shelved').start, 'Shelved on the day clicked');
    expect(one(d, 'shelved').start.startsWith(at), `a click in ${at} put Shelved in ${one(d, 'shelved').start}`);
    await b.key('Escape');

    // 12. A series has its own four; Discard leaves nothing behind.
    await newForm(2);
    await find();
    await picked();
    expect((await b.ev(`[...document.querySelectorAll('.item-form [data-st-add]')].map((x) => x.textContent).join()`)) === 'Watching,Completed,Abandoned,Unwatched', 'a series offers the wrong statuses');
    const n = (await D()).events.length;
    await add('watching');
    await add('completed');
    await waitSaved((x) => x.events.length === n + 1, 'two statuses of a series');
    await shot('8-series');
    await b.click('.item-form [data-del]');
    await waitSaved((x) => x.events.length === n - 1, 'the series discarded');

    // 12b. A release date that comes late never dates a status given meanwhile.
    await b.ev(`(() => { const d = __allmylifeUndo.data(); d.titles.push({ id: 'late', kind: 'game', title: 'Late Game', year: '2023', ids: { rawg: '58175' } }); d.events.push({ ...d.events.find((e) => e.id === 'l1'), id: 'late1', title: 'Late Game', titles: ['late'], status: undefined }); return 1; })()`);
    api.state.dayWait = 1200;
    await b.click('#libraryBtn');
    await b.ev(`(document.querySelector('[data-lib-item="t:late"]').click(), 1)`);
    await b.click('.lib-side [data-lib-do="when"]');
    await b.click('#ctxMenu [data-ci="1"]');
    await b.click('.lib-side [data-lib-do="edit"]');
    await b.waitFor(`document.querySelector('.item-form [data-st-add]')`, 3000);
    await add('completed');
    await b.key('Escape');
    await sleep(1800);
    expect(of(await D(), 'Late Game') === 'completed -', `a late release date left ${of(await D(), 'Late Game')}`);
    api.state.dayWait = 0;

    // The games of 12d, put in here: once there are pictures, the test's view of the memories is a copy.
    const hobby = other;
    await b.ev(`(() => {
      const d = __allmylifeUndo.data();
      const g = (id, title, evs) => { d.titles.push({ id, kind: 'game', title, year: '2015', ids: {}, byHand: true }); evs.forEach((e, i) => d.events.push({ ...d.events.find((x) => x.id === 'l1'), id: id + i, title, titles: [id], status: undefined, layerId: '${gameLayer.id}', notes: '', ...e })); };
      g('ga', 'Glass Harbor', [{ start: '2017', notes: 'Long ago.' }, { status: 'completed' }, { status: 'full' }]);
      d.titles.find((t) => t.id === 'ga').rating = 5;
      g('gb', 'Tin Orchard', [{ status: 'playing', notes: 'Mine.' }, { status: 'completed', start: '2021-02-03', layerId: '${hobby}' }]);
      g('gc', 'Paper Comet', [{ status: 'playing', notes: 'Mine.', layerId: '${hobby}' }, { status: 'completed', start: '2020', notes: 'Kept.' }, { status: 'full' }]);
      g('gd', 'Salt Engine', [{ status: 'playing' }, { status: 'completed', notes: 'Goes.' }]);
      g('ge', 'Quiet Kiln', [{ status: 'playing' }, { status: 'completed' }]);
      g('gf', 'Amber Well', [{ status: 'playing' }, { status: 'completed' }]);
      return 1; })()`);

    // 12c. A photo still on its way when its status is taken away never lands on another status's pictures.
    await b.click('.lib-side [data-lib-do="edit"]');
    await b.waitFor(`document.querySelector('.item-form .st-row')`, 3000);
    await add('playing');
    await b.ev(`(() => { const n = __allmylifeUndo.data().events.find((e) => e.title === 'Late Game' && e.status === 'playing'); n.notes = 'Mine.'; const f = window.fetch; window.fetch = (u, o) => (o && o.method === 'PUT' && /photos/.test(String(u)) ? new Promise((r) => setTimeout(r, 900)).then(() => f(u, o)) : f(u, o)); return 1; })()`);
    await b.ev(`(async () => { const c = document.createElement('canvas'); c.width = 300; c.height = 200; c.getContext('2d').fillRect(0, 0, 90, 90); const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg')); const t = new DataTransfer(); t.items.add(new File([blob], 'x.jpg', { type: 'image/jpeg' })); const i = document.querySelector('#popover [data-file]'); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await sleep(100);
    await press('Completed', '[data-st-del]');
    await sleep(2500);
    d = require('./pics-view.cjs').oldShape(saved(), dir);
    const mine = d.events.find((e) => e.title === 'Late Game' && e.status === 'playing') || {};
    const kept = d.events.find((e) => e.id === 'late1') || {};
    expect(mine.notes === 'Mine.' && !(mine.photos || []).length && (kept.photos || []).length === 1, `the late photo went to ${JSON.stringify([mine, kept].map((e) => [e.id, e.status, (e.photos || []).length]))}`);
    await b.key('Escape');

    // 12d. What the second review found. Each on a game of its own, opened from the library.
    const libGame = async (id) => {
      await b.click('#libPanel [data-lib-close]');
      await b.click('#libraryBtn');
      await b.waitFor(`document.querySelector('#libPanel [data-lib-item="t:${id}"]')`, 3000);
      await b.ev(`(document.querySelector('[data-lib-item="t:${id}"]').click(), 1)`);
      await b.waitFor(`document.querySelector('.lib-item.open [data-lib-item="t:${id}"]')`, 3000);
    };
    const editOne = async (id) => {
      await b.ev(`(document.querySelector('.lib-side [data-lib-do="edit"][data-lib-edit="${id}"]').click(), 1)`);
      await b.waitFor(`document.querySelector('.item-form .st-row')`, 3000);
    };
    const byId = (x, id) => x.events.find((e) => e.id === id);
    const photo = () => b.ev(`(async () => { const c = document.createElement('canvas'); c.width = 300; c.height = 200; const x = c.getContext('2d'); x.fillStyle = '#' + Math.floor(Math.random() * 1e6 + 1e5); x.fillRect(0, 0, 290, 190); const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg')); const t = new DataTransfer(); t.items.add(new File([blob], 'x.jpg', { type: 'image/jpeg' })); const i = document.querySelector('#popover [data-file]'); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    const pics = (x, id) => ((byId(require('./pics-view.cjs').oldShape(x, dir), id) || {}).photos || []).length;
    // Its stars are the game's own.
    await libGame('ga');
    await b.ev(`(document.querySelector('.lib-side .lib-hero [data-stars]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })), 1)`);
    d = await waitSaved((x) => stars(x, 'Glass Harbor') === 4.5, 'the library’s stars');
    // Those dates cleared: the memory takes a status's place, and the stars stay.
    await editOne('ga0');
    await b.click('.item-form [data-clear-date]');
    d = await waitSaved((x) => x.events.filter((e) => e.title === 'Glass Harbor').length === 2, 'the old dates cleared');
    expect(d.events.filter((e) => e.title === 'Glass Harbor').every((e) => e.status) && stars(d, 'Glass Harbor') === 4.5, 'the stars changed with the dates');
    await b.key('Escape');
    // Notes that move to a status with a date go to that one's layer.
    await libGame('gb');
    await editOne('gb0');
    await press('Playing', '[data-st-del]');
    d = await waitSaved((x) => of(x, 'Tin Orchard') === 'completed 2021-02-03', 'only Completed');
    expect(byId(d, 'gb0').notes === 'Mine.' && byId(d, 'gb0').layerId === hobby, 'the status left its own layer');
    await b.key('Escape');
    // A change that can't be saved (a wrong year elsewhere) moves nothing.
    await libGame('gc');
    await editOne('gc0');
    await setDate('Completed', '20', '', '');
    await press('Playing', '[data-st-del]');
    expect(await b.ev(`!document.querySelector('.item-form .form-err').hidden`), 'a wrong year is not refused');
    d = await D();
    expect(byId(d, 'gc0').layerId === hobby && byId(d, 'gc0').status === 'playing' && byId(d, 'gc2'), 'a refused change moved a memory');
    await b.key('Escape');
    expect(byId(await D(), 'gc0').layerId === hobby, 'closing after a refused change moved a memory');
    // The same when the takeover itself is taken back: its notes stay on their own layer.
    await editOne('gc0');
    await setDate('Completed', '20', '', '');
    await press('Playing', '[data-st-del]');
    await press('100%', '[data-st-del]');
    await setDate('Completed', '2020', '', '');
    d = await waitSaved((x) => of(x, 'Paper Comet') === '- - | completed 2020', 'only Completed and the notes');
    expect(byId(d, 'gc0').layerId === hobby && byId(d, 'gc0').notes === 'Mine.', 'a takeover that was taken back moved a memory');
    await b.key('Escape');
    // Taking a status with notes away while a new picture is still being recorded: not yet, and it says so.
    await b.ev(`(() => { const f = window.fetch; window.fetch = (u, o) => (String(u).includes('library/stage') ? new Promise((r) => setTimeout(r, 1200)).then(() => f(u, o)) : f(u, o)); return 1; })()`);
    await libGame('gd');
    await editOne('gd0');
    await photo();
    await b.waitFor(`document.querySelector('.item-form [data-photos] img')`, 6000);
    await sleep(150);
    await press('Completed', '[data-st-del]');
    expect(/still being saved/.test(await b.ev(`document.querySelector('.toast, #toast, .toasts').textContent`)) && byId(await D(), 'gd1') && (await rows()) === 'Playing | Completed', 'a removal while a picture is recorded does not say to wait');
    await sleep(2000);
    await press('Completed', '[data-st-del]');
    d = await waitSaved((x) => of(x, 'Salt Engine') === 'playing -', 'Completed gone');
    expect(pics(d, 'gd0') === 1, 'the picture is gone');
    await b.key('Escape');
    await b.key('z', { ctrl: true });
    d = await waitSaved((x) => of(x, 'Salt Engine') === 'completed - | playing -', 'Completed back');
    expect(byId(d, 'gd1').notes === 'Goes.' && pics(d, 'gd0') === 1, 'Undo of the removal took the picture too');
    // A photo on its way to Completed from a closed form, while Playing goes in its own: the photo stays.
    await libGame('ge');
    await editOne('ge1');
    await photo();
    await sleep(100);
    await closeForm();
    await editOne('ge0');
    await press('Playing', '[data-st-del]');
    await sleep(3500);
    expect(pics(saved(), 'ge1') === 1 && byId(saved(), 'ge1').status === 'completed', `the photo of a closed form is lost: ${of(saved(), 'Quiet Kiln')}`);
    await b.key('Escape');
    // The form moves on to a status with a photo: the photo shows, and taken off there, it stays off.
    await libGame('gf');
    await editOne('gf1');
    await photo();
    await b.waitFor(`document.querySelector('.item-form [data-photos] [data-id]')`, 6000);
    await closeForm();
    for (let i = 0; i < 60 && pics(saved(), 'gf1') !== 1; i++) await sleep(100);
    await editOne('gf0');
    expect(await b.ev(`!document.querySelector('.item-form [data-photos] [data-id]')`), 'Playing shows the photo of Completed');
    await press('Playing', '[data-st-del]');
    await b.waitFor(`document.querySelectorAll('.item-form [data-photos] [data-id]').length === 1`, 3000);
    await b.ev(`(document.querySelector('.item-form [data-photos] [data-remove]').click(), 1)`);
    await closeForm();
    for (let i = 0; i < 60 && pics(saved(), 'gf1'); i++) await sleep(100);
    expect(of(saved(), 'Amber Well') === 'completed -' && pics(saved(), 'gf1') === 0, 'a photo taken off after the form moved to another status came back');
    await b.click('#libPanel [data-lib-close]');

    // 13. Movies and songs have none.
    await newForm(1);
    expect(await b.ev(`!document.querySelector('.item-form .st-field')`), 'a movie has statuses');
    await b.key('Escape');

    // 14. After reopening it all reads the same; a small dark window.
    await b.reload();
    await b.waitFor(`window.__allmylifeUndo && document.querySelectorAll('#lanes [data-ev]').length > 5`, 10000);
    expect(one(await D(), 'completed').notes === 'What an ending.' && of(await D()).split('|').length === 5, `after reopening: ${of(await D())}`);
    await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
    await b.setSize(1000, 640);
    await b.click('#libraryBtn');
    await b.click(`[data-lib-item="${key}"]`);
    await sleep(200);
    await shot('9-library-small-dark');
    await b.click('.lib-side [data-lib-do="edit"]');
    await b.waitFor(`document.querySelector('.item-form .st-row')`, 3000);
    await shot('10-form-small-dark');
    await b.key('Escape');
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ')}`);
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

async function check({ shots = null } = {}) {
  const api = await stub();
  try {
    await app(api, shots);
  } finally {
    await api.close();
  }
}

module.exports = { check };
if (require.main === module) {
  const args = process.argv.slice(2);
  const shots = args.includes('--shots') ? path.resolve(args[args.indexOf('--shots') + 1]) : null;
  check({ shots }).then(() => console.log('progress: ok'), (e) => { console.error(`progress: ${e.stack}`); process.exit(1); });
}
