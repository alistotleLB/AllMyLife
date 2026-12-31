/*
 * AllMyLife: the Instagram backup reader (window.LLInstagram).
 *
 * Turns an unzipped "Download your information" export from Instagram into the same records as the
 * Facebook reader (fbimport.js, see docs/plans/facebook-import-spec.md, section 2.3), so the import
 * engine (import.js) and the import screen work on either. It never touches the page, S, or the network,
 * and never opens a media file: the engine reads the files' first bytes itself.
 *
 *   LLInstagram.CATEGORIES          [{ key, label, hint, default }], in display order
 *   LLInstagram.read(source, opts)  → Promise<ReadResult>; never throws for a bad backup (only when cancelled)
 *   LLInstagram.parseDate(text)     → { time, day } | null: the clock time as printed (for tests)
 *   opts: { timeZone (IANA, default this computer's), onProgress({ done, total }), signal,
 *           placeName(lat, lon) → Promise<{ name, lat, lon }> }
 *
 * What is read (everything else, such as messages, comments, likes and followers, is never opened):
 *   content/posts_N, reels, igtv_videos, profile_photos, other_content: posts (with pictures: on the photos layer)
 *   content/stories: stories, on the photos layer by themselves (the engine's "media" part)
 * as .html or .json, in `your_instagram_activity/content/` (2023), `your_instagram_activity/media/`
 * (later exports) or a top-level `content/` (earlier ones). JSON wins when both are there.
 *
 * Instagram's HTML prints times in US Pacific time (checked on a real export: every "Date taken" in
 * UTC is 7 or 8 hours after the time printed beside it). They are turned into this computer's time,
 * so a post made one morning in Beirut lands on that day, not the evening before. JSON times are UTC.
 *
 * The tables printed under each picture carry the device, camera and upload details. Only three rows
 * are ever read from them: Latitude, Longitude (the post's place) and Tagged users.
 */
