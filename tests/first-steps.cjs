/*
 * First steps and sharing, from the UX review of 29 Dec 2026 (docs/ARCHITECTURE.md, "First steps and sharing").
 *   npm test -- --only example      Explore an example: from the welcome and back, and nothing of one's own is changed by it
 *   npm test -- --only questions    A few easy questions: the first memories, one answer at a time; nothing typed is lost
 *   npm test -- --only keepsake     A keepsake to share: what is in the picture, and that what is private stays out of it
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { tools } = require('./safekeeping.cjs');
const { sleep } = require('./browser.cjs');
const J = JSON.stringify;
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const eq = (got, want, what) => expect(J(got) === J(want), `${what}: ${J(got)} instead of ${J(want)}`);
const wipe = (d) => fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
// Everything in a memories folder, byte for byte.
const bytes = (dir) => {
  const out = {};
  for (const f of fs.readdirSync(dir, { recursive: true }).map(String).sort()) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isFile()) out[f] = require('crypto').createHash('sha1').update(fs.readFileSync(p)).digest('hex');
  }
  return out;
};
// A browser on a folder of its own (life: what is in it; without one, a first start).
async function onFolder(name, life, shots, fn, photos = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `allmylife-${name}-`));
  if (photos.length) fs.mkdirSync(path.join(dir, 'photos'));
  for (const f of photos) fs.copyFileSync(path.join(__dirname, '..', 'public', 'example', f), path.join(dir, 'photos', f));
  if (life) fs.writeFileSync(path.join(dir, 'allmylife.json'), J(life));
  const b = await require('./browser.cjs').open({ dataDir: dir, width: 1400, height: 900 });
  try {
    await fn(b, tools(b, shots, name), dir);
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 400)}`);
  } finally {
    await b.close();
    wipe(dir);
  }
}
const demo = () => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'demo', 'demo-timeline.json'), 'utf8'));
const typeIn = (b, sel, values) => b.ev(`(() => { const f = document.querySelector(${J(sel)}); for (const [n, v] of ${J(Object.entries(values))}) { f.elements[n].value = v; for (const t of ['input', 'change']) f.elements[n].dispatchEvent(new Event(t, { bubbles: true })); } return 1; })()`);
const kept = (b) => b.ev(`JSON.stringify(Object.entries(localStorage).sort())`);
const toMaya = (o) => o.until(`location.search === '?example' && !!window.__allmylifeUndo && document.querySelectorAll('#lanes [data-ev]').length > 5`, 'the example didn’t open', 12000);

// ── I7
async function example({ shots } = {}) {
  await onFolder('example', null, shots, async (b, o, dir) => {
    const welcome = () => o.until(`!!window.__allmylifeUndo && location.search === '' && !document.querySelector('#modal').hidden && /Welcome to AllMyLife/.test(document.querySelector('#modalCard').textContent)`, 'no welcome', 12000);
    await welcome();
    await o.until(`document.querySelector('#savePill').classList.contains('saved') && !!__allmylifeUndo.data().settings.seenVersion`, 'the first start is saved');
    expect(/Want to look around first\? ?Explore an example ?Used AllMyLife before\? Restore from backup…$/.test(await o.modal()), `the welcome: ${await o.modal()}`);
    await typeIn(b, '#modalCard form', { name: 'زينب 🌊', by: '1990', bm: '3' });
    await o.shot('welcome');
    await b.ev(`(localStorage.setItem('allmylife.mine', 'stays'), __allmylifeUndo.save().then(() => new Promise((r) => setTimeout(() => r(1), 800))))`); // (the first start's own writing is over)
    const [files, stored] = [bytes(dir), await kept(b)];
    await b.click('#modalCard [data-example]');
    await toMaya(o);
    await sleep(500);
    await o.shot('open');
    eq(await o.text('#exampleBar'), 'Maya’s life, an example Look around. Nothing here is saved. Start my own', 'the bar');
    eq((await o.data()).events.length, 84, 'its memories');
    expect(await o.is(`document.querySelector('#modal').hidden && document.querySelector('#backupRemind').hidden && document.querySelector('#saveBanner').hidden && !document.querySelector('#savePill').offsetParent && document.querySelector('#toast').hidden`), 'something else is said at the start');
    eq(await o.steps(), 0, 'Undo at the start');
    // Its pictures are there.
    eq(await b.ev(`Promise.all(__allmylifeUndo.data().events.flatMap((e) => e.photos || []).map((p) => new Promise((r) => { const i = new Image(); i.onload = () => r(1); i.onerror = () => r(p.file); i.src = 'example/' + p.file; }))).then((x) => x.filter((y) => y !== 1))`), [], 'pictures that are missing');
    expect(await b.ev(`[...document.querySelectorAll('#lanes image')].every((i) => /^example\\//.test(i.getAttribute('href')))`) && await b.ev(`document.querySelectorAll('#lanes image').length > 2`), 'the pictures on the timeline');
    // Trying things out works, Undo too.
    await b.key('n');
    await o.until(`document.querySelector('#popover form.ev-form')`, 'the form');
    await b.ev(`(() => { const t = document.querySelector('.ev-form [name="title"]'); t.value = 'Tried it'; t.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await b.key('Escape');
    await b.ev(`(__allmylifeUndo.change((d) => { d.events[0].title = 'Changed'; d.settings.theme = 'dark'; }), 1)`);
    await b.ev(`(__allmylifeUndo.change((d) => { d.settings.theme = 'auto'; }), 1)`);
    await b.ev(`__allmylifeUndo.save().then(() => 1)`);
    // Doors that belong to a timeline of one's own say so, and open nothing.
    const doors = [`document.querySelector('#menu [data-act="settings"]').click()`, `document.querySelector('#menu [data-act="export"]').click()`, `document.querySelector('#menu [data-act="social"]').click()`, `document.querySelector('#menu [data-act="photos"]').click()`, `LLListUI.open('')`,
      `(() => { const t = new DataTransfer(); t.items.add(new File(['x'], 'صورة 🌅.jpg', { type: 'image/jpeg' })); const i = document.querySelector('#photoImportFile'); i.files = t.files; i.dispatchEvent(new Event('change')); })()`,
      `(() => { const t = new DataTransfer(); t.items.add(new File(['x'], 'backup.zip')); const i = document.querySelector('#importFile'); i.files = t.files; i.dispatchEvent(new Event('change')); })()`];
    for (const js of doors) {
      await b.ev(`(document.querySelector('#toast').hidden = true, 1)`);
      await b.ev(`(${js}, 1)`);
      await o.until(`!document.querySelector('#toast').hidden && document.querySelector('#toast span').textContent === 'This is an example. Start your own timeline first.'`, `no word from ${js}`);
      expect(await o.is(`document.querySelector('#modal').hidden && document.querySelector('#photosWin').hidden`), `${js} opened something`);
    }
    await o.shot('door');
    // Her photos, her map, her people and her library open as they would in one's own.
    for (const [btn, seen] of [['#photosBtn', `document.querySelectorAll('#photosWin img').length > 2`], ['#mapBtn', `/Lisbon/.test(document.querySelector('#mapWin, .map-win').textContent)`], ['#peopleBtn', `/Chidinma/.test(document.querySelector('#peopleWin').textContent)`], ['#libraryBtn', `/Saffron/.test(document.querySelector('#libPanel').textContent)`]]) {
      await o.press(btn);
      await o.until(seen, `${btn} shows nothing`);
      await o.shot(btn.slice(1));
    }
    await b.click('[data-area="time"]');
    // Nor is what the browser keeps of one's own timeline read.
    eq(await b.ev(`[localStorage.getItem('allmylife.mine'), localStorage.getItem('allmylife.welcome')]`), [null, null], 'what can be read of one’s own');
    // Every way to write is closed.
    eq(await b.ev(`(async () => { const no = []; for (const [u, o] of [['api/data', { method: 'PUT', body: '{}' }], ['api/data', {}], ['api/history', { method: 'PUT', body: '{}' }], ['api/library', {}], ['example/life.json', { method: 'PUT' }], ['https://example.com/', {}]]) no.push(await fetch(u, o).then(() => u, () => 0)); localStorage.setItem('allmylife.x', '1'); localStorage.removeItem('allmylife.mine'); localStorage.clear(); sessionStorage.setItem('x', '1'); return [no, sessionStorage.getItem('x')]; })()`), [[0, 0, 0, 0, 0, 0], null], 'what can still be written');
    // Closing asks nothing and keeps nothing.
    eq(await b.ev(`__allmylifePrepareToClose()`), true, 'closing the app');
    eq(await b.ev(`(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })()`), false, 'closing the page');
    // Something was changed: asked first; and no is no.
    await b.click('#exampleBar button');
    await o.asks(/^Start your own timeline\? ?What you added or changed in the example isn’t kept\. ?Cancel ?Start my own$/, 'leaving after a change');
    await b.key('Escape');
    expect(await o.is(`location.search === '?example'`), 'a no left the example');
    await b.click('#exampleBar button');
    await o.asks(/^Start your own/, 'again');
    await b.click('#modalCard [data-yes]');
    await welcome();
    eq(await b.ev(`['name', 'by', 'bm'].map((n) => document.querySelector('#modalCard [name="' + n + '"]').value)`), ['زينب 🌊', '1990', '3'], 'what was typed');
    eq([bytes(dir), await kept(b)], [files, stored], 'the memories folder and the browser’s storage');
    // Once more, with nothing changed: no question; and then a timeline of one's own.
    await b.click('#modalCard [data-example]');
    await toMaya(o);
    await b.click('#exampleBar button');
    await welcome();
    await b.click('#modalCard button[type="submit"]');
    await o.until(`document.querySelector('#modal').hidden && document.querySelector('#exampleBar').hidden && __allmylifeUndo.data().events.length === 1`, 'the timeline of one’s own');
    eq((await o.data()).settings.name, 'زينب 🌊', 'the name');
    await b.ev(`__allmylifeUndo.save().then(() => 1)`);
    await b.reload();
    await o.until(`!!window.__allmylifeUndo && document.querySelector('#modal').hidden`, 'a second start');
    eq(JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8')).events.map((e) => e.title), ['I was born'], 'what is saved');
  });
  // Someone with a life of their own who opens its address: nothing of it is read, and nothing changes.
  const mine = demo();
  mine.settings.tourDone = true;
  mine.settings.seenVersion = require('../package.json').version;
  mine.events = mine.events.slice(0, 12).map((e) => ({ ...e, title: `Mine ${e.id}` }));
  await onFolder('example-mine', mine, null, async (b, o, dir) => {
    await o.until(`!!window.__allmylifeUndo && __allmylifeUndo.data().events.length === 12`, 'the life', 12000);
    await b.ev(`__allmylifeUndo.change((d) => { d.events[0].title = 'Mine, changed'; }), __allmylifeUndo.save().then(() => 1)`);
    const [files, stored] = [bytes(dir), await kept(b)];
    await b.ev(`(location.href = '?example', 1)`);
    await toMaya(o);
    expect(!/Mine/.test(J(await o.data())), 'one’s own memories are in the example');
    await b.ev(`(__allmylifeUndo.change((d) => { d.events = []; }), __allmylifeUndo.save().then(() => 1))`);
    await b.ev(`(location.href = './', 1)`);
    await o.until(`location.search === '' && !!window.__allmylifeUndo && __allmylifeUndo.data().events.length === 12`, 'the life, afterwards', 12000);
    eq([bytes(dir), await kept(b)], [files, stored], 'the memories folder and the browser’s storage');
  });
  // The desktop's bridge (updates, backups, folders) isn't there for the example.
  const preload = fs.readFileSync(path.join(__dirname, '..', 'electron', 'preload.cjs'), 'utf8');
  const given = (search) => {
    const got = [];
    new Function('require', 'location', preload)(() => ({ contextBridge: { exposeInMainWorld: (n) => got.push(n) }, ipcRenderer: {}, webUtils: {} }), { search });
    return got;
  };
  eq([given(''), given('?example')], [['allmylifeDesktop'], []], 'the desktop’s bridge');
}

// ── I3
async function questions({ shots } = {}) {
  await onFolder('questions', null, shots, async (b, o, dir) => {
    await o.until(`!!window.__allmylifeUndo && !document.querySelector('#modal').hidden`, 'no welcome', 12000);
    await b.click('#modalCard button[type="submit"]');
    await b.ev(`(__allmylifeTour.stop(), 1)`);
    await sleep(700);
    await b.ev(`(__allmylifeTour.stop(), 1)`);
    const ask = () => b.ev(`[(document.querySelector('.qs small') || {}).textContent, (document.querySelector('.qs h2') || {}).textContent, (document.querySelector('.qs-on .tag') || {}).textContent]`);
    const answer = async (v) => { await typeIn(b, '#modalCard form', v); await b.click('.qs [type="submit"]'); await sleep(60); };
    const err = () => o.text('.qs .form-err');
    const all = async () => (await o.data()).events.map((e) => [e.title, e.start, e.end, e.ongoing]);
    const open = async () => {
      await b.click('#exploreBtn');
      await o.press('#ctxMenu [data-ctx="quiz"]');
      await o.until(`!!document.querySelector('.qs-what')`, 'the questions didn’t open');
    };
    // Offered under the layers of an empty timeline, and under Explore.
    await o.until(`!document.querySelector('#quizHint').hidden`, 'nothing is offered on an empty timeline');
    await o.shot('offered');
    await b.click('#quizHint button');
    eq(await ask(), ['1 of 6', 'Where did you grow up?', 'Home'], 'the first question');
    eq(await b.ev(`document.activeElement.name`), 'what', 'the keyboard');
    // Closed with one good year and one that can't be right: the good one is kept. The line it was opened from has gone: the keyboard goes to Explore.
    await typeIn(b, '#modalCard form', { what: 'Half a date', from: '1990', until: '20' });
    await b.key('Escape');
    await o.until(`document.querySelector('#modal').hidden`, 'Esc');
    eq((await all()).pop(), ['Half a date', '1990', '', false], 'the year that was right');
    expect(/^Saved “Half a date” without the year it ended\./.test(await o.toast()), `what is said: ${await o.toast()}`);
    await o.until(`document.activeElement.id === 'exploreBtn'`, 'the keyboard isn’t on Explore afterwards');
    await o.undo();
    await o.until(`!document.querySelector('#quizHint').hidden`, 'offered again');
    await b.click('#quizHint button');
    await b.click('.qs [type="submit"]');
    eq(await err(), 'Type your answer first, or skip this question.', 'no answer');
    for (const [from, until, says] of [['19', '', /four digits/], ['الف', '', /four digits/], ['2999', '', /^2999 hasn’t come yet/], ['1999', '1990', /^1990 is before 1999/], ['', '1990', /year it began too/]]) {
      await answer({ what: 'بيت العائلة في عبادان 🏡', from, until });
      expect(says.test(await err()), `${from}–${until}: ${await err()}`);
      eq(await b.ev(`document.querySelector('.qs [name="what"]').value`), 'بيت العائلة في عبادان 🏡', 'what was typed');
    }
    await o.shot('wrong');
    eq((await o.data()).events.length, 0, 'memories so far');
    await answer({ what: 'بيت العائلة في عبادان 🏡', from: '١٩٩٠', until: '2008' });
    eq(await ask(), ['2 of 6', 'Which school did you go to?', 'Education'], 'the second');
    await o.shot('second');
    await b.setSize(390, 844);
    expect(await b.ev(`(() => { const c = document.querySelector('#modalCard').getBoundingClientRect(); return [...document.querySelectorAll('.qs input, .qs button')].every((x) => x.getBoundingClientRect().right <= c.right - 8); })()`), 'something sticks out of the window on a phone');
    await b.setSize(1400, 900);
    await answer({ what: 'Queen’s College Ibadan', from: '2001', until: '' });
    eq(await ask(), ['3 of 6', 'What was your first job?', 'Work'], 'the third');
    expect(!(await o.data()).layers.some((l) => l.name === 'Work'), 'the Work layer is there before it is needed');
    await answer({ what: 'x'.repeat(200), from: '', until: '' });
    eq((await o.data()).layers.map((l) => l.name), ['Country', 'Home', 'Relationships', 'Education', 'Work', 'Health', 'Events'], 'the layers');
    eq((await ask())[1], 'Who is your oldest friend?', 'the fourth');
    eq(await b.ev(`document.querySelectorAll('.qs-years input').length`), 1, 'its years');
    await answer({ what: '  Chidinma   Ö. ', from: '2001' });
    const friend = await o.data();
    eq(friend.people.map((p) => [p.name, p.rel, p.met]), [['Chidinma Ö.', 'friend', '2001']], 'the friend');
    eq(friend.events[3].people, [friend.people[0].id], 'in the memory');
    // Skip drops what is typed.
    await typeIn(b, '#modalCard form', { what: 'Dropped' });
    await b.click('.qs [data-skip]');
    eq((await ask())[0], '6 of 6', 'after Skip');
    await answer({ what: 'Night train to Marrakesh', from: '' });
    await o.until(`!!document.querySelector('.qs-list')`, 'no last page');
    await o.shot('done');
    eq(await b.ev(`[...document.querySelectorAll('.qs-list small')].map((x) => x.textContent)`), ['1990 – 2008', '2001', 'No year yet', '2001 – now', 'No year yet'], 'the last page');
    eq(await all(), [['بيت العائلة في عبادان 🏡', '1990', '2008', false], ['Queen’s College Ibadan', '2001', '', false], ['x'.repeat(200), '', '', false], ['Chidinma Ö.', '2001', '', true], ['Night train to Marrakesh', '', '', false]], 'the memories');
    eq(await o.steps(), 5 + (await b.ev(`__allmylifeUndo.labels().filter((l) => !/^Add “/.test(l)).length`)), 'Undo steps');
    await b.click('.qs-list [data-quiz-ev]');
    await o.until(`!!document.querySelector('#popover form.ev-form') && document.querySelector('#modal').hidden`, 'a memory of the last page');
    await b.key('Escape');
    expect(await o.is(`document.querySelector('#quizHint').hidden`), 'still offered under the layers');
    // Undo takes one answer at a time.
    await o.undo();
    eq((await o.data()).events.length, 4, 'after one Undo');
    // Again: only what has no answer yet. Every way out keeps what is typed.
    await open();
    eq(await ask(), ['1 of 2', 'Where do you live now?', 'Home'], 'the questions left');
    await typeIn(b, '#modalCard form', { what: 'By the river', from: '19' });
    await b.key('Escape');
    await o.until(`document.querySelector('#modal').hidden`, 'Esc');
    eq((await all()).pop(), ['By the river', '', '', false], 'Esc keeps the answer');
    expect(/^Saved “By the river” without the year you typed\. It’s waiting in Unplaced\./.test(await o.toast()), `what is said: ${await o.toast()}`);
    for (const [what, out] of [['the ×', () => b.click('.qs .x')], ['a click beside it', () => b.ev(`(document.querySelector('#modal').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })), 1)`)], ['another window in its place', () => b.ev(`(__allmylifeUndo.ask(), 1)`)], ['closing the app', () => b.ev(`__allmylifePrepareToClose()`)]]) {
      await o.undo();
      await open();
      await typeIn(b, '#modalCard form', { what: `Out by ${what}`, from: '2020' });
      await out();
      await sleep(150);
      const now = (await all()).filter((x) => x[0] === `Out by ${what}`);
      eq(now, [[`Out by ${what}`, '2020', '', true]], what);
      if (await o.is(`!document.querySelector('#modal').hidden`)) await b.key('Escape');
      eq((await all()).filter((x) => x[0] === `Out by ${what}`).length, 1, `${what}: once`);
    }
    await b.ev(`__allmylifeUndo.save().then(() => 1)`);
    expect(/closing the app/.test(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8')), 'closing the app: saved');
    // The page closed with an answer half typed (the browser).
    await o.undo();
    await open();
    await typeIn(b, '#modalCard form', { what: 'Tab closed', from: '2020' });
    await b.ev(`(window.dispatchEvent(new Event('beforeunload', { cancelable: true })), 1)`);
    eq((await all()).filter((x) => x[0] === 'Tab closed').length, 1, 'the page closed');
    await b.key('Escape');
    // Nothing typed: nothing added.
    const n = (await all()).length;
    await open();
    await typeIn(b, '#modalCard form', { from: '2020' });
    await b.key('Escape');
    eq((await all()).length, n, 'only a year');
    // A layer that is hidden comes back with its answer; a locked one stays as it is; someone with that name is that person.
    await b.ev(`(__allmylifeUndo.change((d) => { d.events = []; d.layers.find((l) => l.name === 'Home').hidden = true; d.layers.find((l) => l.name === 'Education').locked = true; d.people = [{ id: 'c1', name: 'Chidinma', rel: 'family' }]; }), 1)`);
    await open();
    for (const v of [{ what: 'A home', from: '1990' }, { what: 'A school', from: '1991' }, { what: 'A job' }, { what: 'chidinma' }]) await answer(v);
    await b.key('Escape');
    const d = await o.data();
    eq(d.layers.find((l) => l.name === 'Home').hidden, false, 'a hidden layer');
    eq(d.layers.filter((l) => l.name === 'Education').map((l) => [!!l.locked, d.events.filter((e) => e.layerId === l.id).length]), [[true, 0], [false, 1]], 'a locked layer');
    eq([d.people, d.events[3].people], [[{ id: 'c1', name: 'Chidinma', rel: 'family' }], ['c1']], 'someone who is there already');
    // Enough memories: not offered any more. And it opens at once with very many.
    await b.ev(`(__allmylifeUndo.change((d) => { d.events = Array.from({ length: 10000 }, (_, i) => ({ id: 'n' + i, layerId: d.layers[6].id, title: 'M ' + i, start: '2001', end: '', notes: '', photos: [], links: [] })); }), 1)`);
    await b.click('#exploreBtn');
    expect(!(await o.is(`document.querySelector('#ctxMenu [data-ctx="quiz"]')`)), 'offered with 10,000 memories');
  });
}

// ── I9
// What the picture says is its description too (alt), so that is what is read here: it is written while drawing.
async function keepsake({ shots } = {}) {
  const life = demo();
  const ver = require('../package.json').version;
  Object.assign(life.settings, { name: 'Maya Okafor', tourDone: true, seenVersion: ver });
  const layer = (name) => life.layers.find((l) => l.name === name).id;
  const [health, events, home] = [layer('Health'), layer('Hobbies'), layer('Home')];
  const pic = require('../public/example/life.json').events.flatMap((e) => e.photos || []).slice(0, 4);
  const ev = (id, title, start, end, x = {}) => ({ id, layerId: events, title, start, end: end || '', ongoing: false, notes: '', photos: [], links: [], people: [], tags: [], related: [], ...x });
  life.people = [['p1', 'Tomás Reis'], ['p2', 'زينب الأحمد'], ['p3', 'Анна'], ['p4', '美玲'], ['p5', 'Mum (Ngozi)'], ['p6', 'Nobody Known'], ['p7', 'Dr An'], ['p8', 'Maya Reis']].map(([id, name]) => ({ id, name }));
  const long = `A very long name ${'that goes on and on '.repeat(9)}`.trim();
  life.chapters = [
    { id: 'c1', name: 'Lisbon years', start: '2018', end: '2020', color: '#2f9e63' },
    { id: 'c2', name: 'Tomas and me 💛', start: '2005', end: '2006', color: '#e0663a' },
    { id: 'c3', name: 'Nothing here', start: '1950', end: '1951', color: '#4f86e8' },
    { id: 'c4', name: long, start: '1960', end: '1961', color: '#4f86e8' },
    { id: 'c5', name: 'سنوات بيروت 🌊', start: '1970', end: '1971', color: '#4f86e8' },
  ];
  life.events = [
    ev('a1', 'Flat in Alfama', '2017-02', '2019-03', { layerId: home }),
    ev('a2', 'Marathon', '2018-10-14', '', { photos: [pic[0]] }),
    ev('a3', 'Knee operation', '2019-01-08', '', { layerId: health, photos: [pic[1]] }),
    ev('a4', 'Surfing with TOMAS', '2019-06-02', '', { people: ['p1'], photos: [pic[2]] }),
    ev('a5', 'عيد ميلاد زَيْنَب', '2019-07-01', '', { people: ['p2'] }),
    ev('a6', 'День рождения Анны', '2019-08-01'),
    ev('a7', '去美玲家', '2019-09-01'),
    ev('a8', 'Ngozi’s visit', '2019-10-01'),
    ev('a9', 'Mum on the beach', '2019-11-01', '', { photos: [pic[3]] }),
    ev('b1', 'غداء على البحر 🌅', '2019-12-01', '', { photos: [pic[1]] }), // (its picture is on the Health memory too)
    ev('b2', 'Not yet', `${new Date().getUTCFullYear() + 1}-01-01`, '', { people: ['p1'] }),
    ev('b3', 'Some time that decade', '', ''),
    ev('b4', 'An apple a day', '2019-12-20'),
    ev('b5', 'Lunch with An', '2019-12-21'),
    ev('b6', 'Concert with Maya Reis', '2019-12-22', '', { people: ['p1'] }), // (each word may be said of Tomás Reis and Maya Okafor, not the two together)
    ev('c1e', 'First dance', '2005-05-05'),
    ev('d1', long, '1960-03-03'),
    ev('e1', 'المدرسة القديمة', '1970-03-03', '1970-09'),
  ];
  await onFolder('keepsake', life, shots, async (b, o, dir) => {
    await o.until(`!!window.__allmylifeUndo && document.querySelectorAll('#lanes [data-ev]').length > 3`, 'the life', 12000);
    const files = bytes(dir);
    const ready = () => o.until(`!!document.querySelector('.ks[data-ready]')`, 'no picture', 15000);
    const said = async () => { await ready(); return b.ev(`(() => { const i = document.querySelector('.ks-pic img'); return i ? { says: i.alt, photos: +i.dataset.photos, w: i.naturalWidth, h: i.naturalHeight } : null; })()`); };
    const about = (v) => b.ev(`(() => { const s = document.querySelector('.ks [name="of"]'); s.value = ${J(v)}; s.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    const tick = (n) => o.press(`.ks [name="${n}"]`);
    const explore = async () => {
      await b.click('#exploreBtn');
      await o.until(`!!document.querySelector('#ctxMenu [data-ctx="keep"]')`, 'Explore has no keepsake');
      await o.press('#ctxMenu [data-ctx="keep"]');
      await ready();
    };
    await explore();
    eq(await b.ev(`document.querySelector('.ks [name="of"]').value`), 'ch:c1', 'what it starts with'); // (the chapter that holds the most)
    let p = await said();
    const inIt = (x, yes, no) => { for (const w of yes) expect(x.says.includes(w), `“${w}” isn’t in the picture: ${x.says}`); for (const w of no) expect(!x.says.includes(w), `“${w}” is in the picture: ${x.says}`); };
    // Private layers and names are out from the start, with their photos; a relation (“Mum”) is no name.
    inIt(p, ['Maya Okafor', 'Lisbon years', '2018–2020', '4 memories', 'Flat in Alfama', 'Marathon', 'Mum on the beach', 'غداء على البحر 🌅'], ['Knee', 'TOMAS', 'زَيْنَب', 'Анны', '美玲', 'Ngozi', 'Health', 'Not yet', 'Some time', 'apple', 'with An']);
    eq(p.photos, 2, 'its photos'); // (Marathon, the beach; not the one the Health memory has as well)
    expect(p.w === 2160 && p.h > 1200, `its size: ${p.w} × ${p.h}`);
    expect(/8 memories that name someone/.test(await o.text('.ks-out')) && /1 on a private layer/.test(await o.text('.ks-out')), `what is left out: ${await o.text('.ks-out')}`);
    eq(await o.text('.ks [name="private"] + span'), 'Private layers (Health)', 'the private layers');
    await o.shot('chapter');
    // A click shows it large enough to read, another one whole again.
    const wide = () => b.ev(`document.querySelector('.ks-pic img').getBoundingClientRect().width`);
    const w0 = await wide();
    await b.click('.ks-pic button');
    expect((await wide()) > w0 + 20, `larger: ${w0} → ${await wide()}`);
    await o.shot('large');
    await b.click('.ks-pic button');
    eq(await wide(), w0, 'whole again');
    // Each choice changes it.
    await tick('names');
    inIt(p = await said(), ['Surfing with TOMAS', '12 memories', 'and 5 more memories'], ['Knee']);
    eq(p.photos, 3, 'photos with names');
    await tick('names');
    await tick('private');
    inIt(p = await said(), ['Knee operation', 'Health', '5 memories'], ['TOMAS']);
    await tick('private');
    await tick('photos');
    inIt(p = await said(), ['Marathon'], ['Knee']);
    eq(p.photos, 0, 'without photos');
    await o.shot('nophotos');
    await tick('photos');
    // Which layers are private is yours, one step for Undo, and it is kept.
    await o.press('.ks [data-ks-choose]');
    await o.press(`.ks [data-ks-layer="${home}"]`);
    inIt(p = await said(), ['Marathon', '3 memories'], ['Alfama']);
    eq(await o.text('.ks [name="private"] + span'), 'Private layers (Home and Health)', 'two private layers');
    await o.shot('layers');
    eq(await b.ev(`__allmylifeUndo.data().layers.filter((l) => 'private' in l).map((l) => [l.name, l.private])`), [['Home', true]], 'what is saved');
    await o.press(`.ks [data-ks-layer="${health}"]`);
    inIt(p = await said(), ['Knee operation'], ['Alfama']);
    // The names of a chapter count as well: then its years are its title.
    await about('ch:c2');
    inIt(p = await said(), ['2005–2006', 'First dance'], ['Tomas']);
    await tick('names');
    inIt(p = await said(), ['Tomas and me 💛'], []);
    await tick('names');
    // Nothing in it: said, and nothing to save.
    await about('ch:c3');
    await ready();
    eq([await said(), await o.is(`document.querySelector('.ks [data-ks-save]').disabled && document.querySelector('.ks [data-ks-copy]').disabled`)], [null, true], 'an empty chapter');
    expect(/no memories/i.test(await o.text('.ks-pic')), `an empty chapter says ${await o.text('.ks-pic')}`);
    await o.shot('empty');
    // Very long, and Arabic: they fit.
    await about('ch:c4');
    inIt(p = await said(), ['A very long name', '…'], []);
    await o.shot('long');
    await about('ch:c5');
    inIt(p = await said(), ['سنوات بيروت 🌊', 'المدرسة القديمة'], []);
    await o.shot('arabic');
    // A person: their own name is what it is about.
    eq(await b.ev(`[...document.querySelectorAll('.ks [name="of"] option')].map((x) => x.value).filter((v) => v.startsWith('p:'))`), ['p:p1', 'p:p2'], 'who can be chosen');
    await about('p:p1');
    inIt(p = await said(), ['Tomás Reis', '2019', '1 memory together', 'Surfing with TOMAS'], ['Not yet', 'now', 'Concert']);
    await o.shot('person');
    // Two choices at once: the last one counts.
    await b.ev(`(() => { const s = document.querySelector('.ks [name="of"]'); for (const v of ['ch:c5', 'ch:c2', 'ch:c1']) { s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); } return 1; })()`);
    await sleep(600);
    inIt(await said(), ['Lisbon years'], ['Beirut', 'First dance']);
    // Saved: a file whose name says what it is, the picture that is shown.
    eq(await b.ev(`(async () => { let got; const was = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { got = [this.download, this.href.slice(0, 5)]; }; document.querySelector('.ks [data-ks-save]').click(); await new Promise((r) => setTimeout(r, 500)); HTMLAnchorElement.prototype.click = was; return [/^AllMyLife keepsake Lisbon years \\d{4}-\\d\\d-\\d\\d\\.png$/.test(got[0]), got[1]]; })()`), [true, 'blob:'], 'the file');
    // (The desktop asks where to put it, as it does for a snapshot: it knows both by their names.)
    const known = new RegExp(fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.cjs'), 'utf8').match(/function watchSnapshotDownload[^]*?if \(!\/(.+?)\/i\.test/)[1], 'i');
    eq(['AllMyLife keepsake سنوات بيروت 🌊 2026-12-31.png', 'AllMyLife snapshot 2026-12-31.png', 'AllMyLife backup 2026-12-31.zip'].map((n) => known.test(n)), [true, true, false], 'the files that get the Save window');
    await b.key('Escape');
    await o.closed('Esc');
    eq(await o.steps(), 2, 'steps for Undo: the two layers');
    await b.ev(`__allmylifeUndo.save().then(() => 1)`);
    const now = JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8'));
    eq(now.layers.filter((l) => 'private' in l).map((l) => [l.name, l.private]), [['Home', true], ['Health', false]], 'kept in the file');
    expect(Object.keys(files).includes('allmylife.json'), 'the folder');
    await b.reload();
    await o.until(`!!window.__allmylifeUndo && document.querySelectorAll('#lanes [data-ev]').length > 3`, 'a second start', 12000);
    eq(await b.ev(`__allmylifeUndo.data().layers.filter((l) => 'private' in l).map((l) => [l.name, l.private])`), [['Home', true], ['Health', false]], 'after a restart');
    // Another window makes a layer private meanwhile: the picture follows when you come back to this one.
    await b.ev(`(__allmylifeUndo.change((d) => { for (const l of d.layers) delete l.private; }), __allmylifeUndo.save().then(() => 1))`);
    await explore();
    inIt(await said(), ['Flat in Alfama'], []);
    await b.ev(`(async () => {
      const r = await fetch('api/data'); const d = await r.json(); const base = d.updatedAt;
      d.layers.find((l) => l.id === ${J(home)}).private = true; d.updatedAt = new Date().toISOString();
      const w = await fetch('api/data', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-AllMyLife-Base': base }, body: JSON.stringify(d) });
      if (!w.ok) throw new Error('not saved: ' + w.status);
      document.dispatchEvent(new Event('visibilitychange'));
      return 1; })()`);
    await sleep(900);
    inIt(await said(), ['Marathon'], ['Alfama']);
    // Side by side, this window hears nothing of it: Save asks first, and gives no picture that isn't right any more. The list of what it can be about follows too.
    const saves = () => b.ev(`(async () => { const got = []; const was = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { got.push(this.download); }; document.querySelector('.ks [data-ks-save]').click(); await new Promise((r) => setTimeout(r, 700)); HTMLAnchorElement.prototype.click = was; return got.length; })()`);
    await b.ev(`(async () => {
      const d = await (await fetch('api/data')).json(); const base = d.updatedAt;
      d.layers.find((l) => l.id === ${J(events)}).private = true; d.chapters.find((c) => c.id === 'c5').name = 'Renamed'; d.updatedAt = new Date().toISOString();
      await fetch('api/data', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-AllMyLife-Base': base }, body: JSON.stringify(d) });
      return 1; })()`);
    eq(await saves(), 0, 'pictures saved that aren’t right any more');
    expect(/^Something changed in another window/.test(await o.toast()), `what is said: ${await o.toast()}`);
    eq(await b.ev(`[...document.querySelectorAll('.ks [name="of"] option')].some((x) => x.textContent === 'Renamed')`), true, 'the new name in the list');
    await b.key('Escape');
    // From a chapter's page and from someone's page: about that one.
    await b.ev(`(__allmylifeUndo.change((d) => { for (const l of d.layers) delete l.private; }), 1)`);
    await b.click('#peopleBtn');
    await o.until(`!!document.querySelector('[data-person="p1"], [data-pp-open="p1"], [data-id="p1"]') || /Tomás/.test(document.querySelector('#peopleWin').textContent)`, 'the people');
    await b.ev(`(() => { const x = [...document.querySelectorAll('#peopleWin button')].find((y) => /Tomás/.test(y.textContent)); x.click(); return 1; })()`);
    await o.until(`!!document.querySelector('[data-pp-keep]')`, 'no keepsake on someone’s page');
    await o.shot('profile');
    await o.press('[data-pp-keep]');
    await ready();
    eq(await b.ev(`document.querySelector('.ks [name="of"]').value`), 'p:p1', 'from someone’s page');
    await b.key('Escape');
    await o.closed('Esc');
    expect(await o.is(`/Tomás/.test(document.querySelector('#peopleWin').textContent)`), 'their page has gone');
    // A hidden layer is never in it; thousands of memories and people are no trouble.
    const t = await b.ev(`(() => { __allmylifeUndo.change((d) => {
      d.layers.find((l) => l.id === ${J(home)}).hidden = true;
      for (let i = 0; i < 10000; i++) d.people.push({ id: 'x' + i, name: 'Zed' + i + ' Quux' + i });
      for (let i = 0; i < 10000; i++) d.events.push({ ...structuredClone(d.events[1]), id: 'm' + i, title: i % 2 ? 'Walk ' + i : 'With zed' + i, start: '2019-0' + (1 + i % 9) + '-1' + i % 9, photos: [] });
    }); return 1; })()`);
    expect(t === 1, 'many');
    await b.click('[data-area="time"]');
    const t0 = Date.now();
    await explore();
    p = await said();
    inIt(p, ['5,003 memories', 'more memories'], ['Alfama', 'zed', 'Zed']);
    expect(Date.now() - t0 < 8000, `with 10,000 memories it takes ${Date.now() - t0} ms`);
    await o.shot('many');
    await b.key('Escape');
  }, pic.flatMap((p) => [...new Set([p.file, p.thumb])]));
  // Nothing to make one of: not offered.
  const bare = demo();
  Object.assign(bare.settings, { tourDone: true, seenVersion: ver });
  bare.chapters = [];
  bare.people = [];
  bare.events = bare.events.slice(0, 3).map((e) => ({ ...e, people: [], related: [] }));
  await onFolder('keepsake-none', bare, null, async (b, o) => {
    await o.until(`!!window.__allmylifeUndo && __allmylifeUndo.data().events.length === 3`, 'the life', 12000);
    await b.click('#exploreBtn');
    expect(await o.is(`!!document.querySelector('#ctxMenu [data-ctx="snap"]') && !document.querySelector('#ctxMenu [data-ctx="keep"]')`), 'a keepsake of nothing is offered');
  });
}

module.exports = { example, questions, keepsake };
