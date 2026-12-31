/*
 * What can I do? (public/whatcanido.js), on the example life. Run: npm test -- --only whatcan [--shots <folder>]
 * Its place at the end of the first-run tour is in the "tour" check, and the photo import from it in "pvways".
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}
const eq = (a, b, what) => expect(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const IDS = ['memories', 'photos', 'titles', 'map', 'social', 'back'];

async function check({ withDemo, shots } = {}) {
  await withDemo('whatcan', async (b, dir) => {
    const st = () => b.ev('LLWhatCan.state()');
    const at = async () => (await st()).at;
    const go = (act) => b.click(`#whatWin [data-wc-go="${act}"]`);
    const pick = (id) => b.click(`#wcTab${IDS.indexOf(id)}`);
    const until = (js, what, ms = 6000) => b.waitFor(js, ms).catch(() => { throw new Error(`timed out: ${what}`); });
    const back = (id, what) => until(`LLWhatCan.isOpen() && LLWhatCan.state().at === '${id}' && !document.querySelector('#whatWin').hidden`, what);
    const saved = () => fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8');
    // The windows that take the timeline's place: never two at once.
    const windows = () => b.ev(`['whatWin', 'photosWin', 'libPanel'].filter((id) => !document.getElementById(id).hidden)`);
    const file = saved();
    const view = () => b.ev('JSON.stringify(__allmylifeImportScreen.state().view)');
    const open = async () => {
      await b.click('#menuBtn');
      await b.click('#menu [data-act="whatcan"]');
      expect((await st()).open, 'the ⋯ menu didn’t open What can I do?');
    };
    const data = await b.ev('JSON.stringify(__allmylifeUndo.data())');

    // 1. It opens only when asked: from the ⋯ menu itself, not from inside Help.
    expect(!(await st()).open, 'What can I do? opened by itself');
    // Two memories picked beforehand, for Delete below.
    await b.ev(`__allmylifeOnThisDay.multi(__allmylifeUndo.data().events.filter((e) => e.start).slice(0, 2).map((e) => e.id)); 1`);
    await b.click('#menuBtn');
    expect(await b.ev(`document.querySelector('#menu [data-act="whatcan"]').offsetParent !== null && !document.querySelector('#menu [data-act="tour"]')`), 'the ⋯ menu doesn’t hold What can I do? itself, or still has Show me around');
    await b.click('#menu [data-act="whatcan"]');
    eq(await st(), { open: true, at: 'memories', back: '' }, 'opened from the menu');
    expect(await b.ev(`document.querySelector('.wc-lead').hidden && document.querySelector('#menu').hidden`), 'the line about the first memory shows outside the tour, or the menu stayed open');

    // 2. The mouse and the keys choose, and the list says which one is open; nothing moves on by itself.
    await pick('map');
    eq([await at(), await b.ev(`[...document.querySelectorAll('.wc-tab[aria-selected="true"]')].map((t) => t.dataset.wc)`)], ['map', ['3']], 'after a click on the map');
    for (const [k, id] of [['ArrowDown', 'social'], ['ArrowRight', 'back'], ['ArrowDown', 'memories'], ['ArrowUp', 'back'], ['ArrowLeft', 'social'], ['Home', 'memories'], ['End', 'back']]) {
      await b.key(k);
      eq([await at(), await b.ev(`document.activeElement.id`)], [id, `wcTab${IDS.indexOf(id)}`], `the ${k} key`);
    }
    await sleep(1200);
    eq(await at(), 'back', 'a second later');
    // It floats over the timeline, which stays in sight and can't be reached: not by Tab either.
    eq(await b.ev(`(() => { const r = document.querySelector('.wc-box').getBoundingClientRect(); return [r.width < innerWidth * 0.8, r.height < innerHeight * 0.8, Math.abs(r.left + r.right - innerWidth) < 2, document.querySelector('#timeline').offsetParent !== null, document.querySelector('.topbar').inert, document.querySelector('.layout').inert]; })()`), [true, true, true, true, true, true], 'its size (narrower, lower, in the middle), the timeline in sight, and what is behind it out of reach');
    for (let i = 0; i < 9; i++) {
      await b.key('Tab');
      expect(await b.ev(`document.activeElement === document.body || document.querySelector('#whatWin').contains(document.activeElement)`), 'Tab left the window for what is behind it');
    }
    // The sentence comes first, over the picture, and is the largest text of the feature.
    eq(await b.ev(`(() => { const y = (s) => document.querySelector(s).getBoundingClientRect(); const px = (s) => parseFloat(getComputedStyle(document.querySelector(s)).fontSize); return [y('.wc-text').bottom <= y('.wc-stage').top + 1, y('.wc-stage').bottom <= y('.wc-acts').top + 1, px('.wc-text') > Math.max(px('.wc-tab'), px('#wcTitle'))]; })()`), [true, true, true], 'the sentence over the picture, the buttons under it, the sentence larger than every title');
    // The timeline's own keys and Delete do nothing under it.
    const before = await view();
    for (const k of ['f', '+', 'Delete', 'Backspace']) await b.key(k);
    await sleep(600);
    expect(JSON.parse(before).end > JSON.parse(before).start, 'the check can’t read the timeline’s view');
    eq([(await st()).open, await view(), await b.ev('JSON.stringify(__allmylifeUndo.data())') === data], [true, before, true], 'the timeline’s keys under the window (open, the view, the data unchanged)');

    await b.ev(`__allmylifeOnThisDay.multi([]); 1`);
    // 3. Every picture is there, whole, and inside its frame.
    for (const id of IDS) {
      await pick(id);
      if (id === 'map') await until(`document.querySelectorAll('.wc-map .m-land path').length > 100`, 'the countries on the map');
      await until(`[...document.querySelectorAll('.wc-art img')].every((i) => i.complete && i.naturalWidth > 0)`, `the pictures of “${id}”`);
      const r = await b.ev(`(() => { const s = document.querySelector('.wc-stage').getBoundingClientRect(); const a = document.querySelector('.wc-art').getBoundingClientRect(); return [a.width - s.width, a.height - s.height].map(Math.round); })()`);
      eq(r, [0, 0], `the picture of “${id}” against its frame`);
      if (shots) { await sleep(300); await b.shot(path.join(shots, `whatcan-${id}.png`)); }
    }

    // 4. The countries may arrive after another feature was chosen: they must not land in its picture.
    await pick('memories');
    await b.ev(`(() => { document.querySelector('#wcTab3').click(); document.querySelector('#wcTab4').click(); })(), 1`);
    await sleep(400);
    eq([await at(), await b.ev(`document.querySelectorAll('#whatWin .m-land').length`)], ['social', 0], 'the map’s late answer');

    // 5. Every button opens its feature, and closing that leads back here.
    const modalUp = `!document.querySelector('#modal').hidden`;
    const escBack = async (id, opened, what) => {
      await until(opened, `${what} did not open`);
      expect((await windows()).length <= 1, `two windows open together: ${await windows()}`);
      await b.key('Escape');
      await until(`!(${opened})`, `${what} did not close`);
      await back(id, `What can I do? after ${what} was closed`);
    };
    await pick('titles');
    await go('titles');
    expect(!(await st()).open, 'What can I do? stayed open under the Entertainment Library');
    await escBack('titles', `!document.querySelector('#libPanel').hidden`, 'the Entertainment Library');
    await pick('map');
    await go('map');
    await escBack('map', `!document.querySelector('#mapWin').hidden`, 'the map');
    await pick('social');
    await go('social');
    await until(`!document.querySelector('#fbDrawer').hidden`, 'the social media import');
    eq(await b.ev(`getComputedStyle(document.querySelector('.wc-box')).visibility`), 'hidden', 'the window under the import');
    await escBack('social', `!document.querySelector('#fbDrawer').hidden`, 'the social media import');
    await pick('back');
    await go('play');
    await until(`document.body.classList.contains('playing')`, 'Play');
    // The keyboard stays in Play: nothing behind it can be reached.
    const inPlay = [];
    for (let i = 0; i < 12; i++) {
      await b.key('Tab');
      inPlay.push(await b.ev(`document.activeElement === document.body || document.querySelector('#player').contains(document.activeElement)`));
    }
    expect(inPlay.every(Boolean), `Tab left Play for what is behind it: ${inPlay}`);
    await b.key('Escape');
    await until(`!document.body.classList.contains('playing')`, 'Play did not close');
    await back('back', 'What can I do? after Play');
    eq(await b.ev(`document.activeElement.dataset.wcGo`), 'play', 'the keyboard after Play');
    await go('otd');
    await escBack('back', `!document.querySelector('#otdPanel').hidden`, 'On this day');
    await go('stats');
    await escBack('back', modalUp, 'Your life in numbers');
    await go('tips');
    await escBack('back', modalUp, 'Tips & shortcuts');
    // Home and End are the list's; from a button at the bottom they do nothing, and the arrows still choose.
    await b.ev(`document.querySelector('[data-wc-go="tips"]').focus(), 1`);
    await b.key('Home');
    eq([await at(), await b.ev(`document.activeElement.dataset.wcGo`)], ['back', 'tips'], 'Home on a button outside the list');
    // The link in Tips & shortcuts, from the timeline.
    await b.key('Escape');
    expect(!(await st()).open && (await b.ev('document.activeElement.id')) === 'menuBtn', `the keyboard after Esc: ${await b.ev('document.activeElement.id')}`);
    await b.key('?');
    await until(modalUp, 'Tips & shortcuts');
    await b.click('[data-help-what]');
    await until(`!(${modalUp})`, 'Tips & shortcuts did not close for What can I do?');
    await back('memories', 'What can I do? from Tips & shortcuts');
    // Here (the browser version) photos are chosen one by one: the button opens the file box, never the folder import.
    await pick('photos');
    // (Nothing in the library yet, so no Find duplicates: with photos, tests/duplicates.cjs.)
    eq(await b.ev(`[...document.querySelectorAll('#whatWin .wc-acts [data-wc-go]')].map((x) => x.textContent)`), ['Add photos'], 'the photo buttons in the browser version, with no photos yet');
    await b.ev(`(() => { const i = document.querySelector('#photoImportFile'); window.__picked = 0; i.addEventListener('click', (e) => { window.__picked++; e.preventDefault(); }, { once: true }); })(), 1`);
    await go('photos');
    eq(await b.ev('window.__picked'), 1, 'Add photos opening the file box');

    // 6. A window opened from elsewhere takes its place, and doesn't lead back to it.
    await b.ev(`document.querySelector('#photosBtn').click(), 1`);
    await until(`!document.querySelector('#photosWin').hidden`, 'the Personal Media Library from the ⋯ menu');
    eq(await windows(), ['photosWin'], 'the Personal Media Library over What can I do?');
    await b.key('Escape');
    await sleep(300);
    eq(await windows(), [], 'after the Personal Media Library was closed');
    // Left for the timeline through On this day (a memory), it doesn't come back later on its own.
    await open();
    await pick('titles');
    await go('titles');
    await until(`!document.querySelector('#libPanel').hidden`, 'the Entertainment Library');
    await b.key('t'); // On this day takes the library's place
    await until(`!document.querySelector('#otdPanel').hidden && document.querySelector('#libPanel').hidden`, 'On this day over the Entertainment Library');
    await b.key('Escape');
    await sleep(300);
    eq(await windows(), [], 'after On this day, opened from the library, was closed');
    await b.click('#libraryBtn');
    await b.key('Escape');
    await sleep(200);
    eq(await windows(), [], 'the Entertainment Library opened from the bar later, then closed');

    // 7. Undo shows what it changes: it closes the window first.
    await open();
    await b.key('z', { ctrl: true });
    expect(!(await st()).open, 'Ctrl+Z changed the timeline unseen, under What can I do?');
    await b.key('y', { ctrl: true });
    // N, as Add a memory: the form needs the timeline.
    await open();
    await b.key('n');
    await until(`!!document.querySelector('form.ev-form') && !LLWhatCan.isOpen()`, 'the memory form from N');
    await b.key('Escape');
    await until(`!document.querySelector('form.ev-form')`, 'the memory form did not close');
    // Add a memory closes it and opens the form; Esc and Go to my timeline close it.
    await b.click('#menuBtn');
    await b.click('#menu [data-act="whatcan"]');
    await pick('memories');
    await go('memory');
    await until(`!!document.querySelector('form.ev-form') && !LLWhatCan.isOpen()`, 'the memory form from Add a memory');
    await b.key('Escape');
    await until(`!document.querySelector('form.ev-form')`, 'the memory form did not close');
    await b.click('#menuBtn');
    await b.click('#menu [data-act="whatcan"]');
    await b.key('Escape');
    expect(!(await st()).open && (await b.ev(`document.querySelector('#whatWin').hidden && document.querySelector('#whatWin').innerHTML === '' && !document.body.classList.contains('win-open')`)), 'Esc did not close it completely');
    await b.click('#menuBtn');
    await b.click('#menu [data-act="whatcan"]');
    await b.click('[data-wc-close]');
    expect(!(await st()).open, 'Go to my timeline did not close it');
    // A click beside it closes it, and does nothing else; everything behind it can be used again.
    await open();
    await b.ev(`(() => { const el = document.elementFromPoint(12, innerHeight / 2); window.__beside = el.id; el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 12, clientY: innerHeight / 2 })); })(), 1`);
    eq([await b.ev('window.__beside'), (await st()).open, await b.ev(`document.querySelector('.topbar').inert || document.querySelector('.layout').inert`)], ['whatWin', false, false], 'a click beside it');

    // 8. The smallest window the app allows, then a wide one: everything can be reached and nothing is cut off.
    for (const [w, h] of [[640, 480], [1024, 700], [1900, 1000]]) {
      await b.setSize(w, h);
      await b.ev(`document.querySelector('#menu [data-act="whatcan"]').click(), 1`);
      for (const id of IDS) {
        await b.ev(`document.querySelector('#wcTab${IDS.indexOf(id)}').click(), 1`);
        await sleep(60);
        const bad = await b.ev(`(() => {
          const out = [];
          const main = document.querySelector('.wc-main').getBoundingClientRect();
          for (const x of document.querySelectorAll('.wc-close, .wc-tab[aria-selected="true"], .wc-stage, .wc-text, .wc-acts .btn, .wc-note, .wc-links > *')) {
            const r = x.getBoundingClientRect();
            const box = x.closest('.wc-main') ? main : { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
            if (r.width < 1 || r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1) out.push((x.className || x.textContent) + ' ' + [r.left, r.top, r.right, r.bottom].map(Math.round));
          }
          if (document.querySelector('.wc-stage').clientHeight < 130) out.push('the picture is only ' + document.querySelector('.wc-stage').clientHeight + ' px high');
          for (const t of document.querySelectorAll('.wc-tab')) if (t.scrollWidth > t.clientWidth + 1) out.push('a title is cut: ' + t.textContent);
          return out;
        })()`);
        eq(bad, [], `“${id}” at ${w} × ${h}`);
        if (shots && id === 'photos') await b.shot(path.join(shots, `whatcan-photos-${w}.png`)); // (the fullest one)
      }
      if (shots) await b.shot(path.join(shots, `whatcan-${w}.png`));
      await b.key('Escape');
    }
    expect((await b.ev('JSON.stringify(__allmylifeUndo.data())')) === data && saved() === file, 'looking around changed the timeline or its file');
  });
}

// In the desktop app, on a new data folder, as a new user meets it.
async function app({ appPath, shots } = {}) {
  const { desktop, hands } = require('./import-drawer.cjs');
  // The app keeps its own files next to the data folder: one level down, so two runs at once never share them.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-whatcanapp-'));
  const data = path.join(dir, 'data');
  fs.mkdirSync(data);
  let b = null;
  try {
    const env = { ALLMYLIFE_DATA_DIR: data };
    b = await desktop(appPath, env);
    let h = hands(b);
    const step = (n) => h.until(`!document.querySelector('#tour').hidden && document.querySelector('#tour').dataset.step === '${n}'`, `the tour’s step “${n}”`);
    const type = async (sel, text) => {
      await b.ev(`document.querySelector(${JSON.stringify(sel)}).focus(), 1`);
      await b.cdp('Input.insertText', { text });
    };
    const shot = async (name) => { if (shots) { await sleep(400); await b.shot(path.join(shots, `app-${name}.png`)); } };
    await h.press('#modalCard [data-skip]', 'Skip for now in Welcome');
    await step('add');
    await h.press('#addBtn');
    await step('title');
    await type('.ev-form [name="title"]', 'Sunday lunch with Mum');
    await h.press('[data-tour="next"]');
    await step('year');
    await type('.ev-form .yr', '2004');
    await h.press('[data-tour="next"]');
    await step('done');
    await h.press('.ev-form button[type="submit"]');
    await step('memory');
    await shot('tour-end');
    await h.press('[data-tour="next"]');
    await h.until(`LLWhatCan.isOpen() && document.querySelector('#tour').hidden`, 'What can I do? after the tour');
    eq(await b.ev(`[LLWhatCan.state().at, document.querySelector('.wc-lead').textContent, document.querySelector('.wc-acts').textContent]`), ['photos', 'Your first memory is on your timeline. Here is what else you can do.', 'Add photos, videos and documents'], 'after the tour in the desktop app');
    await shot('whatcan');
    // The pictures come from the app's own files.
    for (let i = 0; i < IDS.length; i++) {
      await h.press(`#wcTab${i}`);
      if (IDS[i] === 'map') await h.until(`document.querySelectorAll('.wc-map .m-land path').length > 100`, 'the countries on the map');
      await h.until(`[...document.querySelectorAll('.wc-art img')].every((x) => x.complete && x.naturalWidth > 0)`, `the pictures of “${IDS[i]}”`);
    }
    await h.press('#wcTab1');
    await h.press('[data-wc-go="import"]');
    await h.step('start');
    await shot('import');
    await b.ev('LLImportDrawer.escape(), 1');
    await h.until(`!LLImportDrawer.state().open && LLWhatCan.isOpen()`, 'What can I do? after the import was closed');
    // The app's answer comes after the user has left: no import opens over the timeline.
    await b.ev(`(() => { const real = LLLibImport.status; LLLibImport.status = async () => { await new Promise((r) => setTimeout(r, 500)); LLLibImport.status = real; window.__late = true; return real(); }; })(), 1`);
    await h.press('[data-wc-go="import"]');
    await h.press('[data-wc-close]');
    await h.until('window.__late', 'the late answer');
    await sleep(400);
    eq(await b.ev('[LLImportDrawer.state().open, LLWhatCan.isOpen()]'), [false, false], 'the import after a late answer (open), and What can I do?');
    // The next start goes to the timeline.
    await b.quit();
    b = await desktop(appPath, env);
    h = hands(b);
    await sleep(1500);
    eq(await b.ev(`[LLWhatCan.isOpen(), document.querySelector('#tour').hidden, __allmylifeUndo.data().events.map((e) => e.title)]`), [false, true, ['Sunday lunch with Mum']], 'the next start');
    expect(!b.errors.length, `the page reported errors: ${b.errors.join(' | ').slice(0, 400)}`);
    await b.quit();
    b = null;
  } finally {
    if (b) b.kill();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
}

module.exports = { check, app };
