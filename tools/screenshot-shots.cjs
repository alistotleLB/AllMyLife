'use strict';
// The README screenshots. Each opens one screen of the demo life (demo/demo-timeline.json).
const ev = (id) => `#lanes [data-ev="${id}"]`;
const menu = async (t, act) => {
  await t.click('#menuBtn');
  await t.click(`#menu [data-act="${act}"]`, { wait: 1500 });
};

// One of the Explore menu's rows, by its words.
const explore = async (t, words) => {
  await t.click('#exploreBtn');
  await t.click({ js: `[...document.querySelectorAll('#ctxMenu button, #ctxMenu [role=menuitem]')].find((x) => x.textContent.includes(${JSON.stringify(words)}))` }, { wait: 1800 });
};

// Imports the made-up Facebook backup (tests/fixtures, Maya Okafor) and opens one of its days in the day sheet.
const fbDay = (day, part = 'posts', then) => async (t) => {
  await t.ev(`__allmylifeImport.run(null, { categories: 'all' }).then((r) => r.ok)`);
  await t.sleep(600);
  const id = await t.ev(`__allmylifeUndo.data().events.filter((e) => e.source && e.source.day === '${day}').sort((a, b) => (b.source.part === '${part}') - (a.source.part === '${part}') || ('${part}' === 'media') * ((b.source.pics ? 1 : 0) - (a.source.pics ? 1 : 0)))[0].id`);
  const title = await t.ev(`__allmylifeUndo.data().events.find((e) => e.id === ${JSON.stringify(id)}).title`);
  await t.ev(`(() => { const s = document.querySelector('#search'); s.focus(); s.value = ${JSON.stringify(title.slice(0, 18))}; s.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
  await t.sleep(500);
  await t.click(`#searchResults [data-id="${id}"]`, { wait: 1200 });
  if (then) await then(t);
};
// Types into the open memory form the way a person would (each box fires 'input').
const formFill = (title, year) => `(() => { const set = (n, v) => { const el = document.querySelector('.ev-form [name=' + n + ']'); if (!el) return; el.focus(); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }; set('title', ${JSON.stringify(title)}); set('sy', ${JSON.stringify(year)}); return 1; })()`;
// Searches, then leaves the box, as after opening a result.
const searchFor = (q) => `(async () => { const s = document.querySelector('#search'); s.focus(); s.value = ${JSON.stringify(q)}; s.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((r) => setTimeout(r, 500)); s.blur(); document.body.dispatchEvent(new MouseEvent('click', { bubbles: true })); await new Promise((r) => setTimeout(r, 500)); return 1; })()`;

// Gives a memory made-up photos (drawn here, never real ones) and, optionally, a note and a title,
// then opens its card with the keyboard.
const peekCard = (id, { photos = 2, cover = false, note = null, title = null } = {}) => async (t) => {
  await t.key('f');
  await t.ev(`(async () => {
    const scenes = [['#f6b04a', '#3b2a4f'], ['#7cc3e8', '#2f5d3a'], ['#f08a7e', '#2b2f55'], ['#c9e07a', '#40513a'], ['#e8c39e', '#5a3d2b']];
    const list = [];
    for (let i = 0; i < ${photos}; i++) {
      const c = new OffscreenCanvas(640, 400);
      const g = c.getContext('2d');
      const lg = g.createLinearGradient(0, 0, 0, 400);
      lg.addColorStop(0, scenes[i % 5][0]); lg.addColorStop(1, scenes[i % 5][1]);
      g.fillStyle = lg; g.fillRect(0, 0, 640, 400);
      for (let k = 0; k < 40; k++) { g.fillStyle = 'rgba(255,240,200,' + (0.3 + (k % 5) / 8) + ')'; g.beginPath(); g.arc((k * 97 + i * 53) % 640, 40 + (k * 37) % 160, 3 + (k % 4), 0, 7); g.fill(); }
      g.fillStyle = 'rgba(0,0,0,0.38)';
      g.beginPath(); g.ellipse(180 + i * 50, 400, 140, 120, 0, 0, 7); g.fill();
      g.beginPath(); g.ellipse(450, 400, 110, 160, 0, 0, 7); g.fill();
      const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
      const name = 'shot' + i + 'x' + Date.now().toString(36);
      for (const f of [name + '.jpg', name + '.thumb.jpg']) await fetch('api/photos/' + f, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
      list.push({ id: 'ph' + i, file: name + '.jpg', thumb: name + '.thumb.jpg', w: 640, h: 400 });
    }
    __allmylifeUndo.change((d) => {
      const e = d.events.find((x) => x.id === ${JSON.stringify(id)});
      e.photos = list; e.cover = null; e.noCover = ${!cover};
      ${note != null ? `e.notes = ${JSON.stringify(note)};` : ''}
      ${title != null ? `e.title = ${JSON.stringify(title)};` : ''}
    });
    await new Promise((r) => setTimeout(r, 400));
    const bar = document.querySelector('#lanes [data-ev="${id}"]');
    if (bar) { bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return 1; }
    // Off screen in a small window: open it from the search instead.
    const s = document.querySelector('#search');
    s.focus(); s.value = __allmylifeUndo.data().events.find((x) => x.id === ${JSON.stringify(id)}).title.slice(0, 12);
    s.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 500));
    document.querySelector('#searchResults button[data-id="${id}"]').click();
    return 1;
  })()`);
  await t.sleep(800);
};
const NOTE = 'We filled the garden with fairy lights and Grandma danced with every one of her grandchildren, then made a speech nobody will forget.';

// ⋯ → Import from Facebook…, handed a folder as the folder picker would: the made-up Maya Okafor backup
// (tests/fixtures, through the dev source), or a folder that isn't a backup.
const fbScreen = (then, folder = 'backup') => async (t) => {
  await t.ev(`(async () => { for (let i = 0; i < 20; i++) { const m = document.querySelector('#modal'); if (m && !m.hidden) { const b = [...m.querySelectorAll('button')].find((x) => /^Done$/.test(x.textContent.trim())); if (b) b.click(); return 1; } await new Promise((r) => setTimeout(r, 150)); } return 0; })()`);
  await menu(t, 'social');
  await t.ev(folder === 'backup'
    ? `(async () => { const dev = await LLImport.devSource(); const files = []; for (const x of await dev.list()) { const f = new File([await dev.file(x.path)], x.path.split('/').pop()); Object.defineProperty(f, 'webkitRelativePath', { value: 'facebook-mayaokafor-2025/' + x.path }); files.push(f); } __allmylifeImportScreen.files(files); for (let i = 0; i < 80 && !(__allmylifeImportScreen.state().step === 'choose' && __allmylifeImportScreen.state().calc); i++) await new Promise((r) => setTimeout(r, 100)); return 1; })()`
    : `(() => { const f = new File(['hello'], 'list.txt'); Object.defineProperty(f, 'webkitRelativePath', { value: 'Holiday notes/list.txt' }); __allmylifeImportScreen.files([f]); return 1; })()`);
  await t.sleep(900);
  if (then) await then(t);
};
// Holds every photo upload after the first three, so the import stays on "Copying photo…" for the picture.
const slowUploads = `(() => { const f0 = window.fetch; let n = 0; window.fetch = (u, o) => (o && o.method === 'PUT' && /api\\/photos\\//.test(String(u)) ? new Promise((r) => setTimeout(r, ++n > 8 ? 60000 : 250 * n)).then(() => f0(u, o)) : f0(u, o)); return 1; })()`;

module.exports = [
  { name: '01-whole-life', steps: async (t) => t.key('f') },
  { name: '02-memory-card', steps: async (t) => { await t.key('f'); await t.click(ev('e65'), { wait: 900 }); } },
  { name: '03-your-map', steps: async (t) => { await t.click('#mapBtn', { wait: 1500 }); await t.click('.md-place[title^="Lisbon"]', { wait: 900 }); }, settle: 1500 },
  { name: '04-life-in-numbers', steps: async (t) => explore(t, 'Your life in numbers') },
  { name: '05-snapshot', steps: async (t) => explore(t, 'Snapshot') },
  { name: '06-dark-mode', dark: true, steps: async (t) => t.key('f') },
  // Chidinma's profile: made-up details, as in the rest of the demo life.
  { name: '07-people', steps: async (t) => {
    await t.ev(`(__allmylifeUndo.change((d) => { Object.assign(d.people.find((p) => p.name === 'Chidinma'), { rel: 'friend', met: '2001-09', cc: 'NG', country: 'Nigeria', how: 'First week at Queen’s College Ibadan. We were put at the same desk and argued about jollof for a whole term.', phone: '+234 803 555 0142', email: 'chidinma@example.com', notes: 'Birthday 14 March. Prefers voice notes to texts.' }); }), 1)`);
    await t.key('f');
    await t.click('#peopleBtn', { wait: 700 });
    await t.ev(`[...document.querySelectorAll('#peopleWin [data-pp-open]')].find((x) => x.textContent.includes('Chidinma')).click(), 1`);
    await t.sleep(900);
  } },
  { name: '08-your-photos', steps: async (t) => {
    // Fuller months: the Cape Town wedding and the Lisbon spring get a few of the other photos.
    await t.ev(`(__allmylifeUndo.change((d) => {
      const e = (id) => d.events.find((x) => x.id === id);
      const give = (to, from) => from.forEach((id) => { e(to).photos.push(...e(id).photos); e(id).photos = []; e(id).cover = null; });
      give('e75', ['e14', 'e74']); give('e45', ['e65', 'e53']);
    }), 1)`);
    await t.key('f');
    await t.click('#photosBtn', { wait: 1200 });
    await t.ev('document.activeElement.blur(), 1');
  } },
  // Check-only screens (taken with --out, never in the README).
  { name: '11-country-card', check: true, dark: true, steps: async (t) => { await t.key('f'); await t.ev(`(() => { const el = [...document.querySelectorAll('#lanes [data-ev]')].find((g) => /^United Kingdom/.test(g.getAttribute('aria-label') || '')); el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return 1; })()`); await t.sleep(700); } },
  { name: '12-help-menu', check: true, steps: async (t) => { await t.click('#menuBtn'); await t.click('#menu [data-sub]'); } },
  { name: '13-settings', check: true, steps: async (t) => menu(t, 'settings') },
  { name: '14-title-warning', check: true, steps: async (t) => { await t.click('#addBtn', { wait: 300 }); await t.click('#ctxMenu [data-ci="0"]', { wait: 700 }); await t.click('.ev-form [type=submit]'); } },
  { name: '15-small-window', check: true, small: true, steps: async (t) => t.key('f') },
  // Group A (1.8.0): the steadier form, the search bar, the card's close button.
  { name: '17-added-message', check: true, steps: async (t) => { await t.click('#addBtn', { wait: 300 }); await t.click('#ctxMenu [data-ci="0"]', { wait: 700 }); await t.ev(formFill('Trip to Lisbon', '2019')); await t.sleep(700); await t.click('.ev-form [type=submit]', { wait: 600 }); } },
  { name: '18-search-bar', check: true, steps: async (t) => { await t.key('f'); await t.ev(searchFor('Ibadan')); } },
  { name: '19-search-bar-small', check: true, small: true, steps: async (t) => { await t.key('f'); await t.ev(searchFor('a very long search for the house in Ibadan')); } },
  { name: '20-card-scrolled', check: true, steps: async (t) => { await t.key('f'); await t.click(ev('e9'), { wait: 900 }); await t.ev(`(() => { const st = document.querySelector('.card-stage'); if (st) st.scrollTop = st.scrollHeight; return 1; })()`); await t.sleep(600); } },
  // The card's peek: the note's first lines and the other photos under the date.
  { name: '21-card-peek', check: true, steps: peekCard('e65', { note: NOTE }) },
  { name: '22-card-peek-dark', check: true, dark: true, steps: peekCard('e65', { note: NOTE }) },
  { name: '23-card-peek-photo', check: true, dark: true, steps: peekCard('e65', { photos: 6, cover: true, note: NOTE }) },
  { name: '24-card-peek-flag', check: true, steps: peekCard('e2', { photos: 2, note: 'Ten years of rain, friends for life, and the job that started everything. I still miss the Sunday markets.' }) },
  { name: '25-card-peek-small', check: true, small: true, steps: peekCard('e65', { photos: 3, note: NOTE, title: 'Grandma’s 80th birthday party in the garden' }) },
  { name: '26-card-peek-narrow', check: true, small: true, steps: async (t) => { await t.cdp('Emulation.setDeviceMetricsOverride', { width: 520, height: 700, deviceScaleFactor: 1, mobile: false }); await t.sleep(600); await peekCard('e65', { photos: 4, note: NOTE })(t); } },
  { name: '27-card-peek-note-only', check: true, steps: peekCard('e65', { photos: 0 }) },
  { name: '80-form-empty', check: true, steps: newForm },
  { name: '81-form-empty-dark', check: true, dark: true, steps: newForm },
  { name: '82-form-filled', check: true, dark: true, steps: filledForm },
  { name: '82b-form-filled-light', check: true, steps: filledForm },
  { name: '83-form-layer-menu', check: true, steps: layerForm },
  { name: '83b-form-layer-menu-dark', check: true, dark: true, steps: layerForm },
  { name: '84-form-color-menu', check: true, steps: async (t) => { await newForm(t); await t.ev(formFill('Our wedding day', '2012')); await t.click('.ev-form [data-color-btn]'); } },
  { name: '85-form-country', check: true, steps: async (t) => editForm(t, 'e2') },
  { name: '86-form-post-details', check: true, steps: fbDay('2019-03-02', 'posts', (t) => t.click('#daySheet .ds-post:nth-child(2) [data-ds-post-edit]', { wait: 900 })) },
  { name: '87-form-narrow', check: true, small: true, steps: async (t) => { await t.cdp('Emulation.setDeviceMetricsOverride', { width: 520, height: 700, deviceScaleFactor: 1, mobile: false }); await t.sleep(600); await filledForm(t); } },
  { name: '88-form-searching', check: true, steps: async (t) => { await newForm(t); await t.ev(`(() => { const q = document.querySelector('[data-media-q]'); q.scrollIntoView({ block: 'center' }); q.focus(); q.value = 'do'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`); await t.sleep(300); } },
  // A photo-cover period (three round buttons, two facts): the peek moves beside the facts.
  { name: '27b-card-peek-period', check: true, dark: true, steps: peekCard('e9', { photos: 6, cover: true, note: NOTE }) },
  // Photo import: a group on the day of a memory you already have (Surprise 30th in Sintra) offers Add to it.
  { name: '32-photo-import-add-to', check: true, steps: async (t) => photoImport(t) },
  // The day sheet for imported days (made-up backup).
  { name: '41-day-sheet-posts', check: true, steps: fbDay('2019-03-02') },
  { name: '42-day-sheet-video', check: true, steps: fbDay('2019-04-14', 'posts', (t) => t.ev(`document.querySelector('#daySheet .ds-page').scrollTop = 99999; 1`)) },
  { name: '43-day-sheet-photos', check: true, steps: fbDay('2019-03-10', 'media') },
  { name: '44-day-sheet-dark', check: true, dark: true, steps: fbDay('2019-03-02') },
  { name: '45-day-sheet-small', check: true, small: true, steps: fbDay('2019-03-02') },
  // One post's own details, and its Edit post form (pictures and More details only).
  { name: '46-day-sheet-edit-post', check: true, steps: fbDay('2019-03-02', 'posts', async (t) => {
    await t.ev(`__allmylifeUndo.change((d) => { const ev = d.events.find((e) => e.source && e.source.part === 'posts' && e.source.day === '2019-03-02'); const p = ev.posts[0]; p.colorId = d.colors[0].id; p.people = d.people.slice(0, 2).map((x) => x.id); p.tags = ['lagos']; }, 'Details'); 1`);
    await t.sleep(400);
    await t.click('#daySheet .ds-post:nth-child(2) [data-ds-post-edit]', { wait: 900 });
  }) },
  { name: '47-day-sheet-photos-form', check: true, steps: fbDay('2019-03-10', 'media', (t) => t.click('#daySheet [data-ds-edit], #daySheet [data-ds-post-edit]', { wait: 900 })) },
  { name: '48-day-sheet-edit-post-small', check: true, small: true, steps: fbDay('2019-03-02', 'posts', (t) => t.click('#daySheet [data-ds-post-edit]', { wait: 900 })) },
  // The guided Facebook import (⋯ → Import from Facebook…), on the made-up backup.
  { name: '49-fb-import-choose', check: true, steps: fbScreen() },
  { name: '50-fb-import-importing', check: true, dark: true, steps: fbScreen(async (t) => { await t.ev(slowUploads); await t.click('#fbiGo', { wait: 3500 }); }) },
  { name: '51-fb-import-done', check: true, steps: fbScreen(async (t) => { await t.click('#fbiGo'); await t.ev(`(async () => { for (let i = 0; i < 150 && __allmylifeImportScreen.state().step !== 'done'; i++) await new Promise((r) => setTimeout(r, 100)); return 1; })()`); }) },
  { name: '52-fb-import-error', check: true, dark: true, steps: fbScreen(null, 'other') },
  // The crowded day layer: about 3,600 made-up imported days as month columns (whole life) and beads (four months).
  { name: '60-day-layer-months', check: true, steps: dayLayer(Date.UTC(1988, 0, 1), Date.UTC(2026, 0, 1)) },
  { name: '61-day-layer-beads', check: true, steps: dayLayer(Date.UTC(2014, 8, 1), Date.UTC(2015, 0, 1)) },
  { name: '62-day-layer-dark', check: true, dark: true, steps: dayLayer(Date.UTC(2014, 10, 28), Date.UTC(2015, 0, 3)) },
  // On this day (1.11.0): the panel beside the timeline, its empty state, a small window, and imported posts.
  { name: '63-on-this-day', check: true, steps: async (t) => { await t.key('f'); await t.ev(`__allmylifeOnThisDay.open('03-14')`); await t.sleep(900); } },
  { name: '64-on-this-day-empty', check: true, steps: async (t) => { await t.key('f'); await t.ev(`__allmylifeOnThisDay.open('08-08')`); await t.sleep(900); } },
  { name: '67-on-this-day-dark', check: true, dark: true, steps: async (t) => { await t.key('f'); await t.ev(`__allmylifeOnThisDay.open('03-14')`); await t.sleep(900); } },
  // Today beside the date boxes of a new memory, and a picked import folder while it opens.
  // Where the backup is from, in dark mode, Facebook chosen and the pointer over Instagram (each in its colour).
  { name: '70-fb-import-platforms', check: true, dark: true, steps: async (t) => { await t.ev("(async () => { for (let i = 0; i < 20; i++) { const m = document.querySelector('#modal'); if (m && !m.hidden) { const b = [...m.querySelectorAll('button')].find((x) => /^Done$/.test(x.textContent.trim())); if (b) b.click(); return 1; } await new Promise((r) => setTimeout(r, 150)); } return 0; })()"); await menu(t, 'social'); await t.click('#fbDrawer [data-kind="facebook"]'); const r = await t.ev("(() => { const b = document.querySelector('#fbDrawer [data-kind=\"instagram\"]').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()"); await t.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x, y: r.y }); await t.sleep(400); } },
  { name: '69-fb-import-opening', check: true, steps: async (t) => { await t.ev("(async () => { for (let i = 0; i < 20; i++) { const m = document.querySelector('#modal'); if (m && !m.hidden) { const b = [...m.querySelectorAll('button')].find((x) => /^Done$/.test(x.textContent.trim())); if (b) b.click(); return 1; } await new Promise((r) => setTimeout(r, 150)); } return 0; })()"); await menu(t, 'social'); await t.ev("(() => { document.querySelector('#fbFolderInput').click = () => {}; document.querySelector('#fbDrawer [data-fbi=\"choose\"]').click(); window.dispatchEvent(new Event('focus')); return 1; })()"); await t.sleep(900); } },
  { name: '65-on-this-day-small', check: true, small: true, steps: async (t) => { await t.key('f'); await t.ev(`__allmylifeOnThisDay.open('03-14')`); await t.sleep(900); } },
  { name: '66-on-this-day-posts', check: true, steps: async (t) => {
    await t.ev(`__allmylifeImport.run(null, { categories: 'all' }).then((r) => r.ok)`);
    await t.sleep(600);
    await t.key('f');
    await t.ev(`(() => { let best = ['01-01', 0]; for (let m = 1; m <= 12; m++) for (let d = 1; d <= 31; d++) { const md = String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0'); const r = __allmylifeOnThisDay.find(md); if (r.years.length > best[1]) best = [md, r.years.length]; } __allmylifeOnThisDay.open(best[0]); return best; })()`);
    await t.sleep(1200);
  } },
];

