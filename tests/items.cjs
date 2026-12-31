#!/usr/bin/env node
/*
 * Movies, series, songs and games on their own (not inside a memory): Add memory's menu, the short form
 * (find it, then when), the kind's own layer made on first use, what is saved (a `solo` memory holding one
 * record, TMDB's synopsis and wide picture), the card (facts, "Watched …", the synopsis), Edit, Undo,
 * reopening, and an older or damaged file. Never goes online: the stub from titles.cjs stands in for TMDB
 * and Apple, and every picture address is blocked in the test browser.
 *
 *   node tests/items.cjs                 or   npm test -- --only items
 *   node tests/items.cjs --shots <dir>   also save pictures of the menu, the form and the cards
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
const MP4 = path.join(__dirname, 'fixtures', 'facebook-html', 'your_activity_across_facebook', 'posts', 'media', 'videos', '53400018_10150000000000201.mp4');
function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── Part 1, in Node: the synopsis and wide picture a movie or series keeps ──
function logic() {
  const L = require('../public/titles.js');
  const r = { kind: 'movie', id: '346648', title: 'Paddington 2', year: '2017', synopsis: '  Odd   jobs.\n', backdrop: 'https://image.tmdb.org/t/p/w780/padd2wide.jpg' };
  const m = L.record(r, { by: 'Paul King' });
  expect(m.synopsis === 'Odd jobs.' && m.backdrop === r.backdrop, `a picked movie saves its synopsis and picture as ${JSON.stringify(m)}`);
  const fromDetails = L.record({ kind: 'series', id: '1', title: 'S', year: '2016' }, { synopsis: 'From the details.', backdrop: 'https://image.tmdb.org/t/p/w780/s.jpg' });
  expect(fromDetails.synopsis === 'From the details.' && /s\.jpg$/.test(fromDetails.backdrop), `a series without a synopsis in its search result takes the details' one: ${JSON.stringify(fromDetails)}`);
  const c = L.clean({ kind: 'movie', title: 'M', ids: { tmdb: '5' }, synopsis: 'x'.repeat(3000), backdrop: 'https://evil.example/a.jpg' });
  expect(c.synopsis.length === 1500 && !c.backdrop, `a damaged record keeps ${JSON.stringify({ n: (c.synopsis || '').length, b: c.backdrop })}`);
  const g = L.clean({ kind: 'game', title: 'G', ids: { rawg: '1' }, synopsis: 'No.', backdrop: 'https://image.tmdb.org/t/p/w780/g.jpg' });
  expect(!g.synopsis && !g.backdrop, 'a game kept a synopsis or a wide picture');
  const filled = L.withDetails({ id: 't', kind: 'movie', title: 'M', year: '2017', ids: { tmdb: '5' }, needsDetails: true }, { by: 'A', synopsis: 'Now.', backdrop: 'https://image.tmdb.org/t/p/w780/m.jpg' });
  expect(filled.synopsis === 'Now.' && /m\.jpg$/.test(filled.backdrop) && !filled.needsDetails, `details bring the synopsis and picture: ${JSON.stringify(filled)}`);
}

// ── Part 2, the app ──────────────────────────────────────────────────────
async function app(api, shots) {
  const browser = require('./browser.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-items-'));
  const demo = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/demo-timeline.json'), 'utf8'));
  demo.settings = { ...demo.settings, tourDone: true, seenVersion: VERSION };
  // A damaged solo memory (two records): it loads as an ordinary memory.
  const odd = demo.events.find((e) => e.start && !e.end);
  odd.titles = ['t_a', 't_b'];
  odd.solo = true;
  demo.titles = [{ id: 't_a', kind: 'movie', title: 'A', year: '2001', ids: {}, byHand: true }, { id: 't_b', kind: 'movie', title: 'B', year: '2002', ids: {}, byHand: true }];
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify(demo));
  fs.mkdirSync(path.join(dir, 'keys'));
  fs.writeFileSync(path.join(dir, 'keys', 'search-keys.json'), JSON.stringify({ tmdb: TMDB_KEY, rawg: RAWG_KEY }));
  const saved = () => { try { return require('./pics-view.cjs').oldShape(JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8')), dir); } catch { return null; } };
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
    await b.cdp('Network.setBlockedURLs', { urls: ['*tmdb.org*', '*themoviedb.org*', '*rawg.io*', '*mzstatic.com*', '*apple.com*', '*musicbrainz.org*'] });
    await b.waitFor(`window.__allmylifeUndo && window.LLTitles && document.querySelectorAll('#lanes [data-ev]').length > 5`, 10000).catch(() => { throw new Error('the timeline did not draw'); });
    await sleep(300);
    const D = () => b.ev('__allmylifeUndo.data()');
    const start = await D();
    expect(!start.events.find((e) => e.id === odd.id).solo, 'a solo memory holding two records kept its solo mark');
    const nEvents = start.events.length;
    const nLayers = start.layers.length;
    const status = () => b.ev(`(document.querySelector('[data-media-status]') || {}).textContent || ''`);

    // 1. The arrow beside Add memory opens its menu: a movie, series, song or game.
    await b.click('#addMore');
    await b.waitFor(`!document.querySelector('#ctxMenu').hidden`, 3000).catch(() => { throw new Error('Add memory did not open its menu'); });
    const menu = await b.ev(`[...document.querySelectorAll('#ctxMenu [data-ci]')].map((x) => x.textContent.replace(/N$/, '').trim()).join(',')`);
    expect(menu === 'Movie,Series,Song,Game,A list of movies, series or games…', `Add memory's menu reads ${menu}`);
    if (shots) await b.shot(path.join(shots, 'items-1-menu.png'));
    await b.click('#ctxMenu [data-ci="0"]');
    await b.waitFor(`document.querySelector('#popover form.item-form [data-media-q]')`, 4000).catch(() => { throw new Error('Movie did not open the short form'); });
    expect(await b.ev(`document.querySelector('.item-form h3').textContent === 'New movie' && document.activeElement === document.querySelector('[data-media-q]') && document.querySelector('[data-media-tabs]').hidden`), 'the movie form has the wrong heading, no focus in its search, or tabs');

    // 2. Only movies are searched; Enter saves the pick at once, with no date (Your library only) and no
    //    link or × on its row; Add date puts it on a new Movies layer, today.
    api.state.calls.length = 0;
    await b.type('padd');
    await b.waitFor(`document.querySelectorAll('[data-media-results] .song-row').length === 3`, 5000).catch(async () => { throw new Error(`the movie search showed ${await b.ev(`document.querySelectorAll('[data-media-results] .song-row').length`)} rows (status: ${await status()})`); });
    expect(api.state.titleCalls().every((c) => c.path === '/tmdb/3/search/movie') && !api.state.songCalls().length, `the movie form asked ${JSON.stringify(api.state.calls.map((c) => c.path))}`);
    await b.key('ArrowDown');
    await b.key('ArrowDown');
    await b.key('Enter');
    const today = new Date();
    const todayS = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    let d = await waitSaved((x) => x.events.some((e) => e.solo && e.title === 'Paddington 2'), 'a movie on its own');
    let ev = d.events.find((e) => e.solo && e.title === 'Paddington 2');
    expect(ev.start === '' && !d.layers.some((l) => l.holds), `a new movie was dated ${ev.start} or made a layer before Add date`);
    expect(await b.ev(`!document.querySelector('.item-form [data-dated]').offsetParent && document.activeElement === document.querySelector('.item-form [data-add-date]') && !document.querySelector('[data-media-list] .song-open') && !document.querySelector('[data-media-list] .x')`), 'after the pick the date shows, Add date has no focus, or the row has a link or ×');
    await b.click('.item-form [data-add-date]');
    expect(await b.ev(`document.activeElement === document.querySelector('.item-form [name="sy"]')`), 'after Add date the year box has no focus');
    await b.click('.item-form [data-dated] [data-today="s"]');
    d = await waitSaved((x) => (x.events.find((e) => e.id === ev.id) || {}).start === todayS, 'the movie dated today');
    ev = d.events.find((e) => e.id === ev.id);
    let lay = d.layers.find((l) => l.id === ev.layerId);
    let rec = d.titles.find((t) => t.id === (ev.titles || [])[0]);
    expect(ev.title === 'Paddington 2' && ev.start === todayS && !ev.songs && lay && lay.name === 'Movies' && lay.holds === 'movie' && lay.glyph === 'film', `the movie saved as ${JSON.stringify({ ev, lay })}`);
    expect(rec && rec.kind === 'movie' && /^Paddington takes on odd jobs/.test(rec.synopsis || '') && rec.backdrop === 'https://image.tmdb.org/t/p/w780/padd2wide.jpg', `its record saved as ${JSON.stringify(rec)}`);
    expect(await b.ev(`document.querySelector('.item-form').classList.contains('has-pick') && getComputedStyle(document.querySelector('.item-form .song-search')).display === 'none' && !!document.querySelector('.item-form [data-clear-date]').offsetParent`), 'after Add date the search still shows, or there is no × by the date');
    // The director comes with TMDB's details.
    // The director and the main cast (in billing order) come with TMDB's details, kept for search only.
    await waitSaved((x) => { const t = x.titles.find((y) => y.id === rec.id) || {}; return t.by === 'Paul King' && (t.cast || []).join() === 'Ben Whishaw,Hugh Grant'; }, 'the movie\'s director and cast');

    // 3. When: 23 Dec 2017, saved as it changes.
    await b.ev(`(() => { const f = document.querySelector('.item-form'); const set = (n, v) => { const el = f.querySelector('[name="' + n + '"]'); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }; set('sy', '2017'); set('sm', '12'); set('sd', '23'); const n = f.querySelector('[name="notes"]'); n.value = 'Saw it twice with Dad.'; n.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await waitSaved((x) => { const e = x.events.find((y) => y.id === ev.id) || {}; return e.start === '2017-12-23' && e.notes === 'Saw it twice with Dad.'; }, 'the movie watched on 23 Dec 2017, with its notes');
    if (shots) await b.shot(path.join(shots, 'items-2-form.png'));
    await b.click('.item-form button[type="submit"]');
    await b.waitFor(`document.querySelector('#popover').hidden`, 3000).catch(() => { throw new Error('Done did not close the movie form'); });
    const labels = await b.ev('__allmylifeUndo.labels()');
    expect(labels.filter((l) => /Paddington 2/.test(l)).length === 1, `adding and dating the movie made the Undo steps ${JSON.stringify(labels.slice(-4))}`);

    // 4. Its card: the facts, "Watched 23 Dec 2017", the synopsis, no list of titles.
    const openCard = async (id) => {
      await b.waitFor(`document.querySelector('#lanes [data-ev="${id}"]')`, 5000).catch(() => { throw new Error(`the item ${id} is not drawn on the timeline`); });
      await b.ev(`(() => { const el = document.querySelector('#lanes [data-ev="${id}"]'); el.scrollIntoView({ block: 'center' }); return 1; })()`);
      await sleep(200);
      await b.ev(`(document.querySelector('#lanes [data-ev="${id}"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })), 1)`);
      await b.waitFor(`document.querySelector('#popover .ev-card')`, 3000).catch(() => { throw new Error('the item did not open a card'); });
    };
    await openCard(ev.id);
    const card = await b.ev(`(() => { const c = document.querySelector('#popover .ev-card'); return { item: c.classList.contains('item-card'), kind: c.querySelector('.card-layer span').textContent, h3: c.querySelector('h3').firstChild.textContent.trim(), year: (c.querySelector('h3 .item-year') || {}).textContent, stars: (c.querySelector('[data-stars]') || { getAttribute: () => null }).getAttribute('aria-valuetext'), facts: (c.querySelector('.item-facts') || {}).textContent, when: c.querySelector('.card-when').textContent, peek: (c.querySelector('.item-syn') || {}).textContent, open: (c.querySelector('.item-open, .song-open') || {}).textContent, titles: !!c.querySelector('.card-titles') }; })()`);
    expect(card.item && card.kind === 'Movie' && card.h3 === 'Paddington 2' && card.year === '2017' && card.stars === 'Not rated' && card.facts === undefined && /^Watched 23 Dec 2017/.test(card.when) && /^Paddington takes on odd jobs/.test(card.peek || '') && card.open === undefined && !card.titles && (await b.ev(`(() => { const c = document.querySelector('#popover .item-head .t-cover'); const i = c && c.querySelector('img'); return !!c && c.offsetHeight > c.offsetWidth && (!i || (c.offsetWidth === i.offsetWidth && c.offsetHeight === i.offsetHeight)); })()`)), `the movie's card reads ${JSON.stringify(card)}`);
    if (shots) await b.shot(path.join(shots, 'items-3-card.png'));
    // Your stars: the left half of the fifth star gives 4½ (one Undo step); the right arrow then gives 5.
    await b.ev(`(() => { const s = document.querySelector('#popover [data-stars]'); const r = s.getBoundingClientRect(); s.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + r.width * 0.85, clientY: r.top + r.height / 2 })); return 1; })()`);
    const rated = (x) => (x.titles.find((t) => t.title === 'Paddington 2') || {}).rating;
    await waitSaved((x) => rated(x) === 4.5, 'a rating of 4½');
    expect((await b.ev('__allmylifeUndo.labels()')).slice(-1)[0] === 'Rate “Paddington 2” 4½ stars', 'the rating has the wrong Undo step');
    await b.ev(`(document.querySelector('#popover [data-stars]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })), 1)`);
    await waitSaved((x) => rated(x) === 5 && !('rating' in x.events.find((e) => e.id === ev.id)), 'a rating of 5 by the arrow key, on the movie and not on its date');

    // 5. Edit opens the short form with the movie and its date.
    await b.click('#popover [data-edit]');
    await b.waitFor(`document.querySelector('#popover form.item-form')`, 3000).catch(() => { throw new Error('Edit on the card did not open the short form'); });
    expect(await b.ev(`document.querySelector('.item-form h3').textContent === 'Edit movie' && document.querySelector('.item-form [name="sy"]').value === '2017' && document.querySelector('.item-form [name="notes"]').value === 'Saw it twice with Dad.' && document.querySelector('[data-media-list] b').textContent === 'Paddington 2'`), 'Edit opened the form without the movie, its date or its notes');
    await b.key('Escape');
    await b.waitFor(`document.querySelector('#popover').hidden`, 3000).catch(() => { throw new Error('Esc did not close the form'); });

    // 6. Undo takes the two ratings back, then the movie and its new layer in one step; Redo brings them back.
    await b.key('z', { ctrl: true });
    await b.key('z', { ctrl: true });
    expect(!rated(await D()), 'two Undos did not take the ratings back');
    await b.key('z', { ctrl: true });
    d = await D();
    expect(d.events.length === nEvents && d.layers.length === nLayers && !d.titles.some((t) => t.title === 'Paddington 2'), `Undo left ${d.events.length - nEvents} memories, ${d.layers.length - nLayers} layers and the record`);
    await b.key('y', { ctrl: true });
    d = await D();
    expect(d.events.some((e) => e.solo && e.title === 'Paddington 2') && d.layers.some((l) => l.holds === 'movie'), 'Redo did not bring the movie and its layer back');

    // 7. A song on its own: on a new Music layer, under Movies, with no music note on its mark.
    await b.click('#addMore');
    await b.waitFor(`!document.querySelector('#ctxMenu').hidden`, 3000);
    await b.click('#ctxMenu [data-ci="2"]');
    await b.waitFor(`document.querySelector('.item-form [data-media-q]')`, 4000).catch(() => { throw new Error('Song did not open the short form'); });
    await b.type('padd');
    await b.waitFor(`document.querySelectorAll('[data-media-results] .song-row').length >= 1`, 5000).catch(async () => { throw new Error(`the song search found nothing (status: ${await status()})`); });
    await b.key('Enter');
    await waitSaved((x) => x.events.some((e) => e.solo && (e.songs || []).length === 1), 'a song on its own');
    await b.click('.item-form [data-add-date]');
    await b.click('.item-form [data-dated] [data-today="s"]');
    d = await waitSaved((x) => x.events.some((e) => e.solo && (e.songs || []).length === 1 && e.start), 'a song on its own, dated');
    const song = d.events.find((e) => e.solo && e.songs);
    const order = d.layers.map((l) => l.holds || '').filter(Boolean).join(',');
    expect(song.title === 'Paddington Bear' && d.layers.find((l) => l.id === song.layerId).name === 'Music' && order === 'movie,song' && d.layers[d.layers.length - 1].holds === 'song', `the song saved as ${JSON.stringify(song)} with kind layers ${order}`);
    await b.key('Escape');
    await sleep(200);
    expect(await b.ev(`!document.querySelector('#lanes [data-ev="${song.id}"] .song-badge')`), 'a song on its own has a music note on its mark');
    await openCard(song.id);
    const sc = await b.ev(`(() => { const c = document.querySelector('#popover .ev-card'); return { item: c.classList.contains('item-card'), kind: c.querySelector('.card-layer span').textContent, facts: (c.querySelector('.item-facts') || {}).textContent, peek: !!c.querySelector('.peek-note'), when: c.querySelector('.card-when').textContent }; })()`);
    expect(sc.item && sc.kind === 'Song' && /Mira Sol/.test(sc.facts || '') && !sc.peek && /^Listened to /.test(sc.when), `the song's card reads ${JSON.stringify(sc)}`);
    if (shots) await b.shot(path.join(shots, 'items-4-song.png'));
    await b.key('Escape');

    // 8. A click on the Movies layer adds a movie there (the short form), and Discard adds nothing.
    const moviesLayer = d.layers.find((l) => l.holds === 'movie');
    await b.ev(`(() => { const lane = document.querySelector('#lanes [data-lane="${moviesLayer.id}"]'); lane.scrollIntoView({ block: 'center' }); return 1; })()`);
    await sleep(200);
    const pt = await b.ev(`(() => { const r = document.querySelector('#lanes [data-lane="${moviesLayer.id}"]').getBoundingClientRect(); return { x: r.left + r.width * 0.3, y: r.top + r.height / 2 }; })()`);
    await b.click(pt);
    await b.waitFor(`document.querySelector('#popover form')`, 3000).catch(() => { throw new Error('a click on the Movies layer opened nothing'); });
    expect(await b.ev(`!!document.querySelector('#popover form.item-form[data-item-kind="movie"]')`), 'a click on the Movies layer did not open the movie form');
    await b.click('.item-form [data-del]');
    await sleep(300);
    expect((await D()).events.length === nEvents + 2, 'Discard on an empty movie form added or removed something');

    // 9. Reopening: the items are there and still open their cards.
    await waitSaved((x) => x.events.filter((e) => e.solo).length === 2 && !x.events.find((e) => e.id === odd.id).solo, 'both items, and the damaged one ordinary');
    await b.reload();
    await b.waitFor(`window.__allmylifeUndo && document.querySelectorAll('#lanes [data-ev]').length > 5`, 10000);
    await openCard(ev.id);
    expect(await b.ev(`document.querySelector('#popover .ev-card').classList.contains('item-card')`), 'after reopening the movie opened an ordinary memory card');
    await b.key('Escape');

    // 9b. Photos and videos of your own (2.8.0): in the form, then from the card.
    const VID = fs.readFileSync(MP4).toString('base64');
    const give = (input, { photos = 0, video = false, from = 0 }) => b.ev(`(async () => {
      const t = new DataTransfer();
      for (let i = 0; i < ${photos}; i++) {
        const c = document.createElement('canvas'); c.width = 640; c.height = 420;
        const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 640, 420);
        const h = (${from} + i) * 67; g.addColorStop(0, 'hsl(' + h + ' 55% 62%)'); g.addColorStop(1, 'hsl(' + (h + 50) + ' 50% 28%)');
        x.fillStyle = g; x.fillRect(0, 0, 640, 420);
        const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
        t.items.add(new File([blob], 'night ' + (${from} + i) + '.jpg', { type: 'image/jpeg' }));
      }
      if (${video}) t.items.add(new File([Uint8Array.from(atob('${VID}'), (c) => c.charCodeAt(0))], 'lobby.mp4', { type: 'video/mp4' }));
      const i = document.querySelector('${input}'); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    const own = (x) => x.events.find((e) => e.id === ev.id) || {};
    await openCard(ev.id);
    expect(await b.ev(`!!document.querySelector('#popover [data-pics-add]') && !document.querySelector('#popover .item-pics')`), 'a movie card with no photos has no way to add them, or shows an empty row');
    await b.click('#popover [data-edit]');
    await b.waitFor(`document.querySelector('#popover form.item-form [data-photos] [data-add]')`, 3000).catch(() => { throw new Error('the movie form has no place for photos and videos'); });
    await give('#popover [data-file]', { photos: 2 });
    d = await waitSaved((x) => (own(x).photos || []).length === 2, 'two photos on the movie');
    expect(own(d).cover === null && own(d).photos.every((p) => fs.existsSync(path.join(dir, 'photos', p.file)) && fs.existsSync(path.join(dir, 'photos', p.thumb))), `the movie's photos saved as ${JSON.stringify(own(d))}`);
    expect(await b.ev(`!document.querySelector('#popover .ph.is-cover') && /shows the poster/.test(document.querySelector('[data-photo-hint]').textContent)`), 'a movie with a poster has a starred photo before you star one');
    if (shots) await b.shot(path.join(shots, 'items-5-form-photos.png'));
    const mark = () => b.ev(`(document.querySelector('#lanes [data-ev="${ev.id}"] image') || { getAttribute: () => '' }).getAttribute('href')`);
    const second = own(d).photos[1];
    const star = `#popover .ph[data-id="${second.id}"] [data-cover]`;
    expect(/^https:/.test(await mark()), `with photos of your own the movie's mark shows ${await mark()}, not its poster`);
    await b.ev(`(document.querySelector('${star}').click(), 1)`);
    await waitSaved((x) => own(x).cover === second.id, 'the starred photo');
    await sleep(150);
    expect((await mark()) === `photos/${second.thumb}`, `with a starred photo the mark shows ${await mark()}`);
    await b.ev(`(document.querySelector('${star}').click(), 1)`);
    await waitSaved((x) => own(x).cover === null, 'the star taken off');
    await sleep(150);
    expect(/^https:/.test(await mark()), 'with the star taken off the mark did not go back to the poster');
    await b.click('.item-form button[type="submit"]');
    await b.waitFor(`document.querySelector('#popover').hidden`, 3000);

    // From the card: three more photos and a video, one Undo step; the viewer plays the video.
    await openCard(ev.id);
    await give('#popover [data-pics-file]', { photos: 3, video: true, from: 2 });
    d = await waitSaved((x) => (own(x).photos || []).length === 5 && (own(x).videos || []).length === 1, 'photos and a video added from the card', 15000);
    await b.waitFor(`document.querySelector('#popover .item-pics .peek-plus')`, 3000).catch(() => { throw new Error('the card did not show its new photos'); });
    let pc = await b.ev(`(() => { const c = document.querySelector('#popover .ev-card'); return { up: c.querySelectorAll('.item-pics .peek-thumb').length, plus: c.querySelector('.peek-plus').textContent, all: c.querySelectorAll('.card-body .card-photos button').length, still: !!c.querySelector('.card-body .peek-vid img'), more: !c.querySelector('.item-more').hidden, arrow: c.querySelector('[data-card-more]').hidden, fits: c.querySelector('.card-hero').offsetHeight <= c.querySelector('.card-stage').clientHeight + 1 }; })()`);
    expect(pc.up === 4 && pc.plus === '+3' && pc.all === 6 && pc.still && pc.more && pc.arrow && pc.fits, `the card's photos read ${JSON.stringify(pc)}`);
    expect((await b.ev('__allmylifeUndo.labels()')).slice(-1)[0] === 'Add 3 photos and 1 video to “Paddington 2”', `adding from the card made the step ${JSON.stringify((await b.ev('__allmylifeUndo.labels()')).slice(-1))}`);
    if (shots) await b.shot(path.join(shots, 'items-6-card-photos.png'));
    await b.ev(`(document.querySelector('#popover .card-body .peek-vid').click(), 1)`);
    expect(await b.ev(`!document.querySelector('#lightbox').hidden && !document.querySelector('#lbVid').hidden && /6 of 6/.test(document.querySelector('#lbCap').textContent)`), 'the video did not open in the viewer');
    await b.key('Escape');
    expect(await b.ev(`document.querySelector('#lightbox').hidden && !document.querySelector('#popover').hidden`), 'Esc in the viewer closed the card too, or not the viewer');
    await b.key('Escape');

    // Closing the form during an upload: the photo still arrives, and what you typed since stays.
    await openCard(ev.id);
    await b.click('#popover [data-edit]');
    await b.waitFor(`document.querySelector('#popover form.item-form [data-file]')`, 3000);
    await b.ev(`(() => { const f = window.fetch; window.fetch = (u, o) => (o && o.method === 'PUT' && /photos/.test(String(u)) ? new Promise((r) => setTimeout(r, 700)).then(() => f(u, o)) : f(u, o)); window.__oldFetch = f; return 1; })()`);
    await give('#popover [data-file]', { photos: 1, from: 6 });
    await b.key('Escape');
    expect(await b.ev(`document.querySelector('#popover').hidden`), 'the form did not close during an upload');
    await waitSaved((x) => (own(x).photos || []).length === 6 && own(x).notes === 'Saw it twice with Dad.', 'the photo that arrived after the form closed', 10000);
    await b.ev('(window.fetch = window.__oldFetch, 1)');
    await b.key('z', { ctrl: true });
    await waitSaved((x) => (own(x).photos || []).length === 5, 'Undo of the late photo');

    // Your photos shows them, under the movie's name.
    const pho = await b.ev(`(() => { document.querySelector('#photosBtn').click(); return [...document.querySelectorAll('#photosWin [data-pho]')].filter((x) => /^Paddington 2, /.test(x.getAttribute('aria-label'))).length; })()`);
    expect(pho === 6, `Your photos shows ${pho} of the movie's 6 pictures`);
    if (shots) { await sleep(400); await b.shot(path.join(shots, 'items-7-your-photos.png')); }
    await b.ev(`(document.querySelector('#photosBtn').click(), 1)`);

    // 10. No date: a movie kept in Your library only, not on the timeline or under Unplaced.
    await b.click('#addMore');
    await b.waitFor(`!document.querySelector('#ctxMenu').hidden`, 3000);
    await b.click('#ctxMenu [data-ci="0"]');
    await b.waitFor(`document.querySelector('.item-form [data-media-q]')`, 4000);
    await b.type('padd');
    await b.waitFor(`document.querySelectorAll('[data-media-results] .song-row').length === 3`, 5000);
    await b.key('Enter');
    d = await waitSaved((x) => x.events.filter((e) => e.solo).length === 3, 'a third item');
    const lone = d.events.find((e) => e.solo && e.id !== ev.id && e.titles);
    await b.click('.item-form [data-add-date]');
    await b.click('.item-form [data-dated] [data-today="s"]');
    await waitSaved((x) => !!(x.events.find((e) => e.id === lone.id) || {}).start, 'the third movie dated');
    // The × in a circle takes the date away again.
    await b.click('.item-form [data-clear-date]');
    d = await waitSaved((x) => (x.events.find((e) => e.id === lone.id) || {}).start === '', 'the movie with its date taken away');
    expect(await b.ev(`!!document.querySelector('.item-form [data-add-date]').offsetParent && !document.querySelector('.item-form [data-dated]').offsetParent`), 'with the date taken away the form does not offer Add date again');
    await b.click('.item-form button[type="submit"]');
    await b.waitFor(`document.querySelector('#popover').hidden`, 3000).catch(() => { throw new Error('Done did not close a movie with no date'); });
    await sleep(200);
    expect(await b.ev(`!document.querySelector('#lanes [data-ev="${lone.id}"]') && (document.querySelector('#moreBtn').click(), !document.querySelector('#ctxMenu [data-ctx="unplaced"]'))`), 'a movie with no date shows on the timeline or under Unplaced');
    await b.key('Escape');

    // 11. Entertainment Library: it's there with no date; the cast finds a movie; Add to a memory puts it in one.
    await b.click('#libraryBtn');
    await b.waitFor(`!document.querySelector('#libPanel').hidden && document.querySelectorAll('#libPanel .lib-item').length >= 3`, 3000).catch(() => { throw new Error('Your library did not open'); });
    expect(await b.ev(`(() => { const g = [...document.querySelectorAll('#libPanel .lib-group')].find((x) => /^No date yet/.test(x.querySelector('h3').textContent)); const r = g && [...g.querySelectorAll('.lib-row')].find((x) => x.querySelector('b').textContent === ${JSON.stringify(lone.title)}); return !!r; })()`), 'the movie with no date is not in Your library');
    await b.ev(`(() => { const q = document.querySelector('[data-lib-q]'); q.value = 'whishaw'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    expect(await b.ev(`[...document.querySelectorAll('#libPanel .lib-row b')].map((x) => x.textContent).join() === 'Paddington 2'`), 'searching Your library for an actor did not find the movie');
    await b.ev(`(() => { const q = document.querySelector('[data-lib-q]'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    const host = d.events.find((e) => !e.solo && !e.titles && e.start && e.id !== odd.id && !(d.layers.find((l) => l.id === e.layerId) || {}).places);
    await b.click('#libPanel [data-lib-item="t:' + rec.id + '"]');
    await b.click('.lib-about [data-lib-do="addto"]');
    await b.waitFor(`document.querySelector('#modal [data-q]')`, 3000);
    await b.type(host.title);
    await b.waitFor(`document.querySelector('#modal .pw-pick-row[data-ev="${host.id}"]')`, 3000).catch(() => { throw new Error('the memory to add the movie to was not found by its name'); });
    await b.click(`#modal .pw-pick-row[data-ev="${host.id}"]`);
    d = await waitSaved((x) => ((x.events.find((e) => e.id === host.id) || {}).titles || []).includes(rec.id), 'the movie in the memory it was added to');
    const dl = await b.ev('__allmylifeUndo.labels()');
    expect(/^Add “Paddington 2” to /.test(dl[dl.length - 1] || ''), `its Undo step reads ${JSON.stringify(dl.slice(-2))}`);

    // An item saved with no synopsis (in a memory, from before): opening it asks TMDB, and its details fill in.
    await b.ev(`(__allmylifeUndo.change((x) => { x.titles.push({ id: 'peru', kind: 'movie', title: 'Paddington in Peru', year: '2024', ids: { tmdb: '516486' } }); const e = x.events.find((v) => v.id === '${host.id}'); e.titles = [...e.titles, 'peru']; }, 'Test'), 1)`);
    await b.ev(`(document.querySelector('[data-lib-item="t:peru"]').click(), 1)`);
    await b.waitFor(`/Aunt Lucy/.test((document.querySelector('#libPanel .lib-side .item-syn') || {}).textContent)`, 8000).catch(() => { throw new Error('opening a title did not bring the synopsis it was missing'); });
    expect(await b.ev(`document.activeElement === document.querySelector('[data-lib-item="t:peru"]')`), 'the details coming in took the keyboard off the open title');

    // 12. A game: Add date gives today; Release date, where Today was, gives the day it came out, and its card
    // says "Released", not "Played". Changed by hand, it is when you played it again.
    await b.click('#addMore');
    await b.waitFor(`!document.querySelector('#ctxMenu').hidden`, 3000);
    await b.click('#ctxMenu [data-ci="3"]');
    await b.waitFor(`document.querySelector('.item-form [data-media-q]')`, 4000);
    expect(await b.ev(`document.querySelector('.item-form [data-release]').disabled && !document.querySelector('.item-form [data-today="s"]')`), 'a game’s form still has Today, or offers a release date before there is a game');
    await b.type('padd');
    await b.waitFor(`document.querySelectorAll('[data-media-results] .song-row').length >= 1`, 5000);
    await b.key('Enter');
    await b.waitFor(`document.querySelector('.item-form').classList.contains('has-pick')`, 4000);
    await b.click('.item-form [data-add-date]');
    const typeToday = () => b.ev(`(() => { const [y, m, d] = '${todayS}'.split('-').map(Number); for (const [n, v] of [['sy', y], ['sm', m], ['sd', d]]) { const x = document.querySelector('.item-form [name="' + n + '"]'); x.value = v; x.dispatchEvent(new Event('change', { bubbles: true })); } return 1; })()`);
    await typeToday(); // (a game's form has no Today)
    const gameOf = (x) => x.events.find((e) => e.solo && e.title.startsWith('Paddington: Adv')) || {};
    await waitSaved((x) => gameOf(x).start === todayS && !gameOf(x).released, 'the game dated today');
    await b.click('.item-form [data-release]');
    d = await waitSaved((x) => gameOf(x).start === '2023-11-03', 'the game on its release date');
    const gid = gameOf(d).id;
    expect(gameOf(d).released === '2023-11-03' && d.titles.find((t) => t.kind === 'game').released === '2023-11-03', 'the release date was not kept with the game');
    const row = await b.ev(`(() => { const r = (q) => document.querySelector('.item-form ' + q).getBoundingClientRect(); const a = r('[name="sd"]'); const c = r('[data-release]'); return { dy: Math.abs(a.top - c.top), dh: Math.abs(a.height - c.height), label: document.querySelector('.item-form [data-dated] > span').textContent }; })()`);
    expect(row.dy < 2 && row.dh < 2 && row.label === 'Released', `the Release date button or its label is off: ${JSON.stringify(row)}`);
    if (shots) await b.shot(path.join(shots, 'items-game-form.png'));
    await b.key('Escape');
    const cardWhen = async () => {
      await openCard(gid);
      const t = await b.ev(`document.querySelector('.item-card .card-when').textContent`);
      await b.key('Escape');
      return t;
    };
    await b.ev(`document.querySelector('[data-lib-close]') && document.querySelector('[data-lib-close]').click()`);
    await b.click('#fitBtn'); // all of it in view, the game too
    await sleep(600);
    await b.ev(`(() => { const w = document.querySelector('#lanesWrap'); w.scrollTop = w.scrollHeight; return 1; })()`);
    await b.waitFor(`document.querySelector('#lanes [data-ev="${gid}"]')`, 4000).catch(async () => { throw new Error('the game is not on the timeline: ' + JSON.stringify(await b.ev(`(() => { const x = __allmylifeUndo.data(); const e = x.events.find((v) => v.id === '${gid}'); const l = x.layers.find((v) => v.id === (e || {}).layerId); const m = document.querySelector('#lanes [data-evs~="${gid}"]'); return { e, l, evs: !!m, pop: !document.querySelector('#popover').hidden, lib: !document.querySelector('#libPanel').hidden }; })()`))); });
    const rel = await cardWhen();
    expect(/^Released 3 Nov 2023/.test(rel), `a game on its release date reads “${rel}”`);
    // One from before the date was kept: RAWG is asked for it. With no answer for the day, the year alone.
    const again = async () => {
      await b.ev(`(() => { const x = __allmylifeUndo.data(); delete x.titles.find((t) => t.kind === 'game').released; return 1; })()`);
      await openCard(gid);
      await b.click('.item-card [data-edit]');
      await b.waitFor(`document.querySelector('.item-form [data-release]')`, 4000);
      await b.ev(`(() => { const s = document.querySelector('.item-form [name="sd"]'); s.value = '9'; s.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
      await waitSaved((x) => gameOf(x).start === '2023-11-09' && !gameOf(x).released, 'the game moved by hand');
      await b.click('.item-form [data-release]');
    };
    await again();
    await waitSaved((x) => gameOf(x).start === '2023-11-03' && x.titles.find((t) => t.kind === 'game').released === '2023-11-03', 'the release date of an older game, asked for');
    await b.key('Escape');
    api.state.noDay = true;
    await again();
    await waitSaved((x) => gameOf(x).start === '2023', 'the year alone, when the day is not known');
    // A slow answer never replaces a date chosen since.
    api.state.noDay = false;
    api.state.dayWait = 900;
    await b.click('.item-form [data-release]');
    await b.click('.item-form [data-clear-date]');
    await b.click('.item-form [data-add-date]');
    await typeToday();
    await sleep(1500);
    await waitSaved((x) => gameOf(x).start === todayS, 'today, chosen while RAWG was still answering');
    await b.key('Escape');

    // 13. A movie and a series have Today and Release date. A series goes on the day of its very first episode:
    // never a later season's, and never a span. One from before the day was kept asks TMDB for it.
    api.state.dayWait = 0;
    const addKind = async (ci, n) => {
      await b.click('#addMore');
      await b.waitFor(`!document.querySelector('#ctxMenu').hidden`, 3000);
      await b.click(`#ctxMenu [data-ci="${ci - 1}"]`);
      await b.waitFor(`document.querySelector('.item-form [data-media-q]')`, 4000);
      expect(await b.ev(`document.querySelector('.item-form [data-release]').disabled && !!document.querySelector('.item-form [data-today="s"]')`), 'the form has no Today, or offers a release date before anything is picked');
      await b.type('padd');
      await b.waitFor(`document.querySelectorAll('[data-media-results] .song-row').length === ${n}`, 5000);
      if (n > 1) await b.key('ArrowDown');
      await b.key('Enter');
      await b.waitFor(`document.querySelector('.item-form').classList.contains('has-pick')`, 4000);
      await b.click('.item-form [data-add-date]');
      await b.click('.item-form [data-dated] [data-today="s"]');
    };
    const last = (x, kind) => { const ids = x.titles.filter((t) => t.kind === kind).map((t) => t.id); return x.events.filter((e) => e.solo && (e.titles || []).some((id) => ids.includes(id))).pop() || {}; };
    await addKind(2, 1);
    await waitSaved((x) => last(x, 'series').start === todayS, 'the series dated today');
    const fit = await b.ev(`(() => { const row = document.querySelector('.item-form [data-dated] .date-row'); const r = row.getBoundingClientRect(); const all = [...row.children].map((c) => c.getBoundingClientRect()); const m = row.querySelector('select').getBoundingClientRect(); return { out: all.some((c) => c.right > r.right + 1), rows: new Set(all.map((c) => Math.round(c.top))).size, month: Math.round(m.width), clip: [...row.querySelectorAll('button')].some((c) => c.scrollWidth > c.clientWidth + 1) }; })()`);
    expect(!fit.out && fit.rows === 1 && !fit.clip && fit.month >= 90, `the date row of a series does not fit: ${JSON.stringify(fit)}`);
    await b.click('.item-form [data-release]');
    d = await waitSaved((x) => last(x, 'series').start === '2019-12-20', 'the series on the day of its first episode');
    expect(!last(d, 'series').end && last(d, 'series').released === '2019-12-20', `the series saved as ${JSON.stringify(last(d, 'series'))}`);
    expect(await b.ev(`document.querySelector('.item-form [data-dated] > span').textContent`) === 'Released', 'the series form does not say Released');
    if (shots) await b.shot(path.join(shots, 'items-series-form.png'));
    // An end date goes when Release date is clicked: one day, never a span.
    await b.click('.item-form [data-add-end]');
    await b.ev(`(() => { const f = document.querySelector('.item-form'); const s = f.querySelector('[name="ey"]'); s.value = '2021'; s.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await waitSaved((x) => last(x, 'series').end === '2021', 'the series with an end date');
    await b.click('.item-form [data-release]');
    await waitSaved((x) => last(x, 'series').start === '2019-12-20' && !last(x, 'series').end && last(x, 'series').released === '2019-12-20', 'the series on its one release day');
    // Out today: Release date says Released, Today says Watched.
    await b.ev(`(() => { __allmylifeUndo.data().titles.find((t) => t.kind === 'series').released = '${todayS}'; return 1; })()`);
    await b.click('.item-form [data-release]');
    await waitSaved((x) => last(x, 'series').released === todayS, 'a series out today');
    await b.click('.item-form [data-today="s"]');
    await waitSaved((x) => last(x, 'series').start === todayS && !last(x, 'series').released, 'a series watched on the day it came out');
    // Today again: watched then, not released.
    await b.click('.item-form [data-today="s"]');
    await waitSaved((x) => last(x, 'series').start === todayS && !last(x, 'series').released, 'the series back on today');
    expect(await b.ev(`document.querySelector('.item-form [data-dated] > span').textContent`) === 'Watched', 'the series form does not say Watched for today');
    await b.ev(`(() => { delete __allmylifeUndo.data().titles.find((t) => t.kind === 'series').released; return 1; })()`);
    await b.click('.item-form [data-release]');
    d = await waitSaved((x) => last(x, 'series').start === '2019-12-20', 'the first day of a series saved before 2.10.0');
    expect(d.titles.find((t) => t.kind === 'series').released === '2019-12-20', 'the day TMDB gave was not kept');
    // With no day to be had, the year alone.
    await b.click('.item-form [data-today="s"]');
    api.state.noDay = true;
    await b.ev(`(() => { delete __allmylifeUndo.data().titles.find((t) => t.kind === 'series').released; return 1; })()`);
    await b.click('.item-form [data-release]');
    await waitSaved((x) => last(x, 'series').start === '2019', 'the year alone for a series with no known day');
    api.state.noDay = false;
    await b.key('Escape');
    // The same movie once more: it is in the library without a date, so that one opens, and there is no second one.
    const before = await b.ev('__allmylifeUndo.data().events.length');
    const films = () => b.ev(`(() => { const d = __allmylifeUndo.data(); return d.events.filter((e) => e.solo && d.titles.some((t) => t.id === (e.titles || [])[0] && t.kind === 'movie')).map((e) => [e.id, e.start, e.titles[0]]); })()`);
    const undated = (await films()).filter((x) => !x[1]);
    expect(undated.length === 1, `movies without a date: ${JSON.stringify(undated)}`);
    const others = JSON.stringify((await films()).filter((x) => x[1]));
    await addKind(1, 3);
    await b.waitFor(`document.querySelector('.item-form [data-release]:not([disabled])')`, 4000);
    expect(await b.ev('__allmylifeUndo.data().events.length') === before, 'the same movie was added a second time');
    await b.click('.item-form [data-release]');
    await waitSaved((x) => x.events.some((e) => e.id === undated[0][0] && e.released && e.start === e.released && x.titles.some((t) => t.id === undated[0][2] && t.released === e.released)), 'the movie on its release date');
    expect(JSON.stringify((await films()).filter((x) => x[0] !== undated[0][0])) === others, 'another movie changed with it');
    if (shots) {
      await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
      await b.setSize(1000, 640);
      await b.shot(path.join(shots, 'items-movie-form-small-dark.png'));
      await b.setSize(1400, 900);
    }
    await b.key('Escape');
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ')}`);
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

async function check({ shots = null } = {}) {
  logic();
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
  check({ shots }).then(() => console.log('items: ok'), (e) => { console.error(`items: ${e.message}`); process.exit(1); });
}
