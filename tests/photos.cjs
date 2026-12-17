/*
 * Your photos (2.7.0): every photo and video in your memories, beside the timeline.
 * The index (a picture in two memories once, its own time over its memory's, imported days by platform),
 * the panel (count, order, chapters and months, filters, the empty and no-match states), the outline and
 * the month line on the timeline, the viewer walking the whole library, picking, and what picked photos
 * can do (make a memory, add to one, cover, take out, drag onto the timeline), each one Undo step; the
 * time a new photo was taken saved from its EXIF, and older ones read from their files; and its speed.
 *
 *   npm test -- --only photos [--shots <dir>]
 *
 * Exports check({ withDemo, PHOTO_DROP, waitSavedFile, shots }) from tests/run.cjs.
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
function jpgWithTime(stamp) {
  const jpg = fs.readFileSync(JPG);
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

async function check({ withDemo, PHOTO_DROP, waitSavedFile, shots }) {
  await withDemo('photos', async (b, dir) => {
    fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
    for (const f of FILES) {
      fs.copyFileSync(JPG, path.join(dir, 'photos', `${f}.thumb.jpg`));
      if (f !== 'phvideo1') fs.writeFileSync(path.join(dir, 'photos', `${f}.jpg`), f === 'phalfama2' ? jpgWithTime('2019:04:21 17:05:00') : fs.readFileSync(JPG));
    }
    const st = () => b.ev('__allmylifePhotos.state()');
    const steps = () => b.ev('__allmylifeUndo.steps().past');
    const data = () => b.ev('__allmylifeUndo.data()');
    const tiles = () => b.ev(`[...document.querySelectorAll('#phoPanel [data-pho]')].map((t) => t.dataset.pho)`);
    const text = (sel) => b.ev(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`);
    const tile = (key, sub = '', ext = 'jpg') => `#phoPanel [data-pho="${key}.${ext}"]${sub}`;
    // Scrolls a photo into the panel's view first, so a real click lands on it.
    const onTile = async (key, sub, ext = 'jpg') => {
      await b.ev(`(document.querySelector('${tile(key, '', ext)}').scrollIntoView({ block: 'center' }), 1)`);
      await sleep(120);
      await b.hover(tile(key, '', ext));
      await b.click(tile(key, sub, ext));
    };

    // 1. The loader keeps a photo's own time; the bar's button counts every picture once.
    expect((await data()).events.find((e) => e.id === 'e14').photos[0].time === '2020-10-03T09:40', 'the loader dropped a photo’s time');
    expect(await b.ev(`!document.querySelector('#photosBtn').hidden && document.querySelector('#photosCount').textContent === '${TOTAL}'`), `the Photos button says ${await text('#photosBtn')}: ${JSON.stringify(await b.ev(`__allmylifeUndo.data().events.filter((e) => (e.photos || []).length || (e.videos || []).length).map((e) => e.id + ':' + e.photos.map((p) => p.file).join('+') + '/' + (e.videos || []).length)`))}`);
    const steps0 = await steps();

    // 2. P opens it beside the timeline, newest first, chapters and months.
    await b.key('p');
    await b.waitFor(`!document.querySelector('#phoPanel').hidden && document.querySelectorAll('#phoPanel [data-pho]').length === ${TOTAL}`, 4000)
      .catch(async () => { throw new Error(`P did not open Your photos with ${TOTAL} pictures: ${JSON.stringify(await st())}`); });
    expect((await text('[data-pho-count]')) === `${TOTAL} photos and videos`, `the count says “${await text('[data-pho-count]')}”`);
    let order = await tiles();
    expect(order[order.length - 1] === 'phold1.jpg', `the undated photo is not last: ${order.join(', ')}`);
    expect(order.indexOf('phinsta1.jpg') < order.indexOf('phalfama1.jpg') && order.indexOf('phalfama1.jpg') < order.indexOf('phsintra1.jpg'), `newest first is out of order: ${order.join(', ')}`);
    const heads = await b.ev(`[...document.querySelectorAll('#phoPanel .pho-chapter span')].map((h) => h.textContent)`);
    expect(heads.includes('Lisbon years') && heads[heads.length - 1] === 'No date yet', `chapter headings: ${heads.join(' | ')}`);
    // A long memory's photo goes by its own time (Oct 2020), not the memory's start (May 2018).
    expect(await b.ev(`[...document.querySelectorAll('#phoPanel .pho-month')].some((m) => /October/.test(m.querySelector('h5').textContent) && m.previousElementSibling && /2020/.test(m.previousElementSibling.textContent) && m.querySelector('[data-pho="phalfama1.jpg"]'))`), 'a photo with its own time is not under its own month');
    // An imported day goes by its platform.
    expect(await b.ev(`[...document.querySelectorAll('#phoPanel .pho-month h5')].some((h) => /February\\s*From Instagram/.test(h.textContent))`), 'the Instagram day’s month does not say “From Instagram”');
    expect(await b.ev(`!!document.querySelector('${tile('phinsta1', ' .pho-src')}') && /0:27/.test(document.querySelector('#phoPanel [data-pho="phvideo1.mp4"] .pho-vid').textContent)`), 'the platform mark or the video’s length is missing');
    // Oldest first: undated still last.
    await b.click('[data-pho-order]');
    order = await tiles();
    expect(order[0] === 'phsintra1.jpg' || order[0] === 'phaccra1.jpg', `oldest first starts with ${order[0]}`);
    expect(order[order.length - 1] === 'phold1.jpg', 'oldest first: the undated photo is not last');
    expect(/Oldest first/.test(await text('[data-pho-order]')), 'the order button does not say the order in use');
    await b.click('[data-pho-order]');

    // 3. Pointing at a photo outlines its memory; the month at the top has a line on the timeline.
    const hit = await b.ev(`(() => { const t = document.querySelector('#phoPanel [data-pho="phsintra2.jpg"]'); t.scrollIntoView({ block: 'center' }); const r = t.getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return e && e.closest('[data-pho]') ? 'tile' : (e && (e.className || e.tagName)); })()`);
    expect(hit === 'tile', `a photo in the middle of the list is covered by ${hit}`);
    await b.hover(tile('phsintra2'));
    let s = await st();
    expect(s.ring === 'e46', `pointing at a Sintra photo outlines ${s.ring}`);
    expect(/Surprise 30th in Sintra/.test(await text('#tooltip')), `the tooltip says ${await text('#tooltip')}`);
    await b.ev(`(document.querySelector('#phoPanel [data-pho="phshared1.jpg"]').scrollIntoView({ block: 'center' }), 1)`);
    await b.hover(tile('phshared1'));
    expect(/In 2 memories/.test(await text('#tooltip')), `a photo in two memories says ${await text('#tooltip')}`);
    expect((await b.ev(`__allmylifePhotos.item('phshared1.jpg').evs`)).length === 2, 'the shared photo is not in both memories');
    await b.hover({ x: 300, y: 860 });
    expect((await st()).ring === null, 'the outline stayed after the pointer left the photos');
    expect(s.line && s.month != null, `no month line on the timeline: ${JSON.stringify(s)}`);
    expect(await b.ev(`(() => { const l = document.querySelector('#phoLine'); const w = document.querySelector('#lanesWrap').getBoundingClientRect(); const x = l.getBoundingClientRect().left; return !l.hidden && x > w.left && x < w.right; })()`), 'the month line is not on the timeline');

    // 4. Filters: where from, videos, a person, find, nothing matching.
    const count = () => b.ev(`document.querySelectorAll('#phoPanel [data-pho]').length`);
    await b.click('[data-pho-src="instagram"]');
    expect((await count()) === 3 && /^3 of 13/.test(await text('[data-pho-count]')), `Instagram shows ${await count()} (“${await text('[data-pho-count]')}”)`);
    // A chip picked with the keyboard keeps the keyboard after the chips are redrawn.
    await b.ev(`(() => { const c = document.querySelector('[data-pho-src="all"]'); c.focus(); c.click(); return 1; })()`); // what Enter or Space does
    const chipFocus = await b.ev(`document.activeElement && document.activeElement.dataset.phoSrc`);
    expect(chipFocus === 'all', `after picking a chip with Enter the focus is on ${JSON.stringify(chipFocus)}`);
    await b.ev(`(() => { const s = document.querySelector('[data-pho-kind]'); s.value = 'videos'; s.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    expect((await count()) === 1, `Videos shows ${await count()}`);
    await b.ev(`(() => { const s = document.querySelector('[data-pho-kind]'); s.value = 'all'; s.dispatchEvent(new Event('change', { bubbles: true })); const p = document.querySelector('[data-pho-person]'); p.value = [...p.options].find((o) => o.text === 'Chidinma').value; p.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    expect((await count()) === 3, `Chidinma shows ${await count()}`);
    await b.ev(`(() => { const p = document.querySelector('[data-pho-person]'); p.value = ''; p.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await b.click('[data-pho-q]');
    await b.type('alfama');
    await b.waitFor(`document.querySelectorAll('#phoPanel [data-pho]').length === 3`, 2000).catch(async () => { throw new Error(`finding “alfama” shows ${await count()}`); });
    await b.type('zzz');
    await b.waitFor(`!!document.querySelector('[data-pho-clear-filters]')`, 2000).catch(() => { throw new Error('no match does not offer to show all photos'); });
    expect(/No photos match “alfamazzz”/.test(await text('#phoPanel .pho-none')), `no match says ${await text('#phoPanel .pho-none')}`);
    if (shots) await b.shot(path.join(shots, 'photos-04-no-match.png'));
    await b.key('Escape'); // clears the find box, the panel stays
    await b.waitFor(`document.querySelectorAll('#phoPanel [data-pho]').length === ${TOTAL}`, 2000).catch(() => { throw new Error('Esc in the find box did not show everything again'); });
    expect((await st()).open, 'Esc in the find box closed the panel');
    // Every word must fit: a person, a place or its country, the country you lived in then, a title, a
    // month or a year; Mum and Mom are one word.
    const search = async (q) => {
      await b.ev(`(() => { const f = document.querySelector('[data-pho-q]'); f.value = ${JSON.stringify(q)}; f.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
      await sleep(300);
      return (await tiles()).sort().join(' ');
    };
    const sintra = 'phsintra1.jpg phsintra2.jpg phshared1.jpg';
    for (const [q, want] of [
      ['2020', 'phalfama1.jpg ' + sintra],
      ['Chidinma 2020', sintra],
      ['chidinma 2022', ''],
      ['Mom porto', 'phporto1.jpg phshared1.jpg'],
      ['portugal october', 'phalfama1.jpg'],
      ['Oct 2020', 'phalfama1.jpg'],
      ['Instagram feb', 'phinsta1.jpg phinsta2.jpg phvideo1.mp4'],
      ['2010s accra', 'phaccra1.jpg phaccra2.jpg'],
      ['ACCRA christmas', 'phaccra1.jpg phaccra2.jpg'],
    ]) {
      const got = await search(q);
      const exp = want.split(' ').filter(Boolean).sort().join(' ');
      expect(got === exp, `searching “${q}” shows [${got}], not [${exp}]`);
    }
    await search('');
    expect((await steps()) === steps0, 'looking around Your photos added an Undo step');

    // 5. The viewer walks the whole library; Go to memory.
    await onTile('phinsta1', ' [data-pho-open]');
    expect(await b.ev(`!document.querySelector('#lightbox').hidden && /Instagram/.test(document.querySelector('#lbCap').textContent) && / of 13/.test(document.querySelector('#lbCap').textContent)`), `the viewer says ${await text('#lbCap')}`);
    if (shots) await b.shot(path.join(shots, 'photos-05-viewer.png'));
    const idx = (await tiles()).indexOf('phinsta1.jpg');
    // Newest first: the day's video (18:02) is two before the 10:30 photo.
    await b.key('ArrowLeft');
    await b.key('ArrowLeft');
    expect(await b.ev(`document.querySelector('#lbImg').hidden && !!document.querySelector('#lbVid').getAttribute('src')`), 'the video does not show as a video');
    // Its file isn't there (the test has only its still): the viewer says so instead of a dead player.
    await b.waitFor(`!document.querySelector('#lbErr').hidden && /This video can’t be played/.test(document.querySelector('#lbErr').textContent)`, 4000)
      .catch(() => { throw new Error('a video whose file is missing does not say it can’t be played'); });
    await b.key('ArrowRight');
    await b.key('ArrowRight');
    await b.key('ArrowRight');
    expect(new RegExp(` ${idx + 2} of 13`).test(await text('#lbCap')), `→ did not step through the library: ${await text('#lbCap')}`);
    expect(await b.ev(`document.querySelector('#lbErr').hidden && !document.querySelector('#lbImg').hidden`), 'the next photo still shows the video’s message');
    await b.click('#lbCap [data-lb="go"]');
    await sleep(500);
    expect(await b.ev(`document.querySelector('#lightbox').hidden`), 'Go to memory left the viewer open');

    // 6. Picking: the tick, Ctrl + click, Shift + click; Esc lets go of the picks first.
    await b.click('#popDim').catch(() => {}); // a card opened by Go to memory closes
    await b.key('Escape').catch(() => {});
    if (!(await st()).open) await b.key('p');
    await onTile('phsintra2', ' [data-pho-tick]');
    await onTile('phalfama1', ' [data-pho-open]'); // a click while picking picks
    expect((await st()).sel.length === 2 && /2 selected/.test(await text('[data-pho-bar]')), `picking shows ${JSON.stringify((await st()).sel)} / ${await text('[data-pho-bar]')}`);
    if (shots) await b.shot(path.join(shots, 'photos-03-picking.png'));
    await b.key('Escape');
    s = await st();
    expect(s.open && !s.sel.length && (await b.ev(`document.querySelector('[data-pho-bar]').hidden`)), 'Esc did not let go of the picks (or closed the panel)');

    // 7. Make a memory from these: the form opens with the photos and their days; one Undo step.
    await onTile('phsintra2', ' [data-pho-tick]');
    await onTile('phaccra2', ' [data-pho-tick]');
    expect((await st()).sel.length === 2, `picking two photos picked ${JSON.stringify((await st()).sel)}`);
    await b.click('[data-pho-act="new"]');
    await b.waitFor(`!document.querySelector('#popover').hidden && document.querySelectorAll('#popover .ph:not(.add)').length === 2`, 3000)
      .catch(async () => { throw new Error(`the form did not open with 2 photos: ${await b.ev(`JSON.stringify({ hidden: document.querySelector('#popover').hidden, ph: document.querySelectorAll('#popover .ph').length, html: document.querySelector('#popover').innerHTML.replace(/\\s+/g, ' ').slice(0, 400) })`)}`); });
    const before = await steps();
    await b.type('Best photos of the decade');
    await b.key('Enter');
    let d = await waitSavedFile(dir, (x) => x.events.some((e) => e.title === 'Best photos of the decade'), 'the new memory');
    const made = d.events.find((e) => e.title === 'Best photos of the decade');
    expect(made.photos.map((p) => p.file).sort().join() === 'phaccra2.jpg,phsintra2.jpg' && made.start === '2012-12-20' && made.end === '2020-03-14', `the new memory is ${JSON.stringify({ photos: made.photos.map((p) => p.file), start: made.start, end: made.end })}`);
    expect(d.events.find((e) => e.id === 'e46').photos.some((p) => p.file === 'phsintra2.jpg'), 'making a memory took the photo out of its old memory');
    expect((await steps()) === before + 1, `making a memory took ${(await steps()) - before} Undo steps`);
    expect((await b.ev(`__allmylifePhotos.item('phsintra2.jpg').evs.length`)) === 2, 'the photo is not in both memories now');

    // 7b. A memory made from a photo and a video keeps the video after Done (merging with the memory
    // form that keeps its own videos must seed them from preset.videos); Undo takes it away again.
    if (!(await st()).open) await b.key('p');
    await onTile('phinsta2', ' [data-pho-tick]');
    await onTile('phvideo1', ' [data-pho-tick]', 'mp4');
    await b.click('[data-pho-act="new"]');
    await b.waitFor(`!document.querySelector('#popover').hidden && !!document.querySelector('#popover form.ev-form')`, 3000);
    await b.type('Feb clip');
    await b.key('Enter');
    await b.key('Escape'); // closing the form saves it one last time
    await b.waitFor(`!document.querySelector('#popover form.ev-form')`, 3000).catch(() => { throw new Error('Esc did not close the memory made from a photo and a video'); });
    await new Promise((r) => setTimeout(r, 800)); // the save after closing lands by now
    d = await waitSavedFile(dir, (x) => x.events.some((e) => e.title === 'Feb clip'), 'the memory with a video');
    const clip = d.events.find((e) => e.title === 'Feb clip');
    expect((clip.videos || []).map((v) => v.file).join() === 'phvideo1.mp4' && clip.photos.map((p) => p.file).join() === 'phinsta2.jpg', `a memory made from a photo and a video saved ${JSON.stringify({ photos: clip.photos.map((p) => p.file), videos: (clip.videos || []).map((v) => v.file) })}`);
    await b.key('z', { ctrl: true });
    d = await waitSavedFile(dir, (x) => !x.events.some((e) => e.title === 'Feb clip'), 'Undo taking the memory with a video away');

    // 8. Add to a memory: the dialog finds one by name; Undo takes them back out.
    if (!(await st()).open) await b.key('p');
    await onTile('phinsta2', ' [data-pho-tick]');
    await b.click('[data-pho-act="add"]');
    await b.waitFor(`!!document.querySelector('.pho-pick [data-pp-q]')`, 2000);
    await b.type('porto');
    await b.waitFor(`document.querySelectorAll('.pho-pick [data-pp-ev]').length === 1`, 2000).catch(async () => { throw new Error(`finding Porto lists ${await b.ev(`document.querySelectorAll('.pho-pick [data-pp-ev]').length`)}`); });
    expect(!(await b.ev(`[...document.querySelectorAll('.pho-pick [data-pp-ev]')].some((x) => x.dataset.ppEv === 'igday' || x.dataset.ppEv === 'e2')`)), 'an imported day or a country was offered');
    await b.key('Enter');
    d = await waitSavedFile(dir, (x) => x.events.find((e) => e.id === 'e43').photos.some((p) => p.file === 'phinsta2.jpg'), 'the photo in Porto');
    expect(/Added 1 photo to “Porto with Mum and Dad”/.test(await text('#toast')), `the message says ${await text('#toast')}`);
    await b.key('z', { ctrl: true });
    d = await waitSavedFile(dir, (x) => !x.events.find((e) => e.id === 'e43').photos.some((p) => p.file === 'phinsta2.jpg'), 'Undo taking it out of Porto again');
    // 8b. A memory already holding the most videos says so, instead of "already has it".
    const most = await b.ev(`(() => { const n = (window.LLImport && LLImport.MAX_DAY_VIDEOS) || 200; __allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'e43').videos = Array.from({ length: n }, (_, i) => ({ id: 'fv' + i, file: 'fullvid' + String(i).padStart(3, '0') + '.mp4', poster: '', w: 1, h: 1, dur: 1 })); }, 'Fill Porto with videos'); return n; })()`);
    if (!(await st()).open) await b.key('p');
    await onTile('phvideo1', ' [data-pho-tick]', 'mp4');
    await b.click('[data-pho-act="add"]');
    await b.waitFor(`!!document.querySelector('.pho-pick [data-pp-q]')`, 2000);
    await b.type('porto');
    await b.waitFor(`document.querySelectorAll('.pho-pick [data-pp-ev]').length === 1`, 2000);
    await b.key('Enter');
    await sleep(200);
    const fullMsg = await text('#toast');
    expect(new RegExp(`has no room for more videos: a memory holds at most ${most}`).test(fullMsg) && (await data()).events.find((e) => e.id === 'e43').videos.length === most, `adding a video to a full memory says: ${fullMsg}`);
    await b.ev(`__allmylifePhotos.close(); 1`);
    await b.key('z', { ctrl: true });
    d = await waitSavedFile(dir, (x) => !(x.events.find((e) => e.id === 'e43').videos || []).length, 'Undo emptying Porto of videos');

    // 9. Use as cover (⋯ menu, one photo).
    if (!(await st()).open) await b.key('p');
    await onTile('phsintra2', ' [data-pho-tick]');
    await b.click('[data-pho-act="more"]');
    await b.click('#ctxMenu button:not([disabled])');
    d = await waitSavedFile(dir, (x) => { const e = x.events.find((y) => y.id === 'e46'); return e.photos.find((p) => p.id === e.cover).file === 'phsintra2.jpg'; }, 'the new cover of Sintra');

    // 10. Take out of its memory: asks first; an imported picture is remembered as removed; Undo.
    if (!(await st()).open) await b.key('p');
    await onTile('phinsta1', ' [data-pho-tick]');
    await b.click('[data-pho-act="more"]');
    await b.click('#ctxMenu button.danger');
    await b.waitFor(`!document.querySelector('#modal').hidden && /Take 1 photo out of “Photos”/.test(document.querySelector('#modal').textContent)`, 2000)
      .catch(async () => { throw new Error(`taking out asks: ${await text('#modal')}`); });
    await b.click('#modal [data-yes]');
    d = await waitSavedFile(dir, (x) => !x.events.find((e) => e.id === 'igday').photos.some((p) => p.file === 'phinsta1.jpg') && ((x.removedImports || {}).media || []).includes('ig-1'), 'the Instagram photo taken out and remembered');
    await b.key('z', { ctrl: true });
    d = await waitSavedFile(dir, (x) => x.events.find((e) => e.id === 'igday').photos.some((p) => p.file === 'phinsta1.jpg'), 'Undo bringing the Instagram photo back');
    // 10b. Every picture out of an imported day: the day, left with nothing, goes too; Undo brings it back.
    if (!(await st()).open) await b.key('p');
    for (const [k, ext] of [['phinsta1', 'jpg'], ['phinsta2', 'jpg'], ['phvideo1', 'mp4']]) await onTile(k, ' [data-pho-tick]', ext);
    expect((await st()).sel.length === 3, `picking the Instagram day's three pictures picked ${JSON.stringify((await st()).sel)}`);
    await b.click('[data-pho-act="more"]');
    await b.click('#ctxMenu button.danger');
    await b.waitFor(`!document.querySelector('#modal').hidden && document.querySelector('#modal [data-yes]')`, 2000);
    await b.click('#modal [data-yes]');
    d = await waitSavedFile(dir, (x) => !x.events.some((e) => e.id === 'igday'), 'the emptied Instagram day gone');
    expect(/gone too/.test(await text('#toast')), `taking out a day's last pictures says: ${await text('#toast')}`);
    await b.key('z', { ctrl: true });
    d = await waitSavedFile(dir, (x) => { const e = x.events.find((y) => y.id === 'igday'); return e && e.photos.length === 2 && (e.videos || []).length === 1; }, 'Undo bringing the Instagram day back');
    // 10c. Posts: one that was only the pictures goes; one with words goes back to the day of posts; one
    // that lost nothing stays. A day another memory links to stays when its pictures are all out.
    // (For this, the day is a day of Instagram posts with pictures, as an import sorts them onto the photos layer.)
    const setPosts = (posts, src) => b.ev(`(__allmylifeUndo.change((d) => { const e = d.events.find((x) => x.id === 'igday'); e.posts = ${JSON.stringify(posts)}; e.source = ${JSON.stringify(src)}; }, 'Posts'), 1)`);
    await setPosts([
      { id: 'p1', key: 'igp1', time: '2024-02-17T10:30:00', cat: 'post', title: '', text: '', photos: ['phinsta1'] },
      { id: 'p2', key: 'igp2', time: '2024-02-17T11:30:00', cat: 'post', title: '', text: 'Sunset over the river', photos: ['phinsta2'] },
      { id: 'p3', key: 'igp3', time: '2024-02-17T18:02:00', cat: 'post', title: '', text: '', videos: ['v1'] },
    ], { kind: 'instagram', part: 'posts', pics: true, day: '2024-02-17' });
    if (!(await st()).open) await b.key('p');
    for (const k of ['phinsta1', 'phinsta2']) await onTile(k, ' [data-pho-tick]');
    await b.click('[data-pho-act="more"]');
    await b.click('#ctxMenu button.danger');
    await b.waitFor(`!document.querySelector('#modal').hidden && document.querySelector('#modal [data-yes]')`, 2000);
    await b.click('#modal [data-yes]');
    d = await waitSavedFile(dir, (x) => !x.events.find((e) => e.id === 'igday').photos.length, 'the two Instagram photos taken out');
    {
      const day = d.events.find((e) => e.id === 'igday');
      const keys = (day.posts || []).map((p) => p.key);
      const home = d.events.find((e) => e.source && e.source.part === 'posts' && !e.source.pics && e.source.day === '2024-02-17');
      const gone = (d.removedImports || {}).posts || [];
      expect(keys.join() === 'igp3' && home && (home.posts || []).some((p) => p.key === 'igp2' && p.text === 'Sunset over the river') && gone.includes('igp1') && !gone.includes('igp2') && !gone.includes('igp3'),
        `taking out posts' photos: day keeps ${JSON.stringify(keys)}, posts day ${JSON.stringify(home && home.posts)}, removed ${JSON.stringify(gone)}`);
    }
    await b.key('z', { ctrl: true });
    d = await waitSavedFile(dir, (x) => x.events.find((e) => e.id === 'igday').photos.length === 2 && !x.events.some((e) => e.source && e.source.part === 'posts' && !e.source.pics), 'Undo putting the posts back');
    await setPosts([], { kind: 'instagram', part: 'media', day: '2024-02-17' });
    await b.ev(`(__allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'e46').related = ['igday']; }, 'Link'), 1)`);
    if (!(await st()).open) await b.key('p');
    for (const [k, ext] of [['phinsta1', 'jpg'], ['phinsta2', 'jpg'], ['phvideo1', 'mp4']]) await onTile(k, ' [data-pho-tick]', ext);
    await b.click('[data-pho-act="more"]');
    await b.click('#ctxMenu button.danger');
    await b.waitFor(`!document.querySelector('#modal').hidden && document.querySelector('#modal [data-yes]')`, 2000);
    await b.click('#modal [data-yes]');
    d = await waitSavedFile(dir, (x) => { const e = x.events.find((y) => y.id === 'igday'); return e && !e.photos.length && !(e.videos || []).length; }, 'a linked Instagram day kept without its pictures');
    expect(!/gone too/.test(await text('#toast')), `a linked day said it was gone: ${await text('#toast')}`);
    await b.key('z', { ctrl: true });
    d = await waitSavedFile(dir, (x) => x.events.find((e) => e.id === 'igday').photos.length === 2, 'Undo bringing the linked day’s pictures back');
    await b.ev(`(__allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'e46').related = []; delete d.events.find((e) => e.id === 'igday').posts; }, 'Unlink'), 1)`);

    // 11. Dragging a photo onto a memory on the timeline adds it there.
    if (!(await st()).open) await b.key('p');
    const dropped = await b.ev(`(() => {
      const t = document.querySelector('#phoPanel [data-pho="phaccra1.jpg"]');
      const target = document.querySelector('#lanes [data-ev="e29"]');
      if (!t || !target) return 'no ' + (!t ? 'tile' : 'Tagus Studio mark');
      const dt = new DataTransfer();
      t.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
      const r = target.getBoundingClientRect();
      const at = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.x + 4, clientY: r.y + r.height / 2 };
      target.dispatchEvent(new DragEvent('dragover', at));
      const tipText = document.querySelector('#tooltip').textContent;
      target.dispatchEvent(new DragEvent('drop', at));
      t.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
      return tipText;
    })()`);
    expect(/Add 1 photo/.test(dropped), `dragging onto Tagus Studio: ${dropped}`);
    await waitSavedFile(dir, (x) => (x.events.find((e) => e.id === 'e29').photos || []).some((p) => p.file === 'phaccra1.jpg'), 'the dragged photo in Content lead at Tagus Studio');
    // The drop lets go of the drag even though its tile was redrawn: a later drop elsewhere adds nothing.
    const after = await b.ev(`(() => {
      const target = document.querySelector('#lanes [data-ev="e46"]');
      const r = target.getBoundingClientRect();
      const at = { bubbles: true, cancelable: true, dataTransfer: new DataTransfer(), clientX: r.x + 4, clientY: r.y + r.height / 2 };
      target.dispatchEvent(new DragEvent('drop', at));
      return { dragging: document.body.classList.contains('lib-dragging'), n: __allmylifeUndo.data().events.find((e) => e.id === 'e46').photos.filter((p) => p.file === 'phaccra1.jpg').length };
    })()`);
    expect(!after.dragging && !after.n, `the photo dragged earlier stayed picked up: ${JSON.stringify(after)}`);

    // 12. One slot: On this day, Your library and People take it; a memory's card takes the panel to its photos.
    if (!(await st()).open) await b.key('p');
    await b.key('t');
    expect(!(await st()).open, 'On this day did not close Your photos');
    await b.key('t');
    await b.key('p');
    // People shares the slot: each closes the other.
    await b.click('#peopleBtn');
    const ppl = () => b.ev(`!document.querySelector('#pplPanel').hidden`);
    expect(!(await st()).open && (await ppl()), 'People did not take the slot from Your photos');
    await b.click('#photosBtn');
    expect((await st()).open && !(await ppl()), 'Your photos did not take the slot from People');
    await b.ev(`(() => { const l = document.querySelector('[data-pho-list]'); l.scrollTop = 0; return 1; })()`);
    await b.click(await b.ev(`(() => { const r = document.querySelector('#lanes [data-ev="e38"] .shape, #lanes [data-ev="e38"]').getBoundingClientRect(); return { x: r.x + Math.min(6, r.width / 2), y: r.y + r.height / 2 }; })()`));
    expect(await b.ev(`!!document.querySelector('#popover .ev-card') || !document.querySelector('#popover').hidden`), 'clicking Accra on the timeline opened no card');
    await sleep(900);
    expect(await b.ev(`(() => { const t = document.querySelector('#phoPanel [data-pho="phaccra2.jpg"]'); const l = document.querySelector('[data-pho-list]').getBoundingClientRect(); if (!t) return false; const r = t.getBoundingClientRect(); return r.top >= l.top - 2 && r.bottom <= l.bottom + 2; })()`), `opening Accra’s card did not bring its photos into view: ${JSON.stringify(await b.ev(`(() => { const t = document.querySelector('#phoPanel [data-pho="phaccra2.jpg"]'); const l = document.querySelector('[data-pho-list]'); return { open: __allmylifePhotos.state().open, top: l && l.scrollTop, tile: t && t.getBoundingClientRect().top, list: l && l.getBoundingClientRect().top, h: l && l.clientHeight, card: document.querySelector('#popover').innerText.slice(0, 60) }; })()`))}`);
    await b.key('Escape');

    // 13. A new photo keeps the time its EXIF gives.
    await b.ev('__allmylifePhotos.close(); 1');
    expect((await b.ev(PHOTO_DROP(['2021-08-14']))) === 1, 'the test photo was not made');
    await b.waitFor(`!!document.querySelector('.ph-import [data-go]')`, 6000);
    await b.click('.ph-import [data-go]');
    d = await waitSavedFile(dir, (x) => x.events.some((e) => (e.photos || []).some((p) => p.time === '2021-08-14T12:00:00')), 'a new photo with the time it was taken');
    // The import shows its new memory (its card opens once the timeline has moved there): close it.
    await b.waitFor(`!document.querySelector('#popover').hidden`, 5000).catch(() => {});
    await sleep(300);
    for (let i = 0; i < 3 && !(await b.ev(`document.querySelector('#popover').hidden`)); i++) await b.key('Escape');

    // 14. An older photo in a long memory: the date is read from its file (and kept on this computer only).
    const times = await b.ev('__allmylifePhotos.readTimes(true)');
    const t2 = times.find(([f]) => f === 'phalfama2.jpg');
    expect(t2 && t2[1] === '2019-04-21T17:05:00', `the Alfama photo's file date was read as ${JSON.stringify(t2)}`);
    expect((await b.ev(`__allmylifePhotos.item('phalfama2.jpg').t`)) === '2019-04-21T17:05:00.000Z', `the Alfama photo is placed at ${await b.ev(`__allmylifePhotos.item('phalfama2.jpg').t`)}`);
    expect(!(await data()).events.find((e) => e.id === 'e14').photos.find((p) => p.file === 'phalfama2.jpg').time, 'reading an older photo’s date changed the timeline');
    // 14b. A photo's own time far from its memory's dates (a scan, an edit) is not used; one inside them is.
    const accra0 = await b.ev(`__allmylifePhotos.item('phaccra2.jpg').t`);
    const setAccraTime = (t) => b.ev(`(__allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'e38').photos.find((p) => p.file === 'phaccra2.jpg').time = ${JSON.stringify(t)}; }, 'Photo time'), 1)`);
    await setAccraTime('2031-05-05T10:00');
    const far = await b.ev(`__allmylifePhotos.item('phaccra2.jpg').t`);
    const near = new Date(Date.parse(accra0) + 3 * 3600e3).toISOString().slice(0, 16);
    await setAccraTime(near);
    const inside = await b.ev(`__allmylifePhotos.item('phaccra2.jpg').t`);
    expect(far === accra0 && inside === `${near}:00.000Z`, `a photo's own time: far off gave ${far} (memory ${accra0}), inside gave ${inside} (want ${near})`);
    await b.ev(`(__allmylifeUndo.change((d) => { delete d.events.find((e) => e.id === 'e38').photos.find((p) => p.file === 'phaccra2.jpg').time; }, 'Photo time'), 1)`);

    // Pictures of the panel (npm test -- --only photos --shots <folder>).
    if (shots) {
      await b.key('p');
      await b.ev(`(document.querySelector('[data-pho-list]').scrollTop = 0, 1)`);
      await b.hover(tile('phalfama1'));
      await b.shot(path.join(shots, 'photos-01-light.png'));
      // Dark: the system's setting, which the app follows (theme Automatic).
      await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
      await sleep(300);
      await b.hover({ x: 300, y: 860 });
      await b.shot(path.join(shots, 'photos-02-dark.png'));
      await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
      await b.setSize(1000, 700);
      await sleep(300);
      await b.shot(path.join(shots, 'photos-06-small.png'));
      await b.setSize(1400, 900);
      await b.key('p');
    }

    // 15. Speed: 6,000 imported days of photos; drawing the panel stays quick.
    await b.ev(`__allmylifeUndo.change((d) => { for (let i = 0; i < 6000; i++) { const t = new Date(Date.UTC(2009, 0, 1) + i * 86400000); const day = t.toISOString().slice(0, 10); d.events.push({ id: 'many' + i, layerId: 'l_ig', title: 'Day', start: day, end: '', photos: [{ id: 'm' + i, file: 'many' + (100000 + i) + '.jpg', thumb: 'many' + (100000 + i) + '.thumb.jpg', w: 4, h: 3, time: day + 'T10:00:00' }], links: [], notes: '', source: { kind: 'instagram', part: 'media', day } }); } }, 'Add many'); 1`);
    await b.ev('__allmylifePhotos.open(); 1');
    await sleep(500);
    expect((await b.ev(`document.querySelector('[data-pho-list]').scrollTop`)) === 0, 'Your photos did not open at the top');
    const ms = await b.ev('__allmylifePhotos.timeRender()');
    expect(ms < 250, `drawing Your photos took ${Math.round(ms)} ms with 6,000 photos`);
    expect((await st()).limit <= 300 && (await b.ev(`document.querySelectorAll('#phoPanel [data-pho]').length`)) <= 300, `Your photos drew every tile at once: ${JSON.stringify({ limit: (await st()).limit, tiles: await b.ev(`document.querySelectorAll('#phoPanel [data-pho]').length`), top: await b.ev(`document.querySelector('[data-pho-list]').scrollTop`) })}`);
    await b.ev(`(() => { const l = document.querySelector('[data-pho-list]'); l.scrollTop = l.scrollHeight; return 1; })()`);
    await sleep(300);
    expect((await b.ev(`document.querySelectorAll('#phoPanel [data-pho]').length`)) > 300, 'scrolling to the end drew no more photos');
   }, { tweak: seed });

  // 16. A timeline with no photos: the button stays hidden; ⋯ → Your photos says how to add some.
  await withDemo('photos-empty', async (b) => {
    expect(await b.ev(`document.querySelector('#photosBtn').hidden`), 'the Photos button shows with no photos');
    await b.click('#menuBtn');
    await b.click('#menu [data-act="yourphotos"]');
    await b.waitFor(`!document.querySelector('#phoPanel').hidden && /No photos yet/.test(document.querySelector('#phoPanel').textContent) && !!document.querySelector('[data-pho-add]')`, 2000)
      .catch(() => { throw new Error('the empty Your photos does not say how to add photos'); });
    if (shots) await b.shot(path.join(shots, 'photos-07-empty.png'));
    await b.key('Escape');
    expect(await b.ev(`document.querySelector('#phoPanel').hidden`), 'Esc did not close the empty Your photos');
  });
}

module.exports = { check, seed };
