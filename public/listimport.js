/* AllMyLife: reading a plain list of titles and matching it (window.LLList).
 * Turns a text file (one title per line) into titles, and decides which of RAWG's answers a title means:
 * sure (one game), unsure (ask, with the likely ones first) or nothing close. It never guesses quietly.
 * Pure: no page, no network, no timeline (listui.js does those), so the tests run it in Node.
 * The rules come from a test on a real list of 560 games: docs/mockups/title-import/plan.md. */
(function () {
  'use strict';

  const TITLES = 5000; // titles in one list
  const LINE = 200; // characters in one title

  // ── Reading the file ───────────────────────────────────────────────────
  // UTF-8 (with or without its mark), UTF-16 as Notepad's "Unicode" saves it, else Windows' own letters.
  // Throws { kind: 'document' } for a Word, PDF or other file that isn't plain text.
  function decode(buf) {
    const b = new Uint8Array(buf);
    const is = (...x) => x.every((v, i) => b[i] === v);
    const fail = () => { throw Object.assign(new Error('not plain text'), { kind: 'document' }); };
    if (is(0xff, 0xfe)) return new TextDecoder('utf-16le').decode(b);
    if (is(0xfe, 0xff)) return new TextDecoder('utf-16be').decode(b);
    if (is(0x50, 0x4b, 3, 4) || is(0x25, 0x50, 0x44, 0x46) || is(0x7b, 0x5c, 0x72, 0x74, 0x66) || is(0xd0, 0xcf, 0x11, 0xe0)) fail(); // Word or Excel, PDF, rich text, old Word
    if (b.subarray(0, 4096).includes(0)) fail();
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(b);
    } catch {
      return new TextDecoder('windows-1252').decode(b);
    }
  }

  const tidy = (s) => String(s).replace(/\p{Surrogate}/gu, '').replace(/[™®©\u200b\ufeff]/g, '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
  const clip = (s) => String(s).slice(0, LINE).replace(/\p{Surrogate}/gu, ''); // never half an emoji: it can't be searched for
  // { titles: [{ line, year, n }], lines, repeats, cut }. `n`: how often the title is on the list.
  // Bullets go. Numbers in front go only when the whole list is numbered ("13 Sentinels" stays).
  // A year in brackets at the end is the release year, used to choose between versions.
  function parse(text) {
    let rows = String(text || '').split(/\r\n|\r|\n/).map((s) => tidy(s).replace(/^[-*•–—·]\s+/, '')).filter((s) => /[\p{L}\p{N}]/u.test(s));
    const numbered = rows.map((s) => /^(\d{1,4})\s*[.):]\s+(?=\S)/.exec(s));
    if (rows.length > 1 && numbered.every(Boolean) && numbered.every((m, i) => !i || +m[1] === +numbered[i - 1][1] + 1)) rows = rows.map((s, i) => s.slice(numbered[i][0].length));
    const cut = Math.max(0, rows.length - TITLES);
    rows = rows.slice(0, TITLES);
    const seen = new Map();
    for (const raw of rows) {
      const y = /^(.*\S)\s*[([]((?:19|20)\d\d)[)\]]$/.exec(raw);
      const line = clip(y ? y[1] : raw);
      const k = `${line.toLowerCase()}|${y ? y[2] : ''}`;
      if (seen.has(k)) seen.get(k).n++;
      else seen.set(k, { line, year: y ? y[2] : '', n: 1 });
    }
    const titles = [...seen.values()];
    return { titles, lines: rows.length, repeats: titles.filter((t) => t.n > 1).length, cut };
  }

  // ── Comparing names ────────────────────────────────────────────────────
  const ROMAN = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10', xi: '11', xii: '12', xiii: '13', xiv: '14', xv: '15' };
  // Accents go from Latin and Greek letters, and ё is е; elsewhere a mark makes another letter (й, パ) and stays.
  // The optional vowel signs of Arabic and Hebrew go.
  const plain = (s) => tidy(s).replace(/_/g, ' ').normalize('NFKD').replace(/([\p{Script=Latin}\p{Script=Greek}])\p{M}+/gu, '$1').replace(/([еЕ])\u0308/g, '$1').replace(/[\u0591-\u05c7\u064b-\u0652\u0670]/g, '').normalize('NFC').toLowerCase().replace(/&/g, ' and ').replace(/'/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
  const bare = (s) => String(s).replace(/\s*\([^)]*\)\s*$/, ''); // RAWG puts the year, or "itch", after some names
  const words = (s) => (plain(bare(s)) || plain(s)).split(' ').map((w, i) => (i && ROMAN[w]) || w).filter(Boolean);
  const nameKey = (s) => words(s).join(' ');
  const FILL = new Set(['the', 'a', 'an', 'of', 'in', 'for', 'and', 'version', 'game', 'action', 'movie', 'disneys']);
  // As nameKey, but a note such as "(VR)" counts: what is the same entry in the library. A year doesn't (it is kept apart).
  const fullKey = (s) => plain(unyear(s)).split(' ').map((w, i) => (i && ROMAN[w]) || w).join(' ');
  const loose = (s) => words(s).filter((w) => !FILL.has(w)).sort().join(' ');
  // The same name, give or take small words and their order, or the first of a series ("God of War I").
  // With a note in either name ("(VR)"), only when the whole names are the same.
  const alike = (a, b) => (noted(a) || noted(b) ? fullKey(a) === fullKey(b) : likeNames(a, b));
  const likeNames = (a, b) => nameKey(a) === nameKey(b) || `${nameKey(a)} i` === nameKey(b) || (!!loose(a) && loose(a) === loose(b));
  const noNumber = (s) => words(s).filter((w) => !/^\d{1,2}$/.test(w)).join(' ');

  // Other ways to ask for a title that is still unsure: numerals swapped, no punctuation, each side of the colon.
  function variants(title) {
    const s = tidy(title);
    const toDigit = { II: '2', III: '3', IV: '4', V: '5', VI: '6', VII: '7', VIII: '8' };
    const toRoman = { 2: 'II', 3: 'III', 4: 'IV', 5: 'V', 6: 'VI' };
    const swapped = s.replace(/\b(II|III|IV|V|VI|VII|VIII)\b/g, (m) => toDigit[m]);
    const out = [swapped !== s ? swapped : s.replace(/\b[2-6]\b/g, (m) => toRoman[m]), s.replace(/[:\-!&'+.]/g, ' ').replace(/\s+/g, ' ').trim()];
    if (s.includes(': ')) {
      const p = s.split(': ');
      if (p[p.length - 1].length > 6) out.push(p.slice(1).join(' '));
      out.push(p[0]);
    }
    out.push(s.replace(/^(Disney's|Marvel's|Marvel) /i, ''));
    return [...new Set(out)].filter((x) => x.length > 1 && x.toLowerCase() !== s.toLowerCase());
  }

  const unyear = (s) => String(s).replace(/\s*\((?:19|20)\d\d\)\s*$/, '');
  const noted = (s) => bare(unyear(s)) !== unyear(s); // a note in brackets that isn't a year
  const yr = (g) => Number(g.year) || 0;
  // Of the library's games by one name, the one a game from that year is: the same year, else one without a year, else a year off.
  // `wanted`: years another game on the list has exactly, which are kept for that one.
  const closest = (list, year, wanted = []) => list.find((t) => t.year && t.year === year) || list.find((t) => !t.year) || list.find((t) => year && Math.abs(t.year - year) <= 1 && !wanted.includes(t.year));
  const byFame = (a, b) => b.added - a.added;
  // The likeliest first: how much of the title a name holds, then how little else it says, then how known it is.
  function rank(title, all) {
    const T = words(title);
    return all
      .map((g) => {
        const n = words(g.title);
        const hit = T.filter((w) => n.includes(w)).length / T.length;
        return { g, hit, s: hit * 10 + (hit / (1 + Math.max(0, n.length - T.length) * 0.15)) * 3 + Math.log10(g.added + 1) };
      })
      .filter((x) => x.hit >= 0.6 && x.s > 7.5)
      .sort((a, b) => b.s - a.s)
      .map((x) => x.g);
  }

  const OPTIONS = 5;
  const PART = /\(itch\)|\(demo\)|\(beta\)|\b(open|closed) beta\b|\bdemo$/i; // try-outs, not the game
  const whole = (title, games) => games.filter((g) => !PART.test(g.title) || PART.test(title));
  // Which game a title means. `games`: [{ id, title, year, added, … }] from every search for it.
  // { st: 'ok', why, pick } · { st: 'ask', why, opts } · { st: 'none' }
  // why: name, near (the same words), pair (one entry for several, "Pokémon Red, Blue, Yellow"),
  // versions (the same name, other years), known (a much better known game of nearly the same name),
  // twice (listed more than once), similar.
  function decide(item, games) {
    const d = rule(item, games);
    if (d.st !== 'ok') return d;
    // Never quietly against what the line or the game's name itself says: a year, or a note such as "(VR)".
    const g = d.pick;
    const year = item.year && yr(g) && Math.abs(yr(g) - Number(item.year)) > 1;
    const note = (noted(item.line) || noted(g.title)) && plain(item.line) !== plain(g.title);
    return year || note ? { st: 'ask', why: 'similar', opts: [g, ...options(item, games).filter((x) => x.id !== g.id)].slice(0, OPTIONS) } : d;
  }
  function rule(item, games) {
    const title = item.line;
    const all = whole(title, [...new Map(games.map((g) => [g.id, g])).values()]);
    const T = words(title);
    const K = T.join(' ');
    const L = loose(title);
    const ranked = rank(title, all);
    const ask = (why, first) => ({ st: 'ask', why, opts: [...new Set([...first, ...ranked])].slice(0, OPTIONS) });

    let same = [];
    for (const g of all.filter((x) => nameKey(x.title) === K).sort(byFame)) {
      // RAWG holds some games twice: the same name within a year is one game. Without a year, only when
      // neither name says which it is ("Deadlock" and "Deadlock (Valve)" are two).
      if (!same.some((x) => (yr(g) && yr(x) ? Math.abs(yr(g) - yr(x)) <= 1 : !/\(/.test(g.title + x.title)))) same.push(g);
    }
    const near = all.filter((g) => nameKey(g.title) !== K && L && loose(g.title) === L).sort(byFame);
    const first = all.filter((g) => nameKey(g.title) === `${K} i`); // "God of War I"
    // One entry for several games, "Pokémon Red, Blue, Yellow": never for a single word, a title that has "and"
    // itself, or one that adds a number ("Max and Moe 2" for "Max Moe"; a lone X or V is one only at the end, not in "Pokémon X, Y").
    const numbers = (g) => plain(bare(g.title)).split(' ').map((w, i, all) => (ROMAN[w] && (w.length > 1 || i === all.length - 1) ? ROMAN[w] : w)).filter((w) => /^\d+$/.test(w));
    const shared = (g) => /, | and /.test(g.title) && g.added >= 100 && numbers(g).every((w) => T.includes(w)) && T.every((w) => words(g.title).includes(w)) && words(g.title).length <= T.length + 3 && words(g.title)[0] === T[0];
    const pair = T.length < 2 || T.includes('and') ? [] : all.filter(shared).sort(byFame);
    const pairOne = () => (pair.length === 1 || pair[0].added >= 5 * pair[1].added ? { st: 'ok', why: 'pair', pick: pair[0] } : ask('versions', pair));

    if (item.year) {
      const y = [...all.filter((g) => nameKey(g.title) === K), ...near, ...first].filter((g) => Math.abs(yr(g) - Number(item.year)) <= 1).sort((a, b) => Math.abs(yr(a) - item.year) - Math.abs(yr(b) - item.year) || byFame(a, b));
      if (y.length) return { st: 'ok', why: 'name', pick: y[0] };
      const p = pair.filter((g) => Math.abs(yr(g) - Number(item.year)) <= 1).sort((a, b) => Math.abs(yr(a) - item.year) - Math.abs(yr(b) - item.year) || byFame(a, b));
      if (p.length && !same.length) return { st: 'ok', why: 'pair', pick: p[0] };
      if (same.length) return ask('versions', same);
    }
    if (item.n > 1 && same.length) {
      const two = ask('twice', [...same.filter((g) => g.added >= 5).slice(0, 3), ...first, ...near.slice(0, 2)]);
      if (two.opts.length > 1) return two; // only one game by that name: the line was simply there twice
    }
    if (same.length) {
      const top = same[0];
      const rivals = [...same.slice(1), ...first].filter((g) => g.added >= 8 && g.added * 25 >= top.added);
      if (rivals.length) return ask('versions', [top, ...rivals]);
      if (pair.length && pair[0].added >= 20 * top.added) return pairOne();
      const known = all.filter((g) => g !== top && g.added >= 20 * (top.added + 1) && ((!/\d/.test(K) && noNumber(g.title) === noNumber(title)) || (nameKey(g.title).startsWith(`${K} `) && !/^\d+$/.test(words(g.title)[T.length])))).sort(byFame);
      if (known.length) return ask('known', [...known.slice(0, 2), top]);
      return { st: 'ok', why: 'name', pick: top };
    }
    if (pair.length) return pairOne();
    if (near.length === 1 || (near.length && near[0].added >= 10 * (near[1].added || 1))) return { st: 'ok', why: 'near', pick: near[0] };
    if (near.length) return ask('versions', near);
    // Only names that hold the whole title, or nearly, are worth asking about; anything else is "not found".
    const close = ranked.filter((g) => {
      const n = words(g.title);
      const miss = T.filter((w) => !n.includes(w) && !FILL.has(w));
      if (!miss.length || (T.length >= 4 && miss.length === 1 && !/^\d+$/.test(miss[0]))) return true;
      return n.length >= 2 && n.length === T.length - 1 && n[0] === T[0] && n.every((w) => T.includes(w)); // "Rayman: Revolution" for "Rayman 2: Revolution"
    });
    if (close.length) return { st: 'ask', why: 'similar', opts: close.slice(0, OPTIONS) };
    return { st: 'none' };
  }
  // Other games a title could mean, for changing one that is settled.
  const options = (item, games) => rank(item.line, whole(item.line, games)).slice(0, OPTIONS);
  // Worth more searches: not settled by its name, or settled on a game hardly anyone has.
  const doubtful = (d) => d.st !== 'ok' || d.why !== 'name' || d.pick.added < 15;

  // What the game is called in the library: your own words when they mean the same (unless they are all
  // small letters or all capitals), or for a shared entry; else the service's name without its "(2008)".
  function titleFor(line, g, why) {
    const mine = tidy(line);
    const shout = mine === mine.toLowerCase() || (mine === mine.toUpperCase() && /\p{L}{4}/u.test(mine) && mine !== tidy(bare(g.title)));
    if (why === 'pair' || (nameKey(mine) === nameKey(g.title) && !shout)) return mine;
    return tidy(bare(g.title)) || mine;
  }

  const api = { decode, parse, tidy, clip, nameKey, fullKey, alike, closest, bare, unyear, variants, decide, options, doubtful, titleFor, TITLES };
  if (typeof window !== 'undefined') window.LLList = api;
  if (typeof module === 'object' && module.exports) module.exports = api; // the tests read it in Node too
})();
