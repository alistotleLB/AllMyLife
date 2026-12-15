/* LifeLine — bringing a Facebook, Instagram or X backup into the timeline: window.LLImport.
 * A reader (fbimport.js, window.LLFacebook; igimport.js, window.LLInstagram; ximport.js, window.LLX) turns a backup into the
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
    instagram: { name: 'Instagram', reader: () => window.LLInstagram, layers: { posts: 'Instagram posts', media: 'Instagram stories' } },
    // X (Twitter) has no stories or albums: every picture belongs to a post, so only the posts layer is made.
    x: { name: 'X', reader: () => window.LLX, layers: { posts: 'X posts', media: 'X photos' } },
  };
  // With the settings' socialLayers 'shared' (options.shared), every platform's posts and pictures go
  // on two layers they share; these are their names while shared. Each day stays its own memory per
  // platform (source.kind), so re-imports and switching back keep working.
  const SHARED_LAYERS = { posts: 'Social media posts', media: 'Social media photos' };
  // New layers' colours. Instagram's: a deep rose for posts and an amber for stories, so the two
  // platforms never share a colour. The photos teal is #1d7f97, 4.6:1 on white, so its small squares
  // still read (the style tile's imported layer). X's: a slate, its own black softened so the
  // layer's beads still read on the dark theme. Shared layers take Facebook's.
  const LAYER_COLORS = { facebook: { posts: '#5468c4', media: '#1d7f97' }, instagram: { posts: '#b5386e', media: '#a35a0c' }, x: { posts: '#4a5a6e', media: '#5b6b3a' } };
  const platform = (kind) => PLATFORMS[kind] || PLATFORMS.facebook;
  const kindOf = (kind) => (PLATFORMS[kind] ? kind : 'facebook');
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
  // The read-only test folder the server offers when run with LIFELINE_IMPORT_DIR (never in the desktop app).
  async function devSource() {
    let r;
    try {
      r = await fetch('api/import-src/list', { cache: 'no-store' });
    } catch {
      throw new Error('LifeLine’s black window seems to be closed.');
    }
    if (r.status === 404) throw new Error('There is no test backup folder: start LifeLine with “node server.js” and LIFELINE_IMPORT_DIR set to the folder.');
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
  // A name made from the content: the same picture is stored once, and a second import never copies it again.
  // Videos hash their size and first and last megabyte, so a 140 MB file isn't read twice.
  async function mediaId(blob, kind) {
    // A photo is hashed as it is read (no second copy of it in memory).
    if (kind !== 'video') return `fb${hex(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())).slice(0, 22)}`;
    const parts = kind === 'video'
      ? [new TextEncoder().encode(`${blob.size}|`), await blob.slice(0, MB).arrayBuffer(), await blob.slice(Math.max(0, blob.size - MB)).arrayBuffer()]
      : [await blob.arrayBuffer()];
    const all = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
    let o = 0;
    for (const p of parts) {
      all.set(new Uint8Array(p), o);
      o += p.byteLength;
    }
    return `fb${hex(await crypto.subtle.digest('SHA-256', all)).slice(0, 22)}`;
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
        // Hidden: wait until LifeLine is looked at again, then load it once more.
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
      shared: o.shared === true,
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
    const kindOn = (m) => (m.type === 'video' ? o.videos : o.photos);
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
      for (const m of media) {
        // postOnly: a picture that is only part of a post (Instagram's), never on the photos layer by itself.
        if (!m || m.postOnly || !inRange(m.day) || !kindOn(m) || (m.story && !o.stories)) continue;
        const a = m.album || {};
        if (albums && a.kind !== 'none' && a.key && !albums.has(a.key)) continue; // items in no album always come
        out.media.push(m);
      }
    }
    return out;
  }
  // Every Facebook key a stored picture stands for: the same picture can be in a backup twice, under
  // two numbers (uploaded twice, or in two albums), and is stored once.
  const keysOf = (x) => (x ? [x.key, ...(Array.isArray(x.keys) ? x.keys : [])].filter(Boolean) : []);
  // What the timeline already holds: posts by key, pictures on photos-layer days, and each day's home
  // memory; and what you removed from imported days (the file's removedImports), never brought back.
  // version: this LifeLine's version. Files an import couldn't use (failed) are skipped only when that
  // list was written by the same version: after an update they are tried again, as the new version
  // may read or play what the old one couldn't.
  // kind: the platform being imported; only its own days are homes for what comes in.
  function index(events, removed, version = '', kind = 'facebook') {
    const pk = kindOf(kind);
    const posts = new Map();
    const media = new Set();
    const homes = new Map();
    const r = removed && typeof removed === 'object' ? removed : {};
    const list = (a) => new Set(Array.isArray(a) ? a : []);
    const gone = { posts: list(r.posts), media: list(r.media), postMedia: list(r.postMedia), failed: list(String(r.failedIn || '') === String(version || '') ? r.failed : []) };
    for (const ev of Array.isArray(events) ? events : []) {
      const src = ev && ev.source;
      if (src && src.kind === pk && !homes.has(`${src.part}|${src.day}`)) homes.set(`${src.part}|${src.day}`, ev);
      for (const p of (ev && ev.posts) || []) {
        if (!p || !p.key) continue;
        if (!posts.has(p.key)) posts.set(p.key, []);
        posts.get(p.key).push({ ev, post: p });
      }
      if (src && src.part === 'media' && src.kind === pk) for (const x of [...(ev.photos || []), ...(ev.videos || [])]) for (const k of keysOf(x)) media.add(k);
    }
    return { posts, media, homes, gone };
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
    const res = { posts: [], topUp: [], already: 0, removed: 0, media: [], mediaAlready: 0, mediaRemoved: 0, mediaFailed: 0, mediaAbsent: 0, files: new Map(), postDays: new Set(), mediaDays: new Set() };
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
    const keysIn = (ev, id) => keysOf([...(ev.photos || []), ...(ev.videos || [])].find((y) => y.id === id));
    for (let p of filtered.posts) {
      if (gone.posts.has(p.key)) {
        res.removed++;
        continue;
      }
      // Pictures you took off a post or day stay off; the post still comes with its words.
      if (p.media.some((k) => gone.postMedia.has(k))) p = { ...p, media: p.media.filter((k) => !gone.postMedia.has(k)) };
      // A file that could never come in (not in the backup, can't be played) isn't tried again.
      if (p.media.some((k) => failed.has(k))) {
        p.media.forEach((k) => failed.has(k) && skipped.add(k));
        p = { ...p, media: p.media.filter((k) => !failed.has(k)) };
      }
      const hit = (ex.posts.get(p.key) || []).find((h) => Math.abs(dayNum(h.post.time || h.ev.start) - dayNum(p.day)) <= 1);
      if (!hit) {
        res.posts.push(p);
        p.media.forEach((k) => here(k) && need(k));
        res.postDays.add(p.day);
        continue;
      }
      res.already++;
      const have = new Set([...(hit.post.photos || []), ...(hit.post.videos || [])].flatMap((id) => keysIn(hit.ev, id)));
      const missing = p.media.filter((k) => !have.has(k) && here(k));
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
    res.memories = res.postDays.size + res.mediaDays.size;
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
    // 503: the memories folder is being moved. 507: the disk is full. 0: LifeLine's server didn't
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
      const id = await mediaId(blob, 'video');
      const file = `${id}.${s.ext}`;
      const still = await poster(blob, { signal: o.signal });
      if (o.signal && o.signal.aborted) return void (out.cancelled = true);
      if (!still) return void (n.unplayable++, out.never.push(m.key));
      if (still.failed) return void n.failed++;
      const posterName = still.poster ? `${id}.thumb.jpg` : '';
      try {
        const have = await host.head(file);
        if (posterName && !(have && (await host.head(posterName)))) await host.putPhoto(posterName, still.poster, 'image/jpeg');
        if (have) n.reused++;
        else {
          const base = bytesDone;
          try {
            await putVideo(file, blob, {
              signal: o.signal,
              onProgress: (loaded) => {
                bytesDone = base + loaded;
                progress('videos', at, vids.length);
              },
            });
          } finally {
            bytesDone = base; // storeOne adds the whole file once it is done
          }
          n.copied++;
        }
      } catch (err) {
        if (err && err.aborted) return void (out.cancelled = true);
        if (!stopFor(err && err.status)) n.failed++;
        return;
      }
      out.stored.set(m.key, { kind: 'video', rec: { id, file, poster: posterName, w: still.w, h: still.h, dur: still.dur, size: blob.size } });
    }
    // Never rejects: a file that can't be read (gone, locked, a drive that dropped out) is one failure.
    async function storeOne(m, at) {
      const kind = m.type === 'video' ? 'videos' : 'photos';
      try {
        const raw = await load(m);
        const s = raw ? await sniff(raw) : { kind: null };
        if (s.kind === 'video') await storeVideo(m, raw, s, at);
        else if (s.kind !== 'photo') {
          // Nothing LifeLine can show. A video in another container (FLV…) counts as "can't be played".
          // A file gone since the backup was read is a failure, but isn't remembered.
          if (raw && m.type === 'video') out.videos.unplayable++;
          else out[kind].failed++;
          if (raw) out.never.push(m.key);
        } else if (o.photos) {
          // Too big for LifeLine: skipped before it is read into memory to be hashed.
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
  // that key (so a later import knows it is in). res.dayFull counts videos past a memory's limit.
  function addMedia(ev, keys, byKey, stored, res) {
    const ids = { photos: [], videos: [], added: false };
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
      } else if (KEY_OK.test(String(m.key || '')) && !keysOf(x).includes(m.key) && keysOf(x).length < 20) {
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
  // and how many memories of any kind each layer holds (all).
  function partCounts(data, part) {
    const out = new Map();
    const all = new Map();
    for (const ev of (data && data.events) || []) {
      if (!ev) continue;
      all.set(ev.layerId, (all.get(ev.layerId) || 0) + 1);
      const src = ev.source;
      if (!src || src.part !== part || !PLATFORMS[src.kind]) continue;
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
  const defaultNames = (part) => Object.keys(PLATFORMS).map((k) => PLATFORMS[k].layers[part]);
  // An imported layer says what it was made for: layer.from = '<platform>:<part>' or 'shared:<part>'
  // (added in 1.10.0; layers from older files, or saved by an older LifeLine, have none).
  const markOf = (kind, part, shared) => `${shared ? 'shared' : kindOf(kind)}:${part}`;
  // The layer a platform's posts (part 'posts') or pictures ('media') go on, or null when one is to be
  // made. First the layer marked for it. Else, among unmarked layers (and, when shared, the platforms'
  // own layers of that part): shared, the one with the most Facebook days of that part (then the most
  // of the next platform's); own, the one with the most of this platform's days, which must be most of
  // what it holds. Else one with the right name. Never a layer marked for something else, so your own
  // layers and the other platform's stay out of it.
  function findLayer(data, kind, part, shared) {
    const layers = (data && data.layers) || [];
    const want = markOf(kind, part, shared);
    const marked = layers.find((l) => l.from === want);
    if (marked) return marked;
    const counts = partCounts(data, part);
    const kinds = Object.keys(PLATFORMS);
    const pk = kindOf(kind);
    const open = (l) => !l.from || (shared && String(l.from).endsWith(`:${part}`) && !String(l.from).startsWith('shared:'));
    const others = (l) => {
      const c = counts.get(l.id) || {};
      return kinds.reduce((n, k) => n + (k !== pk ? c[k] || 0 : 0), 0) * 2 > (counts.all.get(l.id) || 0);
    };
    let best = null;
    let bestScore = null;
    for (const l of layers) {
      const c = counts.get(l.id);
      if (!c || !open(l)) continue;
      let score;
      if (shared) score = kinds.map((k) => c[k] || 0);
      else if ((c[pk] || 0) * 2 > (counts.all.get(l.id) || 0)) score = [c[pk]];
      else continue;
      if (!bestScore || better(score, bestScore)) {
        best = l;
        bestScore = score;
      }
    }
    if (best) return best;
    const names = shared ? [SHARED_LAYERS[part], ...defaultNames(part)] : [platform(pk).layers[part]];
    for (const n of names) {
      const hit = layers.find((l) => low(l.name) === low(n) && open(l) && (shared || !others(l)));
      if (hit) return hit;
    }
    return null;
  }
  // A layer a platform's things land on, named for that: while shared, a layer still called by a
  // platform's name takes the shared one (a name you gave it yourself stays).
  const sharedName = (layer, part) => (defaultNames(part).some((n) => low(n) === low(layer.name)) ? SHARED_LAYERS[part] : layer.name);
  function newLayer(kind, part, shared, uid, name) {
    const posts = part === 'posts';
    const color = LAYER_COLORS[shared ? 'facebook' : kindOf(kind)] || LAYER_COLORS.facebook;
    return { id: uid(), name: name || (shared ? SHARED_LAYERS[part] : platform(kind).layers[part]), icon: posts ? '💬' : '📷', glyph: posts ? '' : 'camera', color: color[part], kind: 'moment', places: '', size: 32, hidden: false, folded: false, locked: false, from: markOf(kind, part, shared) };
  }
  // The names of the two layers an import would use, for the import screen's preview.
  function layerNames(data, kind, shared) {
    const out = {};
    for (const part of PARTS) {
      const l = findLayer(data, kind, part, shared);
      out[part] = l ? (shared ? sharedName(l, part) : l.name) : shared ? SHARED_LAYERS[part] : platform(kind).layers[part];
    }
    return out;
  }
  // Puts every platform's imported days on shared layers (shared true) or back on their own layers.
  // Only imported layers take part: a platform's own layer (its mark, or for older files the one
  // findLayer picks) and the shared one. Shared: each platform's days on its own layer move to the
  // shared one (Facebook's, renamed while it still has a platform's name); an imported layer left empty
  // goes. Own: on the shared layer, the first platform there (Facebook) stays, renamed back; the others
  // move to their own layer (marked, or unmarked with its name), made just under it when they have
  // none. Days you put on other layers yourself stay put, and so do your layers.
  // dry: only counts. Returns { moved: { kind: n }, added, removed, renamed }; data is changed in place.
  function regroup(data, shared, ctx = {}, dry = false) {
    const res = { moved: {}, added: 0, removed: 0, renamed: 0 };
    const kinds = Object.keys(PLATFORMS);
    const move = (ev, layer) => {
      res.moved[ev.source.kind] = (res.moved[ev.source.kind] || 0) + 1;
      if (!dry) ev.layerId = layer.id;
    };
    const rename = (layer, name) => {
      if (layer.name === name) return;
      res.renamed++;
      if (!dry) layer.name = name;
    };
    const mark = (layer, from) => {
      if (!dry) layer.from = from;
    };
    for (const part of PARTS) {
      const of = (layer, kind) => data.events.filter((ev) => ev && ev.layerId === layer.id && ev.source && ev.source.part === part && ev.source.kind === kind);
      const counts = partCounts(data, part);
      if (shared) {
        const target = findLayer(data, 'facebook', part, true);
        if (!target || !counts.get(target.id)) continue; // nothing imported of this part
        const from = kinds.map((k) => [k, findLayer(data, k, part, false)]);
        for (const [k, l] of from) {
          const days = l && l !== target ? of(l, k) : [];
          if (!days.length) continue;
          for (const ev of days) move(ev, target);
          // A dry run moved nothing, so the days it would move are taken off what stays.
          const left = data.events.filter((ev) => ev && ev.layerId === l.id).length - (dry ? days.length : 0);
          if (!left && (l.from || defaultNames(part).some((n) => low(n) === low(l.name)))) {
            res.removed++;
            if (!dry) data.layers = data.layers.filter((x) => x !== l);
          }
        }
        rename(target, sharedName(target, part));
        mark(target, markOf('', part, true));
      } else {
        const src = findLayer(data, 'facebook', part, true);
        const c = src && counts.get(src.id);
        if (!c) continue;
        const here = kinds.filter((k) => c[k]);
        // The platform that stays: Facebook first, as findLayer ranks them.
        const keep = here[0];
        for (const k of here.slice(1)) {
          const mine = markOf(k, part, false);
          let own = data.layers.find((l) => l !== src && l.from === mine) ||
            data.layers.find((l) => l !== src && !l.from && low(l.name) === low(platform(k).layers[part]) && !(counts.get(l.id) && kinds.some((o) => o !== k && counts.get(l.id)[o])));
          if (!own) {
            res.added++;
            own = newLayer(k, part, false, ctx.uid || (() => ''));
            if (!dry) data.layers.splice(data.layers.indexOf(src) + 1, 0, own);
          } else mark(own, mine);
          for (const ev of of(src, k)) move(ev, own);
        }
        if (low(src.name) === low(SHARED_LAYERS[part])) rename(src, platform(keep).layers[part]);
        mark(src, markOf(keep, part, false));
      }
    }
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
    const res = { made: { postDays: 0, mediaDays: 0 }, extended: { days: 0 }, added: 0, byCategory: {}, layerIds: { posts: null, media: null }, eventIds: [], dayFull: 0 };
    const touched = new Map(); // memory → its words and title before this import changed it
    const before = new Map(); // the same, for memories this import may change (taken before it does)

    // The layer this platform's part goes on (findLayer), renamed while shared; or a new one. New
    // layers are open: the timeline draws a crowded imported layer as one row of days or month columns
    // (a "day layer"). They are folded only when asked (fold: true).
    const layerFor = (part) => {
      const found = findLayer(data, o.kind, part, o.shared);
      if (found) {
        if (o.shared) found.name = sharedName(found, part);
        // A layer found by its days or name (an older file) is marked from now on.
        if (!found.from || o.shared) found.from = markOf(o.kind, part, o.shared);
        return found;
      }
      const layer = newLayer(o.kind, part, o.shared, ctx.uid, o.shared ? '' : o.layers[part]);
      layer.folded = o.fold === true;
      data.layers.push(layer);
      return layer;
    };
    const peek = (ev) => {
      if (!touched.has(ev) && !before.has(ev)) before.set(ev, { notes: mirror(ev), title: autoTitle(ev) });
      return ev;
    };
    // A memory that was there already counts as extended only once something was really added to it.
    const touch = (ev) => {
      if (touched.has(ev)) return;
      touched.set(ev, before.get(ev) || { notes: mirror(ev), title: autoTitle(ev) });
      res.extended.days++;
    };
    const homeOf = (part, day, layer) => {
      let ev = ex.homes.get(`${part}|${day}`);
      if (ev) return peek(ev);
      ev = {
        id: ctx.uid(), layerId: layer.id, title: '', start: day, end: '', ongoing: false, approx: false, locked: false, colorId: null, hex: null, notes: '',
        photos: [], cover: null, noCover: false, links: [], people: [], tags: o.tag ? [o.tag] : [], related: [], place: null, createdAt: now, updatedAt: now,
        source: { kind: o.kind, part, day },
      };
      if (part === 'posts') ev.posts = [];
      data.events.push(ev);
      ex.homes.set(`${part}|${day}`, ev);
      touched.set(ev, { notes: '', title: '' });
      res.made[part === 'posts' ? 'postDays' : 'mediaDays']++;
      res.eventIds.push(ev.id);
      return ev;
    };

    // The posts layer.
    const postsByDay = new Map();
    for (const post of [...p.posts].sort(byTime)) {
      if (!postsByDay.has(post.day)) postsByDay.set(post.day, []);
      postsByDay.get(post.day).push(post);
    }
    if (postsByDay.size) {
      const layer = layerFor('posts');
      res.layerIds.posts = layer.id;
      for (const [day, list] of postsByDay) {
        const ev = homeOf('posts', day, layer);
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
          res.added++;
          res.byCategory[rec.cat] = (res.byCategory[rec.cat] || 0) + 1;
        }
        ev.posts.sort(byTime);
      }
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
    return res;
  }

  // ───────────────────────────────────────────── words and titles
  const isPostsDay = (ev) => !!((ev.source && ev.source.part === 'posts') || (ev.posts && ev.posts.length));
  const firstLink = (p) => {
    const l = (p.links || [])[0];
    return l ? String(l.label || l.url || '').slice(0, 200) : '';
  };
  // The day's words, kept in notes so search and older LifeLines still have them.
  function mirror(ev) {
    if (isPostsDay(ev)) {
      return [...(ev.posts || [])].sort(byTime).map((p) => String(p.text || '').trim() || firstLink(p) || String(p.title || '').trim()).filter(Boolean).join('\n\n');
    }
    const all = [...(ev.photos || []), ...(ev.videos || [])];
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
    const photos = ev.photos || [];
    const videos = ev.videos || [];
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
    made: { postDays: 0, mediaDays: 0 }, extended: { days: 0 },
    posts: { added: 0, already: 0, removed: 0, filteredOut: 0, empty: 0, byCategory: {} },
    photos: { copied: 0, reused: 0, failed: 0, removed: 0 }, videos: { copied: 0, reused: 0, failed: 0, unplayable: 0, tooBig: 0 },
    ms: { read: 0, media: 0, build: 0, save: 0, total: 0 },
    layerIds: { posts: null, media: null }, eventIds: [], problems: [],
  });

  window.LLImport = {
    PLATFORMS, platform, kindOf, SHARED_LAYERS,
    findLayer, layerNames, regroup,
    MAX_JSON, MAX_VIDEO, MAX_PHOTO, MAX_DAY_POSTS, MAX_DAY_VIDEOS,
    folderSource, devSource, memorySource,
    sniff, mediaId, poster, putVideo,
    options, dayRange, filter, index, plan, copy, build, summary, result,
    autoTitle, mirror, catLabel,
  };
})();
