/* AllMyLife: which movie or series a line of a list means (window.LLFilms).
 * The counterpart, for TMDB, of the games' rules in listimport.js, which reads the file and compares names for both.
 * find() asks for what it needs through `api` (listui.js gives it the network, the tests a stand-in) and ends as
 * { st: 'ok', why, pick } · { st: 'ask', why, opts } · { st: 'none' }. It never guesses quietly.
 * Tuned on 840 lines with an answer key: docs/mockups/title-import/plan.md, "Movies and series". Change a rule only
 * with that test at hand (tools/match-films.cjs): a wrong silent match is worse than a question. */
(function () {
  'use strict';

  const L = typeof module === 'object' && module.exports ? require('./listimport.js') : window.LLList;

  const NUM = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12' };
  const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  const FILL = new Set(['the', 'a', 'an', 'and', 'part', 'vol', 'volume', 'chapter']);
  // A name as words to compare: "Part II", "part two" and "2" all say 2.
  const words = (s) => {
    const out = [];
    for (const w of L.fullKey(L.tidy(s).replace(/·/g, '-')).split(' ').filter(Boolean)) {
      const last = out[out.length - 1];
      if (NUM[w] && +NUM[w] < 10 && last && last.tens) out[out.length - 1] = { w: String(last.tens + +NUM[w]) };
      else out.push(TENS[w] ? { w: String(TENS[w]), tens: TENS[w] } : { w: NUM[w] || w });
    }
    return out.map((x) => x.w);
  };
  const squash = (s) => words(s).join('');
  const loose = (s) => words(s).filter((w) => !FILL.has(w)).sort().join(' ');
  // How alike two names are: 2 the same, 1 the same but for small words and their order, 0 not.
  const like = (a, b) => { const x = squash(a); return !x || !b ? 0 : x === squash(b) ? 2 : loose(a) && loose(a) === loose(b) ? 1 : 0; };
  const nums = (s) => words(s).filter((w) => /^\d+$/.test(w)).sort().join();

  // ── What a line says ───────────────────────────────────────────────────
  // A heading in the list says what comes under it: "Movies:", "TV series 2019". null: not a heading.
  const HEADING = /^#*\s*(?:my |all )?(?:favou?rite )?(movies|films|series|shows|tv ?shows|tv ?series|documentaries|cartoons)(?: list| to watch| watched| seen| (?:i|we)(?:'ve)? (?:watched|seen|saw))?(?: \(?(?:19|20)\d\d\)?)?(?: \(\d+\))?\s*:?$/i;
  const heading = (row) => {
    const m = HEADING.exec(L.tidy(row));
    return !m ? null : /^(movies|films)$/i.test(m[1]) ? 'movie' : /series|shows/i.test(m[1]) ? 'series' : '';
  };
  const parse = (text) => L.parse(text, { heading });

  // Notes that say nothing about which one is meant; any other note is asked about ("Avatar (cartoon)").
  const HARMLESS = /^(re-?watch(ed)?|watched|seen|loved?( it)?|great|good|ok|meh|bad|boring|favou?rite|again|finished|unfinished|dnf|netflix|hbo( max)?|max|hulu|disney ?(\+|plus)|prime( video)?|amazon( prime)?|apple ?tv ?(\+|plus)?|shahid|bbc|cinema|dvd|blu-?ray|imax|3d|sub(bed|titles)?|dub(bed)?|director'?s cut|extended( cut| edition)?|final cut|uncut|with .+|.*\d\/(10|5)|\d{1,3} ?%|[★☆*]+)[!. ]*$/i;
  const KIND = { movie: /^(the )?(movie|film)$/i, series: /^(the )?((tv|mini)[- ]?)?(series|show|tv)$|^(miniseries|anime|tv)$/i };
  const SEASON = /[\s,:(\-–—]*\b(?:s\d{1,2}(?:\s?e\d{1,3})?(?:\s*[-–&]\s*s?\d{1,2})?|(?:seasons?|series|saison|temporada|staffel)\s*\d{1,2}(?:\s*(?:[-–&,]|to|and)\s*\d{1,2})*|all seasons|complete series)\b\)?\s*$/i;
  const N = '(?:\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|last|final)';
  const SEASON2 = new RegExp(`^(.*\\S)[\\s,:(–-]+(?:(?:seasons?|series|saison|staffel)\\s+${N}|${N}\\s+seasons?|s\\d{1,2}(?:\\s?e\\d{1,3})?)\\b.*$`, 'i');
  const SEASON1 = new RegExp(`^(?:the )?(?:(?:season|saison)\\s+${N}|${N}\\s+season|s\\d{1,2})\\s+(?:of\\s+)?(.+)$`, 'i');
  const BEFORE = /^(?:just |re-?)?(?:watched|finished|saw|seen|watching|started|rewatched|half of|loved|currently)[\s:]+(.+)$/i;
  const AFTER = /^(.+?\S)\s+((?:(?:was |so |very |really |pretty )*(?:great|good|amazing|boring|bad|awful|fantastic|brilliant|excellent|meh|ok|fun|funny|sad|scary|masterpiece|favou?rite)|loved (?:it|this)|hated it|re-?watch(?:ed)?|again|half of it|didn'?t finish|not finished)[!. ]*)$/i;
  const REST = /^(.+?\S)\s+((?:with|at|in|on|from|w\/)\s.+)$/i;
  // The ways to read a line, from the line itself to less and less of what may not be the title:
  // [{ t, year, kind, note }]. "The Crown S02 - loved it" → itself, "The Crown S02", "The Crown" (a series).
  function read(line, year) {
    const out = [];
    const add = (r) => { if (r.t && /[\p{L}\p{N}]/u.test(r.t) && !out.some((o) => o.t.toLowerCase() === r.t.toLowerCase() && o.year === r.year)) out.push(r); };
    const cur = { t: L.tidy(line), year: year || '', kind: '', note: '' };
    add({ ...cur });
    for (let k = 0; k < 6; k++) {
      const was = cur.t;
      let m;
      if ((m = /^(.*\S)\s*[([]((?:19|20)\d\d)[)\]]$/.exec(cur.t))) { cur.t = m[1]; cur.year = cur.year || m[2]; }
      else if ((m = SEASON.exec(cur.t)) && m.index > 0) { cur.t = cur.t.slice(0, m.index).trim(); cur.kind = 'series'; }
      else if ((m = /^(.*\S)\s*[([]([^()[\]]*)[)\]]$/.exec(cur.t)) || (m = /^(.*?\S)\s+[-–—]+\s+(.+)$/.exec(cur.t)) || (m = /^(.*\S)()\s*[,;:\-–—]+$/.exec(cur.t))) {
        const n = m[2].trim(); cur.t = m[1];
        if (KIND.movie.test(n)) cur.kind = 'movie'; else if (KIND.series.test(n)) cur.kind = 'series'; else if (n && !HARMLESS.test(n)) cur.note = n;
      } else if ((m = /^(.*\S)[\s,:]+(\d{1,2}(?:[.,]\d)?\s*\/\s*(?:10|5)|[★☆*]{1,10}|\d{1,3}%)$/.exec(cur.t))) cur.t = m[1];
      else if ((m = /^(.*\S)[\s,]+((?:19|20)\d\d)$/.exec(cur.t)) && !cur.year && +m[2] <= new Date().getFullYear() + 2) { cur.t = m[1]; cur.year = m[2]; }
      else if ((m = /^(.+),\s*(the|a|an|le|la|les|el|los|las|il|der|die|das)$/i.exec(cur.t))) cur.t = `${m[2]} ${m[1]}`;
      if (cur.t === was && (m = SEASON2.exec(cur.t))) { cur.t = m[1]; cur.kind = 'series'; }
      if (cur.t === was && (m = SEASON1.exec(cur.t))) { cur.t = m[1]; cur.kind = 'series'; }
      if (cur.t === was && (m = /^(.*\S)[\s,:(-]+\d{1,2}(?:[.,]\d)?\s*\/\s*(?:10|5)\b.*$/.exec(cur.t))) cur.t = m[1];
      // A remark without a dash may be the name's own ("Breaking Bad", "Here We Go Again"): what is left is asked about.
      if (cur.t === was && (m = AFTER.exec(cur.t))) { cur.t = m[1]; cur.note = m[2]; }
      if (cur.t === was && (m = BEFORE.exec(cur.t))) { cur.note = was.slice(0, was.length - m[1].length).trim(); cur.t = m[1]; }
      if (cur.t === was && (m = /^(.+?\S)\s+(?:original |tv |mini ?|the )*(series|show|movie|film)$/i.exec(cur.t))) { cur.t = m[1]; cur.kind = /movie|film/i.test(m[2]) ? 'movie' : 'series'; cur.soft = true; } // "The Truman Show" is a name
      if (cur.t === was && (m = REST.exec(cur.t))) { cur.t = m[1]; cur.note = m[2]; }
      if (cur.t === was) break;
      cur.t = L.tidy(cur.t);
      add({ ...cur });
    }
    return out;
  }
  // 'movie' or 'series' when the line says so, else ''.
  const kindOf = (line) => (read(line, '').find((r) => r.kind && !r.soft) || {}).kind || '';

  // ── Deciding ───────────────────────────────────────────────────────────
  const fame = (a, b) => b.added - a.added;
  const gap = (g, y) => (g.year ? Math.abs(g.year - y) : 99);
  // A part of a longer name: "The Two Towers" in "The Lord of the Rings: The Two Towers".
  const segment = (t, name) => { const p = String(name).split(/:\s+|\s+[-–—]\s+/); return p.length > 1 && p.some((x) => like(t, x) === 2); };
  const holds = (t, name) => { const n = words(name || ''); return words(t).every((w) => n.includes(w)); };
  // One reading against what TMDB gave for it. `alt(g)`: its other names (asked for only when they matter).
  // How well a name fits: 3 the same, 2 small words or their order, 1 a part of it.
  async function decide(r, games, alt, n = 1) {
    const named = games.map((g) => { const l = Math.max(like(r.t, g.title), like(r.t, g.original)); return { g, l: l ? l + 1 : segment(r.t, g.title) ? 1 : 0 }; });
    const top = named.filter((x) => x.l > 1).sort((a, b) => fame(a.g, b.g))[0];
    // Other names ("Marvel's Daredevil" is Daredevil too): of the known ones that came up.
    const look = named.filter((x) => x.l < 2 && x.g.added >= 1 && (!top || (x.g.added * 25 >= top.g.added && (holds(r.t, x.g.title) || x.g.added >= 20 * (top.g.added + 1))))).sort((a, b) => fame(a.g, b.g)).slice(0, 5);
    await Promise.all(look.map(async (x) => { for (const a of await alt(x.g)) { const l = like(r.t, a); if (l) x.l = Math.max(x.l, l + 1); } }));
    const at = (k) => named.filter((x) => x.l === k).map((x) => x.g).sort(fame);
    const [same, near, part] = [at(3), at(2), at(1)];
    const hits = [...same, ...near, ...part];
    const rest = games.filter((g) => !hits.includes(g) && g.added > 0).map((g) => ({ g, s: words(r.t).filter((w) => words(`${g.title} ${g.original || ''}`).includes(w)).length * 2 + Math.log10(g.added + 1) })).sort((a, b) => b.s - a.s).map((x) => x.g);
    const q = (why, first) => ({ st: 'ask', why, opts: [...new Set([...first, ...(hits.length ? rest.filter((g) => holds(r.t, g.title) && g.added >= 100) : rest)])].slice(0, 5) });
    if (!hits.length) {
      const fit = (await Promise.all(rest.slice(0, 8).map(async (g) => (holds(r.t, g.title) || holds(r.t, g.original) || (await alt(g)).some((a) => holds(r.t, a)) ? g : null)))).filter(Boolean);
      return fit.length ? { st: 'ask', why: 'similar', opts: fit.slice(0, 5) } : { st: 'none' };
    }
    const say = (why) => (r.note ? 'note' : why);
    const ok = (why, pick) => (pick.added < (part.includes(pick) ? 500 : 5) ? { ...q('rare', [pick, ...hits.filter((g) => g !== pick)]), rare: true } : r.note ? q('note', [pick, ...hits.filter((g) => g !== pick)]) : { st: 'ok', why, pick });
    // One name, a movie and a series: which one is never guessed from how well known they are.
    const other2 = (g, pick) => g.kind !== pick.kind && g.added >= 8 && !part.includes(g) && !part.includes(pick);
    if (r.year) {
      // The name itself before a part of another one ("Crash" before "Ultimate Fights: Crash"), then the nearest year.
      const y = hits.filter((g) => gap(g, r.year) <= 1).sort((a, b) => part.includes(a) - part.includes(b) || gap(a, r.year) - gap(b, r.year) || fame(a, b));
      if (!y.length) return q(say('year'), hits);
      // Another of that year, or a far better known one a year off ("Parasite (2020)").
      const twin = y.find((g) => g !== y[0] && (gap(g, r.year) === gap(y[0], r.year) ? other2(g, y[0]) || (g.added * 25 >= y[0].added && g.added >= 5) : g.added >= 100 && g.added >= 20 * (y[0].added + 1)));
      const other = hits.filter((g) => !y.includes(g) && g.added >= 100 && g.added >= 20 * (y[0].added + 1)); // "Silo 2024": a season's year
      if (other.length) return q(say('year'), [...other, y[0]]);
      return twin ? q(say('versions'), twin.added > y[0].added ? [twin, ...y] : y) : ok('year', y[0]);
    }
    // The closest name; a looser one only when it is far better known ("dark knight": The Dark Knight).
    let pick = same[0] || near[0] || part[0];
    const looser = [...(same.length ? near : []), ...(same.length || near.length ? part : [])].sort(fame);
    if (looser[0] && looser[0].added >= 20 * (pick.added + 1)) {
      // Never quietly when the line is another one's whole name and only a part of this one's.
      if (part.includes(looser[0])) return q(say('versions'), [looser[0], pick]);
      pick = looser[0];
    }
    const peers = same.includes(pick) ? same : near.includes(pick) ? near : part;
    const rivals = [...peers, ...looser.filter((g) => g.added >= 2 * pick.added)].filter((g) => g !== pick && g.added >= 8 && (other2(g, pick) || g.added * (g.kind === pick.kind ? 25 : 100) >= pick.added));
    if (rivals.length || (n > 1 && peers.length > 1)) return q(say('versions'), [pick, ...new Set(rivals.length ? rivals : peers.slice(1, 3))].sort((a, b) => fame(a, b)));
    // Hardly known, while a well known one nearly has the name ("Birdman").
    const known = rest.filter((g) => g.added >= 20 * (pick.added + 1) && g.added >= 100 && words(g.title).join(' ').startsWith(`${words(r.t).join(' ')} `) && !/^\d+$/.test(words(g.title)[words(r.t).length])).sort(fame);
    if (known.length) return q(say('known'), [...known.slice(0, 2), pick]);
    return ok(same.includes(pick) ? 'name' : near.includes(pick) ? 'near' : 'part', pick);
  }

  // ── Spelling and initials ──────────────────────────────────────────────
  // Letters wrong: 0 for the same; a swap of two counts once. More than `max` is just 99: thousands are compared per line.
  function typos(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return 99;
    let older = [];
    let last = Array.from({ length: b.length + 1 }, (_, j) => j);
    let least = 0; // of the row before: a swap reaches back two rows
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      let low = i;
      for (let j = 1; j <= b.length; j++) {
        let n = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) n = Math.min(n, older[j - 2] + 1);
        row.push(n);
        if (n < low) low = n;
      }
      if (low > max && least > max) return 99;
      [older, last, least] = [last, row, low];
    }
    return last[b.length] > max ? 99 : last[b.length];
  }
  // The best known titles, compared without asking TMDB: spelled a little differently, by their initials, or with
  // some words wrong. { spelled, initials, mixed }, the likeliest first.
  const solid = (s) => squash(s).replace(/^the(?=.{3})/, '');
  let book = null;
  const open = (list) => (book && book.list === list ? book : (book = { list, rows: list.map((g) => {
    const names = [...new Set([g.title, g.original].filter(Boolean))];
    const parts = g.title.split(/:\s+|\s+[-–—]\s+/);
    const initial = (x) => words(x).map((w) => (/^\d+$/.test(w) ? w : w[0])).join('');
    return { g, keys: names.map(solid), nums: nums(g.title), short: parts.length > 1 ? [initial(parts[0]), initial(parts[0].replace(/^the /i, ''))].filter((x) => x.length >= 3) : [], first: words(parts[0]).filter((w) => !FILL.has(w)), w: words(g.title).filter((w) => !FILL.has(w)), ini: new Set([initial(g.title), initial(g.title.replace(/^the /i, '')), ...parts.map(initial), ...parts.map((x) => initial(x.replace(/^the /i, '')))].filter((x) => x.length >= 3)) };
  }) }));
  // More than one letter wrong: never a whole word that is another ("Spiderman NWH" isn't "Spider-Man").
  const wordByWord = (a, b) => a.length === b.length && a.every((w, i) => typos(w, b[i], Math.min(w.length, b[i].length) < 4 ? 1 : 2) < 99);
  const sameWord = (a, b) => (a === b ? 1 : /\d/.test(a + b) ? 0 : a.length >= 5 && b.length >= 4 && typos(a, b, a.length >= 8 ? 2 : 1) < 99 ? 0.9 : a.length >= 3 && b.length > a.length && b.startsWith(a) ? 0.7 : 0);
  function suggest(t, list, ks) {
    const { rows } = open(list);
    const a = solid(t);
    const room = a.length >= 12 ? 3 : a.length >= 6 ? 2 : a.length >= 4 ? 1 : 0;
    const n = nums(t);
    const T = words(t).filter((w) => !FILL.has(w));
    const size = (x) => x.reduce((k, w) => k + Math.min(8, w.length), 0);
    const out = { spelled: [], initials: [], mixed: [] };
    for (const x of rows) {
      if (!ks.includes(x.g.kind)) continue;
      let d = 99;
      if (room && x.nums === n) for (const k of x.keys) if (k) d = Math.min(d, typos(a, k, room));
      if (d <= room) { out.spelled.push({ g: x.g, d }); continue; }
      if (T.length === 1 && /^\p{L}{3,7}$/u.test(t.trim()) && x.ini.has(t.trim().toLowerCase())) { out.initials.push({ g: x.g }); continue; }
      if (T.length < 2 || !x.w.length) continue;
      let hit = 0;
      let full = size(T);
      const left = [...x.w];
      for (const w of T) {
        if (x.short.includes(w) && x.first.every((v) => left.includes(v))) { // "LOTR" for the first part of the name
          for (const v of x.first) { left.splice(left.indexOf(v), 1); hit += Math.min(8, v.length); }
          full += size(x.first) - Math.min(8, w.length);
          continue;
        }
        let b = 0, at = -1;
        left.forEach((v, i) => { const s = sameWord(w, v); if (s > b) { b = s; at = i; } });
        if (at >= 0) { hit += b * Math.min(8, Math.max(w.length, left[at].length)); left.splice(at, 1); }
      }
      const s = Math.min(1, hit / full) * 0.6 + Math.min(1, hit / size(x.w)) * 0.4;
      if (hit / full >= 0.6 && hit / size(x.w) >= 0.45) out.mixed.push({ g: x.g, s });
    }
    out.spelled.sort((p, q) => p.d - q.d || fame(p.g, q.g));
    out.mixed.sort((p, q) => q.s - p.s || fame(p.g, q.g));
    return { spelled: out.spelled.slice(0, 5), initials: out.initials.slice(0, 3).map((x) => x.g), mixed: out.mixed.slice(0, 4).map((x) => x.g) };
  }

  // ── One line ───────────────────────────────────────────────────────────
  // item: { line, year, n, kind? (from a heading) }; kinds: which to look in, 'movie' and 'series'.
  // api: { search(kind, words, year) → [{ id, kind, title, original, year, added }], alts(one) → its other names,
  // known() → the best known titles, the same shape }.
  async function find(item, kinds, api) {
    if (item.kind) kinds = [item.kind]; // under a heading
    const d = await look(item, kinds, api);
    // "Westworld S01" on a list of movies: the movie of that name is not what the line says.
    const says = kindOf(item.line);
    return d.st === 'ok' && says && !kinds.includes(says) && like(item.line, d.pick.title) < 2 ? { st: 'ask', why: 'note', opts: [d.pick] } : d;
  }
  async function look(item, kinds, api) {
    const all = async (q, year, ks) => (await Promise.all(ks.map((k) => api.search(k, q, year)))).flat();
    let first = null;
    // One way to write a name, looked up and decided. Not sure, or a year off: the year itself is asked for too (the
    // first answer holds only 20).
    const ask = async (r, ks) => {
      let games = await all(r.t, '', ks);
      const d = await decide(r, games, api.alts, item.n);
      if (!r.year || (d.st === 'ok' && d.pick.year === r.year)) return d;
      games = [...new Map([...games, ...await all(r.t, r.year, ks)].map((g) => [g.id, g])).values()];
      return decide(r, games, api.alts, item.n);
    };
    const rs = read(item.line, item.year);
    if (!rs.length) { // no letters or digits ("$"): only the very same name, and asked about
      const same = (await all(item.line, '', kinds)).filter((g) => g.title === item.line || g.original === item.line).sort(fame);
      return same.length ? { st: 'ask', why: 'similar', opts: same.slice(0, 5) } : { st: 'none' };
    }
    for (const r of rs) {
      const ks = r.kind && kinds.length > 1 ? [r.kind] : kinds;
      const d = await ask(r, ks);
      if (d.st === 'ok') return d;
      if (d.st === 'ask' && (!first || (first.why === 'similar' && d.why !== 'similar'))) first = d;
    }
    if (first && first.why !== 'similar' && first.why !== 'note' && !first.rare) return first;
    // Nothing sure: written another way? Numbers as digits, no "part", no punctuation.
    for (const r of rs) {
      const ks = r.kind && kinds.length > 1 ? [r.kind] : kinds;
      const w = words(r.t);
      for (const v of new Set([w.join(' '), w.filter((x) => !['part', 'vol', 'volume', 'chapter'].includes(x)).join(' '), L.tidy(r.t).replace(/[^\p{L}\p{M}\p{N} ]+/gu, '')])) {
        if (!v || v === L.tidy(r.t).toLowerCase() || v === r.t) continue;
        const d = await ask({ ...r, t: v }, ks);
        if (d.st === 'ok') return d;
        if (d.st === 'ask' && (!first || (first.why === 'similar' && d.why !== 'similar'))) first = d;
      }
    }
    const list = await api.known();
    const more = [];
    for (const r of rs) {
      const ks = r.kind && kinds.length > 1 ? [r.kind] : kinds;
      const s = suggest(r.t, list, ks);
      if (s.spelled.length && s.spelled[0].d && !s.initials.length) {
        // The title as it is spelled, decided like any other: "Scarfce" still asks which Scarface.
        const b = s.spelled[0];
        const clear = !s.spelled.some((x) => x !== b && solid(x.g.title) !== solid(b.g.title) && (x.d === b.d || x.g.added >= 20 * b.g.added)) && solid(r.t).length >= 5 && b.d <= (solid(r.t).length >= 12 ? 3 : solid(r.t).length >= 8 ? 2 : 1) && b.g.added >= 100 && (b.d < 2 || wordByWord(words(r.t), words(b.g.title)));
        if (clear && (!first || first.why === 'similar')) {
          const d = await ask({ ...r, t: b.g.title }, ks);
          if (d.st !== 'none') return { ...d, why: 'spelling', means: b.g.title };
        }
      }
      more.push(...s.initials, ...s.spelled.map((x) => x.g), ...((first && first.why === 'similar' && first.opts.filter((g) => holds(r.t, g.title))) || []), ...s.mixed);
    }
    const opts = [...new Map([...(first && first.why === 'note' ? first.opts.slice(0, 2) : []), ...more, ...((first && first.opts) || [])].map((g) => [g.id, g])).values()].slice(0, 5);
    if (first && first.rare && !opts.slice(0, 4).includes(first.opts[0])) opts.splice(4, 1, first.opts[0]);
    // Words after the title that say something else: the longest start that is a known title.
    if (!opts.length) {
      const w = L.tidy(rs[rs.length - 1].t).split(' ');
      for (let n = w.length - 1; n >= Math.max(1, w.length - 5); n--) {
        const t = w.slice(0, n).join(' ');
        if (solid(t).length < 4) break;
        const d = await decide({ ...rs[rs.length - 1], t, note: w.slice(n).join(' ') }, await all(t, '', kinds), api.alts);
        if (d.st === 'ask' && d.why === 'note' && d.opts[0].added >= 100) return d;
      }
    }
    return opts.length ? { st: 'ask', why: first && first.rare ? 'rare' : first && first.why === 'note' ? 'note' : 'close', opts } : { st: 'none' };
  }

  // For a search by hand: the closest names first, then the best known.
  const fit = (q, g) => Math.max(like(q, g.title), like(q, g.original)) * 2 || (holds(q, g.title) ? 1 : 0);
  const sorted = (q, games) => games.map((g) => ({ g, f: fit(q, g) })).sort((a, b) => b.f - a.f || fame(a.g, b.g)).map((x) => x.g);
  // Others a settled line could mean, for changing it.
  const options = (line, games) => {
    const rs = read(line, '');
    const best = (g) => Math.max(0, ...rs.map((r) => fit(r.t, g)));
    return games.filter((g) => g.added > 0 && best(g)).sort((a, b) => best(b) - best(a) || fame(a, b)).slice(0, 5);
  };

  const api = { parse, find, read, kindOf, like, sorted, options };
  if (typeof window !== 'undefined') window.LLFilms = api;
  if (typeof module === 'object' && module.exports) module.exports = api; // the tests read it in Node too
})();
