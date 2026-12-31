/* AllMyLife: movies, series and games in memories (window.LLTitles).
 * Searches TMDB (movies and series) and RAWG (games) through AllMyLife's own server (/api/titles/search),
 * with each person's own free keys, which the server keeps (/api/titles/keys) and the page never sees.
 * Turns a picked result into what a memory saves: AllMyLife's own facts (kind, title, year, who made it,
 * length, seasons or platforms) and a list of IDs (`ids.tmdb`, `ids.rawg`, `ids.imdb`).
 * Covers are TMDB's and RAWG's addresses, shown while online only, never copied.
 * Nothing here touches the timeline; app.js does that. docs/mockups/library/plan.md has the choices. */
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
  const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;
  const lang = () => {
    const l = (typeof navigator !== 'undefined' && navigator.language) || '';
    return /^[a-z]{2}-[A-Z]{2}$/.test(l) ? l : /^[a-z]{2}$/.test(l) ? l : 'en-US';
  };

  async function getJson(url, opts = {}) {
    let res;
    try {
      res = await fetch(url, opts);
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      throw fail(offline() ? 'offline' : 'network');
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      if (opts.signal && opts.signal.aborted) throw new DOMException('Stopped', 'AbortError');
    }
    return { res, data };
  }

  // ── Searching ──────────────────────────────────────────────────────────
  // One search asks both services. A service without a key is in `missing`; one that failed is in
  // `failed` (key, busy, network, server) while the other's results still show.
  const cache = new Map();
  // `only`: 'tmdb' or 'rawg' asks that service alone. `kind`, with only 'tmdb': 'movie' or 'tv' asks
  // TMDB for movies or series alone (the form's Movies and Series tabs), not for everything at once.
  async function search(text, { signal, onStatus, only, kind } = {}) {
    const q = String(text || '').trim().replace(/\s+/g, ' ');
    const one = only === 'tmdb' || only === 'rawg' ? only : '';
    const of = one === 'tmdb' && (kind === 'movie' || kind === 'tv') ? kind : '';
    const key = `${one}|${of}|${q.toLowerCase()}`;
    if (cache.has(key)) return cache.get(key);
    let slow = 0;
    for (;;) {
      const { res, data } = await getJson(`/api/titles/search?lang=${lang()}${one ? `&only=${one}` : ''}${of ? `&kind=${of}` : ''}&term=${encodeURIComponent(q)}`, { signal });
      if (res.status === 429) {
        if (slow >= 2) throw fail('slow');
        const ms = Math.min(61000, Math.max(500, Number(data && data.retryIn) || 5000));
        slow++;
        if (onStatus) onStatus({ kind: 'slow', retryIn: ms });
        await wait(ms, signal);
        continue;
      }
      if (!res.ok || !data || !Array.isArray(data.movies) || !Array.isArray(data.series) || !Array.isArray(data.games)) throw fail('server');
      const out = { movies: data.movies, series: data.series, games: data.games, missing: Array.isArray(data.missing) ? data.missing : [], failed: data.failed && typeof data.failed === 'object' ? data.failed : {} };
      // Only a full answer is kept: a failed service is asked again next time.
      if (!Object.keys(out.failed).length && !out.missing.length) {
        cache.set(key, out);
        if (cache.size > 60) cache.delete(cache.keys().next().value);
      }
      return out;
    }
  }
  // A movie's or series' details from TMDB (director, length, seasons), or a game's release date from RAWG; null when they can't be had now
  // (the memory then keeps the title, marked `needsDetails`, and app.js asks again later). AllMyLife's own
  // limit (429) or a busy TMDB (503) is waited out once, as a search does.
  // `list`: one of a list of titles: under the list's limit, not the search box's, its synopsis in this computer's language.
  async function details(kind, id, { list = false } = {}) {
    for (let tries = 0; ; tries++) {
      let res;
      let data;
      try {
        ({ res, data } = await getJson(`/api/titles/details?${list ? `list=1&lang=${lang()}&` : ''}kind=${kind}&id=${encodeURIComponent(id)}`));
      } catch {
        return null;
      }
      if (res.ok) return data && typeof data === 'object' && !Array.isArray(data) && !data.missing ? data : null;
      if ((res.status !== 429 && res.status !== 503) || tries >= 1) return null;
      await wait(Math.min(61000, Math.max(500, Number(data && data.retryIn) || 3000)));
    }
  }
  async function keys() {
    const { res, data } = await getJson('/api/titles/keys');
    if (!res.ok || !data) throw fail('server');
    return { tmdb: !!data.tmdb, rawg: !!data.rawg };
  }
  // Saves (or, with an empty key, removes) a key. Throws { kind: 'key' } when the service refuses it.
  async function setKey(service, key) {
    const { res, data } = await getJson('/api/titles/keys', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ service, key }) });
    if (res.ok && data) {
      cache.clear();
      return { tmdb: !!data.tmdb, rawg: !!data.rawg };
    }
    const k = data && data.error;
    throw fail(k === 'key' || k === 'busy' || k === 'network' || k === 'slow' ? k : 'server');
  }

  // ── What a memory saves ────────────────────────────────────────────────
  // A whole day as it is saved ('2018-04-20'), or ''.
  const dayOf = (v) => (typeof v === 'string' && /^(1[89]|2[01])\d\d-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toJSON().startsWith(v) ? v : '');
  // When it came out, as precisely as it is known: the day, else the year, else ''.
  const releaseOf = (t) => (t ? dayOf(t.released) || (/^(1[89]|2[01])\d\d$/.test(str(t.year)) ? str(t.year) : '') : '');
  const KINDS = { movie: 'Movie', series: 'Series', game: 'Game' };
  const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
  const textOf = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const coverOf = (u) => (/^https:\/\/image\.tmdb\.org\/t\/p\/w\d{2,4}\/[A-Za-z0-9_-]+\.(?:jpe?g|png)$/.test(str(u)) || /^https:\/\/media\.rawg\.io\/media\/[^\s"'<>]+$/.test(str(u)) ? str(u) : '');
  // A movie's or series' wide picture from TMDB (the card of one added on its own).
  const backdropOf = (u) => (/^https:\/\/image\.tmdb\.org\/t\/p\/w\d{2,4}\/[A-Za-z0-9_-]+\.(?:jpe?g|png)$/.test(str(u)) ? str(u) : '');
  const castOf = (list) => list.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, 80)).slice(0, 20);
  const synopsisOf = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 1500) : '');
  const linkOf = (u) => (/^https:\/\/(?:www\.themoviedb\.org\/(?:movie|tv)\/\d{1,12}|rawg\.io\/games\/[a-z0-9-]{1,120})$/.test(str(u)) ? str(u) : '');
  const linkFor = (kind, id, slug) => (kind === 'movie' ? `https://www.themoviedb.org/movie/${id}` : kind === 'series' ? `https://www.themoviedb.org/tv/${id}` : slug ? `https://rawg.io/games/${slug}` : '');

  // A search result (plus TMDB's details, when they came) as saved facts. A movie or series without its
  // details yet (`d` left out, or null) is marked `needsDetails`, so they are looked up later.
  function record(r, d) {
    const out = { kind: r.kind, title: textOf(r.title, 200), year: /^\d{4}$/.test(str(r.year)) ? str(r.year) : '', ids: {} };
    if (dayOf(r.released)) out.released = r.released;
    if (r.original) out.original = textOf(r.original, 200);
    if (r.kind === 'game') {
      out.ids.rawg = str(r.id);
      if (Array.isArray(r.platforms) && r.platforms.length) out.platforms = r.platforms.map((p) => textOf(p, 40)).filter(Boolean).slice(0, 12);
    } else {
      out.ids.tmdb = str(r.id);
      if (!d || typeof d !== 'object') {
        out.needsDetails = true;
        d = {};
      }
      if (d.by) out.by = textOf(d.by, 200);
      if (r.kind === 'movie' && d.length) out.length = d.length;
      if (r.kind === 'series') {
        if (d.seasons) out.seasons = d.seasons;
        if (/^\d{4}$/.test(str(d.endYear)) && d.endYear !== out.year) out.endYear = d.endYear;
        if (d.ongoing) out.ongoing = true;
      }
      if (/^tt\d{1,12}$/.test(str(d.imdb))) out.ids.imdb = d.imdb;
      // The synopsis and wide picture: from the search result, else from the details.
      const syn = synopsisOf(r.synopsis) || synopsisOf(d.synopsis);
      if (syn) out.synopsis = syn;
      const back = backdropOf(r.backdrop) || backdropOf(d.backdrop);
      if (back) out.backdrop = back;
      // The main cast, for search only (never shown); an empty list means TMDB was asked.
      if (Array.isArray(d.cast)) out.cast = castOf(d.cast);
    }
    if (coverOf(r.cover)) out.cover = r.cover;
    const link = linkFor(r.kind, r.id, r.slug);
    if (linkOf(link)) out.link = link;
    return out;
  }
  function byHand(title, kind, year) {
    return { kind: KINDS[kind] ? kind : 'movie', title: String(title).trim().slice(0, 200), year: /^\d{4}$/.test(str(year)) ? str(year) : '', ids: {}, byHand: true };
  }
  const norm = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  // One name: small differences in writing aside (capitals, dashes, dots), but “C” is not “C++” and “Airplane” not “Airplane!”.
  const name = (t) => {
    const s = String(t || '').normalize('NFC').toLowerCase().trim();
    return s.replace(/[\s\-–—_'’‘"“”.,:;()[\]/]+/gu, ' ').trim() || s;
  };
  const sameName = (a, b) => name(a) === name(b);
  // The same movie, series or game: the same service ID, or (added by hand) the same kind, title and year.
  function sameTitle(a, b) {
    if (!a || !b || a.kind !== b.kind) return false;
    const ia = a.ids || {};
    const ib = b.ids || {};
    if (ia.tmdb || ib.tmdb) return !!ia.tmdb && ia.tmdb === ib.tmdb;
    // One RAWG entry can stand for several games ("Pokémon Red, Blue, Yellow"): under each name it is a game of its own.
    if (ia.rawg || ib.rawg) return !!ia.rawg && ia.rawg === ib.rawg && (!(a.shared || b.shared) || norm(a.title) === norm(b.title));
    return !!a.byHand && !!b.byHand && sameName(a.title, b.title) && (a.year || '') === (b.year || '');
  }
  // Checks a saved record (from a file): known fields only, each the right shape; app.js keeps the rest.
  function clean(t) {
    const ids = t.ids && typeof t.ids === 'object' && !Array.isArray(t.ids) ? t.ids : {};
    const outIds = {};
    if (/^\d{1,12}$/.test(str(ids.tmdb))) outIds.tmdb = str(ids.tmdb);
    if (/^\d{1,12}$/.test(str(ids.rawg))) outIds.rawg = str(ids.rawg);
    if (/^tt\d{1,12}$/.test(str(ids.imdb))) outIds.imdb = str(ids.imdb);
    for (const [k, v] of Object.entries(ids)) {
      if (!(k in outIds) && !['tmdb', 'rawg', 'imdb'].includes(k) && /^[a-z][a-z0-9]{0,19}$/.test(k) && typeof v === 'string' && v.length <= 200) outIds[k] = v;
    }
    const out = {
      kind: typeof t.kind === 'string' && Object.hasOwn(KINDS, t.kind) ? t.kind : 'movie',
      title: textOf(t.title, 200).trim() || 'Untitled',
      year: /^\d{4}$/.test(str(t.year)) ? str(t.year) : '',
      ids: outIds,
    };
    if (dayOf(t.released)) out.released = t.released;
    const orig = textOf(t.original, 200);
    if (orig && orig !== out.title) out.original = orig;
    if (/^\d{4}$/.test(str(t.endYear))) out.endYear = str(t.endYear);
    if (t.ongoing === true) out.ongoing = true;
    if (textOf(t.by, 200)) out.by = textOf(t.by, 200);
    const num = (v) => (typeof v === 'number' || typeof v === 'string' ? Number(v) || 0 : 0); // never an object (it can't become a number safely)
    const len = Math.round(num(t.length));
    if (len > 0 && len < 2000) out.length = len;
    const seasons = Math.round(num(t.seasons));
    if (seasons > 0 && seasons < 1000) out.seasons = seasons;
    if (Array.isArray(t.platforms)) {
      const p = t.platforms.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.slice(0, 40)).slice(0, 12);
      if (p.length) out.platforms = p;
    }
    if (coverOf(t.cover)) out.cover = str(t.cover);
    if (out.kind !== 'game') {
      if (synopsisOf(t.synopsis)) out.synopsis = synopsisOf(t.synopsis);
      if (backdropOf(t.backdrop)) out.backdrop = str(t.backdrop);
      if (Array.isArray(t.cast)) out.cast = castOf(t.cast);
    }
    if (linkOf(t.link)) out.link = str(t.link);
    if (t.byHand === true) out.byHand = true;
    if (t.shared === true && out.kind === 'game' && outIds.rawg) out.shared = true;
    if (t.needsDetails === true && out.kind !== 'game' && outIds.tmdb && !out.byHand) out.needsDetails = true;
    return out;
  }
  // TMDB's details on a record saved without them (see record): the record with them, and unmarked.
  function withDetails(t, d) {
    const r = record({ kind: t.kind, id: t.ids.tmdb, title: t.title, year: t.year }, d);
    const out = { ...t, ids: { ...t.ids } };
    delete out.needsDetails;
    for (const f of ['by', 'length', 'seasons', 'endYear', 'ongoing', 'cast']) if (r[f] !== undefined) out[f] = r[f];
    for (const f of ['synopsis', 'backdrop']) if (r[f] !== undefined && !out[f]) out[f] = r[f];
    if (r.ids.imdb) out.ids.imdb = r.ids.imdb;
    if (d && dayOf(d.released) && !out.released) out.released = d.released; // one from before 2.10.0
    return out;
  }

  // ── Words ──────────────────────────────────────────────────────────────
  const SHORT = { 'PlayStation 5': 'PS5', 'PlayStation 4': 'PS4', 'PlayStation 3': 'PS3', 'PlayStation 2': 'PS2', 'Nintendo Switch': 'Switch', 'Xbox Series S/X': 'Xbox Series', macOS: 'Mac', 'Classic Macintosh': 'Mac' };
  function platformsText(list) {
    const names = [...new Set((list || []).map((p) => SHORT[p] || p))];
    return names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3}` : names.join(', ');
  }
  const fmtLength = (min) => (min ? (min >= 60 ? `${Math.floor(min / 60)}h${min % 60 ? ` ${min % 60}m` : ''}` : `${min}m`) : '');
  function yearsText(t) {
    if (t.kind !== 'series' || !t.year) return t.year || '';
    if (t.ongoing) return `${t.year}–`;
    return t.endYear && t.endYear !== t.year ? `${t.year}–${t.endYear}` : t.year;
  }
  // The detail line: Movie · 2014 · Paul King · 1h 35m / Series · 2016–2019 · 2 seasons / Game · 2016 · PC, Switch
  function metaParts(t, { kind = true } = {}) {
    return [
      kind ? KINDS[t.kind] : '',
      yearsText(t),
      // The director (by) and the cast are kept for search only, never shown (Ali, 15 Dec 2026).
      t.kind === 'game' ? platformsText(t.platforms) : '',
      t.kind === 'movie' ? fmtLength(t.length) : t.kind === 'series' && t.seasons ? `${t.seasons} ${t.seasons === 1 ? 'season' : 'seasons'}` : '',
      t.byHand ? 'Added by hand' : '',
    ].filter(Boolean);
  }
  const SERVICE = { tmdb: 'TMDB', rawg: 'RAWG' };
  function failText(kind, service) {
    const who = service ? SERVICE[service] : 'The search';
    return {
      key: `${who} didn’t accept your key. Set up the lookup again in Settings.`,
      busy: `${who} isn’t answering right now.`,
      slow: 'That’s a lot of searches in a short time. Wait a minute, then try again.',
      offline: 'You’re offline. Connect to the internet to search.',
      network: `Couldn’t reach ${service ? SERVICE[service] : 'the search'}. Check your internet connection.`,
      server: `${who} couldn’t run this search.`,
    }[kind] || 'Couldn’t search.';
  }
  const waitText = (left) => `Searching a lot in a short time. Searching again in ${left} s…`;

  const api = { lang, search, details, keys, setKey, record, withDetails, byHand, sameTitle, sameName, clean, dayOf, releaseOf, coverOf, backdropOf, linkOf, metaParts, platformsText, fmtLength, yearsText, failText, waitText, KINDS, _cache: cache };
  if (typeof window !== 'undefined') window.LLTitles = api;
  if (typeof module === 'object' && module.exports) module.exports = api; // the tests read it in Node too
})();
