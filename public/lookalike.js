/*
 * Find duplicates: when two photos are the same picture, only resized or saved again. Plain sums, no page and no
 * library in here: the worker (dupes-worker.js), the window (dupes.js) and the tests use the same ones.
 * The method and its numbers come from the trials on a real archive (docs/plans/duplicate-finder-trial.md):
 *
 *   print(rgba, w, h)     a picture made 256 × 256: { grey, tint (how blue and how red each spot is), colour (8 × 8 × RGB), flat }
 *   hash(grey, turn)      its 512-bit difference hash, turned by 0 to 3 quarters: what candidates are found by
 *   far(H, i, h)          whether two hashes are too different to be worth a closer look
 *   compare(a, b, turn)   { fine, worst, colour }: how much of the fine detail lines up (1 = all), the largest local
 *                         difference in brightness (0 to 255), and the average difference in colour. When those say it is a
 *                         plain copy, also { spot, dye }: how much more the worst small spot differs than the rest of this
 *                         pair does, in detail and in colour (a date stamp, a blurred face, a dot)
 *   verdict(m)            'clear' (a plain copy), 'look' (the same picture, something is a little different), or '' (not
 *                         a copy: another shot, a crop, a filter, words on it)
 *   groups(pairs, items)  the photos that belong together, each with every other one of its group
 *
 * Videos (docs/plans/duplicate-finder-trial.md, third trial): the same rules, for stills taken at the same moments of both.
 *   filmAt(secs)          the moments every video of that length is looked at: what candidates are found by
 *   filmsNear(a, b)       as long as each other, the same shape, and at least half of those stills alike
 *   still(p, q)           what compare() says of two stills, with v: 'clear', 'look', 'dark' (nothing to see in either) or ''
 *   filmVerdict(stills)   { v, why } of all the stills of a pair
 *   sameSound(a, b)       whether two loudness curves (20 values a second) are the same sound, every second of them
 */
