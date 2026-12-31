/*
 * Draws a chart of a Word or PowerPoint file (chartOf in lib/office-view.cjs says what is in it) from the values that were
 * kept with it: columns, bars, lines, pies and rings, with title, legend, axes and labels, in the file's own colours.
 *   LLOfficeCharts.draw(el, { w, h, chart, alt }, { family(font) })
 *   LLOfficeCharts.show(value, code, d04)  a number as its format says: show(0.256, '0.0%') -> '25.6%'
 * As in officepages.js, nothing of the file is used unchecked: numbers, colours, and words as text.
 */
(function () {
  'use strict';

  const SVG = 'http://www.w3.org/2000/svg';
  const MOST = 20000; // marks in one chart
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const num = (v, or) => (typeof v === 'number' && Number.isFinite(v) ? v : or);
  const ink = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(v) ? v : '');
  const list = (v) => (Array.isArray(v) ? v : []);
  const n1 = (v) => Math.round(v * 100) / 100;
  const own = (o, k) => (o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);

  // ─── numbers and days as their format says ───
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function plain(v) {
    if (v !== 0 && (Math.abs(v) >= 1e11 || Math.abs(v) < 1e-9)) return v.toExponential(2).replace(/\.?0+e/, 'e');
    return String(Number(v.toPrecision(10)));
  }
  function show(v, code, d04) {
    const all = String(code || 'General').slice(0, 200).match(/(?:"[^"]*"?|\\.|\[[^\]]*\]?|[^;"\\[])+/g) || ['General'];
    let c = all[0];
    let x = v;
    if (v < 0 && all[1] !== undefined) { c = all[1]; x = -v; } else if (v === 0 && all[2] !== undefined) c = all[2];
    // Pieces: words to show as they are, and the places for digits or days.
    const parts = [];
    for (const m of c.matchAll(/"([^"]*)"?|\\(.)|\[\$([^\]-]*)[^\]]*\]|\[[^\]]*\]|_.|\*.|([^"\\[_*]+)/g)) {
      if (m[1] !== undefined || m[2] !== undefined || m[3] !== undefined) parts.push([0, m[1] ?? m[2] ?? m[3]]);
      else if (m[4] !== undefined) parts.push([1, m[4]]);
    }
    const bare = parts.filter((p) => p[0]).map((p) => p[1]).join('');
    if (!bare.trim() && parts.length) return parts.map((p) => p[1]).join('').trim();
    if (/general/i.test(bare)) return parts.map((p) => (p[0] ? p[1].replace(/general/i, plain(x)) : p[1])).join('').trim();
    if (/[dyhs]|m/i.test(bare)) return day(d04 ? v + 1462 : v, parts); // (some files count the days from 1904)
    if (!/[0#?]/.test(bare)) return plain(v);
    const digits = /[0#?][0#?,.]*|\.[0#?]+/.exec(bare)[0];
    const pc = (bare.match(/%/g) || []).length;
    let y = x * 100 ** pc;
    if (/[0#?]E[+-]/i.test(bare)) return y.toExponential(clamp((/\.([0#?]*)/.exec(digits) || ['', ''])[1].length, 0, 10)).replace('e', 'E');
    y /= 1000 ** (/,+$/.exec(digits) || [''])[0].length;
    const after = (/\.([0#?]*)/.exec(digits) || ['', ''])[1];
    let t = Math.abs(y).toFixed(clamp(after.length, 0, 15));
    const spare = /[#?]*$/.exec(after)[0].length;
    for (let i = 0; i < spare && /\.\d*0$/.test(t); i++) t = t.slice(0, -1);
    t = t.replace(/\.$/, '');
    if (/[0#?],+[0#?]/.test(digits)) t = t.replace(/^\d+/, (d) => d.replace(/\B(?=(\d{3})+$)/g, ','));
    const least = (digits.split('.')[0].match(/0/g) || []).length;
    if (!least) t = t.replace(/^0(?=\.)/, '');
    else t = t.replace(/^\d+/, (d) => d.padStart(Math.min(20, least), '0'));
    let put = false;
    const out = parts.map((p) => (p[0] ? p[1].replace(/[0#?][0#?,.]*|\.[0#?]+/g, () => (put ? '' : ((put = true), t))) : p[1])).join('').trim();
    return (y < 0 && Number(t.replace(/,/g, '')) ? '-' : '') + out;
  }
  function day(v, parts) {
    if (!(v >= 0 && v < 2958466)) return plain(v);
    const d = new Date(Date.UTC(1899, 11, v < 60 ? 31 : 30) + Math.round(v * 86400) * 1000);
    const code = parts.map((p) => (p[0] ? p[1] : p[1].replace(/./g, (c) => `\u0001${c}`))).join('');
    const noon = /am\/pm|a\/p/i.test(code);
    const two = (n) => String(n).padStart(2, '0');
    let hours = false;
    return code.replace(/\u0001(.)|am\/pm|a\/p|y+|m+|d+|h+|s+/gi, (t, as, at, whole) => {
      if (as !== undefined) return as;
      const k = t[0].toLowerCase();
      const n = t.length;
      if (k === 'a') return d.getUTCHours() < 12 ? 'AM' : 'PM';
      if (k === 'y') return n < 3 ? two(d.getUTCFullYear() % 100) : String(d.getUTCFullYear());
      if (k === 'd') return n === 1 ? String(d.getUTCDate()) : n === 2 ? two(d.getUTCDate()) : n === 3 ? DAYS[d.getUTCDay()].slice(0, 3) : DAYS[d.getUTCDay()];
      if (k === 'h') { hours = true; const h = noon ? d.getUTCHours() % 12 || 12 : d.getUTCHours(); return n > 1 ? two(h) : String(h); }
      if (k === 's') return n > 1 ? two(d.getUTCSeconds()) : String(d.getUTCSeconds());
      if (hours || /^[^a-z]*s/i.test(whole.slice(at + n))) { hours = false; return n > 1 ? two(d.getUTCMinutes()) : String(d.getUTCMinutes()); }
      const m = d.getUTCMonth();
      return n === 1 ? String(m + 1) : n === 2 ? two(m + 1) : n === 3 ? MONTHS[m].slice(0, 3) : n === 5 ? MONTHS[m][0] : MONTHS[m];
    }).trim();
  }

  // ─── words: how wide they are, and in lines ───
  let pen = null;
  const kept = new Map();
  function wide(t, f, H) {
    const font = `${f.b ? '700 ' : ''}${f.sz}px ${H.family(f.ff)}`;
    const k = `${font}|${t}`;
    if (kept.has(k)) return kept.get(k);
    pen = pen || document.createElement('canvas').getContext('2d');
    pen.font = font;
    const w = pen.measureText(t).width;
    if (kept.size > 5000) kept.clear();
    kept.set(k, w);
    return w;
  }
  function short(t, f, room, H) {
    if (wide(t, f, H) <= room) return t;
    let lo = 0;
    let hi = t.length;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (wide(`${t.slice(0, m)}…`, f, H) <= room) lo = m; else hi = m - 1; }
    return lo ? `${t.slice(0, lo).trimEnd()}…` : '';
  }
  function wrap(t, f, room, most, H) {
    const out = [];
    for (const para of String(t).split('\n')) {
      let line = '';
      for (const word of para.split(/\s+/)) {
        const more = line ? `${line} ${word}` : word;
        if (line && wide(more, f, H) > room) { out.push(line); line = word; } else line = more;
      }
      out.push(line);
    }
    if (out.length > most) { out.length = most; out[most - 1] += '…'; }
    return out.map((l) => short(l, f, room, H));
  }
  const look = (f) => ({ sz: clamp(num(f && f.sz, 13), 1, 400), c: ink(f && f.c) || '#000000', b: f && f.b ? 1 : 0, i: f && f.i ? 1 : 0, ff: String((f && f.ff) || '') });

  // Round steps from below the smallest to above the largest, as many as there is room for.
  function steps(lo, hi, ax, room, high, parts) {
    const nice = (x) => { const p = 10 ** Math.floor(Math.log10(x)); const m = x / p; return (m <= 1.0001 ? 1 : m <= 2.0001 ? 2 : m <= 5.0001 ? 5 : 10) * p; };
    const said = (v) => num(v, undefined);
    let a = said(ax.min);
    let b = said(ax.max);
    if (parts) { a = a ?? (lo < 0 ? -1 : 0); b = b ?? (hi > 0 ? 1 : 0); }
    if (a === undefined) a = lo >= 0 ? (hi > 0 && (hi - lo) / hi < 1 / 6 && hi > lo ? lo - (hi - lo) / 2 : 0) : lo - (Math.max(hi, 0) - lo) * 0.05;
    if (b === undefined) b = hi <= 0 && lo < 0 ? 0 : hi + (hi - a) * 0.05;
    if (!(b > a)) b = a + (Math.abs(a) || 1);
    const most = clamp(Math.floor(room / (high * 2)), 2, 10);
    let by = said(ax.step);
    if (!(by > 0) || (b - a) / by > 100) by = nice((b - a) / most);
    const from = said(ax.min) ?? Math.floor(a / by + 1e-9) * by;
    const to = said(ax.max) ?? (parts ? b : Math.ceil(b / by - 1e-9) * by);
    const at = [];
    for (let i = 0; i <= 101; i++) { const v = from + i * by; if (v > to + by * 1e-6) break; at.push(Math.abs(v) < by * 1e-6 ? 0 : v); }
    return { from, to: to > from ? to : from + 1, at };
  }

  const KIND = { bar: 'Column chart', line: 'Line chart', pie: 'Pie chart', ring: 'Doughnut chart' };
  function draw(el, o, H) {
    const C = o.chart;
    const w = clamp(num(o.w, 0), 1, 20000);
    const h = clamp(num(o.h, 0), 1, 20000);
    const node = (tag, attrs, into) => { const e = document.createElementNS(SVG, tag); for (const k of Object.keys(attrs)) if (attrs[k] !== undefined && attrs[k] !== '') e.setAttribute(k, attrs[k]); (into || root).append(e); return e; };
    const root = document.createElementNS(SVG, 'svg');
    root.classList.add('of-chart');
    const ser = list(C.s).filter((s) => s && Array.isArray(s.v)).slice(0, 255).map((s) => ({ ...s, v: s.v.map((v) => num(v, null)) }));
    const many = Math.max(0, ...ser.map((s) => s.v.length));
    if (!many || !own(KIND, C.k) || ser.length * many > MOST) throw new Error('not a chart that can be drawn');
    const cats = Array.from({ length: many }, (_, i) => { const c = list(C.cats)[i]; const v = C.catFmt !== undefined && c !== '' && c !== undefined ? Number(c) : NaN; return Number.isFinite(v) ? show(v, (C.x && C.x.fmt) ?? C.catFmt, C.d04) : c === undefined ? String(i + 1) : String(c); });

    const text = (x, y, t, f, anchor = 'middle', turn = 0) => {
      if (!t) return;
      const e = node('text', { x: n1(x), y: n1(y), fill: f.c, 'font-size': f.sz, 'font-weight': f.b ? 700 : undefined, 'font-style': f.i ? 'italic' : undefined, 'text-anchor': anchor, dy: '0.35em', transform: turn ? `rotate(${turn} ${n1(x)} ${n1(y)})` : undefined });
      e.style.fontFamily = H.family(f.ff);
      e.textContent = t;
    };
    const stroke = (l, or) => (l && ink(l.c) ? { stroke: ink(l.c), 'stroke-width': clamp(num(l.w, 1), 0.25, 30), 'stroke-dasharray': l.d ? (l.d === 'dot' ? '1.5 2.5' : '5 4') : undefined } : or || {});
    const fillOf = (c) => ink(c) || 'none';

    if (ink(C.bg) || C.line) node('rect', { x: 0, y: 0, width: w, height: h, fill: fillOf(C.bg), ...stroke(C.line) });
    const pad = clamp(Math.min(w, h) * 0.03, 3, 14);
    let L = pad;
    let R = w - pad;
    let T = pad;
    let B = h - pad;

    // ─── title and legend ───
    if (C.title && C.title.t) {
      const f = look(C.title.f);
      const lines = wrap(C.title.t, f, w - pad * 2, 3, H);
      for (const l of lines) { text(w / 2, T + f.sz * 0.62, l, f); T += f.sz * 1.24; }
      T += f.sz * 0.35;
    }
    const round = C.k === 'pie' || C.k === 'ring';
    const colour = (s, i) => { const c = own(s.pc, i); return c !== undefined ? c : s.c; };
    if (C.lg) {
      const f = look(C.lg.f);
      const byPart = round || (ser.length === 1 && ser[0].pc && many < 60);
      let its = byPart ? cats.map((t, i) => ({ t, c: colour(ser[0], i) })) : ser.map((s) => ({ t: String(s.n ?? ''), c: s.c, line: C.k === 'line', mark: s.mark }));
      its = its.filter((_, i) => !list(C.lg.no).includes(i)).slice(0, 300);
      const box = f.sz * 0.62;
      const lead = C.k === 'line' && !byPart ? f.sz * 2 : box;
      const high = f.sz * 1.45;
      const sign = (x, y, it) => {
        if (it.line) node('path', { d: `M${n1(x)} ${n1(y)}H${n1(x + lead)}`, fill: 'none', stroke: fillOf(it.c), 'stroke-width': 2.25 });
        else node('rect', { x: n1(x), y: n1(y - box / 2), width: n1(box), height: n1(box), fill: fillOf(it.c) });
        if (it.line && it.mark) dot(x + lead / 2, y, it.mark);
      };
      if (C.lg.at === 'b' || C.lg.at === 't') {
        const rows = [[]];
        let x = 0;
        for (const it of its) {
          const t = short(it.t, f, (R - L) * 0.6, H);
          const wd = lead + 5 + wide(t, f, H) + f.sz;
          if (x && x + wd > R - L) { rows.push([]); x = 0; }
          rows[rows.length - 1].push({ ...it, t, wd });
          x += wd;
        }
        const fits = rows.slice(0, Math.max(1, Math.floor(((B - T) * 0.35) / high)));
        let y = C.lg.at === 't' ? T : B - fits.length * high;
        if (C.lg.at === 't') T += fits.length * high + 4; else B = y - 6;
        for (const r of fits) {
          let at = (L + R - r.reduce((a, i) => a + i.wd, 0) + f.sz) / 2;
          for (const i of r) { sign(at, y + high / 2, i); text(at + lead + 5, y + high / 2, i.t, f, 'start'); at += i.wd; }
          y += high;
        }
      } else {
        const fits = its.slice(0, Math.max(1, Math.floor((B - T) / high)));
        const room = Math.min(Math.max(0, ...fits.map((i) => wide(i.t, f, H))) + 1, w * 0.35);
        const all = lead + 5 + room;
        const x = C.lg.at === 'l' ? L : R - all;
        if (C.lg.at === 'l') L += all + f.sz; else R -= all + f.sz;
        let y = (T + B - fits.length * high) / 2 + high / 2;
        for (const i of fits) { sign(x, y, i); text(x + lead + 5, y, short(i.t, f, room, H), f, 'start'); y += high; }
      }
    }
    function dot(x, y, m) {
      const r = clamp(num(m.sz, 5), 2, 72) * 0.667;
      const g = m.g;
      const d = g === 'square' ? `M${n1(x - r)} ${n1(y - r)}h${n1(r * 2)}v${n1(r * 2)}h${n1(-r * 2)}Z` : g === 'diamond' ? `M${n1(x)} ${n1(y - r)}L${n1(x + r)} ${n1(y)}L${n1(x)} ${n1(y + r)}L${n1(x - r)} ${n1(y)}Z` : g === 'triangle' ? `M${n1(x)} ${n1(y - r)}L${n1(x + r)} ${n1(y + r)}H${n1(x - r)}Z` : `M${n1(x - r)} ${n1(y)}a${n1(r)} ${n1(r)} 0 1 1 ${n1(r * 2)} 0a${n1(r)} ${n1(r)} 0 1 1 ${n1(-r * 2)} 0Z`;
      node('path', { d, fill: fillOf(m.c), ...stroke(m.l) });
    }
    // What a label says.
    const says = (s, i, part) => {
      const b = s.lb;
      if (!b || list(b.no).includes(i)) return '';
      const v = s.v[i];
      if (v === null || v === undefined) return '';
      const mine = own(b.own, i);
      if (mine !== undefined) return String(mine);
      return [b.s && String(s.n ?? ''), b.c && cats[i], b.v && show(v, b.fmt && !(b.p && /%/.test(b.fmt)) ? b.fmt : s.fmt), b.p && part !== undefined && show(part, b.fmt && /%/.test(b.fmt) ? b.fmt : '0%')].filter(Boolean).join(b.sep ? `${String(b.sep).trim()} ` : ', ');
    };

    if (round) slices(); else graph();
    root.setAttribute('role', 'img');
    root.setAttribute('aria-label', told());
    el.append(root);

    function slices() {
      const rings = C.k === 'pie' ? ser.slice(0, 1) : ser;
      const labels = [];
      let out = 0; // room for the labels outside
      const biggest = Math.max(1, ...rings.flatMap((s) => [num(s.out, 0), ...Object.values(s.outs || {}).map((v) => num(v, 0))])) / 100;
      let radius = Math.max(1, Math.min(R - L, B - T) / 2);
      const total = (s) => s.v.reduce((a, v) => a + Math.abs(v || 0), 0);
      const f0 = look(rings[0].lb && rings[0].lb.f);
      const s0 = rings[0];
      const sum0 = total(s0);
      if (C.k === 'pie' && s0.lb && sum0) s0.v.forEach((v, i) => {
        const t = says(s0, i, Math.abs(v || 0) / sum0);
        if (!t || !v) return;
        const arc = (Math.abs(v) / sum0) * Math.PI * 2 * radius * 0.62;
        const at = s0.lb.at;
        const outside = at === 'outEnd' || ((!at || at === 'bestFit') && Math.min(arc, radius * 0.8) < Math.max(wide(t, f0, H) * 1.3, f0.sz * 1.5));
        // (One that was moved out leaves the colour that was meant for its slice.)
        labels[i] = { t, outside, wd: wide(t, f0, H), f: outside && at !== 'outEnd' ? { ...f0, c: look(C.lg ? C.lg.f : C.title && C.title.f).c } : undefined };
        if (outside) out = Math.max(out, 1);
      });
      if (out) radius = Math.max(8, Math.min((B - T) / 2 - f0.sz * 1.5, (R - L) / 2 - Math.min((R - L) * 0.25, Math.max(...labels.filter((l) => l && l.outside).map((l) => l.wd)) + 6)));
      if (biggest > 0.011) radius /= 1 + clamp(biggest, 0, 1);
      const cx = (L + R) / 2;
      const cy = (T + B) / 2;
      const hole = C.k === 'ring' ? radius * clamp(num(C.hole, 50), 10, 90) / 100 : 0;
      const thick = (radius - hole) / rings.length;
      rings.forEach((s, j) => {
        const sum = total(s);
        if (!sum) return;
        const r0 = C.k === 'ring' ? hole + thick * j : 0;
        const r1 = C.k === 'ring' ? r0 + thick : radius;
        let a = ((num(C.turn, 0) - 90) * Math.PI) / 180;
        s.v.forEach((v, i) => {
          if (!v) return;
          const part = Math.abs(v) / sum;
          const e = a + part * Math.PI * 2;
          const mid = (a + e) / 2;
          const off = (clamp(num(own(s.outs, i), num(s.out, 0)), 0, 400) / 100) * radius;
          const x = cx + Math.cos(mid) * off;
          const y = cy + Math.sin(mid) * off;
          const p = (r, t) => `${n1(x + Math.cos(t) * r)} ${n1(y + Math.sin(t) * r)}`;
          const big = part > 0.5 ? 1 : 0;
          const d = part > 0.99999
            ? `M${p(r1, a)}A${n1(r1)} ${n1(r1)} 0 1 1 ${p(r1, a + Math.PI)}A${n1(r1)} ${n1(r1)} 0 1 1 ${p(r1, a)}Z${r0 ? `M${p(r0, a)}A${n1(r0)} ${n1(r0)} 0 1 0 ${p(r0, a + Math.PI)}A${n1(r0)} ${n1(r0)} 0 1 0 ${p(r0, a)}Z` : ''}`
            : `M${p(r1, a)}A${n1(r1)} ${n1(r1)} 0 ${big} 1 ${p(r1, e)}${r0 ? `L${p(r0, e)}A${n1(r0)} ${n1(r0)} 0 ${big} 0 ${p(r0, a)}` : `L${n1(x)} ${n1(y)}`}Z`;
          node('path', { d, fill: fillOf(colour(s, i)), 'fill-rule': 'evenodd', 'stroke-linejoin': 'round', ...stroke(s.l) });
          if (C.k === 'pie') {
            const l = labels[i];
            if (l) { l.x = x + Math.cos(mid) * (l.outside ? r1 + 5 : r1 * 0.66); l.y = y + Math.sin(mid) * (l.outside ? r1 + f0.sz * 0.75 : r1 * 0.66); l.side = !l.outside || Math.abs(Math.cos(mid)) < 0.2 ? 'middle' : Math.cos(mid) > 0 ? 'start' : 'end'; }
          } else { const t = says(s, i, part); if (t) labels.push({ t, x: x + Math.cos(mid) * (r0 + r1) / 2, y: y + Math.sin(mid) * (r0 + r1) / 2, side: 'middle', f: look(s.lb.f) }); }
          a = e;
        });
      });
      let last = null;
      for (const l of labels.filter(Boolean)) {
        // Thin slices beside each other: their labels don't lie on one another.
        if (l.outside && last && last.outside && last.side === l.side && Math.abs(l.y - last.y) < f0.sz * 1.1 && Math.abs(l.x - last.x) < Math.max(l.wd, last.wd)) continue;
        text(l.x, l.y, l.t, l.f || f0, l.side);
        last = l;
      }
    }

    function graph() {
      const lying = C.k === 'bar' && !!C.h;
      const X = C.x || {};
      const Y = C.y || {};
      const stacked = C.st === 1 || C.st === 2;
      const parts = C.st === 2;
      // Where every value begins and ends.
      const sums = Array.from({ length: many }, (_, i) => ser.reduce((a, s) => a + Math.abs(s.v[i] || 0), 0));
      const up = new Array(many).fill(0);
      const down = new Array(many).fill(0);
      const spans = ser.map((s) => Array.from({ length: many }, (_, i) => {
        let v = s.v[i] ?? null;
        if (v === null) { if (C.blank === 1 && C.k === 'line') v = 0; else if (!stacked) return null; else v = 0; }
        if (parts) v = sums[i] ? v / sums[i] : 0;
        if (!stacked) return [0, v];
        const t = v < 0 && C.k === 'bar' ? down : up;
        const a = t[i];
        t[i] += v;
        return [a, t[i]];
      }));
      let lo = Infinity;
      let hi = -Infinity;
      for (const s of spans) for (const p of s) if (p) { lo = Math.min(lo, p[1]); hi = Math.max(hi, p[1]); if (stacked && C.k === 'bar') { lo = Math.min(lo, 0); hi = Math.max(hi, 0); } }
      if (!(hi >= lo)) { lo = 0; hi = 1; }

      const fx = look(X.f);
      const fy = look(Y.f);
      const showX = !X.off && X.lab !== 'none';
      const showY = !Y.off && Y.lab !== 'none';
      const code = Y.fmt !== undefined ? Y.fmt : parts ? '0%' : ser[0].fmt;
      // Titles of the axes: beside the one that stands, under the one that lies.
      const title = (a, stands) => {
        if (!a.title || a.off || !a.title.t) return;
        const f = look(a.title.f);
        if (stands) { text(L + f.sz * 0.6, (T + B) / 2, short(String(a.title.t).replace(/\n/g, ' '), f, B - T, H), f, 'middle', a.title.rot === 0 ? -90 : clamp(num(a.title.rot, -90), -90, 90)); L += f.sz * 1.8; } else { text((L + R) / 2, B - f.sz * 0.6, short(String(a.title.t).replace(/\n/g, ' '), f, R - L, H), f); B -= f.sz * 1.5; }
      };
      title(lying ? X : Y, true);
      title(lying ? Y : X, false);

      const widest = (all) => all.slice(0, 2000).reduce((a, t) => Math.max(a, wide(t, fx, H)), 0);
      let S;
      let under = 0; // the height of the labels under the picture
      let names = null; // how the categories are written: { lines | turn, every }
      if (lying) {
        if (showY) B -= fy.sz * 1.5;
        if (showX) { const room = Math.min(w * 0.35, widest(cats)); names = { room }; L += room + 7; }
        S = steps(lo, hi, Y, R - L, Math.max(fy.sz, wide(show(hi, code), fy, H) * 0.75), parts);
        if (showY) R -= Math.min(30, wide(show(S.to, code), fy, H) / 2);
      } else {
        if (showY) T += fy.sz * 0.5;
        S = steps(lo, hi, Y, (B - T) * (showX ? 0.85 : 1), fy.sz * 1.1, parts);
        if (showY) { const room = Math.min(w * 0.35, Math.max(...S.at.map((v) => wide(show(v, code), fy, H))) + 7); if (X.rev && !Y.far) R -= room; else L += room; }
        if (showX) { names = across((R - L) / many); under = names.high; B -= under; }
      }
      // How the names of the categories fit under their place: in lines, slanted, or only some of them.
      function across(slot) {
        const high = fx.sz * 1.2;
        const most = widest(cats);
        const turn = num(X.rot, undefined);
        const every = Math.round(clamp(num(X.skip, 1), 1, many));
        const room = slot * every * 0.96;
        if (!turn || Math.abs(turn) < 10) {
          if (most <= room) return { lines: 1, room, every, high: high + 6 };
          const first = cats.slice(0, 300); // (more never stand in lines beside each other)
          const word = first.reduce((a, t) => t.split(/\s+/).reduce((b, x) => Math.max(b, wide(x, fx, H)), a), 0);
          const lines = Math.max(...first.map((t) => wrap(t, fx, room, 99, H).length));
          if (word <= room && lines <= 3 && lines * high < (B - T) * 0.35) return { lines, room, every, high: lines * high + 6 };
          if (C.catFmt !== undefined && !X.skip) { const k = Math.ceil((most + fx.sz * 0.6) / slot); if (k <= Math.max(1, many / 3)) return { lines: 1, room: slot * k, every: k, high: high + 6 }; }
        }
        const angle = Math.abs(num(turn, -45)) < 10 ? -45 : clamp(num(turn, -45), -90, 90);
        const sin = Math.abs(Math.sin((angle * Math.PI) / 180));
        const long = Math.min(most, (B - T) * 0.32 / Math.max(0.3, sin));
        return { turn: angle, room: long, every: Math.max(every, Math.ceil((high * 1.05) / Math.max(0.01, slot))), high: long * sin + high * 0.7 + 4 };
      }

      const wd = Math.max(4, R - L);
      const ht = Math.max(4, B - T);
      if (ink(C.plot)) node('rect', { x: n1(L), y: n1(T), width: n1(wd), height: n1(ht), fill: ink(C.plot) });
      const part = (v) => (clamp(v, S.from, S.to) - S.from) / (S.to - S.from);
      const vp = (v, free) => { const q = free ? clamp((v - S.from) / (S.to - S.from), -1000, 1000) : part(v); const p = Y.rev ? 1 - q : q; return lying ? L + p * wd : B - p * ht; };
      const inside = (v) => v >= S.from && v <= S.to;
      const long = lying ? ht : wd;
      const slot = long / many;
      const edge = C.k === 'line' && Y.mid && many > 1;
      const xs = list(C.xs).length === many ? C.xs : null;
      const cp = (i) => { let p = xs ? (edge ? num(xs[i], 0) : (0.5 + num(xs[i], 0) * (many - 1)) / many) : edge ? i / (many - 1) : (i + 0.5) / many; if (!!X.rev !== lying) p = 1 - p; return lying ? T + p * ht : L + p * wd; };

      // The grid, the numbers beside it, the line the marks stand on.
      const at = S.at;
      if (Y.grid) node('path', { d: at.map((v) => (lying ? `M${n1(vp(v))} ${n1(T)}V${n1(B)}` : `M${n1(L)} ${n1(vp(v))}H${n1(R)}`)).join(''), fill: 'none', ...stroke(Y.grid, { stroke: '#d9d9d9' }) });
      if (X.grid && many < 500) node('path', { d: Array.from({ length: many + 1 }, (_, i) => (lying ? `M${n1(L)} ${n1(T + i * slot)}H${n1(R)}` : `M${n1(L + i * slot)} ${n1(T)}V${n1(B)}`)).join(''), fill: 'none', ...stroke(X.grid, { stroke: '#d9d9d9' }) });
      if (showY) {
        const right = !!X.rev && !Y.far;
        for (const v of at) if (lying) text(vp(v), right ? T - fy.sz * 0.7 : B + fy.sz * 0.85, show(v, code), fy); else text(right ? R + 7 : L - 7, vp(v), show(v, code), fy, right ? 'start' : 'end');
      }
      const zero = clamp(0, S.from, S.to);

      if (C.k === 'bar') {
        const m = stacked ? 1 : ser.length;
        const lap = stacked ? 0 : clamp(num(C.over, 0), -100, 100) / 100;
        const bw = slot / (m - (m - 1) * lap + clamp(num(C.gap, 150), 0, 500) / 100);
        const all = bw * (m - (m - 1) * lap);
        ser.forEach((s, j) => {
          const groups = new Map();
          for (let i = 0; i < many; i++) {
            const p = spans[j][i];
            if (!p || p[0] === p[1]) continue;
            const place = (!!X.rev !== lying ? ser.length - 1 - j : j);
            const a = cp(i) - all / 2 + (stacked ? 0 : place * bw * (1 - lap));
            const v0 = vp(stacked ? p[0] : zero);
            const v1 = vp(p[1]);
            const c = fillOf(colour(s, i));
            const d = lying ? `M${n1(Math.min(v0, v1))} ${n1(a)}H${n1(Math.max(v0, v1))}V${n1(a + bw)}H${n1(Math.min(v0, v1))}Z` : `M${n1(a)} ${n1(Math.min(v0, v1))}H${n1(a + bw)}V${n1(Math.max(v0, v1))}H${n1(a)}Z`;
            groups.set(c, (groups.get(c) || '') + d);
          }
          for (const [c, d] of groups) node('path', { d, fill: c, ...stroke(s.l) });
        });
        ser.forEach((s, j) => {
          if (!s.lb || many * ser.length > 600) return;
          const f = look(s.lb.f);
          for (let i = 0; i < many; i++) {
            const p = spans[j][i];
            const t = p && s.v[i] !== null && s.v[i] !== undefined ? says(s, i) : '';
            if (!t) continue;
            const place = (!!X.rev !== lying ? ser.length - 1 - j : j);
            const c = cp(i) - all / 2 + (stacked ? 0 : place * bw * (1 - lap)) + bw / 2;
            const v0 = vp(stacked ? p[0] : zero);
            const v1 = vp(p[1]);
            const way = v1 === v0 ? (lying ? 1 : -1) : Math.sign(v1 - v0);
            const pos = s.lb.at || (stacked ? 'ctr' : 'outEnd');
            const half = lying ? wide(t, f, H) / 2 + 4 : f.sz * 0.75;
            const y = pos === 'ctr' ? (v0 + v1) / 2 : pos === 'inEnd' ? v1 - way * half : pos === 'inBase' ? v0 + way * half : v1 + way * half;
            if (lying) text(y, c, t, f); else text(c, y, t, f);
          }
        });
      } else {
        // A line that goes beyond the axis is cut off at its edge, where it really crosses it.
        const over = spans.some((l) => l.some((p) => p && !inside(p[1])));
        const paper = over ? node('svg', { x: n1(L), y: n1(T), width: n1(wd), height: n1(ht), viewBox: `${n1(L)} ${n1(T)} ${n1(wd)} ${n1(ht)}`, overflow: 'hidden' }) : root;
        ser.forEach((s, j) => {
          const runs = [[]];
          for (let i = 0; i < many; i++) { const p = spans[j][i]; if (p) runs[runs.length - 1].push([cp(i), vp(p[1], true), i, inside(p[1])]); else if (C.blank !== 2 && runs[runs.length - 1].length) runs.push([]); }
          if (ink(s.c)) {
            const d = runs.filter((r) => r.length > 1).map((r) => r.map((q, i) => {
              if (!i) return `M${n1(q[0])} ${n1(q[1])}`;
              if (!s.sm) return `L${n1(q[0])} ${n1(q[1])}`;
              const [a, b, c, e] = [r[i - 2] || r[i - 1], r[i - 1], q, r[i + 1] || q];
              return `C${n1(b[0] + (c[0] - a[0]) / 6)} ${n1(b[1] + (c[1] - a[1]) / 6)} ${n1(c[0] - (e[0] - b[0]) / 6)} ${n1(c[1] - (e[1] - b[1]) / 6)} ${n1(c[0])} ${n1(c[1])}`;
            }).join('')).join('');
            if (d) node('path', { d, fill: 'none', 'stroke-linejoin': 'round', 'stroke-linecap': 'round', ...stroke(s.l ? { ...s.l, c: s.c } : { w: 3, c: s.c }) }, paper);
          }
          const pts = runs.flat().filter((q) => q[3]);
          if (s.mark && pts.length < 600) for (const q of pts) dot(q[0], q[1], s.mark);
          else if (!s.mark && ink(s.c)) for (const r of runs) if (r.length === 1 && r[0][3]) dot(r[0][0], r[0][1], { sz: 4, c: s.c }); // (one value alone draws no line)
          if (s.lb && pts.length < 300) { const f = look(s.lb.f); for (const q of pts) { const t = s.v[q[2]] === null ? '' : says(s, q[2]); const p = s.lb.at || 'r'; if (t) text(q[0] + (p === 'r' ? 7 : p === 'l' ? -7 : 0), q[1] + (p === 't' ? -f.sz * 0.9 : p === 'b' ? f.sz * 0.9 : 0), t, f, p === 'r' ? 'start' : p === 'l' ? 'end' : 'middle'); } }
        });
      }

      // The line of the categories lies where the values are nought; their names under it, or under everything.
      const base = vp(zero);
      if (!X.off && X.line !== 0) node('path', { d: lying ? `M${n1(base)} ${n1(T)}V${n1(B)}` : `M${n1(L)} ${n1(base)}H${n1(R)}`, fill: 'none', ...stroke(X.line, { stroke: '#8c8c8c' }) });
      if (!Y.off && Y.line) node('path', { d: lying ? `M${n1(L)} ${n1(B)}H${n1(R)}` : `M${n1(L)} ${n1(T)}V${n1(B)}`, fill: 'none', ...stroke(Y.line) });
      if (names) {
        const high = fx.sz * 1.2;
        const every = lying ? Math.max(1, Math.ceil(high / Math.max(0.01, slot))) : names.every;
        for (let i = 0; i < many; i += every) {
          if (lying) { text(L - 7, cp(i), short(cats[i], fx, names.room, H), fx, 'end'); continue; }
          if (names.turn) { text(cp(i), B + 5 + (Math.abs(names.turn) === 90 ? 0 : fx.sz * 0.3), short(cats[i], fx, names.room, H), fx, names.turn < 0 ? 'end' : 'start', names.turn); continue; }
          wrap(cats[i], fx, names.lines > 1 ? names.room : names.room * 1.1, names.lines, H).forEach((l, k) => text(cp(i), B + 4 + high * (k + 0.55), l, fx));
        }
      }
    }

    // In words, for a screen reader.
    function told() {
      const kind = C.k === 'bar' && C.h ? 'Bar chart' : KIND[C.k];
      const t = [kind + (C.title && C.title.t ? `: ${String(C.title.t).replace(/\s+/g, ' ')}` : ''), o.alt ? String(o.alt) : ''].filter(Boolean).join('. ');
      if (many * ser.length > 60) return t;
      return `${t}. ${ser.map((s) => `${ser.length > 1 ? `${s.n}: ` : ''}${s.v.map((v, i) => (v === null ? '' : `${cats[i]} ${show(v, s.fmt)}`)).filter(Boolean).join(', ')}`).join('. ')}`;
    }
  }

  window.LLOfficeCharts = { draw, show };
})();