// Adds two imported layers of made-up days (tests/day-layer.cjs makeDays, with pictures drawn here),
// then shows the stretch of time from a to z with the imported layers in view.
function dayLayer(a, z) {
  const { makeDays } = require('../tests/day-layer.cjs');
  return async (t) => {
    await t.ev(`(async () => { for (let i = 0; i < 20; i++) { const m = document.querySelector('#modal'); if (m && !m.hidden) { const b = [...m.querySelectorAll('button')].find((x) => /^Done$/.test(x.textContent.trim())); if (b) b.click(); return 1; } await new Promise((r) => setTimeout(r, 150)); } return 0; })()`);
    await t.ev(`(async () => {
      const scenes = [['#f6b04a', '#3b2a4f'], ['#7cc3e8', '#2f5d3a'], ['#f08a7e', '#2b2f55'], ['#c9e07a', '#40513a'], ['#e8c39e', '#5a3d2b']];
      const stems = ['fbdlphotoa1', 'fbdlphotob2', 'fbdlphotoc3', 'fbdlphotod4', 'fbdlposter1'];
      for (let i = 0; i < stems.length; i++) {
        const c = new OffscreenCanvas(160, 120);
        const g = c.getContext('2d');
        const lg = g.createLinearGradient(0, 0, 0, 120);
        lg.addColorStop(0, scenes[i][0]); lg.addColorStop(1, scenes[i][1]);
        g.fillStyle = lg; g.fillRect(0, 0, 160, 120);
        g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.ellipse(60 + i * 12, 120, 45, 55, 0, 0, 7); g.fill();
        const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
        for (const f of [stems[i] + '.jpg', stems[i] + '.thumb.jpg']) await fetch('api/photos/' + f, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
      }
      const days = (${makeDays.toString()})({ posts: 'fbp', media: 'fbm', photo: (i) => stems[i % 4], poster: 'fbdlposter1' });
      const L = (id, name, color, glyph) => ({ id, name, icon: '', glyph, color, kind: 'moment', places: '', size: 32, hidden: false, folded: false, locked: false });
      __allmylifeUndo.change((d) => { d.layers.push(L('fbp', 'Facebook posts', '#5468c4', ''), L('fbm', 'Facebook photos', '#1d7f97', 'camera')); d.events.push(...days); }, 'Made-up imported days');
      return 1;
    })()`);
    await t.sleep(500);
    await t.ev(`(__allmylifeDayLayer.show(${a}, ${z}), document.querySelector('#lanesWrap').scrollTop = 99999, 1)`);
    await t.sleep(500);
  };
}

