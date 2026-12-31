'use strict';
/*
 * Settings that change how AllMyLife looks and opens (3.0.0): text size, the rows of the timeline, what it opens with.
 *
 *   npm test -- --only textsize   in the real app: larger, the window's smallest size, saved pictures as before, kept after closing
 *   npm test -- --only look       the rows switched off and on, what it opens with, damaged settings
 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const expect = (ok, what) => { if (!ok) throw new Error(what); };
const eq = (a, b, what) => expect(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`);
const pad = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

// A made-up life in the real app. o.edit(fn) changes the saved file while the app is closed.
async function life(name, shots, fn) {
  const { desktop } = require('./import-drawer.cjs');
  const { tools } = require('./safekeeping.cjs');
  const K = require('./library-keep.cjs');
  const o = await K.ready(name, { files: 1 });
  let b = null;
  try {
    await o.s.stop();
    const data = path.join(o.box, 'computer', 'data');
    fs.mkdirSync(path.dirname(data));
    fs.renameSync(o.dir, data);
    const file = path.join(data, 'allmylife.json');
    const edit = (f) => { const d = JSON.parse(fs.readFileSync(file, 'utf8')); f(d); fs.writeFileSync(file, JSON.stringify(d)); };
    edit((d) => (d.settings = { ...d.settings, seenVersion: require('../package.json').version, tourDone: true }));
    const w = {
      edit, userData: path.join(o.box, 'computer', 'userdata'),
      saved: () => JSON.parse(fs.readFileSync(file, 'utf8')).settings,
      start: async () => {
        b = await desktop(root, { ALLMYLIFE_DATA_DIR: data, ALLMYLIFE_TEST_HOOKS: '1' });
        w.b = b;
        w.t = tools(b, shots, name);
      },
      close: async () => { eq(b.errors, [], 'errors in the window'); await b.quit(); b = null; },
      settings: async () => {
        await b.ev(`(document.querySelector('#menu [data-act="settings"]').click(), document.querySelector('[data-set-tab="timeline"]').click(), 1)`);
        await w.t.until(`document.querySelector('[data-show]')`, 'Settings isn’t there');
      },
      kept: () => w.t.until(`document.querySelector('#savePill').classList.contains('saved')`, 'it isn’t saved'),
      done: () => b.ev(`(document.querySelector('#modal form [type="submit"]').click(), 1)`),
    };
    await fn(w);
  } catch (err) {
    if (b && shots) await b.shot(path.join(shots, `${name}-failed.png`)).catch(() => {});
    throw err;
  } finally {
    if (b) (b.kill(), await b.gone);
    await o.finish();
  }
}

const textSize = ({ shots } = {}) => life('textsize', shots, async (w) => {
  const size = () => w.b.ev('({ w: innerWidth, h: innerHeight, r: Math.round(devicePixelRatio * 100) / 100 })');
  const picture = () => w.b.ev(`(async () => {
    __allmylifeUndo.snapshot();
    for (let i = 0; i < 200 && !document.querySelector('#modalCard img[src^="blob:"]'); i++) await new Promise((r) => setTimeout(r, 50));
    const im = document.querySelector('#modalCard img[src^="blob:"]');
    await im.decode();
    const c = document.createElement('canvas');
    [c.width, c.height] = [im.naturalWidth, im.naturalHeight];
    c.getContext('2d').drawImage(im, 0, 0);
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let h = 0;
    for (let i = 0; i < d.length; i += 4) h = (h * 31 + d[i] + d[i + 1] * 3 + d[i + 2] * 7) >>> 0;
    document.querySelector('#modalCard [data-close]').click();
    return [im.naturalWidth, im.naturalHeight, h];
  })()`);
  await w.start();
  const one = await size();
  const pic = await picture();
  await w.settings();
  await w.t.shot('normal');
  const shown = () => w.b.ev(`document.querySelector('[data-size-seg] [aria-pressed="true"]').textContent`);
  eq(await shown(), 'Normal', 'at first');
  for (const [k, name, f] of [['larger', 'Larger', 1.3], ['large', 'Large', 1.15], ['larger', 'Larger', 1.3]]) {
    await w.t.press(`[data-size-seg] [data-v="${k}"]`);
    await w.t.until(`Math.abs(devicePixelRatio - ${one.r * f}) < 0.02`, `it doesn’t become ${name}`);
    await w.t.until(`document.querySelector('[data-size-seg] [aria-pressed="true"]').textContent === '${name}'`, `${name} isn’t marked`);
  }
  const big = await size();
  expect(Math.abs(big.w * 1.3 - one.w) < 4, `the window itself changed: ${JSON.stringify([one, big])}`);
  const inside = async () => {
    const r = await w.b.ev(`(() => { const r = document.querySelector('#modalCard').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom, innerWidth, innerHeight, document.documentElement.scrollWidth]; })()`);
    expect(r[0] >= 0 && r[1] >= 0 && r[2] <= r[4] && r[3] <= r[5] && r[6] <= r[4] + 1, // (a part of a pixel)
       `Settings doesn’t fit at Larger: ${r}`);
  };
  await new Promise((r) => setTimeout(r, 400));
  await inside();
  await w.t.shot('larger-settings');
  await w.b.ev(`(document.querySelector('[data-set-tab="safe"]').click(), 1)`);
  await w.t.shot('larger-backup');
  await w.done();
  await w.t.shot('larger-timeline');
  eq(await picture(), pic, 'a saved picture at Larger');
  // Larger makes the window a narrow one: at every width the header's last button stays in it.
  const out = [];
  for (let width = 640; width <= 1400; width += 20) {
    await w.b.cdp('Emulation.setDeviceMetricsOverride', { width, height: 700, deviceScaleFactor: 1, mobile: false });
    const [r, inner] = await w.b.ev(`new Promise((ok) => requestAnimationFrame(() => ok([document.querySelector('#menuBtn').getBoundingClientRect().right, innerWidth])))`);
    if (r > inner - 6) out.push(`${inner}: ${Math.round(r - inner)}`);
  }
  await w.b.cdp('Emulation.clearDeviceMetricsOverride');
  eq(out, [], 'widths at which the header sticks out');
  await w.close();
  // Remembered; and not part of the life itself.
  eq(JSON.parse(fs.readFileSync(path.join(w.userData, 'look.json'), 'utf8')), { textSize: 'larger' }, 'what is kept');
  expect(!('textSize' in w.saved()), 'it is in the life');
  await w.start();
  await w.t.until(`Math.abs(devicePixelRatio - ${one.r * 1.3}) < 0.02`, 'it isn’t remembered');
  await w.settings();
  eq(await shown(), 'Larger', 'after a new start');
  await w.t.press('[data-size-seg] [data-v="normal"]');
  await w.t.until(`Math.abs(devicePixelRatio - ${one.r}) < 0.02`, 'Normal doesn’t come back');
  await w.close();
  // A damaged file: as normal.
  for (const bad of ['{"textSize":"huge"}', 'null', '{"textSi', '{"textSize":"constructor"}']) {
    fs.writeFileSync(path.join(w.userData, 'look.json'), bad);
    await w.start();
    eq((await size()).r, one.r, `with ${bad}`);
    await w.close();
  }
});

const look = ({ shots } = {}) => life('look', shots, async (w) => {
  const seen = () => w.b.ev(`({ ch: !!document.querySelector('#chaptersWrap').offsetHeight, life: !!document.querySelector('#overviewWrap').offsetHeight, age: [...document.querySelectorAll('#axis text')].some((x) => x.textContent === 'AGE'), lanes: document.querySelector('#lanesWrap').clientHeight })`);
  const view = () => w.b.ev('(({ start, end }) => [Math.round(start / 864e5), Math.round(end / 864e5)])(__allmylifeUndo.view())');
  const press = (k) => w.t.press(`[data-show] [data-v="${k}"]`);
  await w.start();
  const all = await seen();
  eq([all.ch, all.life, all.age], [true, true, true], 'at first');
  await w.settings();
  eq(await w.b.ev(`document.querySelector('[data-open-seg] [aria-pressed="true"]').textContent`), 'Where I left off', 'at first');
  for (const k of ['chapters', 'age', 'life']) await press(k);
  await w.t.until(`document.querySelector('#overviewWrap').hidden`, 'the rows stay');
  await new Promise((r) => setTimeout(r, 200));
  const none = await seen();
  eq([none.ch, none.life, none.age], [false, false, false], 'all three off');
  expect(none.lanes > all.lanes + 40, // (the line about backups came in between, 42 px)
    `the layers get no room: ${all.lanes} → ${none.lanes}`);
  await w.b.ev(`(document.querySelector('[data-show]').scrollIntoView({ block: 'center' }), 1)`);
  await w.t.shot('settings');
  await w.done();
  await w.t.shot('none');
  await w.kept();
  eq(w.saved().hide, ['chapters', 'age', 'life'], 'what is saved');
  // A chapter that is added meanwhile isn't lost from sight without a word.
  await w.b.ev(`(__allmylifeUndo.chapterForm(Date.UTC(2015, 0, 1)), document.querySelector('.chapter-form [name="name"]').value = 'فصل 🎈', document.querySelector('.chapter-form').requestSubmit(), 1)`);
  await w.t.until(`/^“فصل 🎈” was added\\. Chapters are hidden on your timeline\\./.test(document.querySelector('#toast span').textContent)`, 'nothing says where the chapter is');
  await w.t.press('#toast button');
  await w.t.until(`document.querySelector('#chaptersWrap').offsetHeight`, 'the chapters don’t come back');
  await w.kept();
  await w.close();

  // ─── what it opens with ───
  const put = (f) => w.edit((d) => f(d));
  const at = async (openOn, f) => {
    put((d) => { d.settings.openOn = openOn; if (f) f(d); });
    await w.start();
    return w.b.ev(`new Promise((r) => setTimeout(() => r(__allmylifeOnThisDay.state().open), 400))`);
  };
  await w.start();
  const whole = await view();
  await w.b.ev(`(__allmylifeUndo.view(Date.UTC(2015, 0, 1), Date.UTC(2016, 0, 1)), 1)`);
  await new Promise((r) => setTimeout(r, 700));
  const left = await view();
  expect(left[0] !== whole[0], 'the years didn’t move');
  await w.settings();
  await w.t.press('[data-open-seg] [data-v="life"]');
  await w.done();
  await w.kept();
  await w.close();
  eq([w.saved().openOn, w.saved().hide], ['life', ['age', 'life']], 'what is saved');
  await w.start();
  eq(await view(), whole, 'my whole life');
  await w.b.ev(`(__allmylifeUndo.view(Date.UTC(2015, 0, 1), Date.UTC(2016, 0, 1)), 1)`);
  await new Promise((r) => setTimeout(r, 700));
  await w.close();
  // On this day, with nothing for today: where they left off.
  const [y, m, d] = today().split('-');
  put((x) => (x.events = x.events.filter((e) => !String(e.start).endsWith(`-${m}-${d}`))));
  eq(await at('otd'), false, 'On this day without memories');
  eq(await view(), left, 'where they left off');
  await w.close();
  eq(await at('otd', (x) => x.events.push({ id: 'otdnow', layerId: x.layers[0].id, title: 'عيد 🎂', start: `${y - 3}-${m}-${d}`, end: null, precision: 'day', tags: [], photos: [], videos: [] })), true, 'On this day with a memory');
  await w.t.shot('otd');
  await w.close();
  // Only a chapter that began on this day: that is something to show too.
  eq(await at('otd', (x) => { x.events = x.events.filter((e) => e.id !== 'otdnow'); x.chapters.push({ id: 'chnow', name: 'بيت جديد', start: `${y - 5}-${m}-${d}`, end: `${y - 4}-01-15`, color: '#7b62e0' }); }), true, 'On this day with a chapter');
  await w.close();
  // Damaged: as if nothing was chosen.
  put((x) => (x.settings.hide = { chapters: 1 }));
  eq(await at('nonsense'), false, 'damaged settings');
  eq((({ ch, life: l, age }) => [ch, l, age])(await seen()), [true, true, true], 'rows with damaged settings');
  await w.close();
});
module.exports = { textSize, look };
