/*
 * Upload or choose from the Personal Media Library, wherever a photo can be added (askPhotoSource in
 * public/app.js, choose() in public/photos.js): a memory's form, a movie's card, a memory card's photo, a
 * person's picture, and "Make memories from a few photos".
 *   npm test -- --only photosource [--shots <dir>]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const D = require('./library-db.cjs');
const I = require('./library-import.cjs');
const { hands, jpgWithTime, seed, writePictures } = require('./photos.cjs');
const { expect, tmpDir, rm } = D;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HOOKS = { ALLMYLIFE_TEST_HOOKS: '1' };

// Pictures that can be told apart: a sky, a sun and hills, drawn by the page.
const PAINT = (n) => `(async () => {
  const out = [];
  for (let i = 0; i < ${n}; i++) {
    const c = document.createElement('canvas');
    [c.width, c.height] = i % 3 ? [640, 480] : [480, 640];
    const x = c.getContext('2d');
    const [w, h, hue] = [c.width, c.height, (i * 47) % 360];
    const g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'hsl(' + hue + ' 55% 45%)'); g.addColorStop(1, 'hsl(' + (hue + 40) + ' 70% 82%)');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = 'rgba(255,248,225,0.95)'; x.beginPath(); x.arc(w * (0.2 + (i % 5) * 0.15), h * 0.32, 34, 0, 7); x.fill();
    for (let k = 0; k < 3; k++) {
      x.fillStyle = 'hsl(' + (hue + 150) + ' 30% ' + (42 - k * 12) + '%)';
      x.beginPath(); x.moveTo(0, h);
      for (let a = 0; a <= w; a += 8) x.lineTo(a, h * (0.6 + k * 0.12) + Math.sin(a / (60 + i * 5) + i + k * 2) * 28);
      x.lineTo(w, h); x.fill();
    }
    out.push(c.toDataURL('image/jpeg', 0.85).split(',')[1]);
  }
  return out;
})()`;

const LONG = 'The very long weekend by the lake with everyone from the old office, and their children';
function tweak(d) {
  seed(d);
  const layer = d.layers.find((l) => l.id === 'l_hobby').id;
  d.titles = [{ id: 'far', kind: 'movie', title: 'Far Shore', year: '2010', ids: {}, byHand: true }];
  d.events.push({ id: 's_far', title: 'Far Shore', start: '2021-02-02', layerId: layer, solo: true, titles: ['far'] });
  d.events.push({ id: 'plain', title: LONG, start: '2020-05-05', layerId: layer });
  d.events.push({ id: 'harbour', title: 'Harbour concert', start: '2022-07-09', layerId: layer });
  d.people.push({ id: 'p_nora', name: 'Nora Vale' });
  // An imported day with a post that has no picture yet.
  d.layers.push({ id: 'l_fb', name: 'Facebook posts', kind: 'moment', color: '#4a6fa5', from: 'facebook:posts' });
  d.events.push({ id: 'fbday', layerId: 'l_fb', title: '', start: '2014-12-02', source: { kind: 'facebook', part: 'posts', day: '2014-12-02' }, posts: [
    { id: 'p1', key: '', time: '2014-12-02T09:00:00', cat: 'status', title: '', text: 'Snow on the pier' },
    { id: 'p2', key: '', time: '2014-12-02T19:20:00', cat: 'status', title: '', text: 'Soup for supper' }] });
}

// The file box can't open here: a click on a file input is counted instead.
const COUNT_FILES = `(() => { window.__files = 0; const was = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { if (this.type === 'file') window.__files++; else was.call(this); }; return 1; })()`;

async function check({ withDemo, shots }) {
  // Nothing in the library: straight to the files, and no button for it.
  await withDemo('photosource-none', async (b) => {
    await hands(b).ready();
    await b.ev(COUNT_FILES);
    await b.ev(`(__allmylifeUndo.edit('e43'), 1)`);
    await b.waitFor(`document.querySelector('#popover [data-extra="photos"]:not([hidden]) [data-add], #popover [data-reveal="photos"]')`, 4000);
    await b.click('#popover [data-extra="photos"]:not([hidden]) [data-add], #popover [data-reveal="photos"]');
    expect((await b.ev('window.__files')) === 1 && (await b.ev(`document.querySelector('#ctxMenu').hidden`)), 'with an empty library, + did not go straight to the files');
  });
  const box = tmpDir('photosource-files');
  try {
    await withDemo('photosource', async (b, dir) => {
      const h = hands(b);
      const shot = (n) => (shots ? b.shot(path.join(shots, `source-${n}.png`)) : null);
      const press = (sel) => b.ev(`(document.querySelector(${JSON.stringify(sel)}).click(), 1)`);
      const is = (js) => b.ev(`!!(${js})`);
      const until = (js, what, ms = 6000) => b.waitFor(js, ms).catch(async () => { throw new Error(`${what} (the dialog: “${(await h.text('#modalCard')).trim().slice(0, 160)}”, the message: “${await h.toast()}”)`); });
      const evOf = async (id) => (await h.data()).events.find((e) => e.id === id);
      const nPics = async (id) => { const e = await evOf(id); return [(e.photos || []).length, (e.videos || []).length].join(); };
      const same = (a, z, what) => expect(JSON.stringify(a) === JSON.stringify(z), `${what}: ${JSON.stringify(a)} instead of ${JSON.stringify(z)}`);
      const chooser = () => until(`!document.querySelector('#modal').hidden && document.querySelector('#modalCard [data-pl-grid]')`, 'the library to choose from did not open');
      const tiles = () => b.ev(`[...document.querySelectorAll('[data-pl]')].map((x) => ({ id: x.dataset.pl, name: x.getAttribute('aria-label'), there: x.hasAttribute('aria-disabled'), on: x.getAttribute('aria-selected') === 'true' }))`);
      const tileOf = (id) => `#modalCard [data-pl="${id}"]`;
      const clickTile = async (x) => {
        await b.ev(`(document.querySelector(${JSON.stringify(tileOf(x))}).scrollIntoView({ block: 'center' }), 1)`);
        await b.click(tileOf(x));
      };
      const menu = () => b.ev(`document.querySelector('#ctxMenu').hidden ? [] : [...document.querySelectorAll('#ctxMenu button')].map((x) => x.textContent.trim())`);
      const inMenu = (re) => b.ev(`([...document.querySelectorAll('#ctxMenu button')].find((x) => ${re}.test(x.textContent)).click(), 1)`);
      const files = () => b.ev('window.__files');
      // The next upload waits for __hold(); a small made-up picture given to a file box.
      const holdUpload = () => b.ev(`(() => { const f = window.fetch; window.__was = f; window.__hold = null; window.fetch = (u, o) => (o && o.method === 'PUT' && /photos|library.add/.test(String(u)) ? new Promise((r) => (window.__hold = r)).then(() => { window.fetch = f; return f(u, o); }) : f(u, o)); return 1; })()`);
      const give = (sel, ...ws) => b.ev(`(async () => { const dt = new DataTransfer(); for (const w of ${JSON.stringify(ws)}) { const c = document.createElement('canvas'); c.width = 60; c.height = 40; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 60, 40); x.fillStyle = '#246'; x.fillRect(0, 0, w, 40); const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg')); dt.items.add(new File([blob], 'late' + w + '.jpg', { type: 'image/jpeg' })); } const i = document.querySelector(${JSON.stringify(sel)}); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
      const search = async (q, id) => {
        await b.ev(`(() => { const s = document.querySelector('#search'); s.focus(); s.select(); return 1; })()`);
        await b.type(q);
        await until(`document.querySelector('#searchResults [data-id="${id}"]')`, `the search did not find ${q}`);
        await b.ev(`(document.querySelector('#searchResults [data-id="${id}"]').click(), 1)`);
        await until(`!document.querySelector('#popover').hidden`, `the card of ${q} did not open`);
        await sleep(300);
      };
      const restart = async () => {
        for (let i = 0; i < 3; i++) { // (what is still being saved would make the page ask before leaving)
          await b.ev('__allmylifeUndo.save()');
          await sleep(300);
        }
        await b.reload();
        await until('window.__allmylifeUndo', 'the timeline did not come back');
        await h.ready();
      };
      const countFiles = () => b.ev(COUNT_FILES);
      writePictures(dir);
      await h.ready();

      // Photos and a video come in, kept in the Photos and Videos folder.
      const src = path.join(box, 'Phone');
      fs.mkdirSync(src, { recursive: true });
      const painted = await b.ev(PAINT(9));
      const stamps = ['2025:06:10 09:12:00', '2025:06:10 09:40:00', '2025:06:10 17:05:00', '2022:11:02 12:00:00', '2022:03:20 08:00:00', '2021:08:14 16:00:00', '2021:01:09 11:00:00', '2019:12:24 20:00:00', '2019:05:01 10:00:00'];
      painted.forEach((x, i) => fs.writeFileSync(path.join(src, `IMG_${i + 1}.jpg`), jpgWithTime(stamps[i], Buffer.from(x, 'base64'))));
      fs.copyFileSync(path.join(__dirname, 'fixtures', 'plays.mp4'), path.join(src, 'clip.mp4'));
      const c = I.client(b.port);
      await c.folder(path.join(box, 'Pictures', 'AllMyLife'));
      await c.plan(src);
      await c.run({});
      await b.reload();
      await until('window.__allmylifeUndo', 'the timeline did not come back');
      await h.ready();
      await countFiles();
      const lib = D.readDb(dir).items;
      const byName = (n) => Object.values(lib).find((x) => (x.file || '').startsWith('pv/') && x.file.includes(n)).id;
      const id = (i) => byName(`IMG_${i}.`);
      const clip = Object.values(lib).find((x) => x.kind === 'video').id;
      const disk = () => fs.readdirSync(path.join(dir, 'photos')).length;
      const diskWas = disk();

      // 2. A memory's form: a menu over the form, which stays open.
      await b.ev(`(__allmylifeUndo.edit('plain'), 1)`);
      await b.ev(`(() => { const t = document.querySelector('#popover [name="notes"], #popover textarea'); t.value = 'Not saved yet'; t.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
      const notes = () => is(`[...document.querySelectorAll('#popover textarea')].some((t) => t.value === 'Not saved yet')`);
      await b.click('#popover [data-extra="photos"]:not([hidden]) [data-add], #popover [data-reveal="photos"]');
      same(await menu(), ['Upload from this computer…', 'Choose from Personal Media Library…'], 'the menu of the +');
      await shot('menu');
      await inMenu('/Upload/');
      expect((await files()) === 1 && (await notes()), 'Upload did not open the files, or lost the form');
      await b.click('#popover [data-extra="photos"]:not([hidden]) [data-add], #popover [data-reveal="photos"]');
      await b.key('Escape');
      expect(!(await menu()).length && (await notes()), 'Esc on the menu closed the form too');
      await b.click('#popover [data-extra="photos"]:not([hidden]) [data-add], #popover [data-reveal="photos"]');
      const row = await b.ev(`(() => { const r = [...document.querySelectorAll('#ctxMenu button')][1].getBoundingClientRect(); return { x: r.x + 40, y: r.y + r.height / 2 }; })()`);
      await b.click(row); // a real click, through the outside-click rule of the form
      await chooser();
      let T = await tiles();
      same(T.filter((x) => x.id !== clip).slice(0, 3).map((x) => x.id), [id(3), id(2), id(1)], 'the newest photos first');
      expect(T.some((x) => x.id === clip) && (await is(`document.querySelector('[data-pl-go]').disabled`)), 'the video is not offered, or Add works with nothing chosen');
      await sleep(400);
      const over = await b.ev(`(() => { const r = [...document.querySelectorAll('[data-pl]')].map((x) => x.getBoundingClientRect()); return r.some((a) => Math.abs(a.width - a.height) > 1) || r.some((a, i) => r.some((z, k) => k > i && a.left < z.right - 1 && z.left < a.right - 1 && a.top < z.bottom - 1 && z.top < a.bottom - 1)); })()`);
      expect(!over, 'photos lie over each other, or aren’t square');
      await shot('choose');
      // Cancel leaves everything as it was; the keyboard goes back to the +.
      await clickTile(id(1));
      await b.click('#modalCard .modal-actions [data-close]');
      expect((await notes()) && (await nPics('plain')) === '0,0' && (await is(`document.activeElement.matches('[data-add], [data-reveal="photos"]')`)), 'Cancel changed something, or lost the keyboard’s place');
      // Shift + click takes the ones between; a click again leaves one out; the video too.
      await b.click('#popover [data-extra="photos"]:not([hidden]) [data-add], #popover [data-reveal="photos"]');
      await inMenu('/Choose/');
      await chooser();
      await clickTile(id(3));
      await b.ev(`(document.querySelector(${JSON.stringify(tileOf(id(1)))}).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })), 1)`);
      await clickTile(id(2));
      await press(tileOf(clip));
      expect(/^Add 2 photos and 1 video$|^Add 3 photos and videos$/.test(await h.text('[data-pl-go]')) && /3 selected/.test(await h.text('[data-pl-n]')), `the button says “${await h.text('[data-pl-go]')}”, the count “${await h.text('[data-pl-n]')}”`);
      await b.ev(`(document.querySelector('[data-pl-grid]').scrollTop = 0, 1)`);
      await shot('chosen');
      // What is chosen stays chosen while finding more; the find box reads names of places, dates.
      await b.ev(`document.querySelector('[data-pl-q]').focus()`);
      await b.type('november 2022');
      await until(`document.querySelectorAll('[data-pl]').length === 1`, 'finding “november 2022” did not leave one photo');
      expect((await tiles())[0].id === id(4) && /3 selected/.test(await h.text('[data-pl-n]')), 'finding lost what was chosen, or found another photo');
      await b.type(' zzz');
      await until(`/matches/.test(document.querySelector('[data-pl-grid]').textContent)`, 'nothing says that nothing matches');
      await shot('nothing-found');
      const steps = await h.steps();
      await b.click('[data-pl-go]');
      await until(`document.querySelector('#modal').hidden`, 'Add did not close the library');
      expect(await notes(), 'the form lost its words');
      await b.waitFor(`document.querySelectorAll('#popover .photo-grid img').length >= 2`, 4000).catch(() => { throw new Error('the form does not show the photos chosen'); });
      await sleep(300);
      await shot('form');
      const save = await b.ev(`(() => { const x = [...document.querySelectorAll('#popover button')].find((y) => /^(Save|Done)/.test(y.textContent.trim())); if (x) x.click(); return !!x; })()`);
      expect(save, 'the form has no Save');
      await until(`__allmylifeUndo.pics.state().staging === 0`, 'the pictures did not settle');
      same(await nPics('plain'), '2,1', 'the pictures of the memory');
      const live = await b.ev(`__allmylifeUndo.live().events.find((e) => e.id === 'plain').items`);
      same([...live].map((x) => (typeof x === 'string' ? x : x.id)).sort(), [id(1), id(3), clip].sort(), 'the memory points at the library’s own pictures');
      expect((await h.steps()) - steps <= 2, `choosing made ${(await h.steps()) - steps} Undo steps`);
      expect(disk() === diskWas, 'choosing copied files');

      // 3. What is there already can't be chosen twice.
      await b.ev(`(__allmylifeUndo.edit('plain'), 1)`);
      await until(`document.querySelector('#popover [data-extra="photos"]:not([hidden]) [data-add], #popover [data-reveal="photos"]')`, 'the form has no +');
      await b.click('#popover [data-extra="photos"]:not([hidden]) [data-add], #popover [data-reveal="photos"]');
      await inMenu('/Choose/');
      await chooser();
      same((await tiles()).filter((x) => x.there).map((x) => x.id).sort(), [id(1), id(3), clip].sort(), 'the ones marked as already there');
      await clickTile(id(3));
      expect(await is(`document.querySelector('[data-pl-go]').disabled`), 'a photo the memory has can be chosen again');
      await shot('already');
      // Down right after typing: the first of what was typed, not of the list before it.
      await b.ev(`(() => { const q = document.querySelector('[data-pl-q]'); q.focus(); q.value = 'november 2022'; q.dispatchEvent(new Event('input', { bubbles: true })); q.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })); return 1; })()`);
      expect(await is(`document.activeElement.dataset.pl === ${JSON.stringify(id(4))}`), 'Down right after typing went to a photo of the old list');
      await sleep(250);
      expect(await is(`document.activeElement.dataset.pl === ${JSON.stringify(id(4))}`), 'the list was drawn again under the keyboard');
      await b.ev(`(() => { const q = document.querySelector('[data-pl-q]'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
      await sleep(250);
      // The arrows go from photo to photo, Enter chooses.
      await b.ev(`document.querySelector('[data-pl-q]').focus()`);
      await b.key('ArrowDown');
      await b.key('ArrowRight');
      expect(await is(`document.activeElement.dataset.pl === ${JSON.stringify(id(2))}`), 'the arrows don’t go from photo to photo');
      await b.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' });
      await b.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
      expect(/1 selected/.test(await h.text('[data-pl-n]')), 'Space does not choose a photo');
      await b.key('Escape');
      expect((await is(`document.querySelector('#modal').hidden && !document.querySelector('#popover').hidden`)), 'Esc in the library closed the form too');
      await h.shut();

      // 4. A movie's card.
      await search('Far Shore', 's_far');
      await b.click('#popover [data-pics-add]');
      await inMenu('/Choose/');
      await chooser();
      await clickTile(id(5));
      const s4 = await h.steps();
      await b.click('[data-pl-go]');
      await until(`document.querySelector('#popover .item-pics img')`, 'the movie’s card does not show the photo chosen');
      same([await nPics('s_far'), (await h.steps()) - s4], ['1,0', 1], 'a photo chosen on a movie’s card, and its Undo steps');
      await shot('movie');
      await b.ev('__allmylifeUndo.undo()');
      same(await nPics('s_far'), '0,0', 'Undo after choosing on a movie’s card');
      await h.shut();

      // 5. A memory's card: its photo.
      await search('Harbour concert', 'harbour');
      await b.click('#popover [data-cover-pick]');
      await sleep(200);
      expect(/Upload a photo….*Choose from library…/s.test(await h.text('#popover [data-cover-panel]')), `the card’s photo offers “${await h.text('#popover [data-cover-panel]')}”`);
      await shot('cover');
      await b.click('#popover [data-cover-library]');
      await chooser();
      expect(!(await tiles()).some((x) => x.id === clip) && !(await is(`document.querySelector('[data-pl-go]')`)), 'a card’s photo offers videos, or an Add button');
      await shot('one');
      await clickTile(id(6));
      await until(`document.querySelector('#modal').hidden`, 'a click did not choose the photo');
      await until(`__allmylifeUndo.pics.state().staging === 0`, 'the card’s photo did not settle');
      same(await b.ev(`__allmylifeUndo.picsOf('harbour').face`), id(6), 'the photo on the card');
      // One sent before, slow to arrive: it joins the memory, the one chosen since stays on the card, and a form opened meanwhile stays.
      await b.click('#popover [data-cover-pick]');
      await holdUpload();
      await give('#popover [data-cover-file]', 30);
      await until('window.__hold', 'the upload did not start');
      await b.click('#popover [data-cover-library]');
      await chooser();
      await clickTile(id(5));
      await until(`document.querySelector('#modal').hidden`, 'a click did not choose the photo');
      await h.shut();
      await b.ev(`(__allmylifeUndo.edit('plain'), 1)`);
      await b.ev(`(window.__hold(), 1)`);
      await b.waitFor(`__allmylifeUndo.picsOf('harbour').photos.length === 3`, 6000).catch(() => { throw new Error('the photo that arrived late is in no memory'); });
      await sleep(300);
      expect((await b.ev(`__allmylifeUndo.picsOf('harbour').face`)) === id(5) && (await is(`document.querySelector('#popover form') && !document.querySelector('#popover .ev-card')`)), 'a photo that arrived late took the card, or closed the form opened meanwhile');
      await h.shut();

      // An upload that ends after its form closed only adds its picture: what was removed since stays removed.
      const files5 = async (i) => (await b.ev(`__allmylifeUndo.picsOf('harbour').photos`)).length === i;
      await b.ev(`(__allmylifeUndo.edit('harbour'), 1)`);
      await holdUpload();
      await give('#popover [data-file]', 20);
      await until('window.__hold', 'the form’s upload did not start');
      await h.shut();
      await b.ev(`(__allmylifeUndo.edit('harbour'), 1)`);
      await b.click('#popover [data-photos] .ph [data-remove]');
      await h.shut();
      expect(await files5(2), 'removing a photo in the form did not save');
      await b.ev(`(window.__hold(), 1)`);
      await b.waitFor(`__allmylifeUndo.picsOf('harbour').photos.length !== 2`, 6000).catch(() => {});
      await sleep(400);
      expect(await files5(3), `a late upload left ${(await b.ev(`__allmylifeUndo.picsOf('harbour').photos`)).length} photos instead of 3 (one removed meanwhile must stay removed)`);
      // A picture sent from a movie's card reaches it while its form is open; one starred in a form stays the thumbnail.
      await search('Far Shore', 's_far');
      await holdUpload();
      await give('#popover [data-pics-file]', 10);
      await until('window.__hold', 'the card’s upload did not start');
      await b.click('#popover [data-edit]');
      await until(`document.querySelector('#popover form textarea')`, 'the movie’s form did not open');
      await b.ev(`(window.__hold(), 1)`);
      await b.waitFor(`__allmylifeUndo.picsOf('s_far').photos.length === 1`, 6000).catch(() => { throw new Error('the movie did not get its photo'); });
      await b.ev(`(() => { const t = document.querySelector('#popover form textarea'); t.value = 'Seen twice'; t.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
      await sleep(900);
      await h.shut();
      same(await nPics('s_far'), '1,0', 'a photo that came while the movie’s form was open');
      // The same from the form itself: closed, opened again, and closed before or after the upload ends.
      for (const [w, late] of [[12, true], [14, false]]) {
        const had = (await b.ev(`__allmylifeUndo.picsOf('s_far').photos`)).length;
        const openForm = async () => {
          await search('Far Shore', 's_far');
          await b.click('#popover [data-edit]');
          await until(`document.querySelector('#popover form [data-file]')`, 'the movie’s form did not open');
        };
        await openForm();
        await holdUpload();
        await give('#popover form [data-file]', w);
        await until('window.__hold', 'the movie form’s upload did not start');
        await h.shut();
        await openForm();
        if (late) await h.shut();
        await b.ev(`(window.__hold(), 1)`);
        await b.waitFor(`__allmylifeUndo.picsOf('s_far').photos.length === ${had + 1}`, 6000).catch(() => { throw new Error(`a photo sent from a movie’s form closed and opened again is lost (${late ? 'closed' : 'open'} when it came)`); });
        await h.shut();
        await sleep(300);
        expect((await b.ev(`__allmylifeUndo.picsOf('s_far').photos`)).length === had + 1, `closing the movie’s form took away a photo that had come (${late ? 'closed' : 'open'} when it came)`);
      }
      // A new memory closed with nothing but a photo on its way is kept for it.
      const was5 = await b.ev('__allmylifeUndo.data().events.length');
      await b.ev(`(__allmylifeUndo.edit(null), 1)`);
      await until(`document.querySelector('#popover [data-file]')`, 'the form of a new memory did not open');
      await holdUpload();
      await give('#popover [data-file]', 50);
      await until('window.__hold', 'the new memory’s upload did not start');
      await b.click('#popover .pop-head [data-close], #popover .pop-head .x');
      await b.ev(`(window.__hold(), 1)`);
      await b.waitFor(`__allmylifeUndo.data().events.length === ${was5 + 1}`, 6000).catch(() => { throw new Error('the photo of a new memory closed too soon is in no memory'); });
      expect((await h.data()).events.some((e) => e.title === 'Untitled memory' && (e.photos || []).length === 1), 'the memory kept for a late photo is not “Untitled memory” with that photo');

      // 6. A person with no memories together: a photo of the Photos and Videos folder is copied, so it stays theirs.
      await press('#peopleBtn');
      await sleep(300);
      const personEdit = async (name) => {
        await b.ev(`([...document.querySelectorAll('#peopleWin [data-pp-open]')].find((x) => x.textContent.includes(${JSON.stringify(name)})).click(), 1)`);
        await sleep(250);
        await press('#pplPanel [data-pp-edit]');
        await until(`document.querySelector('[data-pp-photo="photo"] [data-pp-pick]')`, 'the person’s form did not open');
      };
      const nora = async () => (await h.data()).people.find((p) => p.id === 'p_nora');
      await personEdit('Nora');
      await b.click('[data-pp-photo="photo"] [data-pp-pick]');
      same((await menu()).length, 2, 'the ways to add a person’s picture');
      await shot('person-menu');
      await inMenu('/Choose/');
      await chooser();
      const disk6 = fs.readdirSync(path.join(dir, 'photos')).sort();
      // The copy is slow, and the dialog is closed before it is there: nothing changes.
      await b.ev(`(() => { const f = window.fetch; window.__hold = null; window.fetch = (u, o) => (/api\\/(photos|media)|pv\\//.test(String(u)) && !(o && o.method === 'PUT') && window.__slow ? new Promise((r) => (window.__hold = r)).then(() => f(u, o)) : f(u, o)); window.__slow = 1; return 1; })()`);
      await clickTile(id(7));
      await until(`window.__hold && /Adding/.test(document.querySelector('[data-pl-n]').textContent)`, 'the dialog does not say it is adding');
      await b.key('Escape');
      await b.ev(`(window.__slow = 0, window.__hold(), 1)`);
      await sleep(700);
      expect(!(await nora()).photo && (await is(`document.querySelector('#modal').hidden`)), 'a photo that came after Cancel was used');
      same(fs.readdirSync(path.join(dir, 'photos')).sort(), disk6, 'the files in photos after a cancelled choice');
      // One that can't be read says so, and another can be chosen.
      await b.click('[data-pp-photo="photo"] [data-pp-pick]');
      await inMenu('/Choose/');
      await chooser();
      await b.ev(`(() => { const f = window.fetch; window.__was = f; window.fetch = (u, o) => (o && o.method === 'PUT' ? f(u, o) : Promise.resolve(new Response('', { status: 404 }))); return 1; })()`);
      await clickTile(id(7));
      await until(`!document.querySelector('[data-pl-err]').hidden`, 'a photo that can’t be read says nothing');
      await shot('cant');
      await b.ev(`(window.fetch = window.__was, 1)`);
      await clickTile(id(7));
      await until(`document.querySelector('#modal').hidden && document.querySelector('[data-pp-photo="photo"] img')`, 'the person’s picture did not come');
      const pic = (await nora()).photo;
      expect(pic && !/^pv\//.test(pic.file) && fs.existsSync(path.join(dir, 'photos', pic.file)), `the person’s picture is ${JSON.stringify(pic)}`);
      await shot('person');
      await restart();
      expect((await nora()).photo && (await nora()).photo.file === pic.file, 'the person’s picture was gone after a restart');

      // 7. With memories together: their photos, the library, a file. One of those photos may be in the folder too.
      await b.ev(`(__allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'plain').people = ['p_nora']; }), 1)`);
      await countFiles();
      await press('#peopleBtn');
      await sleep(300);
      await personEdit('Nora');
      await b.click('[data-pp-photo="cover"] [data-pp-pick]');
      await h.modal('/Header photo of/', 'the header photo');
      await shot('person-together');
      await press('#modalCard [data-pp-lib-btn]');
      await chooser();
      await b.key('Escape');
      await h.modal('/memories/i', 'Esc in the library, back at the person’s photos,').catch(() => {});
      expect(await is(`!document.querySelector('#modal').hidden && document.querySelector('#modalCard [data-pp-use]')`), 'Cancel in the library did not go back to the person’s photos');
      await press('#modalCard [data-pp-use]');
      await until(`document.querySelector('#modal').hidden && document.querySelector('[data-pp-photo="cover"] img')`, 'a photo of a memory together was not used');
      await restart();
      expect((await nora()).cover && !/^pv\//.test((await nora()).cover.file), 'a header photo from the Photos and Videos folder was gone after a restart');

      // 8. Memories from photos of the library.
      await countFiles();
      const before = await b.ev('__allmylifeUndo.data().events.length');
      const disk8 = fs.readdirSync(path.join(dir, 'photos')).sort();
      await b.click('#menuBtn');
      await press('#menu [data-act="photos"]');
      same((await menu()).length, 2, 'the ways to make memories from photos');
      await shot('make-menu');
      await inMenu('/Choose/');
      await chooser();
      expect(!(await tiles()).some((x) => x.id === clip), 'memories from photos offers a video');
      for (const i of [1, 2, 8]) await press(tileOf(id(i)));
      await press('[data-pl-go]');
      await until(`document.querySelectorAll('.ph-import .ph-group').length === 2`, 'the photos chosen did not make 2 groups');
      await sleep(300);
      await shot('make');
      await b.ev(`([...document.querySelectorAll('.ph-import button')].find((x) => /^(Add|Make|Create)/.test(x.textContent.trim())).click(), 1)`);
      await until(`document.querySelector('#modal').hidden && __allmylifeUndo.pics.state().staging === 0`, 'the memories were not made');
      same(await b.ev('__allmylifeUndo.data().events.length'), before + 2, 'memories after making them from the library');
      same(fs.readdirSync(path.join(dir, 'photos')).sort(), disk8, 'files of their own after making memories from the library');

      // …a year and month alone stay that, and a photo whose day isn't known never gets the first day of a long memory.
      await b.ev(`__allmylifeUndo.lib.change('Date', [['set', ${JSON.stringify(id(9))}, 'taken', null], ['set', ${JSON.stringify(id(9))}, 'taken_ym', '1988-07'], ['set', ${JSON.stringify(id(9))}, 'taken_from', 'you']])`);
      const given = await b.ev(`(() => { const out = {}; const seen = __allmylifePhotos.chosen(['${id(9)}', 'phalfama3', 'phsintra1']); for (const x of seen) out[x.rec.file] = x.day; return out; })()`);
      same([given['phalfama3.jpg'], Object.values(given).includes('1988-07')], ['', true], 'the days known of a photo in a long memory, and of one with only its month');

      // Photos that reach a day of the Photos layer while its form is open stay on it.
      const [d1, d2] = [id(7), id(4)]; // (in no memory)
      await b.ev(`__allmylifeUndo.lib.change('Dates', ${JSON.stringify([d1, d2].flatMap((x) => [['set', x, 'taken', '2021-03-03T10:00:00'], ['set', x, 'taken_from', 'you']]))})`);
      await h.open();
      await h.pick([d1]);
      await h.act('online');
      await until(`__allmylifeUndo.live().events.some((e) => e.id === 'photos-2021-03-03')`, 'the day did not come');
      await b.ev(`(__allmylifePhotos.close(), 1)`);
      await b.ev(`(__allmylifeUndo.edit('photos-2021-03-03'), 1)`);
      await until(`document.querySelector('#popover form')`, 'the day’s form did not open');
      await b.ev(`__allmylifeUndo.lib.change('More', [['set', '${d2}', 'on_timeline', 1]])`);
      await sleep(400);
      await b.ev(`(() => { const t = document.querySelector('#popover textarea'); t.value = 'A day out'; t.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
      await sleep(900);
      await b.ev(`(() => { const x = [...document.querySelectorAll('#popover button')].find((y) => /^Done/.test(y.textContent.trim())); if (x) x.click(); return 1; })()`);
      await b.ev('__allmylifeUndo.lib.idle()');
      same([await b.ev(`__allmylifeUndo.lib.item('${d1}').on_timeline`), await b.ev(`__allmylifeUndo.lib.item('${d2}').on_timeline`)], [1, 1], 'the two photos of a day whose form was open while the second came');

      // …and one taken off its day elsewhere meanwhile isn't put back by the form.
      await b.ev(`(__allmylifeUndo.edit('photos-2021-03-03'), 1)`);
      await until(`document.querySelector('#popover form')`, 'the day’s form did not open again');
      await b.ev(`__allmylifeUndo.lib.change('Less', [['set', '${d2}', 'on_timeline', 0]])`);
      await sleep(400);
      await b.ev(`(() => { const t = document.querySelector('#popover textarea'); t.value = 'A day out, again'; t.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
      await sleep(900);
      await h.shut();
      await b.ev('__allmylifeUndo.lib.idle()');
      same([await b.ev(`__allmylifeUndo.lib.item('${d1}').on_timeline`), await b.ev(`__allmylifeUndo.lib.item('${d2}').on_timeline`), (await b.ev(`__allmylifeUndo.picsOf('photos-2021-03-03').photos`)).includes(d2)], [1, 0, false], 'a photo taken off its day while the day’s form was open');

      // …and put back on its day while the same form is still open, after that form saved without it, it stays.
      await b.ev(`__allmylifeUndo.lib.change('More', [['set', '${d2}', 'on_timeline', 1]])`);
      await b.ev(`(__allmylifeUndo.edit('photos-2021-03-03'), 1)`);
      await until(`document.querySelector('#popover form')`, 'the day’s form did not open a third time');
      const write = async (w) => {
        await b.ev(`(() => { const t = document.querySelector('#popover textarea'); t.value = ${JSON.stringify(w)}; t.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
        await sleep(900);
        await b.ev('__allmylifeUndo.lib.idle()');
      };
      for (const [on, w] of [[0, 'One'], [1, 'Two']]) {
        await b.ev(`__allmylifeUndo.lib.change('Day', [['set', '${d2}', 'on_timeline', ${on}]])`);
        await sleep(300);
        await write(w);
        same([await b.ev(`__allmylifeUndo.lib.item('${d2}').on_timeline`), (await b.ev(`__allmylifeUndo.picsOf('photos-2021-03-03').photos`)).includes(d2)], [on, !!on], `a photo ${on ? 'put back on' : 'taken off'} its day while one form stayed open`);
      }
      await h.shut();
      // A picture chosen here and saved, then deleted in the library while the form is still open, isn't brought back.
      await b.ev(`(__allmylifeUndo.edit('plain'), 1)`);
      await until(`document.querySelector('#popover form [data-file]')`, 'the memory’s form did not open');
      const had5 = await b.ev(`__allmylifeUndo.picsOf('plain').photos`);
      await give('#popover form [data-file]', 34);
      await b.waitFor(`__allmylifeUndo.picsOf('plain').photos.length === ${had5.length + 1}`, 6000);
      await sleep(600);
      await b.ev('__allmylifeUndo.lib.idle()');
      const mine5 = (await b.ev(`__allmylifeUndo.picsOf('plain').photos`)).find((x) => !had5.includes(x));
      await b.ev(`__allmylifeUndo.lib.change('Delete', [['set', '${mine5}', 'deleted_at', '2026-01-01T00:00:00.000Z']])`);
      await sleep(300);
      await write('Three');
      await h.shut();
      expect(await b.ev(`!!__allmylifeUndo.lib.item('${mine5}').deleted_at`), 'a picture deleted in the library came back when its memory’s open form was saved');

      // A post: an upload that ends after its form closed joins the post as it is then, wherever its day is by now.
      const post = async () => b.ev(`(() => { for (const e of __allmylifeUndo.data().events) for (const p of e.posts || []) if (p.text === 'Snow on the pier') return { day: e.id, id: p.id, n: (p.items || []).length + (p.photos || []).length }; return null; })()`);
      const openPost = async () => {
        const p = await post();
        await b.ev(`(__allmylifeUndo.edit('${p.day}', { post: '${p.id}' }), 1)`);
        await until(`document.querySelector('#popover form [data-file]')`, 'the post’s form did not open');
      };
      // meanwhile: with the form opened again, before the picture comes. shut: closed again by then.
      for (const [w, want, shut, meanwhile, say] of [
        [16, 1, true, null, 'opened and closed again'],
        [18, 2, false, null, 'open again when it came'],
        [22, 1, true, async () => { for (let i = 0; i < 2; i++) await b.click('#popover [data-photos] .ph [data-remove]'); }, 'with its other pictures removed'],
        [24, 1, false, async () => { await b.click('#popover [data-photos] .ph [data-remove]'); }, 'with its only picture removed, open'],
      ]) {
        await openPost();
        await holdUpload();
        await give('#popover form [data-file]', w);
        await until('window.__hold', 'the post’s upload did not start');
        await h.shut();
        await openPost();
        if (meanwhile) await meanwhile();
        if (shut) await h.shut();
        await sleep(200);
        await b.ev(`(window.__hold(), 1)`);
        await sleep(1500);
        await h.shut();
        await sleep(300);
        same((await post()).n, want, `pictures of a post, one uploaded from its form (${say})`);
      }

      // Two at once: the one that had come, and was removed since, doesn't come back with the other.
      const n0 = (await post()).n;
      await openPost();
      await holdUpload();
      await give('#popover form [data-file]', 26, 28);
      await until('window.__hold', 'the first of two did not start');
      // (A picture is sent in more than one piece: on until the first one is in the form.)
      const nextPiece = () => b.ev(`(() => { const go = window.__hold; window.fetch = window.__was; const f = window.fetch; window.__hold = null; window.fetch = (u, o) => (o && o.method === 'PUT' && /photos|library.add/.test(String(u)) ? new Promise((r) => (window.__hold = r)).then(() => { window.fetch = f; return f(u, o); }) : f(u, o)); const held = window.fetch; go(); Promise.resolve().then(() => Promise.resolve()).then(() => { window.fetch = held; }); return 1; })()`);
      const inForm = () => b.ev(`document.querySelectorAll('#popover [data-photos] .ph[data-id]').length`);
      for (let i = 0; i < 6 && (await inForm()) < n0 + 1; i++) {
        await nextPiece();
        await until('window.__hold', 'the next piece did not start');
      }
      same(await inForm(), n0 + 1, 'pictures in the form while the second of two is on its way');
      await h.shut();
      same((await post()).n, n0 + 1, 'pictures of the post after the first of two');
      await openPost();
      await b.ev(`(() => { const x = [...document.querySelectorAll('#popover [data-photos] .ph [data-remove]')]; x[x.length - 1].click(); return 1; })()`);
      await h.shut();
      same((await post()).n, n0, 'pictures of the post after removing the first of two');
      await b.ev(`(window.__hold(), 1)`);
      await sleep(1500);
      same((await post()).n, n0 + 1, 'pictures of the post after the second of two');
      // The same removed before the form closed; and one removed and sent again before it closed, which is wanted.
      const n1 = (await post()).n;
      await openPost();
      await holdUpload();
      await give('#popover form [data-file]', 36, 38);
      await until('window.__hold', 'the first of two more did not start');
      for (let i = 0; i < 6 && (await inForm()) < n1 + 1; i++) {
        await nextPiece();
        await until('window.__hold', 'the next piece did not start');
      }
      const dropLast = () => b.ev(`(() => { const x = [...document.querySelectorAll('#popover [data-photos] .ph [data-remove]')]; x[x.length - 1].click(); return 1; })()`);
      await dropLast();
      await h.shut();
      await b.ev(`(window.__hold(), 1)`);
      await sleep(1500);
      same((await post()).n, n1 + 1, 'pictures of the post after removing the first of two in the form that sent them');
      await openPost();
      await give('#popover form [data-file]', 42);
      for (let i = 0; i < 40 && (await inForm()) < n1 + 2; i++) await sleep(150);
      await sleep(600);
      await dropLast();
      await sleep(600);
      await holdUpload();
      await give('#popover form [data-file]', 42);
      await until('window.__hold', 'the picture sent again did not start');
      await h.shut();
      await b.ev(`(window.__hold(), 1)`);
      await sleep(1500);
      same((await post()).n, n1 + 2, 'pictures of the post after one was removed and sent again');
      // Its day changed back by Undo, and its old place taken by another post: the upload still finds it.
      const other = () => b.ev(`(() => { for (const e of __allmylifeUndo.data().events) for (const p of e.posts || []) if (p.text === 'Soup for supper') return (p.items || []).length + (p.photos || []).length; return -1; })()`);
      await openPost();
      await holdUpload();
      await give('#popover form [data-file]', 32);
      await until('window.__hold', 'the last upload did not start');
      await h.shut();
      const at0 = await post();
      for (let i = 0; i < 12 && (await post()).day === at0.day; i++) {
        await b.ev('(__allmylifeUndo.undo(), 1)');
        await b.ev('__allmylifeUndo.lib.idle()');
        await sleep(150);
      }
      const at1 = await post();
      expect(at1.day !== at0.day, 'Undo did not bring the post back to its first day');
      await b.ev(`__allmylifeUndo.change((d) => { const e = d.events.find((x) => x.id === '${at1.day}'); const [a, c] = ['Snow on the pier', 'Soup for supper'].map((t) => e.posts.find((p) => p.text === t)); [a.id, c.id] = [c.id, a.id]; }, 'Swap')`);
      await b.ev(`(window.__hold(), 1)`);
      await sleep(1500);
      same([(await post()).n, await other()], [at1.n + 1, 0], 'pictures of the post, and of the other one, after Undo and another post in its old place');

      // Sent to a post that is deleted meanwhile: not given to another one with the same import key.
      await b.ev(`__allmylifeUndo.change((d) => { for (const e of d.events) for (const p of e.posts || []) p.key = 'fb:same'; }, 'Keys')`);
      const other0 = await other();
      await openPost();
      await holdUpload();
      await give('#popover form [data-file]', 44);
      await until('window.__hold', 'the upload to a deleted post did not start');
      await h.shut();
      await b.ev(`__allmylifeUndo.change((d) => { for (const e of d.events) if (e.posts) e.posts = e.posts.filter((p) => p.text !== 'Snow on the pier'); }, 'Delete the post')`);
      await b.ev(`(window.__hold(), 1)`);
      await sleep(1500);
      same([await post(), await other()], [null, other0], 'a picture sent to a post deleted meanwhile');

      // 9. A small window, and dark.
      await b.ev(`(__allmylifeUndo.edit('plain'), 1)`);
      await b.setSize(520, 760);
      await sleep(300);
      await b.ev(`(document.querySelector('#popover [data-extra="photos"]:not([hidden]) [data-add], #popover [data-reveal="photos"]').scrollIntoView({ block: 'center' }), 1)`);
      await b.click('#popover [data-extra="photos"]:not([hidden]) [data-add], #popover [data-reveal="photos"]');
      await inMenu('/Choose/');
      await chooser();
      await sleep(300);
      await shot('small');
      expect(await is(`(() => { const r = document.querySelector('[data-pl-go]').getBoundingClientRect(); const m = document.querySelector('#modalCard'); return r.bottom <= innerHeight && r.right <= innerWidth && m.scrollWidth <= m.clientWidth + 1; })()`), 'the library doesn’t fit a small window');
      await b.setSize(1400, 900);
      await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
      await press(tileOf(id(2)));
      await sleep(300);
      await shot('dark');
    }, { tweak, env: HOOKS });
  } finally {
    rm(box);
  }
}
module.exports = { check };
