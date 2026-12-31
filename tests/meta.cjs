/*
 * The photo library's foundations (npm test -- --only meta):
 *   1. the metadata reader (public/mediameta.js) on every file of a made-up archive (tools/make-photo-archive.cjs);
 *   2. the date rules (LLMediaMeta.taken), also in another time zone;
 *   3. the scan (lib/scan.cjs): its summary, the junction and the long path, quick keys, progress, Cancel,
 *      and that it only ever opens files for reading and changes nothing;
 *   4. today's "Add photos" in the page: no date from "digitized", EXIF DateTime or the file name, and the
 *      times worked out the old way on this computer are read again.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const M = require('../public/mediameta.js');
const A = require('../tools/make-photo-archive.cjs');
const { scan } = require('../lib/scan.cjs');

function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}
const near = (a, b) => a != null && Math.abs(a - b) < 1e-4;
async function readWhole(full, name) {
  const b = fs.readFileSync(full);
  return M.read({ size: b.length, read: async (off, len) => b.subarray(off, off + len) }, { name });
}

async function reader(arch) {
  // Every file of the archive: kind, format, what today's version does with it, and its facts.
  for (const [rel, want] of Object.entries(arch.files)) {
    if (want.sidecar || want.system) continue;
    const name = rel.split('/').pop();
    const rec = await readWhole(path.join(arch.root, ...rel.split('/')), name);
    const t = M.taken(rec, { name });
    const ia = M.importAs(rec);
    const got = { kind: rec.kind, format: rec.format, status: ia.status, reason: ia.reason, ...t, lat: rec.lat, lon: rec.lon, alt: rec.alt, direction: rec.direction, make: rec.make, model: rec.model, lens: rec.lens, width: rec.width, height: rec.height, orientation: rec.orientation, icc: rec.icc, codec: rec.video && rec.video.codec, duration: rec.video && rec.video.duration, rotation: rec.video && rec.video.rotation };
    const say = (k) => `${rel}: ${k} is ${JSON.stringify(got[k])}, should be ${JSON.stringify(want[k])}`;
    for (const k of ['kind', 'format', 'taken', 'takenOff', 'takenFrom', 'takenSure', 'nameDate', 'scanned', 'make', 'model', 'lens', 'width', 'height', 'orientation', 'icc', 'codec', 'duration', 'rotation']) {
      if (k in want) expect(got[k] === want[k], say(k));
    }
    if ('status' in want && want.reason !== 'damaged, or not what its name says') expect(got.status === want.status && (!('reason' in want) || got.reason === want.reason), `${rel}: today's version would ${got.status} it (${got.reason}), should ${want.status} (${want.reason})`);
    for (const k of ['lat', 'lon', 'alt', 'direction']) if (k in want) expect(near(got[k], want[k]), say(k));
    if (!('lat' in want) && rec.kind !== 'other') expect(rec.lat == null, `${rel} has a place it shouldn't: ${rec.lat}`);
    if (want.iptc) expect(rec.iptc instanceof Uint8Array && rec.iptc[0] === 0x1c && rec.iptc[1] === 2 && rec.iptc[2] === 120, `${rel}: the IPTC block was not kept as it is`);
    if (want.xmp) expect(typeof rec.xmp === 'string' && rec.xmp.includes('xmp:Rating') && rec.xmp.startsWith('<?xpacket'), `${rel}: the XMP packet was not kept as it is`);
    if (want.errors) expect(rec.errors.length, `${rel}: a damaged EXIF block was not reported`);
    if (want.saved) expect(rec.exif.ifd0.DateTime === want.saved, `${rel}: EXIF DateTime (0x0132) was not kept under its name`);
    if (want.digitizedOnly) expect(rec.exif.exif.DateTimeDigitized === '2008:03:01 10:00:00', `${rel}: DateTimeDigitized was not kept`);
  }
  // Every field under its real name, in all four IFDs.
  const rec = await readWhole(path.join(arch.root, 'Travels', 'Lisbon 2019', 'IMG_0001.JPG'), 'IMG_0001.JPG');
  const { ifd0, exif, gps, interop } = rec.exif;
  const checks = [
    [ifd0.Make === 'Canon' && ifd0.Software === 'Made-up 1.0' && ifd0.XResolution === 72 && ifd0.DateTime === '2019:05:12 14:03:22', 'IFD0'],
    [near(exif.ExposureTime, 1 / 250) && exif.FNumber === 5.6 && exif.PhotographicSensitivity === 200 && exif.ExifVersion === '0230' && exif.FocalLength === 18, 'Exif exposure'],
    [exif.OffsetTimeOriginal === '+01:00' && exif.SubSecTimeOriginal === '45' && exif.DateTimeDigitized === '2019:05:12 14:03:22', 'Exif dates'],
    [exif.MakerNote && exif.MakerNote.bytes === 200 && exif.UserComment === 'Hello there' && exif.PixelXDimension === 5184 && exif.LensModel, 'Exif maker note, comment, size, lens'],
    [interop.InteroperabilityIndex === 'R98' && interop.InteroperabilityVersion === '0100', 'Interop'],
    [gps.GPSVersionID === '2.3.0.0' && gps.GPSLatitudeRef === 'N' && gps.GPSLongitudeRef === 'W' && near(gps.GPSAltitude, 12.5) && gps.GPSAltitudeRef === 0 && near(gps.GPSImgDirection, 270.25) && gps.GPSImgDirectionRef === 'T' && gps.GPSDateStamp === '2019:05:12', 'GPS'],
  ];
  for (const [ok, what] of checks) expect(ok, `IMG_0001.JPG: ${what} fields read wrong: ${JSON.stringify({ ifd0, exif, gps, interop }, (k, v) => (v instanceof Uint8Array ? `[${v.length} bytes]` : v)).slice(0, 900)}`);
  expect(rec.directionRef === 'true', 'the GPS direction should say it is from true north');
  const raw = await M.read(fs.readFileSync(path.join(arch.root, 'Travels', 'Lisbon 2019', 'IMG_0001.JPG')), { raw: true });
  expect(raw.rawExif && raw.rawExif[0] === 0x49 && raw.rawExif[1] === 0x49, 'the raw EXIF block was not kept when asked for');
  // The MOV's QuickTime tags under their own names.
  const mov = await readWhole(path.join(arch.root, 'Travels', 'Lisbon 2019', 'IMG_0004.MOV'), 'IMG_0004.MOV');
  expect(mov.video.tags['com.apple.quicktime.creationdate'] === '2019-05-14T19:00:05+0100' && mov.video.tags['©xyz'] === '+38.7223-009.1393+012.500/' && mov.video.created === '2019-05-14T18:00:05' && mov.video.audioCodec === 'mp4a' && mov.model === 'iPhone 12', `the MOV's tags: ${JSON.stringify(mov.video)}`);
  // Only the start of a file in hand: a video whose `moov` is at its end says which bytes it still needs.
  const zb = fs.readFileSync(path.join(arch.root, 'Videos', 'zero1904.mp4'));
  const part = await M.read(zb.subarray(0, M.HEAD), { size: zb.length });
  expect(part.need.length && part.need[0].offset > M.HEAD && M.importAs(part).status === 'unknown', `a video with its moov at the end, read from its first bytes: ${JSON.stringify({ need: part.need, errors: part.errors })}`);
  expect(M.HEAD === 128 * 1024, 'the reader should say it needs the first 128 KB');
  // A HEIC whose EXIF is beyond the bytes in hand says so too.
  const hb = fs.readFileSync(path.join(arch.root, 'Travels', 'Lisbon 2019', 'IMG_0003.HEIC'));
  const hp = await M.read(hb.subarray(0, 400), { size: hb.length });
  expect(hp.need.length && hp.kind === 'photo' && hp.format === 'heic', `a HEIC cut short: ${JSON.stringify({ need: hp.need, kind: hp.kind })}`);
  // Junk never throws.
  for (let i = 0; i < 300; i++) {
    const b = crypto.randomBytes(16 + (i * 37) % 3000);
    if (i % 3 === 0) b.set([0xff, 0xd8, 0xff, 0xe1]);
    if (i % 3 === 1) b.set([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]);
    if (i % 5 === 2) b.set([0x49, 0x49, 0x2a, 0]);
    const r = await M.read(b);
    expect(r && typeof r.kind === 'string', 'the reader threw on random bytes');
  }
}

function rules() {
  const photo = (exif, xmp) => ({ kind: 'photo', exif: { ifd0: exif.ifd0 || {}, exif: exif.exif || {}, gps: {}, interop: {} }, xmp: xmp || null });
  const T = (rec, name) => M.taken(rec, { name });
  let t = T(photo({ ifd0: { DateTime: '2015:06:01 12:00:00' } }));
  expect(t.taken === null && t.takenFrom === null && !t.takenSure, `EXIF DateTime (0x0132) alone became the date taken: ${JSON.stringify(t)}`);
  t = T(photo({ exif: { DateTimeDigitized: '2008:03:01 10:00:00' } }));
  expect(t.taken === null && t.scanned === '2008-03-01T10:00:00', `DateTimeDigitized alone: ${JSON.stringify(t)}`);
  t = T(photo({ exif: { DateTimeOriginal: '0000:00:00 00:00:00', DateTimeDigitized: '2010:01:01 00:00:00' }, ifd0: { DateTime: '2010:01:01 00:00:00' } }, '<x:xmpmeta exif:DateTimeOriginal="2010-01-02T03:04:05Z"/>'));
  expect(t.taken === '2010-01-02T03:04:05' && t.takenOff === 0 && t.takenFrom === 'xmp', `an empty DateTimeOriginal should fall to XMP: ${JSON.stringify(t)}`);
  t = T(photo({ exif: { DateTimeOriginal: '2019:05:12 14:03:22', OffsetTimeOriginal: '-03:30', SubSecTimeOriginal: '007 ' } }));
  expect(t.taken === '2019-05-12T14:03:22.007' && t.takenOff === -210 && t.takenRaw === '2019:05:12 14:03:22', `offset and subseconds: ${JSON.stringify(t)}`);
  t = T(photo({ exif: { DateTimeOriginal: '2019:02:30 10:00:00' } }));
  expect(t.taken === null, 'an impossible day (30 February) became a date taken');
  t = T(photo({ exif: { DateTimeOriginal: '2019:05:12 25:00:00' } }));
  expect(t.taken === '2019-05-12', `an impossible time should keep the day only: ${t.taken}`);
  t = T(photo({}, '<rdf:Description><photoshop:DateCreated>2005-07-08T09:10</photoshop:DateCreated></rdf:Description>'));
  expect(t.taken === '2005-07-08T09:10:00' && t.takenFrom === 'xmp', `photoshop:DateCreated as an element: ${JSON.stringify(t)}`);
  t = T(photo({}), 'IMG_20190512_140322.jpg');
  expect(t.taken === null && t.nameDate === '2019-05-12', `a file-name date must only be nameDate: ${JSON.stringify(t)}`);
  for (const [n, d] of [['IMG-20190512-WA0003.jpg', '2019-05-12'], ['2018-12-31 23.59.59.jpg', '2018-12-31'], ['20191332.jpg', null], ['DSC_2019.JPG', null], ['C:\\Photos\\2019-05-12\\IMG_0001.JPG', null], ['scan_19991231.tif', '1999-12-31']]) expect(M.nameDate(n) === d, `the date in the name ${n} is ${M.nameDate(n)}, should be ${d}`);
  // Videos: Apple's date first; the container's time is not sure; zero dates are none; never photo rules.
  const vid = (video) => ({ kind: 'video', exif: null, video });
  t = T(vid({ appleDate: '2019-05-14T19:00:05+0100', created: '2019-05-14T18:00:05' }));
  expect(t.taken === '2019-05-14T19:00:05' && t.takenOff === 60 && t.takenFrom === 'qt-apple' && t.takenSure, `Apple's date: ${JSON.stringify(t)}`);
  t = T(vid({ created: '2020-08-01T10:00:00' }));
  expect(t.taken === '2020-08-01T10:00:00' && t.takenFrom === 'qt' && !t.takenSure && t.takenOff === null, `the container's time: ${JSON.stringify(t)}`);
  t = T(vid({ created: null, appleDate: 'garbage' }), 'VID_20200101_101010.mp4');
  expect(t.taken === null && t.nameDate === '2020-01-01', `a video with no date: ${JSON.stringify(t)}`);
  // The camera's clock as written, whatever this computer's time zone: the same answers in Tokyo and Los Angeles.
  const probe = `const M=require(${JSON.stringify(path.join(ROOT, 'public', 'mediameta.js'))});const r={kind:'video',video:{appleDate:'2019-05-14T19:00:05+0100',created:null}};const q={kind:'video',video:{created:null}};const p={kind:'photo',exif:{exif:{DateTimeOriginal:'2019:12:31 23:30:00'}}};console.log(JSON.stringify([M.taken(r).taken,M.taken(p).taken,M.taken({kind:'video',video:{created:null}}).taken]))`;
  const zones = ['Asia/Tokyo', 'America/Los_Angeles'].map((TZ) => execFileSync(process.execPath, ['-e', probe], { env: { ...process.env, TZ }, encoding: 'utf8' }).trim());
  expect(zones[0] === zones[1] && zones[0] === '["2019-05-14T19:00:05","2019-12-31T23:30:00",null]', `the time changed with this computer's time zone: ${zones.join(' / ')}`);
  // A 1904 or 1970 container date counts as none (through the reader: mvhd seconds).
  expect(M.moment('1970-01-01T00:00:00') && M.importAs({ kind: 'video', format: 'mp4', errors: [], need: [], video: { codec: 'mjpa' } }).reason === 'MJPEG video', 'MJPEG in a MOV should wait for a later version');
}

async function scanCheck(arch) {
  // Read-only, provably: every open the scan makes is recorded, and every file's bytes are compared after.
  const before = new Map();
  const hashAll = (dir) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, d.name);
      if (d.isSymbolicLink()) continue;
      if (d.isDirectory()) hashAll(full);
      else before.set(full, crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex') + fs.statSync(full).mtimeMs);
    }
  };
  hashAll(arch.root);
  const opens = [];
  const realOpen = fs.promises.open;
  fs.promises.open = function (p, flags, ...rest) {
    opens.push(flags);
    return realOpen.call(this, p, flags, ...rest);
  };
  const phases = new Set();
  const seen = [];
  let s;
  try {
    s = await scan(arch.root, { concurrency: 3, onProgress: (p) => phases.add(p.phase), onFile: (it, rec) => seen.push([it.path, rec.kind]) });
  } finally {
    fs.promises.open = realOpen;
  }
  expect(opens.length && opens.every((f) => f === 'r'), `the scan opened files with ${[...new Set(opens)].join(', ')}`);
  const after = new Map();
  for (const [full] of before) after.set(full, crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex') + fs.statSync(full).mtimeMs);
  expect([...before].every(([k, v]) => after.get(k) === v), 'the scan changed a file');
  expect(phases.has('list') && phases.has('read'), `progress phases: ${[...phases]}`);
  const n = Object.keys(arch.files).length;
  expect(s.totals.files === n && seen.length === n - 5, `the scan found ${s.totals.files} files (onFile ${seen.length}), the archive has ${n}`);
  // The junction is listed, never followed; the path over 260 characters is read.
  if (arch.junction) expect(s.totals.links === 1 && s.links[0] === 'Linked' && !s.items.some((i) => /outside/.test(i.path)), `the junction: ${JSON.stringify(s.links)}`);
  const long = s.items.find((i) => i.name === 'IMG_LONG.jpg');
  expect(arch.longest > 260 && long && long.taken === '2016-01-01T00:00:01' && long.status === 'import', `the long path (${arch.longest} characters): ${JSON.stringify(long)}`);
  // Each file as the archive says.
  for (const [rel, want] of Object.entries(arch.files)) {
    const it = s.items.find((i) => i.path === rel);
    expect(it, `the scan missed ${rel}`);
    if (want.sidecar) expect(it.status === 'sidecar', `${rel} should be kept as a sidecar, is ${it.status}`);
    else if (want.system) expect(it.status === 'not' && it.reason === 'system file', `${rel}: ${it.status} ${it.reason}`);
    else {
      expect(it.status === want.status && (!want.reason || it.reason === want.reason), `${rel}: the scan says ${it.status} (${it.reason}), should be ${want.status} (${want.reason})`);
      if ('taken' in want) expect(it.taken === want.taken && (!('takenSure' in want) || it.takenSure === want.takenSure), `${rel}: the scan says taken ${it.taken} (${it.takenFrom}, sure: ${it.takenSure})`);
    }
  }
  // The quick key: size + SHA-256 of the first 64 KB.
  const big = s.items.find((i) => i.name === 'zero1904.mp4');
  const bytes = fs.readFileSync(path.join(arch.root, 'Videos', 'zero1904.mp4'));
  expect(big.key === `${bytes.length}:${crypto.createHash('sha256').update(bytes.subarray(0, 65536)).digest('hex')}` && big.width === 3840 && big.codec === 'hvc1', `the quick key or the moov at the end: ${JSON.stringify(big)}`);
  expect(s.items.filter((i) => i.key).every((i) => /^\d+:[0-9a-f]{64}$/.test(i.key)), 'a quick key is malformed');
  // The summary's numbers.
  const exp = {
    'photos.files': 18, 'photos.dated': 11, 'photos.exif': 9, 'photos.xmp': 2, 'photos.digitizedOnly': 1, 'photos.savedOnly': 1, 'photos.none': 5, 'photos.nameDateOnly': 1, 'photos.gps': 2, 'photos.offset': 3, 'photos.iptc': 1, 'photos.icc': 1, 'photos.makerNotes': 1,
    'videos.files': 7, 'videos.apple': 1, 'videos.container': 2, 'videos.none': 4, 'videos.place': 2,
    'status.import.files': 19, 'status.waiting.files': 6, 'status.not.files': 7, 'totals.albums': 5,
    'timeline.days': 9, 'timeline.photos': 8, 'timeline.videos': 2,
  };
  for (const [k, v] of Object.entries(exp)) {
    const got = k.split('.').reduce((o, x) => (o ? o[x] : undefined), s);
    expect(got === v, `summary ${k} is ${got}, should be ${v}`);
  }
  expect(s.waiting.byReason['RAW photo'] === 2 && s.waiting.byReason['HEIC photo'] === 1 && s.waiting.byReason['MJPEG video'] === 1 && s.waiting.byReason['MJPEG video (AVI)'] === 1 && s.waiting.byReason['WMV video'] === 1, `waiting: ${JSON.stringify(s.waiting.byReason)}`);
  expect(s.notImported.byReason['damaged, or not what its name says'] === 2 && s.notImported.byReason['empty file'] === 1 && s.notImported.byReason['sound only'] === 2 && s.notImported.files.length === 7, `not imported: ${JSON.stringify(s.notImported.byReason)}`);
  // clip.mp4's container date is agreed by a photo of the same day; the MJPEG MOV's is not.
  expect(s.uncertain.map((u) => u.path).join() === 'Videos/MVI_0014.MOV' && s.items.find((i) => i.name === 'clip.mp4').dayAgrees && s.days.find((d) => d.day === '2020-08-01').videos === 1, `uncertain dates: ${JSON.stringify(s.uncertain)}`);
  expect(s.days.find((d) => d.day === '2019-05-14').videos === 1 && s.days.find((d) => d.day === '2019-05-14').waiting === 1, `the 14 May 2019 day: ${JSON.stringify(s.days)}`);
  const travels = s.albums.children.find((c) => c.name === 'Travels');
  const lisbon = travels.children.find((c) => c.name === 'Lisbon 2019');
  expect(lisbon.photos === 3 && lisbon.videos === 1 && travels.total.photos === 5 && s.albums.total.files === n, `the album tree: ${JSON.stringify({ lisbon, travels: travels.total })}`);
  // Cancel stops between files, with an AbortError, and leaves nothing open.
  const ac = new AbortController();
  let read = 0;
  const err = await scan(arch.root, { signal: ac.signal, concurrency: 2, onFile: () => { if (++read === 3) ac.abort(); } }).then(() => null, (e) => e);
  expect(err && err.name === 'AbortError' && read < n - 5, `Cancel: ${err && err.name}, ${read} files read`);
  fs.renameSync(arch.root, `${arch.root} moved`); // nothing still holds a file open (Windows refuses the rename otherwise)
  fs.renameSync(`${arch.root} moved`, arch.root);
}

// "Add photos" in the page: what counts as the date taken.
const DROP = (files) => `(async () => {
  const dt = new DataTransfer();
  for (const f of ${JSON.stringify(files)}) {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 48;
    c.getContext('2d').fillRect(0, 0, 64, 48);
    const jpg = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8))).arrayBuffer());
    const t = f.exif ? Uint8Array.from(atob(f.exif), (ch) => ch.charCodeAt(0)) : new Uint8Array(0);
    const app1 = new Uint8Array(t.length ? 10 + t.length : 0);
    if (t.length) {
      new DataView(app1.buffer).setUint16(0, 0xffe1); new DataView(app1.buffer).setUint16(2, 8 + t.length);
      app1.set([0x45, 0x78, 0x69, 0x66, 0, 0], 4); app1.set(t, 10);
    }
    const out = new Uint8Array(jpg.length + app1.length);
    out.set(jpg.subarray(0, 2)); out.set(app1, 2); out.set(jpg.subarray(2), 2 + app1.length);
    dt.items.add(new File([out], f.name, { type: 'image/jpeg' }));
  }
  const w = document.querySelector('#lanesWrap');
  const r = w.getBoundingClientRect();
  w.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + 40 }));
  return dt.files.length;
})()`;
async function page(withDemo) {
  const b64 = (spec) => A.tiff(spec).toString('base64');
  const files = [
    { name: 'scan.jpg', exif: b64({ ifd0: [[0x0132, 2, '2008:03:01 10:00:00']], exif: [[0x9004, 2, '2008:03:01 10:00:00']] }) },
    { name: 'saved.jpg', exif: b64({ ifd0: [[0x0132, 2, '2015:06:01 12:00:00']] }) },
    { name: 'IMG-20190512-WA0003.jpg' },
    { name: 'edited.jpg', exif: b64({ ifd0: [[0x0132, 2, '2023:01:01 10:00:00']], exif: [[0x9003, 2, '2021:08:14 09:30:15'], [0x9011, 2, '+09:00']] }) },
  ];
  await withDemo('meta', async (b) => {
    // Times worked out before 2.14.0 are dropped and read again under the new rules.
    await b.ev(`(localStorage.setItem('allmylife.photoTimes', JSON.stringify({ 'aaaaaaaaaaaaaaaa.jpg': '2001-01-01T12:00' })), 1)`);
    await b.reload();
    await b.waitFor(`window.__allmylifeUndo && document.querySelectorAll('#lanes [data-ev]').length > 5`, 10000);
    await b.waitFor(`localStorage.getItem('allmylife.photoTimes') === null`, 9000).catch(() => { throw new Error('the photo times kept before 2.14.0 were not dropped'); });
    expect((await b.ev(DROP(files))) === 4, 'the test photos were not made');
    await b.waitFor(`document.querySelectorAll('.ph-import .ph-group').length === 2`, 8000)
      .catch(async () => { throw new Error(`"Add photos" did not show 2 groups: ${await b.ev(`(document.querySelector('#modal') || {}).innerText || 'no dialog'`)}`); });
    const subs = await b.ev(`[...document.querySelectorAll('.ph-import .ph-group .ph-sub')].map((s) => s.textContent)`);
    expect(/2021/.test(subs[0]) && /\b1 photo\b/.test(subs[0]) && /Unplaced/.test(subs[1]) && /\b3 photos\b/.test(subs[1]), `"Add photos" took a date from "digitized", EXIF DateTime or the file name: ${JSON.stringify(subs)}`);
    const before = await b.ev('__allmylifeUndo.data().events.length');
    await b.click('.ph-import [data-go]');
    await b.waitFor(`__allmylifeUndo.data().events.length > ${before}`, 15000).catch(() => { throw new Error('"Add" made no memory'); });
    await b.waitFor(`__allmylifeUndo.data().events.some((e) => e.start === '2021-08-14' && (e.photos || []).length)`, 15000).catch(() => { throw new Error('the dated photo did not make a memory on 14 Aug 2021'); });
    const time = await b.ev(`__allmylifeUndo.data().events.find((e) => e.start === '2021-08-14' && (e.photos || []).length).photos[0].time`);
    expect(time === '2021-08-14T09:30:15', `the photo's time should be the camera's clock, as written: ${time}`);
  });
}

async function check({ withDemo } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-test-meta-'));
  try {
    const arch = A.make(dir);
    await reader(arch);
    rules();
    await scanCheck(arch);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  if (withDemo) await page(withDemo);
}

module.exports = { check };
if (require.main === module) {
  check().then(() => console.log('meta: ok (without the page part; run npm test -- --only meta for that)'), (err) => {
    console.error(err.message);
    process.exit(1);
  });
}
