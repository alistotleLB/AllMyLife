#!/usr/bin/env node
/*
 * The matching test behind public/listfilms.js: 840 lines of movies and series with an answer key (written by
 * Codex, real titles with the mess people type), looked up on the real TMDB. Run it before and after changing a
 * rule: an automatic match that is wrong is worse than a question.
 *
 *   node tools/match-films.cjs [mixed,movie,series] [what to list: wrong,loose,askMiss,none,ok,askHas]
 *
 * It needs your own TMDB key in TMDB_KEY (never printed or kept). Every answer is kept in the file named by
 * MATCH_ANSWERS (default: the system's temp folder), so a second run asks for hardly anything; with every answer
 * there it needs no key. Lists: tools/match-films/*.tsv, as LINE, KIND (movie, series, none), TITLE, YEAR.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const F = require('../public/listfilms.js');
const { fullKey } = require('../public/listimport.js');

const FILE = process.env.MATCH_ANSWERS || path.join(os.tmpdir(), 'allmylife-match-films.json');
const kept = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {};
const save = () => fs.writeFileSync(FILE, JSON.stringify(kept));
const KEY = process.env.TMDB_KEY || '';
let live = 0;

// Each question once, at most 10 on their way together.
const going = new Map();
const line = [];
let free = 10;
async function ask(p) {
  if (!KEY) throw new Error('an answer is missing: set TMDB_KEY to your TMDB key');
  if (free) free--;
  else await new Promise((r) => line.push(r));
  try {
    for (let n = 0; n < 5; n++) {
      const bearer = KEY.length > 60;
      const r = await fetch(`https://api.themoviedb.org/3${p}${bearer ? '' : `&api_key=${KEY}`}`, { headers: bearer ? { Authorization: `Bearer ${KEY}` } : {} }).catch(() => null);
      if (r && r.status === 401) throw new Error('TMDB did not accept the key');
      if (r && r.ok) {
        live++;
        return (kept[p] = slim(await r.json()));
      }
      await new Promise((x) => setTimeout(x, 1500));
    }
    throw new Error('TMDB did not answer');
  } finally {
    going.delete(p);
    const next = line.shift();
    if (next) next();
    else free++;
  }
}
const get = (p) => {
  if (kept[p]) return Promise.resolve(kept[p]);
  if (!going.has(p)) going.set(p, ask(p));
  return going.get(p);
};
const one = (t) => ({ id: t.id, title: t.title || t.name, original: t.original_title || t.original_name, date: t.release_date || t.first_air_date || '', votes: t.vote_count || 0 });
const slim = (d) => (Array.isArray(d.results) && d.results.some((x) => 'vote_count' in x) ? { results: d.results.map(one) } : { results: [], alt: (d.titles || d.results || []).map((x) => x.title) });
const asGame = (kind) => (t) => ({ id: `${kind}:${t.id}`, kind, title: t.title, original: t.original, year: t.date.slice(0, 4), added: t.votes });
const at = (kind) => (kind === 'movie' ? 'movie' : 'tv');
let known = null;
const api = {
  search: async (kind, q, year) => (await get(`/search/${at(kind)}?query=${encodeURIComponent(q)}&include_adult=false&page=1&language=en-US${year ? `&${kind === 'movie' ? 'primary_release_year' : 'first_air_date_year'}=${year}` : ''}`)).results.map(asGame(kind)),
  alts: async (g) => (await get(`/${at(g.kind)}/${g.id.split(':')[1]}/alternative_titles?`)).alt || [],
  known: () => known || (known = Promise.all(['movie', 'series'].flatMap((kind) => [['discover', kind === 'movie' ? 150 : 100], ['top_rated', 25]].flatMap(([list, n]) => Array.from({ length: n }, async (_, i) => (await get(list === 'discover' ? `/discover/${at(kind)}?sort_by=vote_count.desc&include_adult=false&language=en-US&page=${i + 1}` : `/${at(kind)}/top_rated?language=en-US&page=${i + 1}`)).results.map(asGame(kind)))))).then((all) => [...new Map(all.flat().map((g) => [g.id, g])).values()])),
};

async function run(file, mode) {
  const rows = fs.readFileSync(path.join(__dirname, 'match-films', file), 'utf8').split(/\r?\n/).filter((x) => x.trim()).map((x) => x.split('\t')).map(([text, kind, title = '', year = '']) => ({ text, kind, title, year })).filter((r) => mode === 'mixed' || r.kind === mode);
  // Marked by the very name in the answer key (case, marks and signs aside), not by the app's own loose comparison: what
  // only that one calls the same ("Heat" and "Heat: Part Two") is listed as `loose`, for a person to look at.
  const right = async (r, g, only = false) => {
    if (g.kind !== r.kind || Math.abs(g.year - r.year) > 1) return false;
    const names = [g.title, g.original, ...(await api.alts(g))].filter(Boolean);
    return names.some((a) => fullKey(a) === fullKey(r.title)) || (!only && names.some((a) => F.like(r.title, a)));
  };
  const out = { ok: [], loose: [], wrong: [], askHas: [], askMiss: [], none: [], notTitles: [] };
  let next = 0;
  await Promise.all(Array.from({ length: 12 }, async () => {
    while (next < rows.length) {
      const r = rows[next++];
      const item = F.parse(r.text).titles[0];
      const d = (r.d = item ? await F.find({ ...item, n: 1 }, mode === 'mixed' ? ['movie', 'series'] : [mode], api) : { st: 'none' });
      if (d.st === 'ok') ((await right(r, d.pick, true)) ? out.ok : (await right(r, d.pick)) ? out.loose : out.wrong).push(r);
      else if (d.st === 'ask') ((await Promise.all(d.opts.map((g) => right(r, g)))).some(Boolean) ? out.askHas : out.askMiss).push(r);
      else (r.kind === 'none' ? out.notTitles : out.none).push(r);
    }
  }));
  return out;
}

(async () => {
  const [modes = 'mixed,movie,series', list = 'wrong,loose,askMiss,none'] = process.argv.slice(2);
  const show = (g) => `${g.title} (${g.kind} ${g.year}, ${g.added} votes)`;
  const jobs = ['ordinary.tsv', 'messy.tsv'].flatMap((f) => modes.split(',').map((m) => ({ f, m, out: run(f, m) })));
  for (const { f, m, out } of jobs) {
    const o = await out;
    console.log(`\n${f}, ${m}: ${o.ok.length} right, ${o.loose.length} to look at (another wording), ${o.wrong.length} WRONG, ${o.askHas.length + o.askMiss.length} questions (${o.askMiss.length} without the right one), ${o.none.length} not found, ${o.notTitles.length} that are no titles`);
    for (const k of list.split(',')) for (const r of o[k] || []) console.log(`  ${k}: ${r.text} | meant ${r.title || 'nothing'} ${r.year} | ${r.d.why || ''} ${(r.d.pick ? [r.d.pick] : r.d.opts || []).map(show).join(' · ')}`);
  }
  console.log(`\nAsked TMDB ${live} times.`);
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
}).finally(save);
