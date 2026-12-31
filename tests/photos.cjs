/*
 * The Personal Media Library (3.0.0): the photo library as a full window (public/photos.js).
 * photos:     the index (a picture in two memories once, its own time over its memory's, imported days by
 *             platform), the window (count, order, years and months, the views, the find box, the empty and
 *             no-match states), the viewer walking the library, picking, and what picks do in memories.
 * photobulk:  every change to the library (tags, date, place, albums, delete, restore), each one Undo step,
 *             undone and redone, and the same on disk.
 * photodays:  the Photos layer: its days come and go with the pictures, and keep the words you write.
 * photoempty: Check library, and Recently deleted emptied for good.
 * photoimported: what the import engine hands over: an import's view and name, the files' addresses.
 * photodates: only a year, or a year and month, known; a city finds the photos of its parts (photocity).
 * photofixes: the big view, the questions before deleting, Restore all, the pickers, the ways out of an empty list.
 * photocopies: “Save copies” of more than 20,000 pictures at once, in the desktop app's own part (no window).
 * photospeed: 20,000 pictures (AML_PHOTOS=100000 for more): drawing, scrolling, a big change.
 *
 *   npm test -- --only photos,photobulk,photodays,photoempty,photoimported,photodates,photofixes,photospeed [--shots <dir>]
 */
'use strict';
const fs = require('fs');
const path = require('path');

function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const JPG = path.join(__dirname, 'fixtures', 'facebook-html', 'your_activity_across_facebook', 'posts', 'media', 'Lagosweekend_k3J9aQ', '53400011_10150000000000101.jpg');

// A JPEG whose EXIF says when it was taken ("2020:07:04 18:30:00"), like a camera's.
function jpgWithTime(stamp, jpg = fs.readFileSync(JPG)) {
  const s = `${stamp}\0`;
  const t = Buffer.alloc(44 + s.length);
  t.write('II', 0, 'latin1');
  t.writeUInt16LE(42, 2); t.writeUInt32LE(8, 4);
  t.writeUInt16LE(1, 8); t.writeUInt16LE(0x8769, 10); t.writeUInt16LE(4, 12); t.writeUInt32LE(1, 14); t.writeUInt32LE(26, 18); t.writeUInt32LE(0, 22);
  t.writeUInt16LE(1, 26); t.writeUInt16LE(0x9003, 28); t.writeUInt16LE(2, 30); t.writeUInt32LE(s.length, 32); t.writeUInt32LE(44, 36); t.writeUInt32LE(0, 40);
  t.write(s, 44, 'latin1');
  const app1 = Buffer.alloc(10);
  app1.writeUInt16BE(0xffe1, 0); app1.writeUInt16BE(8 + t.length, 2); app1.write('Exif\0\0', 4, 'latin1');
  return Buffer.concat([jpg.subarray(0, 2), app1, t, jpg.subarray(2)]);
}

const ph = (id, extra = {}) => ({ id, file: `${id}.jpg`, thumb: `${id}.thumb.jpg`, w: 4, h: 3, ...extra });
// The demo life with pictures: Sintra (3, one shared with Porto), the Alfama flat (a long memory: one
// photo with its own time, one whose file says when, one with neither), Accra, an Instagram day with a
// video, and an undated memory.
function seed(d) {
  const ev = (id) => d.events.find((e) => e.id === id);
  const chid = d.people.find((p) => p.name === 'Chidinma').id;
  Object.assign(ev('e46'), { photos: [ph('phsintra1'), ph('phsintra2'), ph('phshared1')], cover: 'phsintra1', people: [chid] });
  Object.assign(ev('e43'), { photos: [ph('phporto1'), ph('phshared1', { id: 'phshared1b' })], cover: 'phporto1' });
  Object.assign(ev('e14'), { photos: [ph('phalfama1', { time: '2020-10-03T09:40' }), ph('phalfama2'), ph('phalfama3')], cover: 'phalfama1' });
  Object.assign(ev('e38'), { photos: [ph('phaccra1'), ph('phaccra2')], cover: 'phaccra1' });
  d.layers.push({ id: 'l_ig', name: 'Instagram photos', color: '#c13584', icon: '', kind: 'moment', size: 1, from: 'instagram:media' });
  d.events.push({ id: 'igday', layerId: 'l_ig', title: 'Photos', start: '2024-02-17', end: '', notes: '', links: [], people: [], tags: [], related: [], place: null,
    photos: [ph('phinsta1', { time: '2024-02-17T10:30:00', key: 'ig-1' }), ph('phinsta2', { time: '2024-02-17T11:30:00', key: 'ig-2' })], cover: null,
    videos: [{ id: 'v1', file: 'phvideo1.mp4', poster: 'phvideo1.thumb.jpg', w: 1080, h: 1920, dur: 27, size: 1000, time: '2024-02-17T18:02:00', key: 'ig-v' }],
    source: { kind: 'instagram', part: 'media', day: '2024-02-17' } });
  d.events.push({ id: 'undated', layerId: 'l_hobby', title: 'A box of old prints', start: '', end: '', notes: '', links: [], people: [], tags: [], related: [], place: null, photos: [ph('phold1')], cover: 'phold1' });
}
const FILES = ['phsintra1', 'phsintra2', 'phshared1', 'phporto1', 'phalfama1', 'phalfama2', 'phalfama3', 'phaccra1', 'phaccra2', 'phinsta1', 'phinsta2', 'phold1', 'phvideo1'];
const TOTAL = 12 + 1; // 13 pictures, the shared one once: 12 photos and 1 video

