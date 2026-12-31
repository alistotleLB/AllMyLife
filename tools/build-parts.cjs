// Builds public/map/parts.json: which names in public/map/places.json are a part of a bigger city (Alfama is in
// Lisbon), so a search for the city, and Places in the Personal Media Library, find photos taken in any of its parts.
//   node tools/build-parts.cjs                          worked out from the places list alone: near the middle of a
//                                                       much bigger city of the same region (an estimate)
//   node tools/build-parts.cjs <folder with cities1000.txt>   with GeoNames' own mark for "part of a city" (PPLX) and its
//                                                       numbers of people. A place without the mark is still worked out:
//                                                       half of the real ones (Highgate, the districts of Paris) lack it
// { source, parts: { country code: { city: [[name, lat × 100, lon × 100], …] } } }. City '' : a town of its own that has
// the same name as a part of a city not far from it, so the nearest of the two is taken.
'use strict';
const fs = require('fs');
const path = require('path');
const map = path.join(__dirname, '..', 'public', 'map');
const list = JSON.parse(fs.readFileSync(path.join(map, 'places.json'), 'utf8')).places.filter((q) => !q[6]);

// The list is sorted by size but holds no numbers: about how many people live in the place at this rank.
const RANKS = [[0, 24e6], [50, 6e6], [500, 1e6], [1100, 5.2e5], [5000, 1e5], [10000, 5e4], [28000, 1.5e4], [60000, 5e3], [172000, 1e3]];
const about = (rank) => {
  const i = Math.max(1, RANKS.findIndex(([r]) => r >= rank));
  const [[r1, p1], [r2, p2]] = [RANKS[i - 1], RANKS[i]];
  return Math.exp(Math.log(p1) + ((rank - r1) / (r2 - r1)) * (Math.log(p2) - Math.log(p1)));
};
const places = list.map((q, i) => ({ name: q[0], region: q[1], cc: q[2], lat: q[3], lon: q[4], pop: about(i), part: null }));

const src = process.argv[2];
if (src) {
  const marks = new Map(); // name|cc → [{ lat, lon, x: a part of a city, pop }]
  for (const l of fs.readFileSync(path.join(src, 'cities1000.txt'), 'utf8').split('\n')) {
    const r = l.split('\t');
    if (r.length < 15) continue;
    const k = `${r[1]}|${r[8]}`;
    if (!marks.has(k)) marks.set(k, []);
    marks.get(k).push({ lat: r[4] * 100, lon: r[5] * 100, x: r[7] === 'PPLX', pop: +r[14] || 0 });
  }
  for (const p of places) {
    const m = (marks.get(`${p.name}|${p.cc}`) || []).find((x) => Math.abs(x.lat - p.lat) < 2 && Math.abs(x.lon - p.lon) < 2);
    if (m) (p.part = m.x), (p.pop = m.pop || p.pop); // (many say 0: not counted)
  }
}
const known = places.some((p) => p.part != null);

const cell = (a, b) => `${Math.floor(a / 50)},${Math.floor(b / 50)}`;
const gridOf = (list) => {
  const grid = new Map();
  for (const p of list) {
    const k = cell(p.lat, p.lon);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(p);
  }
  return grid;
};
const km = (a, b) => 1.112 * Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 18000));
// Paris ends at its ring road, with towns of their own right outside it.
const TIGHT = { 'Paris|FR': 4.8 };
// The city with the strongest pull: big and near. may(city, km) says whether it can be the one.
function strongest(p, grid, may) {
  let best = null;
  let most = 0;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const c of grid.get(cell(p.lat + i * 50, p.lon + j * 50)) || []) {
    if (c === p || c.cc !== p.cc || c.name === p.name) continue;
    const d = km(p, c);
    if (!may(c, d)) continue;
    const pull = c.pop / (d + 1) ** 2;
    if (pull > most) (most = pull), (best = c);
  }
  return best;
}
const named = (p, c, d) => p.name.startsWith(`${c.name} `) && d < 15; // Paris 18 Buttes-Montmartre
// Not marked: only near the middle of a city of the same region that is 8 times as big.
const big = gridOf(places.filter((p) => !p.part && p.pop >= 1e5));
for (const p of places) if (!p.part) p.city = strongest(p, big, (c, d) => named(p, c, d) || (c.region === p.region && c.pop >= 8 * p.pop && d <= (TIGHT[`${c.name}|${c.cc}`] || Math.min(8, 5.6 * (c.pop / 5.2e5) ** 0.2))));
// Marked: the city it is in may be further away, the bigger the further; of its own region when there is one.
const whole = gridOf(places.filter((p) => !p.part && !p.city && p.pop >= 2e4));
for (const p of places) if (p.part) {
  const near = (km5) => (c, d) => c.pop >= p.pop && (named(p, c, d) || d <= Math.min(30, km5 * (c.pop / 5e5) ** 0.35)); // km5: for half a million people
  p.city = strongest(p, whole, (c, d) => c.region === p.region && near(12)(c, d)) || strongest(p, whole, near(9));
}
// A part of a part (Hornsey, of Archway) is a part of the city: only one step is looked up. A place that is a guess
// doesn't go to a city it is too far from by itself (outside Paris's ring road): then it is a town of its own.
const cityOf = (p) => {
  let c = p.city;
  for (let i = 0; c && c.city && i < 5; i++) c = c.city;
  if (c === p) return null;
  return c && c !== p.city && !p.part && km(p, c) > (TIGHT[`${c.name}|${c.cc}`] || 30) ? null : c;
};
for (const [p, c] of places.map((x) => [x, cityOf(x)])) p.city = c;
const parts = {};
const names = new Map();
let n = 0;
const put = (city, p) => (((parts[p.cc] ||= {})[city] ||= []).push([p.name, p.lat, p.lon]), n++);
for (const p of places) {
  if (!p.city) continue;
  put(p.city.name, p);
  if (!names.has(p.name)) names.set(p.name, []);
  names.get(p.name).push(p);
}
for (const p of places) if (!p.city && (names.get(p.name) || []).some((x) => km(x, p) < 120)) put('', p);
const file = path.join(map, 'parts.json');
fs.writeFileSync(file, JSON.stringify({ source: `GeoNames (CC BY 4.0, geonames.org); parts ${known ? 'without its own mark ' : ''}estimated from size and distance`, parts }));
console.log(`${n} parts of cities, ${Math.round(fs.statSync(file).size / 1024)} KB${known ? '' : ' (estimated)'}`);
