/*
 * The memory form and the memory card, from the UX review of 29 Dec 2026 (docs/ARCHITECTURE.md, "The memory form").
 *   npm test -- --only formenter   Enter in the list of people: the name you typed, unless it is exactly somebody's
 *   npm test -- --only formleft    words still in a box when the form closes
 *   npm test -- --only formdays    only the days a month has
 *   npm test -- --only formname    one rule for every way of closing it, and “Untitled memory”
 *   npm test -- --only formlook    what the form shows: + Photos, + People, + Place, + More; the way back from Unplaced
 *   npm test -- --only meaning     a colored dot says what it means: hovering, in the form, in the menus
 *   npm test -- --only itemdate    "Add date" on a movie, series, song or game puts no date in by itself
 *   npm test -- --only birthday    a birthday that is still to come
 *   npm test -- --only cardpeople  the memory card: who was there and where, in place of the line
 */
'use strict';
const path = require('path');
const { sleep } = require('./browser.cjs');
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const eq = (got, want, what) => expect(JSON.stringify(got) === JSON.stringify(want), `${what}: ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`);
const q = (x) => JSON.stringify(x);

function tools(b) {
  const o = {
    data: () => b.ev('__allmylifeUndo.data()'),
    named: async (title) => (await o.data()).events.filter((e) => e.title === title),
    person: async (name) => (await o.data()).people.filter((p) => p.name === name),
    count: () => b.ev('__allmylifeUndo.data().events.length'),
    steps: () => b.ev('__allmylifeUndo.steps().past'),
    toast: () => b.ev(`document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').textContent`),
    noToast: () => b.ev(`(document.querySelector('#toast').hidden = true, 1)`),
    is: (js) => b.ev(`!!(${js})`),
    isOpen: () => o.is(`document.querySelector('#popover form.ev-form')`),
    text: (sel) => b.ev(`(() => { const x = document.querySelector(${q(sel)}); return x && !x.closest('[hidden]') ? x.textContent.replace(/\\s+/g, ' ').trim() : ''; })()`),
    val: (name) => b.ev(`document.querySelector('#popover [name="${name}"]').value`),
    set: (name, v) => b.ev(`(() => { const x = document.querySelector('#popover [name="${name}"], #modal [name="${name}"]'); x.value = ${q(String(v))}; x.dispatchEvent(new Event('input', { bubbles: true })); x.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`),
    press: (sel) => b.ev(`(() => { const x = document.querySelector(${q(sel)}); if (!x) throw new Error('not there: ' + ${q(sel)}); x.click(); return 1; })()`),
    tap: async (sel) => { await b.ev(`(document.querySelector(${q(sel)}).scrollIntoView({ block: 'center' }), 1)`); await sleep(60); await b.click(sel); },
    add: async (preset) => {
      await b.ev(`(__allmylifeUndo.edit("", ${preset ? q(preset) : "undefined"}), 1)`);
      await sleep(350); // (a click outside closes it only after 300 ms)
    },
    edit: async (id) => {
      await b.ev(`(__allmylifeUndo.edit(${q(id)}), 1)`);
      await sleep(350);
    },
    reveal: async (k) => {
      if (await o.is(`document.querySelector('#popover [data-extra="${k}"]').hidden`)) await o.press(`#popover [data-reveal="${k}"]`);
      await sleep(60);
    },
    // Puts words in one of the boxes (people, tags, related: a box of chips; place) and leaves them there.
    leave: async (k, words) => {
      await o.reveal(k);
      const sel = k === 'place' ? '#popover [data-place-field] input' : k === 'links' ? '#popover [data-link-url]' : `#popover [data-chips="${k}"] input`;
      await b.ev(`(document.querySelector(${q(sel)}).focus(), 1)`);
      await b.type(words);
    },
    done: async () => { await b.ev(`(document.querySelector('#popover form').requestSubmit(), 1)`); await sleep(120); },
    ask: () => o.text('#popover [data-ask]'),
    days: (pre, root = '#popover') => b.ev(`[...document.querySelectorAll('${root} [name="${pre}d"] option')].map((x) => Number(x.value)).filter(Boolean).pop()`),
  };
  // The ways out of a form that you choose yourself. They all do the same.
  o.ways = {
    Done: o.done,
    'the ×': async () => { await o.press('#popover [data-close]'); await sleep(120); },
    Esc: () => b.key('Escape'),
    'a click beside it': async () => { await b.click({ x: 1380, y: 200 }); await sleep(60); },
  };
  return o;
}

const setup = {
  tweak: (d) => {
    const lay = d.layers.find((l) => l.kind === 'moment' && !l.places).id;
    d.layers.push({ id: 'kf_l', name: 'Small things', icon: '', color: '#4f86e8', kind: 'moment', size: 72 });
    d.people = d.people.filter((p) => !/^(Len|Bea|Zei|Ros|Que)/i.test(p.name));
    d.people.push({ id: 'kf_len', name: 'Lennart Hoffmann' }, { id: 'kf_zei', name: 'Zeina Haddad' });
    d.titles = [{ id: 'kf_t', kind: 'movie', title: 'Saffron', year: '2009', ids: { tmdb: '9777' } }];
    d.songs = [{ id: 'kf_s', title: 'Slow Tide', artist: 'The Harbours', ids: {} }];
    d.titles.push({ id: 'kf_t2', kind: 'movie', title: 'Monsoon Wedding Band', year: '2001', ids: { tmdb: '9778' } }, { id: 'kf_g', kind: 'game', title: 'Lantern Bay', year: '2016', released: '2016-02-26', ids: { rawg: '91' } }, { id: 'kf_g2', kind: 'series', title: 'Harbour Lights', year: '2018', ids: { tmdb: '92' } });
    const solo = (id, title, x) => d.events.push({ id, layerId: lay, title, start: '', solo: true, ...x });
    solo('kf_film', 'Monsoon Wedding Band', { titles: ['kf_t2'] });
    solo('kf_song', 'Slow Tide', { songs: ['kf_s'] });
    solo('kf_game', 'Lantern Bay', { titles: ['kf_g'] });
    solo('kf_status', 'Harbour Lights', { titles: ['kf_g2'], status: 'watching' });
    const code = d.colors.find((c) => c.name === 'Milestone').id;
    const lisbon = { name: 'Lisbon, Portugal', lat: 38.72, lon: -9.14, cc: 'PT' };
    for (let i = 0; i < 6; i++) d.people.push({ id: `kf_p${i}`, name: ['Maximiliane Oberhuber-Christodoulopoulou', 'بياتريس الخوري', 'Zoë 🌊 Smit', 'Ana', 'Bo', 'Cy'][i] });
    d.events.push({ id: 'kf_long', layerId: 'kf_l', title: 'A long one', start: '1992', end: '2024', colorId: code });
    d.events.push({ id: 'kf_full', layerId: lay, title: 'Flat with a tiny balcony', start: '2018-05', end: '2021-08', people: ['kf_len', 'kf_zei'], place: lisbon, tags: ['summer'], links: [{ url: 'https://example.com/flat', label: 'The flat' }], related: ['kf_plain'], songs: ['kf_s'], colorId: code, notes: 'Two rooms, one lemon tree.', photos: [{ id: 'kf_ph', file: 'kfnone1.jpg', thumb: 'kfnone1.thumb.jpg', w: 60, h: 60 }] });
    d.events.push({ id: 'kf_many', layerId: lay, title: 'The whole street came to say goodbye before we moved', start: '2012-05-06', people: ['kf_p0', 'kf_p1', 'kf_p2', 'kf_p3', 'kf_p4', 'kf_p5', 'kf_len'], place: lisbon, notes: 'A long evening. '.repeat(30) });
    d.events.push({ id: 'kf_spot', layerId: lay, title: 'Sunday lunch', start: '2003', place: { name: 'Teta’s balcony, الأشرفية, a very long name for a place that goes on and on until it cannot fit', lat: null, lon: null, cc: '' } });
    d.events.push({ id: 'kf_born', layerId: lay, title: 'I was born', start: d.settings.birth });
    d.events.push({ id: 'kf_plain', layerId: lay, title: 'A plain day', start: '2015-04', tags: ['summer'] }, { id: 'kf_movie', layerId: lay, title: 'Saffron', start: '2010-03-03', solo: true, titles: ['kf_t'] });
  },
};
const check = (name, fn) => ({ withDemo, shots }) => withDemo(name, async (b) => {
  const o = tools(b);
  o.shot = async (n) => { if (shots) { await sleep(250); await b.shot(path.join(shots, `${name}-${n}.png`)); } };
  await b.setSize(1400, 900);
  await fn(b, o);
}, setup);

