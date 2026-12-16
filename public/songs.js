/* AllMyLife: songs in memories (window.LLSongs).
 * Searches Apple's free song search through AllMyLife's own server (/api/songs/search), folds the same
 * song on several albums into one result with its other versions, and turns a picked version into what
 * a memory saves: AllMyLife's own facts (title, artist, album, year, length, kind) and a list of IDs.
 * Apple's ID is only one of them; the ISRC and MusicBrainz ID are looked up later (/api/songs/ids), so
 * a YouTube or Spotify player can find the same song one day without changing saved songs.
 * Covers come from Apple and are shown while online only: the address is kept, the picture never copied.
 * Nothing here touches the timeline; app.js does that. */
(function () {
  'use strict';

  const fail = (kind) => Object.assign(new Error(kind), { kind });
  function wait(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) return reject(new DOMException('Stopped', 'AbortError'));
      const t = setTimeout(resolve, ms);
      if (signal) signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Stopped', 'AbortError')); }, { once: true });
    });
  }

  // The browser's region ("en-GB" → GB) for the browser version; the desktop app's server uses the
  // computer's own region instead. Apple's US store when there is none.
  function country() {
    for (const l of (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ''])) {
      const m = /^[a-z]{2,3}[-_](?:[A-Za-z]{4}[-_])?([A-Za-z]{2})\b/.exec(String(l));
      if (m) return m[1].toUpperCase();
    }
    return 'US';
  }

  // ── Searching ──────────────────────────────────────────────────────────
  const RETRY = [2000, 5000, 10000]; // Apple busy: try again after these
  const cache = new Map();
  async function search(text, { signal, onStatus } = {}) {
    const q = String(text || '').trim().replace(/\s+/g, ' ');
    const key = q.toLowerCase();
    if (cache.has(key)) return cache.get(key);
    const url = `/api/songs/search?country=${country()}&term=${encodeURIComponent(q)}`;
    let busy = 0;
    let slow = 0;
    for (;;) {
      let res;
      try {
        res = await fetch(url, { signal });
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        throw fail(navigator.onLine === false ? 'offline' : 'network');
      }
      let data = null;
      try {
        data = await res.json();
      } catch {
        if (signal && signal.aborted) throw new DOMException('Stopped', 'AbortError');
      }
      if (res.status === 429) {
        // Many searches in a short time: AllMyLife's own limit, kept under Apple's. Wait for room twice,
        // then say so (it's not Apple being busy, and trying again sooner wouldn't help).
        if (slow >= 2) throw fail('slow');
        const ms = Math.min(61000, Math.max(500, Number(data && data.retryIn) || 5000));
        slow++;
        if (onStatus) onStatus({ kind: 'slow', retryIn: ms });
        await wait(ms, signal);
        continue;
      }
      if (res.status === 503) {
        if (busy >= RETRY.length) throw fail('busy');
        if (onStatus) onStatus({ kind: 'busy', retryIn: RETRY[busy] });
        await wait(RETRY[busy++], signal);
        continue;
      }
      if (res.status === 502 && data && data.error === 'network') throw fail(navigator.onLine === false ? 'offline' : 'network');
      if (!res.ok || !data || !Array.isArray(data.results)) throw fail('server');
      const songs = group(data.results.filter((t) => t && t.kind === 'song' && t.trackName));
      cache.set(key, songs);
      if (cache.size > 60) cache.delete(cache.keys().next().value);
      return songs;
    }
  }

  // ── Apple's tracks → songs and their versions ──────────────────────────
  const KINDS = [
    ['Live', 3, /\blive\b|\bunplugged\b|\bin concert\b|\bon stage\b/i],
    ['Acoustic', 2, /\bacoustic\b/i],
    ['Remix', 3, /\bremix\b|\bmix\)|\bdub\b|\brework\b|\bsped up\b|\bslowed\b/i],
    ['Demo', 4, /\bdemo\b|\brehearsal\b|\bouttake\b/i],
    ['Instrumental', 4, /\binstrumental\b|\bkaraoke\b/i],
    ['Radio edit', 1, /\bradio edit\b|\bsingle edit\b|\bedit\)/i],
    ['Remastered', 0.5, /\bremaster(ed)?\b/i],
  ];
  const KIND_NAMES = ['Studio', ...KINDS.map((k) => k[0])];
  const VERSION_BITS = /\s*[([][^)\]]*(remaster|version|mono|stereo|edit|live|mix|demo|acoustic|instrumental|unplugged|session|sped up|slowed)[^)\]]*[)\]]|\s+-\s+(remaster|live|single|radio|acoustic)[^-]*$/gi;
  const COMPILATION = /greatest hits|best of|\bthe collection\b|\bcollection\b|\bhits\b|anthology|essential|\bnow that'?s\b|\btop \d+|\bvol\.? ?\d+|\bplaylist\b|\bmegamix\b|\bclassics\b|\bthe very best\b/i;
  const REISSUE = /deluxe|anniversary|expanded|special edition|remaster|edition\)/i;
  const SOUNDALIKE = /karaoke|tribute|in the style of|made famous|\bcover\b|sound-?alike|backing track|lullaby|8-bit|piano version|string quartet/i;

  const normTitle = (t) => String(t || '').toLowerCase().replace(/[’‘`]/g, "'").replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/\s+-\s+.*$/, '').replace(/[^\p{L}\p{N}' ]/gu, ' ').replace(/\s+/g, ' ').trim();
  const cleanAlbum = (a) => String(a || '').replace(/\s+-\s+(Single|EP)$/i, '');
  // Text from a string or a number only: an object from a crafted file could make String() throw.
  const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');

  function albumType(t, kind) {
    const a = str(t.collectionName);
    if (/\s-\sSingle$/i.test(a)) return 'Single';
    if (/\s-\sEP$/i.test(a)) return 'EP';
    if (/various artists/i.test(str(t.collectionArtistName)) || COMPILATION.test(a)) return 'Compilation';
    if (/soundtrack|original motion picture|\bost\b/i.test(a)) return 'Soundtrack';
    if (kind === 'Live' || /\blive\b/i.test(a)) return 'Live album';
    return 'Album';
  }

  // Covers and links are kept only when they are Apple's own https addresses.
  const coverOf = (u) => (/^https:\/\/[a-z0-9.-]+\.mzstatic\.com\/[^\s"'<>]+$/i.test(str(u)) ? str(u).replace(/\/\d+x\d+bb\./, '/300x300bb.') : '');
  const linkOf = (u) => (/^https:\/\/(music|itunes)\.apple\.com\/[^\s"'<>]+$/i.test(str(u)) ? str(u) : '');

  function toVersion(t, order) {
    const name = str(t.trackName);
    let kind = 'Studio';
    let kindRank = 0;
    for (const [k, rank, re] of KINDS) if (re.test(name)) { kind = k; kindRank = rank; break; }
    if (kind === 'Studio' && /\blive\b|\bunplugged\b/i.test(str(t.collectionName))) { kind = 'Live'; kindRank = 3; }
    const type = albumType(t, kind);
    const date = str(t.releaseDate);
    return {
      id: /^\d{1,20}$/.test(str(t.trackId)) ? str(t.trackId) : '',
      title: name,
      artist: str(t.artistName) || 'Unknown artist',
      artistId: str(t.artistId || t.artistName),
      length: Math.max(0, Math.round(Number(t.trackTimeMillis) || 0)),
      year: /^\d{4}/.test(date) ? date.slice(0, 4) : '',
      date,
      kind,
      kindRank,
      order,
      soundalike: SOUNDALIKE.test(`${str(t.artistName)} ${name} ${str(t.collectionName)}`),
      cover: coverOf(t.artworkUrl100),
      link: linkOf(t.trackViewUrl),
      release: { title: cleanAlbum(t.collectionName), type, year: /^\d{4}/.test(date) ? date.slice(0, 4) : '' },
      // How original the album is: a first album beats a deluxe reissue, which beats a compilation.
      albumRank: type === 'Compilation' ? 3 : type === 'Soundtrack' ? 2 : REISSUE.test(str(t.collectionName)) ? 1 : 0,
    };
  }

  // One row per song (title without version bits + Apple's artist), in Apple's order (it puts the
  // best-known first), sound-alikes pushed down. Versions: kind, then the most original album, then oldest.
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

  // What a memory keeps for a picked version (app.js adds the AllMyLife id).
  function record(v, g) {
    const r = {
      title: (g ? g.title : v.title).slice(0, 200),
      artist: v.artist.slice(0, 200),
      album: v.release.title.slice(0, 200),
      year: v.year,
      length: v.length,
      kind: v.kind,
      ids: { apple: v.id, isrc: '', musicbrainz: '' },
    };
    if (v.title !== r.title) r.versionTitle = v.title.slice(0, 200);
    if (v.cover) r.cover = v.cover;
    if (v.link) r.link = v.link;
    return r;
  }
  function byHand(title, artist) {
    return { title: title.slice(0, 200), artist: artist.slice(0, 200), album: '', year: '', length: 0, kind: 'Studio', ids: { apple: '', isrc: '', musicbrainz: '' }, byHand: true };
  }
  // The same song: the same Apple track, or (added by hand) the same title and artist.
  const sameSong = (a, b) =>
    !!a && !!b && ((a.ids && a.ids.apple && b.ids && a.ids.apple === b.ids.apple) || (!(a.ids && a.ids.apple) && !(b.ids && b.ids.apple) && a.title.toLowerCase() === b.title.toLowerCase() && a.artist.toLowerCase() === b.artist.toLowerCase()));

  // ── Checking a saved song (normalize in app.js) ────────────────────────
  const ISRC_OK = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/;
  const MBID_OK = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const textOf = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  // Known fields are checked; IDs for players added later (youtube, spotify…) are kept as short text.
  function clean(s) {
    const ids = s.ids && typeof s.ids === 'object' && !Array.isArray(s.ids) ? s.ids : {};
    const outIds = {
      apple: /^\d{1,20}$/.test(str(ids.apple)) ? str(ids.apple) : '',
      isrc: ISRC_OK.test(str(ids.isrc)) ? str(ids.isrc) : '',
      musicbrainz: MBID_OK.test(str(ids.musicbrainz)) ? str(ids.musicbrainz) : '',
    };
    for (const [k, v] of Object.entries(ids)) {
      if (!(k in outIds) && /^[a-z][a-z0-9]{0,19}$/.test(k) && typeof v === 'string' && v.length <= 200) outIds[k] = v;
    }
    const out = {
      title: textOf(s.title, 200).trim() || 'Untitled song',
      artist: textOf(s.artist, 200),
      album: textOf(s.album, 200),
      year: /^\d{4}$/.test(str(s.year)) ? str(s.year) : '',
      length: Math.round(Math.min(36e6, Math.max(0, Number(str(s.length)) || 0))),
      kind: /^[A-Za-z][A-Za-z ]{0,19}$/.test(str(s.kind)) ? str(s.kind) : 'Studio',
      ids: outIds,
    };
    const vt = textOf(s.versionTitle, 200);
    if (vt && vt !== out.title) out.versionTitle = vt;
    if (coverOf(s.cover)) out.cover = str(s.cover);
    if (linkOf(s.link)) out.link = str(s.link);
    if (s.byHand === true) out.byHand = true;
    if (/^\d{4}-\d\d-\d\d$/.test(str(s.idsChecked))) out.idsChecked = str(s.idsChecked);
    return out;
  }

  // ── The ISRC and MusicBrainz ID ───────────────────────────────────────
  async function findIds(song) {
    // `kind` (Live, Acoustic…): a live or acoustic version is matched to such a recording, not the studio one.
    const q = new URLSearchParams({ title: song.title, artist: song.artist, album: song.album || '', length: String(song.length || 0), kind: song.kind || '' });
    let res;
    try {
      res = await fetch(`/api/songs/ids?${q}`);
    } catch {
      throw fail('network');
    }
    let data = null;
    try { data = await res.json(); } catch {}
    if (res.status === 503) throw fail('busy');
    if (!res.ok || !data) throw fail(data && data.error === 'network' ? 'network' : 'server');
    return { isrc: ISRC_OK.test(str(data.isrc)) ? data.isrc : '', musicbrainz: MBID_OK.test(str(data.musicbrainz)) ? data.musicbrainz : '' };
  }

  // ── Words ──────────────────────────────────────────────────────────────
  const fmtLen = (ms) => {
    if (!ms) return '';
    const s = Math.round(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  function failText(err) {
    return {
      busy: 'Apple’s song search isn’t answering right now.',
      slow: 'That’s a lot of searches in a short time. Wait a minute, then try again.',
      offline: 'You’re offline. Connect to the internet to search for songs.',
      network: 'Couldn’t reach Apple’s song search. Check your internet connection.',
      server: 'Apple’s song search couldn’t run this search.',
    }[err && err.kind] || 'Couldn’t search for songs.';
  }
  const waitText = (s, left) => (s.kind === 'slow' ? `Searching a lot in a short time. Searching again in ${left} s…` : `Apple’s song search is busy. Trying again in ${left} s…`);
  // The kind is worth saying unless it's the usual studio recording.
  const kindNote = (k) => (k && k !== 'Studio' && k !== 'Remastered' ? k : '');
  const NOTE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5.5l11-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/></svg>';

  const api = { search, group, record, byHand, sameSong, clean, findIds, coverOf, linkOf, fmtLen, failText, waitText, kindNote, country, KIND_NAMES, NOTE, _cache: cache };
  if (typeof window !== 'undefined') window.LLSongs = api;
  if (typeof module === 'object' && module.exports) module.exports = api; // the tests read it in Node too
})();
