/* Song search mockups: the part both mockups share.
 * Searches Apple's free song search, folds the same song on several albums into one result, and keeps
 * the "Songs in this memory" list. What a memory would save is LifeLine's own: the facts (name, artist,
 * album, year, length) and a list of IDs. Apple's ID is only one of them; the ISRC (the song's
 * international code) and the MusicBrainz ID are looked up quietly in the background, so a later
 * YouTube or Spotify player can find the same song. Covers come from Apple and show while online only.
 * Nothing here touches LifeLine or its saved files. */
(function () {
  'use strict';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const fail = (kind) => Object.assign(new Error(kind), { kind });

  function wait(ms, signal) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(resolve, ms);
      if (signal) signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Stopped', 'AbortError')); }, { once: true });
    });
  }

  // ── Apple's song search ─────────────────────────────────────────────────
  const APPLE = 'https://itunes.apple.com/search';
  const COUNTRY = 'US'; // Apple's store to search; the app would use the user's own
  const PER_MINUTE = 18; // Apple allows about 20 searches a minute from each computer
  const RETRY = [2000, 5000, 10000];
  const stamps = [];
  const cache = new Map();

  async function search(text, { signal, onStatus } = {}) {
    const q = text.trim().replace(/\s+/g, ' ');
    const key = q.toLowerCase();
    if (cache.has(key)) return cache.get(key);
    const url = `${APPLE}?media=music&entity=song&limit=50&country=${COUNTRY}&term=${encodeURIComponent(q)}`;
    for (let attempt = 0; ; attempt++) {
      // Stay under Apple's limit: if the last minute already had enough searches, wait for room.
      const now = Date.now();
      while (stamps.length && now - stamps[0] > 60000) stamps.shift();
      if (stamps.length >= PER_MINUTE) {
        const ms = 60000 - (now - stamps[0]) + 50;
        if (onStatus) onStatus({ kind: 'slow', retryIn: ms });
        await wait(ms, signal);
      }
      stamps.push(Date.now());
      let res;
      try {
        res = await fetch(url, { signal });
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        throw fail(navigator.onLine === false ? 'offline' : 'network');
      }
      if (res.status === 403 || res.status === 429 || res.status === 503) {
        if (attempt >= RETRY.length) throw fail('busy');
        if (onStatus) onStatus({ kind: 'busy', retryIn: RETRY[attempt] });
        await wait(RETRY[attempt], signal);
        continue;
      }
      if (!res.ok) throw fail('server');
      let data;
      try { data = await res.json(); } catch { throw fail('server'); }
      const tracks = (Array.isArray(data.results) ? data.results : []).filter((t) => t && t.kind === 'song' && t.trackName);
      const songs = group(tracks);
      cache.set(key, songs);
      return songs;
    }
  }

  // ── Turning Apple's tracks into songs and versions ──────────────────────
  const KINDS = [
    ['Live', 3, /\blive\b|\bunplugged\b|\bin concert\b|\bon stage\b/i],
    ['Acoustic', 2, /\bacoustic\b/i],
    ['Remix', 3, /\bremix\b|\bmix\)|\bdub\b|\brework\b|\bsped up\b|\bslowed\b/i],
    ['Demo', 4, /\bdemo\b|\brehearsal\b|\bouttake\b/i],
    ['Instrumental', 4, /\binstrumental\b|\bkaraoke\b/i],
    ['Radio edit', 1, /\bradio edit\b|\bsingle edit\b|\bedit\)/i],
    ['Remastered', 0.5, /\bremaster(ed)?\b/i],
  ];
  const VERSION_BITS = /\s*[([][^)\]]*(remaster|version|mono|stereo|edit|live|mix|demo|acoustic|instrumental|unplugged|session|sped up|slowed)[^)\]]*[)\]]|\s+-\s+(remaster|live|single|radio|acoustic)[^-]*$/gi;
  const COMPILATION = /greatest hits|best of|\bthe collection\b|\bcollection\b|\bhits\b|anthology|essential|\bnow that'?s\b|\btop \d+|\bvol\.? ?\d+|\bplaylist\b|\bmegamix\b|\bclassics\b|\bthe very best\b/i;
  const REISSUE = /deluxe|anniversary|expanded|special edition|remaster|edition\)/i;
  const SOUNDALIKE = /karaoke|tribute|in the style of|made famous|\bcover\b|sound-?alike|backing track|lullaby|8-bit|piano version|string quartet/i;

  const normTitle = (t) => String(t || '').toLowerCase().replace(/[’‘`]/g, "'").replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/\s+-\s+.*$/, '').replace(/[^\p{L}\p{N}' ]/gu, ' ').replace(/\s+/g, ' ').trim();
  const cleanAlbum = (a) => String(a || '').replace(/\s+-\s+(Single|EP)$/i, '');

  function albumType(t, kind) {
    const a = t.collectionName || '';
    if (/\s-\sSingle$/i.test(a)) return 'Single';
    if (/\s-\sEP$/i.test(a)) return 'EP';
    if (/various artists/i.test(t.collectionArtistName || '') || COMPILATION.test(a)) return 'Compilation';
    if (/soundtrack|original motion picture|\bost\b/i.test(a)) return 'Soundtrack';
    if (kind === 'Live' || /\blive\b/i.test(a)) return 'Live album';
    return 'Album';
  }

  function toVersion(t, order) {
    const text = `${t.trackName} ${t.collectionName || ''}`;
    let kind = 'Studio';
    let kindRank = 0;
    for (const [k, rank, re] of KINDS) if (re.test(t.trackName)) { kind = k; kindRank = rank; break; }
    if (kind === 'Studio' && /\blive\b|\bunplugged\b/i.test(t.collectionName || '')) { kind = 'Live'; kindRank = 3; }
    const type = albumType(t, kind);
    const art = String(t.artworkUrl100 || '');
    return {
      id: String(t.trackId),
      title: t.trackName,
      artist: t.artistName || 'Unknown artist',
      artistId: String(t.artistId || t.artistName || ''),
      length: Number(t.trackTimeMillis) || 0,
      year: String(t.releaseDate || '').slice(0, 4),
      date: String(t.releaseDate || ''),
      kind,
      kindRank,
      order,
      soundalike: SOUNDALIKE.test(`${t.artistName} ${text}`),
      cover: art ? art.replace(/\/\d+x\d+bb\./, '/300x300bb.') : '',
      link: t.trackViewUrl || '',
      release: { id: String(t.collectionId || ''), title: cleanAlbum(t.collectionName), type, year: String(t.releaseDate || '').slice(0, 4) },
      // How original the album is: a first album beats a deluxe reissue, which beats a compilation.
      albumRank: type === 'Compilation' ? 3 : type === 'Soundtrack' ? 2 : REISSUE.test(t.collectionName || '') ? 1 : 0,
    };
  }

  // Apple already puts the best-known songs first, so the songs keep Apple's order.
  function group(tracks) {
    const groups = new Map();
    tracks.forEach((t, i) => {
      const v = toVersion(t, i);
      const key = `${normTitle(v.title)}|${v.artistId}`;
      if (!groups.has(key)) groups.set(key, { key, first: i, versions: [] });
      groups.get(key).versions.push(v);
    });
    const out = [];
    for (const g of groups.values()) {
      const seen = new Set();
      g.versions = g.versions
        .sort((a, b) => a.kindRank - b.kindRank || a.albumRank - b.albumRank || (a.date || '9999').localeCompare(b.date || '9999') || a.order - b.order)
        .filter((v) => {
          // Apple lists some albums twice (two editions with one name): one row for the listener.
          const k = `${v.kind}|${v.title.toLowerCase()}|${v.release.title.toLowerCase()}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
      const best = g.versions[0];
      g.title = best.title.replace(VERSION_BITS, '').trim() || best.title;
      g.artist = best.artist;
      g.best = best;
      g.year = g.versions.filter((v) => v.kindRank < 1).reduce((y, v) => (v.year && (!y || v.year < y) ? v.year : y), '') || best.year;
      g.rank = g.first + (best.soundalike ? 100 : 0);
      out.push(g);
    }
    return out.sort((a, b) => a.rank - b.rank).slice(0, 8);
  }

  // ── The ISRC and MusicBrainz ID, found quietly after a song is added ────
  // One lookup at a time, at most one a second. MusicBrainz is often busy, so a busy answer only
  // means "try again later"; the user never waits for it.
  const MB = 'https://musicbrainz.org/ws/2/recording';
  const LATER = [5000, 15000, 30000, 60000];
  const queue = [];
  let working = false;
  let mbLast = 0;

  async function mbGet(url) {
    const gap = mbLast + 1100 - Date.now();
    if (gap > 0) await wait(gap);
    mbLast = Date.now();
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (res.status === 503 || res.status === 429) throw fail('busy');
    if (!res.ok) throw fail('server');
    return res.json();
  }
  const phrase = (s) => `"${String(s).replace(/(["\\])/g, '\\$1')}"`;

  async function findIds(song) {
    const q = `recording:${phrase(song.title)} AND artist:${phrase(song.artist)}`;
    let near = await candidates(q, song);
    // Spellings differ between services ("Nasini" and "Nassini"), so then every word, in any form.
    if (!near.length) {
      const words = (s) => String(s).split(/\s+/).filter(Boolean).map((w) => w.replace(/([+\-&|!(){}[\]^"~*?:\\/])/g, '\\$1') + '~').join(' AND ');
      near = await candidates(`recording:(${words(song.title)}) AND artist:(${words(song.artist)})`, song);
    }
    if (!near.length) return { musicbrainz: '', isrc: '' };
    // Not every recording has its ISRC listed, so look at the closest few.
    for (const r of near.slice(0, 3)) {
      let isrc = Array.isArray(r.isrcs) && r.isrcs[0];
      if (!isrc) {
        const full = await mbGet(`${MB}/${encodeURIComponent(r.id)}?inc=isrcs&fmt=json`);
        isrc = Array.isArray(full.isrcs) && full.isrcs[0];
      }
      if (isrc) return { musicbrainz: r.id, isrc };
    }
    return { musicbrainz: near[0].id, isrc: '' };
  }
  async function candidates(q, song) {
    const data = await mbGet(`${MB}?fmt=json&limit=25&query=${encodeURIComponent(q)}`);
    const recs = (Array.isArray(data.recordings) ? data.recordings : []).filter((r) => r.score >= 70);
    // The same length (within 3 seconds) is what makes a match safe; the same album name helps more.
    const near = recs.filter((r) => !song.length || !r.length || Math.abs(r.length - song.length) <= 3000);
    const album = (song.album || '').toLowerCase();
    const onAlbum = (r) => ((r.releases || []).some((x) => (x.title || '').toLowerCase() === album) ? 1 : 0);
    return near.sort((a, b) => onAlbum(b) - onAlbum(a) || (b.isrcs ? 1 : 0) - (a.isrcs ? 1 : 0) || b.score - a.score);
  }

  async function work() {
    if (working) return;
    working = true;
    while (queue.length) {
      const { song, onDone } = queue.shift();
      if (song.removed) continue;
      try {
        const ids = await findIds(song);
        song.ids.musicbrainz = ids.musicbrainz;
        song.ids.isrc = ids.isrc;
        song.lookup = ids.isrc ? 'found' : ids.musicbrainz ? 'no-isrc' : 'not-found';
      } catch (e) {
        song.tries = (song.tries || 0) + 1;
        if (song.tries <= LATER.length) {
          song.lookup = 'later';
          setTimeout(() => { queue.push({ song, onDone }); work(); }, LATER[song.tries - 1]);
        } else {
          song.lookup = 'gave-up'; // the app would try again the next time it starts
        }
      }
      onDone(song);
    }
    working = false;
  }
  function lookUpIds(song, onDone) {
    song.lookup = 'looking';
    queue.push({ song, onDone });
    work();
  }

  // ── Small pieces of UI both mockups use ─────────────────────────────────
  const fmtLen = (ms) => {
    if (!ms) return '';
    const s = Math.round(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  const NOTE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5.5l11-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/></svg>';

  // A cover from Apple, shown while online; a plain note when there is none or it can't load.
  function cover(src, size = 'm') {
    if (!src) return `<span class="cover ${size} none">${NOTE}</span>`;
    return `<span class="cover ${size}">${NOTE}<img alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="${esc(src)}"></span>`;
  }
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (img instanceof HTMLImageElement && img.closest('.cover')) { img.closest('.cover').classList.add('none'); img.remove(); }
  }, true);
  document.addEventListener('load', (e) => {
    if (e.target instanceof HTMLImageElement && e.target.closest('.cover')) e.target.closest('.cover').classList.add('has');
  }, true);

  const meta = (parts) => parts.filter(Boolean).map((p) => `<span>${esc(p)}</span>`).join('<span class="dot" aria-hidden="true">·</span>');

  // What a memory would keep for a song: LifeLine's own facts, plus IDs for each service.
  function reference(v, g) {
    return {
      title: g ? g.title : v.title,
      versionTitle: v.title,
      artist: v.artist,
      album: v.release.title,
      year: v.year,
      length: v.length,
      kind: v.kind,
      ids: { apple: v.id, isrc: '', musicbrainz: '' },
      cover: v.cover, // shown while online, never copied
      link: v.link,
    };
  }
  const same = (a, b) => (a.ids.apple && a.ids.apple === b.ids.apple) || (!a.ids.apple && !b.ids.apple && a.title === b.title && a.artist === b.artist);

  const LOOKUP_TEXT = {
    looking: 'Looking up…',
    later: 'MusicBrainz is busy. Trying again shortly.',
    'gave-up': 'Not found yet. LifeLine tries again next time it starts.',
    'not-found': 'Not in MusicBrainz yet.',
    'no-isrc': 'MusicBrainz has the song, but no ISRC yet.',
  };

  // The "Songs in this memory" list, with Remove and Undo, and the saved details behind a switch.
  function songList(listEl, { onChange, toast, detailsSwitch } = {}) {
    const songs = [];
    let details = false;
    const idsHTML = (s) => {
      const rows = [];
      if (s.byHand) rows.push(['Added by hand', 'LifeLine can look up its details later.']);
      else rows.push(['Apple Music ID', s.ids.apple]);
      rows.push(['ISRC', s.ids.isrc || LOOKUP_TEXT[s.lookup] || '—']);
      if (s.ids.musicbrainz) rows.push(['MusicBrainz ID', s.ids.musicbrainz]);
      return `<dl class="ids">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
    };
    function render(fresh) {
      if (!songs.length) {
        listEl.innerHTML = '<p class="empty">No songs in this memory yet.</p>';
      } else {
        listEl.innerHTML = `<ul class="songs">${songs.map((s, i) => `
          <li class="song${fresh === s ? ' fresh' : ''}">
            <div class="song-main">
              ${cover(s.cover, 's')}
              <div class="txt">
                <b title="${esc(s.title)}">${esc(s.title)}</b>
                <span class="meta">${meta([s.artist, s.kind !== 'Studio' && s.kind !== 'Remastered' ? s.kind : '', s.album ? `${s.album}${s.year ? ` (${s.year})` : ''}` : s.year, fmtLen(s.length)])}</span>
              </div>
              ${s.link ? `<a class="listen" href="${esc(s.link)}" target="_blank" rel="noopener" title="Open in Apple Music">Open in Apple Music</a>` : ''}
              <button type="button" class="btn ghost icon" data-remove="${i}" aria-label="Remove ${esc(s.title)}" title="Remove song">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
              </button>
            </div>
            ${details ? idsHTML(s) : ''}
          </li>`).join('')}</ul>`;
      }
      if (onChange) onChange(songs);
    }
    listEl.addEventListener('click', (e) => {
      const b = e.target.closest('[data-remove]');
      if (!b) return;
      const i = Number(b.dataset.remove);
      const [gone] = songs.splice(i, 1);
      render();
      if (toast) toast(`Removed “${gone.title}”`, () => { songs.splice(Math.min(i, songs.length), 0, gone); render(); });
    });
    if (detailsSwitch) detailsSwitch.addEventListener('change', () => { details = detailsSwitch.checked; render(); });
    render();
    return {
      add(s) {
        if (songs.some((x) => same(x, s))) return false;
        songs.push(s);
        render(s);
        if (!s.byHand) lookUpIds(s, () => { if (songs.includes(s)) render(); });
        return true;
      },
      has: (s) => songs.some((x) => same(x, s)),
      get songs() { return songs; },
    };
  }

  // A small toast with an optional Undo.
  function toaster(el) {
    let t = 0;
    return (text, undo) => {
      clearTimeout(t);
      el.innerHTML = `<span>${esc(text)}</span>${undo ? '<button type="button" class="link">Undo</button>' : ''}`;
      el.hidden = false;
      const b = el.querySelector('button');
      if (b) b.onclick = () => { el.hidden = true; undo(); };
      t = setTimeout(() => { el.hidden = true; }, 6000);
    };
  }

  // "Add it by hand": the song's name and artist, filled in from what was typed.
  function byHand(host, typed, onAdd, onCancel) {
    host.innerHTML = `
      <form class="byhand" novalidate>
        <p class="hint">Add the song as you know it. You can find its details later.</p>
        <label class="field"><span>Song</span><input name="title" type="text" value="${esc(typed)}" autocomplete="off"></label>
        <label class="field"><span>Artist <em>(optional)</em></span><input name="artist" type="text" autocomplete="off"></label>
        <p class="err" hidden>Add the song's name.</p>
        <div class="row-btns"><button type="submit" class="btn primary">Add song</button><button type="button" class="btn ghost" data-cancel>Cancel</button></div>
      </form>`;
    const f = host.querySelector('form');
    f.title.focus();
    f.title.select();
    f.querySelector('[data-cancel]').onclick = onCancel;
    f.onsubmit = (e) => {
      e.preventDefault();
      const title = f.title.value.trim();
      if (!title) { f.querySelector('.err').hidden = false; f.title.focus(); return; }
      onAdd({ title, versionTitle: title, artist: f.artist.value.trim(), album: '', year: '', length: 0, kind: 'Studio', ids: { apple: '', isrc: '', musicbrainz: '' }, cover: '', link: '', byHand: true });
    };
  }

  // Words for each way a search can fail, and for waiting.
  function failText(err) {
    return {
      busy: 'Apple’s song search isn’t answering right now.',
      offline: 'You’re offline. Connect to the internet to search for songs.',
      network: 'Couldn’t reach Apple’s song search. Check your internet connection.',
      server: 'Apple’s song search couldn’t run this search.',
    }[err && err.kind] || 'Couldn’t search for songs.';
  }
  function waitText(s, left) {
    return s.kind === 'slow' ? `Searching a lot in a short time. Searching again in ${left} s…` : `Apple’s song search is busy. Trying again in ${left} s…`;
  }

  window.SongSearch = { search, findIds, esc, fmtLen, cover, meta, reference, songList, toaster, byHand, failText, waitText, NOTE };
})();
