/* AllMyLife: the town a photo's position is in, for an import (offline, from public/map).
 *
 * The same answer as the page's nearestPlace (app.js): the nearest town within 40 km ("Lisbon, Portugal"),
 * else the country, else the position itself. A grid of 1° squares and a memory per ~1 km spot make
 * thousands of photos take seconds; positions are rounded to that spot first, so the order never matters.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const MAP = path.join(__dirname, '..', 'public', 'map');
let data = null;
function load() {
  if (data) return data;
  const p = JSON.parse(fs.readFileSync(path.join(MAP, 'places.json'), 'utf8'));
  const c = JSON.parse(fs.readFileSync(path.join(MAP, 'countries.json'), 'utf8'));
  const grid = new Map();
  for (const q of p.places) {
    if (q[6]) continue; // a region, not a town
    const k = `${Math.floor(q[3] / 100)},${Math.floor(q[4] / 100)}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(q);
  }
  const [sx, sy] = c.transform.scale;
  const [tx, ty] = c.transform.translate;
  const arcs = c.arcs.map((a) => {
    let x = 0;
    let y = 0;
    return a.map(([dx, dy]) => [(x += dx) * sx + tx, (y += dy) * sy + ty]);
  });
  const ring = (ids) => {
    const pts = [];
    for (const i of ids) {
      const a = i >= 0 ? arcs[i] : arcs[~i].slice().reverse();
      for (let k = pts.length ? 1 : 0; k < a.length; k++) pts.push(a[k]);
    }
    return pts;
  };
  const countries = c.countries.map((g) => ({ name: g.name, polys: (g.type === 'Polygon' ? [g.arcs] : g.arcs).map((rs) => rs.map(ring)) }));
  return (data = { grid, names: p.countries, countries, seen: new Map() });
}
function km(a1, o1, a2, o2) {
  const r = Math.PI / 180;
  const h = Math.sin(((a2 - a1) * r) / 2) ** 2 + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin(((o2 - o1) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
function inRings(lon, lat, rings) {
  let yes = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i];
      const [xj, yj] = r[j];
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) yes = !yes;
    }
  }
  return yes;
}
function countryAt(lat, lon) {
  const hit = data.countries.find((ct) => ct.polys.some((poly) => inRings(lon, lat, poly)));
  if (hit) return hit;
  let best = null;
  let bd = Infinity;
  for (const ct of data.countries) for (const poly of ct.polys) for (const r of poly) for (const [x, y] of r) {
    if (Math.abs(y - lat) > 1.5 || Math.abs(x - lon) > 1.5) continue;
    const d = (x - lon) ** 2 + (y - lat) ** 2;
    if (d < bd) (bd = d), (best = ct);
  }
  return best;
}
// placeName(38.7223, -9.1393) → "Lisbon, Portugal"
function placeName(lat, lon) {
  const d = load();
  lat = Math.round(lat * 100) / 100;
  lon = Math.round(lon * 100) / 100;
  const key = `${lat},${lon}`;
  if (d.seen.has(key)) return d.seen.get(key);
  let best = null;
  let bd = 40;
  const wide = Math.min(180, Math.ceil(0.37 / Math.max(0.002, Math.cos((lat * Math.PI) / 180))));
  for (let y = Math.floor(lat) - 1; y <= Math.floor(lat) + 1; y++) {
    for (let x = Math.floor(lon) - wide; x <= Math.floor(lon) + wide; x++) {
      for (const q of d.grid.get(`${y},${((x + 540) % 360) - 180}`) || []) {
        const far = km(lat, lon, q[3] / 100, q[4] / 100);
        if (far < bd) (bd = far), (best = q);
      }
    }
  }
  const ct = best ? null : countryAt(lat, lon);
  const name = best ? `${best[0]}, ${d.names[best[2]] || best[2]}` : ct ? ct.name : `${lat.toFixed(3)}, ${lon.toFixed(3)}`;
  d.seen.set(key, name);
  return name;
}

module.exports = { placeName };
