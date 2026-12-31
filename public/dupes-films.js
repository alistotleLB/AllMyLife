/*
 * Find duplicates, the videos: opens them for the check. The check runs in a worker (dupes-worker.js), and a worker can't
 * open a video, so it asks here for stills of one, or for its sound. All the comparing is done there.
 *   LLDupeFilms.stills(url, at, over)  → { secs, ar, pics: [ImageBitmap] } at those moments (none given: LLLookalike.filmAt), at
 *                              most 640 pixels wide or high; null when it can't be opened or stops half-way
 *   LLDupeFilms.sound(url, secs) → { none: true } (no sound in it, or only silence), { curve } (its loudness, 20 values a
 *                              second), { unheard: true, has } (it can't be compared: too long, or not understood; has:
 *                              whether there is any, null when that isn't known), null when the file can't be read
 *   LLDupeFilms.shut(urls)       lets go of these, when nothing uses them (a merge is done with them)
 *   LLDupeFilms.many(on)         whether many are merged now
 *   LLDupeFilms.rest()           lets go of the videos it keeps open
 */
(function () {
  'use strict';
  const KEEP = 3; // videos open at once, never more: each holds a connection, and the page has six for everything
  let room = KEEP; // (one more while many are merged: two at a time, with two videos each, and no comparison is open)
  const SLOW = 20000; // a step that takes longer isn't waited for
  const LONG = 300; // seconds, and bytes, of which the sound is still compared
  const BIG = 80 * 1024 * 1024;
  const open = new Map(); // url → { v, ready, queue, busy }
  const waiting = []; // those that wait for a place
  let opened = 0; // videos opened (the checks read it)

  const told = (v, name) => new Promise((yes) => {
    const end = (how) => {
      clearTimeout(t);
      v.removeEventListener(name, ok);
      v.removeEventListener('error', no);
      yes(how);
    };
    const ok = () => end('ok');
    const no = () => end('error');
    const t = setTimeout(() => end('slow'), SLOW);
    v.addEventListener(name, ok);
    v.addEventListener('error', no);
  });
  // A window that is hidden or minimized may be given no pictures: then it is tried once more when it is looked at.
  // over: () => nobody waits for it any more.
  const looked = (over) => new Promise((yes) => {
    if (!document.hidden) return yes();
    const on = () => {
      if (document.hidden && !(over && over())) return;
      document.removeEventListener('visibilitychange', on);
      clearInterval(t);
      yes();
    };
    const t = over && setInterval(on, 1000);
    document.addEventListener('visibilitychange', on);
  });
  const patient = async (step, over) => {
    let how = await step();
    if (how === 'slow' && document.hidden && !(over && over())) {
      await looked(over);
      if (over && over()) return false;
      how = await step();
    }
    return how === 'ok';
  };
  function shut(url) {
    const { v } = open.get(url);
    open.delete(url);
    v.removeAttribute('src');
    v.load();
  }
  // The video, opened, and busy from now on: whoever asked says when they are done with it. null: nobody waits for it any more.
  async function film(url, over) {
    if (over && over()) return null;
    while (!open.has(url) && open.size >= room) {
      const idle = [...open].find(([, f]) => !f.busy);
      if (idle) shut(idle[0]);
      else await new Promise((yes) => waiting.push(yes));
      if (over && over()) {
        if (waiting.length) waiting.shift()(); // (its place is the next one's)
        return null;
      }
    }
    let f = open.get(url);
    if (f) open.delete(url);
    else {
      opened++;
      const v = document.createElement('video');
      Object.assign(v, { muted: true, playsInline: true, preload: 'auto' });
      f = { v, queue: Promise.resolve(), busy: 0 };
      f.ready = patient(() => {
        const how = told(v, 'loadeddata');
        v.src = url;
        return how;
      }, over).then((ok) => ok && v.videoWidth > 0 && Number.isFinite(v.duration) && v.duration > 0);
    }
    open.set(url, f); // (the last one used is the last to go)
    f.busy++;
    return f;
  }
  async function stills(url, at, over) {
    const f = await film(url, over);
    if (!f) return null;
    const run = async () => {
      const pics = [];
      const none = () => (pics.forEach((p) => p.close()), null);
      try {
        if (!(await f.ready)) return null;
        const { v } = f;
        const k = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
        const c = new OffscreenCanvas(Math.max(1, Math.round(v.videoWidth * k)), Math.max(1, Math.round(v.videoHeight * k)));
        const g = c.getContext('2d');
        g.imageSmoothingQuality = 'high';
        for (const t of at || window.LLLookalike.filmAt(v.duration)) {
          if (over && over()) return none();
          const ok = await patient(() => {
            const how = told(v, 'seeked');
            v.currentTime = Math.min(Math.max(0, t), Math.max(0, v.duration - 0.02));
            return how;
          }, over);
          if (!ok) return none();
          g.drawImage(v, 0, 0, c.width, c.height);
          pics.push(c.transferToImageBitmap());
        }
        return { secs: v.duration, ar: v.videoWidth / v.videoHeight, pics };
      } catch {
        return none();
      }
    };
    const r = f.queue.then(run); // (one after another in the same video)
    f.queue = r;
    const got = await r;
    f.busy--;
    if (!got && open.get(url) === f && !f.busy) shut(url); // opened anew when it is asked for again
    if (!f.busy) fewer();
    if (!f.busy && waiting.length) waiting.shift()(); // (only when there is a place)
    return got;
  }

  /*
   * Is there a sound track in it? Read from the list of tracks in an MP4 or MOV file ('moov'; a track of sound is a 'soun').
   * get(from, n): those bytes. → null for another kind of file, or when it can't be told.
   */
  const text = (b, i) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
  async function track(get) {
    try {
      for (let at = 0, i = 0; i < 100; i++) {
        const h = await get(at, 16);
        if (h.length < 16) return null;
        const d = new DataView(h.buffer, h.byteOffset, 16);
        const kind = text(h, 4);
        const size = d.getUint32(0) === 1 ? Number(d.getBigUint64(8)) : d.getUint32(0);
        if (!/^(ftyp|moov|mdat|free|skip|wide|uuid|pnot|sidx|styp|meta|udta)$/.test(kind) || size < 8) return null;
        if (kind === 'moov') {
          if (size > 64 * 1024 * 1024) return null;
          const b = await get(at, size);
          if (b.length < size) return null;
          for (let j = 0; j < b.length - 16; j++) if (b[j] === 104 && text(b, j) === 'hdlr' && text(b, j + 12) === 'soun') return true;
          return false;
        }
        at += size;
      }
    } catch {}
    return null;
  }
  async function sound(url, secs) {
    const stop = new AbortController();
    const t = setTimeout(() => stop.abort(), 60000);
    const ask = (how) => fetch(url, { signal: stop.signal, cache: 'no-store', ...how });
    let data;
    try {
      const head = await ask({ method: 'HEAD', headers: { 'X-AllMyLife-Tag': '1' } });
      if (!head.ok) return null;
      if (secs > LONG || Number(head.headers.get('Content-Length')) > BIG) {
        const has = await track(async (from, n) => {
          const r = await ask({ headers: { Range: `bytes=${from}-${from + n - 1}` } });
          return r.status === 206 ? new Uint8Array(await r.arrayBuffer()) : new Uint8Array(0);
        });
        return has === false ? { none: true } : { unheard: true, has };
      }
      const r = await ask();
      if (!r.ok) return null;
      data = await r.arrayBuffer();
    } catch {
      return null;
    } finally {
      clearTimeout(t);
    }
    const all1 = new Uint8Array(data.slice(0)); // (decoding takes the bytes away)
    let b;
    try {
      b = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(data);
    } catch {
      // Nothing to hear in it, or a sound that isn't understood here: never the same thing.
      const has = await track(async (from, n) => all1.subarray(from, from + n));
      return has === false ? { none: true } : { unheard: true, has };
    }
    const all = Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i));
    const curve = new Float32Array(Math.floor(b.length / 400));
    let loud = 0;
    for (let i = 0; i < curve.length; i++) {
      let t = 0;
      for (const a of all) for (let j = i * 400; j < (i + 1) * 400; j++) t += a[j] * a[j];
      const x = Math.sqrt(t / (400 * all.length)) * 32768;
      loud = Math.max(loud, x);
      curve[i] = Math.log10(1 + x);
    }
    return loud < 4 ? { none: true } : { curve };
  }
  // No more open than there is room for: when it became less.
  function fewer() {
    for (const [u, f] of [...open]) if (open.size > room && !f.busy) shut(u);
  }
  function letGo(urls) {
    for (const u of urls) {
      if (!open.has(u) || open.get(u).busy) continue;
      shut(u);
      if (waiting.length) waiting.shift()();
    }
  }
  function rest() {
    for (const [u, f] of [...open]) if (!f.busy) shut(u);
  }
  window.LLDupeFilms = { stills, sound, shut: letGo, many: (on) => ((room = KEEP + (on ? 1 : 0)), fewer()), rest, track, open: () => open.size, opened: () => opened, KEEP };
})();