// The memory form (refined B, 15 Dec 2026): empty, filled, its two menus open, a country, an imported post, a narrow window.
async function closeWhatsNew(t) {
  await t.ev(`(async () => { for (let i = 0; i < 20; i++) { const m = document.querySelector('#modal'); if (m && !m.hidden) { const b = [...m.querySelectorAll('button')].find((x) => /^Done$/.test(x.textContent.trim())); if (b) b.click(); return 1; } await new Promise((r) => setTimeout(r, 100)); } return 0; })()`);
  await t.sleep(400);
}
async function newForm(t) {
  await closeWhatsNew(t);
  await t.click('#addBtn', { wait: 300 }); await t.click('#ctxMenu [data-ci="0"]', { wait: 700 });
}
// Opens a memory's form: its card with the keyboard, then Edit.
async function editForm(t, id) {
  await closeWhatsNew(t);
  await t.key('f');
  await t.ev(`(() => { const bar = document.querySelector('#lanes [data-ev="${id}"]'); bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return 1; })()`);
  await t.sleep(700);
  await t.click('#popover [data-edit]', { wait: 900 });
}
// A home with a note, a made-up photo (drawn here), a song, a place and a person: like the mockup's.
async function filledForm(t) {
  await closeWhatsNew(t);
  await t.ev(`(async () => {
    const c = new OffscreenCanvas(640, 480);
    const g = c.getContext('2d');
    const lg = g.createLinearGradient(0, 0, 0, 480);
    lg.addColorStop(0, '#f3d9a4'); lg.addColorStop(1, '#6b4a2f');
    g.fillStyle = lg; g.fillRect(0, 0, 640, 480);
    g.fillStyle = '#cfe6f2'; g.fillRect(250, 60, 300, 260);
    g.fillStyle = 'rgba(60,40,25,0.7)'; g.fillRect(392, 60, 14, 260); g.fillRect(250, 182, 300, 12);
    g.fillStyle = '#3f7a3a'; g.beginPath(); g.ellipse(140, 360, 70, 110, 0, 0, 7); g.fill();
    const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
    const name = 'formshot' + Date.now().toString(36);
    for (const f of [name + '.jpg', name + '.thumb.jpg']) await fetch('api/photos/' + f, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
    const song = { id: 'so_dogdays', ...LLSongs.byHand('Dog Days Are Over', 'Florence + The Machine'), year: '2008' };
    __allmylifeUndo.change((d) => {
      const e = d.events.find((x) => x.id === 'e12');
      e.title = 'First apartment in Hackney';
      e.notes = 'Tiny kitchen, loud neighbours, best two years.';
      e.start = '2016-03'; e.end = '2018-08';
      e.photos = [{ id: 'fph1', file: name + '.jpg', thumb: name + '.thumb.jpg', w: 640, h: 480 }];
      e.place = { name: 'Hackney, London', lat: 51.545, lon: -0.055, cc: 'GB' };
      e.people = ['p4'];
      d.songs = [...(d.songs || []), song];
      e.songs = [song.id];
    });
    return 1;
  })()`);
  await t.sleep(400);
  await editForm(t, 'e12');
}

