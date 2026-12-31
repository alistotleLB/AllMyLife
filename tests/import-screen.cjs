#!/usr/bin/env node
/*
 * The guided Facebook import screen (⋯ → Import from Facebook…, docs/mockups/import-screen/plan.md):
 * the drawer's four steps, the live dry run and its preview layers on the timeline, Cancel, an error,
 * the empty states, a real import, Done and Undo.
 *
 *   node tests/import-screen.cjs                 the check
 *   node tests/import-screen.cjs --shots <dir>   the same, saving a screenshot at each step
 *
 * Headless Edge on a temp data folder (tests/browser.cjs), fed the made-up Maya Okafor backup
 * (tests/fixtures/facebook-html) as the folder picker would hand it over. No real memories or backups.
 * Exports check(), which resolves, or throws an Error with a plain-English message.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERSION = require('../package.json').version;
const FIXTURE = path.join(__dirname, 'fixtures', 'facebook-html');
const EXPECTED = path.join(__dirname, 'fixtures', 'facebook-expected.json');

function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}
function seed(dir) {
  fs.writeFileSync(path.join(dir, 'allmylife.json'), JSON.stringify({
    app: 'AllMyLife', version: 2, updatedAt: 'seed',
    settings: { name: 'Sample', birth: '1990-06-01', theme: 'auto', tourDone: true, seenVersion: VERSION },
    layers: [{ id: 'l1', name: 'Events', icon: '⭐', glyph: 'star', color: '#e2a614', kind: 'moment' }],
    events: [{ id: 'e1', layerId: 'l1', title: 'Seed memory', start: '2010-01-05' }, { id: 'e2', layerId: 'l1', title: 'Moved to Lagos', start: '2016-08-01' }],
  }));
}

async function check({ shots = null } = {}) {
  expect(fs.existsSync(FIXTURE) && fs.existsSync(EXPECTED), 'the Facebook fixture (tests/fixtures/facebook-html, facebook-expected.json) is missing');
  const want = JSON.parse(fs.readFileSync(EXPECTED, 'utf8')).reader;
  const browser = require('./browser.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-importscreen-'));
  seed(dir);
  process.env.ALLMYLIFE_IMPORT_DIR = FIXTURE;
  let b;
  try {
    b = await browser.open({ dataDir: dir, width: 1440, height: 900 });
  } finally {
    delete process.env.ALLMYLIFE_IMPORT_DIR;
  }
  const st = () => b.ev('__allmylifeImportScreen.state()');
  const text = (sel) => b.ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); return el ? el.textContent.replace(/\\s+/g, ' ').trim() : null; })()`);
  const imported = () => b.ev(`__allmylifeUndo.data().events.filter((e) => e.source).length`);
  const shot = async (name) => {
    if (!shots) return;
    await browser.sleep(500);
    await b.shot(path.join(shots, `${name}.png`));
  };
  // ⋯ → Import from social media…, then Facebook picked (pick: false leaves the platform unpicked).
  const open = async (pick = true) => {
    await b.click('#menuBtn');
    await b.click('#menu [data-sub="import"]');
    await b.click('#menu [data-act="social"]');
    await b.waitFor(`!document.querySelector('#fbDrawer').hidden && document.querySelector('#fbDrawer [data-fbi="choose"]')`, 3000).catch(() => { throw new Error('⋯ → Import from social media… did not open the drawer on its first step'); });
    if (pick) await b.click('#fbDrawer [data-fbi="plat"][data-kind="facebook"]');
  };
  // The fixture's files, as File objects with their paths inside the picked folder.
  const feed = async (which = 'fixture') => {
    await b.ev(which === 'fixture'
      ? `(async () => { const dev = await LLImport.devSource(); const files = []; for (const x of await dev.list()) { const f = new File([await dev.file(x.path)], x.path.split('/').pop()); Object.defineProperty(f, 'webkitRelativePath', { value: 'facebook-maya-okafor-2025-made-up-sample-backup/' + x.path }); files.push(f); } return __allmylifeImportScreen.files(files); })()`
      : `(() => { const f = new File(['hello'], 'readme.txt'); Object.defineProperty(f, 'webkitRelativePath', { value: 'Holiday notes/readme.txt' }); return __allmylifeImportScreen.files([f]); })()`);
  };
  const toChoose = async (preview = true) => {
    await feed();
    await b.waitFor(`__allmylifeImportScreen.state().step === 'choose' && __allmylifeImportScreen.state().calc${preview ? ` && document.querySelector('#lanes [data-fbi-edge="from"]')` : ''}`, 8000).catch(async () => { throw new Error(`the backup was not read into the choose step: ${JSON.stringify(await st())}`); });
    await browser.sleep(450); // the view's move to the backup's months
  };
  try {
    await b.waitFor(`window.__allmylifeImportScreen && window.LLFacebook && document.querySelector('#lanes [data-ev="e1"]')`, 10000).catch(() => { throw new Error('the app or its import screen did not load'); });
    const view0 = (await st()).view;

    // Step 1, and one error: a folder that isn't a backup.
    // One menu item; the window asks which platform first, and shows its how-to once picked.
    expect(await b.ev(`!document.querySelector('#menu [data-act="facebook"]') && !document.querySelector('#menu [data-act="instagram"]')`), 'the ⋯ menu still has a Facebook or Instagram item of its own');
    await open(false);
    expect((await text('#menu [data-act="social"]')) === 'From social media…', 'the menu item is not called “From social media…”');
    const plats = await b.ev(`[...document.querySelectorAll('#fbDrawer [role="radiogroup"] [data-fbi="plat"]')].map((x) => x.textContent.trim() + ':' + x.getAttribute('aria-checked') + ':' + !!x.querySelector('svg.plat-logo'))`);
    expect(JSON.stringify(plats) === JSON.stringify(['Facebook:false:true', 'Instagram:false:true', 'X:false:true', 'Tumblr:false:true']), `the platform choice: ${JSON.stringify(plats)}`);
    expect((await text('#fbiTitle')) === 'Bring in your social media posts' && !(await b.ev(`!!document.querySelector('#fbDrawer .fbi-how')`)), `before a platform is picked: ${await text('#fbDrawer .fbi-head')} / ${await text('#fbDrawer .fbi-pane')}`);
    await b.click('#fbDrawer [data-fbi="plat"][data-kind="facebook"]');
    expect((await st()).kind === 'facebook' && (await text('#fbiTitle')) === 'Bring in your Facebook posts' && (await b.ev(`document.activeElement.dataset.kind`)) === 'facebook', 'picking Facebook did not show its how-to (or lost the focus)');
    await b.key('ArrowRight');
    expect((await st()).kind === 'instagram' && /Accounts Center/.test(await text('#fbDrawer .fbi-how')), 'the arrow key did not move the platform choice to Instagram');
    await b.key('ArrowLeft');
    expect((await st()).kind === 'facebook', 'the arrow key did not move the platform choice back to Facebook');
    await b.key('ArrowLeft');
    expect((await st()).kind === 'tumblr' && /Download backup/.test(await text('#fbDrawer .fbi-how')), 'the arrow key did not go round from Facebook to Tumblr');
    await b.key('ArrowRight');
    expect((await st()).kind === 'facebook', 'the arrow key did not go round from Tumblr to Facebook');
    const steps = await text('#fbDrawer .fbi-steps');
    expect(/Backup.*Choose.*Import.*Done/.test(steps), `the step line reads “${steps}”`);
    expect(/Download your information/.test(await text('#fbDrawer .fbi-how')), 'step 1 does not say how to get the backup');
    await shot('01-backup');
    await feed('other');
    await b.waitFor(`__allmylifeImportScreen.state().state === 'no-backup'`, 4000).catch(() => { throw new Error('a folder without a backup did not give “This folder isn’t a Facebook backup”'); });
    expect(/isn’t a Facebook backup/.test(await text('#fbDrawer .fbi-pick')) && (await text('#fbDrawer .fbi-pick [data-fbi="choose"]')) === 'Choose another folder', 'the no-backup error has the wrong words or no “Choose another folder”');
    await shot('02-error');

    // Step 2: read once, then the choices.
    await toChoose();
    const s1 = await st();
    const byCat = want.byCategory;
    const def = byCat.photos + byCat.status + byCat.link;
    expect(s1.calc.chosen === def && s1.calc.posts === def, `the default kinds should bring ${def} posts, the screen says ${JSON.stringify(s1.calc)}`);
    const kinds = await b.ev(`document.querySelectorAll('#fbDrawer .fbi-kind').length`);
    const shown = Object.keys(byCat).filter((k) => k !== 'empty' && byCat[k] > 0).length;
    expect(kinds === shown, `${kinds} kinds are listed, ${shown} have posts`);
    expect((await text('#fbiKindsHead')) === `3 of ${shown} ticked · ${def} posts`, `the kinds line reads “${await text('#fbiKindsHead')}”`);
    expect((await text('#fbiBigN')) === String(def) && (await text('#fbiGoT')) === `Import ${def} posts`, `the big number or the Import button is wrong: ${await text('#fbiBigN')} / ${await text('#fbiGoT')}`);
    expect(/Read .* in (under a second|[\d.]+ seconds): \d+ posts from March 2019 to May 2019/.test(await text('#fbiSub')), `the read line is “${await text('#fbiSub')}”`);
    expect(await b.ev(`(() => { const c = document.querySelector('#fbDrawer .fbi-code'); return c.textContent.includes('…') && c.title.startsWith('facebook-maya-okafor-2025-made-up'); })()`), 'the long folder name is not cut in the middle with the full name on hover');
    const lanesText = await text('#lanes');
    // Each preview layer counts what is drawn on it: posts with words only on the posts layer; posts with
    // pictures and pictures in no post on the photos layer.
    const toAdd = async () => b.ev(`[...document.querySelectorAll('#lanes text')].map((t) => t.textContent).filter((t) => / to add$/.test(t))`);
    const counts = (c) => [`${c.add.posts} to add`, `${c.add.photos} to add`].join();
    expect(lanesText.includes('Facebook posts') && lanesText.includes('Preview') && (await toAdd()).join() === counts(s1.calc) && s1.calc.add.posts + s1.calc.add.photos === def + s1.calc.media && s1.calc.add.photos > s1.calc.media, `the preview layers (Facebook posts, Preview, N to add) are not on the timeline: ${JSON.stringify([await toAdd(), s1.calc])}`);
    expect(await b.ev(`document.querySelectorAll('#lanes .fbi-c-add').length > 3`), 'the preview has no hatched month columns');
    const view1 = s1.view;
    expect(view1.start !== view0.start && new Date(view1.start).getUTCFullYear() <= 2019 && new Date(view1.end).getUTCFullYear() >= 2019, 'the view did not move to the backup’s months');
    await shot('03-choose');

    // Unticking a kind changes the numbers and the preview at once.
    const hatchBefore = await b.ev(`document.querySelectorAll('#lanes .fbi-c-add').length`);
    await b.click('#fbDrawer .fbi-kind:has(input[value="link"])');
    const s2 = await st();
    expect(s2.calc.posts === def - byCat.link && (await text('#fbiBigN')) === String(def - byCat.link), `unticking “Links you shared” gave ${s2.calc.posts} posts (expected ${def - byCat.link})`);
    expect((await toAdd()).join() === counts(s2.calc) && s2.calc.add.posts + s2.calc.add.photos === def - byCat.link + s2.calc.media, `the preview layers' counts did not follow the untick: ${JSON.stringify([await toAdd(), s2.calc])}`);
    expect(await b.ev(`document.querySelectorAll('#lanes .fbi-c-out').length > 0`), 'the unticked posts are not drawn as grey columns');
    expect((await b.ev(`document.querySelectorAll('#lanes .fbi-c-add').length`)) <= hatchBefore, 'the preview did not change');
    // Photo posts unticked: their album copies come in as loose photos, and the preview draws them.
    await b.click('#fbDrawer .fbi-kind:has(input[value="photos"])');
    const s2b = await st();
    expect(s2b.calc.media > s2.calc.media && s2b.calc.add.posts + s2b.calc.add.photos === s2b.calc.posts + s2b.calc.media && (await toAdd()).join() === counts(s2b.calc), `with photo posts unticked, the photos layer should draw their album copies: ${JSON.stringify([await toAdd(), s2b.calc])}`);
    await b.click('#fbDrawer .fbi-kind:has(input[value="photos"])');

    // A range: the From month in its box, then the edge on the timeline with the keyboard.
    await b.ev(`(() => { const m = document.querySelector('#fbiFromM'); m.value = '3'; m.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    let s3 = await st();
    expect(s3.mode === 'months' && s3.from === '2019-04' && s3.to === '2019-05' && s3.calc.posts < s2.calc.posts, `From April 2019 gave ${JSON.stringify(s3)}`);
    await b.ev(`(document.querySelector('#lanes [data-fbi-edge="from"]').focus(), 1)`);
    await b.key('ArrowLeft');
    s3 = await st();
    expect(s3.from === '2019-03' && s3.calc.posts === s2.calc.posts, `← on the From edge gave ${s3.from} and ${s3.calc.posts} posts`);
    expect(await b.ev(`document.activeElement && document.activeElement.dataset.fbiEdge === 'from'`), 'the From edge lost the keyboard after moving');
    await b.key('ArrowRight');
    // Dragging the To edge a little to the left snaps to whole months.
    const to = await b.ev(`(() => { const r = document.querySelector('#lanes [data-fbi-edge="to"] .fbi-grip').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    const ppm = await b.ev(`(() => { const a = document.querySelector('#lanes [data-fbi-edge="from"] line').getBoundingClientRect().x; const z = document.querySelector('#lanes [data-fbi-edge="to"] line').getBoundingClientRect().x; return (z - a) / 2; })()`);
    await b.drag(to, { x: to.x - ppm * 0.9, y: to.y });
    const s4 = await st();
    expect(s4.to === '2019-04' && s4.from === '2019-04', `dragging the To edge one month left gave ${s4.from} – ${s4.to}`);
    expect((await text('#fbDrawer .fbi-hint')).includes('teal edges'), 'the hint about the edges is missing');
    await shot('04-range');

    // Cancel takes the preview away and puts the view back.
    await b.click('#fbDrawer [data-fbi="close"]');
    await browser.sleep(600);
    const s5 = await st();
    expect(!s5.open && (await b.ev(`document.querySelector('#fbDrawer').hidden`)), 'Cancel did not close the drawer');
    expect(!(await b.ev(`!!document.querySelector('#lanes [data-fbi-edge]')`)) && !(await text('#lanes')).includes('Preview'), 'the preview stayed on the timeline after Cancel');
    expect(Math.abs(s5.view.start - view0.start) < 864e5 && Math.abs(s5.view.end - view0.end) < 864e5, 'Cancel did not put the view back');
    expect((await imported()) === 0, 'Cancel added something');

    // Esc closes too.
    await open();
    await toChoose();
    await b.key('Escape');
    await b.waitFor(`document.querySelector('#fbDrawer').hidden`, 2000).catch(() => { throw new Error('Esc did not close the drawer'); });

    // Import, and Cancel while it copies (a slow connection keeps it copying long enough).
    await open();
    await toChoose();
    await b.cdp('Network.enable');
    await b.cdp('Network.emulateNetworkConditions', { offline: false, latency: 700, downloadThroughput: -1, uploadThroughput: -1 });
    await b.click('#fbiGo');
    await b.waitFor(`/Copying (photo|video) \\d+ of \\d+/.test(document.querySelector('#fbiPhase') && document.querySelector('#fbiPhase').textContent)`, 8000).catch(async () => { throw new Error(`the import step did not show “Copying photo N of M”: ${await text('#fbiPhase')}`); });
    expect(/Import/.test(await text('#fbDrawer .fbi-step.now')), 'the step line is not on Import');
    await shot('05-importing');
    await b.click('#fbiStop');
    await b.waitFor(`__allmylifeImportScreen.state().state === 'stopped'`, 15000).catch(() => { throw new Error('Cancel did not stop the import'); });
    expect((await text('#fbDrawer .fbi-msg')) === 'Stopped. Nothing was added to your timeline.' && (await imported()) === 0, 'a stopped import added something or said so wrongly');
    await b.cdp('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

    // A failure while the memories are built: the timeline is put back, so "Nothing was added" is true.
    await b.click('#fbDrawer [data-fbi="again"]');
    await b.waitFor(`__allmylifeImportScreen.state().step === 'choose' && !document.querySelector('#fbiGo').disabled`, 3000);
    const evs0 = await b.ev('__allmylifeUndo.data().events.length');
    await b.ev(`(window.__realBuild = LLImport.build, LLImport.build = (data) => { data.events.push({ id: 'halfway', layerId: data.layers[0].id, title: 'Half built', start: '2019-03-01' }); throw new Error('test: build failed'); }, 1)`);
    await b.click('#fbiGo');
    await b.waitFor(`__allmylifeImportScreen.state().state === 'failed'`, 15000).catch(async () => { throw new Error(`a failed build did not end in the failed state: ${JSON.stringify(await st())}`); });
    await b.ev('(LLImport.build = window.__realBuild, 1)');
    expect((await text('#fbDrawer .fbi-msg')) === 'Something went wrong.' && (await b.ev('__allmylifeUndo.data().events.length')) === evs0 && !(await b.ev(`__allmylifeUndo.data().events.some((e) => e.id === 'halfway')`)), 'a failed build left part of the import on the timeline, or said something else');
    for (let i = b.errors.length - 1; i >= 0; i--) if (/test: build failed/.test(b.errors[i])) b.errors.splice(i, 1); // the failure this check caused

    // Back to the choices, then the whole import: Done says what happened, and Undo takes it all back.
    await b.click('#fbDrawer [data-fbi="again"]');
    await b.waitFor(`__allmylifeImportScreen.state().step === 'choose' && !document.querySelector('#fbiGo').disabled`, 3000);
    // A memory renamed while the files copy: its own Undo step, never the screen's Undo.
    const before = await b.ev('__allmylifeUndo.steps().past');
    await b.cdp('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: -1, uploadThroughput: -1 });
    await b.click('#fbiGo');
    await b.ev(`__allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'e1').title = 'Renamed while copying'; }, 'Rename'), 1`);
    await b.cdp('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await b.waitFor(`__allmylifeImportScreen.state().step === 'done'`, 20000).catch(async () => { throw new Error(`the import did not finish: ${JSON.stringify(await st())}`); });
    const head = await text('#fbiDoneHead');
    expect(new RegExp(`^Added ${def} posts on \\d+ days, \\d+ photos and \\d+ videos\\.$`).test(head) || new RegExp(`^Added ${def} posts on \\d+ days(, \\d+ photos)?( and \\d+ videos)?\\.$`).test(head), `Done says “${head}”`);
    const lines = (await text('#fbDrawer .fbi-pane')) || '';
    expect(!/already on your timeline|deleted before/.test(lines), `Done shows lines that aren’t true: ${lines}`);
    expect((await imported()) > 0 && (await b.ev('__allmylifeUndo.steps().past')) === before + 2, 'the import is not on the timeline as one Undo step (after the rename)');
    expect((await st()).undo && !(await b.ev(`document.querySelector('#fbDrawer [data-fbi="undo"]').hidden`)), 'Done offers no Undo');
    // The preview goes at the next redraw, which may come a frame after Done.
    await b.waitFor(`!document.querySelector('#lanes [data-fbi-edge]')`, 2000).catch(() => { throw new Error('the preview is still drawn after the import'); });
    await shot('06-done');
    await b.click('#fbDrawer [data-fbi="undo"]');
    await browser.sleep(300);
    expect((await imported()) === 0 && !(await st()).open, 'Undo did not take the whole import away and close the drawer');
    expect((await b.ev(`__allmylifeUndo.data().events.find((e) => e.id === 'e1').title`)) === 'Renamed while copying', 'the screen’s Undo took away the rename made while copying');

    // Import again, then a later change: Undo is no longer offered. Show me closes and keeps the view.
    await open();
    await toChoose();
    await b.click('#fbiGo');
    await b.waitFor(`__allmylifeImportScreen.state().step === 'done'`, 20000);
    await b.ev(`__allmylifeUndo.change((d) => { d.events.find((e) => e.id === 'e1').title = 'Seed memory, renamed'; }, 'Rename'), 1`);
    await browser.sleep(100);
    expect(await b.ev(`document.querySelector('#fbDrawer [data-fbi="undo"]').hidden`), 'Undo is still offered after a later change');
    await b.click('#fbDrawer [data-fbi="show"]');
    await browser.sleep(600);
    const s6 = await st();
    expect(!s6.open && new Date(s6.view.start).getUTCFullYear() <= 2019 && new Date(s6.view.end).getUTCFullYear() >= 2019 && s6.view.end - s6.view.start < 5 * 365.25 * 864e5, 'Show me did not close the drawer with the imported months in view');

    // Settings → Social media layers: three choices; One layer puts every imported memory on one layer
    // called Social media, as one Undo step, and Undo puts them back.
    const fbLay = () => b.ev(`(() => { const D = __allmylifeUndo.data(); const evs = D.events.filter((e) => e.source); return { set: D.settings.socialLayers || 'own', layers: D.layers.map((l) => l.name).join('|'), on: [...new Set(evs.map((e) => D.layers.find((l) => l.id === e.layerId).name))].sort().join('|'), n: evs.length, at: evs.map((e) => e.id + '@' + e.layerId).sort().join() }; })()`);
    const own8 = await fbLay();
    expect(own8.on === 'Facebook photos|Facebook posts' && own8.layers === 'Events|Facebook posts|Facebook photos', `before One layer: ${JSON.stringify(own8)}`);
    await b.click('#menuBtn');
    await b.click('#menu [data-act="settings"]');
    await b.waitFor(`document.querySelector('[data-social-seg]')`, 3000).catch(() => { throw new Error('Settings has no Social media layers row'); });
    await b.click('[data-set-tab="timeline"]');
    const segs = await b.ev(`[...document.querySelectorAll('[data-social-seg] [data-v]')].map((x) => x.dataset.v + ':' + x.textContent + ':' + x.getAttribute('aria-checked')).join('|')`);
    expect(segs === 'own:Own layers:true|shared:Shared layers:false|one:One layer:false', `Settings' Social media layers choices: ${segs}`);
    const steps8 = await b.ev('__allmylifeUndo.steps().past');
    await b.ev(`(document.querySelector('[data-social-seg]').scrollIntoView({ block: 'center' }), 1)`);
    await b.click('[data-social-seg] [data-v="one"]');
    const one8 = await fbLay();
    expect(one8.set === 'one' && one8.on === 'Social media' && one8.layers === 'Events|Social media' && one8.n === own8.n && (await b.ev('__allmylifeUndo.steps().past')) === steps8 + 1, `One layer in Settings: ${JSON.stringify(one8)}`);
    const note8 = await text('[data-social-note]');
    expect(/^Facebook, Instagram, X and Tumblr share one layer: Social media\. Posts and photos from the same day are one mark\.$/.test(note8) && (await b.ev(`document.querySelector('[data-social-seg] [data-v="one"]').getAttribute('aria-checked')`)) === 'true', `Settings after One layer: “${note8}”`);
    await b.key('Escape');
    // The one layer stays marked as such ('shared:all') once saved and opened again.
    await b.ev('__allmylifeUndo.save()');
    await b.reload();
    await b.waitFor(`window.__allmylifeUndo && __allmylifeUndo.data() && document.querySelector('#lanes [data-ev], #lanes [data-dl]')`, 8000);
    const re8 = await b.ev(`(() => { const D = __allmylifeUndo.data(); return { set: D.settings.socialLayers, froms: D.layers.map((l) => l.name + ':' + (l.from || '-')).join('|') }; })()`);
    expect(re8.set === 'one' && re8.froms === 'Events:-|Social media:shared:all' && JSON.stringify(await fbLay()) === JSON.stringify(one8), `the one layer after reopening: ${JSON.stringify(re8)}`);
    await b.ev('__allmylifeUndo.undo(), 1');
    const back8 = await fbLay();
    expect(JSON.stringify(back8) === JSON.stringify(own8), `Undo of One layer did not put every memory back: ${JSON.stringify(back8)}`);

    // The empty states: everything chosen is already there, then nothing ticked.
    // (With an Instagram day on the timeline, so the screen offers the Layers choice; taken away below.)
    await b.ev(`__allmylifeUndo.change((d) => { d.events.push({ id: 'ig1', layerId: 'l1', title: 'An Instagram day', start: '2018-02-02', tags: [], photos: [], source: { kind: 'instagram', part: 'posts', day: '2018-02-02' }, posts: [{ id: 'p1', key: 'igp-1', time: '2018-02-02T10:00:00', cat: 'post', title: '', text: 'Hello' }] }); }, 'An Instagram day'), 1`);
    await open();
    await toChoose();
    // The Layers choice: three radios; the arrows move along them, round at the ends, without
    // changing the timeline before Import.
    const lays = () => b.ev(`[...document.querySelectorAll('#fbDrawer [data-fbi^="lay-"]')].map((x) => x.dataset.fbi + ':' + x.textContent + ':' + x.getAttribute('aria-checked') + ':' + x.tabIndex).join('|')`);
    const lay0 = await lays();
    expect(/^lay-own:Own layers:true:0\|lay-shared:Shared with [^|:]+:false:-1\|lay-one:One layer:false:-1$/.test(lay0) && (await b.ev(`document.querySelector('#fbDrawer [data-fbi="lay-own"]').closest('[role="radiogroup"]').querySelectorAll('[role="radio"]').length`)) === 3, `the Layers choice: ${lay0}`);
    await b.ev(`document.querySelector('#fbDrawer [data-fbi="lay-own"]').focus(), 1`);
    const onNow = () => b.ev(`[document.querySelector('#fbDrawer [data-fbi^="lay-"][aria-checked="true"]').dataset.fbi, document.activeElement.dataset.fbi].join()`);
    const walk = [];
    for (const k of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft']) {
      await b.key(k);
      walk.push(await onNow());
    }
    expect(walk.join('|') === 'lay-shared,lay-shared|lay-one,lay-one|lay-own,lay-own|lay-one,lay-one', `arrow keys on the Layers choice went ${walk.join(' → ')}`);
    expect(/^On <b>Social media<\/b>\./.test(await b.ev(`document.querySelector('#fbiLayS').innerHTML`)) && (await b.ev(`__allmylifeUndo.data().settings.socialLayers || 'own'`)) === 'own' && (await fbLay()).layers === own8.layers, `One layer on the screen: “${await text('#fbiLayS')}” (the timeline must not change before Import)`);
    await b.click('#fbDrawer [data-fbi="lay-own"]');
    await b.ev('__allmylifeUndo.undo(), 1');
    expect(!(await b.ev(`__allmylifeUndo.data().events.some((e) => e.id === 'ig1')`)), 'Undo did not take the Instagram day away');
    await b.waitFor(`__allmylifeImportScreen.state().calc`, 5000);
    // The keys above scrolled the drawer down to the Layers choice: back up to the kinds.
    await b.ev(`(document.querySelector('#fbDrawer .fbi-kind').scrollIntoView({ block: 'center' }), 1)`);
    let s7 = await st();
    expect(s7.calc.posts === 0 && s7.calc.already === def, `a second look should find all ${def} posts already in: ${JSON.stringify(s7.calc)}`);
    // The video that can't be played was remembered by the first import: it isn't offered again, and the
    // screen says so. The photo the backup names but the folder doesn't hold is left out and said so,
    // but never remembered: choosing the whole backup later brings it in.
    expect(s7.calc.media === 0 && s7.calc.failed === 1 && s7.calc.absent === 1, `the video that couldn’t come in last time and the photo not in the folder should both be left out: ${JSON.stringify(s7.calc)}`);
    const empty7 = await text('#fbiEmpty');
    expect(/1 photo or video that couldn’t be read last time is left out/.test(empty7) && /1 photo or video isn’t in this folder/.test(empty7) && (await b.ev(`document.querySelector('#fbiGo').disabled`)), `the empty state should say what is left out and why: “${empty7}”`);
    const gone7 = await b.ev(`(() => { const r = __allmylifeUndo.data().removedImports; return { n: r.failed.length, v: r.failedIn }; })()`);
    const ver = await b.ev(`fetch('api/version').then((r) => r.json()).then((v) => v.version)`);
    expect(gone7.n === 1 && gone7.v === ver, `only the unplayable video should be remembered, with this version (${ver}): ${JSON.stringify(gone7)}`);
    // A picture missing from a post already in (a fuller backup than last time): offered, not “all in”.
    await b.ev(`__allmylifeUndo.change((d) => { const e = d.events.find((x) => x.source && x.source.part === 'posts' && (x.posts || []).some((q) => (q.photos || []).length)); const q = e.posts.find((q) => (q.photos || []).length); q.photos = q.photos.slice(1); }, 'Lose a picture'), 1`);
    await b.waitFor(`__allmylifeImportScreen.state().calc && __allmylifeImportScreen.state().calc.fix === 1`, 5000).catch(() => {});
    const fix7 = await st();
    expect(fix7.calc.fix === 1 && fix7.calc.fixFiles === 1 && !(await b.ev(`document.querySelector('#fbiGo').disabled`)) && /^Add 1 missing picture$/.test(await text('#fbiGoT')), `a post missing a picture should be offered it: ${JSON.stringify(fix7.calc)} “${await text('#fbiGoT')}”`);
    await b.ev(`__allmylifeUndo.undo()`);
    await b.waitFor(`__allmylifeImportScreen.state().calc && __allmylifeImportScreen.state().calc.fix === 0`, 5000);
    // After an update the files an older version couldn't use are tried again.
    await b.ev(`__allmylifeUndo.change((d) => { d.removedImports.failedIn = '0.0.1'; }, 'Older list'), 1`);
    await b.waitFor(`__allmylifeImportScreen.state().calc && __allmylifeImportScreen.state().calc.failed === 0`, 5000);
    // The video belongs to a post already in (from 1.15.0 a post's pictures come only with the post, not
    // also as loose photos), so it is offered as that post's missing picture.
    const c7 = (await st()).calc;
    expect(c7.videos === 1 && c7.fix === 1 && c7.fixFiles === 1 && c7.media === 0 && !(await b.ev(`document.querySelector('#fbiGo').disabled`)), `a list from another version should not block the video: ${JSON.stringify(c7)}`);
    await b.ev(`__allmylifeUndo.change((d) => { d.removedImports.failedIn = ${JSON.stringify(ver)}; }, 'This version'), 1`);
    await b.waitFor(`__allmylifeImportScreen.state().calc && __allmylifeImportScreen.state().calc.failed === 1`, 5000);
    await b.ev(`(() => { const m = document.querySelector('#fbiToM'); m.value = '2'; m.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    expect((await st()).to === '2019-03', 'the To month did not change to March');
    expect(/already on your timeline/.test(await text('#fbiEmpty')) && (await b.ev(`document.querySelector('#fbiGo').disabled`)), 'the “already on your timeline” empty state is missing, or Import is not disabled');
    expect(await b.ev(`document.querySelectorAll('#lanes .fbi-c-in').length > 0`), 'posts already in are not drawn solid');
    await shot('07-already');
    for (const k of ['photos', 'status', 'link']) await b.click(`#fbDrawer .fbi-kind:has(input[value="${k}"])`);
    s7 = await st();
    expect(s7.calc.posts === 0 && s7.calc.media === 0 && /^Nothing to add with these choices/.test(await text('#fbiEmpty')) && (await b.ev(`document.querySelector('#fbiGo').disabled`)), `nothing ticked should leave nothing to add: ${JSON.stringify(s7.calc)} “${await text('#fbiEmpty')}”`);
    await b.click('#fbDrawer [data-fbi="close"]');

    // A backup with photos and videos but no posts to bring in: they still come in (nothing to tick).
    await open();
    await b.ev(`(async () => {
      const dev = await LLImport.devSource();
      const files = [];
      for (const x of await dev.list()) {
        const posts = /your_posts__check_ins__photos_and_videos_1\.html$/.test(x.path);
        const f = new File([posts ? '<!DOCTYPE html><html><head><title>Your posts</title></head><body><div role="main"></div></body></html>' : await dev.file(x.path)], x.path.split('/').pop());
        Object.defineProperty(f, 'webkitRelativePath', { value: 'facebook-photos-only/' + x.path });
        files.push(f);
      }
      return __allmylifeImportScreen.files(files);
    })()`);
    await b.waitFor(`__allmylifeImportScreen.state().step === 'choose' && __allmylifeImportScreen.state().calc`, 8000).catch(async () => { throw new Error(`a backup without posts did not reach the choose step: ${JSON.stringify(await st())}`); });
    const kinds8 = await text('#fbiKindsHead');
    const empty8 = await text('#fbiEmpty');
    expect(kinds8 === 'Photos and videos only' && /no posts to bring in/.test(await text('#fbDrawer .fbi-col')) && /^Everything in this backup is already on your timeline/.test(empty8), `a backup without posts should bring its pictures in (here all already in): “${kinds8}” / “${empty8}”`);
    await b.click('#fbDrawer [data-fbi="close"]');

    // An empty folder picked: the screen says it isn't a backup (as a dropped one does).
    await open();
    await b.ev(`(document.querySelector('#fbFolderInput').dispatchEvent(new Event('change')), 1)`);
    expect((await st()).state === 'no-backup' && /isn’t a Facebook backup/.test(await text('#fbDrawer .fbi-msg')), `picking an empty folder should say it isn’t a backup: ${JSON.stringify(await st())}`);
    await b.click('#fbDrawer [data-fbi="close"]');

    // While the system lists a picked folder (seconds, for a big backup), the screen says it is
    // opening, with a moving bar; the picker cancelled, or Cancel pressed, goes back (and a folder
    // that arrives after Cancel is let go).
    await open();
    const opening = async () => {
      await b.ev(`(() => { document.querySelector('#fbFolderInput').click = () => {}; document.querySelector('#fbDrawer [data-fbi="choose"]').click(); window.dispatchEvent(new Event('focus')); return 1; })()`);
      await b.waitFor(`/Opening your folder/.test(document.querySelector('#fbDrawer .fbi-msg').textContent)`, 2000).catch(() => { throw new Error('after the folder picker closed, the screen did not say the folder is opening'); });
      return b.ev(`(async () => { const p = document.querySelector('#fbDrawer .fbi-progress'); const bar = p.querySelector('b'); return { busy: p.classList.contains('busy'), moving: matchMedia('(prefers-reduced-motion: reduce)').matches || await new Promise((r) => { const x0 = bar.getBoundingClientRect().left; setTimeout(() => r(Math.abs(bar.getBoundingClientRect().left - x0) > 5), 400); }), wide: bar.getBoundingClientRect().width > 0, cancel: !!document.querySelector('#fbDrawer [data-fbi="cancel-read"]') }; })()`);
    };
    const o1 = await opening();
    expect(o1.busy && o1.moving && o1.wide && o1.cancel, `the opening screen's bar or Cancel is missing: ${JSON.stringify(o1)}`);
    await b.ev(`(document.querySelector('#fbFolderInput').dispatchEvent(new Event('cancel')), 1)`);
    expect((await st()).state === '' && /Choose the folder/.test(await text('#fbDrawer .fbi-msg')), `cancelling the picker left the screen at: ${JSON.stringify(await st())}`);
    await opening();
    await b.click('#fbDrawer [data-fbi="cancel-read"]');
    await b.ev(`(() => { const f = new File(['x'], 'a.html'); Object.defineProperty(f, 'webkitRelativePath', { value: 'late/a.html' }); const i = document.querySelector('#fbFolderInput'); Object.defineProperty(i, 'files', { value: [f], configurable: true }); i.dispatchEvent(new Event('change')); delete i.files; return 1; })()`);
    expect((await st()).state === '' && /Choose the folder/.test(await text('#fbDrawer .fbi-msg')), `a folder that arrived after Cancel was still read: ${JSON.stringify(await st())}`);
    await b.click('#fbDrawer [data-fbi="close"]');

    // A narrow window: the drawer covers the timeline and there is no preview.
    await b.setSize(700, 800);
    await open();
    await toChoose(false);
    expect((await st()).step === 'choose' && !(await b.ev(`!!document.querySelector('#lanes [data-fbi-edge]')`)) && (await b.ev(`getComputedStyle(document.querySelector('.layout')).display === 'none'`)), 'under 720 px the drawer should cover the timeline, with no preview');
    await shot('08-narrow');
    await b.key('Escape');
    await b.setSize(1440, 900);

    expect(!b.errors.length, `the page reported errors:\n    ${b.errors.slice(0, 5).join('\n    ')}`);
  } finally {
    await b.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

module.exports = { check };

if (require.main === module) {
  const i = process.argv.indexOf('--shots');
  check({ shots: i > 0 ? path.resolve(process.argv[i + 1]) : null }).then(
    () => {
      console.log('  ✓ importscreen');
      process.exit(0);
    },
    (err) => {
      console.error(`  ✗ importscreen ${err.message}`);
      process.exit(1);
    },
  );
}