'use strict';
(() => {
  const CATEGORIES = Object.freeze([
    Object.freeze({ key: 'photos', label: 'Photos and videos you posted', hint: 'Your posts, with what you wrote under them', default: true }),
    Object.freeze({ key: 'reels', label: 'Reels and IGTV videos', hint: 'Videos you posted as reels or on IGTV, with what you wrote', default: true }),
    Object.freeze({ key: 'profile', label: 'Profile pictures', hint: 'The pictures you used on your profile', default: true }),
  ]);
  const HTML_ZONE = 'America/Los_Angeles';
  // Pages, by file name (without .html / .json). story: its items go on the photos layer by themselves, not as posts.
  const PAGES = [
    { re: /^posts_(\d+)$/, cat: 'photos', order: 0 },
    { re: /^reels$/, cat: 'reels', order: 1, video: true },
    { re: /^igtv_videos$/, cat: 'reels', order: 2, video: true },
    { re: /^profile_photos$/, cat: 'profile', order: 3 },
    { re: /^other_content$/, cat: 'photos', order: 4 },
    { re: /^stories$/, story: true, order: 5 },
  ];

  const pad = (n) => String(n).padStart(2, '0');
  const norm = (s) => String(s == null ? '' : s).normalize('NFC').replace(/\s+/g, ' ').trim();
  function tidy(s) {
    return String(s == null ? '' : s)
      .replace(/\r\n?/g, '\n')
      .replace(/ /g, ' ')
      .split('\n').map((line) => line.trim()).join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .normalize('NFC');
  }
  // cyrb53 (seed 0), as in fbimport.js. Keys are written in base 36.
  function cyrb53(text) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
    h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
    h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
  }
  const hash = (text) => cyrb53(text).toString(36);
  // JSON exports write UTF-8 bytes as Latin-1 characters ("Ã©" for "é"): put them back.
  function repair(s) {
    const t = typeof s === 'string' ? s : '';
    if (!/[\u0080-ÿ]/.test(t) || /[^\u0000-ÿ]/.test(t)) return t;
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(t, (c) => c.charCodeAt(0)));
    } catch {
      return t;
    }
  }

  // ═══════════════════════════════════════════════════════════ dates
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const DATE = /^(\p{L}{3,})\.? (\d{1,2}), (\d{4}),? (\d{1,2}):(\d{2})(?::(\d{2}))? ?([ap])\.?m\.?$/iu;
  function stamp(y, mo, d, h, mi, s) {
    if (!(y >= 1900 && y <= 2200 && mo >= 1 && mo <= 12 && d >= 1 && h >= 0 && h <= 23 && mi >= 0 && mi <= 59 && s >= 0 && s <= 59)) return null;
    if (d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null;
    const day = `${y}-${pad(mo)}-${pad(d)}`;
    return { time: `${day}T${pad(h)}:${pad(mi)}:${pad(s)}`, day };
  }
  const to24 = (h, ap) => (h >= 1 && h <= 12 ? (h % 12) + (ap === 'p' ? 12 : 0) : -1);
  // "Jan 1, 2024, 9:27 AM", as printed (English exports).
  function parseDate(text) {
    const t = String(text == null ? '' : text);
    if (t.length > 80) return null;
    const m = DATE.exec(t.replace(/\s+/g, ' ').trim());
    if (!m) return null;
    const mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1;
    return mo ? stamp(+m[3], mo, +m[2], to24(+m[4], m[7].toLowerCase()), +m[5], +(m[6] || 0)) : null;
  }
  // Other account languages: the Facebook reader's month tables (fbimport.js), when it is there.
  const pickDates = (samples) => (window.LLFacebook && typeof window.LLFacebook.pickDates === 'function' ? window.LLFacebook.pickDates(samples) : { parse: parseDate, locale: '' });
  // A date that some reader may understand: a 4-digit year and a clock time, in a short line.
  const looksDated = (t) => t.length > 0 && t.length <= 60 && /\d{4}/.test(t) && /\d{1,2}[:.h]\d{2}/.test(t);

  const formatters = new Map();
  function partsIn(ms, timeZone) {
    let f = formatters.get(timeZone || '');
    if (!f) {
      const make = (tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
      try {
        f = make(timeZone || undefined);
      } catch {
        f = make(undefined); // an unknown zone name: this computer's
      }
      formatters.set(timeZone || '', f);
    }
    const p = {};
    for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value;
    return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second };
  }
  const asUtc = (p) => Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
  // A clock time read in one zone, as the moment it was (ms). Twice round settles a change of clocks.
  function fromZone(time, timeZone) {
    const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)$/.exec(time);
    if (!m) return NaN;
    const want = { y: +m[1], mo: +m[2], d: +m[3], h: +m[4], mi: +m[5], s: +m[6] };
    let t = asUtc(want);
    for (let i = 0; i < 2; i++) t += asUtc(want) - asUtc(partsIn(t, timeZone));
    return t;
  }
  const clockAt = (ms, timeZone) => {
    if (!Number.isFinite(ms) || Math.abs(ms) > 8.64e15) return null; // beyond what a date can hold
    const p = partsIn(ms, timeZone);
    return stamp(p.y, p.mo, p.d, p.h, p.mi, p.s);
  };
  function fromSeconds(v, timeZone) {
    let n = Number(v);
    if ((typeof v !== 'number' && typeof v !== 'string') || v === '' || !Number.isFinite(n) || n <= 0) return null;
    if (n > 1e11) n /= 1000; // milliseconds
    return clockAt(n * 1000, timeZone);
  }

  // ═══════════════════════════════════════════════════════════ the backup's files
  const pathParts = (p) => String(p == null ? '' : p).replace(/\\/g, '/').split('/').filter((x) => x && x !== '.');
  const lower = (s) => s.toLowerCase();
  // Where a page is, and the export folder its media addresses start from.
  function pageOf(path) {
    const parts = pathParts(path);
    const file = parts[parts.length - 1] || '';
    const m = /^(.+)\.(html|json)$/i.exec(file);
    if (!m || parts.length < 2) return null;
    const dir = lower(parts[parts.length - 2]);
    const up = lower(parts[parts.length - 3] || '');
    let rootLen;
    if (dir === 'content' && up === 'your_instagram_activity') rootLen = parts.length - 3;
    else if (dir === 'media' && up === 'your_instagram_activity') rootLen = parts.length - 3;
    else if (dir === 'content') rootLen = parts.length - 2;
    else return null;
    const name = lower(m[1]);
    const kind = PAGES.find((k) => k.re.test(name));
    if (!kind) return null;
    const n = +((kind.re.exec(name) || [])[1] || 0);
    return { path, kind, n, format: lower(m[2]), root: parts.slice(0, rootLen).join('/'), id: `${parts.slice(0, rootLen).join('/')}|${name}` };
  }
  // Messages are never read: whatever is in a folder called "messages" is left out before pages or pictures are looked
  // for, whatever it is called itself.
  const inMessages = (path) => pathParts(path).slice(0, -1).some((p) => lower(p) === 'messages');
  function indexFiles(listing) {
    const full = new Map();
    const tail = new Map();
    const base = new Map();
    for (const it of listing) {
      const parts = pathParts(it.path);
      const f = { path: it.path, size: Number(it.size) || 0 };
      const key = lower(parts.join('/'));
      if (!full.has(key)) full.set(key, f);
      const i = parts.findIndex((p) => lower(p) === 'media');
      if (i >= 0 && i < parts.length - 1) {
        const k = lower(parts.slice(i).join('/'));
        if (!tail.has(k)) tail.set(k, f);
      }
      const b = lower(parts[parts.length - 1] || '');
      base.set(b, base.has(b) ? null : f); // only a name that is in the folder once
    }
    return { full, tail, base };
  }
  // A media address from a page, as a listed file (or null when the folder doesn't hold it).
  function findFile(index, root, src) {
    let s = String(src || '').trim().split(/[?#]/)[0];
    try {
      s = decodeURIComponent(s);
    } catch {
      // keep it as written
    }
    const parts = pathParts(s);
    if (!parts.length || parts.includes('..')) return null;
    const rel = lower(parts.join('/'));
    const hit = index.full.get(lower(root ? `${root}/${rel}` : rel));
    if (hit) return hit;
    const i = parts.findIndex((p) => lower(p) === 'media');
    if (i >= 0 && index.tail.has(lower(parts.slice(i).join('/')))) return index.tail.get(lower(parts.slice(i).join('/')));
    return index.base.get(lower(parts[parts.length - 1])) || null;
  }
  const isRelative = (src) => !!src && !/^[a-z][a-z0-9+.-]*:/i.test(src) && !src.startsWith('//') && !src.startsWith('#');
  const isWeb = (src) => /^https?:\/\//i.test(src || '');
  // Instagram ends every media file's name with its own number: "…_17954508767708783.jpg".
  function mediaKey(src) {
    const name = pathParts(src).pop() || '';
    const m = /_(\d{6,})(?:\.[a-z0-9]{2,5})?$/i.exec(name);
    return m ? `igm-${m[1]}` : `igm-h${hash(lower(pathParts(src).join('/')))}`;
  }
  const VIDEO_EXT = /\.(mp4|mov|m4v|webm|3gp)$/i;
  const PHOTO_EXT = /\.(jpe?g|png|gif|webp|heic|heif|avif)$/i;

  // ═══════════════════════════════════════════════════════════ HTML pages
  const kids = (el) => Array.from(el.children);
  const flat = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  const ownMedia = (root) => Array.from(root.querySelectorAll('img, video')).filter((el) => !el.closest('table') && !(el.tagName === 'IMG' && el.closest('video')));
  const hasStuff = (el) => !!el.querySelector('img, video, table');
  // The words in a caption: text as it is, <br> a new line, a blank line between blocks.
  function words(node) {
    let out = '';
    for (const c of node.childNodes) {
      if (c.nodeType === 3) out += c.data;
      else if (c.nodeType === 1) {
        const tag = c.tagName;
        if (tag === 'BR') out += '\n';
        else if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TABLE') continue;
        else if (tag === 'DIV' || tag === 'P') out += `\n${words(c)}\n`;
        else out += words(c);
      }
    }
    return out;
  }
  // The entries' box: [role="main"] (through any lone wrapper), else the element most of whose
  // children end in a date.
  function findContainer(doc) {
    const endsDated = (el) => {
      const last = el.lastElementChild;
      return !!last && !hasStuff(last) && looksDated(flat(last));
    };
    let main = doc.querySelector('[role="main"]');
    if (main) {
      while (main.children.length === 1 && !endsDated(main.children[0])) main = main.children[0];
      return { el: main, fastPath: true };
    }
    let best = null;
    let bestN = 0;
    for (const el of doc.body ? doc.body.querySelectorAll('*') : []) {
      if (el.children.length < 1 || el.closest('table')) continue;
      let n = 0;
      for (const c of el.children) if (endsDated(c)) n++;
      if (n > bestN) {
        best = el;
        bestN = n;
      }
    }
    return { el: best, fastPath: false };
  }
  // The allowed rows of an entry's tables: { lat, lon, tagged }.
  function tableFacts(entry) {
    const out = { lat: null, lon: null, tagged: [] };
    for (const td of entry.querySelectorAll('table td')) {
      const label = flat(td.firstElementChild);
      if (label !== 'Latitude' && label !== 'Longitude' && label !== 'Tagged users') continue;
      const box = td.children[1];
      if (!box) continue;
      const values = Array.from(box.querySelectorAll('div')).filter((d) => !d.querySelector('div')).map(flat).filter(Boolean);
      if (label === 'Tagged users') {
        for (const v of values.length ? values : [flat(box)]) {
          const name = v.replace(/\s*\(.*$/, '').trim();
          if (name && !out.tagged.includes(name) && out.tagged.length < 30) out.tagged.push(name.slice(0, 60));
        }
      } else {
        const n = parseFloat(values[0] || flat(box));
        if (Number.isFinite(n) && out[label === 'Latitude' ? 'lat' : 'lon'] == null) out[label === 'Latitude' ? 'lat' : 'lon'] = n;
      }
    }
    return out;
  }
  function readHtmlPage(text) {
    if (!/<\/html>\s*$/i.test(text)) return { unreadable: true };
    // A <base> would point the page's addresses elsewhere (and AllMyLife's security policy refuses it).
    const doc = new DOMParser().parseFromString(text.replace(/<base\b[^>]*>/gi, ''), 'text/html');
    const box = findContainer(doc);
    const entries = [];
    if (!box.el) return { entries, fastPath: false };
    for (const el of kids(box.el)) {
      const list = kids(el);
      let fi = -1;
      for (let i = list.length - 1; i >= 0; i--) {
        if (!hasStuff(list[i]) && flat(list[i])) {
          fi = i;
          break;
        }
      }
      const when = fi >= 0 ? flat(list[fi]) : '';
      const text = list.filter((c, i) => i !== fi && !hasStuff(c)).map((c) => tidy(words(c))).filter(Boolean).join('\n\n');
      const media = ownMedia(el).map((m) => ({ src: m.getAttribute('src') || '', type: m.tagName === 'VIDEO' ? 'video' : 'photo', caption: '' }));
      const facts = tableFacts(el);
      // A block with nothing at all in it (a page's empty row) is not an entry.
      if (!when && !text && !media.length) continue;
      entries.push({ when, text, media, ...facts });
    }
    return { entries, fastPath: box.fastPath };
  }

  // ═══════════════════════════════════════════════════════════ JSON pages
  // Built from the published shape of these exports: an array of posts ({ media: [...], title,
  // creation_timestamp }) or an object holding one (ig_stories, ig_reels_media…), whose items are posts
  // or single media ({ uri, creation_timestamp, title }).
  function readJsonPage(text, kind) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return { unreadable: true };
    }
    let list = Array.isArray(data) ? data : null;
    if (!list && data && typeof data === 'object') list = Object.values(data).find(Array.isArray) || null;
    if (!list) return { unreadable: true };
    const entries = [];
    for (const it of list) {
      if (!it || typeof it !== 'object') continue;
      const raw = Array.isArray(it.media) ? it.media.filter((m) => m && typeof m === 'object') : typeof it.uri === 'string' ? [it] : [];
      const first = raw[0] || {};
      const text = tidy(repair(it.title || (raw.length === 1 ? first.title : '') || ''));
      const facts = { lat: null, lon: null, tagged: [] };
      const media = raw.map((m) => {
        const src = repair(String(m.uri || ''));
        const exif = (((m.media_metadata || {}).photo_metadata || (m.media_metadata || {}).video_metadata || {}).exif_data) || [];
        for (const x of Array.isArray(exif) ? exif : []) {
          // (Both must be there: Number(null) is 0, a pin on the equator.)
          if (x && facts.lat == null && x.latitude != null && x.longitude != null && Number.isFinite(Number(x.latitude)) && Number.isFinite(Number(x.longitude)) && x.latitude !== '' && x.longitude !== '') {
            facts.lat = Number(x.latitude);
            facts.lon = Number(x.longitude);
          }
        }
        const type = VIDEO_EXT.test(src) ? 'video' : PHOTO_EXT.test(src) ? 'photo' : kind.video || (kind.story && /video/i.test(src)) ? 'video' : 'photo';
        const cap = tidy(repair(m.title || ''));
        return { src, type, caption: cap && cap !== text ? cap : '' };
      });
      const ts = it.creation_timestamp != null ? it.creation_timestamp : first.creation_timestamp;
      if (!text && !media.length) continue;
      entries.push({ seconds: ts, text, media, ...facts });
    }
    return { entries, fastPath: true };
  }

  // ═══════════════════════════════════════════════════════════ read
  async function read(source, opts) {
    const o = opts || {};
    const report = { pages: [], zone: '', merged: 0, missingFiles: 0, notInBackup: 0, undated: 0, warnings: [] };
    let format = 'html';
    const answer = (problem, records) => ({ ok: !problem, problem, format, posts: [], media: [], albums: [], ...records, report });
    const stopIfCancelled = () => {
      if (!o.signal || !o.signal.aborted) return;
      const e = new Error('The import was cancelled');
      e.name = 'AbortError';
      e.aborted = true;
      throw e;
    };
    const progress = (done, total) => {
      try {
        if (typeof o.onProgress === 'function') o.onProgress({ done, total });
      } catch {
        // a screen's mistake must not stop the read
      }
    };
    const zone = o.timeZone || undefined;
    try {
      stopIfCancelled();
      const listed = await source.list();
      const listing = (Array.isArray(listed) ? listed : []).filter((it) => it && typeof it.path === 'string' && !inMessages(it.path));
      let found = listing.map((it) => pageOf(it.path)).filter(Boolean);
      if (!found.length) return answer('no-backup');
      const index = indexFiles(listing);
      // Page by page, JSON wins where both are there (a partial JSON download beside an HTML one
      // never hides the HTML pages); the same page twice (two downloads in one folder) is read once.
      const hasJson = new Set(found.filter((p) => p.format === 'json').map((p) => p.id));
      found = found.filter((p) => p.format === 'json' || !hasJson.has(p.id));
      format = hasJson.size ? 'json' : 'html';
      const seen = new Set();
      found = found.filter((p) => !seen.has(p.id) && seen.add(p.id)).sort((a, b) => a.kind.order - b.kind.order || a.n - b.n || a.root.localeCompare(b.root));
      progress(0, found.length);

      const pagesRead = [];
      for (let i = 0; i < found.length; i++) {
        stopIfCancelled();
        const pg = found[i];
        let text;
        try {
          text = await source.text(pg.path);
        } catch {
          return answer('unreadable');
        }
        const got = pg.format === 'json' ? readJsonPage(text, pg.kind) : readHtmlPage(text);
        if (got.unreadable) return answer('unreadable');
        pagesRead.push({ pg, got });
        progress(i + 1, found.length);
        await new Promise((r) => setTimeout(r, 0)); // the window stays responsive
      }

      // Dates: the printed ones in the page's language (English, or one the Facebook reader knows),
      // from Pacific time into this computer's.
      const html = pagesRead.filter((x) => x.pg.format === 'html');
      const dates = pickDates(html.flatMap((x) => x.got.entries.map((e) => e.when)).filter(Boolean));
      if (dates.locale) report.warnings.push({ code: 'locale-dates', n: 1 });
      if (html.length) report.zone = HTML_ZONE;
      const whenOf = (e, pg) => {
        if (pg.format === 'json') return fromSeconds(e.seconds, zone);
        const printed = dates.parse(e.when);
        return printed ? clockAt(fromZone(printed.time, HTML_ZONE), zone) : null;
      };

      const posts = [];
      const media = [];
      const byKey = new Map();
      const places = new Map();
      const placeOf = async (lat, lon) => {
        if (lat == null || lon == null || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0) || typeof o.placeName !== 'function') return null;
        const k = `${lat.toFixed(3)},${lon.toFixed(3)}`;
        if (!places.has(k)) {
          let p = null;
          try {
            p = await o.placeName(lat, lon);
          } catch {
            p = null;
          }
          places.set(k, p && p.name ? { name: String(p.name), address: '', lat: Number(p.lat ?? lat), lon: Number(p.lon ?? lon) } : null);
        }
        return places.get(k);
      };
      const mediaFor = (pg, m, when, extra) => {
        if (isWeb(m.src)) {
          report.notInBackup++;
          return null;
        }
        if (!isRelative(m.src)) return null;
        const key = mediaKey(m.src);
        if (byKey.has(key)) return byKey.get(key);
        const file = findFile(index, pg.root, m.src);
        if (!file) report.missingFiles++;
        const item = { key, type: m.type, path: file ? file.path : '', size: file ? file.size : 0, time: when.time, day: when.day, taken: null, album: { key: '', name: '', kind: 'none' }, caption: m.caption || '', story: false, postKey: null, ...extra };
        byKey.set(key, item);
        media.push(item);
        return item;
      };

      for (const { pg, got } of pagesRead) {
        const page = { path: pg.path, kind: pg.kind.story ? 'stories' : pg.kind.cat, entries: got.entries.length, dated: 0, fastPath: got.fastPath };
        report.pages.push(page);
        let undated = 0;
        for (const e of got.entries) {
          const when = whenOf(e, pg);
          if (!when) {
            undated++;
            continue;
          }
          page.dated++;
          if (pg.kind.story) {
            for (const m of e.media) mediaFor(pg, { ...m, caption: m.caption || e.text }, when, { story: true });
            continue;
          }
          const remote = e.media.filter((m) => isWeb(m.src)).length;
          const items = e.media.map((m) => mediaFor(pg, m, when, { postOnly: true })).filter(Boolean);
          const keys = [...new Set(items.map((m) => m.key))];
          const cat = e.text || keys.length || remote ? pg.kind.cat : 'empty';
          const q = +when.time.slice(14, 16) % 15; // the same minute-of-a-quarter in every time zone
          // A post with pictures is known by them (a caption edited on Instagram is still the same post);
          // one without is known by its words and day, so two such posts never become one.
          const key = `igp-${hash(keys.length ? [cat, [...keys].sort().join(',')].join('|') : [cat, norm(e.text).slice(0, 300), '', when.day].join('|'))}-${q}`;
          const place = await placeOf(e.lat, e.lon);
          const tagged = e.tagged || [];
          const withLine = tagged.length ? `You tagged ${tagged.length < 2 ? tagged[0] : `${tagged.slice(0, -1).join(', ')} and ${tagged[tagged.length - 1]}`}` : '';
          posts.push({ key, time: when.time, day: when.day, cat, by: 'layout', title: '', text: e.text, links: [], media: keys, place, item: '', with: withLine, event: null, edited: null, url: '' });
        }
        report.undated += undated;
        // A page that can't be dated isn't half-read: nothing comes in until the backup is.
        if (undated > 1 && undated > 0.05 * got.entries.length) return answer('dates');
      }
      if (report.undated) report.warnings.push({ code: 'undated-entries', n: report.undated });
      if (hasJson.size) report.warnings.push({ code: 'json-unverified', n: 1 });

      // The same post twice (two downloads in one folder): one, with the pictures of both.
      const twins = new Map();
      const kept = [];
      for (const p of posts) {
        const t = twins.get(p.key);
        if (!t) {
          twins.set(p.key, p);
          kept.push(p);
          continue;
        }
        report.merged++;
        for (const k of p.media) if (!t.media.includes(k)) t.media.push(k);
      }
      for (const p of kept) for (const k of p.media) {
        const m = byKey.get(k);
        if (m && !m.postKey) {
          m.postKey = p.key;
          if (p.time < m.time) Object.assign(m, { time: p.time, day: p.day });
        }
      }
      const byTime = (a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
      kept.sort(byTime);
      media.sort(byTime);
      return answer('', { posts: kept, media });
    } catch (e) {
      if (e && e.aborted) throw e;
      return answer('unreadable');
    }
  }

  window.LLInstagram = { CATEGORIES, read, parseDate };
})();