// Add memory, a title, then the keyboard moves the Layer choice two to the right (so the focus ring shows).
async function layerForm(t) {
  // What's new may come up first (the demo life saw an older version): wait for it a moment and close it.
  await t.ev(`(async () => { for (let i = 0; i < 20; i++) { const m = document.querySelector('#modal'); if (m && !m.hidden) { const b = [...m.querySelectorAll('button')].find((x) => /^Done$/.test(x.textContent.trim())); if (b) b.click(); return 1; } await new Promise((r) => setTimeout(r, 150)); } return 0; })()`);
  await t.sleep(400);
  await t.click('#addBtn', { wait: 300 }); await t.click('#ctxMenu [data-ci="0"]', { wait: 700 });
  await t.ev(formFill('Our wedding day', '2012'));
  await t.click('.ev-form [data-layer-btn]');
  await t.key('ArrowDown');
  await t.key('ArrowDown');
}

// Drops made-up photos (drawn here, each with its own EXIF date, one with none) on the timeline,
// then rests the mouse on a name you can edit, so its outline shows.
async function photoImport(t) {
  await t.ev(`(async () => { for (let i = 0; i < 20; i++) { const m = document.querySelector('#modal'); if (m && !m.hidden) { const b = [...m.querySelectorAll('button')].find((x) => /^Done$/.test(x.textContent.trim())); if (b) b.click(); return 1; } await new Promise((r) => setTimeout(r, 150)); } return 0; })()`);
  await t.sleep(400);
  await t.ev(`(async () => {
    const exif = (date) => {
      const s = date.replace(/-/g, ':') + ' 12:00:00\\0';
      const b = new Uint8Array(44 + s.length);
      const v = new DataView(b.buffer);
      b.set([0x49, 0x49]); v.setUint16(2, 42, true); v.setUint32(4, 8, true);
      v.setUint16(8, 1, true); v.setUint16(10, 0x8769, true); v.setUint16(12, 4, true); v.setUint32(14, 1, true); v.setUint32(18, 26, true);
      v.setUint16(26, 1, true); v.setUint16(28, 0x9003, true); v.setUint16(30, 2, true); v.setUint32(32, s.length, true); v.setUint32(36, 44, true);
      for (let i = 0; i < s.length; i++) b[44 + i] = s.charCodeAt(i);
      return b;
    };
    const scenes = [['#f6b04a', '#3b2a4f'], ['#7cc3e8', '#2f5d3a'], ['#f08a7e', '#2b2f55'], ['#c9e07a', '#40513a'], ['#e8c39e', '#5a3d2b']];
    const dt = new DataTransfer();
    const dates = ['2019-06-02', '2019-06-03', '2020-03-14', '2021-05-09', ''];
    for (let i = 0; i < dates.length; i++) {
      const c = document.createElement('canvas');
      c.width = 240; c.height = 180;
      const g = c.getContext('2d');
      const lg = g.createLinearGradient(0, 0, 0, 180);
      lg.addColorStop(0, scenes[i][0]); lg.addColorStop(1, scenes[i][1]);
      g.fillStyle = lg; g.fillRect(0, 0, 240, 180);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.ellipse(80 + i * 20, 180, 60, 70, 0, 0, 7); g.fill();
      let out = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85))).arrayBuffer());
      if (dates[i]) {
        const x = exif(dates[i]);
        const app1 = new Uint8Array(10 + x.length);
        new DataView(app1.buffer).setUint16(0, 0xffe1); new DataView(app1.buffer).setUint16(2, 8 + x.length);
        app1.set([0x45, 0x78, 0x69, 0x66, 0, 0], 4); app1.set(x, 10);
        const j = new Uint8Array(out.length + app1.length);
        j.set(out.subarray(0, 2)); j.set(app1, 2); j.set(out.subarray(2), 2 + app1.length);
        out = j;
      }
      dt.items.add(new File([out], 'scan' + i + '.jpg', { type: 'image/jpeg' }));
    }
    const w = document.querySelector('#lanesWrap');
    w.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: 400, clientY: w.getBoundingClientRect().top + w.getBoundingClientRect().height * 0.75 }));
    for (let i = 0; i < 40 && !document.querySelector('.ph-import .ph-group'); i++) await new Promise((r) => setTimeout(r, 150));
    return 1;
  })()`);
  await t.sleep(600);
  const p = await t.ev(`(() => { const r = document.querySelector('.ph-import [data-title]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await t.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await t.sleep(300);
}