function writePictures(dir, files = FILES) {
  fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
  for (const f of files) {
    fs.copyFileSync(JPG, path.join(dir, 'photos', `${f}.thumb.jpg`));
    if (f !== 'phvideo1') fs.writeFileSync(path.join(dir, 'photos', `${f}.jpg`), f === 'phalfama2' ? jpgWithTime('2019:04:21 17:05:00') : fs.readFileSync(JPG));
  }
}
// Which button of the bar an action is behind.
const BEHIND = { addalb: 'albums', movealb: 'albums', newalb: 'albums', outalb: 'albums', tags: 'details', date: 'details', place: 'details' };
// What the checks below do with the window.
function hands(b) {
  const h = {
    st: () => b.ev('__allmylifePhotos.state()'),
    steps: () => b.ev('__allmylifeUndo.steps().past'),
    data: () => b.ev('__allmylifeUndo.data()'),
    item: (id) => b.ev(`__allmylifeUndo.lib.item(${JSON.stringify(id)})`),
    seen: (id) => b.ev(`__allmylifePhotos.item(${JSON.stringify(id)})`),
    shown: async () => (await h.st()).shown,
    text: (sel) => b.ev(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`),
    tile: (id, sub = '') => `#photosWin [data-pho="${id}"]${sub}`,
    toast: () => b.ev(`document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').textContent`),
    pick: (ids) => b.ev(`(__allmylifePhotos.pick(${JSON.stringify(ids)}), 1)`),
    ready: () => b.waitFor(`__allmylifeUndo.lib.state().state === 'on' && __allmylifeUndo.pics.state().on && __allmylifeUndo.pics.state().staging === 0`, 10000)
      .catch(async () => { throw new Error(`the library did not take the pictures: ${JSON.stringify(await b.ev('({ lib: __allmylifeUndo.lib.state(), pics: __allmylifeUndo.pics.state() })'))}`); }),
    // Open, with nothing picked.
    open: async () => {
      if (!(await h.st()).open) await b.key('p');
      await b.waitFor('__allmylifePhotos.state().open', 3000).catch(() => { throw new Error('P did not open Your photos'); });
      await h.pick([]);
    },
    // Closes whatever form or card is open.
    shut: async () => {
      await sleep(200);
      for (let i = 0; i < 3 && !(await b.ev(`document.querySelector('#popover').hidden`)); i++) await b.key('Escape');
    },
    // Scrolls a photo into view first, so a real click lands on it.
    onTile: async (id, sub = '') => {
      await b.ev(`(__allmylifePhotos.reach('${id}'), 1)`);
      await b.waitFor(`!!document.querySelector('${h.tile(id)}')`, 2000).catch(() => { throw new Error(`${id} is not in the grid`); });
      await sleep(80);
      await b.hover(h.tile(id));
      await b.click(h.tile(id, sub));
    },
    // The views behind "More views".
    unfold: () => b.ev(`(() => { const x = document.querySelector('[data-pw-moreviews]'); if (x && x.getAttribute('aria-expanded') !== 'true') x.click(); return 1; })()`),
    view: async (v) => {
      if (!(await b.ev(`!!document.querySelector('#photosWin .pw-nav [data-pw-view="${v}"]')`))) await h.unfold();
      await b.click(`#photosWin .pw-nav [data-pw-view="${v}"]`);
      await b.waitFor(`__allmylifePhotos.state().view === '${v}'`, 2000).catch(() => { throw new Error(`the view ${v} did not open`); });
    },
    // Clicks one of the bar's actions, wherever it is: on the bar, or in the menu of one of its buttons.
    act: async (k) => {
      if (await b.ev(`(() => { const x = document.querySelector('.pw-bar [data-act="${k}"]'); return !!x && !x.hidden && !x.disabled; })()`)) return b.click(`.pw-bar [data-act="${k}"]`);
      await h.menu(BEHIND[k]);
      expect(await b.ev(`!!document.querySelector('#ctxMenu [data-ctx="${k}"]:not([disabled])')`), `the menu has no “${k}”: ${await h.text('#ctxMenu')}`);
      await b.click(`#ctxMenu [data-ctx="${k}"]`);
    },
    // Opens the menu of Albums, Details or More (More when the bar has no room for the other).
    menu: async (g = 'more') => {
      const there = await b.ev(`(() => { const x = document.querySelector('.pw-bar [data-act="${g}"]'); return !!x && !x.hidden; })()`);
      await b.click(`.pw-bar [data-act="${there ? g : 'more'}"]`);
    },
    modal: (re, what) => b.waitFor(`!document.querySelector('#modal').hidden && ${re}.test(document.querySelector('#modal').textContent)`, 3000).catch(async () => { throw new Error(`${what} asks: ${await h.text('#modal')}`); }),
    // Drags one thing of the window onto another (real drag events, made here: a mouse can't be driven through them).
    drag: (from, to) => b.ev(`(() => {
      const [a, z] = [document.querySelector(${JSON.stringify(from)}), document.querySelector(${JSON.stringify(to)})];
      if (!a || !z) throw new Error('nothing to drag');
      const dt = new DataTransfer();
      const at = (t, el) => el.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: 60, clientY: 400 }));
      at('dragstart', a); at('dragover', z); at('drop', z); at('dragend', a);
      return 1;
    })()`),
  };
  return h;
}

async function check({ withDemo, PHOTO_DROP, waitSavedFile, shots }) {
  await withDemo('photos', async (b, dir) => {
    writePictures(dir);
    const { st, steps, data, seen, shown, text, tile, onTile, open, shut, act, modal, ready, view, toast, pick } = hands(b);
    await ready();

    // 1. The loader keeps a photo's own time; the bar's button counts every picture once.
    expect((await data()).events.find((e) => e.id === 'e14').photos[0].time === '2020-10-03T09:40', 'the loader dropped a photo’s time');
    expect(await b.ev(`!document.querySelector('#photosBtn').hidden && document.querySelector('#photosCount').textContent === '${TOTAL}'`), `the Photos button says ${await text('#photosBtn')}`);
    const steps0 = await steps();

    // 2. P opens the window over the timeline: newest first, years with your age, months.
    await b.key('p');
    await b.waitFor(`!document.querySelector('#photosWin').hidden && __allmylifePhotos.state().shown.length === ${TOTAL}`, 4000)
      .catch(async () => { throw new Error(`P did not open Your photos with ${TOTAL} pictures: ${JSON.stringify(await st())}`); });
    expect((await text('.pw-sides')) === `Photos ${TOTAL}Documents 0`, `the count says “${await text('.pw-sides')}”`);
    expect(await b.ev(`document.querySelector('#timeline').inert && (() => { const r = document.querySelector('#photosWin').getBoundingClientRect(); return r.width === innerWidth && Math.abs(r.bottom - document.querySelector('#lensBar').getBoundingClientRect().top) <= 1; })()`), 'the window does not cover the timeline');
    let order = await shown();
    expect(order[order.length - 1] === 'phold1', `the undated photo is not last: ${order.join(', ')}`);
    expect(order.indexOf('phinsta1') < order.indexOf('phalfama1') && order.indexOf('phalfama1') < order.indexOf('phsintra1'), `newest first is out of order: ${order.join(', ')}`);
    const year = await text('#photosWin .pw-year');
    expect(/^2024\s*· age 33$/.test(year.trim()), `the first year says “${year}”`);
    // A long memory's photo goes by its own time (Oct 2020), not the memory's start (May 2018).
    await b.ev(`(__allmylifePhotos.reach('phalfama1'), 1)`);
    expect(await b.ev(`(() => { const top = document.querySelector('${tile('phalfama1')}').getBoundingClientRect().top; const above = [...document.querySelectorAll('#photosWin .pw-month')].filter((m) => m.getBoundingClientRect().top < top).sort((x, y) => x.getBoundingClientRect().top - y.getBoundingClientRect().top).pop(); return !!above && /October/.test(above.textContent); })()`), 'a photo with its own time is not under its own month');
    await b.ev(`(__allmylifePhotos.reach('phinsta1'), 1)`);
    expect(await b.ev(`!!document.querySelector('${tile('phinsta1', ' .pw-src')}') && /0:27/.test(document.querySelector('${tile('phvideo1', ' .pw-vid')}').textContent)`), 'the platform mark or the video’s length is missing');
    // Oldest first: undated still last.
    await b.click('[data-pw-order]');
    order = await shown();
    expect(/^phaccra/.test(order[0]) && order[order.length - 1] === 'phold1', `oldest first: ${order.join(', ')}`);
    expect(/Oldest first/.test(await text('[data-pw-order]')), 'the order button does not say the order in use');
    await b.click('[data-pw-order]');
    // Resting on a photo says what it is.
    await b.ev(`(__allmylifePhotos.reach('phshared1'), 1)`);
    await sleep(200);
    await b.hover(tile('phshared1'));
    await b.waitFor(`!document.querySelector('#tooltip').hidden && /In 2 memories/.test(document.querySelector('#tooltip').textContent)`, 2000).catch(async () => { throw new Error(`a photo in two memories says ${await text('#tooltip')}`); });
    expect((await seen('phshared1')).evs.length === 2, 'the shared photo is not in both memories');

    // 3. The views.
    for (const [v, n] of [['mem', TOTAL], ['noalb', TOTAL], ['nodate', 1], ['videos', 1], ['src:instagram', 3], ['all', TOTAL]]) {
      await view(v);
      expect((await shown()).length === n, `the view ${v} shows ${(await shown()).length}, not ${n}`);
      if (v !== 'all') expect(new RegExp(`^${n} `).test(await text('.pw-count')), `the view ${v} says “${await text('.pw-count')}”`);
    }
    await view('nomem');
    expect(/Every photo is in a memory/.test(await text('[data-pw-empty]')), `an empty view says ${await text('[data-pw-empty]')}`);
    await view('all');

    // 4. Finding: / goes to the box; nothing matching offers the way back; Esc clears it and stays.
    await b.key('/');
    expect(await b.ev(`document.activeElement.matches('[data-pw-q]')`), '/ did not go to the find box');
    await b.type('alfama');
    await b.waitFor(`__allmylifePhotos.state().shown.length === 3`, 2000).catch(async () => { throw new Error(`finding “alfama” shows ${(await shown()).length}`); });
    await b.type('zzz');
    await b.waitFor(`/Nothing matches “alfamazzz”/.test(document.querySelector('[data-pw-empty]').textContent) && !!document.querySelector('[data-pw-clear-q]')`, 2000).catch(async () => { throw new Error(`no match says ${await text('[data-pw-empty]')}`); });
    if (shots) await b.shot(path.join(shots, 'photos-04-no-match.png'));
    await b.key('Escape');
    await b.waitFor(`__allmylifePhotos.state().shown.length === ${TOTAL}`, 2000).catch(() => { throw new Error('Esc in the find box did not show everything again'); });
    expect((await st()).open, 'Esc in the find box closed the window');
    // Every word must fit: a person, a place or its country, the country you lived in then, a title, a
    // month or a year; Mum and Mom are one word.
    const search = async (q) => {
      await b.ev(`(() => { const f = document.querySelector('[data-pw-q]'); f.value = ${JSON.stringify(q)}; f.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
      await sleep(300);
      return (await shown()).sort().join(' ');
    };
    const sintra = 'phsintra1 phsintra2 phshared1';
    for (const [q, want] of [
      ['2020', `phalfama1 ${sintra}`],
      ['Chidinma 2020', sintra],
      ['chidinma 2022', ''],
      ['Mom porto', 'phporto1 phshared1'],
      ['portugal october', 'phalfama1'],
      ['Oct 2020', 'phalfama1'],
      ['Instagram feb', 'phinsta1 phinsta2 phvideo1'],
      ['2010s accra', 'phaccra1 phaccra2'],
      ['ACCRA christmas', 'phaccra1 phaccra2'],
    ]) {
      const got = await search(q);
      const exp = want.split(' ').filter(Boolean).sort().join(' ');
      expect(got === exp, `searching “${q}” shows [${got}], not [${exp}]`);
    }
    await search('');
    expect((await steps()) === steps0, 'looking around Your photos added an Undo step');

    // 5. The viewer walks the whole library; Go to memory.
    await onTile('phinsta1');
    expect(await b.ev(`!document.querySelector('#lightbox').hidden && /Instagram/.test(document.querySelector('#lbCap').textContent) && / of 13/.test(document.querySelector('#lbCap').textContent)`), `the viewer says ${await text('#lbCap')}`);
    if (shots) await b.shot(path.join(shots, 'photos-05-viewer.png'));
    const idx = (await shown()).indexOf('phinsta1');
    // Newest first: the day's video (18:02) is two before the 10:30 photo.
    await b.key('ArrowLeft');
    await b.key('ArrowLeft');
    expect(await b.ev(`document.querySelector('#lbImg').hidden && !!document.querySelector('#lbVid').getAttribute('src')`), 'the video does not show as a video');
    // Its file isn't there (the test has only its still): the viewer says so instead of a dead player.
    await b.waitFor(`!document.querySelector('#lbErr').hidden && /This video can’t be played/.test(document.querySelector('#lbErr').textContent)`, 4000)
      .catch(() => { throw new Error('a video whose file is missing does not say it can’t be played'); });
    for (let i = 0; i < 3; i++) await b.key('ArrowRight');
    expect(new RegExp(` ${idx + 2} of 13`).test(await text('#lbCap')), `→ did not step through the library: ${await text('#lbCap')}`);
    expect(await b.ev(`document.querySelector('#lbErr').hidden && !document.querySelector('#lbImg').hidden`), 'the next photo still shows the video’s message');
    await b.click('#lbCap [data-lb="go"]');
    await sleep(500);
    expect(await b.ev(`document.querySelector('#lightbox').hidden && !__allmylifePhotos.state().open`), 'Go to memory left the viewer or the window open');
    await shut();

    // 6. Picking: the tick, a click while picking, a month's tick, Ctrl + A; Esc lets go first.
    await open();
    await onTile('phsintra2', ' .pw-tick');
    await onTile('phalfama1');
    expect((await st()).sel.length === 2 && /2 selected/.test(await text('.pw-bar')), `picking shows ${JSON.stringify((await st()).sel)} / ${await text('.pw-bar')}`);
    if (shots) await b.shot(path.join(shots, 'photos-03-picking.png'));
    await b.key('Escape');
    const s = await st();
    expect(s.open && !s.sel.length && (await b.ev(`!document.querySelector('.pw-bar')`)), 'Esc did not let go of the picks (or closed the window)');
    await b.key('a', { ctrl: true });
    expect((await st()).sel.length === TOTAL, `Ctrl + A picked ${(await st()).sel.length}`);
    await b.key('Escape');
    await b.ev(`(document.querySelector('[data-pw-list]').scrollTop = 0, 1)`);
    await sleep(150);
    await b.click('#photosWin .pw-gtick');
    expect((await st()).sel.sort().join() === 'phinsta1,phinsta2,phvideo1' && (await b.ev(`document.querySelector('#photosWin .pw-gtick').getAttribute('aria-checked')`)) === 'true', `the month’s tick picked ${JSON.stringify((await st()).sel)}`);
    await b.key('Escape');
    // The keyboard: arrows walk, Space picks, Shift + arrows pick a run, Enter opens.
    await b.ev(`(document.querySelector('[data-pw-list]').focus(), 1)`);
    await b.key('Home');
    await b.key(' ');
    await b.key('ArrowRight', { shift: true });
    await b.key('ArrowRight', { shift: true });
    expect((await st()).sel.length === 3, `Space and Shift + → picked ${JSON.stringify((await st()).sel)}`);
    await b.key('Escape');
    await b.key('Enter');
    expect(await b.ev(`!document.querySelector('#lightbox').hidden`), 'Enter did not open the photo the keyboard is on');
    await b.key('Escape');
    expect((await st()).open && (await b.ev(`document.activeElement.matches('[data-pw-list]')`)), 'closing the viewer did not give the keyboard back to the grid');

    // 7. Make a memory: the form opens with the photos and their days; one Undo step; the old memory keeps them.
    await onTile('phsintra2', ' .pw-tick');
    await onTile('phaccra2', ' .pw-tick');
    await act('newmem');
    await b.waitFor(`!document.querySelector('#popover').hidden && document.querySelectorAll('#popover .ph:not(.add)').length === 2`, 3000)
      .catch(async () => { throw new Error(`the form did not open with 2 photos: ${await b.ev(`document.querySelector('#popover').innerHTML.replace(/\\s+/g, ' ').slice(0, 400)`)}`); });
    const before = await steps();
    await b.type('Best photos of the decade');
    await b.key('Enter');
    let d = await waitSavedFile(dir, (x) => x.events.some((e) => e.title === 'Best photos of the decade'), 'the new memory');
    const made = d.events.find((e) => e.title === 'Best photos of the decade');
    expect(made.photos.map((p) => p.file).sort().join() === 'phaccra2.jpg,phsintra2.jpg' && made.start === '2012-12-20' && made.end === '2020-03-14', `the new memory is ${JSON.stringify({ photos: made.photos.map((p) => p.file), start: made.start, end: made.end })}`);
    expect(d.events.find((e) => e.id === 'e46').photos.some((p) => p.file === 'phsintra2.jpg'), 'making a memory took the photo out of its old memory');
    expect((await steps()) === before + 1, `making a memory took ${(await steps()) - before} Undo steps`);
    expect((await seen('phsintra2')).evs.length === 2, 'the photo is not in both memories now');

    // 7b. A memory made from a photo and a video keeps the video after Done; Undo takes it away again.
    await shut();
    await open();
    await onTile('phinsta2', ' .pw-tick');
    await onTile('phvideo1', ' .pw-tick');
    await act('newmem');
    await b.waitFor(`!document.querySelector('#popover').hidden && !!document.querySelector('#popover form.ev-form')`, 3000);
    await b.type('Feb clip');
    await b.key('Enter');
    await b.key('Escape'); // closing the form saves it one last time
    await b.waitFor(`!document.querySelector('#popover form.ev-form')`, 3000).catch(() => { throw new Error('Esc did not close the memory made from a photo and a video'); });
    await sleep(800); // the save after closing lands by now
    d = await waitSavedFile(dir, (x) => x.events.some((e) => e.title === 'Feb clip'), 'the memory with a video');
    const clip = d.events.find((e) => e.title === 'Feb clip');
    expect((clip.videos || []).map((v) => v.file).join() === 'phvideo1.mp4' && clip.photos.map((p) => p.file).join() === 'phinsta2.jpg', `a memory made from a photo and a video saved ${JSON.stringify({ photos: clip.photos.map((p) => p.file), videos: (clip.videos || []).map((v) => v.file) })}`);
    await b.key('z', { ctrl: true });
    await waitSavedFile(dir, (x) => !x.events.some((e) => e.title === 'Feb clip'), 'Undo taking the memory with a video away');

    // 8. Add to a memory: the dialog finds one by name; the memory points at the same picture; Undo.
    await open();
    await onTile('phinsta2', ' .pw-tick');
    await act('addmem');
    await b.waitFor(`!!document.querySelector('.pw-pick [data-q]') && document.activeElement.matches('[data-q]')`, 2000);
    await b.type('porto');
    await b.waitFor(`document.querySelectorAll('.pw-pick [data-ev]').length === 1`, 2000).catch(async () => { throw new Error(`finding Porto lists ${await text('.pw-pick-list')}`); });
    await b.key('Enter');
    await waitSavedFile(dir, (x) => x.events.find((e) => e.id === 'e43').photos.some((p) => p.file === 'phinsta2.jpg'), 'the photo in Porto');
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'allmylife.json'), 'utf8')).events.find((e) => e.id === 'e43').items.includes('phinsta2'), 'adding to a memory did not add the library’s own picture');
    expect(/Added 1 photo to “Porto with Mum and Dad”/.test(await toast()), `the message says ${await toast()}`);
    await b.key('z', { ctrl: true });
    await waitSavedFile(dir, (x) => !x.events.find((e) => e.id === 'e43').photos.some((p) => p.file === 'phinsta2.jpg'), 'Undo taking it out of Porto again');
    // An imported day and a country can't take pictures: neither is offered.
    await open();
    await pick(['phsintra1']);
    await act('addmem');
    await b.waitFor(`!!document.querySelector('.pw-pick [data-ev]')`, 2000);
    expect(!(await b.ev(`[...document.querySelectorAll('.pw-pick [data-ev]')].some((x) => ['igday', 'e2', 'e3'].includes(x.dataset.ev))`)), 'an imported day or a country was offered');
    await b.key('Escape');

    // 9. Use as cover (More, one photo).
    await open();
    await onTile('phalfama3', ' .pw-tick');
    await act('cover');
    await waitSavedFile(dir, (x) => { const e = x.events.find((y) => y.id === 'e14'); return ((e.photos.find((p) => p.id === e.cover) || {}).file) === 'phalfama3.jpg'; }, 'the new cover of the Alfama flat');

    // 10. Take out of its memories: asks first; an imported picture is remembered as removed; Undo.
    const takeOut = async (ids, re) => {
      await open();
      for (const id of ids) await onTile(id, ' .pw-tick');
      await act('outmem');
      await modal(re, 'taking out');
      await b.click('#modal [data-yes]');
    };
    await takeOut(['phinsta1'], '/Take 1 photo out of “Photos”/');
    await waitSavedFile(dir, (x) => !x.events.find((e) => e.id === 'igday').photos.some((p) => p.file === 'phinsta1.jpg') && ((x.removedImports || {}).media || []).includes('ig-1'), 'the Instagram photo taken out and remembered');
    expect((await seen('phinsta1')) && !(await seen('phinsta1')).evs.length, 'a photo taken out of its memory left the library');
    await b.key('z', { ctrl: true });
    await waitSavedFile(dir, (x) => x.events.find((e) => e.id === 'igday').photos.some((p) => p.file === 'phinsta1.jpg'), 'Undo bringing the Instagram photo back');
    // 10b. Every picture out of an imported day: the day, left with nothing, goes too; Undo brings it back.
    await takeOut(['phinsta1', 'phinsta2', 'phvideo1'], '/Take 3 photos and videos out|Take 2 photos and 1 video out/');
    await waitSavedFile(dir, (x) => !x.events.some((e) => e.id === 'igday'), 'the emptied Instagram day gone');
    expect(/gone too/.test(await toast()), `taking out a day's last pictures says: ${await toast()}`);
    await b.key('z', { ctrl: true });
    await waitSavedFile(dir, (x) => { const e = x.events.find((y) => y.id === 'igday'); return e && e.photos.length === 2 && (e.videos || []).length === 1; }, 'Undo bringing the Instagram day back');
    // 10c. Posts: one that was only the pictures goes; one with words goes back to the day of posts; one
    // that lost nothing stays. Taking out and deleting do the same.
    await b.ev(`(__allmylifeUndo.change((d) => { const e = d.events.find((x) => x.id === 'igday'); e.source = { kind: 'instagram', part: 'posts', pics: true, day: '2024-02-17' }; e.posts = [
      { id: 'p1', key: 'igp1', time: '2024-02-17T10:30:00', cat: 'post', title: '', text: '', photos: ['phinsta1'] },
      { id: 'p2', key: 'igp2', time: '2024-02-17T11:30:00', cat: 'post', title: '', text: 'Sunset over the river', photos: ['phinsta2'] },
      { id: 'p3', key: 'igp3', time: '2024-02-17T18:02:00', cat: 'post', title: '', text: '', videos: ['phvideo1'] },
    ]; }, 'Posts'), 1)`);
    await sleep(600);
    const sorted = (x, how) => {
      const keys = (x.events.find((e) => e.id === 'igday').posts || []).map((p) => p.key);
      const home = x.events.find((e) => e.source && e.source.part === 'posts' && !e.source.pics && e.source.day === '2024-02-17');
      const gone = (x.removedImports || {}).posts || [];
      expect(keys.join() === 'igp3' && home && (home.posts || []).some((p) => p.key === 'igp2' && p.text === 'Sunset over the river') && gone.includes('igp1') && !gone.includes('igp2') && !gone.includes('igp3'),
        `${how} posts' photos: day keeps ${JSON.stringify(keys)}, posts day ${JSON.stringify(home && home.posts)}, removed ${JSON.stringify(gone)}`);
    };
    const back = (x) => x.events.find((e) => e.id === 'igday').photos.length === 2 && !x.events.some((e) => e.source && e.source.part === 'posts' && !e.source.pics);
    await takeOut(['phinsta1', 'phinsta2'], '/Take 2 photos out/');
    sorted(await waitSavedFile(dir, (x) => !x.events.find((e) => e.id === 'igday').photos.length, 'the two Instagram photos taken out'), 'taking out');
    await b.key('z', { ctrl: true });
    await waitSavedFile(dir, back, 'Undo putting the posts back');
    await open();
    for (const id of ['phinsta1', 'phinsta2']) await onTile(id, ' .pw-tick');
    await act('delete');
    await modal('/Delete 2 photos\\?/', 'deleting');
    await b.click('#modal [data-yes]');
    sorted(await waitSavedFile(dir, (x) => !x.events.find((e) => e.id === 'igday').photos.length, 'the two Instagram photos deleted'), 'deleting');
    await b.key('z', { ctrl: true });
    await waitSavedFile(dir, back, 'Undo of deleting putting the posts back');

    // 11. The window's keys never reach the timeline under it. P closes it.
    const n0 = (await data()).events.length;
    const under = await b.ev(`document.querySelector('#lanes').innerHTML.length`);
    await open();
    for (const k of ['Delete', 'ArrowRight', 'f']) await b.key(k);
    expect((await data()).events.length === n0 && (await b.ev(`document.querySelector('#lanes').innerHTML.length`)) === under, 'a key in the window changed the timeline under it');
    await b.key('p');
    expect(!(await st()).open && (await b.ev(`!document.querySelector('#timeline').inert`)), 'P did not close the window, or the timeline stayed out of reach');

    // 12. A new photo keeps the time its EXIF gives.
    expect((await b.ev(PHOTO_DROP(['2021-08-14']))) === 1, 'the test photo was not made');
    await b.waitFor(`!!document.querySelector('.ph-import [data-go]')`, 6000);
    await b.click('.ph-import [data-go]');
    await waitSavedFile(dir, (x) => x.events.some((e) => (e.photos || []).some((p) => p.time === '2021-08-14T12:00:00')), 'a new photo with the time it was taken');
    // The import shows its new memory (its card opens once the timeline has moved there): close it.
    await b.waitFor(`!document.querySelector('#popover').hidden`, 5000).catch(() => {});
    await shut();

    // 13. An older photo in a long memory: the date is read from its file (and kept on this computer only).
    const times = await b.ev('__allmylifePhotos.readTimes(true)');
    const t2 = times.find(([f]) => f === 'phalfama2.jpg');
    expect(t2 && t2[1] === '2019-04-21T17:05:00', `the Alfama photo's file date was read as ${JSON.stringify(t2)}`);
    expect((await seen('phalfama2')).t === '2019-04-21T17:05:00.000Z', `the Alfama photo is placed at ${(await seen('phalfama2')).t}`);
    expect(!(await data()).events.find((e) => e.id === 'e14').photos.find((p) => p.file === 'phalfama2.jpg').time, 'reading an older photo’s date changed the timeline');
  }, { tweak: seed });

  // 14. A timeline with no photos: the button is there, with no number; Your photos says how to add some.
  await withDemo('photos-empty', async (b) => {
    expect(await b.ev(`!document.querySelector('#photosBtn').hidden && document.querySelector('#photosCount').textContent === ''`), 'the Photos button isn’t there with no photos, or has a number');
    await b.click('#photosBtn');
    await b.waitFor(`!document.querySelector('#photosWin').hidden && /No photos yet/.test(document.querySelector('#photosWin').textContent) && !!document.querySelector('[data-pw-empty] button')`, 3000)
      .catch(async () => { throw new Error(`the empty Your photos does not say how to add photos: ${await b.ev(`document.querySelector('#photosWin').textContent`)}`); });
    if (shots) await b.shot(path.join(shots, 'photos-07-empty.png'));
    await b.key('Escape');
    expect(await b.ev(`document.querySelector('#photosWin').hidden`), 'Esc did not close the empty Your photos');
  });
}

// What a change to the library can alter in a picture.
const flat = (it) => it && { taken: it.taken, from: it.taken_from, sure: it.taken_sure, place: it.place, lat: it.lat, lon: it.lon, tags: [...it.tags].sort(), albums: Object.keys(it.albums).sort(), deleted: !!it.deleted_at, on: !!it.on_timeline };

async function bulk({ withDemo }) {
  const { readDb } = require('./library-db.cjs');
  await withDemo('photobulk', async (b, dir) => {
    writePictures(dir);
    const { st, steps, data, item, seen, shown, text, open, pick, act, modal, ready, view, toast, drag } = hands(b);
    await ready();
    await b.ev('__allmylifeUndo.save()');
    await open();
    const two = ['phaccra1', 'phaccra2'];
    const look = (ids) => Promise.all(ids.map(async (id) => flat(await item(id))));
    // One change through the window: one Undo step, undone and redone, and the same in the library on disk.
    const step = async (what, ids, go, test, see = () => look(ids)) => {
      const was = JSON.stringify(await see());
      const n = await steps();
      await pick(ids);
      await go();
      await b.waitFor(`__allmylifeUndo.steps().past === ${n + 1}`, 5000).catch(async () => { throw new Error(`${what} made ${(await steps()) - n} Undo steps: ${await toast()}`); });
      await b.ev('__allmylifeUndo.lib.idle()');
      const now = await see();
      const after = JSON.stringify(now);
      expect(after !== was, `${what} changed nothing: ${was}`);
      test(now);
      for (const [key, word, want] of [['z', 'Undid', was], ['y', 'Redid', after]]) {
        await b.key(key, { ctrl: true });
        await b.waitFor(`!document.querySelector('#toast').hidden && document.querySelector('#toast').textContent.startsWith('${word}')`, 4000).catch(async () => { throw new Error(`${what}, ${word}: the message says “${await toast()}”`); });
        const got = JSON.stringify(await see());
        expect(got === want, `${what}, ${word}: ${got} instead of ${want}`);
      }
      await b.ev('__allmylifeUndo.save()');
      const db = readDb(dir).items;
      for (const id of ids) {
        const [page, disk] = [flat(await item(id)), flat(db[id])].map((x) => JSON.stringify(x));
        expect(page === disk, `${what}: the page holds ${page} but the library ${disk}`);
      }
    };

    // Tags: a new one, one in use keeping its spelling, taken off again.
    await step('Tag', two, async () => {
      await act('tags');
      await b.waitFor(`document.activeElement.id === 'pwTag'`, 2000);
      await b.type('Harmattan');
      await b.key('Enter');
    }, (x) => expect(x.every((i) => i.tags.join() === 'Harmattan'), `tagging gave ${JSON.stringify(x)}`));
    expect(/on all/.test(await text('.pw-tags')), `the tags panel says ${await text('.pw-tags')}`);
    await step('Tag another', ['phporto1'], async () => {
      if (!(await st()).side) await act('tags');
      await b.ev(`(document.querySelector('#pwTag').focus(), 1)`);
      await b.type('harmattan');
      await b.key('Enter');
    }, (x) => expect(x[0].tags.join() === 'Harmattan', `a tag in use lost its spelling: ${JSON.stringify(x)}`));
    await step('Remove a tag', two, async () => {
      if (!(await st()).side) await act('tags');
      await b.click('.pw-side [data-tag-drop="Harmattan"]');
    }, (x) => expect(x.every((i) => !i.tags.length), `removing a tag gave ${JSON.stringify(x)}`));
    await open();

    // Date taken: needs a full day; then the day, on both.
    const typeDate = (y, m, d) => b.ev(`(() => { for (const [k, v] of [['pwy', ${JSON.stringify(y)}], ['pwm', ${JSON.stringify(m)}], ['pwd', ${JSON.stringify(d)}]]) { const x = document.querySelector('.pw-side [name="' + k + '"]'); x.value = v; x.dispatchEvent(new Event('input', { bubbles: true })); x.dispatchEvent(new Event('change', { bubbles: true })); } return 1; })()`);
    await step('Set the date', ['phaccra1', 'phold1'], async () => {
      await act('date');
      await b.waitFor(`document.activeElement.name === 'pwy'`, 2000);
      await b.type('1998');
      expect(/under 1998 in your library, but not on a day/.test(await text('.pw-side [data-part]')) && (await b.ev(`document.querySelector('.pw-side [data-clock]').hidden`)), `a year alone says ${await text('.pw-side')}`);
      await typeDate('1998', '7', '19');
      await b.click('[data-side-ok]');
    }, (x) => expect(x.every((i) => i.taken === '1998-07-19' && i.from === 'you' && i.sure === 1), `setting the date gave ${JSON.stringify(x)}`));
    expect((await seen('phold1')).t.startsWith('1998-07-19') && !(await st()).n.nodate, 'a photo with a date set is still under No date');

    // The place: found by name, on the map, set on both; cleared again.
    await step('Set the place', two, async () => {
      await act('place');
      await b.waitFor(`!!document.querySelector('.pw-map svg.map-svg') && document.activeElement.matches('.pw-side [data-q]')`, 8000).catch(() => { throw new Error('the small map did not open'); });
      expect(await b.ev(`document.querySelector('[data-side-ok]').disabled`), 'Set the place can be pressed with no place chosen');
      await b.type('Lisb');
      await b.waitFor(`/Lisbon/.test((document.querySelector('.pw-side [data-i]') || {}).textContent || '')`, 4000).catch(async () => { throw new Error(`typing Lisb offers ${await text('.pw-places')}`); });
      await b.key('Enter');
      expect(await b.ev(`!!document.querySelector('.pw-map .m-pinned')`), 'the place chosen has no pin on the map');
      await b.key('Enter');
    }, (x) => expect(x.every((i) => /^Lisbon/.test(i.place) && Math.abs(i.lat - 38.7) < 0.2 && Math.abs(i.lon + 9.1) < 0.3), `setting the place gave ${JSON.stringify(x)}`));
    await step('Clear the place', two, async () => {
      await act('place');
      await b.click('[data-clear-place]');
    }, (x) => expect(x.every((i) => !i.place && i.lat == null), `clearing the place gave ${JSON.stringify(x)}`));

    // Albums: made from a selection, added to, moved between, dragged onto, taken out of.
    const albums = () => b.ev(`[...document.querySelectorAll('#photosWin [data-alb]')].map((r) => ({ id: r.dataset.alb, name: r.querySelector('.pw-view span').textContent, n: r.querySelector('small').textContent, style: r.getAttribute('style') }))`);
    const both = (ids) => async () => ({ items: await look(ids), albums: await albums() });
    const named = (x, name) => x.albums.find((a) => a.name === name) || {};
    const typeIn = async (sel, words) => {
      await b.waitFor(`document.activeElement.matches(${JSON.stringify(sel)})`, 2000).catch(() => { throw new Error(`${sel} did not take the keyboard`); });
      await b.type(words);
    };
    await step('New album', two, async () => {
      await act('newalb');
      await typeIn('#pwName', 'Accra');
      await b.click('#modal [type="submit"]');
    }, (x) => expect(named(x, 'Accra').n === '2', `the new album: ${JSON.stringify(x.albums)}`), both(two));
    const accra = (await albums()).find((a) => a.name === 'Accra').id;
    await step('Add to a new album', ['phporto1', 'phshared1'], async () => {
      await act('addalb');
      await typeIn('.pw-pick [data-q]', 'Porto 2022');
      expect(/New album “Porto 2022”/.test(await text('.pw-pick-list')), `a new name offers ${await text('.pw-pick-list')}`);
      await b.key('Enter');
    }, (x) => expect(named(x, 'Porto 2022').n === '2', `adding to a new album: ${JSON.stringify(x.albums)}`), both(['phporto1', 'phshared1']));
    const porto = (await albums()).find((a) => a.name === 'Porto 2022').id;
    await step('Move to an album', ['phaccra1'], async () => {
      await act('movealb');
      await typeIn('.pw-pick [data-q]', 'porto');
      await b.key('Enter');
    }, (x) => expect(x[0].albums.join() === porto, `moving left it in ${x[0].albums}`));
    await step('Drag onto an album', ['phsintra1'], async () => {
      await b.ev(`(__allmylifePhotos.reach('phsintra1'), 1)`);
      await drag('#photosWin [data-pho="phsintra1"]', `#photosWin [data-alb="${accra}"]`);
    }, (x) => expect(x[0].albums.join() === accra, `dragging put it in ${x[0].albums}`));
    await view(`album:${accra}`);
    expect((await shown()).sort().join() === 'phaccra2,phsintra1', `the album shows ${await shown()}`);
    await step('Remove from the album', ['phsintra1'], () => act('outalb'), (x) => expect(!x[0].albums.length, `removing left it in ${x[0].albums}`));
    await view('all');
    // An album itself: renamed in place, put inside another, deleted with its photos.
    await step('Rename an album', [], async () => {
      await b.ev(`(document.querySelector('.pw-nav [data-pw-view="album:${accra}"]').focus(), 1)`);
      await b.key('F2');
      await typeIn('.pw-rename', 'Christmas in Accra');
      await b.key('Enter');
    }, (x) => expect(named({ albums: x }, 'Christmas in Accra').id === accra, `renaming gave ${JSON.stringify(x)}`), albums);
    await step('Put an album inside another', [], () => drag(`#photosWin [data-alb="${porto}"]`, `#photosWin [data-alb="${accra}"]`), () => {}, albums);
    await view(`album:${accra}`);
    expect((await shown()).length === 4, `an album with one inside it shows ${(await shown()).length} of 4`);
    await view('all');
    const inside = ['phaccra1', 'phaccra2', 'phporto1', 'phshared1'];
    await step('Delete an album and its photos', [], async () => {
      await b.ev(`(document.querySelector('.pw-nav [data-pw-view="album:${accra}"]').focus(), 1)`);
      await b.key('Delete');
      await modal('/Delete the album “Christmas in Accra”\\?/', 'deleting an album');
      await b.click('#modal [data-also]');
      await b.click('#modal [data-yes]');
    }, (x) => expect(!x.albums.length && x.items.every((i) => i.deleted), `deleting an album with its photos gave ${JSON.stringify(x)}`), both(inside));
    await b.key('z', { ctrl: true });
    await b.waitFor(`!(__allmylifeUndo.lib.item('phaccra1') || {}).deleted_at`, 4000);

    // Delete: into Recently deleted and out of its memory; Restore puts it back where it was.
    const sintra = async () => ({ items: await look(['phsintra2']), mem: ((await data()).events.find((e) => e.id === 'e46').photos || []).map((p) => p.file).join() });
    const had = (await sintra()).mem;
    await step('Delete a photo', ['phsintra2'], async () => {
      await act('delete');
      await modal('/Delete 1 photo\\?[\\s\\S]*Recently deleted/', 'deleting');
      await b.click('#modal [data-yes]');
    }, (x) => expect(x.items[0].deleted && !/phsintra2/.test(x.mem), `deleting gave ${JSON.stringify(x)}`), sintra);
    await view('deleted');
    expect((await shown()).join() === 'phsintra2', `Recently deleted shows ${await shown()}`);
    await step('Restore a photo', ['phsintra2'], () => act('restore'), (x) => expect(!x.items[0].deleted && x.mem === had, `restoring gave ${JSON.stringify(x)}, the memory had ${had}`), sintra);
    await view('all');

    // A picture added a second ago, not saved yet, can be changed at once.
    await b.ev(`(__allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'e40').photos = [{ id: 'fresh', file: 'phfresh1.jpg', thumb: 'phfresh1.thumb.jpg', w: 4, h: 3 }]; }, 'Add a photo'), 1)`);
    await b.waitFor(`!!__allmylifeUndo.lib.item('phfresh1')`, 4000);
    expect(await b.ev(`__allmylifeUndo.lib.change('Tag it', [['tag', 'phfresh1', 'new', true]])`), `a photo just added could not be tagged: ${await toast()}`);

    // A change on its way when you close the app is waited for and saved; one that ends after the window
    // was closed and opened again leaves the new selection alone.
    await view('all');
    await pick(['phalfama1']);
    const left = await b.ev(`(async () => { const c = __allmylifeUndo.lib.change('Tag late', [['tag', 'phalfama1', 'late', true]]); await new Promise((r) => setTimeout(r, 0)); const ok = await __allmylifePrepareToClose(); const saved = await (await fetch('api/library')).json(); await c; return [ok, saved.tags.some((x) => x[0] === 'phalfama1' && x[1] === 'late')]; })()`);
    expect(left[0] && left[1], `closing during a change: ready ${left[0]}, saved ${left[1]}`);
    await act('delete');
    await modal('/Delete 1 photo/', 'deleting');
    await b.ev(`(document.querySelector('#modal [data-yes]').click(), 1)`);
    await b.ev(`(async () => { await 0; __allmylifePhotos.close(); __allmylifePhotos.open(); __allmylifePhotos.pick(['phporto1']); return 1; })()`);
    await b.waitFor(`!!(__allmylifeUndo.lib.item('phalfama1') || {}).deleted_at`, 4000);
    await sleep(300);
    expect((await st()).sel.join() === 'phporto1', `a delete that ended after the window opened again left ${JSON.stringify((await st()).sel)} selected`);
    // Restored after its memory was edited, it is back in its place.
    await b.ev('__allmylifeUndo.save()');
    const places = () => b.ev(`__allmylifeUndo.live().events.find((e) => e.id === 'e14').items.join()`);
    const was = await places();
    await b.ev(`(__allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'e14').notes = 'Edited meanwhile'; }, 'Edit'), 1)`);
    await sleep(400);
    expect((await places()) === was, `editing a memory moved its deleted picture: ${await places()} instead of ${was}`);
    // A date changed without touching the time keeps the seconds; a day you named stays without its pictures.
    expect(await b.ev(`__allmylifeUndo.lib.change('Clock', [['set', 'phporto1', 'taken', '2022-05-04T09:08:07'], ['set', 'phporto1', 'taken_from', 'exif'], ['set', 'phporto1', 'taken_off', '+01:00']])`), `the clock was not set: ${await toast()}`);
    await pick(['phporto1']);
    await act('date');
    await typeDate('2022', '5', '5');
    await b.click('[data-side-ok]');
    await b.waitFor(`__allmylifeUndo.lib.item('phporto1').taken_from === 'you'`, 4000);
    const clock = await item('phporto1');
    expect(clock.taken === '2022-05-05T09:08:07' && clock.taken_off === '+01:00', `changing only the day gave ${clock.taken}, offset ${clock.taken_off}`);
    await b.ev(`(__allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'igday').title = 'Carnival with everyone'; }, 'Name'), 1)`);
    await sleep(300);
    await pick(['phinsta1', 'phinsta2', 'phvideo1']);
    await act('delete');
    await modal('/Delete/', 'deleting');
    await b.click('#modal [data-yes]');
    await b.waitFor(`!!(__allmylifeUndo.lib.item('phinsta1') || {}).deleted_at`, 4000);
    expect((await data()).events.some((e) => e.id === 'igday' && e.title === 'Carnival with everyone'), 'deleting its pictures took away a day you had named');
    await b.key('z', { ctrl: true });

    // The bar on a narrow window: what doesn't fit is in More, where Delete is.
    await b.setSize(640, 700);
    await pick(two);
    await sleep(200);
    const bar = await b.ev(`(() => { const box = document.querySelector('.pw-acts'); return { over: box.scrollWidth - box.clientWidth, hidden: [...box.querySelectorAll('button')].filter((x) => x.hidden).map((x) => x.dataset.act), more: !box.querySelector('[data-act="more"]').hidden }; })()`);
    expect(bar.over <= 1 && bar.hidden.length && bar.more, `the narrow bar: ${JSON.stringify(bar)}`);
    await b.click('.pw-bar [data-act="more"]');
    const more = await b.ev(`[...document.querySelectorAll('#ctxMenu [data-ctx]')].map((x) => x.dataset.ctx)`);
    const behind = { albums: ['addalb', 'movealb', 'newalb'], details: ['tags', 'date', 'place'] };
    expect(bar.hidden.flatMap((x) => behind[x] || [x]).concat('delete').every((x) => more.includes(x)), `More does not hold what the bar hid (${bar.hidden}): ${more}`);
    await b.key('Escape');
  }, { tweak: seed });
}

// The Photos layer: pictures of no memory put on the timeline, by day.
async function days({ withDemo }) {
  await withDemo('photodays', async (b, dir) => {
    writePictures(dir);
    const { steps, data, item, st, open, pick, act, modal, ready, toast, text, shut } = hands(b);
    await ready();
    // Four pictures of the library only: two on one day, one on another, one with no date.
    const LIBS = ['pxday001', 'pxday002', 'pxday003', 'pxday004'];
    const rec = (id, taken) => ['itemrec', id, { kind: 'photo', origin: 'import', source: null, file: `photos/${id}.jpg`, thumb: `photos/${id}.thumb.jpg`, poster: null, w: 4, h: 3, bytes: 1000, secs: null, caption: null, ikey: null, keys: null, album: null, story: null, time: null, taken, taken_from: taken ? 'exif' : null }];
    writePictures(dir, LIBS);
    const change = async (ops) => expect(await b.ev(`__allmylifeUndo.lib.change('Seed', ${JSON.stringify(ops)})`), `the library took no change: ${await toast()}`);
    await change([rec(LIBS[0], '2021-06-05T10:00:00'), rec(LIBS[1], '2021-06-05T12:00:00'), rec(LIBS[2], '2021-06-20T09:00:00'), rec(LIBS[3], null)]);
    await change([['set', LIBS[0], 'place', 'Tokyo, Japan'], ['set', LIBS[0], 'lat', 35.68], ['set', LIBS[0], 'lon', 139.69]]);
    const DAYS = `__allmylifeUndo.data().events.filter((e) => e.photosDay).map((e) => e.id).sort().join()`;
    const waitDays = (want, when) => b.waitFor(`${DAYS} === '${want}'`, 6000).catch(async () => { throw new Error(`${when}: the Photos layer has [${await b.ev(DAYS)}], not [${want}]`); });
    const back = (key = 'z') => b.key(key, { ctrl: true });
    const [d1, d2] = ['photos-2021-06-05', 'photos-2021-06-20'];

    // Placing makes the layer and its days: one Undo step, which takes both away again.
    await open();
    expect((await st()).n.nomem === 4, `Not in any memory counts ${(await st()).n.nomem}`);
    await pick(LIBS);
    const n = await steps();
    await act('online');
    await waitDays(`${d1},${d2}`, 'placing');
    expect(/Placed 3 photos on 2 days/.test(await toast()) && /1 has no exact day/.test(await toast()), `placing says: ${await toast()}`);
    expect((await steps()) === n + 1, `placing took ${(await steps()) - n} steps`);
    const layer = (await data()).settings.photosLayer;
    expect((await data()).layers.some((l) => l.id === layer && l.name === 'Photos'), 'placing made no Photos layer');
    await back();
    await waitDays('', 'Undo of placing');
    expect(!(await data()).layers.some((l) => l.id === layer) && !(await item(LIBS[0])).on_timeline, 'Undo left the Photos layer or its pictures');
    await back('y');
    await waitDays(`${d1},${d2}`, 'Redo of placing');

    // Setting the date puts the undated one on its day too (the layer is there); Undo takes the day away.
    await pick([LIBS[3]]);
    await act('date');
    await b.waitFor(`document.activeElement.name === 'pwy'`, 2000);
    await b.ev(`(() => { for (const [k, v] of [['pwy', '2019'], ['pwm', '3'], ['pwd', '8']]) { const x = document.querySelector('.pw-side [name="' + k + '"]'); x.value = v; x.dispatchEvent(new Event('input', { bubbles: true })); x.dispatchEvent(new Event('change', { bubbles: true })); } return 1; })()`);
    await b.click('[data-side-ok]');
    await waitDays(`photos-2019-03-08,${d1},${d2}`, 'setting the date');
    await back();
    await waitDays(`${d1},${d2}`, 'Undo of the date');

    // The day holds its pictures, worked out. Named and written on in its own form, it keeps your words
    // when its pictures leave the timeline, and an unnamed one goes with its pictures.
    const shown = (await b.ev('__allmylifeUndo.pics.shown()'))[d1];
    expect(shown.photos.map((p) => p.file).join() === 'pxday001.jpg,pxday002.jpg', `the day shows ${JSON.stringify(shown)}`);
    await b.ev('(__allmylifePhotos.close(), 1)');
    await b.ev(`(__allmylifeDayLayer.show(Date.UTC(2021, 4, 25), Date.UTC(2021, 6, 1)), 1)`);
    await sleep(300);
    const opened = await b.ev(`(() => { const g = document.querySelector('#lanes [data-ev="${d1}"]'); if (!g) return false; g.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return true; })()`);
    expect(opened, 'the day is not on the timeline');
    await b.waitFor(`!document.querySelector('#daySheet').hidden && /Tokyo/.test(document.querySelector('#daySheet').textContent)`, 3000).catch(async () => { throw new Error(`the day's sheet says: ${await text('#daySheet')}`); });
    await b.ev(`(() => { const e = [...document.querySelectorAll('#daySheet button')].find((x) => /^Edit/.test(x.textContent.trim()) || /^Edit/.test(x.getAttribute('aria-label') || '')); e.click(); return 1; })()`);
    await b.waitFor(`!!document.querySelector('.details-form input.title-in') && !!document.querySelector('.details-form [name="notes"]')`, 3000).catch(async () => { throw new Error(`the day's form has no name or notes: ${await text('#popover')}`); });
    await b.click('.details-form [name="title"]');
    await b.type('Shibuya in the rain');
    await b.key('Enter');
    await b.waitFor(`__allmylifeUndo.data().events.some((e) => e.id === '${d1}' && e.title === 'Shibuya in the rain')`, 3000).catch(() => { throw new Error('the day did not take its name'); });
    expect((await item(LIBS[0])).on_timeline && (await item(LIBS[1])).on_timeline, 'naming a day took its pictures off the timeline');
    await shut();
    await open();
    await pick(LIBS.slice(0, 3));
    await act('offline');
    await waitDays(d1, 'taking them off the timeline');
    await back();
    await waitDays(`${d1},${d2}`, 'Undo of taking off');
    // The cover you chose comes back with its day.
    await b.ev(`(__allmylifeUndo.change((d) => { d.events.find((e) => e.id === '${d2}').coverItem = 'pxday003'; }, 'Cover'), 1)`);
    await sleep(300);
    await pick([LIBS[2]]);
    await act('offline');
    await waitDays(d1, 'taking the one with a cover off');
    await back();
    await waitDays(`${d1},${d2}`, 'Undo of taking it off');
    expect(await b.ev(`__allmylifeUndo.live().events.find((e) => e.id === '${d2}').coverItem === 'pxday003'`), 'the day came back without the cover you chose');
    // Deleting a day's only picture takes the day away; Undo brings both back.
    await pick([LIBS[2]]);
    await act('delete');
    await modal('/Delete 1 photo\\?/', 'deleting');
    await b.click('#modal [data-yes]');
    await waitDays(d1, 'deleting the only picture');
    await back();
    await waitDays(`${d1},${d2}`, 'Undo of deleting');
    // Opened again: the same days, no copies.
    await b.ev('__allmylifeUndo.save()');
    await b.reload();
    await b.waitFor(`window.__allmylifeUndo && document.querySelectorAll('#lanes [data-ev]').length > 5`, 10000);
    await ready();
    await sleep(2200); // past the days' own timer
    await waitDays(`${d1},${d2}`, 'opened again');
    // Deleting the layer takes the pictures off the timeline; they stay in the library.
    await b.ev(`(__allmylifeUndo.change((d) => { d.layers = d.layers.filter((l) => l.id !== '${layer}'); d.events = d.events.filter((e) => !e.photosDay); delete d.settings.photosLayer; }, 'Layer gone'), 1)`);
    await sleep(2200);
    expect(!(await b.ev(DAYS)) && (await item(LIBS[0])) && !(await item(LIBS[0])).deleted_at, 'days came back without their layer, or a picture left the library');
    // Pictures still marked from the old layer can be placed again: a new layer is made.
    await open();
    await pick([LIBS[0]]);
    await act('online');
    await b.waitFor(`${DAYS}.includes('${d1}')`, 6000).catch(async () => { throw new Error(`a picture marked from a deleted layer can't be placed: ${await toast()}`); });
  }, { tweak: seed });
}

// Check library, and emptying Recently deleted through the window.
async function emptying({ withDemo, shots }) {
  await withDemo('photoempty', async (b, dir) => {
    writePictures(dir);
    fs.writeFileSync(path.join(dir, 'photos', 'phvideo1.mp4'), 'x');
    const { steps, item, open, pick, act, modal, ready, text, view, shown } = hands(b);
    const file = (n) => path.join(dir, 'photos', n);
    await ready();
    await b.ev('__allmylifeUndo.save()');
    await open();
    const report = async (re, what) => {
      await b.click('[data-pw-check]');
      await b.waitFor(`document.querySelectorAll('#modal .pw-line').length >= 3 || /couldn’t finish/.test(document.querySelector('#modal').textContent)`, 8000);
      const t = (await text('#modal')).replace(/\s+/g, ' ');
      expect(re.test(t), `${what}: ${t}`);
    };
    const n = await steps();
    await report(new RegExp(`All ${TOTAL} photos and videos have their files.*Every memory finds.*No leftover files`), 'Check library on a whole library');
    await b.key('Escape');
    fs.rmSync(file('phporto1.jpg'));
    fs.writeFileSync(file('phleft001.jpg'), 'left over');
    await report(/1 file is missing.*Porto with Mum and Dad.*phporto1\.jpg.*1 file isn’t used anywhere.*phleft001\.jpg/, 'Check library with a missing and a leftover file');
    if (shots) await b.shot(path.join(shots, 'photos-08-check.png'));
    expect(fs.existsSync(file('phleft001.jpg')) && (await steps()) === n, 'Check library changed something');
    await b.key('Escape');

    // Deleted, then emptied: the Undo step still names it, so it stays and the window says why.
    await pick(['phold1']);
    await act('delete');
    await modal('/Delete 1 photo\\?/', 'deleting');
    await b.click('#modal [data-yes]');
    await b.waitFor(`!!(__allmylifeUndo.lib.item('phold1') || {}).deleted_at`, 4000);
    await view('deleted');
    await b.click('[data-pw-empty-bin]');
    await modal('/Delete 1 photo for good\\?[\\s\\S]*can’t be undone/', 'emptying');
    await b.key('Escape');
    await sleep(200);
    expect((await shown()).join() === 'phold1' && fs.existsSync(file('phold1.jpg')), 'Esc emptied it anyway');
    await b.click('[data-pw-empty-bin]');
    await modal('/for good\\?/', 'emptying');
    await b.click('#modal [data-yes]');
    await modal('/Nothing was deleted yet[\\s\\S]*Undo history or a daily copy/', 'emptying what an Undo step needs');
    expect(fs.existsSync(file('phold1.jpg')), 'a file an Undo step needs was removed');
    await b.key('Escape');
    // With no step and no daily copy left that names it, it goes for good; one still in use never does.
    await b.ev('__allmylifeUndo.save()');
    const post = (ids) => b.ev(`fetch('api/library/empty', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: ${JSON.stringify(JSON.stringify({ ids }))} }).then(async (r) => [r.status, await r.text()])`);
    expect((await post(['../x']))[0] === 400 && (await post([]))[0] === 400, 'emptying took something that is not a list of pictures');
    const copies = path.join(dir, 'backups');
    // (On a busy PC the Undo history of the save above can be written just after it was taken away here, and then rightly
    // keeps the picture: taken away and asked once more.)
    let code, body, r;
    for (let i = 0; i < 4; i++) {
      fs.rmSync(path.join(dir, 'undo-history.json'), { force: true });
      for (const f of fs.existsSync(copies) ? fs.readdirSync(copies) : []) if (/^(allmylife-|library-)/.test(f)) fs.rmSync(path.join(copies, f));
      [code, body] = await post(['phold1', 'phsintra1']);
      r = code === 200 ? JSON.parse(body) : {};
      if (code !== 200 || r.removed.length || !fs.existsSync(path.join(dir, 'undo-history.json'))) break;
      await sleep(1000);
    }
    expect(code === 200 && r.removed.join() === 'phold1' && r.kept.length === 1 && r.kept[0].id === 'phsintra1', `emptying answered ${code} ${body}`);
    expect(!fs.existsSync(file('phold1.jpg')) && !fs.existsSync(file('phold1.thumb.jpg')) && fs.existsSync(file('phsintra1.jpg')), 'emptying removed the wrong files');
    await b.ev('__allmylifeUndo.lib.load(false)');
    expect((await item('phold1')).state === 'gone', 'the emptied picture is not marked gone');
  }, { tweak: seed });
}

// 20,000 pictures: the window draws only what is on screen, and stays quick.
async function speed({ withDemo }) {
  const N = Number(process.env.AML_PHOTOS) || 20000;
  await withDemo('photospeed', async (b) => {
    const { st, ready, open, pick, toast } = hands(b);
    await ready();
    const gap = Math.round((20 * 365 * 864e5) / N);
    for (let from = 0; from < N; from += 5000) {
      const ok = await b.ev(`(() => { const ops = []; for (let i = ${from}; i < ${Math.min(N, from + 5000)}; i++) { const id = 'pq' + (1000000 + i); const [w, h] = [[4, 3], [3, 4], [16, 9], [1, 1]][i % 4]; ops.push(['itemrec', id, { kind: 'photo', origin: 'import', source: null, file: 'photos/' + id + '.jpg', thumb: 'photos/' + id + '.thumb.jpg', poster: null, w, h, bytes: 1000, secs: null, caption: null, ikey: null, keys: null, album: null, story: null, time: null, taken: new Date(Date.UTC(2004, 0, 1) + i * ${gap}).toISOString().slice(0, 19), taken_from: 'exif' }]); } return __allmylifeUndo.lib.change('Many', ops); })()`);
      expect(ok, `the library took no pictures: ${await toast()}`);
      await b.ev('__allmylifeUndo.save()');
    }
    await open();
    await sleep(400);
    const s = await st();
    expect(s.shown.length === N && s.tiles < 150, `the window drew ${s.tiles} tiles of ${s.shown.length}`);
    const t = await b.ev('(__allmylifePhotos.timeRender(), __allmylifePhotos.timeRender())');
    let scroll = 0;
    for (let i = 1; i <= 8; i++) scroll = Math.max(scroll, await b.ev(`__allmylifePhotos.timeScroll(${Math.round((s.height * i) / 9)})`));
    const find = (q) => b.ev(`(() => { const t0 = performance.now(); const f = document.querySelector('[data-pw-q]'); f.value = '${q}'; f.dispatchEvent(new Event('input', { bubbles: true })); return new Promise((r) => { const w = () => (__allmylifePhotos.state().shown.length ${q ? '<' : '==='} ${N} ? r(performance.now() - t0 - 150) : setTimeout(w, 5)); w(); }); })()`);
    const q = await find('march 2011');
    await find('');
    // One change to 2,000 pictures.
    await pick((await st()).shown.slice(0, 2000));
    const big = await b.ev(`(async () => { const t0 = performance.now(); await __allmylifeUndo.lib.change('Tag', __allmylifePhotos.state().sel.map((id) => ['tag', id, 'trip', true])); return performance.now() - t0; })()`);
    console.log(`    photospeed: ${N} pictures: index ${Math.round(t.index)} ms, draw ${Math.round(t.draw)} ms, scroll ${Math.round(scroll)} ms, find ${Math.round(q)} ms, tag 2,000 ${Math.round(big)} ms`);
    // Choosing from the library for a memory.
    await b.ev(`(__allmylifePhotos.close(), __allmylifeUndo.edit('e43'), 1)`);
    const timed = (js, ready) => b.ev(`(async () => { const t0 = performance.now(); ${js}; while (!(${ready})) await new Promise((r) => setTimeout(r, 5)); document.querySelector('[data-pl-grid]').getBoundingClientRect(); return performance.now() - t0; })()`);
    await b.click('#popover [data-extra="photos"]:not([hidden]) [data-add], #popover [data-reveal="photos"]');
    const choose = await timed(`[...document.querySelectorAll('#ctxMenu button')][1].click()`, `document.querySelectorAll('[data-pl]').length === 240`);
    const chooseFind = await timed(`document.querySelector('[data-pl-q]').value = 'march 2011'; document.querySelector('[data-pl-q]').dispatchEvent(new Event('input', { bubbles: true }))`, `/^\\d{1,3} photos/.test(document.querySelector('[data-pl-n]').textContent)`);
    console.log(`    photospeed: choosing from them: open ${Math.round(choose)} ms, find ${Math.round(chooseFind)} ms`);
    if (N <= 20000) expect(choose < 700 && chooseFind < 700, 'choosing from the library is slow with 20,000 pictures (see the line above)');
    if (N <= 20000) expect(t.index < 400 && t.draw < 120 && scroll < 40 && q < 600 && big < 2500, 'Your photos is slow with 20,000 pictures (see the line above)');
  }, { allowErrors: true }); // the pictures' files aren't there
}

// What the import engine hands over: an import's own view and name, its files' addresses, and no Import
// button before there is something for it to open.
async function imported({ withDemo, shots }) {
  const engine = `window.LLLibImport = { imports: async () => [{ id: 'ab12', created: '2026-12-20T10:00:00.000Z', state: 'done', sources: ['Old camera', 'Phone'] }] }, 1`;
  await withDemo('photoimported', async (b) => {
    const { data, st, open, ready, toast, unfold } = hands(b);
    await ready();
    await b.ev(engine);
    const rec = (id, file, thumb, origin) => ['itemrec', id, { kind: 'photo', origin, source: null, file, thumb, poster: null, w: 4, h: 3, bytes: 1000, secs: null, caption: null, ikey: null, keys: null, album: null, story: null, time: null, taken: '2021-06-05T10:00:00', taken_from: 'exif' }];
    const ops = [
      rec('Limport000000001', 'pv/Été #1/100% & more.JPG', 'pv/.allmylife/thumbs/aa/Limport000000001.jpg', 'import:ab12'),
      rec('Limport000000002', 'pv/Été #1/b.jpg', null, 'import:ab12'),
      rec('pximport3', 'photos/pximport3.jpg', 'photos/pximport3.thumb.jpg', 'memory'),
    ];
    expect(await b.ev(`__allmylifeUndo.lib.change('Seed', ${JSON.stringify(ops)})`), `the library took no change: ${await toast()}`);
    await open();
    await unfold();
    const row = `(document.querySelector('[data-pw-view="imp:ab12"]') || {}).textContent`;
    await b.waitFor(`/^From Old camera and 1 more\\s*2$/.test(${row} || '')`, 4000).catch(async () => { throw new Error(`an import with no albums shows as ${await b.ev(row)}`); });
    expect(await b.ev(`document.querySelector('[data-pw-import]').hidden`), 'Import shows with nothing for it to open');
    await b.ev(`LLPhotos.showImport('ab12'), 1`);
    expect((await st()).shown.slice().sort().join() === 'Limport000000001,Limport000000002', `the import's view shows ${(await st()).shown}`);
    const srcs = await b.ev(`(window.__srcs = [], new MutationObserver((l) => l.forEach((m) => m.addedNodes.forEach((n) => n.querySelectorAll && n.querySelectorAll('img').forEach((i) => __srcs.push(i.getAttribute('src')))))).observe(document.querySelector('[data-pw-canvas]'), { childList: true, subtree: true }), document.querySelector('[data-pw-view="all"]').click(), document.querySelector('[data-pw-view="imp:ab12"]').click(), new Promise((r) => setTimeout(() => r(__srcs), 300)))`);
    for (const want of ['pv/.allmylife/thumbs/aa/Limport000000001.jpg', 'pv/%C3%89t%C3%A9%20%231/b.jpg']) expect(srcs.includes(want), `the grid asks for ${JSON.stringify(srcs)}, not ${want}`);
    if (shots) await b.shot(path.join(shots, 'photos-imported.png'));
    // Its file can't be reached: the viewer says what may be wrong.
    await b.waitFor(`!!document.querySelector('[data-pho="Limport000000002"]')`, 3000);
    await b.click('[data-pho="Limport000000002"]');
    await b.waitFor(`!document.querySelector('#lbErr').hidden && /drive that isn’t plugged in/.test(document.querySelector('#lbErr').textContent)`, 5000).catch(async () => { throw new Error(`the viewer says ${await b.ev(`document.querySelector('#lbErr').textContent`)}`); });
    if (shots) await b.shot(path.join(shots, 'photos-imported-away.png'));
    expect((await data()).events.length > 0, 'the timeline is gone');
  }, { allowErrors: true }); // the pictures' files aren't there
  await withDemo('photoimported-empty', async (b) => {
    await b.ev(engine);
    await b.ev(`__allmylifePhotos.open(), 1`);
    await b.waitFor(`/No photos yet/.test(document.querySelector('#photosWin').textContent)`, 4000);
    expect(!(await b.ev(`!!document.querySelector('[data-pw-empty] [data-pw-import]')`)), 'the empty window offers an Import button that does nothing');
  });
}

// A library picture of its own, for the checks below.
const itemrec = (id, taken, more = {}) => ['itemrec', id, { kind: 'photo', origin: 'import', source: null, file: `photos/${id}.jpg`, thumb: `photos/${id}.thumb.jpg`, poster: null, w: 4, h: 3, bytes: 1000, secs: null, caption: null, ikey: null, keys: null, album: null, story: null, time: null, taken, taken_from: taken ? 'exif' : null, ...more }];
const search = async (b, q) => {
  await b.ev(`(() => { const f = document.querySelector('[data-pw-q]'); f.value = ${JSON.stringify(q)}; f.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
  await sleep(300);
};

// Only a year, or a year and month, known: under that year, never on a day. And a city finds its parts.
async function dates({ withDemo, shots }) {
  await withDemo('photodates', async (b, dir) => {
    writePictures(dir);
    const { readDb } = require('./library-db.cjs');
    const { st, steps, data, item, seen, shown, text, open, pick, act, menu, ready, view, toast } = hands(b);
    await ready();
    const [A, B2, C, D] = ['pxyear01', 'pxyear02', 'pxyear03', 'pxyear04'];
    writePictures(dir, [A, B2, C, D]);
    expect(await b.ev(`__allmylifeUndo.lib.change('Seed', ${JSON.stringify([itemrec(A, null), itemrec(B2, null), itemrec(C, '1988-07-20T10:00:00'), itemrec(D, '1988-03-02T10:00:00')])})`), `the library took no pictures: ${await toast()}`);
    await open();
    await b.ev(`(__allmylifePhotos.pick(['${C}']), 1)`);
    await act('online');
    await b.waitFor(`__allmylifeUndo.data().events.some((e) => e.id === 'photos-1988-07-20')`, 6000);
    const type = async (y, m, d) => {
      await b.waitFor(`!!document.querySelector('.pw-side [name="pwy"]')`, 2000);
      await b.ev(`(() => { for (const [k, v] of [['pwy', '${y}'], ['pwm', '${m}'], ['pwd', '${d}']]) { const x = document.querySelector('.pw-side [name="' + k + '"]'); x.value = v; x.dispatchEvent(new Event('input', { bubbles: true })); x.dispatchEvent(new Event('change', { bubbles: true })); } return 1; })()`);
    };
    const set = async (ids, y, m, d) => {
      const n = await steps();
      await pick(ids);
      if ((await st()).side !== 'date') await act('date');
      await type(y, m, d);
      await b.click('[data-side-ok]');
      await b.waitFor(`__allmylifeUndo.steps().past === ${n + 1}`, 5000).catch(async () => { throw new Error(`setting ${y}-${m}-${d} made ${(await steps()) - n} steps: ${await text('.pw-side .pw-err')} ${await toast()}`); });
      await b.ev('__allmylifeUndo.lib.idle()');
    };

    // A month with no year is refused, and says why.
    await pick([A]);
    await act('date');
    expect(/Only know the year\? That’s enough\./.test(await text('.pw-side')), `the date panel says ${await text('.pw-side')}`);
    await b.click('[data-side-ok]');
    expect(/year/.test(await text('.pw-side .pw-err')), `an empty date says ${await text('.pw-side .pw-err')}`);

    await set([A], '1988', '', '');
    let it = await item(A);
    expect(it.taken_ym === '1988' && !it.taken && it.taken_from === 'you', `a year alone gave ${JSON.stringify(it)}`);
    expect(/1988/.test(await toast()), `a year alone says ${await toast()}`);
    expect((await st()).sel.join() === A && !(await st()).side, `after Set date ${JSON.stringify((await st()).sel)} is picked`);
    await set([B2], '1988', '7', '');
    expect((await item(B2)).taken_ym === '1988-07', `a year and month gave ${(await item(B2)).taken_ym}`);
    await b.ev('__allmylifeUndo.save()');
    const db = readDb(dir).items;
    expect(db[A].taken_ym === '1988' && db[B2].taken_ym === '1988-07' && !db[A].taken, `the library on disk holds ${JSON.stringify([db[A].taken_ym, db[B2].taken_ym, db[A].taken])}`);
    await b.key('z', { ctrl: true });
    await b.waitFor(`!__allmylifeUndo.lib.item('${B2}').taken_ym`, 4000).catch(() => { throw new Error('Undo kept the year and month'); });
    await b.key('y', { ctrl: true });
    await b.waitFor(`__allmylifeUndo.lib.item('${B2}').taken_ym === '1988-07'`, 4000).catch(() => { throw new Error('Redo did not set the year and month again'); });

    // Its place in the list: under 1988 and July 1988; the ones with no month have a heading of their own.
    await pick([]);
    await b.ev(`(__allmylifePhotos.reach('${B2}'), 1)`);
    await sleep(200);
    const heads = await b.ev(`[...document.querySelectorAll('#photosWin .pw-year, #photosWin .pw-month')].map((x) => [Math.round(x.getBoundingClientRect().top), x.textContent.trim()]).sort((p, q) => p[0] - q[0]).map((x) => x[1]).join(' | ')`);
    expect(/1988[^|]*\| July[^|]*\| March[^|]*\| Month not known/.test(heads), `the headings are ${heads}`);
    if (shots) await b.shot(path.join(shots, 'photos-dates.png'));
    const four = (await shown()).filter((x) => /^pxyear/.test(x));
    expect(four.join() === [C, B2, D, A].join() || four.join() === [B2, C, D, A].join(), `newest first they are ${four}`);
    await view('nodate');
    expect((await shown()).join() === 'phold1', `No date yet shows ${await shown()}`);
    await view('all');
    for (const [q, want] of [['1988', [A, B2, C, D]], ['July 1988', [B2, C]], ['jul', [B2, C]], ['1980s', [A, B2, C, D]], ['March 1988', [D]]]) {
      await search(b, q);
      const got = (await shown()).filter((x) => /^pxyear/.test(x)).sort().join();
      expect(got === want.join(), `searching “${q}” finds ${got}, not ${want}`);
    }
    await search(b, '');

    // Never a day of its own: not on the timeline, and the button says why in view.
    await pick([A]);
    await menu();
    expect(/needs an exact day/.test(await text('#ctxMenu [data-ctx="online"]')) && (await b.ev(`document.querySelector('#ctxMenu [data-ctx="online"]').disabled`)), `Place on timeline says “${await text('#ctxMenu [data-ctx="online"]')}”`);
    await b.key('Escape');
    await b.setSize(1400, 900);
    expect(!(await data()).events.some((e) => e.photosDay && e.start === '1988-01-01'), 'a year alone made a day on the timeline');
    // One on its day, set to its year only: it leaves the day, and the message says so. Undo puts it back.
    await set([C], '1988', '', '');
    expect(/isn’t on a day of your timeline any more/.test(await toast()), `a year for one on its day says ${await toast()}`);
    await b.waitFor(`!__allmylifeUndo.data().events.some((e) => e.photosDay)`, 6000).catch(() => { throw new Error('the day stayed with only a year known'); });
    expect((await seen(C)).day === null || (await seen(C)).day === undefined, 'it still counts as on a day');
    await b.key('z', { ctrl: true });
    await b.waitFor(`__allmylifeUndo.data().events.some((e) => e.id === 'photos-1988-07-20')`, 6000).catch(() => { throw new Error('Undo did not bring the day back'); });
    // A year set while an Undo that brings the full date back is still on its way: one of the two holds, never both.
    await set([D], '1989', '', '');
    await pick([D]);
    await act('date');
    await type('1990', '', '');
    await b.ev(`(__allmylifeUndo.undo(), document.querySelector('[data-side-ok]').click(), 1)`);
    await b.ev('__allmylifeUndo.lib.idle()');
    await sleep(500);
    it = await item(D);
    expect(!(it.taken && it.taken_ym), `an Undo and a year at once left ${it.taken} and ${it.taken_ym}`);
    if ((await st()).side) await b.key('Escape');
    // A full date again clears the year alone.
    await set([A], '1988', '5', '6');
    it = await item(A);
    expect(it.taken === '1988-05-06' && !it.taken_ym, `a full date after a year alone gave ${it.taken} / ${it.taken_ym}`);
    // The panel starts with what is known.
    await pick([B2]);
    await act('date');
    await b.waitFor(`!!document.querySelector('.pw-side [name="pwy"]')`, 2000);
    expect((await b.ev(`['pwy', 'pwm', 'pwd'].map((k) => document.querySelector('.pw-side [name="' + k + '"]').value).join('-')`)).replace(/-0?$/, '-') === '1988-7-', `the panel starts with ${await b.ev(`['pwy', 'pwm', 'pwd'].map((k) => document.querySelector('.pw-side [name="' + k + '"]').value).join('-')`)}`);
    await b.key('Escape');
    // A memory made from one takes the year and month, not an invented day.
    await pick([B2]);
    await act('newmem');
    await b.waitFor(`!document.querySelector('#popover').hidden && !!document.querySelector('#popover form.ev-form')`, 3000);
    await b.type('Summer of 88');
    await b.key('Enter');
    await b.waitFor(`__allmylifeUndo.data().events.some((e) => e.title === 'Summer of 88')`, 4000);
    const mem = (await data()).events.find((e) => e.title === 'Summer of 88');
    expect(mem.start === '1988-07' && (!mem.end || mem.end === '1988-07'), `the memory is ${mem.start} to ${mem.end}`);
  }, { tweak: seed });

  // Alfama and Belém are in Lisbon; Cascais and Amadora are towns of their own.
  await withDemo('photocity', async (b, dir) => {
    const { shown, text, open, ready, view, seen, toast } = hands(b);
    await ready();
    const at = { pxalfama: ['Alfama, Portugal', 38.71, -9.13], pxbelem1: ['Belém, Portugal', 38.7, -9.2], pxlisbon: ['Lisbon, Portugal', 38.72, -9.13], pxcascai: ['Cascais, Portugal', 38.7, -9.42], pxamador: ['Amadora, Portugal', 38.75, -9.23], pxmontre: ['Montreuil, France', 48.86, 2.44], pxzhongs: ['Zhongshan, China', 22.52, 113.38], pxbelem2: ['Belém, Brazil', -1.46, -48.5] };
    writePictures(dir, Object.keys(at));
    const ops = Object.keys(at).map((id, i) => itemrec(id, `2024-05-0${i + 1}T10:00:00`));
    const sets = Object.entries(at).flatMap(([id, [place, lat, lon]]) => [['set', id, 'place', place], ['set', id, 'lat', lat], ['set', id, 'lon', lon]]);
    expect(await b.ev(`(async () => (await __allmylifeUndo.lib.change('Seed', ${JSON.stringify(ops)})) && __allmylifeUndo.lib.change('Places', ${JSON.stringify(sets)}))()`), `the library took no places: ${await toast()}`);
    await open();
    await b.waitFor(`__allmylifePhotos.item('pxalfama').city === 'Lisbon, Portugal'`, 5000).catch(async () => { throw new Error(`Alfama is in “${(await seen('pxalfama')).city}”`); });
    for (const [q, want] of [['lisbon 2024', 'pxalfama,pxbelem1,pxlisbon'], ['alfama', 'pxalfama'], ['cascais', 'pxcascai'], ['amadora', 'pxamador'], ['paris', '']]) {
      await search(b, q);
      const got = (await shown()).filter((x) => at[x]).sort().join();
      expect(got === want, `searching “${q}” finds [${got}], not [${want}]`);
    }
    expect(!(await seen('pxzhongs')).city, `Zhongshan is in “${(await seen('pxzhongs')).city}”`);
    expect(!(await seen('pxbelem2')).city, 'Belém in Brazil was put in Lisbon');
    await search(b, '');
    await view('places');
    // (Only the places on screen are drawn: read from the top to the bottom.)
    const groups = await b.ev(`(async () => {
      const seen = new Set();
      const read = () => document.querySelectorAll('#photosWin .pw-month').forEach((x) => seen.add(x.textContent.replace(/\\s+/g, ' ').trim()));
      let el = document.querySelector('#photosWin .pw-month');
      while (el && !(el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
      for (let y = 0; ; y += 200) {
        if (el) el.scrollTop = y;
        await new Promise((r) => setTimeout(r, 120));
        read();
        if (!el || el.scrollTop + el.clientHeight >= el.scrollHeight - 1) {
          if (el) el.scrollTop = 0;
          await new Promise((r) => setTimeout(r, 200));
          return [...seen].join(' | ');
        }
      }
    })()`);
    expect(/Lisbon, Portugal ?\d+[^|]*Alfama/.test(groups) && /Cascais, Portugal/.test(groups) && !/\| Alfama, Portugal|^Alfama, Portugal/.test(groups), `Places has ${groups}`);
    if (shots) await b.shot(path.join(shots, 'photos-places.png'));
    expect(/Alfama/.test(await text('#photosWin')), 'the part of the city is not told');
  }, { tweak: seed });
}

// The big view, the questions before deleting, the pickers and the small ways out.
async function fixes({ withDemo, shots }) {
  await withDemo('photofixes', async (b, dir) => {
    writePictures(dir);
    const { st, steps, item, shown, text, tile, onTile, open, pick, act, modal, ready, view, toast } = hands(b);
    await ready();
    await b.ev(`window.LLLibImport = Object.assign(window.LLLibImport || {}, { imports: async () => [{ id: 'ab12', created: '2026-12-20T10:00:00.000Z', state: 'done', sources: ['Old camera'] }] }), window.__asked = [], window.LLImportDrawer = Object.assign(window.LLImportDrawer || {}, { ready: () => true, details: (id) => __asked.push('details ' + id), askRemove: (id) => __asked.push('remove ' + id) }), 1`);
    const X = ['pxone001', 'pxone002', 'pxone003'];
    writePictures(dir, X);
    fs.writeFileSync(path.join(dir, 'photos', 'pxone003.jpg'), 'not a picture at all');
    const albs = Array.from({ length: 230 }, (_, i) => ['albumrec', `alb${String(i).padStart(5, '0')}`, { parent: null, name: i === 229 ? 'Zoo' : `Zoo trip ${String(i).padStart(3, '0')}`, kind: 'you', import: null, deleted: null }]);
    const ops = [...X.map((id, i) => itemrec(id, `2021-06-0${i + 1}T10:00:00`, { origin: 'import:ab12' })), ...albs];
    expect(await b.ev(`__allmylifeUndo.lib.change('Seed', ${JSON.stringify(ops)})`), `the library took no change: ${await toast()}`);
    expect(await b.ev(`__allmylifeUndo.lib.change('Album', [['album', '${X[0]}', 'alb00229', true], ['album', '${X[1]}', 'alb00229', true]])`), `no album: ${await toast()}`);
    await b.ev('__allmylifeUndo.save()');

    // 1. The keyboard starts on the first photo, in view, and its ring shows.
    await open();
    await sleep(150);
    const s0 = await st();
    expect(s0.at === s0.shown[0] && (await b.ev(`document.querySelector('[data-pw-list]').matches('.keys:focus') && document.querySelector('[data-pw-list]').getAttribute('aria-activedescendant') === 'pw-${s0.shown[0]}'`)), `on opening the keyboard is on ${s0.at}`);

    // 2. The big view: title, place in the list, album and file name; nothing cut off at any size.
    await onTile(X[1]);
    await b.waitFor(`!document.querySelector('#lightbox').hidden && document.querySelector('#lbImg').naturalWidth > 0`, 4000);
    expect(/Zoo/.test(await text('#lbCap')) && !/^\s*Photos\b/.test(await text('#lbCap')) && / of \d+/.test(await text('#lbCap')), `the big view says ${await text('#lbCap')}`);
    const whole = async (when) => {
      const r = await b.ev(`(() => { const out = []; for (const x of document.querySelectorAll('#lbImg, #lbCap, #lbCap button, #lbCap b, #lightbox .lb-close, #lightbox .lb-side:not([hidden])')) { if (!x.offsetParent && getComputedStyle(x).position !== 'fixed') continue; const q = x.getBoundingClientRect(); if (q.width < 2 || q.left < -1 || q.top < -1 || q.right > innerWidth + 1 || q.bottom > innerHeight + 1) out.push((x.id || x.className || x.tagName) + ' ' + [q.left, q.top, q.right, q.bottom].map(Math.round)); } const [i, c] = [document.querySelector('#lbImg').getBoundingClientRect(), document.querySelector('#lbCap').getBoundingClientRect()]; if (i.bottom > c.top + 1) out.push('the picture lies over its words'); return out; })()`);
      expect(!r.length, `${when}, cut off: ${r.join('; ')}`);
    };
    for (const [w, h] of [[1400, 900], [900, 700], [660, 600], [1000, 520]]) {
      await b.setSize(w, h);
      await sleep(200);
      await whole(`at ${w}x${h}`);
    }
    // …with a panel beside it, and its actions about this photo only.
    await b.setSize(1384, 861);
    await b.click('#lbCap [data-act="more"]');
    await b.click('#ctxMenu [data-ctx="tags"]');
    await b.waitFor(`document.activeElement.id === 'pwTag'`, 2000);
    await b.type('zebra');
    await b.key('Enter');
    await b.waitFor(`__allmylifeUndo.lib.item('${X[1]}').tags.has ? __allmylifeUndo.lib.item('${X[1]}').tags.has('zebra') : [...__allmylifeUndo.lib.item('${X[1]}').tags].includes('zebra')`, 4000).catch(() => { throw new Error('the big view did not tag its photo'); });
    await b.waitFor(`/#zebra/.test(document.querySelector('#lbCap').textContent)`, 3000).catch(async () => { throw new Error(`the caption did not take the tag: ${await text('#lbCap')}`); });
    await whole('with the tags panel');
    if (shots) await b.shot(path.join(shots, 'photos-big-tags.png'));
    await b.key('Escape');
    expect(!(await st()).side && (await b.ev(`!document.querySelector('#lightbox').hidden`)), 'Esc closed the big view, not its panel');
    // Delete there: asks, moves on to the next, and Undo brings it back into the list.
    const before = (await text('#lbCap')).match(/of (\d+)/)[1];
    await b.click('#lbCap [data-act="more"]');
    await b.click('#ctxMenu [data-ctx="delete"]');
    await modal('/Delete 1 photo\\?/', 'deleting in the big view');
    await b.click('#modal [data-yes]');
    await b.waitFor(`new RegExp('of ${before - 1}').test(document.querySelector('#lbCap').textContent) && __allmylifePhotos.state().one !== '${X[1]}'`, 4000).catch(async () => { throw new Error(`after deleting, the big view says ${await text('#lbCap')}`); });
    await b.key('z', { ctrl: true });
    await b.waitFor(`new RegExp('of ${before}').test(document.querySelector('#lbCap').textContent)`, 4000).catch(async () => { throw new Error(`Undo in the big view says ${await text('#lbCap')}`); });
    await b.key('Escape');
    await b.setSize(1400, 900);

    // One changed in the big view, the last of its list, leaves what is picked in the grid alone.
    await pick(['phaccra1']);
    await view('nodate');
    await b.ev(`(document.querySelector('[data-pw-list]').focus(), 1)`);
    await b.key('Home');
    await b.key('Enter');
    await b.waitFor(`!document.querySelector('#lightbox').hidden`, 2000);
    await b.key('Delete');
    await modal('/Delete 1 photo\\?/', 'deleting the last of a list');
    await b.click('#modal [data-yes]');
    await b.waitFor(`document.querySelector('#lightbox').hidden`, 4000).catch(() => { throw new Error('the big view stayed with nothing to show'); });
    await sleep(200);
    expect((await st()).sel.join() === 'phaccra1', `deleting in the big view left ${JSON.stringify((await st()).sel)} picked`);
    await b.key('z', { ctrl: true });
    await b.waitFor(`!__allmylifeUndo.lib.item('phold1').deleted_at`, 4000);
    await view('all');

    // 3. Photos picked and out of sight are counted before they are deleted.
    await view('album:alb00229');
    expect((await shown()).sort().join() === `${X[0]},${X[1]}`, `the album shows ${await shown()}`);
    await pick([X[0], 'phsintra2', 'phaccra1']);
    await act('delete');
    await modal('/Delete 3 photos\\?[\\s\\S]*2 of them aren’t in this album, so you can’t see them here/', 'deleting with some out of sight');
    await b.key('Escape');
    // The same photo picked while a search hides it.
    await view('all');
    await pick([X[0]]);
    await search(b, 'porto');
    await act('delete');
    await modal('/It doesn’t match your search/', 'deleting one a search hides');
    await b.click('#modal [data-yes]');
    await b.waitFor(`!!__allmylifeUndo.lib.item('${X[0]}').deleted_at`, 4000);
    await search(b, '');

    // 3b. Emptying with a search on says that it takes the hidden ones too.
    await view('deleted');
    await search(b, 'zzz');
    await b.click('[data-pw-empty-bin]');
    await modal('/It doesn’t match your search[\\s\\S]*can’t be undone/', 'emptying with a search on');
    await b.click('#modal [data-no]');
    await search(b, '');

    // 4. Recently deleted: restoring needs no selecting; emptying starts on Cancel and is away from Select all.
    await view('deleted');
    await b.click('[data-pw-empty-bin]');
    await modal('/for good\\?[\\s\\S]*can’t be undone/', 'emptying');
    expect(await b.ev(`document.activeElement.matches('#modal [data-no], #modal [data-close]') || /Cancel/.test(document.activeElement.textContent)`), `emptying starts on “${await b.ev('document.activeElement.textContent')}”`);
    await b.click(await b.ev(`document.activeElement.matches('[data-no]')`) ? '#modal [data-no]' : '#modal [data-yes]'); // (Enter)
    await sleep(200);
    expect((await shown()).join() === X[0] && !(await b.ev(`!document.querySelector('#modal').hidden`)), 'Enter on the question emptied it');
    const gap = await b.ev(`(() => { const [a, z] = ['[data-pw-empty-bin]', '[data-pw-restore]'].map((x) => document.querySelector(x).getBoundingClientRect()); return z.left - a.right; })()`);
    expect(gap > 60, `emptying is ${Math.round(gap)} px from Restore all`);
    if (shots) await b.shot(path.join(shots, 'photos-deleted.png'));
    await b.click('[data-pw-restore]');
    await b.waitFor(`!__allmylifeUndo.lib.item('${X[0]}').deleted_at`, 4000).catch(() => { throw new Error('Restore all restored nothing'); });

    // 5. A list with no match says how many the whole library has.
    await view('album:alb00229');
    await search(b, 'accra');
    expect(/Search all photos \(2 found\)/.test(await text('[data-pw-empty]')), `an empty search in an album says ${await text('[data-pw-empty]')}`);
    await b.click('[data-pw-empty] [data-pw-view="all"]');
    expect((await st()).view === 'all' && (await shown()).sort().join() === 'phaccra1,phaccra2', `Search all photos shows ${await shown()}`);
    await search(b, '');

    // 6. The import's own line: the same menu as an album.
    await b.ev(`(() => { const x = document.querySelector('[data-pw-moreviews]'); if (x.getAttribute('aria-expanded') !== 'true') x.click(); return 1; })()`);
    await b.click('[data-imp="ab12"] [data-imp-more]');
    expect(/Import details/.test(await text('#ctxMenu')) && /Remove this import…/.test(await text('#ctxMenu')), `an import's menu has ${await text('#ctxMenu')}`);
    await b.ev(`([...document.querySelectorAll('#ctxMenu button')].find((x) => /Import details/.test(x.textContent)).click(), 1)`);
    await b.ev(`(document.querySelector('[data-imp="ab12"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 90, clientY: 400 })), 1)`);
    await b.ev(`([...document.querySelectorAll('#ctxMenu button')].find((x) => /Remove this import/.test(x.textContent)).click(), 1)`);
    expect((await b.ev('__asked.join()')) === 'details ab12,remove ab12', `the import's menu asked for ${await b.ev('__asked.join()')}`);

    // 7. The album picker: the exact name first, and the rest behind Show more.
    await pick([X[2]]);
    await act('addalb');
    await b.waitFor(`document.activeElement.matches('.pw-pick [data-q]')`, 2000);
    expect(/200 of 230 shown/.test(await text('.pw-pick-list')), `the picker does not say it stops: ${(await text('.pw-pick-list')).slice(-60)}`);
    await b.ev(`(document.querySelector('.pw-pick-list [data-more]').click(), 1)`);
    expect((await b.ev(`document.querySelectorAll('.pw-pick-list [data-i]').length`)) === 230, 'Show more did not show the rest');
    await b.ev(`(document.querySelector('.pw-pick [data-q]').focus(), 1)`);
    await b.type('zoo');
    expect(/^Zoo(\D|$)/.test(await b.ev(`document.querySelector('.pw-pick-list [data-i] span').textContent`)), `“zoo” offers ${await b.ev(`document.querySelector('.pw-pick-list [data-i]').textContent`)} first`);
    await b.key('Escape');

    // 8. The place list says which line is chosen; Set place keeps the photos picked.
    await pick([X[2]]);
    await act('place');
    await b.waitFor(`document.activeElement.matches('.pw-side [data-q]')`, 2000);
    await b.type('Lisb');
    await b.waitFor(`/Lisbon/.test((document.querySelector('.pw-side [data-i]') || {}).textContent || '')`, 4000);
    await b.key('ArrowDown');
    expect(await b.ev(`(() => { const id = document.activeElement.getAttribute('aria-activedescendant'); const x = id && document.getElementById(id); return !!x && x.classList.contains('hi') && x.getAttribute('aria-selected') === 'true'; })()`), 'the chosen line in the place list is not announced');
    if (shots) await b.shot(path.join(shots, 'photos-place-list.png'));
    await b.key('Enter');
    await b.click('[data-side-ok]');
    await b.waitFor(`/^Lis/.test(__allmylifeUndo.lib.item('${X[2]}').place || '')`, 4000);
    expect((await st()).sel.join() === X[2], `after Set place ${JSON.stringify((await st()).sel)} is picked`);

    // 9. The list open last time, empty now: All.
    await view('nodate');
    await b.ev(`(__allmylifePhotos.close(), 1)`);
    expect(await b.ev(`__allmylifeUndo.lib.change('Date', [['set', 'phold1', 'taken_ym', '1999'], ['set', 'phold1', 'taken_from', 'you']])`), 'no date set');
    await open();
    expect((await st()).view === 'all', `an empty last list opens on ${(await st()).view}`);
    // 10. A year to go to.
    await b.click('[data-pw-jump]');
    await b.waitFor(`document.activeElement.matches('.pw-pick [data-q]')`, 2000);
    await b.type('2012');
    await b.key('Enter');
    await sleep(200);
    expect(/^phaccra/.test((await st()).at || ''), `Go to year 2012 went to ${(await st()).at}`);
    expect((await steps()) > 0 && !!(await item(X[0])) && !!tile, 'the library is gone');
  }, { tweak: seed, allowErrors: true }); // one picture's file is broken on purpose
}

// ---------- Save copies in the desktop app, without its window: its own handler, with stand-ins for the shell ----------
async function copies() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.cjs'), 'utf8').replace(/\r\n/g, '\n');
  const from = source.indexOf("ipcMain.handle('photos-save-copies', ");
  const to = source.indexOf('\n  });\n', from);
  expect(from > 0 && to > from, 'the handler wasn’t found');
  const made = [];
  let handler = null;
  const names = (key) => new RegExp(`^const ${key} = (/.*/i?);$`, 'm').exec(source)[1];
  // (Nothing is written: the copying itself only notes what it was asked for.)
  const fakeFs = { existsSync: () => false, constants: fs.constants, promises: { copyFile: async (a, b) => made.push([a, b]) } };
  new Function('ipcMain', 'fromSender', 'app', 'process', 'dialog', 'win', 'path', 'fs', 'server', 'photoSource', 'theOptimizer', 'OPTIMIZED', `let photoCopiesLast; const PHOTO_FILE = ${names('PHOTO_FILE')}; const PV_FILE = ${names('PV_FILE')};\n${source.slice(from, to)}\n});`)(
    { handle: (_name, fn) => { handler = fn; } }, () => true, { isPackaged: false }, { env: { ALLMYLIFE_TEST_PICK: path.join('X:', 'copies') } }, null, null, path, fakeFs, { imports: { nowOf: async () => null } }, async (f) => path.join('X:', 'photos', f), null, '.avif');
  const files = Array.from({ length: 20001 }, (_, i) => ({ file: `pv/Trip/${i}.jpg`, name: `Trip ${i}.jpg` }));
  const r = await handler({}, [...files, { file: '../private.jpg', name: 'no.jpg' }, { file: 'pv/.allmylife/x.jpg', name: 'no.jpg' }]);
  expect(r.saved === 20001 && r.failed === 0 && made.length === 20001, `20,001 pictures at once gave ${JSON.stringify(r)}`);
  expect((await handler({}, [])).error && (await handler({}, 'all')).error && (await handler({}, [{ file: '../private.jpg', name: 'no.jpg' }])).error, 'an empty or made-up list was taken');
}

module.exports = { copies, check, bulk, days, dates, fixes, emptying, imported, speed, seed, writePictures, hands, jpgWithTime };