const enter = check('formenter', async (b, o) => {
  // 24. Enter in the list of people: the name you typed, unless it is exactly somebody's.
  await o.add();
  await o.set('title', 'Beach day');
  await o.leave('people', 'Lennart Ho');
  let sug = await b.ev(`[...document.querySelectorAll('#popover [data-chips="people"] .chip-sug button span')].map((x) => x.textContent)`);
  eq(sug, ['Add “Lennart Ho”', 'Lennart Hoffmann'], 'the list for a part of somebody’s name');
  await b.key('Enter');
  eq((await o.person('Lennart Ho')).length, 1, 'Enter after a part of somebody’s name added nobody new');
  await b.type('lennart hoffmann');
  await b.key('Enter');
  let e = (await o.named('Beach day'))[0];
  eq(e.people, [(await o.person('Lennart Ho'))[0].id, 'kf_len'], 'Enter after exactly somebody’s name');
  eq((await o.person('lennart hoffmann')).length, 0, 'a second person of the same name');
  // With nothing typed Enter picks nobody; ↓ and Enter is a choice.
  const n = (await o.named('Beach day'))[0].people.length;
  await b.key('Enter');
  eq((await o.named('Beach day'))[0].people.length, n, 'Enter in the empty box added somebody');
  await b.type('Zeina');
  await b.key('ArrowDown');
  await b.key('Enter');
  eq([(await o.person('Zeina')).length, (await o.named('Beach day'))[0].people.includes('kf_zei')], [0, true], '↓ and Enter');
  // A tag the same way.
  await o.leave('tags', 'sum');
  await b.key('Enter');
  eq((await o.named('Beach day'))[0].tags, ['sum'], 'Enter after a part of a tag');
  await o.done();
});

