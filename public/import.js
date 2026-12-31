/* AllMyLife — bringing a Facebook, Instagram, X or Tumblr backup into the timeline: window.LLImport.
 * A reader (fbimport.js, window.LLFacebook; igimport.js, window.LLInstagram; ximport.js, window.LLX; tmimport.js, window.LLTumblr) turns a backup into the
 * same records; this file chooses what to
 * bring in (filter, plan), copies the pictures and videos (copy) and builds the memories (build).
 * app.js's runImport does the guards, the one Undo step and the save, so this file never touches the
 * page's state itself: everything it changes is handed to it.
 * Everything from a backup is untrusted: nothing here puts backup text into markup, and no address
 * found in a backup is ever fetched (files come only through the Source the person picked). */
'use strict';
(() => {
  const MB = 1024 * 1024;
  const MAX_VIDEO = 2 * 1024 ** 3; // the server's limit for one video
  const MAX_JSON = 50 * 1024 * 1024; // the server's limit for the timeline file
  const MAX_PHOTO = 40 * 1024 * 1024; // the server's (and uploadPhoto's) limit for one photo
  // The most one memory keeps (app.js's normalize cuts the rest when a file is opened).
  const MAX_DAY_POSTS = 1000;
  const MAX_DAY_VIDEOS = 200;
  const KEY_OK = /^[A-Za-z0-9:._-]{1,96}$/;
  const TIME_OK = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/;
  // Used only when fbimport.js is missing (labels are then unknown, see section 3 of the spec).
  const DEFAULT_CATS = ['photos', 'status', 'link'];

  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  // The platforms a backup can come from: its reader, its name and its two layers. options.kind picks
  // one; an imported memory's source.kind says which it came from, so each keeps its own layers and days.
  const PLATFORMS = {
    facebook: { name: 'Facebook', reader: () => window.LLFacebook, layers: { posts: 'Facebook posts', media: 'Facebook photos' } },
    // Its pictures layer holds the posts with pictures and the stories (it was "Instagram stories" before 1.15.0).
    instagram: { name: 'Instagram', reader: () => window.LLInstagram, layers: { posts: 'Instagram posts', media: 'Instagram photos' } },
    // X (Twitter) has no stories or albums: its photos layer holds only the posts with pictures.
    x: { name: 'X', reader: () => window.LLX, layers: { posts: 'X posts', media: 'X photos' } },
    // Tumblr has no stories or albums either: its photos layer holds only the posts with pictures.
    tumblr: { name: 'Tumblr', reader: () => window.LLTumblr, layers: { posts: 'Tumblr posts', media: 'Tumblr photos' } },
  };
  // Names a platform's layer had in older versions: still read as that layer's default name.
  const OLD_NAMES = { instagram: { media: ['Instagram stories'] } };
  const oldNames = (kind, part) => (Object.hasOwn(OLD_NAMES, kind) && OLD_NAMES[kind][part]) || [];
  // The settings' socialLayers (options.shared): 'own' (each platform its two layers), 'shared' (every
  // platform's posts on one layer and pictures on another) or 'one' (everything on one layer, added in
  // 1.15.0). These are the shared layers' names; 'all' is the one layer's. Each day stays its own memory
  // per platform (source.kind), so re-imports and switching back keep working.
  const SHARED_LAYERS = { posts: 'Social media posts', media: 'Social media photos', all: 'Social media' };
  // true and 'shared' → 'shared'; 'one' → 'one'; anything else → 'own'.
  const modeOf = (m) => (m === 'one' ? 'one' : m === true || m === 'shared' ? 'shared' : 'own');
  // New layers' colours. Instagram's: a deep rose for posts and an amber for stories, so the two
  // platforms never share a colour. The photos teal is #1d7f97, 4.6:1 on white, so its small squares
  // still read (the style tile's imported layer). X's: a slate, its own black softened so the
  // layer's beads still read on the dark theme. Tumblr's: a violet and a green, as its own navy would be lost there.
  // Shared layers take Facebook's.
  const LAYER_COLORS = { facebook: { posts: '#5468c4', media: '#1d7f97' }, instagram: { posts: '#b5386e', media: '#a35a0c' }, x: { posts: '#4a5a6e', media: '#5b6b3a' }, tumblr: { posts: '#7a4fa8', media: '#2f7d5b' } };
  // A platform AllMyLife knows: its own key only, so a hand-made file's kind "constructor" or
  // "toString" is no platform.
  const isPlatform = (kind) => typeof kind === 'string' && Object.hasOwn(PLATFORMS, kind);
  const platform = (kind) => (isPlatform(kind) ? PLATFORMS[kind] : PLATFORMS.facebook);
  const kindOf = (kind) => (isPlatform(kind) ? kind : 'facebook');
  const categories = (kind) => {
    const r = platform(kind).reader();
    return r && Array.isArray(r.CATEGORIES) ? r.CATEGORIES : null;
  };
  function catLabel(key, kind) {
    const c = (categories(kind) || []).find((x) => x && x.key === key);
    return c ? String(c.label || '') : '';
  }
  // The same rule as app.js's cleanUrl: only real web links.
  function cleanUrl(s) {
    let v = String(s || '').trim();
    if (!v) return null;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = `https://${v}`;
    try {
      const u = new URL(v);
      return (u.protocol === 'http:' || u.protocol === 'https:') && u.href.length <= 2048 ? u.href : null;
    } catch {
      return null;
    }
  }
  // Days compared as numbers, for "a day at most 1 apart".
  const dayNum = (d) => {
    const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(String(d || ''));
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5 : NaN;
  };
  // The day before, the day itself and the day after ("2020-01-05" → 4, 5 and 6 January).
  const nearDays = (d) => {
    const n = dayNum(d);
    return Number.isFinite(n) ? [-1, 0, 1].map((k) => new Date((n + k) * 864e5).toISOString().slice(0, 10)) : [d];
  };

  // ───────────────────────────────────────────── sources (section 2.1 of the spec)
  // A picked folder's File objects ask Windows for each size the first time (about 1 s per 15,000 files
  // on a fresh folder), so the list is built in slices with a pause between them: the page keeps
  // drawing (the moving bar, the count) instead of freezing. onProgress(done, total) after each slice.
  // A pause long enough for the page to draw a frame (scheduler.yield() comes back before it does).
  const LIST_SLICE_MS = 25;
  const breathe = () => new Promise((r) => setTimeout(r, 0));
  function fromMap(name, map) {
    return {
      name,
      list: async (onProgress) => {
        const out = [];
        let until = performance.now() + LIST_SLICE_MS;
        for (const [path, b] of map) {
          out.push({ path, size: b.size });
          if (out.length % 50 === 0 && performance.now() > until) {
            if (typeof onProgress === 'function') onProgress(out.length, map.size);
            await breathe();
            until = performance.now() + LIST_SLICE_MS;
          }
        }
        return out;
      },
      file: async (p) => map.get(p) || null,
      text: async (p) => {
        const b = map.get(p);
        if (!b) throw new Error('that file is no longer there');
        return b.text();
      },
    };
  }
  const slash = (p) => String(p || '').split('\\').join('/');
  // A folder picked with <input webkitdirectory>, or an array of File (the path is webkitRelativePath).
  function folderSource(files) {
    const map = new Map();
    for (const f of Array.from(files || [])) {
      const p = slash(f && (f.webkitRelativePath || f.name));
      if (p && !map.has(p)) map.set(p, f);
    }
    const first = map.keys().next().value || '';
    return fromMap(first.includes('/') ? first.split('/')[0] : 'folder', map);
  }
  // For tests: { path: Blob | string }.
  function memorySource(name, obj) {
    const map = new Map();
    for (const [p, v] of Object.entries(obj || {})) map.set(slash(p), v instanceof Blob ? v : new Blob([String(v)]));
    return fromMap(String(name || 'memory'), map);
  }
  // The read-only test folder the server offers when run with ALLMYLIFE_IMPORT_DIR (never in the desktop app).
  async function devSource() {
    let r;
    try {
      r = await fetch('api/import-src/list', { cache: 'no-store' });
    } catch {
      throw new Error('AllMyLife’s black window seems to be closed.');
    }
    if (r.status === 404) throw new Error('There is no test backup folder: start AllMyLife with “node server.js” and ALLMYLIFE_IMPORT_DIR set to the folder.');
    if (!r.ok) throw new Error(`The test backup folder couldn’t be listed (error ${r.status}).`);
    const raw = await r.json();
    const listed = (Array.isArray(raw) ? raw : []).filter((x) => x && typeof x.p === 'string').map((x) => ({ path: x.p, size: Number(x.s) || 0 }));
    const url = (p) => `api/import-src/file?p=${encodeURIComponent(p)}`;
    return {
      name: 'dev',
      list: async () => listed.map((x) => ({ ...x })),
      file: async (p) => {
        try {
          const f = await fetch(url(p), { cache: 'no-store' });
          return f.ok ? await f.blob() : null;
        } catch {
          return null;
        }
      },
      text: async (p) => {
        const f = await fetch(url(p), { cache: 'no-store' });
        if (!f.ok) throw new Error('that file is no longer there');
        return f.text();
      },
    };
  }

  // ───────────────────────────────────────────── files
  // What a file really is, from its first bytes (91 real files have no extension).
  async function sniff(blob) {
    const b = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
    const at = (o, s) => b.length >= o + s.length && [...s].every((c, i) => b[o + i] === c.charCodeAt(0));
    if (b[0] === 0xff && b[1] === 0xd8) return { kind: 'photo', type: 'image/jpeg', ext: 'jpg' };
    if (b[0] === 0x89 && at(1, 'PNG')) return { kind: 'photo', type: 'image/png', ext: 'png' };
    if (at(0, 'GIF8')) return { kind: 'photo', type: 'image/gif', ext: 'gif' };
    if (at(0, 'RIFF') && at(8, 'WEBP')) return { kind: 'photo', type: 'image/webp', ext: 'webp' };
    if (at(0, 'BM') && [12, 40, 52, 56, 64, 108, 124].includes(b[14]) && b[15] === 0) return { kind: 'photo', type: 'image/bmp', ext: 'bmp' };
    if (at(4, 'ftyp')) {
      // The same box starts HEIC and AVIF pictures: those are not videos.
      if (at(8, 'avif') || at(8, 'avis')) return { kind: 'photo', type: 'image/avif', ext: 'avif' };
      if (['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1'].some((x) => at(8, x))) return { kind: null, type: '', ext: '' };
      return { kind: 'video', type: 'video/mp4', ext: 'mp4' };
    }
    if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { kind: 'video', type: 'video/webm', ext: 'webm' };
    return { kind: null, type: '', ext: '' };
  }
  const hex = (buf) => Array.from(new Uint8Array(buf), (x) => x.toString(16).padStart(2, '0')).join('');
  const PIECE = 4 * MB; // a video is read this much at a time, never whole
  const cancelledNow = (signal) => {
    if (signal && signal.aborted) throw Object.assign(new Error('cancelled'), { aborted: true });
  };
  // What is stored under this name: 'free' (nothing), 'same' (the very same file, compared whole, a piece at a time) or
  // 'other'. One that can't be read counts as another; no answer at all from AllMyLife is an error (status 0).
  async function whatsThere(name, blob, signal) {
    const url = `photos/${name}`;
    // Every answer is read to its end, like the app's own (drained): thousands left unread once ended the page.
    const ask = async (more) => {
      cancelledNow(signal);
      try {
        const r = await fetch(url, { cache: 'no-store', signal, ...more });
        return { status: r.status, ok: r.ok, length: Number(r.headers.get('content-length')), bytes: new Uint8Array(await r.arrayBuffer()) };
      } catch {
        cancelledNow(signal);
        throw Object.assign(new Error('it couldn’t be saved'), { status: 0 });
      }
    };
    const head = await ask({ method: 'HEAD' });
    if (head.status === 404) return 'free';
    if (!head.ok || head.length !== blob.size) return 'other';
    for (let at = 0; at < blob.size; at += PIECE) {
      const end = Math.min(at + PIECE, blob.size);
      const theirs = await ask({ headers: { Range: `bytes=${at}-${end - 1}` } });
      if (!theirs.ok || theirs.bytes.length !== end - at) return 'other';
      const mine = new Uint8Array(await blob.slice(at, end).arrayBuffer());
      cancelledNow(signal);
      for (let i = 0; i < mine.length; i++) if (mine[i] !== theirs.bytes[i]) return 'other';
    }
    return 'same';
  }
  // A name from all of a video, read a piece at a time (each piece's hash, then the hash of those). Its "fbv" keeps it
  // apart from the short names, which lib/whole.cjs checks a file against.
  async function wholeVideoId(blob, signal) {
    const hashes = [new TextEncoder().encode(`${blob.size}|`)];
    for (let at = 0; at < blob.size; at += PIECE) {
      cancelledNow(signal);
      hashes.push(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.slice(at, at + PIECE).arrayBuffer())));
    }
    return `fbv${hex(await crypto.subtle.digest('SHA-256', await new Blob(hashes).arrayBuffer())).slice(0, 22)}`;
  }
  // Videos hash their size and first and last megabyte, so a 140 MB file isn't read twice. That doesn't tell two files
  // apart that differ only in between (a damaged copy and its good original), so a video goes under the first of its
  // names that is free or holds this very file: this short one, the one from all of it, then that one with x2, x3…
  // (a damaged file can have it). put(name), when given, stores it there; a name that another import took meanwhile is
  // the server's 409, and the next one is tried. → { id, reused: it was stored already }
  async function placeVideo(blob, { signal, put = null } = {}) {
    const { ext } = await sniff(blob);
    const short = await new Blob([`${blob.size}|`, blob.slice(0, MB), blob.slice(Math.max(0, blob.size - MB))]).arrayBuffer();
    let id = `fb${hex(await crypto.subtle.digest('SHA-256', short)).slice(0, 22)}`;
    let whole = '';
    for (let n = 1; n < 10; n++) {
      const there = await whatsThere(`${id}.${ext}`, blob, signal);
      if (there === 'same') return { id, reused: true };
      if (there === 'free') {
        try {
          if (put) await put(`${id}.${ext}`);
          return { id, reused: false };
        } catch (err) {
          if (!err || err.status !== 409) throw err;
        }
      }
      whole = whole || (await wholeVideoId(blob, signal));
      id = n === 1 ? whole : `${whole}x${n}`;
    }
    throw Object.assign(new Error('it couldn’t be saved'), { status: 409 });
  }
  // A name made from the content: the same picture is stored once, and a second import never copies it again.
  // A video's is the one placeVideo finds for it (for one added by hand). signal (videos): Cancel.
  async function mediaId(blob, kind, { signal } = {}) {
    if (kind === 'video') return (await placeVideo(blob, { signal })).id;
    // A photo is hashed as it is read (no second copy of it in memory).
    return `fb${hex(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())).slice(0, 22)}`;
  }
  // A still picture, size and length of a video, made on this computer before anything is uploaded.
  // null = the browser can't play it (FLV, damaged): it is then skipped, never stored.
  // { failed: true } = it didn't load in time (a slow drive, or cancelled): counted as failed, not
  // as unplayable. opts: { signal }.
  let posterQueue = Promise.resolve();
  function poster(blob, opts = {}) {
    const run = posterQueue.then(() => posterOf(blob, opts.signal)); // one video at a time
    posterQueue = run.catch(() => {});
    return run;
  }
  // A browser tab in the background loads no media until it is looked at again (Chrome and Edge;
  // the desktop app loads at once). Resolves when the page is visible, or the import is cancelled.
  function whenVisible(signal) {
    return new Promise((resolve) => {
      if (!document.hidden || (signal && signal.aborted)) return resolve();
      const done = () => {
        document.removeEventListener('visibilitychange', check);
        if (signal) signal.removeEventListener('abort', done);
        resolve();
      };
      const check = () => {
        if (!document.hidden) done();
      };
      document.addEventListener('visibilitychange', check);
      if (signal) signal.addEventListener('abort', done, { once: true });
    });
  }
  async function posterOf(blob, signal) {
    const url = URL.createObjectURL(blob);
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    // Resolves 'ok', 'error' or 'timeout'.
    const wait = (name, ms) =>
      new Promise((resolve) => {
        const end = (how) => {
          clearTimeout(t);
          v.removeEventListener(name, yes);
          v.removeEventListener('error', no);
          resolve(how);
        };
        const yes = () => end('ok');
        const no = () => end('error');
        const t = setTimeout(() => end('timeout'), ms);
        v.addEventListener(name, yes);
        v.addEventListener('error', no);
      });
    try {
      let loaded = wait('loadeddata', 8000);
      v.src = url;
      let how = await loaded;
      if (how === 'timeout' && document.hidden) {
        // Hidden: wait until AllMyLife is looked at again, then load it once more.
        await whenVisible(signal);
        if (signal && signal.aborted) return { failed: true };
        loaded = wait('loadeddata', 8000);
        v.load();
        how = await loaded;
      }
      if (how === 'timeout') return { failed: true };
      if (how !== 'ok' || !v.videoWidth) return null;
      const dur = Number.isFinite(v.duration) ? v.duration : 0;
      if (dur > 2) {
        const seeked = wait('seeked', 4000); // too slow: the first frame will do
        v.currentTime = Math.min(1, dur * 0.25);
        await seeked;
      }
      const w = v.videoWidth;
      const h = v.videoHeight;
      const s = Math.min(1, 640 / w);
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * s));
      c.height = Math.max(1, Math.round(h * s));
      // Drawn by the processor and emptied right away, like a photo's thumbnail (uploadPhoto in app.js).
      c.getContext('2d', { willReadFrequently: true }).drawImage(v, 0, 0, c.width, c.height);
      const still = await new Promise((resolve) =>
        c.toBlob((b) => {
          c.width = 0;
          c.height = 0;
          resolve(b);
        }, 'image/jpeg', 0.85)
      );
      return { poster: still || null, w, h, dur: Math.round(dur * 10) / 10 };
    } catch {
      return null;
    } finally {
      v.removeAttribute('src');
      v.load();
      URL.revokeObjectURL(url);
    }
  }
  // A streamed upload with progress (fetch can't report it). Rejects with { status } (0 = no answer).
  function putVideo(name, blob, opts = {}) {
    return new Promise((resolve, reject) => {
      if (opts.signal && opts.signal.aborted) return reject({ status: 0, aborted: true });
      const x = new XMLHttpRequest();
      x.open('PUT', `api/videos/${name}`);
      x.setRequestHeader('Content-Type', /\.webm$/.test(name) ? 'video/webm' : 'video/mp4');
      if (opts.onProgress) x.upload.onprogress = (e) => opts.onProgress(e.loaded, e.total);
      x.onload = () => (x.status >= 200 && x.status < 300 ? resolve({ status: x.status }) : reject({ status: x.status }));
      x.onerror = () => reject({ status: 0 });
      x.onabort = () => reject({ status: 0, aborted: true });
      if (opts.signal) opts.signal.addEventListener('abort', () => x.abort(), { once: true });
      x.send(blob);
    });
  }

  // ───────────────────────────────────────────── options, filter, plan (pure)
  function options(o = {}) {
    const layers = o.layers && typeof o.layers === 'object' ? o.layers : {};
    const kind = kindOf(o.kind);
    const pf = platform(kind);
    return {
      kind,
      records: o.records || null,
      categories: o.categories ?? 'default',
      mediaLayer: o.mediaLayer !== false,
      photos: o.photos !== false,
      videos: o.videos !== false,
      stories: o.stories !== false,
      albums: Array.isArray(o.albums) ? o.albums.map(String) : 'all',
      from: String(o.from || ''),
      to: String(o.to || ''),
      layers: { posts: String(layers.posts || pf.layers.posts).slice(0, 60), media: String(layers.media || pf.layers.media).slice(0, 60) },
      tag: String(o.tag ?? pf.name).trim().replace(/^#+/, '').replace(/\s+/g, ' ').slice(0, 40),
      fold: o.fold === true,
      shared: modeOf(o.shared),
      version: String(o.version || ''),
      dryRun: !!o.dryRun,
      signal: o.signal || null,
      onProgress: typeof o.onProgress === 'function' ? o.onProgress : null,
    };
  }
  // '' | 'YYYY' | 'YYYY-MM' | 'YYYY-MM-DD', widened to whole days: '2014-12' is 1 to 31 December 2014.
  function dayRange(from, to) {
    const one = (s, last) => {
      if (!s) return '';
      const m = /^(\d{4})(?:-(\d\d)(?:-(\d\d))?)?$/.exec(s);
      if (!m) return null;
      const y = +m[1];
      const mo = m[2] ? +m[2] : last ? 12 : 1;
      if (mo < 1 || mo > 12) return null;
      const dim = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      const d = m[3] ? +m[3] : last ? dim : 1;
      if (d < 1 || d > dim) return null;
      return `${m[1]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    };
    const a = one(from, false);
    const b = one(to, true);
    if (a === null || b === null || (a && b && a > b)) return null;
    return { a, b };
  }
  function wantedCats(c, kind) {
    if (c === 'all') return null; // every category except 'empty'
    if (Array.isArray(c)) return new Set(c.map(String));
    const cats = categories(kind);
    return new Set(cats ? cats.filter((x) => x && x.default).map((x) => x.key) : DEFAULT_CATS);
  }
  // Which posts and which pictures this import is about. Never 'empty' entries.
  function filter(records, opts) {
    const o = options(opts);
    const out = { posts: [], media: [], filteredOut: 0, empty: 0, reason: '', byKey: new Map() };
    const range = dayRange(o.from, o.to);
    if (!range) {
      out.reason = 'bad-range';
      return out;
    }
    const inRange = (d) => typeof d === 'string' && !!d && (!range.a || d >= range.a) && (!range.b || d <= range.b);
    const want = wantedCats(o.categories, o.kind);
    // A sticker comes only when stickers are asked for: without them, a post with words comes without its sticker.
    const stickers = !want || want.has('sticker');
    const kindOn = (m) => (!m.sticker || stickers) && (m.type === 'video' ? o.videos : o.photos);
    const media = Array.isArray(records && records.media) ? records.media : [];
    for (const m of media) if (m && typeof m.key === 'string') out.byKey.set(m.key, m);
    for (const p of Array.isArray(records && records.posts) ? records.posts : []) {
      if (!p) continue;
      if (p.cat === 'empty') {
        out.empty++;
        continue;
      }
      if (!inRange(p.day) || (want && !want.has(p.cat))) {
        out.filteredOut++;
        continue;
      }
      // A post in range always brings its own pictures (if that kind of file is wanted at all).
      out.posts.push({ ...p, media: (Array.isArray(p.media) ? p.media : []).filter((k) => out.byKey.has(k) && kindOn(out.byKey.get(k))) });
    }
    if (o.mediaLayer) {
      const albums = o.albums === 'all' ? null : new Set(o.albums);
      // A picture of a post that comes in goes with its post (Facebook also keeps it in an album).
      const inPost = new Set(out.posts.flatMap((p) => p.media));
      for (const m of media) {
        // postOnly: a picture that is only part of a post (Instagram's, a Facebook sticker), never on the photos layer by itself.
        if (!m || m.postOnly || inPost.has(m.key) || !inRange(m.day) || !kindOn(m) || (m.story && !o.stories)) continue;
        const a = m.album || {};
        if (albums && a.kind !== 'none' && a.key && !albums.has(a.key)) continue; // items in no album always come
        out.media.push(m);
      }
    }
    return out;
  }
  // An imported day's memory is one of three: a posts day (source.part 'posts'), the day's posts with
  // pictures (part 'posts' with pics: true, added in 1.15.0; on the photos layer) or a photos day of
  // pictures that belong to no post (part 'media'). partOf: the layer part it belongs on.
  const homeSlot = (src) => (src.part === 'posts' && src.pics === true ? 'pics' : src.part);
  const partOf = (src) => (src && src.part === 'posts' && src.pics !== true ? 'posts' : 'media');
  // A post with a picture or a video of its own.
  const hasPics = (p) => !!p && ((Array.isArray(p.photos) && p.photos.length > 0) || (Array.isArray(p.videos) && p.videos.length > 0) || (Array.isArray(p.items) && p.items.length > 0));
  // How a memory's pictures are read, and opened before they change. From 3.0.0 the app holds them as
  // library items and hands its own accessors in (usePics): pics(ev) and postPics(ev, p) give them the
  // old way (records, and a post's record ids), and open(ev) holds that memory the old way so the code
  // below changes it as it always did; the app's commit turns it into items again. Without the app
  // (the checks run this file alone) memories hold records.
  const host = {
    pics: (ev) => ({ photos: (ev && ev.photos) || [], videos: (ev && ev.videos) || [], cover: ev ? ev.cover ?? null : null, noCover: !!(ev && ev.noCover) }),
    postPics: (ev, p) => ({ photos: (p && p.photos) || [], videos: (p && p.videos) || [] }),
    open: (ev) => ev,
    docs: (ev) => (ev.docs || []).length > 0, // (the app's: or one is on its way to it)
  };
  function usePics(h) {
    for (const k of ['pics', 'postPics', 'open', 'docs']) if (h && typeof h[k] === 'function') host[k] = h[k];
  }
  const allPics = (ev) => {
    const P = host.pics(ev);
    return [...P.photos, ...P.videos];
  };
  const postIds = (ev, p) => {
    const pp = host.postPics(ev, p);
    return [...pp.photos, ...pp.videos];
  };
  // Every Facebook key a stored picture stands for: the same picture can be in a backup twice, under
  // two numbers (uploaded twice, or in two albums), and is stored once.
  const keysOf = (x) => (x ? [x.key, ...(Array.isArray(x.keys) ? x.keys : [])].filter(Boolean) : []);
  // A post's twin slot, for when its key no longer matches: the platform (the key's first part) and
  // the post's seconds within its quarter hour, which are the same in every time zone. A newer
  // download can write the same post with other words around it (Facebook added "updated his
  // status." to posts that had no headline), and the headline is part of the key.
  const twinSlot = (key, time) => {
    const m = /T\d\d:(\d\d):(\d\d)/.exec(String(time || ''));
    const kind = String(key || '').split('-')[0];
    return m && kind ? `${kind}|${(+m[1] % 15) * 60 + +m[2]}` : '';
  };
  const oneLine = (s) => String(s == null ? '' : s).normalize('NFC').replace(/\s+/g, ' ').trim();
  // What the timeline already holds: posts by key, this platform's pictures (on any of its days), and
  // each day's home memory by slot (homeSlot); and what you removed from imported days (the file's
  // removedImports), never brought back.
  // version: this AllMyLife's version. Files an import couldn't use (failed) are skipped only when that
  // list was written by the same version: after an update they are tried again, as the new version
  // may read or play what the old one couldn't.
  // kind: the platform being imported; only its own days are homes for what comes in.
  function index(events, removed, version = '', kind = 'facebook') {
    const pk = kindOf(kind);
    const posts = new Map();
    const twins = new Map(); // twinSlot → the posts in it
    const media = new Set();
    const homes = new Map();
    const r = removed && typeof removed === 'object' ? removed : {};
    const list = (a) => new Set(Array.isArray(a) ? a : []);
    const gone = { posts: list(r.posts), media: list(r.media), postMedia: list(r.postMedia), failed: list(String(r.failedIn || '') === String(version || '') ? r.failed : []) };
    for (const ev of Array.isArray(events) ? events : []) {
      const src = ev && ev.source;
      if (src && src.kind === pk && !homes.has(`${homeSlot(src)}|${src.day}`)) homes.set(`${homeSlot(src)}|${src.day}`, ev);
      for (const p of (ev && ev.posts) || []) {
        if (!p || !p.key) continue;
        if (!posts.has(p.key)) posts.set(p.key, []);
        posts.get(p.key).push({ ev, post: p });
        const slot = twinSlot(p.key, p.time || ev.start);
        if (!slot) continue;
        if (!twins.has(slot)) twins.set(slot, []);
        twins.get(slot).push({ ev, post: p });
      }
      if (src && src.kind === pk) for (const x of allPics(ev)) for (const k of keysOf(x)) media.add(k);
    }
    return { posts, twins, media, homes, gone };
  }
  // What to add and which files to copy. A post is already in when the timeline holds its key on a day
  // at most 1 away; one that is in but lacks some of its pictures gets only those. A post or picture
  // you removed is skipped (and counted in removed / mediaRemoved).
  function plan(filtered, existing) {
    const ex = existing || index([]);
    const gone = ex.gone || { posts: new Set(), media: new Set(), postMedia: new Set(), failed: new Set() };
    const failed = gone.failed || new Set(); // files an earlier import could never bring in
    const skipped = new Set(); // those left out this time, each counted once
    const byKey = filtered.byKey || new Map();
    const res = { posts: [], topUp: [], already: 0, removed: 0, media: [], mediaAlready: 0, mediaRemoved: 0, mediaFailed: 0, mediaAbsent: 0, files: new Map(), postDays: new Set(), picDays: new Set(), mediaDays: new Set() };
    // A file the backup names but the chosen folder doesn't hold (only some parts of a download chosen,
    // or an unzip cut short): left out this time and counted, never remembered, so choosing the whole
    // backup later brings it in.
    const absent = new Set();
    const here = (k) => {
      const m = byKey.get(k);
      if (m && !m.path) {
        absent.add(k);
        return false;
      }
      return true;
    };
    const need = (k) => {
      const m = byKey.get(k);
      if (m && m.path && !res.files.has(m.key)) res.files.set(m.key, m);
    };
    const keysIn = (ev, id) => keysOf(allPics(ev).find((y) => y.id === id));
    const near = (h, p) => Math.abs(dayNum(h.post.time || h.ev.start) - dayNum(p.day)) <= 1;
    // When the key misses: the same post already in, written differently by a newer download. It is
    // on a day at most 1 away, in the same twin slot, and has the same words (or was edited after the
    // first 40 letters); a post without words shares its link or a picture. A post another one in
    // this backup matches by key, or one already matched, is never taken.
    // Tumblr's key is the post's own number, the same in every backup: a hit whatever its date now, and
    // another key is always another post, so no twin is looked for.
    const ownNumber = (p) => String(p.key || '').startsWith('tb-');
    const keyHit = (p) => (ex.posts.get(p.key) || []).find((h) => ownNumber(p) || near(h, p));
    const keyed = new Set(filtered.posts.map(keyHit).filter(Boolean).map((h) => h.post));
    const claimed = new Set();
    const sameWords = (h, p) => {
      const a = oneLine(h.post.text);
      const b = oneLine(p.text);
      if (a || b) return a === b || (a.length >= 40 && b.length >= 40 && a.slice(0, 40) === b.slice(0, 40));
      const link = (x) => cleanUrl(x && x.links && x.links[0] && x.links[0].url);
      if (link(h.post) && link(h.post) === link(p)) return true;
      const have = new Set(postIds(h.ev, h.post).flatMap((id) => keysIn(h.ev, id)));
      return (p.media || []).some((k) => have.has(k));
    };
    // Two posts that each have their own permanent address (X, Instagram) are different posts when the
    // addresses differ. Facebook's say nothing: it writes another address for the same post in every download.
    const otherPost = (h, p) => {
      if (String(p.key || '').startsWith('fbp-')) return false;
      const a = postUrl(h.post.url);
      const b = postUrl(p.url);
      return !!(a && b && a !== b);
    };
    const twinOf = (p) => {
      if (ownNumber(p)) return undefined;
      const t = ((ex.twins && ex.twins.get(twinSlot(p.key, p.time))) || []).find((h) => !keyed.has(h.post) && !claimed.has(h.post) && near(h, p) && !otherPost(h, p) && sameWords(h, p));
      if (t) claimed.add(t.post);
      return t;
    };
    // Until 3.0.0 was finished, a Tumblr picture whose name a key can't hold went by its place in the post (tmimport.js), and
    // another backup can have another order. Which picture such a key meant can't be told, so a post that has one, or had one
    // taken off, gets none of those by itself: better one missing than one you removed, or the same one twice.
    const placesIn = (keys) => new Set([...keys].map((k) => (/^(tm-.+-)\d+$/.exec(k) || [])[1]).filter(Boolean));
    const byPlace = (k, places) => places.has((byKey.get(k) || {}).byPlace);
    const offPlaces = placesIn(gone.postMedia);
    const takenOff = (k) => gone.postMedia.has(k) || byPlace(k, offPlaces);
    for (let p of filtered.posts) {
      if (gone.posts.has(p.key)) {
        res.removed++;
        continue;
      }
      // Pictures you took off a post or day stay off; the post still comes with its words.
      if (p.media.some(takenOff)) p = { ...p, media: p.media.filter((k) => !takenOff(k)) };
      // A file that could never come in (not in the backup, can't be played) isn't tried again.
      if (p.media.some((k) => failed.has(k))) {
        p.media.forEach((k) => failed.has(k) && skipped.add(k));
        p = { ...p, media: p.media.filter((k) => !failed.has(k)) };
      }
      const hit = keyHit(p) || twinOf(p);
      if (!hit) {
        res.posts.push(p);
        p.media.forEach((k) => here(k) && need(k));
        // A post with pictures makes a day on the photos layer (counted with the photos days).
        (p.media.some((k) => byKey.get(k) && byKey.get(k).path) ? res.picDays : res.postDays).add(p.day);
        continue;
      }
      res.already++;
      const have = new Set(postIds(hit.ev, hit.post).flatMap((id) => keysIn(hit.ev, id)));
      const places = placesIn(have);
      const missing = p.media.filter((k) => !have.has(k) && !byPlace(k, places) && here(k));
      // A post from an earlier import that has no link to its page yet gains it.
      const url = !hit.post.url ? postUrl(p.url) : '';
      if (missing.length || url) {
        res.topUp.push({ ev: hit.ev, post: hit.post, media: missing, url });
        missing.forEach(need);
        res.postDays.add(p.day);
      }
    }
    for (const m of filtered.media) {
      if (ex.media.has(m.key)) {
        res.mediaAlready++;
        continue;
      }
      if (gone.media.has(m.key)) {
        res.mediaRemoved++;
        continue;
      }
      if (failed.has(m.key)) {
        skipped.add(m.key);
        continue;
      }
      if (!here(m.key)) continue;
      res.media.push(m);
      need(m.key);
      res.mediaDays.add(m.day);
    }
    res.mediaFailed = skipped.size;
    res.mediaAbsent = absent.size;
    const files = [...res.files.values()];
    res.memories = res.postDays.size + res.picDays.size + res.mediaDays.size;
    res.photos = files.filter((m) => m.type !== 'video').length;
    res.videos = files.length - res.photos;
    res.bytes = files.reduce((n, m) => n + (Number(m.size) || 0), 0);
    // A rough size, in bytes (UTF-8, as the server counts), of what the timeline file grows by: the
    // words (twice: in the post and in the day's notes), captions and album names (on the picture
    // and in a photos day's notes), plus a few hundred bytes per picture and day.
    const enc = new TextEncoder();
    const size = (v) => enc.encode(JSON.stringify(v ?? '')).length;
    const extras = (k) => {
      const m = byKey.get(k);
      return m ? size(m.caption) + size(m.album && m.album.name) : 0;
    };
    res.json = res.posts.reduce((n, p) => n + size([p.title, p.text, p.links, p.place, p.item, p.with, p.url]) + size(p.text) + 160 + p.media.reduce((x, k) => x + extras(k) + 360, 0), 0) +
      res.media.reduce((n, m) => n + 2 * extras(m.key) + 360, 0) + res.memories * 700;
    return res;
  }

  // ───────────────────────────────────────────── copying the files
  // host: { uploadPhoto(blob, { id, reuse }), putPhoto(name, blob, type), head(name) → boolean }.
  // Returns stored: Map(media key → { kind, rec }) for every file that is now in photos/.
  async function copy(source, planned, opts, host) {
    const o = options(opts);
    const out = { stored: new Map(), photos: { copied: 0, reused: 0, failed: 0 }, videos: { copied: 0, reused: 0, failed: 0, unplayable: 0, tooBig: 0 }, stop: '', cancelled: false, never: [] };
    // never: keys of files that can never come in (not in the backup, not a picture, can't be played, too
    // big), remembered so a later import skips them. A failed upload or a slow drive is not one of them.
    const items = [...planned.files.values()];
    const pics = items.filter((m) => m.type !== 'video');
    const vids = items.filter((m) => m.type === 'video');
    const bytesTotal = items.reduce((n, m) => n + (Number(m.size) || 0), 0);
    let bytesDone = 0;
    let lastAt = 0;
    let lastPhase = '';
    const progress = (phase, done, total, force) => {
      const now = Date.now();
      if (!o.onProgress || (!force && phase === lastPhase && done < total && now - lastAt < 100)) return; // at most 10 a second
      lastAt = now;
      lastPhase = phase;
      o.onProgress({ phase, done, total, bytesDone, bytesTotal });
    };
    const halted = () => {
      if (o.signal && o.signal.aborted) out.cancelled = true;
      return out.cancelled || !!out.stop;
    };
    // 503: the memories folder is being moved. 507: the disk is full. 0: AllMyLife's server didn't
    // answer at all. Each stops everything, before any memory is made.
    const stopFor = (status) => {
      if (status === 503) out.stop = 'moving';
      else if (status === 507) out.stop = 'disk-full';
      else if (status === 0) out.stop = 'server-gone';
      return !!out.stop;
    };
    const load = async (m) => {
      if (!m.path) return null;
      try {
        return await source.file(m.path);
      } catch {
        return null;
      }
    };

    // at: this video's place in the list (for progress).
    async function storeVideo(m, raw, s, at) {
      const n = out.videos;
      if (!o.videos) return;
      if (raw.size > MAX_VIDEO) return void (n.tooBig++, out.never.push(m.key));
      const blob = raw.slice(0, raw.size, s.type);
      const still = await poster(blob, { signal: o.signal });
      if (o.signal && o.signal.aborted) return void (out.cancelled = true);
      if (!still) return void (n.unplayable++, out.never.push(m.key));
      if (still.failed) return void n.failed++;
      let id;
      let posterName;
      try {
        // The video first: only then is it known which name is its own, and its still goes under the same one.
        const base = bytesDone;
        const put = (name) => putVideo(name, blob, {
          signal: o.signal,
          onProgress: (loaded) => {
            bytesDone = base + loaded;
            progress('videos', at, vids.length);
          },
        });
        const placed = await placeVideo(blob, { signal: o.signal, put }).finally(() => (bytesDone = base)); // storeOne adds the whole file once it is done
        id = placed.id;
        posterName = still.poster ? `${id}.thumb.jpg` : '';
        if (posterName && !(placed.reused && (await host.head(posterName)))) await host.putPhoto(posterName, still.poster, 'image/jpeg');
        n[placed.reused ? 'reused' : 'copied']++;
      } catch (err) {
        if (err && err.aborted) return void (out.cancelled = true);
        if (!stopFor(err && err.status)) n.failed++;
        return;
      }
      out.stored.set(m.key, { kind: 'video', rec: { id, file: `${id}.${s.ext}`, poster: posterName, w: still.w, h: still.h, dur: still.dur, size: blob.size } });
    }
    // Never rejects: a file that can't be read (gone, locked, a drive that dropped out) is one failure.
    async function storeOne(m, at) {
      const kind = m.type === 'video' ? 'videos' : 'photos';
      try {
        const raw = await load(m);
        const s = raw ? await sniff(raw) : { kind: null };
        if (s.kind === 'video') await storeVideo(m, raw, s, at);
        else if (s.kind !== 'photo') {
          // Nothing AllMyLife can show. A video in another container (FLV…) counts as "can't be played".
          // A file gone since the backup was read is a failure, but isn't remembered.
          if (raw && m.type === 'video') out.videos.unplayable++;
          else out[kind].failed++;
          if (raw) out.never.push(m.key);
        } else if (o.photos) {
          // Too big for AllMyLife: skipped before it is read into memory to be hashed.
          if (raw.size > MAX_PHOTO) {
            out.photos.failed++;
            out.never.push(m.key);
          } else {
            const blob = raw.slice(0, raw.size, s.type);
            const photo = await host.uploadPhoto(blob, { id: await mediaId(blob, 'photo'), reuse: true });
            out.photos[photo.reused ? 'reused' : 'copied']++;
            out.stored.set(m.key, { kind: 'photo', rec: { id: photo.id, file: photo.file, thumb: photo.thumb, w: photo.w, h: photo.h } });
          }
        }
      } catch (err) {
        if (err && err.aborted) out.cancelled = true;
        else if (!stopFor(err && err.status)) out[kind].failed++;
      }
      bytesDone += Number(m.size) || 0;
    }

    // Photos three at a time, then videos one at a time.
    let next = 0;
    let done = 0;
    progress('photos', 0, pics.length, true);
    const worker = async () => {
      while (next < pics.length && !halted()) {
        await storeOne(pics[next++]);
        progress('photos', ++done, pics.length);
      }
    };
    await Promise.allSettled([worker(), worker(), worker()]); // all three are done before copy returns
    if (!halted()) progress('videos', 0, vids.length, true);
    for (let i = 0; i < vids.length && !halted(); i++) {
      await storeOne(vids[i], i);
      progress('videos', i + 1, vids.length);
    }
    halted();
    return out;
  }

  // ───────────────────────────────────────────── building the memories
  function mediaExtras(o, m) {
    if (typeof m.key === 'string' && KEY_OK.test(m.key)) o.key = m.key;
    if (typeof m.time === 'string' && TIME_OK.test(m.time)) o.time = m.time;
    const cap = str(m.caption ?? m.cap, 2000).trim();
    if (cap) o.cap = cap;
    const album = m.album && typeof m.album === 'object' ? (m.album.kind === 'named' ? str(m.album.name, 120).trim() : '') : str(m.album, 120);
    if (album) o.album = album;
    if (m.story === true) o.story = true;
    return o;
  }
  // A post's own page on its platform: an https address, or ''.
  const postUrl = (u) => {
    const url = typeof u === 'string' && u.length <= 2048 ? cleanUrl(u) : '';
    return /^https:\/\//i.test(url) ? url : '';
  };
  function postRecord(p, id) {
    const rec = { id, key: KEY_OK.test(String(p.key || '')) ? p.key : '', time: TIME_OK.test(String(p.time || '')) ? p.time : '', cat: /^[a-z][a-z0-9-]{0,23}$/.test(String(p.cat || '')) ? p.cat : 'other', title: str(p.title, 200), text: str(p.text, 70000) };
    const links = (Array.isArray(p.links) ? p.links : []).map((l) => ({ url: cleanUrl(l && l.url), label: str(l && l.label, 300) })).filter((l) => l.url).slice(0, 10);
    if (links.length) rec.links = links;
    const url = postUrl(p.url);
    if (url) rec.url = url;
    const pl = p.place && typeof p.place === 'object' ? p.place : null;
    const name = pl ? str(pl.name, 120).trim() : '';
    if (name) {
      const lat = Number(pl.lat);
      const lon = Number(pl.lon);
      const ok = pl.lat != null && pl.lon != null && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
      rec.place = { name, lat: ok ? Math.round(lat * 1e5) / 1e5 : null, lon: ok ? Math.round(lon * 1e5) / 1e5 : null };
    }
    const item = str(p.item, 200);
    if (item) rec.item = item;
    const wth = str(p.with, 300);
    if (wth) rec.with = wth;
    return rec;
  }
  const freeId = (prefix, used) => {
    let n = used.size + 1;
    while (used.has(`${prefix}${n}`)) n++;
    used.add(`${prefix}${n}`);
    return `${prefix}${n}`;
  };
  // Adds the stored files for these media keys to a memory (once each) and gives their ids, and
  // `added`: whether the memory changed. A picture already there under another Facebook key gains
  // that key (so a later import knows it is in). res.dayFull counts videos past a memory's limit, and
  // res.attached holds the pictures and videos that were put on a memory.
  function addMedia(ev, keys, byKey, stored, res) {
    const ids = { photos: [], videos: [], added: false };
    host.open(ev);
    if (!Array.isArray(ev.photos)) ev.photos = [];
    for (const k of keys) {
      const got = stored.get(k);
      const m = byKey.get(k);
      if (!got || !m) continue; // failed: the post keeps its words
      const list = got.kind === 'photo' ? ev.photos : (ev.videos = ev.videos || []);
      const x = list.find((y) => y.id === got.rec.id);
      if (!x) {
        if (got.kind === 'video' && list.length >= MAX_DAY_VIDEOS) {
          res.dayFull++;
          continue;
        }
        list.push(mediaExtras({ ...got.rec }, m));
        ids.added = true;
        res.attached[got.kind].add(got.rec.id);
      } else if (KEY_OK.test(String(m.key || '')) && !keysOf(x).includes(m.key) && keysOf(x).length < 200) {
        x.keys = [...(x.keys || []), m.key];
        ids.added = true;
      }
      const to = got.kind === 'photo' ? ids.photos : ids.videos;
      if (!to.includes(got.rec.id)) to.push(got.rec.id);
    }
    return ids;
  }
  const byTime = (a, b) => String(a.time || '').localeCompare(String(b.time || ''));

  // ───────────────────────────────────────────── which layer (pure, but for regroup)
  const PARTS = ['posts', 'media'];
  const low = (s) => String(s || '').trim().toLowerCase();
  // Layer id → how many of a part's imported days each platform has on it (Map(id → { kind: n })),
  // and how many memories of any kind each layer holds (all). Part 'all': every imported day.
  // A day of posts with pictures counts as a photos-layer day (partOf).
  function partCounts(data, part) {
    const out = new Map();
    const all = new Map();
    for (const ev of (data && data.events) || []) {
      if (!ev) continue;
      all.set(ev.layerId, (all.get(ev.layerId) || 0) + 1);
      const src = ev.source;
      if (!src || !isPlatform(src.kind) || (part !== 'all' && partOf(src) !== part)) continue;
      if (!out.has(ev.layerId)) out.set(ev.layerId, {});
      const c = out.get(ev.layerId);
      c[src.kind] = (c[src.kind] || 0) + 1;
    }
    out.all = all;
    return out;
  }
  // Scores compared in order: the first that differs decides.
  const better = (a, b) => {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i];
    return false;
  };
  // Every name a platform's layer of this part has or had ('all': both parts).
  const defaultNames = (part) =>
    part === 'all' ? [...defaultNames('posts'), ...defaultNames('media')] : Object.keys(PLATFORMS).flatMap((k) => [PLATFORMS[k].layers[part], ...oldNames(k, part)]);
  const isDefaultName = (name) => [...defaultNames('all'), ...Object.values(SHARED_LAYERS)].some((n) => low(n) === low(name));
  // The name an imported layer gets: its platform's, the shared one or the one layer's.
  const defaultName = (kind, part, mode) => (mode === 'one' ? SHARED_LAYERS.all : mode === 'shared' ? SHARED_LAYERS[part] : platform(kind).layers[part]);
  // An imported layer says what it was made for: layer.from = '<platform>:<part>', 'shared:<part>' or,
  // for the one layer, 'shared:all' (added in 1.10.0; layers from older files, or saved by an older
  // AllMyLife, have none).
  const markOf = (kind, part, mode) => {
    const m = modeOf(mode);
    return m === 'one' ? 'shared:all' : `${m === 'shared' ? 'shared' : kindOf(kind)}:${part}`;
  };
  // The layer a platform's posts (part 'posts') or pictures ('media') go on, or null when one is to be
  // made. First the layer marked for it. Else, among unmarked layers (and, when shared, the platforms'
  // own layers of that part and the one layer; for the one layer, every imported layer): shared or
  // one, the one with the most Facebook days (then the most of the next platform's); own, the one with
  // the most of this platform's days, which must be most of what it holds. Else one with the right
  // name, unless it only has memories of your own. Never a layer marked for something else, so your
  // own layers and the other platform's stay out of it.
  function findLayer(data, kind, part, shared) {
    const mode = modeOf(shared);
    const layers = (data && data.layers) || [];
    const want = markOf(kind, part, mode);
    const marked = layers.find((l) => l.from === want);
    if (marked) return marked;
    const scope = mode === 'one' ? 'all' : part;
    const counts = partCounts(data, scope);
    const kinds = Object.keys(PLATFORMS);
    const pk = kindOf(kind);
    const from = (l) => String(l.from || '');
    const open = (l) =>
      !l.from ||
      (mode === 'one' && /^[a-z]+:(posts|media|all)$/.test(from(l))) ||
      (mode === 'shared' && ((from(l).endsWith(`:${part}`) && !from(l).startsWith('shared:')) || from(l) === 'shared:all'));
    const others = (l) => {
      const c = counts.get(l.id) || {};
      return kinds.reduce((n, k) => n + (k !== pk ? c[k] || 0 : 0), 0) * 2 > (counts.all.get(l.id) || 0);
    };
    // An older file's layer has imported days (or nothing at all, by now): with only your own memories on it, it is yours,
    // whatever it is called.
    const days = scope === 'all' ? counts : partCounts(data, 'all');
    const imported = (l) => days.has(l.id) || !counts.all.get(l.id);
    let best = null;
    let bestScore = null;
    for (const l of layers) {
      const c = counts.get(l.id);
      if (!c || !open(l)) continue;
      let score;
      if (mode !== 'own') score = kinds.map((k) => c[k] || 0);
      else if ((c[pk] || 0) * 2 > (counts.all.get(l.id) || 0)) score = [c[pk]];
      else continue;
      if (!bestScore || better(score, bestScore)) {
        best = l;
        bestScore = score;
      }
    }
    if (best) return best;
    const names = mode === 'one' ? [SHARED_LAYERS.all, SHARED_LAYERS.posts, SHARED_LAYERS.media, ...defaultNames('all')] : mode === 'shared' ? [SHARED_LAYERS[part], ...defaultNames(part)] : [platform(pk).layers[part], ...oldNames(pk, part)];
    for (const n of names) {
      const hit = layers.find((l) => low(l.name) === low(n) && open(l) && (l.from || imported(l)) && (mode !== 'own' || !others(l)));
      if (hit) return hit;
    }
    return null;
  }
  // A layer a platform's things land on, named for that: a layer still called by a platform's or a
  // shared name takes the name it has in this mode (a name you gave it yourself stays).
  const nameFor = (layer, kind, part, mode) => (isDefaultName(layer.name) ? defaultName(kind, part, modeOf(mode)) : layer.name);
  function newLayer(kind, part, shared, uid, name) {
    const mode = modeOf(shared);
    const posts = part === 'posts' || mode === 'one';
    const color = LAYER_COLORS[mode === 'own' ? kindOf(kind) : 'facebook'] || LAYER_COLORS.facebook;
    return { id: uid(), name: name || defaultName(kind, part, mode), icon: posts ? '💬' : '📷', glyph: posts ? '' : 'camera', color: color[posts ? 'posts' : 'media'], kind: 'moment', places: '', size: 32, hidden: false, folded: false, locked: false, from: markOf(kind, part, mode) };
  }
  // The layer a platform's days of this part live on; made at the end when there is none.
  function layerFor(data, kind, part, shared, ctx) {
    const mode = modeOf(shared);
    let layer = findLayer(data, kind, part, mode);
    if (!layer) data.layers.push((layer = newLayer(kind, part, mode, ctx.uid)));
    return layer;
  }
  // The names of the two layers an import would use, for the import screen's preview (the same name
  // twice for the one layer).
  function layerNames(data, kind, shared) {
    const mode = modeOf(shared);
    const out = {};
    for (const part of PARTS) {
      const l = findLayer(data, kind, part, mode);
      out[part] = l ? nameFor(l, kind, part, mode) : defaultName(kind, part, mode);
    }
    return out;
  }
  // Puts every platform's imported days on the layers of a mode: own ('own' or false), shared ('shared'
  // or true) or one layer ('one'). Only imported layers take part (marked, or for older files the one
  // findLayer picks or one with a platform's or a shared name); days you put on other layers yourself
  // stay put, and so do your layers. Each place days go to (markOf) takes the layer marked for it, else
  // the imported layer that holds the most of them (Facebook's first, posts before pictures), renamed
  // while it has a platform's or shared name, else a new layer made just under it. An imported layer
  // left empty goes.
  // dry: only counts (on a copy). Returns { moved: { kind: n }, added, removed, renamed }; data is changed in place.
  function regroup(data, shared, ctx = {}, dry = false) {
    const mode = modeOf(shared);
    let seq = 0;
    const uid = ctx.uid || (() => `regroup-${++seq}`);
    if (dry) {
      const copy = {
        layers: ((data && data.layers) || []).map((l) => ({ ...l })),
        events: ((data && data.events) || []).map((ev) => (ev ? { layerId: ev.layerId, source: ev.source } : ev)),
      };
      return regroup(copy, mode, { uid }, false);
    }
    const res = { moved: {}, added: 0, removed: 0, renamed: 0 };
    const kinds = Object.keys(PLATFORMS);
    const homes = new Set(data.layers.filter((l) => l.from || isDefaultName(l.name)));
    // A file from before layers were marked (1.10.0), going shared or one: also the layer findLayer
    // picks to share (as 1.14.0 did). Otherwise a layer is never found by its days here, so a layer you
    // made keeps the days you put on it.
    if (mode !== 'own' && !data.layers.some((l) => l.from)) for (const part of mode === 'one' ? ['posts'] : PARTS) {
      const l = findLayer(data, 'facebook', part, mode);
      if (l) homes.add(l);
    }
    const byId = new Map(data.layers.map((l) => [l.id, l]));
    // The days that may move, by the place (markOf) they belong to in this mode.
    const want = new Map();
    for (const ev of data.events) {
      const src = ev && ev.source;
      if (!src || !isPlatform(src.kind) || !homes.has(byId.get(ev.layerId))) continue;
      const to = markOf(src.kind, partOf(src), mode);
      if (!want.has(to)) want.set(to, []);
      want.get(to).push(ev);
    }
    const order = [];
    for (const k of mode === 'own' ? kinds : ['facebook']) for (const part of mode === 'one' ? ['all'] : PARTS) order.push({ kind: k, part, to: markOf(k, part === 'all' ? 'posts' : part, mode) });
    const taken = new Set();
    const emptied = new Set();
    for (const { kind, part, to } of order) {
      const days = want.get(to);
      if (!days || !days.length) continue;
      const here = new Map();
      for (const ev of days) here.set(ev.layerId, (here.get(ev.layerId) || 0) + 1);
      let target = data.layers.find((l) => l.from === to && !taken.has(l));
      if (!target) {
        let n = 0;
        for (const l of data.layers) if (homes.has(l) && !taken.has(l) && (here.get(l.id) || 0) > n) (target = l), (n = here.get(l.id));
      }
      if (!target) {
        // Just under the layer that holds most of these days.
        let src = null;
        let n = 0;
        for (const l of data.layers) if ((here.get(l.id) || 0) > n) (src = l), (n = here.get(l.id));
        target = newLayer(kind, part === 'all' ? 'posts' : part, mode, uid);
        data.layers.splice(src ? data.layers.indexOf(src) + 1 : data.layers.length, 0, target);
        res.added++;
      }
      taken.add(target);
      const name = nameFor(target, kind, part === 'all' ? 'posts' : part, mode);
      if (name !== target.name) {
        res.renamed++;
        target.name = name;
      }
      target.from = to;
      for (const ev of days) {
        if (ev.layerId === target.id) continue;
        emptied.add(byId.get(ev.layerId));
        res.moved[ev.source.kind] = (res.moved[ev.source.kind] || 0) + 1;
        ev.layerId = target.id;
      }
    }
    for (const l of emptied) {
      if (taken.has(l) || data.events.some((ev) => ev && ev.layerId === l.id)) continue;
      res.removed++;
      data.layers = data.layers.filter((x) => x !== l);
    }
    return res;
  }

  // Its keys go with a picture, so a later import knows the picture is in (at most 200).
  function mergeKeys(y, x) {
    if (!y || !x) return;
    const keys = [...new Set([...keysOf(y), ...keysOf(x)])].filter((k) => k !== y.key).slice(0, 200);
    if (keys.length) y.keys = keys;
  }
  // Whether a photos day (md) holds pictures a day of posts with pictures (to) holds too.
  const dupesOf = (to, md) => {
    const a = host.pics(to);
    const b = host.pics(md);
    return ['photos', 'videos'].some((list) => b[list].some((x) => a[list].some((y) => y.id === x.id)));
  };
  // The same picture on the platform's photos day of that date stays only with its post.
  function dropDupes(to, md) {
    host.open(to);
    host.open(md);
    for (const list of ['photos', 'videos']) {
      if (!Array.isArray(md[list])) continue;
      const have = new Set((to[list] || []).map((y) => y.id));
      for (const x of md[list]) if (have.has(x.id)) mergeKeys(to[list].find((y) => y.id === x.id), x);
      md[list] = md[list].filter((x) => !have.has(x.id));
    }
    if (md.cover && !(md.photos || []).some((x) => x.id === md.cover)) md.cover = null;
  }
  // A day left with nothing but what the import wrote (before: its words and title before the change;
  // own: notes you wrote): no posts or pictures, and no title, tags, documents or details of yours (songs, movies,
  // series and games, a degree). linked: ids of memories another memory or post links to; such a day
  // stays too, so the link keeps somewhere to point.
  function leftEmpty(ev, before, own, linked) {
    if ((ev.posts || []).length || allPics(ev).length || host.docs(ev)) return false;
    if (linked && linked.has(ev.id)) return false;
    const title = ev.title && ev.title !== 'Untitled' && ev.title !== before.title && ev.title !== autoTitle(ev);
    const tags = (ev.tags || []).length > 1;
    return !(own || title || tags || (ev.links || []).length || (ev.people || []).length || (ev.songs || []).length || (ev.titles || []).length || ev.degree || (ev.related || []).length || ev.place || ev.colorId || ev.hex);
  }
  // The ids of memories something links to (a memory's related, or one of its posts').
  function linkedIds(events) {
    const out = new Set();
    for (const ev of events) {
      if (!ev) continue;
      for (const id of Array.isArray(ev.related) ? ev.related : []) out.add(id);
      for (const p of Array.isArray(ev.posts) ? ev.posts : []) for (const id of (p && Array.isArray(p.related) && p.related) || []) out.add(id);
    }
    return out;
  }
  // Posts with a picture or a video go on the photos layer (from 1.15.0): moves those still on a posts
  // day (imported before, or one that gained its pictures later) to the same platform's day of posts
  // with pictures on that date, made on its photos layer when there is none, with their pictures. A
  // picture the same platform's photos day also holds (Facebook keeps a post's pictures in an album
  // too) then stays only with its post (that date's photos day, or the day before or after: a post
  // matches within a day, as in plan). A posts day or photos day left with nothing of yours goes.
  // Only posts days on imported layers (as regroup's homes: marked, or with a platform's or shared
  // name) move: a day you put on a layer of yours (Family, say) stays there with its posts. A post
  // whose day of posts with pictures is full (MAX_DAY_POSTS) stays where it is too.
  // shared: the mode (as regroup). evs: only these memories (default: all). ctx: { uid(), now() }.
  // Returns { posts, made, removed, layers }: posts moved, days made, days removed, layers made; and,
  // not enumerable, days: the memories it changed or made that are still there.
  // The layers imported days live on (as regroup's homes): marked, or with a platform's or shared name.
  function importedLayerIds(data, mode) {
    const layers = Array.isArray(data.layers) ? data.layers : [];
    const imported = new Set(layers.filter((l) => l && (l.from || isDefaultName(l.name))).map((l) => l.id));
    // A file from before layers were marked (1.10.0): also the posts layer findLayer picks (as regroup).
    if (!layers.some((l) => l && l.from)) for (const k of Object.keys(PLATFORMS)) {
      const l = findLayer(data, k, 'posts', mode);
      if (l) imported.add(l.id);
    }
    return imported;
  }
  function sortPhotoPosts(data, shared, ctx, evs) {
    const mode = modeOf(shared);
    const res = { posts: 0, made: 0, removed: 0, layers: 0 };
    const homes = new Map();
    for (const ev of data.events) {
      const src = ev && ev.source;
      if (!src || !isPlatform(src.kind)) continue;
      const k = `${src.kind}|${homeSlot(src)}|${src.day}`;
      if (!homes.has(k)) homes.set(k, ev);
    }
    const imported = importedLayerIds(data, mode);
    const alive = new Set(data.events);
    const dropped = new Set(); // days left empty: taken out once, at the end
    const linked = linkedIds(data.events);
    const layerOf = new Map();
    const changed = new Map(); // memory → its words and title before
    const peek = (ev) => {
      if (!changed.has(ev)) changed.set(ev, { notes: mirror(ev), title: autoTitle(ev) });
      return host.open(ev);
    };
    const ids = (list) => new Set((list || []).map((x) => x.id));
    for (const ev of [...(evs || data.events)]) {
      const src = ev && ev.source;
      if (!src || !isPlatform(src.kind) || homeSlot(src) !== 'posts' || !Array.isArray(ev.posts) || !alive.has(ev) || !imported.has(ev.layerId)) continue;
      const going = ev.posts.filter(hasPics);
      if (!going.length) continue;
      peek(ev);
      let to = homes.get(`${src.kind}|pics|${src.day}`);
      if (!to) {
        let layer = layerOf.get(src.kind) || findLayer(data, src.kind, 'media', mode);
        if (!layer) {
          layer = newLayer(src.kind, 'media', mode, ctx.uid);
          const at = data.layers.findIndex((l) => l.id === ev.layerId);
          data.layers.splice(at < 0 ? data.layers.length : at + 1, 0, layer);
          res.layers++;
        } else {
          layer.name = nameFor(layer, src.kind, 'media', mode);
          if (!layer.from) layer.from = markOf(src.kind, 'media', mode);
        }
        layerOf.set(src.kind, layer);
        const now = ctx.now();
        to = {
          id: ctx.uid(), layerId: layer.id, title: '', start: ev.start, end: '', ongoing: false, approx: false, locked: false, colorId: null, hex: null, notes: '',
          photos: [], cover: null, noCover: false, links: [], people: [], tags: Array.isArray(ev.tags) ? ev.tags.slice(0, 1) : [], related: [], place: null, createdAt: now, updatedAt: now,
          source: { kind: src.kind, part: 'posts', day: src.day, pics: true }, posts: [],
        };
        data.events.push(to);
        homes.set(`${src.kind}|pics|${src.day}`, to);
        changed.set(to, { notes: '', title: '' });
        res.made++;
      } else peek(to);
      if (!Array.isArray(to.posts)) to.posts = [];
      const used = new Set(to.posts.map((x) => x.id));
      const have = { photos: ids(to.photos), videos: ids(to.videos) };
      const movedPosts = new Set();
      for (const p of going) {
        // A post that would take the day past its limits (posts, videos) stays where it is.
        if (to.posts.length >= MAX_DAY_POSTS) continue;
        const newVideos = (p.videos || []).filter((id) => !have.videos.has(id)).length;
        if (newVideos && (to.videos || []).length + newVideos > MAX_DAY_VIDEOS) continue;
        for (const list of ['photos', 'videos']) {
          for (const id of p[list] || []) {
            const x = (ev[list] || []).find((y) => y.id === id);
            if (!x) continue;
            if (have[list].has(id)) mergeKeys(to[list].find((y) => y.id === id), x);
            else {
              (to[list] = to[list] || []).push({ ...x });
              have[list].add(id);
            }
          }
        }
        const id = freeId('p', used);
        to.posts.push({ ...p, id });
        noteMove(data, ev, to, p, id);
        movedPosts.add(p);
        res.posts++;
      }
      to.posts.sort(byTime);
      ev.posts = ev.posts.filter((p) => !movedPosts.has(p));
      const gone = [...movedPosts];
      // Pictures no post left here points at go with the posts (one you added by hand stays).
      const kept = { photos: new Set(ev.posts.flatMap((p) => p.photos || [])), videos: new Set(ev.posts.flatMap((p) => p.videos || [])) };
      const moved = { photos: new Set(gone.flatMap((p) => p.photos || [])), videos: new Set(gone.flatMap((p) => p.videos || [])) };
      for (const list of ['photos', 'videos']) if (Array.isArray(ev[list])) ev[list] = ev[list].filter((x) => kept[list].has(x.id) || !moved[list].has(x.id));
      if (ev.cover && !ids(ev.photos).has(ev.cover)) ev.cover = null;
      // The same picture on the platform's photos day of that date (or the next or last) stays only with its post.
      for (const d of nearDays(src.day)) {
        const md = homes.get(`${src.kind}|media|${d}`);
        if (md && dupesOf(to, md)) dropDupes(to, peek(md));
      }
    }
    const now = changed.size ? ctx.now() : '';
    for (const [ev, before] of changed) {
      if (!ev.cover && !ev.noCover && (ev.photos || []).length) ev.cover = ev.photos[0].id;
      const own = ev.notes && ev.notes !== before.notes;
      if (!own) ev.notes = mirror(ev);
      if (!ev.title || ev.title === before.title) ev.title = autoTitle(ev);
      ev.updatedAt = now;
      // Nothing left but what the import wrote: the day goes.
      if (leftEmpty(ev, before, own, linked)) {
        dropped.add(ev);
        res.removed++;
      }
    }
    if (dropped.size) data.events = data.events.filter((x) => !dropped.has(x)); // once: one filter per day took seconds on a large timeline
    Object.defineProperty(res, 'days', { value: [...changed.keys()].filter((ev) => !dropped.has(ev)) });
    return res;
  }
  // The post p moved from ev to the memory `to`, where it is called id: what is noted of pictures deleted from it (deletedFrom,
  // photos.js) goes along. (One with a key is found by that.)
  function noteMove(data, ev, to, p, id) {
    if (p.key || !Array.isArray(data.deletedFrom)) return;
    const hit = (r, q) => !q.gone && !q.p.key && (q.in || r.ev) === ev.id && q.p.id === p.id;
    if (!data.deletedFrom.some((r) => (r.posts || []).some((q) => hit(r, q)))) return;
    data.deletedFrom = data.deletedFrom.map((r) => ((r.posts || []).some((q) => hit(r, q)) ? { ...r, posts: r.posts.map((q) => (hit(r, q) ? { ...q, in: to.id, p: { ...q.p, id } } : q)) } : r));
  }
  // The other way (Edit post took a post's last picture or video): posts with no picture left on a
  // day of posts with pictures go back to the same platform's posts day on that date, made on its posts
  // layer when there is none. As sortPhotoPosts: only days on imported layers, a full posts day takes
  // no more, and a day left with nothing of yours goes. evs: only these days. Returns { posts, made,
  // removed, layers }, and, not enumerable, days: the memories it changed or made that are still there.
  function unsortPhotoPosts(data, shared, ctx, evs) {
    const mode = modeOf(shared);
    const res = { posts: 0, made: 0, removed: 0, layers: 0 };
    const imported = importedLayerIds(data, mode);
    const linked = linkedIds(data.events);
    const changed = new Map(); // memory → its words and title before
    const peek = (ev) => {
      if (!changed.has(ev)) changed.set(ev, { notes: mirror(ev), title: autoTitle(ev) });
      return host.open(ev);
    };
    for (const ev of [...evs]) {
      const src = ev && ev.source;
      if (!src || !isPlatform(src.kind) || homeSlot(src) !== 'pics' || !Array.isArray(ev.posts) || !data.events.includes(ev) || !imported.has(ev.layerId)) continue;
      const going = ev.posts.filter((p) => !hasPics(p));
      if (!going.length) continue;
      let to = data.events.find((x) => x && x.source && x.source.kind === src.kind && homeSlot(x.source) === 'posts' && x.source.day === src.day);
      if (!to) {
        let layer = findLayer(data, src.kind, 'posts', mode);
        if (!layer) {
          layer = newLayer(src.kind, 'posts', mode, ctx.uid);
          const at = data.layers.findIndex((l) => l.id === ev.layerId);
          data.layers.splice(at < 0 ? data.layers.length : at, 0, layer);
          res.layers++;
        } else {
          layer.name = nameFor(layer, src.kind, 'posts', mode);
          if (!layer.from) layer.from = markOf(src.kind, 'posts', mode);
        }
        const now = ctx.now();
        to = {
          id: ctx.uid(), layerId: layer.id, title: '', start: ev.start, end: '', ongoing: false, approx: false, locked: false, colorId: null, hex: null, notes: '',
          photos: [], cover: null, noCover: false, links: [], people: [], tags: Array.isArray(ev.tags) ? ev.tags.slice(0, 1) : [], related: [], place: null, createdAt: now, updatedAt: now,
          source: { kind: src.kind, part: 'posts', day: src.day }, posts: [],
        };
        data.events.push(to);
        changed.set(to, { notes: '', title: '' });
        res.made++;
      } else peek(to);
      peek(ev);
      if (!Array.isArray(to.posts)) to.posts = [];
      const used = new Set(to.posts.map((x) => x.id));
      const moved = new Set();
      for (const p of going) {
        if (to.posts.length >= MAX_DAY_POSTS) break;
        const id = freeId('p', used);
        to.posts.push({ ...p, id });
        noteMove(data, ev, to, p, id);
        moved.add(p);
        res.posts++;
      }
      to.posts.sort(byTime);
      ev.posts = ev.posts.filter((p) => !moved.has(p));
    }
    const now = changed.size ? ctx.now() : '';
    const dropped = new Set();
    for (const [ev, before] of changed) {
      const own = ev.notes && ev.notes !== before.notes;
      if (!own) ev.notes = mirror(ev);
      if (!ev.title || ev.title === before.title) ev.title = autoTitle(ev);
      ev.updatedAt = now;
      if (leftEmpty(ev, before, own, linked)) {
        dropped.add(ev);
        res.removed++;
      }
    }
    if (dropped.size) data.events = data.events.filter((x) => !dropped.has(x));
    Object.defineProperty(res, 'days', { value: [...changed.keys()].filter((ev) => !dropped.has(ev)) });
    return res;
  }

  // Builds the memories into data (the live timeline): one memory per day per layer. Uses a fresh
  // look at data, because the person may have changed the timeline while the files were copied.
  // ctx: { uid(), now() }. Returns what was made; data is changed in place.
  function build(data, filtered, stored, opts, ctx) {
    const o = options(opts);
    const ex = index(data.events, data.removedImports, o.version, o.kind);
    const p = plan(filtered, ex);
    const byKey = filtered.byKey || new Map();
    const now = ctx.now();
    const res = { made: { postDays: 0, mediaDays: 0 }, extended: { days: 0 }, added: 0, byCategory: {}, layerIds: { posts: null, media: null }, eventIds: [], dayFull: 0, postDates: 0, attached: { photo: new Set(), video: new Set() } };
    const touched = new Map(); // memory → its words and title before this import changed it
    const before = new Map(); // the same, for memories this import may change (taken before it does)

    // The layer this platform's part goes on (findLayer), renamed while shared; or a new one. New
    // layers are open: the timeline draws a crowded imported layer as one row of days or month columns
    // (a "day layer"). They are folded only when asked (fold: true).
    const layerCache = {};
    const layerFor = (part) => layerCache[part] || (layerCache[part] = findOrMake(part));
    const findOrMake = (part) => {
      const found = findLayer(data, o.kind, part, o.shared);
      if (found) {
        found.name = nameFor(found, o.kind, part, o.shared);
        // A layer found by its days or name (an older file) is marked from now on.
        if (!found.from || o.shared !== 'own') found.from = markOf(o.kind, part, o.shared);
        return found;
      }
      const layer = newLayer(o.kind, part, o.shared, ctx.uid, o.shared === 'own' ? o.layers[part] : '');
      layer.folded = o.fold === true;
      data.layers.push(layer);
      return layer;
    };
    const peek = (ev) => {
      if (!touched.has(ev) && !before.has(ev)) before.set(ev, { notes: mirror(ev), title: autoTitle(ev) });
      return host.open(ev);
    };
    // A memory that was there already counts as extended only once something was really added to it.
    const touch = (ev) => {
      if (touched.has(ev)) return;
      touched.set(ev, before.get(ev) || { notes: mirror(ev), title: autoTitle(ev) });
      res.extended.days++;
    };
    // slot: 'posts', 'pics' (the day's posts with pictures, on the photos layer) or 'media' (homeSlot).
    const homeOf = (slot, day, layer) => {
      let ev = ex.homes.get(`${slot}|${day}`);
      if (ev) return peek(ev);
      ev = {
        id: ctx.uid(), layerId: layer.id, title: '', start: day, end: '', ongoing: false, approx: false, locked: false, colorId: null, hex: null, notes: '',
        photos: [], cover: null, noCover: false, links: [], people: [], tags: o.tag ? [o.tag] : [], related: [], place: null, createdAt: now, updatedAt: now,
        source: { kind: o.kind, part: slot === 'media' ? 'media' : 'posts', day, ...(slot === 'pics' ? { pics: true } : {}) },
      };
      if (slot !== 'media') ev.posts = [];
      data.events.push(ev);
      ex.homes.set(`${slot}|${day}`, ev);
      touched.set(ev, { notes: '', title: '' });
      res.made[slot === 'posts' ? 'postDays' : 'mediaDays']++;
      res.eventIds.push(ev.id);
      return ev;
    };

    // The posts layer, and on the photos layer the posts with a picture or video that came in.
    const postsByDay = new Map();
    for (const post of [...p.posts].sort(byTime)) {
      const slot = post.media.some((k) => stored.has(k)) ? 'pics' : 'posts';
      const key = `${slot}|${post.day}`;
      if (!postsByDay.has(key)) postsByDay.set(key, { slot, day: post.day, list: [] });
      postsByDay.get(key).list.push(post);
    }
    if (postsByDay.size) {
      const gained = new Set();
      for (const { slot, day, list } of postsByDay.values()) {
        const part = slot === 'pics' ? 'media' : 'posts';
        const layer = layerFor(part);
        res.layerIds[part] = layer.id;
        const ev = homeOf(slot, day, layer);
        if (!ev.posts) ev.posts = [];
        const used = new Set(ev.posts.map((x) => x.id));
        for (const post of list) {
          if (ev.posts.length >= MAX_DAY_POSTS) {
            res.dayFull++;
            continue;
          }
          const ids = addMedia(ev, post.media, byKey, stored, res);
          const rec = postRecord(post, freeId('p', used));
          if (ids.photos.length) rec.photos = ids.photos;
          if (ids.videos.length) rec.videos = ids.videos;
          ev.posts.push(rec);
          touch(ev);
          gained.add(day);
          res.added++;
          res.byCategory[rec.cat] = (res.byCategory[rec.cat] || 0) + 1;
        }
        ev.posts.sort(byTime);
      }
      res.postDates = gained.size;
    }
    // Posts already in that lacked some pictures (an earlier import without videos, say).
    for (const t of p.topUp) {
      const ids = addMedia(peek(t.ev), t.media, byKey, stored, res);
      const photos = [...new Set([...(t.post.photos || []), ...ids.photos])];
      const videos = [...new Set([...(t.post.videos || []), ...ids.videos])];
      const refs = photos.length !== (t.post.photos || []).length || videos.length !== (t.post.videos || []).length;
      const url = t.url && !t.post.url ? t.url : '';
      if (!ids.added && !refs && !url) continue; // nothing new: no change, no Undo step
      touch(t.ev);
      if (url) t.post.url = url;
      if (photos.length) t.post.photos = photos;
      if (videos.length) t.post.videos = videos;
    }

    // The photos layer: every dated picture in range, one memory per day. A day whose files all failed makes none.
    const mediaByDay = new Map();
    for (const m of [...p.media].sort(byTime)) {
      if (!stored.has(m.key)) continue;
      if (!mediaByDay.has(m.day)) mediaByDay.set(m.day, []);
      mediaByDay.get(m.day).push(m);
    }
    if (mediaByDay.size) {
      const layer = layerFor('media');
      res.layerIds.media = layer.id;
      for (const [day, list] of mediaByDay) {
        const ev = homeOf('media', day, layer);
        if (addMedia(ev, list.map((m) => m.key), byKey, stored, res).added) touch(ev);
      }
    }

    // A picture an earlier import put on the photos day (its album, imported without the post) now
    // stays only with its post: that date's photos day, or the day before or after (a post matches
    // within a day, see plan).
    const linked = linkedIds(data.events);
    for (const ev of [...touched.keys()]) {
      if (!ev.source || homeSlot(ev.source) !== 'pics') continue;
      for (const d of nearDays(ev.source.day)) {
        const md = ex.homes.get(`media|${d}`);
        if (!md || !dupesOf(ev, md)) continue;
        const was = { notes: mirror(md), title: autoTitle(md) };
        dropDupes(ev, peek(md));
        touch(md);
        if (leftEmpty(md, was, md.notes && md.notes !== was.notes, linked)) {
          data.events = data.events.filter((x) => x !== md);
          touched.delete(md);
        }
      }
    }
    // A post already in that gained its first picture goes to the photos layer too. The days that
    // move changes or makes count as this import's (res.days): a top-up whose only change is that
    // move is still saved, with its Undo step.
    const grown = [...touched.keys()].filter((ev) => ev.source && homeSlot(ev.source) === 'posts' && (ev.posts || []).some(hasPics));
    if (grown.length) {
      const had = new Set(data.events);
      const moved = sortPhotoPosts(data, o.shared, ctx, grown);
      for (const ev of data.events) if (!had.has(ev)) (res.made.mediaDays++, res.eventIds.push(ev.id));
      const still = new Set(data.events);
      for (const ev of grown) if (!still.has(ev)) touched.delete(ev);
      for (const ev of moved.days) if (!touched.has(ev)) touched.set(ev, { notes: mirror(ev), title: autoTitle(ev) });
      if (moved.posts && !res.layerIds.media) res.layerIds.media = findLayer(data, o.kind, 'media', o.shared)?.id || null;
    }
    // Words and titles follow the posts only while the person hasn't written their own.
    for (const [ev, before] of touched) {
      if (!ev.cover && !ev.noCover && ev.photos.length) ev.cover = ev.photos[0].id;
      const m = mirror(ev);
      if (!ev.notes || ev.notes === before.notes) ev.notes = m;
      const t = autoTitle(ev);
      if (!ev.title || ev.title === before.title) ev.title = t;
      ev.updatedAt = now;
    }
    res.days = touched.size;
    Object.assign(res.made, { photos: res.attached.photo.size, videos: res.attached.video.size });
    delete res.attached;
    return res;
  }

  // ───────────────────────────────────────────── words and titles
  const isPostsDay = (ev) => !!((ev.source && ev.source.part === 'posts') || (ev.posts && ev.posts.length));
  const firstLink = (p) => {
    const l = (p.links || [])[0];
    return l ? String(l.label || l.url || '').slice(0, 200) : '';
  };
  // The day's words, kept in notes so search and older versions of the app still have them.
  function mirror(ev) {
    if (isPostsDay(ev)) {
      return [...(ev.posts || [])].sort(byTime).map((p) => String(p.text || '').trim() || firstLink(p) || String(p.title || '').trim()).filter(Boolean).join('\n\n');
    }
    const all = allPics(ev);
    const albums = [...new Set(all.map((x) => x.album).filter(Boolean))];
    const caps = all.map((x) => x.cap).filter(Boolean);
    return [...albums, ...caps].join('\n\n');
  }
  const cutAt = (s, n) => {
    if (s.length <= n) return s;
    const cut = s.slice(0, n);
    const sp = cut.lastIndexOf(' ');
    return `${(sp > n * 0.5 ? cut.slice(0, sp) : cut).replace(/[\s,.;:–-]+$/, '')}…`;
  };
  function autoTitle(ev) {
    if (isPostsDay(ev)) {
      const posts = [...(ev.posts || [])].sort(byTime);
      const more = posts.length > 1 ? ` (+${posts.length - 1})` : '';
      const withText = posts.find((p) => String(p.text || '').trim());
      if (withText) return cutAt(String(withText.text).trim().split('\n')[0].trim(), 48) + more;
      const linked = posts.find((p) => (p.links || []).some((l) => l.label));
      if (linked) return cutAt(String(linked.links.find((l) => l.label).label).trim(), 48) + more;
      if (posts.length > 1) return plural(posts.length, 'post', 'posts');
      const kind = ev.source && ev.source.kind;
      return (posts[0] && catLabel(posts[0].cat, kind)) || `${platform(kind).name} post`;
    }
    const { photos, videos } = host.pics(ev);
    const all = [...photos, ...videos];
    const counts = [photos.length ? plural(photos.length, 'photo', 'photos') : '', videos.length ? plural(videos.length, 'video', 'videos') : ''].filter(Boolean).join(' · ') || 'Photos';
    const album = all.length && all[0].album && all.every((x) => x.album === all[0].album) ? all[0].album : '';
    return album ? `${album.slice(0, 120)} (${counts})` : counts;
  }

  // ───────────────────────────────────────────── the scan summary (pure)
  function summary(records, opts = {}) {
    const r = records || {};
    const posts = Array.isArray(r.posts) ? r.posts : [];
    const media = Array.isArray(r.media) ? r.media : [];
    const report = r.report || {};
    const byKey = new Map(media.map((m) => [m.key, m]));
    const count = (o, k, n = 1) => ((o[k] = (o[k] || 0) + n), o);
    const ps = { total: posts.length, days: 0, first: '', last: '', empty: 0, byCategory: {}, byYear: {}, withPhotos: 0, withVideos: 0 };
    const days = new Set();
    for (const p of posts) {
      if (p.cat === 'empty') {
        ps.empty++;
        continue;
      }
      count(ps.byCategory, p.cat);
      const y = String(p.day || '').slice(0, 4);
      if (y) {
        ps.byYear[y] = ps.byYear[y] || { total: 0, byCategory: {} };
        ps.byYear[y].total++;
        count(ps.byYear[y].byCategory, p.cat);
      }
      if (p.day) {
        days.add(p.day);
        if (!ps.first || p.day < ps.first) ps.first = p.day;
        if (!ps.last || p.day > ps.last) ps.last = p.day;
      }
      const kinds = (p.media || []).map((k) => byKey.get(k)).filter(Boolean).map((m) => m.type);
      if (kinds.includes('photo')) ps.withPhotos++;
      if (kinds.includes('video')) ps.withVideos++;
    }
    ps.days = days.size;
    const ms = { photos: { n: 0, bytes: 0 }, videos: { n: 0, bytes: 0 }, stories: 0, own: 0, days: 0, byYear: {}, albums: [], missingFiles: report.missingFiles || 0, notInBackup: report.notInBackup || 0 };
    const mdays = new Set();
    const albums = new Map();
    for (const m of media) {
      if (!m || !m.day) continue; // dated items only
      const k = m.type === 'video' ? 'videos' : 'photos';
      ms[k].n++;
      ms[k].bytes += Number(m.size) || 0;
      if (m.story) ms.stories++;
      if (!m.postOnly) ms.own++; // could go on the photos layer
      mdays.add(m.day);
      const y = m.day.slice(0, 4);
      ms.byYear[y] = ms.byYear[y] || { photos: 0, videos: 0 };
      ms.byYear[y][k]++;
      const a = m.album || {};
      if (a.kind && a.kind !== 'none') {
        const id = a.key || '';
        if (!albums.has(id)) albums.set(id, { key: id, kind: a.kind, photos: 0, videos: 0, ...(opts.names ? { name: String(a.name || '') } : {}) });
        albums.get(id)[k]++;
      }
    }
    ms.days = mdays.size;
    ms.albums = [...albums.values()];
    return { ok: r.ok !== false, problem: r.problem || '', format: r.format || '', posts: ps, media: ms, report };
  }

  // The result runImport returns, all zeros.
  const result = () => ({
    ok: false, cancelled: false, reason: '',
    plan: { memories: 0, posts: 0, photos: 0, videos: 0, bytes: 0 },
    made: { postDays: 0, mediaDays: 0, photos: 0, videos: 0 }, extended: { days: 0 },
    posts: { added: 0, days: 0, already: 0, removed: 0, filteredOut: 0, empty: 0, byCategory: {} },
    photos: { copied: 0, reused: 0, failed: 0, removed: 0 }, videos: { copied: 0, reused: 0, failed: 0, unplayable: 0, tooBig: 0 },
    ms: { read: 0, media: 0, build: 0, save: 0, total: 0 },
    layerIds: { posts: null, media: null }, eventIds: [], problems: [],
  });

  window.LLImport = {
    PLATFORMS, platform, kindOf, SHARED_LAYERS,
    findLayer, layerFor, layerNames, regroup, sortPhotoPosts, unsortPhotoPosts, modeOf, markOf, partOf, homeSlot, hasPics, usePics,
    MAX_JSON, MAX_VIDEO, MAX_PHOTO, MAX_DAY_POSTS, MAX_DAY_VIDEOS,
    folderSource, devSource, memorySource,
    sniff, mediaId, placeVideo, poster, putVideo,
    options, dayRange, filter, index, plan, copy, build, summary, result,
    autoTitle, mirror, catLabel,
  };
})();