(function (root) {
  'use strict';
  const SIDE = 256;
  const WORDS = 16; // 512 bits
  const NEAR = 130; // bits two hashes may differ by
  const SHAPE = 0.03; // how much two shapes (width to height) may differ
  const FINE = 0.8; // fine detail that lines up
  const CLEAR = { worst: 7, colour: 2, spot: 5, dye: 4 }; // the largest local difference of plain copies was 7 or less in the trials, of edits 13 or more; a small spot stood out by 4.7 and 3.5 at most
  const SAME = { worst: 10, colour: 3 }; // a photo and its own small picture, and two stills of a video (saved with more loss)
  const LOOK = { worst: 24, colour: 9 };

  // Averages every spot over the area it covers, so 640 and 4,000 pixels wide give the same small picture.
  function shrink(rgba, w, h, W, H) {
    const out = new Float32Array(W * H * 3);
    const span = (n, N) => {
      const at = [];
      for (let i = 0; i < N; i++) {
        const a = (i * n) / N;
        const b = ((i + 1) * n) / N;
        const from = Math.floor(a);
        const to = Math.min(n, Math.ceil(b - 1e-9));
        const part = [];
        for (let j = from; j < to; j++) part.push(Math.min(b, j + 1) - Math.max(a, j));
        at.push([from, part, b - a]);
      }
      return at;
    };
    const xs = span(w, W);
    const line = new Float32Array(W * 3);
    span(h, H).forEach(([y0, py, sy], y) => {
      line.fill(0);
      py.forEach((ky, j) => {
        const row = (y0 + j) * w * 4;
        for (let x = 0; x < W; x++) {
          const [x0, px, sx] = xs[x];
          const k0 = ky / (sx * sy);
          let i = row + x0 * 4;
          let r = 0;
          let g = 0;
          let b = 0;
          for (let n = 0; n < px.length; n++, i += 4) {
            r += rgba[i] * px[n];
            g += rgba[i + 1] * px[n];
            b += rgba[i + 2] * px[n];
          }
          line[x * 3] += r * k0;
          line[x * 3 + 1] += g * k0;
          line[x * 3 + 2] += b * k0;
        }
      });
      out.set(line, y * W * 3);
    });
    return out;
  }
  function print(rgba, w, h) {
    const s = shrink(rgba, w, h, SIDE, SIDE);
    const grey = new Uint8Array(SIDE * SIDE);
    const tint = [new Int16Array(SIDE * SIDE), new Int16Array(SIDE * SIDE)];
    let sum = 0;
    let sq = 0;
    for (let i = 0; i < grey.length; i++) {
      const v = 0.299 * s[i * 3] + 0.587 * s[i * 3 + 1] + 0.114 * s[i * 3 + 2];
      grey[i] = v + 0.5;
      tint[0][i] = Math.round(s[i * 3 + 2] - v);
      tint[1][i] = Math.round(s[i * 3] - v);
      sum += v;
      sq += v * v;
    }
    const colour = new Uint8Array(192);
    const step = SIDE / 8;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) for (let c = 0; c < 3; c++) {
      let t = 0;
      for (let j = 0; j < step; j++) for (let i = 0; i < step; i++) t += s[((y * step + j) * SIDE + x * step + i) * 3 + c];
      colour[(y * 8 + x) * 3 + c] = t / (step * step) + 0.5;
    }
    const mean = sum / grey.length;
    return { grey, tint, colour, flat: Math.sqrt(Math.max(0, sq / grey.length - mean * mean)) < 6 };
  }
  // A square turned anticlockwise by `turn` quarters; n values a spot.
  function turned(a, side, turn, n = 1) {
    if (!turn) return a;
    const out = new a.constructor(a.length);
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
      const [fy, fx] = turn === 1 ? [x, side - 1 - y] : turn === 2 ? [side - 1 - y, side - 1 - x] : [side - 1 - x, y];
      for (let c = 0; c < n; c++) out[(y * side + x) * n + c] = a[(fy * side + fx) * n + c];
    }
    return out;
  }
  function hash(grey, turn = 0) {
    const N = 17;
    const g = turned(grey, SIDE, turn);
    const a = new Float32Array(N * N);
    const w = (i) => {
      const from = (i * SIDE) / N;
      const to = ((i + 1) * SIDE) / N;
      const out = [];
      for (let j = Math.floor(from); j < to - 1e-9; j++) out.push([j, Math.min(to, j + 1) - Math.max(from, j)]);
      return out;
    };
    const cells = Array.from({ length: N }, (_, i) => w(i));
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let t = 0;
      for (const [j, kj] of cells[y]) for (const [i, ki] of cells[x]) t += g[j * SIDE + i] * kj * ki;
      a[y * N + x] = Math.round(t / ((SIDE / N) * (SIDE / N)));
    }
    const h = new Uint32Array(WORDS);
    let n = 0;
    const bit = (on) => {
      if (on) h[n >> 5] |= 1 << (n & 31);
      n++;
    };
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) bit(a[y * N + x + 1] > a[y * N + x]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) bit(a[(y + 1) * N + x] > a[y * N + x]);
    return h;
  }
  const ones = (v) => {
    v -= (v >>> 1) & 0x55555555;
    v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
    return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
  };
  // Hash i of the list H against h. It stops as soon as too many bits differ, which is after half of them for most.
  function far(H, i, h, most = NEAR) {
    let d = 0;
    for (let k = 0, at = i * WORDS; k < WORDS; k += 4) {
      d += ones(H[at + k] ^ h[k]) + ones(H[at + k + 1] ^ h[k + 1]) + ones(H[at + k + 2] ^ h[k + 2]) + ones(H[at + k + 3] ^ h[k + 3]);
      if (d > most) return true;
    }
    return false;
  }
  const shapesFit = (a, b, turn) => Math.abs((turn % 2 ? 1 / a : a) / b - 1) <= SHAPE;

  // A Gaussian blur of a SIDE × SIDE picture, its edges mirrored (as OpenCV does it in the trials).
  const kernels = new Map();
  function kernel(sigma) {
    let k = kernels.get(sigma);
    if (k) return k;
    const r = Math.ceil(sigma * 4);
    k = new Float32Array(2 * r + 1);
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += k[i + r] = Math.exp((-i * i) / (2 * sigma * sigma));
    for (let i = 0; i < k.length; i++) k[i] /= sum;
    kernels.set(sigma, k);
    return k;
  }
  function blur(a, sigma) {
    const k = kernel(sigma);
    const r = (k.length - 1) / 2;
    let from = a;
    for (const across of [true, false]) {
      const out = new Float32Array(SIDE * SIDE);
      const line = new Float32Array(SIDE + 2 * r);
      for (let n = 0; n < SIDE; n++) {
        for (let i = 0; i < SIDE; i++) line[i + r] = across ? from[n * SIDE + i] : from[i * SIDE + n];
        for (let i = 1; i <= r; i++) {
          line[r - i] = line[r + i];
          line[r + SIDE - 1 + i] = line[r + SIDE - 1 - i];
        }
        for (let i = 0; i < SIDE; i++) {
          let t = 0;
          for (let j = 0; j < k.length; j++) t += line[i + j] * k[j];
          if (across) out[n * SIDE + i] = t;
          else out[i * SIDE + n] = t;
        }
      }
      from = out;
    }
    return from;
  }
  // The fine detail alone, with the contrast evened out, so one strong edge can't decide.
  function detail(f) {
    f = f.slice();
    const s = blur(f.map((v) => v * v), 8);
    let mean = 0;
    for (let i = 0; i < f.length; i++) mean += f[i] /= Math.sqrt(Math.max(0, s[i])) + 2;
    mean /= f.length;
    let norm = 0;
    for (let i = 0; i < f.length; i++) norm += (f[i] -= mean) * f[i];
    norm = Math.sqrt(norm) + 1e-6;
    for (let i = 0; i < f.length; i++) f[i] /= norm;
    return f;
  }
  // The averages of every n × n spot of a picture whose values are at(i): f(x, y).
  function spots(n, at) {
    const S = SIDE + 1;
    const sum = new Float64Array(S * S);
    for (let y = 0; y < SIDE; y++) {
      let row = 0;
      for (let x = 0; x < SIDE; x++) {
        row += at(y * SIDE + x);
        sum[(y + 1) * S + x + 1] = sum[y * S + x + 1] + row;
      }
    }
    return (x, y) => (sum[(y + n) * S + x + n] - sum[y * S + x + n] - sum[(y + n) * S + x] + sum[y * S + x]) / (n * n);
  }
  function most(n, f) {
    let top = 0;
    for (let y = 0; y + n <= SIDE; y++) for (let x = 0; x + n <= SIDE; x++) top = Math.max(top, f(x, y));
    return top;
  }
  // The largest average difference of any 9 × 9 spots.
  function worstSpot(a, b) {
    const A = blur(Float32Array.from(a), 1.5);
    const B = blur(Float32Array.from(b), 1.5);
    return most(9, spots(9, (i) => Math.abs(A[i] - B[i])));
  }
  /*
   * How much more one n × n spot of A and B differs than the rest of them does. A smaller or a much saved copy is softer
   * everywhere there is detail (a, b: the detail alone), an edit is in one place. floor: differences nobody sees.
   */
  function oddSpot(A, B, a, b, n, floor) {
    let diff = 0;
    let all = 0;
    for (let i = 0; i < A.length; i++) {
      diff += (A[i] - B[i]) ** 2;
      all += Math.max(a[i] * a[i], b[i] * b[i]);
    }
    const share = Math.min(1, diff / (all + 1));
    const [d, p, q] = [spots(n, (i) => (A[i] - B[i]) ** 2), spots(n, (i) => a[i] * a[i]), spots(n, (i) => b[i] * b[i])];
    return Math.sqrt(most(n, (x, y) => d(x, y) / (share * Math.max(0, Math.min(p(x, y), q(x, y))) + floor * floor)));
  }
  const sharp = (a, soft) => a.map((v, i) => v - soft[i]);
  function colourGap(a, b, turn = 0) {
    const A = turned(a, 8, turn, 3);
    let t = 0;
    for (let i = 0; i < 192; i++) t += Math.abs(A[i] - b[i]);
    return t / 192;
  }
  // a turned by `turn` quarters against b. Each step is only taken when the one before still leaves it a copy.
  function compare(a, b, turn = 0) {
    const colour = colourGap(a.colour, b.colour, turn);
    if (colour > LOOK.colour) return { fine: 0, worst: 255, colour };
    const A = turned(a.grey, SIDE, turn);
    const worst = worstSpot(A, b.grey);
    if (worst > LOOK.worst) return { fine: 0, worst, colour };
    const [e, f] = [A, b.grey].map((x) => Float32Array.from(x)).map((x) => sharp(x, blur(x, 3)));
    const p = detail(e);
    const q = detail(f);
    let fine = 0;
    for (let i = 0; i < p.length; i++) fine += p[i] * q[i];
    const m = { fine, worst, colour };
    if (turn || !verdict(m)) return m; // (turned: never a clear one)
    m.spot = oddSpot(e, f, e, f, 7, 2);
    m.dye = Math.max(...[0, 1].map((c) => {
      const [x, y] = [a.tint[c], b.tint[c]].map((t) => Float32Array.from(t));
      return oddSpot(blur(x, 1.5), blur(y, 1.5), sharp(x, blur(x, 6)), sharp(y, blur(y, 6)), 9, 4);
    }));
    return m;
  }
  function verdict(m) {
    if (!(m.fine >= FINE) || m.worst > LOOK.worst || m.colour > LOOK.colour) return '';
    const odd = m.spot > CLEAR.spot || m.dye > CLEAR.dye;
    return m.worst <= CLEAR.worst && m.colour <= CLEAR.colour && !odd && !m.turn ? 'clear' : 'look';
  }
  // A photo and its own small picture. (A very long and narrow one is only a few dots high in it.)
  const itsOwn = (a, b) => {
    if (a.flat || b.flat) return a.flat && b.flat && colourGap(a.colour, b.colour) <= SAME.colour;
    const m = compare(a, b);
    if (!verdict(m)) return false;
    if (m.spot > CLEAR.spot || m.dye > CLEAR.dye) return false; // (a small part of it was changed)
    return (m.worst <= SAME.worst && m.colour <= SAME.colour) || a.ar > 2.2 || a.ar < 0.45;
  };

  const FILM = {
    secs: 0.35, // copies of one video were up to 0.24 s longer or shorter in the trial
    // Enough alike for a close look. A copy begun a few frames later shows another frame at each of those moments, so this is
    // much wider than for photos: 245 of the 29,940 pairs of the trial with one length and shape, 184 with the photos' limits.
    near: 230,
    tint: 18,
    at: [0.3, 1, 2, 4, 7, 11, 16, 24, 36, 55, 80, 120, 180, 300, 600, 1200],
    close: [0.06, 0.28, 0.5, 0.72, 0.94], // the moments of the close look, as parts of its length
    more: [0.03, 0.115, 0.17, 0.225, 0.335, 0.39, 0.445, 0.555, 0.61, 0.665, 0.775, 0.83, 0.885, 0.96], // and for a clear match
    last: [0.04, 0.2, 0.36, 0.58, 0.8, 0.97], // and before a merge
    shift: 8, // and as many frames before and after, when a still doesn't match: each saving may move a video by a few
    soft: 0.5, // fine detail of a very small or soft copy, when nothing else differs
    tail: 20, // one sound may end this much before the other (20 a second; 7 at most in the trial)
    cut: 8, // and what is left out may be heard for only this long (7 at most in the trial)
    loud: 2, // (of a curve: more than a hiss)
    sound: 0.85, // the sounds of real copies agreed by more than 0.9, but for two of 133 without any
    piece: 0.3, // and no second of made-up copies, saved by several programs, differed by more than 0.25; other words are far above it
  };
  const filmAt = (secs) => [Math.min(FILM.at[0], secs / 2), ...FILM.at.slice(1).filter((t) => t < secs - 0.25)];
  // a, b: { secs, ar, H: the hashes one after another, flat: [], colour: [] }
  function filmsNear(a, b) {
    if (Math.abs(a.secs - b.secs) > FILM.secs || !shapesFit(a.ar, b.ar, 0)) return false;
    let seen = 0;
    let near = 0;
    for (let i = 0; i < Math.min(a.flat.length, b.flat.length); i++) {
      if (a.flat[i] || b.flat[i]) continue;
      seen++;
      if (colourGap(a.colour[i], b.colour[i]) <= FILM.tint && !far(a.H, i, b.H.subarray(i * WORDS, (i + 1) * WORDS), FILM.near)) near++;
    }
    return seen > 0 && near * 2 >= seen;
  }
  // Roughly alike: perhaps one moment, a few frames apart.
  const alike = (a, b) => !a.flat && !b.flat && colourGap(a.colour, b.colour) <= FILM.tint && !far(hash(a.grey), 0, hash(b.grey), FILM.near);
  // Roughly how different two stills are: which of a few frames is the same moment.
  function gap(a, b) {
    let t = 0;
    for (let i = 0; i < a.grey.length; i += 7) t += Math.abs(a.grey[i] - b.grey[i]);
    return t;
  }
  // sure: they are one video already, and only a scene of one of them is looked for: detail doesn't have to be seen then.
  function still(p, q, sure = false) {
    if (p.flat && q.flat) return { fine: 0, worst: 0, colour: colourGap(p.colour, q.colour), v: colourGap(p.colour, q.colour) <= LOOK.colour ? 'dark' : '' };
    if (p.flat || q.flat) return { fine: 0, worst: 255, colour: 255, v: '' };
    const m = compare(p, q);
    return { ...m, v: (sure || m.fine >= FILM.soft) && m.worst <= SAME.worst && m.colour <= SAME.colour ? 'clear' : verdict(m) };
  }
  function filmVerdict(stills) {
    const seen = stills.filter((m) => m.v !== 'dark');
    if (stills.some((m) => !m.v) || !seen.some((m) => m.fine >= FINE)) return { v: '', why: '' };
    const worst = Math.max(...seen.map((m) => m.worst));
    const colour = Math.max(...seen.map((m) => m.colour));
    // (A mark that is in most pictures of one of them, or in three that follow each other: a part of it. At one moment only, it is the saving.)
    const marked = seen.slice().sort((x, y) => x.at - y.at).map((m) => m.spot > CLEAR.spot || m.dye > CLEAR.dye);
    const odd = marked.filter(Boolean).length * 2 > seen.length || marked.some((x, i) => x && marked[i + 1] && marked[i + 2]);
    const why = seen.length < 2 ? 'few' : colour > SAME.colour ? 'colour' : odd || seen.some((m) => m.v !== 'clear') ? 'spot' : '';
    return { v: why ? 'look' : 'clear', why, fine: Math.min(...seen.map((m) => m.fine)), worst, colour };
  }
  function sameSound(a, b) {
    const all = Math.min(a.length, b.length);
    const alone = Math.min(FILM.tail, Math.max(8, all * 0.1)); // how much of each may be left out
    if (all < 3 || Math.abs(a.length - b.length) > alone) return false;
    let best = -1;
    let at = [];
    for (let lag = -10; lag <= 10; lag++) {
      const from = Math.max(0, lag);
      const n = Math.min(a.length - from, b.length - Math.max(0, -lag));
      if (n < Math.min(15, all) || Math.max(a.length, b.length) - n > alone) continue;
      const x = a.subarray(from, from + n);
      const y = b.subarray(Math.max(0, -lag), Math.max(0, -lag) + n);
      let mx = 0;
      let my = 0;
      for (let i = 0; i < n; i++) (mx += x[i]), (my += y[i]);
      mx /= n;
      my /= n;
      let xy = 0;
      let xx = 0;
      let yy = 0;
      for (let i = 0; i < n; i++) (xy += (x[i] - mx) * (y[i] - my)), (xx += (x[i] - mx) ** 2), (yy += (y[i] - my) ** 2);
      // (One steady tone in both: nothing goes up or down, so how loud it is counts.)
      const m = xx / n < 1e-4 && yy / n < 1e-4 ? (Math.abs(mx - my) < 0.2 ? 1 : 0) : xy / Math.sqrt(xx * yy + 1e-9);
      if (m > best) (best = m), (at = [x, y, n]);
    }
    if (best < FILM.sound || worstSecond(...at) > FILM.piece) return false;
    // What only one of them has, before or after the rest: silence, or no more than a saving cuts off.
    const heard = (s, part) => s.filter((v, i) => v > FILM.loud && (i < part.byteOffset / 4 - s.byteOffset / 4 || i >= part.byteOffset / 4 - s.byteOffset / 4 + part.length)).length;
    return heard(a, at[0]) <= FILM.cut && heard(b, at[1]) <= FILM.cut;
  }
  // How different their most different second is, once the one is made as loud as the other: other words at the end, music
  // laid under the pauses. What is nearly silent counts as silent: saving takes that away.
  function worstSecond(x, y) {
    const louder = y.map((v, i) => v - x[i]).sort()[x.length >> 1];
    const loud = (v) => Math.max(1.5, v);
    const n = Math.min(20, x.length);
    let sum = 0;
    let worst = 0;
    for (let i = 0; i < x.length; i++) {
      const d = (k) => Math.abs(loud(y[k] - louder) - loud(x[k]));
      sum += d(i) - (i >= n ? d(i - n) : 0);
      if (i >= n - 1) worst = Math.max(worst, sum / n);
    }
    return worst;
  }

  /*
   * Which photos belong together. pairs: [{ a, b, turn, fine, worst, colour }]; rules out(a, b): two photos that are never
   * one (taken at different moments, or kept apart by the person). A photo joins a group only when it matches every one in
   * it, the closest pairs first, so two shots of a burst are never brought together by a small copy that looks like both.
   * → [{ ids, clear, why: 'colour' | 'spot' | 'turn' | '', and of videos 'few' | 'part' | 'quiet' | 'sound' | 'unheard' }]
   */
  function groups(pairs, out = () => false) {
    const key = (a, b) => (a < b ? `${a} ${b}` : `${b} ${a}`);
    const by = new Map();
    for (const p of pairs) {
      const v = p.film ? p.v : verdict(p); // (a video's was made from all its stills)
      if (v && !out(p.a, p.b)) by.set(key(p.a, p.b), { ...p, v });
    }
    const list = [...by.values()].sort((x, y) => (x.v === y.v ? 0 : x.v === 'clear' ? -1 : 1) || x.worst + x.colour - (y.worst + y.colour) || (key(x.a, x.b) < key(y.a, y.b) ? -1 : 1));
    const of = new Map();
    for (const p of list) {
      const A = of.get(p.a) || [p.a];
      const B = of.get(p.b) || [p.b];
      if (A === B || !A.every((x) => B.every((y) => by.has(key(x, y))))) continue;
      const all = [...A, ...B];
      for (const x of all) of.set(x, all);
    }
    return [...new Set(of.values())].map((ids) => {
      const inside = ids.flatMap((x, i) => ids.slice(i + 1).map((y) => by.get(key(x, y))));
      const odd = inside.filter((p) => p.v !== 'clear');
      return { ids, clear: !odd.length, why: (odd.find((p) => p.film && p.why) || {}).why || (odd.some((p) => p.turn) ? 'turn' : odd.some((p) => p.colour > (p.film ? SAME : CLEAR).colour) ? 'colour' : odd.length ? 'spot' : ''), pairs: inside };
    });
  }

  const api = { SIDE, WORDS, NEAR, print, hash, turned, far, shapesFit, colourGap, compare, verdict, itsOwn, groups, CLEAR, LOOK, FILM, filmAt, filmsNear, alike, gap, still, filmVerdict, sameSound };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LLLookalike = api;
})(typeof self === 'object' ? self : globalThis);
