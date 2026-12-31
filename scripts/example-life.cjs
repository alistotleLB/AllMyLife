/*
 * Writes public/example/life.json, the timeline of "Explore an example" (public/example.js), from the made-up life in
 * demo/demo-timeline.json: with the pictures of public/example/, a few made-up titles and songs, and how some people were met.
 * Run it again after a change of the demo: node scripts/example-life.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const d = JSON.parse(fs.readFileSync(path.join(root, 'demo', 'demo-timeline.json'), 'utf8'));
const pics = JSON.parse(fs.readFileSync(path.join(root, 'demo', 'photos', 'index.json'), 'utf8'));
const ev = (id) => d.events.find((e) => e.id === id);
for (const [id, p] of Object.entries(pics)) {
  const file = p.file.replace(/\.jpg$/, '.webp');
  if (!fs.existsSync(path.join(root, 'public', 'example', file))) throw new Error(`no such picture: ${file}`);
  ev(id).photos = [{ id: `ph_${id}`, file, thumb: file, w: 500, h: 500 }];
  ev(id).cover = `ph_${id}`;
}
const layer = (id, name, color, glyph, holds) => ({ id, name, icon: '', glyph, color, kind: 'moment', places: '', size: 32, hidden: false, folded: false, holds });
d.layers.push(layer('l_movies', 'Movies & series', '#b5533c', 'film', 'movie'), layer('l_games', 'Games', '#5b7fbf', 'game', 'game'));
const TITLES = [
  ['movie', 'The Lighthouse Keeper’s Daughter', '1998', '1999-02-12', 4.5], ['movie', 'Paper Boats', '2003', '2004-07-03', 5],
  ['movie', 'Saffron', '2014', '2015-05-09', 3], ['movie', 'The Last Tram', '2019', '2024-05-18', 4],
  ['series', 'Harbour Street', '2011', '2012-10-01', 4, 'completed'], ['series', 'Night Shift at the Museum Café', '2016', '2025-09-03', null, 'watching'],
  ['game', 'Tiny Orchard', '2017', '2018-03-11', 4, 'full'], ['game', 'Deep Signal', '2020', '2020-12-26', 5, 'completed'], ['game', 'Little Rail Planner', '2023', '2025-11-02', null, 'playing'],
];
d.titles = TITLES.map(([kind, title, year], i) => ({ id: `t_${i}`, kind, title, year, ids: {} }));
TITLES.forEach(([kind, title, , start, rating, status], i) => d.events.push({ id: `solo_${i}`, title, start, end: '', notes: '', photos: [], links: [], layerId: kind === 'game' ? 'l_games' : 'l_movies', solo: true, titles: [`t_${i}`], ...(rating ? { rating } : {}), ...(status ? { status } : {}) }));
d.songs = [{ id: 's_0', title: 'Slow River', artist: 'The Paper Lanterns', album: 'Tide Tables', year: '2006', ids: {}, byHand: true }, { id: 's_1', title: 'Lemon Tree Morning', artist: 'Ana & the Tides', album: '', year: '2019', ids: {}, byHand: true }];
ev('e65').songs = ['s_0'];
ev('e75').songs = ['s_1'];
Object.assign(d.people.find((p) => p.name === 'Chidinma'), { rel: 'friend', met: '2001-09', cc: 'NG', country: 'Nigeria', how: 'First week at school. We were put at the same desk and argued about everything.' });
for (const [name, rel] of [['Grandma Adaeze', 'family'], ['Mum (Ngozi)', 'family'], ['Dad (Emeka)', 'family'], ['Tobi (brother)', 'family'], ['Uncle Femi', 'family'], ['Diogo Ferreira', 'partner'], ['Priya Nair', 'friend'], ['Lena Hoffmann', 'coworker']]) d.people.find((p) => p.name === name).rel = rel;
d.settings = { ...d.settings, tourDone: true };
fs.writeFileSync(path.join(root, 'public', 'example', 'life.json'), JSON.stringify(d));
console.log(`${d.events.length} memories`);
