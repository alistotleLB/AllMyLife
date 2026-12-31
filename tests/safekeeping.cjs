/*
 * Safety and backup, from the UX review of 29 Dec 2026 (docs/ARCHITECTURE.md).
 *   npm test -- --only askfirst    a question before a person or several memories are deleted, and Undo in the ⋯ menu
 *   npm test -- --only welcomeback a backup restored from the first screen of a new computer
 *   npm test -- --only unopened    a timeline another program holds: Try again, or a backup
 *   npm test -- --only everything the timeline and the photos backed up by one button, and brought back on a new computer
 *   npm test -- --only everyfault the same when a half fails, is stopped, or something else is going on
 *   npm test -- --only restorelate a backup read slowly, chosen twice, without a date, or that can't be restored
 *   npm test -- --only postback    a deleted picture comes back with its post, its day and its place
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { sleep } = require('./browser.cjs');
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const eq = (got, want, what) => expect(JSON.stringify(got) === JSON.stringify(want), `${what}: ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`);
const q = (x) => JSON.stringify(x);

function tools(b, shots, name) {
  const o = {
    data: () => b.ev('__allmylifeUndo.data()'),
    has: (id) => b.ev(`__allmylifeUndo.data().events.some((e) => e.id === ${q(id)})`),
    person: (id) => b.ev(`__allmylifeUndo.data().people.find((p) => p.id === ${q(id)}) || null`),
    steps: () => b.ev('__allmylifeUndo.steps().past'),
    is: (js) => b.ev(`!!(${js})`),
    text: (sel) => b.ev(`(() => { const x = document.querySelector(${q(sel)}); return x && !x.closest('[hidden]') ? x.textContent.replace(/\\s+/g, ' ').trim() : ''; })()`),
    toast: () => o.text('#toast span'),
    modal: () => o.text('#modalCard'),
    until: (js, what, ms = 5000) => b.waitFor(js, ms).catch(async () => { throw new Error(`${what}. The window says “${await o.modal()}”, the message “${await o.toast()}”`); }),
    asks: (re, what) => o.until(`!document.querySelector('#modal').hidden && ${re}.test(document.querySelector('#modalCard').textContent.replace(/\\s+/g, ' ').trim())`, `no question: ${what}`),
    closed: (what) => o.until(`document.querySelector('#modal').hidden`, `the window stays open: ${what}`),
    pick: (ids) => b.ev(`(__allmylifeOnThisDay.multi(${q(ids)}), 1)`),
    undo: () => b.ev('Promise.resolve(__allmylifeUndo.undo()).then(() => 1)'),
    press: (sel) => b.ev(`(() => { const x = document.querySelector(${q(sel)}); if (!x) throw new Error('not there: ' + ${q(sel)}); x.click(); return 1; })()`),
    // (ALLMYLIFE_TEST_VIEWS=1: each in light and dark, and in a small window; =phone: 390 px wide, light and dark)
    shot: async (n) => {
      if (!shots) return;
      const phone = process.env.ALLMYLIFE_TEST_VIEWS === 'phone';
      const all = phone || process.env.ALLMYLIFE_TEST_VIEWS === '1';
      for (const [how, scheme, width, height] of phone ? [['-phone', 'light', 390, 844], ['-phone-dark', 'dark', 390, 844]] : all ? [['', 'light', 1384, 861], ['-dark', 'dark', 1384, 861], ['-small', 'light', 700, 620], ['-small-dark', 'dark', 700, 620]] : [['']]) {
        if (scheme) await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
        if (width) await b.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
        await sleep(all ? 500 : 250);
        await b.shot(path.join(shots, `${name}-${n}${how}.png`));
      }
      if (all) await b.cdp('Emulation.setEmulatedMedia', { features: [] }), await b.cdp('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
    },
    menuUndo: async () => {
      if (await o.is(`document.querySelector('#menu').hidden`)) await b.click('#menuBtn');
      return (await o.text('#menu [data-act="undo"]')).replace(/(Ctrl\+Z)$/, ' $1').replace(/ +/g, ' ');
    },
    shut: async () => { if (!(await o.is(`document.querySelector('#menu').hidden`))) await b.key('Escape'); },
  };
  return o;
}
const check = (name, fn, opts = {}) => ({ withDemo, shots }) => withDemo(name, async (b, dir) => {
  await b.setSize(1400, 900);
  await fn(b, tools(b, shots, name), dir);
}, opts);

const LONG = 'The whole street came to say goodbye before we moved, and nobody wanted to leave until the last box was in the van 🚚';
const askFirst = check('askfirst', async (b, o) => {
  // 25. Several memories: a question that says how many and how it comes back.
  const n = (await o.data()).events.length;
  await o.pick(['af_1', 'af_2']);
  await b.key('Delete');
  await o.asks(/Delete 2 memories\? ?They move out of your timeline\. You can still undo this from the ⋯ menu\. ?Cancel ?Delete 2 memories$/, 'two memories');
  await o.shot('several');
  // Delete held down, or pressed again, answers nothing.
  await b.key('Delete');
  eq((await o.data()).events.length, n, 'Delete pressed twice');
  await b.key('Escape');
  await o.closed('Esc');
  eq([(await o.data()).events.length, await b.ev(`document.querySelector('#selBar .sb-n').textContent`)], [n, '2 memories selected'], 'after Esc');
  // One of them goes while the question is open (another window): the other one still goes.
  await b.key('Delete');
  await o.asks(/Delete 2 memories/, 'again');
  await b.ev(`(__allmylifeUndo.change((d) => { d.events = d.events.filter((e) => e.id !== 'af_1'); }, 'Delete “One”'), 1)`);
  await o.press('#modal [data-yes]');
  await o.until(`!__allmylifeUndo.data().events.some((e) => e.id === 'af_2')`, 'the one that is left stays');
  eq(await o.toast(), 'Deleted 1 memory', 'the message');
  await o.undo();
  await o.undo();
  // All of them gone meanwhile: nothing to delete, no step.
  await o.pick(['af_1', 'af_2']);
  await b.key('Delete');
  await o.asks(/Delete 2 memories/, 'once more');
  await b.ev(`(__allmylifeUndo.change((d) => { d.events = d.events.filter((e) => !/^af_[12]$/.test(e.id)); }, 'Delete both'), 1)`);
  const s0 = await o.steps();
  await o.press('#modal [data-yes]');
  await sleep(150);
  eq(await o.steps(), s0, 'deleting what is gone already made a step');
  await o.undo();
  expect(await o.has('af_1'), 'the memories didn’t come back');
  // One memory: at once, as ever.
  await o.pick(['af_1']);
  await b.key('Delete');
  await o.until(`!__allmylifeUndo.data().events.some((e) => e.id === 'af_1')`, 'one memory');
  expect(await o.is(`document.querySelector('#modal').hidden`), 'one memory was asked about');
  await o.undo();
  // Two, for good; then the ⋯ menu starts with it, long after the message has gone.
  await o.pick(['af_1', 'af_2']);
  await b.key('Delete');
  await o.asks(/Delete 2 memories/, 'for good');
  await o.press('#modal [data-yes]');
  await o.until(`!__allmylifeUndo.data().events.some((e) => e.id === 'af_1' || e.id === 'af_2')`, 'two memories');
  await b.ev(`(document.querySelector('#toast').hidden = true, 1)`);
  eq(await o.menuUndo(), 'Undo: delete 2 memories Ctrl+Z', 'the ⋯ menu');
  expect(await o.is(`document.querySelector('#menu').firstElementChild.dataset.act === 'undo' && document.querySelector('#menu').children[1].tagName === 'HR'`), 'Undo isn’t the first line of the menu');
  await o.shot('menu');
  await b.click('#menu [data-act="undo"]');
  await o.until(`__allmylifeUndo.data().events.filter((e) => e.id === 'af_1' || e.id === 'af_2').length === 2`, 'Undo from the menu');
  expect(await o.is(`document.querySelector('#menu').hidden`), 'the menu stays open after Undo');
  // Something else changes while the menu is open: Undo in it never takes that back instead.
  await o.pick([]);
  await b.ev(`(__allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'af_1').title = 'Uno'; }, 'Edit “One”'), 1)`);
  eq(await o.menuUndo(), 'Undo: edit “One” Ctrl+Z', 'the menu after an edit');
  await b.ev(`(__allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'af_2').title = 'Due'; }, 'Edit “Two”'), 1)`);
  await b.click('#menu [data-act="undo"]');
  await o.until(`/isn’t the last change any more/.test(document.querySelector('#toast').textContent)`, 'Undo of an older line');
  eq((await o.data()).events.filter((e) => /^af_[12]$/.test(e.id)).map((e) => e.title), ['Uno', 'Due'], 'nothing is undone by an older line');
  // A long name with an emoji: on one line, cut short, the keys in sight.
  await b.ev(`(__allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'af_1').notes = 'x'; }, 'Edit “' + ${q(LONG)} + '”'), 1)`);
  await o.menuUndo();
  const fit = await b.ev(`(() => { const m = document.querySelector('#menu').getBoundingClientRect(); const u = document.querySelector('#menu [data-act="undo"]'); const k = u.querySelector('kbd').getBoundingClientRect(); return [m.left >= 0, k.right <= m.right, u.getBoundingClientRect().height <= document.querySelector('#menu [data-act="export"]').getBoundingClientRect().height + 1, m.width <= 380]; })()`);
  eq(fit, [true, true, true, true], 'a long name in the menu');
  await o.shot('menu-long');
  await o.shut();

  // A person: the question says what they are taken off, and what stays.
  const openPerson = async (id) => {
    if (await o.is(`document.querySelector('#pplPanel').hidden`)) await b.click('#peopleBtn');
    if (await o.is(`document.querySelector('#pplPanel [data-pp-all]')`)) await o.press('#pplPanel [data-pp-all]');
    await o.until(`!!document.querySelector('#peopleWin [data-pp-open="${id}"]')`, `${id} isn’t in the list`);
    await o.press(`#peopleWin [data-pp-open="${id}"]`);
    await o.press('#pplPanel [data-pp-edit]');
    await o.until(`!!document.querySelector('#pplPanel [data-pp-del]')`, 'Edit');
  };
  await openPerson('af_diogo');
  const s1 = await o.steps();
  await o.press('#pplPanel [data-pp-del]');
  await o.asks(/^Delete Diogo Ferreira\? ?Diogo Ferreira is taken off 3 memories\. The memories themselves stay\. ?Cancel ?Delete person$/, 'a person');
  await o.shot('person');
  await b.key('Escape');
  await o.closed('Esc over People');
  eq([!!(await o.person('af_diogo')), await o.steps(), await o.is(`document.querySelector('#pplPanel [data-pp-del]')`)], [true, s1, true], 'a person after Cancel: still there, on the same page');
  // Pressed twice: one question. Deleted elsewhere while it is open: no second step.
  await b.ev(`(() => { const x = document.querySelector('#pplPanel [data-pp-del]'); x.click(); x.click(); return 1; })()`);
  await o.asks(/Delete Diogo Ferreira/, 'pressed twice');
  await b.ev(`(__allmylifeUndo.change((d) => { d.people = d.people.filter((p) => p.id !== 'af_diogo'); for (const e of d.events) e.people = (e.people || []).filter((x) => x !== 'af_diogo'); }, 'Delete elsewhere'), 1)`);
  const s2 = await o.steps();
  await o.press('#modal [data-yes]');
  await sleep(200);
  eq([await o.steps(), await o.is(`document.querySelector('#modal').hidden`)], [s2, true], 'someone who is gone already');
  await o.undo();
  expect(await o.person('af_diogo'), 'Diogo didn’t come back');
  // For good, and back from the menu with everything.
  await openPerson('af_diogo');
  await o.press('#pplPanel [data-pp-del]');
  await o.asks(/Delete Diogo Ferreira/, 'for good');
  await o.press('#modal [data-yes]');
  await o.until(`!__allmylifeUndo.data().people.some((p) => p.id === 'af_diogo')`, 'the person stays');
  eq((await o.data()).events.filter((e) => (e.people || []).includes('af_diogo')).length, 0, 'their memories');
  eq(await o.is(`document.querySelector('#pplPanel').hidden && !!document.querySelector('#peopleWin [data-pp-open]')`), true, 'back at everyone after the person is gone');
  eq(await o.menuUndo(), 'Undo: delete Diogo Ferreira Ctrl+Z', 'the menu after a person');
  await b.click('#menu [data-act="undo"]');
  await o.until(`__allmylifeUndo.data().events.filter((e) => (e.people || []).includes('af_diogo')).length === 3`, 'the person back in their memories');
  // Someone in no memory, and an Arabic name.
  await openPerson('af_none');
  await o.press('#pplPanel [data-pp-del]');
  await o.asks(/^Delete بياتريس الخوري 🌊\? ?بياتريس الخوري 🌊 isn’t in any memory\. ?Cancel ?Delete person$/, 'someone in no memory');
  await o.shot('person-arabic');
  await o.press('#modal [data-yes]');
  await o.until(`!__allmylifeUndo.data().people.some((p) => p.id === 'af_none')`, 'someone in no memory');
}, {
  tweak: (d) => {
    const lay = d.layers.find((l) => l.kind === 'moment' && !l.places).id;
    d.people.push({ id: 'af_diogo', name: 'Diogo Ferreira', phone: '1' }, { id: 'af_none', name: 'بياتريس الخوري 🌊' });
    for (const [i, t] of ['One', 'Two', 'Three'].entries()) d.events.push({ id: `af_${i + 1}`, layerId: lay, title: t, start: `201${i}-05`, people: ['af_diogo'] });
  },
});
// With no step to undo the menu starts as it always did.
const menuFresh = check('menufresh', async (b, o) => {
  eq([await o.steps(), await o.menuUndo(), await o.is(`document.querySelector('#menu [data-act="undo"]')?.hidden !== false`)], [0, '', true], 'Undo in the menu of a fresh start');
});

// ---------- 21. a backup from the first screen, and when the timeline can't be opened ----------
const HOOKS = { ALLMYLIFE_TEST_HOOKS: '1' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const demo = () => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'demo', 'demo-timeline.json'), 'utf8'));
// The desktop's own Open window, played: `next` is what it answers ('' is Cancel, else a file's path).
const PICKS = `(() => {
  const desk = { backup: { get: async () => null, onState() {}, pickRestore: async () => {
    const file = localStorage.getItem('test.pick') || '';
    window.__asked = (window.__asked || 0) + 1;
    if (!file) return { canceled: true };
    const r = await (await fetch('/api/library/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'backup', args: { file } }) })).json();
    return { token: r.token, name: file.split(/[\\\\/]/).pop(), modified: Date.now() };
  } }, getUpdateState: async () => null, onUpdateState() {} };
  Object.defineProperty(window, 'allmylifeDesktop', { get: () => (/app\\.js/.test(new Error().stack.split('\\n').slice(2, 3).join()) ? desk : undefined) });
})();`;
const folder = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `allmylife-${name}-`));
const wipe = (d) => fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
async function welcomeBack({ shots }) {
  const { zipOf } = require('./library-restore.cjs');
  const dir = folder('welcomeback');
  const files = folder('welcomeback-files');
  const life = { ...demo(), updatedAt: '2026-12-27T18:30:00.000Z' };
  life.settings = { ...life.settings, tourDone: true, seenVersion: require('../package.json').version };
  life.events.push({ id: 'wb_ar', layerId: life.events[0].layerId, title: 'عيد ميلاد جدّتي 🎂', start: '2015' });
  const good = path.join(files, 'AllMyLife backup 2026-12-03 10.15.zip');
  const odd = path.join(files, 'نسخة قديمة 🎁 Ünique.zip');
  const cut = path.join(files, 'AllMyLife backup 2026-12-04.zip');
  const pic = { id: 'wbpic001', file: 'wbpic001.png', thumb: 'wbpic001.png', w: 1, h: 1 };
  life.events[0].photos = [pic];
  fs.writeFileSync(good, zipOf([['allmylife.json', JSON.stringify(life)], ['photos/wbpic001.png', PNG]]));
  fs.writeFileSync(odd, zipOf([['allmylife.json', JSON.stringify(life)]]));
  fs.writeFileSync(cut, fs.readFileSync(good).subarray(0, 900));
  const b = await require('./browser.cjs').open({ dataDir: dir, width: 1400, height: 900, env: HOOKS });
  const o = tools(b, shots, 'welcomeback');
  const next = (file) => b.ev(`(localStorage.setItem('test.pick', ${q(file)}), document.querySelector('#toast').hidden = true, 1)`);
  const welcome = (what) => o.until(`/Welcome to AllMyLife/.test(document.querySelector('#modalCard').textContent) && !document.querySelector('#modal').hidden`, what);
  try {
    await b.cdp('Page.addScriptToEvaluateOnNewDocument', { source: PICKS });
    // Closed on the welcome (to fetch the drive with the backup, say) and opened again: it is there again.
    await o.until(`!!window.__allmylifeUndo && !!__allmylifeUndo.data().settings.seenVersion && document.querySelector('#savePill').classList.contains('saved')`, 'the first start');
    await b.reload();
    await o.until('!!window.__allmylifeUndo', 'the second start', 10000);
    await welcome('no welcome on a new computer, the second time');
    expect(/Used AllMyLife before\? Restore from backup…/.test(await o.modal()), `the welcome says nothing of a backup: ${await o.modal()}`);
    expect((await o.text('#modalCard [data-skip]')) === 'Continue without these details', `the welcome’s second button says “${await o.text('#modalCard [data-skip]')}”`);
    await o.shot('welcome');
    if (shots) { await b.setSize(900, 620); await b.ev(`(document.querySelector('#modalCard').scrollTop = 9999, document.querySelector('.welcome-back').scrollIntoView(), 1)`); await o.shot('welcome-small'); await b.setSize(1400, 900); }
    // What is typed already stays through Cancel, a damaged file, and a "no" to the question.
    const typed = () => b.ev(`['name', 'by', 'bm'].map((n) => (document.querySelector('#modalCard [name="' + n + '"]') || {}).value)`);
    await b.ev(`(() => { const f = document.querySelector('#modalCard form'); for (const [n, v] of [['name', 'Zoë 🌊'], ['by', '1990']]) { f.elements[n].value = v; f.elements[n].dispatchEvent(new Event('input', { bubbles: true })); f.elements[n].dispatchEvent(new Event('change', { bubbles: true })); } return 1; })()`);
    const was = await typed();
    await next('');
    await b.click('#modalCard [data-welcome-restore]');
    await o.until('window.__asked === 1', 'the Open window never came');
    await sleep(150);
    eq(await typed(), was, 'what was typed, after Cancel in the Open window');
    await next(cut);
    await b.click('#modalCard [data-welcome-restore]');
    await o.until(`/couldn’t be restored/.test(document.querySelector('#toast').textContent)`, 'nothing said of a damaged backup');
    await welcome('the welcome went after a damaged backup');
    eq(await typed(), was, 'what was typed, after a damaged backup');
    expect(!(await o.is(`document.querySelector('.tour, .tour-card, [data-tour]') && !document.querySelector('.tour, .tour-card, [data-tour]').hidden && document.querySelector('.tour, .tour-card, [data-tour]').offsetParent`)), 'the tour started behind the welcome');
    await next(good);
    await b.click('#modalCard [data-welcome-restore]');
    await o.asks(/Restore this backup\? ?Saved (3 December|December 3,) 2026\. The backup’s \d+ memories and 1 photo will become your timeline\./, 'the question');
    expect(!/current timeline|Undo/i.test(await o.modal()), `a first start is asked about a timeline it doesn’t have: ${await o.modal()}`);
    await o.shot('question');
    await b.key('Escape');
    await welcome('the welcome didn’t come back after a no');
    eq(await typed(), was, 'what was typed, after a no');
    eq((await o.data()).settings.tourDone, undefined, 'the tour, before anything is chosen');
    // Pressed twice: one Open window.
    const asked = await b.ev('window.__asked');
    await b.ev(`(() => { const x = document.querySelector('#modalCard [data-welcome-restore]'); x.click(); x.click(); return 1; })()`);
    await o.asks(/Restore this backup/, 'pressed twice');
    eq(await b.ev('window.__asked'), asked + 1, 'Open windows for two presses');
    await b.key('Escape');
    // A name without a date: when the timeline in it was last changed.
    await welcome('the welcome, again');
    await next(odd);
    await b.click('#modalCard [data-welcome-restore]');
    await o.asks(/Last changed (27 December|December 27,) 2026\. The backup’s/, 'the date of a backup with another name');
    await b.key('Escape');
    // Restored: no welcome, no tour, and it is saved.
    await welcome('the welcome, once more');
    await next(good);
    await b.click('#modalCard [data-welcome-restore]');
    await o.asks(/Restore this backup/, 'for good');
    await b.click('#modal [data-yes]');
    await o.until(`__allmylifeUndo.data().events.some((e) => e.id === 'wb_ar') && /restored/i.test(document.querySelector('#toast').textContent)`, 'the backup isn’t restored', 20000);
    await sleep(300);
    eq([await o.is(`document.querySelector('#modal').hidden`), (await o.data()).settings.name, fs.existsSync(path.join(dir, 'photos', 'wbpic001.png'))], [true, life.settings.name, true], 'after the restore');
    await o.until(`document.querySelector('#savePill').classList.contains('saved')`, 'it isn’t saved');
    await b.reload();
    await o.until(`window.__allmylifeUndo && __allmylifeUndo.data().events.some((e) => e.id === 'wb_ar')`, 'after a restart');
    expect(await o.is(`document.querySelector('#modal').hidden`), `a window after the restart: ${await o.modal()}`);
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 400)}`);
  } finally {
    await b.close();
    [dir, files].forEach(wipe);
  }
}
async function unopened({ shots }) {
  const { zipOf, hold } = require('./library-restore.cjs');
  const dir = folder('unopened');
  const files = folder('unopened-files');
  const file = path.join(dir, 'allmylife.json');
  const life = demo();
  life.settings = { ...life.settings, tourDone: true, seenVersion: require('../package.json').version };
  fs.writeFileSync(file, JSON.stringify(life));
  const good = path.join(files, 'AllMyLife backup 2026-12-03.zip');
  fs.writeFileSync(good, zipOf([['allmylife.json', JSON.stringify({ ...life, updatedAt: '2026-12-03T10:00:00.000Z', events: life.events.slice(0, 4) })]]));
  const b = await require('./browser.cjs').open({ dataDir: dir, width: 1400, height: 900, env: HOOKS });
  const o = tools(b, shots, 'unopened');
  let free = null;
  const said = (what) => o.asks(/^Your timeline couldn’t be opened ?Another program may be using it\. Nothing was changed\. ?Restore from backup… ?Try again$/, what);
  try {
    await b.cdp('Page.addScriptToEvaluateOnNewDocument', { source: PICKS });
    free = await hold(file, 'None');
    await b.reload();
    await said('a timeline another program holds');
    expect(await o.is(`document.activeElement === document.querySelector('#modalCard [data-again]')`), 'the keyboard isn’t on Try again');
    await o.shot('window');
    await b.key('Escape');
    await said('Esc closed the window');
    // Still held: the same window again.
    await b.click('#modalCard [data-again]');
    await sleep(600);
    await said('Try again while it is still held');
    // A backup, then Cancel, or no: the window is back.
    await b.ev(`(localStorage.setItem('test.pick', ''), 1)`);
    await b.click('#modalCard [data-restore]');
    await sleep(200);
    await said('after Cancel in the Open window');
    await b.ev(`(localStorage.setItem('test.pick', ${q(good)}), 1)`);
    await b.click('#modalCard [data-restore]');
    await o.asks(/Replace your timeline with this backup\? ?Saved (3 December|December 3,) 2026\. The backup’s 4 memories will become your timeline\. ?The file that couldn’t be opened is kept in the backups folder/, 'the question');
    await b.key('Escape');
    await said('after a no');
    // Let go: Try again opens it, as it was.
    const bytes = fs.readFileSync.bind(fs, file);
    await free();
    free = null;
    const before = bytes().toString();
    await b.click('#modalCard [data-again]');
    await o.until(`window.__allmylifeUndo && document.querySelector('#modal').hidden && document.querySelectorAll('#lanes [data-ev]').length > 5`, 'Try again after it was let go', 10000);
    eq(JSON.parse(before).events.length, life.events.length, 'the file was changed meanwhile');
    eq((await o.data()).events.length, life.events.length, 'the memories');
    // Held, and a backup restored while it still is: nothing is lost, and nothing is said to be restored.
    const held = fs.readFileSync(file, 'utf8');
    free = await hold(file, 'None');
    await b.reload();
    await said('held again');
    await b.ev(`(localStorage.setItem('test.pick', ${q(good)}), 1)`);
    await b.click('#modalCard [data-restore]');
    await o.asks(/Replace your timeline/, 'the question while it is held');
    await b.click('#modal [data-yes]');
    await o.until(`!document.querySelector('#toast').hidden`, 'nothing is said', 40000);
    expect(!/^Backup restored|restored your/i.test(await o.toast()) , `said while the file is held: ${await o.toast()}`);
    eq(await b.ev(`localStorage.getItem('allmylife.backupLater')`), null, 'the line about a backup is put off, though nothing is restored yet');
    await free();
    free = null;
    // The one that was there is still there, byte for byte: as the timeline, or beside it when the backup took its place since.
    const kept = path.join(dir, 'backups');
    const all = [file, ...(fs.existsSync(kept) ? fs.readdirSync(kept) : []).map((f) => path.join(kept, f))].filter((f) => fs.statSync(f).isFile());
    expect(all.some((f) => fs.readFileSync(f).toString() === held), `the timeline that couldn’t be opened is gone. There is: ${all.map((f) => path.basename(f)).join(', ')}`);
  } finally {
    if (free) await free();
    await b.close();
    [dir, files].forEach(wipe);
  }
}

// ---------- 5. a picture restored comes back with its post ----------
const DAY = '2018-05-12';
async function postBack({ shots }) {
  const dir = folder('postback');
  fs.mkdirSync(path.join(dir, 'photos'));
  const life = demo();
  life.settings = { ...life.settings, tourDone: true, photoPosts: true, seenVersion: require('../package.json').version };
  // A small picture for each, from the example's own (no two the same).
  const src = fs.readdirSync(path.join(__dirname, '..', 'demo', 'photos')).filter((f) => f.endsWith('.thumb.jpg'));
  const pic = (id, cap, extra = {}) => {
    const n = pic.n = (pic.n || 0) + 1;
    fs.writeFileSync(path.join(dir, 'photos', `${id}.jpg`), Buffer.concat([fs.readFileSync(path.join(__dirname, '..', 'demo', 'photos', id === 'pbtram01' ? 'lisbontram.thumb.jpg' : src[n % src.length])), Buffer.from([n])]));
    return { id, file: `${id}.jpg`, thumb: `${id}.jpg`, w: 640, h: 480, key: `fbm-${id.slice(0, 2)}-${id.slice(2)}`, cap, ...extra };
  };
  const post = (id, h, photos, text = '') => ({ id, key: `fbp-${id}`, time: `${DAY}T${h}:00:00`, cat: 'photos', title: '', text, photos });
  const AR = 'أوّل أسبوع في لشبونة 🚋';
  life.layers.push({ id: 'pb_lay', name: 'Facebook photos', icon: '📷', color: '#3b6fd6', kind: 'moment', from: 'facebook:media' });
  const day = (id, extra) => ({ id, layerId: 'pb_lay', title: '', start: DAY, tags: ['Facebook'], notes: '', ...extra });
  life.events.push(
    day('pb_day', { source: { kind: 'facebook', part: 'posts', day: DAY, pics: true }, photos: [pic('pbtram01', 'Tram 28, first week in Lisbon'), pic('pbaaaa01', ''), pic('pbbbbb01', ''), pic('pbcccc01', ''), pic('pbword01', '')],
      posts: [post('p1', '09', ['pbtram01']), post('p2', '10', ['pbaaaa01', 'pbbbbb01', 'pbcccc01']), post('p3', '11', ['pbword01'], AR)] }),
    day('pb_one', { start: '2018-05-20', source: { kind: 'facebook', part: 'posts', day: '2018-05-20', pics: true }, photos: [pic('pbalone1', AR)], posts: [{ ...post('p1', '09', ['pbalone1']), key: 'fbp-alone', time: '2018-05-20T09:00:00' }] }),
    day('pb_alb', { start: '2018-05-25', source: { kind: 'facebook', part: 'media', day: '2018-05-25' }, photos: [pic('pbalbum1', 'First'), pic('pbalbum2', 'Second'), pic('pbalbum3', 'Third')] }),
    // Two posts of one minute, from a file so old that they have no key: only one of them says something.
    day('pb_two', { start: '2018-05-21', source: { kind: 'facebook', part: 'posts', day: '2018-05-21', pics: true }, photos: [pic('pbkeya01', ''), pic('pbkeyb01', '')],
      posts: [{ ...post('p1', '09', ['pbkeya01']), key: '', time: '2018-05-21T09:00:00' }, { ...post('p2', '09', ['pbkeyb01'], 'Other words'), key: '', time: '2018-05-21T09:00:00' }] }),
    // The same words a year apart have the same key; and two posts of one minute that are alike in everything but their pictures.
    ...['2016', '2017'].map((y) => day(`pb_same${y}`, { start: `${y}-06-01`, source: { kind: 'facebook', part: 'posts', day: `${y}-06-01`, pics: true }, photos: [pic(`pbsame${y}`, '')],
      posts: [{ ...post('same', '09', [`pbsame${y}`], 'Happy birthday'), key: 'fbp-same', id: `same${y}`, time: `${y}-06-01T09:00:00` }] })),
    day('pb_like', { start: '2015-05-21', source: { kind: 'facebook', part: 'posts', day: '2015-05-21', pics: true }, photos: [pic('pblikea1', ''), pic('pblikeb1', '')],
      posts: ['a', 'b'].map((x) => ({ ...post('like', '09', [`pblike${x}1`]), key: '', id: `like${x}`, time: '2015-05-21T09:00:00' })) }),
    // Two posts of one minute with the same words, both with a second picture, so both stay when one goes.
    day('pb_twin', { start: '2014-05-21', source: { kind: 'facebook', part: 'posts', day: '2014-05-21', pics: true }, photos: ['pbtwina1', 'pbtwina2', 'pbtwinb1', 'pbtwinb2'].map((x) => pic(x, '')),
      posts: ['a', 'b'].map((x) => ({ ...post('twin', '09', [`pbtwin${x}1`, `pbtwin${x}2`], 'Same words'), key: '', id: `twin${x}`, time: '2014-05-21T09:00:00' })) }),
    // A post with a picture and one with words only, of the same minute and with the same id: each is unique on its own day.
    day('pb_idpic', { start: '2013-05-21', source: { kind: 'facebook', part: 'posts', day: '2013-05-21', pics: true }, photos: [pic('pbidpic1', '')], posts: [{ ...post('p1', '09', ['pbidpic1'], 'With a picture'), key: '', time: '2013-05-21T09:00:00' }] }),
    day('pb_idtxt', { start: '2013-05-21', source: { kind: 'facebook', part: 'posts', day: '2013-05-21' }, posts: [{ ...post('p1', '09', [], 'Only words'), key: '', time: '2013-05-21T09:00:00' }] }),
    { id: 'pb_mine', layerId: life.events[0].layerId, title: 'My own memory', start: '2018-06-01', photos: [pic('pbmine01', '')] },
  );
  // Records of a damaged file, and of a newer AllMyLife: nothing of them stops the start.
  life.deletedFrom = [null, 7, {}, { id: 'no such/id', from: [] }, { id: 'pbmine01', from: 'x' }, { id: 'pbmine01', from: [null, { ev: '<b>', day: {} }, { ev: 'pb_day', day: { start: 'never', source: { kind: 'facebook', part: 'posts', day: DAY } } }] },
    { id: 'rec1', ev: '<b>', day: {}, pics: { a: {} } }, { id: 'rec2', ev: 'pb_day', day: { start: DAY, source: { kind: 'facebook', part: 'posts', day: DAY } }, pics: { 'no such/id': {} } },
    { id: 'rec3', ev: 'pb_day', order: [5, 'x y'], day: { layerId: '"><img>', start: DAY, source: { kind: 'facebook', part: 'posts', day: DAY, pics: true } }, pics: { '10enogbp': { cover: 'no', own: 7 } }, posts: [null, { p: 5 }, { p: { id: '<i>', key: 'k', text: 9 }, gone: 'yes', order: ['a b', 3] }] }];
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify(life));
  const b = await require('./browser.cjs').open({ dataDir: dir, width: 1400, height: 900, env: HOOKS, dark: process.env.ALLMYLIFE_TEST_DARK === '1' });
  const o = tools(b, shots, 'postback');
  // A day as it is told: its posts with their pictures, its own pictures, its words.
  const days = (day = DAY) => b.ev(`__allmylifeUndo.live().events.filter((e) => e.source && e.source.day === ${q(day)}).map((e) => ({ id: e.id, pics: !!e.source.pics, title: e.title === 'Untitled' ? 'Photos and videos you posted' : e.title, notes: e.notes, items: e.items || [], cover: e.coverItem || null, tags: e.tags, layer: e.layerId, posts: (e.posts || []).map((p) => [p.key, p.text, p.items || []]) }))`);
  const kept = () => b.ev(`(__allmylifeUndo.live().deletedFrom || []).flatMap((r) => Object.keys(r.pics || { [[...r.id].reverse().join('')]: 1 })).map((x) => [...x].reverse().join('')).sort()`);
  const removed = () => b.ev(`(() => { const r = __allmylifeUndo.live().removedImports || {}; return [(r.posts || []).length, (r.media || []).length, (r.postMedia || []).length]; })()`);
  const view = (v) => b.ev(`(__allmylifePhotos.open({ view: ${q(v)} }), 1)`);
  const pick = (ids) => b.ev(`(__allmylifePhotos.pick(${q(ids)}), 1)`);
  const dead = (id, yes) => o.until(`!!__allmylifeUndo.lib.item(${q(id)}).deleted_at === ${yes}`, `${id} ${yes ? 'isn’t deleted' : 'isn’t restored'}`);
  const act = (k) => b.ev(`(__allmylifePhotos.act(${q(k)}), 1)`);
  const button = () => b.ev(`(document.querySelector('.pw-bar [data-act="restore"]') || {}).textContent`);
  const del = async (ids, re = /^Delete /) => {
    await view('all');
    await pick(ids);
    await act('delete');
    await o.asks(re, `deleting ${ids}`);
    await o.press('#modal [data-yes]');
    for (const id of ids) await dead(id, true);
  };
  const restore = async (ids, label) => {
    await view('deleted');
    await pick(ids);
    if (label) eq(await button(), label, `the button for ${ids}`);
    await act('restore');
    for (const id of ids) await dead(id, false);
    await sleep(80);
  };
  let LIVE = null;
  try {
    await o.until(`window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded && (__allmylifeUndo.live().events.find((e) => e.id === 'pb_day') || {}).items?.length === 5`, 'the start with a damaged list', 15000);
    eq(await kept(), ['pbgone01'], 'what is read of a damaged list');
    eq(await b.ev(`__allmylifeUndo.live().deletedFrom.every((r) => Object.keys(r.pics).every((x) => r.order.includes(x)))`), true, 'a list without its order isn’t mended');
    const was = await days();
    LIVE = await b.ev(`JSON.parse(JSON.stringify(__allmylifeUndo.live().events.find((e) => e.id === 'pb_day')))`);

    // 1. Its post is only that picture: said before, and both are back, in place.
    await del(['pbtram01'], /^Delete 1 photo\? ?It goes to Recently deleted.*Its post shows nothing else, so it goes too\. Restore brings both back\./);
    eq([(await days())[0].posts.length, await kept()], [2, ['pbtram01']], 'after deleting the picture');
    await view('deleted');
    await pick(['pbtram01']);
    eq(await button(), 'Restore both', 'the button');
    expect(await o.is(`document.querySelector('[data-pho="pbtram01"] .pw-post')`), 'the picture’s post isn’t shown on it');
    await o.shot('bin');
    await b.ev(`(document.querySelector('[data-pw-list]').focus(), 1)`);
    await b.key('Home');
    await b.key('Enter');
    await o.until(`!document.querySelector('#lightbox').hidden`, 'the big view');
    const big = await o.text('#lightbox .lb-about');
    expect(/Tram 28, first week in Lisbon/.test(big) && /Picture and its post/.test(big), `the big view says “${big}”`);
    await o.shot('big');
    await b.key('Escape');
    await restore(['pbtram01']);
    eq(await days(), was, 'the day after Restore both');
    eq([await o.toast(), await o.text('#toast button'), await kept(), await removed()], ['The picture and its post are back', 'Show post', [], [0, 0, 0]], 'after Restore both');
    await o.shot('back');
    await o.press('#toast button');
    await o.until(`document.body.classList.contains('sheet-open') && !!document.querySelector('.ds-post[data-post="p1"]')`, 'Show post');
    await sleep(400);
    expect(await o.is(`(() => { const r = document.querySelector('.ds-post[data-post="p1"]').getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; })()`), 'the post is out of sight');
    await o.shot('post');
    // Undo and Redo of both steps.
    await o.undo();
    await dead('pbtram01', true);
    eq([(await days())[0].posts.length, await kept()], [2, ['pbtram01']], 'Undo of Restore');
    await o.undo();
    eq([await days(), await kept()], [was, []], 'Undo of Delete');

    // 2. The last of its day, and its layer gone meanwhile: the day is made again, after a restart too.
    const one = await days('2018-05-20');
    await del(['pbalone1']);
    eq(await days('2018-05-20'), [], 'the day that had nothing else');
    await b.ev('__allmylifeUndo.save()');
    await b.reload();
    await o.until('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded', 'the second start', 15000);
    eq(await kept(), ['pbalone1'], 'after a restart');
    await restore(['pbalone1'], 'Restore both');
    eq(await days('2018-05-20'), one, 'the day made again');
    await o.undo();
    await b.ev(`(__allmylifeUndo.change((d) => { d.layers = d.layers.filter((l) => l.id !== 'pb_lay'); for (const e of d.events) if (e.layerId === 'pb_lay') e.layerId = 'pb_gone'; d.events = d.events.filter((e) => e.layerId !== 'pb_gone'); }, 'Delete the layer'), 1)`);
    await restore(['pbalone1'], 'Restore both');
    const again = (await days('2018-05-20'))[0];
    expect(again && await o.is(`__allmylifeUndo.live().layers.some((l) => l.id === ${q(again.layer)})`), 'the day is on no layer');
    eq({ ...again, layer: 'pb_lay' }, one[0], 'the day on a new layer');
    await o.undo();
    await o.undo();
    // An import made that day again meanwhile: into that one, never a second day.
    await b.ev(`(__allmylifeUndo.change((d) => { d.events.push({ id: 'pb_new', layerId: 'pb_lay', title: '', start: '2018-05-20', end: '', notes: '', links: [], people: [], tags: ['Facebook'], related: [], place: null, source: { kind: 'facebook', part: 'posts', day: '2018-05-20', pics: true }, posts: [{ id: 'p1', key: 'fbp-other', time: '2018-05-20T08:00:00', cat: 'status', title: '', text: 'Another' }] }); }, 'Import'), 1)`);
    await restore(['pbalone1'], 'Restore both');
    eq((await days('2018-05-20')).map((e) => [e.id, e.posts.map((p) => [p[0], p[2]])]), [['pb_new', [['fbp-other', []], ['fbp-alone', ['pbalone1']]]]], 'the day an import made again');
    await o.undo();
    await o.undo();
    await o.undo();
    eq(await days('2018-05-20'), one, 'everything undone');

    // 3. A post of three, deleted one by one and restored in another order: one post, in its order.
    for (const id of ['pbbbbb01', 'pbaaaa01', 'pbcccc01']) await del([id]);
    eq((await days())[0].posts.map((p) => p[0]), ['fbp-p1', 'fbp-p3'], 'the post of three gone');
    await restore(['pbbbbb01'], 'Restore both');
    await view('deleted');
    await pick(['pbaaaa01']);
    eq(await button(), 'Restore', 'its post is back already');
    await restore(['pbaaaa01']);
    eq(await o.toast(), 'The picture is back in its post', 'into its post');
    // Undo's record of it doesn't name the one still deleted: that one can be deleted for good.
    eq(await b.ev(`/[^-]pbcccc01/.test(JSON.stringify(__allmylifeUndo.history().past.slice(-1)))`), false, 'the step names a picture that stays deleted');
    await restore(['pbcccc01']);
    eq(await days(), was, 'the post of three, whole again, and its day in its order');
    // All of them at once, pressed twice.
    await del(['pbaaaa01', 'pbbbbb01', 'pbcccc01', 'pbtram01'], /2 posts that show nothing else go too\. Restore brings them back\./);
    await view('deleted');
    await pick(['pbcccc01', 'pbtram01', 'pbbbbb01', 'pbaaaa01']);
    eq(await button(), 'Restore with posts', 'several');
    const s0 = await o.steps();
    await b.ev(`(__allmylifePhotos.act('restore'), __allmylifePhotos.act('restore'), 1)`);
    await dead('pbaaaa01', false);
    await sleep(300);
    eq([await o.steps() - s0, (await days())[0].posts, await o.toast()], [1, was[0].posts, 'Restored 4 photos and 2 posts'], 'several at once');

    // 4. A post with words stays, on the day of posts; its picture goes back to it, and both to the day of pictures.
    await del(['pbword01'], /Recently deleted, where you can restore it until you empty it\.(?!.*post)/);
    eq((await days()).map((e) => [e.pics, e.posts.map((p) => [p[0], p[1], p[2].length])]).sort(), [[false, [['fbp-p3', AR, 0]]], [true, [['fbp-p1', '', 1], ['fbp-p2', '', 3]]]], 'a post with words');
    await restore(['pbword01'], 'Restore');
    eq([(await days()).length, (await days())[0].posts, await o.toast()], [1, was[0].posts, 'The picture is back in its post'], 'back in a post with words');
    // That post deleted by you since: only the picture comes back.
    await del(['pbword01']);
    await b.ev(`(__allmylifeUndo.change((d) => { d.events = d.events.filter((e) => !(e.source && e.source.day === ${q(DAY)} && !e.source.pics)); }, 'Delete the post'), 1)`);
    await restore(['pbword01'], 'Restore');
    eq([(await days()).map((e) => e.posts.length), await o.toast(), await kept()], [[2], 'Restored 1 photo', []], 'a post you deleted');

    // 5. A day of an album: back on it, in its place. A memory of yours: as ever.
    const alb = await days('2018-05-25');
    await del(['pbalbum2']);
    await restore(['pbalbum2'], 'Restore');
    eq([await days('2018-05-25'), await o.toast(), await o.text('#toast button')], [alb, 'The picture is back on its day', 'Show day'], 'an album’s day');
    await del(['pbmine01']);
    eq(await kept(), [], 'a memory of yours keeps its own place');
    await restore(['pbmine01'], 'Restore');
    eq(await o.toast(), 'Restored 1 photo', 'a memory of yours');

    // 6. A post brought back by one of its pictures and then deleted by you: the other one doesn't bring it back again.
    await b.ev(`(__allmylifeUndo.change((d) => { d.events = d.events.filter((e) => !(e.source && e.source.day === ${q(DAY)})); d.events.push(JSON.parse(${q(JSON.stringify(LIVE))})); }, 'As it was'), 1)`);
    await del(['pbaaaa01', 'pbbbbb01', 'pbcccc01']);
    await restore(['pbaaaa01'], 'Restore both');
    await b.ev(`(__allmylifeUndo.change((d) => { const e = d.events.find((x) => x.id === 'pb_day'); e.posts = e.posts.filter((p) => p.key !== 'fbp-p2'); e.photos = e.photos.filter((x) => x.id !== 'pbaaaa01'); }, 'Delete the post'), 1)`);
    await restore(['pbbbbb01'], 'Restore');
    eq([(await days())[0].posts.map((p) => p[0]), await o.toast()], [['fbp-p1', 'fbp-p3'], 'Restored 1 photo'], 'a post you deleted after its first picture was back');
    await restore(['pbcccc01']);

    // 7. Two posts of the same minute without a key: the one that went is made again, and its picture never lands in the other.
    const two = await days('2018-05-21');
    await del(['pbkeya01'], /Its post shows nothing else, so it goes too/);
    await restore(['pbkeya01'], 'Restore both');
    // (Which of the two comes first says nothing: they are of the same minute.)
    const either = (list) => list.map((e) => ({ ...e, posts: e.posts.map(q).sort() }));
    eq(either(await days('2018-05-21')), either(two), 'two posts of one minute');
    // The one with words loses its picture, waits on another day, and gets it back.
    await del(['pbkeyb01']);
    await restore(['pbkeyb01'], 'Restore');
    eq(either(await days('2018-05-21')).map((e) => [e.pics, e.items, e.posts]), either(two).map((e) => [e.pics, e.items, e.posts]), 'the one with words');

    // 8. What a post says is kept once, not with each of its pictures; and on which side you had taken a picture out stays so.
    await b.ev(`(__allmylifeUndo.change((d) => { d.removedImports = { posts: [], media: ['fbm-pb-word01'], postMedia: [] }; }, 'Taken out'), 1)`);
    await del(['pbword01']);
    eq(await b.ev(`JSON.stringify(__allmylifeUndo.live().deletedFrom).includes(${q(AR)})`), false, 'its words are kept a second time');
    await restore(['pbword01']);
    eq(await b.ev(`__allmylifeUndo.live().removedImports.media`), ['fbm-pb-word01'], 'taken out of the photos’ day, before');

    // 9. Its layer is another platform's by now: on this platform's own.
    await del(['pbalone1']);
    await b.ev(`(__allmylifeUndo.change((d) => { d.settings.socialLayers = 'own'; d.layers.find((l) => l.id === 'pb_lay').from = 'instagram:media'; }, 'Other layers'), 1)`);
    await restore(['pbalone1'], 'Restore both');
    eq(await b.ev(`(() => { const d = __allmylifeUndo.live(); const e = d.events.find((x) => x.source && x.source.day === '2018-05-20'); return (d.layers.find((l) => l.id === e.layerId) || {}).from; })()`), 'facebook:media', 'the layer it is on');
    await b.ev(`(__allmylifeUndo.change((d) => { for (const l of d.layers) if (l.id === 'pb_lay') l.from = 'facebook:media'; }, 'Layers as before'), 1)`);

    // 10. Its day is full by now: the picture is on it, and it says that the post isn't.
    await del(['pbtram01']);
    await b.ev(`(__allmylifeUndo.change((d) => { const e = d.events.find((x) => x.id === 'pb_day'); for (let i = 0; e.posts.length < 1000; i++) e.posts.push({ id: 'full' + i, key: 'fbp-full' + i, time: '${DAY}T12:00:00', cat: 'status', title: '', text: 'Post ' + i }); }, 'A thousand posts'), 1)`);
    await restore(['pbtram01'], 'Restore both');
    eq([(await days())[0].posts.length, (await days())[0].items.includes('pbtram01'), await o.toast()], [1000, true, 'Restored 1 photo, but not a post that went with it: that day already has 1,000 posts.'], 'a full day');

    // 10b. The other year's post has the same key: each picture goes to its own.
    const who = (list) => list.map((e) => [e.items, e.posts]);
    const same = [who(await days('2016-06-01')), who(await days('2017-06-01'))];
    await del(['pbsame2017']);
    await restore(['pbsame2017']);
    eq([who(await days('2016-06-01')), who(await days('2017-06-01'))], same, 'the same words a year apart');
    // Two posts alike in everything: both come back, each with its own picture.
    const like = await days('2015-05-21');
    await del(['pblikea1', 'pblikeb1']);
    await restore(['pblikea1']);
    await restore(['pblikeb1']);
    eq(who(either(await days('2015-05-21'))), who(either(like)), 'two posts that are alike');
    // The words of a post without a key changed while its picture waited: it is the same post.
    await del(['pbkeyb01']);
    await b.ev(`(__allmylifeUndo.change((d) => { for (const e of d.events) for (const p of e.posts || []) if (p.text === 'Other words') p.text = 'New words'; }, 'Edit the post'), 1)`);
    await restore(['pbkeyb01']);
    eq((await days('2018-05-21')).flatMap((e) => e.posts).filter((x) => x[1] === 'New words'), [['', 'New words', ['pbkeyb01']]], 'a post whose words changed meanwhile');
    // Two posts with the same words that both stay: each picture goes back to its own, deleted together or one after the other.
    const twin = await days('2014-05-21');
    await del(['pbtwina1', 'pbtwinb1']);
    await restore(['pbtwina1', 'pbtwinb1']);
    eq(who(either(await days('2014-05-21'))), who(either(twin)), 'two posts with the same words, deleted together');
    await del(['pbtwina1']);
    await del(['pbtwinb1']);
    await restore(['pbtwina1', 'pbtwinb1']);
    eq(who(either(await days('2014-05-21'))), who(either(twin)), 'two posts with the same words, one after the other');
    // The post's id is another post's on the other day of that date.
    const words = async () => (await days('2013-05-21')).flatMap((e) => e.posts).sort((x, y) => (x[1] < y[1] ? -1 : 1));
    const ids = await words();
    await del(['pbidpic1']);
    await restore(['pbidpic1']);
    eq(await words(), ids, 'the same id on two days of one date');
    // Undo of a restore that brought another library (one that never had that picture): where it was is still known.
    await del(['pbmine01', 'pbalbum3']);
    const known = (await kept()).filter((x) => x === 'pbalbum3');
    await b.ev('__allmylifeUndo.save()');
    await sleep(300);
    const lib = path.join(dir, 'other.db');
    fs.copyFileSync(path.join(dir, 'library.db'), lib);
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(lib);
    db.exec("PRAGMA foreign_keys = OFF; DELETE FROM items WHERE id = 'pbalbum3'");
    db.close();
    const { zipOf } = require('./library-restore.cjs');
    const now = JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8'));
    const zip = zipOf([['allmylife.json', JSON.stringify({ ...now, events: now.events.slice(0, 3), deletedFrom: [] })], ['library.db', fs.readFileSync(lib)]]);
    fs.rmSync(lib);
    await b.ev('(__allmylifePhotos.close && __allmylifePhotos.close(), 1)');
    await b.ev(`(() => { const u = Uint8Array.from(atob(${q(zip.toString('base64'))}), (c) => c.charCodeAt(0)); const t = new DataTransfer(); t.items.add(new File([u], 'AllMyLife backup 2026-12-03.zip', { type: 'application/zip' })); const i = document.querySelector('#importFile'); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await o.asks(/^Replace your timeline/, 'a backup with another library');
    await o.press('#modal [data-yes]');
    await o.until(`__allmylifeUndo.live().events.length === 3 && !__allmylifeUndo.lib.item('pbalbum3')`, 'it isn’t restored', 20000);
    await sleep(500);
    await o.undo();
    await o.until(`!!__allmylifeUndo.lib.item('pbalbum3')`, 'Undo of the restore', 20000);
    await sleep(500);
    eq((await kept()).filter((x) => x === 'pbalbum3'), known, 'where a picture was, after Undo of a restore with another library');
    await restore(['pbmine01', 'pbalbum3']);

    // 11. Deleted for good: nothing of it stays noted, at once.
    await del(['pbword01', 'pbalone1']);
    await b.ev('__allmylifeUndo.save()');
    eq(await kept(), ['pbalone1', 'pbword01'], 'before they go for good');
    await view('deleted');
    for (let i = 0; i < 4 && (await kept()).length === 2; i++) {
      fs.rmSync(path.join(dir, 'undo-history.json'), { force: true }); // (Undo and the daily copies would keep them)
      for (const f of fs.existsSync(path.join(dir, 'backups')) ? fs.readdirSync(path.join(dir, 'backups')) : []) if (/^(allmylife-|library-)/.test(f)) fs.rmSync(path.join(dir, 'backups', f));
      await pick(['pbword01']);
      await act('purge');
      await o.asks(/for good/, 'deleting for good');
      await o.press('#modal [data-yes]');
      await o.until(`!document.querySelector('#modal').hidden && /Nothing was deleted yet/.test(document.querySelector('#modalCard').textContent) || /Deleted .* for good/.test(document.querySelector('#toast').textContent)`, 'the end of it', 15000);
      if (await o.is(`!document.querySelector('#modal').hidden`)) await b.key('Escape'), await sleep(900);
    }
    eq(await kept(), ['pbalone1'], 'where a picture was, after it went for good');
    await b.ev('__allmylifeUndo.save()');
    await o.until(`document.querySelector('#savePill').classList.contains('saved')`, 'it isn’t saved');
    await sleep(300);
    expect(!/10drowbp|pbword01"/.test(JSON.stringify(JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8')).deletedFrom)), 'the saved file still says where it was');

    // 12. A picture goes for good whose place is noted together with a neighbour's: Undo of the neighbour's steps still
    // works, forgets no step, and never brings back where the other one was.
    await del(['pbalbum1']);
    await b.ev('(__allmylifeUndo.history().past.length = 0, 1)'); // (long ago: Undo doesn't know it any more)
    await del(['pbalbum2']);
    await restore(['pbalbum2']);
    const album = await days('2018-05-25');
    await b.ev('__allmylifeUndo.save()');
    const old = path.join(dir, 'backups');
    for (let i = 0; i < 4 && (await kept()).includes('pbalbum1'); i++) {
      await view('deleted');
      for (const f of fs.existsSync(old) ? fs.readdirSync(old) : []) if (/^(allmylife-|library-)/.test(f)) fs.rmSync(path.join(old, f));
      await pick(['pbalbum1']);
      await act('purge');
      await o.asks(/for good/, 'deleting the neighbour for good');
      await o.press('#modal [data-yes]');
      await o.until(`!document.querySelector('#modal').hidden && /Nothing was deleted yet/.test(document.querySelector('#modalCard').textContent) || /Deleted .* for good/.test(document.querySelector('#toast').textContent)`, 'the end of it', 15000);
      if (await o.is(`!document.querySelector('#modal').hidden`)) await b.key('Escape'), await sleep(900);
    }
    eq([await o.steps(), (await kept()).filter((x) => /album/.test(x))], [2, []], 'the steps and the places after it');
    await o.undo();
    await dead('pbalbum2', true);
    eq([await o.steps(), (await kept()).filter((x) => /album/.test(x))], [1, ['pbalbum2']], 'Undo of the neighbour’s Restore');
    await o.undo();
    await dead('pbalbum2', false);
    eq([await o.steps(), (await kept()).filter((x) => /album/.test(x)), await days('2018-05-25')], [0, [], album], 'Undo of its Delete');
    for (const yes of [true, false]) {
      await b.ev('Promise.resolve(__allmylifeUndo.redo()).then(() => 1)');
      await dead('pbalbum2', yes);
    }
    eq([await o.steps(), (await kept()).filter((x) => /album/.test(x)), await days('2018-05-25')], [2, [], album], 'both again');
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 400)}`);
  } finally {
    await b.close();
    wipe(dir);
  }
}

// "Back up everything" in the real app: one button for the timeline's file and the copy of Photos and Videos, in one folder.
async function everything({ shots } = {}) {
  const K = require('./library-keep.cjs');
  const { desktop } = require('./import-drawer.cjs');
  const o = await K.ready('everything', { files: 12 });
  const elsewhere = path.join(o.box, 'Not here'); // where a file goes that would have opened a Save window
  const drive = path.join(o.box, 'النسخة 🛟 Backup é');
  for (const d of [elsewhere, drive]) fs.mkdirSync(d);
  // (In a folder of its own: the app keeps when the last backup was beside it.)
  const data = path.join(o.box, 'old computer', 'data');
  const env = { ALLMYLIFE_DATA_DIR: data, ALLMYLIFE_TEST_IMPORT_TO: drive, ALLMYLIFE_TEST_HOOKS: '1', ALLMYLIFE_TEST_FULL: o.full, ALLMYLIFE_TEST_BACKUP_TO: elsewhere };
  const root = path.join(__dirname, '..');
  const zips = (d = drive) => fs.readdirSync(d).filter((f) => /\.zip$/.test(f)).sort();
  let b = null;
  try {
    await o.s.stop();
    fs.mkdirSync(path.dirname(data));
    fs.renameSync(o.dir, data);
    // A life worth reminding of: ten memories.
    const file = path.join(data, 'allmylife.json');
    const seed = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (let i = 0; i < 10; i++) seed.events.push({ id: `rem${i}`, layerId: seed.layers[0].id, title: `ذكرى ${i} 🎈`, start: `20${10 + i}-05-05`, end: null, precision: 'day', tags: [], photos: [], videos: [] });
    seed.settings = { ...seed.settings, seenVersion: require('../package.json').version, tourDone: true };
    fs.writeFileSync(file, JSON.stringify(seed));
    b = await desktop(root, env);
    let t = tools(b, shots, 'everything');
    const card = () => t.text('[data-backup-row]');
    const says = (re, what, ms = 40000) => b.waitFor(`${re}.test((document.querySelector('[data-backup-row]') || { textContent: '' }).textContent.replace(/\\s+/g, ' '))`, ms).catch(async () => { throw new Error(`${what}. The card says “${await card()}”, the window “${(await t.modal()).slice(0, 300)}”, the message “${await t.toast()}”`); });
    const said = (re, what, ms = 40000) => b.waitFor(`${re}.test(document.querySelector('#toast:not([hidden])')?.textContent || '')`, ms).catch(async () => { throw new Error(`${what}. The message is “${await t.toast()}”; the card says “${await card()}”`); });
    const hush = () => b.ev(`(document.querySelector('#toast').hidden = true, 1)`);
    const quiet = () => b.waitFor(`document.querySelector('[data-backup]:not(:disabled)')`, 40000);
    const nothing = async (what) => { await sleep(600); eq([zips(), zips(elsewhere)], [[], []], what); };

    // ─── no backup yet: the header doesn't promise one, and a quiet line says so ───
    eq(await t.text('#savePill .lbl'), 'Saved on this computer', 'the header');
    await t.until(`!document.querySelector('#backupRemind').hidden`, 'no line about the backup', 10000);
    eq(await t.text('#backupRemind span'), 'Your life has no backup yet.', 'the line under the header');
    await t.shot('line');
    // Its link opens the card; where the backup goes has to be asked, so nothing begins by itself.
    await t.press('#backupRemind [data-remind="go"]');
    await t.until(`document.activeElement.matches('[data-backup]')`, 'the keyboard isn’t on the button');
    expect(/^Your backup ?One copy of everything, on another drive\..*Timeline ?No backup yet.*Photos, videos and documents ?No backup yet.*Back up everything ?Restore from backup…/.test(await card()), `the card before the first backup: “${await card()}”`);
    await t.shot('none');
    await nothing('the link alone made a backup');
    // Called off at the question: nothing at all is made.
    await t.press('[data-backup]');
    await t.asks(/Back up your Photos and Videos folder here\?/, 'the folder');
    await t.shot('ask');
    await t.press('#modalCard [data-close]');
    await quiet();
    await nothing('called off, but a backup was made');
    expect(/Photos, videos and documents ?No backup yet/.test(await card()), 'called off, but a folder was remembered');

    // ─── pressed twice at once ───
    await b.ev(`(() => { const x = document.querySelector('[data-backup]'); x.click(); x.click(); return 1; })()`);
    await t.asks(/Back up your Photos and Videos folder here\?/, 'the folder');
    fs.writeFileSync(o.full, 'slow:120');
    await t.press('#modalCard [data-yes]');
    await says(/Photos, videos and documents ?Backing up…/, 'the photos’ half doesn’t say that it is going');
    await says(/✓ ?Timeline ?today at/, 'the timeline’s half');
    await t.shot('going');
    expect(await t.is(`document.querySelector('[data-backup]').disabled`), 'it can be begun again while it is going');
    fs.rmSync(o.full);
    await said(/^Everything is backed up in /, 'nothing says that all of it is done');
    await says(/✓ ?Timeline ?today at .*✓ ?Photos, videos and documents ?today at/, 'both halves');
    await t.shot('done');
    eq([zips().length, zips(elsewhere).length], [1, 0], 'files made by one backup, and Save windows');
    const [here, there] = [K.bytesOf(o.pv), K.bytesOf(drive)];
    eq(Object.keys(here).filter((f) => !f.startsWith('.allmylife/') && there[f] !== here[f]), [], 'photos that aren’t beside it');
    expect(await t.is(`document.querySelector('#backupRemind').hidden`), 'the line is still there after a backup');
    // The first file is never written over, however soon the next one comes.
    const first = fs.readFileSync(path.join(drive, zips()[0]));
    await hush();
    await t.press('[data-backup]');
    await said(/^Everything is backed up in /, 'the second backup');
    eq([zips().length, zips().some((z) => fs.readFileSync(path.join(drive, z)).equals(first))], [2, true], 'the first file after a second backup');

    // ─── closed at once: it goes on, and its end is said ───
    await hush();
    await quiet();
    await b.ev(`(document.querySelector('[data-backup]').click(), document.querySelector('#modal form [type="submit"]').click(), 1)`);
    await said(/^Everything is backed up in /, 'a backup whose window was closed at once');
    eq(zips().length, 3, 'files after it');

    // ─── the drive is away: asked for, never put somewhere else ───
    const away = `${drive} away`;
    fs.renameSync(drive, away);
    const open = async () => {
      await b.ev(`(document.querySelector('#toast').hidden = true, document.querySelector('#menu [data-act="export"]').click(), 1)`);
      await t.until(`document.querySelector('[data-backup]')`, 'Back up… doesn’t open the card');
    };
    await open();
    await says(/Photos, videos and documents ?Drive not connected.*Connect its drive/, 'the card without its drive');
    await t.shot('away');
    await quiet();
    await t.press('[data-backup]');
    await t.asks(/Your backup isn’t connected.*Connect its drive, then try again\./, 'the drive');
    await t.shot('away-ask');
    await t.press('#modalCard [data-yes]');
    await b.waitFor(`document.querySelector('form.settings')`, 5000);
    await t.asks(/Your backup isn’t connected/, 'the drive, still away');
    eq([fs.existsSync(drive) && fs.readdirSync(drive), zips(elsewhere)], [false, []], 'made though the drive is away');
    fs.renameSync(away, drive);
    await t.press('#modalCard [data-yes]');
    await said(/^Everything is backed up in /, 'after the drive came back');
    eq([zips().length, zips(elsewhere).length], [4, 0], 'files after it');

    // ─── the drive fills up under the photos: the timeline is safe, and the card says what isn't ───
    const lost = Object.keys(K.bytesOf(drive)).filter((x) => /\.bmp$/.test(x)).slice(0, 4);
    for (const f of lost) fs.rmSync(path.join(drive, ...f.split('/')));
    fs.writeFileSync(o.full, 'tmp:2');
    await quiet();
    await hush();
    await t.press('[data-backup]');
    await says(/✓ ?Timeline ?today at .*! ?Photos, videos and documents.*The last try stopped: the backup’s drive is full\./, 'a full drive');
    await t.shot('full');
    expect(!/Everything is backed up/.test(await t.toast()) || (await t.is(`document.querySelector('#toast').hidden`)), 'it says that everything is backed up');
    fs.rmSync(o.full);
    // Stopped by hand, then finished.
    fs.writeFileSync(o.full, 'slow:300');
    await quiet();
    await t.press('[data-backup]');
    await says(/Photos, videos and documents ?Backing up…/, 'the third try');
    await b.waitFor(`document.querySelector('[data-keep="mirror"] [data-k="stop"]')`, 10000);
    await t.press('[data-keep="mirror"] [data-k="stop"]');
    fs.rmSync(o.full);
    await says(/files? (isn’t|aren’t) in it yet/, 'after Stop');
    await hush();
    await quiet();
    await t.press('[data-backup]');
    await said(/^Everything is backed up in /, 'after a stopped one');
    eq(b.errors, [], 'errors in the window');
    await b.quit();
    b = null;

    // ─── a new computer: what was made brings everything back ───
    const was = K.bytesOf(o.pv);
    const now = JSON.parse(fs.readFileSync(file, 'utf8'));
    const fresh = path.join(o.box, 'new computer', 'data');
    fs.renameSync(o.pv, `${o.pv} lost`);
    const zip = path.join(drive, zips().map((z) => [fs.statSync(path.join(drive, z)).mtimeMs, z]).sort((x, y) => x[0] - y[0]).pop()[1]);
    fs.mkdirSync(path.join(fresh, 'photos'), { recursive: true });
    fs.writeFileSync(path.join(fresh, 'allmylife.json'), JSON.stringify({ version: 2, updatedAt: 'x', settings: seed.settings, layers: seed.layers, events: [] }));
    b = await desktop(root, { ...env, ALLMYLIFE_DATA_DIR: fresh, ALLMYLIFE_TEST_RESTORE_FROM: zip, ALLMYLIFE_TEST_PICTURES: path.join(o.box, 'New pictures') });
    t = tools(b, shots, 'everything');
    expect(await t.is(`document.querySelector('#backupRemind').hidden`), 'an empty timeline is told to make a backup');
    await b.ev(`(document.querySelector('#menu [data-act="settings"]').click(), document.querySelector('#modal [data-restore]').click(), 1)`);
    await t.asks(/Replace your timeline/, 'the restore');
    await t.press('#modalCard [data-yes]');
    await said(/^Backup restored/, 'the restore');
    eq((await t.data()).events.length, now.events.length, 'memories that came back');
    expect(await t.is(`document.querySelector('#backupRemind').hidden`), 'just after a restore it says that there is no backup');
    // Its photos aren't here yet: said, with the way to them.
    await said(/^Backup restored.* The other \d+ photos.* aren’t on this computer yet\. ?Find them…$/, 'nothing says that the photos are still missing');
    await t.shot('restored');
    await t.press('#toast button');
    await t.until(`document.activeElement.matches('[data-k="bring"]:not(:disabled)')`, 'nothing offers to bring the photos back', 20000);
    await t.shot('new-computer');
    await t.press('[data-k="bring"]');
    await t.asks(/Bring your .* back\?/, 'bringing them back');
    expect((await t.modal()).includes(path.join(o.box, 'New pictures')), `where the photos would go: “${await t.modal()}”`); // (before anything is written)
    await t.press('#modalCard [data-yes]');
    await b.waitFor(`/^Your .* are back|are in their new folder/.test(document.querySelector('#toast').textContent) || !/can’t be reached/.test(document.querySelector('[data-keep="folder"]')?.textContent || 'can’t be reached')`, 40000);
    await b.waitFor(`LLKeep.state().st.folder.state === 'ok' && (!LLKeep.state().st.job || !['copying', 'looking', 'finishing'].includes(LLKeep.state().st.job.phase))`, 40000);
    const dir = await b.ev('LLKeep.state().st.folder.dir');
    expect(dir.startsWith(path.join(o.box, 'New pictures')), `the photos were brought back outside the test: ${dir}`);
    const got = K.bytesOf(dir);
    eq(Object.keys(was).filter((f) => !f.startsWith('.allmylife/') && got[f] !== was[f]), [], 'files that didn’t come back as they were');
    eq(Object.keys(got).filter((f) => !f.startsWith('.allmylife/') && !(f in was)), [], 'files that came along and aren’t photos');
    await t.shot('back');
    eq(b.errors, [], 'errors on the new computer');
    await b.quit();
    b = null;
  } catch (err) {
    if (b && shots) await b.shot(path.join(shots, 'everything-failed.png')).catch(() => {});
    throw err;
  } finally {
    if (b) b.kill();
    if (b) await b.gone;
    await o.finish();
  }
}

// The files in a .zip, checked: { name: bytes }.
function parts(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  expect(end > 0, 'not a whole .zip');
  const out = {};
  for (let i = 0, p = buf.readUInt32LE(end + 16); i < buf.readUInt16LE(end + 10); i++) {
    const [how, crc, size, n, at] = [buf.readUInt16LE(p + 10), buf.readUInt32LE(p + 16), buf.readUInt32LE(p + 20), buf.readUInt16LE(p + 28), buf.readUInt32LE(p + 42)];
    const name = buf.subarray(p + 46, p + 46 + n).toString();
    const from = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
    const raw = buf.subarray(from, from + size);
    out[name] = how === 8 ? require('zlib').inflateRawSync(raw) : raw;
    eq(require('zlib').crc32(out[name]), crc, `${name} in the .zip`);
    p += 46 + n + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return out;
}

// A backup that is read slowly, chosen twice, has no date, or can't be restored (the browser version, whose page reads it).
async function restoreLate({ shots }) {
  const { zipOf } = require('./library-restore.cjs');
  const dir = folder('restorelate');
  const life = demo();
  life.settings = { ...life.settings, tourDone: true, seenVersion: require('../package.json').version };
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify(life));
  const b = await require('./browser.cjs').open({ dataDir: dir, width: 1400, height: 900, env: HOOKS });
  const o = tools(b, shots, 'restorelate');
  const other = { ...life, updatedAt: undefined, libraryId: undefined, events: life.events.slice(0, 3) };
  const choose = (name, text) => b.ev(`(() => { const t = new DataTransfer(); t.items.add(new File([${q(text)}], ${q(name)})); const i = document.querySelector('#importFile'); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
  const n = life.events.length;
  try {
    await o.until('window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded', 'the start', 15000);
    // (A file is read when the check says so.)
    await b.ev(`(() => { const real = File.prototype.text; window.__go = []; window.__slow = true; File.prototype.text = async function () { if (window.__slow) await new Promise((res) => window.__go.push(res)); return real.call(this); }; return 1; })()`);
    const go = () => b.ev(`(window.__go.splice(0).forEach((f) => f()), 1)`);
    // Went on to Settings while it was read: nothing takes its place.
    await choose('mine.json', JSON.stringify(other));
    await b.ev(`(document.querySelector('#menu [data-act="settings"]').click(), 1)`);
    await o.until(`document.querySelector('form.settings')`, 'Settings');
    await o.until('window.__go.length === 1', 'the file isn’t being read');
    await go();
    await o.until(`/wasn’t restored, because you went on with something else/.test(document.querySelector('#toast').textContent)`, 'nothing is said about it');
    expect(await o.is(`document.querySelector('form.settings')`), 'its question took the place of Settings');
    await o.press('#modal form.settings [type="submit"]');
    await o.closed('Settings');
    // Read slowly, with nothing else open: it says so, and a second one waits for its turn.
    await choose('mine.json', JSON.stringify(other));
    await o.asks(/Restoring your backup ?Reading your backup…/, 'a slow file');
    await o.shot('reading');
    await choose('second.json', JSON.stringify({ ...other, events: [] }));
    await o.until(`/another one is still being restored/.test(document.querySelector('#toast').textContent)`, 'a second one at the same time');
    await go();
    // Without a date in it: none is made up.
    await o.asks(/^Replace your timeline with this backup\? ?Your current timeline \(\d+ memories\) will be replaced by the backup’s 3 memories\./, 'the question, without a date');
    eq(await b.ev('window.__go.length'), 0, 'the second one was read all the same');
    await b.key('Escape');
    await o.closed('no');
    await b.ev(`(window.__slow = false, 1)`);
    // While it is being put in place nothing can be opened or changed; and once it was undone, nothing late speaks of it.
    await b.ev(`(() => { const real = window.fetch; window.__hold = []; window.fetch = async (u, o) => { if (window.__stop && window.__stop.test(String(u))) await new Promise((res) => window.__hold.push(res)); return real(u, o); }; window.__stop = /library\\/keep/; return 1; })()`);
    await choose('mine.json', JSON.stringify(other));
    await o.asks(/^Replace your timeline/, 'a third one');
    await o.press('#modal [data-yes]');
    await o.until(`__allmylifeUndo.data().events.length === 3 && window.__hold.length`, 'it isn’t restored, or nothing asks for the photos’ folder', 20000);
    await o.undo();
    await sleep(200);
    await b.ev(`(document.querySelector('#toast').hidden = true, window.__stop = null, window.__hold.splice(0).forEach((f) => f()), 1)`);
    await sleep(700);
    eq([(await o.data()).events.length, /restored/i.test(await o.toast())], [n, false], `after Undo it says “${await o.toast()}”`);
    // Undone and done again while it was still being looked at: the late answer keeps quiet too.
    await b.ev(`(window.__stop = /library\\/keep/, 1)`);
    await choose('mine.json', JSON.stringify(other));
    await o.asks(/^Replace your timeline/, 'a fourth one');
    await o.press('#modal [data-yes]');
    await o.until(`__allmylifeUndo.data().events.length === 3 && window.__hold.length`, 'it isn’t restored', 20000);
    await o.undo();
    await b.ev('Promise.resolve(__allmylifeUndo.redo()).then(() => 1)');
    await sleep(200);
    await b.ev(`(window.__stop = null, window.__hold.splice(0).forEach((f) => f()), 1)`);
    await sleep(700);
    expect(!/^Backup restored/i.test(await o.toast()), `after Undo and Redo it says “${await o.toast()}”`);
    await o.undo();
    // From the answer on nothing here can be opened, also while the server is still asked for its turn.
    await b.ev(`(window.__stop = /library\\/restoring/, 1)`);
    await choose('mine.json', JSON.stringify(other));
    await o.asks(/^Replace your timeline/, 'a fifth one');
    await o.press('#modal [data-yes]');
    await o.until('window.__hold.length', 'nobody asks for the turn');
    expect(await o.is(`!document.querySelector('#modal').hidden && document.querySelector('#modal').dataset.locked === '1'`), 'while the restore begins, the app can still be used');
    await b.ev(`(window.__stop = null, window.__hold.splice(0).forEach((f) => f()), 1)`);
    await o.until(`__allmylifeUndo.data().events.length === 3 && document.querySelector('#modal').hidden`, 'it isn’t restored', 20000);
    await sleep(500);
    await o.undo();
    // Nobody could look whether its photos are all there: said in the question.
    await b.ev(`(() => { const real = window.fetch; window.fetch = async (u, o) => (window.__no && window.__no.test(String(u)) ? new Response('no', { status: 500 }) : real(u, o)); window.__no = /restore-lacks/; return 1; })()`);
    await choose('mine.json', JSON.stringify(other));
    await o.asks(/^Replace your timeline.*couldn’t check whether all of its photos/, 'a backup whose photos couldn’t be looked up');
    await o.shot('unsure');
    await b.ev(`(window.__no = null, 1)`);
    // Another window takes the place of a question: that is a no, and the next restore can begin.
    await b.ev(`(window.__asked = 0, __allmylifeUndo.ask && __allmylifeUndo.ask().then((v) => (window.__asked = v ? 1 : 2)), 1)`);
    await o.until(`/^A question/.test(document.querySelector('#modalCard').textContent)`, 'a question');
    await b.ev(`(document.querySelector('#menu [data-act="settings"]').click(), 1)`);
    await o.until('window.__asked === 2', 'a question that Settings took the place of still waits', 3000);
    await o.press('#modal form.settings [type="submit"]');
    await o.closed('Settings');
    // Its library is damaged: nothing is replaced, and the line about a backup isn't put off for a month.
    const bad = zipOf([['allmylife.json', JSON.stringify({ ...other, libraryId: 'lib_other_one_00001' })], ['library.db', 'not a database, and longer than the header of one: '.repeat(20)]]);
    await b.ev(`(() => { localStorage.removeItem('allmylife.backupLater'); const u = Uint8Array.from(atob(${q(bad.toString('base64'))}), (c) => c.charCodeAt(0)); const t = new DataTransfer(); t.items.add(new File([u], 'AllMyLife backup 2026-12-03.zip', { type: 'application/zip' })); const i = document.querySelector('#importFile'); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await o.asks(/^Replace your timeline/, 'the damaged one');
    await o.press('#modal [data-yes]');
    await o.until(`/couldn’t be restored/.test(document.querySelector('#toast').textContent)`, 'a damaged library', 20000);
    eq([(await o.data()).events.length, await b.ev(`localStorage.getItem('allmylife.backupLater')`)], [n, null], 'the timeline, and the line about a backup, after a restore that failed');
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 400)}`);
  } finally {
    await b.close();
    wipe(dir);
  }
}

// The same button when something else goes wrong or is going on: Stop on the timeline's own line, a folder that refuses the
// file while the photos go on, a restore in the middle of a backup, a move under way, and the line's × for a month.
async function everyFault({ shots } = {}) {
  const K = require('./library-keep.cjs');
  const { desktop } = require('./import-drawer.cjs');
  const { execFileSync } = require('child_process');
  const o = await K.ready('everyfault', { files: 12 });
  const [elsewhere, drive, other] = ['Not here', 'Backup drive', 'Another drive'].map((n) => path.join(o.box, n));
  for (const d of [elsewhere, drive, other]) fs.mkdirSync(d);
  const data = path.join(o.box, 'computer', 'data');
  const swap = path.join(o.box, 'swap.txt');
  const env = { ALLMYLIFE_DATA_DIR: data, ALLMYLIFE_TEST_IMPORT_TO: drive, ALLMYLIFE_TEST_HOOKS: '1', ALLMYLIFE_TEST_FULL: o.full, ALLMYLIFE_TEST_BACKUP_TO: elsewhere, ALLMYLIFE_TEST_SWAP: swap };
  const root = path.join(__dirname, '..');
  const zips = (d = drive) => fs.readdirSync(d).filter((f) => /\.zip$/.test(f)).sort();
  const left = (d = drive) => fs.readdirSync(d).filter((f) => /\.(zip|crdownload|tmp)$/.test(f)).length;
  const user = `${process.env.USERDOMAIN}\\${process.env.USERNAME}`;
  const icacls = (...a) => execFileSync('icacls', [drive, ...a], { stdio: 'ignore', windowsHide: true });
  let b = null;
  try {
    await o.s.stop();
    fs.mkdirSync(path.dirname(data));
    fs.renameSync(o.dir, data);
    const file = path.join(data, 'allmylife.json');
    const seed = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (let i = 0; i < 10; i++) seed.events.push({ id: `rem${i}`, layerId: seed.layers[0].id, title: `Memory ${i}`, start: `20${10 + i}-05-05`, end: null, precision: 'day', tags: [], photos: [], videos: [] });
    seed.settings = { ...seed.settings, seenVersion: require('../package.json').version, tourDone: true };
    fs.writeFileSync(file, JSON.stringify(seed));
    b = await desktop(root, env);
    const t = tools(b, shots, 'everyfault');
    const card = () => t.text('[data-backup-row]');
    const says = (re, what, ms = 40000) => b.waitFor(`${re}.test((document.querySelector('[data-backup-row]') || { textContent: '' }).textContent.replace(/\\s+/g, ' '))`, ms).catch(async () => { throw new Error(`${what}. The card says “${await card()}”, the window “${(await t.modal()).slice(0, 300)}”, the message “${await t.toast()}”`); });
    const said = (re, what, ms = 40000) => b.waitFor(`${re}.test(document.querySelector('#toast:not([hidden])')?.textContent || '')`, ms).catch(async () => { throw new Error(`${what}. The message is “${await t.toast()}”; the card says “${await card()}”`); });
    const hush = () => b.ev(`(document.querySelector('#toast').hidden = true, 1)`);
    const quiet = () => b.waitFor(`document.querySelector('[data-backup]:not(:disabled)')`, 40000);
    const settings = async () => {
      await b.ev(`(document.querySelector('#menu [data-act="settings"]').click(), document.querySelector('[data-set-tab="safe"]').click(), 1)`);
      await quiet();
    };

    // ─── × hides the line for a month, also at the next start, and not for longer ───
    await t.until(`!document.querySelector('#backupRemind').hidden`, 'no line about the backup', 10000);
    await t.press('#backupRemind [data-remind="later"]');
    expect(await t.is(`document.querySelector('#backupRemind').hidden && document.activeElement !== document.querySelector('#backupRemind')`), 'the × doesn’t hide the line');
    const again = async (days, id = '') => {
      await b.ev(`(localStorage.setItem('allmylife.backupLater', (Date.now() - ${days} * 86400000) + ${q(id)}), 1)`);
      await b.cdp('Page.reload');
      await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded && window.LLKeep && LLKeep.known()`, 30000);
      await sleep(1200);
      return t.is(`!document.querySelector('#backupRemind').hidden`);
    };
    const me = await b.ev('__allmylifeUndo.lib.state().id');
    expect(new RegExp(`^\\d+\\|${me}$`).test(await b.ev(`localStorage.getItem('allmylife.backupLater')`)), 'the × isn’t noted for this life');
    eq([await again(29, `|${me}`), await again(1, '|lib_of_another_life'), await again(31, `|${me}`)], [false, true, true], 'the line after 29 days, after a day for another life, and after 31 days');
    await t.press('#backupRemind [data-remind="later"]');
    await b.ev(`(localStorage.setItem('allmylife.backupLater', localStorage.getItem('allmylife.backupLater') + ',' + Date.now() + '|lib_of_another_life'), 1)`);
    await b.cdp('Page.reload');
    await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.lib.state().loaded && window.LLKeep && LLKeep.known()`, 30000);
    await sleep(1200);
    expect(await t.is(`document.querySelector('#backupRemind').hidden`), 'hidden for two lives, it only knows one');

    // ─── the folder takes the photos and refuses the file: each half says how it went ───
    await settings();
    icacls('/deny', `${user}:(WD)`);
    try {
      await t.press('[data-backup]');
      await t.asks(/Back up your Photos and Videos folder here\?/, 'the folder');
      await t.press('#modalCard [data-yes]').catch(() => {});
      await sleep(3000);
    } finally {
      icacls('/remove:d', user);
    }
    // (That folder can't be written at all, so nothing began or all of it failed: never "Everything is backed up".)
    expect(!/Everything is backed up/.test(await t.toast()), `it says “${await t.toast()}” of a folder that refuses files`);
    if (await t.is(`!document.querySelector('form.settings')`)) await t.press('#modalCard [data-close]');
    await quiet();
    if (!(await t.is(`LLKeep.state().st.mirror`))) {
      await t.press('[data-backup]');
      await t.asks(/Back up your Photos and Videos folder here\?/, 'the folder, once it takes files');
      await t.press('#modalCard [data-yes]');
    } else await t.press('[data-backup]');
    await said(/^Everything is backed up in /, 'the first whole backup');
    let n = zips().length;
    const lose = (k) => {
      for (const f of Object.keys(K.bytesOf(drive)).filter((x) => /\.bmp$/.test(x)).slice(0, k)) fs.rmSync(path.join(drive, ...f.split('/')));
    };
    lose(3);
    await quiet();
    await hush();
    icacls('/deny', `${user}:(WD)`);
    try {
      await t.press('[data-backup]');
      await says(/! ?Timeline ?Not backed up ?Today’s backup wasn’t made\. AllMyLife couldn’t save it to .*Last good backup: today at .*Your memories on this computer are safe\..*✓ ?Photos, videos and documents ?today at/, 'a folder that refuses the timeline’s file');
    } finally {
      icacls('/remove:d', user);
    }
    await t.shot('refused');
    expect(!/Everything is backed up/.test(await t.toast()), `it says “${await t.toast()}” though the timeline isn’t`);
    eq([left(), left(elsewhere), await t.text('[data-backup]')], [n, 0, 'Try again'], 'files after a refused one, and the button');
    await hush();
    await quiet();
    await t.press('[data-backup]');
    await said(/^Everything is backed up in /, 'Try again');
    eq(left(), n + 1, 'files after Try again');

    // ─── Stop on the timeline's own line: no half file, the last good one stays, and the photos go on ───
    lose(3);
    await quiet();
    await hush();
    fs.writeFileSync(swap, 'wait-zip-library.db');
    fs.writeFileSync(o.full, 'slow:150');
    const lastAt = await b.ev(`allmylifeDesktop.backup.get().then((s) => s.last.at)`);
    await t.press('[data-backup]');
    await says(/Timeline ?Backing up….*Photos, videos and documents ?Backing up…/, 'both halves under way');
    await b.waitFor(`document.querySelector('[data-backup-stop]')`, 10000);
    await t.shot('stop');
    await t.press('[data-backup-stop]');
    await says(/✓ ?Timeline ?today at/, 'the timeline’s line after Stop');
    fs.rmSync(swap);
    fs.rmSync(o.full);
    await says(/✓ ?Photos, videos and documents ?today at/, 'the photos after the timeline was stopped');
    await quiet();
    await sleep(3500); // (what is asked of the server afterwards)
    expect(!/Everything is backed up/.test(await t.toast()), `it says “${await t.toast()}” though the timeline was stopped`);
    expect(!/Not backed up|wasn’t made/.test(await card()), `Stop is told as a fault: “${await card()}”`);
    eq([left(), await b.ev(`allmylifeDesktop.backup.get().then((s) => s.last.at)`)], [n + 1, lastAt], 'files after Stop, and the last backup');

    // ─── Stop while the server is still getting the file ready: it never begins ───
    const known = () => b.ev(`allmylifeDesktop.backup.get().then((s) => s.last.at)`);
    fs.writeFileSync(swap, 'wait-zip');
    await b.ev(`(document.querySelector('[data-backup-more]').open = true, 1)`);
    // (Pressed twice is once.)
    await b.ev(`(() => { const x = document.querySelector('[data-backup-only]'); x.click(); x.click(); return 1; })()`);
    await b.waitFor(`document.querySelector('[data-backup-stop]')`, 10000);
    await t.press('[data-backup-stop]');
    await says(/✓ ?Timeline ?today at/, 'the timeline’s line after an early Stop');
    fs.rmSync(swap);
    await sleep(2500);
    eq([left(), left(elsewhere), await known()], [n + 1, 0, lastAt], 'files after an early Stop, and the last backup');
    fs.writeFileSync(swap, 'wait-zip');
    await b.ev(`(() => { const x = document.querySelector('[data-backup-only]'); x.click(); x.click(); return 1; })()`);
    await sleep(500);
    fs.rmSync(swap);
    await said(/^Backup saved in /, 'only the timeline');
    await sleep(1500);
    eq(zips(elsewhere).length, 1, 'files made by pressing twice');
    for (const z of zips(elsewhere)) fs.rmSync(path.join(elsewhere, z));

    // ─── the timeline saved somewhere else while the photos still go: each message is about its own file ───
    lose(3);
    await quiet();
    await hush();
    fs.writeFileSync(o.full, 'slow:900');
    await t.press('[data-backup]');
    await says(/✓ ?Timeline ?today at .*Photos, videos and documents ?Backing up…/, 'the timeline before the photos');
    eq(await b.ev(`(() => { const x = document.querySelector('[data-keep="mirror"] [data-k="stop"]'); return x && (x.getAttribute('aria-label') || x.textContent); })()`), 'Stop backing up the photos and videos', 'the name of the photos’ Stop');
    await sleep(1100); // (its file has the minute in its name)
    await t.press('[data-backup-only]');
    await b.waitFor(`allmylifeDesktop.backup.get().then((s) => /Not here/.test(s.last.folder))`, 20000);
    fs.rmSync(o.full);
    await said(/^Everything is backed up in .*Backup drive ?Show$/, 'the message about both, after another file went elsewhere');
    for (const z of zips(elsewhere)) fs.rmSync(path.join(elsewhere, z));

    // ─── the last file is gone: no ✓ for it ───
    await b.ev(`(document.querySelector('#modal form [type="submit"]').click(), 1)`);
    await settings();
    await says(/– ?Timeline ?today at .*Its file isn’t where it was saved any more/, 'a last backup whose file was deleted');
    await t.press('[data-backup]');
    await said(/^Everything is backed up in /, 'after it');

    // ─── its whole folder is gone: no ✓ either, and the line says so ───
    await quiet();
    await t.press('[data-backup-only]');
    await b.waitFor(`allmylifeDesktop.backup.get().then((s) => /Not here/.test(s.last.folder))`, 20000);
    await quiet();
    fs.renameSync(elsewhere, `${elsewhere} any more`);
    await b.ev(`(localStorage.removeItem('allmylife.backupLater'), document.querySelector('#modal form [type="submit"]').click(), 1)`);
    await settings();
    await says(/– ?Timeline ?today at .*Its file isn’t where it was saved any more/, 'a last backup whose folder was deleted');
    await b.ev(`(document.querySelector('#modal form [type="submit"]').click(), 1)`);
    await t.until(`!document.querySelector('#backupRemind').hidden && document.querySelector('#backupRemind span').textContent === 'Your last backup isn’t where it was saved any more.'`, 'no line about a backup that is gone', 10000);
    await t.shot('gone-line');
    fs.renameSync(`${elsewhere} any more`, elsewhere);
    for (const z of zips(elsewhere)) fs.rmSync(path.join(elsewhere, z));
    await settings();
    await quiet();
    await t.press('[data-backup]');
    await said(/^Everything is backed up in /, 'after that');

    // ─── a file goes from the backup while the timeline is still written: not "everything" ───
    await quiet();
    await hush();
    fs.writeFileSync(swap, 'wait-zip');
    const njob = await b.ev(`(LLKeep.state().st.job || { n: 0 }).n`);
    await t.press('[data-backup]');
    await b.waitFor(`!document.querySelector('[data-backup]:not(:disabled)') && LLKeep.state().st.job && LLKeep.state().st.job.n > ${njob} && LLKeep.state().st.job.phase === 'done'`, 40000);
    const lone = Object.keys(K.bytesOf(drive)).filter((x) => /\.bmp$/.test(x))[0];
    fs.rmSync(path.join(drive, ...lone.split('/')));
    fs.rmSync(swap);
    await said(/^(Backed up|Backup saved) in .*1 file/, 'a file that went meanwhile');
    await quiet();
    await hush();
    await t.press('[data-backup]');
    await said(/^Everything is backed up in /, 'and after it');

    // ─── what the last look can find out: each of them, and never "Everything is backed up" ───
    await b.ev(`(() => { const real = window.fetch; window.fetch = async (u, o) => { u = String(u); if (window.__no && window.__no.test(u)) return new Response('no', { status: 500 }); if (window.__stop && window.__stop.test(u)) await new Promise((res) => (window.__hold = res)); return real(u, o); }; return 1; })()`);
    const photosLate = async (meanwhile) => { // the photos' copy goes on when the timeline's file is there already
      await quiet();
      await hush();
      lose(3);
      fs.writeFileSync(o.full, 'slow:700');
      const before = zips();
      await t.press('[data-backup]');
      await b.waitFor(`allmylifeDesktop.backup.get().then((s) => s.last && !${q(before)}.some((z) => s.last.path.endsWith(z)))`, 40000);
      await sleep(300);
      expect(await t.is(`LLKeep.state().st.job.phase !== 'done'`), 'the photos were faster than the timeline');
      await meanwhile(path.join(drive, zips().find((z) => !before.includes(z))));
      fs.rmSync(o.full);
    };
    await photosLate(() => b.ev(`(window.__no = /compare=now/, 1)`));
    await said(/^Backed up in .*couldn’t check that your photos/, 'the last look failed');
    await b.ev(`(window.__no = null, 1)`);
    await photosLate((z) => fs.rmSync(z));
    await said(/^Your [a-z, ]+ are backed up, but the timeline’s file isn’t in .* any more\. Back up again/, 'the timeline’s file went meanwhile');
    await photosLate(() => b.ev(`(__allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'rem1').notes = 'Written meanwhile'; }, 'Meanwhile'), 1)`));
    await said(/^Backed up in .*Changes made since then aren’t in it yet/, 'a memory changed meanwhile');
    await b.ev('__allmylifeUndo.save()');
    await photosLate(() => t.press('[data-keep="mirror"] [data-k="stop"]'));
    await said(/^(Backup|Your timeline).* saved in /, 'the photos stopped, after the timeline’s file was there');
    // Another backup was restored while it looked: nothing is said of the one before.
    await photosLate(() => b.ev(`(window.__stop = /compare=now/, 1)`));
    await b.waitFor('!!window.__hold', 40000);
    await b.ev(`(__allmylifeUndo.lib.newLife(), window.__stop = null, window.__hold(), 1)`);
    await sleep(1500);
    expect(!/backed up/i.test(await t.toast()), `after a restore it says “${await t.toast()}” of the life before`);
    // The timeline alone, and nobody can say what its file holds.
    await quiet();
    await hush();
    await b.ev(`(window.__no = /made=\\d+$/, 1)`);
    await t.press('[data-backup-only]');
    await said(/^Backup saved in .*couldn’t check what is in the file/, 'a file that couldn’t be looked into');
    await b.ev(`(window.__no = /keep\\/mirror\\/run/, 1)`);
    await quiet();
    await t.press('[data-backup]');
    await says(/! ?Photos, videos and documents ?Needs attention/, 'a copy that couldn’t begin');
    expect(await t.is(`!document.querySelector('[data-set-flag="safe"]').hidden`), 'the list in Settings doesn’t say so');
    await b.ev(`(window.__no = null, 1)`);
    await quiet();
    await hush();
    // By keyboard: it stays in the window while its button is off, and is back on it afterwards.
    await b.ev(`(document.querySelector('[data-backup]').focus(), 1)`);
    for (const [type, text] of [['keyDown', '\r'], ['keyUp']]) await b.cdp('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(text ? { text } : {}) });
    await b.waitFor(`!document.querySelector('[data-backup]:not(:disabled)')`, 10000);
    expect(await t.is(`document.querySelector('#modalCard').contains(document.activeElement)`), 'the keyboard fell out of Settings');
    await said(/^Everything is backed up in /, 'after all of that');
    await quiet();
    expect(await t.is(`document.activeElement === document.querySelector('[data-backup]')`), 'the keyboard isn’t back on the button');

    // ─── an original that neither folder has: never "Everything is backed up" ───
    await quiet();
    await hush();
    const one = Object.keys(K.bytesOf(o.pv)).filter((x) => /\.bmp$/.test(x))[0];
    const put = [o.pv, drive].map((d) => path.join(d, ...one.split('/')));
    const pixels = fs.readFileSync(put[0]);
    for (const f of put) fs.rmSync(f);
    await t.press('[data-backup]');
    await says(/✓ ?Timeline ?today at .*! ?Photos, videos and documents.*1 file is missing or damaged, here and in the backup/, 'a photo that is nowhere');
    await quiet();
    await sleep(1500);
    expect(!/Everything is backed up/.test(await t.toast()), `it says “${await t.toast()}” though a photo is nowhere`);
    for (const f of put) fs.writeFileSync(f, pixels);
    n = zips().length - 1;

    // ─── a restore while a backup is going: both end well ───
    const was = (await t.data()).events.length;
    const newest = () => path.join(drive, zips().map((z) => [fs.statSync(path.join(drive, z)).mtimeMs, z]).sort((x, y) => x[0] - y[0]).pop()[1]);
    const from = path.join(o.box, 'to restore.zip');
    fs.copyFileSync(newest(), from);
    await b.quit();
    // (As an earlier version wrote it: whose backup it is isn't in it. It is this folder's, from now on.)
    const notes = path.join(o.box, 'computer', 'userdata', 'backup.json');
    const { dir: whose, ...older } = JSON.parse(fs.readFileSync(notes, 'utf8'));
    fs.writeFileSync(notes, JSON.stringify(older));
    b = await desktop(root, { ...env, ALLMYLIFE_TEST_RESTORE_FROM: from });
    Object.assign(t, tools(b, shots, 'everyfault'));
    await settings();
    eq(JSON.parse(fs.readFileSync(notes, 'utf8')).dir, whose, 'whose backup an earlier version’s was');
    lose(4);
    fs.writeFileSync(swap, 'wait-zip-library.db');
    fs.writeFileSync(o.full, 'slow:300');
    await t.press('[data-backup]');
    await says(/Timeline ?Backing up….*Photos, videos and documents ?Backing up…/, 'both halves under way, before a restore');
    await t.press('[data-restore]');
    await t.asks(/Replace your timeline/, 'the restore');
    await t.press('#modalCard [data-yes]');
    await sleep(800);
    fs.rmSync(swap);
    fs.rmSync(o.full);
    await said(/Backup restored/, 'the restore during a backup');
    eq((await t.data()).events.length, was, 'memories after it');
    await settings();
    await says(/✓ ?Timeline ?today at .*Photos, videos and documents ?(Needs attention ?Last backup: )?today at/, 'the card after a restore during a backup');
    // What that backup wrote can be restored: its timeline and the library in it are of one kind.
    for (const z of zips()) {
      const got = parts(fs.readFileSync(path.join(drive, z)));
      const life = JSON.parse(got['allmylife.json'].toString());
      const lib = path.join(o.box, 'its library.db');
      fs.writeFileSync(lib, got['library.db']);
      const db = new (require('node:sqlite').DatabaseSync)(lib, { readOnly: true });
      const ids = new Set(db.prepare('SELECT id FROM items').all().map((r) => r.id));
      const sound = db.prepare('PRAGMA integrity_check').get().integrity_check;
      db.close();
      eq([life.events.length, sound, life.events.flatMap((e) => e.items || []).filter((x) => !ids.has(x))], [was, 'ok', []], `what ${z} holds`);
    }

    // ─── the first backup of the photos stopped before its end: the line says that they have none yet; and another life has none ───
    await b.quit();
    const beside = path.join(o.box, 'computer', 'other life');
    fs.mkdirSync(beside);
    fs.writeFileSync(path.join(beside, 'allmylife.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), libraryId: undefined, libCommits: undefined, keptPhotos: undefined, events: seed.events.filter((e) => /^rem/.test(e.id)) }));
    b = await desktop(root, { ...env, ALLMYLIFE_DATA_DIR: beside });
    Object.assign(t, tools(b, shots, 'everyfault'));
    await b.ev(`(localStorage.removeItem('allmylife.backupLater'), 1)`);
    await b.cdp('Page.reload');
    await t.until(`!document.querySelector('#backupRemind').hidden && document.querySelector('#backupRemind span')`, 'another life inherits the backup of this one', 15000);
    await sleep(500); // (the page before this one had it too)
    eq(await t.text('#backupRemind span'), 'Your life has no backup yet.', 'the line of another life');
    await b.quit();
    b = await desktop(root, env);
    Object.assign(t, tools(b, shots, 'everyfault'));
    await settings();
    await says(/✓ ?Timeline ?today at/, 'the first life’s own backup');
    await b.ev(`(localStorage.removeItem('allmylife.backupLater'), document.querySelector('[data-backup-more]').open = true, 1)`);
    await t.press('[data-k="mirrorForget"]');
    await b.waitFor(`!LLKeep.state().st.mirror`, 10000);
    fs.writeFileSync(o.full, 'slow:400');
    const third = path.join(o.box, 'Third drive');
    fs.mkdirSync(third);
    await b.ev(`(async () => { const r = await fetch('api/library/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'offer', args: { dir: ${q(third)} } }) }); const { token } = await r.json(); const m = await fetch('api/library/keep/mirror', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ folder: token }) }); if (!m.ok) throw new Error(await m.text()); })()`);
    await says(/Photos, videos and documents ?Backing up…/, 'the first copy on another drive');
    await t.press('[data-keep="mirror"] [data-k="stop"]');
    await says(/Photos, videos and documents ?Not finished yet/, 'the card after a first copy that was stopped');
    fs.rmSync(o.full);
    await b.ev(`(document.querySelector('#modal form [type="submit"]').click(), 1)`);
    await t.until(`!document.querySelector('#backupRemind').hidden && document.querySelector('#backupRemind span').textContent === 'Your photos have no backup yet.'`, 'nothing says that the photos have no backup', 10000);
    await settings();
    await t.press('[data-backup]');
    await said(/^Everything is backed up in .*Third drive/, 'the first copy, finished');

    // ─── a move under way: the timeline is backed up, and it says why the photos wait ───
    await quiet();
    await hush();
    fs.writeFileSync(o.full, 'slow:400');
    const before = zips(third).length + zips(elsewhere).length;
    await b.ev(`(async () => { const r = await fetch('api/library/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'offer', args: { dir: ${q(other)} } }) }); const { token } = await r.json(); const m = await fetch('api/library/keep/move', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ folder: token }) }); if (!m.ok) throw new Error(await m.text()); })()`);
    await says(/You can back them up again once the move is finished/, 'the card during a move');
    await t.shot('moving');
    await quiet();
    await t.press('[data-backup]');
    await said(/^Backup saved in .*Not in it: the .* in your Photos and Videos folder/, 'a backup during a move');
    eq([zips(third).length, zips(elsewhere).length].reduce((x, y) => x + y), before + 1, 'files after a backup during a move');
    fs.rmSync(o.full);
    await b.waitFor(`LLKeep.state().st.job && LLKeep.state().st.job.phase === 'done' || !LLKeep.state().st.job`, 40000);
    await quiet();
    await hush();
    await t.press('[data-backup]');
    await said(/^Everything is backed up in /, 'after the move');
    eq(b.errors, [], 'errors in the window');
    await b.quit();
    b = null;
  } catch (err) {
    if (b && shots) await b.shot(path.join(shots, 'everyfault-failed.png')).catch(() => {});
    throw err;
  } finally {
    if (b) b.kill();
    if (b) await b.gone;
    try { icacls('/remove:d', user); } catch {}
    await o.finish();
  }
}

module.exports = { tools, restoreLate, everyFault, everything, postBack, askFirst, menuFresh, welcomeBack, unopened };