const left = check('formleft', async (b, o) => {
  // 1. A name left in the box: each way out asks the same question, and both answers do what they say.
  let i = 0;
  let e;
  for (const [way, out] of Object.entries(o.ways)) {
    for (const [name, take] of [[['Beatriz', 'بياتريس', 'Zoë 🌊', 'D’Arcy "Q" <b>'][i], true], [`Nobody ${i}`, false]]) {
      const title = `Left by ${way}, ${take}`;
      await o.add();
      await o.set('title', title);
      await o.leave('people', name);
      await out();
      expect(await o.isOpen(), `${way} closed the form with “${name}” still in the box`);
      eq(await o.ask(), `Add ${name} to this memory? ${name} isn’t in your People yet. Add ${name}Leave out`, `the question after ${way}`);
      if (way === 'the ×') await o.shot('ask');
      eq((await o.person(name)).length, 0, `before the answer, after ${way}`);
      await o.press(`#popover [data-ask] [data-ask-${take ? 'yes' : 'no'}]`);
      await sleep(150);
      expect(!(await o.isOpen()), `the answer after ${way} left the form open`);
      const p = await o.person(name);
      e = (await o.named(title))[0];
      eq([p.length, e.people], take ? [1, [p[0] && p[0].id]] : [0, []], `“${name}” after ${way}, ${take ? 'Add' : 'Leave out'}`);
    }
    i++;
  }
  // A name you have already, a tag, and a place on the map or written exactly: added without a question.
  await o.add();
  await o.set('title', 'Known words');
  await o.leave('people', ' lennart hoffmann ');
  await o.leave('tags', 'low tide');
  await o.leave('place', 'Lisbon');
  await sleep(500);
  await o.done();
  e = (await o.named('Known words'))[0];
  expect(!(await o.isOpen()), `known words were asked about: “${await o.ask()}”`);
  eq([e.people, e.tags, e.place && e.place.name.split(',')[0], !!(e.place && e.place.lat != null)], [['kf_len'], ['low tide'], 'Lisbon', true], 'words left in the boxes');
  // Two towns of one name, neither far bigger: which one is asked.
  await o.add();
  await o.set('title', 'Two towns');
  await o.leave('place', 'tripoli');
  await sleep(300);
  await o.done();
  eq(await o.ask(), 'Use Tripoli, Libya as the place? There is more than one Tripoli. Use itLeave out', 'a town of two countries');
  await o.press('#popover [data-ask-yes]');
  await sleep(150);
  eq([await o.isOpen(), (await o.named('Two towns'))[0].place.cc], [false, 'LY'], 'the town that was asked about');
  // A place that isn't on the map, a memory that isn't there and a link that isn't one: asked about, one after the other.
  await o.add();
  await o.set('title', 'Odd words');
  await o.leave('place', 'Teta’s balcony');
  await o.leave('related', 'No such day');
  await o.leave('links', 'not a link');
  await o.done();
  expect(/^Use “Teta’s balcony” as the place\?/.test(await o.ask()), `a place that isn’t on the map: “${await o.ask()}”`);
  await o.press('#popover [data-ask-yes]');
  await sleep(120);
  expect(/^“not a link” isn’t a web link/.test(await o.ask()), `a link that isn’t one: “${await o.ask()}”`);
  await o.press('#popover [data-ask-no]');
  await sleep(120);
  expect(/^No memory is called “No such day”/.test(await o.ask()), `a memory that isn’t there: “${await o.ask()}”`);
  // (its first button goes back to the box, with the words still in it)
  await o.press('#popover [data-ask-yes]');
  await sleep(120);
  expect(!(await o.ask()) && (await o.is(`document.activeElement.closest('[data-chips="related"]') && document.activeElement.value === 'No such day'`)), 'choosing another memory did not go back to the box');
  await o.done();
  await o.press('#popover [data-ask-no]');
  await sleep(150);
  e = (await o.named('Odd words'))[0];
  eq([await o.isOpen(), e.place && e.place.name, e.related, e.links], [false, 'Teta’s balcony', [], []], 'the odd words');
  // Asked twice at once, and Esc: the words stay, nobody is added.
  await o.add();
  await o.set('title', 'Twice');
  await o.leave('people', 'Quentin');
  await b.ev(`(() => { const f = document.querySelector('#popover form'); f.requestSubmit(); f.requestSubmit(); f.querySelector('[data-close]').click(); return 1; })()`);
  eq(await b.ev(`document.querySelectorAll('#popover [data-ask]:not([hidden])').length`), 1, 'the questions after three ways out at once');
  await b.key('Escape');
  expect((await o.isOpen()) && !(await o.ask()) && (await o.is(`document.activeElement.value === 'Quentin'`)), 'Esc in the question did not go back to the box');
  eq((await o.person('Quentin')).length, 0, 'after Esc in the question');
  // Typing goes on: the question goes away, and the name is what is in the box by then.
  await o.done();
  await b.ev(`(document.querySelector('#popover [data-chips="people"] input').focus(), 1)`);
  await b.type(' B');
  expect(!(await o.ask()), 'the question stayed over a name that changed');
  // Closed by the app itself (AllMyLife closes): there is no one to ask, so the name is kept.
  await b.ev(`__allmylifePrepareToClose()`);
  await sleep(150);
  const quentin = (await o.person('Quentin B'))[0];
  eq((await o.named('Twice'))[0].people, [quentin && quentin.id], 'a name still in the box as AllMyLife closes');
  // A click on another button while it asks does nothing else.
  await o.add();
  await o.set('title', 'Beside');
  await o.leave('people', 'Rosa');
  const at = await b.ev(`(() => { const r = document.querySelector('#menuBtn').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await b.click(at);
  expect((await o.ask()) && (await o.is(`document.querySelector('#menu').hidden`)), 'a click on a button beside the form did not only ask');
  await o.press('#popover [data-ask-no]');
  await sleep(150);
});

const days = check('formdays', async (b, o) => {
  // 2. Only the days a month has; a day the new month doesn't have is said, never changed.
  await o.add();
  await o.set('title', 'Dates');
  await o.set('sy', 2010);
  await o.set('sm', 4);
  eq(await o.days('s'), 30, 'the days of April');
  await o.set('sm', 2);
  eq(await o.days('s'), 28, 'the days of February 2010');
  await o.set('sy', 2012);
  eq(await o.days('s'), 29, 'the days of February 2012');
  await o.set('sm', 3);
  await o.set('sd', 31);
  eq((await o.named('Dates'))[0].start, '2012-03-31', '31 March');
  await o.set('sm', 4);
  eq([await o.val('sd'), await o.text('#popover [data-day-note]'), (await o.named('Dates'))[0].start], ['', 'April has 30 days. Choose a day or leave it empty.', '2012-04'], '31 March changed to April');
  await o.shot('april');
  await o.set('sd', 12);
  eq([await o.text('#popover [data-day-note]'), (await o.named('Dates'))[0].start], ['', '2012-04-12'], 'a day chosen after that');
  await o.set('sm', 2);
  await o.set('sd', 29);
  await o.set('sy', 2011);
  eq([await o.text('#popover [data-day-note]'), (await o.named('Dates'))[0].start], ['February 2011 has 28 days. Choose a day or leave it empty.', '2011-02'], '29 February in a year without one');
  await o.press('#popover [data-today="s"]');
  const t = new Date();
  eq([Number(await o.val('sd')), await o.text('#popover [data-day-note]')], [t.getDate(), ''], 'Today after that');
  // The year still missing: February offers 29. A year on its way (2, 20, 201) takes no day away.
  await o.set('sy', '');
  await o.set('sm', 2);
  await o.set('sd', 29);
  eq([await o.days('s'), await o.val('sd')], [29, '29'], 'February without a year');
  for (const y of ['2', '20', '201', '2016']) await o.set('sy', y);
  eq([await o.val('sd'), (await o.named('Dates'))[0].start], ['29', '2016-02-29'], 'a year typed after 29 February');
  await o.done();
  // The same boxes elsewhere: a period's end, a movie's date, a chapter, a birthday.
  await o.edit('kf_movie');
  await o.set('sm', 2);
  eq(await o.days('s'), 28, 'the days of February 2010 in a movie’s form');
  await b.key('Escape');
  await o.press('#menu [data-act="settings"]');
  await b.waitFor(`document.querySelector('#modal [name="bm"]')`, 4000);
  await o.set('bm', 6);
  eq(await o.days('b', '#modal'), 30, 'the days of June for a birthday');
  await b.key('Escape');
  await sleep(200);
});

const named = check('formname', async (b, o) => {
  let e;
  // 3. One rule for every way out: what was typed is kept, as “Untitled memory” until it has a name.
  for (const [way, out] of Object.entries(o.ways)) {
    for (const [what, fill, holds] of [
      ['a note', () => o.set('notes', `Only words, ${way}`), (x) => x.notes === `Only words, ${way}` && !x.start],
      ['a year', () => o.set('sy', 1998), (x) => x.start === '1998' && !x.notes],
      ['a place', async () => { await o.leave('place', 'Lisbon'); await sleep(400); await b.key('Enter'); }, (x) => x.place && !x.start],
    ]) {
      const was = new Set((await o.data()).events.map((x) => x.id));
      await o.add();
      await fill();
      await o.noToast();
      await out();
      expect(!(await o.isOpen()), `${way} did not close a memory with only ${what}`);
      const fresh = (await o.data()).events.filter((x) => !was.has(x.id));
      expect(fresh.length === 1 && fresh[0].title === 'Untitled memory' && holds(fresh[0]), `${what}, closed by ${way}: ${JSON.stringify(fresh)}`);
      if (what === 'a year') expect(/^Added “Untitled memory” to /.test(await o.toast()), `a year alone, closed by ${way}, says “${await o.toast()}”`);
    }
    // Nothing typed: nothing is added, a day clicked on the timeline included.
    for (const preset of [undefined, { layerId: 'kf_l', start: '2004-05-06', kind: 'moment' }, { people: ['kf_len'] }]) {
      const [n0, s0] = [await o.count(), await o.steps()];
      await o.add(preset);
      await out();
      eq([await o.isOpen(), await o.count(), await o.steps()], [false, n0, s0], `an empty form closed by ${way} (${JSON.stringify(preset)})`);
    }
    // A name typed and taken away again: nothing is left behind.
    const n1 = await o.count();
    await o.add();
    await o.set('title', 'Bea');
    await o.set('title', '');
    await out();
    eq([await o.isOpen(), await o.count()], [false, n1], `a name typed and removed again, closed by ${way}`);
    // A saved memory whose name was emptied keeps its name, and the rest is saved.
    await o.edit('kf_plain');
    await o.set('title', '');
    await o.set('notes', `Changed, ${way}`);
    await out();
    e = (await o.data()).events.find((x) => x.id === 'kf_plain');
    eq([await o.isOpen(), e.title, e.notes], [false, 'A plain day', `Changed, ${way}`], `a name emptied, closed by ${way}`);
  }
  // It waits in Unplaced with its first words, and is asked for a name there.
  await b.click('#moreBtn');
  await b.click('#ctxMenu [data-ctx="unplaced"]');
  await b.waitFor(`document.querySelector('#popover .lens-pop [data-id]')`, 3000);
  const row = await b.ev(`(() => { const li = [...document.querySelectorAll('#popover .lens-pop li')].find((x) => /Only words, Done/.test(x.textContent)); return li && { id: li.dataset.id, name: li.querySelector('.name').firstChild.textContent, sub: li.querySelector('small').textContent, does: li.querySelector('.count').textContent }; })()`);
  eq(row && [row.name, row.sub, row.does], ['Untitled memory', 'Only words, Done', 'Give it a name'], 'a memory without a name in Unplaced');
  await o.shot('unplaced');
  await b.click(`#popover [data-id="${row.id}"] button`);
  await b.waitFor(`document.querySelector('#popover form.ev-form')`, 3000);
  await b.type('Now it has one');
  await o.done();
  eq((await o.named('Now it has one')).map((x) => x.id), [row.id], 'the name typed for it');
});

// ---------- what the form shows (points 15, 22 and 30) ----------
const look = check('formlook', async (b, o) => {
  const chips = () => b.ev(`[...document.querySelectorAll('#popover [data-add-chips] button')].filter((x) => x.getClientRects().length).map((x) => x.textContent.trim())`);
  const fields = () => b.ev(`[...document.querySelectorAll('#popover .field > span:first-child')].filter((x) => x.getClientRects().length).map((x) => x.firstChild.textContent.trim())`);
  const ALL = ['Meaning', 'Songs, movies, games', 'Documents', 'Tags', 'Link', 'Linked memory'];
  await o.add();
  eq([await fields(), await chips()], [['Layer', 'When', 'Notes'], ['Photos', 'People', 'Place', 'More']], 'a new memory');
  await o.shot('new');
  await o.tap('#popover [data-more]');
  eq(await chips(), ['Photos', 'People', 'Place', ...ALL], 'after More');
  expect(await o.is(`document.activeElement.textContent.trim() === 'Meaning'`), 'More did not put the keyboard on its first part');
  await o.shot('more');
  // Photos asks where from, and the photos show once there are some.
  await b.ev(`(document.querySelector('#popover [data-file]').click = () => (window.__asked = 1), 1)`);
  await o.tap('#popover [data-reveal="photos"]');
  await b.waitFor(`/^Upload from this computer/.test((document.querySelector('#ctxMenu [data-ci]') || {}).textContent || '')`, 3000).catch(() => { throw new Error('+ Photos does not ask where they are'); });
  await b.key('Escape');
  expect(await o.isOpen(), 'Esc in the menu of + Photos closed the form');
  await o.tap('#popover [data-reveal="photos"]');
  await b.click('#ctxMenu [data-ci="0"]');
  eq([await o.is(`window.__asked`), await o.is(`document.querySelector('#popover [data-extra="photos"]').hidden`)], [true, true], '+ Photos, Upload from this computer');
  await b.ev(`(async () => { const c = document.createElement('canvas'); c.width = c.height = 60; c.getContext('2d').fillRect(0, 0, 60, 60); const f = new File([await new Promise((r) => c.toBlob(r, 'image/png'))], 'صورة 🌊.png', { type: 'image/png' }); const d = new DataTransfer(); d.items.add(f); document.querySelector('#popover form').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: d })); return 1; })()`);
  await b.waitFor(`document.querySelector('#popover .photo-grid .ph img')`, 6000).catch(() => { throw new Error('a photo dropped on a form without a photo field does not show'); });
  eq([(await fields())[3], (await chips())[0]], ['Photos and videos', 'People'], 'after a photo was dropped on it');
  // Songs, movies, series and games: a search box that looks like one, whichever keys are saved.
  await o.tap('#popover [data-reveal="media"]');
  eq(await b.ev(`[document.activeElement.placeholder, document.activeElement.getAttribute('aria-label')]`), ['Find a song, movie, series or game', 'Find a song, movie, series or game'], 'the box for songs, movies, series and games');
  // Meaning opens its list at once.
  await o.tap('#popover [data-reveal="meaning"]');
  eq(await b.ev(`(() => { const m = document.querySelector('#popover [data-color-menu]'); return [m.hidden, m.querySelector('[role="option"]').textContent.trim()]; })()`), [false, 'None'], '+ Meaning');
  await b.key('ArrowDown');
  await b.key('Enter');
  await o.set('title', 'With parts');
  await o.done();
  const codes = (await o.data()).colors;
  let e = (await o.named('With parts'))[0];
  eq([e.colorId, e.photos.length], [codes[0].id, 1], 'what was saved');
  // What is filled in stays in sight; the rest is behind the same few buttons.
  await o.edit(e.id);
  eq([await fields(), await chips()], [['Layer', 'When', 'Notes', 'Photos and videos', 'Meaning'], ['People', 'Place', 'More']], 'the same memory opened again');
  await b.key('Escape');
  await o.edit('kf_full');
  eq([(await fields()).slice(3), await o.is(`document.querySelector('#popover [data-add-chips]').hidden`), await chips()], [['Photos and videos', 'People', 'Place', 'Meaning', 'Songs, movies, series and games', 'Tags', 'Links', 'Linked memories'], false, ['More']], 'a memory with nearly everything');
  await o.tap('#popover [data-more]');
  eq(await chips(), ['Documents'], 'More on a memory with nearly everything');
  await o.shot('full');
  await b.key('Escape');
  // A country: its place is itself, and it has no meaning.
  const land = (await o.data()).events.find((x) => x.layerId === 'l_countries').id;
  await o.edit(land);
  await o.tap('#popover [data-more]');
  eq((await chips()).filter((x) => x === 'Place' || x === 'Meaning'), [], 'a country’s form');
  await b.key('Escape');

  // 15. Without a date: the hint, and the way there from the message.
  await o.add();
  eq(await o.text('#popover [data-when-hint]'), 'Not sure? Leave it empty. It waits in Unplaced until you remember.', 'the hint under the date');
  await o.set('sy', 2001);
  eq(await o.text('#popover [data-when-hint]'), '', 'the hint beside a year');
  await o.set('sy', '');
  await o.set('title', 'Learned to swim');
  await o.noToast();
  await o.done();
  eq(await o.toast(), '“Learned to swim” is waiting in UnplacedShow it', 'the message');
  await o.shot('waiting');
  await b.click('#toast button');
  await b.waitFor(`document.querySelector('#popover .lens-pop.unplaced')`, 3000).catch(() => { throw new Error('Show it does not open Unplaced'); });
  await sleep(100);
  const swim = (await o.named('Learned to swim'))[0].id;
  eq(await b.ev(`(() => { const li = document.activeElement.closest('li'); const l = li.closest('.list').getBoundingClientRect(); const r = li.getBoundingClientRect(); return [li.dataset.id, li.classList.contains('on'), r.top >= l.top - 1 && r.bottom <= l.bottom + 1]; })()`), [swim, true, true], 'the memory in Unplaced');
  await o.shot('found');
  await b.key('Escape');
  await b.ev(`(document.documentElement.setAttribute('data-theme', 'dark'), 1)`);
  await o.add();
  await o.shot('dark');
  await b.key('Escape');
  await b.setSize(760, 620);
  await o.edit('kf_full');
  await o.tap('#popover [data-more]');
  const fit = await b.ev(`(() => { const p = document.querySelector('#popover').getBoundingClientRect(); const d = document.querySelector('#popover [type="submit"]').getBoundingClientRect(); return p.left >= 0 && p.right <= innerWidth && d.bottom <= innerHeight; })()`);
  expect(fit, 'the form does not fit a small window');
  await o.shot('small');
});

// ---------- a colored dot says what it means (point 29) ----------
// A lane far down is only drawn once it is scrolled near (the line about a backup takes some of the height).
const reach = (b, id) => b.ev(`(async () => {
  const wrap = document.querySelector('#lanesWrap');
  wrap.scrollTop = 0;
  for (let i = 0; i < 60 && !document.querySelector('#lanes [data-ev="${id}"] .shape'); i++) {
    wrap.scrollTop += 80;
    await new Promise((r) => setTimeout(r, 60));
  }
  document.querySelector('#lanes [data-ev="${id}"] .shape').scrollIntoView({ block: 'center' });
  return 1;
})()`);
const meaning = check('meaning', async (b, o) => {
  const tip = () => b.ev(`(() => { const t = document.querySelector('.tooltip'); return t.hidden ? '' : [...t.children].map((x) => x.textContent.trim()).join('|'); })()`);
  const over = async (id) => {
    await b.hover({ x: 5, y: 5 });
    await b.ev(`(document.querySelector('#lanes [data-ev="${id}"] .shape').scrollIntoView({ block: 'center' }), 1)`);
    await b.hover(`#lanes [data-ev="${id}"] .shape`);
    await sleep(120);
    return tip();
  };
  const [code] = (await o.data()).colors.filter((c) => c.name === 'Milestone');
  await reach(b, 'kf_long');
  await o.shot('bar');
  expect(await o.is(`document.querySelector('#lanes [data-ev="kf_long"]').dataset.full`), 'the sample’s name and dates are not all on its bar');
  expect(new RegExp(`^A long one\\|.*1992.*2024.*\\|${code.name}$`).test(await over('kf_long')), `hovering a memory with a meaning says “${await tip()}”`);
  await o.shot('hover');
  expect(await o.is(`getComputedStyle(document.querySelector('.tooltip i')).backgroundColor !== 'rgba(0, 0, 0, 0)'`), 'its dot has no color there');
  // Without one, nothing more is said than before.
  await b.ev(`(__allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'kf_long').colorId = null; }), 1)`);
  await sleep(200);
  eq(await over('kf_long'), '', 'hovering a memory that says everything on its bar, without a meaning');
  // In the form and in the menus it is called Meaning.
  await o.edit('kf_long');
  await o.reveal('meaning');
  eq(await o.text('#popover .color-field > span'), 'Meaning', 'the field in the form');
  await b.key('Escape');
  await b.key('Escape');
  await b.ev(`(() => { const x = document.querySelector('#lanes [data-ev="kf_long"] .shape'); const r = x.getBoundingClientRect(); x.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 5 })); return 1; })()`);
  const items = await b.ev(`[...document.querySelectorAll('#ctxMenu [data-ci]')].map((x) => x.textContent.trim())`);
  expect(items.some((x) => /^Meaning/.test(x)) && !items.some((x) => /^Color/.test(x)), `the right-click menu: ${JSON.stringify(items)}`);
});

// ---------- "Add date" on a movie, series, song or game (point 36) ----------
const itemDate = check('itemdate', async (b, o) => {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const start = async (id) => (await o.data()).events.find((x) => x.id === id).start || '';
  for (const [id, words] of [['kf_film', 'When did you watch it?'], ['kf_song', 'When did you listen to it?'], ['kf_game', 'When did you play it?']]) {
    await o.edit(id);
    const s0 = await o.steps();
    await b.click('#popover [data-add-date]');
    await sleep(150);
    eq([await o.val('sy'), await o.val('sm'), await o.val('sd'), await start(id), await o.steps()], ['', '', '', '', s0], `Add date on ${id}`);
    eq([await o.text('#popover [data-dated] > span'), await o.text('#popover [data-date-hint]')], [words, 'Nothing is saved until you choose. A year is enough.'], `the question on ${id}`);
    expect(await o.is(`document.activeElement.name === 'sy'`), 'the cursor is not in the year');
    if (id === 'kf_film') await o.shot('ask');
    // Closed without an answer: nothing changed.
    await b.key('Escape');
    eq([await o.isOpen(), await start(id), await o.steps()], [false, '', s0], `${id} closed without a date`);
    // The × takes the boxes away again.
    await o.edit(id);
    await b.click('#popover [data-add-date]');
    await b.click('#popover [data-clear-date]');
    eq([await o.is(`document.querySelector('#popover [data-add-date-row]').hidden`), await start(id), await o.steps()], [false, '', s0], `× on ${id}`);
    await b.click('#popover [data-add-date]');
    await o.set('sy', 2019);
    await sleep(100);
    eq([await start(id), await o.text('#popover [data-date-hint]'), /\?$/.test(await o.text('#popover [data-dated] > span'))], ['2019', '', false], `a year alone on ${id}`);
    await b.click('#popover [data-today="s"], #popover [data-release]');
    await o.done();
    if (id !== 'kf_game') eq(await start(id), today, `Today on ${id}`);
  }
  // A status the same way.
  await o.edit('kf_status');
  const s0 = await o.steps();
  await b.click('#popover [data-st-date]');
  await sleep(100);
  eq([await b.ev(`[...document.querySelectorAll('#popover .st-row .yr, #popover .st-row select')].map((x) => x.value).join('')`), await start('kf_status'), await o.steps(), await o.text('#popover .st-row [data-date-hint]')], ['', '', s0, 'Nothing is saved until you choose. A year is enough.'], 'Add date on a status');
  await o.shot('status');
  await b.click('#popover .st-row [data-today]');
  await sleep(100);
  eq([await start('kf_status'), await o.text('#popover .st-row [data-date-hint]')], [today, ''], 'Today on a status');
});

// ---------- a birthday still to come (point 38) ----------
const birthday = check('birthday', async (b, o) => {
  const birth = async () => (await o.data()).settings.birth;
  const was = await birth();
  const NO = 'Your birthday needs to be today or earlier.';
  const settings = async () => {
    await o.press('#menu [data-act="settings"]');
    await b.waitFor(`document.querySelector('#modal [name="by"]')`, 4000);
    await sleep(100);
  };
  const next = new Date(Date.now() + 86400000);
  await settings();
  const born = async (y, m, d) => { await o.set('bm', m); await o.set('bd', d); await o.set('by', y); await sleep(100); };
  await born(2035, 3, 14);
  eq([await o.text('#modal [data-err="birth"]'), await birth(), await o.text('#modal [data-set-status]')], [NO, was, 'Not saved yet'], 'a birthday in 2035');
  await o.shot('settings');
  await born(next.getFullYear(), next.getMonth() + 1, next.getDate());
  eq([await o.text('#modal [data-err="birth"]'), await birth()], [NO, was], 'tomorrow as a birthday');
  // Today, this month and this year are fine: they have begun.
  const t = new Date();
  await born(t.getFullYear(), t.getMonth() + 1, t.getDate());
  eq([await o.text('#modal [data-err="birth"]'), (await birth()).slice(0, 4)], ['', String(t.getFullYear())], 'today as a birthday');
  await born(t.getFullYear(), '', '');
  eq([await o.text('#modal [data-err="birth"]'), await birth()], ['', String(t.getFullYear())], 'this year as a birthday');
  await born(1990, 5, 3);
  eq(await birth(), '1990-05-03', 'a birthday that is right');
  await b.key('Escape');
  await sleep(200);
  // The memory “I was born” moved to a day still to come: the birthday stays.
  await o.edit((await o.data()).events.find((x) => x.title === 'I was born').id);
  await o.set('sy', 2035);
  await o.done();
  eq(await birth(), '1990-05-03', 'the birthday after “I was born” went to 2035');
});

// ---------- the memory card: who and where, in place of the line (point 39) ----------
const card = check('cardpeople', async (b, o) => {
  const open = async (id) => { await b.ev(`(__allmylifeUndo.card('${id}'), 1)`); await sleep(400); };
  const top = () => b.ev(`(() => { const q = (s) => [...document.querySelectorAll('#popover .hero-text ' + s)].filter((x) => x.getClientRects().length).map((x) => x.textContent.trim()); return { line: document.querySelectorAll('#popover .card-span').length, who: q('[data-person]'), more: q('[data-who-more]'), place: q('[data-place]'), body: [...document.querySelectorAll('#popover .card-body [data-person]')].length, bodyPlace: document.querySelectorAll('#popover .card-body [data-place]').length }; })()`);
  const over = () => b.ev(`(() => { const T = [...document.querySelectorAll('#popover .hero-btn, #popover .peek-more, #popover .peek-thumb')].filter((x) => x.getClientRects().length).map((x) => x.getBoundingClientRect()); const W = [...document.querySelectorAll('#popover .card-with > *')].map((x) => x.getBoundingClientRect()); const c = document.querySelector('#popover .ev-card').getBoundingClientRect(); return W.some((w) => w.right > c.right || T.some((t) => t.left < w.right && t.right > w.left && t.top < w.bottom && t.bottom > w.top)); })()`);
  await open('kf_full');
  eq(await top(), { line: 0, who: ['Lennart Hoffmann', 'Zeina Haddad'], more: [], place: ['Lisbon, Portugal'], body: 0, bodyPlace: 0 }, 'a memory with two people and a place');
  expect(!(await over()), 'the people or the place lie under a button');
  await o.shot('two');
  // Its buttons are the ones it had.
  eq(await b.ev(`['data-del', 'data-zoom', 'data-edit'].map((x) => !!document.querySelector('#popover .card-actions [' + x + ']'))`), [true, true, true], 'the card’s buttons');
  await b.click('#popover .hero-text [data-person]');
  await sleep(200);
  expect(/Lennart Hoffmann/.test(await o.text('#filterBar')), 'a click on a name does not show their memories');
  await b.key('Escape');
  await open('kf_many');
  const many = await top();
  eq([many.who.length, many.more, many.body], [2, ['+5 more'], 7], 'a memory with seven people');
  expect(!(await over()), 'long names lie under a button');
  await o.shot('many');
  await b.click('#popover [data-who-more]');
  await sleep(600);
  expect(await o.is(`document.querySelector('#popover .card-stage').scrollTop > 40`), '+5 more does not go to the details');
  await open('kf_long');
  eq(await top(), { line: 0, who: [], more: [], place: [], body: 0, bodyPlace: 0 }, 'a memory without people or a place');
  await o.shot('none');
  await open('kf_spot');
  eq((await top()).place, ['Teta’s balcony, الأشرفية, a very long name for a place that goes on and on until it cannot fit'], 'a place that isn’t on the map');
  expect(!(await over()), 'a long place lies under a button');
  await b.click('#popover [data-place]');
  await b.waitFor(`document.querySelector('#mapWin .map-view')`, 4000).catch(() => { throw new Error('the place does not open the map'); });
});

// ---------- what the review of these points found (Astra and Sol, 29 Dec 2026) ----------
// Each fault on its own: the ones after it still run, and all that failed are named at the end.
function oneByOne(b, o) {
  const bad = [];
  const that = async (name, fn) => {
    try { await fn(); } catch (e) { bad.push(`${name}: ${e.message}`); }
    await b.ev(`(() => { const p = document.querySelector('#popover'); if (!p.hidden) { const a = p.querySelector('[data-ask-no]'); if (a) a.click(); } const x = document.querySelector('#popover:not([hidden]) [data-del]'); if (x && x.textContent === 'Discard') x.click(); else if (!p.hidden) (p.querySelector('[data-close]') || { click() {} }).click(); return 1; })()`);
    await sleep(150);
  };
  const last = async () => (await o.data()).events.slice(-1)[0];
  const type = async (sel, words) => { await b.ev(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); i.focus(); i.value = ${JSON.stringify(words)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`); await sleep(120); };
  const PIC = `(async () => { const c = document.createElement('canvas'); c.width = c.height = 60; const x = c.getContext('2d'); x.fillStyle = 'rgb(' + Math.floor(Math.random() * 255) + ',90,' + Math.floor(Math.random() * 255) + ')'; x.fillRect(0, 0, 60, 60); return new File([await new Promise((r) => c.toBlob(r, 'image/png'))], 'late.png', { type: 'image/png' }); })()`;
  // A picture that takes its time: the upload waits until window.__go().
  const slowPic = () => b.ev(`(async () => { const f = await ${PIC}; const real = window.__fetch || (window.__fetch = window.fetch); const gate = new Promise((r) => (window.__go = r)); window.fetch = async (u, ...a) => { if (/photo/.test(String(u.url || u)) && ((a[0] || {}).method || 'GET') !== 'GET') await gate; return real(u, ...a); }; const d = new DataTransfer(); d.items.add(f); document.querySelector('#popover form').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: d })); return 1; })()`);
  const arrives = async () => { await b.ev(`(window.__go(), window.fetch = window.__fetch, 1)`); await sleep(1500); };
  return { bad, that, last, type, slowPic, arrives };
}
const faults = check('formfaults', async (b, o) => {
  const { bad, that, last, type, slowPic, arrives } = oneByOne(b, o);
  await that('1 a name taken out while its photo is on the way', async () => {
    await o.add();
    await o.set('title', 'Boat trip');
    await sleep(600);
    const id = (await o.named('Boat trip'))[0].id;
    await slowPic();
    await o.set('title', '');
    await b.key('Escape');
    await arrives();
    const e = (await o.data()).events.find((x) => x.id === id);
    eq(e && [e.title, e.photos.length], ['Untitled memory', 1], 'the memory');
  });
  await that('19 a photo that comes after an empty form closed', async () => {
    const n = (await o.data()).events.length;
    await o.add();
    await slowPic();
    await o.noToast();
    await o.done();
    expect(!/nothing/i.test(await o.toast()), `it says “${await o.toast()}”`);
    await arrives();
    eq([(await o.data()).events.length, (await last()).photos.length], [n + 1, 1], 'the memory');
    eq(await o.toast(), '“Untitled memory” is waiting in UnplacedShow it', 'the message');
  });
  await that('2 Undo of a removed song with a tag still typed', async () => {
    await o.edit('kf_full');
    await b.ev(`(document.querySelector('#popover [data-media-list] .x').click(), 1)`);
    await sleep(200);
    await type('#popover [data-chips="tags"] input', 'balcony');
    await b.ev(`(document.querySelector('#toast button').click(), 1)`);
    await sleep(500);
    const e = (await o.data()).events.find((x) => x.id === 'kf_full');
    eq([e.songs, e.tags], [['kf_s'], ['summer', 'balcony']], 'the song and the tag');
  });
  await that('3 a question that is out of date', async () => {
    await o.add();
    await o.set('title', 'Sea front');
    await o.reveal('place');
    await type('#popover [data-place-field] input', 'Tripoli');
    await b.waitFor(`document.querySelectorAll('#popover [data-place-field] [data-i]').length > 2`, 8000);
    await b.ev(`(document.querySelector('#popover form').requestSubmit(), 1)`);
    await b.waitFor(`document.querySelector('#popover [data-ask]')`, 3000);
    await b.ev(`(() => { const x = [...document.querySelectorAll('#popover [data-place-field] [data-i]')].find((y) => /Lebanon|North/.test(y.textContent)) || document.querySelectorAll('#popover [data-place-field] [data-i]')[1]; window.__chose = x.querySelector('span').textContent.trim(); x.click(); return 1; })()`);
    await sleep(150);
    const pl = (await o.named('Sea front'))[0].place;
    expect(pl.lat != null && (await b.ev('window.__chose')).includes(pl.name.split(',')[0]), `the place chosen is not in the memory: ${JSON.stringify(pl)}`);
    expect(!(await o.is(`!!document.querySelector('#popover [data-ask]')`)), 'the old question is still there after another place was chosen');
  });
  await that('4 an end without a start', async () => {
    await o.add();
    await o.set('title', 'Lived abroad');
    await b.click('#popover [data-add-end]');
    await o.set('ey', 2020);
    await sleep(100);
    await b.click('#popover [type="submit"]');
    await sleep(150);
    expect(await o.isOpen() && /started/.test(await o.text('#popover .form-err')), `Done took it: “${await o.text('#popover .form-err')}”`);
    await o.noToast();
    await b.key('Escape');
    expect(/started/.test(await o.toast()), `leaving says “${await o.toast()}”`);
  });
  await that('5 a town of many when something else closes the form', async () => {
    await o.add();
    await o.set('title', 'Old harbour');
    await o.reveal('place');
    await type('#popover [data-place-field] input', 'Tripoli');
    await b.waitFor(`document.querySelectorAll('#popover [data-place-field] [data-i]').length > 2`, 8000);
    await b.ev(`(async () => { await __allmylifePrepareToClose(); return 1; })()`);
    const p = (await o.named('Old harbour'))[0].place;
    eq([p.name, p.lat], ['Tripoli', null], 'its place');
  });
  await that('6 only a meaning', async () => {
    await o.add();
    await b.click('#popover [data-more]');
    await o.tap('#popover [data-reveal="meaning"]');
    await b.key('ArrowDown');
    await b.key('Enter');
    const n = (await o.data()).events.length;
    await o.done();
    eq([(await o.data()).events.length, !!(await last()).colorId], [n + 1, true], 'the memory');
  });
  await that('7 Discard after a new person', async () => {
    for (const name of ['', 'Named']) {
      const n = (await o.data()).people.length;
      await o.add();
      if (name) await o.set('title', name);
      await o.reveal('people');
      await b.type('Quintessa Vale');
      await b.key('Enter');
      eq((await o.person('Quintessa Vale')).length, 1, 'the new person before Discard');
      await b.ev(`(document.querySelector('#popover [data-del]').click(), 1)`);
      await sleep(200);
      eq((await o.data()).people.length, n, `people after Discard${name && ' of a named one'}`);
    }
  });
  await that('8 empty date boxes, then a status', async () => {
    const mine = async () => (await o.data()).events.filter((e) => (e.titles || []).includes('kf_g'));
    await o.edit('kf_game');
    await b.click('#popover [data-add-date]');
    await b.ev(`(document.querySelector('#popover [data-st-add="playing"]').click(), 1)`);
    await sleep(200);
    eq((await mine()).map((e) => [e.id, e.status]), [['kf_game', 'playing']], 'the game');
  });
  await that('9 another “I was born”', async () => {
    const was = (await o.data()).settings.birth;
    await b.ev(`(__allmylifeUndo.change((d) => { d.events.push({ ...d.events.find((e) => e.id === 'kf_born'), id: 'kf_born2', start: '2035' }); }), 1)`);
    await o.edit('kf_born2');
    await o.set('sy', 2005);
    await o.done();
    eq((await o.data()).settings.birth, was, 'the birthday');
    // Its own, put right in the same visit, takes the birthday along.
    await o.edit('kf_born');
    await o.set('sy', 2035);
    await sleep(100);
    await o.set('sy', Number(was.slice(0, 4)) + 1);
    await o.done();
    eq((await o.data()).settings.birth, String(Number(was.slice(0, 4)) + 1) + was.slice(4), 'the birthday after a slip of the pen');
  });
  await that('12 Enter on a lone #', async () => {
    await o.edit('kf_plain');
    const was = (await o.data()).events.find((e) => e.id === 'kf_plain').tags;
    await o.reveal('tags').catch(() => {});
    await type('#popover [data-chips="tags"] input', '#');
    await b.key('Enter');
    eq((await o.data()).events.find((e) => e.id === 'kf_plain').tags, was, 'its tags');
    await type('#popover [data-chips="tags"] input', '');
  });
  await that('13 a long name with an emoji at the end', async () => {
    await o.edit('kf_plain');
    await o.reveal('people').catch(() => {});
    await type('#popover [data-chips="people"] input', `${'ع'.repeat(59)}🌊🌊`);
    await b.key('Enter');
    eq((await o.data()).people.slice(-1)[0].name, 'ع'.repeat(59), 'the name (without half an emoji)');
  });
  await that('14 a day that comes back after its date was taken away', async () => {
    await o.edit('kf_plain');
    await b.click('#popover [data-add-end]');
    await o.set('ed', 31);
    await o.set('em', 3);
    await o.set('ed', 31);
    await o.set('em', 4);
    await b.click('#popover [data-end-remove]');
    await b.click('#popover [data-add-end]');
    await o.set('em', 5);
    eq([await o.val('ed'), await o.is(`!!document.querySelector('#popover [data-day-note]:not([hidden])')`)], ['', false], 'the day');
  });
  await that('S3 a name changed, then taken out', async () => {
    await o.edit('kf_spot');
    await o.set('title', 'Lunch at Teta’s');
    await o.set('title', '');
    await b.key('Escape');
    eq((await o.data()).events.find((e) => e.id === 'kf_spot').title, 'Lunch at Teta’s', 'its name');
  });
  await that('17 the meaning it has already', async () => {
    const s0 = await o.steps();
    await reach(b, 'kf_long');
    await b.ev(`(() => { const x = document.querySelector('#lanes [data-ev="kf_long"] .shape'); const r = x.getBoundingClientRect(); x.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 5 })); return 1; })()`);
    await b.ev(`([...document.querySelectorAll('#ctxMenu [data-ci]')].find((x) => /^Meaning/.test(x.textContent.trim())).click(), 1)`);
    await sleep(100);
    await b.ev(`([...document.querySelectorAll('#ctxMenu button')].find((x) => x.textContent.trim() === 'Milestone').click(), 1)`);
    await sleep(100);
    eq(await o.steps(), s0, 'Undo steps');
  });
  await that('11 Tab out of the suggestions; the keyboard after a place; +5 more', async () => {
    await o.edit('kf_plain');
    await o.reveal('place').catch(() => {});
    await type('#popover [data-place-field] input', 'Beirut');
    await b.waitFor(`document.querySelector('#popover [data-place-field] [data-i]')`, 8000);
    await b.key('Tab');
    expect(await o.is(`document.activeElement !== document.body && !document.activeElement.matches('[data-i]')`), 'Tab goes into suggestions that are about to go');
    await b.ev(`(document.querySelector('#popover [data-place-field] input').focus(), 1)`);
    await sleep(200);
    await b.key('Enter');
    expect(await o.is(`!!document.activeElement.closest('[data-place-field]')`), 'choosing a place loses the keyboard');
    await b.key('Escape');
    await b.ev(`(__allmylifeUndo.card('kf_many'), 1)`);
    await sleep(400);
    await b.ev(`(document.querySelector('#popover [data-who-more]').focus(), document.activeElement.click(), 1)`);
    await sleep(100);
    expect(await o.is(`!!document.activeElement.closest('.card-body [data-person]')`), '+5 more leaves the keyboard behind');
    await b.key('Escape');
  });
  await that('S5 Settings: a wrong birthday leaves the one that was there', async () => {
    await b.ev(`(document.querySelector('#menu [data-act="settings"]').click(), 1)`);
    await b.waitFor(`document.querySelector('#modal [name="by"]')`, 4000);
    const was = (await o.data()).settings.birth;
    await o.set('bm', 11);
    await o.set('by', 2099);
    eq((await o.data()).settings.birth, was, 'the birthday');
    await b.key('Escape');
  });
  await that('10 Esc during the tour', async () => {
    await b.ev(`(__allmylifeTour.start(), 1)`);
    await b.waitFor(`__allmylifeTour.step === 'add'`, 4000);
    await sleep(400);
    await b.click('#addBtn');
    await b.waitFor(`document.querySelector('#popover form.ev-form')`, 4000).catch(async () => { throw new Error(await b.ev(`JSON.stringify([__allmylifeTour.step, document.querySelector('#modal').hidden, document.querySelector('#modal').textContent.slice(0, 80)])`)); });
    await sleep(300);
    await o.set('title', 'First day');
    await o.reveal('people');
    await type('#popover [data-chips="people"] input', 'Somebody New');
    await b.key('Escape');
    expect(await o.is(`!!document.querySelector('#popover [data-ask]')`), 'it does not ask');
    await b.key('Escape');
    expect(await o.isOpen() && !(await o.is(`!!document.querySelector('#popover [data-ask]')`)), 'Esc on the question does more than take it back');
  });
  expect(!bad.length, `\n      ${bad.join('\n      ')}`);
});

// ---------- what the second review found, of the corrections above ----------
const again = check('formagain', async (b, o) => {
  const { bad, that, last, type, slowPic, arrives } = oneByOne(b, o);
  const undoOnToast = async () => { await b.ev(`(document.querySelector('#toast button').click(), 1)`); await sleep(600); };
  const ev = async (id) => (await o.data()).events.find((x) => x.id === id);

  await that('1 Undo of a removed song from another opened form', async () => {
    await o.edit('kf_full');
    await b.ev(`(document.querySelector('#popover [data-media-list] .x').click(), 1)`);
    await sleep(200);
    await b.ev(`(__allmylifeUndo.close ? __allmylifeUndo.close() : document.querySelector('#popover [data-close]').click(), __allmylifeUndo.edit('kf_full'), 1)`);
    await type('#popover [data-chips="tags"] input', 'balcony');
    expect(/Removed/.test(await o.toast()), `the message went: “${await o.toast()}”`);
    await undoOnToast();
    const e = await ev('kf_full');
    eq([e.songs, e.tags], [['kf_s'], ['summer', 'balcony']], 'the song and the tag');
  });
  // The library holds its answer about a new photo until window.__free(ok).
  const holdLibrary = () => b.ev(`(() => { const real = window.__real || (window.__real = window.fetch); const gate = new Promise((r) => (window.__free = r)); window.__held = 0; window.fetch = async (u, ...a) => { if (/library\\/stage/.test(String(u.url || u))) { window.__held++; const ok = await gate; window.fetch = real; if (!ok) return new Response('{"error":"no"}', { status: 400, headers: { 'Content-Type': 'application/json' } }); } return real(u, ...a); }; return 1; })()`);
  const freeLibrary = async (ok) => { await b.ev(`(window.__free(${ok}), 1)`); await sleep(1500); };
  const dropPic = () => b.ev(`(async () => { const c = document.createElement('canvas'); c.width = c.height = 40; const x = c.getContext('2d'); x.fillStyle = 'rgb(' + Math.floor(Math.random() * 255) + ',9,' + Math.floor(Math.random() * 255) + ')'; x.fillRect(0, 0, 40, 40); const f = await new Promise((r) => c.toBlob((y) => r(new File([y], 'one.png', { type: 'image/png' })))); const dt = new DataTransfer(); dt.items.add(f); document.querySelector('#popover form').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); return 1; })()`);
  const withSong = () => b.ev(`(__allmylifeUndo.change((d) => { const e = d.events.find((x) => x.id === 'kf_full'); e.songs = ['kf_s']; if (!(d.songs || []).some((x) => x.id === 'kf_s')) d.songs = [...(d.songs || []), { id: 'kf_s', title: 'Slow Tide', artist: 'The Harbours', ids: {} }]; }), 1)`);
  const songOut = async () => { await b.ev(`(document.querySelector('#popover [data-media-list] .x').click(), 1)`); await sleep(200); expect(/Removed/.test(await o.toast()), 'no message about the removed song'); };
  await that('S2 Undo of a removed song while a photo is being put in the library', async () => {
    await withSong();
    await o.edit('kf_full');
    const had = (await ev('kf_full')).photos.length;
    await holdLibrary();
    await songOut();
    await b.ev(`(window.__undo = document.querySelector('#toast button'), 1)`);
    await dropPic();
    await b.waitFor('window.__held > 0', 5000);
    await b.ev('(window.__undo.click(), 1)');
    await sleep(100);
    await freeLibrary(true);
    const e = await ev('kf_full');
    eq([e.songs, e.photos.length], [['kf_s'], had + 1], 'the song and the photo');
  });
  await that('S2c a form opened while Undo waits', async () => {
    await withSong();
    await o.edit('kf_full');
    await holdLibrary();
    await songOut();
    await b.ev(`(window.__undo = document.querySelector('#toast button'), 1)`);
    await dropPic();
    await b.waitFor('window.__held > 0', 5000);
    await b.ev('(window.__undo.click(), 1)');
    await o.edit('kf_plain');
    await o.leave('people', 'Ottoline');
    await freeLibrary(true);
    eq([await b.ev(`(document.querySelector('#popover [data-chips="people"] input') || {}).value`), (await o.person('Ottoline')).length], ['Ottoline', 0], 'what stands in the other form, and people');
    await b.ev(`(() => { const i = document.querySelector('#popover [data-chips="people"] input'); if (i) { i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); } return 1; })()`);
  });
  await that('2 an end without a start, then a status', async () => {
    const mine = async () => (await o.data()).events.filter((e) => (e.titles || []).includes('kf_g')).map((e) => [e.start, e.end || '', e.status || '']);
    await b.ev(`(__allmylifeUndo.change((d) => { Object.assign(d.events.find((e) => e.id === 'kf_game'), { start: '2016', end: '2018' }); }), 1)`);
    await o.edit('kf_game');
    await o.set('sy', '');
    await b.ev(`(document.querySelector('#popover [data-st-add="playing"]').click(), 1)`);
    await sleep(200);
    eq([await mine(), await o.val('ey')], [[['2016', '2018', '']], '2018'], 'the game and the end typed');
    expect(/started/.test(await o.text('#popover .form-err')), `the form says “${await o.text('#popover .form-err')}”`);
    await o.set('sy', 2016);
    await b.key('Escape');
  });
  await that('4 a name that only differs after 60 characters', async () => {
    const name = 'Maria del Carmen Fernandez de la Vega y Santiago de Compostel'.slice(0, 60);
    await b.ev(`(__allmylifeUndo.change((d) => { d.people.push({ id: 'kf_60', name: ${JSON.stringify(name)} }); }), 1)`);
    await o.edit('kf_plain');
    await o.reveal('people').catch(() => {});
    const words = async (w) => { await b.ev(`(document.querySelector('#popover [data-chips="people"] input').focus(), document.querySelector('#popover [data-chips="people"] input').select(), document.execCommand('insertText', false, ${JSON.stringify(w)}), 1)`); await sleep(150); };
    const had = (await ev('kf_plain')).people || [];
    await words(`${name} Junior`);
    await b.key('Enter');
    eq((await ev('kf_plain')).people || [], had, 'people after Enter');
    await o.done();
    expect(/60 letters/.test(await o.ask()) && !(await ev('kf_plain')).people?.includes('kf_60'), `Done says “${await o.ask()}”`);
    await words('');
  });
  await that('5 a name that was saved, then taken out without leaving the box', async () => {
    const name = (id) => ev(id).then((e) => e.title);
    const words = async (value, how) => { await b.ev(`(() => { const i = document.querySelector('#popover [name="title"]'); i.focus(); i.value = ${JSON.stringify(value)}; i.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: '${how}' })); return 1; })()`); await sleep(600); };
    await o.edit('kf_spot');
    await words('Lunch at Teta’s', 'insertText');
    await words('', 'deleteContentBackward');
    await b.key('Escape');
    eq(await name('kf_spot'), 'Lunch at Teta’s', 'its new name');
    // Taken out letter by letter, with a rest halfway: the whole name, not the half.
    await o.edit('kf_spot');
    await words('Lunch', 'deleteContentBackward');
    await words('', 'deleteContentBackward');
    await b.key('Escape');
    eq(await name('kf_spot'), 'Lunch at Teta’s', 'its name after half of it was taken out');
    // Made shorter on purpose: once the box is left, that is its name.
    await o.edit('kf_spot');
    await words('Lunch', 'deleteContentBackward');
    await b.ev(`(document.querySelector('#popover [name="title"]').dispatchEvent(new Event('change', { bubbles: true })), 1)`);
    await words('', 'deleteContentBackward');
    await b.key('Escape');
    eq(await name('kf_spot'), 'Lunch', 'its shorter name');
  });
  await that('6 a wrong date and a photo on its way', async () => {
    await o.add();
    await b.click('#popover [data-add-end]');
    await o.set('ey', 2020);
    await slowPic();
    await o.noToast();
    await b.key('Escape');
    await arrives();
    expect(/without the date you typed.*Unplaced.*started/.test(await o.toast()), `it says “${await o.toast()}”`);
    eq((await last()).photos.length, 1, 'photos of the new memory');
  });
  await that('7 a new person taken out again, and nothing else', async () => {
    const n = (await o.data()).people.length;
    await o.add();
    await o.reveal('people');
    await b.type('Quintessa Vale');
    await b.key('Enter');
    eq((await o.person('Quintessa Vale')).length, 1, 'the new person');
    await b.key('Backspace');
    await b.key('Escape');
    if (await o.isOpen()) await b.key('Escape');
    eq((await o.data()).people.length, n, 'people afterwards');
  });
  await that('7b the same, with a photo on its way that never comes', async () => {
    const n = (await o.data()).people.length;
    await o.add();
    await o.reveal('people');
    await b.type('Quintessa Vale');
    await b.key('Enter');
    await b.key('Backspace');
    await slowPic();
    await b.key('Escape');
    if (await o.isOpen()) await b.key('Escape');
    await b.ev(`(window.fetch = async () => new Response('{}', { status: 500 }), window.__go(), 1)`);
    await sleep(800);
    await b.ev('(window.fetch = window.__fetch, 1)');
    eq((await o.data()).people.length, n, 'people afterwards');
  });
  await that('2b an end year, then “Still going on”, then a status', async () => {
    const mine = async () => (await o.data()).events.filter((e) => (e.titles || []).includes('kf_g')).map((e) => [e.start, e.end || '', e.status || '']);
    await b.ev(`(__allmylifeUndo.change((d) => { Object.assign(d.events.find((e) => e.id === 'kf_game'), { start: '', end: '' }); }), 1)`);
    await o.edit('kf_game');
    await b.click('#popover [data-add-date]');
    await b.click('#popover [data-add-end]');
    await o.set('ey', 2018);
    await b.ev(`(document.querySelector('#popover [name="ongoing"]').click(), 1)`);
    await b.ev(`(document.querySelector('#popover [data-st-add="playing"]').click(), 1)`);
    await sleep(200);
    eq(await mine(), [['', '', 'playing']], 'the game');
    await b.key('Escape');
  });
  await that('8 a comma answers the question too', async () => {
    await o.add();
    await o.set('title', 'Comma');
    await o.leave('people', 'Len');
    await o.done();
    expect(/Add Len/.test(await o.ask()), `no question: “${await o.ask()}”`);
    await b.ev(`(document.querySelector('#popover [data-chips="people"] input').focus(), 1)`);
    await sleep(80);
    await b.key('ArrowDown');
    await b.key(',');
    await sleep(80);
    eq([await o.ask(), (await o.named('Comma'))[0].people], ['', ['kf_len']], 'the question and the people');
  });
  await that('10 the arrows in a long list', async () => {
    await b.ev(`(__allmylifeUndo.change((d) => { for (let i = 0; i < 9; i++) d.people.push({ id: 'kf_z' + i, name: 'Yolanda ' + 'ABCDEFGHI'[i] }); }), 1)`);
    await o.edit('kf_plain');
    await o.reveal('people').catch(() => {});
    await b.ev(`(document.querySelector('#popover [data-chips="people"] input').focus(), 1)`);
    await b.type('Yola');
    for (let i = 0; i < 8; i++) await b.key('ArrowDown');
    expect(await o.is(`(() => { const l = document.querySelector('#popover [data-chips="people"] .chip-sug'); const r = l.querySelector('.hi').getBoundingClientRect(); const x = l.getBoundingClientRect(); return l.scrollHeight > l.clientHeight && r.bottom <= x.bottom + 1 && r.top >= x.top - 1; })()`), 'the marked name is out of sight');
    // In a low window the form itself scrolls too, under its foot.
    await b.setSize(1400, 460);
    await sleep(300);
    await b.ev(`(() => { const p = document.querySelector('#popover'); const i = p.querySelector('[data-chips="people"] input'); const foot = p.querySelector('.pop-actions').getBoundingClientRect(); i.focus(); p.scrollTop += i.getBoundingClientRect().bottom - foot.top + 6; return 1; })()`);
    await b.key('ArrowUp');
    await b.key('ArrowDown');
    await sleep(80);
    const at = await b.ev(`(() => { const h = document.querySelector('#popover [data-chips="people"] .hi'); const r = h.getBoundingClientRect(); const e = document.elementFromPoint(r.left + 20, r.top + r.height / 2); return [h.textContent.slice(0, 9), !!e && h.contains(e)]; })()`);
    await b.setSize(1400, 900);
    eq([at[0].startsWith('Yolanda'), at[1]], [true, true], 'the marked name can be seen in a low window');
    await b.ev(`(() => { const i = document.querySelector('#popover [data-chips="people"] input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
  });
  await that('11 the × of a movie’s end date', async () => {
    await o.edit('kf_movie');
    await b.click('#popover [data-add-end]');
    await b.ev(`(document.querySelector('#popover [data-end-remove]').focus(), document.activeElement.click(), 1)`);
    await sleep(80);
    expect(await o.is(`document.activeElement.matches('[data-add-end]')`), `the keyboard is on ${await b.ev('document.activeElement.tagName')}`);
  });
  await that('12 a photo day that never had a name', async () => {
    await b.ev(`(__allmylifeUndo.change((d) => { const l = d.layers.find((x) => x.kind === 'moment' && !x.places).id; d.events.push({ id: 'kf_day', layerId: l, title: 'Untitled', start: '2011-05-05', photosDay: true, posts: [] }); }), 1)`);
    await o.edit('kf_day');
    eq([await o.text('#popover .pop-head h3'), await o.val('title')], ['Edit day', ''], 'the form of the day');
    await o.set('notes', 'A quiet day');
    await o.noToast();
    await b.key('Escape');
    eq([await o.isOpen(), (await ev('kf_day')).notes], [false, 'A quiet day'], 'the form, and the note');
    expect(!/kept its name/.test(await o.toast()), `it says “${await o.toast()}”`);
  });
  await that('3 a first birthday that is put wrong', async () => {
    const born = async () => (await o.data()).events.filter((e) => e.title === 'I was born').map((e) => e.start);
    const settings = async () => {
      await b.ev(`(document.querySelector('#menu [data-act="settings"]').click(), 1)`);
      await b.waitFor(`document.querySelector('#modal [name="by"]')`, 4000);
    };
    await b.ev(`(__allmylifeUndo.change((d) => { d.settings.birth = ''; d.events = d.events.filter((e) => e.title !== 'I was born'); }), 1)`);
    await settings();
    await o.set('by', 1990);
    await sleep(1000);
    eq(await born(), ['1990'], '“I was born” with a good year');
    await o.set('by', 2099);
    await sleep(1000);
    eq([(await o.data()).settings.birth, await born()], ['', []], 'the birthday and “I was born”');
    await o.set('by', 1991);
    await sleep(1000);
    await b.key('Escape');
    eq([(await o.data()).settings.birth, await born()], ['1991', ['1991']], 'the birthday put right');
    // One that was there with another date gets that date back.
    await b.ev(`(__allmylifeUndo.change((d) => { d.settings.birth = ''; d.events.find((e) => e.title === 'I was born').start = '1985-02'; }), 1)`);
    await settings();
    await o.set('by', 1990);
    await sleep(1000);
    await o.set('by', 2099);
    await sleep(1000);
    await b.key('Escape');
    eq([(await o.data()).settings.birth, await born()], ['', ['1985-02']], 'the birthday and an older “I was born”');
  });
  await that('S2b Ctrl+Z and Undo of the same song, while the library is busy', async () => {
    await withSong();
    await o.edit('kf_spot');
    await o.set('notes', 'The step before');
    await o.done();
    await o.edit('kf_full');
    await holdLibrary();
    await songOut();
    await b.ev(`(window.__undo = document.querySelector('#toast button'), 1)`);
    await dropPic();
    await b.waitFor('window.__held > 0', 5000);
    await b.key('Escape');
    await b.key('z', { ctrl: true });
    await b.ev('(window.__undo.click(), 1)');
    await freeLibrary(false);
    eq([(await ev('kf_full')).songs, (await ev('kf_spot')).notes], [['kf_s'], 'The step before'], 'the song and the step before');
  });
  expect(!bad.length, `${bad.length} still wrong:\n      ${bad.join('\n      ')}`);
});

module.exports = { enter, left, days, named, look, meaning, itemDate, birthday, card, faults, again };
