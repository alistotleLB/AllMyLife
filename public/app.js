/* AllMyLife — a layered timeline of your life. */
'use strict';
(() => {
  // ═══════════════════════════════════════════════════════════ constants
  const DAY = 864e5;
  const YEAR = 365.2425 * DAY;
  const MONTH = YEAR / 12;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const LS_DATA = 'allmylife.data.v1';
  const LS_VIEW = 'allmylife.view.v1';
  const FONT = '"Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,"Helvetica Neue",Arial,sans-serif';
  const F = { lane: `600 13px ${FONT}`, small: `600 11px ${FONT}` };
  const LANE_PAD = 8;
  const LANE_LH = 17; // the line height of a layer's name when it wraps
  const AXIS_H = 50;
  const OV_H = 58;
  const LABEL_MAX = 230;
  const MIN_SPAN = 20 * DAY;
  const MAX_SPAN = 160 * YEAR;
  const T_MIN = Date.UTC(1800, 0, 1);
  const T_MAX = Date.UTC(2200, 0, 1);
  const SIZE_DEFAULT = 32;
  const SIZE_MIN = 22;
  const SIZE_MAX = 110;
  const SIZE_PRESETS = [['Small', 24], ['Medium', 32], ['Large', 48], ['Huge', 76]];
  const PHOTO_NAME = /^[a-z0-9]{6,40}(?:\.thumb)?\.(?:jpe?g|png|webp|gif|avif|bmp)$/;
  // Videos (from a Facebook import) live beside the photos; the same pattern is in server.js.
  const VIDEO_NAME = /^[a-z0-9]{6,40}\.(?:mp4|webm)$/;
  const PHOTO_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'image/bmp': 'bmp' };
  const MAX_PHOTO = 40 * 1024 * 1024;
  // The most posts and videos one memory keeps. The Facebook import (import.js) stops at the same
  // numbers, so a memory it builds is never cut when the file is opened again.
  const DAY_POSTS = (window.LLImport && LLImport.MAX_DAY_POSTS) || 1000;
  const DAY_VIDEOS = (window.LLImport && LLImport.MAX_DAY_VIDEOS) || 200;

  const SWATCHES = [
    '#4f86e8', '#2aa9c4', '#2fae84', '#43a85a', '#8fb53a', '#e2a614', '#e8892d', '#e0663a',
    '#d9534f', '#e05577', '#d65aa6', '#a35fd0', '#7b62e0', '#5468c4', '#7d8796', '#a07855', '#3d4451',
  ];
  const DEFAULT_LAYERS = [
    { name: 'Country', icon: '🌍', glyph: 'globe', color: '#4f86e8', kind: 'period', places: 'country' },
    { name: 'Home', icon: '🏠', glyph: 'home', color: '#e8892d', kind: 'period' },
    { name: 'Relationships', icon: '❤️', glyph: 'heart', color: '#e05577', kind: 'period' },
    { name: 'Education', icon: '🎓', glyph: 'school', color: '#7b62e0', kind: 'period' },
    { name: 'Health', icon: '🩺', glyph: 'health', color: '#2fae84', kind: 'moment' },
    { name: 'Events', icon: '⭐', glyph: 'star', color: '#e2a614', kind: 'moment' },
  ];
  const DEFAULT_COLORS = [
    { name: 'Happy', hex: '#43a85a' },
    { name: 'Milestone', hex: '#e2a614' },
    { name: 'Difficult', hex: '#d9534f' },
    { name: 'Love', hex: '#d65aa6' },
    { name: 'Calm', hex: '#2aa9c4' },
    { name: 'Turning point', hex: '#7b62e0' },
  ];

  // Built-in line icons for layers (24×24, drawn with a stroke in the layer's color).
  // A layer stores the icon's id in `glyph` and a matching emoji in `icon`, so older builds still show something.
  const cir = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
  const GLYPHS = {
    globe: { label: 'Globe', emoji: '🌍', d: `${cir(12, 12, 9)}M3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9M12 3c-2.5 2.5-3.8 5.5-3.8 9s1.3 6.5 3.8 9` },
    plane: { label: 'Plane', emoji: '✈️', d: 'M16 10h4a2 2 0 0 1 0 4h-4l-4 7H9l2-7H7l-2 2H2l2-4-2-4h3l2 2h4L9 3h3z' },
    home: { label: 'Home', emoji: '🏠', d: 'M3.5 11.5 12 4l8.5 7.5M6 9.5V20h12V9.5M10 20v-5.5h4V20' },
    heart: { label: 'Heart', emoji: '❤️', d: 'M12 20s-8-4.8-8-10.4A4.4 4.4 0 0 1 12 7a4.4 4.4 0 0 1 8 2.6C20 15.2 12 20 12 20z' },
    school: { label: 'Education', emoji: '🎓', d: 'M2.5 9.5 12 5l9.5 4.5L12 14zM6.5 11.6v4.2c0 1.3 2.5 2.7 5.5 2.7s5.5-1.4 5.5-2.7v-4.2M21.5 9.5v5' },
    health: { label: 'Health', emoji: '🩺', d: `M6.5 3.5H5a1 1 0 0 0-1 1V9a4.5 4.5 0 0 0 9 0V4.5a1 1 0 0 0-1-1h-1.5M8.5 13.5v1a5 5 0 0 0 10 0V13${cir(18.5, 11, 2)}` },
    star: { label: 'Star', emoji: '⭐', d: 'M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z' },
    work: { label: 'Work', emoji: '💼', d: 'M4 7.5h16a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.5a1 1 0 0 1 1-1zM9 7.5v-2a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 13h18' },
    family: { label: 'Family', emoji: '👶', d: `${cir(9, 8, 3)}M3.5 19.5c0-3 2.5-5 5.5-5s5.5 2 5.5 5${cir(17, 9, 2.3)}M16.5 14.6c2.4 0 4 1.8 4 4.4` },
    paw: { label: 'Pets', emoji: '🐾', d: `${cir(6.5, 10, 1.7)}${cir(10, 6.2, 1.7)}${cir(14, 6.2, 1.7)}${cir(17.5, 10, 1.7)}M12 11.5c-3 0-5.5 4-5.5 6 0 1.6 1.4 2.2 2.8 2.2 1.1 0 1.8-.6 2.7-.6s1.6.6 2.7.6c1.4 0 2.8-.6 2.8-2.2 0-2-2.5-6-5.5-6z` },
    music: { label: 'Music', emoji: '🎵', d: `M9 18V5.5l11-2V16${cir(6.5, 18, 2.5)}${cir(17.5, 16, 2.5)}` },
    sport: { label: 'Sport', emoji: '⚽', d: `${cir(12, 12, 9)}M12 7.5l4.3 3.1-1.6 5H9.3l-1.6-5zM12 3v4.5M3.6 9.6l4.1 1M20.4 9.6l-4.1 1M6.6 19.3l2.7-3.7M17.4 19.3l-2.7-3.7` },
    fitness: { label: 'Fitness', emoji: '🏋️', d: 'M6.5 6.5v11M17.5 6.5v11M3.5 9.5v5M20.5 9.5v5M6.5 12h11' },
    money: { label: 'Money', emoji: '💰', d: `M3 6.5h18v11H3z${cir(12, 12, 2.6)}M6.5 10v4M17.5 10v4` },
    car: { label: 'Car', emoji: '🚗', d: `M5 16.5H3.5v-4l2-5h13l2 5v4H19M4 12.5h16M9 16.5h6${cir(7, 16.5, 2)}${cir(17, 16.5, 2)}` },
    book: { label: 'Books', emoji: '📚', d: 'M3 5.5c3-1.3 6-1.3 9 .5 3-1.8 6-1.8 9-.5v13c-3-1.3-6-1.3-9 .5-3-1.8-6-1.8-9-.5zM12 6v13' },
    art: { label: 'Art', emoji: '🎨', d: `M12 3a9 9 0 0 0 0 18c1.2 0 1.8-.8 1.8-1.7 0-1.3-1-1.6-1-2.8 0-1 .8-1.6 1.8-1.6H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3z${cir(7.5, 11, 1)}${cir(10, 7, 1)}${cir(15, 7.5, 1)}` },
    camera: { label: 'Photos', emoji: '📷', d: `M4 7.5h3L8.5 5h7L17 7.5h3a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.5a1 1 0 0 1 1-1z${cir(12, 13.5, 3.5)}` },
    trophy: { label: 'Achievements', emoji: '🏆', d: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H5v1.5A2.5 2.5 0 0 0 7.5 10H8M16 6h3v1.5a2.5 2.5 0 0 1-2.5 2.5H16M12 13v4M8.5 20.5h7M9.5 17h5l.5 3.5H9z' },
    food: { label: 'Food', emoji: '🍳', d: 'M7 3v18M4.5 3v5a2.5 2.5 0 0 0 5 0V3M17.5 21V3c-2.3 1.2-3.5 3.6-3.5 7v3.5h3.5' },
    idea: { label: 'Ideas', emoji: '💡', d: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z' },
    sparkle: { label: 'Faith', emoji: '🙏', d: 'M12 3.5c.7 4.8 2.7 6.8 7.5 7.5-4.8.7-6.8 2.7-7.5 7.5-.7-4.8-2.7-6.8-7.5-7.5 4.8-.7 6.8-2.7 7.5-7.5zM19 17.5v4M17 19.5h4' },
    pin: { label: 'Place', emoji: '📍', d: `M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z${cir(12, 10, 2.3)}` },
    building: { label: 'Building', emoji: '🏢', d: 'M5 21V4h9v17M14 9h5v12M3 21h18M8 8h3M8 12h3M8 16h3M16.5 13h.01M16.5 17h.01' },
    mountain: { label: 'Outdoors', emoji: '⛰️', d: 'M2.5 19.5 9 8.5l4 6.5 2-3 6.5 7.5z' },
    leaf: { label: 'Nature', emoji: '🌿', d: 'M5 19c0-8 5-14 15-14 0 10-6 15-14 15M5 19c3-4 6-7 10-9' },
    gift: { label: 'Gifts', emoji: '🎁', d: 'M4 9h16v3H4zM5 12v8.5h14V12M12 9v11.5M12 9C10.5 5 7 4.5 7 6.8 7 8.5 9.5 9 12 9zm0 0c1.5-4 5-4.5 5-2.2C17 8.5 14.5 9 12 9z' },
    flag: { label: 'Goals', emoji: '🚩', d: 'M5 21V4M5 4.5c4-2 7 2 14 0v9c-7 2-10-2-14 0' },
    laptop: { label: 'Tech', emoji: '💻', d: 'M5 6h14v9H5zM3 18.5h18' },
    film: { label: 'Movies', emoji: '🎬', d: 'M4.5 4h15a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8 4v16M16 4v16M3.5 8.5H8M3.5 15.5H8M16 8.5h4.5M16 15.5h4.5M8 12h8' },
    tv: { label: 'Series', emoji: '📺', d: 'M4 6.5h16a1 1 0 0 1 1 1V17a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7.5a1 1 0 0 1 1-1zM9 21h6M8.5 3l3.5 3.5L15.5 3' },
    game: { label: 'Games', emoji: '🎮', d: 'M7 8h10a4 4 0 0 1 4 4v1.5a3 3 0 0 1-5.4 1.8L14.5 14h-5l-1.1 1.3A3 3 0 0 1 3 13.5V12a4 4 0 0 1 4-4zM8 10.5v3M6.5 12h3M15.5 11.5h.01M17.5 13h.01' },
    sun: { label: 'Sun', emoji: '☀️', d: `${cir(12, 12, 4)}M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4` },
  };
  // Older files have only an emoji (or nothing): pick the matching line icon from the emoji, then the name.
  const GLYPH_BY_EMOJI = { '🌎': 'globe', '🌏': 'globe', '🏡': 'home', '❤': 'heart', '🌟': 'star', '🎶': 'music', '🧠': 'idea', '📖': 'book' };
  for (const [id, g] of Object.entries(GLYPHS)) GLYPH_BY_EMOJI[g.emoji.replace(/️/g, '')] = id;
  const GLYPH_BY_NAME = [
    [/^countr(y|ies)$/, 'globe'], [/^travels?|trips?$/, 'plane'], [/^homes?|houses?$/, 'home'], [/^relationships?|love$/, 'heart'],
    [/^education|school|studies$/, 'school'], [/^health$/, 'health'], [/^events?$/, 'star'], [/^work|career|jobs?$/, 'work'],
    [/^family|kids|children$/, 'family'], [/^pets?$/, 'paw'], [/^music$/, 'music'], [/^movies|films?$/, 'film'], [/^series|tv|tv shows$/, 'tv'], [/^games?$/, 'game'], [/^sports?$/, 'sport'], [/^money|finances?$/, 'money'],
  ];
  function guessGlyph(icon, name) {
    const e = strOf(icon).replace(/️/g, '').trim();
    if (e && GLYPH_BY_EMOJI[e]) return GLYPH_BY_EMOJI[e];
    if (e) return ''; // an emoji we have no icon for stays an emoji
    const n = strOf(name).trim().toLowerCase();
    const hit = GLYPH_BY_NAME.find(([re]) => re.test(n));
    return hit ? hit[1] : '';
  }
  // The layer's mark as HTML: its line icon in its color, else its emoji, else a color dot.
  function layerMark(l, cls = 'lmark') {
    if (l.glyph && GLYPHS[l.glyph]) return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" style="color:${l.color}"><path d="${GLYPHS[l.glyph].d}"/></svg>`;
    if (l.icon) return `<span class="${cls} emo" aria-hidden="true">${esc(l.icon)}</span>`;
    return `<span class="${cls} ldot" aria-hidden="true" style="background:${l.color}"></span>`;
  }
  // A layer of countries (the Country layer): its memories are countries, added by clicking the layer.
  function isCountryLayer(l) {
    return !!l && l.places === 'country';
  }
  // An Education layer (its icon, or the name it was given): its memories can have a degree.
  function isEducationLayer(l) {
    return !!l && (l.glyph === 'school' || /^(education|schools?|studies|university)$/i.test(String(l.name || '').trim()));
  }
  const LANE_HINTS = {
    country: 'Which countries have you lived in? Click where each one starts.',
    home: 'Every home you have lived in — click where it starts.',
    relationships: 'Family, friends, partners — click to add someone.',
    education: 'Schools, courses, degrees — click to add one.',
    health: 'Illnesses, injuries, recoveries — click to add.',
    events: 'Trips, big days, achievements — click to add.',
  };
  const ICON = {
    eye: '<svg viewBox="0 0 20 20"><path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10z"/><circle cx="10" cy="10" r="2.4"/></svg>',
    eyeOff: '<svg viewBox="0 0 20 20"><path d="M3 3l14 14M8.3 5.7A7.6 7.6 0 0 1 10 4.5c5 0 8 5.5 8 5.5a13 13 0 0 1-2.4 3M12.2 14.9a7 7 0 0 1-2.2.6c-5 0-8-5.5-8-5.5a13.4 13.4 0 0 1 3.1-3.7"/></svg>',
    pencil: '<svg viewBox="0 0 20 20"><path d="M13.6 3.6a1.8 1.8 0 0 1 2.6 2.6L7 15.4l-3.5 1 1-3.5z"/></svg>',
    link: '<svg viewBox="0 0 20 20"><path d="M8.5 11.5a3.5 3.5 0 0 0 5 0l2.5-2.5a3.5 3.5 0 0 0-5-5l-1 1M11.5 8.5a3.5 3.5 0 0 0-5 0L4 11a3.5 3.5 0 0 0 5 5l1-1"/></svg>',
    // The memory form's small marks: a map pin, a ▾ for its menus and a +.
    pin: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 17.5s-5.5-5-5.5-9.2a5.5 5.5 0 0 1 11 0c0 4.2-5.5 9.2-5.5 9.2z"/><circle cx="10" cy="8.3" r="1.9"/></svg>',
    chev: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 8 4 4 4-4"/></svg>',
    plus: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11"/></svg>',
  };

  // ═══════════════════════════════════════════════════════════ helpers
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const r1 = (v) => Math.round(v * 10) / 10;
  const pad2 = (n) => String(n).padStart(2, '0');
  const nowIso = () => new Date().toISOString();
  const isHex = (s) => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);
  // Text and numbers from a file: only a string (or a number) counts, anything else is empty. String()
  // or Number() on an object from a crafted file (a null toString) throws and would stop the timeline opening.
  const strOf = (v) => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
  const numOf = (v) => (typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  // Letters and digits only: "Mum (Ngozi)" is MN, not M( (2.3.0).
  const initials = (name) => (name.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’-]*/gu) || [name.trim() || '?']).slice(0, 2).map((w) => Array.from(w)[0].toUpperCase()).join('');
  // Each person gets a steady color from their name.
  function personColor(p) {
    let h = 0;
    for (const ch of p.name) h = (h * 31 + ch.codePointAt(0)) >>> 0;
    return ['#4f86e8', '#2aa9c4', '#2fae84', '#8fb53a', '#e2a614', '#e8892d', '#e0663a', '#e05577', '#d65aa6', '#a35fd0', '#7b62e0', '#5468c4'][h % 12];
  }
  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const lsGet = (k) => {
    try { return localStorage.getItem(k); } catch { return null; }
  };
  const lsSet = (k, v) => {
    try { localStorage.setItem(k, v); return true; } catch { return false; }
  };
  const photoUrl = (name) => `photos/${name}`;
  const blobToDataUrl = (b) =>
    new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(b);
    });

  // Only real web links (http/https). "example.com" becomes "https://example.com".
  function cleanUrl(s) {
    let v = strOf(s).trim();
    if (!v) return null;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = `https://${v}`;
    try {
      const u = new URL(v);
      return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
    } catch {
      return null;
    }
  }
  function linkLabel(url) {
    try {
      const u = new URL(url);
      return u.hostname.replace(/^www\./, '') + (u.pathname.length > 1 ? u.pathname.replace(/\/$/, '') : '');
    } catch {
      return url;
    }
  }
  // A movie, series, song or game on its own keeps its poster (soloCover) until you star one of its photos.
  const coverOf = (ev) => (ev.photos && ev.photos.length && !ev.noCover ? ev.photos.find((p) => p.id === ev.cover) || (ev.solo ? null : ev.photos[0]) : null);
  // No photo but a video: its still stands in as the timeline thumbnail (2.4.0).
  const videoStill = (ev) => {
    const v = !ev.noCover && !(ev.photos && ev.photos.length) && (ev.videos || []).find((x) => x.poster);
    return v ? { id: v.id, thumb: v.poster, still: true } : null;
  };
  const cleanTag = (s) => strOf(s).trim().replace(/^#+/, '').replace(/\s+/g, ' ').slice(0, 40);
  const cleanTags = (a) => [...new Set((Array.isArray(a) ? a : []).map(cleanTag).filter(Boolean))];
  // A place: a name, and where it is on the map if known.
  function cleanPlace(p) {
    if (!p || typeof p !== 'object') return null;
    const name = strOf(p.name).trim().slice(0, 120);
    if (!name) return null;
    const lat = numOf(p.lat);
    const lon = numOf(p.lon);
    const ok = p.lat != null && p.lon != null && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
    return { name, lat: ok ? Math.round(lat * 1e5) / 1e5 : null, lon: ok ? Math.round(lon * 1e5) / 1e5 : null, cc: fits(/^[A-Z]{2}$/, p.cc) ? p.cc : '' };
  }

  // ═══════════════════════════════════════════════════════════ dates
  // Dates are stored as "YYYY", "YYYY-MM" or "YYYY-MM-DD" so fuzzy memories stay fuzzy.
  function parseD(s) {
    const m = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?$/.exec(strOf(s));
    if (!m) return null;
    return { y: +m[1], m: m[2] ? +m[2] : 0, d: m[3] ? +m[3] : 0 };
  }
  function dStart(s) {
    const p = parseD(s);
    return Date.UTC(p.y, (p.m || 1) - 1, p.d || 1);
  }
  function dEnd(s) {
    const p = parseD(s);
    if (p.d) return Date.UTC(p.y, p.m - 1, p.d + 1);
    if (p.m) return Date.UTC(p.y, p.m, 1);
    return Date.UTC(p.y + 1, 0, 1);
  }
  function fmtD(s) {
    const p = parseD(s);
    if (!p) return '';
    if (p.d) return `${p.d} ${MONTHS[p.m - 1]} ${p.y}`;
    if (p.m) return `${MONTHS[p.m - 1]} ${p.y}`;
    return String(p.y);
  }
  function buildD(y, m, d) {
    if (!y) return '';
    let s = String(y);
    if (m) {
      s += `-${pad2(m)}`;
      if (d) s += `-${pad2(d)}`;
    }
    return s;
  }
  function msToD(t, prec) {
    const dt = new Date(t);
    const y = dt.getUTCFullYear();
    if (prec === 'y') return String(y);
    if (prec === 'm') return `${y}-${pad2(dt.getUTCMonth() + 1)}`;
    return `${y}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
  }
  // How precise a date is: a year ('y'), a month ('m') or a day ('d').
  const PREC_RANK = { y: 0, m: 1, d: 2 };
  const UNIT_MS = { y: YEAR, m: MONTH, d: DAY };
  const precOf = (s) => {
    const p = parseD(s);
    return p.d ? 'd' : p.m ? 'm' : 'y';
  };
  // Makes a date at least as precise as unit u without moving it: a start keeps its first day
  // ("2003" → "2003-01"), an end its last ("2008" → "2008-12"), a moment its middle ("2003" → "2003-07").
  function refineD(s, u, side) {
    if (PREC_RANK[precOf(s)] >= PREC_RANK[u]) return s;
    const t = side === 'end' ? dEnd(s) - 1 : side === 'mid' ? (dStart(s) + dEnd(s)) / 2 : dStart(s);
    return msToD(t, u);
  }
  // Moves a date n steps of unit u. Zero steps leaves it exactly as it was.
  const stepD = (s, n, u, side) => (n ? shiftD(refineD(s, u, side), n, u) : s);
  // Moves a date by k whole years, months or days. The date must be at least as precise as the unit.
  function shiftD(s, k, u) {
    if (!k) return s;
    const p = parseD(s);
    if (u === 'd') return msToD(Date.UTC(p.y, p.m - 1, p.d + k), 'd');
    let y = p.y + (u === 'y' ? k : 0);
    let m = p.m;
    if (u === 'm') {
      const n = p.y * 12 + p.m - 1 + k;
      y = Math.floor(n / 12);
      m = n - y * 12 + 1;
    }
    const d = p.d ? Math.min(p.d, new Date(Date.UTC(y, m, 0)).getUTCDate()) : 0; // 31 Mar − 1 month = 28/29 Feb
    return buildD(y, m, d);
  }
  // The year, month or day boundary nearest to t.
  function nearestBoundary(t, u) {
    if (u === 'd') return Math.round(t / DAY) * DAY;
    const dt = new Date(t);
    const y = dt.getUTCFullYear();
    const mo = dt.getUTCMonth();
    const a = u === 'y' ? Date.UTC(y, 0, 1) : Date.UTC(y, mo, 1);
    const b = u === 'y' ? Date.UTC(y + 1, 0, 1) : Date.UTC(y, mo + 1, 1);
    return t - a < b - t ? a : b;
  }
  function todayLabel() {
    const d = new Date();
    return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  }
  function todayFileStamp() {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }
  // A backup's file name carries the time too, so a second backup on the same day gets its own name:
  // "2026-12-10 18.29" (a dot, since Windows file names can't hold a colon).
  function backupFileStamp() {
    const d = new Date();
    return `${todayFileStamp()} ${pad2(d.getHours())}.${pad2(d.getMinutes())}`;
  }
  // A stored date AllMyLife can draw: a real year (1800 to 2200), month and day, or '' when it isn't one.
  function cleanD(v) {
    const p = parseD(v);
    const m = /^\d{4}(?:-(\d{1,2}))?(?:-(\d{1,2}))?$/.exec(strOf(v));
    if (!p || !m || p.y < 1800 || p.y > 2200 || (m[1] !== undefined && (p.m < 1 || p.m > 12)) || (m[2] !== undefined && p.d < 1)) return '';
    if (p.d && new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDate() !== p.d) return '';
    return String(v);
  }
  // Ids go into the page's markup, so only plain ones are kept. Anything else, or a repeat,
  // gets a new id; fix.ref(old) gives the id that replaced an old one, for links between lists.
  const ID_OK = /^[A-Za-z0-9_-]{1,64}$/;
  function idFixer() {
    const seen = new Set();
    const map = new Map();
    const fix = (raw) => {
      const s = typeof raw === 'string' || typeof raw === 'number' ? String(raw) : '';
      const id = ID_OK.test(s) && !seen.has(s) ? s : uid();
      seen.add(id);
      if (s && !map.has(s)) map.set(s, id);
      return id;
    };
    fix.ref = (raw) => (typeof raw === 'string' || typeof raw === 'number' ? map.get(String(raw)) ?? null : null);
    return fix;
  }
  // What an import adds to a memory (docs/plans/facebook-import-spec.md, section 5). Every field is
  // optional and left out when empty, so a file with none of them is saved exactly as before.
  const KEY_OK = /^[A-Za-z0-9:._-]{1,96}$/;
  const TIME_OK = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/;
  const textOf = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const fits = (re, v) => typeof v === 'string' && re.test(v); // re.test(undefined) would test "undefined"
  function mediaExtras(o, m) {
    if (fits(KEY_OK, m.key)) o.key = m.key;
    if (fits(TIME_OK, m.time)) o.time = m.time;
    const cap = textOf(m.cap, 2000);
    if (cap) o.cap = cap;
    const album = textOf(m.album, 120);
    if (album) o.album = album;
    if (m.story === true) o.story = true;
    // Other Facebook keys of the same picture (it was in the backup twice), so it isn't imported again.
    const keys = Array.isArray(m.keys) ? [...new Set(m.keys.filter((k) => fits(KEY_OK, k) && k !== o.key))].slice(0, 20) : [];
    if (keys.length) o.keys = keys;
    return o;
  }
  // What you removed from imported days, so a later import doesn't bring it back: post keys and
  // picture keys, kept in the file's top level (left out while both are empty).
  const REMOVED_MAX = 100000;
  function removedImports(r) {
    if (!r || typeof r !== 'object') return null;
    const keys = (a) => [...new Set((Array.isArray(a) ? a : []).filter((k) => fits(KEY_OK, k)))].slice(-REMOVED_MAX);
    const posts = keys(r.posts);
    const media = keys(r.media); // taken off a photos-layer day
    const postMedia = keys(r.postMedia); // taken off a posts-layer day
    const failed = keys(r.failed); // files an import couldn't use (not a picture, can't be played, too big)
    if (!(posts.length || media.length || postMedia.length || failed.length)) return null;
    if (!failed.length) return { posts, media, postMedia };
    // failedIn: the AllMyLife version that wrote failed (after an update they are tried again).
    const failedIn = typeof r.failedIn === 'string' && /^\d+\.\d+\.\d+[\w.-]{0,20}$/.test(r.failedIn) ? r.failedIn : '';
    return failedIn ? { posts, media, postMedia, failed, failedIn } : { posts, media, postMedia, failed };
  }
  // A post's own details, edited in the day sheet. Every field is optional and left out when empty.
  function postDetails(r, p, refs) {
    const code = refs.colorId.ref(p.colorId);
    if (code) r.colorId = code;
    const people = [...new Set((Array.isArray(p.people) ? p.people : []).map(refs.personId.ref).filter(Boolean))];
    if (people.length) r.people = people;
    const tags = cleanTags(p.tags);
    if (tags.length) r.tags = tags;
    // Fixed once every memory is read (see normalize).
    const rel = (Array.isArray(p.related) ? p.related : []).filter((x) => typeof x === 'string' || typeof x === 'number').map(String);
    if (rel.length) r.related = rel;
  }
  function importedParts(e, videos, photoId, videoId, refs) {
    const out = {};
    const src = e.source;
    if (src && typeof src === 'object' && fits(/^[a-z]{1,20}$/, src.kind) && (src.part === 'posts' || src.part === 'media') && fits(/^\d{4}-\d\d-\d\d$/, src.day) && cleanD(src.day)) {
      out.source = { kind: src.kind, part: src.part, day: src.day };
      // A day of posts with pictures, on the photos layer (added in 1.15.0).
      if (src.part === 'posts' && src.pics === true) out.source.pics = true;
    }
    const postId = idFixer();
    // References point at photos and videos in this same memory, through their (maybe fixed) ids.
    const mediaRefs = (list, fix, have) => [...new Set((Array.isArray(list) ? list : []).map(fix.ref).filter((id) => id && have.has(id)))];
    const photoIds = new Set();
    const videoIds = new Set(videos.map((v) => v.id));
    for (const raw of Array.isArray(e.photos) ? e.photos : []) {
      const id = raw && photoId.ref(raw.id);
      if (id) photoIds.add(id);
    }
    const posts = (Array.isArray(e.posts) ? e.posts : [])
      .filter((p) => p && typeof p === 'object')
      .slice(0, DAY_POSTS)
      .map((p) => {
        const r = {
          id: postId(p.id),
          key: fits(KEY_OK, p.key) ? p.key : '',
          time: fits(TIME_OK, p.time) ? p.time : '',
          cat: fits(/^[a-z][a-z0-9-]{0,23}$/, p.cat) ? p.cat : 'other', // a pattern: a newer build's categories survive
          title: textOf(p.title, 200),
          text: textOf(p.text, 70000),
        };
        const links = (Array.isArray(p.links) ? p.links : [])
          .filter((l) => l && typeof l.url === 'string' && l.url.length <= 2048)
          .map((l) => ({ url: cleanUrl(l.url), label: textOf(l.label, 300) }))
          .filter((l) => l.url && /^https?:\/\//.test(l.url) && l.url.length <= 2048)
          .slice(0, 10);
        if (links.length) r.links = links;
        // The post's own page on its platform (a newer field): https only.
        const url = typeof p.url === 'string' && p.url.length <= 2048 ? cleanUrl(p.url) : '';
        if (/^https:\/\//i.test(url)) r.url = url;
        const place = cleanPlace(p.place);
        if (place) r.place = { name: place.name, lat: place.lat, lon: place.lon, ...(place.cc ? { cc: place.cc } : {}) };
        const item = textOf(p.item, 200);
        if (item) r.item = item;
        const wth = textOf(p.with, 300);
        if (wth) r.with = wth;
        const ph = mediaRefs(p.photos, photoId, photoIds);
        if (ph.length) r.photos = ph;
        const vs = mediaRefs(p.videos, videoId, videoIds);
        if (vs.length) r.videos = vs;
        if (refs) postDetails(r, p, refs);
        return r;
      });
    if (posts.length) out.posts = posts;
    if (videos.length) out.videos = videos;
    return out;
  }
  const yearOrNull = (v) => {
    const n = parseInt(strOf(v), 10);
    return n >= 1800 && n <= 2200 ? n : null;
  };

  // ═══════════════════════════════════════════════════════════ state
  const S = {
    data: null,
    view: null,
    layout: null,
    sel: null,
    search: '',
    lastLayerId: null,
    cursorX: null,
    popAnchor: null,
    popOpenedAt: 0,
    popJustClosed: false,
    popOnClose: null,
    ovRange: null,
    evDrag: null, // { id, orig, row } while a memory is being dragged
    multi: new Set(), // memories picked with Shift + click (or a Shift + drag box)
    tq: null, // the time you searched for ("2011", "age 15"), as { a, b, label }
    ageTq: null, // a bare number ("32") also offers "Go to age 32"
    filter: null, // { type: 'person' | 'tag', id } — highlights only those memories
    keepEv: null, // a memory being brought into view: always drawn, even far down a long timeline
    importing: 0, // photos are being uploaded and turned into memories: a count, one per running import
    uploads: 0, // single photos and videos on their way to the photos folder (a form, a profile picture)
    flash: null, // memories an undo or redo just changed: they glow for a moment
  };

  const chapterById = (id) => S.data.chapters.find((c) => c.id === id);
  const personById = (id) => S.data.people.find((p) => p.id === id);
  const personByName = (name) => S.data.people.find((p) => p.name.toLowerCase() === name.trim().toLowerCase());
  // A person's profile (2.3.0): every field optional and left out when empty, so older files stay the
  // same. rel is one of REL's keys; met is a date like a memory's ("2001", "2001-09", "2001-09-14");
  // cc and country are the country's code and name; photo (the round profile picture) and cover (the
  // optional header photo) are stored like a memory's photo.
  const REL = { family: 'Family', partner: 'Significant other', friend: 'Friend', coworker: 'Coworker', teacher: 'Teacher' };
  const PERSON_TEXT = { how: 600, phone: 40, email: 120, notes: 4000, country: 80 };
  const PERSON_PICS = ['photo', 'cover'];
  function personProfile(p, out) {
    for (const k of PERSON_PICS) {
      const ph = p[k];
      if (!ph || typeof ph !== 'object' || !PHOTO_NAME.test(strOf(ph.file)) || !PHOTO_NAME.test(strOf(ph.thumb))) continue;
      out[k] = { id: ID_OK.test(strOf(ph.id)) ? strOf(ph.id) : uid(), file: ph.file, thumb: ph.thumb };
      if (numOf(ph.w) > 0 && numOf(ph.h) > 0) Object.assign(out[k], { w: numOf(ph.w), h: numOf(ph.h) });
    }
    if (Object.hasOwn(REL, strOf(p.rel))) out.rel = p.rel;
    const met = cleanD(p.met);
    if (met) out.met = met;
    const cc = strOf(p.cc).toUpperCase();
    if (/^[A-Z]{2}$/.test(cc)) out.cc = cc;
    for (const [k, max] of Object.entries(PERSON_TEXT)) {
      const v = (k === 'notes' || k === 'how' ? strOf(p[k]).replace(/\r\n?/g, '\n') : strOf(p[k]).replace(/\s+/g, ' ')).trim().slice(0, max);
      if (v) out[k] = v;
    }
    return out;
  }
  // An imported day's posts can each carry their own color code, people, tags, place and linked
  // memories (edited one post at a time in the day sheet). A day counts as having them when the day
  // itself or any of its posts does.
  const postsOf = (ev) => (ev && Array.isArray(ev.posts) ? ev.posts : []);
  const withPosts = (ev, k) => {
    const own = (ev && ev[k]) || [];
    const ps = postsOf(ev);
    return ps.length ? [...new Set([...own, ...ps.flatMap((p) => p[k] || [])])] : own;
  };
  const evPeopleIds = (ev) => withPosts(ev, 'people');
  const evTags = (ev) => withPosts(ev, 'tags');
  const evRelatedIds = (ev) => withPosts(ev, 'related');
  const evCodeIds = (ev) => [...new Set([ev.colorId, ...postsOf(ev).map((p) => p.colorId)].filter(Boolean))];
  // Places with a spot on the map: the day's own, then each post's.
  // One pin per spot: places closer than about a kilometre share it (the map, and "Show on the timeline").
  const placeKey = (pl) => `${Number(pl.lat).toFixed(2)},${Number(pl.lon).toFixed(2)}`;
  function evPlaces(ev) {
    const out = [];
    for (const pl of [ev.place, ...postsOf(ev).map((p) => p.place)]) {
      if (pl && pl.lat != null && pl.lon != null && !out.some((x) => x.lat === pl.lat && x.lon === pl.lon)) out.push(pl);
    }
    return out;
  }
  const peopleOf = (ev) => evPeopleIds(ev).map(personById).filter(Boolean);
  // Links between memories go both ways: if A points to B, B shows A too.
  const relatedOf = (ev) =>
    [...new Set([...evRelatedIds(ev), ...S.data.events.filter((x) => x !== ev && evRelatedIds(x).includes(ev.id)).map((x) => x.id)])]
      .map(eventById)
      .filter(Boolean);
  function allTags() {
    const n = new Map();
    for (const ev of S.data.events) for (const t of evTags(ev)) n.set(t, (n.get(t) || 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }
  function personCounts() {
    const n = new Map();
    for (const ev of S.data.events) for (const id of evPeopleIds(ev)) n.set(id, (n.get(id) || 0) + 1);
    return n;
  }
  function codeCounts() {
    const n = new Map();
    for (const ev of S.data.events) for (const id of evCodeIds(ev)) n.set(id, (n.get(id) || 0) + 1);
    return n;
  }
  function peopleWithMemories() {
    const n = personCounts();
    return S.data.people.filter((p) => n.get(p.id));
  }
  // "Known since 2009 · 17 years" — from the first and last memories with someone.
  function personSpan(id) {
    const evs = S.data.events.filter((e) => e.start && evPeopleIds(e).includes(id));
    if (!evs.length) return null;
    const a = Math.min(...evs.map((e) => extent(e).a));
    const b = Math.max(...evs.map((e) => extent(e).b));
    const years = Math.max(0, Math.round((Math.min(b, Date.now()) - a) / YEAR));
    return { a, b, years, text: `since ${new Date(a).getUTCFullYear()}${years >= 1 ? ` · ${plural(years, 'year', 'years')}` : ''}` };
  }
  const layerById = (id) => S.data.layers.find((l) => l.id === id);
  const colorById = (id) => S.data.colors.find((c) => c.id === id);
  const eventById = (id) => S.data.events.find((e) => e.id === id);
  const visibleLayers = () => S.data.layers.filter((l) => !l.hidden);

  function freshData(keepSettings) {
    return {
      app: 'AllMyLife',
      version: 3, // 3: memories may hold source, posts and videos (all optional, left out when empty)
      settings: keepSettings ? { ...keepSettings } : { name: '', birth: '', theme: 'auto', startYear: null, endYear: null, photoPosts: true },
      layers: DEFAULT_LAYERS.map((l) => ({ id: uid(), hidden: false, size: SIZE_DEFAULT, ...l })),
      colors: DEFAULT_COLORS.map((c) => ({ id: uid(), ...c })),
      chapters: [],
      people: [],
      events: [],
      songs: [], // songs in memories (1.12.0): one record per song, memories point at them (ev.songs)
      titles: [], // movies, series and games in memories (1.15.0): one record each, memories point at them (ev.titles)
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
  }

  // Fields a newer AllMyLife wrote that this one doesn't know are kept as they are (from 1.12.0), so
  // opening and saving a file never loses them. Known fields are always checked, never copied raw.
  const KNOWN = {
    top: ['app', 'version', 'settings', 'layers', 'colors', 'chapters', 'people', 'events', 'songs', 'titles', 'removedImports', 'createdAt', 'updatedAt', 'profiles'],
    settings: ['name', 'birth', 'theme', 'startYear', 'endYear', 'tourDone', 'seenVersion', 'updatedFrom', 'socialLayers', 'photoPosts', 'oneLayer'],
    event: ['id', 'layerId', 'title', 'start', 'end', 'ongoing', 'approx', 'locked', 'colorId', 'hex', 'notes', 'photos', 'cover', 'noCover', 'links', 'people', 'tags', 'related', 'place', 'createdAt', 'updatedAt', 'source', 'posts', 'videos', 'songs', 'degree', 'titles', 'solo', 'rating', 'released'],
    song: ['id', 'title', 'versionTitle', 'artist', 'album', 'year', 'length', 'kind', 'ids', 'cover', 'link', 'byHand', 'idsChecked'],
    person: ['id', 'name', 'photo', 'cover', 'rel', 'met', 'cc', 'country', 'how', 'phone', 'email', 'notes'],
    title: ['id', 'kind', 'title', 'original', 'year', 'endYear', 'ongoing', 'by', 'length', 'seasons', 'platforms', 'ids', 'cover', 'link', 'byHand', 'needsDetails', 'synopsis', 'backdrop', 'cast', 'shared', 'released'],
  };
  function keepUnknown(out, from, known) {
    if (!from || typeof from !== 'object') return out;
    for (const k of Object.keys(from)) {
      if (known.includes(k) || Object.hasOwn(out, k) || k === '__proto__' || k === 'constructor' || k === 'prototype' || from[k] === undefined) continue;
      out[k] = from[k];
    }
    return out;
  }
  // The timeline as saved: S.data plus `profiles`, each person's details again, by id. An AllMyLife
  // before 2.3.0 keeps people as a name only (and only those in a memory) but keeps this copy when it
  // saves, and its clean-up sees the photos named in it, so normalize can bring the profiles back.
  function fileText(data, space) {
    const profiles = {};
    for (const { id, ...rest } of data.people || []) profiles[id] = rest;
    return JSON.stringify({ ...data, profiles }, null, space);
  }
  const SONGS_MAX = 20000; // songs in a timeline
  const EV_SONGS = 50; // songs in one memory
  const TITLES_MAX = 20000; // movies, series and games in a timeline
  const EV_TITLES = 50; // in one memory

  function normalize(d) {
    if (!d || typeof d !== 'object' || !Array.isArray(d.events)) throw new Error('this is not an AllMyLife file');
    const out = freshData();
    const st = d.settings && typeof d.settings === 'object' ? d.settings : {};
    out.settings = {
      name: strOf(st.name).slice(0, 60),
      birth: cleanD(st.birth),
      theme: ['auto', 'light', 'dark'].includes(st.theme) ? st.theme : 'auto',
      startYear: yearOrNull(st.startYear),
      endYear: yearOrNull(st.endYear),
    };
    if (out.settings.startYear && out.settings.endYear && out.settings.endYear < out.settings.startYear) out.settings.endYear = null;
    // The first-run tour: false = it was started but not finished (it starts again). Missing = never auto-start.
    if (typeof st.tourDone === 'boolean') out.settings.tourDone = st.tourDone;
    // The last version whose What's new was shown (or skipped on a fresh start).
    if (fits(/^\d+\.\d+\.\d+$/, st.seenVersion)) out.settings.seenVersion = st.seenVersion;
    // The version before that one, so About can show everything since it again.
    if (fits(/^\d+\.\d+\.\d+$/, st.updatedFrom)) out.settings.updatedFrom = st.updatedFrom;
    // Imported social media memories: on layers of their own ('own', also when missing), sharing two
    // layers ('shared'; added in 1.10.0) or all on one ('one'; added in 1.15.0).
    if (['own', 'shared', 'one'].includes(st.socialLayers)) out.settings.socialLayers = st.socialLayers;
    // oneLayer: true while it is 'one' (added in 1.15.0). AllMyLife 1.14 drops 'one' but keeps settings it
    // doesn't know, so a file it saved gets the choice back from this copy.
    if (out.settings.socialLayers === undefined && st.oneLayer === true) out.settings.socialLayers = 'one';
    if (out.settings.socialLayers === 'one') out.settings.oneLayer = true;
    // true once imported posts with pictures were moved to the photos layers (1.15.0, movePhotoPosts).
    if (st.photoPosts === true) out.settings.photoPosts = true;
    keepUnknown(out.settings, st, KNOWN.settings);
    const layerId = idFixer();
    const colorId = idFixer();
    const chapterId = idFixer();
    const personId = idFixer();
    const eventId = idFixer();
    const songId = idFixer();
    const titleId = idFixer();
    // Songs (1.12.0): AllMyLife's own record of each song, its facts and its IDs on each service.
    // Only songs a memory holds are kept, so the limit never pushes out a song in use.
    const heldSongs = new Set((Array.isArray(d.events) ? d.events : []).flatMap((e) => (e && Array.isArray(e.songs) ? e.songs.filter((x) => typeof x === 'string') : [])));
    out.songs = (Array.isArray(d.songs) ? d.songs : [])
      .filter((x) => x && typeof x === 'object' && !Array.isArray(x) && typeof x.id === 'string' && heldSongs.has(x.id))
      .slice(0, SONGS_MAX)
      .map((x) => keepUnknown({ id: songId(x.id), ...(window.LLSongs ? LLSongs.clean(x) : { title: (strOf(x.title) || 'Untitled song').slice(0, 200), artist: strOf(x.artist).slice(0, 200), ids: {} }) }, x, KNOWN.song));
    // Movies, series and games (1.15.0): the same way as songs.
    const heldTitles = new Set((Array.isArray(d.events) ? d.events : []).flatMap((e) => (e && Array.isArray(e.titles) ? e.titles.filter((x) => typeof x === 'string') : [])));
    out.titles = (Array.isArray(d.titles) ? d.titles : [])
      .filter((x) => x && typeof x === 'object' && !Array.isArray(x) && typeof x.id === 'string' && heldTitles.has(x.id))
      .slice(0, TITLES_MAX)
      .map((x) => keepUnknown({ id: titleId(x.id), ...(window.LLTitles ? LLTitles.clean(x) : { kind: 'movie', title: (strOf(x.title) || 'Untitled').slice(0, 200), year: '', ids: {} }) }, x, KNOWN.title));
    if (Array.isArray(d.layers)) {
      out.layers = d.layers
        .filter((l) => l && typeof l === 'object')
        .map((l) => ({
          id: layerId(l.id),
          name: (strOf(l.name) || 'Layer').slice(0, 60),
          icon: strOf(l.icon).slice(0, 8),
          // The built-in line icon. Files made before this field existed get one matched from their emoji or name.
          glyph: typeof l.glyph === 'string' && Object.hasOwn(GLYPHS, l.glyph) ? l.glyph : l.glyph === undefined ? guessGlyph(l.icon, l.name) : '',
          color: isHex(l.color) ? l.color : '#7d8796',
          kind: l.kind === 'period' ? 'period' : 'moment',
          // A layer of countries: each memory on it is a country, picked from the map's list.
          // Files made before this field existed get it for a layer named Country or Countries.
          places: l.places === 'country' || (l.places === undefined && /^\s*countr(y|ies)\s*$/i.test(strOf(l.name))) ? 'country' : '',
          size: clamp(Math.round(numOf(l.size) || SIZE_DEFAULT), SIZE_MIN, SIZE_MAX),
          hidden: !!l.hidden,
          folded: !!l.folded,
          locked: !!l.locked, // its memories can't be dragged
          // An imported layer: which platform and part it was made for ('facebook:posts', 'shared:media'…,
          // 'shared:all' for the one layer from 1.15.0). Added in 1.10.0; a layer without one is found by
          // its days (LLImport.findLayer).
          ...(fits(/^([a-z]+:(posts|media)|shared:all)$/, l.from) ? { from: l.from } : {}),
          // A layer for movies, series, songs or games added on their own (1.15.0): new ones of that kind go there.
          ...(['movie', 'series', 'song', 'game'].includes(l.holds) ? { holds: l.holds } : {}),
        }));
      // One layer per kind: a second one marked for the same kind (two files merged by hand) is ordinary.
      const held = new Set();
      for (const l of out.layers) if (l.holds && (held.has(l.holds) || !held.add(l.holds))) delete l.holds;
    }
    if (!out.layers.length) out.layers = freshData().layers;
    if (Array.isArray(d.colors)) {
      out.colors = d.colors
        .filter((c) => c && typeof c === 'object')
        .map((c) => ({ id: colorId(c.id), name: (strOf(c.name) || 'Color').slice(0, 40), hex: isHex(c.hex) ? c.hex : '#7d8796' }));
    }
    out.chapters = (Array.isArray(d.chapters) ? d.chapters : [])
      .filter((c) => c && typeof c === 'object' && cleanD(c.start))
      .map((c) => {
        const end = cleanD(c.end) && dEnd(String(c.end)) > dStart(String(c.start)) ? String(c.end) : '';
        return {
          id: chapterId(c.id),
          name: (strOf(c.name) || 'Chapter').slice(0, 80),
          start: String(c.start),
          end,
          ongoing: !end && !!c.ongoing,
          color: isHex(c.color) ? c.color : '#7b62e0',
          notes: strOf(c.notes),
        };
      });
    out.people = (Array.isArray(d.people) ? d.people : [])
      .filter((p) => p && typeof p === 'object' && strOf(p.name).trim())
      .map((p) => keepUnknown(personProfile(p, { id: personId(p.id), name: strOf(p.name).trim().slice(0, 60) }), p, KNOWN.person));
    // The copy in `profiles` (see fileText) brings back what an AllMyLife before 2.3.0 lost when it
    // saved this file: it keeps people as a name only, and only those in a memory, but keeps the
    // `profiles` it doesn't know. What a person still has wins; only what's missing is filled in.
    if (d.profiles && typeof d.profiles === 'object' && !Array.isArray(d.profiles)) {
      const byId = new Map(out.people.map((p) => [p.id, p]));
      for (const [raw, x] of Object.entries(d.profiles)) {
        if (!x || typeof x !== 'object') continue;
        let p = byId.get(personId.ref(raw));
        if (!p) {
          const name = strOf(x.name).trim().slice(0, 60);
          if (!name || !ID_OK.test(raw)) continue;
          p = { id: personId(raw), name };
          out.people.push(p);
          byId.set(p.id, p);
        }
        for (const [k, v] of Object.entries(personProfile(x, {}))) if (!Object.hasOwn(p, k)) p[k] = v;
      }
    }
    out.events = d.events
      .filter((e) => e && typeof e === 'object')
      .map((e) => {
        const start = cleanD(e.start);
        const end = start && cleanD(e.end) && dEnd(String(e.end)) > dStart(start) ? String(e.end) : '';
        const photoId = idFixer();
        const photos = (Array.isArray(e.photos) ? e.photos : [])
          .filter((p) => p && fits(PHOTO_NAME, p.file) && fits(PHOTO_NAME, p.thumb))
          .map((p) => mediaExtras({ id: photoId(p.id), file: p.file, thumb: p.thumb, w: numOf(p.w) || 0, h: numOf(p.h) || 0 }, p));
        const videoId = idFixer();
        const videos = (Array.isArray(e.videos) ? e.videos : [])
          .filter((v) => v && fits(VIDEO_NAME, v.file))
          .slice(0, DAY_VIDEOS)
          .map((v) => mediaExtras({
            id: videoId(v.id),
            file: v.file,
            poster: fits(PHOTO_NAME, v.poster) && v.poster.includes('.thumb.') ? v.poster : '',
            w: clamp(numOf(v.w) || 0, 0, 20000),
            h: clamp(numOf(v.h) || 0, 0, 20000),
            dur: Math.round(clamp(numOf(v.dur) || 0, 0, 1e6) * 10) / 10,
            size: Number.isSafeInteger(v.size) && v.size >= 0 ? v.size : 0,
          }, v));
        const cover = photoId.ref(e.cover);
        const links = (Array.isArray(e.links) ? e.links : [])
          .map((l) => ({ url: cleanUrl(l && l.url), label: strOf(l && l.label).slice(0, 120) }))
          .filter((l) => l.url);
        return keepUnknown({
          id: eventId(e.id),
          layerId: layerId.ref(e.layerId) || out.layers[0].id,
          title: (strOf(e.title) || 'Untitled').slice(0, 200),
          degree: strOf(e.degree).trim().slice(0, 120) || undefined, // an Education memory's degree (1.15.0); left out when empty
          start,
          end,
          ongoing: !!start && !!e.ongoing && !end,
          approx: !!start && !!e.approx, // kept from older files, no longer shown or offered
          locked: !!e.locked, // can't be dragged
          colorId: colorId.ref(e.colorId),
          hex: isHex(e.hex) ? e.hex : null,
          notes: strOf(e.notes),
          photos,
          cover: photos.some((p) => p.id === cover) ? cover : null,
          noCover: !!e.noCover && photos.length > 0, // the card and bar show no photo (a country shows its flag)
          links,
          people: [...new Set((Array.isArray(e.people) ? e.people : []).map(personId.ref).filter(Boolean))],
          tags: cleanTags(e.tags),
          related: Array.isArray(e.related) ? e.related : [],
          place: cleanPlace(e.place),
          createdAt: typeof e.createdAt === 'string' ? e.createdAt : nowIso(),
          updatedAt: typeof e.updatedAt === 'string' ? e.updatedAt : nowIso(),
          ...importedParts(e, videos, photoId, videoId, { colorId, personId }),
          ...songRefs(e.songs, songId),
          ...titleRefs(e.titles, titleId),
          ...(e.solo === true ? { solo: true } : {}),
          ...(e.solo === true && start && e.released === start ? { released: start } : {}), // its date is when it came out (2.10.0)
          ...(typeof e.rating === 'number' && e.rating >= 0.5 && e.rating <= 5 && Number.isInteger(e.rating * 2) ? { rating: e.rating } : {}), // your stars (1.15.0) // a movie, series, song or game on its own (1.15.0); checked below
        }, e, KNOWN.event);
      });
    for (const e of out.events) {
      e.related = [...new Set(e.related.map(eventId.ref).filter((id) => id && id !== e.id))];
      // A post's linked memories, now that every memory has its (maybe fixed) id.
      for (const p of e.posts || []) {
        if (!p.related) continue;
        const rel = [...new Set(p.related.map(eventId.ref).filter((id) => id && id !== e.id))];
        if (rel.length) p.related = rel;
        else delete p.related;
      }
    }
    // A solo memory holds exactly one song or one movie, series or game that the file has; else it's ordinary.
    const songIds = new Set(out.songs.map((x) => x.id));
    const titleIds = new Set(out.titles.map((x) => x.id));
    for (const e of out.events) {
      if (!e.solo) continue;
      const ss = e.songs || [];
      const ts = e.titles || [];
      if (!((ss.length === 1 && !ts.length && songIds.has(ss[0])) || (ts.length === 1 && !ss.length && titleIds.has(ts[0])))) delete e.solo;
    }
    importedRepairs(out);
    const removed = removedImports(d.removedImports);
    if (removed) out.removedImports = removed;
    if (typeof d.createdAt === 'string' && d.createdAt) out.createdAt = d.createdAt;
    // Compared as text with the server's copy to spot a save from another window.
    if (strOf(d.updatedAt)) out.updatedAt = strOf(d.updatedAt);
    return keepUnknown(out, d, KNOWN.top);
  }
  // A file saved by AllMyLife 1.14 after 1.15 lost what 1.14 doesn't know: the one layer's mark
  // ('shared:all') and every day of posts with pictures its source.pics (settings.photoPosts stays, so
  // those days are never sorted again). Both come back: with the one-layer choice (see oneLayer), the
  // layer LLImport.findLayer picks for it is marked again; and a posts day whose posts all have a
  // picture or video, on a photos layer (marked ':media') or the one layer, is a day of posts with
  // pictures again (unless that platform already has one for that date).
  function importedRepairs(out) {
    if (out.settings.socialLayers === 'one' && window.LLImport && !out.layers.some((l) => l.from === 'shared:all')) {
      const l = LLImport.findLayer(out, 'facebook', 'posts', 'one');
      if (l && !l.from) l.from = 'shared:all';
    }
    const photosLayers = new Set(out.layers.filter((l) => /:media$|^shared:all$/.test(l.from || '')).map((l) => l.id));
    if (!photosLayers.size) return;
    const pics = new Set(out.events.filter((e) => e.source && e.source.pics).map((e) => `${e.source.kind}|${e.source.day}`));
    const withPics = (p) => (p.photos || []).length + (p.videos || []).length > 0;
    for (const e of out.events) {
      const src = e.source;
      if (!src || src.part !== 'posts' || src.pics || !photosLayers.has(e.layerId) || !(e.posts || []).length || !e.posts.every(withPics)) continue;
      const k = `${src.kind}|${src.day}`;
      if (pics.has(k)) continue;
      src.pics = true;
      pics.add(k);
    }
  }
  // A memory's songs: ids of records in the top-level songs list, left out when there are none.
  function songRefs(list, songId) {
    const ids = [...new Set((Array.isArray(list) ? list : []).map(songId.ref).filter(Boolean))].slice(0, EV_SONGS);
    return ids.length ? { songs: ids } : {};
  }
  // A memory's movies, series and games, the same way.
  function titleRefs(list, titleId) {
    const ids = [...new Set((Array.isArray(list) ? list : []).map(titleId.ref).filter(Boolean))].slice(0, EV_TITLES);
    return ids.length ? { titles: ids } : {};
  }

  // ═══════════════════════════════════════════════════════════ events, ages, ranges
  const isPeriod = (ev) => !!(ev.end || ev.ongoing);

  function extent(ev) {
    const a = dStart(ev.start);
    if (isPeriod(ev)) {
      const b = ev.ongoing ? Math.max(Date.now(), dEnd(ev.start)) : dEnd(ev.end);
      return { a, b: Math.max(b, a + DAY), period: true };
    }
    const b = dEnd(ev.start);
    return { a, b, mid: (a + b) / 2, period: false };
  }

  // Two color languages: a memory's fill is its layer's color (or its own custom color),
  // and a color code is a small round badge on the memory, never its fill.
  function evColor(ev) {
    if (ev.hex) return ev.hex;
    const l = layerById(ev.layerId);
    return l ? l.color : '#7d8796';
  }
  // The day's own code, else (an imported day) the first coded post's, by time.
  function evCode(ev) {
    const own = ev.colorId ? colorById(ev.colorId) : null;
    if (own || !postsOf(ev).length) return own || null;
    const p = [...ev.posts].sort((a, b) => String(a.time || '').localeCompare(String(b.time || ''))).find((x) => x.colorId && colorById(x.colorId));
    return p ? colorById(p.colorId) : null;
  }
  // The color-code badge, centred on (x, y).
  const badgeMarkup = (x, y, r, code, t) =>
    `<circle class="code-badge" cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}" fill="${code.hex}" stroke="${t.panel}" stroke-width="1.6" pointer-events="none"><title>${esc(code.name)}</title></circle>`;

  // A small padlock on a memory's top-right corner: it's locked in place.
  const lockMarkup = (cx, cy, t) =>
    `<g class="lock-badge" transform="translate(${r1(cx - 7)} ${r1(cy - 7)})" pointer-events="none"><title>Locked in place</title><rect width="14" height="14" rx="4" fill="${t.panel}" stroke="${t.border}"/><rect x="3.6" y="6.4" width="6.8" height="5" rx="1.2" fill="${t.text}"/><path d="M5 6.4V5.1a2 2 0 0 1 4 0v1.3" fill="none" stroke="${t.text}" stroke-width="1.3"/></g>`;

  function whenText(ev) {
    if (!ev.start) return 'Not placed in time yet';
    if (!isPeriod(ev)) return fmtD(ev.start);
    return `${fmtD(ev.start)} – ${ev.ongoing ? 'now' : fmtD(ev.end)}`;
  }

  function durationText(ev) {
    if (!ev.start || !isPeriod(ev)) return '';
    const { a, b } = extent(ev);
    const y = (b - a) / YEAR;
    if (y >= 1.5) return `${Math.round(y)} years`;
    if (y >= 0.95) return '1 year';
    const mo = Math.round((b - a) / MONTH);
    if (mo >= 2) return `${mo} months`;
    if (mo === 1) return '1 month';
    const d = Math.round((b - a) / DAY);
    return plural(d, 'day', 'days');
  }

  // Chapters: the big stretches of a life, drawn as bands across every layer.
  function chapterExtent(c) {
    const a = dStart(c.start);
    const b = c.ongoing ? Math.max(Date.now(), dEnd(c.start)) : c.end ? dEnd(c.end) : dEnd(c.start);
    return { a, b: Math.max(b, a + DAY) };
  }
  const chapterWhen = (c) => `${fmtD(c.start)} – ${c.ongoing ? 'now' : fmtD(c.end || c.start)}`;
  function chapterYears(c) {
    const { a, b } = chapterExtent(c);
    const y1 = new Date(a).getUTCFullYear();
    const y2 = new Date(b - DAY).getUTCFullYear();
    return c.ongoing ? `${y1}–now` : y1 === y2 ? String(y1) : `${y1}–${y2}`;
  }
  const sortedChapters = () => [...S.data.chapters].sort((p, q) => dStart(p.start) - dStart(q.start));

  function birthMs() {
    return parseD(S.data.settings.birth) ? dStart(S.data.settings.birth) : null;
  }

  function ageAt(t) {
    const p = parseD(S.data.settings.birth);
    if (!p) return null;
    const dt = new Date(t);
    let age = dt.getUTCFullYear() - p.y;
    const bm = (p.m || 1) - 1;
    const bd = p.d || 1;
    if (dt.getUTCMonth() < bm || (dt.getUTCMonth() === bm && dt.getUTCDate() < bd)) age--;
    return age;
  }

  function ageText(ev) {
    if (!ev.start || birthMs() == null) return '';
    const ex = extent(ev);
    const a1 = ageAt(ex.a);
    const a2 = ageAt(ex.b - DAY);
    if (a2 < 0) return '';
    if (a1 === a2) return `age ${a1}`;
    return `age ${Math.max(0, a1)}–${a2}`;
  }

  // The years you chose in Settings, as times (null = automatic).
  function limits() {
    const st = S.data.settings;
    return {
      lo: st.startYear ? Date.UTC(st.startYear, 0, 1) : null,
      hi: st.endYear ? Date.UTC(st.endYear + 1, 0, 1) : null,
    };
  }

  function lifeRange(ignoreLimits) {
    const now = Date.now();
    let a = birthMs();
    let b = now;
    for (const ev of S.data.events) {
      if (!ev.start) continue;
      const ex = extent(ev);
      if (a == null || ex.a < a) a = ex.a;
      if (ex.b > b) b = ex.b;
    }
    if (a == null) a = now - 25 * YEAR;
    for (const c of S.data.chapters) {
      const ex = chapterExtent(c);
      if (ex.a < a) a = ex.a;
      if (ex.b > b) b = ex.b;
    }
    if (b - a < 2 * YEAR) a = b - 2 * YEAR;
    const pad = (b - a) * 0.035;
    let start = a - pad;
    let end = b + pad;
    const { lo, hi } = ignoreLimits ? { lo: null, hi: null } : limits();
    if (lo != null) start = lo;
    if (hi != null) end = hi;
    if (end - start < YEAR) {
      if (hi != null && lo == null) start = end - 2 * YEAR;
      else end = start + 2 * YEAR;
    }
    return { start, end, first: lo != null ? lo : a, last: hi != null ? hi : b, limitedEnd: hi != null };
  }

  // How far the view can go. With no end year in Settings, it stops a little after today or the
  // last memory's end, whichever is later: pad is how much of the visible span it may go past hi.
  function viewBounds() {
    const { lo, hi } = limits();
    const start = lo != null ? lo : T_MIN;
    if (hi != null) return { lo: start, hi, pad: 0 };
    // At least two years wide, so a start year after today can't turn the view inside out.
    return { lo: start, hi: Math.min(T_MAX, Math.max(lifeRange(true).last, start + 2 * YEAR)), pad: 0.05 };
  }
  // The widest view that still fits between those bounds.
  const viewMaxSpan = (b) => Math.min(MAX_SPAN, (b.hi - b.lo) / (1 - b.pad));

  function matches(ev, q) {
    if (!q) return true;
    const layer = layerById(ev.layerId);
    const code = evCodeIds(ev).map(colorById).filter(Boolean).map((c) => c.name).join(' ');
    const links = (ev.links || []).map((l) => `${l.label} ${l.url}`).join(' ');
    const who = peopleOf(ev).map((p) => p.name).join(' ');
    const tags = evTags(ev).map((t) => `#${t}`).join(' ');
    const place = [ev.place, ...postsOf(ev).map((p) => p.place)].filter(Boolean).map((p) => p.name).join(' ');
    // An imported day: its posts' words and links, and the captions and albums of its pictures.
    const posts = (ev.posts || []).map((p) => `${p.title} ${p.text} ${p.item || ''} ${p.with || ''} ${(p.links || []).map((l) => `${l.label} ${l.url}`).join(' ')}`).join('\n');
    const media = [...(ev.photos || []), ...(ev.videos || [])].map((x) => `${x.cap || ''} ${x.album || ''}`).join(' ');
    const songs = ev.songs ? songsOf(ev).map((x) => `${x.title} ${x.artist} ${x.album}`).join(' ') : '';
    const titles = ev.titles ? titlesOf(ev).map((x) => `${x.title} ${x.original || ''} ${x.by || ''} ${(x.cast || []).join(' ')}`).join(' ') : '';
    return `${ev.title}\n${ev.degree || ''}\n${ev.notes}\n${layer ? layer.name : ''}\n${code}\n${links}\n${who}\n${tags}\n${place}\n${posts}\n${media}\n${songs}\n${titles}`.toLowerCase().includes(q);
  }

  // Searching for a time: "2011", "1990s", "2009-2013", "june 2011", "age 15" (needs your birthday).
  const monthIndex = (s) => (s.length >= 3 ? MONTHS.findIndex((m) => s.startsWith(m.toLowerCase())) : -1);
  function timeQuery(q) {
    let m;
    const Y = (y) => +y >= 1800 && +y < 2200;
    if ((m = /^(\d{3})0s$/.exec(q)) && Y(`${m[1]}0`)) {
      const y = +`${m[1]}0`;
      return { a: Date.UTC(y, 0, 1), b: Date.UTC(y + 10, 0, 1), label: `the ${y}s` };
    }
    if ((m = /^(\d{4})\s*(?:-|–|—|to)\s*(\d{4})$/.exec(q)) && Y(m[1]) && Y(m[2]) && +m[2] >= +m[1]) {
      return { a: Date.UTC(+m[1], 0, 1), b: Date.UTC(+m[2] + 1, 0, 1), label: `${m[1]}–${m[2]}` };
    }
    if ((m = /^(\d{4})$/.exec(q)) && Y(m[1])) return { a: Date.UTC(+m[1], 0, 1), b: Date.UTC(+m[1] + 1, 0, 1), label: m[1] };
    if ((m = /^([a-z]{3,9})\.?,?\s+(\d{4})$/.exec(q)) && Y(m[2])) {
      const mi = monthIndex(m[1]);
      if (mi >= 0) return { a: Date.UTC(+m[2], mi, 1), b: Date.UTC(+m[2], mi + 1, 1), label: `${MONTHS[mi]} ${m[2]}` };
    }
    if ((m = /^(?:age|aged|at)\s*(\d{1,3})$/.exec(q) || /^(\d{1,3})\s*(?:years? old|yrs? old|yo)$/.exec(q))) {
      const k = +m[1];
      const p = parseD(S.data.settings.birth);
      if (!p) return { needBirth: true, label: `age ${k}` };
      const a = Date.UTC(p.y + k, (p.m || 1) - 1, p.d || 1);
      return { a, b: Date.UTC(p.y + k + 1, (p.m || 1) - 1, p.d || 1), label: `age ${k}` };
    }
    return null;
  }
  const overlaps = (ev, r) => {
    if (!ev.start || !r || r.a == null) return false;
    const ex = extent(ev);
    return ex.a < r.b && ex.b > r.a;
  };
  // Does this memory match what you searched for (its words, or the time you typed)?
  function searchHit(ev, q) {
    return matches(ev, q) || overlaps(ev, S.tq);
  }

  function isDimmed(ev) {
    const q = S.search.trim().toLowerCase();
    if (q && !searchHit(ev, q)) return true;
    if (S.filter && !filterHit(ev)) return true;
    return false;
  }
  // Highlight everything with one person or one tag.
  function filterHit(ev, f = S.filter) {
    if (!f) return true;
    if (f.type === 'person') return evPeopleIds(ev).includes(f.id);
    if (f.type === 'tag') return evTags(ev).includes(f.id);
    if (f.type === 'color') return evCodeIds(ev).includes(f.id);
    // Your map's Show on the timeline: the memories at one pin.
    if (f.type === 'place') return evPlaces(ev).some((pl) => placeKey(pl) === f.id) && (!f.within || inScope(ev, f.within));
    // On this day: that day's memories (the panel says what and why, so there is no filter bar).
    // The filter carries the day's ids (worked out once), so this stays a lookup for every memory.
    if (f.type === 'otd') {
      if (!f.ids) f.ids = (O.res && O.res.date === f.id ? O.res : otdFor(f.id, O.today || todayFileStamp())).ids;
      return f.ids.has(ev.id);
    }
    // Your library: the picked row's memories.
    if (f.type === 'lib') return !!f.ids && f.ids.has(ev.id);
    return true;
  }

  // ═══════════════════════════════════════════════════════════ text & color measuring
  const measureCtx = document.createElement('canvas').getContext('2d');
  const widthCache = new Map();
  function textW(s, font) {
    const key = `${font}|${s}`;
    let w = widthCache.get(key);
    if (w === undefined) {
      measureCtx.font = font;
      w = measureCtx.measureText(s).width;
      if (widthCache.size > 20000) widthCache.clear(); // an imported life has thousands of short names
      widthCache.set(key, w);
    }
    return w;
  }
  function fit(s, max, font) {
    if (max < 10) return '';
    if (textW(s, font) <= max) return s;
    const ch = Array.from(s);
    let lo = 0;
    let hi = ch.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (textW(`${ch.slice(0, mid).join('')}…`, font) <= max) lo = mid;
      else hi = mid - 1;
    }
    return lo ? `${ch.slice(0, lo).join('').trimEnd()}…` : '';
  }
  // Up to n lines of at most max px each, broken between words (a word too long for a line is
  // broken inside it); what doesn't fit in the last line ends in "…".
  function wrapLines(s, max, font, n) {
    if (n <= 1 || textW(s, font) <= max) return [fit(s, max, font)].filter(Boolean);
    const out = [];
    let rest = s.trim();
    while (rest && out.length < n - 1) {
      const words = rest.split(/\s+/);
      let line = '';
      let used = 0;
      for (const w of words) {
        const next = line ? `${line} ${w}` : w;
        if (textW(next, font) > max) break;
        line = next;
        used++;
      }
      if (!used) {
        // One word wider than the line: as much of it as fits, the rest on the next line.
        const ch = Array.from(words[0]);
        let k = 1;
        while (k < ch.length && textW(ch.slice(0, k + 1).join(''), font) <= max) k++;
        line = ch.slice(0, k).join('');
        rest = rest.slice(line.length).trimStart();
      } else rest = words.slice(used).join(' ');
      out.push(line);
    }
    if (rest) out.push(fit(rest, max, font));
    return out.filter(Boolean);
  }
  function inkFor(hex) {
    const n = parseInt(hex.slice(1), 16);
    const lin = (c) => {
      const v = c / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
    return L > 0.3 ? '#1b1d21' : '#ffffff';
  }
  // Text for a layer's own color (never changed): white where it reads at 4.5:1, else near-black, else black.
  function inkOn(hex) {
    const lin = (c) => {
      const v = c / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    const n = parseInt(hex.slice(1), 16);
    const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
    if (1.05 / (L + 0.05) >= 4.5) return '#ffffff';
    return (L + 0.05) / 0.0621 >= 4.5 ? '#1b1d21' : '#000000';
  }

  let themeCache = null;
  function themeColors() {
    if (themeCache) return themeCache;
    const cs = getComputedStyle(document.documentElement);
    const v = (n) => cs.getPropertyValue(n).trim();
    themeCache = {
      bg: v('--bg'), panel: v('--panel'), lane: v('--lane'), laneAlt: v('--lane-alt'), text: v('--text'),
      muted: v('--muted'), faint: v('--faint'), border: v('--border'), grid: v('--grid'),
      gridMajor: v('--grid-major'), accent: v('--accent'), today: v('--today'), shade: v('--shade'),
    };
    return themeCache;
  }
  function applyTheme() {
    const th = (S.data && S.data.settings.theme) || 'auto';
    if (th === 'auto') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = th;
    themeCache = null;
    requestRender();
  }

  // ═══════════════════════════════════════════════════════════ saving
  // Every change is written to disk right away (a burst of keystrokes becomes one save).
  // Reads an answer to its end. An unread one keeps its buffer until the garbage collector comes by, and
  // an import asks thousands of questions: about 24,000 unread answers made Chromium cut the page off and
  // the window went white (AllMyLife 1.8.0, a large Facebook import).
  const drained = (r) => r.arrayBuffer().then(() => r, () => r);
  const Store = {
    mode: 'local', // 'server' = data/allmylife.json via server.js, 'local' = this browser only
    base: '', // updatedAt of the version this window last loaded or saved
    timer: 0,
    dirty: false,
    saving: false,
    again: false,
    failed: false,
    blocked: false,
    force: false,

    async load() {
      if (/^https?:$/.test(location.protocol)) {
        let r = null;
        try {
          r = await fetch('api/data', { cache: 'no-store' });
        } catch {
          r = null;
        }
        if (r && r.status === 204) {
          this.mode = 'server';
          return null;
        }
        if (r && r.ok) {
          this.mode = 'server';
          const txt = await r.text();
          try {
            return JSON.parse(txt);
          } catch {
            throw new Error('Your saved timeline file (allmylife.json) could not be read.');
          }
        }
        // The server is there but couldn't read the file (locked by another program, for example).
        // Never fall back to an empty timeline in this browser: that looks as if everything is gone.
        if (r && r.status !== 404) {
          this.mode = 'server';
          throw new Error(`AllMyLife couldn’t read your saved timeline just now (error ${r.status}). Close AllMyLife and open it again in a minute.`);
        }
      }
      this.mode = 'local';
      const raw = lsGet(LS_DATA);
      if (!raw) return null;
      try {
        return JSON.parse(raw);
      } catch {
        throw new Error('The timeline saved in this browser could not be read.');
      }
    },

    schedule() {
      if (this.blocked) return;
      this.dirty = true;
      setSaveStatus('saving');
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.flush(), 120);
    },

    async flush() {
      clearTimeout(this.timer);
      if (!this.dirty || this.blocked) return;
      if (this.saving) {
        this.again = true;
        return;
      }
      this.saving = true;
      this.dirty = false;
      const stamp = S.data.updatedAt;
      this.pending = stamp; // the version the server will hold once this save lands
      const json = fileText(S.data);
      let conflict = false;
      try {
        if (this.mode === 'server') {
          const headers = { 'Content-Type': 'application/json', 'X-AllMyLife-Base': this.base || '' };
          if (this.force) headers['X-AllMyLife-Force'] = '1';
          const r = await drained(await fetch('api/data', { method: 'PUT', headers, body: json }));
          if (r.status === 409) conflict = true;
          else if (!r.ok) throw new Error(`the server answered ${r.status}`);
        } else if (!lsSet(LS_DATA, json)) {
          throw new Error('browser storage is full or blocked');
        }
        if (!conflict) {
          this.base = stamp;
          this.force = false;
          this.failed = false;
        }
      } catch (err) {
        this.dirty = true;
        this.failed = true;
        setSaveStatus('error', err.message === 'Failed to fetch' ? (window.allmylifeDesktop ? 'AllMyLife can’t reach its save folder' : 'AllMyLife’s black window seems to be closed') : err.message);
        this.timer = setTimeout(() => this.flush(), 4000);
      } finally {
        this.saving = false;
      }
      if (conflict) {
        this.dirty = true;
        this.onConflict();
        return;
      }
      if (this.again) {
        this.again = false;
        this.flush();
      } else if (!this.failed) setSaveStatus(this.dirty ? 'saving' : 'saved');
    },

    onConflict() {
      this.blocked = true;
      setSaveStatus('error', 'saving is paused — another window changed your timeline');
      openModal(
        `<h2>Changed in another window</h2>
        <p>Your AllMyLife was updated from another tab or window after this one was opened. To avoid overwriting those memories, saving is paused here.</p>
        <div class="modal-actions">
          <button type="button" class="btn" data-keep>Keep this window’s version</button>
          <span class="sp"></span>
          <button type="button" class="btn primary" data-reload>Load the latest</button>
        </div>`,
        { locked: true }
      );
      $('[data-reload]', modalCard).addEventListener('click', () => location.reload());
      $('[data-keep]', modalCard).addEventListener('click', () => {
        closeModal(true);
        this.blocked = false;
        this.force = true;
        this.dirty = true;
        this.flush();
      });
    },

    // The page is closing: hand the latest version to the browser to deliver even after the tab is gone.
    flushOnExit() {
      if (this.blocked || !(this.dirty || this.saving)) return;
      clearTimeout(this.timer);
      const json = fileText(S.data);
      if (this.mode !== 'server') {
        if (lsSet(LS_DATA, json)) {
          this.dirty = false;
          this.base = S.data.updatedAt;
        }
        return;
      }
      // A save still on its way may or may not have replaced the server's copy by the time this
      // one arrives, so either version counts as "not changed by another window".
      const bases = this.saving ? [this.base, this.pending] : [this.base];
      const url = `api/data?${bases.map((b) => `base=${encodeURIComponent(b || '')}`).join('&')}`;
      if (navigator.sendBeacon && navigator.sendBeacon(url, new Blob([json], { type: 'application/json' }))) {
        this.base = S.data.updatedAt;
        this.dirty = false;
      }
    },

    // When you come back to this window, pick up changes made in another one.
    async refresh() {
      if (this.mode !== 'server' || this.dirty || this.saving || this.blocked || S.importing) return;
      if (!pop.hidden || !modal.hidden || S.evDrag) return; // you're in the middle of something
      const before = this.base;
      try {
        const r = await fetch('api/data', { cache: 'no-store' });
        if (!r.ok || r.status === 204) return;
        const raw = await r.json();
        // A save from this window that landed meanwhile is newer than what was just read.
        if (this.base !== before) return;
        if (String(raw.updatedAt ?? '') === this.base || this.dirty || this.saving || !pop.hidden || !modal.hidden || S.evDrag) return;
        S.data = normalize(raw);
        this.base = String(raw.updatedAt ?? '');
        histReset(); // another window changed it: older steps no longer apply…
        HistFile.load(3); // …but that window's own history, saved with its version, does
        applyTheme();
        renderAll();
      } catch {
        /* ignore */
      }
    },
  };

  // A failed save shows a bar across the window after 5 seconds, so nobody keeps typing into a void.
  let saveBannerTimer = 0;
  function saveBannerText(detail) {
    if (detail === 'AllMyLife’s black window seems to be closed') {
      return 'Your latest changes aren’t saved yet. AllMyLife’s black window seems to be closed — double-click Start AllMyLife.cmd to reopen it. AllMyLife keeps trying in the meantime.';
    }
    if (Store.blocked) return `Your latest changes aren’t saved: ${detail || 'something went wrong'}.`;
    return `Your latest changes aren’t saved yet (${detail || 'unknown problem'}). AllMyLife keeps trying.`;
  }
  function updateSaveBanner(state, detail) {
    const bar = $('#saveBanner');
    if (!bar) return;
    if (state === 'error') {
      const show = () => {
        bar.textContent = saveBannerText(detail);
        bar.hidden = false;
      };
      if (!bar.hidden) show();
      else if (!saveBannerTimer) saveBannerTimer = setTimeout(() => { saveBannerTimer = 0; if ($('#savePill').classList.contains('error')) show(); }, 5000);
    } else if (state === 'saved') {
      clearTimeout(saveBannerTimer);
      saveBannerTimer = 0;
      if (!bar.hidden) {
        bar.hidden = true;
        toast('All changes saved');
      }
    }
  }
  // The "Saved" chip's tooltip (and its click message) also says when the last backup was made.
  let lastSaveTime = '';
  function savedTitle() {
    const saved =
      Store.mode === 'server'
        ? `All changes saved (last save ${lastSaveTime}).`
        : 'Saved in this browser only. Start AllMyLife with “Start AllMyLife.cmd” to save to a file.';
    return `${saved} ${backupStatusText()}`;
  }
  function setSaveStatus(state, detail) {
    const el = $('#savePill');
    el.className = `save-pill ${state}`;
    updateSaveBanner(state, detail);
    paintSettingsStatus();
    if (state === 'saving') {
      el.innerHTML = '<span class="spin"></span><span class="lbl">Saving…</span>';
      el.title = 'Saving your changes…';
    } else if (state === 'saved') {
      lastSaveTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      el.innerHTML = `<span class="ok">✓</span><span class="lbl">${Store.mode === 'server' ? 'Saved' : 'Saved in browser'}</span>`;
      el.title = savedTitle();
    } else {
      el.innerHTML = '<span class="bad">!</span><span class="lbl">Not saved</span>';
      el.title = `Not saved: ${detail || 'unknown problem'}.${Store.blocked ? '' : ' Retrying…'}`;
    }
  }

  // Saves a change. `label` names it for Undo ("Edit “Paris trip”"); changes that share a `group`
  // (everything typed into one open form, say) are undone together as one step.
  function commit(label = 'Change', group = null) {
    dropLoneSongs();
    dropLoneTitles();
    S.data.updatedAt = nowIso();
    histRecord(label, group);
    HistFile.changed(); // even with nothing to undo: the history must match the new version
    Store.schedule();
    renderAll();
  }

  // ═══════════════════════════════════════════════════════════ undo & redo
  // Every change can be undone (Ctrl+Z) and redone (Ctrl+Y), many steps back, even after AllMyLife
  // was closed (HistFile). A step keeps only what it changed: each memory, layer, chapter, person
  // and color code is a record, kept as JSON text, and a step holds those records before and after.
  const HIST_MAX = 100;
  const LISTS = ['layers', 'colors', 'chapters', 'people', 'events', 'songs', 'titles'];
  // seq goes up with every new step or reset, so an Undo button on an older message can tell it's stale.
  const Hist = { past: [], future: [], cur: null, group: null, seq: 0 };

  // The timeline cut into records: { top, settings, lists: { events: { ids, rec: Map(id → JSON) }, … } }.
  function snap(d) {
    const top = {};
    for (const k of Object.keys(d)) if (k !== 'settings' && k !== 'updatedAt' && !LISTS.includes(k)) top[k] = d[k];
    const lists = {};
    for (const k of LISTS) {
      const ids = [];
      const rec = new Map();
      for (const r of Array.isArray(d[k]) ? d[k] : []) {
        let id = String(r && r.id);
        while (rec.has(id)) id += '+'; // ids are unique, but a record is never lost if one isn't
        ids.push(id);
        rec.set(id, JSON.stringify(r));
      }
      lists[k] = { ids, rec };
    }
    return { top: JSON.stringify(top), settings: JSON.stringify(d.settings || {}), lists };
  }
  // A copy whose lists can be changed (applyDiff) without touching s: the record texts are shared.
  const copySnapRefs = (s) => ({ top: s.top, settings: s.settings, lists: Object.fromEntries(LISTS.map((k) => [k, { ids: s.lists[k].ids, rec: new Map(s.lists[k].rec) }])) });
  const copySnap = (s) => ({ top: s.top, settings: s.settings, lists: Object.fromEntries(LISTS.map((k) => [k, { ids: s.lists[k].ids.slice(), rec: new Map(s.lists[k].rec) }])) });
  function unsnap(s) {
    const d = JSON.parse(s.top);
    d.settings = JSON.parse(s.settings);
    for (const k of LISTS) d[k] = s.lists[k].ids.map((id) => JSON.parse(s.lists[k].rec.get(id)));
    return d;
  }
  // What changed from a to b, or null when nothing did. Per list, ch holds
  // [id, before, after, place before, place after] (null and -1 = not there), and order holds
  // both orders, only when records the two share swapped places.
  function diffSnaps(a, b) {
    const d = { lists: {} };
    let any = false;
    if (a.top !== b.top) (d.top = [a.top, b.top]), (any = true);
    if (a.settings !== b.settings) (d.settings = [a.settings, b.settings]), (any = true);
    for (const k of LISTS) {
      const A = a.lists[k];
      const B = b.lists[k];
      const ch = [];
      let atB = null; // where each record sits in b, worked out only when needed
      const placeInB = (id) => {
        if (!atB) atB = new Map(B.ids.map((x, i) => [x, i]));
        return atB.get(id);
      };
      A.ids.forEach((id, i) => {
        const s = A.rec.get(id);
        const t = B.rec.get(id);
        if (t !== s) ch.push([id, s, t ?? null, i, t == null ? -1 : placeInB(id)]);
      });
      for (const id of B.ids) if (!A.rec.has(id)) ch.push([id, null, B.rec.get(id), -1, placeInB(id)]);
      const keptA = A.ids.filter((id) => B.rec.has(id));
      const keptB = B.ids.filter((id) => A.rec.has(id));
      const moved = keptA.length !== keptB.length || keptA.some((id, i) => id !== keptB[i]);
      if (ch.length || moved) {
        d.lists[k] = moved ? { ch, order: [A.ids.slice(), B.ids.slice()] } : { ch };
        any = true;
      }
    }
    return any ? d : null;
  }
  // Moves snapshot s along step d: back to how it was before (back = true), or forward again.
  function applyDiff(s, d, back) {
    const v = back ? 1 : 2; // where each record's wanted text is
    const was = back ? 2 : 1;
    const place = back ? 3 : 4;
    if (d.top) s.top = d.top[back ? 0 : 1];
    if (d.settings) s.settings = d.settings[back ? 0 : 1];
    for (const k of Object.keys(d.lists)) {
      const list = s.lists[k];
      const L = d.lists[k];
      if (!list) continue;
      for (const c of L.ch) {
        if (c[v] == null) list.rec.delete(c[0]);
        else list.rec.set(c[0], c[v]);
      }
      let ids;
      if (L.order) ids = L.order[back ? 0 : 1].slice();
      else {
        // Take out the records that go, then put back the ones that return, each at its place.
        const gone = new Set(L.ch.filter((c) => c[v] == null).map((c) => c[0]));
        ids = list.ids.filter((id) => !gone.has(id));
        const come = L.ch.filter((c) => c[v] != null && c[was] == null).sort((x, y) => x[place] - y[place]);
        for (const c of come) ids.splice(c[place], 0, c[0]);
      }
      // Every record exactly once: a step that doesn't fit (a damaged history file) is refused
      // rather than allowed to lose a memory.
      if (ids.length !== list.rec.size || new Set(ids).size !== ids.length || ids.some((id) => !list.rec.has(id))) throw new Error('this step no longer fits');
      list.ids = ids;
    }
    return s;
  }
  // Ids go into the page's markup: a step may only bring back plain ones (see idFixer).
  function idsSafe(d) {
    const ok = (v) => v == null || v === '' || ID_OK.test(String(v));
    for (const k of LISTS) for (const r of d[k]) if (!r || !ID_OK.test(String(r.id))) return false;
    for (const p of d.people) for (const k of PERSON_PICS) if (p[k] && !(PHOTO_NAME.test(p[k].file) && PHOTO_NAME.test(p[k].thumb))) return false;
    for (const e of d.events) {
      if (!ok(e.layerId) || !ok(e.colorId) || !ok(e.cover)) return false;
      if (![...(e.people || []), ...(e.related || [])].every(ok)) return false;
      if (!(e.photos || []).every((p) => p && ID_OK.test(String(p.id)) && PHOTO_NAME.test(p.file) && PHOTO_NAME.test(p.thumb))) return false;
      if (!(e.videos || []).every((v) => v && ID_OK.test(String(v.id)) && VIDEO_NAME.test(v.file) && (v.poster === '' || v.poster == null || PHOTO_NAME.test(v.poster)))) return false;
      if (!(e.posts || []).every((p) => p && ID_OK.test(String(p.id)) && ok(p.colorId) && [...(p.photos || []), ...(p.videos || []), ...(p.people || []), ...(p.related || [])].every((id) => ID_OK.test(String(id))))) return false;
      if (!(e.songs || []).every((id) => ID_OK.test(String(id)))) return false;
      if (!(e.titles || []).every((id) => ID_OK.test(String(id)))) return false;
    }
    return true;
  }

  function histReset() {
    Hist.seq++;
    Hist.past = [];
    Hist.future = [];
    Hist.cur = S.data ? snap(S.data) : null;
    Hist.group = null;
  }
  // A change that isn't an Undo step (the tour finished, What's new seen): keep the history in step.
  function histSync() {
    if (Hist.cur) Hist.cur = snap(S.data);
    HistFile.changed(); // the timeline's version moved on: the history must say so too
  }
  function histRecord(label, group) {
    if (Hist.cur == null) return histReset();
    const now = snap(S.data);
    const d = diffSnaps(Hist.cur, now);
    if (!d) return;
    const last = Hist.past[Hist.past.length - 1];
    let whole;
    try {
      // Still the same step (typing in a form)? It then runs from where it began to here.
      whole = group && Hist.group === group && last ? diffSnaps(applyDiff(copySnap(Hist.cur), last.diff, true), now) : undefined;
    } catch {
      whole = undefined;
    }
    if (whole === null) {
      Hist.past.pop(); // the step undid itself (a new memory discarded, say)
      group = null; // so the next change doesn't join the step before it
    } else if (whole) {
      last.diff = whole;
      last.label = label;
    } else {
      Hist.past.push({ label, diff: d });
      if (Hist.past.length > HIST_MAX) Hist.past.shift();
    }
    Hist.cur = now;
    Hist.future = [];
    Hist.group = group;
    if (!whole) {
      // A new step: an Undo or Redo still on screen would now act on something else, so take it away.
      Hist.seq++;
      if (toastHasUndo && !toastEl.hidden) hideToast();
    }
    HistFile.changed();
  }
  const histBreak = () => (Hist.group = null); // the next change starts a new step
  const canRedo = () => Hist.future.length > 0;
  // Puts the timeline where step e started (back) or ended. A step read from a damaged history
  // file that doesn't fit, or would bring back an unsafe id, is refused.
  function stepTo(e, back) {
    const tourDone = S.data.settings.tourDone; // Undo never brings the tour back
    const { seenVersion, updatedFrom } = S.data.settings; // …or What's new
    const photoPosts = S.data.settings.photoPosts; // …or the start-up move of posts with pictures (it'd run again)
    let data;
    let s;
    try {
      s = applyDiff(copySnapRefs(Hist.cur), e.diff, back);
      data = unsnap(s);
      if (!idsSafe(data)) throw new Error('unsafe id');
    } catch {
      histReset();
      HistFile.changed();
      toast('That step can’t be undone any more.');
      return false;
    }
    S.data = data;
    if (tourDone !== undefined) S.data.settings.tourDone = tourDone;
    if (seenVersion !== undefined) S.data.settings.seenVersion = seenVersion;
    if (updatedFrom !== undefined) S.data.settings.updatedFrom = updatedFrom;
    else delete S.data.settings.updatedFrom;
    if (photoPosts === true) S.data.settings.photoPosts = true;
    if (S.filter && S.filter.type === 'color' && !colorById(S.filter.id)) S.filter = null;
    S.multi = new Set([...S.multi].filter((id) => eventById(id)));
    S.data.updatedAt = nowIso();
    // The step's snapshot is already the new timeline record by record: only the settings may differ
    // (the tour and What's new are kept). Cutting a large timeline up again took as long as the Undo.
    s.settings = JSON.stringify(S.data.settings || {});
    Hist.cur = s;
    songIdsAfterStep((e.diff.lists && e.diff.lists.songs && e.diff.lists.songs.ch) || []);
    titleDetailsAfterStep();
    Store.schedule();
    applyTheme();
    renderAll();
    return true;
  }
  // Finish whatever is open first, so the step being undone is the one you just made.
  function settleForHistory() {
    if (!pop.hidden) closePopover();
    if (!modal.hidden && !modal.dataset.locked) closeModal();
    histBreak();
  }
  function undo() {
    settleForHistory();
    const e = Hist.past.pop();
    if (!e) return toast('Nothing to undo');
    if (!stepTo(e, true)) return;
    Hist.future.push(e);
    HistFile.changed();
    toast(`Undid: ${e.label}${showChange(e, true)}`, canRedo() ? { label: 'Redo', fn: redo } : null);
  }
  function redo() {
    settleForHistory();
    const e = Hist.future.pop();
    if (!e) return toast('Nothing to redo');
    if (!stepTo(e, false)) return;
    Hist.past.push(e);
    HistFile.changed();
    toast(`Redid: ${e.label}${showChange(e, false)}`, { label: 'Undo', fn: undo });
  }

  // After an undo or redo, the memories it changed come into view and glow for a moment, so you
  // can see what happened. Returns a few words for the message ("— now May 2015") when one moved.
  let flashTimer = 0;
  function showChange(e, back) {
    const L = e.diff.lists.events;
    if (!L) return '';
    const now = back ? 1 : 2;
    const evs = L.ch
      .filter((c) => c[now] != null)
      .map((c) => eventById(c[0]))
      .filter((ev) => ev && ev.start && layerById(ev.layerId) && !layerById(ev.layerId).hidden);
    if (!evs.length || evs.length > 50) return '';
    S.flash = new Set(evs.map((ev) => ev.id));
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      S.flash = null;
      requestRender();
    }, 1800);
    const first = evs[0];
    const scrollTo = () => {
      S.keepEv = first.id;
      render();
      const el = evMark(first.id);
      if (!el) return;
      const wr = lanesWrap.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      if (r.top < wr.top || r.bottom > wr.bottom) lanesWrap.scrollTop += r.top - wr.top - wr.height / 3;
    };
    const exs = evs.map(extent);
    if (exs.some((x) => x.b > S.view.start && x.a < S.view.end)) scrollTo();
    else {
      const a = Math.min(...exs.map((x) => x.a));
      const b = Math.max(...exs.map((x) => x.b));
      const span = S.view.end - S.view.start;
      const pad = (b - a) * 0.2;
      const target = b - a < span * 0.7 ? { start: (a + b) / 2 - span / 2, end: (a + b) / 2 + span / 2 } : { start: a - pad, end: b + pad };
      animateTo(target).then((ok) => ok && scrollTo());
    }
    if (evs.length === 1) {
      const c = L.ch.find((x) => x[0] === first.id);
      try {
        const before = c && c[back ? 2 : 1] != null ? JSON.parse(c[back ? 2 : 1]) : null;
        if (before && (before.start !== first.start || before.end !== first.end || !!before.ongoing !== !!first.ongoing)) return ` — now ${whenText(first)}`;
      } catch {
        /* the message just stays short */
      }
    }
    return '';
  }

  // The history is kept next to the timeline (undo-history.json; in the browser-only mode, in this
  // browser), so Undo still works after AllMyLife was closed. It belongs to one saved version of the
  // timeline (stamp): if the timeline was changed anywhere else since, the old steps are dropped.
  const LS_HIST = 'allmylife.history.v1';
  // The most the server takes for the timeline or the Undo history: MAX_JSON in server.js and in
  // import.js (the `limits` check makes sure all three agree).
  const MAX_SAVE = 50 * 1024 * 1024;
  const HistFile = {
    dirty: false,
    busy: false,
    timer: 0,
    changed() {
      this.dirty = true;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.save(), 1500);
    },
    // At most 80% of what the server takes (MAX_SAVE): the oldest steps go first, then, if one step is
    // bigger than that on its own (a very large import), the Redo steps furthest away. Sending more
    // only made the server refuse it, again every few seconds.
    body() {
      const cap = 0.8 * MAX_SAVE;
      const fits = (json) => json.length * 3 < cap || new Blob([json]).size < cap; // bytes, as the server counts
      let past = Hist.past;
      let future = Hist.future;
      for (;;) {
        const json = JSON.stringify({ version: 1, stamp: String(S.data.updatedAt ?? ''), past, future });
        if (fits(json) || (!past.length && !future.length)) return json;
        if (past.length) past = past.slice(Math.ceil(past.length / 4));
        else future = future.slice(Math.ceil(future.length / 4)); // the next Redo is the last one
      }
    },
    // Saved only once the timeline itself is, so the two always match on disk.
    ready() {
      return !Store.blocked && Store.base === String(S.data.updatedAt ?? '');
    },
    async save() {
      clearTimeout(this.timer);
      if (!this.dirty || Store.blocked) return;
      if (this.busy) {
        this.timer = setTimeout(() => this.save(), 300);
        return;
      }
      if (!this.ready()) {
        this.timer = setTimeout(() => this.save(), 600);
        return;
      }
      this.dirty = false;
      const body = this.body();
      if (Store.mode !== 'server') {
        lsSet(LS_HIST, body); // too big for this browser: Undo then lasts until the tab is closed
        return;
      }
      this.busy = true;
      try {
        const r = await drained(await fetch('api/history', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body }));
        if (r.status === 409) return; // the timeline was changed elsewhere: this history no longer applies
        if (!r.ok) throw new Error(String(r.status));
      } catch {
        this.dirty = true;
        this.timer = setTimeout(() => this.save(), 5000);
      } finally {
        this.busy = false;
      }
    },
    // Closing: save it now (the desktop app waits for this).
    async flush() {
      for (let i = 0; i < 20 && (this.busy || (this.dirty && !this.ready() && !Store.blocked)); i++) await new Promise((r) => setTimeout(r, 100));
      await this.save();
    },
    // The browser tab is closing: the browser delivers small histories even after it has gone.
    flushOnExit() {
      if (!(this.dirty || this.busy) || !this.ready()) return;
      const body = this.body();
      if (Store.mode !== 'server') lsSet(LS_HIST, body);
      else if (body.length < 60000 && navigator.sendBeacon) navigator.sendBeacon('api/history', new Blob([body], { type: 'application/json' }));
    },
    // tries: when another window has just saved, its history follows a moment later.
    async load(tries = 0) {
      let txt = null;
      if (Store.mode === 'server') {
        try {
          const r = await fetch('api/history', { cache: 'no-store' });
          if (r.status === 200) txt = await r.text();
        } catch {
          txt = null;
        }
      } else txt = lsGet(LS_HIST);
      if (!txt || Store.blocked) return;
      try {
        const h = JSON.parse(txt);
        if (!h || h.version !== 1) return;
        if (String(h.stamp) !== String(S.data.updatedAt ?? '')) {
          if (tries > 0) setTimeout(() => !Hist.past.length && !Hist.future.length && this.load(tries - 1), 2000);
          return;
        }
        if (!Array.isArray(h.past) || !Array.isArray(h.future) || ![...h.past, ...h.future].every(validStep)) return;
        if (Hist.past.length || Hist.future.length) return; // something was already changed meanwhile
        Hist.past = h.past.slice(-HIST_MAX);
        Hist.future = h.future.slice(-HIST_MAX);
      } catch {
        /* an unreadable history: start a fresh one */
      }
    },
  };
  // A step read from disk must have the shape AllMyLife writes, or it isn't used at all.
  function validStep(e) {
    const str = (x) => typeof x === 'string';
    const pair = (p) => Array.isArray(p) && p.length === 2 && str(p[0]) && str(p[1]);
    const d = e && e.diff;
    if (!e || !str(e.label) || e.label.length > 300 || !d || typeof d !== 'object' || !d.lists || typeof d.lists !== 'object') return false;
    if ((d.top && !pair(d.top)) || (d.settings && !pair(d.settings))) return false;
    for (const [k, L] of Object.entries(d.lists)) {
      if (!LISTS.includes(k) || !L || !Array.isArray(L.ch)) return false;
      for (const c of L.ch) {
        if (!Array.isArray(c) || c.length !== 5 || !str(c[0]) || !(c[1] === null || str(c[1])) || !(c[2] === null || str(c[2])) || !Number.isInteger(c[3]) || !Number.isInteger(c[4])) return false;
      }
      if (L.order && !(Array.isArray(L.order) && L.order.length === 2 && L.order.every((o) => Array.isArray(o) && o.every(str)))) return false;
    }
    return true;
  }
  const shortName = (s) => (s.length > 40 ? `${s.slice(0, 39)}…` : s);

  // ═══════════════════════════════════════════════════════════ layout & ticks
  const STEPS = [['d', 1], ['d', 2], ['d', 7], ['m', 1], ['m', 3], ['m', 6], ['y', 1], ['y', 2], ['y', 5], ['y', 10], ['y', 20], ['y', 50]];
  const stepMs = ([u, n]) => (u === 'd' ? n * DAY : u === 'm' ? n * MONTH : n * YEAR);
  function pickStep(span, plotW, minPx = 62) {
    return STEPS.find((s) => (stepMs(s) / span) * plotW >= minPx) || STEPS[STEPS.length - 1];
  }

  function genTicks(range, step) {
    const [u, n] = step;
    const out = [];
    const s = new Date(range.start);
    if (u === 'y') {
      let y = Math.floor(s.getUTCFullYear() / n) * n;
      for (let i = 0; i < 500; i++, y += n) {
        const t = Date.UTC(y, 0, 1);
        if (t > range.end) break;
        if (t >= range.start) out.push({ t, u, y, m: 0, d: 1, major: n < 10 ? y % 10 === 0 : y % 50 === 0 });
      }
    } else if (u === 'm') {
      let k = Math.floor((s.getUTCFullYear() * 12 + s.getUTCMonth()) / n) * n;
      for (let i = 0; i < 1500; i++, k += n) {
        const y = Math.floor(k / 12);
        const m = k - y * 12;
        const t = Date.UTC(y, m, 1);
        if (t > range.end) break;
        if (t >= range.start) out.push({ t, u, y, m, d: 1, major: m === 0 });
      }
    } else {
      let t = Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate());
      if (n === 7) t -= ((new Date(t).getUTCDay() + 6) % 7) * DAY;
      else t = Math.floor(t / (n * DAY)) * n * DAY;
      for (let i = 0; i < 1500; i++, t += n * DAY) {
        if (t > range.end) break;
        if (t >= range.start) {
          const dt = new Date(t);
          out.push({ t, u, y: dt.getUTCFullYear(), m: dt.getUTCMonth(), d: dt.getUTCDate(), major: dt.getUTCDate() === 1 });
        }
      }
    }
    return out;
  }

  function tickLabel(tk) {
    if (tk.u === 'y') return String(tk.y);
    if (tk.u === 'm') return tk.m === 0 ? String(tk.y) : MONTHS[tk.m];
    return tk.m === 0 && tk.d === 1 ? `${tk.d} ${MONTHS[tk.m]} ${tk.y}` : `${tk.d} ${MONTHS[tk.m]}`;
  }

  function minorTicks(L) {
    const [u, n] = L.step;
    const out = [];
    const { range } = L;
    if (u === 'y' && n > 1 && (YEAR / L.span) * L.plotW >= 9) {
      let y = new Date(range.start).getUTCFullYear();
      for (let i = 0; i < 400; i++, y++) {
        const t = Date.UTC(y, 0, 1);
        if (t > range.end) break;
        if (t >= range.start && y % n) out.push(Math.round(L.xOf(t)) + 0.5);
      }
    } else if (u === 'm' && n > 1 && (MONTH / L.span) * L.plotW >= 9) {
      const s = new Date(range.start);
      let k = s.getUTCFullYear() * 12 + s.getUTCMonth();
      for (let i = 0; i < 1500; i++, k++) {
        const t = Date.UTC(Math.floor(k / 12), k % 12, 1);
        if (t > range.end) break;
        if (t >= range.start && k % n) out.push(Math.round(L.xOf(t)) + 0.5);
      }
    }
    return out;
  }

  const gutterFor = (width) => (width < 640 ? 112 : 176);
  // A folded layer is a thin strip: colored marks only, no labels or photos.
  const FOLD_H = 26;

  // Everything that depends on a layer's size: bar height, thumbnails, fonts.
  const metricsCache = new Map();
  function metrics(size) {
    let M = metricsCache.get(size);
    if (M) return M;
    const rowH = size;
    const barH = Math.max(14, rowH - 8);
    const fsT = rowH >= 64 ? 14 : rowH >= 42 ? 13 : 12;
    M = {
      rowH,
      barH,
      fsT,
      two: barH >= 36, // room for a second line with the dates
      fT: `600 ${fsT}px ${FONT}`,
      fP: `500 ${fsT}px ${FONT}`,
      fW: `500 11px ${FONT}`,
      thumb: barH >= 18 ? barH - 4 : 0, // square thumbnail inside a bar
      pThumb: rowH >= 26 ? rowH - 8 : 0, // square thumbnail for a moment
      dotR: clamp(Math.round(rowH * 0.2), 5, 9),
      rx: clamp(Math.round(barH / 3.4), 4, 10),
    };
    metricsCache.set(size, M);
    return M;
  }
  const FOLD_M = { ...metrics(SIZE_MIN), rowH: FOLD_H - LANE_PAD * 2, barH: 6, two: false, thumb: 0, pThumb: 0, dotR: 3.5, rx: 3, folded: true };

  // The flag a memory on the Country layer is drawn as ('' when it has none).
  function flagCc(ev) {
    if (!window.LLFlags || !isCountryLayer(layerById(ev.layerId))) return '';
    let cc = ev.place && ev.place.cc;
    if (!cc && mapData) {
      const ct = countryByName(ev.title);
      cc = ct && ct.cc;
    }
    return cc && LLFlags.has(cc) ? cc : '';
  }
  const isLocked = (ev) => !!ev && (!!ev.locked || !!(layerById(ev.layerId) || {}).locked);

  // Where and how one memory is drawn on its layer.
  function layoutItem(ev, M, xOf, dimOk) {
    const ex = extent(ev);
    const color = evColor(ev);
    const code = evCode(ev);
    const dim = dimOk && isDimmed(ev);
    const cover = coverOf(ev) || soloCover(ev) || (ev.solo && (ev.photos || [])[0]) || videoStill(ev);
    // A degree goes under the name, before the dates; a layer with room for one line shows it after the name.
    const deg = ev.degree || '';
    const sub = M.two ? [deg, whenText(ev)].filter(Boolean).join(' · ') : '';
    const named = deg && !M.two ? `${ev.title} · ${deg}` : ev.title;
    if (ex.period) {
      const x0 = xOf(ex.a);
      const x1 = Math.max(xOf(ex.b), x0 + 4);
      const w = x1 - x0;
      const label = named + (ev.ongoing ? '  →' : '');
      const lw = Math.max(textW(label, M.fT), sub ? textW(sub, M.fW) : 0);
      const flag = M.folded ? '' : flagCc(ev);
      const th = cover && !flag ? M.thumb : 0; // a flag bar shows the flag, not the photo
      const tIn = !!th && w >= th + 4;
      // A bar too short for its photo (zoomed out) is drawn as wide as the photo, so the photo
      // stays on its memory instead of floating next to it like a second one.
      const x1v = th && !tIn ? x0 + th + 4 : x1;
      const inside = x1v === x1 && w >= (tIn ? th + 9 : 0) + lw + 18 + (isLocked(ev) ? 14 : 0) + (ev.songs && ev.songs.length && !ev.solo ? 15 : 0);
      // A country is drawn as its flag alone. Its name and dates only come in on hover, always inside
      // the bar, cut at its end when they don't fit (zooming in gives them room).
      if (flag) return { ev, color, code, dim, cover, sub, period: true, x0, x1, x1v, label, th, tIn, inside: true, flag, o0: x0, o1: x1v };
      return { ev, color, code, dim, cover, sub, period: true, x0, x1, x1v, label, th, tIn, inside, flag, o0: x0, o1: inside ? x1 : x1v + 8 + Math.min(lw, LABEL_MAX) };
    }
    const x = xOf(ex.mid);
    const lw = Math.max(textW(named, M.fP), sub ? textW(sub, M.fW) : 0);
    const s = cover ? M.pThumb : 0;
    const half = s ? s / 2 + 2.5 : M.dotR;
    return { ev, color, code, dim, cover, sub, period: false, x, label: named, s, half, o0: x - half - 3, o1: x + half + 7 + Math.min(lw, LABEL_MAX) };
  }

  // ═══════════════════════════════════════════════════════════ the crowded day layer
  // A layer whose memories are mostly imported single days (isSheetDay) is a "day layer" (Direction C,
  // "See it land"): one row of fixed height, never stacked into rows. Under 3 px a day it shows one
  // column per month in the layer's colour, scaled to the busiest month on screen (hover names the
  // month, click zooms to it). From 3 px a day, one bead per day sized by its posts (1, 2–4, 5 or
  // more, the number when it fits), a still for a day with only a video, and on a photos layer small
  // squares that become thumbnails. Month bins are worked out once per version of the data.
  const DL_H = 64; // a day layer's height at the usual size
  const DL_CY = 40; // the bead line, from the layer's top
  const DL_BIG = 24; // the biggest thumbnail at the usual size
  // Made taller (its size, by the grip under its name or the layer's Size): DL_H at SIZE_DEFAULT or
  // less, then 2 px a step, up to 220 px. The bead line stays in the middle; thumbnails grow with it,
  // and a posts layer shows each day's photo.
  const dlHeight = (layer) => Math.max(DL_H, Math.round((DL_H * (layer.size || SIZE_DEFAULT)) / SIZE_DEFAULT));
  const DL_BEADS = 3; // pixels a day from which each day is drawn
  const DL_MIXED = 30; // imported days a layer with your own memories needs to become a day layer
  const DL_M = { ...metrics(SIZE_DEFAULT), rowH: DL_H - LANE_PAD * 2, two: false, thumb: 0, pThumb: 0, dotR: 5 };
  const WD3 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dlFont = `600 13px ${FONT}`;
  const dlNum = `700 13px ${FONT}`;

  // What a day holds: n (its posts, or pictures on a photos day) and its photos and videos.
  function dayCounts(ev) {
    const ph = (ev.photos || []).length;
    const vi = (ev.videos || []).length;
    const media = !!ev.source && ev.source.part === 'media';
    const posts = Array.isArray(ev.posts) ? ev.posts.length : 0;
    const videoOnly = vi > 0 && !ph && (media || (ev.posts || []).every((p) => p && Array.isArray(p.videos) && p.videos.length));
    return { n: Math.max(1, media ? ph + vi : posts), posts, ph, vi, media, videoOnly };
  }
  const dayWhat = (c, photos) =>
    (photos ? [c.ph ? plural(c.ph, 'photo', 'photos') : '', c.vi ? plural(c.vi, 'video', 'videos') : ''] : [plural(c.posts || 1, 'post', 'posts'), c.ph ? plural(c.ph, 'photo', 'photos') : '', c.vi ? plural(c.vi, 'video', 'videos') : ''])
      .filter(Boolean)
      .join(', ') || '1 memory';
  const monthName = (k) => `${MONTHS[k % 12]} ${Math.floor(k / 12)}`;
  // "Sat 13 Dec 2014" ("Dec 2014" for a day without one).
  function shortDay(s, year = true) {
    const p = parseD(s);
    if (!p || !p.m) return fmtD(s);
    const md = `${MONTHS[p.m - 1]}${year ? ` ${p.y}` : ''}`;
    return p.d ? `${WD3[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()]} ${p.d} ${md}` : md;
  }
  // A month column in words. photos: the layer's word is pictures (all of them, a post's too); else
  // posts, then the photos and videos of days that hold pictures in no post. Each counted as itself.
  function monthWhat(b, photos) {
    const days = plural(b.dates.size, 'day', 'days');
    const ph = photos ? b.ph : b.lph;
    const vi = photos ? b.vi : b.lvi;
    const parts = [!photos || !(ph || vi) ? (b.posts ? plural(b.posts, 'post', 'posts') : '') : '', ph ? plural(ph, 'photo', 'photos') : '', vi ? plural(vi, 'video', 'videos') : ''].filter(Boolean);
    if (!parts.length) return `${plural(b.n, photos ? 'photo' : 'post', photos ? 'photos' : 'posts')} on ${days}`;
    const last = parts.pop();
    return `${parts.length ? `${parts.join(', ')} and ${last}` : last} on ${days}`;
  }

  // Per layer: is it a day layer, its moments sorted by time, its periods, and its month bins
  // (k = year × 12 + month → { n, dates, posts, ph, vi, lph, lvi, evs }: dates, the dates it holds, so a
  // day of posts and its photos day count once; posts; all photos and videos; lph, lvi: those of days
  // with pictures in no post). Rebuilt only when the data changes.
  let dlCache = null;
  function dayInfo() {
    const evs = S.data.events;
    const stamp = `${S.data.updatedAt}|${evs.length}`;
    if (dlCache && dlCache.evs === evs && dlCache.stamp === stamp) return dlCache.layers;
    const layers = new Map();
    const media = new Map(); // a platform's photos day by its date (platform|day), for its posts day
    for (const ev of evs) {
      // A photos day first; else the day of posts with pictures (on the photos layer from 1.15.0).
      if (ev.source && (ev.source.part === 'media' || ev.source.pics === true) && coverOf(ev)) {
        const k = `${ev.source.kind}|${ev.source.day || ev.start}`;
        if (ev.source.part === 'media' || !media.has(k)) media.set(k, ev);
      }
      if (!ev.start || !parseD(ev.start)) continue;
      let L = layers.get(ev.layerId);
      if (!L) layers.set(ev.layerId, (L = { all: 0, days: 0, media: 0, list: [], periods: [], bins: new Map(), maxBin: 0, day: false, photos: false }));
      L.all++;
      if (isPeriod(ev)) {
        L.periods.push(ev);
        continue;
      }
      if (isSheetDay(ev)) {
        L.days++;
        if (ev.source.part === 'media' || ev.source.pics === true) L.media++;
      }
      const t = extent(ev).mid;
      const c = dayCounts(ev);
      L.list.push({ t, ev, c });
      const dt = new Date(t);
      const k = dt.getUTCFullYear() * 12 + dt.getUTCMonth();
      let b = L.bins.get(k);
      if (!b) L.bins.set(k, (b = { n: 0, dates: new Set(), posts: 0, ph: 0, vi: 0, lph: 0, lvi: 0, evs: [] }));
      b.n += c.n;
      b.dates.add(ev.start);
      b.posts += c.media ? 0 : c.posts;
      b.ph += c.ph;
      b.vi += c.vi;
      if (c.media) (b.lph += c.ph), (b.lvi += c.vi);
      b.evs.push(ev);
    }
    for (const L of layers.values()) {
      // Your own layer becomes a day layer only once imported days are most of it and many: a few
      // dragged onto it never take its rows and labels away. A layer of only imported days always is.
      L.day = L.days * 2 > L.all && (L.days === L.all || L.days >= DL_MIXED);
      L.photos = L.media * 2 > L.days;
      // Imported days on one date side by side (your own memories after them), so dayGroups makes them
      // one mark whatever order they were saved in.
      L.list.sort((a, b) => a.t - b.t || isSheetDay(b.ev) - isSheetDay(a.ev) || (a.ev.start < b.ev.start ? -1 : a.ev.start > b.ev.start ? 1 : 0));
      L.list = dayGroups(L.list);
      for (const b of L.bins.values()) L.maxBin = Math.max(L.maxBin, b.n);
    }
    dlCache = { evs, stamp, layers, media, dim: null };
    return layers;
  }
  // Imported days on the same date on one layer (Facebook and Instagram on a shared layer, or a
  // platform's posts with pictures and its other pictures) are one mark: one entry whose ev is the
  // first (DAY_ORDER), with evs all of them and their counts added up (c.cover: the one whose picture
  // shows). Entries in time order; your own memories stay entries of their own.
  const DAY_KINDS = ['facebook', 'instagram', 'x', 'twitter'];
  const DAY_SLOTS = ['posts', 'pics', 'media'];
  const daySlot = (ev) => (ev.source.part === 'media' ? 'media' : ev.source.pics === true ? 'pics' : 'posts');
  const dayRank = (ev) => (DAY_KINDS.indexOf(ev.source.kind) + 1 || 9) * 10 + DAY_SLOTS.indexOf(daySlot(ev));
  function dayGroups(list) {
    const out = [];
    for (let i = 0; i < list.length; ) {
      let j = i + 1;
      const e = list[i];
      if (isSheetDay(e.ev)) while (j < list.length && list[j].t === e.t && isSheetDay(list[j].ev) && list[j].ev.start === e.ev.start) j++;
      if (j - i === 1) out.push(e);
      else {
        const g = list.slice(i, j).sort((a, b) => dayRank(a.ev) - dayRank(b.ev));
        const c = { n: 0, posts: 0, ph: 0, vi: 0, media: true, videoOnly: true, evs: g.map((x) => x.ev), kinds: [...new Set(g.map((x) => x.ev.source.kind))] };
        for (const x of g) {
          c.n += x.c.n;
          c.posts += x.c.posts;
          c.ph += x.c.ph;
          c.vi += x.c.vi;
          c.media = c.media && x.c.media;
          c.videoOnly = c.videoOnly && x.c.videoOnly;
        }
        c.videoOnly = c.videoOnly && c.vi > 0 && !c.ph;
        c.cover = (g.find((x) => x.c.ph && coverOf(x.ev)) || g.find((x) => x.c.vi) || g[0]).ev;
        out.push({ t: e.t, ev: g[0].ev, c });
      }
      i = j;
    }
    return out;
  }
  // A memory's mark on the timeline (or a part of it): its own, or the one mark of its day's group.
  const evMark = (id, sub = '') => lanesSvg.querySelector(`[data-ev="${CSS.escape(id)}"]${sub}, [data-evs~="${CSS.escape(id)}"]${sub}`);
  // Whether a mark on the timeline stands for this memory (one of a day's group, too).
  const itemHas = (it, id) => !!it && !!it.ev && (it.ev.id === id || !!(it.c && it.c.evs && it.c.evs.some((e) => e.id === id)));
  const itemOn = (it) => itemHas(it, S.sel) || (!!S.ring && itemHas(it, S.ring)) || (it.c && it.c.evs ? it.c.evs.some((e) => S.multi.has(e.id)) : S.multi.has(it.ev.id));
  // What a day's mark holds, in words: per platform when more than one shares the date.
  function dayItemWhat(it, photos) {
    const evs = it.c.evs;
    if (!evs) return dayWhat(it.c, photos);
    const by = new Map();
    for (const ev of evs) {
      const name = sheetPlatform(ev).name;
      const c = dayCounts(ev);
      const b = by.get(name) || { posts: 0, ph: 0, vi: 0 };
      b.posts += c.posts;
      b.ph += c.ph;
      b.vi += c.vi;
      by.set(name, b);
    }
    const one = (b) => dayWhat(b, !b.posts);
    return by.size === 1 ? one([...by.values()][0]) : [...by].map(([name, b]) => `${name}: ${one(b)}`).join('; ');
  }
  const dayLayerOf = (layer) => {
    const L = dayInfo().get(layer.id);
    return L && L.day ? L : null;
  };
  // How much of a month bin a search or a highlight lights up (cached for the same search).
  function binLit(info, k, b) {
    const key = `${S.search}|${S.filter ? `${S.filter.type}:${S.filter.id}` : ''}`;
    if (!dlCache.dim || dlCache.dim.key !== key) dlCache.dim = { key, m: new Map() };
    const id = `${info.list.length ? info.list[0].ev.layerId : ''}|${k}`;
    let n = dlCache.dim.m.get(id);
    if (n === undefined) {
      n = 0;
      for (const ev of b.evs) if (!isDimmed(ev)) n += dayCounts(ev).n;
      dlCache.dim.m.set(id, n);
    }
    return n;
  }
  // The darker shade busy days are drawn in (the layer's own colour in a dark theme).
  function dlBusy(hex, t) {
    if (!isHex(hex) || (isHex(t.panel) && inkFor(t.panel) === '#ffffff')) return hex;
    const n = parseInt(hex.slice(1), 16);
    const f = (v) => Math.round(v * 0.78);
    return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => f(v).toString(16).padStart(2, '0')).join('')}`;
  }

  // One day on a day layer: where it sits and how big it is drawn.
  // big: the biggest thumbnail (DL_BIG, more on a taller layer). On a taller layer a day with a photo
  // (or only a video's still) is a thumbnail as big as its neighbours leave room for (tallFit); a day
  // with no picture to show keeps its usual shape.
  function dayItem(ev, c, xOf, ppd, photos, dimOk, big = DL_BIG) {
    c = c || dayCounts(ev);
    const x = xOf(extent(ev).mid);
    const tier = c.n === 1 ? 1 : c.n <= 4 ? 2 : 3;
    const it = { ev, color: evColor(ev), code: evCode(ev), dim: dimOk && (c.evs ? c.evs.every(isDimmed) : isDimmed(ev)), period: false, x, label: '', c, tier, row: 0, kind: 'dot', half: 3, num: false };
    const pev = c.cover || ev; // the memory whose picture the mark shows
    const v0 = c.videoOnly && (pev.videos || [])[0];
    const tallCov = big > DL_BIG ? (c.ph ? coverOf(pev) : null) || (v0 && v0.poster ? { thumb: v0.poster, still: true } : null) || sameDayCover(ev) : null;
    if (tallCov) {
      it.cover = tallCov;
      it.play = !!tallCov.still;
      it.want = big * [0.58, 0.75, 1][tier - 1];
      tallSize(it, ppd - 2);
    } else if (c.videoOnly && ppd >= 6) {
      const v = (pev.videos || [])[0];
      it.kind = 'video';
      it.half = 11;
      if (v && v.poster) (it.cover = { thumb: v.poster }), (it.s = 16);
    } else if (photos) {
      const thumbs = ppd >= 14;
      const cov = thumbs ? coverOf(pev) : null;
      const side = thumbs ? Math.min(ppd - 2, [14, 18, 24][tier - 1]) : [clamp(ppd * 0.8, 3, 6), clamp(ppd, 4, 9), 12][tier - 1];
      it.kind = cov ? 'thumb' : 'sq';
      it.half = side / 2;
      if (cov) (it.cover = cov), (it.s = side);
      it.num = !!cov && tier === 3; // a count on the thumbnail, if it fits (dayLane decides)
    } else {
      it.half = tier === 1 ? clamp(ppd * 0.42, 1.6, 3.2) : tier === 2 ? clamp(ppd * 0.62, 2.4, 4.8) : c.n >= 10 ? Math.max(11.5, textW(String(c.n), dlNum) / 2 + 3) : 9.5;
      it.num = tier === 3;
    }
    it.o0 = x - it.half - 2;
    it.o1 = x + it.half + 2;
    return it;
  }
  // A posts day without a picture of its own shows the cover of the same platform's photos day on
  // that date (Facebook keeps a day's uploads apart from its posts).
  function sameDayCover(ev) {
    const src = ev.source;
    if (!src || src.part !== 'posts' || !dlCache) return null;
    const m = dlCache.media.get(`${src.kind}|${src.day || ev.start}`);
    return m ? coverOf(m) : null;
  }
  // A thumbnail on a taller layer at side `room` (at most what it wants): a plain square when too small.
  function tallSize(it, room) {
    const side = clamp(room, 6, it.want);
    it.kind = it.cover && side >= 14 ? 'thumb' : 'sq';
    it.half = side / 2;
    it.s = it.kind === 'thumb' ? side : 0; // the snapshot embeds the pictures of items with a size
    it.num = it.kind === 'thumb' && it.tier === 3;
    it.o0 = it.x - it.half - 2;
    it.o1 = it.x + it.half + 2;
  }
  // On a taller layer each thumbnail fills the layer (what it wants) unless a neighbour is close: next
  // to another picture it may cover up to TALL_OVERLAP of it (the later day on top), so a lone day
  // uses the whole height and only a busy stretch gets smaller. A day without a picture next to one
  // stays clear of it, and days on the same date (Facebook and Instagram on a shared layer) split the
  // room (items in time order).
  const TALL_OVERLAP = 0.3;
  function tallFit(items) {
    const key = (it) => Math.round(it.x * 2) / 2;
    const at = new Map();
    for (const it of items) at.set(key(it), (at.get(key(it)) || 0) + 1);
    items.forEach((it, i) => {
      if (!it.want) return;
      const k = key(it);
      let r = Infinity;
      // The nearest item on another date, on each side.
      for (const step of [-1, 1]) {
        let j = i + step;
        while (items[j] && key(items[j]) === k) j += step;
        const nb = items[j];
        if (!nb) continue;
        const d = Math.abs(nb.x - it.x);
        r = Math.min(r, nb.want ? d / (1 - TALL_OVERLAP) : 2 * (d - nb.half - 2));
      }
      tallSize(it, r / at.get(k));
    });
  }
  // Days on the same date (Facebook and Instagram on a shared layer) sit side by side around it, so
  // each can be seen and clicked (items in time order).
  function dlSpread(items) {
    for (let i = 0; i < items.length; ) {
      let j = i + 1;
      while (j < items.length && Math.abs(items[j].x - items[i].x) < 0.5) j++;
      if (j - i > 1) {
        const g = items.slice(i, j);
        let x = items[i].x - g.reduce((w, it) => w + it.half * 2 + 2, -2) / 2;
        for (const it of g) {
          it.x = x + it.half;
          it.o0 = it.x - it.half - 2;
          it.o1 = it.x + it.half + 2;
          x += it.half * 2 + 2;
        }
      }
      i = j;
    }
  }
  // A thumbnail's count badge: its half width.
  const dlBadgeW = (n) => (textW(String(n), dlNum) + 10) / 2;

  // The lane of a day layer (computeLayout's laneFor sends one here).
  function dayLane(layer, idx, y, info, c) {
    const ppd = c.plotW / (c.span / DAY);
    const mode = ppd < DL_BEADS ? 'months' : 'beads';
    const h = dlHeight(layer);
    const big = DL_BIG + (h - DL_H);
    const { D, xOf } = c;
    const items = [];
    const moved = (ev) => D && ev.id === D.id;
    const kept = (ev) => ev.id === S.sel || S.multi.has(ev.id) || ev.id === S.keepEv || ev.id === S.sheet || !!(S.flash && S.flash.has(ev.id));
    if (mode === 'beads') {
      const a = c.range.start - DAY;
      const b = c.range.end + DAY;
      const list = info.list;
      let lo = 0;
      let hi = list.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid].t < a) lo = mid + 1;
        else hi = mid;
      }
      for (let i = lo; i < list.length && list[i].t <= b; i++) if (!moved(list[i].ev)) items.push(dayItem(list[i].ev, list[i].c, xOf, ppd, info.photos, c.dimOk, big));
      if (big > DL_BIG) tallFit(items);
      dlSpread(items);
      // Busy days keep their number when it fits: the busiest first; one squeezed by a busier one
      // is a plain large bead (or a thumbnail without its count).
      const placed = [];
      const busy = items.filter((it) => it.num).sort((p, q) => q.c.n - p.c.n || p.x - q.x);
      for (const it of busy) {
        const w = it.kind === 'thumb' ? dlBadgeW(it.c.n) : it.half;
        const fits = (it.kind !== 'thumb' || it.half * 2 >= 16) && placed.every((o) => Math.abs(o.x - it.x) >= o.w + w + 1);
        if (fits) placed.push({ x: it.x, w });
        else {
          it.num = false;
          if (it.kind === 'dot') (it.half = 6), (it.o0 = it.x - 8), (it.o1 = it.x + 8);
        }
      }
    } else {
      for (const e of info.list) if ((e.c.evs || [e.ev]).some(kept) && !moved(e.ev)) items.push(dayItem(e.ev, e.c, xOf, DL_BEADS, info.photos, c.dimOk, big));
    }
    for (const ev of info.periods) {
      if (moved(ev)) continue;
      const it = layoutItem(ev, FOLD_M, xOf, c.dimOk);
      it.row = 0;
      it.label = '';
      items.push(it);
    }
    if (D && D.orig.layerId === layer.id && D.orig.start) {
      const gh = isPeriod(D.orig) ? layoutItem(D.orig, FOLD_M, xOf, false) : dayItem(D.orig, null, xOf, Math.max(ppd, DL_BEADS), info.photos, false);
      gh.ghost = true;
      gh.row = 0;
      gh.label = '';
      items.push(gh);
    }
    let float = null;
    const fev = D && eventById(D.id);
    if (fev && fev.start && fev.layerId === layer.id) {
      float = isPeriod(fev) ? layoutItem(fev, FOLD_M, xOf, false) : dayItem(fev, null, xOf, Math.max(ppd, DL_BEADS), info.photos, false);
      float.row = 0;
      float.label = '';
    }
    const M = h === DL_H ? DL_M : { ...DL_M, rowH: h - LANE_PAD * 2 };
    // cy: the bead line, kept in the middle of a taller layer.
    return { layer, idx, y, h, rows: 1, items, float, M, folded: false, count: info.all, stride: M.rowH, capH: 0, dl: { mode, ppd, info, photos: info.photos, cy: DL_CY + (h - DL_H) / 2 } };
  }

  // For the checks (tests/day-layer.cjs): show a stretch of time now, and time one redraw (layout included).
  window.__allmylifeDayLayer = {
    show(start, end) {
      stopAnim();
      setView(start, end);
      render();
      return { ...S.view };
    },
    renderMs() {
      const t0 = performance.now();
      render();
      lanesSvg.getBoundingClientRect(); // with the browser's style and layout work
      return performance.now() - t0;
    },
    lanes: () => (S.layout ? S.layout.lanes.map((ln) => ({ id: ln.layer.id, h: ln.h, rows: ln.rows, mode: ln.dl ? ln.dl.mode : '', ppd: ln.dl ? ln.dl.ppd : 0 })) : []),
    // A layer's marks: the ids each one stands for (a day's group, or one memory).
    marks: (layerId) => ((dayInfo().get(layerId) || { list: [] }).list.map((x) => (x.c.evs ? x.c.evs.map((e) => e.id) : [x.ev.id]))),
  };

  function zoomToMonth(k) {
    const a = Date.UTC(Math.floor(k / 12), k % 12, 1);
    const b = Date.UTC(Math.floor(k / 12), (k % 12) + 1, 1);
    const pad = (b - a) * 0.08;
    animateTo({ start: a - pad, end: b + pad });
  }

  // What a day layer draws under its days: the bead line and the busiest days' labels, or the
  // month columns (each one a button: hover names it, click or Enter zooms to it).
  function dayLaneMarkup(ln, L, t, snapshot) {
    const { width: W, g, xOf } = L;
    const info = ln.dl.info;
    const color = ln.layer.color;
    const q = [];
    const top = ln.y;
    if (ln.dl.mode === 'beads') {
      const cy = top + ln.dl.cy;
      q.push(`<line x1="${g}" x2="${W}" y1="${cy}" y2="${cy}" stroke="${color}" stroke-opacity="0.3" stroke-width="1.2" pointer-events="none"/>`);
      // Labels only on the busiest days, where they fit.
      const days = ln.items.filter((it) => it.c && !it.ghost && !it.dim && it.c.n >= 5 && it.x >= g && it.x <= W);
      const max = days.reduce((m, it) => Math.max(m, it.c.n), 0);
      const placed = [];
      for (const it of days.filter((d) => d.c.n >= max * 0.35).sort((p, q2) => q2.c.n - p.c.n || p.x - q2.x)) {
        const text = `${shortDay(it.ev.start, false)} · ${it.c.evs ? dayItemWhat(it, info.photos).split('; ')[0] + (it.c.kinds.length > 1 ? ' …' : '') : info.photos ? plural(it.c.n, 'photo', 'photos') : plural(it.c.n, 'post', 'posts')}`;
        const w = textW(text, dlFont);
        const x0 = it.x - w / 2;
        if (x0 < g + 4 || x0 + w > W - 4 || placed.some(([a, b]) => x0 < b + 14 && x0 + w > a - 14)) continue;
        placed.push([x0, x0 + w]);
        q.push(`<g pointer-events="none"><line x1="${r1(it.x)}" x2="${r1(it.x)}" y1="${top + 21}" y2="${r1(cy - it.half - 3)}" stroke="${t.faint}"/><text x="${r1(it.x)}" y="${top + 17}" font-size="13" font-weight="600" fill="${t.text}" text-anchor="middle">${esc(text)}</text></g>`);
      }
      return q.join('');
    }
    // Month columns, scaled to the busiest month on screen.
    const s = new Date(L.range.start);
    const e = new Date(L.range.end);
    const k0 = s.getUTCFullYear() * 12 + s.getUTCMonth();
    const k1 = e.getUTCFullYear() * 12 + e.getUTCMonth();
    const lit = !snapshot && !!(S.search.trim() || S.filter);
    const cols = [];
    let max = 0;
    for (let k = k0; k <= k1; k++) {
      const b = info.bins.get(k);
      if (!b) continue;
      cols.push([k, b]);
      max = Math.max(max, b.n);
    }
    if (!max) return '';
    const base = top + ln.h - 8;
    const H = ln.h - 18;
    // One dashed line at a round number, so the heights can be read.
    const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].filter((v) => v <= max).pop() || 1;
    const v = step * Math.floor(max / step);
    const ly = r1(base - (v / max) * H);
    q.push(`<g pointer-events="none"><line x1="${g}" x2="${W}" y1="${ly}" y2="${ly}" stroke="${t.faint}" stroke-opacity="0.55" stroke-dasharray="2 4"/></g>`);
    for (const [k, b] of cols) {
      const x0 = xOf(Date.UTC(Math.floor(k / 12), k % 12, 1));
      const x1 = xOf(Date.UTC(Math.floor(k / 12), (k % 12) + 1, 1));
      if (x1 < g || x0 > W) continue;
      const mw = x1 - x0;
      const gap = mw > 4 ? 0.6 : 0;
      const h = Math.max(1.5, (b.n / max) * H);
      const what = monthWhat(b, info.photos);
      const label = `${monthName(k)} · ${what}`;
      const kb = snapshot ? '' : ` tabindex="0" role="button" aria-label="${esc(`${monthName(k)}, ${what} on the ${ln.layer.name} layer. Zoom in to this month`)}"`;
      const box = `x="${r1(x0 + gap)}" width="${r1(Math.max(0.8, mw - gap * 2))}"`;
      let col;
      if (lit) {
        const n = binLit(info, k, b);
        const hl = n ? Math.max(1.5, (n / max) * H) : 0;
        col = `<rect class="dl-col" ${box} y="${r1(base - h)}" height="${r1(h)}" fill="${color}" opacity="0.16"/>${hl ? `<rect ${box} y="${r1(base - hl)}" height="${r1(hl)}" fill="${color}" pointer-events="none"/>` : ''}`;
      } else col = `<rect class="dl-col" ${box} y="${r1(base - h)}" height="${r1(h)}" fill="${color}"/>`;
      q.push(`<g class="dl-month" data-dl="${ln.layer.id}" data-dlm="${k}" data-tip="${esc(label)}"${kb}><rect class="dl-hit" x="${r1(x0)}" y="${top + 2}" width="${r1(mw)}" height="${ln.h - 4}" fill="transparent"/>${col}</g>`);
    }
    const unit = info.photos ? 'photos' : 'posts';
    const tl = `${v} ${v === 1 ? unit.slice(0, -1) : unit}`;
    q.push(`<text x="${W - 8}" y="${r1(ly - 4)}" font-size="13" font-weight="500" fill="${t.muted}" text-anchor="end" stroke="${ln.idx % 2 ? t.laneAlt : t.lane}" stroke-width="3" paint-order="stroke" pointer-events="none">${esc(tl)}</text>`);
    return q.join('');
  }

  // One day's mark on a day layer: a bead, a square, a thumbnail or a video still.
  function dayShape(ln, it, sel, t, imgSrc, sfx, top) {
    const cy = ln.y + ln.dl.cy;
    const x = it.x;
    const q = [];
    const busy = it.tier === 3 ? dlBusy(it.color, t) : it.color;
    if (it.period) {
      return foldedMarkup(it, ln.y + ln.h - 9, FOLD_M, t, sel);
    }
    if (it.kind === 'video') {
      const bx = x - 11;
      const by = cy - 8;
      if (sel) q.push(`<rect x="${r1(bx - 4)}" y="${r1(by - 4)}" width="30" height="24" rx="7" fill="none" stroke="${t.text}" stroke-width="2"/>`);
      q.push(`<rect class="shape" x="${r1(bx)}" y="${r1(by)}" width="22" height="16" rx="4" fill="${it.color}" stroke="${t.panel}" stroke-width="1.5"/>`);
      if (it.cover) {
        const id = `dv${sfx}${clipSeq++}`;
        q.push(`<clipPath id="${id}"><rect x="${r1(bx)}" y="${r1(by)}" width="22" height="16" rx="4"/></clipPath><image href="${esc(imgSrc(it.cover.thumb))}" x="${r1(bx)}" y="${r1(by)}" width="22" height="16" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})" pointer-events="none"/>`);
      }
      q.push(`<rect x="${r1(bx)}" y="${r1(by)}" width="22" height="16" rx="4" fill="#000" fill-opacity="0.28" pointer-events="none"/><path d="M${r1(bx + 8.6)} ${r1(by + 4.3)}v7.4l6-3.7z" fill="#fff" pointer-events="none"/>`);
    } else if (it.kind === 'sq' || it.kind === 'thumb') {
      const s = it.half * 2;
      const rx = Math.max(1, Math.round(s * 0.18));
      if (sel) q.push(`<rect x="${r1(x - it.half - 4)}" y="${r1(cy - it.half - 4)}" width="${r1(s + 8)}" height="${r1(s + 8)}" rx="${rx + 3}" fill="none" stroke="${t.text}" stroke-width="2"/>`);
      q.push(`<rect class="shape" x="${r1(x - it.half)}" y="${r1(cy - it.half)}" width="${r1(s)}" height="${r1(s)}" rx="${rx}" fill="${busy}"${it.kind === 'thumb' ? ` stroke="${t.panel}" stroke-width="1.5"` : ''}/>`);
      if (it.kind === 'thumb') q.push(imageMarkup(imgSrc(it.cover.thumb), x - it.half, cy - it.half, s, rx, sfx));
      // A video's still: a dark wash and a play mark, sized with the thumbnail.
      if (it.kind === 'thumb' && it.play) {
        const m = clamp(s * 0.16, 3.5, 14);
        q.push(`<g pointer-events="none"><rect x="${r1(x - it.half)}" y="${r1(cy - it.half)}" width="${r1(s)}" height="${r1(s)}" rx="${rx}" fill="#000" fill-opacity="0.28"/><path d="M${r1(x - m * 0.6)} ${r1(cy - m)}v${r1(m * 2)}l${r1(m * 1.7)}-${r1(m)}z" fill="#fff"/></g>`);
      }
      if (it.num) {
        const bw = dlBadgeW(it.c.n);
        const bxc = x + it.half - 2;
        const byc = cy - it.half + 1;
        q.push(`<g pointer-events="none"><rect x="${r1(bxc - bw)}" y="${r1(byc - 8.5)}" width="${r1(bw * 2)}" height="17" rx="8.5" fill="${dlBusy(it.color, t)}" stroke="${t.panel}" stroke-width="1.5"/><text x="${r1(bxc)}" y="${r1(byc + 4.5)}" font-size="13" font-weight="700" fill="${inkOn(dlBusy(it.color, t))}" text-anchor="middle">${it.c.n}</text></g>`);
      }
    } else {
      const r = it.half;
      if (sel) q.push(`<circle cx="${r1(x)}" cy="${cy}" r="${r1(r + 4)}" fill="none" stroke="${t.text}" stroke-width="2"/>`);
      const ring = it.tier === 3 ? ` stroke="${t.panel}" stroke-width="${it.num ? 2 : 1.5}"` : '';
      q.push(`<circle class="${top ? '' : 'shape'}" cx="${r1(x)}" cy="${cy}" r="${r1(r)}" fill="${busy}"${ring}/>`);
      if (it.num) q.push(`<text x="${r1(x)}" y="${r1(cy + 4.6)}" font-size="13" font-weight="700" fill="${inkOn(busy)}" text-anchor="middle" pointer-events="none">${it.c.n}</text>`);
    }
    if (it.code && it.half >= 3) {
      const br = clamp(it.half * 0.5, 2.8, 4.5);
      q.push(badgeMarkup(x + it.half * 0.8, cy - it.half * 0.8, br, it.code, t));
    }
    if (!top && it.c && it.c.kinds && it.c.kinds.length > 1) q.push(dayLogos(ln, it, cy, t));
    return q.join('');
  }
  // A mark that holds days from more than one platform shows their logos: on a thumbnail big enough,
  // in its lower corner; else under the mark, when the layer has room and the neighbours leave it.
  function dayLogos(ln, it, cy, t) {
    if (!window.LLPlatforms) return '';
    const kinds = it.c.kinds;
    const S1 = 11;
    const w = kinds.length * (S1 + 2) + 2;
    const logo = (k, x, y, fill) => {
      const p = LLPlatforms.platform(k, it.ev.start);
      return p ? p.icon.replace('class="plat-logo" ', '').replace('<svg ', `<svg x="${r1(x)}" y="${r1(y)}" width="${S1}" height="${S1}" fill="${fill}" `) : '';
    };
    let x0;
    let y0;
    let back = '';
    if (it.kind === 'thumb' && it.half * 2 >= 30) {
      x0 = it.x - it.half + 3;
      y0 = cy + it.half - S1 - 5;
      back = `<rect x="${r1(x0)}" y="${r1(y0)}" width="${w}" height="${S1 + 4}" rx="4" fill="${t.panel}" fill-opacity="0.92"/>`;
    } else {
      const room = ln.y + ln.h - 2 - (cy + it.half + 3);
      if (room < S1 || Math.min(it.o1 - it.o0, ln.dl.ppd) < w) return '';
      x0 = it.x - w / 2;
      y0 = cy + it.half + 3;
    }
    return `<g pointer-events="none" aria-hidden="true">${back}${kinds.map((k, i) => logo(k, x0 + 2 + i * (S1 + 2), y0 + 2, back ? t.text : t.muted)).join('')}</g>`;
  }

  // A day on a day layer as a memory: the same data-ev group, keyboard focus, selection and fading
  // as any memory, with its day and counts for the tooltip.
  function dayItemMarkup(ln, it, sel, cls, t, imgSrc, sfx, snapshot) {
    const ev = it.ev;
    const shape = dayShape(ln, it, sel, t, imgSrc, sfx, false);
    if (it.ghost) return `<g opacity="0.3" pointer-events="none">${shape}</g>`;
    const half = it.period ? 0 : Math.max(it.half + 2, ln.dl.ppd / 2);
    const h0 = it.period ? it.x0 - 3 : it.x - half;
    const h1 = it.period ? Math.max(it.x1, it.x0 + 3) + 3 : it.x + half;
    const own = !it.period && !isSheetDay(ev); // a memory you added to this layer yourself keeps its name
    const what = it.period ? '' : own ? `${ev.title || 'Untitled'} · ${whenText(ev)}` : `${shortDay(ev.start)} · ${dayItemWhat(it, ln.dl.photos)}`;
    const kb = !snapshot && cls === 'ev' ? ` tabindex="0" role="button" aria-label="${esc(it.period ? `${ev.title || 'Untitled'}, ${whenText(ev)}, ${ln.layer.name} layer` : own ? `${ev.title || 'Untitled'}, ${whenText(ev)}, ${ln.layer.name} layer` : `${longDay(ev.start)}, ${dayItemWhat(it, ln.dl.photos)}, ${ln.layer.name} layer`)}"` : '';
    const evs = it.c && it.c.evs ? ` data-evs="${it.c.evs.map((e) => e.id).join(' ')}"` : '';
    const flash = !snapshot && S.flash && (it.c && it.c.evs ? it.c.evs.some((e) => S.flash.has(e.id)) : S.flash.has(ev.id));
    return (
      `<g class="${cls}${flash ? ' flash' : ''}" data-ev="${ev.id}"${evs}${kb}${what ? ` data-tip="${esc(what)}"` : ''}${it.dim ? ' opacity="0.16"' : ''}>` +
      `<rect x="${r1(h0)}" y="${ln.y + (it.period ? ln.h - 16 : 4)}" width="${r1(h1 - h0)}" height="${it.period ? 14 : ln.h - 8}" fill="transparent"/>` +
      shape +
      '</g>'
    );
  }

  function computeLayout(range, width, opts = {}) {
    const g = opts.g || gutterFor(width);
    const plotW = Math.max(40, width - g);
    const span = range.end - range.start;
    const xOf = (t) => g + ((t - range.start) / span) * plotW;
    const step = pickStep(span, plotW);
    const ticks = genTicks(range, step);
    // While a memory is being dragged it floats above the others, and a faint copy keeps
    // its old place, so the layers don't change height under your mouse.
    const D = opts.snapshot ? null : S.evDrag;
    const lanes = [];
    let y = 0;
    const laneFor = (layer, idx, y, sizeOver) => {
      const folded = !!layer.folded;
      // Mostly imported days: one row of beads or month columns (a folded one stays folded).
      const dl = !folded && dayLayerOf(layer);
      if (dl) return dayLane(layer, idx, y, dl, { xOf, range, span, plotW, D, dimOk: !opts.noDim });
      const M = folded ? FOLD_M : metrics(sizeOver || layer.size || SIZE_DEFAULT);
      const evs = S.data.events.filter((e) => e.layerId === layer.id && e.start);
      const items = (D ? evs.filter((e) => e.id !== D.id) : evs).map((ev) => layoutItem(ev, M, xOf, !opts.noDim));
      let ghost = null;
      if (D && D.orig.layerId === layer.id && D.orig.start) {
        ghost = layoutItem(D.orig, M, xOf, false);
        ghost.ghost = true;
        items.push(ghost);
      }
      // Stack overlapping memories into rows so nothing hides another (a folded layer keeps one row).
      items.sort((a, b) => a.o0 - b.o0 || b.o1 - a.o1);
      const ends = [];
      const lastIn = []; // the last memory placed on each row
      for (const it of items) {
        if (folded) {
          it.row = 0;
          continue;
        }
        let r = ends.findIndex((e) => e + 6 <= it.o0);
        // Periods that follow one another share a row even when the earlier one's label is in the way:
        // that label moves into a caption under its bar, so a run of moves reads as one line.
        if (r < 0 && it.period && !it.ghost) {
          r = lastIn.findIndex((p) => p && p.period && !p.ghost && p.x1v <= it.x0 + 1);
          if (r >= 0 && !lastIn[r].inside && lastIn[r].label) {
            const p = lastIn[r];
            p.cap = true;
            p.o1 = p.x1v;
          }
        }
        if (r < 0) {
          r = ends.length;
          ends.push(0);
        }
        ends[r] = it.o1;
        lastIn[r] = it;
        it.row = r;
      }
      const rows = Math.max(1, ends.length);
      // Room under each row for captions, only when this layer has one.
      const capped = folded ? [] : items.filter((i) => i.cap);
      const capH = capped.length ? (M.two ? 30 : 17) : 0;
      const stride = M.rowH + capH;
      for (const c of capped) {
        const next = capped.filter((o) => o.row === c.row && o.x0 > c.x0).sort((a, b) => a.x0 - b.x0)[0];
        c.capMax = next ? next.x0 - c.x0 - 10 : LABEL_MAX;
        c.capSub = M.two ? whenText(c.ev) : '';
        c.capW = Math.min(c.capMax, Math.max(textW(c.label, M.fT), c.capSub ? textW(c.capSub, M.fW) : 0));
      }
      const h = folded ? FOLD_H : LANE_PAD * 2 + rows * stride;
      if (ghost) ghost.label = ''; // the faint copy is just a shape, so its text doesn't clash
      let float = null;
      const fev = D && eventById(D.id);
      if (fev && fev.start && fev.layerId === layer.id) {
        float = layoutItem(fev, M, xOf, false);
        float.row = ghost ? ghost.row : clamp(D.row || 0, 0, rows - 1);
      }
      return { layer, idx, y, h, rows, items, float, M, folded, count: evs.length, stride, capH };
    };
    visibleLayers().forEach((layer, idx) => {
      const ln = laneFor(layer, idx, y);
      lanes.push(ln);
      y += ln.h;
    });
    // Spare height under the layers goes to the layers still on their default size (up to twice as tall).
    if (opts.fillH && y < opts.fillH - 1) {
      const onDefault = (ln) => !ln.folded && !ln.dl && (!ln.layer.size || ln.layer.size === SIZE_DEFAULT);
      const grow = lanes.filter((ln) => onDefault(ln) && ln.count); // empty layers stay compact
      const rowsToGrow = grow.reduce((n, ln) => n + ln.rows, 0);
      if (rowsToGrow) {
        const eff = Math.floor(Math.min(SIZE_DEFAULT * 2, SIZE_DEFAULT + (opts.fillH - y) / rowsToGrow));
        if (eff > SIZE_DEFAULT) {
          y = 0;
          for (let i = 0; i < lanes.length; i++) {
            const ln = lanes[i];
            if (onDefault(ln) && ln.count) lanes[i] = laneFor(ln.layer, ln.idx, y, eff);
            else ln.y = y;
            y += lanes[i].h;
          }
        }
      }
    }
    // The Facebook import's preview layers (opts.preview) go under the real ones; previewMarkup draws them.
    const preview = opts.preview ? { ...opts.preview, y } : null;
    if (preview) y += preview.h;
    return { range, width, g, plotW, span, xOf, step, ticks, lanes, height: y, ch: layoutChapters(xOf), preview };
  }

  // Chapters that overlap in time (a "University" inside "Canada") get their own rows in the strip.
  const CH_ROW = 22;
  function layoutChapters(xOf) {
    const items = S.data.chapters
      .map((c) => {
        const { a, b } = chapterExtent(c);
        return { c, a, b, x0: xOf(a), x1: Math.max(xOf(b), xOf(a) + 3) };
      })
      .sort((p, q) => p.a - q.a || q.b - p.b);
    const ends = [];
    for (const it of items) {
      let r = ends.findIndex((e) => e <= it.a);
      if (r < 0) {
        r = ends.length;
        ends.push(0);
      }
      ends[r] = it.b;
      it.row = r;
    }
    return { items, rows: ends.length, h: ends.length ? 6 + ends.length * CH_ROW : 26 };
  }

  // ═══════════════════════════════════════════════════════════ SVG markup
  function axisMarkup(L, t, snapshot) {
    const { width: W, g, xOf } = L;
    const cid = snapshot ? 'clipAS' : 'clipA';
    const p = [`<rect x="0" y="0" width="${W}" height="${AXIS_H}" fill="${t.panel}"/>`];
    const unitLabel = L.step[0] === 'y' ? 'YEAR' : String(new Date((L.range.start + L.range.end) / 2).getUTCFullYear());
    // In a wide window the left column carries the "Layers +" heading, and YEAR / AGE sit at its right edge.
    const head = !snapshot && g >= 150;
    const lx = head ? g - 12 : 16;
    const an = head ? ' text-anchor="end"' : '';
    if (head) {
      const hw = textW('Layers', `650 15px ${FONT}`);
      p.push(`<text x="16" y="${AXIS_H / 2 + 5}" font-size="15" font-weight="650" fill="${t.text}">Layers</text>`);
      const px = 16 + hw + 16;
      const py = AXIS_H / 2;
      p.push(`<g class="axis-add" data-layer-add><title>Add a layer</title><rect x="${r1(px - 12)}" y="${py - 12}" width="24" height="24" rx="7" fill="transparent"/><path d="M${r1(px)} ${py - 6}v12M${r1(px - 6)} ${py}h12" stroke="${t.muted}" stroke-width="1.8" stroke-linecap="round"/></g>`);
    }
    p.push(`<text x="${lx}" y="21" font-size="11" font-weight="700" letter-spacing="0.06em" fill="${t.faint}"${an}>${unitLabel}</text>`);
    const b = parseD(S.data.settings.birth);
    if (b) p.push(`<text x="${lx}" y="41" font-size="11" font-weight="700" letter-spacing="0.06em" fill="${t.faint}"${an}>AGE</text>`);
    else if (!snapshot) p.push(`<text class="axis-link" data-act="settings" x="${lx}" y="41" font-size="11" font-weight="600" fill="${t.muted}"${an}>${head ? 'Birthday →' : 'Add birthday →'}</text>`);
    p.push(`<defs><clipPath id="${cid}"><rect x="${g}" y="0" width="${L.plotW}" height="${AXIS_H}"/></clipPath></defs><g clip-path="url(#${cid})">`);
    for (const tk of L.ticks) {
      const x = Math.round(xOf(tk.t)) + 0.5;
      p.push(`<line x1="${x}" x2="${x}" y1="7" y2="26" stroke="${tk.major ? t.gridMajor : t.grid}" stroke-width="1"/>`);
      const tl = tickLabel(tk);
      if (x + 5 + textW(String(tl), `${tk.major ? 700 : 500} 12px ${FONT}`) <= W - 2) p.push(`<text x="${x + 5}" y="21" font-size="12" font-weight="${tk.major ? 700 : 500}" fill="${tk.major ? t.text : t.muted}">${tl}</text>`);
    }
    const xt = xOf(Date.now());
    const todayOn = xt >= g && xt <= W;
    if (b && L.step[0] === 'y') {
      // Zoomed out to years: each year label gets the age you turn that year right under it.
      for (const tk of L.ticks) {
        const k = new Date(tk.t).getUTCFullYear() - b.y;
        if (k < 0) continue;
        const x = Math.round(xOf(tk.t)) + 0.5;
        const al = k === 0 ? 'born' : String(k);
        const aw = textW(al, `500 11px ${FONT}`);
        if (todayOn && x + 5 < xt + 24 && x + 5 + aw > xt - 24) continue; // the Today label sits here
        if (x + 5 + aw > W - 2) continue;
        p.push(`<text x="${x + 5}" y="41" font-size="11" font-weight="500" fill="${t.muted}">${al}</text>`);
      }
    } else if (b) {
      const pxYear = (YEAR / L.span) * L.plotW;
      const astep = [1, 2, 5, 10, 20].find((s) => s * pxYear >= 34) || 50;
      const startAge = Math.max(0, Math.floor((ageAt(L.range.start) || 0) / astep) * astep);
      for (let k = startAge, i = 0; i < 300; k += astep, i++) {
        const tt = Date.UTC(b.y + k, (b.m || 1) - 1, b.d || 1);
        if (tt > L.range.end) break;
        if (tt < L.range.start) continue;
        const x = Math.round(xOf(tt)) + 0.5;
        p.push(`<line x1="${x}" x2="${x}" y1="30" y2="45" stroke="${t.grid}" stroke-width="1"/>`);
        const al = k === 0 ? 'born' : String(k);
        const aw = textW(al, `500 11px ${FONT}`);
        if (todayOn && x + 5 < xt + 24 && x + 5 + aw > xt - 24) continue; // the Today label sits here
        if (x + 5 + aw > W - 2) continue;
        p.push(`<text x="${x + 5}" y="41" font-size="11" font-weight="500" fill="${t.muted}">${al}</text>`);
      }
    }
    if (todayOn) {
      const tx = clamp(xt, g + 22, W - 22);
      p.push(`<g pointer-events="none"><rect x="${r1(tx - 21)}" y="${AXIS_H - 16}" width="42" height="15" rx="7.5" fill="${t.today}"/><text x="${r1(tx)}" y="${AXIS_H - 5}" text-anchor="middle" font-size="11" font-weight="700" fill="#ffffff">Today</text></g>`);
    }
    p.push('</g>');
    p.push(`<line x1="${g - 0.5}" x2="${g - 0.5}" y1="0" y2="${AXIS_H}" stroke="${t.border}"/>`);
    if (!snapshot) {
      p.push(`<g id="cursorTag" visibility="hidden" pointer-events="none"><rect y="${AXIS_H - 23}" height="20" rx="6" fill="${t.text}"/><text y="${AXIS_H - 9}" font-size="11" font-weight="600" fill="${t.panel}"></text></g>`);
    }
    return p.join('');
  }

  function chaptersMarkup(L, t, snapshot) {
    const { width: W, g } = L;
    const C = L.ch;
    const cid = snapshot ? 'clipCS' : 'clipC';
    const p = [`<rect x="0" y="0" width="${W}" height="${C.h}" fill="${t.panel}"/>`];
    p.push(`<text x="16" y="17" font-size="11" font-weight="700" letter-spacing="0.06em" fill="${t.faint}">CHAPTERS</text>`);
    if (!C.rows && !snapshot) {
      const hint = '+ Add a chapter — name a big stretch of your life';
      p.push(`<text class="axis-link" data-ch-add x="${g + 12}" y="17" font-size="12" font-weight="600" fill="${t.muted}">${esc(fit(hint, L.plotW - 24, `600 12px ${FONT}`))}</text>`);
    }
    p.push(`<defs><clipPath id="${cid}"><rect x="${g}" y="0" width="${L.plotW}" height="${C.h}"/></clipPath></defs><g clip-path="url(#${cid})">`);
    for (const it of C.items) {
      if (it.x1 < g - 4 || it.x0 > W + 4) continue;
      const y = 4 + it.row * CH_ROW;
      const c = it.c;
      p.push(`<g class="ch" data-ch="${c.id}">`);
      p.push(`<rect class="ch-shape" x="${r1(it.x0)}" y="${y}" width="${r1(it.x1 - it.x0)}" height="${CH_ROW - 4}" rx="6" fill="${c.color}" fill-opacity="0.26" stroke="${c.color}" stroke-opacity="0.75"${c.ongoing ? ' stroke-dasharray="0"' : ''}/>`);
      const lx = Math.max(it.x0, g) + 8;
      const name = fit(c.name + (c.ongoing ? '  →' : ''), Math.min(it.x1, W) - lx - 6, `600 12px ${FONT}`);
      if (name) p.push(`<text x="${r1(lx)}" y="${y + 13}" font-size="12" font-weight="600" fill="${t.text}" pointer-events="none">${esc(name)}</text>`);
      p.push('</g>');
    }
    p.push('</g>');
    p.push(`<line x1="${g - 0.5}" x2="${g - 0.5}" y1="0" y2="${C.h}" stroke="${t.border}"/>`);
    return p.join('');
  }

  let clipSeq = 0;
  function imageMarkup(src, x, y, s, rx, sfx) {
    const id = `ci${sfx}${clipSeq++}`;
    const box = `x="${r1(x)}" y="${r1(y)}" width="${r1(s)}" height="${r1(s)}"`;
    if (!src) return `<rect ${box} rx="${rx}" fill="#8a8f98" opacity="0.35" pointer-events="none"/>`;
    return `<clipPath id="${id}"><rect ${box} rx="${rx}"/></clipPath><image href="${esc(src)}" ${box} preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})" pointer-events="none"/>`;
  }

  // end = true right-aligns the label at x (a label that flipped to the left of its memory).
  // Also notes on the item whether its whole name and dates are on screen (it.full), so hovering
  // it needs no tooltip.
  function labelMarkup(it, x, cy, maxW, M, font, weight, ink, subInk, subOpacity, end = false) {
    const title = fit(it.label, maxW, font);
    it.full = false;
    if (!title) return '';
    const an = end ? ' text-anchor="end"' : '';
    if (M.two && it.sub) {
      const sub = fit(it.sub, maxW, M.fW);
      it.full = title === it.label && sub === it.sub;
      return (
        `<text x="${r1(x)}" y="${r1(cy - 2)}" font-size="${M.fsT}" font-weight="${weight}" fill="${ink}"${an}>${esc(title)}</text>` +
        (sub ? `<text x="${r1(x)}" y="${r1(cy + 12.5)}" font-size="11" font-weight="500" fill="${subInk}" opacity="${subOpacity}"${an}>${esc(sub)}</text>` : '')
      );
    }
    return `<text x="${r1(x)}" y="${r1(cy + M.fsT * 0.36)}" font-size="${M.fsT}" font-weight="${weight}" fill="${ink}"${an}>${esc(title)}</text>`;
  }

  // A country's name and dates on its flag: a dark fade from the left with white words on it, shown on
  // hover, focus or selection (styles.css), always in snapshots. All of it stays inside the bar; words
  // too long for it fade out at its end.
  function flagLabelMarkup(it, x, cy, top, bx, bw, M, sel, sfx) {
    if (!it.label) return '';
    const id = `fll${sfx}${clipSeq++}`;
    const end = bx + bw - (isLocked(it.ev) ? 14 : 0);
    const sub = M.two ? it.sub : '';
    const tw = Math.max(textW(it.label, `650 ${M.fsT}px ${FONT}`), sub ? textW(sub, M.fW) : 0);
    const need = x + tw + 9; // where the words end
    const cut = need > end;
    // The dark stays even under the words, then eases out over a long stretch (a cosine curve, so
    // there's no visible edge where it starts or ends).
    const fadeEnd = Math.min(bx + bw, need + Math.max(110, (need - bx) * 1.2));
    const solid = Math.min(1, Math.max(0, (need - bx) / Math.max(1, fadeEnd - bx)));
    let stops = `<stop offset="0" stop-color="#14171c" stop-opacity="0.86"/><stop offset="${solid.toFixed(3)}" stop-color="#14171c" stop-opacity="0.8"/>`;
    if (cut) stops += '<stop offset="1" stop-color="#14171c" stop-opacity="0.8"/>';
    else for (let k = 1; k <= 10; k++) {
      const f = k / 10;
      stops += `<stop offset="${(solid + (1 - solid) * f).toFixed(3)}" stop-color="#14171c" stop-opacity="${(0.8 * (1 + Math.cos(Math.PI * f)) / 2).toFixed(3)}"/>`;
    }
    const words = sub
      ? `<text x="${r1(x)}" y="${r1(cy - 2)}" font-size="${M.fsT}" font-weight="650" fill="#fff">${esc(it.label)}</text>` +
        `<text x="${r1(x)}" y="${r1(cy + 12.5)}" font-size="11" font-weight="500" fill="#fff" opacity="0.86">${esc(sub)}</text>`
      : `<text x="${r1(x)}" y="${r1(cy + M.fsT * 0.36)}" font-size="${M.fsT}" font-weight="650" fill="#fff">${esc(it.label)}</text>`;
    const m0 = Math.max(bx, end - 16);
    it.full = !cut && !!sub;
    return (
      `<g class="flag-label${sel ? ' on' : ''}" pointer-events="none">` +
      `<defs><clipPath id="${id}c"><rect x="${r1(bx)}" y="${r1(top)}" width="${r1(bw)}" height="${M.barH}" rx="${M.rx}"/></clipPath>` +
      `<linearGradient id="${id}g">${stops}</linearGradient>` +
      (cut ? `<linearGradient id="${id}mg" gradientUnits="userSpaceOnUse" x1="${r1(m0)}" x2="${r1(end - 3)}"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><mask id="${id}m"><rect x="${r1(bx)}" y="${r1(top)}" width="${r1(bw)}" height="${M.barH}" fill="url(#${id}mg)"/></mask>` : '') +
      `</defs><g clip-path="url(#${id}c)">` +
      `<rect x="${r1(bx)}" y="${r1(top)}" width="${r1(fadeEnd - bx)}" height="${M.barH}" fill="url(#${id}g)"/>` +
      `<g class="flag-words"${cut ? ` mask="url(#${id}m)"` : ''}>${words}</g></g></g>`
    );
  }

  function periodMarkup(it, cy, M, t, g, sel, imgSrc, sfx) {
    it.full = false;
    const ev = it.ev;
    const q = [];
    const x0 = it.x0;
    const x1 = it.x1v;
    const w = x1 - x0;
    const top = cy - M.barH / 2;
    // A hair of space at each end and a thin darker outline, so memories that follow each other don't blend.
    const gap = w > 8 ? 1 : 0;
    const bx = x0 + gap;
    const bw = w - gap * 2;
    const box = `x="${r1(bx)}" y="${r1(top)}" width="${r1(bw)}" height="${M.barH}" rx="${M.rx}"`;
    const line = `<rect x="${r1(bx + 0.5)}" y="${r1(top + 0.5)}" width="${r1(Math.max(0, bw - 1))}" height="${M.barH - 1}" rx="${Math.max(0, M.rx - 0.5)}" fill="none" stroke="#000" stroke-opacity="0.38" pointer-events="none"/>`;
    if (it.flag) {
      // A country is drawn as its flag, stretched along the whole bar.
      const id = `fl${sfx}${clipSeq++}`;
      q.push(`<rect class="shape" ${box} fill="${it.color}"/><clipPath id="${id}"><rect ${box}/></clipPath><g clip-path="url(#${id})" pointer-events="none"><g transform="translate(${r1(bx)} ${r1(top)})">${LLFlags.svg(it.flag, bw, M.barH)}</g></g>${line}`);
    } else {
      q.push(`<rect class="shape" ${box} fill="${it.color}"/><rect ${box} fill="url(#gloss${sfx})" pointer-events="none"/>${line}`);
    }
    if (sel) q.push(`<rect x="${r1(x0 - 3)}" y="${r1(top - 3)}" width="${r1(w + 6)}" height="${M.barH + 6}" rx="${M.rx + 3}" fill="none" stroke="${t.text}" stroke-width="2"/>`);
    const vis0 = Math.max(x0, g);
    let cursor = vis0 + 9;
    if (it.th) {
      const tx = Math.min(vis0 + 2, x1 - it.th - 2);
      q.push(imageMarkup(imgSrc(it.cover.thumb), tx, top + 2, it.th, Math.max(3, M.rx - 2), sfx));
      cursor = tx + it.th + 8;
    }
    const ink = it.flag ? '#ffffff' : inkFor(it.color);
    if (it.cap) {
      // A caption under the bar: there was no room beside it before the next memory.
      const cx = Math.max(x0, g + 2);
      const max = it.capMax - (cx - x0);
      const title = fit(it.label, max, M.fT);
      if (title) q.push(`<text x="${r1(cx)}" y="${r1(top + M.barH + 14)}" font-size="${M.fsT}" font-weight="600" fill="${t.text}">${esc(title)}</text>`);
      const sub = it.capSub && fit(it.capSub, max, M.fW);
      it.full = !!title && title === it.label && !!sub && sub === it.capSub;
      if (title && sub) q.push(`<text x="${r1(cx)}" y="${r1(top + M.barH + 27)}" font-size="11" font-weight="500" fill="${t.muted}">${esc(sub)}</text>`);
    } else if (it.flag) {
      q.push(flagLabelMarkup(it, cursor, cy, top, bx, bw, M, sel, sfx));
    } else if (it.inside) {
      q.push(labelMarkup(it, cursor, cy, x1 - cursor - 8, M, M.fT, 600, ink, ink, 0.82));
    } else if (it.flip) {
      // No room on the right before the edge of the screen: the label goes on the left.
      q.push(labelMarkup(it, x0 - 8, cy, LABEL_MAX, M, M.fT, 600, t.text, t.muted, 1, true));
    } else {
      q.push(labelMarkup(it, x1 + 8, cy, it.cutW ?? LABEL_MAX, M, M.fT, 600, t.text, t.muted, 1));
    }
    // The color code sits on the bar's top-right corner.
    if (it.code) q.push(badgeMarkup(Math.max(x1 - 3, x0 + 3), top + 1, clamp(M.barH * 0.2, 3.5, 5.5), it.code, t));
    const lockX = Math.max(x1 - (it.code ? 17 : 4), x0 + 4);
    const locked = sfx !== 'S' && isLocked(ev);
    if (locked) q.push(lockMarkup(lockX, top + 1, t));
    // Songs: a small music note beside the lock (snapshots too).
    if (ev.songs && ev.songs.length && !ev.solo) q.push(songNoteMarkup(Math.max(lockX - (locked ? 15 : 0), x0 + 4), top + 1, ev.songs.length, t));
    return q.join('');
  }

  // A memory on a folded layer: a thin bar or a small dot.
  function foldedMarkup(it, cy, M, t, sel) {
    if (it.period) {
      const w = Math.max(3, it.x1 - it.x0);
      return (
        (sel ? `<rect x="${r1(it.x0 - 3)}" y="${r1(cy - 6)}" width="${r1(w + 6)}" height="12" rx="6" fill="none" stroke="${t.text}" stroke-width="2"/>` : '') +
        `<rect class="shape" x="${r1(it.x0)}" y="${r1(cy - M.barH / 2)}" width="${r1(w)}" height="${M.barH}" rx="${M.rx}" fill="${it.color}"/>`
      );
    }
    return (
      (sel ? `<circle cx="${r1(it.x)}" cy="${cy}" r="${M.dotR + 3.5}" fill="none" stroke="${t.text}" stroke-width="2"/>` : '') +
      `<circle class="shape" cx="${r1(it.x)}" cy="${cy}" r="${M.dotR}" fill="${it.color}" stroke="${t.panel}" stroke-width="1.5"/>`
    );
  }

  // Labels that would run off the right edge of the screen flip to the left of their memory,
  // when nothing else is in the way there; otherwise they're shortened with "…" (it.cutW) so the
  // edge doesn't cut them. This doesn't change how memories are stacked, so layers keep their
  // height while you scroll.
  function markFlips(ln, g, W) {
    for (const it of ln.items) (it.flip = false), (it.cutW = LABEL_MAX);
    if (ln.folded) return;
    const rows = new Map();
    for (const it of ln.items) {
      if (!rows.has(it.row)) rows.set(it.row, []);
      rows.get(it.row).push(it);
    }
    for (const row of rows.values()) {
      row.sort((a, b) => a.o0 - b.o0);
      row.forEach((it, i) => {
        if (it.ghost || (it.period && (it.inside || it.cap)) || !it.label || it.o1 <= W - 2) return;
        const start = it.period ? it.x0 : it.x - it.half;
        if (start > W - 2) return; // the memory itself is off screen
        const need = it.o1 - (it.period ? it.x1v : it.x + it.half);
        const left = start - need;
        const prevEnd = i ? row[i - 1].o1 : -Infinity;
        if (left >= Math.max(g + 2, prevEnd + 6)) {
          it.flip = true;
          it.f0 = left;
        } else it.cutW = Math.max(0, W - 4 - (it.period ? it.x1v + 8 : it.x + it.half + 7));
      });
    }
  }

  // Invisible handles on both ends of a bar: drag them to change when it starts or ends.
  function edgeMarkup(it, cy, M, ink) {
    const x1 = it.x1v; // the visible end, also when the bar was widened to hold its photo
    const w = x1 - it.x0;
    const inner = w < 14 ? 0 : clamp(w / 4, 3, 8);
    const top = r1(cy - M.barH / 2);
    const q = [
      `<rect class="edge" data-edge="start" x="${r1(it.x0 - 5)}" y="${top}" width="${r1(inner + 5)}" height="${M.barH}" fill="transparent"/>`,
      `<rect class="edge" data-edge="end" x="${r1(x1 - inner)}" y="${top}" width="${r1(inner + 5)}" height="${M.barH}" fill="transparent"/>`,
    ];
    if (ink && w >= 26 && x1 === it.x1) {
      const gh = Math.max(6, Math.round(M.barH * 0.42));
      const gy = r1(cy - gh / 2);
      const d = `${it.th ? '' : `M${r1(it.x0 + 4)} ${gy}v${gh}`}M${r1(x1 - 4)} ${gy}v${gh}`; // no grip over a photo
      q.push(`<path class="edge-grip" d="${d}" stroke="${ink}" stroke-width="2" stroke-linecap="round" pointer-events="none"/>`);
    }
    return q.join('');
  }

  function pointMarkup(it, cy, M, t, sel, imgSrc, sfx) {
    it.full = false;
    const ev = it.ev;
    const x = it.x;
    const q = [];
    if (it.s) {
      const s = it.s;
      const rx = Math.max(4, Math.round(s * 0.2));
      const bx = x - s / 2 - 2.5;
      const by = cy - s / 2 - 2.5;
      if (sel) q.push(`<rect x="${r1(bx - 3)}" y="${r1(by - 3)}" width="${r1(s + 11)}" height="${r1(s + 11)}" rx="${rx + 4}" fill="none" stroke="${t.text}" stroke-width="2"/>`);
      q.push(`<rect class="shape" x="${r1(bx)}" y="${r1(by)}" width="${r1(s + 5)}" height="${r1(s + 5)}" rx="${rx + 2}" fill="${it.color}"/>`);
      q.push(imageMarkup(imgSrc(it.cover.thumb), x - s / 2, cy - s / 2, s, rx, sfx));
      if (it.code) q.push(badgeMarkup(bx + s + 3, by + 2, clamp(s * 0.14, 3.5, 5.5), it.code, t));
    } else {
      const r = M.dotR;
      if (sel) q.push(`<circle cx="${r1(x)}" cy="${cy}" r="${r + 4}" fill="none" stroke="${t.text}" stroke-width="2"/>`);
      q.push(`<circle class="shape" cx="${r1(x)}" cy="${cy}" r="${r}" fill="${it.color}" stroke="${t.panel}" stroke-width="2"/>`);
      if (it.code) q.push(badgeMarkup(x + r * 0.78, cy - r * 0.78, clamp(r * 0.55, 3, 4.5), it.code, t));
    }
    if (sfx !== 'S' && isLocked(ev)) q.push(lockMarkup(x + it.half - (it.code ? 9 : 0) - 2, cy - it.half - 1, t));
    if (ev.songs && ev.songs.length && !ev.solo) q.push(songNoteMarkup(x + it.half - 1, cy + it.half, ev.songs.length, t));
    if (it.flip) q.push(labelMarkup(it, x - it.half - 7, cy, LABEL_MAX, M, M.fP, 500, t.text, t.muted, 1, true));
    else q.push(labelMarkup(it, x + it.half + 7, cy, it.cutW ?? LABEL_MAX, M, M.fP, 500, t.text, t.muted, 1));
    return q.join('');
  }

  function lanesMarkup(L, t, opts = {}) {
    const snapshot = !!opts.snapshot;
    const imgSrc = opts.img || thumbSrc;
    const sfx = snapshot ? 'S' : '';
    const { width: W, g, xOf } = L;
    const H = Math.max(L.height, 1);
    const cid = `clipL${sfx}`;
    clipSeq = 0;
    const p = [
      `<defs><clipPath id="${cid}"><rect x="${g}" y="0" width="${L.plotW}" height="${H}"/></clipPath>` +
        `<linearGradient id="gloss${sfx}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.26"/><stop offset="0.5" stop-color="#fff" stop-opacity="0.04"/><stop offset="1" stop-color="#000" stop-opacity="0.1"/></linearGradient></defs>`,
    ];

    for (const ln of L.lanes) {
      p.push(`<rect data-lane="${ln.layer.id}" x="0" y="${ln.y}" width="${W}" height="${ln.h}" fill="${ln.idx % 2 ? t.laneAlt : t.lane}"/>`);
    }

    // Chapter bands, before-birth and future shading, grid lines.
    p.push(`<g clip-path="url(#${cid})" pointer-events="none">`);
    for (const it of L.ch.items) {
      if (it.x1 < g || it.x0 > W) continue;
      p.push(`<rect x="${r1(it.x0)}" y="0" width="${r1(it.x1 - it.x0)}" height="${H}" fill="${it.c.color}" opacity="0.075"/>`);
      p.push(`<line x1="${r1(it.x0)}" x2="${r1(it.x0)}" y1="0" y2="${H}" stroke="${it.c.color}" stroke-opacity="0.45"/>`);
    }
    const bm = birthMs();
    if (bm != null) {
      const xb = xOf(bm);
      if (xb > g) p.push(`<rect x="${g}" y="0" width="${r1(Math.min(xb, W) - g)}" height="${H}" fill="${t.shade}"/>`);
    }
    const xt = xOf(Date.now());
    if (xt < W) p.push(`<rect x="${r1(Math.max(xt, g))}" y="0" width="${r1(W - Math.max(xt, g))}" height="${H}" fill="${t.shade}"/>`);
    if (!snapshot && S.tq && S.tq.a != null && S.search.trim()) {
      // The time you searched for.
      const qa = clamp(xOf(S.tq.a), g, W);
      const qb = clamp(xOf(S.tq.b), g, W);
      if (qb > qa) {
        p.push(`<rect x="${r1(qa)}" y="0" width="${r1(qb - qa)}" height="${H}" fill="${t.accent}" opacity="0.08"/>`);
        p.push(`<path d="M${r1(qa)} 0V${H}M${r1(qb)} 0V${H}" stroke="${t.accent}" stroke-width="1.2" opacity="0.5" stroke-dasharray="3 3"/>`);
      }
    }
    for (const x of minorTicks(L)) p.push(`<line x1="${x}" x2="${x}" y1="0" y2="${H}" stroke="${t.grid}" stroke-width="1" opacity="0.3"/>`);
    for (const tk of L.ticks) {
      const x = Math.round(xOf(tk.t)) + 0.5;
      p.push(`<line x1="${x}" x2="${x}" y1="0" y2="${H}" stroke="${tk.major ? t.gridMajor : t.grid}" stroke-width="1"/>`);
    }
    p.push('</g>');

    // Memories.
    p.push(`<g clip-path="url(#${cid})">`);
    for (const ln of L.lanes) if (ln.dl) p.push(dayLaneMarkup(ln, L, t, snapshot));
    const itemMarkup = (ln, it, sel, cls) => {
      if (ln.dl) return dayItemMarkup(ln, it, sel, cls, t, imgSrc, sfx, snapshot);
      const M = ln.M;
      const ev = it.ev;
      const cy = ln.y + LANE_PAD + it.row * ln.stride + M.rowH / 2;
      if (ln.folded) {
        const shape = foldedMarkup(it, cy, M, t, sel);
        if (it.ghost) return `<g opacity="0.3" pointer-events="none">${shape}</g>`;
        const h0 = it.period ? it.x0 - 3 : it.x - 6;
        const h1 = it.period ? Math.max(it.x1, it.x0 + 3) + 3 : it.x + 6;
        return `<g class="${cls}" data-ev="${ev.id}"${it.dim ? ' opacity="0.16"' : ''}><rect x="${r1(h0)}" y="${ln.y + 2}" width="${r1(h1 - h0)}" height="${ln.h - 4}" fill="transparent"/>${shape}</g>`;
      }
      const shape = it.period ? periodMarkup(it, cy, M, t, g, sel, imgSrc, sfx) : pointMarkup(it, cy, M, t, sel, imgSrc, sfx);
      if (it.ghost) return `<g opacity="0.3" pointer-events="none">${shape}</g>`;
      const h0 = it.flip ? it.f0 : it.o0;
      const h1 = it.flip ? (it.period ? it.x1v : it.x + it.half + 3) : it.cap ? Math.max(it.o1, it.x0 + it.capW) : it.o1;
      const kb = !snapshot && cls === 'ev' ? ` tabindex="0" role="button" aria-label="${esc(`${ev.title || 'Untitled'}, ${whenText(ev)}, ${ln.layer.name} layer`)}"` : '';
      return (
        `<g class="${cls}${!snapshot && S.flash && S.flash.has(ev.id) ? ' flash' : ''}" data-ev="${ev.id}"${kb}${it.full ? ' data-full="1"' : ''}${it.dim ? ' opacity="0.16"' : ''}>` +
        `<rect x="${r1(h0)}" y="${r1(cy - M.rowH / 2 + 1)}" width="${r1(h1 - h0)}" height="${M.rowH - 2 + (it.cap ? ln.capH : 0)}" fill="transparent"/>` +
        shape +
        (!snapshot && it.period && cls === 'ev' && !isLocked(ev) ? edgeMarkup(it, cy, M, it.flag ? null : inkFor(it.color)) : '') +
        '</g>'
      );
    };
    const visible = (it) => !(it.o1 < g - 4 || it.o0 > W + 4);
    // On screen, only rows near the part of the timeline you can see are drawn (opts.band, in
    // pixels from the top), so a long life stays quick. Selected and focused memories always are.
    const band = snapshot ? null : opts.band;
    const keep = (it) => itemOn(it) || itemHas(it, S.keepEv) || itemHas(it, opts.focused) || !!(S.flash && S.flash.has(it.ev.id));
    const inBand = (ln, it) => {
      if (!band || ln.folded) return !band || (ln.y + ln.h >= band.y0 && ln.y <= band.y1);
      const top = ln.y + LANE_PAD + it.row * ln.stride;
      return top + ln.stride + (it.cap ? ln.capH : 0) >= band.y0 && top <= band.y1;
    };
    L.culled = false;
    for (const ln of L.lanes) {
      markFlips(ln, g, W);
      for (const it of ln.items) {
        if (!visible(it)) continue;
        if (!inBand(ln, it) && !keep(it)) {
          L.culled = true;
          continue;
        }
        p.push(itemMarkup(ln, it, !snapshot && itemOn(it), 'ev'));
      }
    }
    // A busy day's number stays on top of the days around it.
    for (const ln of L.lanes) {
      if (!ln.dl) continue;
      for (const it of ln.items) {
        if (it.num && !it.ghost && visible(it)) p.push(`<g class="dl-top" pointer-events="none"${it.dim ? ' opacity="0.16"' : ''}>${dayShape(ln, it, !snapshot && itemOn(it), t, imgSrc, sfx, true)}</g>`);
      }
    }
    // The memory you're dragging, on top of everything else.
    for (const ln of L.lanes) {
      if (ln.float && visible(ln.float)) p.push(itemMarkup(ln, ln.float, true, 'ev dragging'));
    }
    p.push('</g>');

    if (!snapshot) {
      // One quiet hint, on the first empty layer (a layer-specific prompt when everything is still empty).
      const empty = L.lanes.filter((ln) => !ln.count && !ln.folded);
      for (const ln of empty.slice(0, 1)) {
        const hint = empty.length === L.lanes.length ? LANE_HINTS[ln.layer.name.trim().toLowerCase()] || 'Click anywhere on this layer to add a memory.' : 'Click any layer to add a memory there.';
        p.push(`<text x="${g + 16}" y="${ln.y + LANE_PAD + ln.M.rowH / 2 + 4}" font-size="12" fill="${t.faint}" pointer-events="none">${esc(fit(hint, L.plotW - 30, `400 12px ${FONT}`))}</text>`);
      }
    }

    if (xt >= g && xt <= W) {
      p.push(`<line x1="${r1(xt)}" x2="${r1(xt)}" y1="0" y2="${H}" stroke="${t.today}" stroke-width="1.5" stroke-dasharray="4 4" pointer-events="none"/>`);
    }
    // The day open in the day sheet: a line through every layer at its middle.
    const sheetEv = S.sheet && eventById(S.sheet);
    if (sheetEv && sheetEv.start && !opts.snapshot) {
      const xs = xOf((dStart(sheetEv.start) + dEnd(sheetEv.start)) / 2);
      if (xs >= g && xs <= W) p.push(`<line class="sheet-mark" x1="${r1(xs)}" x2="${r1(xs)}" y1="0" y2="${H}" stroke="${t.accent}" stroke-width="1.5" pointer-events="none"/>`);
    }

    // Layer names in the left column, each with a fold button.
    for (const ln of L.lanes) {
      const l = ln.layer;
      const cy = ln.y + LANE_PAD + ln.M.rowH / 2;
      const wide = g > 150;
      const fold = !snapshot;
      p.push(`<g class="lane-label${ln.folded ? ' folded' : ''}" data-layer-label="${l.id}">${snapshot ? '' : '<title>Edit this layer</title>'}`);
      p.push(`<rect x="0" y="${ln.y}" width="${g}" height="${ln.h}" fill="${ln.idx % 2 ? t.laneAlt : t.lane}"/>`);
      p.push(`<rect x="0" y="${ln.y}" width="4" height="${ln.h}" fill="${l.color}"/>`);
      const nf = ln.folded ? `600 12px ${FONT}` : F.lane;
      const gl = GLYPHS[l.glyph];
      const gs = ln.folded ? 13 : 16; // icon size
      const nx = gl ? 16 + gs + 7 : 16;
      if (gl) p.push(`<path d="${gl.d}" transform="translate(16 ${r1(cy - gs / 2)}) scale(${r1(gs / 24 * 1000) / 1000})" fill="none" stroke="${l.color}" stroke-width="${ln.folded ? 2.2 : 2}" stroke-linecap="round" stroke-linejoin="round" pointer-events="none"/>`);
      // A taller layer gives a long name more lines (up to 3), centred on the first row and kept
      // clear of the layer's edges and its resize grip.
      const nameMax = g - (wide ? 52 : 22) - (fold ? 18 : 0) - (nx - 16) - (l.locked ? 16 : 0);
      const roomLines = ln.folded ? 1 : clamp(Math.floor((ln.h - 24) / LANE_LH), 1, 3);
      const lines = wrapLines(`${!gl && l.icon ? `${l.icon} ` : ''}${l.name}`, nameMax, nf, roomLines);
      const name = lines[lines.length - 1] || '';
      const ny0 = lines.length > 1 ? clamp(cy - ((lines.length - 1) * LANE_LH) / 2, ln.y + 4 + LANE_LH / 2, ln.y + ln.h - 10 - LANE_LH / 2 - (lines.length - 1) * LANE_LH) : cy;
      const nyLast = ny0 + (lines.length - 1) * LANE_LH;
      p.push(`<text class="lane-name" x="${nx}" y="${r1(ny0 + (ln.folded ? 4 : 4.5))}" font-size="${ln.folded ? 12 : 13}" font-weight="600" fill="${ln.folded ? t.muted : t.text}">${lines.map((x, i) => (i ? `<tspan x="${nx}" dy="${LANE_LH}">${esc(x)}</tspan>` : esc(x))).join('')}</text>`);
      if (l.locked && name) {
        // A small padlock after the name: this layer's memories are locked in place.
        const lx = nx + textW(name, nf) + 6;
        p.push(`<g pointer-events="none" transform="translate(${r1(lx)} ${r1(nyLast - 6)})"><title>Locked in place</title><rect x="1" y="5" width="9" height="7" rx="1.6" fill="${t.muted}"/><path d="M3 5V3.6a2.5 2.5 0 0 1 5 0V5" fill="none" stroke="${t.muted}" stroke-width="1.5"/></g>`);
      }
      if (wide && ln.count) p.push(`<text class="lane-count" x="${g - (fold ? 32 : 14)}" y="${cy + 4.5}" font-size="11" font-weight="600" text-anchor="end" fill="${t.faint}">${ln.count}</text>`);
      if (fold && wide) {
        const ex = g - 40;
        p.push(`<g class="lane-hide" data-hide="${l.id}"><title>Hide this layer</title><rect x="${ex - 10}" y="${r1(cy - 10)}" width="20" height="20" rx="5" fill="transparent"/><path d="M${ex - 7} ${cy}s2.6-4.6 7-4.6 7 4.6 7 4.6-2.6 4.6-7 4.6-7-4.6-7-4.6z${cir(ex, cy, 2)}" fill="none" stroke="${t.muted}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></g>`);
      }
      if (fold) {
        const fx = g - 15;
        const d = ln.folded ? `M${fx - 2} ${cy - 4}l4 4-4 4` : `M${fx - 4} ${cy - 2}l4 4 4-4`;
        p.push(`<g class="lane-fold" data-fold="${l.id}"><title>${ln.folded ? 'Unfold this layer' : 'Fold this layer into a thin strip'}</title><rect x="${fx - 10}" y="${r1(cy - 10)}" width="20" height="20" rx="5" fill="transparent"/><path d="${d}" fill="none" stroke="${t.muted}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></g>`);
      }
      p.push('</g>');
      p.push(`<line x1="0" x2="${W}" y1="${ln.y + ln.h - 0.5}" y2="${ln.y + ln.h - 0.5}" stroke="${t.border}" pointer-events="none"/>`);
    }
    p.push(`<line x1="${g - 0.5}" x2="${g - 0.5}" y1="0" y2="${H}" stroke="${t.border}" pointer-events="none"/>`);

    if (!snapshot) {
      // Drag handles on the bottom edge of each layer name.
      for (const ln of L.lanes) {
        if (ln.folded) continue; // a day layer has one too: taller, its thumbnails grow
        const yb = ln.y + ln.h;
        const gx = g / 2;
        p.push(`<g class="lane-resize" data-resize="${ln.layer.id}"><title>Drag up or down to resize this layer</title>` +
          `<rect x="0" y="${yb - 6}" width="${g}" height="12" fill="transparent"/>` +
          `<path class="grip" d="M${gx - 10} ${yb - 3}h20M${gx - 10} ${yb + 1}h20" stroke="${t.faint}" stroke-width="1.6" stroke-linecap="round"/></g>`);
      }
      p.push(`<line id="cursorLine" x1="-9" x2="-9" y1="0" y2="${H}" stroke="${t.accent}" stroke-width="1" opacity="0.5" pointer-events="none" visibility="hidden"/>`);
      p.push(`<g id="laneTag" visibility="hidden" pointer-events="none"><rect height="22" rx="7" fill="${t.panel}" stroke="${t.accent}" stroke-width="1.2"/><text font-size="12" font-weight="600" fill="${t.text}"></text></g>`);
      if (L.preview) p.push(previewMarkup(L, t));
    }
    return p.join('');
  }

  function overviewMarkup(L, t) {
    const { width: W, g } = L;
    const R = lifeRange();
    S.ovRange = R;
    const plotW = W - g;
    const span = R.end - R.start;
    const xOf = (v) => g + ((v - R.start) / span) * plotW;
    const layers = visibleLayers();
    const top = 7;
    const bot = OV_H - 19;
    const rh = layers.length ? Math.min(7, (bot - top) / layers.length) : 0;
    const p = [`<rect x="0" y="0" width="${W}" height="${OV_H}" fill="${t.panel}"/>`];
    const st = S.data.settings;
    p.push(`<text x="16" y="25" font-size="11" font-weight="700" letter-spacing="0.06em" fill="${t.faint}">WHOLE LIFE</text>`);
    p.push(`<text x="16" y="42" font-size="12" font-weight="500" fill="${t.muted}">${new Date(R.first).getUTCFullYear()} – ${R.limitedEnd ? st.endYear : 'today'}</text>`);
    for (const c of S.data.chapters) {
      const ex = chapterExtent(c);
      const x0 = clamp(xOf(ex.a), g, W);
      const x1 = clamp(xOf(ex.b), g, W);
      if (x1 > x0) p.push(`<rect x="${r1(x0)}" y="0" width="${r1(x1 - x0)}" height="${OV_H}" fill="${c.color}" opacity="0.13"/>`);
    }
    const byLayer = new Map(layers.map((l, i) => [l.id, i]));
    // A day layer is a column per month, scaled to its busiest month.
    const info = dayInfo();
    const dayRow = new Set();
    layers.forEach((l, i) => {
      const d = info.get(l.id);
      if (!d || !d.day || !d.maxBin) return;
      dayRow.add(l.id);
      const yb = top + i * rh + Math.max(1.5, rh - 1.5);
      const hh = Math.max(1.5, rh - 1.5);
      for (const [k, b] of d.bins) {
        const x0 = xOf(Date.UTC(Math.floor(k / 12), k % 12, 1));
        const x1 = xOf(Date.UTC(Math.floor(k / 12), (k % 12) + 1, 1));
        const h = Math.max(1, (b.n / d.maxBin) * hh);
        p.push(`<rect x="${r1(x0)}" y="${r1(yb - h)}" width="${r1(Math.max(1, x1 - x0 - 0.3))}" height="${r1(h)}" fill="${l.color}"/>`);
      }
      for (const ev of d.periods) {
        const ex = extent(ev);
        p.push(`<rect x="${r1(xOf(ex.a))}" y="${r1(yb - 1.5)}" width="${r1(Math.max(1.5, xOf(ex.b) - xOf(ex.a)))}" height="1.5" fill="${evColor(ev)}"/>`);
      }
    });
    for (const ev of S.data.events) {
      if (!ev.start || !byLayer.has(ev.layerId) || dayRow.has(ev.layerId)) continue;
      const y = r1(top + byLayer.get(ev.layerId) * rh);
      const h = r1(Math.max(1.5, rh - 1.5));
      const ex = extent(ev);
      const c = evColor(ev);
      if (ex.period) p.push(`<rect x="${r1(xOf(ex.a))}" y="${y}" width="${r1(Math.max(1.5, xOf(ex.b) - xOf(ex.a)))}" height="${h}" rx="1" fill="${c}"/>`);
      else p.push(`<rect x="${r1(xOf(ex.mid) - 1.25)}" y="${y}" width="2.5" height="${h}" fill="${c}"/>`);
    }
    const step = pickStep(span, plotW, 52);
    for (const tk of genTicks(R, step[0] === 'y' ? step : ['y', 1])) {
      const x = Math.round(xOf(tk.t)) + 0.5;
      p.push(`<line x1="${x}" x2="${x}" y1="${bot + 1}" y2="${bot + 6}" stroke="${t.faint}"/>`);
      if (x + 3 + textW(String(tk.y), `500 11px ${FONT}`) <= W - 2) p.push(`<text x="${x + 3}" y="${OV_H - 5}" font-size="11" font-weight="500" fill="${t.faint}">${tk.y}</text>`);
    }
    const xt = xOf(Date.now());
    if (xt >= g && xt <= W) p.push(`<line x1="${r1(xt)}" x2="${r1(xt)}" y1="${top - 3}" y2="${bot + 2}" stroke="${t.today}" stroke-width="1.5"/>`);
    p.push(`<line x1="${g - 0.5}" x2="${g - 0.5}" y1="0" y2="${OV_H}" stroke="${t.border}"/>`);
    // On this day's ticks get their own group (placeOverviewTicks), so stepping days never redraws the strip.
    const win = `<g id="ovOtd"></g><rect id="ovShadeL" y="0" height="${OV_H}" fill="${t.panel}" opacity="0.6"/>` +
      `<rect id="ovShadeR" y="0" height="${OV_H}" fill="${t.panel}" opacity="0.6"/>` +
      `<rect id="ovWin" y="1.5" height="${OV_H - 3}" rx="4" fill="${t.accent}" fill-opacity="0.07" stroke="${t.accent}" stroke-width="1.5"/>`;
    return { still: p.join(''), win };
  }
  // On this day: a tick on the Whole life strip at each year of the day's memories.
  function placeOverviewTicks(W, g, t) {
    const el = overviewSvg.querySelector('#ovOtd');
    if (!el) return;
    let m = '';
    if (S.filter && S.filter.type === 'otd' && O.res && O.res.date === S.filter.id) {
      const R = S.ovRange;
      const xOf = (v) => g + ((v - R.start) / (R.end - R.start)) * (W - g);
      for (const yr of O.res.years) {
        const x = xOf(dStart(yr.day) + DAY / 2);
        if (x >= g && x <= W) m += `<line class="otd-tick" x1="${r1(x)}" x2="${r1(x)}" y1="0" y2="${OV_H - 17}" stroke="${t.accent}" stroke-width="2"/>`;
      }
    }
    if (el._m !== m) {
      el.innerHTML = m;
      el._m = m;
    }
  }
  // The "you are here" window on the Whole life strip.
  function placeOverviewWindow(W, g) {
    const R = S.ovRange;
    const xOf = (v) => g + ((v - R.start) / (R.end - R.start)) * (W - g);
    const vx0 = clamp(xOf(S.view.start), g, W);
    const vx1 = clamp(xOf(S.view.end), g, W);
    const set = (id, x, w) => {
      const el = overviewSvg.querySelector(id);
      el.setAttribute('x', r1(x));
      el.setAttribute('width', r1(w));
    };
    set('#ovShadeL', g, Math.max(0, vx0 - g));
    set('#ovShadeR', vx1, Math.max(0, W - vx1));
    set('#ovWin', vx0, Math.max(3, vx1 - vx0));
  }

  // ═══════════════════════════════════════════════════════════ rendering
  const timelineEl = $('#timeline');
  const axisWrap = $('#axisWrap');
  const chaptersWrap = $('#chaptersWrap');
  const chaptersSvg = $('#chapters');
  const lanesWrap = $('#lanesWrap');
  const overviewWrap = $('#overviewWrap');
  const axisSvg = $('#axis');
  const lanesSvg = $('#lanes');
  const overviewSvg = $('#overview');
  const pop = $('#popover');
  const tip = $('#tooltip');
  const toastEl = $('#toast');
  const modal = $('#modal');
  const modalCard = $('#modalCard');
  const searchIn = $('#search');
  const searchResults = $('#searchResults');
  const menu = $('#menu');
  const lensBar = $('#lensBar');
  const lb = $('#lightbox');

  function setSvg(svg, w, h, html) {
    svg.setAttribute('width', w);
    svg.setAttribute('height', h);
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.innerHTML = html;
  }

  let rafId = 0;
  function requestRender() {
    if (!rafId && S.data && S.view) {
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        render();
      });
    }
  }

  const BAND = 700; // pixels drawn above and below what you can see
  let lanesBand = null;
  let ovStill = '';
  function render() {
    if (!S.data || !S.view) return;
    const W = Math.max(240, lanesWrap.clientWidth);
    const t = themeColors();
    const addRow = $('#addLayerRow');
    const fillH = lanesWrap.clientHeight - (addRow && !addRow.hidden ? addRow.offsetHeight + 28 : 0);
    const pv = importPreview();
    const L = computeLayout(S.view, W, { fillH: fillH - (pv ? pv.h : 0), preview: pv });
    S.layout = L;
    const focusedEv = lanesSvg.contains(document.activeElement) && document.activeElement.dataset ? document.activeElement.dataset.ev : null;
    const focusedMonth = !focusedEv && lanesSvg.contains(document.activeElement) && document.activeElement.dataset && document.activeElement.dataset.dlm ? `[data-dl="${CSS.escape(document.activeElement.dataset.dl)}"][data-dlm="${document.activeElement.dataset.dlm}"]` : null;
    const focusedEdge = !focusedEv && lanesSvg.contains(document.activeElement) && document.activeElement.dataset ? document.activeElement.dataset.fbiEdge : null;
    setSvg(axisSvg, W, AXIS_H, axisMarkup(L, t, false));
    setSvg(chaptersSvg, W, L.ch.h, chaptersMarkup(L, t, false));
    const top = lanesWrap.scrollTop;
    lanesBand = { y0: top - BAND, y1: top + lanesWrap.clientHeight + BAND };
    setSvg(lanesSvg, W, Math.max(L.height, 1), lanesMarkup(L, t, { band: lanesBand, focused: focusedEv }));
    if (!L.culled) lanesBand = null; // everything is drawn: scrolling needs no redraw
    if (focusedEv) {
      const again = evMark(focusedEv);
      if (again) again.focus({ preventScroll: true });
    }
    if (focusedMonth) {
      const again = lanesSvg.querySelector(focusedMonth); // a month column on a day layer keeps the keyboard
      if (again) again.focus({ preventScroll: true });
    }
    if (focusedEdge) {
      const again = lanesSvg.querySelector(`[data-fbi-edge="${focusedEdge}"]`);
      if (again) again.focus({ preventScroll: true });
    }
    const ov = overviewMarkup(L, t);
    if (ov.still !== ovStill || +overviewSvg.getAttribute('width') !== W || !overviewSvg.querySelector('#ovWin')) {
      setSvg(overviewSvg, W, OV_H, ov.still + ov.win);
      ovStill = ov.still;
    }
    placeOverviewWindow(W, L.g);
    placeOverviewTicks(W, L.g, t);
    $('#emptyState').hidden = L.lanes.length > 0;
    updateCursor();
    placeScrub();
    placePhoLine();
  }
  // Scrolling down a long timeline draws the next rows before they come into view.
  lanesWrap.addEventListener(
    'scroll',
    () => {
      if (!lanesBand) return;
      const top = lanesWrap.scrollTop;
      if (top < lanesBand.y0 + BAND / 2 || top + lanesWrap.clientHeight > lanesBand.y1 - BAND / 2) requestRender();
    },
    { passive: true },
  );

  function renderAll() {
    renderLensBar();
    renderFilterBar();
    renderHeader();
    if (!searchResults.hidden) renderSearchResults();
    refreshDaySheet();
    refreshOnThisDay();
    refreshLibrary();
    refreshPeople();
    refreshPhotos();
    fbiDataChanged();
    requestRender();
  }

  function renderHeader() {
    const st = S.data.settings;
    const n = S.data.events.length;
    $('#lifeTitle').textContent = `${st.name ? `${st.name}’s life` : 'Your life, layer by layer'} · ${plural(n, 'memory', 'memories')}`;
  }

  // ═══════════════════════════════════════════════════════════ the bar under the timeline
  // Color codes (highlight one), People, Tags and Unplaced memories. The timeline itself
  // carries the layers and chapters, so they have no list of their own.
  function setColorFilter(id) {
    setFilter(id ? { type: 'color', id } : null);
  }
  const colorOn = () => (S.filter && S.filter.type === 'color' ? S.filter.id : null);

  function renderLensBar() {
    const colorCounts = codeCounts();
    const on = colorOn();
    $('#colorChips').innerHTML = S.data.colors
      .map(
        (c) =>
          `<button type="button" class="lchip${on === c.id ? ' on' : ''}" data-code="${c.id}" aria-pressed="${on === c.id}" title="Highlight memories marked “${esc(c.name)}” (right-click to edit)"><i style="background:${c.hex}"></i>${esc(c.name)}</button>`
      )
      .join('') + '<button type="button" class="lchip more" data-more hidden></button>';
    fitChips();

    $('#peopleCount').textContent = S.data.people.length || '';
    // Your photos: hidden until there is a photo or video (⋯ → Your photos still opens it).
    const nPho = phoAll().items.length;
    $('#photosBtn').hidden = !nPho;
    $('#photosCount').textContent = nPho ? fmtInt(nPho) : '';
    const nTags = allTags().length;
    $('#tagsBtn').hidden = !nTags;
    $('#tagCount').textContent = nTags || '';
    const nUn = S.data.events.filter((e) => !e.start && !libOnly(e)).length;
    $('#unplacedBtn').hidden = !nUn;
    $('#unplacedCount').textContent = nUn || '';

    // Hidden layers: listed under the timeline, click one to show it again.
    const hid = S.data.layers.filter((l) => l.hidden);
    const row = $('#hiddenRow');
    row.hidden = !hid.length;
    row.innerHTML = hid.length
      ? `<span class="hr-lbl">${hid.length === 1 ? '1 hidden layer' : `${hid.length} hidden layers`}</span>${hid
          .map((l) => `<button type="button" data-show="${l.id}" title="Show this layer again" aria-label="Show ${esc(l.name)} again">${layerMark(l, 'lmark sm')}${esc(l.name)}</button>`)
          .join('')}`
      : '';
    renderLensState();
  }

  // Only what a highlight changes (On this day steps through days this way: no recounting).
  function renderLensState() {
    const on = colorOn();
    const chips = $$('#colorChips [data-code]');
    chips.forEach((c) => {
      c.classList.toggle('on', c.dataset.code === on);
      c.setAttribute('aria-pressed', String(c.dataset.code === on));
    });
    const more = $('#colorChips [data-more]');
    if (more) more.classList.toggle('on', chips.some((c) => c.hidden && c.classList.contains('on')));
    $('#peopleBtn').classList.toggle('on', !!(S.filter && S.filter.type === 'person'));
    $('#tagsBtn').classList.toggle('on', !!(S.filter && S.filter.type === 'tag'));
    renderOtdButton();
  }

  // Chips that don't fit go behind "+N more", which opens the full list.
  function fitChips() {
    const box = $('#colorChips');
    const chips = $$('[data-code]', box);
    const more = $('[data-more]', box);
    if (!more) return; // the bar isn't drawn yet (the resize watcher fires once at start-up)
    chips.forEach((c) => (c.hidden = false));
    more.hidden = true;
    if (!chips.length || box.scrollWidth <= box.clientWidth + 1) return;
    more.hidden = false;
    let hidden = 0;
    for (let i = chips.length - 1; i >= 0 && box.scrollWidth > box.clientWidth + 1; i--) {
      chips[i].hidden = true;
      hidden++;
      more.textContent = `+${hidden} more`;
    }
    more.removeAttribute('aria-label');
    if (box.scrollWidth > box.clientWidth + 1) {
      more.textContent = `+${hidden}`; // a timeline narrowed by a panel
      more.setAttribute('aria-label', `${hidden} more color codes`);
    }
    // Keep the highlighted chip in view.
    const on = chips.find((c) => c.classList.contains('on'));
    if (on && on.hidden) more.classList.add('on');
    else more.classList.remove('on');
  }

  const above = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, above: true };
  };

  function openColorMenu(btn) {
    const counts = codeCounts();
    const on = colorOn();
    openPopover(
      `<div class="lens-pop">
        <div class="lp-head"><h3>Color codes</h3><span class="lp-sub">A dot on a memory. Click one to highlight it.</span></div>
        <ul class="list">${S.data.colors
          .map(
            (c) => `<li class="item${on === c.id ? ' on' : ''}" data-id="${c.id}"><button type="button" class="main" data-pick><span class="cdot" style="background:${c.hex}"></span><span class="name">${esc(c.name)}</span><span class="count">${counts.get(c.id) || ''}</span></button><button type="button" class="edit" data-edit title="Edit color code" aria-label="Edit ${esc(c.name)}">${ICON.pencil}</button></li>`
          )
          .join('') || '<li class="empty">No color codes yet.</li>'}</ul>
        <button type="button" class="link-btn" data-add>+ Add color code</button>
      </div>`,
      above(btn)
    );
    $('.lens-pop', pop).addEventListener('click', (e) => {
      const li = e.target.closest('[data-id]');
      if (e.target.closest('[data-add]')) openColorEditor(null, above(btn));
      else if (li && e.target.closest('[data-edit]')) openColorEditor(li.dataset.id, above(btn));
      else if (li) setColorFilter(colorOn() === li.dataset.id ? null : li.dataset.id);
    });
  }

  function openTagsMenu(btn) {
    const ft = S.filter && S.filter.type === 'tag' ? S.filter.id : null;
    openPopover(
      `<div class="lens-pop">
        <div class="lp-head"><h3>Tags</h3><span class="lp-sub">Click a tag to light up its memories.</span></div>
        <div class="tag-cloud">${allTags()
          .map(([t, n]) => `<button type="button" class="tag hash${ft === t ? ' on' : ''}" data-tag="${esc(t)}">#${esc(t)} <small>${n}</small></button>`)
          .join('')}</div>
      </div>`,
      above(btn)
    );
    $('.lens-pop', pop).addEventListener('click', (e) => {
      const b = e.target.closest('[data-tag]');
      if (b) setFilter({ type: 'tag', id: b.dataset.tag });
    });
  }

  function openUnplacedMenu(btn) {
    const un = S.data.events.filter((e) => !e.start && !libOnly(e));
    openPopover(
      `<div class="lens-pop">
        <div class="lp-head"><h3>Unplaced memories</h3><span class="lp-sub">No date yet. Click one to place it.</span></div>
        <ul class="list">${un
          .map((ev) => {
            const l = layerById(ev.layerId);
            const cov = coverOf(ev);
            const mark = cov ? `<img class="mini" src="${photoUrl(cov.thumb)}" alt="">` : l ? layerMark(l) : '<span class="lmark ldot"></span>';
            return `<li class="item" data-id="${ev.id}"><button type="button" class="main">${mark}<span class="name">${esc(ev.title)}</span><span class="count">Add date</span></button></li>`;
          })
          .join('')}</ul>
      </div>`,
      above(btn)
    );
    $('.lens-pop', pop).addEventListener('click', (e) => {
      const li = e.target.closest('[data-id]');
      const ev = li && eventById(li.dataset.id);
      if (ev) openEventForm(ev, {}, null);
    });
  }

  function wireLensBar() {
    $('#colorChips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-code]');
      if (b) setColorFilter(colorOn() === b.dataset.code ? null : b.dataset.code);
      else if (e.target.closest('[data-more]')) openColorMenu(e.target.closest('[data-more]'));
    });
    $('#colorChips').addEventListener('contextmenu', (e) => {
      const b = e.target.closest('[data-code]');
      if (!b) return;
      e.preventDefault();
      openColorEditor(b.dataset.code, above(b));
    });
    $('#colorMenuBtn').addEventListener('click', (e) => openColorMenu(e.currentTarget));
    $('#addColorBtn').addEventListener('click', (e) => openColorEditor(null, above(e.currentTarget)));
    $('#peopleBtn').addEventListener('click', () => (PP.open ? closePeople() : openPeople()));
    $('#photosBtn').addEventListener('click', () => (PH.open ? closePhotos() : openPhotos()));
    $('#tagsBtn').addEventListener('click', (e) => openTagsMenu(e.currentTarget));
    $('#unplacedBtn').addEventListener('click', (e) => openUnplacedMenu(e.currentTarget));
    $('#otdBtn').addEventListener('click', () => (O.open && !otdEl.hidden ? closeOnThisDay() : openOnThisDay()));
    new ResizeObserver(() => fitChips()).observe($('#colorChips'));
  }

  // Hover line + date/age readout.
  function updateCursor() {
    const line = lanesSvg.querySelector('#cursorLine');
    const tag = axisSvg.querySelector('#cursorTag');
    const L = S.layout;
    if (!line || !tag || !L) return;
    updateLaneTag(L);
    if (S.cursorX == null || S.cursorX < L.g || S.cursorX > L.width) {
      line.setAttribute('visibility', 'hidden');
      tag.setAttribute('visibility', 'hidden');
      return;
    }
    const x = S.cursorX;
    line.setAttribute('x1', x);
    line.setAttribute('x2', x);
    line.setAttribute('visibility', 'visible');
    const tm = tAtX(x);
    let label = fmtD(msToD(tm, L.span > 3 * YEAR ? 'm' : 'd'));
    const age = ageAt(tm);
    if (age != null && age >= 0) label += ` · age ${age}`;
    const w = textW(label, F.small) + 14;
    const tx = clamp(x - w / 2, L.g + 2, L.width - w - 2);
    const rect = tag.querySelector('rect');
    const text = tag.querySelector('text');
    rect.setAttribute('x', r1(tx));
    rect.setAttribute('width', r1(w));
    text.setAttribute('x', r1(tx + 7));
    text.textContent = label;
    tag.setAttribute('visibility', 'visible');
  }

  // What a click on an empty spot will make: "+ Home · 2005" under the pointer.
  function updateLaneTag(L) {
    const lt = lanesSvg.querySelector('#laneTag');
    if (!lt) return;
    const x = S.cursorX;
    const ln = x != null && x >= L.g && x <= L.width && !S.cursorOnEv && S.cursorY != null && S.cursorY >= 0 && S.cursorY < L.height ? laneAtY(S.cursorY) : null;
    if (!ln || ln.folded) {
      lt.setAttribute('visibility', 'hidden');
      return;
    }
    const tm = tAtX(x);
    const when = L.span > 3 * YEAR ? String(new Date(tm).getUTCFullYear()) : fmtD(msToD(tm, 'm'));
    const label = `+ ${ln.layer.name} · ${when}`;
    const w = textW(label, `600 12px ${FONT}`) + 18;
    const tx = clamp(x - w / 2, L.g + 2, L.width - w - 2);
    const ty = S.cursorY + 30 + 22 <= ln.y + ln.h ? S.cursorY + 16 : Math.max(ln.y + 2, S.cursorY - 38);
    const rect = lt.querySelector('rect');
    const text = lt.querySelector('text');
    rect.setAttribute('x', r1(tx));
    rect.setAttribute('y', r1(ty));
    rect.setAttribute('width', r1(w));
    text.setAttribute('x', r1(tx + 9));
    text.setAttribute('y', r1(ty + 15));
    text.textContent = label;
    lt.setAttribute('visibility', 'visible');
  }

  // ═══════════════════════════════════════════════════════════ view (pan / zoom)
  function setView(start, end) {
    const b = viewBounds();
    const maxSpan = viewMaxSpan(b);
    const span = clamp(end - start, Math.min(MIN_SPAN, maxSpan), maxSpan);
    const c = clamp((start + end) / 2, b.lo + span / 2, b.hi + span * b.pad - span / 2);
    S.view = { start: c - span / 2, end: c + span / 2 };
    requestRender();
    saveViewSoon();
  }
  function zoomAt(factor, t) {
    const span = S.view.end - S.view.start;
    const b = viewBounds();
    const ns = clamp(span * factor, MIN_SPAN, viewMaxSpan(b));
    const f = (t - S.view.start) / span;
    setView(t - f * ns, t + (1 - f) * ns);
  }
  function zoomBy(factor) {
    const span = S.view.end - S.view.start;
    const c = (S.view.start + S.view.end) / 2;
    const ns = clamp(span * factor, MIN_SPAN, MAX_SPAN);
    animateTo({ start: c - ns / 2, end: c + ns / 2 }, 220);
  }
  function panBy(frac) {
    const d = (S.view.end - S.view.start) * frac;
    animateTo({ start: S.view.start + d, end: S.view.end + d }, 200);
  }
  function fitLife(animate = true) {
    const r = lifeRange();
    if (animate) animateTo(r);
    else setView(r.start, r.end);
  }

  let animId = 0;
  // An animation that is cut short still settles its promise (with false), so nothing waits for ever.
  let animDone = null;
  function stopAnim() {
    cancelAnimationFrame(animId);
    animId = 0;
    const done = animDone;
    animDone = null;
    if (done) done(false);
  }
  function animateTo(target, ms = 380) {
    stopAnim();
    const from = { ...S.view };
    const t0 = performance.now();
    return new Promise((resolve) => {
      animDone = resolve;
      const tick = (now) => {
        const k = Math.min(1, (now - t0) / ms);
        const e = 1 - (1 - k) ** 3;
        setView(from.start + (target.start - from.start) * e, from.end + (target.end - from.end) * e);
        if (k < 1) animId = requestAnimationFrame(tick);
        else {
          animId = 0;
          animDone = null;
          resolve(true);
        }
      };
      animId = requestAnimationFrame(tick);
    });
  }

  let viewTimer = 0;
  function saveViewSoon() {
    clearTimeout(viewTimer);
    viewTimer = setTimeout(() => lsSet(LS_VIEW, JSON.stringify(S.view)), 400);
  }
  function loadView() {
    try {
      const v = JSON.parse(lsGet(LS_VIEW));
      if (v && Number.isFinite(v.start) && Number.isFinite(v.end) && v.end - v.start >= MIN_SPAN) return v;
    } catch {
      /* ignore */
    }
    return null;
  }

  function tAtX(x) {
    const L = S.layout;
    return L.range.start + ((x - L.g) / L.plotW) * L.span;
  }
  const localX = (e) => e.clientX - lanesSvg.getBoundingClientRect().left;
  // How finely you can place things at this zoom: days once a day is 3px wide, months once a month is 4px.
  function clickPrecision() {
    const pxPerMs = (S.layout ? S.layout.plotW : 800) / (S.view.end - S.view.start);
    return DAY * pxPerMs >= 3 ? 'd' : MONTH * pxPerMs >= 4 ? 'm' : 'y';
  }

  // ═══════════════════════════════════════════════════════════ popover, tooltip, toast, modal, lightbox
  // onClose runs whenever the popover closes (click outside, Esc, ×) so forms can save what you typed.
  const popDim = $('#popDim');
  function openPopover(html, anchor, cls = '', onClose = null) {
    if (!pop.hidden) closePopover();
    hideTooltip();
    pop.className = `popover ${cls}`;
    pop.style.maxHeight = '';
    delete pop.dataset.fitTop;
    pop.innerHTML = html;
    pop.hidden = false;
    popDim.hidden = !/\bpop-card\b/.test(cls); // an open memory card dims and blurs what's behind it
    S.popAnchor = anchor || null;
    S.popMoved = null;
    S.popOpenedAt = performance.now();
    S.popOnClose = onClose;
    positionPopover();
  }
  function positionPopover() {
    if (pop.hidden) return;
    const a = S.popAnchor;
    // The memory form is measured without its opening animation's slight shrink, so the top it keeps fits.
    const r = pop.classList.contains('pop-ev') ? { width: pop.offsetWidth, height: pop.offsetHeight } : pop.getBoundingClientRect();
    const vw = innerWidth;
    const vh = innerHeight;
    const m = 12;
    // Dragged by its title bar: it stays there (kept inside the window), whatever else changes.
    if (S.popMoved) {
      const ev = pop.classList.contains('pop-ev');
      const top = clamp(S.popMoved.y, m, Math.max(m, vh - (ev ? Math.min(r.height, 300) : r.height) - m));
      pop.style.left = `${clamp(S.popMoved.x, m, Math.max(m, vw - r.width - m))}px`;
      pop.style.top = `${top}px`;
      if (ev) {
        pop.dataset.fitTop = String(top);
        pop.style.maxHeight = `${Math.max(0, vh - top - m)}px`;
      }
      return;
    }
    let x;
    let y;
    // The memory form keeps the top edge it opened with and grows (then scrolls) downward, so it never
    // jumps and its Discard / Done row always stays inside the window.
    const holdTop = pop.classList.contains('pop-ev') && pop.dataset.fitTop != null;
    if (pop.classList.contains('pop-item')) {
      // The short form for a movie, series, song or game: centred, with room below it for results.
      x = (vw - r.width) / 2;
      y = Math.max(m, Math.min(vh * 0.08, (vh - 680) / 2));
    } else if (!a) {
      x = (vw - r.width) / 2;
      y = Math.max(m, vh * 0.1);
    } else if (a.above) {
      x = a.x;
      y = a.y - r.height - 8;
    } else {
      x = a.x + 12;
      y = a.y + 12;
      if (x + r.width > vw - m) x = a.x - r.width - 12;
      if (y + r.height > vh - m) y = vh - r.height - m;
    }
    pop.style.left = `${clamp(x, m, Math.max(m, vw - r.width - m))}px`;
    if (pop.classList.contains('pop-ev')) {
      // A window made much smaller moves it up just enough to leave room for a few fields.
      const top = holdTop ? clamp(Number(pop.dataset.fitTop), m, Math.max(m, vh - 300 - m)) : clamp(y, m, Math.max(m, vh - r.height - m));
      pop.dataset.fitTop = String(top);
      pop.style.top = `${top}px`;
      pop.style.maxHeight = `${Math.max(0, vh - top - m)}px`;
      return;
    }
    pop.style.top = `${clamp(y, m, Math.max(m, vh - r.height - m))}px`;
  }
  // Pressing on a form's title bar (not its buttons) and dragging moves the form.
  pop.addEventListener('pointerdown', (e) => {
    const head = e.button === 0 && e.target.closest('.pop-head');
    if (!head || e.target.closest('button, a, input, select, textarea, label')) return;
    e.preventDefault();
    const r = pop.getBoundingClientRect();
    const dx = e.clientX - r.left;
    const dy = e.clientY - r.top;
    const id = e.pointerId;
    head.setPointerCapture(id);
    document.body.classList.add('pop-moving');
    const move = (ev) => {
      S.popMoved = { x: ev.clientX - dx, y: ev.clientY - dy };
      positionPopover();
    };
    // Ends on letting go anywhere, and when the form closes mid-drag (Esc with the mouse still held).
    const up = () => {
      S.popDragEnd = null;
      document.body.classList.remove('pop-moving');
      head.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      if (head.isConnected && head.hasPointerCapture(id)) head.releasePointerCapture(id);
    };
    S.popDragEnd = up;
    head.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
  });
  function closePopover() {
    if (S.popDragEnd) S.popDragEnd();
    if (pop.hidden) return;
    const cb = S.popOnClose;
    S.popOnClose = null;
    pop.hidden = true;
    popDim.hidden = true;
    if (cb) cb();
    pop.innerHTML = '';
    if (S.sel && S.sel !== S.sheet) {
      S.sel = S.sheet || null; // the day open in the sheet stays selected
      requestRender();
    }
    // Edit, from an open row of Your library: the keyboard goes back to it.
    if (LB.form && LB.open && document.activeElement === document.body) {
      ($(`[data-lib-item="${CSS.escape(LB.form)}"]`, libEl) || $('.lib-page', libEl)).focus({ preventScroll: true });
    }
    LB.form = null;
  }

  // A memory's tooltip: just its name, then its dates and age. It only appears when the timeline
  // cuts or hides them; everything else is one click away on the card.
  function showTooltip(id, e) {
    const ev = eventById(id);
    if (!ev) return;
    if (tip.dataset.id !== id) {
      const bits = [whenText(ev), ageText(ev)].filter(Boolean).join(' · ');
      tip.innerHTML = `<b>${esc(ev.title || 'Untitled')}</b>${bits ? `<span>${esc(bits)}</span>` : ''}`;
      tip.dataset.id = id;
    }
    tip.hidden = false;
    const r = tip.getBoundingClientRect();
    tip.style.left = `${clamp(e.clientX + 14, 8, innerWidth - r.width - 8)}px`;
    tip.style.top = `${clamp(e.clientY + 18, 8, innerHeight - r.height - 8)}px`;
  }
  function hideTooltip() {
    tip.hidden = true;
    tip.dataset.id = '';
  }

  // Messages. One with a button (Undo, Redo, Show…) stays about 10 seconds, and waits while the
  // mouse is over it or its button has keyboard focus. A plain message never replaces an Undo or
  // Redo message: it waits (a few at most), the Undo message then goes after about 4 more seconds,
  // and the waiting ones show in turn. Clicking Undo/Redo, or a newer Undo/Redo message, drops the
  // waiting ones: they were about what came before.
  let toastTimer = 0;
  let toastLeft = 0; // how long the message still stays, while its timer isn't running
  let toastStarted = 0;
  let toastHasUndo = false;
  let toastQueued = []; // plain messages waiting for an Undo/Redo message to go
  const toastHeld = { hover: false, focus: false };
  const isUndoAction = (a) => !!a && (a.fn === undo || a.fn === redo || /^(Undo|Redo)$/.test(a.label));
  function toast(msg, action) {
    if (!action && toastHasUndo && !toastEl.hidden) {
      if (!toastQueued.includes(msg)) toastQueued = [...toastQueued, msg].slice(-3);
      // Let the Undo message go a little sooner, so this one isn't kept waiting long.
      const left = toastTimer ? toastLeft - (performance.now() - toastStarted) : toastLeft;
      toastLeft = Math.min(left, 4000);
      runToastTimer();
      return;
    }
    if (isUndoAction(action)) toastQueued = [];
    toastEl.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
    toastEl.hidden = false;
    toastEl.classList.remove('show');
    void toastEl.offsetWidth;
    toastEl.classList.add('show');
    toastHasUndo = isUndoAction(action);
    toastHeld.focus = false; // the old button (if it had focus) is gone
    toastHeld.hover = toastEl.matches(':hover'); // a new message under a mouse that hasn't moved
    if (action) {
      const seq = Hist.seq;
      toastEl.querySelector('button').onclick = () => {
        if (isUndoAction(action) && seq !== Hist.seq) {
          // Something else changed since this message: its Undo would take back the wrong step.
          toastQueued = [];
          hideToast(true);
          return toast('That isn’t the last change any more. Press Ctrl+Z to undo step by step.');
        }
        if (isUndoAction(action)) toastQueued = [];
        hideToast(true);
        action.fn();
        if (toastEl.hidden) showQueuedToast();
      };
    }
    // An Undo or Redo message goes after 3 seconds (Ali, 15 Dec 2026); other buttons stay longer.
    toastLeft = isUndoAction(action) ? 3000 : action ? 10000 : 3600;
    runToastTimer();
  }
  function runToastTimer() {
    clearTimeout(toastTimer);
    toastTimer = 0;
    if (toastEl.hidden || toastHeld.hover || toastHeld.focus) return;
    toastStarted = performance.now();
    toastTimer = setTimeout(() => hideToast(), toastLeft);
  }
  function holdToast(kind, on) {
    const was = toastHeld.hover || toastHeld.focus;
    toastHeld[kind] = on;
    const held = toastHeld.hover || toastHeld.focus;
    if (held && !was && toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = 0;
      toastLeft -= performance.now() - toastStarted;
    } else if (!held && was && !toastEl.hidden) {
      toastLeft = Math.max(toastLeft, 2500); // a moment to read it once the mouse leaves
      runToastTimer();
    }
  }
  toastEl.addEventListener('mouseenter', () => holdToast('hover', true));
  toastEl.addEventListener('mouseleave', () => holdToast('hover', false));
  toastEl.addEventListener('focusin', () => holdToast('focus', true));
  toastEl.addEventListener('focusout', (e) => {
    if (!toastEl.contains(e.relatedTarget)) holdToast('focus', false);
  });
  function hideToast(keepQueued) {
    clearTimeout(toastTimer);
    toastTimer = 0;
    toastEl.hidden = true;
    toastHasUndo = false;
    toastHeld.hover = toastHeld.focus = false;
    if (!keepQueued) showQueuedToast();
  }
  function showQueuedToast() {
    const msg = toastQueued.shift();
    if (msg) toast(msg);
  }

  // ---- Updates (desktop app only) ----
  // The app checks on start and every few hours. With "Download updates automatically" on
  // (the default) it downloads new versions in the background; off, it only says one exists.
  // A found update shows "Update available" beside ⋯; it opens the list of changes since the
  // running version, with Update now and Update later. About and Settings show the status too.
  const Desk = window.allmylifeDesktop || null;
  let updateState = { status: Desk ? 'checking' : 'none' };
  const updateFound = (u) => u.status === 'available' || u.status === 'downloading' || u.status === 'ready';
  function updateRowHtml() {
    if (!Desk) return '';
    return `<div class="update-row" data-update-row>${updateRowInner()}</div>`;
  }
  function updateRowInner() {
    const u = updateState;
    const btn = (label, act, primary) => `<button type="button" class="btn small${primary ? ' primary' : ''}" data-update-act="${act}">${label}</button>`;
    switch (u.status) {
      case 'checking':
        return `<span class="update-msg"><span class="update-spin" aria-hidden="true"></span>Checking for updates…</span>`;
      case 'latest':
        return `<span class="update-msg">✓ You have the latest version</span>${btn('Check for updates', 'check')}`;
      case 'available':
        if (u.downloadFailed) return `<span class="update-msg">The download of AllMyLife ${esc(u.version || '')} didn’t finish. Are you online?</span>${btn('See what’s new', 'notes')}${btn('Try again', 'now', true)}`;
        return `<span class="update-msg">AllMyLife ${esc(u.version || '')} is available</span>${btn('See what’s new', 'notes')}${btn('Update now', 'now', true)}`;
      case 'downloading':
        return `<span class="update-msg">Downloading AllMyLife ${esc(u.version || '')}… ${u.percent || 0}%</span><span class="update-bar"><i style="width:${u.percent || 0}%"></i></span>`;
      case 'ready':
        return `<span class="update-msg">AllMyLife ${esc(u.version || '')} is ready to install</span>${btn('See what’s new', 'notes')}${btn('Restart to update', 'restart', true)}`;
      case 'error':
        return `<span class="update-msg">Couldn’t check for updates. Are you online?</span>${btn('Try again', 'check')}`;
      case 'portable':
        return `<span class="update-msg">This portable copy doesn’t update itself. Get new versions on <a href="${REPO_URL}/releases/latest" target="_blank" rel="noopener noreferrer">GitHub</a>.</span>`;
      case 'dev':
        return `<span class="update-msg">Updates work in the installed app.</span>`;
      default:
        return '';
    }
  }
  // Settings: the "Download updates automatically" switch (not in the portable copy, which never updates).
  function autoUpdateHtml() {
    if (!Desk || updateState.status === 'portable') return '';
    return `<label class="check update-auto"><input type="checkbox" data-update-auto${updateState.autoDownload === false ? '' : ' checked'}><span>Download updates automatically</span></label>`;
  }
  function refreshUpdateUi() {
    for (const row of document.querySelectorAll('[data-update-row]')) row.innerHTML = updateRowInner();
    refreshSettingsUpdate();
    const btn = $('#updateBtn');
    if (btn) {
      btn.hidden = !updateFound(updateState);
      const tip = updateState.version ? `AllMyLife ${updateState.version} is available` : 'Update available';
      btn.title = tip;
      btn.setAttribute('aria-label', tip);
    }
    const box = $('[data-update-auto]', modalCard);
    if (box) box.checked = updateState.autoDownload !== false;
    const dlg = $('[data-update-dialog]', modalCard);
    if (dlg) {
      if (!updateFound(updateState)) closeModal(true);
      else fillUpdateDialog(dlg);
    }
  }

  // What changed, version by version, newest first: the dialog behind "Update available" (since the
  // running version) and What's new after updating (since the version you had). The "General…" line
  // that ends most versions is said once, at the end.
  const GENERAL_LINE = /^General performance and stability improvements\.?$/i;
  function changesHtml(changes) {
    const list = (changes || []).filter((c) => c && c.items && c.items.length);
    if (!list.length) return `<p class="whatsnew-empty">See what changed <a href="${REPO_URL}/releases" target="_blank" rel="noopener noreferrer">on GitHub</a>.</p>`;
    if (list.length === 1) return whatsNewListHtml(list[0].items);
    const named = list.map((c) => ({ ...c, items: c.items.filter((t) => !GENERAL_LINE.test(t)) })).filter((c) => c.items.length);
    const general = list.some((c) => c.items.some((t) => GENERAL_LINE.test(t)));
    if (!named.length) return whatsNewListHtml([list[0].items[0]]);
    return named.map((c) => `<h3 class="update-ver">AllMyLife ${esc(c.version)}</h3>${whatsNewListHtml(c.items)}`).join('') + (general ? '<p class="update-general">General performance and stability improvements.</p>' : '');
  }
  function openUpdateDialog() {
    if (!updateFound(updateState)) return;
    openModal(`<div data-update-dialog>
        <div class="snap-head"><h2 data-update-title></h2><button type="button" class="x" data-close aria-label="Close">×</button></div>
        <p class="update-since" data-update-since></p>
        <div class="update-changes" data-update-changes></div>
        <div data-update-progress></div>
        <div class="modal-actions"><span class="sp"></span>
          <button type="button" class="btn" data-close>Update later</button>
          <button type="button" class="btn primary" data-update-act="now">Update now</button>
        </div>
      </div>`, {
      onClose: () => {
        if (updateState.installWhenReady) Desk.updateLater();
      },
    });
    fillUpdateDialog($('[data-update-dialog]', modalCard));
  }
  let shownChanges = '';
  function fillUpdateDialog(dlg) {
    const u = updateState;
    $('[data-update-title]', dlg).textContent = u.status === 'ready' ? `AllMyLife ${u.version || ''} is ready` : `AllMyLife ${u.version || ''} is available`;
    $('[data-update-since]', dlg).textContent = u.current ? `You have ${u.current}. Here’s what’s changed since then:` : 'Here’s what’s changed:';
    const key = JSON.stringify(u.changes || []);
    if (key !== shownChanges || !$('[data-update-changes]', dlg).innerHTML) {
      shownChanges = key;
      $('[data-update-changes]', dlg).innerHTML = changesHtml(u.changes);
    }
    const prog = $('[data-update-progress]', dlg);
    const now = $('[data-update-act="now"]', dlg);
    if (u.status === 'downloading') {
      const pct = u.percent || 0;
      prog.innerHTML = `<div class="update-row update-row-left"><span class="update-msg">${u.installWhenReady ? 'Downloading… AllMyLife restarts when it’s done.' : 'Downloading in the background…'} ${pct}%</span><span class="update-bar"><i style="width:${pct}%"></i></span></div>`;
      // A disabled button can't keep keyboard focus: hand it to "Update later" next to it.
      if (u.installWhenReady && document.activeElement === now) $('.modal-actions [data-close]', dlg).focus();
      now.disabled = !!u.installWhenReady;
      now.textContent = u.installWhenReady ? 'Updating…' : 'Update now';
    } else if (u.status === 'available' && u.downloadFailed) {
      if (!prog.querySelector('.form-err')) prog.innerHTML = '<p class="form-err" role="alert">The download didn’t finish. Check that you’re online, then try again.</p>';
      now.disabled = false;
      now.textContent = 'Try again';
    } else {
      prog.innerHTML = `<p class="update-note">${u.status === 'ready' ? 'AllMyLife saves your timeline and restarts.' : 'AllMyLife downloads it, saves your timeline and restarts.'}</p>`;
      now.disabled = false;
      now.textContent = 'Update now';
    }
  }

  if (Desk) {
    const take = (u) => {
      if (!u) return;
      updateState = u;
      refreshUpdateUi();
    };
    Desk.getUpdateState().then(take).catch(() => {});
    Desk.onUpdateState((u) => {
      const wasReady = updateState.status === 'ready';
      const askedNow = updateState.installWhenReady;
      take(u);
      if (u.status === 'ready' && !wasReady && !askedNow) {
        toast(`AllMyLife ${u.version} is ready. It installs when you close AllMyLife.`, { label: 'See what’s new', fn: openUpdateDialog });
      }
    });
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-update-act]');
      if (!b) return;
      const act = b.dataset.updateAct;
      if (act === 'restart') Desk.restartToUpdate();
      else if (act === 'now') {
        if (!$('[data-update-dialog]', modalCard)) openUpdateDialog(); // from About or Settings: show what's coming and the progress
        Desk.updateNow();
      } else if (act === 'notes') openUpdateDialog();
      else Desk.checkForUpdates().then(take).catch(() => {});
    });
    document.addEventListener('change', (e) => {
      const box = e.target.closest('[data-update-auto]');
      if (box) Desk.setAutoDownload(box.checked).then(take).catch(() => {});
    });
  }

  let modalOnClose = null;
  let modalOpener = null;
  const FOCUSABLE = 'button:not([disabled]), [href], input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  function openModal(html, opts = {}) {
    closePopover();
    if (modal.hidden) modalOpener = document.activeElement;
    modalCard.className = `modal-card${opts.wide ? ' wide' : ''}${opts.cls ? ` ${opts.cls}` : ''}`;
    modalCard.innerHTML = html;
    modal.hidden = false;
    const h = $('h2', modalCard);
    if (h) {
      h.id = 'modalTitle';
      modalCard.setAttribute('aria-labelledby', 'modalTitle');
    } else modalCard.removeAttribute('aria-labelledby');
    modalCard.tabIndex = -1;
    setTimeout(() => {
      if (!modal.hidden && !modalCard.contains(document.activeElement)) modalCard.focus({ preventScroll: true });
    }, 0);
    modal.dataset.locked = opts.locked ? '1' : '';
    modalOnClose = opts.onClose || null;
    $$('[data-close]', modalCard).forEach((b) => b.addEventListener('click', () => closeModal()));
  }
  function closeModal(silent) {
    if (modal.hidden) return;
    modal.hidden = true;
    modalCard.innerHTML = '';
    const cb = modalOnClose;
    modalOnClose = null;
    if (cb && !silent) cb();
    const back = modalOpener;
    modalOpener = null;
    if (modal.hidden && back && back.isConnected && typeof back.focus === 'function') back.focus({ preventScroll: true });
  }
  // Keep Tab inside an open dialog.
  modal.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || modal.hidden) return;
    const f = $$(FOCUSABLE, modalCard).filter((el) => el.offsetParent !== null);
    if (!f.length) return e.preventDefault();
    const first = f[0];
    const last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === modalCard)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });
  function confirmBox(title, text, okLabel = 'Delete', danger = true) {
    return new Promise((resolve) => {
      openModal(
        `<h2>${esc(title)}</h2><p>${esc(text)}</p>
        <div class="modal-actions"><span class="sp"></span>
          <button type="button" class="btn" data-no>Cancel</button>
          <button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(okLabel)}</button>
        </div>`,
        { onClose: () => resolve(false) }
      );
      $('[data-no]', modalCard).addEventListener('click', () => closeModal());
      const yes = $('[data-yes]', modalCard);
      yes.addEventListener('click', () => {
        closeModal(true);
        resolve(true);
      });
      yes.focus();
    });
  }

  let lbState = null;
  // The photo viewer. lbState.list: { file, video, poster, ev, when } in order; a memory's card opens its own
  // photos, Your photos opens everything it shows (lbState.lib: the caption says when and offers the memory).
  function openLightbox(ev, photoId) {
    if (!ev.photos || !ev.photos.length) return;
    const list = ev.photos.map((p) => ({ file: p.file, ev }));
    openLightboxList(list, Math.max(0, ev.photos.findIndex((p) => p.id === photoId)));
  }
  function openLightboxList(list, i, { lib = false } = {}) {
    if (!list.length) return;
    lbState = { list, i: clamp(i, 0, list.length - 1), lib };
    showLightboxPhoto();
    lb.hidden = false;
    hideTooltip();
  }
  function showLightboxPhoto() {
    const { list, i, lib } = lbState;
    const it = list[i];
    const n = list.length;
    const img = $('#lbImg');
    const vid = $('#lbVid');
    $('#lbErr').hidden = true;
    if (it.video) {
      img.hidden = true;
      img.removeAttribute('src');
      vid.hidden = false;
      if (it.poster) vid.poster = photoUrl(it.poster);
      else vid.removeAttribute('poster');
      vid.src = photoUrl(it.file);
    } else {
      vid.pause();
      vid.hidden = true;
      if (vid.hasAttribute('src')) {
        vid.removeAttribute('src');
        vid.load(); // stops loading the video (as closeLightbox does)
      }
      img.hidden = false;
      img.src = photoUrl(it.file);
      img.alt = it.ev.title;
    }
    const cap = $('#lbCap');
    if (lib) {
      const age = Number.isFinite(it.t) ? ageAt(it.t) : null;
      const facts = [it.when, age != null && age >= 0 ? `Age ${age}` : '', `${fmtInt(i + 1)} of ${fmtInt(n)}`].filter(Boolean).join('  ·  ');
      cap.innerHTML = `<b dir="auto">${esc(it.title || it.ev.title)}</b><span>${esc(facts)}</span><button type="button" class="lb-go" data-lb="go">Go to memory</button>`;
    } else cap.textContent = n > 1 ? `${it.ev.title}  ·  ${i + 1} of ${n}` : it.ev.title;
    $('.lb-prev', lb).hidden = n < 2;
    $('.lb-next', lb).hidden = n < 2;
  }
  // A file that won't open says so in the viewer, instead of a blank picture or a player that never starts.
  function lbBroken(e) {
    if (lb.hidden || !e.target.getAttribute('src')) return;
    const video = e.target.id === 'lbVid';
    e.target.hidden = true;
    const err = $('#lbErr');
    err.innerHTML = video
      ? '<b>This video can’t be played</b>Its file is missing from your memories folder, or it’s in a format AllMyLife can’t play.'
      : '<b>This photo can’t be shown</b>Its file is missing from your memories folder, or it’s damaged.';
    err.hidden = false;
  }
  $('#lbVid').addEventListener('error', lbBroken);
  $('#lbImg').addEventListener('error', lbBroken);
  function stepLightbox(d) {
    if (!lbState) return;
    const n = lbState.list.length;
    lbState.i = (lbState.i + d + n) % n;
    showLightboxPhoto();
  }
  function closeLightbox() {
    lb.hidden = true;
    $('#lbImg').removeAttribute('src');
    const vid = $('#lbVid');
    vid.pause();
    vid.removeAttribute('src');
    vid.load();
    lbState = null;
  }
  lb.addEventListener('click', (e) => {
    const b = e.target.closest('[data-lb]');
    if (b) {
      if (b.dataset.lb === 'close') closeLightbox();
      else if (b.dataset.lb === 'go') {
        const ev = lbState && lbState.list[lbState.i].ev;
        closeLightbox();
        if (ev && eventById(ev.id)) focusEvent(ev.id);
      } else stepLightbox(b.dataset.lb === 'prev' ? -1 : 1);
    } else if (e.target === lb || e.target.classList.contains('lb-figure')) closeLightbox();
  });

  // ═══════════════════════════════════════════════════════════ photos
  // opts.id: a name made from the picture's content (an import), so the same picture is stored once;
  // with opts.reuse, a picture already in photos/ is not sent again (the answer then has reused: true).
  // Each upload counts while it runs, so closing the app waits for it (see __allmylifePrepareToClose).
  async function uploadPhoto(file, opts = {}) {
    S.uploads++;
    try {
      return await uploadPhotoNow(file, opts);
    } finally {
      S.uploads--;
    }
  }
  async function uploadPhotoNow(file, opts = {}) {
    if (file.size > MAX_PHOTO) throw new Error('it is larger than 40 MB');
    let bmp;
    try {
      bmp = await createImageBitmap(file);
    } catch {
      throw new Error(/hei[cf]/i.test(file.type + file.name) ? 'iPhone HEIC photos can’t be shown in a browser — save it as JPG first' : 'it can’t be opened as a picture');
    }
    const id = /^[a-z0-9]{6,40}$/.test(opts.id || '') ? opts.id : (Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/[^a-z0-9]/g, '').slice(0, 20);
    let ext = PHOTO_EXT[file.type];
    let full = file;
    let thumb;
    const w = bmp.width;
    const h = bmp.height;
    try {
      if (w * h > 150e6) throw new Error('it is too big to open (over 150 megapixels)');
      const name = `${id}.${ext || 'jpg'}`;
      if (opts.reuse && (await havePhoto(name)) && (await havePhoto(`${id}.thumb.jpg`))) return { id, file: name, thumb: `${id}.thumb.jpg`, w, h, reused: true };
      if (!ext) {
        // A format the browser can read but not show reliably: keep a JPG copy instead.
        full = await resizeToJpeg(bmp, 3200, 0.9);
        ext = 'jpg';
      }
      thumb = await resizeToJpeg(bmp, 640, 0.85);
    } finally {
      if (bmp.close) bmp.close();
    }
    const photo = { id, file: `${id}.${ext}`, thumb: `${id}.thumb.jpg`, w, h };
    await putPhoto(photo.file, full, ext === 'jpg' ? 'image/jpeg' : file.type);
    await putPhoto(photo.thumb, thumb, 'image/jpeg');
    return photo;
  }
  function resizeToJpeg(bmp, max, quality) {
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * s));
    c.height = Math.max(1, Math.round(bmp.height * s));
    // Drawn by the processor, and emptied as soon as its picture is made: an import makes thousands of
    // these, and a graphics-card canvas lives until the garbage collector comes by. About 8,000 waiting
    // made Chromium cut the page off and the window went white (AllMyLife 1.8.0, a large Facebook import).
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    return canvasJpeg(c, quality).then((b) => b || Promise.reject(new Error('the thumbnail could not be made')));
  }
  // A canvas's picture as a JPEG Blob (null if it can't be made); the canvas is emptied afterwards.
  const canvasJpeg = (c, quality) =>
    new Promise((resolve) =>
      c.toBlob((b) => {
        c.width = 0;
        c.height = 0;
        resolve(b);
      }, 'image/jpeg', quality)
    );
  async function putPhoto(name, blob, type) {
    let r;
    try {
      r = await drained(await fetch(`api/photos/${name}`, { method: 'PUT', headers: { 'Content-Type': type }, body: blob }));
    } catch {
      throw Object.assign(new Error('AllMyLife’s black window seems to be closed'), { status: 0 }); // 0: no answer at all
    }
    if (!r.ok) throw Object.assign(new Error(r.status === 413 ? 'it is too large' : `the upload failed (${r.status})`), { status: r.status });
  }
  // Is this file already in photos/? (An import never copies the same picture twice.)
  async function havePhoto(name) {
    try {
      return (await drained(await fetch(photoUrl(name), { method: 'HEAD', cache: 'no-store' }))).ok;
    } catch {
      return false;
    }
  }
  // A video you add to an imported post or photos day: stored like an imported one (named by its
  // content, with a still taken here), so the same file is never stored twice.
  async function uploadVideo(file) {
    S.uploads++;
    try {
      return await uploadVideoNow(file);
    } finally {
      S.uploads--;
    }
  }
  async function uploadVideoNow(file) {
    const L = window.LLImport;
    if (!L) throw new Error('this copy of AllMyLife can’t store videos');
    if (file.size > L.MAX_VIDEO) throw new Error('it is larger than 2 GB');
    const s = await L.sniff(file);
    if (s.kind !== 'video') throw new Error('it isn’t an MP4 or WebM video');
    const blob = file.slice(0, file.size, s.type);
    const id = await L.mediaId(blob, 'video');
    const name = `${id}.${s.ext}`;
    const still = await L.poster(blob);
    if (!still || still.failed) throw new Error('it can’t be played here');
    const posterName = still.poster ? `${id}.thumb.jpg` : '';
    try {
      if (posterName && !(await havePhoto(posterName))) await putPhoto(posterName, still.poster, 'image/jpeg');
      if (!(await havePhoto(name))) await L.putVideo(name, blob);
    } catch (err) {
      throw new Error(err && err.status === 507 ? 'the drive is full' : 'it couldn’t be saved');
    }
    return { id, file: name, poster: posterName, w: still.w, h: still.h, dur: still.dur, size: blob.size };
  }

  // ═══════════════════════════════════════════════════════════ when and where a photo was taken
  // Cameras and phones write the date (and often the place) into each photo. AllMyLife reads it on
  // this computer; nothing is sent anywhere.
  const validDay = (s) => {
    const p = parseD(s);
    return !!p && !!p.d && p.y >= 1800 && p.y < 2200 && new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDate() === p.d;
  };
  function dateFromName(name) {
    const m = /(?:^|[^0-9])((?:19|20)\d{2})[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?=[^0-9]|$)/.exec(name || '');
    const d = m ? `${m[1]}-${m[2]}-${m[3]}` : null;
    return d && validDay(d) ? d : null;
  }
  // A new photo keeps the moment it was taken (from its EXIF), so the photos library can place it inside
  // a long memory. Older versions already keep a picture's `time` (imported pictures have one).
  const withTime = (photo, meta) => (meta && fits(TIME_OK, meta.time) ? { ...photo, time: meta.time } : photo);
  async function readPhotoMeta(file) {
    let meta = null;
    try {
      meta = parseExif(new DataView(await file.slice(0, 512 * 1024).arrayBuffer()));
    } catch {
      meta = null;
    }
    meta = meta || { date: null, lat: null, lon: null };
    if (!meta.date) {
      meta.date = dateFromName(file.name);
      meta.fromName = !!meta.date;
    }
    return meta;
  }
  function parseExif(v) {
    let tiff = -1;
    if (v.byteLength > 4 && v.getUint16(0) === 0xffd8) {
      // JPEG: look for the APP1 "Exif" block.
      let o = 2;
      while (o + 10 < v.byteLength) {
        const mk = v.getUint16(o);
        if ((mk & 0xff00) !== 0xff00 || mk === 0xffda) break;
        const len = v.getUint16(o + 2);
        if (mk === 0xffe1 && v.getUint32(o + 4) === 0x45786966) {
          tiff = o + 10;
          break;
        }
        o += 2 + len;
      }
    } else if (v.byteLength > 16 && v.getUint32(0) === 0x52494646 && v.getUint32(8) === 0x57454250) {
      // WebP: an "EXIF" chunk.
      let o = 12;
      while (o + 8 <= v.byteLength) {
        const len = v.getUint32(o + 4, true);
        if (v.getUint32(o) === 0x45584946) {
          tiff = o + 8;
          if (tiff + 6 <= v.byteLength && v.getUint32(tiff) === 0x45786966) tiff += 6;
          break;
        }
        o += 8 + len + (len & 1);
      }
    }
    if (tiff < 0 || tiff + 8 > v.byteLength) return null;
    const le = v.getUint16(tiff) === 0x4949;
    const ok = (o, n) => tiff + o + n <= v.byteLength;
    const u16 = (o) => (ok(o, 2) ? v.getUint16(tiff + o, le) : 0);
    const u32 = (o) => (ok(o, 4) ? v.getUint32(tiff + o, le) : 0);
    if (u16(2) !== 42) return null;
    const ifd = (off) => {
      const out = new Map();
      if (!off || !ok(off, 2)) return out;
      const n = Math.min(u16(off), 400);
      for (let i = 0; i < n; i++) {
        const e = off + 2 + i * 12;
        if (!ok(e, 12)) break;
        out.set(u16(e), { count: u32(e + 4), at: e + 8 });
      }
      return out;
    };
    const ascii = (ent) => {
      if (!ent) return '';
      const off = ent.count > 4 ? u32(ent.at) : ent.at;
      let s = '';
      for (let i = 0; i < Math.min(ent.count - 1, 64) && ok(off + i, 1); i++) s += String.fromCharCode(v.getUint8(tiff + off + i));
      return s;
    };
    const rationals = (ent) => {
      if (!ent || ent.count < 3) return null;
      const off = u32(ent.at);
      const r = [];
      for (let i = 0; i < 3; i++) {
        if (!ok(off + i * 8, 8)) return null;
        const b = u32(off + i * 8 + 4);
        r.push(b ? u32(off + i * 8) / b : 0);
      }
      return r;
    };
    const ifd0 = ifd(u32(4));
    const exif = ifd0.has(0x8769) ? ifd(u32(ifd0.get(0x8769).at)) : new Map();
    const raw = ascii(exif.get(0x9003)) || ascii(exif.get(0x9004)) || ascii(ifd0.get(0x0132));
    const m = /^(\d{4}):(\d{2}):(\d{2})(?:[ T](\d\d):(\d\d)(?::(\d\d))?)?/.exec(raw);
    const date = m && validDay(`${m[1]}-${m[2]}-${m[3]}`) ? `${m[1]}-${m[2]}-${m[3]}` : null;
    // The moment it was taken (photos library, 2.7.0): kept on the photo as `time`, like an imported picture's.
    const time = date && m[4] && +m[4] < 24 && +m[5] < 60 && !(m[6] && +m[6] > 59) ? `${date}T${m[4]}:${m[5]}${m[6] ? `:${m[6]}` : ''}` : null;
    let lat = null;
    let lon = null;
    if (ifd0.has(0x8825)) {
      const gps = ifd(u32(ifd0.get(0x8825).at));
      const la = rationals(gps.get(2));
      const lo = rationals(gps.get(4));
      if (la && lo) {
        lat = (la[0] + la[1] / 60 + la[2] / 3600) * (ascii(gps.get(1)) === 'S' ? -1 : 1);
        lon = (lo[0] + lo[1] / 60 + lo[2] / 3600) * (ascii(gps.get(3)) === 'W' ? -1 : 1);
        if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || (lat === 0 && lon === 0)) lat = lon = null;
      }
    }
    return { date, time, lat, lon };
  }
  // ═══════════════════════════════════════════════════════════ places & the map (all offline)
  // Country shapes (Natural Earth) and ~195,000 towns and regions (GeoNames) come with AllMyLife (public/map), so finding
  // a place, or naming the spot a photo was taken, never asks anyone on the internet.
  const EE = { A1: 1.340264, A2: -0.081106, A3: 0.000893, A4: 0.003796, M: Math.sqrt(3) / 2 };
  function eeForward(lon, lat) {
    const { A1, A2, A3, A4, M } = EE;
    const l = (lon * Math.PI) / 180;
    const t = Math.asin(M * Math.sin((lat * Math.PI) / 180));
    const t2 = t * t;
    const t6 = t2 * t2 * t2;
    return [(l * Math.cos(t)) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2))), t * (A1 + A2 * t2 + t6 * (A3 + A4 * t2))];
  }
  function eeInverse(x, y) {
    const { A1, A2, A3, A4, M } = EE;
    let t = y;
    for (let i = 0; i < 20; i++) {
      const t2 = t * t;
      const t6 = t2 * t2 * t2;
      const d = (t * (A1 + A2 * t2 + t6 * (A3 + A4 * t2)) - y) / (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2));
      t -= d;
      if (Math.abs(d) < 1e-10) break;
    }
    const t2 = t * t;
    const t6 = t2 * t2 * t2;
    const lon = (M * x * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2))) / Math.cos(t);
    return [clamp((lon * 180) / Math.PI, -180, 180), clamp((Math.asin(clamp(Math.sin(t) / M, -1, 1)) * 180) / Math.PI, -90, 90)];
  }
  const EE_X = eeForward(180, 0)[0];
  const EE_Y = eeForward(0, 90)[1];
  const MAP_W = 1000;
  const MAP_K = MAP_W / (2 * EE_X);
  const MAP_H = 2 * EE_Y * MAP_K;
  const toMap = (lon, lat) => {
    const [x, y] = eeForward(lon, lat);
    return [(x + EE_X) * MAP_K, (EE_Y - y) * MAP_K];
  };
  const fromMap = (X, Y) => eeInverse(X / MAP_K - EE_X, EE_Y - Y / MAP_K);

  let mapData = null;
  let mapLoading = null;
  function loadMap() {
    if (mapData) return Promise.resolve(mapData);
    if (!mapLoading) {
      mapLoading = Promise.all([fetch('map/countries.json').then((r) => r.json()), fetch('map/places.json').then((r) => r.json())])
        .then(([c, p]) => {
          const [sx, sy] = c.transform.scale;
          const [tx, ty] = c.transform.translate;
          const arcs = c.arcs.map((a) => {
            let x = 0;
            let y = 0;
            return a.map(([dx, dy]) => {
              x += dx;
              y += dy;
              return [x * sx + tx, y * sy + ty];
            });
          });
          const ring = (ids) => {
            const pts = [];
            for (const i of ids) {
              const a = i >= 0 ? arcs[i] : arcs[~i].slice().reverse();
              pts.push(...(pts.length ? a.slice(1) : a));
            }
            return pts;
          };
          // A ring that crosses the 180° line (Fiji, the tip of Russia, Antarctica) would otherwise be drawn as a
          // thin line right across the map. Draw it unbroken past the edge, once on each side; the map's outline clips it.
          const pathOf = (r) => `M${r.map(([lo, la]) => toMap(lo, la).map((v) => v.toFixed(1)).join(' ')).join('L')}Z`;
          const ringPath = (r) => {
            if (!r.some((q, k) => k && Math.abs(q[0] - r[k - 1][0]) > 180)) return pathOf(r);
            let off = 0;
            const u = r.map((q, k) => {
              if (k) {
                const dl = q[0] - r[k - 1][0];
                if (dl > 180) off -= 360;
                else if (dl < -180) off += 360;
              }
              return [q[0] + off, q[1]];
            });
            const lo = Math.min(...u.map((q) => q[0]));
            const hi = Math.max(...u.map((q) => q[0]));
            let out = pathOf(u);
            if (hi > 180) out += pathOf(u.map(([a, b]) => [a - 360, b]));
            if (lo < -180) out += pathOf(u.map(([a, b]) => [a + 360, b]));
            return out;
          };
          const edge = [];
          for (let la = -90; la <= 90; la += 2) edge.push(toMap(-180, la));
          for (let la = 90; la >= -90; la -= 2) edge.push(toMap(180, la));
          const outline = `M${edge.map((q) => q.map((v) => v.toFixed(1)).join(' ')).join('L')}Z`;
          const countries = c.countries.map((g) => {
            const polys = (g.type === 'Polygon' ? [g.arcs] : g.arcs).map((rs) => rs.map(ring));
            let d = '';
            let best = null;
            let bestA = -1;
            for (const poly of polys) {
              for (const r of poly) {
                d += ringPath(r);
              }
              const outer = poly[0];
              let a = 0;
              for (let k = 0, j = outer.length - 1; k < outer.length; j = k++) a += (outer[j][0] - outer[k][0]) * (outer[j][1] + outer[k][1]);
              if (Math.abs(a) > bestA) {
                bestA = Math.abs(a);
                best = outer;
              }
            }
            const lons = best.map((q) => q[0]);
            const lats = best.map((q) => q[1]);
            const label = [(Math.min(...lons) + Math.max(...lons)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2];
            return { name: g.name, polys, d, lon: label[0], lat: label[1] };
          });
          c.countries.forEach((g, i) => (countries[i].cc = g.cc || ''));
          // places.json lists each place as [name, region #, cc, lat×100, lon×100, ascii name?, region flag?],
          // biggest first. Unpack into [name, region, country, cc, lat, lon, rank, search key, is a region].
          const n = p.places.length;
          const plain = (x) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
          const places = p.places.map((q, i) => [q[0], p.regions[q[1]] || '', p.countries[q[2]] || q[2], q[2], q[3] / 100, q[4] / 100, n - i, plain(q[5] ? `${q[0]}|${q[5]}` : q[0]), !!q[6]]);
          mapData = { countries, places, outline };
          return mapData;
        })
        .catch((err) => {
          mapLoading = null;
          throw err;
        });
    }
    return mapLoading;
  }
  function inRings(lon, lat, rings) {
    let inside = false;
    for (const r of rings) {
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [xi, yi] = r[i];
        const [xj, yj] = r[j];
        if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
    return inside;
  }
  const countryAt = (lon, lat) => mapData && mapData.countries.find((ct) => ct.polys.some((poly) => inRings(lon, lat, poly)));
  // A town on the coast can sit just outside the simplified outline: take the closest country then.
  function nearestCountry(lon, lat) {
    let best = null;
    let bd = Infinity;
    for (const ct of mapData.countries) {
      for (const poly of ct.polys) {
        for (const r of poly) {
          for (const [x, y] of r) {
            if (Math.abs(y - lat) > 1.5 || Math.abs(x - lon) > 1.5) continue;
            const d = (x - lon) ** 2 + (y - lat) ** 2;
            if (d < bd) {
              bd = d;
              best = ct;
            }
          }
        }
      }
    }
    return best;
  }
  function countryOf(place) {
    if (!mapData || !place || place.lat == null) return null;
    if (place.cc) {
      const ct = mapData.countries.find((c) => c.cc === place.cc);
      if (ct) return ct;
    }
    return countryAt(place.lon, place.lat) || nearestCountry(place.lon, place.lat);
  }
  function kmBetween(a1, o1, a2, o2) {
    const r = Math.PI / 180;
    const h = Math.sin(((a2 - a1) * r) / 2) ** 2 + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin(((o2 - o1) * r) / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(h));
  }
  const cityName = (q) => `${q[0]}, ${q[2]}`;
  // The nearest town to a spot (within 40 km), else the country it's in.
  async function nearestPlace(lat, lon) {
    try {
      await loadMap();
    } catch {
      return { name: `${lat.toFixed(3)}, ${lon.toFixed(3)}`, lat, lon, cc: '' };
    }
    let best = null;
    let bd = Infinity;
    for (const q of mapData.places) {
      if (q[8] || Math.abs(q[4] - lat) > 1.2) continue;
      const d = kmBetween(lat, lon, q[4], q[5]);
      if (d < bd) {
        bd = d;
        best = q;
      }
    }
    const round = (v) => Math.round(v * 1e5) / 1e5;
    if (best && bd <= 40) return { name: cityName(best), lat: round(lat), lon: round(lon), cc: best[3] };
    const ct = countryAt(lon, lat) || nearestCountry(lon, lat);
    if (ct) return { name: ct.name, lat: round(lat), lon: round(lon), cc: ct.cc };
    return { name: `${lat.toFixed(3)}, ${lon.toFixed(3)}`, lat: round(lat), lon: round(lon), cc: '' };
  }
  // Short and everyday names for countries, so "UAE" or "USA" finds them.
  const COUNTRY_ALIASES = {
    'United Arab Emirates': ['uae', 'emirates'],
    'United States of America': ['usa', 'us', 'united states', 'america'],
    'United Kingdom': ['uk', 'britain', 'great britain', 'england', 'scotland', 'wales'],
    'Saudi Arabia': ['ksa', 'saudi'],
    Netherlands: ['holland'],
    Czechia: ['czech republic'],
    'South Korea': ['korea', 'republic of korea'],
    Russia: ['russian federation'],
    'Dem. Rep. Congo': ['drc', 'democratic republic of the congo'],
    "Côte d'Ivoire": ['ivory coast', "cote d'ivoire"],
    Turkey: ['türkiye', 'turkiye'],
    Myanmar: ['burma'],
    eSwatini: ['eswatini', 'swaziland'],
  };
  // The country a name like "UAE" or "Lebanon" means, if it is exactly one (not "Trip to Japan").
  function countryByName(name) {
    if (!mapData) return null;
    const n = String(name || '').trim().toLowerCase().replace(/\.$/, '');
    if (!n) return null;
    const ct = mapData.countries.find((c) => c.name.toLowerCase() === n || (COUNTRY_ALIASES[c.name] || []).includes(n));
    return ct ? { name: ct.name, lat: Math.round(ct.lat * 1e4) / 1e4, lon: Math.round(ct.lon * 1e4) / 1e4, cc: ct.cc } : null;
  }
  // Towns and countries whose name matches what you typed, biggest first (only countries with opts.countries).
  function searchPlaces(q, opts = {}) {
    if (!mapData) return [];
    const ql = q.trim().toLowerCase();
    if (!ql) return [];
    const score = (name) => {
      const n = name.toLowerCase();
      return n === ql ? 0 : n.startsWith(ql) ? 1 : n.includes(ql) ? 2 : 9;
    };
    const out = [];
    for (const ct of mapData.countries) {
      const s = Math.min(score(ct.name), ...(COUNTRY_ALIASES[ct.name] || []).map((a) => (a === ql ? 0 : a.startsWith(ql) ? 1 : 9)));
      if (s < 9) out.push({ s, pop: 1e9, place: { name: ct.name, lat: Math.round(ct.lat * 1e4) / 1e4, lon: Math.round(ct.lon * 1e4) / 1e4, cc: ct.cc }, sub: 'Country' });
    }
    if (opts.countries) return out.sort((a, b) => a.s - b.s || a.place.name.localeCompare(b.place.name)).slice(0, 8);
    // Accents don't matter ("Sao Paulo" finds São Paulo); a place's plain-letters name is searched too.
    const qp = ql.normalize('NFD').replace(/[̀-ͯ]/g, '');
    const pscore = (k) => (k === qp || k.startsWith(`${qp}|`) || k.endsWith(`|${qp}`) ? 0 : k.startsWith(qp) || k.includes(`|${qp}`) ? 1 : k.includes(qp) ? 2 : 9);
    // One letter matches most of the 195,000 towns: offer countries only until there's a second.
    // Otherwise keep just the best 8 while scanning, instead of collecting every match.
    const best = [];
    const worse = (a, b) => a.s - b.s || b.pop - a.pop; // > 0 when b ranks above a
    if (qp.length > 1) {
      for (const c of mapData.places) {
        if (!c[7].includes(qp)) continue;
        const s = pscore(c[7]);
        if (s >= 9) continue;
        const hit = { s, pop: c[6], c };
        if (best.length === 8 && worse(hit, best[7]) >= 0) continue;
        let i = best.length < 8 ? best.length : 7;
        while (i > 0 && worse(best[i - 1], hit) > 0) i--;
        best.splice(i, 0, hit);
        if (best.length > 8) best.pop();
      }
    }
    for (const { s, pop, c } of best) out.push({ s, pop, place: { name: cityName(c), lat: c[4], lon: c[5], cc: c[3] }, sub: [c[8] ? 'Region' : '', c[1] !== c[0] ? c[1] : '', c[2]].filter(Boolean).join(', ') });
    return out.sort((a, b) => a.s - b.s || b.pop - a.pop).slice(0, 8);
  }
  // Windows shows flag emoji as two plain letters, so flags only appear elsewhere.
  const FLAGS_OK = !/Windows/i.test(navigator.userAgent);
  const flagOf = (cc) => (FLAGS_OK && /^[A-Z]{2}$/.test(cc || '') ? String.fromCodePoint(...[...cc].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65)) : '');
  // A small drawn flag (from flags.js) that works everywhere, Windows included. Returns HTML.
  const flagIcon = (cc) => (window.LLFlags && cc && LLFlags.has(cc) ? `<svg class="flag-ico" viewBox="0 0 21 14" aria-hidden="true">${LLFlags.svg(cc, 21, 14)}</svg>` : '');
  const flagOrText = (cc, fallback = '') => flagIcon(cc) || esc(flagOf(cc) || fallback);

  // The place box in a memory's form: type to find a town or country, or pick a spot on the map.
  function placeField(el, cfg) {
    let opts = [];
    let hi = 0;
    function draw() {
      const p = cfg.get();
      if (p) {
        el.innerHTML = `<span class="chip-tag place-chip">${flagOrText(p.cc, '⌖')} ${esc(p.name)}<button type="button" data-rm aria-label="${cfg.countries ? 'Choose another country' : 'Remove the place'}">×</button></span>${p.lat != null ? '<button type="button" class="link-btn small" data-see>See on the map</button>' : ''}`;
        return;
      }
      el.innerHTML = cfg.countries
        ? `<div class="chip-input"><input type="text" placeholder="Which country? e.g. Lebanon, UAE, Japan" aria-label="Country" autocomplete="off"><div class="chip-sug" hidden></div></div>`
        : `<div class="chip-input has-pin"><input type="text" placeholder="A town or country — e.g. Beirut, Lisbon, Japan" aria-label="Place" autocomplete="off"><button type="button" class="pin-btn" data-pick aria-label="Pick it on the map" title="Pick it on the map">${ICON.pin}</button><div class="chip-sug" hidden></div></div>`;
      const inp = $('input', el);
      const sug = $('.chip-sug', el);
      const show = () => {
        const q = inp.value.trim();
        opts = searchPlaces(q, { countries: !!cfg.countries }).map((o) => ({ ...o, label: o.place.name.split(',')[0] }));
        if (q) opts.push({ place: { name: q.slice(0, 120), lat: null, lon: null, cc: '' }, label: `Use “${q}” as it is`, sub: 'not on the map', create: true });
        hi = 0;
        sug.innerHTML = opts.map((o, i) => `<button type="button" data-i="${i}" class="${i === hi ? 'hi' : ''}${o.create ? ' new' : ''}"><span>${o.create ? '' : flagOrText(o.place.cc)} ${esc(o.label)}</span><small>${esc(o.sub || '')}</small></button>`).join('');
        sug.hidden = !opts.length || document.activeElement !== inp;
      };
      inp.addEventListener('focus', () => {
        loadMap().then(show, () => {});
        show();
      });
      inp.addEventListener('input', show);
      inp.addEventListener('blur', () => setTimeout(() => (sug.hidden = true), 150));
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          if (opts[hi]) pick(opts[hi].place);
        } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && opts.length) {
          e.preventDefault();
          hi = (hi + (e.key === 'ArrowDown' ? 1 : opts.length - 1)) % opts.length;
          $$('button', sug).forEach((b, i) => b.classList.toggle('hi', i === hi));
        }
      });
      sug.addEventListener('pointerdown', (e) => e.preventDefault());
      sug.addEventListener('click', (e) => {
        const b = e.target.closest('[data-i]');
        if (b) pick(opts[Number(b.dataset.i)].place);
      });
    }
    function pick(p) {
      cfg.set(p);
      draw();
      positionPopover();
    }
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-rm]')) pick(null);
      else if (e.target.closest('[data-pick]')) cfg.pickOnMap();
      else if (e.target.closest('[data-see]')) cfg.seeOnMap();
    });
    draw();
    return { draw };
  }

  // ── The map of your life
  function mapScopes() {
    return [{ label: 'Your whole life', sc: {} }]
      .concat(sortedChapters().map((c) => ({ label: `Chapter: ${c.name}`, sc: { chapter: c.id } })))
      .concat(peopleWithMemories().map((p) => ({ label: `With ${p.name}`, sc: { filter: { type: 'person', id: p.id } } })))
      .concat(S.data.layers.filter((l) => !l.hidden).map((l) => ({ label: `Layer: ${l.name}`, sc: { layer: l.id } })));
  }
  function mapEvents(sc) {
    const base = sc.chapter || sc.filter || sc.layer ? playList(sc) : S.data.events;
    return base.filter((e) => evPlaces(e).length);
  }
  async function openMap(opts = {}) {
    // Closing while the map is still loading must bring the memory form back too.
    const onClose = () => {
      hideTooltip();
      if (opts.pick && opts.onCancel) opts.onCancel();
    };
    openModal('<div class="map-view"><div class="snap-head"><h2>Your map</h2><span class="sp"></span><button type="button" class="x" data-close aria-label="Close">×</button></div><div class="snap-loading">Unfolding the map…</div></div>', { wide: true, onClose });
    const root = $('.map-view', modalCard);
    modalCard.classList.add('map-card');
    try {
      await loadMap();
    } catch {
      $('.snap-loading', root).textContent = Store.mode === 'server' ? 'The map couldn’t be opened.' : 'The map needs AllMyLife started with “Start AllMyLife.cmd”.';
      return;
    }
    if (!root.isConnected) return;
    const picking = !!opts.pick;
    const scopes = mapScopes();
    let sc = {};
    let view = { x: 0, y: 0, w: MAP_W, h: MAP_H };
    let picked = null;
    let selKey = null;
    root.innerHTML = `<div class="snap-head"><h2>${picking ? 'Where did it happen?' : 'Your map'}</h2>
        ${picking ? '' : `<select class="map-scope" aria-label="What to show">${scopes.map((s, i) => `<option value="${i}">${esc(s.label)}</option>`).join('')}</select>`}
        <span class="sp"></span><button type="button" class="x" data-close aria-label="Close">×</button></div>
      <div class="map-body${picking ? ' picking' : ''}">
        <div class="map-stage${picking ? ' picking' : ''}">
          <svg class="map-svg" viewBox="0 0 ${MAP_W} ${MAP_H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="World map">
            <rect class="m-sea" x="-2000" y="-2000" width="${MAP_W + 4000}" height="${MAP_H + 4000}"/>
            <defs><clipPath id="mapEdge"><path d="${mapData.outline}"/></clipPath></defs>
            <g class="m-land" clip-path="url(#mapEdge)">${mapData.countries.map((ct, i) => `<path d="${ct.d}" data-ct="${i}"/>`).join('')}</g>
            <g class="m-pins"></g>
          </svg>
          <div class="map-zoom"><button type="button" class="btn icon" data-mz="in" aria-label="Zoom in">+</button><button type="button" class="btn icon" data-mz="out" aria-label="Zoom out">−</button><button type="button" class="btn small" data-mz="fit">Fit</button></div>
          <div class="map-hint">${picking ? 'Click the map where it happened · scroll to zoom · drag to move' : 'Scroll to zoom · drag to move · click a pin'}</div>
          ${picking ? '<div class="map-pickbar" hidden></div>' : '<div class="map-callout" hidden></div>'}
        </div>
        ${picking ? '' : '<section class="map-drawer" aria-label="Places and their memories"></section>'}
      </div>`;
    $$('[data-close]', root).forEach((b) => b.addEventListener('click', () => closeModal()));
    const svg = $('.map-svg', root);
    const pinsG = $('.m-pins', root);
    const drawer = $('.map-drawer', root);
    const callout = $('.map-callout', root);
    const setView = (v) => {
      const w = clamp(v.w, MAP_W / 60, MAP_W * 1.2);
      const h = (w * MAP_H) / MAP_W;
      view = { w, h, x: clamp(v.x, -w * 0.5, MAP_W - w * 0.5), y: clamp(v.y, -h * 0.5, MAP_H - h * 0.5) };
      svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
      drawPins();
    };
    const svgPoint = (e) => {
      const r = svg.getBoundingClientRect();
      // the drawing keeps its shape inside the box (letterboxed), so work out the real scale
      const s = Math.min(r.width / view.w, r.height / view.h);
      const ox = (r.width - view.w * s) / 2;
      const oy = (r.height - view.h * s) / 2;
      return [view.x + (e.clientX - r.left - ox) / s, view.y + (e.clientY - r.top - oy) / s, s];
    };
    const zoomAround = (X, Y, f) => setView({ x: X - (X - view.x) * f, y: Y - (Y - view.y) * f, w: view.w * f });
    // Pins: one per place, bigger with more memories there.
    let groups = [];
    const regroup = () => {
      const m = new Map();
      // An imported day with posts in two places shows under both pins.
      for (const ev of mapEvents(sc)) {
        for (const pl of evPlaces(ev)) {
          const k = placeKey(pl);
          if (!m.has(k)) m.set(k, { key: k, place: pl, evs: [] });
          if (!m.get(k).evs.includes(ev)) m.get(k).evs.push(ev);
        }
      }
      groups = [...m.values()].sort((a, b) => b.evs.length - a.evs.length);
      for (const g of groups) {
        g.evs.sort((a, b) => (a.start ? dStart(a.start) : Infinity) - (b.start ? dStart(b.start) : Infinity));
        [g.X, g.Y] = toMap(g.place.lon, g.place.lat);
      }
      // Countries you have memories in are tinted.
      const counts = new Map();
      for (const g of groups) {
        const ct = countryOf(g.place);
        if (ct) counts.set(ct, (counts.get(ct) || 0) + g.evs.length);
      }
      $$('.m-land path', root).forEach((p) => {
        const n = counts.get(mapData.countries[Number(p.dataset.ct)]) || 0;
        p.classList.toggle('been', n > 0);
        p.style.fillOpacity = n ? String(Math.min(0.55, 0.18 + n * 0.06)) : '';
      });
    };
    function drawPins() {
      const s = view.w / MAP_W;
      pinsG.innerHTML =
        groups
          .slice()
          .reverse()
          .map((g) => {
            const r = (4.5 + Math.sqrt(g.evs.length) * 2.2) * s;
            const c = evColor(g.evs[g.evs.length - 1]);
            return `<g class="m-pin${g.key === selKey ? ' on' : ''}" data-pin="${esc(g.key)}"><circle cx="${g.X.toFixed(2)}" cy="${g.Y.toFixed(2)}" r="${(r + 6 * s).toFixed(2)}" fill="transparent"/><circle class="m-dot" cx="${g.X.toFixed(2)}" cy="${g.Y.toFixed(2)}" r="${r.toFixed(2)}" fill="${c}" stroke-width="${(2 * s).toFixed(2)}"/>${g.evs.length > 1 ? `<text x="${g.X.toFixed(2)}" y="${(g.Y + r * 0.36).toFixed(2)}" font-size="${(r * 1.05).toFixed(2)}" text-anchor="middle">${g.evs.length}</text>` : ''}</g>`;
          })
          .join('') +
        (picked ? `<g class="m-picked"><circle cx="${picked.X}" cy="${picked.Y}" r="${(7 * s).toFixed(2)}" stroke-width="${(2.5 * s).toFixed(2)}"/></g>` : '');
      placeCallout();
    }
    function fitPins(list = groups, minW = 120) {
      if (!list.length) return setView({ x: 0, y: 0, w: MAP_W });
      const xs = list.map((g) => g.X);
      const ys = list.map((g) => g.Y);
      const pad = 40;
      const w = Math.max(Math.max(...xs) - Math.min(...xs) + pad * 2, (Math.max(...ys) - Math.min(...ys) + pad * 2) * (MAP_W / MAP_H), minW);
      const h = (w * MAP_H) / MAP_W;
      setView({ x: (Math.min(...xs) + Math.max(...xs)) / 2 - w / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 - h / 2, w });
    }
    // ── The drawer under the map (Direction C, "film strip", 17 Dec 2026). With no place picked it lists
    // the places; with one picked it shows that place's memories as a row of cards in date order, under
    // a year axis with a mark per memory. A soft band on the axis follows the cards in view.
    const placeLabel = (pl) => {
      const ct = mapData.countries.find((c) => c.cc && c.cc === pl.cc);
      const tail = ct ? `, ${ct.name}` : '';
      return tail && pl.name.endsWith(tail) && pl.name.length > tail.length ? pl.name.slice(0, -tail.length) : pl.name;
    };
    const yearOf = (t) => new Date(t).getUTCFullYear();
    // "2018 to today", "2019 to 2023", "2021", or '' when nothing there has a date.
    function spanText(evs) {
      const dated = evs.filter((e) => parseD(e.start));
      if (!dated.length) return '';
      const a = Math.min(...dated.map((e) => extent(e).a));
      const y0 = yearOf(a);
      if (dated.some((e) => e.ongoing)) return `${y0} to today`;
      const y1 = yearOf(Math.max(...dated.map((e) => extent(e).b)) - 1);
      return y0 === y1 ? String(y0) : `${y0} to ${y1}`;
    }
    let strip = null; // the open place's card row, its axis and their scales
    function drawPlaces() {
      const withPlace = new Set(mapEvents(sc).map((e) => e.id));
      const without = S.data.events.filter((e) => !withPlace.has(e.id) && !evPlaces(e).length).length;
      strip = null;
      drawer.className = 'map-drawer is-places';
      drawer.innerHTML = `<div class="md-head"><h3>${groups.length ? plural(groups.length, 'place', 'places') : 'No places yet'}</h3><span class="md-sub">${groups.length ? 'Pick a pin or a place to see its memories' : 'Add a place to any memory and it appears here.'}</span></div>
        ${groups.length ? `<div class="md-places">${groups.map((x) => `<button type="button" class="md-place" data-key="${esc(x.key)}" title="${esc(x.place.name)}">${flagOrText(x.place.cc)}<span>${esc(placeLabel(x.place))}</span><small>${x.evs.length}</small></button>`).join('')}</div>` : ''}
        ${without ? `<p class="md-note">${plural(without, 'memory has', 'memories have')} no place yet. Add one in a memory’s form, or drop photos taken with a phone and they bring their place along.</p>` : ''}`;
      const mh = $('.map-hint', root);
      if (mh) mh.textContent = groups.length ? 'Scroll to zoom · drag to move · click a pin' : 'Add a place to any memory and it appears here.';
    }
    function cardHtml(ev) {
      const l = layerById(ev.layerId);
      const c = evColor(ev);
      const cov = coverOf(ev) || videoStill(ev); // a video-only memory shows its video's still
      const np = (ev.photos || []).length;
      const nv = (ev.videos || []).length;
      const extra = [l ? esc(l.name) : '', np ? plural(np, 'photo', 'photos') : '', nv ? plural(nv, 'video', 'videos') : ''].filter(Boolean).join(' · ');
      // A short trip reads "10–17 Feb 2017", so the date fits the card.
      const when = isPeriod(ev) && !ev.ongoing && parseD(ev.start) && parseD(ev.start).d && parseD(ev.end) && parseD(ev.end).d ? dayRangeText(ev.start, ev.end) : whenText(ev);
      return `<button type="button" class="md-card" data-ev="${esc(ev.id)}" style="--lc:${c}" aria-label="${esc(`${ev.title || 'Untitled'}, ${when}. Open it on the timeline`)}">
        <span class="md-pic${cov ? '' : ' none'}">${cov ? `<img src="${photoUrl(cov.thumb)}" alt="" loading="lazy" draggable="false">` : `<span class="md-icon" aria-hidden="true">${esc((l && l.icon) || '')}</span>`}</span>
        <span class="md-title">${esc(ev.title || 'Untitled')}</span>
        <span class="md-when">${esc(when)}</span>
        <span class="md-extra"><i aria-hidden="true"></i>${extra}</span></button>`;
    }
    function drawStrip(g) {
      const evs = g.evs;
      const dated = evs.filter((e) => parseD(e.start));
      const span = spanText(evs);
      drawer.className = 'map-drawer is-place';
      // The axis runs over whole years, from the first memory's year to the last one's.
      let t0 = 0;
      let t1 = 1;
      let years = [];
      if (dated.length) {
        const y0 = yearOf(Math.min(...dated.map((e) => extent(e).a)));
        const y1 = Math.max(y0, yearOf(Math.max(...dated.map((e) => extent(e).b)) - 1));
        t0 = Date.UTC(y0, 0, 1);
        t1 = Date.UTC(y1 + 1, 0, 1);
        for (let y = y0; y <= y1; y++) years.push(y);
      }
      const pct = (t) => (clamp((t - t0) / (t1 - t0), 0, 1) * 100).toFixed(3);
      // Years are labelled every 1, 2, 5, 10… so the labels never crowd (about 64 px each).
      const room = Math.max(1, Math.floor((drawer.clientWidth || 900) / 64));
      const every = [1, 2, 5, 10, 20, 25, 50].find((k) => years.length / k <= room) || 100;
      // Periods are thin bars on up to three rows under the ticks; moments are ticks.
      const rowsEnd = [];
      const marks = dated.map((e) => {
        const x = extent(e);
        if (!x.period) return `<i class="md-tick" data-mark="${esc(e.id)}" style="left:${pct(x.a + (x.b - x.a) / 2)}%;--lc:${evColor(e)}"></i>`;
        let row = rowsEnd.findIndex((end) => end <= x.a);
        if (row < 0) row = rowsEnd.length < 3 ? rowsEnd.length : 2;
        rowsEnd[row] = Math.max(rowsEnd[row] || 0, x.b);
        return `<i class="md-bar" data-mark="${esc(e.id)}" style="left:${pct(x.a)}%;width:${Math.max(0.4, pct(x.b) - pct(x.a)).toFixed(3)}%;top:${32 + row * 6}px;--lc:${evColor(e)}"></i>`;
      });
      drawer.innerHTML = `<div class="md-head"><h3>${flagOrText(g.place.cc)}<span>${esc(placeLabel(g.place))}</span></h3><span class="md-sub">${plural(evs.length, 'memory', 'memories')}${span ? ` · ${esc(span)}` : ''}</span><span class="sp"></span>
          <button type="button" class="link-btn" data-show-tl>Show on the timeline</button><button type="button" class="btn small" data-back>All places</button></div>
        ${dated.length > 1 ? `<div class="md-axis" data-axis title="Click to go to that time"><div class="md-band"></div><div class="md-line"></div>${years.map((y, i) => (i % every ? '' : `<span class="md-year" style="left:${pct(Date.UTC(y, 0, 1))}%">${y}</span>`)).join('')}${marks.join('')}</div>` : ''}
        <div class="md-row"><button type="button" class="md-arrow" data-strip="-1" aria-label="Earlier memories">‹</button><div class="md-strip">${evs.map(cardHtml).join('')}</div><button type="button" class="md-arrow" data-strip="1" aria-label="Later memories">›</button></div>`;
      strip = { g, t0, t1, el: $('.md-strip', drawer), band: $('.md-band', drawer), axis: $('.md-axis', drawer) };
      fitCards();
      strip.el.addEventListener('scroll', () => requestAnimationFrame(syncStrip), { passive: true });
      // A mouse wheel scrolls the row sideways.
      strip.el.addEventListener('wheel', (e) => {
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || !e.deltaY) return;
        e.preventDefault();
        strip.el.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 32 : 1);
      }, { passive: false });
      syncStrip();
    }
    // The band over the years of the cards in view, and whether the arrows can move.
    function syncStrip() {
      if (!strip || !strip.el.isConnected) return;
      const el = strip.el;
      // Where each card sits in the row, measured once per layout (not on every scroll frame).
      if (!strip.pos) strip.pos = $$('.md-card', el).map((c) => ({ id: c.dataset.ev, l: c.offsetLeft, r: c.offsetLeft + c.offsetWidth }));
      const lo = el.scrollLeft + 8;
      const hi = el.scrollLeft + el.clientWidth - 8;
      const evs = strip.pos.filter((c) => c.r > lo && c.l < hi).map((c) => eventById(c.id)).filter((e) => e && parseD(e.start));
      if (strip.band) {
        if (!evs.length) strip.band.hidden = true;
        else {
          const a = Math.min(...evs.map((e) => extent(e).a));
          const b = Math.max(...evs.map((e) => (isPeriod(e) ? extent(e).a + DAY : extent(e).b)));
          const l = clamp((a - strip.t0) / (strip.t1 - strip.t0), 0, 1);
          const r = clamp((b - strip.t0) / (strip.t1 - strip.t0), 0, 1);
          strip.band.hidden = false;
          strip.band.style.left = `${(l * 100).toFixed(3)}%`;
          strip.band.style.width = `calc(${(Math.max(0, r - l) * 100).toFixed(3)}% + 4px)`;
        }
      }
      const [prev, next] = $$('[data-strip]', drawer);
      // Nothing to scroll (a few memories): no arrows. They keep their room, so nothing moves.
      const fits = el.scrollWidth <= el.clientWidth + 1;
      for (const a of [prev, next]) if (a) a.style.visibility = fits ? 'hidden' : '';
      if (prev) prev.disabled = el.scrollLeft <= 1;
      if (next) next.disabled = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
    }
    // Cards share the row's width so a whole number of them fit (172 px or a little more each).
    function fitCards() {
      if (!strip || !strip.el.isConnected) return;
      const el = strip.el;
      const room = el.clientWidth - 6; // its padding
      const n = Math.max(1, Math.floor((room + 12) / (172 + 12)));
      el.style.setProperty('--cw', strip.g.evs.length > n ? `${Math.floor((room - 12 * (n - 1)) / n)}px` : '172px');
      strip.pos = null; // the cards moved: measured again on the next sync
    }
    // The memory a card or mark stands for lights up in both places.
    function hotMark(id) {
      if (!strip) return;
      $$('.md-axis .hot, .md-card.hot', drawer).forEach((x) => x.classList.remove('hot'));
      if (!id) return;
      $$(`[data-mark="${CSS.escape(id)}"], .md-card[data-ev="${CSS.escape(id)}"]`, drawer).forEach((x) => x.classList.add('hot'));
    }
    // Scrolls the row so this card sits in view (near the left, or centred), optionally marking it.
    function showCard(id, { mark = false, center = false } = {}) {
      if (!strip) return;
      const card = $(`.md-card[data-ev="${CSS.escape(id)}"]`, strip.el);
      if (!card) return;
      if (mark) {
        $$('.md-card.on', strip.el).forEach((x) => x.classList.remove('on'));
        card.classList.add('on');
      }
      const left = center ? card.offsetLeft - (strip.el.clientWidth - card.offsetWidth) / 2 : card.offsetLeft - 8;
      strip.el.scrollTo({ left: Math.max(0, left), behavior: center ? 'auto' : 'smooth' });
      requestAnimationFrame(syncStrip);
    }
    function drawDrawer() {
      if (!drawer) return;
      const g = groups.find((x) => x.key === selKey);
      if (g) drawStrip(g);
      else drawPlaces();
    }
    // The picked pin's callout: up to three cover photos fanned out, and the place with its count.
    function fillCallout() {
      if (!callout) return;
      const g = groups.find((x) => x.key === selKey);
      if (!g) {
        callout.hidden = true;
        callout.innerHTML = '';
        return;
      }
      const covers = g.evs.map((ev) => coverOf(ev) || videoStill(ev)).filter(Boolean).slice(-3);
      callout.innerHTML = `${covers.length ? `<span class="mc-photos n${covers.length}">${covers.map((p) => `<img src="${photoUrl(p.thumb)}" alt="" draggable="false">`).join('')}</span>` : ''}<span class="mc-label">${esc(placeLabel(g.place))} · ${g.evs.length}</span>`;
      callout.classList.toggle('bare', !covers.length);
      callout.hidden = false;
    }
    function placeCallout() {
      if (!callout || callout.hidden) return;
      const g = groups.find((x) => x.key === selKey);
      if (!g) return;
      const r = svg.getBoundingClientRect();
      const s = Math.min(r.width / view.w, r.height / view.h);
      const px = (r.width - view.w * s) / 2 + (g.X - view.x) * s;
      const py = (r.height - view.h * s) / 2 + (g.Y - view.y) * s;
      const pr = (4.5 + Math.sqrt(g.evs.length) * 2.2) * (view.w / MAP_W) * s;
      const off = px < 0 || py < 0 || px > r.width || py > r.height;
      callout.style.visibility = off ? 'hidden' : '';
      if (off) return;
      const w = callout.offsetWidth;
      const h = callout.offsetHeight;
      // Above the pin; below it when there is more room there. Always inside the map.
      const below = py - pr - 12 - h < 8 && r.height - py > py;
      const x = clamp(px - w / 2, 8, r.width - w - 8);
      callout.classList.toggle('below', below);
      callout.style.left = `${x}px`;
      callout.style.top = `${clamp(below ? py + pr + 12 : py - pr - 12 - h, 8, Math.max(8, r.height - h - 8))}px`;
      callout.style.setProperty('--tail', `${clamp(px - x, 14, w - 14)}px`);
    }
    const selectGroup = (key, zoom) => {
      selKey = key;
      const g = groups.find((x) => x.key === key);
      if (g && zoom) setView({ x: g.X - Math.min(view.w, 160) / 2, y: g.Y - (Math.min(view.w, 160) * MAP_H) / MAP_W / 2, w: Math.min(view.w, 160) });
      fillCallout();
      drawPins();
      drawDrawer();
    };
    regroup();
    drawDrawer();
    if (opts.focus) {
      const ev = eventById(opts.focus);
      const g = ev && groups.find((x) => x.evs.includes(ev));
      if (g) {
        selectGroup(g.key, true);
        showCard(ev.id, { mark: true, center: true });
      } else fitPins();
    } else if (picking) {
      const ev = eventById(opts.pick);
      const near = groups.length ? groups : [];
      if (ev && ev.place && ev.place.lat != null) {
        const [X, Y] = toMap(ev.place.lon, ev.place.lat);
        setView({ x: X - 80, y: Y - (80 * MAP_H) / MAP_W, w: 160 });
      } else fitPins(near, 700); // wide enough to find somewhere new
    } else fitPins();
    // The map's box changes with the window: keep the callout on its pin and the band on its cards.
    const resized = new ResizeObserver(() => {
      if (!root.isConnected) return resized.disconnect();
      placeCallout();
      fitCards();
      syncStrip();
    });
    resized.observe(svg);
    if (drawer) {
      drawer.addEventListener('pointerover', (e) => {
        const t = e.target.closest('.md-card, [data-mark]');
        hotMark(t ? t.dataset.ev || t.dataset.mark : null);
        if (t && t.dataset.mark) {
          const ev = eventById(t.dataset.mark);
          if (ev) tipText(`${ev.title || 'Untitled'} · ${whenText(ev)}`, e);
        }
      });
      drawer.addEventListener('pointerleave', () => {
        hotMark(null);
        hideTooltip();
      });
      drawer.addEventListener('pointerout', (e) => {
        if (e.target.closest('[data-mark]')) hideTooltip();
      });
      drawer.addEventListener('focusin', (e) => {
        // Only for the keyboard: a click already shows which card it was.
        const c = e.target.closest('.md-card');
        if (c && c.matches(':focus-visible')) hotMark(c.dataset.ev);
      });
      // ← → move between cards; Home and End go to the first and last.
      drawer.addEventListener('keydown', (e) => {
        const c = e.target.closest('.md-card');
        if (!c || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
        const all = $$('.md-card', drawer);
        const i = all.indexOf(c);
        const to = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : clamp(i + (e.key === 'ArrowRight' ? 1 : -1), 0, all.length - 1);
        e.preventDefault();
        all[to].focus({ preventScroll: true });
        all[to].scrollIntoView({ block: 'nearest', inline: 'nearest' });
      });
    }

    // Zoom with the wheel, move by dragging, click a pin (or, when picking, the spot).
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [X, Y] = svgPoint(e);
      zoomAround(X, Y, Math.exp(clamp(e.deltaY * (e.deltaMode === 1 ? 32 : 1), -240, 240) * 0.0022));
    }, { passive: false });
    let pan = null;
    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const [, , s] = svgPoint(e);
      // The pin under the pointer is noted now: with the pointer captured, the release is the map's.
      const down = e.target.closest('[data-pin]');
      pan = { x: e.clientX, y: e.clientY, v: { ...view }, s, moved: false, pin: down ? down.dataset.pin : null };
      svg.setPointerCapture(e.pointerId);
    });
    svg.addEventListener('pointermove', (e) => {
      if (pan) {
        const dx = e.clientX - pan.x;
        const dy = e.clientY - pan.y;
        if (Math.hypot(dx, dy) > 4) pan.moved = true;
        if (pan.moved) {
          svg.classList.add('panning');
          setView({ ...pan.v, x: pan.v.x - dx / pan.s, y: pan.v.y - dy / pan.s });
          hideTooltip();
        }
        return;
      }
      const pin = e.target.closest('[data-pin]');
      const g = pin && groups.find((x) => x.key === pin.dataset.pin);
      if (g) tipText([g.place.name, plural(g.evs.length, 'memory', 'memories'), ...g.evs.slice(0, 4).map((ev) => ev.title), g.evs.length > 4 ? `and ${g.evs.length - 4} more` : ''].filter(Boolean).join(' · '), e);
      else {
        const [X, Y] = svgPoint(e);
        const [lon, lat] = fromMap(X, Y);
        const ct = countryAt(lon, lat);
        if (ct) tipText(`${flagOf(ct.cc)} ${ct.name}`.trim(), e);
        else hideTooltip();
      }
    });
    svg.addEventListener('pointerleave', hideTooltip);
    svg.addEventListener('pointerup', async (e) => {
      const p = pan;
      pan = null;
      svg.classList.remove('panning');
      if (!p || p.moved) return;
      if (!picking) {
        if (p.pin) selectGroup(p.pin, false);
        return;
      }
      const [X, Y] = svgPoint(e);
      const [lon, lat] = fromMap(X, Y);
      const pl = await nearestPlace(lat, lon);
      picked = { X: X.toFixed(2), Y: Y.toFixed(2), place: pl };
      drawPins();
      const bar = $('.map-pickbar', root);
      bar.innerHTML = `<span>${flagOrText(pl.cc, '⌖')} <b>${esc(pl.name)}</b></span><span class="sp"></span><button type="button" class="btn" data-pick-cancel>Cancel</button><button type="button" class="btn primary" data-pick-use>Use this place</button>`;
      bar.hidden = false;
    });
    svg.addEventListener('dblclick', (e) => {
      const [X, Y] = svgPoint(e);
      zoomAround(X, Y, 0.5);
    });
    root.addEventListener('click', (e) => {
      const z = e.target.closest('[data-mz]');
      if (z) {
        const cx = view.x + view.w / 2;
        const cy = view.y + view.h / 2;
        if (z.dataset.mz === 'fit') fitPins();
        else zoomAround(cx, cy, z.dataset.mz === 'in' ? 0.6 : 1 / 0.6);
        return;
      }
      if (e.target.closest('[data-back]')) {
        // Back to the places, with the keyboard on the one you just left.
        const was = selKey;
        selectGroup(null, false);
        const chip = was && $(`.md-place[data-key="${CSS.escape(was)}"]`, drawer);
        if (chip) chip.focus();
        return;
      }
      const k = e.target.closest('[data-key]');
      if (k) {
        selectGroup(k.dataset.key, true);
        // From the keyboard (Enter or Space on a place), carry on into its cards.
        const first = e.detail === 0 && $('.md-card', drawer);
        if (first) first.focus({ preventScroll: true });
        return;
      }
      const arrow = e.target.closest('[data-strip]');
      if (arrow && strip) {
        strip.el.scrollBy({ left: Number(arrow.dataset.strip) * strip.el.clientWidth * 0.85, behavior: 'smooth' });
        return;
      }
      // A click on the year axis brings the first memory from that time into view.
      const axis = e.target.closest('[data-axis]');
      if (axis && strip) {
        const r = axis.getBoundingClientRect();
        const t = strip.t0 + clamp((e.clientX - r.left) / r.width, 0, 1) * (strip.t1 - strip.t0);
        const mark = e.target.closest('[data-mark]');
        const dated = strip.g.evs.filter((x) => parseD(x.start));
        const ev = mark ? eventById(mark.dataset.mark) : dated.find((x) => extent(x).b >= t) || dated[dated.length - 1];
        if (ev) showCard(ev.id, { mark: true });
        return;
      }
      if (e.target.closest('[data-show-tl]')) {
        const g = groups.find((x) => x.key === selKey);
        if (!g) return;
        const f = { type: 'place', id: g.key, name: placeLabel(g.place), cc: g.place.cc };
        // A layer, chapter or person picked above the map stays part of what is lit up.
        const scope = mapScopes().find((x) => JSON.stringify(x.sc) === JSON.stringify(sc));
        if (scope && Object.keys(sc).length) Object.assign(f, { within: sc, withinLabel: scope.label });
        closeModal();
        if (!(S.filter && S.filter.type === 'place' && S.filter.id === f.id && JSON.stringify(S.filter.within || null) === JSON.stringify(f.within || null))) setFilter(f);
        fitFiltered();
        return;
      }
      const evb = e.target.closest('[data-ev]');
      if (evb) {
        closeModal();
        focusEvent(evb.dataset.ev);
        return;
      }
      if (e.target.closest('[data-pick-cancel]')) {
        picked = null;
        $('.map-pickbar', root).hidden = true;
        drawPins();
      } else if (e.target.closest('[data-pick-use]') && picked) {
        const pl = picked.place;
        closeModal(true);
        if (opts.onPick) opts.onPick(pl);
      }
    });
    const scopeSel = $('.map-scope', root);
    if (scopeSel) {
      scopeSel.addEventListener('change', () => {
        sc = scopes[Number(scopeSel.value)].sc;
        regroup();
        // The picked place stays picked while it still has memories in the new choice.
        if (!groups.some((x) => x.key === selKey)) selKey = null;
        fillCallout();
        drawDrawer();
        fitPins();
      });
    }
    modalOnClose = onClose;
  }

  function dayRangeText(a, b) {
    const pa = parseD(a);
    const pb = parseD(b);
    if (a === b) return fmtD(a);
    if (pa.y === pb.y && pa.m === pb.m) return `${pa.d}–${pb.d} ${MONTHS[pa.m - 1]} ${pa.y}`;
    if (pa.y === pb.y) return `${pa.d} ${MONTHS[pa.m - 1]} – ${pb.d} ${MONTHS[pb.m - 1]} ${pa.y}`;
    return `${fmtD(a)} – ${fmtD(b)}`;
  }

  // ═══════════════════════════════════════════════════════════ adding a batch of photos to the timeline
  // Drop photos on the timeline (or ⋯ → Add photos): each lands on the day it was taken, and photos
  // taken close together become one memory.
  async function openPhotoImport(files, layerId) {
    if (Store.mode !== 'server') return toast('Photos need AllMyLife started with “Start AllMyLife.cmd”.');
    const imgs = files.filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name));
    if (!imgs.length) return toast('Those aren’t photos AllMyLife can use.');
    openModal(`<div class="ph-import"><div class="snap-head"><h2>Add photos to your timeline</h2><span class="sp"></span><button type="button" class="x" data-close aria-label="Close">×</button></div><div class="snap-loading">Reading when and where ${plural(imgs.length, 'photo was', 'photos were')} taken…</div></div>`, { wide: true });
    // Everything lives inside this element, so its listeners go away with the dialog.
    const card = $('.ph-import', modalCard);
    const items = [];
    for (const f of imgs) items.push({ file: f, meta: await readPhotoMeta(f), url: URL.createObjectURL(f) });
    if (!card.isConnected) return items.forEach((i) => URL.revokeObjectURL(i.url));
    for (const it of items) if (it.meta.lat != null) it.place = await nearestPlace(it.meta.lat, it.meta.lon);
    if (!card.isConnected) return items.forEach((i) => URL.revokeObjectURL(i.url));
    let layer = layerById(layerId) || layerById(S.lastLayerId) || S.data.layers.find((l) => l.name.toLowerCase() === 'events') || S.data.layers[0];
    let gap = 3;
    let groups = [];
    const titles = new Map();
    // A group of photos taken on the day of a memory you already have can go into that memory.
    // Only a memory on one exact day, or a short span (7 days at most) with exact days, is offered:
    // never a long period (a home), an ongoing one, an undated one, a year/month-only date or a country.
    // A locked memory is offered too: a lock only stops dragging.
    // A movie, series, song or game on its own only when the photos go to its layer: a day's photos
    // aren't about the film you saw that evening.
    const offerable = (ev) => {
      if (ev.solo && ev.layerId !== layer.id) return false;
      const s = parseD(ev.start);
      if (!s || !s.d || ev.ongoing) return false;
      const l = layerById(ev.layerId);
      if (!l || isCountryLayer(l)) return false;
      if (!ev.end) return true;
      const e = parseD(ev.end);
      return !!e && !!e.d && dEnd(ev.end) - dStart(ev.start) <= 7 * DAY;
    };
    const findMatch = (g) => {
      if (g.undated) return null;
      const days = [...new Set(g.items.map((i) => dStart(i.meta.date)))];
      const ga = dStart(g.first);
      const gb = dEnd(g.last);
      const gMid = (ga + gb) / 2;
      let best = null;
      let bestKey = null;
      for (const ev of S.data.events) {
        if (!offerable(ev)) continue;
        const a = dStart(ev.start);
        const b = dEnd(ev.end || ev.start);
        // A moment must be on the day of one of the photos; a short span must overlap the group's days.
        if (ev.end ? !(a < gb && b > ga) : !days.includes(a)) continue;
        // And every photo must fall inside the memory's days, give or take a day: a group that runs
        // for weeks (or "all in one memory") is never poured into a one-day memory.
        if (days.some((d) => d < a - DAY || d >= b + DAY)) continue;
        if (!days.some((d) => d >= a && d < b)) continue; // at least one photo on the memory's own days
        const near = Math.min(...days.map((d) => (d < a ? a - d : d >= b ? d - b + DAY : 0)));
        const key = [ev.layerId === layer.id ? 0 : 1, near, Math.abs((a + b) / 2 - gMid)];
        const better = !bestKey || key[0] < bestKey[0] || (key[0] === bestKey[0] && (key[1] < bestKey[1] || (key[1] === bestKey[1] && key[2] < bestKey[2])));
        if (better) {
          best = ev;
          bestKey = key;
        }
      }
      return best;
    };
    // Finds each group's memory again (after the grouping or the layer changed). A group keeps its
    // choice while its memory stays the same; a new match starts on "Add to".
    const rematch = () => {
      for (const g of groups) {
        const m = findMatch(g);
        if (!m || !g.match || m.id !== g.match.id) g.add = !!m;
        g.match = m;
      }
    };
    const regroup = () => {
      // A group made of exactly the same photos as before keeps its tick, its choice and its name.
      const was = new Map(groups.map((g, i) => [g.items.map((it) => it.url).join('|'), { inc: g.inc, add: g.add, match: g.match, title: titles.get(i) }]));
      titles.clear();
      const dated = items.filter((i) => i.meta.date).sort((a, b) => dStart(a.meta.date) - dStart(b.meta.date));
      groups = [];
      for (const it of dated) {
        const t = dStart(it.meta.date);
        const g = groups[groups.length - 1];
        if (g && t - g.lastT <= gap * DAY) {
          g.items.push(it);
          g.lastT = t;
          g.last = it.meta.date;
        } else groups.push({ items: [it], first: it.meta.date, last: it.meta.date, lastT: t, inc: true });
      }
      const undated = items.filter((i) => !i.meta.date);
      if (undated.length) groups.push({ items: undated, first: '', last: '', undated: true, inc: true });
      for (const g of groups) {
        const pl = g.items.find((i) => i.place);
        g.place = pl ? pl.place : null;
        const when = g.undated ? '' : g.first.slice(0, 7) === g.last.slice(0, 7) ? fmtD(g.first.slice(0, 7)) : `${fmtD(g.first.slice(0, 7))} – ${fmtD(g.last.slice(0, 7))}`;
        g.title = g.undated ? 'Photos without a date' : g.place ? `${g.place.name}, ${when}` : `Photos from ${g.first === g.last ? fmtD(g.first) : when}`;
      }
      groups.forEach((g, i) => {
        const w = was.get(g.items.map((it) => it.url).join('|'));
        if (!w) return;
        g.inc = w.inc;
        g.match = w.match;
        g.add = w.add;
        if (w.title != null) titles.set(i, w.title);
      });
      rematch();
    };
    const adding = (g) => g.inc && g.add && g.match;
    // The main button: "Add 4 memories, 1 photo to Our wedding", "Add 2 photos to Our wedding", "Add 3 memories".
    const goLabel = () => {
      const inc = groups.filter((g) => g.inc);
      const fresh = inc.filter((g) => !adding(g)).length;
      const into = inc.filter(adding);
      const targets = new Set(into.map((g) => g.match.id));
      const photos = into.reduce((n, g) => n + g.items.length, 0);
      const parts = [];
      if (fresh || !into.length) parts.push(plural(fresh, 'memory', 'memories'));
      if (into.length) parts.push(`${plural(photos, 'photo', 'photos')} to ${targets.size === 1 ? shortName(into[0].match.title || 'Untitled') : `${targets.size} memories`}`);
      return `Add ${parts.join(', ')}`;
    };
    const draw = (focusSel) => {
      const rows = groups
        .map((g, i) => {
          const thumbs = g.items.slice(0, 6).map((it) => `<img src="${it.url}" alt="" loading="lazy" decoding="async">`).join('');
          const more = g.items.length > 6 ? `<span class="more">+${g.items.length - 6}</span>` : '';
          const when = g.undated ? 'They’ll wait in Unplaced until you give them a date' : dayRangeText(g.first, g.last);
          const same = g.match && !g.match.end ? 'same day as a memory you already have' : g.match ? 'close to a memory you already have' : '';
          const sub = [when, plural(g.items.length, 'photo', 'photos'), g.place ? g.place.name : '', same].filter(Boolean).join(' · ');
          const into = g.match && g.add;
          const name = into
            ? `<b class="ph-fixed" title="These photos go into this memory">${esc(g.match.title || 'Untitled')}</b>`
            : `<input type="text" data-title maxlength="200" value="${esc(titles.get(i) ?? g.title)}" aria-label="Name of the new memory"><button type="button" class="ph-pencil" data-pencil title="Rename" aria-label="Rename">${ICON.pencil}</button>`;
          const choice = g.match
            ? `<div class="seg ph-choice" role="radiogroup" aria-label="${esc(`Where the ${plural(g.items.length, 'photo', 'photos')} from ${dayRangeText(g.first, g.last)} go`)}">
                <button type="button" role="radio" data-choice="add" aria-checked="${into}" tabindex="${into ? 0 : -1}" class="${into ? 'on' : ''}" title="${esc(g.match.title || 'Untitled')}">Add to “${esc(shortName(g.match.title || 'Untitled'))}”</button><button type="button" role="radio" data-choice="new" aria-checked="${!into}" tabindex="${into ? -1 : 0}" class="${into ? '' : 'on'}">New memory</button>
              </div>`
            : '';
          return `<div class="ph-group${g.inc ? '' : ' off'}" data-g="${i}">
            <label class="check" title="Add this one"><input type="checkbox" data-inc${g.inc ? ' checked' : ''}></label>
            <div class="ph-thumbs">${thumbs}${more}</div>
            <div class="ph-info"><div class="ph-name">${name}</div><span class="ph-sub">${esc(sub)}</span></div>
            ${choice}
          </div>`;
        })
        .join('');
      const n = groups.filter((g) => g.inc).length;
      card.innerHTML = `<div class="snap-head"><h2>Add photos to your timeline</h2><span class="sp"></span><button type="button" class="x" data-close aria-label="Close">×</button></div>
        <p class="hint">AllMyLife read the day each photo was taken${items.some((i) => i.place) ? ' and where' : ''}. Photos taken close together become one memory — rename them now, or later.${groups.some((g) => g.match) ? ' Photos from a day you already wrote about can go into that memory.' : ''}</p>
        <div class="row2">
          <label class="field grow"><span>Put them on</span><select data-layer>${S.data.layers.map((l) => `<option value="${l.id}"${l === layer ? ' selected' : ''}>${esc(l.icon ? `${l.icon}  ${l.name}` : l.name)}</option>`).join('')}</select></label>
          <label class="field grow"><span>Photos belong together when taken within</span><select data-gap>${[[0, 'the same day'], [3, '3 days of each other'], [10, '10 days of each other'], [100000, '— put them all in one memory']].map(([v, t]) => `<option value="${v}"${v === gap ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        </div>
        <div class="ph-groups">${rows}</div>
        <div class="modal-actions"><span class="hint" data-status></span><span class="sp"></span><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn primary" data-go${n ? '' : ' disabled'}>${esc(goLabel())}</button></div>`;
      $$('[data-close]', card).forEach((b) => b.addEventListener('click', () => closeModal()));
      const f = focusSel && $(focusSel, card);
      if (f) f.focus();
    };
    regroup();
    draw();
    modalOnClose = () => items.forEach((i) => URL.revokeObjectURL(i.url));
    const choose = (b) => {
      const i = Number(b.closest('[data-g]').dataset.g);
      groups[i].add = b.dataset.choice === 'add';
      draw(`[data-g="${i}"] [data-choice="${b.dataset.choice}"]`);
    };
    card.addEventListener('change', (e) => {
      if (e.target.matches('[data-layer]')) {
        layer = layerById(e.target.value) || layer;
        rematch();
        draw('[data-layer]');
      } else if (e.target.matches('[data-gap]')) {
        gap = Number(e.target.value);
        regroup();
        draw('[data-gap]');
      } else if (e.target.matches('[data-inc]')) {
        const i = Number(e.target.closest('[data-g]').dataset.g);
        groups[i].inc = e.target.checked;
        draw(`[data-g="${i}"] [data-inc]`);
      }
    });
    card.addEventListener('input', (e) => {
      if (e.target.matches('[data-title]')) titles.set(Number(e.target.closest('[data-g]').dataset.g), e.target.value);
    });
    // The two-button choice is one radio group: arrows move and pick.
    card.addEventListener('keydown', (e) => {
      const b = e.target.closest && e.target.closest('[data-choice]');
      if (!b || e.ctrlKey || e.metaKey || e.altKey || !/^Arrow(Left|Right|Up|Down)$/.test(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      const other = $(`[data-choice="${b.dataset.choice === 'add' ? 'new' : 'add'}"]`, b.parentElement);
      if (other) choose(other);
    });
    card.addEventListener('click', async (e) => {
      const pen = e.target.closest('[data-pencil]');
      if (pen) {
        const inp = $('[data-title]', pen.parentElement);
        if (inp) {
          inp.focus();
          inp.select();
        }
        return;
      }
      const ch = e.target.closest('[data-choice]');
      if (ch) return choose(ch);
      if (!e.target.closest('[data-go]')) return;
      const todo = groups.map((g, i) => ({ g, into: adding(g) ? g.match.id : null, title: (titles.get(i) ?? g.title).trim() || g.title })).filter((x) => x.g.inc);
      const total = todo.reduce((n, x) => n + x.g.items.length, 0);
      $$('button, input, select', card).forEach((el) => (el.disabled = true));
      modal.dataset.locked = '1'; // Esc and the backdrop can't close it halfway through
      S.importing++;
      const status = $('[data-status]', card);
      let done = 0;
      let failed = 0;
      const made = [];
      const added = []; // { into, photos, g, title }: photos for a memory you already have
      try {
        for (const { g, into, title } of todo) {
          const photos = [];
          for (const it of g.items) {
            status.textContent = `Adding photo ${++done} of ${total}…`;
            try {
              photos.push(withTime(await uploadPhoto(it.file), it.meta));
            } catch {
              failed++;
            }
          }
          if (!photos.length) continue;
          if (into) {
            added.push({ into, photos, g, title });
            continue;
          }
          made.push(newFromGroup(g, title, photos));
        }
      } finally {
        S.importing--; // only this import's hold: a Facebook import may be running too
      }
      if (card.isConnected) closeModal();
      if (!made.length && !added.length) return toast('No photos could be added.');
      // The layer may have been deleted (in another window) while the photos were uploading.
      const target = layerById(layer.id) || S.data.layers[0];
      // A memory chosen for "Add to" may have been deleted (in another window) too: then the photos make a new one.
      const grew = new Map(); // memory → photos added to it
      for (const a of added) {
        const ev = S.data.events.find((x) => x.id === a.into);
        if (!ev) {
          made.push(newFromGroup(a.g, a.title, a.photos));
          continue;
        }
        ev.photos = [...(Array.isArray(ev.photos) ? ev.photos : []), ...a.photos];
        if (!ev.solo && !ev.noCover && !(ev.cover && ev.photos.some((p) => p.id === ev.cover))) ev.cover = ev.photos[0].id;
        ev.updatedAt = nowIso();
        grew.set(ev, (grew.get(ev) || 0) + a.photos.length);
      }
      for (const m of made) m.layerId = target.id;
      S.data.events.push(...made);
      if (made.length) target.hidden = false;
      // A memory that got photos is shown too, here, so the whole import stays one undo step.
      for (const ev of grew.keys()) {
        const l = layerById(ev.layerId);
        if (l) l.hidden = false;
      }
      const intoN = [...grew.values()].reduce((n, x) => n + x, 0);
      const newN = made.reduce((n, m) => n + m.photos.length, 0);
      const parts = [];
      if (made.length) parts.push(`${plural(made.length, 'memory', 'memories')} with ${plural(newN, 'photo', 'photos')}`);
      if (grew.size) parts.push(`${plural(intoN, 'photo', 'photos')} to ${grew.size === 1 ? `“${shortName([...grew.keys()][0].title || 'Untitled')}”` : `${grew.size} memories`}`);
      commit(made.length && !grew.size ? `Add ${plural(made.length, 'memory', 'memories')} from photos` : `Add ${parts.join(', ')}`);
      const msg = `Added ${parts.join(' and ')}${failed ? ` (${failed} couldn’t be read)` : ''}`;
      const placed = [...made.filter((m) => m.start), ...grew.keys()];
      toast(msg, placed.length ? { label: 'Show me', fn: () => (placed.length === 1 ? focusEvent(placed[0].id) : setMulti(placed.map((m) => m.id))) } : null);
      if (placed.length > 1) {
        const a = Math.min(...placed.map((m) => extent(m).a));
        const b = Math.max(...placed.map((m) => extent(m).b));
        const pad = (b - a) * 0.1 + 30 * DAY;
        animateTo({ start: a - pad, end: b + pad });
      } else if (placed.length === 1) focusEvent(placed[0].id);
    });
    function newFromGroup(g, title, photos) {
      const span = !g.undated && g.first !== g.last;
      return {
        id: uid(),
        layerId: layer.id,
        title,
        start: g.undated ? '' : g.first,
        end: span ? g.last : '',
        ongoing: false,
        approx: false,
        colorId: null,
        hex: null,
        notes: '',
        photos,
        cover: photos[0].id,
        links: [],
        people: [],
        tags: [],
        related: [],
        place: g.place ? { ...g.place } : null,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
    }
  }
  // Drop photos straight onto the timeline.
  lanesWrap.addEventListener('dragover', (e) => {
    if (!Array.from(e.dataTransfer.types).includes('Files') || !pop.hidden) return;
    e.preventDefault();
    lanesWrap.classList.add('drop-photos');
  });
  lanesWrap.addEventListener('dragleave', (e) => {
    if (!lanesWrap.contains(e.relatedTarget)) lanesWrap.classList.remove('drop-photos');
  });
  lanesWrap.addEventListener('drop', (e) => {
    if (!Array.from(e.dataTransfer.types).includes('Files') || !pop.hidden) return;
    e.preventDefault();
    lanesWrap.classList.remove('drop-photos');
    const ln = S.layout && laneAtY(e.clientY - lanesSvg.getBoundingClientRect().top);
    openPhotoImport(Array.from(e.dataTransfer.files || []), ln && ln.layer.id);
  });

  // Uploads photos and videos one after the other. photo(p, meta) and video(v) take each one as it is
  // stored (a throw says why it can't go in), done() follows every file. Closing the app waits for the whole
  // batch, the photo facts read between uploads too. Returns how many files it tried.
  async function uploadPictures(files, { photo, video, start = () => {}, done = () => {} }) {
    const imgs = files.filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name));
    const vids = files.filter((f) => !imgs.includes(f) && (/^video\//.test(f.type) || /\.(mp4|m4v|webm)$/i.test(f.name)));
    const n = imgs.length + vids.length;
    if (!n) return 0;
    S.uploads++;
    start(n);
    try {
      for (const f of [...imgs, ...vids]) {
        try {
          if (imgs.includes(f)) {
            const m = await readPhotoMeta(f);
            photo(withTime(await uploadPhoto(f), m), m);
          } else video(await uploadVideo(f));
        } catch (err) {
          toast(`Couldn’t add “${f.name}”: ${err.message}`);
        } finally {
          done();
        }
      }
    } finally {
      S.uploads--;
    }
    return n;
  }
  // Puts pictures that finished uploading into a memory as it is now: its form may have closed, or an Undo
  // may have changed it, meanwhile. One Undo step. Returns how many went in.
  function addUploaded(id, photos, videos) {
    const ev = eventById(id);
    if (!ev) return 0;
    const have = new Set([...(ev.photos || []), ...(ev.videos || [])].map((x) => x.id));
    const ph = photos.filter((p) => !have.has(p.id));
    const fresh = videos.filter((v) => !have.has(v.id));
    const vs = fresh.slice(0, Math.max(0, DAY_VIDEOS - (ev.videos || []).length));
    if (vs.length < fresh.length) toast(`${plural(fresh.length - vs.length, 'video', 'videos')} didn’t fit: a memory holds at most ${fmtInt(DAY_VIDEOS)} videos`);
    const n = ph.length + vs.length;
    if (!n) return 0;
    if (ph.length) ev.photos = [...(ev.photos || []), ...ph];
    if (vs.length) ev.videos = [...(ev.videos || []), ...vs];
    ev.updatedAt = nowIso();
    commit(`Add ${picturesText(ph.length, vs.length)} to “${shortName(ev.title)}”`);
    return n;
  }
  const picturesText = (np, nv) => [np ? plural(np, 'photo', 'photos') : '', nv ? plural(nv, 'video', 'videos') : ''].filter(Boolean).join(' and ');

  // The "Photos and videos" grid of the memory form and of a movie's, series', song's or game's short form:
  // add (the + tile, drop on the form, paste), remove, ★ and see large.
  // o: get() and set({ photos, videos, cover }), stars() (★ shown at all), starred() (the marked photo's id),
  // unstar (★ again takes the mark off), hint(), videoCount(), holder(), title(), save({ photos, videos }) with
  // what a finished upload brought (nothing for other changes), added(meta) with a photo's facts.
  const PHOTO_GRID = `<div class="photo-grid" data-photos></div><p class="photo-hint" data-photo-hint hidden></p>
        <input type="file" accept="image/*,video/mp4,video/webm,.mp4,.m4v,.webm" multiple hidden data-file>`;
  function photoGrid(form, o) {
    const canStore = Store.mode === 'server';
    const grid = $('[data-photos]', form);
    const fileIn = $('[data-file]', form);
    let uploading = 0;
    const isOpen = () => !pop.hidden && pop.contains(form);
    function render() {
      const { photos, videos } = o.get();
      const star = o.stars() ? o.starred() : null;
      grid.innerHTML =
        photos
          .map((p) => {
            const on = p.id === star;
            const what = !on ? 'Use as the timeline thumbnail' : o.unstar && o.unstar() ? 'This is the timeline thumbnail. Click to stop using it' : 'This is the timeline thumbnail';
            return `<div class="ph${on ? ' is-cover' : ''}" data-id="${p.id}">
            <img src="${photoUrl(p.thumb)}" alt="" data-view title="See it large">
            ${o.stars() ? `<button type="button" class="ph-star" data-cover aria-pressed="${on}" aria-label="${what}" title="${what}">★</button>` : ''}
            <button type="button" class="ph-x" data-remove title="Remove this photo" aria-label="Remove this photo">×</button>
          </div>`;
          })
          .join('') +
        videos
          .map(
            (v) => `<div class="ph vid" data-id="${v.id}" data-video>
            ${v.poster ? `<img src="${photoUrl(v.poster)}" alt="">` : ''}<span class="ph-play" aria-hidden="true">${DS_IC.play}</span>${clipLength(v.dur) ? `<span class="ph-len">${clipLength(v.dur)}</span>` : ''}
            <button type="button" class="ph-x" data-remove title="Remove this video" aria-label="Remove this video">×</button>
          </div>`
          )
          .join('') +
        '<div class="ph loading"><span class="spin"></span></div>'.repeat(uploading) +
        (canStore
          ? `<button type="button" class="ph add" data-add aria-label="Add photos or videos" title="Add photos or videos">${ICON.plus}</button>`
          : '<p class="hint">Photos and videos need AllMyLife to be started with <b>Start AllMyLife.cmd</b>.</p>');
      const hint = $('[data-photo-hint]', form);
      hint.textContent = o.hint();
      hint.hidden = !hint.textContent;
      if (isOpen()) positionPopover();
    }
    const change = (next) => {
      o.set(next);
      render();
      o.save();
    };
    grid.addEventListener('click', (e) => {
      if (e.target.closest('[data-add]')) {
        fileIn.click();
        return;
      }
      const tile = e.target.closest('[data-id]');
      if (!tile) return;
      const id = tile.dataset.id;
      const { photos, videos, cover } = o.get();
      const remove = e.target.closest('[data-remove]');
      if (tile.hasAttribute('data-video')) {
        if (remove) change({ videos: videos.filter((v) => v.id !== id) });
      } else if (remove) change({ photos: photos.filter((p) => p.id !== id), cover: cover === id ? null : cover });
      else if (e.target.closest('[data-cover]')) change({ cover: o.unstar && o.unstar() && o.starred() === id ? null : id });
      else if (e.target.closest('[data-view]')) openLightbox({ title: o.title() || 'Photo', photos }, id);
    });
    fileIn.addEventListener('change', () => {
      const files = Array.from(fileIn.files || []);
      fileIn.value = '';
      addFiles(files);
    });
    async function addFiles(files) {
      if (!canStore) {
        toast('Photos and videos need AllMyLife started with “Start AllMyLife.cmd”.');
        return;
      }
      let meta = null;
      const got = { photos: [], videos: [] };
      const n = await uploadPictures(files, {
        start: (count) => {
          uploading += count;
          render();
        },
        photo: (p, m) => {
          o.set({ photos: [...o.get().photos, p] });
          got.photos.push(p);
          if (!meta && (m.date || m.lat != null)) meta = m;
        },
        video: (v) => {
          const { videos } = o.get();
          if (videos.some((x) => x.id === v.id)) return; // the same video twice: once is enough
          if (o.videoCount() >= DAY_VIDEOS) throw new Error(`${o.holder()} holds at most ${DAY_VIDEOS} videos`);
          o.set({ videos: [...videos, v] });
          got.videos.push(v);
        },
        done: () => {
          uploading--;
          render();
        },
      });
      if (!n) return;
      o.save(got);
      if (meta && o.added && isOpen()) o.added(meta);
    }
    form.addEventListener('dragover', (e) => {
      if (Array.from(e.dataTransfer.types).includes('Files')) {
        e.preventDefault();
        form.classList.add('drop');
      }
    });
    form.addEventListener('dragleave', (e) => {
      if (!form.contains(e.relatedTarget)) form.classList.remove('drop');
    });
    form.addEventListener('drop', (e) => {
      e.preventDefault();
      form.classList.remove('drop');
      if (o.ready && !o.ready()) return;
      addFiles(Array.from(e.dataTransfer.files || []));
    });
    form.addEventListener('paste', (e) => {
      const files = Array.from((e.clipboardData && e.clipboardData.files) || []).filter((f) => f.type.startsWith('image/'));
      if (files.length) {
        e.preventDefault();
        if (o.ready && !o.ready()) return;
        addFiles(files);
      }
    });
    return { render };
  }

  // ═══════════════════════════════════════════════════════════ form pieces
  // today: a Today button after the boxes, which fills them with today's date; 'release': a Release date button
  // instead (a game on its own), which its form fills in (openItemForm); 'both': the two (a movie or series).
  // yearHint (the memory form's When): the Year box says it's optional, and its tooltip says why.
  function dateInputs(pre, p, today = false, yearHint = '') {
    let html = `<input name="${pre}y" class="yr" type="number" inputmode="numeric" min="1800" max="2200" placeholder="${yearHint ? 'Year (optional)' : 'Year'}" aria-label="Year"${yearHint ? ` title="${esc(yearHint)}"` : ''} value="${p ? p.y : ''}">`;
    html += `<select name="${pre}m" aria-label="Month"><option value="">Month</option>${MONTHS.map((m, i) => `<option value="${i + 1}"${p && p.m === i + 1 ? ' selected' : ''}>${m}</option>`).join('')}</select>`;
    let days = '';
    for (let d = 1; d <= 31; d++) days += `<option value="${d}"${p && p.d === d ? ' selected' : ''}>${d}</option>`;
    html += `<select name="${pre}d" aria-label="Day"><option value="">Day</option>${days}</select>`;
    if (today && today !== 'release') html += `<button type="button" class="btn small date-today" data-today="${pre}" title="Use today's date">Today</button>`;
    if (today === 'release' || today === 'both') html += '<button type="button" class="btn small date-today" data-release>Release date</button>';
    return html;
  }
  // Fills a date row as if picked by hand, so the form saves it. p: { y, m, d }; 0 for a month or day not known.
  function fillDate(root, pre, p) {
    const d = $(`[name="${pre}d"]`, root);
    $(`[name="${pre}y"]`, root).value = p.y;
    $(`[name="${pre}m"]`, root).value = p.m || '';
    d.disabled = !p.m;
    d.value = (p.m && p.d) || '';
    d.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const todayParts = () => {
    const t = new Date();
    return { y: t.getFullYear(), m: t.getMonth() + 1, d: t.getDate() };
  };
  function wireDateRow(root, pre) {
    const m = $(`[name="${pre}m"]`, root);
    const d = $(`[name="${pre}d"]`, root);
    if (!m || !d) return;
    const sync = () => {
      d.disabled = !m.value || m.disabled;
      if (!m.value) d.value = '';
    };
    m.addEventListener('change', sync);
    sync();
    const t = $(`[data-today="${pre}"]`, root);
    if (t) t.addEventListener('click', () => fillDate(root, pre, todayParts()));
  }
  function readDate(root, pre) {
    const y = parseInt($(`[name="${pre}y"]`, root).value, 10) || 0;
    const m = parseInt($(`[name="${pre}m"]`, root).value, 10) || 0;
    let d = parseInt($(`[name="${pre}d"]`, root).value, 10) || 0;
    if (!y) return { s: '' };
    if (y < 1800 || y > 2200) return { err: 'Years need to be between 1800 and 2200.' };
    if (m && d) d = Math.min(d, new Date(Date.UTC(y, m, 0)).getUTCDate());
    return { s: buildD(y, m, m ? d : 0) };
  }

  function swatchPicker(cur) {
    const lc = cur.toLowerCase();
    const custom = !SWATCHES.includes(lc);
    return `<input type="hidden" name="color" value="${cur}"><div class="swatch-grid">${SWATCHES.map(
      (c) => `<button type="button" class="sw${c === lc ? ' on' : ''}" data-sw="${c}" style="background:${c}" aria-label="Color ${c}"></button>`
    ).join('')}<label class="sw custom${custom ? ' on' : ''}" title="Pick any color"${custom ? ` style="background:${cur}"` : ''}><input type="color" value="${cur}" data-swcustom aria-label="Custom color"></label></div>`;
  }
  function wireSwatches(root, onChange) {
    const hid = $('[name="color"]', root);
    const mark = (el) => $$('.sw', root).forEach((s) => s.classList.toggle('on', s === el));
    $$('[data-sw]', root).forEach((b) =>
      b.addEventListener('click', () => {
        hid.value = b.dataset.sw;
        mark(b);
        onChange();
      })
    );
    const ci = $('[data-swcustom]', root);
    if (ci) {
      ci.addEventListener('input', () => {
        hid.value = ci.value;
        ci.parentElement.style.background = ci.value;
        mark(ci.parentElement);
        onChange();
      });
    }
  }

  // A box of removable chips with a text field that suggests as you type.
  const chipBox = (name, placeholder) =>
    `<div class="chip-input" data-chips="${name}"><span class="chips-list"></span><input type="text" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" autocomplete="off"><div class="chip-sug" hidden></div></div>`;
  function chipField(el, cfg) {
    const list = $('.chips-list', el);
    const inp = $('input', el);
    const sug = $('.chip-sug', el);
    let opts = [];
    let hi = 0;
    const draw = () => {
      list.innerHTML = cfg
        .values()
        .map((v) => `<span class="chip-tag">${v.dot ? `<i style="background:${v.dot}"></i>` : ''}${esc(v.label)}<button type="button" data-rm="${esc(v.key)}" aria-label="Remove ${esc(v.label)}">×</button></span>`)
        .join('');
      if (!pop.hidden) positionPopover();
    };
    const showSug = () => {
      opts = cfg.options(inp.value.trim());
      hi = 0;
      sug.innerHTML = opts.map((o, i) => `<button type="button" data-i="${i}" class="${i === hi ? 'hi' : ''}${o.create ? ' new' : ''}"><span>${esc(o.label)}</span>${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</button>`).join('');
      sug.hidden = !opts.length || document.activeElement !== inp;
    };
    const mark = () => $$('button', sug).forEach((b, i) => b.classList.toggle('hi', i === hi));
    function pick(o) {
      if (!o) return;
      cfg.add(o);
      inp.value = '';
      draw();
      showSug();
    }
    inp.addEventListener('input', showSug);
    inp.addEventListener('focus', showSug);
    inp.addEventListener('blur', () => setTimeout(() => (sug.hidden = true), 150));
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || (e.key === ',' && inp.value.trim())) {
        e.preventDefault();
        e.stopPropagation();
        pick(opts[hi]);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!opts.length) return;
        e.preventDefault();
        hi = (hi + (e.key === 'ArrowDown' ? 1 : opts.length - 1)) % opts.length;
        mark();
      } else if (e.key === 'Backspace' && !inp.value) {
        const vals = cfg.values();
        if (vals.length) {
          cfg.remove(vals[vals.length - 1].key);
          draw();
        }
      }
    });
    sug.addEventListener('pointerdown', (e) => e.preventDefault()); // keep typing focus
    sug.addEventListener('click', (e) => {
      const b = e.target.closest('[data-i]');
      if (b) pick(opts[Number(b.dataset.i)]);
    });
    list.addEventListener('click', (e) => {
      const b = e.target.closest('[data-rm]');
      if (!b) return;
      cfg.remove(b.dataset.rm);
      draw();
    });
    el.addEventListener('click', (e) => {
      if (e.target === el || e.target === list) inp.focus();
    });
    draw();
  }

  function showFormErr(form, msg) {
    const p = $('.form-err', form);
    if (!p) return;
    p.textContent = msg || '';
    p.hidden = !msg;
    if (!pop.hidden && pop.contains(form)) positionPopover();
  }

  // ═══════════════════════════════════════════════════════════ memory form (saves as you type)
  function openEventForm(ev, preset = {}, anchor = null) {
    // A movie, series, song or game on its own, or a new one on its kind's layer: the short form.
    const solo = ev && !preset.post && !preset.details ? soloOf(ev) : null;
    if (solo) return openItemForm(solo.kind, ev, preset, anchor);
    const holds = !ev && preset.layerId && (layerById(preset.layerId) || {}).holds;
    if (holds && ITEM_KINDS[holds] && (holds === 'song' ? songsOn() : titlesOn())) return openItemForm(holds, null, preset, anchor);
    const isNew = !ev;
    // Details only (from the day sheet): one post of an imported day (preset.post, its id), or a whole
    // photos day (preset.details). The form then holds its pictures and the "More details" fields
    // only: an imported day's words, title and date come from the backup.
    // An imported day's date and words come from the backup: Edit opens its pictures and details.
    if (ev && !preset.post && !preset.details && isSheetDay(ev)) preset = { ...preset, details: true };
    // let: Edit post moves the post to another day when it gains its first or loses its last picture.
    let dp = ev && preset.post ? postsOf(ev).find((p) => p.id === preset.post) || null : null;
    if (ev && preset.post && !dp) return;
    const detailsOnly = !!(ev && (dp || preset.details));
    const src = dp || ev; // where the details are read from and written to
    if (!S.data.layers.length) {
      toast('Add a layer first.');
      return;
    }
    // During the tour's first step a new memory opens on the Events layer as a moment.
    if (isNew && tourWantsForm(preset)) {
      const tl = tourLayer();
      if (tl) {
        preset = { ...preset, layerId: tl.id, kind: 'moment' };
        if (!anchor) anchor = tourAnchor();
      }
    }
    // Add memory always starts on the same layer (Events, else the first visible layer that isn't Country),
    // so the Layer box never holds a surprise; a click on a layer row presets that row instead.
    let layerId = (ev && ev.layerId) || preset.layerId || (isNew ? (tourLayer() || {}).id : S.lastLayerId);
    if (!layerById(layerId)) layerId = (visibleLayers()[0] || S.data.layers[0]).id;
    // Countries are added by clicking the Country layer itself, not with Add memory.
    const otherLayers = S.data.layers.filter((l) => !isCountryLayer(l));
    if (isNew && !preset.layerId && isCountryLayer(layerById(layerId)) && otherLayers.length) layerId = (visibleLayers().find((l) => !isCountryLayer(l)) || otherLayers[0]).id;
    const layer = layerById(layerId);
    const countryMode = !detailsOnly && isCountryLayer(layer);
    const start = ev ? parseD(ev.start) : preset.start ? parseD(preset.start) : preset.t != null ? parseD(msToD(preset.t, clickPrecision())) : null;
    const end = ev && ev.end ? parseD(ev.end) : !ev && preset.end && preset.start ? parseD(preset.end) : null;
    // Add memory (no preset layer) always starts as a moment; a layer row starts as that layer's kind.
    const period = ev ? isPeriod(ev) : preset.kind ? preset.kind === 'period' : preset.layerId ? layer.kind === 'period' : false;
    // A post isn't drawn on the timeline by itself, so it takes a color code but no fill color.
    const sel = src && src.hex && !dp ? `x:${src.hex}` : src && src.colorId && colorById(src.colorId) ? `c:${src.colorId}` : 'layer';
    const customHex = src && src.hex && !dp ? src.hex : '#7d8796';

    let target = ev || null; // the saved memory — created as soon as it has a title
    const pick = (ids, list) => (ids || []).map((id) => (list || []).find((x) => x.id === id)).filter(Boolean);
    // preset.photos / preset.videos: a new memory made from pictures picked in Your photos.
    let photos = (dp ? pick(dp.photos, ev.photos) : ev ? ev.photos : preset.photos || []).map((p) => ({ ...p }));
    let videos = (dp ? pick(dp.videos, ev.videos) : ev ? ev.videos || [] : (preset.videos || []).slice(0, DAY_VIDEOS)).map((v) => ({ ...v }));
    let cover = ev ? ev.cover : null;
    const links = ((src && src.links) || []).map((l) => ({ ...l }));
    const people = src ? [...(src.people || [])] : preset.people ? [...preset.people] : [];
    const tags = src ? [...(src.tags || [])] : [];
    // A day's own links plus those pointing at it (its posts' own links stay on the posts).
    const related = dp ? [...(dp.related || [])] : ev ? [...new Set([...(ev.related || []), ...S.data.events.filter((x) => x !== ev && evRelatedIds(x).includes(ev.id)).map((x) => x.id)])].filter((id) => eventById(id)) : [];
    let place = src && src.place ? { ...src.place } : preset.place ? { ...preset.place } : null;
    // Songs (not on a single post): ids in the top-level list. A song found for the first time waits in
    // `pendingSongs` and joins the timeline with the change that saves it.
    const songsHere = !dp && songsOn();
    const songIds = songsHere && src ? (src.songs || []).filter((id) => songById(id)) : [];
    const pendingSongs = new Map();
    const formSong = (id) => songById(id) || pendingSongs.get(id) || null;
    let songsUi = null;
    // Movies, series and games: the same way as songs.
    const titlesHere = !dp && titlesOn();
    const titleIds = titlesHere && src ? (src.titles || []).filter((id) => titleById(id)) : [];
    const pendingTitles = new Map();
    const formTitle = (id) => titleById(id) || pendingTitles.get(id) || null;
    let titlesUi = null;
    let lastErr = '';
    let applyTimer = 0;
    let discarded = false; // Discard was pressed: an upload that finishes later saves nothing
    const histGroup = `memory:${uid()}`; // everything changed in this form is one Undo step

    // The extra details (Ali chose "refined B", 15 Dec 2026, docs/mockups/memory-form/plan.md): those that
    // hold something show as fields, in this order; each empty one is a "+ Place"-style chip after them,
    // which shows its field (and stays shown for this form). A country's place is the country itself.
    const EXTRAS = [
      ['place', 'Place', 'Add a place'],
      ['people', 'People', 'Add people'],
      ['tags', 'Tags', 'Add tags'],
      ['links', 'Link', 'Add a link'],
      ['related', 'Linked memory', 'Add a linked memory'],
    ].filter(([k]) => !(k === 'place' && countryMode));
    const extraHas = { place: !!(place && place.name), people: people.length > 0, tags: tags.length > 0, links: links.length > 0, related: related.length > 0 };
    const extraShown = new Set(EXTRAS.map(([k]) => k).filter((k) => extraHas[k]));
    const extraAttr = (k) => ` data-extra="${k}"${extraShown.has(k) ? '' : ' hidden'}`;
    // The Color button's face: the code's dot and name, an empty ring for None, or the own fill color.
    const colorFace = (v) => {
      const c = v.startsWith('c:') ? colorById(v.slice(2)) : null;
      if (c) return `<i class="cdot" style="background:${c.hex}"></i><span>${esc(c.name)}</span>`;
      if (v.startsWith('x:')) return `<i class="cdot" style="background:${v.slice(2)}"></i><span>Own color</span>`;
      return '<i class="cdot none"></i><span>None</span>';
    };
    const colorName = (v) => (v.startsWith('c:') && colorById(v.slice(2)) ? colorById(v.slice(2)).name : v.startsWith('x:') ? 'Own color' : 'None');
    const colorTip = dp ? 'A color code shows as a dot on the post and its day' : 'A color code shows as a dot on the memory';
    const colorField = `<div class="field inline-field color-field"${countryMode ? ' hidden' : ''}><span>Color</span><input type="hidden" name="color" value="${sel}">
        <div class="dd" data-dd="color">
          <button type="button" class="dd-btn color-btn" data-color-btn aria-haspopup="listbox" aria-expanded="false" aria-label="Color: ${esc(colorName(sel))}" title="${colorTip}">${colorFace(sel)}${ICON.chev}</button>
          <div class="dd-menu" role="listbox" aria-label="Color" data-color-menu hidden>
            <button type="button" role="option" tabindex="-1" data-color="layer" aria-selected="${sel === 'layer'}"><i class="cdot none"></i><span>None</span></button>
            ${S.data.colors.map((c) => `<button type="button" role="option" tabindex="-1" data-color="c:${c.id}" aria-selected="${sel === `c:${c.id}`}"><i class="cdot" style="background:${c.hex}"></i><span>${esc(c.name)}</span></button>`).join('')}
            ${dp ? '' : `<button type="button" role="option" tabindex="-1" data-own-color aria-selected="${sel.startsWith('x:')}" title="Give this memory its own fill color instead of its layer’s"><i class="cdot${sel.startsWith('x:') ? '' : ' rainbow'}" style="${sel.startsWith('x:') ? `background:${customHex}` : ''}"></i><span>Own fill color…</span></button>`}
          </div>
          ${dp ? '' : `<input type="color" class="dd-color-in" value="${customHex}" data-custom aria-label="Own fill color" tabindex="-1">`}
        </div></div>`;
    // Which post (or day) a details-only form is about: its time, day and first words.
    const firstWords = dp ? String(dp.text || dp.title || '').trim().split('\n')[0] : '';
    const detailsSub = !detailsOnly
      ? ''
      : dp
        ? [clockText(dp.time) || 'A post', fmtD(ev.start), firstWords ? `“${firstWords.length > 60 ? `${firstWords.slice(0, 58).trim()}…` : firstWords}”` : ''].filter(Boolean).join(' · ')
        : [fmtD(ev.start), layer.name].join(' · ');
    const html = `<form class="ev-form${detailsOnly ? ' details-form' : ''}" autocomplete="off" novalidate>
      <div class="pop-head"><h3>${dp ? 'Edit post' : detailsOnly ? 'Pictures and details' : countryMode ? (isNew ? 'New country' : 'Edit country') : isNew ? 'New memory' : 'Edit memory'}</h3><span class="autosave-note" title="Every change is saved automatically">Saves as you type</span><button type="button" class="x" data-close aria-label="Close">×</button></div>
      ${detailsOnly
        ? `<input type="hidden" name="title" value="${esc(ev.title)}"><input type="hidden" name="layer" value="${layerId}"><p class="form-sub" dir="auto">${esc(detailsSub)}</p><div class="form-row lc-row">${colorField}</div><p class="form-note offer" data-offer hidden></p>`
        : `${countryMode
        ? `<input type="hidden" name="title" value="${esc(ev ? ev.title : '')}"><input type="hidden" name="layer" value="${layerId}">
      <div class="field country-field"><span>Country</span><div class="place-field" data-country-field></div></div>${colorField}`
        : `<input class="title-in" name="title" type="text" maxlength="200" placeholder="What do you remember?" value="${esc(ev ? ev.title : '')}" aria-label="Title">
      <label class="field" data-degree${isEducationLayer(layer) || (ev && ev.degree) ? '' : ' hidden'}><span>Degree <em>— shows under the name</em></span><input name="degree" type="text" maxlength="120" placeholder="e.g. BA in Media Studies" value="${esc((ev && ev.degree) || '')}"></label>
      <input type="hidden" name="layer" value="${layerId}">
      <div class="form-row lc-row">
        <div class="field inline-field layer-field"><span>Layer</span>
          <div class="dd" data-dd="layer">
            <button type="button" class="dd-btn layer-btn" data-layer-btn aria-haspopup="listbox" aria-expanded="false" aria-label="Layer: ${esc(layer.name)}" style="--lp-fill:${layer.color};--lp-ink:${inkOn(layer.color)}">${layerMark(layer, 'lmark sm')}<span>${esc(layer.name)}</span>${ICON.chev}</button>
            <div class="dd-menu" role="listbox" aria-label="Layer" data-layer-menu hidden>${S.data.layers
        .filter((l) => l.id === layerId || !isCountryLayer(l))
        .map((l) => `<button type="button" role="option" tabindex="-1" data-layer-pick="${l.id}" aria-selected="${l.id === layerId}" title="${esc(l.name)}"><i class="cdot" style="background:${l.color}"></i>${layerMark(l, 'lmark sm')}<span>${esc(l.name)}</span></button>`)
        .join('')}</div>
          </div></div>
        ${colorField}
      </div>`}
      <div class="field"><span>When</span><div class="date-row has-today">${dateInputs('s', start, true, 'No idea when? Leave the year empty — it waits in Unplaced until you remember.')}</div>
        <button type="button" class="link-btn add-end" data-add-end${period ? ' hidden' : ''}>+ Add an end date</button></div>
      <p class="form-note offer" data-offer hidden></p>
      <div class="field" data-until${period ? '' : ' hidden'}><div class="until-head"><span id="${histGroup.replace(':', '-')}-until">Until</span>
          <label class="switch"><input type="checkbox" name="ongoing" role="switch"${ev && ev.ongoing ? ' checked' : ''}><span class="switch-ui" aria-hidden="true"></span>Still going on</label>
          <button type="button" class="x small" data-end-remove aria-label="Remove end date" title="Remove end date">×</button></div>
        <div class="date-row has-today" role="group" aria-labelledby="${histGroup.replace(':', '-')}-until">${dateInputs('e', end, true)}</div></div>
      <p class="form-note" data-note hidden></p>
      <label class="field"><span>Notes</span><textarea name="notes" rows="2" data-grow placeholder="${countryMode ? 'Where you lived, what life was like there…' : 'Who was there, where it was, how it felt…'}">${esc(ev ? ev.notes : '')}</textarea></label>`}
      <div class="field"><span>Photos and videos</span>${PHOTO_GRID}</div>
      ${songsHere || titlesHere ? `<div class="field song-field media-field" role="group" aria-label="${songsHere && titlesHere ? 'Songs, movies, series and games' : songsHere ? 'Songs' : 'Movies, series and games'}"><span>${songsHere && titlesHere ? 'Songs, movies, series and games' : songsHere ? 'Songs' : 'Movies, series and games'}</span><div data-media></div></div>` : ''}
      <div class="field"${countryMode ? ' hidden' : extraAttr('place')}><span>Place</span><div class="place-field" data-place-field></div></div>
      <div class="field"${extraAttr('people')}><span>People</span>${chipBox('people', 'Who was there? Add someone…')}</div>
      <div class="field"${extraAttr('tags')}><span>Tags</span>${chipBox('tags', 'Add a tag — e.g. travel, music, work…')}</div>
      <div class="field"${extraAttr('links')}><span>Links</span><ul class="link-list" data-links hidden></ul>
        <div class="link-add">
          <input type="text" data-link-url inputmode="url" placeholder="Paste a link — album, video, article…" aria-label="Link address">
          <input type="text" data-link-label placeholder="Name it (optional)" aria-label="Link name">
          <button type="button" class="btn small" data-link-add>Add link</button>
        </div></div>
      <div class="field"${extraAttr('related')}><span>Linked memories</span>${chipBox('related', 'Find a memory that belongs with this one…')}</div>
      <div class="add-chips" role="group" aria-label="Add more details" data-add-chips${EXTRAS.every(([k]) => extraShown.has(k)) ? ' hidden' : ''}>${EXTRAS.filter(([k]) => !extraShown.has(k))
        .map(([k, name, label]) => `<button type="button" class="add-chip" data-reveal="${k}" aria-label="${label}">${ICON.plus}${name}</button>`)
        .join('')}</div>
      <p class="form-err" hidden></p>
      <div class="pop-actions">
        <button type="button" class="btn ghost danger" data-del>${dp ? 'Delete post' : isNew ? 'Discard' : 'Delete'}</button>
        <span class="sp"></span>
        <button type="submit" class="btn primary">Done</button>
      </div>
    </form>`;
    openPopover(html, anchor, 'pop-form pop-ev', () => finalize('close'));
    const form = $('form', pop);
    const field = (n) => $(`[name="${n}"]`, form);
    if (target) {
      S.sel = target.id;
      requestRender();
    }
    form.dataset.kind = period ? 'period' : 'moment';
    let kindTouched = !!preset.kind;
    let untilTouched = false; // she has been to the Until row and left it (or pressed Done)
    if (!detailsOnly) {
      wireDateRow(form, 's');
      wireDateRow(form, 'e');
    }

    const showErr = (msg) => {
      lastErr = msg || '';
      showFormErr(form, msg);
    };
    // A missing title (or country) is marked in red until you type one.
    const titleBox = () => (countryMode ? $('[data-country-field]', form) : field('title'));
    const markTitle = (bad) => {
      const el = titleBox();
      if (el) el.classList.toggle('invalid', bad);
    };

    // A details-only form: the pictures and the More details fields.
    function readDetails() {
      const c = field('color').value;
      return {
        colorId: c.startsWith('c:') ? c.slice(2) : null,
        hex: !dp && c.startsWith('x:') ? c.slice(2) : null,
        photos: photos.map((p) => ({ ...p })),
        videos: videos.map((v) => ({ ...v })),
        cover: photos.some((p) => p.id === cover) ? cover : null,
        links: links.map((l) => ({ ...l })),
        people: [...people],
        tags: [...tags],
        related: [...related],
        place: place ? { ...place } : null,
        songs: [...songIds],
        titles: [...titleIds],
      };
    }
    // The same for movies, series and games.
    function settleTitles(oldIds) {
      for (const id of titleIds) {
        const p = pendingTitles.get(id);
        if (p && !titleById(id)) (S.data.titles = S.data.titles || []).push(p);
        pendingTitles.delete(id);
      }
      pruneTitles(oldIds.filter((id) => !titleIds.includes(id)));
    }
    // Songs found for the first time join the timeline now (just before the commit that saves them),
    // and songs this memory no longer holds go when no other memory has them. Returns the new ones.
    function settleSongs(oldIds) {
      const fresh = [];
      for (const id of songIds) {
        const p = pendingSongs.get(id);
        if (p && !songById(id)) {
          (S.data.songs = S.data.songs || []).push(p);
          fresh.push(id);
        }
        pendingSongs.delete(id);
      }
      pruneSongs(oldIds.filter((id) => !songIds.includes(id)));
      return fresh;
    }
    function applyDetails(opts = {}) {
      clearTimeout(applyTimer);
      showErr('');
      const ev0 = target;
      const post = dp ? postsOf(ev0).find((p) => p.id === dp.id) : null;
      if (dp && !post) return false; // deleted meanwhile
      const r = readDetails();
      const unlink = dp ? [] : settleLinks(r);
      const stamp = ev0.updatedAt;
      const sig = () => JSON.stringify({ ...ev0, updatedAt: 0 });
      const was = sig();
      const before = [...(ev0.photos || []), ...(ev0.videos || [])];
      const gone = { photos: [], videos: [] };
      followPosts(ev0, () => {
        const known = (kind, x) => (ev0[kind] || []).find((y) => y.id === x.id);
        if (post) {
          const put = (k, v) => {
            if (v == null || (Array.isArray(v) && !v.length)) delete post[k];
            else post[k] = v;
          };
          put('colorId', r.colorId);
          put('people', r.people);
          put('tags', r.tags);
          put('related', r.related.filter((id) => id !== ev0.id));
          put('links', r.links.slice(0, 10));
          put('place', r.place ? { name: r.place.name, lat: r.place.lat, lon: r.place.lon, ...(r.place.cc ? { cc: r.place.cc } : {}) } : null);
          for (const kind of ['photos', 'videos']) {
            const now = r[kind];
            const keep = new Set(now.map((x) => x.id));
            for (const x of now) if (!known(kind, x)) (ev0[kind] = ev0[kind] || []).push(x);
            const old = post[kind] || [];
            put(kind, now.map((x) => x.id));
            for (const id of old) if (!keep.has(id)) gone[kind].push(id);
          }
          for (const kind of ['photos', 'videos']) for (const id of gone[kind]) dropMedia(ev0, kind, id);
        } else {
          for (const kind of ['photos', 'videos']) {
            const keep = new Set(r[kind].map((x) => x.id));
            for (const x of ev0[kind] || []) if (!keep.has(x.id)) gone[kind].push(x.id);
          }
          Object.assign(ev0, { colorId: r.colorId, hex: r.hex, links: r.links, people: r.people, tags: r.tags, related: r.related, place: r.place, photos: r.photos });
          if (songsHere) {
            if (r.songs.length) ev0.songs = r.songs;
            else delete ev0.songs;
          }
          if (titlesHere) {
            if (r.titles.length) ev0.titles = r.titles;
            else delete ev0.titles;
          }
          ev0.cover = r.cover;
          if (!ev0.photos.length) ev0.noCover = false;
          if (r.videos.length) ev0.videos = r.videos;
          else delete ev0.videos;
        }
      });
      settleRemovedPictures(ev0, before);
      const home = post ? movePostHome(ev0, post) : null;
      const changed = sig() !== was;
      if (!changed && !unlink.length) {
        ev0.updatedAt = stamp; // nothing changed: no Undo step, and Redo stays
        return true;
      }
      for (const id of unlink) unlinkFrom(eventById(id), ev0.id);
      const freshSongs = songsHere ? settleSongs(JSON.parse(was).songs || []) : [];
      if (titlesHere) settleTitles(JSON.parse(was).titles || []);
      commit(opts.label || (dp ? `Edit a post from ${fmtD(ev0.start)}` : `Edit “${shortName(ev0.title)}”`), opts.alone ? null : histGroup);
      lookUpSongIds(freshSongs);
      if (home && S.sheet === home.day.id) {
        const art = sheetEl.querySelector(`[data-post="${CSS.escape(home.post.id)}"]`);
        if (art) art.scrollIntoView({ block: 'nearest' });
      }
      return true;
    }
    // A post that gained its first picture or video goes to its platform's day of posts with pictures
    // (on the photos layer), one that lost its last back to the posts day, as an import does
    // (LLImport.sortPhotoPosts / unsortPhotoPosts), in the same Undo step. The form, and the day
    // sheet that showed it, follow the post. Returns { day, post } when it moved, else null.
    function movePostHome(ev0, post) {
      const L = window.LLImport;
      if (!L || !ev0.source || !L.unsortPhotoPosts) return null;
      const slot = L.homeSlot(ev0.source);
      const pics = L.hasPics(post);
      const move = slot === 'posts' && pics ? L.sortPhotoPosts : slot === 'pics' && !pics ? L.unsortPhotoPosts : null;
      if (!move) return null;
      const mark = Symbol('edited post'); // copied with the post ({ ...p }), never saved
      post[mark] = true;
      const r = move(S.data, socialMode(), { uid, now: nowIso }, [ev0]);
      let found = null;
      for (const day of [ev0, ...r.days]) {
        const p = postsOf(day).find((x) => x[mark]);
        if (p) {
          delete p[mark];
          if (!found && S.data.events.includes(day)) found = { day, post: p };
        }
      }
      delete post[mark];
      if (!found || found.day === ev0) return null;
      target = found.day;
      dp = found.post;
      if (S.sheet === ev0.id) S.sheet = found.day.id;
      if (S.sel === ev0.id) S.sel = found.day.id;
      return found;
    }

    function read() {
      const title = field('title').value.trim();
      const hasContent = !!(title || field('notes').value.trim() || photos.length || videos.length || links.length || people.length || tags.length || songIds.length || titleIds.length);
      if (!title) return { err: target ? (countryMode ? 'Pick a country.' : 'A memory needs a title.') : '', hasContent };
      const s = readDate(form, 's');
      if (s.err) return { err: s.err, hasContent };
      const per = form.dataset.kind === 'period';
      let endS = '';
      let isOngoing = false;
      let note = '';
      if (s.s && per) {
        isOngoing = field('ongoing').checked;
        if (!isOngoing) {
          const en = readDate(form, 'e');
          if (en.err) return { err: en.err, hasContent };
          if (en.s) {
            if (dEnd(en.s) <= dStart(s.s)) return { err: 'The end date is before the start date.', hasContent };
            endS = en.s;
          } else {
            // Don't lose it: keep it as a moment until you know when it ended. Said only once
            // she has left the Until row empty, never while she is still on her way to it.
            if (untilTouched) note = 'Saved as a moment for now — add when it ended (or tick “Still going on”) to show it as a period.';
          }
        }
      }
      const c = field('color').value;
      return {
        note,
        rec: {
          layerId: field('layer').value,
          title,
          degree: (field('degree') && !field('degree').closest('[data-degree]').hidden && field('degree').value.trim()) || undefined, // left out when empty
          start: s.s,
          end: endS,
          ongoing: isOngoing,
          approx: !!s.s && !!(target && target.approx), // no longer offered; older files keep theirs
          colorId: c.startsWith('c:') ? c.slice(2) : null,
          hex: c.startsWith('x:') ? c.slice(2) : null,
          notes: field('notes').value.trim(),
          photos: photos.map((p) => ({ ...p })),
          videos: videos.length ? videos.map((v) => ({ ...v })) : undefined, // left out when there are none
          cover: photos.some((p) => p.id === cover) ? cover : null,
          noCover: !!(target && target.noCover) && !(cover && cover !== target.cover) && photos.length > 0,
          links: links.map((l) => ({ ...l })),
          people: [...people],
          tags: [...tags],
          related: [...related],
          place: place ? { ...place } : null,
          songs: songIds.length ? [...songIds] : undefined, // left out when there are none
          titles: titleIds.length ? [...titleIds] : undefined,
        },
      };
    }

    const KEYS = ['layerId', 'title', 'degree', 'start', 'end', 'ongoing', 'approx', 'colorId', 'hex', 'notes', 'photos', 'videos', 'cover', 'noCover', 'links', 'people', 'tags', 'related', 'place', 'songs', 'titles'];
    const same = (a, b) => KEYS.every((k) => JSON.stringify(a[k] ?? null) === JSON.stringify(b[k] ?? null));
    // Links that the other memory already holds stay there; links you removed are removed on both sides.
    function settleLinks(rec) {
      const backs = target ? S.data.events.filter((x) => x !== target && evRelatedIds(x).includes(target.id)).map((x) => x.id) : [];
      rec.related = rec.related.filter((id) => !backs.includes(id));
      return backs.filter((id) => !related.includes(id));
    }

    // Save the form into the timeline if it's valid. Returns true when everything is saved.
    // opts.label names the Undo step; opts.alone makes it a step of its own (a song added or removed).
    function apply(opts = {}) {
      if (discarded) return false;
      if (detailsOnly) return applyDetails(opts);
      clearTimeout(applyTimer);
      const r = read();
      if (!r.rec) {
        showErr(r.err);
        return false;
      }
      showErr('');
      const unlink = settleLinks(r.rec);
      const noteEl = $('[data-note]', form);
      if (noteEl.textContent !== r.note) {
        noteEl.textContent = r.note;
        noteEl.hidden = !r.note;
        if (!pop.hidden && pop.contains(form)) positionPopover();
      }
      let oldSongs = [];
      let oldTitles = [];
      if (!target) {
        target = { id: uid(), createdAt: nowIso(), updatedAt: nowIso(), ...r.rec };
        S.data.events.push(target);
        if (!pop.hidden && pop.contains(form)) S.sel = target.id;
      } else if (same(target, r.rec) && !unlink.length) {
        return true;
      } else {
        const before = [...target.photos, ...(target.videos || [])];
        oldSongs = target.songs || [];
        oldTitles = target.titles || [];
        Object.assign(target, r.rec, { updatedAt: nowIso() });
        settleRemovedPictures(target, before);
        for (const id of unlink) unlinkFrom(eventById(id), target.id);
      }
      if (!target.songs) delete target.songs;
      if (!target.titles) delete target.titles;
      if (!target.videos) delete target.videos;
      const freshSongs = settleSongs(oldSongs);
      settleTitles(oldTitles);
      const lay = layerById(target.layerId);
      if (lay && lay.hidden) lay.hidden = false;
      S.lastLayerId = target.layerId;
      commit(opts.label || `${isNew ? 'Add' : 'Edit'} “${shortName(target.title)}”`, opts.alone ? null : histGroup);
      lookUpSongIds(freshSongs);
      return true;
    }
    const applySoon = (ms) => {
      clearTimeout(applyTimer);
      applyTimer = setTimeout(apply, ms);
    };

    function finalize(how) {
      clearTimeout(applyTimer);
      if (songsUi) songsUi.stop();
      if (titlesUi) titlesUi.stop();
      if (how === 'discard') {
        discarded = true;
        if (target) {
          const gone = target;
          S.data.events = S.data.events.filter((e) => e !== gone);
          target = null;
          pruneSongs(gone.songs || []);
          pruneTitles(gone.titles || []);
          commit('Discard a new memory', histGroup);
        }
        return;
      }
      if (urlIn.value.trim()) addLink(true);
      let ok = apply();
      if (!ok && !target && read().hasContent && !field('title').value.trim()) {
        // You added notes or photos but no title yet — keep them rather than lose them.
        field('title').value = 'Untitled memory';
        ok = apply();
      }
      if (!ok && lastErr) toast(`Your last change wasn’t saved — ${lastErr}`);
      else if (isNew && target) {
        const added = target;
        if (T.on) return; // the tour's own card says where it went
        if (!added.start) toast(`“${added.title}” is waiting in Unplaced`);
        else {
          const ex = extent(added);
          const inView = ex.b > S.view.start && ex.a < S.view.end;
          const lay = layerById(added.layerId);
          toast(lay ? `Added “${added.title}” to ${lay.name}` : `Added “${added.title}”`, inView ? { label: 'Undo', fn: undo } : { label: 'Show me', fn: () => focusEvent(added.id) });
        }
      }
    }

    // Typing saves shortly after you pause; picking things saves at once.
    form.addEventListener('input', (e) => {
      if (e.target.name === 'title' && e.target.value.trim()) {
        markTitle(false);
        if (lastErr) showErr('');
      }
      if (e.target.matches('[data-link-url], [data-link-label], [data-file], [data-custom], [data-no-apply]')) return;
      applySoon(e.target.matches('.yr') ? 800 : 400);
    });
    form.addEventListener('change', (e) => {
      if (e.target.matches('[data-link-url], [data-link-label], [data-file], [data-no-apply]')) return;
      apply();
    });

    // When, then Until: a memory is a period when it has an end. "+ Add an end date" shows Until; its ×
    // takes the end away again (a moment). form.dataset.kind is what read() goes by.
    const addEnd = $('[data-add-end]', form);
    const setKind = (k) => {
      form.dataset.kind = k;
      const u = $('[data-until]', form);
      if (u) u.hidden = k !== 'period';
      if (addEnd) addEnd.hidden = k === 'period';
      positionPopover();
    };

    const ongoing = field('ongoing');
    const syncOngoing = () => {
      ['ey', 'em'].forEach((n) => (field(n).disabled = ongoing.checked));
      field('ed').disabled = ongoing.checked || !field('em').value;
      const t = $('[data-today="e"]', form);
      if (t) t.disabled = ongoing.checked;
    };
    if (ongoing) {
      ongoing.addEventListener('change', syncOngoing);
      syncOngoing();
    }
    if (addEnd) {
      addEnd.addEventListener('click', () => {
        kindTouched = true;
        setKind('period');
        field('ey').focus();
        apply();
      });
      $('[data-end-remove]', form).addEventListener('click', () => {
        kindTouched = true;
        ['ey', 'em', 'ed'].forEach((n) => (field(n).value = ''));
        ongoing.checked = false;
        syncOngoing();
        setKind('moment');
        addEnd.focus();
        apply();
      });
    }

    // The Layer and Color menus: a button that opens the form's own list (never a native select).
    // In the list, arrows and a typed first letter only move; Enter, Space or a click picks (moving never
    // saves, so passing a hidden layer doesn't show it). opts.letters: a first letter on the closed button
    // picks (Layer). Esc and Tab close it without a change; a click elsewhere too.
    const menus = [];
    const closeMenus = (but) => menus.forEach((m) => m !== but && m.close(false));
    function wireMenu(dd, opts) {
      const btn = $('.dd-btn', dd);
      const menu = $('.dd-menu', dd);
      const items = () => $$('[role="option"]', menu);
      const current = () => items().find((o) => o.getAttribute('aria-selected') === 'true') || items()[0];
      const isOpen = () => !menu.hidden;
      let swallowSpace = false;
      // Below the button, or above it when there's more room there (between the form's sticky head and foot).
      const place = () => {
        menu.classList.remove('up');
        menu.style.maxHeight = '';
        const b = btn.getBoundingClientRect();
        const lo = Math.max($('.pop-head', form).getBoundingClientRect().bottom, 0) + 6;
        const hi = Math.min($('.pop-actions', form).getBoundingClientRect().top, innerHeight) - 6;
        const below = hi - b.bottom - 4;
        const above = b.top - 4 - lo;
        const up = menu.scrollHeight > below && above > below;
        menu.classList.toggle('up', up);
        menu.style.maxHeight = `${Math.max(132, up ? above : below)}px`;
      };
      const open = () => {
        if (isOpen()) return;
        closeMenus(api);
        menu.hidden = false;
        btn.setAttribute('aria-expanded', 'true');
        place();
        const c = current();
        if (c) {
          c.focus({ preventScroll: true });
          c.scrollIntoView({ block: 'nearest' });
        }
      };
      const close = (focusBtn) => {
        if (!isOpen()) return;
        menu.hidden = true;
        btn.setAttribute('aria-expanded', 'false');
        if (focusBtn) btn.focus();
      };
      const step = (from, d) => {
        const all = items();
        return all[(all.indexOf(from) + d + all.length) % all.length];
      };
      // A first letter: the next option (after `from`) whose name starts with it.
      const byLetter = (from, key) => {
        const all = items();
        const i = Math.max(0, all.indexOf(from));
        const k = key.toLowerCase();
        for (let s = 1; s <= all.length; s++) {
          const o = all[(i + s) % all.length];
          if ((o.title || o.textContent).trim().toLowerCase().startsWith(k)) return o;
        }
        return null;
      };
      btn.addEventListener('click', () => (isOpen() ? close(true) : open()));
      btn.addEventListener('keydown', (e) => {
        if (e.ctrlKey || e.metaKey) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          e.stopPropagation();
          open();
        } else if (opts.letters && e.key.length === 1 && e.key !== ' ' && !e.altKey) { // Layer: a first letter on the closed button picks
          e.stopPropagation(); // never the app's one-key shortcuts
          const o = byLetter(current(), e.key);
          if (o) {
            e.preventDefault();
            opts.pick(o);
          }
        }
      });
      // Space picks on keydown in the list; its keyup must not open the list again from the button.
      btn.addEventListener('keyup', (e) => {
        if (e.key === ' ' && swallowSpace) {
          swallowSpace = false;
          e.preventDefault();
        }
      });
      menu.addEventListener('keydown', (e) => {
        const cur = document.activeElement && document.activeElement.closest ? document.activeElement.closest('[role="option"]') : null;
        if (e.ctrlKey || e.metaKey) return; // Ctrl+Enter is Done
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation(); // closes the list, not the form
          close(true);
          return;
        }
        if (e.key === 'Tab') {
          close(true); // Tab goes on from the button
          return;
        }
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          if (e.key === ' ') swallowSpace = true;
          close(true);
          if (cur) opts.pick(cur);
          return;
        }
        let to = null;
        if (e.key === 'ArrowDown') to = step(cur, 1);
        else if (e.key === 'ArrowUp') to = step(cur, -1);
        else if (e.key === 'Home') to = items()[0];
        else if (e.key === 'End') to = items()[items().length - 1];
        else if (e.key.length === 1 && !e.altKey) {
          e.stopPropagation();
          to = byLetter(cur, e.key);
          if (!to) return;
        } else return;
        e.preventDefault();
        e.stopPropagation();
        to.focus();
      });
      menu.addEventListener('pointerdown', (e) => {
        if (!e.target.closest('[role="option"]')) e.preventDefault(); // the list's own edge keeps the focus
      });
      menu.addEventListener('click', (e) => {
        const o = e.target.closest('[role="option"]');
        if (!o) return;
        close(true);
        opts.pick(o);
      });
      dd.addEventListener('focusout', (e) => {
        if (e.relatedTarget && !dd.contains(e.relatedTarget)) close(false);
      });
      const api = { close, open, isOpen, btn, menu };
      menus.push(api);
      return api;
    }
    // A press anywhere else in the form closes an open list.
    form.addEventListener('pointerdown', (e) => menus.forEach((m) => m.isOpen() && !m.btn.parentElement.contains(e.target) && m.close(false)), true);

    // Layer: picking sets the hidden "layer" input and fires its 'change', so everything below runs as it did for the list.
    const layerIn = field('layer');
    const layerDd = $('[data-dd="layer"]', form);
    const markLayer = (id) => {
      if (!layerDd) return;
      const l = layerById(id);
      $$('[data-layer-pick]', layerDd).forEach((o) => o.setAttribute('aria-selected', String(o.dataset.layerPick === id)));
      const b = $('[data-layer-btn]', layerDd);
      b.style.setProperty('--lp-fill', l.color);
      b.style.setProperty('--lp-ink', inkOn(l.color));
      b.setAttribute('aria-label', `Layer: ${l.name}`);
      b.innerHTML = `${layerMark(l, 'lmark sm')}<span>${esc(l.name)}</span>${ICON.chev}`;
    };
    if (layerDd) {
      wireMenu(layerDd, {
        letters: true,
        pick: (o) => {
          if (layerIn.value === o.dataset.layerPick) return;
          layerIn.value = o.dataset.layerPick;
          layerIn.dispatchEvent(new Event('change', { bubbles: true }));
        },
      });
    }

    layerIn.addEventListener('change', () => {
      const l = layerById(layerIn.value);
      if (!l) return;
      markLayer(l.id);
      // The Degree box shows on an Education layer (and stays while it holds one).
      const degRow = $('[data-degree]', form);
      if (degRow) degRow.hidden = !isEducationLayer(l) && !field('degree').value.trim();
      // A new memory takes the new layer's usual kind until she picks one herself.
      if (isNew && !kindTouched) {
        setKind(l.kind === 'period' ? 'period' : 'moment');
        apply();
      }
    });
    // Leaving the Until row (to anywhere outside it) is when the "Saved as a moment for now" note may show.
    // (A details-only form has no date rows.)
    const untilRow = $('[data-until]', form);
    if (untilRow) {
      // An end typed (or "Still going on" ticked) is her choice of a period: a new layer picked after
      // that no longer turns it back into a moment and loses the end.
      untilRow.addEventListener('input', () => (kindTouched = true));
      untilRow.addEventListener('change', () => (kindTouched = true));
      untilRow.addEventListener('focusout', (e) => {
        if (e.relatedTarget && e.currentTarget.contains(e.relatedTarget)) return;
        untilTouched = true;
        apply();
      });
    }
    // Anything that makes the form taller (a field shown, Notes growing) keeps it inside the window.
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => {
        if (!pop.hidden && pop.contains(form)) positionPopover();
        else if (!form.isConnected) ro.disconnect();
      });
      ro.observe(form);
    }
    // Notes start two lines tall and grow with what's written (to about 10 lines, then scroll).
    const notesEl = $('textarea[data-grow]', form);
    const growNotes = () => {
      if (!notesEl) return;
      notesEl.style.height = 'auto';
      const max = parseFloat(getComputedStyle(notesEl).maxHeight) || Infinity;
      const h = notesEl.scrollHeight + notesEl.offsetHeight - notesEl.clientHeight;
      notesEl.style.height = `${Math.min(h, max)}px`;
      notesEl.style.overflowY = h > max ? 'auto' : 'hidden';
    };
    if (notesEl) notesEl.addEventListener('input', growNotes);

    // Color: None (the layer's color), a color code, or the memory's own fill color.
    const colorIn = field('color');
    const colorDd = $('[data-dd="color"]', form);
    const custom = $('[data-custom]', form);
    const markColor = () => {
      const v = colorIn.value;
      const cb = $('[data-color-btn]', colorDd);
      cb.innerHTML = `${colorFace(v)}${ICON.chev}`;
      cb.setAttribute('aria-label', `Color: ${colorName(v)}`);
      $$('[data-color]', colorDd).forEach((o) => o.setAttribute('aria-selected', String(o.dataset.color === v)));
      const own = $('[data-own-color]', colorDd);
      if (own) {
        own.setAttribute('aria-selected', String(v.startsWith('x:')));
        if (v.startsWith('x:')) {
          const dot = $('i', own);
          dot.classList.remove('rainbow');
          dot.style.background = v.slice(2);
        }
      }
    };
    wireMenu(colorDd, {
      pick: (o) => {
        if (o.hasAttribute('data-own-color')) {
          // The color input sits under the button, so the system color box opens there.
          try {
            custom.showPicker();
          } catch {
            custom.click();
          }
          return;
        }
        colorIn.value = o.dataset.color;
        markColor();
        apply();
      },
    });
    if (custom) {
      custom.addEventListener('input', () => {
        colorIn.value = `x:${custom.value}`;
        markColor();
        applySoon(150);
      });
    }

    // Place, People, Tags, Links, Linked memories: an empty one is a chip until it's wanted.
    const addChips = $('[data-add-chips]', form);
    function reveal(k, focus) {
      const f = $(`[data-extra="${k}"]`, form);
      if (!f || (countryMode && k === 'place')) return;
      extraShown.add(k);
      f.hidden = false;
      const chip = $(`[data-reveal="${k}"]`, addChips);
      if (chip) chip.remove();
      addChips.hidden = !$('[data-reveal]', addChips);
      if (focus) {
        const inp = k === 'links' ? $('[data-link-url]', f) : $('input', f);
        if (inp) inp.focus();
      }
      if (!pop.hidden && pop.contains(form)) positionPopover();
    }
    addChips.addEventListener('click', (e) => {
      const b = e.target.closest('[data-reveal]');
      if (b) reveal(b.dataset.reveal, true);
    });

    // Photos and videos. A post has no thumbnail of its own (its day does), so no ★ there.
    const { render: renderPhotos } = photoGrid(form, {
      get: () => ({ photos, videos, cover }),
      set: (next) => ({ photos, videos, cover } = { photos, videos, cover, ...next }),
      stars: () => !dp,
      starred: () => (photos.some((p) => p.id === cover) ? cover : photos[0] && photos[0].id),
      hint: () => (photos.length > 1 && !dp ? '★ marks the thumbnail shown on your timeline. Click a photo to see it large.' : ''),
      videoCount: () => (dp ? new Set([...(target.videos || []), ...videos].map((v) => v.id)).size : videos.length),
      holder: () => (detailsOnly ? 'a day' : 'a memory'),
      title: () => field('title').value.trim(),
      save: () => apply(),
      added: (meta) => offerPhotoFacts(meta),
    });
    // A photo knows when (and maybe where) it was taken: offer to use that.
    async function offerPhotoFacts(meta) {
      const offer = $('[data-offer]', form);
      const bits = [];
      if (meta.date && field('sy') && !field('sy').value) bits.push(`<button type="button" class="link-btn" data-use-date>Use the day it was taken: ${esc(fmtD(meta.date))}</button>`);
      const pl = meta.lat != null && !place ? await nearestPlace(meta.lat, meta.lon) : null;
      if (pl) bits.push(`<button type="button" class="link-btn" data-use-place>Use where it was taken: ${esc(pl.name)}</button>`);
      if (!bits.length) return;
      offer.innerHTML = `<span>📷</span> ${bits.join(' <span class="sep">·</span> ')}`;
      offer.hidden = false;
      positionPopover();
      const ud = $('[data-use-date]', offer);
      if (ud) {
        ud.addEventListener('click', () => {
          const p = parseD(meta.date);
          field('sy').value = p.y;
          field('sm').value = p.m;
          field('sm').dispatchEvent(new Event('change', { bubbles: true }));
          field('sd').value = p.d;
          ud.remove();
          apply();
          if (!offer.querySelector('button')) offer.hidden = true;
        });
      }
      const up = $('[data-use-place]', offer);
      if (up) {
        up.addEventListener('click', () => {
          setPlace(pl);
          up.remove();
          if (!offer.querySelector('button')) offer.hidden = true;
        });
      }
    }
    let placeBox = null; // the place field, once it's drawn below
    const setPlace = (pl) => {
      place = pl ? { ...pl } : null;
      if (place) reveal('place', false);
      apply();
      if (placeBox) placeBox.draw();
    };

    // Links
    const linkList = $('[data-links]', form);
    const urlIn = $('[data-link-url]', form);
    const labelIn = $('[data-link-label]', form);
    function renderLinks() {
      linkList.innerHTML = links
        .map(
          (l, i) => `<li><span class="lk-ico">${ICON.link}</span><a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" title="${esc(l.url)}">${esc(l.label || linkLabel(l.url))}</a><button type="button" class="x small" data-i="${i}" aria-label="Remove link">×</button></li>`
        )
        .join('');
      linkList.hidden = !links.length;
      if (!pop.hidden && pop.contains(form)) positionPopover();
    }
    linkList.addEventListener('click', (e) => {
      const b = e.target.closest('[data-i]');
      if (!b) return;
      links.splice(Number(b.dataset.i), 1);
      renderLinks();
      apply();
    });
    function addLink(quiet) {
      const url = cleanUrl(urlIn.value);
      if (!url) {
        if (urlIn.value.trim() && !quiet) showErr('That doesn’t look like a web link.');
        return;
      }
      links.push({ url, label: labelIn.value.trim() });
      urlIn.value = '';
      labelIn.value = '';
      renderLinks();
      if (!quiet) apply();
    }
    $('[data-link-add]', form).addEventListener('click', () => addLink(false));
    [urlIn, labelIn].forEach((inp) =>
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          addLink(false);
        }
      })
    );

    // Buttons
    $$('[data-close]', form).forEach((b) => b.addEventListener('click', closePopover));
    $('[data-del]', form).addEventListener('click', () => {
      S.popOnClose = null;
      clearTimeout(applyTimer);
      if (dp) {
        apply(); // what you just changed is kept in history, then the post goes
        deletePost(target.id, dp.id);
      } else if (isNew) {
        finalize('discard');
        closePopover();
      } else {
        deleteEvent(target.id);
      }
    });
    function done() {
      // No title yet: say so and keep the form open, so nothing you entered is lost.
      if (!detailsOnly && !field('title').value.trim()) {
        clearTimeout(applyTimer);
        showErr(countryMode ? 'Pick a country before you press Done.' : 'Give this memory a title before you press Done.');
        markTitle(true);
        const el = countryMode ? $('input', titleBox()) : titleBox();
        if (el) el.focus();
        return;
      }
      untilTouched = true;
      const ok = apply();
      if (!ok && lastErr) return;
      closePopover();
    }
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      done();
    });
    form.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        done();
      }
    });

    // People, tags and linked memories: type, pick a suggestion or press Enter.
    chipField($('[data-chips="people"]', form), {
      values: () => people.map(personById).filter(Boolean).map((p) => ({ key: p.id, label: p.name })),
      options: (q) => {
        const n = personCounts();
        const ql = q.toLowerCase();
        const opts = S.data.people
          .filter((p) => !people.includes(p.id) && p.name.toLowerCase().includes(ql))
          .sort((a, b) => (n.get(b.id) || 0) - (n.get(a.id) || 0))
          .slice(0, 8)
          .map((p) => ({ key: p.id, label: p.name, sub: plural(n.get(p.id) || 0, 'memory', 'memories') }));
        if (q && !personByName(q)) opts.push({ create: q, label: `Add “${q}”` });
        return opts;
      },
      add: (o) => {
        let p = o.create ? personByName(o.create) : personById(o.key);
        if (!p) {
          p = { id: uid(), name: o.create.slice(0, 60) };
          S.data.people.push(p);
        }
        if (!people.includes(p.id)) people.push(p.id);
        apply();
      },
      remove: (key) => {
        people.splice(people.indexOf(key), 1);
        apply();
      },
    });
    chipField($('[data-chips="tags"]', form), {
      values: () => tags.map((t) => ({ key: t, label: `#${t}` })),
      options: (q) => {
        const tq = cleanTag(q).toLowerCase();
        const opts = allTags()
          .filter(([t]) => !tags.includes(t) && t.toLowerCase().includes(tq))
          .slice(0, 8)
          .map(([t, n]) => ({ key: t, label: `#${t}`, sub: plural(n, 'memory', 'memories') }));
        if (tq && !allTags().some(([t]) => t.toLowerCase() === tq)) opts.push({ create: cleanTag(q), label: `Add #${cleanTag(q)}` });
        return opts;
      },
      add: (o) => {
        const t = o.create || o.key;
        const existing = allTags().find(([x]) => x.toLowerCase() === t.toLowerCase());
        const v = existing ? existing[0] : t;
        if (v && !tags.includes(v)) tags.push(v);
        apply();
      },
      remove: (key) => {
        tags.splice(tags.indexOf(key), 1);
        apply();
      },
    });
    chipField($('[data-chips="related"]', form), {
      values: () => related.map(eventById).filter(Boolean).map((x) => ({ key: x.id, label: x.title, dot: evColor(x) })),
      options: (q) => {
        const ql = q.toLowerCase();
        if (!ql) return [];
        return S.data.events
          .filter((x) => x !== target && !related.includes(x.id) && x.title.toLowerCase().includes(ql))
          .slice(0, 8)
          .map((x) => ({ key: x.id, label: x.title, sub: whenText(x) }));
      },
      add: (o) => {
        if (!related.includes(o.key)) related.push(o.key);
        apply();
      },
      remove: (key) => {
        related.splice(related.indexOf(key), 1);
        apply();
      },
    });

    // Where it happened.
    placeBox = placeField($('[data-place-field]', form), {
      get: () => place,
      set: (p) => {
        place = p ? { ...p } : null;
        apply();
      },
      pickOnMap: () => {
        if (!apply() && !target) return showErr('Give the memory a title first.');
        const ev = target;
        closePopover();
        // Back to the same form afterwards: a post's or a photos day's comes back beside the day sheet.
        const again = (x) => (detailsOnly ? openEventForm(x, dp ? { post: dp.id } : { details: true }, sheetFormAnchor()) : openEventForm(x, {}, null));
        openMap({
          pick: ev.id,
          onPick: (pl) => {
            const cur = eventById(ev.id) || ev;
            const post = dp && postsOf(cur).find((p) => p.id === dp.id);
            if (post) post.place = { name: pl.name, lat: pl.lat, lon: pl.lon, ...(pl.cc ? { cc: pl.cc } : {}) };
            else if (!dp) cur.place = { ...pl };
            cur.updatedAt = nowIso();
            commit(dp ? `Place a post in ${pl.name}` : `Place “${shortName(cur.title)}” in ${pl.name}`);
            again(cur);
          },
          onCancel: () => again(eventById(ev.id) || ev),
        });
      },
      seeOnMap: () => {
        if (!apply() && !target) return;
        const ev = target;
        closePopover();
        openMap({ focus: ev.id });
      },
    });
    // On the Country layer, the country box takes the title's place: picking one sets both the name and the place.
    let countryInput = null;
    if (countryMode) {
      const cel = $('[data-country-field]', form);
      placeField(cel, {
        countries: true,
        get: () => place || (field('title').value ? { name: field('title').value, lat: null, lon: null, cc: '' } : null),
        set: (p) => {
          place = p ? { ...p } : null;
          field('title').value = p ? p.name : '';
          if (p) markTitle(false);
          apply();
          if (!p) setTimeout(() => { const i = $('input', cel); if (i) i.focus(); }, 0);
        },
        seeOnMap: () => {
          if (!apply() && !target) return;
          const ev2 = target;
          closePopover();
          openMap({ focus: ev2.id });
        },
      });
      countryInput = $('input', cel);
    }
    // Songs: adding or removing one is an Undo step of its own (a new memory's songs are part of adding it).
    const mediaHost = $('[data-media]', form);
    let songOpts = null;
    let titleOpts = null;
    if (mediaHost && songsHere) {
      const memName = () => shortName(field('title').value.trim() || (target && target.title) || 'this memory');
      const songStep = (label) => {
        const was = Hist.seq;
        if (isNew) apply();
        else {
          histBreak();
          apply({ label, alone: true });
          histBreak();
        }
        return Hist.seq !== was;
      };
      const flushTyping = () => {
        clearTimeout(applyTimer);
        if (!isNew || target) apply();
      };
      // A click on the message's Undo closes the form first (a click outside it): it opens again.
      const formOpen = () => !pop.hidden && pop.contains(form);
      const reopen = (ev2) => openEventForm(ev2, detailsOnly ? { details: true } : {}, detailsOnly ? sheetFormAnchor() : anchor);
      const putBack = (i, song) => {
        if (formOpen()) {
          if (songIds.includes(song.id)) return;
          if (!songById(song.id)) pendingSongs.set(song.id, song);
          songIds.splice(Math.min(i, songIds.length), 0, song.id);
          songsUi.draw();
          songStep(`Put back “${shortName(song.title)}”`);
          return;
        }
        const ev2 = target && eventById(target.id);
        if (!ev2 || !pop.hidden || (ev2.songs || []).includes(song.id)) return;
        if (!songById(song.id)) (S.data.songs = S.data.songs || []).push(song);
        const list = [...(ev2.songs || [])];
        list.splice(Math.min(i, list.length), 0, song.id);
        ev2.songs = list;
        ev2.updatedAt = nowIso();
        commit(`Put back “${shortName(song.title)}”`);
        reopen(ev2);
      };
      songOpts = {
        songs: () => songIds.map(formSong).filter(Boolean),
        // Returns false, after saying why, when the song can't go in.
        add: (rec) => {
          if (songIds.length >= EV_SONGS) return toast(`A memory holds at most ${EV_SONGS} songs.`), false;
          const have = findSong(rec) || [...pendingSongs.values()].find((x) => LLSongs.sameSong(x, rec));
          if (!have && (S.data.songs || []).length + pendingSongs.size >= SONGS_MAX) return toast(`A timeline holds at most ${fmtInt(SONGS_MAX)} songs.`), false;
          flushTyping();
          const song = have || { id: uid(), ...rec };
          if (!have) pendingSongs.set(song.id, song);
          if (songIds.includes(song.id)) return true;
          songIds.push(song.id);
          songsUi.draw();
          songStep(`Add “${shortName(song.title)}” to “${memName()}”`);
          return true;
        },
        remove: (i) => {
          const song = formSong(songIds[i]);
          if (!song) return;
          flushTyping();
          songIds.splice(i, 1);
          songsUi.draw();
          const id0 = target && target.id;
          const stepped = songStep(`Remove “${shortName(song.title)}” from “${memName()}”`);
          const back = !isNew && stepped && id0
            ? () => {
              // Undo the step itself (Redo keeps working), then open the form again where it was.
              const open = formOpen() || (pop.hidden && S.popJustClosed);
              undo();
              const ev2 = eventById(id0);
              if (open && ev2 && pop.hidden) reopen(ev2);
            }
            : () => putBack(i, song);
          toast(`Removed “${song.title}”`, { label: 'Undo', fn: back });
        },
      };
    }
    // Movies, series and games: adding or removing one is an Undo step of its own, as with songs.
    if (mediaHost && titlesHere) {
      const memName = () => shortName(field('title').value.trim() || (target && target.title) || 'this memory');
      const titleStep = (label) => {
        const was = Hist.seq;
        if (isNew) apply();
        else {
          histBreak();
          apply({ label, alone: true });
          histBreak();
        }
        return Hist.seq !== was;
      };
      const flushTyping = () => {
        clearTimeout(applyTimer);
        if (!isNew || target) apply();
      };
      const formOpen = () => !pop.hidden && pop.contains(form);
      const reopen = (ev2) => openEventForm(ev2, detailsOnly ? { details: true } : {}, detailsOnly ? sheetFormAnchor() : anchor);
      const putBack = (i, t) => {
        if (formOpen()) {
          if (titleIds.includes(t.id)) return;
          if (!titleById(t.id)) pendingTitles.set(t.id, t);
          titleIds.splice(Math.min(i, titleIds.length), 0, t.id);
          titlesUi.draw();
          titleStep(`Put back “${shortName(t.title)}”`);
          return;
        }
        const ev2 = target && eventById(target.id);
        if (!ev2 || !pop.hidden || (ev2.titles || []).includes(t.id)) return;
        if (!titleById(t.id)) (S.data.titles = S.data.titles || []).push(t);
        const list = [...(ev2.titles || [])];
        list.splice(Math.min(i, list.length), 0, t.id);
        ev2.titles = list;
        ev2.updatedAt = nowIso();
        commit(`Put back “${shortName(t.title)}”`);
        reopen(ev2);
      };
      titleOpts = {
        titles: () => titleIds.map(formTitle).filter(Boolean),
        // Returns the record, or false, after saying why, when it can't go in.
        add: (rec) => {
          if (titleIds.length >= EV_TITLES) return toast(`A memory holds at most ${EV_TITLES} movies, series and games.`), false;
          const have = findTitle(rec) || [...pendingTitles.values()].find((x) => LLTitles.sameTitle(x, rec));
          if (!have && (S.data.titles || []).length + pendingTitles.size >= TITLES_MAX) return toast(`A timeline holds at most ${fmtInt(TITLES_MAX)} movies, series and games.`), false;
          flushTyping();
          const t = have || { id: uid(), ...rec };
          if (!have) pendingTitles.set(t.id, t);
          if (titleIds.includes(t.id)) return t;
          titleIds.push(t.id);
          titlesUi.draw();
          titleStep(`Add “${shortName(t.title)}” to “${memName()}”`);
          return t; // the record (not yet on the timeline while the memory can't be saved)
        },
        remove: (i) => {
          const t = formTitle(titleIds[i]);
          if (!t) return;
          flushTyping();
          titleIds.splice(i, 1);
          titlesUi.draw();
          const id0 = target && target.id;
          const stepped = titleStep(`Remove “${shortName(t.title)}” from “${memName()}”`);
          const back = !isNew && stepped && id0
            ? () => {
              const open = formOpen() || (pop.hidden && S.popJustClosed);
              undo();
              const ev2 = eventById(id0);
              if (open && ev2 && pop.hidden) reopen(ev2);
            }
            : () => putBack(i, t);
          toast(`Removed “${t.title}”`, { label: 'Undo', fn: back });
        },
      };
    }
    // One box for both: songsUi and titlesUi are the same box, so either one's draw redraws it.
    if (mediaHost) songsUi = titlesUi = mediaField(mediaHost, songOpts, titleOpts, () => done());
    renderPhotos();
    renderLinks();
    growNotes();
    // Place the form once more now that its photos and links are drawn; later fits keep this top edge.
    if (!pop.hidden && pop.contains(form)) {
      delete pop.dataset.fitTop;
      pop.style.maxHeight = '';
      positionPopover();
    }
    if (detailsOnly) {
      // The first thing to pick: the color code (None, or the one that's on).
      const first = $('[data-color-btn]', form);
      if (first) first.focus();
      return;
    }
    // A memory that has no date yet (from Unplaced) opens with the cursor in its Year box.
    const ti = !isNew && !target.start ? field('sy') : countryInput || (countryMode ? null : field('title'));
    if (ti) ti.focus();
    if (!isNew && ti && ti.setSelectionRange) {
      try {
        ti.setSelectionRange(ti.value.length, ti.value.length);
      } catch {
        /* number boxes have no text selection; a chosen country has no box */
      }
    }
    if (isNew && !countryMode) tourFormOpened(form, () => target);
  }

  // ═══════════════════════════════════════════════════════════ songs
  // Songs in memories (1.12.0, docs/mockups/song-search/plan.md). A song is AllMyLife's own record in the
  // top-level `songs` list (facts plus `ids: { apple, isrc, musicbrainz }`), and a memory points at its
  // songs by id (`ev.songs`). Searching goes to Apple through the server (public/songs.js); the ISRC
  // and MusicBrainz ID are looked up quietly afterwards. Covers are Apple's addresses, shown while
  // online and never copied into the memories folder or backups.
  let songIdx = null;
  function songById(id) {
    const list = (S.data && S.data.songs) || [];
    if (!songIdx || songIdx.list !== list || songIdx.n !== list.length) songIdx = { list, n: list.length, map: new Map(list.map((s) => [s.id, s])) };
    const s = songIdx.map.get(id);
    return s && s.id === id ? s : list.find((x) => x.id === id) || null;
  }
  const songsOf = (ev) => (ev && Array.isArray(ev.songs) ? ev.songs.map(songById).filter(Boolean) : []);
  const songsOn = () => !!window.LLSongs;
  // Memories that hold a song.
  const songMemories = (id) => S.data.events.filter((e) => Array.isArray(e.songs) && e.songs.includes(id));
  // A record already in the timeline for the same song (Apple's track, or a hand-added title and artist).
  const findSong = (rec) => (S.data.songs || []).find((s) => LLSongs.sameSong(s, rec)) || null;
  // Songs no memory holds any more go, unless `keep`; called before the commit, so it's in the same step.
  // Every song no memory holds, whatever removed its last memory; part of the step that did it.
  function dropLoneSongs() {
    if (!Array.isArray(S.data.songs) || !S.data.songs.length) return;
    const used = new Set(S.data.events.flatMap((e) => e.songs || []));
    if (S.data.songs.some((s) => !used.has(s.id))) S.data.songs = S.data.songs.filter((s) => used.has(s.id));
  }
  function pruneSongs(ids) {
    const used = new Set(S.data.events.flatMap((e) => e.songs || []));
    const gone = new Set(ids.filter((id) => !used.has(id)));
    if (gone.size) S.data.songs = (S.data.songs || []).filter((s) => !gone.has(s.id));
  }

  const SONG_NOTE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5.5l11-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/></svg>';
  // A cover from Apple while online; the plain music note when there is none, offline, or it can't load.
  function songCover(src, size = 'm') {
    const img = src && navigator.onLine !== false ? `<img alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="${esc(src)}">` : '';
    return `<span class="song-cover ${size}${img ? '' : ' none'}">${SONG_NOTE}${img}</span>`;
  }
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (img instanceof HTMLImageElement && img.parentElement && (img.parentElement.classList.contains('song-cover') || img.parentElement.classList.contains('t-cover'))) {
      img.parentElement.classList.add('none');
      img.remove();
    } else if (img instanceof HTMLImageElement && img.parentElement && img.parentElement.classList.contains('lib-pic')) {
      img.closest('.lib-card').classList.add('plain');
      img.remove();
    }
  }, true);
  const songMetaParts = (s) => [s.artist, window.LLSongs ? LLSongs.kindNote(s.kind) : '', s.album ? `${s.album}${s.year ? ` (${s.year})` : ''}` : s.year, window.LLSongs ? LLSongs.fmtLen(s.length) : ''].filter(Boolean);
  const songMeta = (parts) => parts.map((p) => `<span>${esc(p)}</span>`).join('<span class="dot" aria-hidden="true">·</span>');
  // One saved song: cover, title, artist · album (year) · length, and Open in Apple Music.
  function songLine(s, { remove = null, size = 's', kindWord = false, link: withLink = true } = {}) {
    const link = withLink ? LLSongs.linkOf(s.link) : '';
    return `<div class="song-main">${songCover(LLSongs.coverOf(s.cover), size)}
      <span class="song-txt"><b dir="auto" title="${esc(s.versionTitle || s.title)}">${esc(s.title)}</b><span class="song-meta" dir="auto">${songMeta(!withLink ? libMeta({ s }) : kindWord ? ['Song', ...songMetaParts(s)] : songMetaParts(s))}</span></span>
      ${link ? `<a class="song-open" href="${esc(link)}" target="_blank" rel="noopener noreferrer" title="Open in Apple Music">Open in Apple Music</a>` : ''}
      ${remove != null ? `<button type="button" class="x small" data-song-remove="${remove}" aria-label="Remove ${esc(s.title)}" title="Remove song">×</button>` : ''}</div>`;
  }
  // The card's and day sheet's song lines.
  function songsBlock(ev, cls) {
    const songs = songsOf(ev);
    return songs.length ? `<ul class="song-lines ${cls}" aria-label="Songs">${songs.map((s) => `<li>${songLine(s)}</li>`).join('')}</ul>` : '';
  }
  // A small music note on a memory's mark (snapshots too).
  const songNoteMarkup = (cx, cy, n, t) =>
    `<g class="song-badge" transform="translate(${r1(cx - 6.5)} ${r1(cy - 6.5)})" pointer-events="none"><title>${n === 1 ? '1 song' : `${n} songs`}</title><rect width="13" height="13" rx="4" fill="${t.panel}" stroke="${t.border}"/><path d="M5.2 9.6V4.1l4.4-.8v5.4" fill="none" stroke="${t.text}" stroke-width="1.2"/><circle cx="4.3" cy="9.6" r="1.3" fill="${t.text}"/><circle cx="8.7" cy="8.7" r="1.3" fill="${t.text}"/></g>`;

  // ---- The ISRC and MusicBrainz ID, found quietly ----
  // One song at a time (the server keeps MusicBrainz to one request a second). A busy or unreachable
  // MusicBrainz only means "later": again after 5, 15, 30 and 60 s, then at the next start. A song
  // MusicBrainz doesn't know yet is asked again after 30 days. Not an Undo step.
  // `found` keeps what MusicBrainz said this session, so an Undo or Redo that brings back an older record gets it again.
  const SongIds = { queue: [], working: false, tries: new Map(), found: new Map(), LATER: [5000, 15000, 30000, 60000] };
  const songNeedsIds = (s) => !!s && !s.byHand && !!s.ids.apple && !s.ids.isrc && !(s.idsChecked && Date.now() - Date.parse(s.idsChecked) < 30 * DAY);
  function lookUpSongIds(ids) {
    if (!songsOn() || Store.mode !== 'server' || Store.blocked) return;
    for (const id of ids) if (!SongIds.queue.includes(id)) SongIds.queue.push(id);
    songIdsWork();
  }
  async function songIdsWork() {
    if (SongIds.working) return;
    SongIds.working = true;
    try {
      while (SongIds.queue.length) {
        const id = SongIds.queue.shift();
        const s = songById(id);
        if (!songNeedsIds(s)) continue;
        let found;
        try {
          found = await LLSongs.findIds(s);
        } catch {
          const n = (SongIds.tries.get(id) || 0) + 1;
          SongIds.tries.set(id, n);
          if (n <= SongIds.LATER.length) setTimeout(() => lookUpSongIds([id]), SongIds.LATER[n - 1]);
          continue;
        }
        const cur = songById(id); // the timeline may have changed (Undo, another window) meanwhile
        const checked = new Date().toISOString().slice(0, 10);
        SongIds.found.set(id, { ...found, apple: s.ids.apple, checked });
        if (!cur || Store.blocked) continue;
        // A memory being dragged has its dates changed in place until it is let go: saving now would
        // save it half-moved and leave Undo out of step. The IDs go on when the drag ends (songIdsAfterDrag).
        if (S.evDrag) continue;
        putSongIds(cur, SongIds.found.get(id));
        S.data.updatedAt = nowIso();
        histSync(); // not an Undo step
        Store.schedule();
      }
    } finally {
      SongIds.working = false;
    }
  }
  function putSongIds(s, f) {
    s.ids = { ...s.ids, isrc: f.isrc || s.ids.isrc, musicbrainz: f.musicbrainz || s.ids.musicbrainz };
    s.idsChecked = f.checked;
  }
  // What MusicBrainz said this session goes (back) on songs that still need it. True when any changed.
  function putFoundSongIds() {
    let put = false;
    for (const s of S.data.songs || []) {
      const f = SongIds.found.get(s.id);
      if (f && f.apple === s.ids.apple && songNeedsIds(s)) (putSongIds(s, f), (put = true));
    }
    return put;
  }
  // After Undo or Redo (still not a step of its own): what was found this session goes back on the song,
  // and a song the step brought back without its IDs (a step from before a restart) is looked up again.
  // `changed`: the step's song records ([id, before, after, …]).
  function songIdsAfterStep(changed = []) {
    if (putFoundSongIds()) histSync();
    lookUpSongIds(changed.map((c) => c[0]).filter((id) => songNeedsIds(songById(id)) && songMemories(id).length && (SongIds.tries.get(id) || 0) <= SongIds.LATER.length));
  }
  // After a drag: the IDs found while it went on (songIdsWork leaves them for now).
  function songIdsAfterDrag() {
    if (S.evDrag || Store.blocked || !putFoundSongIds()) return;
    S.data.updatedAt = nowIso();
    histSync(); // not an Undo step
    Store.schedule();
  }
  // At most SONG_IDS_START songs a start (about 5 minutes of MusicBrainz at worst); the rest at later starts.
  const SONG_IDS_START = 50;
  const songIdsAtStart = () => lookUpSongIds((S.data.songs || []).filter((s) => songNeedsIds(s) && songMemories(s.id).length).slice(0, SONG_IDS_START).map((s) => s.id));

  // ═══════════════════════════════════════════════════════════ movies, series and games
  // In memories (1.15.0, docs/mockups/library/plan.md): like songs, a record in the top-level `titles`
  // list (`kind`: movie, series or game, facts and `ids: { tmdb, rawg, imdb }`), and memories point
  // at them (`ev.titles`). Searching goes to TMDB and RAWG through the server with each person's own
  // keys (public/titles.js). Covers are their addresses, shown while online and never copied.
  let titleIdx = null;
  function titleById(id) {
    const list = (S.data && S.data.titles) || [];
    if (!titleIdx || titleIdx.list !== list || titleIdx.n !== list.length) titleIdx = { list, n: list.length, map: new Map(list.map((t) => [t.id, t])) };
    const t = titleIdx.map.get(id);
    return t && t.id === id ? t : list.find((x) => x.id === id) || null;
  }
  const titlesOf = (ev) => (ev && Array.isArray(ev.titles) ? ev.titles.map(titleById).filter(Boolean) : []);
  const titlesOn = () => !!window.LLTitles;
  const titleMemories = (id) => S.data.events.filter((e) => Array.isArray(e.titles) && e.titles.includes(id));
  const findTitle = (rec) => (S.data.titles || []).find((t) => LLTitles.sameTitle(t, rec)) || null;
  // Every record no memory holds any more goes, as part of the step that removed its last memory.
  function dropLoneTitles() {
    if (!Array.isArray(S.data.titles) || !S.data.titles.length) return;
    const used = new Set(S.data.events.flatMap((e) => e.titles || []));
    if (S.data.titles.some((t) => !used.has(t.id))) S.data.titles = S.data.titles.filter((t) => used.has(t.id));
  }
  function pruneTitles(ids) {
    const used = new Set(S.data.events.flatMap((e) => e.titles || []));
    const gone = new Set(ids.filter((id) => !used.has(id)));
    if (gone.size) S.data.titles = (S.data.titles || []).filter((t) => !gone.has(t.id));
  }

  // ---- TMDB's details, filled in quietly ----
  // A movie or series goes into a memory at once, marked `needsDetails`; its director, length or seasons
  // follow (like a song's ISRC). One at a time; a busy TMDB or AllMyLife's own limit only means "later":
  // again after 5, 15, 30 and 60 s, then at the next start. Not an Undo step.
  // `found` keeps what TMDB said this session, so an Undo or Redo that brings back an older record gets it again.
  // `list`: records from a list of titles, and those left from before: hundreds at once, so under the list's limit and
  // put on the timeline 20 at a time (`held`: how many wait).
  // `form`: records still only in an open form (its memory can't be saved yet), and what to redraw there.
  const TitleDetails = { queue: [], working: false, tries: new Map(), found: new Map(), form: new Map(), list: new Set(), held: 0, LATER: [5000, 15000, 30000, 60000] };
  const titleNeedsDetails = (t) => !!t && t.needsDetails === true && (t.kind === 'movie' || t.kind === 'series') && !!(t.ids && t.ids.tmdb);
  function lookUpTitleDetails(ids, form = {}) {
    if (!titlesOn() || Store.mode !== 'server' || Store.blocked) return;
    for (const [id, f] of Object.entries(form)) TitleDetails.form.set(id, f);
    for (const id of ids) if (!TitleDetails.queue.includes(id)) TitleDetails.queue.push(id);
    titleDetailsWork();
  }
  async function titleDetailsWork() {
    if (TitleDetails.working) return;
    TitleDetails.working = true;
    try {
      while (TitleDetails.queue.length) {
        const id = TitleDetails.queue.shift();
        const f = TitleDetails.form.get(id);
        const t = titleById(id) || (f && f.rec);
        if (!titleNeedsDetails(t)) {
          TitleDetails.form.delete(id);
          continue;
        }
        const many = TitleDetails.list.has(id);
        const d = await LLTitles.details(t.kind, t.ids.tmdb, { list: many });
        if (!d) {
          const n = (TitleDetails.tries.get(id) || 0) + 1;
          TitleDetails.tries.set(id, n);
          if (n <= TitleDetails.LATER.length) setTimeout(() => lookUpTitleDetails([id]), TitleDetails.LATER[n - 1]);
          else TitleDetails.form.delete(id);
          continue;
        }
        TitleDetails.found.set(id, { tmdb: t.ids.tmdb, d });
        TitleDetails.form.delete(id);
        if (many && !f) {
          TitleDetails.list.delete(id);
          TitleDetails.held++;
          if (TitleDetails.held >= 20) putHeldTitleDetails();
          continue;
        }
        const cur = titleById(id); // the timeline may have changed (Undo, another window) meanwhile
        if (!cur && f) putTitleDetails(f.rec); // still only in the form: it goes on the timeline with them
        if (cur && !Store.blocked && !S.evDrag && putTitleDetails(cur)) {
          // A memory being dragged is saved once it is let go (titleDetailsAfterDrag), as for songs.
          S.data.updatedAt = nowIso();
          histSync(); // not an Undo step
          Store.schedule();
          refreshLibrary();
        }
        if (f && f.then) f.then();
      }
    } finally {
      TitleDetails.working = false;
      putHeldTitleDetails();
    }
  }
  function putHeldTitleDetails() {
    if (!TitleDetails.held) return;
    TitleDetails.held = 0;
    titleDetailsAfterDrag(); // during a drag: when it ends, which calls that too
  }
  // A list's own: all of them, at once.
  function lookUpListDetails(ids) {
    for (const id of ids) TitleDetails.list.add(id);
    lookUpTitleDetails(ids);
  }
  // What TMDB said this session goes (back) on a record that still needs it. True when it changed.
  function putTitleDetails(t) {
    const f = TitleDetails.found.get(t.id);
    if (!f || f.tmdb !== t.ids.tmdb || !titleNeedsDetails(t)) return false;
    const next = LLTitles.withDetails(t, f.d);
    for (const k of Object.keys(t)) if (!(k in next)) delete t[k];
    Object.assign(t, next);
    return true;
  }
  const putFoundTitleDetails = () => (S.data.titles || []).reduce((put, t) => putTitleDetails(t) || put, false);
  // After Undo or Redo (not a step of its own): what TMDB said goes back on, and records still without
  // details (from before a restart) are asked again.
  function titleDetailsAfterStep() {
    if (putFoundTitleDetails()) histSync();
    lookUpTitleDetails((S.data.titles || []).filter((t) => titleNeedsDetails(t) && (TitleDetails.tries.get(t.id) || 0) <= TitleDetails.LATER.length).map((t) => t.id));
  }
  function titleDetailsAfterDrag() {
    if (S.evDrag || Store.blocked || !putFoundTitleDetails()) return;
    S.data.updatedAt = nowIso();
    histSync(); // not an Undo step
    Store.schedule();
    refreshLibrary();
  }
  // At most TITLE_DETAILS_START records a start, one after another.
  const TITLE_DETAILS_START = 500;
  const titleDetailsAtStart = () => lookUpListDetails((S.data.titles || []).filter(titleNeedsDetails).slice(0, TITLE_DETAILS_START).map((t) => t.id));

  // One line icon per kind (a film frame, a screen, a game controller), used where there's no cover.
  const KIND_ICON = {
    movie: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3.5" width="16" height="17" rx="2"/><path d="M8 3.5v17M16 3.5v17M4 8h4M4 12h4M4 16h4M16 8h4M16 12h4M16 16h4"/></svg>',
    series: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8.5 20.5h7M12 17v3.5"/></svg>',
    game: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 7h9a4.5 4.5 0 0 1 4.4 5.5l-.8 3.6a2.4 2.4 0 0 1-4.1 1.1L14 15h-4l-2 2.2a2.4 2.4 0 0 1-4.1-1.1l-.8-3.6A4.5 4.5 0 0 1 7.5 7Z"/><path d="M8 10v3M6.5 11.5h3"/><circle cx="15.5" cy="10.5" r=".6"/><circle cx="17" cy="12.5" r=".6"/></svg>',
  };
  // A poster (movies, series) or a picture from the game, while online; the kind's icon otherwise.
  function titleCover(t, size = 'm') {
    const src = window.LLTitles ? LLTitles.coverOf(t.cover) : '';
    const img = src && navigator.onLine !== false ? `<img alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="${esc(src)}">` : '';
    return `<span class="t-cover ${size} k-${t.kind}${img ? '' : ' none'}">${KIND_ICON[t.kind] || KIND_ICON.movie}${img}</span>`;
  }
  // One saved movie, series or game: cover, title, kind · years · who made it · length (no link to TMDB
  // or RAWG). `full: false` (the item form's pick): the short facts, as Your library shows them.
  function titleLine(t, { remove = null, size = 's', full = true } = {}) {
    return `<div class="song-main title-main">${titleCover(t, size)}
      <span class="song-txt"><b dir="auto" title="${esc(t.original ? `${t.title} (${t.original})` : t.title)}">${esc(t.title)}</b><span class="song-meta" dir="auto">${songMeta(full ? LLTitles.metaParts(t) : libMeta({ t }))}</span></span>
      ${remove != null ? `<button type="button" class="x small" data-title-remove="${remove}" aria-label="Remove ${esc(t.title)}" title="Remove">×</button>` : ''}</div>`;
  }
  // The card's and day sheet's lines.
  function titlesBlock(ev, cls) {
    const list = titlesOf(ev);
    return list.length ? `<ul class="song-lines ${cls}" aria-label="Watched and played">${list.map((t) => `<li>${titleLine(t)}</li>`).join('')}</ul>` : '';
  }
  const TITLE_CREDIT = 'Movies and series from <a href="https://www.themoviedb.org" target="_blank" rel="noopener noreferrer">TMDB</a>, games from <a href="https://rawg.io" target="_blank" rel="noopener noreferrer">RAWG</a>. This product uses the TMDB API but is not endorsed or certified by TMDB.';

  // ---- Search keys: each person's own, kept by the server, never in the timeline or backups ----
  const TK = { known: null }; // { tmdb, rawg }: which keys are set, once asked
  async function titleKeys(fresh) {
    if (TK.known && !fresh) return TK.known;
    try {
      TK.known = await LLTitles.keys();
    } catch {
      TK.known = TK.known || null;
    }
    return TK.known;
  }
  const KEY_STEPS = {
    tmdb: { name: 'TMDB', what: 'movies and series', steps: ['Make a free account at <a href="https://www.themoviedb.org/signup" target="_blank" rel="noopener noreferrer">themoviedb.org</a>.', 'Open <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener noreferrer">Settings → API</a> and ask for a key (personal use).', 'Copy the <b>API Key</b> and paste it here.'] },
    rawg: { name: 'RAWG', what: 'games', steps: ['Make a free account at <a href="https://rawg.io/signup" target="_blank" rel="noopener noreferrer">rawg.io</a>.', 'Open <a href="https://rawg.io/apidocs" target="_blank" rel="noopener noreferrer">rawg.io/apidocs</a> and choose <b>Get API key</b>.', 'Copy the key and paste it here.'] },
  };
  // Both keys' parts: how to get one, a box to paste it, Save, and Remove once it's set.
  const tkPart = (s, known) => `<section class="tk-part" data-tk="${s}">
      <h3>${KEY_STEPS[s].name} <span class="tk-what">for ${KEY_STEPS[s].what}</span> <span class="tk-state${known[s] ? ' on' : ''}">${known[s] ? 'Key saved' : 'No key yet'}</span></h3>
      ${known[s] ? '' : `<ol>${KEY_STEPS[s].steps.map((x) => `<li>${x}</li>`).join('')}</ol>`}
      <div class="tk-row"><input type="text" data-tk-key data-no-apply autocomplete="off" spellcheck="false" maxlength="1200" aria-label="${KEY_STEPS[s].name} key" placeholder="${known[s] ? 'Paste a new key to replace it' : `Paste your ${KEY_STEPS[s].name} key`}">
        <button type="button" class="btn" data-tk-save>Save</button>${known[s] ? '<button type="button" class="btn" data-tk-remove>Remove</button>' : ''}</div>
      <p class="tk-msg" data-tk-msg role="status" aria-live="polite"></p>
    </section>`;
  const TK_PRIVATE = 'Your keys stay on this computer. They’re never saved in your timeline or your backups. Only the titles you look up are sent with them.';
  // Makes the parts inside `root` work: a key is checked with its service before it is kept.
  function mountTitleKeys(root) {
    const say = (sec, text, bad) => {
      const m = $('[data-tk-msg]', sec);
      m.textContent = text;
      m.classList.toggle('bad', !!bad);
    };
    const save = async (sec, key) => {
      const s = sec.dataset.tk;
      const btns = $$('button', sec);
      btns.forEach((b) => (b.disabled = true));
      say(sec, key ? `Checking the key with ${KEY_STEPS[s].name}…` : 'Removing…');
      try {
        TK.known = await LLTitles.setKey(s, key);
        if (!sec.isConnected) return;
        const fresh = document.createElement('div');
        fresh.innerHTML = tkPart(s, TK.known);
        const now = fresh.firstElementChild;
        sec.replaceWith(now);
        say(now, key ? `Saved. ${KEY_STEPS[s].name} accepted your key.` : 'Key removed.');
        $('[data-tk-key]', now).focus();
      } catch (e) {
        if (!sec.isConnected) return;
        btns.forEach((b) => (b.disabled = false));
        const name = KEY_STEPS[s].name;
        say(sec, e.kind === 'key' ? `${name} didn’t accept this key. Check that you copied all of it.` : e.kind === 'slow' ? 'That’s a lot of checks in a short time. Wait a minute, then try again.' : e.kind === 'busy' ? `${name} isn’t answering right now. Try again in a moment.` : e.kind === 'network' || e.kind === 'offline' ? `Couldn’t reach ${name} to check the key. Check your internet connection.` : 'Couldn’t save the key.', true);
      }
    };
    root.addEventListener('click', (e) => {
      const sec = e.target.closest('[data-tk]');
      if (!sec) return;
      if (e.target.closest('[data-tk-save]')) {
        const key = $('[data-tk-key]', sec).value.trim();
        if (!key) return say(sec, 'Paste the key first.', true);
        save(sec, key);
      } else if (e.target.closest('[data-tk-remove]')) save(sec, '');
    });
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('[data-tk-key]')) {
        e.preventDefault();
        e.stopPropagation();
        $('[data-tk-save]', e.target.closest('[data-tk]')).click();
      }
    });
  }
  // Settings → Search keys: both keys, filled in once the server says which are set.
  const titleKeysRowHtml = () => `<p class="set-lede">To find movies, series and games for your memories, AllMyLife asks TMDB and RAWG. Each needs a free key of your own.</p>
      <div class="tk" data-tk-host><p class="set-note">Checking your keys…</p></div>
      <p class="set-privacy">${TK_PRIVATE}</p>`;
  async function fillTitleKeys(root, focus) {
    const host = $('[data-tk-host]', root);
    if (!host) return;
    const known = (await titleKeys(true)) || { tmdb: false, rawg: false };
    if (!host.isConnected) return;
    host.innerHTML = tkPart('tmdb', known) + tkPart('rawg', known);
    mountTitleKeys(host);
    if (focus) {
      const first = $$('[data-tk]', host).find((x) => !known[x.dataset.tk]) || $('[data-tk]', host);
      first.scrollIntoView({ block: 'nearest' });
      $('[data-tk-key]', first).focus({ preventScroll: true });
    }
  }

  // ---- One box for songs, movies, series and games (Ali chose mockup B, with All, 15 Dec 2026) ----
  // It searches 450 ms after typing stops, from 2 letters: Apple for songs, TMDB and RAWG for movies,
  // series and games, side by side, and each kind shows as soon as its service answers. Tabs: All (the
  // default: a few of each kind) · Songs · Movies · Series · Games, with counts. A kind's own tab asks
  // only its service (Songs: Apple; the others: TMDB and RAWG), which spares Apple's limit. Enter adds
  // the tab's top result, ↓ moves into the results, ← → move between tabs, and a letter typed in the
  // results goes back to the box. `so` and `to` are the form's songs and titles (`songs()` or
  // `titles()`, `add(rec)`, `remove(i)`); either may be null.
  const MEDIA_TABS = [['all', 'All'], ['songs', 'Songs'], ['movies', 'Movies'], ['series', 'Series'], ['games', 'Games']];
  const MEDIA_KIND = { movies: 'movie', series: 'series', games: 'game' }; // a tab's kind in LLTitles
  const MEDIA_ALL_MAX = 3; // rows of each kind on the All tab
  // `only` ('songs', 'movies', 'series' or 'games'): one kind, for a movie, series, song or game on its own.
  function mediaField(host, so, to, done, only = '') {
    const PAUSE = 450;
    const tabs = MEDIA_TABS.filter(([k]) => (only ? k === only : k === 'all' ? so && to : k === 'songs' ? so : to));
    const ONE = { songs: 'a song', movies: 'a movie', series: 'a series', games: 'a game' };
    const what = only ? ONE[only] : so && to ? 'a song, movie, series or game' : so ? 'a song' : 'a movie, series or game';
    host.innerHTML = `<ul class="song-list" data-media-list></ul>
      <div class="song-search">
        <div class="song-box"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5.5"/><path d="m13 13 4 4"/></svg>
          <input type="search" data-media-q data-no-apply maxlength="200" placeholder="Add ${what}" aria-label="Add ${what}" autocomplete="off" spellcheck="false"></div>
        <div class="media-tabs" role="tablist" aria-label="Show" data-media-tabs hidden>${tabs.map(([k, n], i) => `<button type="button" role="tab" data-media-tab="${k}" aria-selected="${!i}" tabindex="${i ? -1 : 0}">${n}<span class="media-count" data-media-count="${k}"></span></button>`).join('')}</div>
        <div class="song-status" data-media-status role="status" aria-live="polite"></div>
        <div class="media-results" data-media-results role="tabpanel" aria-label="Found" hidden></div>
        <div data-media-hand></div>
        <p class="song-credit media-foot" data-media-extras hidden><button type="button" class="link-btn" data-media-hand-open>Can’t find it? Add it by hand</button><span class="media-from" data-media-from></span></p>
      </div>`;
    const q = $('[data-media-q]', host);
    const listEl = $('[data-media-list]', host);
    const tabsEl = $('[data-media-tabs]', host);
    const statusEl = $('[data-media-status]', host);
    const resultsEl = $('[data-media-results]', host);
    const handEl = $('[data-media-hand]', host);
    const extrasEl = $('[data-media-extras]', host);
    const fromEl = $('[data-media-from]', host);
    const canSearch = Store.mode === 'server';
    // "Can't find it? Add it by hand" and who searches show only while she's searching (2 letters or more),
    // or something is showing under the box: results, the by-hand form or a line about the last search.
    // Without the server there's no search, so adding by hand always shows.
    const drawExtras = () => {
      extrasEl.hidden = canSearch && text().length < 2 && resultsEl.hidden && !handEl.firstChild && !statusEl.textContent.trim();
      drawFoot();
    };
    // A kind shows (tab, group, search) only when it can be searched: songs always, the others once their key is saved.
    const hasKey = (svc) => !TK.known || !!TK.known[svc]; // not known yet: assume it's there
    const avail = (kind) => (kind === 'songs' ? !!so : !!to && hasKey(kind === 'games' ? 'rawg' : 'tmdb'));
    const shownTabs = () => {
      const kinds = tabs.filter(([k]) => k !== 'all' && avail(k));
      if (!kinds.length) return tabs;
      return kinds.length > 1 && tabs[0][0] === 'all' ? [tabs[0], ...kinds] : kinds;
    };
    const fixTab = () => {
      const st = shownTabs();
      if (!st.some(([k]) => k === tab)) tab = st[0][0];
    };
    const joinOr = (xs, w) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} ${w} ${xs[xs.length - 1]}` : xs[0] || '');
    // Who searches, or, with a key missing, one short way to add it in Settings.
    function drawFoot() {
      const k = TK.known;
      const mine = (kind) => !only || only === kind;
      const miss = to && canSearch && k ? [!k.tmdb && 'movies', !k.tmdb && 'series', !k.rawg && 'games'].filter((x) => x && mine(x)) : [];
      const from = [so && 'Apple Music', to && hasKey('tmdb') && (mine('movies') || mine('series')) && 'TMDB', to && hasKey('rawg') && mine('games') && 'RAWG'].filter(Boolean);
      // One kind without its key: the status line already says so, with the way to Settings.
      const link = miss.length && !only ? `<button type="button" class="link-btn" data-title-keys>Also search ${joinOr(miss, 'and')}</button>` : '';
      const html = only && miss.length ? '' : miss.length === 3 || !canSearch ? link : `From ${joinOr(from, 'and')}${link ? ` · ${link}` : ''}`;
      if (fromEl.innerHTML !== html) fromEl.innerHTML = html;
      const words = [so && 'a song', avail('movies') && mine('movies') && 'movie', avail('series') && mine('series') && 'series', avail('games') && mine('games') && 'game'].filter(Boolean);
      const ph = only ? `Find ${ONE[only]}` : `Add ${joinOr(words.length ? words : ['a song'], 'or')}`.replace('Add movie', 'Add a movie').replace('Add game', 'Add a game');
      if (q.placeholder !== ph) { q.placeholder = ph; q.setAttribute('aria-label', ph); }
    }
    let tab = tabs[0][0];
    let timer = 0;
    let note = ''; // "Added …" after an add, until the next search
    const open = new Set(); // songs showing their other versions
    // Each service: the words it answered (or is answering), its state and what it found.
    // `scope` (TMDB only): what it was asked, 'movie' or 'tv' from the Movies or Series tab, '' for everything.
    const blank = () => ({ text: '', scope: '', st: 'idle', data: null, err: null, wait: '', ctrl: null, seq: 0, tick: 0 });
    // Apple for songs, TMDB for movies and series, RAWG for games: each asked on its own.
    const sides = { songs: blank(), tmdb: blank(), rawg: blank() };
    const sideOf = (kind) => (kind === 'songs' ? 'songs' : kind === 'games' ? 'rawg' : 'tmdb');
    const sidesFor = (t) => (t === 'all' ? [so && 'songs', (avail('movies') || avail('series')) && 'tmdb', avail('games') && 'rawg'] : [sideOf(t)]).filter(Boolean);
    const text = () => q.value.trim();
    const scopeOf = (t) => (t === 'movies' ? 'movie' : t === 'series' ? 'tv' : '');
    const scopeFor = (k) => (k === 'tmdb' ? scopeOf(tab) : '');
    // A side answered (or is answering) the words in the box, asked the way the open tab asks.
    const current = (k) => sides[k].text === text() && text().length >= 2 && sides[k].scope === scopeFor(k);

    // ---- What each kind found, for the words now in the box ----
    function found(kind) {
      const k = sideOf(kind);
      const sd = sides[k];
      if (!current(k) || sd.st !== 'done') return null;
      if (kind === 'songs') return sd.data;
      if (sd.scope && sd.scope !== scopeOf(kind)) return null; // the Movies tab's search found no series
      return sd.data.missing.includes(k) || sd.data.failed[k] ? null : sd.data[kind]; // no key, or it failed: not "0 found"
    }

    function setStatus(html, bad, quiet) {
      statusEl.className = `song-status${bad ? ' bad' : ''}${quiet ? ' sr-only' : ''}`;
      statusEl.innerHTML = html;
    }
    function drawList() {
      const songs = so ? so.songs() : [];
      const titles = to ? to.titles() : [];
      // The one-kind form (a movie, series, song or game on its own): the pick alone, no link and no ×.
      const bare = !!only;
      listEl.innerHTML = songs.map((s, i) => `<li class="song">${songLine(s, { remove: bare ? null : i, kindWord: true, link: !bare })}</li>`).join('')
        + titles.map((t, i) => `<li class="song">${titleLine(t, { remove: bare ? null : i, full: !bare })}</li>`).join('');
      listEl.hidden = !songs.length && !titles.length;
    }
    const songAdded = (rec) => so.songs().some((s) => LLSongs.sameSong(s, rec));
    const titleAdded = (rec) => to.titles().some((t) => LLTitles.sameTitle(t, rec));
    const plusAct = (has) => (has ? '<span class="song-added">Added</span>' : '<span class="song-act"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11"/></svg>Add</span>');
    function songRow(g, v, id, main) {
      const has = songAdded(LLSongs.record(v, g));
      const title = main ? g.title : v.title;
      const parts = main ? [v.artist, g.year || v.year, LLSongs.fmtLen(v.length)] : [v.release.title ? `${v.release.title}${v.release.year ? ` (${v.release.year})` : ''}` : v.year, LLSongs.fmtLen(v.length)];
      return `<button type="button" class="song-row" data-pick="s:${id}"${has ? ' aria-disabled="true"' : ''}>
          ${songCover(v.cover, main ? 'm' : 's')}
          <span class="song-txt"><b dir="auto" title="${esc(title)}">${esc(title)}</b><span class="song-meta" dir="auto">${main ? '' : `<span class="song-kind">${esc(v.kind)}</span>`}${songMeta(parts.filter(Boolean))}</span></span>
          ${plusAct(has)}
        </button>`;
    }
    function songRows(list) {
      return list.map((g, gi) => {
        const others = g.versions.length - 1;
        const isOpen = open.has(g.key);
        return `<li>${songRow(g, g.best, `${gi}:0`, true)}
          ${others ? `<button type="button" class="song-more" data-more="${gi}" aria-expanded="${isOpen}">${isOpen ? 'Hide other versions' : `Other versions (${others})`}</button>` : ''}
          ${isOpen ? `<ul class="song-versions">${g.versions.slice(1).map((v, vi) => `<li>${songRow(g, v, `${gi}:${vi + 1}`, false)}</li>`).join('')}</ul>` : ''}</li>`;
      }).join('');
    }
    function titleRows(kind, list) {
      return list.map((r, i) => {
        const has = titleAdded(LLTitles.record(r));
        const parts = [r.year, r.kind === 'game' ? LLTitles.platformsText(r.platforms) : r.original || ''].filter(Boolean);
        return `<li><button type="button" class="song-row" data-pick="t:${kind}:${i}"${has ? ' aria-disabled="true"' : ''}>
            ${titleCover(r, 'm')}
            <span class="song-txt"><b dir="auto" title="${esc(r.title)}">${esc(r.title)}</b><span class="song-meta" dir="auto">${songMeta(parts)}</span></span>
            ${plusAct(has)}
          </button></li>`;
      }).join('');
    }
    const noKeysNote = () => `<p class="title-note">Movies, series and games need two free keys, one from TMDB and one from RAWG. <button type="button" class="link-btn" data-title-keys>Add them in Settings</button></p>`;
    // A service that failed, or a key that's missing or refused, says so under its kind.
    function sideNotes(k, kind) {
      const sd = sides[k];
      if (!current(k)) return '';
      if (sd.st === 'fail') {
        const why = k === 'songs' ? LLSongs.failText(sd.err) : LLTitles.failText(sd.err.kind);
        return `<p class="title-note bad"><span class="song-warn" aria-hidden="true">!</span>${esc(why)} <button type="button" class="link-btn" data-media-retry="${k}">Try again</button></p>`;
      }
      if (k === 'songs' || sd.st !== 'done') return '';
      const res = sd.data;
      if (res.missing.includes(k)) return `<p class="title-note">Searching ${KEY_STEPS[k].what} needs a free ${KEY_STEPS[k].name} key. <button type="button" class="link-btn" data-title-keys>Add it in Settings</button></p>`;
      if (res.failed[k]) return `<p class="title-note bad"><span class="song-warn" aria-hidden="true">!</span>${esc(LLTitles.failText(res.failed[k], k))} ${res.failed[k] === 'key' ? '<button type="button" class="link-btn" data-title-keys>Check it in Settings</button>' : `<button type="button" class="link-btn" data-media-retry="${k}">Try again</button>`}</p>`;
      return '';
    }
    // Both keys missing: one note, not two.
    const noKeys = () => ['tmdb', 'rawg'].every((k) => current(k) && sides[k].st === 'done' && sides[k].data.missing.includes(k));
    const titleNotes = () => (noKeys() ? noKeysNote() : sideNotes('tmdb') + sideNotes('rawg'));
    const KIND_NAMES = { songs: 'songs', movies: 'movies', series: 'series', games: 'games' };
    // The results of the open tab. All: each kind under its name, a few rows and "See all".
    function drawResults() {
      if (text().length < 2) {
        resultsEl.innerHTML = '';
        resultsEl.hidden = true;
        return;
      }
      let html = '';
      if (tab === 'all') {
        const parts = [];
        for (const [kind, name] of MEDIA_TABS.slice(1)) {
          const k = sideOf(kind);
          if (!sidesFor('all').includes(k) || !avail(kind)) continue;
          const list = found(kind);
          if (current(k) && sides[k].st === 'busy') parts.push(`<div class="title-group" role="group" aria-label="${name}"><h4>${name} <span class="media-wait">searching…</span></h4></div>`);
          else if (list && list.length) {
            const rows = kind === 'songs' ? songRows(list.slice(0, MEDIA_ALL_MAX)) : titleRows(kind, list.slice(0, MEDIA_ALL_MAX));
            const more = list.length > MEDIA_ALL_MAX ? `<button type="button" class="song-more media-all" data-media-go="${kind}">See all ${list.length} ${KIND_NAMES[kind]}</button>` : '';
            parts.push(`<div class="title-group" role="group" aria-label="${name}"><h4>${name}</h4><ul>${rows}</ul>${more}</div>`);
          }
          if (kind === 'songs') parts.push(sideNotes('songs'));
        }
        if (to) parts.push(titleNotes()); // the notes for TMDB and RAWG, under their kinds
        html = parts.join('');
      } else {
        const list = found(tab);
        html = (list && list.length ? `<ul class="media-list">${tab === 'songs' ? songRows(list) : titleRows(tab, list)}</ul>` : '') + sideNotes(sideOf(tab));
      }
      resultsEl.innerHTML = html;
      resultsEl.hidden = !html;
    }
    function drawTabs() {
      const st = shownTabs();
      tabsEl.hidden = st.length < 2 || text().length < 2;
      for (const [k] of tabs) {
        const b = $(`[data-media-tab="${k}"]`, tabsEl);
        b.hidden = !st.some(([x]) => x === k);
        b.setAttribute('aria-selected', String(k === tab));
        b.tabIndex = k === tab ? 0 : -1;
        const list = k === 'all' ? null : found(k);
        $('[data-media-count]', b).textContent = list ? String(list.length) : '';
      }
    }
    // One line under the box: searching, waiting, how many were found, or nothing.
    function drawStatus() {
      const t = text();
      if (t.length < 2) return setStatus(note);
      const ks = sidesFor(tab);
      const waiting = ks.filter((k) => current(k) && sides[k].wait).map((k) => sides[k])[0];
      if (waiting) return setStatus(`<span class="spin" aria-hidden="true"></span>${esc(waiting.wait)}`);
      if (ks.some((k) => current(k) && sides[k].st === 'busy') && !$('.song-row', resultsEl)) return setStatus('<span class="spin" aria-hidden="true"></span>Searching…');
      if (!ks.every((k) => current(k))) return setStatus(note);
      const n = (tab === 'all' ? MEDIA_TABS.slice(1).map(([k]) => k) : [tab]).reduce((sum, kind) => sum + ((found(kind) || []).length), 0);
      const busy = ks.some((k) => sides[k].st === 'busy');
      if (n) return setStatus(`${plural(n, 'result', 'results')}${busy ? ' so far' : ''}. Press Enter to add the first, or ↓ to choose.`, false, true);
      if (busy) return setStatus('<span class="spin" aria-hidden="true"></span>Searching…');
      // "Nothing found" only after a search that worked: a service that failed, or has no key, says so itself.
      const failed = (k) => sides[k].st === 'fail' || (k !== 'songs' && sides[k].st === 'done' && !!sides[k].data.failed[k]);
      const answered = ks.some((k) => sides[k].st === 'done' && !(k !== 'songs' && (sides[k].data.missing.includes(k) || sides[k].data.failed[k])));
      if (!answered || ks.some(failed)) return setStatus('');
      setStatus(`Nothing found for “${esc(t)}”. <button type="button" class="link-btn" data-media-hand-open>Add it by hand</button>`);
    }
    function draw() {
      fixTab();
      const act = resultsEl.contains(document.activeElement) ? document.activeElement : null;
      const KEEP = ['data-pick', 'data-more', 'data-media-go', 'data-media-retry', 'data-title-keys'];
      const keep = act && KEEP.find((n) => act.hasAttribute(n));
      const had = keep ? `[${keep}="${CSS.escape(act.getAttribute(keep))}"]` : null;
      drawTabs();
      drawResults();
      drawStatus();
      resultsEl.classList.toggle('stale', !sidesFor(tab).every((k) => current(k)));
      drawExtras();
      if (had != null) {
        const back = $(had, resultsEl);
        if (back) back.focus();
      }
    }

    // ---- Searching ----
    const stopTick = (sd) => { clearInterval(sd.tick); sd.tick = 0; sd.wait = ''; };
    function stopSide(sd) {
      if (sd.ctrl) sd.ctrl.abort();
      sd.ctrl = null;
      stopTick(sd);
    }
    function countdown(sd, ms, say) {
      stopTick(sd);
      let left = Math.ceil(ms / 1000);
      sd.wait = say(left);
      drawStatus();
      sd.tick = setInterval(() => {
        left = Math.max(0, left - 1);
        sd.wait = left ? say(left) : '';
        drawStatus();
        if (!left) { clearInterval(sd.tick); sd.tick = 0; }
      }, 1000);
    }
    async function ask(k, t) {
      const sd = sides[k];
      const scope = scopeFor(k);
      if (sd.text === t && sd.scope === scope && (sd.st === 'busy' || sd.st === 'done')) return;
      stopSide(sd);
      const my = ++sd.seq;
      const ctrl = new AbortController();
      Object.assign(sd, { text: t, scope, st: 'busy', data: null, err: null, ctrl });
      draw();
      try {
        let data;
        if (k === 'songs') {
          data = await LLSongs.search(t, { signal: ctrl.signal, onStatus: (st) => { if (my === sd.seq) countdown(sd, st.retryIn, (left) => LLSongs.waitText(st, left)); } });
        } else {
          const known = await titleKeys();
          if (my !== sd.seq) return;
          if (known && !known[k]) data = { movies: [], series: [], games: [], missing: [k], failed: {} }; // no key: nobody is asked
          else {
            data = await LLTitles.search(t, { only: k, kind: scope, signal: ctrl.signal, onStatus: (st) => { if (my === sd.seq) countdown(sd, st.retryIn, (left) => LLTitles.waitText(left)); } });
            if (data.missing.includes(k) && TK.known) TK.known = { ...TK.known, [k]: false };
          }
        }
        if (my !== sd.seq || !host.isConnected) return;
        stopTick(sd);
        Object.assign(sd, { st: 'done', data, ctrl: null });
      } catch (e) {
        if (e.name === 'AbortError' || my !== sd.seq || !host.isConnected) return;
        stopTick(sd);
        Object.assign(sd, { st: 'fail', err: e, ctrl: null }); // a failed search never shows as an empty or old list
      }
      draw();
    }
    function run() {
      const t = text();
      if (t.length < 2) return;
      note = '';
      fixTab();
      for (const k of sidesFor(tab)) ask(k, t);
      draw();
    }
    function stopAll() {
      clearTimeout(timer);
      for (const k of Object.keys(sides)) {
        stopSide(sides[k]);
        sides[k].seq++;
        if (sides[k].st === 'busy') Object.assign(sides[k], blank(), { seq: sides[k].seq });
      }
    }
    function reset(msg) {
      stopAll();
      q.value = '';
      open.clear();
      note = msg || '';
      draw();
    }
    function setTab(k, focusTab) {
      if (!shownTabs().some(([x]) => x === k)) return;
      tab = k;
      run();
      draw();
      if (focusTab) $(`[data-media-tab="${k}"]`, tabsEl).focus();
    }

    // ---- Adding ----
    // A movie or series goes in at once; TMDB's details (director, length, seasons) follow when they come
    // (lookUpTitleDetails), so Done straight after a pick never loses it.
    function pick(id) {
      const [k, a, b] = id.split(':');
      if (k === 's') {
        const g = (found('songs') || [])[Number(a)];
        const v = g && g.versions[Number(b)];
        if (!v) return;
        const rec = LLSongs.record(v, g);
        if (songAdded(rec) || !so.add(rec)) return;
        reset(`Added “${esc(rec.title)}” by ${esc(rec.artist)}.`);
        return q.focus();
      }
      const r = (found(a) || [])[Number(b)];
      if (!r || titleAdded(LLTitles.record(r))) return;
      const rec = LLTitles.record(r, r.kind === 'game' ? {} : null);
      const t = to.add(rec);
      if (!t) return drawStatus();
      reset(`Added “${esc(rec.title)}”.`);
      q.focus();
      if (t.needsDetails) lookUpTitleDetails([t.id], { [t.id]: { rec: t, then: () => host.isConnected && drawList() } });
    }
    // By hand: the kind picks its second field (a song's artist, the others' year).
    function byHand() {
      stopAll();
      const kinds = [so && ['song', 'Song'], ...(to ? Object.entries(LLTitles.KINDS) : [])].filter((x) => x && (!only || x[0] === (MEDIA_KIND[only] || 'song')));
      const want = tab === 'songs' || (tab === 'all' && so) ? 'song' : MEDIA_KIND[tab] || kinds[0][0];
      handEl.innerHTML = `<div class="song-hand" role="group" aria-label="Add by hand">
          <p class="hint">Add it as you know it.</p>
          <div class="hand-pair"><label class="field"><span>Title</span><input type="text" data-hand-title data-no-apply maxlength="200" autocomplete="off"></label>
            <label class="field"${kinds.length === 1 ? ' hidden' : ''}><span>It’s a</span><select data-hand-kind data-no-apply>${kinds.map(([k, n]) => `<option value="${k}"${k === want ? ' selected' : ''}>${n.toLowerCase()}</option>`).join('')}</select></label></div>
          <label class="field" data-hand-for="song"><span>Artist <em>(optional)</em></span><input type="text" data-hand-artist data-no-apply maxlength="200" autocomplete="off"></label>
          <label class="field" data-hand-for="title"><span>Year <em>(optional)</em></span><input type="text" inputmode="numeric" data-hand-year data-no-apply maxlength="4" autocomplete="off"></label>
          <p class="form-err" data-hand-err hidden></p>
          <div class="song-hand-btns"><button type="button" class="btn small primary" data-hand-add>Add</button><button type="button" class="btn small ghost" data-hand-cancel>Cancel</button></div>
        </div>`;
      const kindEl = $('[data-hand-kind]', handEl);
      const fields = () => {
        const song = kindEl.value === 'song';
        $('[data-hand-for="song"]', handEl).hidden = !song;
        $('[data-hand-for="title"]', handEl).hidden = song;
      };
      kindEl.addEventListener('change', fields);
      fields();
      drawExtras();
      const t = $('[data-hand-title]', handEl);
      t.value = text();
      t.focus();
      t.select();
    }
    function closeHand(focus) {
      handEl.innerHTML = '';
      drawExtras();
      if (focus) q.focus();
    }
    function addByHand() {
      const t = $('[data-hand-title]', handEl);
      const err = $('[data-hand-err]', handEl);
      const kind = $('[data-hand-kind]', handEl).value;
      const title = t.value.trim();
      const say = (msg, el) => { err.textContent = msg; err.hidden = false; el.focus(); };
      if (!title) return say(kind === 'song' ? 'Add the song’s name.' : 'Add its title.', t);
      let added;
      if (kind === 'song') {
        const rec = LLSongs.byHand(title, $('[data-hand-artist]', handEl).value.trim());
        added = songAdded(rec) || so.add(rec);
      } else {
        const year = $('[data-hand-year]', handEl).value.trim();
        if (year && !(/^\d{4}$/.test(year) && +year >= 1850 && +year <= new Date().getFullYear() + 5)) return say('The year needs 4 numbers, like 1997.', $('[data-hand-year]', handEl));
        const rec = LLTitles.byHand(title, kind, year);
        added = titleAdded(rec) || to.add(rec);
      }
      if (!added) return;
      closeHand(false);
      reset(`Added “${esc(title)}”.`);
      q.focus();
    }

    // ---- Keys and clicks ----
    if (!canSearch) {
      q.disabled = true;
      q.placeholder = 'Search needs AllMyLife’s app or Start AllMyLife.cmd';
    }
    q.addEventListener('input', () => {
      clearTimeout(timer);
      if (handEl.firstChild) closeHand(false);
      note = '';
      for (const sd of Object.values(sides)) {
        if (sd.st === 'busy' && sd.text !== text()) { // e.g. Apple waiting to retry words no longer in the box
          stopSide(sd);
          sd.seq++;
          Object.assign(sd, blank(), { seq: sd.seq });
        }
      }
      if (text().length < 2) {
        stopAll();
        return draw();
      }
      draw();
      timer = setTimeout(run, PAUSE);
    });
    const focusables = () => $$('.song-row, .song-more', resultsEl);
    q.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault(); // never Done: Enter here adds the top result
        e.stopPropagation();
        if (e.ctrlKey || e.metaKey) return done();
        if (text().length < 2) return;
        const first = sidesFor(tab).every((k) => current(k)) && $('.song-row:not([aria-disabled="true"])', resultsEl);
        if (first) pick(first.dataset.pick);
        else {
          clearTimeout(timer);
          run();
        }
      } else if (e.key === 'ArrowDown' && focusables().length) {
        e.preventDefault();
        focusables()[0].focus();
      } else if (e.key === 'Escape' && q.value) {
        e.preventDefault();
        e.stopPropagation(); // clears the box; the next Esc closes the form
        reset('');
      }
    });
    tabsEl.addEventListener('keydown', (e) => {
      const st = shownTabs();
      const i = st.findIndex(([k]) => k === tab);
      const go = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: st.length - 1 }[e.key];
      if (go != null) {
        e.preventDefault();
        e.stopPropagation();
        setTab(st[(go + st.length) % st.length][0], true);
      } else if (e.key === 'ArrowDown' && focusables().length) {
        e.preventDefault();
        e.stopPropagation();
        focusables()[0].focus();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        q.focus();
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== ' ') {
        e.stopPropagation(); // typing goes back to the box, never to the app's shortcuts
        q.focus();
      }
    });
    resultsEl.addEventListener('keydown', (e) => {
      const all = focusables();
      const i = all.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        const j = i + (e.key === 'ArrowDown' ? 1 : -1);
        if (j < 0) q.focus();
        else if (all[j]) all[j].focus();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        q.focus();
      } else if (e.key === 'Enter' && i >= 0) {
        e.preventDefault(); // the row's own click, never the form's Done
        e.stopPropagation();
        all[i].click();
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== ' ') {
        e.stopPropagation();
        q.focus();
      }
    });
    handEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('input')) {
        e.preventDefault();
        e.stopPropagation();
        addByHand();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeHand(true);
      }
    });
    host.addEventListener('click', (e) => {
      const p = e.target.closest('[data-pick]');
      if (p) {
        if (p.getAttribute('aria-disabled') !== 'true') pick(p.dataset.pick);
        return;
      }
      const tb = e.target.closest('[data-media-tab]');
      if (tb) return setTab(tb.dataset.mediaTab, true);
      const go = e.target.closest('[data-media-go]');
      if (go) {
        setTab(go.dataset.mediaGo, false);
        const first = focusables()[0];
        return first ? first.focus() : q.focus();
      }
      const m = e.target.closest('[data-more]');
      if (m) {
        const g = (found('songs') || [])[Number(m.dataset.more)];
        if (!g) return;
        if (open.has(g.key)) open.delete(g.key);
        else open.add(g.key);
        drawResults();
        const again = $(`[data-more="${m.dataset.more}"]`, resultsEl);
        if (again) again.focus();
        return;
      }
      const rs = e.target.closest('[data-song-remove]');
      if (rs) return so.remove(Number(rs.dataset.songRemove));
      const rt = e.target.closest('[data-title-remove]');
      if (rt) return to.remove(Number(rt.dataset.titleRemove));
      const retry = e.target.closest('[data-media-retry]');
      if (retry) {
        const k = retry.dataset.mediaRetry;
        if (k !== 'songs') LLTitles._cache.clear();
        Object.assign(sides[k], { text: '', st: 'idle' });
        run();
        q.focus(); // the button goes with the old results: the keyboard stays in the box
      }
      // Settings has the keys. Opening it closes the form, which keeps what you typed, as a click outside does.
      else if (e.target.closest('[data-title-keys]')) openSettings('keys');
      else if (e.target.closest('[data-media-hand-open]')) byHand();
      else if (e.target.closest('[data-hand-add]')) addByHand();
      else if (e.target.closest('[data-hand-cancel]')) closeHand(true);
    });
    drawList();
    draw();
    if (to && canSearch) titleKeys().then(() => host.isConnected && draw()); // which kinds can be searched
    return {
      draw: () => { drawList(); drawResults(); },
      stop: () => stopAll(),
    };
  }

  // ---- Your library: one tight list beside the timeline (redesigned 2.12.0, docs/mockups/library-details) ----
  // Everything attached to memories (movies, series, games and songs), a row each, grouped by the chapter of
  // your life it falls in (else its year; undated last). A click opens a row where it stands, with the item's
  // full details (libOpenHtml), and lights up its memories on the timeline (a 'lib' highlight, like On this
  // day's); the timeline itself never moves. The panel takes the day sheet's slot. Looking around saves
  // nothing; ticked rows can be deleted together (libDelete, one Undo step), and a row can be dragged onto a memory.
  const libEl = $('#libPanel');
  // sel: the key of the open row; full: its texts shown in full; pick: the keys of the ticked rows; anchor: the
  // last one ticked, where Shift + click starts; shown: the keys listed; frame and rows: what the list was last
  // drawn from, so only rows that changed are drawn again; form: the row whose Edit form is open.
  const LB = { open: false, kind: 'all', sort: 'life', q: '', sel: null, full: new Set(), prevFilter: null, opener: null, pick: new Set(), anchor: null, shown: [], frame: null, rows: [], form: null };
  const LIB_KINDS = [['all', 'All'], ['movie', 'Movies'], ['series', 'Series'], ['game', 'Games'], ['music', 'Music']];
  const LIB_SORTS = [['life', 'Along your life'], ['stars', 'Your stars'], ['title', 'A to Z']];
  // Which memories hold each movie, series, game and song, from one pass over the memories, kept until
  // the timeline changes (a step, Undo, a save from elsewhere): typing in the find box or picking a row
  // never goes through every memory once per item again.
  let libUseIdx = null;
  function libUse() {
    const evs = S.data.events;
    const k = libUseIdx;
    if (k && k.evs === evs && k.n === evs.length && k.at === S.data.updatedAt && k.seq === Hist.seq) return k;
    const titles = new Map();
    const songs = new Map();
    const add = (map, id, e) => (map.get(id) || map.set(id, []).get(id)).push(e);
    for (const e of evs) {
      if (Array.isArray(e.titles)) for (const id of new Set(e.titles)) add(titles, id, e);
      if (Array.isArray(e.songs)) for (const id of new Set(e.songs)) add(songs, id, e);
    }
    libUseIdx = { evs, n: evs.length, at: S.data.updatedAt, seq: Hist.seq, titles, songs };
    return libUseIdx;
  }
  function libItems() {
    const byStart = (a, b) => (a.start ? extent(a).a : Infinity) - (b.start ? extent(b).a : Infinity);
    const use = libUse();
    const items = [];
    for (const t of S.data.titles || []) {
      const evs = [...(use.titles.get(t.id) || [])].sort(byStart);
      if (evs.length) items.push({ key: `t:${t.id}`, kind: t.kind, t, evs, find: `${t.title} ${t.original || ''} ${t.by || ''} ${(t.cast || []).join(' ')} ${(t.platforms || []).join(' ')}`.toLowerCase() });
    }
    for (const s of S.data.songs || []) {
      const evs = [...(use.songs.get(s.id) || [])].sort(byStart);
      if (evs.length) items.push({ key: `s:${s.id}`, kind: 'music', s, evs, find: `${s.title} ${s.artist} ${s.album}`.toLowerCase() });
    }
    for (const it of items) {
      it.own = it.evs.filter((e) => e.solo);
      it.hosts = it.evs.filter((e) => !e.solo);
      // What places it, and dates its row: when you watched, played or listened to it, else its first memory.
      it.main = it.own.find((e) => e.start) || it.evs[0];
      it.at = it.main.start ? extent(it.main).a : Infinity;
      it.stars = it.main.rating || (it.own.find((e) => e.rating) || {}).rating || 0;
    }
    const title = new Intl.Collator(undefined, { numeric: true }).compare;
    const byTitle = (a, b) => title(libRec(a).title, libRec(b).title);
    const byLife = (a, b) => (a.at === b.at ? 0 : a.at - b.at) || byTitle(a, b);
    items.sort(LB.sort === 'stars' ? (a, b) => b.stars - a.stars || byLife(a, b) : LB.sort === 'title' ? (a, b) => byTitle(a, b) || byLife(a, b) : byLife);
    return items;
  }
  const libRec = (it) => it.t || it.s;
  const libItemOf = (it) => ({ kind: it.s ? 'song' : it.t.kind, rec: libRec(it) }); // as the item card knows it (soloOf)
  // The chapter a moment falls in (the latest-starting one that covers it), or null.
  function libChapter(t) {
    let best = null;
    for (const c of S.data.chapters || []) {
      const e = extent(c);
      if (t >= e.a && t < e.b && (!best || e.a > extent(best).a)) best = c;
    }
    return best;
  }
  function libHeading(it) {
    if (LB.sort === 'title') return { key: 'title', title: '' };
    if (LB.sort === 'stars') return { key: `r:${it.stars}`, title: it.stars ? `${starsWord(it.stars)} ${it.stars > 1 ? 'stars' : 'star'}` : 'Not rated yet', sub: '' };
    return Number.isFinite(it.at) ? lifeHeading(it.at) : { key: 'undated', title: 'Not placed on your timeline yet', sub: '' };
  }
  // A day's heading in a list along your life (also in Your photos): its chapter, else its year.
  function lifeHeading(t) {
    const c = libChapter(t);
    if (c) {
      const e = extent(c);
      const y1 = new Date(e.a).getUTCFullYear();
      const y2 = c.ongoing ? 'now' : new Date(e.b - 1).getUTCFullYear();
      const a1 = ageAt(e.a);
      const a2 = c.ongoing ? null : ageAt(e.b - 1);
      const ages = a1 == null || a1 < 0 ? '' : a2 == null ? ` · from age ${a1}` : a1 === a2 ? ` · age ${a1}` : ` · age ${a1}–${a2}`;
      return { key: `c:${c.id}`, title: c.name, sub: `${y1 === y2 ? y1 : `${y1}–${y2}`}${ages}`, color: c.color };
    }
    const y = new Date(t).getUTCFullYear();
    const age = ageAt(t);
    return { key: `y:${y}`, title: String(y), sub: age != null && age >= 0 ? `age ${age}` : '' };
  }
  // An item's facts (Ali, 15 Dec 2026): the kind and year; a series' seasons, a song's artist and album.
  // No length, platforms or director. A row shows fewer (libRowMeta): its icon says the kind.
  function libMeta(it) {
    if (it.s) return ['Song', it.s.artist, it.s.album ? `${it.s.album}${it.s.year ? ` (${it.s.year})` : ''}` : it.s.year].filter(Boolean);
    const t = it.t;
    return [LLTitles.KINDS[t.kind], LLTitles.yearsText(t), t.kind === 'series' && t.seasons ? `${t.seasons} ${t.seasons === 1 ? 'season' : 'seasons'}` : '', t.byHand ? 'Added by hand' : ''].filter(Boolean);
  }
  function libRowMeta(it) {
    if (it.s) return [it.s.artist, it.s.year].filter(Boolean);
    const t = it.t;
    return [LLTitles.yearsText(t), t.kind === 'series' && t.seasons ? plural(t.seasons, 'season', 'seasons') : ''].filter(Boolean);
  }
  // A row's date, short enough for its column: "23 Dec 2017", "Mar–Jun 2020", "2016–now".
  function libRowDate(e) {
    if (!isPeriod(e)) return fmtD(e.start);
    const a = parseD(e.start);
    const z = e.ongoing ? null : parseD(e.end);
    if (!z) return `${a.y}–now`;
    if (a.y !== z.y) return `${a.y}–${z.y}`;
    return !a.m || !z.m ? String(a.y) : a.m === z.m ? `${MONTHS[a.m - 1]} ${a.y}` : `${MONTHS[a.m - 1]}–${MONTHS[z.m - 1]} ${a.y}`;
  }
  const libFilter = (it) => ({ type: 'lib', id: it.key, ids: new Set(it.evs.map((e) => e.id)) });
  function openLibrary() {
    if (T.on) return; // the tour's card would cover it
    closePopover();
    hideTooltip();
    hideCtx();
    menu.hidden = true;
    if (S.sheet) closeDaySheet();
    if (O.open) closeOnThisDay({ restoreFocus: false });
    if (PP.open) closePeople({ restoreFocus: false });
    if (PH.open) closePhotos({ restoreFocus: false });
    if (!LB.open) {
      LB.opener = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
      LB.prevFilter = S.filter && S.filter.type !== 'lib' ? S.filter : null;
      LB.q = '';
      LB.sel = null;
      LB.full.clear();
      LB.pick.clear();
      LB.anchor = null;
    }
    LB.open = true;
    LB.frame = null;
    LB.form = null;
    libEl.hidden = false;
    libEl.innerHTML = `<div class="ds-head lib-head">
        <div class="lib-title"><h2 id="libTitle">Your library</h2><button type="button" class="x" data-lib-close aria-label="Close Your library" title="Close (Esc)">×</button></div>
        <div class="lib-kinds" role="group" aria-label="Show">${LIB_KINDS.map(([k, n]) => `<button type="button" class="chip" data-lib-kind="${k}" aria-pressed="${LB.kind === k}">${n}<span data-lib-count="${k}"></span></button>`).join('')}</div>
        <div class="lib-tools"><div class="song-box lib-find"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5.5"/><path d="m13 13 4 4"/></svg><input type="search" data-lib-q placeholder="Find in your library" aria-label="Find in your library" autocomplete="off" spellcheck="false"></div>
          <select class="fbi-sel" data-lib-sort aria-label="Order">${LIB_SORTS.map(([k, n]) => `<option value="${k}"${LB.sort === k ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
      </div>
      <div class="ds-page lib-page" tabindex="-1"><div data-lib-list></div><p class="song-credit lib-credit"><span>${TITLE_CREDIT}</span></p></div>
      <div class="lib-more" data-lib-more></div>
      <div class="pho-bar lib-bar" data-lib-bar hidden></div>`;
    renderLibrary();
    requestRender();
    // The keyboard goes to the find box (to the page when there's nothing to find yet).
    setTimeout(() => {
      if (!LB.open) return;
      const f = $('[data-lib-q]', libEl);
      (f && !f.closest('[hidden]') ? f : $('.lib-page', libEl)).focus({ preventScroll: true });
    }, 0);
  }
  function closeLibrary({ restoreFocus = true } = {}) {
    if (!LB.open) return;
    const had = libEl.contains(document.activeElement) || document.activeElement === document.body;
    LB.open = false;
    LB.sel = null;
    LB.form = null;
    LB.frame = null;
    LB.rows = [];
    LB.pick.clear();
    LB.anchor = null;
    libEl.hidden = true;
    libEl.innerHTML = '';
    if (!S.filter || S.filter.type === 'lib') S.filter = LB.prevFilter;
    LB.prevFilter = null;
    renderFilterBar();
    renderLensBar();
    requestRender();
    if (restoreFocus && had) {
      const back = LB.opener && LB.opener.isConnected && !libEl.contains(LB.opener) && LB.opener.offsetParent !== null ? LB.opener : null;
      (back || lanesSvg).focus({ preventScroll: true });
    }
    LB.opener = null;
  }
  // What the keyboard can be on in a row, as the attribute that finds it again after a redraw.
  const LIB_PARTS = ['data-lib-tick', 'data-ev', 'data-lib-edit', 'data-lib-do', 'data-lib-full', 'data-pic'];
  function renderLibrary() {
    if (!LB.open) return;
    // Rows are drawn anew (a title's details came, say): the keyboard stays on the same row, tick, pill or button.
    const was = document.activeElement;
    let back = '';
    let row = '';
    if (was && $('.lib-page', libEl) !== was && libEl.contains(was)) {
      const li = was.closest('.lib-item');
      if (li) {
        const at = `.lib-item:has([data-lib-item="${CSS.escape($('.lib-row', li).dataset.libItem)}"]) `;
        const part = LIB_PARTS.find((a) => was.hasAttribute(a));
        const own = was.closest('[data-lib-own]');
        row = `${at}.lib-row`;
        back = `${at}${own ? `[data-lib-own="${CSS.escape(own.dataset.libOwn)}"] ` : ''}${was.matches('[data-stars]') ? '[data-stars]' : part ? `[${part}="${CSS.escape(was.getAttribute(part))}"]` : '.lib-row'}`;
      } else back = ['libAct', 'libAdd'].map((k) => (was.dataset[k] ? `[data-lib-${k.slice(3).toLowerCase()}="${was.dataset[k]}"]` : '')).join('');
    }
    drawLibrary();
    libMarks();
    libFit();
    if (was && back && !was.isConnected) ($(back, libEl) || (row && $(row, libEl)) || $('.lib-page', libEl)).focus({ preventScroll: true });
  }
  // Does something that may open, close or redraw rows above this one, and keeps it where it is on screen.
  function libKeep(key, fn) {
    const rowOf = () => $(`[data-lib-item="${CSS.escape(key)}"]`, libEl);
    const topOf = () => (rowOf() ? rowOf().closest('.lib-item').getBoundingClientRect().top : null);
    const was = topOf();
    fn();
    const now = topOf();
    if (was != null && now != null) $('.lib-page', libEl).scrollTop += now - was;
    return rowOf();
  }
  function drawLibrary() {
    LB.shown = [];
    const list = $('[data-lib-list]', libEl);
    if (!list) return;
    const all = libItems();
    for (const [k] of LIB_KINDS) {
      const n = k === 'all' ? all.length : all.filter((it) => it.kind === k).length;
      const c = $(`[data-lib-count="${k}"]`, libEl);
      if (c) c.textContent = n ? ` ${n}` : '';
    }
    $$('[data-lib-kind]', libEl).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.libKind === LB.kind)));
    // A ticked or open row whose memories are gone, or that the step took away, is neither any more.
    if (LB.pick.size) {
      const keys = new Set(all.map((it) => it.key));
      for (const k of LB.pick) if (!keys.has(k)) LB.pick.delete(k);
    }
    if (LB.sel && !all.some((it) => it.key === LB.sel)) libSelect(null);
    else if (LB.sel) {
      const it = all.find((x) => x.key === LB.sel);
      if (S.filter && S.filter.type === 'lib') S.filter = libFilter(it);
    }
    // A whole list at once (listui.js), and details for titles that have only a name. Songs can't come as a list yet.
    const film = LB.kind === 'movie' || LB.kind === 'series';
    const bareFilms = LB.kind === 'all' || film ? LLListUI.plain('film').length : 0;
    const bareGames = LB.kind === 'all' || LB.kind === 'game' ? LLListUI.plain('game').length : 0;
    const lookUp = (n, kind, one, many) => (n ? `<button type="button" class="link-btn" data-lib-add="${kind}">Look up ${plural(n, one, many)} without details</button>` : '');
    const more = $('[data-lib-more]', libEl);
    more.innerHTML = LB.kind === 'music' ? '' : `<button type="button" class="link-btn" data-lib-add="list">Add a list${LB.kind === 'all' ? '' : ` of ${LB.kind === 'movie' ? 'movies' : LB.kind === 'series' ? 'series' : 'games'}`}…</button>${lookUp(bareFilms, 'film', 'movie or series', 'movies and series')}${lookUp(bareGames, 'game', 'game', 'games')}`;
    // Nothing yet: the kinds, the find box and the order would do nothing, so they wait until there is something.
    $('.lib-kinds', libEl).hidden = !all.length;
    $('.lib-tools', libEl).hidden = !all.length;
    const bare = (html) => {
      LB.frame = null;
      LB.rows = [];
      list.innerHTML = html;
    };
    if (!all.length) return bare(`<div class="lib-empty"><p class="ds-empty">Nothing in your library yet.</p><p>Choose <b>Add memory</b>, then <b>Movie</b>, <b>Series</b>, <b>Song</b> or <b>Game</b>, or add one to a memory while you edit it. Everything you add shows here, in the order of your life.</p></div>`);
    const shownItems = all.filter((it) => (LB.kind === 'all' || it.kind === LB.kind) && (!LB.q || it.find.includes(LB.q) || it.evs.some((e) => e.title.toLowerCase().includes(LB.q))));
    if (!shownItems.length) {
      const kindName = (LIB_KINDS.find(([k]) => k === LB.kind) || [])[1];
      return bare(`<p class="lib-none">${LB.q ? `Nothing matches “${esc(LB.q)}”.` : `No ${esc(kindName.toLowerCase())} yet.`}</p>`);
    }
    LB.shown = shownItems.map((it) => it.key);
    list.classList.toggle('no-stars', !all.some((it) => it.stars)); // nothing rated yet: the titles get that room
    const groups = [];
    for (const it of shownItems) {
      const h = libHeading(it);
      if (!groups.length || groups[groups.length - 1].h.key !== h.key) groups.push({ h, keys: [] });
      groups[groups.length - 1].keys.push(it.key);
    }
    const rows = shownItems.map((it) => (it.key === LB.sel ? libOpenHtml(it) : libRowHtml(it)));
    const frame = JSON.stringify(groups);
    const make = (html) => {
      const t = document.createElement('template');
      t.innerHTML = html;
      return document.importNode(t.content, true);
    };
    if (frame === LB.frame) {
      // The same rows in the same places: only those that changed are drawn again.
      const lis = $$('.lib-item', list);
      rows.forEach((html, i) => {
        if (html === LB.rows[i]) return;
        const next = make(html);
        libKeepPictures(lis[i], next);
        libWire(next);
        lis[i].replaceWith(next);
      });
    } else {
      let i = 0;
      const next = make(groups.map(({ h, keys }) => `<section class="lib-group">${h.title ? `<h3>${h.color ? `<i style="background:${h.color}"></i>` : ''}<span dir="auto">${esc(h.title)}</span>${h.sub ? `<small>${esc(h.sub)}</small>` : ''}</h3>` : ''}<ul>${keys.map(() => rows[i++]).join('')}</ul></section>`).join(''));
      libKeepPictures(list, next);
      libWire(next);
      list.replaceChildren(next);
    }
    LB.frame = frame;
    LB.rows = rows;
  }
  // Pictures already loaded move into the new rows, so nothing flickers.
  function libKeepPictures(from, to) {
    const have = new Map();
    for (const img of $$('img', from)) if (!have.has(img.getAttribute('src'))) have.set(img.getAttribute('src'), img);
    for (const img of $$('img', to)) {
      const old = have.get(img.getAttribute('src'));
      if (!old) continue;
      have.delete(img.getAttribute('src'));
      img.replaceWith(old);
    }
  }
  const libWire = (root) => $$('[data-lib-own] [data-stars]', root).forEach((el) => wireStars(el, { id: el.closest('[data-lib-own]').dataset.libOwn }));
  const libTick = (title) => `<button type="button" class="lib-tick" data-lib-tick role="checkbox" aria-label="Select ${esc(title)}" title="Select"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.5 10.5 3 3 6-7"/></svg></button>`;
  const libCover = (it, size) => (it.t ? titleCover(it.t, size) : songCover(LLSongs.coverOf(it.s.cover), size));
  // A row: cover, kind, title over its year (a song's artist), your stars and the date that places it. With no
  // cover, the title's first letter stands in for it: the kind's icon is right beside it.
  function libRowHtml(it) {
    const { kind, rec } = libItemOf(it);
    const e = it.main;
    const note = !e.start ? '' : !e.solo ? 'In a memory' : itemVerb(e, kind) === 'Released' ? 'Released' : '';
    return `<li class="lib-item">
        <button type="button" class="lib-row" draggable="true" data-lib-item="${esc(it.key)}" aria-expanded="false">
          <span class="lib-cov">${libCover(it, 's')}<i aria-hidden="true">${esc(Array.from(rec.title.trim())[0] || '')}</i></span>
          <span class="lib-kind" role="img" aria-label="${ITEM_KINDS[kind].name}">${KIND_ICON[kind] || SONG_NOTE}</span>
          <span class="song-txt"><b dir="auto">${esc(rec.title)}</b><span class="song-meta" dir="auto">${songMeta(libRowMeta(it))}</span></span>
          ${it.stars ? `<span class="lib-stars" role="img" aria-label="${ratingText(it.stars)}" style="--v:${it.stars * 20}%"></span>` : '<span class="lib-stars-none"></span>'}
          <span class="lib-when">${e.start ? esc(libRowDate(e)) : ''}${note ? `<small>${note}</small>` : ''}</span>
        </button>${libTick(rec.title)}
      </li>`;
  }
  // The open row: the wide picture melting into the card, the cover, the title (its button closes it again),
  // then everything about it. The item card's own pieces (itemFill, itemWhen, itemPics, starsMarkup), so it
  // reads the same in both. On your timeline more than once: each time has its own date, stars, notes and pictures.
  function libOpenHtml(it) {
    const item = libItemOf(it);
    const { kind, rec } = item;
    const { fill, soft } = itemFill(item);
    const story = itemStory(item);
    const first = it.own.includes(it.main) ? it.main : it.own[0];
    const shown = (it.own.find((e) => e.start) || it.evs.find((e) => e.start) || {}).id;
    const own = (e) => {
      const again = e !== first;
      const pics = itemPics(e);
      const nUp = pics.length > 4 ? 3 : pics.length;
      const when = itemWhen(e, kind);
      return `<div class="lib-own" data-lib-own="${e.id}">
          <p class="lib-date">${CAL_ICON}<span>${esc(again ? `Also ${when[0].toLowerCase()}${when.slice(1)}` : when)}</span>${again ? `<button type="button" class="link-btn" data-lib-do="edit" data-lib-edit="${e.id}">Edit</button>` : ''}</p>
          ${again ? starsMarkup(e.rating) : libText('story', story)}
          ${libText(`n:${e.id}`, String(e.notes || '').trim(), 'is-notes')}
          ${pics.length ? `<div class="lib-pics">${pics.slice(0, nUp).map((x, i) => itemPicBtn(x, i, 'peek-thumb')).join('')}${pics.length > nUp ? `<button type="button" class="peek-thumb peek-plus" data-pic="${nUp}" aria-label="See ${pics.length - nUp} more" title="See them">+${pics.length - nUp}</button>` : ''}</div>` : ''}
        </div>`;
    };
    const layer = itemLayer(kind);
    return `<li class="lib-item open"><div class="lib-card${fill ? '' : ' plain'}${soft ? ' soft' : ''} k-${kind}" style="--kc:${layer ? layer.color : ITEM_KINDS[kind].color}">
        <div class="lib-pic" aria-hidden="true">${fill ? `<img src="${esc(fill)}" alt="" referrerpolicy="no-referrer" draggable="false">` : ''}</div>
        <div class="lib-hero">${libCover(it, 'l')}<div class="lib-id">
          <button type="button" class="lib-row" draggable="true" data-lib-item="${esc(it.key)}" aria-expanded="true"><b dir="auto">${esc(rec.title)}</b><span class="song-meta" dir="auto">${songMeta(libMeta(it))}</span><span class="lib-up" aria-hidden="true">${ICON.chev}</span></button>
          ${first ? `<div data-lib-own="${first.id}">${starsMarkup(first.rating)}</div>` : ''}
        </div></div>
        <div class="lib-body">
          ${first ? [first, ...it.own.filter((e) => e !== first)].map(own).join('') : libText('story', story)}
          ${it.hosts.length ? `<div class="ml-mems"><span class="lbl">Part of</span><div>${it.hosts.map((e) => `<button type="button" class="ml-mem" data-ev="${e.id}" title="Open this memory on your timeline"><i style="background:${evColor(e)}"></i><span dir="auto">${esc(e.title)}</span><small>${esc(e.start ? whenText(e) : 'Unplaced')}</small></button>`).join('')}</div></div>` : ''}
          <div class="lib-acts">
            <button type="button" class="btn ghost danger" data-lib-do="del"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 6h12M8 6V4.5h4V6M5.5 6l.8 10a1.5 1.5 0 0 0 1.5 1.4h4.4a1.5 1.5 0 0 0 1.5-1.4l.8-10M8.5 9v5M11.5 9v5"/></svg>Delete</button>
            ${shown ? `<button type="button" class="btn outline" data-lib-do="show" data-lib-show="${shown}"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="5"/><path d="M10 2.5V6M10 14v3.5M2.5 10H6M14 10h3.5"/></svg>Show on timeline</button>` : ''}
            ${first ? `<button type="button" class="btn primary" data-lib-do="edit" data-lib-edit="${first.id}">${ICON.pencil}Edit</button>` : ''}
          </div>
        </div>
      </div>${libTick(rec.title)}</li>`;
  }
  // A synopsis or your notes: cut to three lines, with More only when there is more (libFit).
  function libText(id, text, cls = '') {
    if (!text) return '';
    const full = LB.full.has(id);
    return `<div class="lib-text"><p class="item-syn ${cls}${full ? '' : ' cut'}" dir="auto">${esc(text)}</p><button type="button" class="link-btn" data-lib-full="${id}" aria-label="${full ? 'Less' : 'More'} of ${id === 'story' ? 'the story' : 'your notes'}" aria-expanded="${full}"${full ? '' : ' hidden'}>${full ? 'Less' : 'More'}</button></div>`;
  }
  function libFit() {
    for (const el of $$('.lib-text .item-syn.cut', libEl)) el.nextElementSibling.hidden = el.scrollHeight <= el.clientHeight + 1;
  }
  // How the rows look as they are now (open, ticked), and the bar under the list while any is ticked.
  function libMarks() {
    const n = LB.pick.size;
    libEl.classList.toggle('picking', n > 0);
    for (const li of $$('.lib-item', libEl)) {
      const row = $('.lib-row', li);
      const key = row.dataset.libItem;
      const lit = LB.sel === key;
      const on = LB.pick.has(key);
      li.classList.toggle('on', lit || on);
      li.classList.toggle('picked', on);
      // A click opens or closes the row; while any is ticked, it ticks.
      if (n) row.setAttribute('aria-pressed', String(on));
      else row.removeAttribute('aria-pressed');
      row.title = n ? '' : `${$('b', row).textContent}\n${lit ? 'Click to close' : 'Click for its details'}. Drag it onto a memory to add it there.`;
      $('[data-lib-tick]', li).setAttribute('aria-checked', String(on));
    }
    $('[data-lib-more]', libEl).hidden = n > 0 || LB.kind === 'music';
    const bar = $('[data-lib-bar]', libEl);
    bar.hidden = !n;
    const here = LB.shown.filter((k) => LB.pick.has(k)).length;
    const held = bar.contains(document.activeElement);
    // Ticked ones that a kind or the find box hides are still deleted, so the bar says so.
    bar.innerHTML = !n ? '' : `<span class="pho-n" aria-live="polite">${fmtInt(n)} selected${here < n ? `<small>${fmtInt(n - here)} not shown</small>` : ''}</span>
      <button type="button" class="btn danger-text" data-lib-act="del">Delete</button>
      <span class="sp"></span>
      ${here < LB.shown.length ? '<button type="button" class="link-btn" data-lib-act="all">Select all</button>' : ''}
      <button type="button" class="link-btn" data-lib-act="clear">Clear</button>`;
    // Its button is gone: the keyboard stays in the panel, or the next Delete would be the timeline's.
    if (held) ($('[data-lib-act="clear"]', bar) || $('.lib-page', libEl)).focus({ preventScroll: true });
  }
  // Ticks rows, or takes their ticks away. The open row closes first: while rows are ticked, a click ticks.
  function libPick(keys, on) {
    const shut = !!LB.sel;
    if (shut) libSelect(null);
    for (const k of keys) {
      if (on) LB.pick.add(k);
      else LB.pick.delete(k);
    }
    if (shut) renderLibrary();
    else libMarks();
  }
  function libUnpick() {
    LB.anchor = null;
    libPick([...LB.pick], false);
  }
  // Opens a row where it stands (or closes it), the rest of the list keeping its place; then just enough of a
  // scroll to show all of it with the row before and the row after. The timeline stays where it is.
  function libToggle(key, open = LB.sel !== key) {
    LB.full.clear();
    if (open) { // never an open row beside ticked ones (Show me, after adding one): Delete would take those
      LB.pick.clear();
      LB.anchor = null;
    }
    const it = libSelect(open ? key : null);
    const row = libKeep(key, renderLibrary);
    if (!row) return;
    row.focus({ preventScroll: true });
    if (!it) return;
    askItemDetails(libItemOf(it), refreshLibrary);
    const page = $('.lib-page', libEl);
    const p = page.getBoundingClientRect();
    const r = row.closest('.lib-item').getBoundingClientRect();
    const near = 44; // a row's height
    const up = r.top - (p.top + near);
    const by = up < 0 ? up : Math.min(Math.max(0, r.bottom + near - p.bottom), up);
    if (Math.abs(by) > 1) page.scrollBy({ top: by, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  // Deletes every ticked movie, series, game and song: the ones on their own go, and a memory that holds
  // one stays, without it (asked first, since it changes that memory). One Undo step. `only`: the open row's Delete.
  async function libDelete(only = null) {
    closePopover(); // an open form saves first
    const find = () => {
      const items = libItems().filter((it) => (only ? it.key === only : LB.pick.has(it.key)));
      return { items, inside: items.filter((it) => it.evs.some((e) => !e.solo)), hosts: [...new Set(items.flatMap((it) => it.evs.filter((e) => !e.solo)))] };
    };
    const { items, inside, hosts } = find();
    if (!items.length) return;
    const kinds = new Set(items.map((it) => it.kind));
    const [one, many] = (kinds.size === 1 && { movie: ['movie', 'movies'], series: ['series', 'series'], game: ['game', 'games'], music: ['song', 'songs'] }[items[0].kind]) || ['item', 'items'];
    const nOf = (n) => `${fmtInt(n)} ${n === 1 ? one : many}`;
    const what = items.length === 1 ? `“${shortName((items[0].t || items[0].s).title)}”` : nOf(items.length);
    if (hosts.length) {
      const k = inside.length;
      const which = items.length === 1 ? 'It’s' : k === items.length ? 'They’re' : `${fmtInt(k)} of them ${k === 1 ? 'is' : 'are'}`;
      const where = hosts.length === 1 ? `your memory “${shortName(hosts[0].title)}”. The memory stays` : `${fmtInt(hosts.length)} memories. Those memories stay`;
      const ok = await confirmBox(`Delete ${what}?`, `${which} also in ${where}, without ${k === 1 ? 'it' : 'them'}.`);
      if (!ok || !LB.open) return;
    }
    // Looked up again: the timeline may have changed (in another window) while the question was open.
    const now = find();
    if (!now.items.length) return libMarks();
    const titles = new Set(now.items.filter((it) => it.t).map((it) => it.t.id));
    const songs = new Set(now.items.filter((it) => it.s).map((it) => it.s.id));
    const gone = new Set(now.items.flatMap((it) => it.evs.filter((e) => e.solo).map((e) => e.id)));
    const stamp = nowIso();
    for (const e of now.hosts) {
      for (const [list, ids] of [['titles', titles], ['songs', songs]]) {
        if (!Array.isArray(e[list])) continue;
        e[list] = e[list].filter((id) => !ids.has(id));
        if (!e[list].length) delete e[list];
      }
      e.updatedAt = stamp;
    }
    S.data.events = S.data.events.filter((e) => !gone.has(e.id));
    if ([...S.multi].some((id) => gone.has(id))) setMulti([...S.multi].filter((id) => !gone.has(id)));
    LB.pick.clear();
    LB.anchor = null;
    commit(`Delete ${what}`);
    toast(`Deleted ${what}`, { label: 'Undo', fn: undo });
    $('.lib-page', libEl).focus({ preventScroll: true });
  }
  // One row open (null: none) and its memories lit up. The panel's highlight gives back the one from before.
  function libSelect(key) {
    LB.sel = key;
    const it = key ? libItems().find((x) => x.key === key) : null;
    if (!it) LB.sel = null;
    if (it) S.filter = libFilter(it);
    else if (S.filter && S.filter.type === 'lib') S.filter = LB.prevFilter;
    renderFilterBar();
    renderLensBar();
    requestRender();
    return it;
  }
  libEl.addEventListener('click', (e) => {
    if (e.target.closest('[data-lib-close]')) return closeLibrary();
    const la = e.target.closest('[data-lib-add]');
    if (la) return la.dataset.libAdd === 'list' ? LLListUI.open(LB.kind) : LLListUI.upgrade(la.dataset.libAdd);
    const k = e.target.closest('[data-lib-kind]');
    if (k) {
      LB.kind = k.dataset.libKind;
      renderLibrary();
      return;
    }
    const act = e.target.closest('[data-lib-act]');
    if (act) {
      const a = act.dataset.libAct;
      if (a === 'del') return void libDelete();
      if (a === 'all') libPick(LB.shown, true);
      else libUnpick();
      return;
    }
    const tick = e.target.closest('[data-lib-tick]');
    const row = tick ? $('.lib-row', tick.parentElement) : e.target.closest('[data-lib-item]');
    // As in Your photos: the tick, Ctrl + click, or any click while some are ticked. Shift + click: all from the last one.
    if (row && (tick || e.ctrlKey || e.metaKey || LB.pick.size)) {
      const key = row.dataset.libItem;
      const a = e.shiftKey ? LB.shown.indexOf(LB.anchor) : -1;
      const b = LB.shown.indexOf(key);
      libKeep(key, () => (a >= 0 ? libPick(LB.shown.slice(Math.min(a, b), Math.max(a, b) + 1), true) : libPick([key], !LB.pick.has(key))));
      LB.anchor = key;
      return;
    }
    if (row) return libToggle(row.dataset.libItem);
    const more = e.target.closest('[data-lib-full]');
    if (more) {
      const id = more.dataset.libFull;
      if (LB.full.has(id)) LB.full.delete(id);
      else LB.full.add(id);
      return renderLibrary();
    }
    const pic = e.target.closest('[data-pic]');
    if (pic) return openLightboxList(itemPics(eventById(pic.closest('[data-lib-own]').dataset.libOwn)), Number(pic.dataset.pic));
    const todo = e.target.closest('[data-lib-do]');
    if (todo) {
      const what = todo.dataset.libDo;
      if (what === 'del') return void libDelete(LB.sel);
      if (what === 'show') {
        if (libEl.getBoundingClientRect().left <= lanesWrap.getBoundingClientRect().left) closeLibrary({ restoreFocus: false }); // a narrow window: the panel covers the timeline
        return void focusEvent(todo.dataset.libShow, null, { card: false });
      }
      const ev = eventById(todo.dataset.libEdit);
      const key = LB.sel;
      openItemForm(soloOf(ev).kind, ev, {}, null);
      LB.form = key; // closing it gives the keyboard back to this row (closePopover)
      return;
    }
    const m = e.target.closest('[data-ev]');
    if (m) focusEvent(m.dataset.ev);
  });
  // Drag a row onto a memory on the timeline to add that movie, series, game or song to it (Ali, 15 Dec 2026).
  // Not onto a movie, series, song or game on its own (it holds just itself). One Undo step.
  const LIB_DRAG = 'text/x-allmylife-lib';
  let libDrag = null; // { key, rec, song }
  let libDropEl = null;
  const libDropOff = () => {
    if (libDropEl) libDropEl.classList.remove('lib-drop');
    libDropEl = null;
  };
  libEl.addEventListener('dragstart', (e) => {
    const row = e.target.closest && e.target.closest('[data-lib-item]');
    const it = row && libItems().find((x) => x.key === row.dataset.libItem);
    if (!it) return;
    libDrag = { key: it.key, rec: it.t || it.s, song: !it.t };
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData(LIB_DRAG, it.key);
    e.dataTransfer.setData('text/plain', libDrag.rec.title);
    document.body.classList.add('lib-dragging');
  });
  const libDragOff = () => {
    libDrag = null;
    libDropOff();
    document.body.classList.remove('lib-dragging');
  };
  libEl.addEventListener('dragend', libDragOff);
  document.addEventListener('dragstart', libDragOff, true); // a row redrawn while it was dragged never sent its dragend
  // The memory under the pointer that can take it, or null.
  function libDropTarget(e) {
    const el = e.target.closest && e.target.closest('[data-ev]');
    const ev = el && eventById(el.dataset.ev);
    return ev && !ev.solo && !isCountryLayer(layerById(ev.layerId)) ? { el, ev } : null;
  }
  lanesSvg.addEventListener('dragover', (e) => {
    if (!libDrag) return;
    const t = libDropTarget(e);
    if (!t) {
      libDropOff();
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (libDropEl !== t.el) {
      libDropOff();
      libDropEl = t.el;
      libDropEl.classList.add('lib-drop');
      tip.innerHTML = `<b>Add “${esc(shortName(libDrag.rec.title))}”</b><span>to “${esc(shortName(t.ev.title))}”</span>`;
      tip.dataset.id = '';
      tip.hidden = false;
    }
    const r = tip.getBoundingClientRect();
    tip.style.left = `${clamp(e.clientX + 14, 8, innerWidth - r.width - 8)}px`;
    tip.style.top = `${clamp(e.clientY + 18, 8, innerHeight - r.height - 8)}px`;
  });
  lanesSvg.addEventListener('dragleave', (e) => {
    if (libDropEl && !libDropEl.contains(e.relatedTarget)) {
      libDropOff();
      hideTooltip();
    }
  });
  lanesSvg.addEventListener('drop', (e) => {
    if (!libDrag) return;
    const t = libDropTarget(e);
    const { rec, song } = libDrag;
    libDragOff(); // here too: the drop redraws an open row, so its dragend never reaches libEl
    hideTooltip();
    if (!t) return;
    e.preventDefault();
    const list = song ? 'songs' : 'titles';
    const ev = t.ev;
    const have = ev[list] || [];
    if (have.includes(rec.id)) return toast(`“${shortName(rec.title)}” is already in “${shortName(ev.title)}”.`);
    if (have.length >= (song ? EV_SONGS : EV_TITLES)) return toast(`A memory holds at most ${song ? `${EV_SONGS} songs` : `${EV_TITLES} movies, series and games`}.`);
    ev[list] = [...have, rec.id];
    ev.updatedAt = nowIso();
    commit(`Add “${shortName(rec.title)}” to “${shortName(ev.title)}”`);
    toast(`Added “${rec.title}” to “${ev.title}”`, { label: 'Undo', fn: undo });
  });
  libEl.addEventListener('input', (e) => {
    if (!e.target.matches('[data-lib-q]')) return;
    LB.q = e.target.value.trim().toLowerCase();
    renderLibrary();
  });
  libEl.addEventListener('change', (e) => {
    if (!e.target.matches('[data-lib-sort]')) return;
    LB.sort = e.target.value;
    renderLibrary();
    $('.lib-page', libEl).scrollTop = 0;
  });
  window.addEventListener('resize', libFit);
  libEl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && e.target.matches('[data-lib-q]') && e.target.value) {
      e.preventDefault();
      e.stopPropagation(); // clears the find box; the next Esc closes the panel
      e.target.value = '';
      LB.q = '';
      renderLibrary();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && LB.pick.size && !e.target.matches('input') && !S.evDrag) {
      e.preventDefault();
      e.stopPropagation(); // the row is gone once they're deleted: the page must not delete what's picked on the timeline too
      libDelete();
    }
  });
  // After any change (an edit, Undo, a deleted memory): the list as it now is.
  function refreshLibrary() {
    if (!LB.open) return;
    // The open row stays put on screen while the list moves around it (rated, in the order of your stars).
    const row = LB.sel && $(`[data-lib-item="${CSS.escape(LB.sel)}"]`, libEl);
    const r = row && row.closest('.lib-item').getBoundingClientRect();
    const p = $('.lib-page', libEl).getBoundingClientRect();
    if (r && r.bottom > p.top && r.top < p.bottom) libKeep(LB.sel, renderLibrary);
    else renderLibrary();
  }

  // ═══════════════════════════════════════════════════════════ People (2.3.0)
  // Everyone, and a profile for each person, in a panel beside the timeline (Direction C2, "Their
  // story, beside your timeline", Ali, 17 Dec 2026; docs/mockups/people-profile/). The panel takes the
  // day sheet's slot, like Your library. Three views: the list (grouped by relationship, with find and
  // + Add person), a profile (photo header with a fade, contact details, "Your story together": the
  // memories they're in, in date order) and its edit form (saves as you type, one Undo step a visit).
  // Opening a profile lights up their memories (the usual person highlight, which stays after the panel
  // closes); pointing at a memory in the story outlines it on the timeline (S.ring).
  const pplEl = $('#pplPanel');
  const PP = { open: false, view: 'list', id: null, q: '', adding: false, opener: null, group: null, sig: '', shown: '', focus: null, flush: null };
  const REL_GROUPS = [['family', 'Family'], ['partner', 'Significant other'], ['friend', 'Friends'], ['coworker', 'Coworkers'], ['teacher', 'Teachers'], ['', 'Not sorted yet']];
  const PP_IC = {
    back: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12 4.5-5.5 5.5 5.5 5.5"/></svg>',
    copy: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7" y="7" width="9.5" height="9.5" rx="2"/><path d="M13 7V5.5a2 2 0 0 0-2-2H5.5a2 2 0 0 0-2 2V11a2 2 0 0 0 2 2H7"/></svg>',
  };
  // Saves what the edit form holds before the panel shows something else.
  const flushPerson = () => {
    const f = PP.flush;
    PP.flush = null;
    if (f) f();
  };
  const EMAIL_OK = /^[^\s/?#@]+@[^\s/?#@]+$/;
  function personAvatar(p, cls = 'pp-av') {
    return p.photo
      ? `<span class="${cls}"><img src="${photoUrl(p.photo.thumb)}" alt=""></span>`
      : `<span class="${cls}" style="background:${personColor(p)}">${esc(initials(p.name))}</span>`;
  }
  // "Known for 25 years", from the day you met to today (nothing under a year).
  function knownFor(p) {
    const [y, m = 1, d = 1] = String(p.met || '').split('-').map(Number);
    if (!y) return '';
    const now = new Date();
    const n = now.getFullYear() - y - (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d) ? 1 : 0);
    return n >= 1 ? `Known for ${plural(n, 'year', 'years')}` : '';
  }
  // The memories someone is in (a post's people count, as everywhere): dated ones in order, then the rest.
  function memoriesWith(id) {
    return S.data.events
      .filter((e) => evPeopleIds(e).includes(id))
      .sort((a, b) => (a.start ? extent(a).a : Infinity) - (b.start ? extent(b).a : Infinity) || a.title.localeCompare(b.title));
  }
  function setRing(id) {
    if (S.ring === id) return;
    S.ring = id;
    requestRender();
  }
  function openPeople(view = 'list', id = null, { focus = null } = {}) {
    if (T.on) return; // the tour's card would cover it
    closePopover();
    hideTooltip();
    hideCtx();
    menu.hidden = true;
    if (S.sheet) closeDaySheet();
    if (O.open) closeOnThisDay({ restoreFocus: false });
    if (LB.open) closeLibrary({ restoreFocus: false });
    if (PH.open) closePhotos({ restoreFocus: false }); // Your photos shares the slot
    if (!PP.open) {
      PP.opener = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
      PP.q = '';
    }
    PP.open = true;
    pplEl.hidden = false;
    $('#peopleBtn').setAttribute('aria-expanded', 'true');
    showPeople(view, id, { focus });
  }
  function showPeople(view, id = null, { focus = null } = {}) {
    flushPerson();
    const p = id ? personById(id) : null;
    if (view !== 'list' && !p) view = 'list';
    PP.view = view;
    PP.id = p ? p.id : null;
    PP.adding = false;
    PP.focus = focus;
    if (view === 'edit') PP.group = `person:${uid()}`;
    setRing(null);
    // A profile lights up their memories (and keeps them lit when the panel closes). Someone in no
    // memory yet lights up nothing: the timeline isn't greyed out for them.
    const has = p && (personCounts().get(p.id) || 0) > 0;
    const want = has ? { type: 'person', id: p.id } : p && S.filter && S.filter.type === 'person' ? null : S.filter;
    if (p && !(S.filter === want || (S.filter && want && S.filter.type === want.type && S.filter.id === want.id))) {
      S.filter = want;
      renderFilterBar();
      renderLensBar();
      requestRender();
    }
    renderPeople();
  }
  function closePeople({ restoreFocus = true } = {}) {
    if (!PP.open) return;
    flushPerson();
    const had = pplEl.contains(document.activeElement) || document.activeElement === document.body;
    PP.open = false;
    PP.view = 'list';
    PP.id = null;
    pplEl.hidden = true;
    pplEl.innerHTML = '';
    $('#peopleBtn').setAttribute('aria-expanded', 'false');
    setRing(null);
    if (restoreFocus && had) {
      const back = PP.opener && PP.opener.isConnected && !pplEl.contains(PP.opener) && PP.opener.offsetParent !== null ? PP.opener : null;
      (back || lanesSvg).focus({ preventScroll: true });
    }
    PP.opener = null;
  }
  function renderPeople() {
    if (!PP.open) return;
    if (PP.view === 'list') pplEl.innerHTML = peopleListHtml();
    else if (PP.view === 'profile') pplEl.innerHTML = PP.shown = profileHtml(personById(PP.id));
    else {
      pplEl.innerHTML = personFormHtml(personById(PP.id));
      wirePersonForm(personById(PP.id));
    }
    PP.sig = PP.id ? JSON.stringify(personById(PP.id) || null) : '';
    const f = PP.focus;
    PP.focus = null;
    setTimeout(() => {
      if (!PP.open) return;
      const el = (f && $(f, pplEl)) || $(PP.view === 'list' ? '[data-pp-q]' : PP.view === 'edit' ? '[name="pname"]' : '.pp-page', pplEl);
      if (el) el.focus({ preventScroll: true });
    }, 0);
  }
  // After any change (an edit here or elsewhere, Undo): the view as it now is. The edit form is only
  // rebuilt when its person changed from outside it (Undo), so typing never loses the cursor.
  function refreshPeople() {
    if (!PP.open) return;
    if (PP.id && !personById(PP.id)) return showPeople('list');
    if (PP.view === 'edit') {
      if (JSON.stringify(personById(PP.id)) !== PP.sig) renderPeople();
      return;
    }
    const page = $('.pp-page', pplEl);
    const top = page ? page.scrollTop : 0;
    const q = $('[data-pp-q]', pplEl);
    const had = q && document.activeElement === q;
    if (PP.view === 'list') {
      const list = $('[data-pp-list]', pplEl);
      if (list) list.innerHTML = peopleRowsHtml();
      const n = $('.pp-count', pplEl);
      if (n) n.textContent = S.data.people.length || '';
      if (had) q.focus({ preventScroll: true });
      return;
    }
    // A profile is redrawn only when what it shows changed, so the keyboard stays where it was.
    const html = profileHtml(personById(PP.id));
    if (html === PP.shown) return;
    PP.shown = html;
    pplEl.innerHTML = html;
    const page2 = $('.pp-page', pplEl);
    if (page2) page2.scrollTop = top;
  }

  // ── The list
  function peopleListHtml() {
    return `<div class="ds-head pp-head">
        <div class="lib-title"><h2 id="pplTitle">People <span class="pp-count">${S.data.people.length || ''}</span></h2><button type="button" class="x" data-pp-close aria-label="Close People" title="Close (Esc)">×</button></div>
        <div class="pp-tools">
          <div class="song-box lib-find"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5.5"/><path d="m13 13 4 4"/></svg><input type="search" data-pp-q placeholder="Find someone" aria-label="Find someone" autocomplete="off" spellcheck="false" value="${esc(PP.q)}"></div>
          <button type="button" class="btn primary small" data-pp-add>${ICON.plus}Add person</button>
        </div>
        <form class="pp-addrow" data-pp-addform hidden autocomplete="off" novalidate>
          <input type="text" name="newname" maxlength="60" placeholder="Their name" aria-label="Their name">
          <button type="submit" class="btn primary small">Add</button><button type="button" class="btn ghost small" data-pp-addcancel>Cancel</button>
          <p class="form-err" data-pp-adderr hidden></p>
        </form>
      </div>
      <div class="ds-page lib-page pp-page" tabindex="-1" data-pp-list>${peopleRowsHtml()}</div>`;
  }
  function peopleRowsHtml() {
    const all = S.data.people;
    if (!all.length)
      return `<div class="lib-empty"><p class="ds-empty">No people yet.</p><p>Choose <b>Add person</b> to add someone, or type a name in a memory’s <b>People</b>. Everyone shows up here, with the memories you share.</p></div>`;
    const n = personCounts();
    const q = PP.q.toLowerCase();
    const shown = all.filter((p) => !q || p.name.toLowerCase().includes(q));
    if (!shown.length) return `<div class="lib-none pp-none"><p>Nobody called “${esc(PP.q)}” yet.</p><button type="button" class="btn small" data-pp-addname="${esc(PP.q.slice(0, 60))}">${ICON.plus}Add “${esc(shortName(PP.q))}”</button></div>`;
    // Grouped by relationship once anyone has one; until then one plain list (no "Not sorted yet" over everyone).
    const grouped = all.some((p) => p.rel);
    let html = '';
    for (const [key, title] of grouped ? REL_GROUPS : [[null, '']]) {
      const ppl = shown.filter((p) => key === null || (p.rel || '') === key).sort((a, b) => (n.get(b.id) || 0) - (n.get(a.id) || 0) || a.name.localeCompare(b.name));
      if (!ppl.length) continue;
      html += `<section class="lib-group pp-group">${grouped ? `<h3><span>${title}</span><small>${ppl.length}</small></h3>` : ''}<ul>${ppl
        .map((p) => {
          const c = n.get(p.id) || 0;
          return `<li><button type="button" class="pp-row" data-pp-open="${p.id}">${personAvatar(p)}<span class="pp-name" dir="auto">${esc(p.name)}</span><span class="pp-n${c ? '' : ' none'}">${c ? plural(c, 'memory', 'memories') : 'No memories yet'}</span></button></li>`;
        })
        .join('')}</ul></section>`;
    }
    return html;
  }
  function addPerson(name) {
    name = name.trim().slice(0, 60);
    if (!name) return 'Type their name first.';
    const had = personByName(name);
    if (had) {
      showPeople('profile', had.id);
      toast(`${had.name} is already in your people.`);
      return '';
    }
    const p = { id: uid(), name };
    S.data.people.push(p);
    commit(`Add ${name}`);
    showPeople('edit', p.id, { focus: '[name="rel"]' });
    return '';
  }

  // ── A profile
  function profileHtml(p) {
    if (!p) return '';
    const facts = [p.rel ? REL[p.rel] : '', p.country || p.cc ? `<span class="pp-flag">${flagIcon(p.cc)}${esc(p.country || p.cc)}</span>` : '', p.met ? `Met ${fmtD(p.met)}` : '', knownFor(p)].filter(Boolean);
    // The header: their header photo, else a soft blur of the profile picture, else a tint of their colour,
    // melting into the page; the round profile picture (or a spot for one) beside the name.
    const bg = p.cover ? `<img class="pp-cover" src="${photoUrl(p.cover.file)}" alt="">` : p.photo ? `<img class="pp-cover blur" src="${photoUrl(p.photo.file)}" alt="">` : '';
    const spot = `<button type="button" class="pp-spot${p.photo ? '' : ' empty'}" data-pp-reveal="photo" title="${p.photo ? 'Change' : 'Add'} the profile picture">${p.photo ? `<img src="${photoUrl(p.photo.thumb)}" alt="">` : `<span aria-hidden="true">${esc(initials(p.name))}</span><span class="pp-spot-add" aria-hidden="true">${ICON.plus}</span>`}<span class="sr-only">${p.photo ? 'Change' : 'Add'} ${esc(p.name)}’s profile picture</span></button>`;
    const hero = `<div class="pp-hero${bg ? (p.cover ? '' : ' blurred') : ' no-photo'}" style="--pc:${personColor(p)}">${bg}
        <div class="pp-hero-txt">${spot}<div class="pp-id"><h2 id="pplTitle" dir="auto">${esc(p.name)}</h2>${facts.length ? `<p>${facts.map((f, i) => (i ? `<span class="pp-sep" aria-hidden="true">·</span>${f}` : f)).join('')}</p>` : ''}</div></div>
      </div>`;
    const rows = [];
    if (p.phone) rows.push(['Phone', `<span dir="ltr">${esc(p.phone)}</span>`, p.phone]);
    if (p.email) rows.push(['Email', EMAIL_OK.test(p.email) ? `<a href="mailto:${esc(p.email)}" target="_blank" rel="noopener" title="Write to ${esc(p.name)}">${esc(p.email)}</a>` : esc(p.email), p.email]);
    if (p.notes) rows.push(['Notes', `<span class="pp-notes" dir="auto">${esc(p.notes)}</span>`, '']);
    const facts2 = rows.length
      ? `<dl class="pp-facts">${rows.map(([k, v, copy]) => `<dt>${k}</dt><dd>${v}${copy ? `<button type="button" class="pp-copy" data-pp-copy="${esc(copy)}" aria-label="Copy ${k.toLowerCase()}" title="Copy">${PP_IC.copy}</button>` : ''}</dd>`).join('')}</dl>`
      : '';
    const empty = [['rel', 'Relationship', !p.rel], ['met', 'Date met', !p.met], ['country', 'Country', !p.cc && !p.country], ['how', 'How you met', !p.how], ['phone', 'Phone', !p.phone], ['email', 'Email', !p.email], ['notes', 'Notes', !p.notes]].filter((x) => x[2]);
    const chips = empty.length ? `<div class="add-chips pp-chips">${empty.map(([k, label]) => `<button type="button" class="add-chip" data-pp-reveal="${k}">${ICON.plus}${label}</button>`).join('')}</div>` : '';
    return `<div class="pp-bar"><button type="button" class="link-btn pp-back" data-pp-all>${PP_IC.back}All people</button><span class="sp"></span>
        <button type="button" class="btn small ghost" data-pp-edit title="Edit ${esc(p.name)}’s details">${ICON.pencil}Edit</button>
        <button type="button" class="x" data-pp-close aria-label="Close People" title="Close (Esc)">×</button></div>
      <div class="ds-page pp-page" tabindex="-1">${hero}<div class="pp-body">${facts2}${chips}${storyHtml(p)}</div></div>`;
  }
  // "Your story together": How you met first, then the memories in date order, the year in the margin
  // once per year.
  function storyHtml(p) {
    const evs = memoriesWith(p.id);
    const items = [];
    if (p.how || p.met) items.push({ how: true, y: p.met ? parseD(p.met).y : null });
    for (const e of evs) items.push({ e, y: e.start ? new Date(extent(e).a).getUTCFullYear() : null });
    const head = `<h3 class="pp-story-h">Your story together${evs.length ? ` <small>· ${plural(evs.length, 'memory', 'memories')}</small>` : ''}</h3>`;
    if (!items.length) return `${head}<p class="pp-none-yet">No memories together yet. Add ${esc(p.name)} to a memory’s <b>People</b> and it shows here.</p>`;
    let lastY;
    const li = items.map((it) => {
      const yr = it.y === lastY ? '' : it.y == null ? (it.how ? '' : 'No date') : String(it.y);
      lastY = it.y;
      if (it.how)
        return `<li class="pp-ev pp-how"><span class="pp-y">${yr}</span><i class="pp-dot" aria-hidden="true"></i><div class="pp-ev-main"><div class="pp-ev-top"><b>How you met</b>${p.met && parseD(p.met).m ? `<small>${fmtD(p.met)}</small>` : ''}</div>${p.how ? `<p dir="auto">${esc(p.how)}</p>` : ''}</div></li>`;
      const e = it.e;
      const ph = e.photos || [];
      const thumbs = ph.length
        ? `<div class="pp-photos">${ph.slice(0, 3).map((x) => `<button type="button" data-pp-ev="${e.id}" tabindex="-1" aria-hidden="true"><img src="${photoUrl(x.thumb)}" alt="" loading="lazy"></button>`).join('')}${ph.length > 3 ? `<span class="pp-more">+${ph.length - 3}</span>` : ''}</div>`
        : '';
      return `<li class="pp-ev" data-pp-hover="${e.id}"><span class="pp-y">${yr}</span><i class="pp-dot" style="background:${evColor(e)}" aria-hidden="true"></i><div class="pp-ev-main"><button type="button" class="pp-ev-top" data-pp-ev="${e.id}" title="${e.start ? 'See it on your timeline' : 'Give it a date to put it on your timeline'}"><b dir="auto">${esc(e.title)}</b><small>${esc(e.start ? whenText(e).replace(' – now', ' – today') : 'Not placed yet')}</small></button>${thumbs}</div></li>`;
    });
    const none = evs.length ? '' : `<p class="pp-none-yet">No memories together yet. Add ${esc(p.name)} to a memory’s <b>People</b> and it shows here.</p>`;
    return `${head}<ol class="pp-story">${li.join('')}</ol>${none}`;
  }

  // ── Editing a profile: every field, saved as you type (one Undo step per visit).
  function personFormHtml(p) {
    if (!p) return '';
    const n = personCounts().get(p.id) || 0;
    const met = parseD(p.met);
    return `<div class="pp-bar"><button type="button" class="link-btn pp-back" data-pp-done>${PP_IC.back}Back to ${esc(shortName(p.name))}</button><span class="sp"></span><span class="autosave-note">Saves as you type</span>
        <button type="button" class="x" data-pp-close aria-label="Close People" title="Close (Esc)">×</button></div>
      <form class="ds-page pp-page pp-form" tabindex="-1" autocomplete="off" novalidate>
        <h2 id="pplTitle" class="pp-form-h">Edit ${esc(shortName(p.name))}</h2>
        <div class="field"><span>Profile picture</span><div class="pp-photo-edit" data-pp-photo="photo"></div></div>
        <div class="field"><span>Header photo</span><div class="pp-photo-edit" data-pp-photo="cover"></div><p class="hint pp-cover-hint">Optional, across the top of their profile. Without one, a soft blur of the profile picture is used.</p></div>
        <input type="file" accept="image/*" hidden data-pp-file>
        <label class="field"><span>Name</span><input name="pname" type="text" maxlength="60" value="${esc(p.name)}"></label>
        <p class="form-err" data-pp-err hidden></p>
        <label class="field"><span>Relationship</span><select name="rel"><option value="">Not sorted yet</option>${Object.entries(REL).map(([k, v]) => `<option value="${k}"${p.rel === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
        <div class="field"><span>Date met</span><div class="date-row">${dateInputs('m', met)}</div></div>
        <p class="form-err" data-pp-meterr hidden></p>
        <div class="field country-field"><span>Country</span><div class="place-field" data-pp-country></div></div>
        <label class="field"><span>How you met</span><textarea name="how" rows="2" maxlength="${PERSON_TEXT.how}" data-grow placeholder="Where, when, what happened…">${esc(p.how || '')}</textarea></label>
        <div class="pp-two">
          <label class="field"><span>Phone</span><input name="phone" type="tel" maxlength="${PERSON_TEXT.phone}" value="${esc(p.phone || '')}"></label>
          <label class="field"><span>Email</span><input name="email" type="email" maxlength="${PERSON_TEXT.email}" value="${esc(p.email || '')}" spellcheck="false"></label>
        </div>
        <label class="field"><span>Notes</span><textarea name="notes" rows="3" maxlength="${PERSON_TEXT.notes}" data-grow placeholder="Birthday, favourite things, what to remember…">${esc(p.notes || '')}</textarea></label>
        <div class="pp-form-end"><button type="button" class="btn ghost danger" data-pp-del>Delete person</button><span class="sp"></span><button type="button" class="btn primary" data-pp-done>Done</button></div>
        <p class="hint">${n ? `In ${plural(n, 'memory', 'memories')}. Deleting ${esc(p.name)} takes them off those memories; the memories stay.` : `${esc(p.name)} isn’t in any memory yet.`}</p>
      </form>`;
  }
  // A photo still being added, per person: a later choice wins over an earlier one that finishes last.
  const ppUploads = new Map();
  // The form always edits the person as they are now in S.data (Undo replaces every object), and
  // saves into the Undo step of the visit it was opened in, even when a photo finishes after leaving.
  function wirePersonForm(p0) {
    if (!p0) return;
    const id = p0.id;
    const group = PP.group;
    const form = $('.pp-form', pplEl);
    const live = () => personById(id);
    const here = () => form.isConnected;
    const f = (name) => $(`[name="${name}"]`, form);
    wireDateRow(form, 'm');
    $$('textarea[data-grow]', form).forEach((t) => {
      const grow = () => {
        t.style.height = 'auto';
        t.style.height = `${t.scrollHeight + 2}px`;
      };
      t.addEventListener('input', grow);
      requestAnimationFrame(grow);
    });
    const save = (p, label) => {
      if (here()) PP.sig = JSON.stringify(p);
      commit(label, group);
    };
    // A control that redraws (country, photo) gives the keyboard back to the form, never to the page,
    // where Delete would act on the memories picked on the timeline.
    const keepFocus = (sel) =>
      setTimeout(() => {
        const ae = document.activeElement;
        if (!here() || (ae && ae !== document.body && ae.isConnected)) return;
        const t = $(sel, form);
        if (t) t.focus({ preventScroll: true });
      }, 0);
    const err = (sel, msg) => {
      const el = $(sel, form);
      el.textContent = msg;
      el.hidden = !msg;
    };
    function apply() {
      const p = live();
      if (!p || !here()) return;
      const name = f('pname').value.trim();
      const other = name && personByName(name);
      if (!name) err('[data-pp-err]', 'A person needs a name.');
      else if (other && other.id !== p.id) err('[data-pp-err]', `There’s already someone called ${name}.`);
      else err('[data-pp-err]', '');
      const nameOk = name && !(other && other.id !== p.id);
      const m = readDate(form, 'm');
      err('[data-pp-meterr]', m.err || '');
      const next = keepUnknown(
        personProfile(
          { ...p, rel: f('rel').value, met: m.err ? p.met : m.s, how: f('how').value, phone: f('phone').value, email: f('email').value, notes: f('notes').value },
          { id: p.id, name: nameOk ? name : p.name }
        ),
        p,
        KNOWN.person
      );
      if (JSON.stringify(next) === JSON.stringify(p)) return;
      for (const k of Object.keys(p)) delete p[k];
      Object.assign(p, next);
      save(p, `Edit ${p.name}`);
    }
    let timer = 0;
    form.addEventListener('input', (e) => {
      if (e.target.closest('[data-pp-country]')) return;
      clearTimeout(timer);
      timer = setTimeout(apply, 250);
    });
    form.addEventListener('change', (e) => {
      if (e.target.closest('[data-pp-country]') || e.target.matches('[data-pp-file]')) return;
      clearTimeout(timer);
      apply();
    });
    form.addEventListener('submit', (e) => e.preventDefault());
    // Saving before leaving: Back, Done, closing the panel or the app.
    PP.flush = () => {
      clearTimeout(timer);
      apply();
    };
    // Country: the memory form's country box.
    placeField($('[data-pp-country]', form), {
      countries: true,
      get: () => {
        const p = live() || p0;
        return p.cc || p.country ? { name: p.country || p.cc, lat: null, lon: null, cc: p.cc || '' } : null;
      },
      set: (pl) => {
        const p = live();
        if (!p) return;
        delete p.cc;
        delete p.country;
        if (pl) {
          if (/^[A-Z]{2}$/.test(pl.cc || '')) p.cc = pl.cc;
          if (pl.name) p.country = pl.name.split(',')[0].trim().slice(0, PERSON_TEXT.country);
        }
        save(p, `Edit ${p.name}`);
        keepFocus('[data-pp-country] [data-rm], [data-pp-country] input');
      },
      seeOnMap: () => {},
    });
    // Photos: the profile picture and the header photo, each added, changed or removed in its own slot.
    const fileIn = $('[data-pp-file]', form);
    const LABEL = { photo: 'profile picture', cover: 'header photo' };
    const busyKey = (kind) => `${id}:${kind}`;
    const drawPhoto = (kind, busy) => {
      const box = $(`[data-pp-photo="${kind}"]`, form);
      const p = live() || p0;
      const ph = p[kind];
      box.innerHTML = busy
        ? '<span class="pp-photo-busy">Adding the photo…</span>'
        : ph
          ? `${kind === 'photo' ? personAvatar(p, 'pp-av big') : `<span class="pp-cover-prev"><img src="${photoUrl(ph.thumb)}" alt=""></span>`}<button type="button" class="btn small" data-pp-pick>Change</button><button type="button" class="btn small ghost" data-pp-rmphoto>Remove</button>`
          : `<button type="button" class="ph add pp-ph-add${kind === 'photo' ? ' round' : ''}" data-pp-pick aria-label="Add a ${LABEL[kind]}">${ICON.plus}<span>Add</span></button>`;
      if (!busy) keepFocus(`[data-pp-photo="${kind}"] [data-pp-pick]`);
    };
    for (const kind of PERSON_PICS) drawPhoto(kind, ppUploads.has(busyKey(kind)));
    form.addEventListener('click', (e) => {
      const box = e.target.closest('[data-pp-photo]');
      if (!box) return;
      const kind = box.dataset.ppPhoto;
      if (e.target.closest('[data-pp-pick]')) {
        fileIn.dataset.kind = kind;
        fileIn.click();
      } else if (e.target.closest('[data-pp-rmphoto]')) {
        const p = live();
        if (!p) return;
        ppUploads.delete(busyKey(kind)); // a photo still on its way no longer replaces the removal
        delete p[kind];
        save(p, `Remove ${p.name}’s ${LABEL[kind]}`);
        drawPhoto(kind);
      }
    });
    fileIn.addEventListener('change', async () => {
      const file = fileIn.files && fileIn.files[0];
      const kind = PERSON_PICS.includes(fileIn.dataset.kind) ? fileIn.dataset.kind : 'photo';
      fileIn.value = '';
      if (!file) return;
      const key = busyKey(kind);
      const token = {};
      ppUploads.set(key, token);
      drawPhoto(kind, true);
      try {
        const ph = await uploadPhoto(file);
        const p = live();
        if (!p || ppUploads.get(key) !== token) return;
        const had = !!p[kind];
        p[kind] = { id: ph.id, file: ph.file, thumb: ph.thumb, w: ph.w, h: ph.h };
        save(p, `${had ? 'Change' : 'Add'} ${p.name}’s ${LABEL[kind]}`);
      } catch (er) {
        if (ppUploads.get(key) === token) toast(`That photo couldn’t be added: ${er.message}.`);
      } finally {
        if (ppUploads.get(key) === token) ppUploads.delete(key);
        if (here()) drawPhoto(kind, ppUploads.has(key));
        else if (PP.open && PP.view === 'edit' && PP.id === id) renderPeople();
      }
    });
    $('[data-pp-del]', form).addEventListener('click', () => {
      const p = live();
      if (!p) return;
      PP.flush = null;
      for (const kind of PERSON_PICS) ppUploads.delete(`${id}:${kind}`);
      const n = personCounts().get(p.id) || 0;
      deletePerson(p);
      showPeople('list');
      toast(n ? `Deleted ${p.name} and took them off ${plural(n, 'memory', 'memories')}` : `Deleted ${p.name}`, { label: 'Undo', fn: undo });
    });
  }
  function deletePerson(p) {
    S.data.people = S.data.people.filter((x) => x.id !== p.id);
    for (const ev of S.data.events) {
      if ((ev.people || []).includes(p.id)) ev.people = ev.people.filter((x) => x !== p.id);
      for (const post of postsOf(ev)) {
        if (!(post.people || []).includes(p.id)) continue;
        post.people = post.people.filter((x) => x !== p.id);
        if (!post.people.length) delete post.people;
      }
    }
    if (S.filter && S.filter.type === 'person' && S.filter.id === p.id) S.filter = null;
    renderFilterBar();
    commit(`Delete ${p.name}`);
  }

  pplEl.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('[data-pp-close]')) {
      flushPerson();
      return closePeople();
    }
    if (t.closest('[data-pp-all]')) return showPeople('list');
    if (t.closest('[data-pp-done]')) {
      flushPerson();
      return showPeople('profile', PP.id, { focus: '[data-pp-edit]' });
    }
    if (t.closest('[data-pp-edit]')) return showPeople('edit', PP.id);
    const rv = t.closest('[data-pp-reveal]');
    if (rv) {
      const k = rv.dataset.ppReveal;
      const sel = { photo: '[data-pp-photo="photo"] [data-pp-pick]', rel: '[name="rel"]', met: '[name="my"]', country: '[data-pp-country] input', how: '[name="how"]', phone: '[name="phone"]', email: '[name="email"]', notes: '[name="notes"]' }[k];
      return showPeople('edit', PP.id, { focus: sel });
    }
    const cp = t.closest('[data-pp-copy]');
    if (cp) {
      const text = cp.dataset.ppCopy;
      Promise.resolve()
        .then(() => navigator.clipboard.writeText(text))
        .then(() => toast(`Copied ${text}`), () => toast('Couldn’t copy it. Select the text and press Ctrl+C instead.'));
      return;
    }
    const open = t.closest('[data-pp-open]');
    if (open) return showPeople('profile', open.dataset.ppOpen);
    const ev = t.closest('[data-pp-ev]');
    if (ev) return focusEvent(ev.dataset.ppEv);
    if (t.closest('[data-pp-add]')) {
      PP.adding = true;
      $('[data-pp-addform]', pplEl).hidden = false;
      $('.pp-tools', pplEl).hidden = true;
      const inp = $('[name="newname"]', pplEl);
      inp.value = PP.q;
      inp.focus();
      return;
    }
    if (t.closest('[data-pp-addcancel]')) {
      PP.adding = false;
      $('[data-pp-addform]', pplEl).hidden = true;
      $('.pp-tools', pplEl).hidden = false;
      $('[data-pp-add]', pplEl).focus();
      return;
    }
    const an = t.closest('[data-pp-addname]');
    if (an) addPerson(an.dataset.ppAddname);
  });
  pplEl.addEventListener('submit', (e) => {
    if (!e.target.matches('[data-pp-addform]')) return;
    e.preventDefault();
    const msg = addPerson($('[name="newname"]', e.target).value);
    const er = $('[data-pp-adderr]', pplEl);
    if (er && msg) {
      er.textContent = msg;
      er.hidden = false;
    }
  });
  pplEl.addEventListener('input', (e) => {
    if (!e.target.matches('[data-pp-q]')) return;
    PP.q = e.target.value.trim();
    $('[data-pp-list]', pplEl).innerHTML = peopleRowsHtml();
  });
  pplEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('[name="newname"]')) {
      e.preventDefault();
      e.target.form.requestSubmit();
      return;
    }
    if (e.key !== 'Escape') return;
    // Esc empties the find box, then cancels adding, then leaves the edit form; the next Esc closes the panel.
    if (e.target.matches('[data-pp-q]') && e.target.value) {
      e.preventDefault();
      e.stopPropagation();
      e.target.value = '';
      PP.q = '';
      $('[data-pp-list]', pplEl).innerHTML = peopleRowsHtml();
    } else if (PP.adding) {
      e.preventDefault();
      e.stopPropagation();
      $('[data-pp-addcancel]', pplEl).click();
    } else if (PP.view === 'edit') {
      e.preventDefault();
      e.stopPropagation();
      const sug = e.target.closest('.chip-input') && $('.chip-sug', e.target.closest('.chip-input'));
      if (sug && !sug.hidden) {
        sug.hidden = true; // Esc in the country box closes its suggestions first
        return;
      }
      flushPerson();
      showPeople('profile', PP.id, { focus: '[data-pp-edit]' });
    }
  });
  // Pointing at a memory in the story outlines it on the timeline.
  pplEl.addEventListener('pointerover', (e) => {
    const li = e.target.closest && e.target.closest('[data-pp-hover]');
    setRing(li ? li.dataset.ppHover : null);
  });
  pplEl.addEventListener('pointerleave', () => setRing(null));
  pplEl.addEventListener('focusin', (e) => {
    const li = e.target.closest('[data-pp-hover]');
    setRing(li ? li.dataset.ppHover : null);
  });
  window.__allmylifePeople = {
    state: () => ({ open: PP.open, view: PP.view, id: PP.id, ring: S.ring || null }),
  };


  // ---- Your photos: every photo and video in your memories, beside the timeline (2.7.0, Direction A) ----
  // docs/mockups/photo-library/plan.md. A view of the pictures already in memories: nothing is copied, a
  // picture in two memories shows once. Grouped by the chapter of your life, then the month. Pointing at a
  // photo outlines its memory on the timeline (S.ring), and a dashed line there marks the month at the top
  // of the panel. Picked photos can make a memory, join one, become a cover, be saved as copies or be taken
  // out of their memories; each change is one Undo step. It takes the day sheet's slot.
  const phoEl = $('#phoPanel');
  const phoLine = $('#phoLine');
  const PH = { open: false, src: 'all', kind: 'all', person: '', q: '', newest: true, sel: new Set(), anchor: null, opener: null, shown: [], limit: 0, month: null, hover: null, hoverT: null, months: new Map() };
  const PHO_CHUNK = 240; // tiles drawn at a time; more are drawn as you scroll near the end
  const PHO_SRC = [['all', 'All'], ['own', 'Added by you'], ['facebook', 'Facebook'], ['instagram', 'Instagram'], ['x', 'X']];
  const PHO_MONTH = (t) => new Date(t).toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' });
  const phoTimeMs = (s) => (fits(TIME_OK, s) ? Date.parse(`${s}${s.length === 16 ? ':00' : ''}Z`) : NaN);

  // When an older photo was taken (before 2.7.0 a photo kept no time of its own). Only photos in a memory
  // longer than two days need it; their EXIF is read from the stored file, a few at a time after start-up,
  // and kept on this computer (never in the timeline, so there is nothing to save or undo).
  const PT = { map: null, queue: [], working: false, KEY: 'allmylife.photoTimes', MAX: 400, changed: false };
  function phoTimes() {
    if (PT.map) return PT.map;
    PT.map = new Map();
    try {
      const o = JSON.parse(localStorage.getItem(PT.KEY) || '{}');
      if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (PHOTO_NAME.test(k) && (v === '' || fits(TIME_OK, v))) PT.map.set(k, v);
    } catch {
      /* no storage: read again next time */
    }
    return PT.map;
  }
  function phoTimesSave() {
    try {
      localStorage.setItem(PT.KEY, JSON.stringify(Object.fromEntries([...phoTimes()].slice(-20000))));
    } catch {
      /* full or not allowed: they are read again next time */
    }
  }
  const phoLong = (ev) => !!ev.start && !ev.source && extent(ev).b - extent(ev).a > 2 * 86400000;
  function phoTimesAtStart() {
    if (Store.mode !== 'server') return;
    const map = phoTimes();
    const todo = [];
    for (const ev of S.data.events) {
      if (!phoLong(ev)) continue;
      for (const p of ev.photos || []) if (!p.time && !map.has(p.file) && /\.jpe?g$/i.test(p.file)) todo.push(p.file);
    }
    PT.queue = [...new Set(todo)].slice(0, PT.MAX);
    phoTimesWork();
  }
  async function phoTimesWork() {
    if (PT.working) return;
    PT.working = true;
    try {
      while (PT.queue.length) {
        const file = PT.queue.shift();
        let time = '';
        try {
          // The first 128 KB hold a camera's EXIF; the server answers with only that piece.
          const r = await fetch(photoUrl(file), { headers: { Range: 'bytes=0-131071' } });
          if (r.ok || r.status === 206) {
            const meta = parseExif(new DataView(await (await r.blob()).slice(0, 128 * 1024).arrayBuffer()));
            time = (meta && meta.time) || (meta && meta.date ? `${meta.date}T12:00` : '');
          }
        } catch {
          time = '';
        }
        phoTimes().set(file, time);
        PT.changed = true;
      }
    } finally {
      PT.working = false;
    }
    if (PT.changed) {
      PT.changed = false;
      phoTimesSave();
      phoIdx = null;
      if (PH.open && !PH.sel.size) phoRender({ keepScroll: true });
    }
  }

  const phoSpan = (ev) => {
    const x = extent(ev);
    return x.b - x.a;
  };
  // Is a photo's own time inside its memory's dates, or within a week of them? (No dates: any time goes.)
  const phoNear = (t, ev) => {
    if (!ev.start) return true;
    const x = extent(ev);
    return t >= x.a - 7 * DAY && t <= x.b + 7 * DAY;
  };
  // Every picture once, from one pass over the memories, kept until the timeline changes.
  let phoIdx = null;
  function phoAll() {
    const evs = S.data.events;
    const k = phoIdx;
    if (k && k.evs === evs && k.n === evs.length && k.at === S.data.updatedAt && k.seq === Hist.seq) return k;
    const byFile = new Map();
    const times = phoTimes();
    const srcs = new Set();
    let photos = 0;
    let videos = 0;
    for (const ev of evs) {
      const plat = ev.source && window.LLPlatforms ? LLPlatforms.platform(ev.source.kind, ev.start) : null;
      const src = !plat ? 'own' : plat.key === 'twitter' ? 'x' : plat.key;
      const pics = [...(ev.photos || []).map((p) => [p, false]), ...(ev.videos || []).map((v) => [v, true])];
      for (const [p, video] of pics) {
        const have = byFile.get(p.file);
        if (have) {
          if (!have.evs.includes(ev)) have.evs.push(ev);
          // In two memories and no time of its own: it goes by the shorter one (a day out, not the job
          // that year), so it shows there and takes that memory's date.
          if (!have.own && ev.start && (!have.ev.start || phoSpan(ev) < phoSpan(have.ev))) Object.assign(have, { ev, src, plat, t: extent(ev).a });
          continue;
        }
        let t = phoTimeMs(p.time);
        if (!Number.isFinite(t)) t = phoTimeMs(times.get(p.file));
        // A time far from its memory's dates is a scan's or an edit's, not when it was taken: the memory's date wins.
        if (Number.isFinite(t) && !phoNear(t, ev)) t = NaN;
        const own = Number.isFinite(t);
        if (!own && ev.start) t = extent(ev).a;
        if (!Number.isFinite(t)) t = Infinity;
        byFile.set(p.file, { key: p.file, p, video, ev, evs: [ev], t, own, src, plat, thumb: video ? p.poster || '' : p.thumb });
        srcs.add(src);
        if (video) videos++;
        else photos++;
      }
    }
    const items = [...byFile.values()];
    items.forEach((it, i) => (it.n = i));
    items.sort((a, b) => a.t - b.t || a.n - b.n);
    phoIdx = { evs, n: evs.length, at: S.data.updatedAt, seq: Hist.seq, items, byFile, srcs, photos, videos };
    return phoIdx;
  }
  // An imported day has no name of its own: its pictures go by where they came from.
  const phoTitle = (it) => (it.plat ? it.plat.name : it.ev.title);
  // Its own time when that counts (inside its memory's dates), else the memory's dates.
  const phoWhen = (it) => {
    const own = it.own ? it.p.time || phoTimes().get(it.p.file) : '';
    return own ? fmtD(String(own).slice(0, 10)) : it.ev.start ? whenText(it.ev) : 'No date yet';
  };
  const phoFindText = (ev) => `${ev.title} ${ev.place ? ev.place.name || '' : ''} ${evTags(ev).join(' ')} ${ev.notes || ''}`.toLowerCase();
  // Finding photos: every word must fit. A word fits the start of a word in the photo's text (its caption
  // or its post; its memories' titles, places and their countries, tags, notes, people and layer; the
  // platform; the country you lived in then), or its date: a year (2025), a decade (2010s) or a month
  // (January, Jan). Mum, Mom and Mother count as one word, and so on.
  const PHO_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const PHO_SAME = [['mum', 'mom', 'mother', 'mama', 'mummy', 'mommy', 'mam'], ['dad', 'father', 'papa', 'daddy'], ['grandma', 'granny', 'grandmother', 'nana', 'nan'], ['grandpa', 'grandad', 'granddad', 'grandfather'], ['brother', 'bro'], ['sister', 'sis']];
  const phoNorm = (t) => ` ${String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
  let phoRegions = null;
  function phoCountry(cc, name) {
    let n = '';
    try {
      phoRegions = phoRegions || new Intl.DisplayNames(['en'], { type: 'region' });
      n = cc ? phoRegions.of(String(cc).toUpperCase()) || '' : '';
    } catch {}
    const names = [...new Set([name, n, n === 'United States' ? 'United States of America' : ''].filter(Boolean))];
    return names.concat(names.flatMap((x) => COUNTRY_ALIASES[x] || [])).join(' ');
  }
  function phoHay(it) {
    if (it.hay != null) return it.hay;
    const parts = [it.p.cap, it.plat ? it.plat.name : ''];
    for (const e of it.evs) {
      parts.push(e.title, evTags(e).join(' '), e.notes);
      const layer = layerById(e.layerId);
      if (layer) parts.push(layer.name);
      if (e.place) parts.push(e.place.name, phoCountry(e.place.cc));
      for (const id of evPeopleIds(e)) {
        const who = personById(id);
        if (who) parts.push(who.name);
      }
      // The post that shows this picture, on an imported day.
      const own = [...(e.photos || []), ...(e.videos || [])].find((x) => x.file === it.key);
      if (own) for (const post of postsOf(e)) if ((post.photos || []).includes(own.id) || (post.videos || []).includes(own.id)) parts.push(post.title, post.text, post.with, own.cap);
    }
    if (Number.isFinite(it.t)) {
      const here = scrubCountry(it.t);
      if (here) for (const c of [here.home, here.visit]) if (c) parts.push(c.ev.title, c.ev.place ? phoCountry(c.ev.place.cc, c.ev.place.name) : '');
    }
    return (it.hay = phoNorm(parts.filter(Boolean).join(' ')));
  }
  function phoDateFits(it, w) {
    if (!Number.isFinite(it.t)) return false;
    const d = new Date(it.t);
    if (/^\d{4}$/.test(w)) return d.getUTCFullYear() === +w;
    const dec = /^(\d{3})0s$/.exec(w);
    if (dec) return Math.floor(d.getUTCFullYear() / 10) === +dec[1];
    if (w.length < 3) return false;
    const m = PHO_MONTHS.findIndex((n) => n.startsWith(w));
    return m >= 0 && d.getUTCMonth() === m;
  }
  const phoWords = (q) => phoNorm(q).trim().split(' ').filter(Boolean);
  const phoFits = (it, words) =>
    words.every((w) => (PHO_SAME.find((g) => g.includes(w)) || [w]).some((x) => phoHay(it).includes(` ${x}`)) || phoDateFits(it, w));
  function phoFiltered() {
    const all = phoAll();
    const words = phoWords(PH.q);
    const list = all.items.filter(
      (it) =>
        (PH.src === 'all' || it.src === PH.src) &&
        (PH.kind === 'all' || (PH.kind === 'videos') === it.video) &&
        (!PH.person || it.evs.some((e) => evPeopleIds(e).includes(PH.person))) &&
        (!words.length || phoFits(it, words)),
    );
    if (!PH.newest) return list;
    // Newest first; pictures with no date stay last either way.
    const dated = list.filter((it) => Number.isFinite(it.t)).reverse();
    return dated.concat(list.filter((it) => !Number.isFinite(it.t)));
  }
  const phoMonthKey = (it) => (Number.isFinite(it.t) ? new Date(it.t).toISOString().slice(0, 7) : 'none');
  const phoHead = (it) => (Number.isFinite(it.t) ? lifeHeading(it.t) : { key: 'undated', title: 'No date yet', sub: 'In memories that aren’t placed on your timeline' });

  function openPhotos() {
    if (T.on) return; // the tour's card would cover it
    closePopover();
    hideTooltip();
    hideCtx();
    menu.hidden = true;
    if (S.sheet) closeDaySheet();
    if (O.open) closeOnThisDay({ restoreFocus: false });
    if (LB.open) closeLibrary({ restoreFocus: false });
    if (PP.open) closePeople({ restoreFocus: false }); // People shares the slot
    if (!PH.open) {
      PH.opener = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
      PH.q = '';
      PH.sel.clear();
      PH.anchor = null;
    }
    PH.open = true;
    phoEl.hidden = false;
    phoBtnState();
    phoEl.innerHTML = `<div class="ds-head pho-head">
        <div class="lib-title"><h2 id="phoTitle">Your photos</h2><button type="button" class="x" data-pho-close aria-label="Close Your photos" title="Close (Esc)">×</button></div>
        <div class="pho-sum"><p data-pho-count aria-live="polite"></p><button type="button" class="link-btn pho-order" data-pho-order></button></div>
        <div class="lib-kinds" data-pho-srcs role="group" aria-label="Where from"></div>
        <div class="pho-tools">
          <div class="song-box lib-find"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5.5"/><path d="m13 13 4 4"/></svg><input type="search" data-pho-q placeholder="Search people, places, dates…" aria-label="Search photos: every word must fit a memory, person, place, tag, caption, month or year" autocomplete="off" spellcheck="false"></div>
          <select data-pho-kind aria-label="Photos or videos"></select>
          <select data-pho-person aria-label="Who’s in them"></select>
        </div>
      </div>
      <div class="ds-page pho-page" tabindex="-1" data-pho-list></div>
      <div class="pho-bar" data-pho-bar hidden></div>`;
    phoRender();
    requestRender();
    setTimeout(() => {
      if (!PH.open) return;
      const f = $('[data-pho-q]', phoEl);
      (f && !f.closest('[hidden]') ? f : $('.pho-page', phoEl)).focus({ preventScroll: true });
    }, 0);
  }
  function closePhotos({ restoreFocus = true } = {}) {
    if (!PH.open) return;
    const had = phoEl.contains(document.activeElement) || document.activeElement === document.body;
    PH.open = false;
    PH.sel.clear();
    PH.month = null;
    phoEl.hidden = true;
    phoEl.innerHTML = '';
    phoLine.hidden = true;
    phoBtnState();
    S.ring = null;
    requestRender();
    if (restoreFocus && had) {
      const back = PH.opener && PH.opener.isConnected && !phoEl.contains(PH.opener) && PH.opener.offsetParent !== null ? PH.opener : null;
      (back || lanesSvg).focus({ preventScroll: true });
    }
    PH.opener = null;
  }
  function phoBtnState() {
    const b = $('#photosBtn');
    b.classList.toggle('on', PH.open);
    b.setAttribute('aria-pressed', String(PH.open));
  }
  function refreshPhotos() {
    if (PH.open) phoRender({ keepScroll: true });
  }
  // Puts html in an element only when it differs from what was put there last, so a change elsewhere
  // in the timeline doesn't rebuild the panel (and drop the keyboard or redo the layout).
  const phoSetHtml = (el, html) => {
    if (el.phoHtml === html) return false;
    el.phoHtml = html;
    // A focused chip is redrawn: the new one with the same name takes the focus back (else it falls to the page).
    const a = document.activeElement;
    const k = a && a !== el && el.contains(a) && a.dataset ? a.dataset.phoSrc : null;
    el.innerHTML = html;
    if (k) {
      const b = el.querySelector(`[data-pho-src="${CSS.escape(k)}"]`);
      if (b) b.focus();
    }
    return true;
  };

  // The header's controls, the count, the list (the first PHO_CHUNK tiles) and the selection bar.
  function phoRender({ keepScroll = false } = {}) {
    if (!PH.open) return;
    const list = $('[data-pho-list]', phoEl);
    if (!list) return;
    const all = phoAll();
    const total = all.items.length;
    // Picked pictures that are gone (Undo, a deleted memory) are picked no more.
    for (const k of [...PH.sel]) if (!all.byFile.has(k)) PH.sel.delete(k);
    // Where from: only the sources you have, and only when there are two or more.
    const srcs = PHO_SRC.filter(([k]) => k === 'all' || all.srcs.has(k));
    if (PH.src !== 'all' && !all.srcs.has(PH.src)) PH.src = 'all';
    const srcEl = $('[data-pho-srcs]', phoEl);
    srcEl.hidden = srcs.length < 3;
    phoSetHtml(srcEl, srcs
      .map(([k, n]) => {
        const c = k === 'all' ? total : all.items.filter((it) => it.src === k).length;
        const logo = k !== 'all' && k !== 'own' && window.LLPlatforms ? LLPlatforms.platform(k === 'x' ? 'twitter' : k, new Date().toISOString()).icon : '';
        return `<button type="button" class="chip" data-pho-src="${k}" aria-pressed="${PH.src === k}">${logo}${n}<span>${fmtInt(c)}</span></button>`;
      })
      .join(''));
    const kindEl = $('[data-pho-kind]', phoEl);
    if (PH.kind !== 'all' && !all.videos) PH.kind = 'all';
    kindEl.hidden = !all.videos || !all.photos;
    phoSetHtml(kindEl, [['all', 'Photos and videos'], ['photos', 'Photos'], ['videos', 'Videos']].map(([k, n]) => `<option value="${k}"${PH.kind === k ? ' selected' : ''}>${n}</option>`).join(''));
    // Who's in them: the people of memories that have pictures.
    const ppl = new Map();
    for (const it of all.items) for (const e of it.evs) for (const id of evPeopleIds(e)) ppl.set(id, (ppl.get(id) || 0) + 1);
    const people = [...ppl.keys()].map(personById).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
    if (PH.person && !ppl.has(PH.person)) PH.person = '';
    const perEl = $('[data-pho-person]', phoEl);
    perEl.hidden = !people.length;
    phoSetHtml(perEl, `<option value="">Everyone</option>${people.map((p) => `<option value="${esc(p.id)}"${PH.person === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}`);
    const tools = $('.pho-tools', phoEl);
    tools.hidden = !total;
    $('.pho-sum', phoEl).hidden = !total;
    $('[data-pho-order]', phoEl).innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.5 3.5v13M3.5 13.5l3 3 3-3M13.5 16.5v-13M10.5 6.5l3-3 3 3"/></svg>${PH.newest ? 'Newest first' : 'Oldest first'}`;
    $('[data-pho-order]', phoEl).title = PH.newest ? 'Show the oldest first' : 'Show the newest first';

    const many = (n, one, more) => `${fmtInt(n)} ${n === 1 ? one : more}`;
    const what = (n) => (all.videos && all.photos ? many(n, 'photo or video', 'photos and videos') : all.videos ? many(n, 'video', 'videos') : many(n, 'photo', 'photos'));
    const top = keepScroll ? list.scrollTop : 0;
    // Kept place: the first photo at the top of the list and how far down it sits.
    let anchor = null;
    if (keepScroll && top > 0) {
      const lt = list.getBoundingClientRect().top;
      const at = [...list.querySelectorAll('.pho-month')].find((m) => m.getBoundingClientRect().bottom > lt);
      const tile = at && [...at.querySelectorAll('[data-pho]')].find((t) => t.getBoundingClientRect().bottom > lt);
      if (tile) anchor = { key: tile.dataset.pho, y: tile.getBoundingClientRect().top - lt };
    }
    if (!total) {
      $('[data-pho-count]', phoEl).textContent = '';
      list.phoHtml = null;
      list.innerHTML = `<div class="lib-empty pho-empty"><p class="ds-empty">No photos yet.</p><p>Photos in your memories show here, in the order of your life. Drop photos on the timeline, or add them here.</p><button type="button" class="btn primary" data-pho-add>Add photos</button></div>`;
      PH.shown = [];
      phoBar();
      return;
    }
    PH.shown = phoFiltered();
    const filtered = PH.src !== 'all' || PH.kind !== 'all' || PH.person || PH.q;
    $('[data-pho-count]', phoEl).textContent = filtered ? `${fmtInt(PH.shown.length)} of ${what(total)}` : what(total);
    // What each month holds (its memories' names for the heading), from the whole filtered list.
    PH.months = new Map();
    for (const it of PH.shown) {
      const mk = phoMonthKey(it);
      const m = PH.months.get(mk) || PH.months.set(mk, { names: [], n: 0 }).get(mk);
      m.n++;
      const name = it.plat ? `From ${it.plat.name}` : it.ev.title;
      if (!m.names.includes(name)) m.names.push(name);
    }
    if (!PH.shown.length) {
      list.phoHtml = null;
      list.innerHTML = `<div class="pho-none"><p>${PH.q ? `No photos match “${esc(PH.q)}”${PH.src !== 'all' || PH.kind !== 'all' || PH.person ? ' with these choices' : ''}.` : 'No photos match these choices.'}</p><button type="button" class="btn" data-pho-clear-filters>Show all photos</button></div>`;
      phoBar();
      return;
    }
    const limit = Math.max(PHO_CHUNK, keepScroll ? PH.limit : 0);
    // Nothing in the list changed (an edit to another memory, a new layer): leave it as it is.
    const listHtml = keepScroll ? phoChunk(0, Math.min(limit, PH.shown.length)) : null;
    if (keepScroll && list.phoHtml === listHtml && limit === PH.limit) {
      phoBar();
      return;
    }
    PH.limit = limit;
    // A month off screen is drawn when it comes near (content-visibility); till then it keeps the height
    // its photos will take, so the scroll bar and a kept place stay true.
    const w = list.clientWidth - 38;
    const cols = Math.max(1, Math.floor((w + 6) / 110));
    PH.rowH = (w - (cols - 1) * 6) / cols + 6;
    PH.cols = cols;
    list.innerHTML = list.phoHtml = listHtml != null ? listHtml : phoChunk(0, Math.min(PH.limit, PH.shown.length));
    list.scrollTop = top;
    phoPinYears();
    const back = anchor && $(`[data-pho="${CSS.escape(anchor.key)}"]`, list);
    if (back) list.scrollTop += back.getBoundingClientRect().top - list.getBoundingClientRect().top - anchor.y;
    phoBar();
    phoTopMonth();
  }
  // Tiles from..to with the chapter and month headings they need. A chunk that starts inside a month
  // carries on that month's grid (see phoMore).
  function phoChunk(from, to) {
    let html = '';
    let open = false;
    for (let i = from; i < to; i++) {
      const it = PH.shown[i];
      const prev = i > 0 ? PH.shown[i - 1] : null;
      const h = phoHead(it);
      const newChapter = !prev || phoHead(prev).key !== h.key;
      const newMonth = newChapter || phoMonthKey(prev) !== phoMonthKey(it);
      const year = Number.isFinite(it.t) ? new Date(it.t).getUTCFullYear() : null;
      const newYear = year != null && (newChapter || new Date(prev.t).getUTCFullYear() !== year);
      if (i === from && !newMonth) {
        html += '<div class="pho-grid pho-cont">';
        open = true;
      } else if (newMonth) {
        if (open) html += '</div></section>';
        if (newChapter) html += `<h3 class="pho-chapter">${h.color ? `<i style="background:${h.color}"></i>` : ''}<span dir="auto">${esc(h.title)}</span>${h.sub ? `<small>${esc(h.sub)}</small>` : ''}</h3>`;
        const mk = phoMonthKey(it);
        // A year starts with its number across the list; each month under it is a group of its own.
        if (newYear) html += `<h4 class="pho-year">${year}</h4>`;
        const m = PH.months.get(mk) || { names: [], n: 0 };
        const label = m.names.length > 2 ? `${m.names.slice(0, 2).join(', ')} and ${m.names.length - 2} more` : m.names.join(' and ');
        const mid = Number.isFinite(it.t) ? Date.parse(`${mk}-15T12:00:00Z`) : '';
        const head = Number.isFinite(it.t) ? `<b>${esc(PHO_MONTH(it.t))}</b>` : '';
        const tall = Math.round(26 + Math.ceil(m.n / (PH.cols || 4)) * (PH.rowH || 110));
        html += `<section class="pho-month" data-month="${mid}" style="contain-intrinsic-size:auto ${tall}px"><h5>${head}<span dir="auto">${esc(label)}</span></h5><div class="pho-grid">`;
        open = true;
      }
      html += phoTile(it);
    }
    if (open) html += '</div></section>';
    return html;
  }
  // The year stays pinned under the chapter's name while you scroll its months.
  function phoPinYears() {
    const list = $('[data-pho-list]', phoEl);
    const h = Math.max(0, ...[...list.querySelectorAll('.pho-chapter')].map((c) => c.offsetHeight));
    if (h) list.style.setProperty('--pho-chap-h', `${h}px`);
  }
  // The next chunk of tiles, or (upTo) every chunk up to that tile, drawn in one go.
  function phoMore(upTo = 0) {
    const list = $('[data-pho-list]', phoEl);
    if (!list || PH.limit >= PH.shown.length) return;
    const from = PH.limit;
    PH.limit = Math.min(PH.shown.length, Math.max(PH.limit + PHO_CHUNK, Math.ceil((upTo + 1) / PHO_CHUNK) * PHO_CHUNK));
    list.phoHtml = null; // the list no longer matches what phoRender last drew
    const html = phoChunk(from, PH.limit);
    // Carrying on a month: its tiles go into the last grid, the rest after it.
    if (html.startsWith('<div class="pho-grid pho-cont">')) {
      const tmp = document.createElement('div');
      tmp.innerHTML = html;
      const cont = tmp.firstElementChild;
      const grids = list.querySelectorAll('.pho-grid');
      grids[grids.length - 1].append(...cont.children);
      cont.remove();
      list.append(...tmp.children);
    } else list.insertAdjacentHTML('beforeend', html);
    phoPinYears();
  }
  const phoDur = (s) => {
    s = Math.round(s || 0);
    return s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '';
  };
  function phoTile(it) {
    const on = PH.sel.has(it.key);
    const name = `${phoTitle(it)}, ${phoWhen(it)}${it.video ? ', video' : ''}`;
    const img = it.thumb ? `<img src="${photoUrl(it.thumb)}" alt="" loading="lazy" decoding="async" draggable="false">` : '';
    const logo = it.plat ? `<span class="pho-src" title="From ${esc(it.plat.name)}">${LLPlatforms.platform(it.plat.key, it.ev.start).icon}</span>` : '';
    const vid = it.video ? `<span class="pho-vid"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.5 4.5v11l9-5.5z"/></svg>${phoDur(it.p.dur)}</span>` : '';
    return `<div class="pho-tile${on ? ' on' : ''}${it.thumb ? '' : ' no-thumb'}" data-pho="${it.key}" draggable="true">
        <button type="button" class="pho-open" data-pho-open aria-label="${esc(name)}">${img}</button>${logo}${vid}
        <button type="button" class="pho-tick" data-pho-tick role="checkbox" aria-checked="${on}" aria-label="Pick ${esc(name)}"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.5 10.5 3 3 6-7"/></svg></button>
      </div>`;
  }
  // The bar under the list while photos are picked.
  function phoBar() {
    const bar = $('[data-pho-bar]', phoEl);
    if (!bar) return;
    phoEl.classList.toggle('picking', PH.sel.size > 0);
    if (!PH.sel.size) {
      bar.hidden = true;
      bar.innerHTML = '';
      return;
    }
    bar.hidden = false;
    bar.innerHTML = `<span class="pho-n" aria-live="polite">${fmtInt(PH.sel.size)} selected</span>
      <button type="button" class="btn primary" data-pho-act="new">Make a memory</button>
      <button type="button" class="btn" data-pho-act="add">Add to a memory</button>
      <button type="button" class="btn icon" data-pho-act="more" aria-haspopup="menu" aria-label="More for the selected photos" title="More"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="4.5" cy="10" r="1.3" class="fill"/><circle cx="10" cy="10" r="1.3" class="fill"/><circle cx="15.5" cy="10" r="1.3" class="fill"/></svg></button>
      <span class="sp"></span>
      <button type="button" class="link-btn" data-pho-act="clear">Clear</button>`;
  }
  function phoPick(key, on) {
    if (on) PH.sel.add(key);
    else PH.sel.delete(key);
    const tile = $(`[data-pho="${CSS.escape(key)}"]`, phoEl);
    if (tile) {
      tile.classList.toggle('on', on);
      $('[data-pho-tick]', tile).setAttribute('aria-checked', String(on));
    }
  }
  function phoPickRange(key) {
    const a = PH.shown.findIndex((it) => it.key === PH.anchor);
    const b = PH.shown.findIndex((it) => it.key === key);
    if (a < 0 || b < 0) return phoPick(key, !PH.sel.has(key));
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) phoPick(PH.shown[i].key, true);
  }
  // The picked pictures, fresh from the index (the timeline may have changed since the list was drawn), in
  // the order shown, then any picked ones a filter now hides.
  function phoPicked() {
    const all = phoAll();
    const keys = PH.shown.map((it) => it.key).filter((k) => PH.sel.has(k));
    for (const k of PH.sel) if (!keys.includes(k)) keys.push(k);
    return keys.map((k) => all.byFile.get(k)).filter(Boolean);
  }

  // The month at the top of the panel: a dashed line marks it on the timeline.
  function phoTopMonth() {
    const list = $('[data-pho-list]', phoEl);
    if (!list) return;
    const top = list.getBoundingClientRect().top;
    let month = null;
    for (const sec of list.querySelectorAll('.pho-month')) {
      const r = sec.getBoundingClientRect();
      if (r.bottom > top + 24) {
        month = sec.dataset.month ? Number(sec.dataset.month) : null;
        break;
      }
    }
    if (month !== PH.month) {
      PH.month = month;
      placePhoLine();
    }
  }
  function placePhoLine() {
    // The photo pointed at, else the month at the top of the list.
    const at = PH.hoverT != null ? PH.hoverT : PH.month;
    const x = PH.open && at != null && S.layout ? scrubX(at) : null;
    phoLine.hidden = x == null;
    if (x == null) return;
    const tl = timelineEl.getBoundingClientRect();
    const ax = axisWrap.getBoundingClientRect();
    const lw = lanesWrap.getBoundingClientRect();
    phoLine.style.left = `${Math.round(x) - 1}px`;
    phoLine.style.top = `${ax.top - tl.top}px`;
    phoLine.style.height = `${Math.max(0, lw.top + lanesWrap.clientHeight - ax.top)}px`;
  }
  // A memory opened on the timeline: its photos come into view in the panel.
  function phoShowEv(id) {
    if (!PH.open) return;
    const i = PH.shown.findIndex((it) => it.evs.some((e) => e.id === id));
    if (i < 0) return;
    if (PH.limit <= i) phoMore(i);
    const tile = $(`[data-pho="${CSS.escape(PH.shown[i].key)}"]`, phoEl);
    const sec = tile && tile.closest('.pho-month');
    const list = $('[data-pho-list]', phoEl);
    if (sec && list) list.scrollTop += sec.getBoundingClientRect().top - list.getBoundingClientRect().top - 4;
  }
  function phoTip(tile) {
    const it = tile && phoAll().byFile.get(tile.dataset.pho);
    if (!it) return;
    PH.hover = it.key;
    PH.hoverT = Number.isFinite(it.t) ? it.t : null;
    placePhoLine();
    setRing(it.ev.id);
    const more = it.evs.length > 1 ? `<span>In ${plural(it.evs.length, 'memory', 'memories')}</span>` : '';
    tip.innerHTML = `<b dir="auto">${esc(phoTitle(it))}</b><span>${esc(phoWhen(it))}</span>${more}`;
    tip.dataset.id = '';
    tip.hidden = false;
    const r = tile.getBoundingClientRect();
    const tr = tip.getBoundingClientRect();
    tip.style.left = `${clamp(r.left + r.width / 2 - tr.width / 2, 8, innerWidth - tr.width - 8)}px`;
    tip.style.top = `${r.bottom + 6 + tr.height > innerHeight - 8 ? r.top - tr.height - 6 : r.bottom + 6}px`;
  }
  function phoUntip() {
    if (!PH.hover) return;
    PH.hover = null;
    PH.hoverT = null;
    placePhoLine();
    hideTooltip();
    setRing(null);
  }

  phoEl.addEventListener('click', (e) => {
    if (e.target.closest('[data-pho-close]')) return closePhotos();
    if (e.target.closest('[data-pho-add]')) return $('#photoImportFile').click();
    if (e.target.closest('[data-pho-order]')) {
      PH.newest = !PH.newest;
      return phoRender();
    }
    if (e.target.closest('[data-pho-clear-filters]')) {
      Object.assign(PH, { src: 'all', kind: 'all', person: '', q: '' });
      $('[data-pho-q]', phoEl).value = '';
      return phoRender();
    }
    const src = e.target.closest('[data-pho-src]');
    if (src) {
      PH.src = src.dataset.phoSrc;
      return phoRender();
    }
    const act = e.target.closest('[data-pho-act]');
    if (act) return phoAct(act.dataset.phoAct, act);
    const tile = e.target.closest('[data-pho]');
    if (!tile) return;
    const key = tile.dataset.pho;
    // The tick, Ctrl + click or a click while picking: pick it. Shift + click: everything from the last pick.
    const picking = e.target.closest('[data-pho-tick]') || e.ctrlKey || e.metaKey || (PH.sel.size && !e.shiftKey);
    if (e.shiftKey && PH.anchor) {
      phoPickRange(key);
      PH.anchor = key;
      return phoBar();
    }
    if (picking) {
      phoPick(key, !PH.sel.has(key));
      PH.anchor = key;
      return phoBar();
    }
    const i = PH.shown.findIndex((it) => it.key === key);
    phoUntip();
    openLightboxList(PH.shown.map((it) => ({ file: it.p.file, video: it.video, poster: it.p.poster, ev: it.ev, title: phoTitle(it), t: it.t, when: phoWhen(it) })), i, { lib: true });
  });
  phoEl.addEventListener('change', (e) => {
    if (e.target.matches('[data-pho-kind]')) PH.kind = e.target.value;
    else if (e.target.matches('[data-pho-person]')) PH.person = e.target.value;
    else return;
    phoRender();
  });
  let phoQTimer = null;
  phoEl.addEventListener('input', (e) => {
    if (!e.target.matches('[data-pho-q]')) return;
    clearTimeout(phoQTimer);
    phoQTimer = setTimeout(() => {
      PH.q = e.target.value.trim().toLowerCase();
      phoRender();
    }, 150);
  });
  phoEl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && e.target.matches('[data-pho-q]') && e.target.value) {
      e.preventDefault();
      e.stopPropagation(); // clears the find box; the next Esc clears the picks, then closes the panel
      e.target.value = '';
      clearTimeout(phoQTimer);
      PH.q = '';
      phoRender();
      return;
    }
    // Arrows move between photos; Space picks one; Enter opens it (a button already does). Not while
    // the viewer is open over them: its arrows step through the photos.
    if (!lb.hidden) return;
    const btn = e.target.closest('[data-pho-open], [data-pho-tick]');
    if (!btn) return;
    const tile = btn.closest('[data-pho]');
    if (e.key === ' ' && btn.matches('[data-pho-open]')) {
      e.preventDefault();
      phoPick(tile.dataset.pho, !PH.sel.has(tile.dataset.pho));
      PH.anchor = tile.dataset.pho;
      return phoBar();
    }
    const tiles = [...phoEl.querySelectorAll('[data-pho]')];
    const i = tiles.indexOf(tile);
    const cols = Math.max(1, getComputedStyle(tile.parentElement).gridTemplateColumns.split(' ').length);
    const to = { ArrowLeft: i - 1, ArrowRight: i + 1, ArrowUp: i - cols, ArrowDown: i + cols, Home: 0, End: tiles.length - 1 }[e.key];
    if (to == null) return;
    e.preventDefault();
    e.stopPropagation(); // the timeline's own arrows don't move it
    if (to >= tiles.length - cols * 2) phoMore();
    const next = [...phoEl.querySelectorAll('[data-pho]')][clamp(to, 0, phoEl.querySelectorAll('[data-pho]').length - 1)];
    if (next) {
      $('[data-pho-open]', next).focus();
      next.scrollIntoView({ block: 'nearest' });
    }
  });
  phoEl.addEventListener('scroll', (e) => {
    if (!e.target.matches || !e.target.matches('[data-pho-list]')) return;
    const l = e.target;
    if (l.scrollTop + l.clientHeight > l.scrollHeight - 900) phoMore();
    phoUntip();
    phoTopMonth();
  }, { capture: true, passive: true });
  phoEl.addEventListener('pointerover', (e) => {
    const tile = e.target.closest && e.target.closest('[data-pho]');
    if (tile && tile.dataset.pho !== PH.hover) phoTip(tile);
  });
  phoEl.addEventListener('pointerout', (e) => {
    const tile = e.target.closest && e.target.closest('[data-pho]');
    if (tile && !tile.contains(e.relatedTarget)) phoUntip();
  });
  phoEl.addEventListener('focusin', (e) => {
    const tile = e.target.closest('[data-pho]');
    if (tile && e.target.matches(':focus-visible')) phoTip(tile);
  });
  phoEl.addEventListener('focusout', (e) => {
    if (!phoEl.contains(e.relatedTarget) || !(e.relatedTarget && e.relatedTarget.closest('[data-pho]'))) phoUntip();
  });

  // What the picked photos can do. Every change is one Undo step.
  // A memory (or a movie, series, song or game on its own) can take pictures unless it is a country or an
  // imported day (those hold what the backup brought).
  const phoCanTake = (ev) => !!ev && !ev.source && !isCountryLayer(layerById(ev.layerId));
  function phoAct(act, btn) {
    const picked = phoPicked();
    if (act === 'clear') return phoUnpick();
    if (!picked.length) return;
    if (act === 'new') return phoNewMemory(picked);
    if (act === 'add') return phoAddTo(picked);
    if (act === 'more') {
      const r = btn.getBoundingClientRect();
      const one = picked.length === 1 && !picked[0].video ? picked[0] : null;
      const evsOut = new Set(picked.flatMap((it) => it.evs));
      openCtx(
        [
          { label: one ? `Use as the cover of “${shortName(one.ev.title)}”` : 'Use as cover (pick one photo)', disabled: !one, fn: () => phoCover(one) },
          { label: Store.mode === 'server' ? 'Save copies…' : 'Save copies', fn: () => phoSaveCopies(picked) },
          { sep: true },
          { label: evsOut.size === 1 ? 'Take out of its memory…' : 'Take out of their memories…', danger: true, fn: () => phoTakeOut(picked) },
        ],
        { x: r.left, y: r.top, above: true },
      );
    }
  }
  function phoNewMemory(picked) {
    const dated = picked.filter((it) => Number.isFinite(it.t)).map((it) => it.t);
    const day = (t) => new Date(t).toISOString().slice(0, 10);
    const a = dated.length ? day(Math.min(...dated)) : '';
    const b = dated.length ? day(Math.max(...dated)) : '';
    const photos = picked.filter((it) => !it.video).map((it) => ({ ...it.p, id: uid() }));
    const videos = picked.filter((it) => it.video).map((it) => ({ ...it.p, id: uid() }));
    openEventForm(null, { start: a || undefined, end: b && b !== a ? b : undefined, kind: b && b !== a ? 'period' : undefined, photos, videos }, null);
    phoUnpick(); // done with them: the form has them now
    if (videos.length > DAY_VIDEOS) toast(`${plural(videos.length - DAY_VIDEOS, 'video', 'videos')} didn’t fit: a memory holds at most ${fmtInt(DAY_VIDEOS)} videos`);
  }
  function phoUnpick() {
    [...PH.sel].forEach((k) => phoPick(k, false));
    PH.anchor = null;
    phoBar();
  }
  // Puts pictures into a memory (skipping ones it already holds). Returns how many went in.
  // Puts the picked pictures into a memory: { n } added, and { full } videos that didn't fit.
  function phoPutInto(ev, picked) {
    const have = new Set([...(ev.photos || []), ...(ev.videos || [])].map((x) => x.file));
    const photos = picked.filter((it) => !it.video && !have.has(it.p.file)).map((it) => ({ ...it.p, id: uid() }));
    const room = Math.max(0, DAY_VIDEOS - (ev.videos || []).length);
    const newVideos = picked.filter((it) => it.video && !have.has(it.p.file));
    const videos = newVideos.slice(0, room).map((it) => ({ ...it.p, id: uid() }));
    const full = newVideos.length - videos.length;
    if (!photos.length && !videos.length) return { n: 0, full };
    ev.photos = [...(ev.photos || []), ...photos];
    if (videos.length) ev.videos = [...(ev.videos || []), ...videos];
    if (!ev.solo && !ev.noCover && !(ev.cover && ev.photos.some((p) => p.id === ev.cover)) && ev.photos.length) ev.cover = ev.photos[0].id;
    ev.updatedAt = nowIso();
    return { n: photos.length + videos.length, full };
  }
  function phoAddDone(ev, picked) {
    const { n, full } = phoPutInto(ev, picked);
    const what = picked.some((it) => it.video) ? (n === 1 ? 'picture' : 'pictures') : n === 1 ? 'photo' : 'photos';
    const most = `a memory holds at most ${fmtInt(DAY_VIDEOS)} videos`;
    if (!n) return toast(full ? `“${shortName(ev.title)}” has no room for more videos: ${most}.` : `“${shortName(ev.title)}” already has ${picked.length === 1 ? 'it' : 'them'}.`);
    const l = layerById(ev.layerId);
    if (l && !libOnly(ev)) l.hidden = false;
    phoUnpick();
    commit(`Add ${n} ${what} to “${shortName(ev.title)}”`);
    toast(`Added ${n} ${what} to “${ev.title}”${full ? `. ${plural(full, 'video', 'videos')} didn’t fit: ${most}` : ''}`, { label: 'Undo', fn: undo });
  }
  // "Add to a memory": a dialog that finds a memory by name.
  function phoAddTo(picked) {
    const evs = S.data.events.filter(phoCanTake).sort((a, b) => (b.start ? extent(b).a : -Infinity) - (a.start ? extent(a).a : -Infinity));
    openModal(`<div class="pho-pick"><div class="snap-head"><h2>Add ${plural(picked.length, 'photo', 'photos')} to a memory</h2><span class="sp"></span><button type="button" class="x" data-close aria-label="Close">×</button></div>
      <div class="song-box lib-find"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5.5"/><path d="m13 13 4 4"/></svg><input type="search" data-pp-q placeholder="Find a memory" aria-label="Find a memory" autocomplete="off" spellcheck="false"></div>
      <div class="pho-pick-list" role="listbox" aria-label="Memories" data-pp-list></div>
      <p class="pho-pick-note">Photos stay in the memories they’re in now too.</p></div>`);
    const card = $('.pho-pick', modalCard);
    const q = $('[data-pp-q]', card);
    const listEl = $('[data-pp-list]', card);
    const draw = () => {
      const s = q.value.trim().toLowerCase();
      const hits = (s ? evs.filter((e) => phoFindText(e).includes(s)) : evs).slice(0, 60);
      listEl.innerHTML = hits.length
        ? hits.map((e) => `<button type="button" role="option" class="ml-mem pho-pick-row" data-pp-ev="${e.id}"><i style="background:${evColor(e)}"></i><span dir="auto">${esc(e.title)}</span><small>${esc(e.start ? whenText(e) : e.solo ? 'No date yet' : 'Unplaced')}</small></button>`).join('')
        : `<p class="lib-none">${s ? `No memory matches “${esc(s)}”.` : 'No memories can take photos yet.'}</p>`;
    };
    draw();
    q.addEventListener('input', draw);
    q.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const first = $('[data-pp-ev]', listEl);
        if (first) first.click();
      } else if (e.key === 'ArrowDown') {
        const first = $('[data-pp-ev]', listEl);
        if (first) (e.preventDefault(), first.focus());
      }
    });
    listEl.addEventListener('keydown', (e) => {
      const b = e.target.closest('[data-pp-ev]');
      if (!b || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
      e.preventDefault();
      const sib = e.key === 'ArrowDown' ? b.nextElementSibling : b.previousElementSibling;
      (sib || (e.key === 'ArrowUp' ? q : b)).focus();
    });
    listEl.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pp-ev]');
      const ev = b && eventById(b.dataset.ppEv);
      if (!ev) return;
      closeModal();
      phoAddDone(ev, picked);
    });
    setTimeout(() => q.focus(), 0);
  }
  function phoCover(it) {
    const ev = it && eventById(it.ev.id);
    const p = ev && (ev.photos || []).find((x) => x.file === it.p.file);
    if (!p) return;
    ev.cover = p.id;
    ev.noCover = false;
    ev.updatedAt = nowIso();
    phoUnpick();
    commit(`Change the photo of “${shortName(ev.title)}”`);
    toast(`It’s now the cover of “${ev.title}”`, { label: 'Undo', fn: undo });
  }
  async function phoTakeOut(picked) {
    const evs = [...new Set(picked.flatMap((it) => it.evs))];
    const what = picked.some((it) => it.video) ? plural(picked.length, 'picture', 'pictures') : plural(picked.length, 'photo', 'photos');
    const where = evs.length === 1 ? `“${shortName(evs[0].title)}”` : plural(evs.length, 'memory', 'memories');
    const imported = evs.some((e) => e.source);
    const ok = await confirmBox(`Take ${what} out of ${where}?`, `${picked.length === 1 ? 'It leaves' : 'They leave'} your timeline.${imported ? ' A later import won’t bring imported ones back.' : ''} You can undo right after.`, 'Take out');
    if (!ok) return;
    const files = new Set(picked.map((it) => it.p.file));
    let n = 0;
    const emptied = new Set(); // imported days left with nothing
    let goneDays = 0; // days of pictures whose last posts went back to the posts day
    for (const e of evs) {
      const ev = eventById(e.id);
      if (!ev) continue;
      const before = [...(ev.photos || []), ...(ev.videos || [])];
      if (!before.some((x) => files.has(x.file))) continue;
      n++;
      const takeOut = () => {
        ev.photos = (ev.photos || []).filter((p) => !files.has(p.file));
        if (ev.videos) {
          ev.videos = ev.videos.filter((v) => !files.has(v.file));
          if (!ev.videos.length) delete ev.videos;
        }
        if (ev.cover && !ev.photos.some((p) => p.id === ev.cover)) ev.cover = null;
        if (!ev.photos.length) ev.noCover = false;
        const goneIds = new Set(before.filter((x) => files.has(x.file)).map((x) => x.id));
        const lost = postsOf(ev).filter((p) => [...(p.photos || []), ...(p.videos || [])].some((id) => goneIds.has(id)));
        settleRemovedPictures(ev, before);
        // A post that was only these pictures has nothing left to show: it goes, and an import won't bring it back.
        // Only posts that lost pictures just now; a word, title, link, place or person of the post keeps it.
        const bare = lost.filter((p) => !(p.photos || []).length && !(p.videos || []).length && !postSays(p));
        if (bare.length) {
          ev.posts = ev.posts.filter((p) => !bare.includes(p));
          rememberRemoved('posts', bare.map((p) => p.key).filter(Boolean));
          if (!ev.posts.length) delete ev.posts;
        }
      };
      if (ev.source) followPosts(ev, takeOut); // the day's words and title follow its posts
      else (takeOut(), (ev.updatedAt = nowIso()));
      // Posts left without pictures go back to the platform's day of posts, as an import (and Edit post) does;
      // a day of pictures that has nothing else left goes with them.
      const L = window.LLImport;
      if (ev.source && L && L.unsortPhotoPosts && postsOf(ev).some((p) => !L.hasPics(p))) {
        const r = L.unsortPhotoPosts(S.data, socialMode(), { uid, now: nowIso }, [ev]);
        goneDays += r.removed;
      }
      if (!S.data.events.includes(ev)) continue;
      if (ev.source && !postsOf(ev).length && !ev.photos.length && !(ev.videos || []).length && !dayHasYours(ev)) emptied.add(ev.id);
    }
    if (!n) return;
    if (emptied.size) S.data.events = S.data.events.filter((e) => !emptied.has(e.id));
    if ((emptied.size || goneDays) && S.multi.size) setMulti([...S.multi].filter((id) => eventById(id)));
    phoUnpick();
    commit(`Take ${what} out of ${where}`);
    const g = emptied.size + goneDays;
    const gone = g ? `. ${g === 1 ? 'A day' : `${g} days`} had nothing else, so ${g === 1 ? 'it’s' : 'they’re'} gone too` : '';
    toast(`Took ${what} out of ${where}${gone}`, { label: 'Undo', fn: undo });
  }
  // Copies of the picked pictures, named by day and memory. The desktop app asks for a folder; the
  // browser version downloads them.
  async function phoSaveCopies(picked) {
    const used = new Map();
    const safe = (s) => String(s).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Photo';
    const files = picked.map((it) => {
      const ext = (it.p.file.match(/\.[a-z0-9]+$/i) || ['.jpg'])[0];
      const day = Number.isFinite(it.t) ? new Date(it.t).toISOString().slice(0, 10) : '';
      const base = safe(`${day ? `${day} ` : ''}${it.ev.title}`);
      const k = base.toLowerCase();
      const n = (used.get(k) || 0) + 1;
      used.set(k, n);
      return { file: it.p.file, name: `${base}${n > 1 ? ` ${n}` : ''}${ext}` };
    });
    const desk = window.allmylifeDesktop && window.allmylifeDesktop.photos;
    if (desk) {
      const r = await desk.saveCopies(files);
      if (!r || r.canceled) return;
      if (r.error) return toast(`The copies couldn’t be saved: ${r.error}`);
      toast(`Saved ${plural(r.saved, 'copy', 'copies')} to ${shortName(r.folderName || 'the folder')}${r.failed ? ` (${r.failed} couldn’t be copied)` : ''}`, { label: 'Show folder', fn: () => desk.showFolder() });
      return;
    }
    for (const f of files) {
      const a = document.createElement('a');
      a.href = photoUrl(f.file);
      a.download = f.name;
      document.body.append(a);
      a.click();
      a.remove();
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  // Drag photos onto a memory on the timeline to add them there (one Undo step). Dragging a picked
  // photo takes every picked one.
  let phoDrag = null; // [items]
  let phoDropEl = null;
  const phoDropOff = () => {
    if (phoDropEl) phoDropEl.classList.remove('lib-drop');
    phoDropEl = null;
  };
  phoEl.addEventListener('dragstart', (e) => {
    const tile = e.target.closest && e.target.closest('[data-pho]');
    const it = tile && phoAll().byFile.get(tile.dataset.pho);
    if (!it) return;
    phoUntip();
    phoDrag = PH.sel.has(it.key) ? phoPicked() : [it];
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData('text/x-allmylife-photos', String(phoDrag.length));
    const img = $('img', tile);
    if (img) e.dataTransfer.setDragImage(img, 24, 24);
    document.body.classList.add('lib-dragging');
  });
  phoEl.addEventListener('dragend', () => {
    phoDrag = null;
    phoDropOff();
    hideTooltip();
    document.body.classList.remove('lib-dragging');
  });
  function phoDropTarget(e) {
    const el = e.target.closest && e.target.closest('[data-ev]');
    const ev = el && eventById(el.dataset.ev);
    return phoCanTake(ev) ? { el, ev } : null;
  }
  lanesSvg.addEventListener('dragover', (e) => {
    if (!phoDrag) return;
    const t = phoDropTarget(e);
    if (!t) return phoDropOff();
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (phoDropEl !== t.el) {
      phoDropOff();
      phoDropEl = t.el;
      phoDropEl.classList.add('lib-drop');
      tip.innerHTML = `<b>Add ${plural(phoDrag.length, 'photo', 'photos')}</b><span>to “${esc(shortName(t.ev.title))}”</span>`;
      tip.dataset.id = '';
      tip.hidden = false;
    }
    const r = tip.getBoundingClientRect();
    tip.style.left = `${clamp(e.clientX + 14, 8, innerWidth - r.width - 8)}px`;
    tip.style.top = `${clamp(e.clientY + 18, 8, innerHeight - r.height - 8)}px`;
  });
  // For the tests (tests/photos.cjs).
  window.__allmylifePhotos = {
    open: () => openPhotos(),
    close: () => closePhotos(),
    state: () => ({ open: PH.open, ring: S.ring || null, month: PH.month, line: !phoLine.hidden, shown: PH.shown.map((it) => it.key), sel: [...PH.sel], total: PH.open ? phoAll().items.length : null, limit: PH.limit }),
    item: (key) => {
      const it = phoAll().byFile.get(key);
      return it ? { key, t: Number.isFinite(it.t) ? new Date(it.t).toISOString() : null, ev: it.ev.id, evs: it.evs.map((e) => e.id), src: it.src, video: it.video } : null;
    },
    // Reads the dates of older photos now instead of 6 s after start-up, and waits for it.
    readTimes: async (forget = false) => {
      if (forget) {
        PT.map = new Map();
        phoTimesSave();
      }
      phoTimesAtStart();
      while (PT.working) await new Promise((r) => setTimeout(r, 30));
      return [...phoTimes()];
    },
    // How long drawing the panel takes (ms), with the index made again from scratch.
    timeRender: (keepScroll = false) => {
      phoIdx = null;
      const t0 = performance.now();
      phoRender({ keepScroll });
      void phoEl.offsetHeight; // the layout too
      return performance.now() - t0;
    },
  };
  lanesSvg.addEventListener('dragleave', (e) => {
    if (phoDropEl && !phoDropEl.contains(e.relatedTarget)) {
      phoDropOff();
      hideTooltip();
    }
  });
  lanesSvg.addEventListener('drop', (e) => {
    if (!phoDrag) return;
    const t = phoDropTarget(e);
    const picked = phoDrag;
    // Let go here too: the drop redraws the panel, so its tile is gone and its dragend never reaches phoEl.
    phoDrag = null;
    document.body.classList.remove('lib-dragging');
    phoDropOff();
    hideTooltip();
    if (!t) return;
    e.preventDefault();
    e.stopPropagation(); // not also a drop of files on the timeline
    phoAddDone(t.ev, picked);
  });

  // ═══════════════════════════════════════════════════════════ memory card
  // Videos on the usual card: only an imported memory has them, and an imported day normally opens in
  // the day sheet; one that no longer can (made a period, say) shows its pictures and words here.
  function cardMedia(ev, cov) {
    const videos = ev.videos || [];
    const players = videos.map((v) => `<video data-video="${esc(v.id)}" controls preload="none" playsinline${v.poster ? ` poster="${photoUrl(v.poster)}"` : ''} src="${photoUrl(v.file)}"${v.cap ? ` title="${esc(v.cap)}"` : ''}></video>`).join('');
    const poster = (videos.find((v) => v.poster) || {}).poster || '';
    return { others: ev.photos.filter((p) => !cov || p.id !== cov.id), tail: players, poster };
  }
  // "9:05 pm" from "2019-03-02T21:05:30", as written (no time-zone change).
  function clockText(t) {
    const m = /T(\d\d):(\d\d)/.exec(String(t || ''));
    if (!m) return '';
    const h = +m[1];
    return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'am' : 'pm'}`;
  }
  // ═══════════════════════════════════════════════════════════ day sheet
  // An imported social media day opens as a reading sheet docked on the right (Direction A, "the
  // diary page"): the day reads top to bottom, each post's time and kind in a margin with its
  // platform's logo. The timeline narrows and stays usable; a line marks the open day. ‹ › and ← →
  // step to the day before or after on the same layer. Every word goes through esc(), every
  // address through cleanUrl(): it all came from a backup.
  const sheetEl = $('#daySheet');
  const DS_IC = {
    prev: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12 4.5-5.5 5.5 5.5 5.5"/></svg>',
    next: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 4.5 5.5 5.5L8 15.5"/></svg>',
    close: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15"/></svg>',
    out: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M11 3.5h5.5V9M16.5 3.5 10 10M8.5 4.5h-3a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-3"/></svg>',
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6.5v11l9-5.5z"/></svg>',
    bin: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 5.5h13M8 5.5V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5M5.5 5.5l.8 10.6a1 1 0 0 0 1 .9h5.4a1 1 0 0 0 1-.9l.8-10.6M8.5 8.5v5.5M11.5 8.5v5.5"/></svg>',
  };
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  // The imported day a sheet shows: a memory from a platform LLPlatforms knows, kept as one day.
  const sheetPlatform = (ev, time) => (ev && ev.source && window.LLPlatforms ? LLPlatforms.platform(ev.source.kind, time || ev.start) : null);
  const isSheetDay = (ev) => !!sheetPlatform(ev) && !!parseD(ev.start) && !!parseD(ev.start).d && !isPeriod(ev);
  function longDay(s) {
    const p = parseD(s);
    if (!p || !p.d) return fmtD(s);
    return `${WEEKDAYS[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()]} ${p.d} ${MONTHS_LONG[p.m - 1]} ${p.y}`;
  }
  // "0:42", "12:05", "1:02:09" from seconds.
  function clipLength(sec) {
    const s = Math.round(Number(sec) || 0);
    if (s <= 0) return '';
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
  }
  // What kind of post it was, for the margin, in a few words.
  // A reply, a repost or a post another platform shared says so even with pictures (X's).
  const POST_KINDS_FIRST = { reply: 'You replied', repost: 'You reposted', facebook: 'Shared from Facebook', instagram: 'Shared from Instagram', sticker: 'A sticker you posted' };
  function postKind(p, nPhotos, nVideos) {
    if (Object.prototype.hasOwnProperty.call(POST_KINDS_FIRST, p.cat)) return POST_KINDS_FIRST[p.cat];
    if (nPhotos || nVideos) {
      if (!nPhotos) return nVideos === 1 ? 'A video you posted' : 'Videos you posted';
      if (!nVideos) return nPhotos === 1 ? 'A photo you posted' : 'Photos you posted';
      return 'Photos and videos';
    }
    return { status: 'You wrote', photos: 'You posted', link: 'A link you shared', reshare: 'You shared', checkin: 'You checked in', app: 'An app posted', review: 'You recommended', wall: 'On a friend’s page' }[p.cat] || 'You posted';
  }
  const upFirst = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

  // ── Editing and deleting one post
  // The day's words and title follow its posts while you haven't written your own (as the import does).
  function followPosts(ev, change) {
    const L = window.LLImport;
    const m0 = L ? L.mirror(ev) : null;
    const t0 = L ? L.autoTitle(ev) : null;
    change();
    if (L) {
      if (ev.notes === m0) ev.notes = L.mirror(ev);
      if (ev.title === t0) ev.title = L.autoTitle(ev) || ev.title;
    }
    ev.updatedAt = nowIso();
  }
  // Remembers what you removed from an imported day, so a later import doesn't bring it back.
  function rememberRemoved(kind, keys) {
    const ks = (keys || []).filter((k) => fits(KEY_OK, k));
    if (!ks.length) return;
    const r = S.data.removedImports || { posts: [], media: [], postMedia: [] };
    S.data.removedImports = { posts: [], media: [], postMedia: [], ...r, [kind]: [...new Set([...(r[kind] || []), ...ks])].slice(-REMOVED_MAX) };
  }
  const mediaKeys = (x) => (x ? [x.key, ...(x.keys || [])].filter(Boolean) : []);
  // After pictures left an imported day (Edit post, Pictures and details, or Edit memory on a day
  // that no longer opens in the sheet): posts stop pointing at them, and an import won't bring them
  // back to this layer (postMedia for a posts day, media for a photos day). A picture another post
  // still shows stays on the day and isn't remembered.
  function settleRemovedPictures(ev, before) {
    const now = new Set([...(ev.photos || []), ...(ev.videos || [])].map((x) => x.id));
    const gone = before.filter((x) => !now.has(x.id));
    if (!gone.length) return;
    for (const p of postsOf(ev)) {
      for (const kind of ['photos', 'videos']) {
        if (!p[kind]) continue;
        p[kind] = p[kind].filter((id) => now.has(id));
        if (!p[kind].length) delete p[kind];
      }
    }
    if (ev.source) rememberRemoved(ev.source.part === 'posts' ? 'postMedia' : 'media', gone.flatMap(mediaKeys));
  }
  // Takes a picture off the day once no post shows it any more.
  function dropMedia(ev, kind, id) {
    if (postsOf(ev).some((p) => (p[kind] || []).includes(id))) return;
    ev[kind] = (ev[kind] || []).filter((x) => x.id !== id);
    if (kind === 'photos') {
      if (ev.cover === id) ev.cover = null;
      if (!ev.photos.length) ev.noCover = false;
    } else if (!ev.videos.length) delete ev.videos;
  }
  // A link between memories goes away on the other side too, whether the day or one of its posts holds it.
  function unlinkFrom(other, id) {
    if (!other) return;
    other.related = (other.related || []).filter((x) => x !== id);
    for (const p of postsOf(other)) {
      if (!(p.related || []).includes(id)) continue;
      p.related = p.related.filter((x) => x !== id);
      if (!p.related.length) delete p.related;
    }
  }
  // Deletes one post with its own photos and videos (one Undo step). A later import skips it. The
  // last post gone, with no other pictures left, takes its day with it.
  function deletePost(evId, postId) {
    const ev = eventById(evId);
    const post = ev && postsOf(ev).find((p) => p.id === postId);
    if (!post) return;
    closePopover(); // an open form saves what you typed first (its own Undo step)
    followPosts(ev, () => {
      ev.posts = ev.posts.filter((p) => p !== post);
      for (const id of post.photos || []) dropMedia(ev, 'photos', id);
      for (const id of post.videos || []) dropMedia(ev, 'videos', id);
    });
    if (post.key) rememberRemoved('posts', [post.key]);
    const clock = clockText(post.time);
    const what = clock ? `the ${clock} post` : 'the post';
    if (!ev.posts.length && !ev.photos.length && !(ev.videos || []).length && !dayHasYours(ev)) {
      S.data.events = S.data.events.filter((e) => e !== ev);
      S.multi.delete(ev.id);
      commit(`Delete the last post from ${fmtD(ev.start)}`);
      toast(`Deleted ${what}. ${longDay(ev.start)} had nothing else, so it’s gone too.`, { label: 'Undo', fn: undo });
      return;
    }
    if (!ev.posts.length) delete ev.posts;
    commit(`Delete a post from ${fmtD(ev.start)}`);
    toast(ev.posts ? `Deleted ${what}` : `Deleted ${what}. The day stays for what you added to it.`, { label: 'Undo', fn: undo });
  }
  // What you gave an imported day yourself keeps it (tags past the import's own one), and so does a link
  // to it from another memory or post, so the link keeps somewhere to point (as LLImport's leftEmpty).
  function dayHasYours(ev) {
    if ((ev.notes || '').trim() || (ev.links || []).length || (ev.people || []).length || ev.colorId || ev.hex || ev.place || (ev.related || []).length || (ev.songs || []).length || (ev.titles || []).length || ev.degree) return true;
    if ((ev.tags || []).length > 1) return true;
    return S.data.events.some((x) => x !== ev && ((x.related || []).includes(ev.id) || postsOf(x).some((p) => (p.related || []).includes(ev.id))));
  }
  // Does a post say anything besides its pictures? (Its link back to the platform alone doesn't count.)
  function postSays(p) {
    return !!(String(p.text || '').trim() || String(p.title || '').trim() || String(p.with || '').trim() || (p.links || []).length || p.place || p.item || (p.related || []).length || (p.people || []).length);
  }
  // Where a form opened from the day sheet sits: just left of the sheet.
  function sheetFormAnchor(btn) {
    const s = sheetEl.getBoundingClientRect();
    const r = btn ? btn.getBoundingClientRect() : { top: s.top + 60 };
    return { x: Math.max(0, s.left - 460), y: r.top }; // the form (about 420 px) ends just before the sheet
  }
  // Photos at their real shape: one alone fills the column, then pairs side by side (three: one, then two).
  function sheetPhotos(list) {
    if (!list.length) return '';
    const shape = (p) => (p.w > 0 && p.h > 0 ? `aspect-ratio:${p.w} / ${p.h}` : 'aspect-ratio:4 / 3');
    const one = (p) => `<button type="button" class="ds-ph" data-photo="${esc(p.id)}" style="${shape(p)}" aria-label="${esc(p.cap ? `See it large: ${p.cap}` : 'See the photo large')}"><img src="${photoUrl(p.thumb)}" alt="" loading="lazy"></button>`;
    const rows = [];
    let i = 0;
    if (list.length % 2 === 1) rows.push([list[i++]]);
    while (i < list.length) rows.push([list[i++], list[i++]]);
    return `<div class="ds-photos">${rows.map((r) => `<div class="ds-row n${r.length}">${r.map(one).join('')}</div>`).join('')}</div>`;
  }
  function sheetVideos(list) {
    return list.map((v) => {
      const len = clipLength(v.dur);
      const shape = v.w > 0 && v.h > 0 ? `aspect-ratio:${v.w} / ${v.h}` : 'aspect-ratio:16 / 9';
      return `<div class="ds-video" style="${shape}" data-video="${esc(v.id)}"><button type="button" class="ds-play" aria-label="${esc(`Play the video${len ? `, ${len}` : ''}`)}">${v.poster ? `<img src="${photoUrl(v.poster)}" alt="" loading="lazy">` : ''}<span class="ds-play-btn">${DS_IC.play}</span>${len ? `<span class="ds-len">${len}</span>` : ''}</button></div>`;
    }).join('');
  }
  // The words under the pictures: their captions in italic, then who was tagged.
  function sheetCaption(caps, extra) {
    const c = caps.filter(Boolean);
    if (!c.length && !extra) return '';
    return `<p class="ds-cap" dir="auto">${c.map((x) => `<i>${esc(x)}</i>`).join(' · ')}${c.length && extra ? ' ' : ''}${extra ? esc(extra) : ''}</p>`;
  }
  function sheetLinks(links) {
    return links.map((l) => {
      let host = '';
      try {
        host = new URL(l.url).hostname.replace(/^www\./, '');
      } catch { /* cleanUrl let it through, so it parses */ }
      // A link with its own title shows the title, then the site; one without shows its address once.
      const named = !!l.label && l.label !== host && l.label !== l.url;
      const title = named ? l.label : linkLabel(l.url);
      return `<a class="ds-link" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" title="${esc(l.url)}"><span class="ds-link-t" dir="auto">${esc(title)}</span>${named && host ? `<span class="ds-link-h">${esc(host)}</span>` : ''}<span class="ds-link-ic">${DS_IC.out}</span></a>`;
    }).join('');
  }
  const paras = (t) => String(t || '').split(/\n\s*\n|\n/).map((x) => x.trim()).filter(Boolean).map((x) => `<p dir="auto">${esc(x)}</p>`).join('');
  // The logo opens the post on its platform when the post knows its page; otherwise it only says where it came from.
  // post: the post record, for its color dot and its Edit and Delete controls.
  function sheetEntry(ev, time, kind, body, url, post) {
    const plat = sheetPlatform(ev, time);
    const clock = clockText(time);
    const href = url ? cleanUrl(url) : '';
    const label = plat ? `Open in ${plat.name}` : '';
    const logo = !plat ? '' : /^https:\/\//i.test(href) ? `<a class="plat-link plat-${plat.key}" href="${esc(href)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(label)}" data-label="${esc(label)}">${plat.icon}</a>` : plat.svg;
    const code = post && post.colorId ? colorById(post.colorId) : null;
    const dot = code ? `<i class="ds-dot" style="background:${code.hex}" title="${esc(code.name)}"></i>` : '';
    const which = clock ? `the ${clock} post` : 'this post';
    const tools = post
      ? `<div class="ds-tools"><button type="button" class="ds-tool" data-ds-post-edit="${esc(post.id)}" title="Edit post" aria-label="${esc(`Edit ${which}`)}">${ICON.pencil}</button><button type="button" class="ds-tool danger" data-ds-post-del="${esc(post.id)}" title="Delete post" aria-label="${esc(`Delete ${which}`)}">${DS_IC.bin}</button></div>`
      : '';
    return `<article class="ds-post"${post ? ` data-post="${esc(post.id)}"` : ''}><div class="ds-margin"><p class="ds-time">${dot}${clock ? `<span>${esc(clock)}</span>` : ''}${logo}</p><p class="ds-kind"><span>${esc(kind)}</span></p>${tools}</div><div class="ds-body">${body}</div></article>`;
  }
  const wrapMeta = (m) => (m ? `<div class="ds-meta">${m}</div>` : '');
  // A post's (or a day's) own details, under its words: color code, people, tags and linked memories.
  function sheetMeta(rec, ev) {
    const code = rec.colorId ? colorById(rec.colorId) : null;
    const who = (rec.people || []).map(personById).filter(Boolean);
    const tags = rec.tags || [];
    const rel = (rec.related || []).map(eventById).filter((x) => x && x !== ev);
    if (!code && !who.length && !tags.length && !rel.length) return '';
    return `${code ? `<span class="ds-code"><i style="background:${code.hex}"></i>${esc(code.name)}</span>` : ''}${who
      .map((p) => `<button type="button" class="tag person" data-person="${p.id}" title="Light up every memory with ${esc(p.name)}">${esc(p.name)}</button>`)
      .join('')}${tags.map((t) => `<button type="button" class="tag hash" data-tag="${esc(t)}" title="Light up every memory tagged #${esc(t)}">#${esc(t)}</button>`).join('')}${rel
      .map((x) => `<button type="button" class="ds-rel" data-ds-open="${x.id}" title="${esc(whenText(x))}">${ICON.link}<span dir="auto">${esc(x.title)}</span></button>`)
      .join('')}`;
  }
  // An imported day's title: its posts, else its photos and videos ("3 posts from Facebook").
  function sheetDayTitle(ev, plat) {
    const posts = postsOf(ev);
    if (posts.length) return `${plural(posts.length, 'post', 'posts')} from ${plat.name}`;
    const np = (ev.photos || []).length;
    const nv = (ev.videos || []).length;
    return `${[np ? plural(np, 'photo', 'photos') : '', nv ? plural(nv, 'video', 'videos') : ''].filter(Boolean).join(' and ') || 'Nothing'} from ${plat.name}`;
  }
  function sheetHtml(ev) {
    const photoBy = new Map((ev.photos || []).map((p) => [p.id, p]));
    const videoBy = new Map((ev.videos || []).map((v) => [v.id, v]));
    const plat = sheetPlatform(ev);
    const parts = [];
    let sub = '';
    const posts = [...(ev.posts || [])].sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')));
    if (posts.length) {
      const usedP = new Set();
      const usedV = new Set();
      for (const p of posts) {
        const ph = (p.photos || []).map((id) => photoBy.get(id)).filter(Boolean); // one that is gone is skipped
        const vs = (p.videos || []).map((id) => videoBy.get(id)).filter(Boolean);
        ph.forEach((x) => usedP.add(x.id));
        vs.forEach((x) => usedV.add(x.id));
        const links = (p.links || []).map((l) => ({ url: cleanUrl(l && l.url), label: String((l && l.label) || '') })).filter((l) => l.url);
        const said = /^(reshare|checkin|app|review|wall|reply|repost)$/.test(p.cat) && p.title ? `<p class="ds-said" dir="auto">${esc(upFirst(p.title))}</p>` : '';
        const where = [p.place && p.place.name ? `at ${p.place.name}` : '', p.item].filter(Boolean).join(' · ');
        const caps = [...ph, ...vs].map((x) => x.cap).filter((c) => c && c !== p.text);
        const body = `${said}${paras(p.text)}${sheetLinks(links)}${sheetPhotos(ph)}${sheetVideos(vs)}${sheetCaption([...new Set(caps)], [p.with, where].filter(Boolean).join(' · '))}${wrapMeta(sheetMeta(p, ev))}`;
        parts.push(sheetEntry(ev, p.time, postKind(p, ph.length, vs.length), body, p.url, p));
      }
      // Pictures of the day that no post points at (added by hand, say) close the page.
      const restP = (ev.photos || []).filter((p) => !usedP.has(p.id));
      const restV = (ev.videos || []).filter((v) => !usedV.has(v.id));
      if (restP.length || restV.length) parts.push(sheetEntry(ev, '', 'Also on this day', `${sheetPhotos(restP)}${sheetVideos(restV)}`));
      sub = sheetDayTitle(ev, plat);
    } else {
      // A photos day: its pictures in time order, grouped by album; the album's name leads each group.
      const all = [...(ev.photos || []).map((x) => ({ x, video: false })), ...(ev.videos || []).map((x) => ({ x, video: true }))].sort((a, b) => String(a.x.time || '').localeCompare(String(b.x.time || '')));
      const groups = [];
      for (const it of all) {
        const name = it.x.story ? 'Stories' : it.x.album || '';
        let g = groups[groups.length - 1];
        if (!g || g.name !== name) groups.push((g = { name, time: it.x.time || '', photos: [], videos: [] }));
        g[it.video ? 'videos' : 'photos'].push(it.x);
      }
      for (const g of groups) {
        const kind = g.name || postKind({}, g.photos.length, g.videos.length);
        const caps = [...g.photos, ...g.videos].map((x) => x.cap);
        parts.push(sheetEntry(ev, g.time, kind, `${sheetPhotos(g.photos)}${sheetVideos(g.videos)}${sheetCaption([...new Set(caps.filter(Boolean))], '')}`));
      }
      sub = sheetDayTitle(ev, plat);
    }
    // What you added yourself (Edit memory, before posts could be edited one by one): a note that
    // isn't just the posts' words, and links not already in a post.
    const inPosts = new Set(posts.flatMap((p) => (p.links || []).map((l) => cleanUrl(l && l.url))));
    const ownLinks = (ev.links || []).map((l) => ({ url: cleanUrl(l && l.url), label: String((l && l.label) || '') })).filter((l) => l.url && !inPosts.has(l.url));
    const ownNote = ev.notes && !(window.LLImport && ev.notes === LLImport.mirror(ev)) ? paras(ev.notes) : '';
    const daySongs = songsBlock(ev, 'ds-songs') + titlesBlock(ev, 'ds-songs ds-titles');
    const own = ownNote || ownLinks.length || daySongs ? `<section class="ds-notes"><div class="ds-margin"><p class="ds-kind"><span>Added by you</span></p></div><div class="ds-body">${ownNote}${sheetLinks(ownLinks)}${daySongs}</div></section>` : '';
    // The day's own details (the import's tag, or what you gave the whole day) sit under the date.
    const dayMeta = sheetMeta({ colorId: ev.colorId, people: ev.people, tags: ev.tags, related: ev.related }, ev);
    const dayPlace = ev.place && ev.place.name ? `<span class="ds-code">at ${esc(ev.place.name)}</span>` : '';
    const nav = sheetNeighbours(ev);
    // The other memories on this date and layer (one mark on the timeline): a switch between them.
    const same = sheetSameDate(ev);
    const also = same.length > 1
      ? `<div class="seg ds-also" role="radiogroup" aria-label="On this date">${same.map((x) => {
          const p = sheetPlatform(x);
          const c = dayCounts(x);
          const what = dayWhat(c, !c.posts);
          const on = x === ev;
          return `<button type="button" role="radio" data-ds-day="${esc(x.id)}" class="${on ? 'on' : ''}" aria-checked="${on}" tabindex="${on ? 0 : -1}" aria-label="${esc(`${p.name}, ${what}`)}">${p.icon}<span>${esc(what)}</span></button>`;
        }).join('')}</div>`
      : '';
    return `<header class="ds-head">
        <div class="ds-top">
          ${O.open && O.back ? '<button type="button" class="btn small ds-back" data-ds-otd title="Back to On this day (Esc)">‹ On this day</button>' : ''}
          <button type="button" class="ds-btn" data-ds-step="-1" ${nav.prev ? `title="${esc(longDay(nav.prev.start))} (←)" aria-label="The day before: ${esc(longDay(nav.prev.start))}"` : 'disabled aria-label="No earlier day"'}>${DS_IC.prev}</button>
          <h2 class="ds-date" id="dsDate">${esc(longDay(ev.start))}</h2>
          <button type="button" class="ds-btn" data-ds-step="1" ${nav.next ? `title="${esc(longDay(nav.next.start))} (→)" aria-label="The day after: ${esc(longDay(nav.next.start))}"` : 'disabled aria-label="No later day"'}>${DS_IC.next}</button>
          <span class="sp"></span>
          <button type="button" class="ds-btn ghost" data-ds-close title="Close (Esc)" aria-label="Close">${DS_IC.close}</button>
        </div>
        <div class="ds-subrow">
          <p class="ds-sub">${esc(sub)}</p>
          ${posts.length ? '' : `<button type="button" class="btn ds-edit" data-ds-edit>${ICON.pencil}Edit pictures and details</button>`}
        </div>
        ${also}
        ${dayPlace || dayMeta ? `<div class="ds-daymeta">${dayPlace}${dayMeta}</div>` : ''}
      </header>
      <div class="ds-page" tabindex="-1">${parts.join('') || '<p class="ds-empty">Nothing from this day is left. Its posts and pictures were removed.</p>'}${own}</div>`;
  }
  // The imported days on this one's date and layer, this one included, in the order of their mark (dayRank).
  function sheetSameDate(ev) {
    return S.data.events.filter((x) => x.layerId === ev.layerId && x.start === ev.start && isSheetDay(x)).sort((a, b) => dayRank(a) - dayRank(b));
  }
  // The days just before and after this one on the same layer (imported days only).
  // Two on the same date (Facebook and Instagram on a shared layer) are both stepped through.
  function sheetNeighbours(ev) {
    const cmp = (a, b) => dStart(a.start) - dStart(b.start) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    let prev = null;
    let next = null;
    for (const x of S.data.events) {
      if (x === ev || x.layerId !== ev.layerId || !isSheetDay(x)) continue;
      const c = cmp(x, ev);
      if (c < 0 && (!prev || cmp(x, prev) > 0)) prev = x;
      if (c > 0 && (!next || cmp(x, next) < 0)) next = x;
    }
    return { prev, next };
  }
  // What the sheet shows depends on the day itself and on its neighbours (the ‹ › arrows).
  let sheetSig = '';
  const sigOf = (ev) => {
    const nb = sheetNeighbours(ev);
    // Color codes and people are shown by name, so renaming one redraws the sheet too.
    const same = sheetSameDate(ev).map((x) => `${x.id}:${dayWhat(dayCounts(x), false)}`).join(',');
    return `${JSON.stringify(ev)}|${nb.prev ? nb.prev.id : ''}|${nb.next ? nb.next.id : ''}|${same}|${JSON.stringify(S.data.colors)}|${JSON.stringify(S.data.people)}`;
  };
  // Draws the day into the sheet. Never touches the popover, so a form open beside the sheet
  // (Edit memory, saving as you type) stays open while the sheet follows its changes.
  function drawSheet(ev) {
    sheetSig = sigOf(ev);
    sheetEl.innerHTML = sheetHtml(ev);
    sheetEl.hidden = false;
    document.body.classList.add('sheet-open');
    wireDaySheet();
  }
  // fromOtd: opened from On this day, which waits behind it; step: the ‹ › arrows (On this day still waits).
  // Any other day sheet closes On this day: there is one slot on the right.
  function openDaySheet(id, { focus = true, fromOtd = false, step = false } = {}) {
    const ev = eventById(id);
    if (!ev || !sheetEl) return;
    if (O.open && !fromOtd && !(step && O.back)) closeOnThisDay({ restoreFocus: false });
    if (LB.open) closeLibrary({ restoreFocus: false });
    if (PP.open) closePeople({ restoreFocus: false });
    if (PH.open) closePhotos({ restoreFocus: false });
    closePopover();
    hideTooltip();
    S.sheet = id;
    S.sel = id;
    drawSheet(ev);
    requestRender();
    if (focus) $('.ds-page', sheetEl).focus({ preventScroll: true });
  }
  // toOtd: going back to On this day (it takes the slot and the keyboard). Any other close ends it too.
  function closeDaySheet(opts) {
    if (!S.sheet) return;
    const toOtd = !!(opts && opts.toOtd === true);
    const id = S.sheet;
    const hadFocus = sheetEl.contains(document.activeElement) && !toOtd;
    S.sheet = null;
    sheetSig = '';
    sheetEl.querySelectorAll('video').forEach((v) => v.pause());
    sheetEl.hidden = true;
    sheetEl.innerHTML = '';
    document.body.classList.remove('sheet-open');
    if (S.sel === id) S.sel = null;
    if (!toOtd && O.open && O.back) closeOnThisDay({ restoreFocus: false });
    requestRender();
    // The keyboard goes back to the day's mark on the timeline (drawn on the next frame), else to the timeline.
    if (hadFocus) {
      requestAnimationFrame(() => {
        const mark = evMark(id);
        if (mark) mark.focus({ preventScroll: true });
        else lanesSvg.focus({ preventScroll: true });
      });
    }
  }
  // After any change (an edit, undo, a deleted memory): show the day as it now is, or close.
  // The page keeps its scroll position, and the keyboard stays in the sheet.
  function refreshDaySheet() {
    if (!S.sheet) return;
    const ev = eventById(S.sheet);
    if (!ev || !isSheetDay(ev)) return closeDaySheet();
    if (sigOf(ev) === sheetSig) return;
    const page = $('.ds-page', sheetEl);
    const top = page ? page.scrollTop : 0;
    const hadFocus = sheetEl.contains(document.activeElement);
    drawSheet(ev);
    $('.ds-page', sheetEl).scrollTop = top;
    if (hadFocus) $('.ds-page', sheetEl).focus({ preventScroll: true });
  }
  // The day before or after; the timeline glides along when that day is out of view.
  function stepDaySheet(dir) {
    const ev = S.sheet && eventById(S.sheet);
    if (!ev) return;
    const nb = sheetNeighbours(ev)[dir < 0 ? 'prev' : 'next'];
    if (!nb) return;
    openDaySheet(nb.id, { focus: false, step: true });
    $('.ds-page', sheetEl).scrollTop = 0;
    // Keep the keyboard in the sheet: on the same arrow, or on the page when that arrow is now off.
    const btn = $(`[data-ds-step="${dir}"]`, sheetEl);
    (btn && !btn.disabled ? btn : $('.ds-page', sheetEl)).focus({ preventScroll: true });
    glideToDay(nb);
  }
  // The timeline glides (keeping its zoom) to a day that is out of view or near an edge.
  function glideToDay(ev) {
    const ex = extent(ev);
    const span = S.view.end - S.view.start;
    const edge = span * 0.06;
    if (ex.a < S.view.start + edge || ex.b > S.view.end - edge) {
      const c = (ex.a + ex.b) / 2;
      animateTo({ start: c - span / 2, end: c + span / 2 });
    }
  }
  function wireDaySheet() {
    // Always the memory as it is now (an undo elsewhere replaces the objects in S.data).
    const cur = () => eventById(S.sheet);
    $$('[data-ds-step]', sheetEl).forEach((b) => b.addEventListener('click', () => stepDaySheet(+b.dataset.dsStep)));
    // The switch between the memories on one date: the keyboard stays on it, arrows move along it.
    const also = $('.ds-also', sheetEl);
    if (also) {
      const pick = (id) => {
        if (id === S.sheet) return;
        openDaySheet(id, { focus: false, step: true });
        const b = $(`[data-ds-day="${CSS.escape(id)}"]`, sheetEl);
        if (b) b.focus({ preventScroll: true });
      };
      $$('[data-ds-day]', also).forEach((b) => b.addEventListener('click', () => pick(b.dataset.dsDay)));
      also.addEventListener('keydown', (e) => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        const bs = $$('[data-ds-day]', also);
        const i = bs.findIndex((b) => b.dataset.dsDay === S.sheet);
        const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
        pick(bs[(i + step + bs.length) % bs.length].dataset.dsDay);
      });
    }
    $('[data-ds-close]', sheetEl).addEventListener('click', closeDaySheet);
    const otdBack = $('[data-ds-otd]', sheetEl);
    if (otdBack) otdBack.addEventListener('click', otdBackFromSheet);
    // A photos day: its pictures and details, for the whole day (its album groups aren't saved records).
    const dayEdit = $('[data-ds-edit]', sheetEl);
    if (dayEdit) {
      dayEdit.addEventListener('click', (e) => {
        const ev = cur();
        if (ev) openEventForm(ev, { details: true }, sheetFormAnchor(e.currentTarget));
      });
    }
    // One post: edit its pictures and details, or delete it.
    $$('[data-ds-post-edit]', sheetEl).forEach((b) => b.addEventListener('click', () => {
      const ev = cur();
      if (ev) openEventForm(ev, { post: b.dataset.dsPostEdit }, sheetFormAnchor(b));
    }));
    $$('[data-ds-post-del]', sheetEl).forEach((b) => b.addEventListener('click', () => {
      const ev = cur();
      if (ev) deletePost(ev.id, b.dataset.dsPostDel);
    }));
    $$('[data-person]', sheetEl).forEach((b) => b.addEventListener('click', () => setFilter({ type: 'person', id: b.dataset.person })));
    $$('[data-tag]', sheetEl).forEach((b) => b.addEventListener('click', () => setFilter({ type: 'tag', id: b.dataset.tag })));
    $$('[data-ds-open]', sheetEl).forEach((b) => b.addEventListener('click', () => focusEvent(b.dataset.dsOpen)));
    $$('[data-photo]', sheetEl).forEach((b) => b.addEventListener('click', () => {
      const ev = cur();
      if (ev) openLightbox(ev, b.dataset.photo);
    }));
    // A video plays in place: the still gives way to the player.
    $$('.ds-video', sheetEl).forEach((box) => {
      const btn = $('.ds-play', box);
      btn.addEventListener('click', () => {
        const v = ((cur() || {}).videos || []).find((x) => x.id === box.dataset.video);
        if (!v) return;
        const el = document.createElement('video');
        el.controls = true;
        el.playsInline = true;
        el.preload = 'auto';
        if (v.poster) el.poster = photoUrl(v.poster);
        el.src = photoUrl(v.file);
        if (v.cap) el.title = v.cap;
        btn.replaceWith(el);
        el.play().catch(() => {});
        el.focus();
      });
    });
  }

  // Fits the card's peek (note and photos under the date) into the title card. When space is short it
  // first tries the peek in the title's column, beside the facts (so the facts don't climb into the round
  // buttons, which are three tall on a photo card); then drops, in turn: the thumbnails (with a note, the
  // photo count and "More ›" then end the note's last line, so the card still says it has photos), the
  // note's second line, then the whole peek (the card then looks as it does without one). The title,
  // date, facts, peek and the round buttons never overlap, and no peek line runs out of its room.
  // "More ›" shows only when the details hold something the peek doesn't show in full.
  // ═══════════════════════════════════════════════════════════ movies, series, songs and games on their own
  // (1.15.0; Ali chose Direction A, docs/mockups/standalone/plan.md.) Added straight onto the timeline,
  // not inside a memory: a memory marked `solo: true` that holds exactly one record (`titles: [id]` or
  // `songs: [id]`), titled like it and dated when it was watched, played or listened to. Each kind has a
  // layer of its own (`layer.holds`), made the first time one is added. Add memory's menu, or a click on
  // that layer, opens a short form (openItemForm); its card shows the artwork, the facts and, for movies
  // and series, TMDB's synopsis (openItemCard). Older versions show it as a memory with the record in it.
  const ITEM_KINDS = {
    movie: { name: 'Movie', a: 'a movie', layer: 'Movies', glyph: 'film', color: '#5468c4', verb: 'Watched', tab: 'movies', art: 'poster' },
    series: { name: 'Series', a: 'a series', layer: 'Series', glyph: 'tv', color: '#d65aa6', verb: 'Watched', tab: 'series', art: 'poster' },
    song: { name: 'Song', a: 'a song', layer: 'Music', glyph: 'music', color: '#a35fd0', verb: 'Listened to', tab: 'songs', art: 'album cover' },
    game: { name: 'Game', a: 'a game', layer: 'Games', glyph: 'game', color: '#8fb53a', verb: 'Played', tab: 'games', art: 'game’s picture' },
  };
  // "Watched", "Played"… before its date; "Released" while the date is the one it came out on (put there by the
  // Release date button or by a list), which says nothing about when you watched or played it.
  const itemVerb = (e, kind) => (e.released && e.released === e.start && !e.end && !e.ongoing ? 'Released' : ITEM_KINDS[kind].verb);
  // A movie, series, song or game with no date: it shows in Your library only (not on the timeline or in Unplaced).
  const libOnly = (e) => e.solo === true && !e.start;
  // What a solo memory holds: { kind, rec }, or null (an ordinary memory, or its record is gone).
  function soloOf(ev) {
    if (!ev || ev.solo !== true) return null;
    const s = ev.songs || [];
    const t = ev.titles || [];
    if (s.length === 1 && !t.length) {
      const rec = songById(s[0]);
      return rec ? { kind: 'song', rec } : null;
    }
    if (t.length === 1 && !s.length) {
      const rec = titleById(t[0]);
      return rec && ITEM_KINDS[rec.kind] ? { kind: rec.kind, rec } : null;
    }
    return null;
  }
  // The kind's layer. With `make`, one is made when there's none, at the bottom of every layer.
  function itemLayer(kind, make) {
    let l = S.data.layers.find((x) => x.holds === kind);
    if (l || !make) return l || null;
    const k = ITEM_KINDS[kind];
    l = { id: uid(), name: k.layer, icon: '', glyph: k.glyph, color: k.color, kind: 'moment', places: '', size: SIZE_DEFAULT, hidden: false, folded: false, locked: false, holds: kind };
    S.data.layers.push(l);
    return l;
  }
  const itemCoverSrc = (it) => (it.kind === 'song' ? LLSongs.coverOf(it.rec.cover) : LLTitles.coverOf(it.rec.cover));
  // The picture on its mark: the poster, album cover or game picture (shown while online, never copied).
  function soloCover(ev) {
    if (ev.solo !== true || navigator.onLine === false) return null;
    const it = soloOf(ev);
    const src = it ? itemCoverSrc(it) : '';
    return src ? { thumb: src, remote: true } : null;
  }
  // A photo file's address, or (an item's cover) the picture's own https address.
  const thumbSrc = (name) => (/^https:\/\//.test(name) ? name : photoUrl(name));
  // The card's facts (Ali, 15 Dec 2026: no length, director, cast or platforms; the release year sits by
  // the title): a song's artist and album, a series' seasons; a movie or game has none.
  function itemFacts(it) {
    const t = it.rec;
    if (it.kind === 'song') return [t.artist, t.album].filter(Boolean);
    if (it.kind === 'series') return t.seasons ? [`${t.seasons} ${t.seasons === 1 ? 'season' : 'seasons'}`] : [];
    return [];
  }
  const itemYear = (it) => (it.kind === 'song' ? it.rec.year || '' : LLTitles.yearsText(it.rec));
  // Your rating, 0.5 to 5 in half stars, on a movie, series, song or game on its own (`ev.rating`).
  const starsWord = (v) => (v === 0.5 ? '½' : String(v).replace('.5', '½'));
  const ratingText = (v) => (v ? `${starsWord(v)} out of 5 stars` : 'Not rated');
  const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.75 5.9 6.45.75-4.78 4.4 1.27 6.37L12 17.04 6.31 20.22l1.27-6.37L2.8 9.45l6.45-.75z"/></svg>';
  function starsMarkup(v) {
    return `<div class="item-stars" data-stars role="slider" tabindex="0" aria-label="Your rating" aria-valuemin="0" aria-valuemax="5" aria-valuenow="${v || 0}" aria-valuetext="${ratingText(v)}" title="Your rating: click a star (the left half for half a star)">
      <span class="stars-bg">${STAR.repeat(5)}</span><span class="stars-fg" style="width:${(v || 0) * 20}%">${STAR.repeat(5)}</span></div>`;
  }
  function wireStars(el, { id }) {
    const fg = $('.stars-fg', el);
    const now = () => eventById(id) || {}; // an Undo replaces the memories, and these stars may stay on screen
    const show = (v) => { fg.style.width = `${(v || 0) * 20}%`; };
    const valueAt = (x) => {
      const r = el.getBoundingClientRect();
      return clamp(Math.ceil(((x - r.left) / r.width) * 10) / 2, 0.5, 5);
    };
    const set = (v) => {
      const ev = eventById(id);
      if (!ev || v === (ev.rating || 0)) return;
      if (v) ev.rating = v;
      else delete ev.rating;
      ev.updatedAt = nowIso();
      commit(v ? `Rate “${shortName(ev.title)}” ${starsWord(v)} stars` : `Clear the rating of “${shortName(ev.title)}”`);
      show(v);
      el.setAttribute('aria-valuenow', String(v));
      el.setAttribute('aria-valuetext', ratingText(v));
    };
    el.addEventListener('pointermove', (e) => show(valueAt(e.clientX)));
    el.addEventListener('pointerleave', () => show(now().rating));
    // A click on the rating it already has clears it.
    el.addEventListener('click', (e) => {
      const v = valueAt(e.clientX);
      set(v === now().rating ? 0 : v);
    });
    el.addEventListener('keydown', (e) => {
      const cur = now().rating || 0;
      const v = { ArrowRight: cur + 0.5, ArrowUp: cur + 0.5, ArrowLeft: cur - 0.5, ArrowDown: cur - 0.5, Home: 0, End: 5 }[e.key];
      if (v == null) return;
      e.preventDefault();
      e.stopPropagation();
      set(clamp(v, 0, 5));
    });
  }
  // Add memory's menu: a memory, or a movie, series, song or game on its own.
  function openAddMenu(btn) {
    const r = btn.getBoundingClientRect();
    const items = [{ label: 'Memory', icon: 'star', key: 'N', fn: () => openEventForm(null, {}, null) }];
    for (const [k, v] of Object.entries(ITEM_KINDS)) {
      const off = k === 'song' ? !songsOn() : !titlesOn();
      items.push({ label: v.name, icon: v.glyph, disabled: off, fn: () => openItemForm(k, null, {}, null) });
    }
    openCtx(items, { x: r.left, y: r.bottom + 6 });
  }

  // ---- The short form: find it, then when ----
  // Picking a result puts it on the timeline at once (on its kind's layer, made if needed), dated today
  // unless a date was given; the dates save as they change, like the memory form, and everything in one
  // form is one Undo step. Its × takes the pick away and shows the search again; a new form closed with
  // nothing picked adds nothing.
  const libKeyOf = (ev) => (ev.titles && ev.titles[0] ? `t:${ev.titles[0]}` : ev.songs && ev.songs[0] ? `s:${ev.songs[0]}` : '');
  function openItemForm(kind, ev, preset = {}) {
    const K = ITEM_KINDS[kind];
    if (!K) return;
    const isSong = kind === 'song';
    if (isSong ? !songsOn() : !titlesOn()) return;
    const isNew = !ev;
    const was = ev ? soloOf(ev) : null;
    let picked = was ? was.rec : null; // the record (maybe not on the timeline yet)
    let target = ev || null;
    const histGroup = `item:${uid()}`;
    let photos = ((ev && ev.photos) || []).map((p) => ({ ...p }));
    let videos = ((ev && ev.videos) || []).map((v) => ({ ...v }));
    let cover = ev ? ev.cover : null; // a photo you starred; without one the poster is its picture
    let released = (ev && ev.released) || ''; // the release date that was filled in; it counts while it is the date
    const now = new Date();
    // No date unless one is given (Ali, 15 Dec 2026: "Add date" instead); a click on the layer gives one.
    const start = ev ? (ev.start ? parseD(ev.start) : null) : preset.start ? parseD(preset.start) : preset.t != null ? parseD(msToD(preset.t, clickPrecision())) : null;
    const end = ev && ev.end ? parseD(ev.end) : null;
    const period = !!(ev && isPeriod(ev));
    const gid = histGroup.replace(':', '-');
    const html = `<form class="ev-form item-form" autocomplete="off" novalidate data-item-kind="${kind}">
      <div class="pop-head"><h3>${isNew ? `New ${K.name.toLowerCase()}` : `Edit ${K.name.toLowerCase()}`}</h3><span class="autosave-note" title="Every change is saved automatically">Saves as you type</span><button type="button" class="x" data-close aria-label="Close">×</button></div>
      <div class="field song-field media-field" role="group" aria-label="${K.name}"><span>${K.name}</span><div data-media></div></div>
      <div class="field item-when item-add-date" data-add-date-row${start ? ' hidden' : ''}><button type="button" class="btn outline" data-add-date>Add date</button><span class="hint">Without a date it stays in Your library.</span></div>
      <div class="field item-when" data-dated${start ? '' : ' hidden'}><span id="${gid}-when">${ev ? itemVerb(ev, kind) : K.verb}</span><div class="item-date-line"><button type="button" class="x-circle" data-clear-date aria-label="Remove the date" title="Remove the date"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 7l6 6M13 7l-6 6"/></svg></button><div class="date-row has-today" role="group" aria-labelledby="${gid}-when">${dateInputs('s', start, isSong ? true : kind === 'game' ? 'release' : 'both')}</div></div>
        <button type="button" class="link-btn add-end" data-add-end${period ? ' hidden' : ''}>+ Add an end date</button></div>
      <div class="field item-when" data-until${period ? '' : ' hidden'}><div class="until-head"><span id="${gid}-until">Until</span>
          <label class="switch"><input type="checkbox" name="ongoing" role="switch"${ev && ev.ongoing ? ' checked' : ''}><span class="switch-ui" aria-hidden="true"></span>Still going on</label>
          <button type="button" class="x small" data-end-remove aria-label="Remove end date" title="Remove end date">×</button></div>
        <div class="date-row has-today" role="group" aria-labelledby="${gid}-until">${dateInputs('e', end, true)}</div></div>
      <label class="field item-when"><span>Notes</span><textarea name="notes" rows="2" data-grow placeholder="What you thought of it, who you were with…">${esc(ev ? ev.notes || '' : '')}</textarea></label>
      <div class="field item-when"><span>Photos and videos</span>${PHOTO_GRID}</div>
      <p class="form-err" hidden></p>
      <div class="pop-actions">
        <button type="button" class="btn ghost danger" data-del>${isNew ? 'Discard' : 'Delete'}</button>
        <span class="sp"></span>
        <button type="submit" class="btn primary">Done</button>
      </div>
    </form>`;
    // Centred and tall, so the search results have room (Ali, 15 Dec 2026: the form was cramped).
    openPopover(html, null, 'pop-form pop-ev pop-item', () => finalize());
    const form = $('form', pop);
    const field = (n) => $(`[name="${n}"]`, form);
    form.dataset.kind = period ? 'period' : 'moment';
    wireDateRow(form, 's');
    wireDateRow(form, 'e');
    if (target) {
      S.sel = target.id;
      requestRender();
    }
    const showErr = (msg) => showFormErr(form, msg);

    function read() {
      const s = readDate(form, 's');
      if (s.err) return { err: s.err };
      let endS = '';
      let ongoing = false;
      if (s.s && form.dataset.kind === 'period') {
        ongoing = field('ongoing').checked;
        if (!ongoing) {
          const en = readDate(form, 'e');
          if (en.err) return { err: en.err };
          if (en.s && dEnd(en.s) <= dStart(s.s)) return { err: 'The end date is before the start date.' };
          endS = en.s || '';
        }
      }
      return {
        start: s.s,
        end: endS,
        ongoing,
        released: released && released === s.s ? released : undefined,
        notes: field('notes').value.trim(),
        photos: photos.map((p) => ({ ...p })),
        videos: videos.length ? videos.map((v) => ({ ...v })) : undefined, // left out when there are none
        cover: photos.some((p) => p.id === cover) ? cover : null,
      };
    }
    // Saves the form; true when everything is saved.
    function apply() {
      if (!picked) return true;
      const r = read();
      if (r.err) {
        showErr(r.err);
        return false;
      }
      showErr('');
      $(`#${gid}-when`, form).textContent = itemVerb(r, kind); // "Released" while it is the release date, as on its card
      const list = isSong ? 'songs' : 'titles';
      const have = (S.data[list] || []).find((x) => x.id === picked.id);
      const rec = { title: picked.title, ...r, solo: true, [list]: [picked.id] };
      if (!have && (S.data[list] || []).length >= (isSong ? SONGS_MAX : TITLES_MAX)) {
        showErr(`A timeline holds at most ${fmtInt(isSong ? SONGS_MAX : TITLES_MAX)} ${isSong ? 'songs' : 'movies, series and games'}.`);
        return false;
      }
      if (target && ['title', 'start', 'end', 'ongoing', 'released', 'notes'].every((k) => (target[k] ?? '') === (rec[k] ?? '')) && ['photos', 'videos', 'cover'].every((k) => JSON.stringify(target[k] || null) === JSON.stringify(rec[k] || null)) && (target[list] || [])[0] === picked.id) return true;
      if (!have) (S.data[list] = S.data[list] || []).push(picked);
      const fresh = !have;
      // On its kind's layer once it has a date (made then); with no date it waits on that layer if there is one.
      const home = r.start ? itemLayer(kind, true) : itemLayer(kind, false) || S.data.layers.find((l) => !isCountryLayer(l)) || S.data.layers[0];
      if (!target) {
        target = { id: uid(), layerId: home.id, approx: false, colorId: null, hex: null, notes: '', photos: [], cover: null, noCover: false, links: [], people: [], tags: [], related: [], place: null, createdAt: nowIso(), updatedAt: nowIso(), ...rec };
        S.data.events.push(target);
        S.sel = target.id;
      } else {
        const dated = !!target.start;
        delete target.songs;
        delete target.titles;
        Object.assign(target, rec, { updatedAt: nowIso() });
        if (r.start && !dated && (layerById(target.layerId) || {}).holds !== kind) target.layerId = home.id;
      }
      if (!target.videos) delete target.videos;
      if (!target.released) delete target.released;
      const lay = layerById(target.layerId);
      if (lay && lay.hidden) lay.hidden = false;
      commit(`${isNew ? 'Add' : 'Edit'} “${shortName(target.title)}”`, histGroup);
      if (fresh && isSong) lookUpSongIds([picked.id]);
      if (!isSong && titleNeedsDetails(picked)) lookUpTitleDetails([picked.id]);
      return true;
    }
    let applyTimer = 0;
    const applySoon = (ms) => {
      clearTimeout(applyTimer);
      applyTimer = setTimeout(apply, ms);
    };
    function finalize() {
      clearTimeout(applyTimer);
      ui.stop();
      const ok = apply();
      if (!ok) toast('Your last change wasn’t saved — check the dates.');
      else if (isNew && target && eventById(target.id) && !target.start) {
        const added = target;
        toast(`Added “${added.title}” to Your library`, { label: 'Show me', fn: () => { openLibrary(); LB.kind = 'all'; LB.q = $('[data-lib-q]', libEl).value = ''; libToggle(libKeyOf(added), true); } });
      } else if (isNew && target && eventById(target.id)) {
        const added = target;
        const lay = layerById(added.layerId);
        const ex = extent(added);
        const inView = ex.b > S.view.start && ex.a < S.view.end;
        toast(lay ? `Added “${added.title}” to ${lay.name}` : `Added “${added.title}”`, inView ? { label: 'Undo', fn: undo } : { label: 'Show me', fn: () => focusEvent(added.id) });
      }
    }

    const hasArt = () => !!(picked && itemCoverSrc({ kind, rec: picked }));
    const pictures = photoGrid(form, {
      get: () => ({ photos, videos, cover }),
      set: (next) => ({ photos, videos, cover } = { photos, videos, cover, ...next }),
      stars: () => true,
      starred: () => (photos.some((p) => p.id === cover) ? cover : !hasArt() && photos[0] ? photos[0].id : null),
      unstar: hasArt,
      hint: () => (!photos.length ? '' : hasArt() ? (photos.some((p) => p.id === cover) ? `Your timeline shows the starred photo. Click ★ again to go back to the ${K.art}.` : `Your timeline shows the ${K.art}. Click ★ on a photo to show that instead.`) : photos.length > 1 ? '★ marks the thumbnail shown on your timeline. Click a photo to see it large.' : ''),
      videoCount: () => videos.length,
      holder: () => K.a,
      title: () => (picked ? picked.title : ''),
      ready: () => {
        if (!picked) showErr(`Find ${K.a} first, then add its photos.`);
        return !!picked;
      },
      // An upload that ends after the form closed adds just its pictures to the item as it is then.
      save: (got) => (got && (pop.hidden || !pop.contains(form)) ? target && addUploaded(target.id, got.photos, got.videos) : apply()),
    });
    pictures.render();

    // The one box, for this kind only. Its list is the pick (with ×); the search hides while there is one.
    const host = $('[data-media]', form);
    const relBtn = $('[data-release]', form);
    let dateTurn = 0; // goes up each time the date is changed: a slow answer about the release never replaces a newer choice
    for (const t of ['input', 'change']) form.addEventListener(t, (e) => { if (/^s[ymd]$/.test(e.target.name)) dateTurn++; });
    // Who knows the day: RAWG for a game, TMDB for a movie (its first release) or series (its very first episode).
    const [relSrc, relName] = kind === 'game' ? ['rawg', 'RAWG'] : ['tmdb', 'TMDB'];
    // Today or Add date on the very day it came out: that is when you watched it, not when it was released.
    form.addEventListener('click', (e) => { if (e.target.closest('[data-today="s"], [data-add-date]')) released = ''; }, true);
    const syncRelease = () => {
      if (!relBtn) return;
      const day = LLTitles.releaseOf(picked);
      const can = !!day || !!(picked && picked.ids && picked.ids[relSrc]);
      relBtn.disabled = !can;
      relBtn.title = !picked ? `Find the ${K.name.toLowerCase()} first` : !can ? `There’s no release date for this ${K.name.toLowerCase()}` : `Use the day it ${kind === 'series' ? 'first ' : ''}came out${day ? `: ${fmtD(day)}` : ''}`;
    };
    const syncPick = () => {
      form.classList.toggle('has-pick', !!picked);
      syncRelease();
    };
    if (relBtn)
      relBtn.addEventListener('click', async () => {
        const rec = picked;
        if (!rec) return;
        // One added before 2.10.0 has only its year: RAWG or TMDB is asked for the day, once.
        let asked = true;
        if (!rec.released && rec.ids && rec.ids[relSrc]) {
          const turn = dateTurn;
          relBtn.disabled = true;
          const d = await LLTitles.details(kind, rec.ids[relSrc]);
          asked = !!d;
          if (!form.isConnected || pop.hidden) return;
          syncRelease();
          if (picked !== rec || !dated || dateTurn !== turn) return; // closed, or changed by hand meanwhile
          // Part of the same Undo step as the date.
          if (d && LLTitles.dayOf(d.released)) for (const t of [rec, titleById(rec.id)]) if (t) t.released = d.released;
          syncRelease();
        }
        const day = LLTitles.releaseOf(rec);
        if (!day) return toast(asked ? `${relName} has no release date for “${rec.title}”.` : `Couldn’t get the release date from ${relName}. Try again in a moment.`);
        released = day;
        // A movie or series goes on that one day: an end date would read as having watched it ever since.
        if (kind !== 'game' && form.dataset.kind === 'period') clearEnd();
        fillDate(form, 's', parseD(day));
        if (!asked) toast(`Couldn’t get the exact day from ${relName}, so only the year is filled in.`);
      });
    const pick = (rec) => {
      if (isSong) picked = findSong(rec) || (picked && LLSongs.sameSong(picked, rec) ? picked : { id: uid(), ...rec });
      else {
        const t = findTitle(rec) || (picked && LLTitles.sameTitle(picked, rec) ? picked : { id: uid(), ...rec });
        // A movie or series kept from a memory before synopses were saved gets TMDB's details again.
        if (!t.byHand && t.kind !== 'game' && t.ids && t.ids.tmdb && (!t.synopsis || !Array.isArray(t.cast)) && !t.needsDetails) t.needsDetails = true;
        if (rec.released && !t.released) t.released = rec.released; // one from before 2.10.0
        picked = t;
      }
      syncPick();
      ui.draw();
      apply();
      const y = dated ? field('sy') : $('[data-add-date]', form);
      if (y) y.focus();
      return picked;
    };
    const unpick = () => {
      picked = null;
      syncPick();
      ui.draw();
      const q = $('[data-media-q]', form);
      if (q) q.focus();
    };
    const so = isSong ? { songs: () => (picked ? [picked] : []), add: (rec) => !!pick(rec), remove: unpick } : null;
    const to = isSong ? null : { titles: () => (picked ? [picked] : []), add: (rec) => pick(rec), remove: unpick };
    const ui = mediaField(host, so, to, () => form.requestSubmit(), K.tab);
    syncPick();
    if (!isSong) titleKeys().then(() => host.isConnected && ui.draw());

    form.addEventListener('input', (e) => {
      if (e.target.matches('[data-no-apply]')) return;
      applySoon(e.target.matches('.yr') ? 800 : 400);
    });
    form.addEventListener('change', (e) => {
      if (e.target.matches('[data-no-apply]')) return;
      apply();
    });
    const ongoing = field('ongoing');
    const syncOngoing = () => {
      ['ey', 'em'].forEach((n) => (field(n).disabled = ongoing.checked));
      field('ed').disabled = ongoing.checked || !field('em').value;
      $('[data-today="e"]', form).disabled = ongoing.checked;
    };
    ongoing.addEventListener('change', syncOngoing);
    syncOngoing();
    const addEnd = $('[data-add-end]', form);
    const datedEl = $('[data-dated]', form);
    const addDateRow = $('[data-add-date-row]', form);
    // "Add date" shows the date (today to start with); the × in a circle takes it away again, and with no
    // date it's in Your library only.
    let dated = !!start;
    const syncDated = () => {
      datedEl.hidden = !dated;
      addDateRow.hidden = dated;
      addEnd.hidden = !dated || form.dataset.kind === 'period';
      $('[data-until]', form).hidden = !dated || form.dataset.kind !== 'period';
    };
    const setKind = (k) => {
      form.dataset.kind = k;
      syncDated();
      positionPopover();
    };
    $('[data-add-date]', form).addEventListener('click', () => {
      dated = true;
      fillDate(form, 's', todayParts()); // saves it
      setKind('moment');
      field('sy').focus();
    });
    $('[data-clear-date]', form).addEventListener('click', () => {
      dateTurn++;
      ['sy', 'sm', 'sd', 'ey', 'em', 'ed'].forEach((n) => (field(n).value = ''));
      field('sd').disabled = true;
      ongoing.checked = false;
      syncOngoing();
      dated = false;
      setKind('moment');
      apply();
      $('[data-add-date]', form).focus();
    });
    addEnd.addEventListener('click', () => {
      setKind('period');
      field('ey').focus();
      apply();
    });
    const clearEnd = () => {
      ['ey', 'em', 'ed'].forEach((n) => (field(n).value = ''));
      ongoing.checked = false;
      syncOngoing();
      setKind('moment');
    };
    $('[data-end-remove]', form).addEventListener('click', () => {
      clearEnd();
      apply();
    });
    $('[data-close]', form).addEventListener('click', closePopover);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!picked) {
        showErr(`Find ${K.a} first, or add it by hand.`);
        const q = $('[data-media-q]', form);
        if (q) q.focus();
        return;
      }
      if (apply()) closePopover();
    });
    $('[data-del]', form).addEventListener('click', () => {
      clearTimeout(applyTimer);
      ui.stop();
      if (!target) {
        picked = null;
        closePopover();
        return;
      }
      if (isNew) {
        const gone = target;
        target = null;
        picked = null;
        S.data.events = S.data.events.filter((x) => x !== gone);
        commit(`Discard “${shortName(gone.title)}”`, histGroup);
        closePopover();
        return;
      }
      picked = null; // nothing left to save when the form closes
      deleteEvent(target.id);
    });
    const q = $('[data-media-q]', form);
    if (q && !picked) q.focus();
    else (dated ? field('sy') : $('[data-add-date]', form)).focus();
  }

  // ---- The pieces its card and an open row of Your library share, so an item reads the same in both ----
  const CAL_ICON = '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3.5" y="4.5" width="13" height="12" rx="2"/><path d="M3.5 8.5h13M7 3v3M13 3v3"/></svg>';
  const isFilm = (it) => it.kind === 'movie' || it.kind === 'series';
  // The picture behind the top, while online. soft: a poster, game picture or album cover is blurred there (it's
  // sharp beside the title); only a movie's or series' own wide picture isn't.
  function itemFill(it) {
    const back = isFilm(it) ? LLTitles.backdropOf(it.rec.backdrop) : '';
    return { fill: navigator.onLine === false ? '' : back || itemCoverSrc(it), soft: !back };
  }
  const itemStory = (it) => (isFilm(it) ? String(it.rec.synopsis || '').trim() : '');
  function itemWhen(ev, kind) {
    const age = ageText(ev);
    return ev.start ? `${itemVerb(ev, kind)} ${whenText(ev)}${age ? ` · ${age[0].toUpperCase()}${age.slice(1)}` : ''}` : 'Not placed in time yet';
  }
  // Your photos and videos of it, as the viewer takes them.
  const itemPics = (ev) => [...(ev.photos || []).map((p) => ({ file: p.file, thumb: p.thumb, ev })), ...(ev.videos || []).map((v) => ({ file: v.file, thumb: v.poster, video: true, poster: v.poster, dur: v.dur, ev }))];
  const itemPicBtn = (x, i, cls) => `<button type="button" class="${cls}${x.video ? ' peek-vid' : ''}" data-pic="${i}" aria-label="${x.video ? `Play the video${clipLength(x.dur) ? `, ${clipLength(x.dur)}` : ''}` : `See photo ${i + 1} large`}" title="${x.video ? 'Play it' : 'See it large'}">${x.thumb ? `<img src="${photoUrl(x.thumb)}" alt="">` : ''}${x.video ? `<span class="peek-play" aria-hidden="true">${DS_IC.play}</span>` : ''}</button>`;
  // A movie or series saved before synopses were (in a memory, say): TMDB's details are asked for once, then `then`.
  function askItemDetails(it, then) {
    const t = it.rec;
    const asked = TitleDetails.form.get(t.id);
    if (asked && asked.then) { // already on their way, for the library or the card: both hear of it
      const { then: first } = asked;
      asked.then = () => { first(); then(); };
      return;
    }
    if (!isFilm(it) || (t.synopsis && Array.isArray(t.cast)) || t.byHand || !t.ids || !t.ids.tmdb || t.needsDetails || TitleDetails.tries.has(t.id) || TitleDetails.found.has(t.id)) return;
    t.needsDetails = true;
    lookUpTitleDetails([t.id], { [t.id]: { rec: t, then } });
  }

  // ---- Its card: the artwork, the facts and the synopsis (Direction A) ----
  // The memory card's 16:9 title card: a movie's or series' wide picture (else its poster, softened),
  // a game's picture, or a song's cover (softened) fills it and fades out; a small poster or cover sits
  // beside the title. A movie's or series' synopsis is the peek, in full below. Edit opens the short form.
  function openItemCard(ev, anchor) {
    const it = soloOf(ev);
    if (!it) return false;
    const K = ITEM_KINDS[it.kind];
    const t = it.rec;
    const layer = layerById(ev.layerId);
    const color = evColor(ev);
    const { fill, soft } = itemFill(it);
    const when = itemWhen(ev, it.kind);
    const facts = itemFacts(it);
    const story = itemStory(it);
    // The text under the title: the synopsis, or (with none: games, songs) your notes.
    const syn = story || String(ev.notes || '').trim();
    const notesUp = !story && !!syn;
    // Your photos and videos: up to four small ones under the text, each opening the viewer, which steps
    // through them all; with more, the last says how many and the details below show every one.
    const pics = itemPics(ev);
    const nUp = pics.length > 4 ? 3 : pics.length;
    const moreLink = (cls, attr) => `<button type="button" class="peek-more ${cls}" ${attr} hidden>More<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5"/></svg></button>`;
    const picsRow = pics.length
      ? `<div class="peek-row item-pics"><div class="peek-thumbs">${pics.slice(0, nUp).map((x, i) => itemPicBtn(x, i, 'peek-thumb')).join('')}${pics.length > nUp ? `<button type="button" class="peek-thumb peek-plus" data-pic="${nUp}" aria-label="See ${pics.length - nUp} more" title="See them">+${pics.length - nUp}</button>` : ''}</div>${moreLink('item-more', 'data-syn-more')}</div>`
      : '';
    const canAdd = Store.mode === 'server';
    const thumb = isSongRec(it) ? songCover(itemCoverSrc(it), 'l') : titleCover(t, 'l');
    const locked = isLocked(ev);
    const IC = {
      close: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15"/></svg>',
      lock: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4.5" y="9" width="11" height="8" rx="2"/><path d="M7 9V6.8a3 3 0 0 1 6 0V9"/></svg>',
      photo: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="4" width="14" height="12" rx="2"/><circle cx="7.5" cy="8.5" r="1.5"/><path d="m3.5 14.5 4-4 3 3 2-2 4 4"/></svg>',
    };
    const year = itemYear(it);
    const html = `<div class="ev-card item-card hero-${fill ? 'photo' : 'color'}${soft ? ' soft' : ''} k-${it.kind}" style="--ev:${color}">
      <button type="button" class="hero-btn card-x" data-close aria-label="Close" title="Close">${IC.close}</button>
      <div class="card-stage"><div class="card-hero">
        <div class="card-media" aria-hidden="true">${fill ? `<img src="${esc(fill)}" alt="" referrerpolicy="no-referrer">` : ''}</div>
        <div class="hero-tools"><div class="hero-row">${locked ? `<button type="button" class="hero-btn lock" data-unlock aria-label="Locked in place. Click to unlock." title="Locked in place. Click to unlock.">${IC.lock}</button>` : ''}${canAdd ? `<button type="button" class="hero-btn" data-pics-add aria-label="Add photos or videos" title="Add photos or videos">${IC.photo}</button>` : ''}</div></div>
        <div class="hero-text">
          <div class="hero-main item-main">
            <div class="item-top">
              <p class="card-layer">${layer ? layerMark(layer, 'lmark card-mark') : ''}<i class="card-layer-sep"></i><span>${K.name}</span></p>
              <h3 dir="auto"${t.original ? ` title="${esc(t.original)}"` : ''}>${esc(t.title)}${year ? ` <span class="item-year">${esc(year)}</span>` : ''}</h3>
              ${starsMarkup(ev.rating)}
              ${facts.length ? `<p class="item-facts" dir="auto">${facts.map((f) => `<span>${esc(f)}</span>`).join('<span class="dot" aria-hidden="true">·</span>')}</p>` : ''}
            </div>
            <div class="item-head">${thumb}<div class="item-titles">
              <p class="card-when">${CAL_ICON}<span>${esc(when)}</span></p>
              ${syn ? `<p class="item-syn${notesUp ? ' is-notes' : ''}" dir="auto">${esc(syn)}</p>${pics.length ? '' : moreLink('item-syn-more', 'data-syn-more')}` : ''}
              ${picsRow}
            </div></div>
          </div>
        </div>
        <button type="button" class="card-more" data-card-more hidden aria-label="Show the details" title="The synopsis and more"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.5 8 4.5 4.5L14.5 8"/></svg></button></div>
        <div class="card-body">${syn ? `<p class="notes" dir="auto" data-full-syn>${esc(syn)}</p>` : ''}${ev.notes && !notesUp ? `<p class="notes" dir="auto">${esc(ev.notes)}</p>` : ''}${pics.length > nUp ? `<div class="card-photos">${pics.map((x, i) => itemPicBtn(x, i, '')).join('')}</div>` : ''}</div>
      </div>
      <div class="card-actions">
        <button type="button" class="btn ghost danger" data-del title="Delete (Del key)"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 6h12M8 6V4.5h4V6M5.5 6l.8 10a1.5 1.5 0 0 0 1.5 1.4h4.4a1.5 1.5 0 0 0 1.5-1.4l.8-10M8.5 9v5M11.5 9v5"/></svg>Delete</button>
        <span class="sp"></span>
        ${ev.start ? '<button type="button" class="btn outline" data-zoom><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5"/><path d="m12.3 12.3 4.2 4.2"/></svg>Zoom in</button>' : ''}
        <button type="button" class="btn primary" data-edit>${ICON.pencil}Edit</button>
      </div>
      <input type="file" accept="image/*,video/mp4,video/webm,.mp4,.m4v,.webm" multiple hidden data-pics-file>
    </div>`;
    openPopover(html, anchor, 'pop-card pop-dark pop-item-card');
    S.sel = ev.id;
    requestRender();
    $('[data-close]', pop).addEventListener('click', closePopover);
    $('[data-del]', pop).addEventListener('click', () => deleteEvent(ev.id));
    $('[data-edit]', pop).addEventListener('click', () => openItemForm(it.kind, ev, {}, S.popAnchor));
    $$('[data-pic]', pop).forEach((b) => b.addEventListener('click', () => openLightboxList(pics, Number(b.dataset.pic))));
    const addBtn = $('[data-pics-add]', pop);
    const picsIn = $('[data-pics-file]', pop);
    if (addBtn) addBtn.addEventListener('click', () => picsIn.click());
    picsIn.addEventListener('change', async () => {
      const files = Array.from(picsIn.files || []);
      picsIn.value = '';
      const got = { photos: [], videos: [] };
      const tried = await uploadPictures(files, {
        start: () => {
          addBtn.disabled = true;
          addBtn.innerHTML = '<span class="spin"></span>';
        },
        photo: (p) => got.photos.push(p),
        video: (v) => got.videos.push(v),
      });
      if (!tried) return;
      const n = addUploaded(ev.id, got.photos, got.videos);
      const now = eventById(ev.id);
      const shown = !!now && addBtn.isConnected && !pop.hidden;
      if (shown) openItemCard(now, S.popAnchor); // the card shows them, so no message
      if (n && !shown) toast(`Added ${n === 1 ? (got.photos.length ? 'a photo' : 'a video') : `${n} ${!got.videos.length ? 'photos' : !got.photos.length ? 'videos' : 'photos and videos'}`} to “${now.title}”`, { label: 'Undo', fn: undo });
      else if (!n && now && got.videos.length) toast(`“${shortName(now.title)}” already has ${got.videos.length === 1 ? 'that video' : 'those videos'}.`);
    });
    const z = $('[data-zoom]', pop);
    if (z) {
      z.addEventListener('click', () => {
        closePopover();
        S.sel = ev.id;
        zoomToEvent(ev);
      });
    }
    const img = $('.card-media img', pop);
    if (img) img.addEventListener('error', () => { img.remove(); $('.ev-card', pop).classList.replace('hero-photo', 'hero-color'); }, { once: true });
    const unlockBtn = $('[data-unlock]', pop);
    if (unlockBtn) {
      unlockBtn.addEventListener('click', () => {
        if (ev.locked) {
          setLocked([ev], false);
          openItemCard(ev, S.popAnchor);
        } else toast(`Every memory on “${layer ? layer.name : 'this layer'}” is locked. Right-click the layer to unlock it.`);
      });
    }
    const stage = $('.card-stage', pop);
    const body = $('.card-body', pop);
    const more = $('[data-card-more]', pop);
    const toDetails = () => stage.scrollTo({ top: body.offsetTop - 8, behavior: 'smooth' });
    if (body.children.length) {
      more.addEventListener('click', toDetails);
      stage.addEventListener('scroll', () => more.classList.toggle('gone', stage.scrollTop > 20), { passive: true });
    }
    wireStars($('[data-stars]', pop), ev);
    // The synopsis fills the space under the title, beside the poster and below it, down to the card's
    // foot; cut short, it ends with "More ›" and is in full below (the ⌄ arrow).
    const synEl = $('.item-syn', pop);
    const fullSyn = $('[data-full-syn]', pop);
    const hasBody = () => [...body.children].some((c) => !c.hidden);
    // At most 3 lines of synopsis (or notes), 2 above your photos, fewer when a small window leaves less
    // room; cut short, it ends with "More ›" and is in full below. With photos, "More ›" ends their row.
    const maxLines = pics.length ? 2 : 3;
    const synMore = $('[data-syn-more]', pop);
    const fitSyn = () => {
      let cut = false;
      if (synEl) {
        const clampTo = (n) => {
          synEl.style.webkitLineClamp = n ? String(n) : 'none';
          synEl.classList.toggle('cut', !!n);
        };
        clampTo(0);
        const lh = parseFloat(getComputedStyle(synEl).lineHeight) || 20;
        const total = Math.round(synEl.scrollHeight / lh);
        let lines = Math.min(maxLines, total);
        cut = total > maxLines;
        synMore.hidden = !cut;
        clampTo(cut ? lines : 0);
        const heroEl = $('.card-hero', pop); // the card's face (the details below it scroll in separately)
        while (lines > 1 && heroEl.offsetHeight > stage.clientHeight + 1) {
          lines -= 1;
          cut = true;
          synMore.hidden = false;
          clampTo(lines);
        }
        fullSyn.hidden = !cut;
      }
      // One way down to the rest: "More ›" when the text is cut, else the arrow when there are notes below.
      if (pics.length) synMore.hidden = !hasBody();
      more.hidden = cut || !!pics.length || !hasBody();
    };
    if (synMore) synMore.addEventListener('click', toDetails);
    fitSyn();
    const ro = new ResizeObserver(() => (stage.isConnected ? fitSyn() : ro.disconnect()));
    ro.observe(stage);
    // Synopsis still missing: the card is drawn again if it's still open when it comes.
    const card = $('.item-card', pop);
    const had = t.synopsis;
    askItemDetails(it, () => { if (card.isConnected && t.synopsis && !had) openItemCard(ev, S.popAnchor); });
    return true;
  }
  const isSongRec = (it) => it.kind === 'song';

  function fitPeek(peekEl, body, nOthers, showArrow) {
    const card = peekEl.closest('.ev-card');
    const stage = $('.card-stage', card);
    const hero = $('.card-hero', card);
    const heroText = $('.hero-text', card);
    const heroMain = $('.hero-main', card);
    const note = $('.peek-note', peekEl);
    const moreBtn = $('[data-peek-more]', peekEl);
    const count = $('.peek-count', peekEl);
    const focused = peekEl.contains(document.activeElement) ? document.activeElement : null;
    // Each step keeps what the one before it dropped, first under the whole title block, then 'beside'
    // the facts. With a note, 'no-pics' hides the photo row and its count moves up to the end of the
    // note's last line, so dropping the thumbnails costs no height.
    const drops = [''];
    if (nOthers) drops.push(note ? 'no-pics' : 'no-thumbs');
    if (note) drops.push(nOthers ? 'no-pics note-1' : 'note-1');
    const steps = [...drops.flatMap((d) => [d, `${d} beside`.trim()]), 'off'];
    const pad = 4;
    const hit = (a, b) => a.left < b.right + pad && a.right > b.left - pad && a.top < b.bottom + pad && a.bottom > b.top - pad;
    const textRects = (el) => { const r = document.createRange(); r.selectNodeContents(el); return [...r.getClientRects()]; };
    const shown = (el) => el.offsetParent !== null;
    const fits = () => {
      if (hero.offsetHeight > stage.clientHeight + 1) return false;
      if ($$('.peek-row, .peek-count', peekEl).some((el) => shown(el) && el.scrollWidth > el.clientWidth + 1)) return false;
      const tools = $$('.card-x, .hero-tools .hero-btn', card).map((b) => b.getBoundingClientRect());
      const words = [
        ...$$('.card-layer, h3, .card-degree, .card-when', heroText).flatMap(textRects),
        ...$$('.card-facts li', heroText).map((li) => li.getBoundingClientRect()),
        ...$$('.peek-thumb, .peek-count, .peek-more', peekEl).filter(shown).map((el) => el.getBoundingClientRect()),
        ...(note ? textRects(note) : []),
      ];
      return !words.some((w) => tools.some((t) => hit(w, t)));
    };
    moreBtn.hidden = false; // measured at its widest, so a note that fits beside it fits without it too
    let step = 'off';
    for (const s of steps) {
      peekEl.hidden = s === 'off';
      peekEl.className = `card-peek ${s}`.trim();
      // Under the title block, or in the title's column. (Moved only when out of place.)
      const beside = /beside/.test(s);
      if (beside ? peekEl.parentNode !== heroMain : peekEl.previousElementSibling !== heroText) {
        if (beside) heroMain.append(peekEl);
        else heroText.after(peekEl);
      }
      // The photo count, then "More ›", end the last line that shows.
      const row = note && (!nOthers || /no-pics/.test(s)) ? $('.peek-text', peekEl) : $('.peek-pics', peekEl);
      const tail = count ? [count, moreBtn] : [moreBtn];
      if (row && [...row.children].slice(-tail.length).some((el, i) => el !== tail[i])) row.append(...tail);
      if (s === 'off' || fits()) { step = s; break; }
    }
    // Moving a focused thumbnail or "More ›" loses the focus: give it back.
    if (focused && document.activeElement !== focused && shown(focused)) focused.focus({ preventScroll: true });
    const on = step !== 'off';
    card.classList.toggle('has-peek', on);
    showArrow(!on);
    if (!on) { card.style.removeProperty('--fs'); return; }
    // The header's fade moves up with the text, so the words always sit on its dark part.
    card.style.setProperty('--fs', `${Math.min(0, (heroText.offsetTop / hero.offsetHeight) * 100 - 62).toFixed(1)}%`);
    const noteCut = note && note.scrollHeight > note.clientHeight + 1;
    const extra = [...body.children].some((c) => !c.matches('.notes, .card-photos'));
    moreBtn.hidden = !(extra || noteCut || nOthers > 3 || /no-pics|no-thumbs/.test(step));
  }
  function openEventCard(id, anchor, opts = {}) {
    const ev = eventById(id);
    if (!ev) return;
    phoShowEv(id); // Your photos, when open, goes to its photos
    if (ev.solo && soloOf(ev)) {
      closeDaySheet();
      openItemCard(ev, anchor);
      return;
    }
    if (isSheetDay(ev)) {
      openDaySheet(id);
      return;
    }
    closeDaySheet();
    const layer = layerById(ev.layerId);
    const code = ev.colorId ? colorById(ev.colorId) : null;
    const cov = coverOf(ev);
    const imp = cardMedia(ev, cov);
    const others = imp.others;
    const poster = !cov && !ev.noCover ? imp.poster : ''; // no photo but a video: its still fills the card
    const who = peopleOf(ev);
    const rel = relatedOf(ev);
    const color = evColor(ev);
    const flag = flagCc(ev);
    const dur = durationText(ev);
    const age = ageText(ev);
    const per = isPeriod(ev);
    const locked = isLocked(ev);
    // The card is a title card: its photo (or a country's flag) fills it down to the buttons and fades out,
    // and the name, dates and facts sit on the faded part.
    const hero = cov || poster ? 'photo' : flag ? 'flag' : 'color';
    // A period gets a short line from start to end (an open end while it's still going on).
    const span = ev.start && per
      ? `<svg class="card-span" viewBox="0 0 200 14" preserveAspectRatio="none" aria-hidden="true"><line x1="7" y1="7" x2="193" y2="7" stroke="${color}" stroke-width="3.5" stroke-linecap="round"/><circle cx="193" cy="7" r="6" fill="${ev.ongoing ? 'none' : color}" stroke="${color}" stroke-width="2.5"/><circle cx="7" cy="7" r="6" fill="${color}"/></svg>`
      : '';
    const facts = [
      dur ? `<li><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M8.5 3v4M15.5 3v4"/></svg>${esc(dur)}</li>` : '',
      age ? `<li><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c.7-4 3.7-6.3 7.5-6.3s6.8 2.3 7.5 6.3"/></svg>${esc(age[0].toUpperCase() + age.slice(1))}</li>` : '',
    ].join('');
    const IC = {
      close: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15"/></svg>',
      open: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M11 3.5h5.5V9M16.5 3.5 10 10M8.5 4.5h-3a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-3"/></svg>',
      photo: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="4" width="14" height="12" rx="2"/><circle cx="7.5" cy="8.5" r="1.5"/><path d="m3.5 14.5 4-4 3 3 2-2 4 4"/></svg>',
      lock: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4.5" y="9" width="11" height="8" rx="2"/><path d="M7 9V6.8a3 3 0 0 1 6 0V9"/></svg>',
      play: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4.8v10.4l8.2-5.2z" stroke-linejoin="round"/></svg>',
    };
    const canPhoto = Store.mode === 'server';
    // The peek: the note's first lines and the other photos, under the date, so the card shows what's
    // inside. "More ›" sits at the end of its last line. With no note and no other photos there's no peek.
    const note = String(ev.notes || '').replace(/\n\s*\n/g, '\n').trim().slice(0, 600);
    // Its videos come after the photos (2.4.0): a still with a play mark that plays it in the details below.
    // The video whose still fills the card plays from its own button there, so it isn't listed twice.
    const heroVid = poster ? (ev.videos || []).find((v) => v.poster === poster) || null : null;
    const vids = (ev.videos || []).filter((v) => v !== heroVid);
    const pics = [...others.map((p) => ({ p })), ...vids.map((v) => ({ v }))];
    const picBtn = ({ p, v }, i, inner, cls = '') => (p
      ? `<button type="button" class="peek-thumb${cls}" data-photo="${p.id}" aria-label="See photo ${i + 1} large" title="See it large">${inner}</button>`
      : `<button type="button" class="peek-thumb peek-vid${cls}" data-peek-video="${esc(v.id)}" aria-label="Play the video${clipLength(v.dur) ? `, ${clipLength(v.dur)}` : ''}" title="Play it">${inner}</button>`);
    const peekThumbs = pics.slice(0, 3).map((x, i) => picBtn(x, i, `${x.p ? `<img src="${photoUrl(x.p.thumb)}" alt="">` : x.v.poster ? `<img src="${photoUrl(x.v.poster)}" alt="">` : ''}${x.v ? `<span class="peek-play" aria-hidden="true">${DS_IC.play}</span>` : ''}`)).join('')
      + (pics.length > 3 ? picBtn(pics[3], 3, `+${pics.length - 3}`, ' peek-plus').replace(/aria-label="[^"]*" title="[^"]*"/, `aria-label="See ${pics.length - 3} more" title="See them"`) : '');
    const picCount = [others.length ? `${others.length} ${cov ? 'more ' : ''}photo${others.length === 1 ? '' : 's'}` : '', vids.length ? `${vids.length} ${heroVid ? 'more ' : ''}video${vids.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
    const peekMore = '<button type="button" class="peek-more" data-peek-more hidden>More<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5"/></svg></button>';
    const peek = !note && !pics.length ? ''
      : `<div class="card-peek" data-peek>${note ? `<div class="peek-row peek-text"><p class="peek-note">${esc(note)}</p>${pics.length ? '' : peekMore}</div>` : ''}${pics.length
        ? `<div class="peek-row peek-pics"><div class="peek-thumbs">${peekThumbs}</div><span class="peek-count">${picCount}</span>${peekMore}</div>` : ''}</div>`;
    const html = `<div class="ev-card hero-${hero}" style="--ev:${color}">
      <button type="button" class="hero-btn card-x" data-close aria-label="Close" title="Close">${IC.close}</button>
      <div class="card-stage"><div class="card-hero">
        <div class="card-media" aria-hidden="true">${cov ? `<img src="${photoUrl(cov.thumb)}" alt="">` : poster ? `<img src="${photoUrl(poster)}" alt="">` : flag ? `<svg viewBox="0 0 600 340" preserveAspectRatio="xMidYMin slice">${LLFlags.svg(flag, 600, 340)}</svg>` : ''}</div>
        <div class="hero-tools">
          <div class="hero-row">
            ${locked ? `<button type="button" class="hero-btn lock" data-unlock aria-label="Locked in place. Click to unlock." title="Locked in place. Click to unlock.">${IC.lock}</button>` : ''}
          </div>
          ${cov ? `<button type="button" class="hero-btn sq" data-photo="${cov.id}" aria-label="See the photo large" title="See the photo large">${IC.open}</button>` : ''}
          ${heroVid ? `<button type="button" class="hero-btn sq" data-peek-video="${esc(heroVid.id)}" aria-label="Play the video${clipLength(heroVid.dur) ? `, ${clipLength(heroVid.dur)}` : ''}" title="Play the video">${IC.play}</button>` : ''}
          ${canPhoto ? `<button type="button" class="hero-btn sq" data-cover-pick aria-haspopup="dialog" aria-label="${cov ? 'Change the photo' : 'Add a photo'}" title="${cov ? 'Change the photo' : 'Add a photo'}">${IC.photo}</button>` : ''}
        </div>
        <div class="cover-pick" data-cover-panel hidden></div>
        <div class="hero-text">
          <div class="hero-main">
            ${layer ? `<p class="card-layer">${layerMark(layer, 'lmark card-mark')}<i class="card-layer-sep"></i><span>${esc(layer.name)}</span></p>` : ''}
            <h3>${esc(ev.title)}</h3>
            ${ev.degree ? `<p class="card-degree">${esc(ev.degree)}</p>` : ''}
            <p class="card-when">${esc(whenText(ev))}</p>
            ${span}
          </div>
          ${facts ? `<ul class="card-facts">${facts}</ul>` : ''}
        </div>
        ${peek}
        <button type="button" class="card-more" data-card-more hidden aria-label="Show the details" title="Notes, people and more"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.5 8 4.5 4.5L14.5 8"/></svg></button></div>
        <div class="card-body">
          ${code ? `<div class="tags"><span class="tag"><i style="background:${code.hex}"></i>${esc(code.name)}</span></div>` : ''}
          ${who.length || (ev.tags || []).length ? `<div class="tags who">${who.map((p) => `<button type="button" class="tag person" data-person="${p.id}" title="Light up every memory with ${esc(p.name)}">${esc(p.name)}</button>`).join('')}${(ev.tags || []).map((t) => `<button type="button" class="tag hash" data-tag="${esc(t)}" title="Light up every memory tagged #${esc(t)}">#${esc(t)}</button>`).join('')}</div>` : ''}
          ${ev.place && !isCountryLayer(layer) ? `<div class="card-place"><span class="pin">⌖</span><button type="button" class="link-btn" data-place>${esc(ev.place.name)}</button></div>` : ''}
          ${others.length ? `<div class="card-photos">${others.map((p) => `<button type="button" data-photo="${p.id}" title="See it large"><img src="${photoUrl(p.thumb)}" alt=""></button>`).join('')}</div>` : ''}
          ${imp.tail}
          ${ev.notes ? `<p class="notes" dir="auto">${esc(ev.notes)}</p>` : ''}
          ${songsBlock(ev, 'card-songs')}
          ${titlesBlock(ev, 'card-songs card-titles')}
          ${rel.length ? `<div class="card-related"><span class="lbl">Linked</span>${rel.map((x) => `<button type="button" data-rel="${x.id}"><i style="background:${evColor(x)}"></i><span>${esc(x.title)}</span><small>${esc(whenText(x))}</small></button>`).join('')}</div>` : ''}
          ${ev.links.length ? `<ul class="card-links">${ev.links.map((l) => `<li><span class="lk-ico">${ICON.link}</span><a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" title="${esc(l.url)}">${esc(l.label || linkLabel(l.url))}</a></li>`).join('')}</ul>` : ''}
        </div>
      </div>
      <div class="card-actions">
        <button type="button" class="btn ghost danger" data-del title="Delete (Del key)"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 6h12M8 6V4.5h4V6M5.5 6l.8 10a1.5 1.5 0 0 0 1.5 1.4h4.4a1.5 1.5 0 0 0 1.5-1.4l.8-10M8.5 9v5M11.5 9v5"/></svg>Delete</button>
        <span class="sp"></span>
        ${ev.start ? '<button type="button" class="btn outline" data-zoom><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5"/><path d="m12.3 12.3 4.2 4.2"/></svg>Zoom in</button>' : ''}
        <button type="button" class="btn primary" data-edit>${ICON.pencil}Edit</button>
      </div>
      <input type="file" accept="image/*" hidden data-cover-file>
    </div>`;
    openPopover(html, anchor, 'pop-card pop-dark');
    S.sel = id;
    requestRender();
    const again = (extra) => openEventCard(id, S.popAnchor, extra);
    $('[data-close]', pop).addEventListener('click', closePopover);
    $('[data-del]', pop).addEventListener('click', () => deleteEvent(id));
    $('[data-edit]', pop).addEventListener('click', () => openEventForm(ev, {}, S.popAnchor));
    $$('[data-photo]', pop).forEach((b) => b.addEventListener('click', () => openLightbox(ev, b.dataset.photo)));
    $$('[data-person]', pop).forEach((b) => b.addEventListener('click', () => setFilter({ type: 'person', id: b.dataset.person })));
    $$('[data-tag]', pop).forEach((b) => b.addEventListener('click', () => setFilter({ type: 'tag', id: b.dataset.tag })));
    $$('[data-rel]', pop).forEach((b) => b.addEventListener('click', () => focusEvent(b.dataset.rel)));
    const pl = $('[data-place]', pop);
    if (pl && typeof openMap === 'function') pl.addEventListener('click', () => openMap({ focus: ev.id }));
    const z = $('[data-zoom]', pop);
    if (z) {
      z.addEventListener('click', () => {
        closePopover();
        S.sel = id; // keep it outlined while the view moves
        zoomToEvent(ev);
      });
    }
    // The card is 16:9; details (people, notes, links…) are below the title card, a scroll away.
    const stage = $('.card-stage', pop);
    const body = $('.card-body', pop);
    const more = $('[data-card-more]', pop);
    const toDetails = () => stage.scrollTo({ top: body.offsetTop - 8, behavior: 'smooth' });
    if (body.children.length) {
      more.addEventListener('click', toDetails);
      stage.addEventListener('scroll', () => more.classList.toggle('gone', stage.scrollTop > 20), { passive: true });
    }
    // The ⌄ button shows only on a card without a peek (its "More ›" link does the same job).
    const showArrow = (on) => { more.hidden = !on || !body.children.length; };
    const peekEl = $('[data-peek]', pop);
    if (peekEl) {
      $('[data-peek-more]', peekEl).addEventListener('click', toDetails);
      const fit = () => fitPeek(peekEl, body, pics.length, showArrow);
      fit();
      const ro = new ResizeObserver(() => (peekEl.isConnected ? fit() : ro.disconnect()));
      ro.observe(stage);
    } else showArrow(true);
    // A video's still in the peek: scroll down to its player and start it.
    $$('[data-peek-video]', pop).forEach((b) => b.addEventListener('click', () => {
      const v = $$('.card-body > video', pop).find((x) => x.dataset.video === b.dataset.peekVideo);
      if (!v) return;
      v.scrollIntoView({ block: 'center', behavior: 'smooth' });
      v.play().catch(() => {});
      v.focus();
    }));
    const unlockBtn = $('[data-unlock]', pop);
    if (unlockBtn) {
      unlockBtn.addEventListener('click', () => {
        if (ev.locked) {
          setLocked([ev], false);
          again();
        } else toast(`Every memory on “${layer ? layer.name : 'this layer'}” is locked. Right-click the layer to unlock it.`);
      });
    }

    // Changing the card's photo: pick one of the memory's own photos, upload a new one, or show none
    // (a country then shows its flag again).
    const panel = $('[data-cover-panel]', pop);
    const fileIn = $('[data-cover-file]', pop);
    const setCover = (photoId) => {
      ev.cover = photoId;
      ev.noCover = !photoId;
      ev.updatedAt = nowIso();
      commit(photoId ? `Change the photo of “${shortName(ev.title)}”` : `Remove the photo from “${shortName(ev.title)}”’s card`);
      again();
    };
    function drawPanel() {
      panel.innerHTML = `<p class="cover-pick-h">${cov ? 'Change the photo' : 'Add a photo'}</p>
        ${ev.photos.length ? `<div class="cover-pick-grid">${ev.photos.map((p) => `<button type="button" data-cover="${p.id}" class="${cov && cov.id === p.id ? 'on' : ''}" aria-label="Use this photo" title="Use this photo"><img src="${photoUrl(p.thumb)}" alt=""></button>`).join('')}</div>` : '<p class="cover-pick-note">This memory has no photos yet.</p>'}
        <button type="button" class="btn small" data-cover-upload>${IC.photo}Choose a photo…</button>
        ${cov ? `<button type="button" class="link-btn small" data-cover-none>${flag ? 'Show the flag instead' : 'No photo on the card'}</button>` : ''}`;
    }
    const pickBtn = $('[data-cover-pick]', pop);
    if (pickBtn) {
      const toggle = (open) => {
        panel.hidden = !open;
        pickBtn.setAttribute('aria-expanded', String(open));
        if (open) {
          drawPanel();
          const first = $('button', panel);
          if (first) first.focus();
        }
        positionPopover();
      };
      pickBtn.addEventListener('click', () => toggle(panel.hidden));
      panel.addEventListener('click', (e) => {
        const c = e.target.closest('[data-cover]');
        if (c) return setCover(c.dataset.cover);
        if (e.target.closest('[data-cover-none]')) return setCover(null);
        if (e.target.closest('[data-cover-upload]')) fileIn.click();
      });
      panel.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          toggle(false);
          pickBtn.focus();
        }
      });
      fileIn.addEventListener('change', async () => {
        const f = fileIn.files && fileIn.files[0];
        fileIn.value = '';
        if (!f) return;
        const up = $('[data-cover-upload]', panel);
        if (up) {
          up.disabled = true;
          up.textContent = 'Adding…';
        }
        try {
          const photo = await uploadPhoto(f);
          ev.photos.push(photo);
          setCover(photo.id);
        } catch (err) {
          toast(`Couldn’t add “${f.name}”: ${err.message}`);
          if (up) {
            up.disabled = false;
            up.textContent = 'Choose a photo…';
          }
        }
      });
      if (opts.pick) toggle(true);
    }
    if (!opts.pick) $('[data-edit]', pop).focus();
  }

  // ═══════════════════════════════════════════════════════════ picking several, duplicate, right-click menu
  const selBar = $('#selBar');
  const selBox = $('#selBox');
  const ctxEl = $('#ctxMenu');
  const selectedEvents = () => [...S.multi].map(eventById).filter(Boolean);
  const whatOf = (evs) => (evs.length === 1 ? `“${shortName(evs[0].title)}”` : `${evs.length} memories`);

  function setMulti(ids) {
    S.multi = new Set(ids);
    renderSelBar();
    requestRender();
  }
  function toggleMulti(id) {
    const prev = S.sel;
    closePopover();
    hideCtx();
    if (!S.multi.size && prev && prev !== id) S.multi.add(prev);
    if (S.multi.has(id)) S.multi.delete(id);
    else S.multi.add(id);
    setMulti(S.multi);
  }
  function renderSelBar() {
    const n = S.multi.size;
    selBar.hidden = !n;
    if (!n) return;
    selBar.innerHTML = `<span class="sb-n">${plural(n, 'memory', 'memories')} selected</span>
      <button type="button" class="btn small" data-sb="color">Color ▾</button>
      <button type="button" class="btn small" data-sb="layer">Layer ▾</button>
      <button type="button" class="btn small" data-sb="tag">Tag or person ▾</button>
      <button type="button" class="btn small" data-sb="dup">Duplicate</button>
      <button type="button" class="btn small danger-text" data-sb="del">Delete</button>
      <button type="button" class="x" data-sb="clear" title="Clear the selection (Esc)" aria-label="Clear the selection">×</button>
      <span class="sb-hint">Shift + click to add or remove · Shift + drag to draw a box · drag one to move them all</span>`;
  }
  selBar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sb]');
    if (!b) return;
    const evs = selectedEvents();
    const r = b.getBoundingClientRect();
    const at = { x: r.left, y: r.top, above: true };
    const act = b.dataset.sb;
    if (act === 'clear') setMulti([]);
    else if (act === 'del') deleteMany(evs);
    else if (act === 'dup') duplicateMany(evs);
    else if (act === 'color') openCtx(colorChoices(evs), at);
    else if (act === 'layer') openCtx(layerChoices(evs), at);
    else if (act === 'tag') openCtx(tagChoices(evs), at);
  });

  function colorChoices(evs) {
    const set = (colorId) => {
      for (const ev of evs) {
        ev.colorId = colorId;
        ev.hex = null;
        ev.updatedAt = nowIso();
      }
      commit(`Change the color of ${whatOf(evs)}`);
    };
    return [
      { label: 'Layer color', dot: 'var(--faint)', fn: () => set(null) },
      ...S.data.colors.map((c) => ({ label: c.name, dot: c.hex, fn: () => set(c.id) })),
    ];
  }
  function layerChoices(evs) {
    return S.data.layers.map((l) => ({
      label: `${l.icon ? `${l.icon} ` : ''}${l.name}`,
      dot: l.color,
      fn: () => {
        for (const ev of evs) {
          ev.layerId = l.id;
          ev.updatedAt = nowIso();
        }
        l.hidden = false;
        commit(`Move ${whatOf(evs)} to ${l.name}`);
      },
    }));
  }
  // Add (or take away) a person or a tag on several memories at once.
  function tagChoices(evs) {
    const n = personCounts();
    const has = (fn) => evs.every(fn);
    const items = [];
    const ppl = [...S.data.people].sort((a, b) => (n.get(b.id) || 0) - (n.get(a.id) || 0)).slice(0, 12);
    for (const p of ppl) {
      const all = has((ev) => (ev.people || []).includes(p.id));
      items.push({
        label: `${all ? '✓ ' : ''}${p.name}`,
        fn: () => {
          for (const ev of evs) ev.people = all ? ev.people.filter((x) => x !== p.id) : [...new Set([...(ev.people || []), p.id])];
          commit(`${all ? 'Take' : 'Add'} ${p.name} ${all ? 'off' : 'to'} ${whatOf(evs)}`);
        },
      });
    }
    const tg = allTags().slice(0, 12);
    if (ppl.length && tg.length) items.push({ sep: true });
    for (const [t] of tg) {
      const all = has((ev) => (ev.tags || []).includes(t));
      items.push({
        label: `${all ? '✓ ' : ''}#${t}`,
        fn: () => {
          for (const ev of evs) ev.tags = all ? ev.tags.filter((x) => x !== t) : [...new Set([...(ev.tags || []), t])];
          commit(`${all ? 'Untag' : 'Tag'} ${whatOf(evs)} #${t}`);
        },
      });
    }
    if (items.length) items.push({ sep: true });
    items.push({
      label: 'Add a person…',
      fn: () =>
        askText('Add a person', 'Their name', (name) => {
          let p = personByName(name);
          if (!p) {
            p = { id: uid(), name: name.slice(0, 60) };
            S.data.people.push(p);
          }
          for (const ev of evs) ev.people = [...new Set([...(ev.people || []), p.id])];
          commit(`Add ${p.name} to ${whatOf(evs)}`);
        }),
    });
    items.push({
      label: 'Add a tag…',
      fn: () =>
        askText('Add a tag', 'e.g. travel, music, family', (raw) => {
          const t = cleanTag(raw);
          if (!t) return;
          for (const ev of evs) ev.tags = [...new Set([...(ev.tags || []), t])];
          commit(`Tag ${whatOf(evs)} #${t}`);
        }),
    });
    return items;
  }
  function askText(title, placeholder, done) {
    openModal(`<h2>${esc(title)}</h2><form autocomplete="off" novalidate><input class="title-in" type="text" maxlength="60" placeholder="${esc(placeholder)}" aria-label="${esc(title)}">
      <div class="modal-actions"><span class="sp"></span><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">Add</button></div></form>`);
    const f = $('form', modalCard);
    const inp = $('input', f);
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = inp.value.trim();
      if (!v) return;
      closeModal(true);
      done(v);
    });
    inp.focus();
  }

  // ═══════════════════════════════════════════════════════════ filters: one person or one tag
  function setFilter(f) {
    const same = S.filter && f && S.filter.type === f.type && S.filter.id === f.id && JSON.stringify(S.filter.within || null) === JSON.stringify(f.within || null);
    S.filter = same ? null : f;
    // With On this day open, the highlight you pick replaces the one from before it opened, and
    // turning yours off gives back the day's.
    if (O.open) {
      O.prevFilter = null;
      if (!S.filter) S.filter = otdFilter();
    }
    // With Your library open, the same: its picked row lets go, and closing it keeps the highlight you picked.
    if (LB.open) {
      LB.sel = null;
      LB.prevFilter = S.filter && S.filter.type !== 'lib' ? S.filter : null;
      renderLibrary();
    }
    closePopover();
    renderLensBar();
    renderFilterBar();
    requestRender();
  }
  const filterBar = $('#filterBar');
  function renderFilterBar() {
    const f = S.filter;
    let html = '';
    // On this day's own highlight has no bar (the panel says what and why); a search over it does.
    const otd = !!(f && (f.type === 'otd' || f.type === 'lib')); // Your library's highlight is the same
    if (otd && !S.search.trim()) {
      filterBar.hidden = true;
      return;
    }
    if (f && f.type === 'person') {
      const p = personById(f.id);
      const n = p ? S.data.events.filter((e) => evPeopleIds(e).includes(p.id)).length : 0;
      if (!n) S.filter = null; // gone, or in no memory any more: nothing to light up
      else {
        // With a date met, the same words as their profile ("since 2001 · known for 25 years"), not the span of the memories.
        const span = p.met ? { text: `since ${p.met.slice(0, 4)}${knownFor(p) ? ` · ${knownFor(p).toLowerCase()}` : ''}` } : personSpan(p.id);
        html = `<span class="fb-who">${esc(p.name)}</span><span class="fb-sub">${plural(n, 'memory', 'memories')} together${span ? ` · ${esc(span.text)}` : ''}</span>`;
      }
    } else if (f && f.type === 'tag') {
      const n = S.data.events.filter((e) => evTags(e).includes(f.id)).length;
      if (!n) S.filter = null;
      else html = `<span class="fb-who">#${esc(f.id)}</span><span class="fb-sub">${plural(n, 'memory', 'memories')}</span>`;
    } else if (f && f.type === 'color') {
      const c = colorById(f.id);
      const n = c ? S.data.events.filter((e) => evCodeIds(e).includes(c.id)).length : 0;
      if (!c) S.filter = null;
      else html = `<span class="fb-who"><i class="fb-dot" style="background:${c.hex}"></i>${esc(c.name)}</span><span class="fb-sub">${plural(n, 'memory', 'memories')}</span>`;
    } else if (f && f.type === 'place') {
      const n = S.data.events.filter((e) => filterHit(e, f)).length;
      if (!n) S.filter = null;
      else html = `<span class="fb-who">${flagOrText(f.cc)} ${esc(f.name)}${f.withinLabel ? ` · ${esc(f.withinLabel)}` : ''}</span><span class="fb-sub">${plural(n, 'memory', 'memories')} here</span>`;
    }
    if (!S.filter || otd) {
      // A search fades the rest of the timeline: say so, with a way to see the matches and a way out.
      const q = S.search.trim();
      if (!q) {
        filterBar.hidden = true;
        return;
      }
      const hits = S.data.events.filter((ev) => !isDimmed(ev));
      const n = hits.length;
      const placed = hits.some((ev) => ev.start); // Show them all can only fit memories that have a date
      filterBar.innerHTML = `<span class="fb-who fb-query" title="${esc(q)}">Search: ${esc(q)}</span><span class="fb-sub">${n ? `${plural(n, 'memory matches', 'memories match')} · the rest are faded` : 'No memories match · everything is faded'}</span><span class="sp"></span>${placed ? '<button type="button" class="btn small" data-fb="fit">Show them all</button>' : ''}<button type="button" class="x" data-fb="clear" title="Clear search (Esc)" aria-label="Clear search">×</button>`;
      filterBar.hidden = false;
      return;
    }
    filterBar.innerHTML = `${html}<span class="sp"></span>${typeof playLife === 'function' ? '<button type="button" class="btn small" data-fb="play">▶ Play these</button>' : ''}<button type="button" class="btn small" data-fb="fit">Show them all</button><button type="button" class="x" data-fb="clear" title="Show everything (Esc)" aria-label="Show everything">×</button>`;
    filterBar.hidden = false;
  }
  filterBar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-fb]');
    if (!b) return;
    if (b.dataset.fb === 'clear') S.filter && S.filter.type !== 'otd' && S.filter.type !== 'lib' ? setFilter(null) : clearSearch();
    else if (b.dataset.fb === 'play') playLife({ filter: S.filter });
    else if (b.dataset.fb === 'fit') fitFiltered();
  });
  // Show them all: a filter fits to its memories; a search alone fits to the ones it leaves unfaded.
  function fitFiltered() {
    const evs = S.data.events.filter((ev) => ev.start && (S.filter && S.filter.type !== 'otd' && S.filter.type !== 'lib' ? filterHit(ev) : !isDimmed(ev)));
    if (!evs.length) return;
    const a = Math.min(...evs.map((ev) => extent(ev).a));
    const z = Math.max(...evs.map((ev) => extent(ev).b));
    const pad = (z - a) * 0.08 + 60 * DAY;
    animateTo({ start: a - pad, end: z + pad });
  }

  function duplicateMany(evs, anchor) {
    if (!evs.length) return;
    const copies = evs.map((ev) => ({
      ...JSON.parse(JSON.stringify(ev)),
      id: uid(),
      title: evs.length === 1 ? `${ev.title} (copy)` : ev.title,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    }));
    for (const c of copies) delete c.source; // a copy is not the day's home memory for a later import
    S.data.events.push(...copies);
    commit(`Duplicate ${whatOf(evs)}`);
    if (copies.length === 1) {
      setMulti([]);
      openEventForm(copies[0], {}, anchor || null);
    } else {
      setMulti(copies.map((c) => c.id));
      toast(`Made ${plural(copies.length, 'copy', 'copies')} — they’re selected, drag one to move them all`, { label: 'Undo', fn: undo });
    }
  }
  function deleteMany(evs) {
    if (!evs.length) return;
    if (evs.length === 1) return deleteEvent(evs[0].id);
    const gone = new Set(evs.map((e) => e.id));
    S.data.events = S.data.events.filter((e) => !gone.has(e.id));
    closePopover();
    S.multi = new Set();
    renderSelBar();
    commit(`Delete ${evs.length} memories`);
    toast(`Deleted ${evs.length} memories`, { label: 'Undo', fn: undo });
  }

  // A small menu of choices at a point. Items: { label, dot?, fn, danger?, sep?, sub? }.
  let ctxItems = [];
  function openCtx(items, at) {
    closePopover();
    hideTooltip();
    ctxItems = [];
    const row = (it) => {
      if (it.sep) return '<hr>';
      const i = ctxItems.push(it) - 1;
      const dot = it.dot ? `<i style="background:${it.dot}"></i>` : '';
      if (it.sub) {
        return `<div class="ctx-sub"><button type="button" role="menuitem" data-ci="${i}" aria-haspopup="menu">${dot}<span>${esc(it.label)}</span><b>›</b></button><div class="ctx-menu inner" role="menu">${it.sub.map(row).join('')}</div></div>`;
      }
      const ico = it.icon && GLYPHS[it.icon] ? `<svg class="ctx-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${GLYPHS[it.icon].d}"/></svg>` : '';
      return `<button type="button" role="menuitem" data-ci="${i}" class="${it.danger ? 'danger' : ''}"${it.disabled ? ' disabled' : ''}>${dot}${ico}<span>${esc(it.label)}</span>${it.key ? `<kbd>${esc(it.key)}</kbd>` : ''}</button>`;
    };
    ctxEl.innerHTML = items.map(row).join('');
    ctxEl.hidden = false;
    const r = ctxEl.getBoundingClientRect();
    let x = at.x;
    let y = at.above ? at.y - r.height - 6 : at.y;
    if (x + r.width > innerWidth - 8) x = innerWidth - r.width - 8;
    if (y + r.height > innerHeight - 8) y = innerHeight - r.height - 8;
    ctxEl.style.left = `${Math.max(8, x)}px`;
    ctxEl.style.top = `${Math.max(8, y)}px`;
    ctxEl.classList.toggle('flip-sub', x + r.width + 200 > innerWidth);
    const first = $('button:not([disabled])', ctxEl);
    if (first) first.focus({ preventScroll: true });
  }
  function hideCtx() {
    if (ctxEl.hidden) return;
    ctxEl.hidden = true;
    ctxEl.innerHTML = '';
  }
  ctxEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ci]');
    if (!b) return;
    const it = ctxItems[Number(b.dataset.ci)];
    if (!it) return;
    if (it.sub) {
      b.parentElement.classList.toggle('open');
      return;
    }
    hideCtx();
    it.fn();
  });
  // Keep a sub-menu on screen.
  ctxEl.addEventListener('pointerover', (e) => {
    const sub = e.target.closest('.ctx-sub');
    const inner = sub && $('.inner', sub);
    if (!inner || inner.dataset.placed) return;
    inner.dataset.placed = '1';
    requestAnimationFrame(() => {
      const r = inner.getBoundingClientRect();
      if (r.bottom > innerHeight - 8) inner.style.top = `${-6 - Math.min(r.top - 8, r.bottom - innerHeight + 8)}px`;
    });
  });
  ctxEl.addEventListener('keydown', (e) => {
    const bs = $$('button:not([disabled])', ctxEl).filter((b) => b.offsetParent);
    const i = bs.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = bs.length;
      bs[(i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n].focus();
    } else if (e.key === 'ArrowRight' && document.activeElement.closest('.ctx-sub')) {
      document.activeElement.parentElement.classList.add('open');
    }
  });

  function memoryMenu(id, e) {
    const ev = eventById(id);
    if (!ev) return;
    const many = S.multi.size > 1 && S.multi.has(id);
    const evs = many ? selectedEvents() : [ev];
    const anchor = { x: e.clientX, y: e.clientY };
    const items = [];
    if (!many) {
      items.push({ label: 'Open', fn: () => openEventCard(id, anchor) });
      items.push({ label: 'Edit', key: 'double-click', fn: () => openEventForm(ev, {}, anchor) });
      if (ev.start) items.push({ label: 'Zoom in', fn: () => zoomToEvent(ev) });
      items.push({ sep: true });
    }
    if (!evs.every((x) => isCountryLayer(layerById(x.layerId)))) items.push({ label: 'Color', sub: colorChoices(evs) });
    items.push({ label: 'Move to layer', sub: layerChoices(evs) });
    const tc = tagChoices(evs);
    if (tc.length) items.push({ label: 'Tag or person', sub: tc });
    items.push({ label: many ? `Duplicate ${evs.length} memories` : 'Duplicate', fn: () => duplicateMany(evs, anchor) });
    const layerLocked = evs.every((x) => (layerById(x.layerId) || {}).locked);
    if (evs.every(isSheetDay)) items.push({ label: 'Stays on its date', disabled: true, fn: () => {} });
    else if (layerLocked) items.push({ label: 'Locked with its layer', disabled: true, fn: () => {} });
    else if (evs.every((x) => x.locked)) items.push({ label: many ? `Unlock ${evs.length} memories` : 'Unlock position', fn: () => setLocked(evs, false) });
    else items.push({ label: many ? `Lock ${evs.length} memories in place` : 'Lock position', fn: () => setLocked(evs, true) });
    items.push({ sep: true });
    if (!many) items.push({ label: S.multi.has(id) ? 'Remove from selection' : 'Select (Shift + click)', fn: () => toggleMulti(id) });
    else items.push({ label: 'Clear the selection', fn: () => setMulti([]) });
    items.push({ label: many ? `Delete ${evs.length} memories` : 'Delete', danger: true, fn: () => deleteMany(evs) });
    if (!many) {
      S.sel = id;
      requestRender();
    }
    openCtx(items, anchor);
  }
  function laneMenu(layerId, e) {
    const l = layerById(layerId);
    if (!l) return;
    const x = localX(e);
    const anchor = { x: e.clientX, y: e.clientY };
    const items = [];
    if (x >= S.layout.g && !l.folded) items.push({ label: 'Add a memory here', fn: () => openEventForm(null, { layerId, t: tAtX(x) }, anchor) });
    if (x >= S.layout.g && typeof addChapterAt === 'function') items.push({ label: 'Start a chapter here', fn: () => addChapterAt(tAtX(x), anchor) });
    items.push({ label: l.folded ? 'Unfold this layer' : 'Fold this layer', fn: () => toggleFold(l) });
    items.push({ label: l.locked ? 'Unlock this layer' : 'Lock this layer’s memories in place', fn: () => setLayerLock(l, !l.locked) });
    items.push({ label: 'Edit this layer', fn: () => openLayerEditor(l.id, anchor) });
    items.push({ sep: true }, { label: 'Delete this layer', danger: true, fn: () => deleteLayer(l) });
    openCtx(items, anchor);
  }
  // Keyboard: Tab reaches each memory; Enter or Space opens it, the menu key (or Shift+F10) gives its right-click menu.
  const kbAt = (el) => {
    const r = (el.querySelector('.shape') || el).getBoundingClientRect();
    return { clientX: r.left + Math.min(r.width, 40), clientY: r.bottom };
  };
  lanesSvg.addEventListener('keydown', (e) => {
    const monEl = e.target.closest && e.target.closest('[data-dlm]');
    if (monEl && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      zoomToMonth(+monEl.dataset.dlm);
      return;
    }
    const evEl = e.target.closest && e.target.closest('[data-ev]');
    if (!evEl) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const a = kbAt(evEl);
      openEventCard(evEl.dataset.ev, { x: a.clientX, y: a.clientY });
    } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault();
      e.stopPropagation();
      memoryMenu(evEl.dataset.ev, kbAt(evEl));
    } else if (e.key === 'Tab' && S.layout) {
      // Far down a long timeline the next memory may not be drawn yet: draw it, then go to it.
      const L = S.layout;
      const order = [];
      for (const ln of L.lanes) for (const it of ln.items) if (!it.ghost && !(it.o1 < L.g - 4 || it.o0 > L.width + 4)) order.push(it.ev.id);
      const next = order[order.indexOf(evEl.dataset.ev) + (e.shiftKey ? -1 : 1)];
      if (!next || lanesSvg.querySelector(`[data-ev="${CSS.escape(next)}"]`)) return;
      e.preventDefault();
      S.keepEv = next;
      render();
      const el = lanesSvg.querySelector(`[data-ev="${CSS.escape(next)}"]`);
      if (el) el.focus();
    }
  });
  lanesWrap.addEventListener('contextmenu', (e) => {
    if (!S.layout) return;
    const evEl = e.target.closest('[data-ev]');
    if (evEl && !e.clientX && !e.clientY) {
      e.preventDefault();
      return memoryMenu(evEl.dataset.ev, kbAt(evEl));
    }
    const lane = e.target.closest('[data-lane], [data-layer-label]');
    if (!evEl && !lane) return;
    e.preventDefault();
    if (evEl) memoryMenu(evEl.dataset.ev, e);
    else laneMenu(lane.dataset.lane || lane.dataset.layerLabel, e);
  });

  // Locking: a locked memory (or every memory on a locked layer) can't be dragged to a new place or time.
  function setLocked(evs, on) {
    evs.forEach((x) => (x.locked = on));
    commit(`${on ? 'Lock' : 'Unlock'} ${whatOf(evs)}`);
    toast(on ? `${evs.length === 1 ? 'Locked' : `Locked ${evs.length} memories`} — ${evs.length === 1 ? 'it stays' : 'they stay'} where ${evs.length === 1 ? 'it is' : 'they are'}` : `Unlocked ${whatOf(evs)}`);
  }
  function setLayerLock(l, on) {
    l.locked = on;
    commit(`${on ? 'Lock' : 'Unlock'} the “${l.name}” layer`);
    toast(on ? `Every memory on “${l.name}” is locked in place` : `Memories on “${l.name}” can be moved again`);
  }

  function deleteEvent(id) {
    const ev = eventById(id);
    if (!ev) return;
    S.popOnClose = null;
    S.data.events = S.data.events.filter((e) => e.id !== id);
    S.multi.delete(id);
    closePopover();
    commit(`Delete “${shortName(ev.title)}”`);
    toast(`Deleted “${ev.title}”`, { label: 'Undo', fn: undo });
  }

  function zoomToEvent(ev) {
    const ex = extent(ev);
    if (ex.period) {
      const pad = (ex.b - ex.a) * 0.25 + 30 * DAY;
      animateTo({ start: ex.a - pad, end: ex.b + pad });
    } else {
      animateTo({ start: ex.mid - YEAR, end: ex.mid + YEAR });
    }
  }

  // still: asked again once the glide ends; false leaves the card closed (its caller moved on meanwhile).
  // card: false only brings it into view.
  async function focusEvent(id, still = null, { card = true } = {}) {
    const ev = eventById(id);
    if (!ev) return;
    closePopover();
    searchResults.hidden = true;
    if (!ev.start) {
      openEventForm(ev, {}, null);
      return;
    }
    const lay = layerById(ev.layerId);
    if (lay && lay.hidden) {
      lay.hidden = false;
      commit(`Show the “${lay.name}” layer`);
    }
    const ex = extent(ev);
    const span = S.view.end - S.view.start;
    let target;
    if (ex.b - ex.a < span * 0.7) {
      const c = (ex.a + ex.b) / 2;
      target = { start: c - span / 2, end: c + span / 2 };
    } else {
      const pad = (ex.b - ex.a) * 0.2;
      target = { start: ex.a - pad, end: ex.b + pad };
    }
    if (!(await animateTo(target))) return; // you scrolled or zoomed away meanwhile
    if (still && !still()) return;
    S.keepEv = id;
    render();
    const el = evMark(id, ' .shape');
    if (!el) return;
    const wr = lanesWrap.getBoundingClientRect();
    let r = el.getBoundingClientRect();
    if (r.top < wr.top || r.bottom > wr.bottom) {
      lanesWrap.scrollTop += r.top - wr.top - wr.height / 3;
      r = el.getBoundingClientRect();
    }
    if (!card) return;
    openEventCard(id, { x: clamp(r.left + Math.min(r.width, 40), wr.left + S.layout.g, wr.right - 30), y: r.bottom });
  }

  // ═══════════════════════════════════════════════════════════ play my life
  // A full-screen slideshow through your memories in order: big photos, the date, your age, notes.
  const playerEl = $('#player');
  let PL = { speed: 1 }; // the speed you chose is kept between plays
  const PL_SPEEDS = [['Slow', 1.6], ['Normal', 1], ['Fast', 0.55]];
  // Is a memory in a scope (Your map's and Play's list: a chapter, a highlight, a layer)? As playList picks them.
  function inScope(ev, sc) {
    const l = layerById(ev.layerId);
    if (!ev.start || !l || l.hidden) return false;
    const c = sc.chapter && chapterById(sc.chapter);
    if (c && !overlaps(ev, chapterExtent(c))) return false;
    if (sc.filter && !filterHit(ev, sc.filter)) return false;
    return !sc.layer || ev.layerId === sc.layer;
  }
  function playList(sc) {
    let evs = S.data.events.filter((e) => e.start && layerById(e.layerId) && !layerById(e.layerId).hidden);
    if (sc.chapter) {
      const c = chapterById(sc.chapter);
      if (c) evs = evs.filter((e) => overlaps(e, chapterExtent(c)));
    }
    if (sc.filter) {
      const f = sc.filter;
      // On this day's memories as the timeline has them now (an edit, or a change from another window).
      if (f.type === 'otd' && f.ids && f.stamp !== otdIndex().key) {
        f.ids = otdFor(f.id, f.today || O.today || todayFileStamp()).ids;
        f.stamp = otdIndex().key;
      }
      evs = evs.filter((e) => filterHit(e, f));
    }
    if (sc.layer) evs = evs.filter((e) => e.layerId === sc.layer);
    return evs.sort((a, b) => dStart(a.start) - dStart(b.start) || extent(a).b - extent(b).b);
  }
  function playLife(sc = {}) {
    const list = playList(sc);
    if (!list.length) return toast('There are no memories to play there yet.');
    closePopover();
    hideCtx();
    if (!modal.hidden) closeModal();
    // Where the timeline was before Play, so closing it goes back there (kept when the scope changes).
    const back = !playerEl.hidden && PL.back ? PL.back : { ...S.view };
    PL = { sc, list, i: 0, photo: 0, playing: true, speed: PL.speed || 1, timer: 0, back };
    playerEl.hidden = false;
    document.body.classList.add('playing');
    drawPlayerFrame();
    showSlide(0);
  }
  function closePlayer() {
    if (!PL || playerEl.hidden) return;
    clearTimeout(PL.timer);
    playerEl.hidden = true;
    playerEl.innerHTML = '';
    document.body.classList.remove('playing');
    const back = PL.back;
    PL = { speed: PL.speed };
    // Back to the view you had before Play, with nothing opened on it.
    if (back && Number.isFinite(back.start) && Number.isFinite(back.end)) animateTo(back);
  }
  function drawPlayerFrame() {
    if (PL.sc && PL.sc.filter && PL.sc.filter.type === 'otd') PL.otdSc = PL.sc; // kept while you switch scopes
    const scopes = [{ label: 'Your whole life', sc: {} }]
      .concat(PL.otdSc ? [{ label: `On this day: ${otdDateLabel(PL.otdSc.filter.id, '')}`, sc: PL.otdSc }] : [])
      .concat(sortedChapters().map((c) => ({ label: `Chapter: ${c.name}`, sc: { chapter: c.id } })))
      .concat(peopleWithMemories().map((p) => ({ label: `With ${p.name}`, sc: { filter: { type: 'person', id: p.id } } })))
      .concat(S.data.layers.filter((l) => !l.hidden).map((l) => ({ label: `Layer: ${l.name}`, sc: { layer: l.id } })));
    const cur = JSON.stringify(PL.sc);
    playerEl.innerHTML = `<div class="pl-bg"></div><div class="pl-slides"></div>
      <div class="pl-top">
        <select class="pl-scope" aria-label="What to play">${scopes.map((s, i) => `<option value="${i}"${JSON.stringify(s.sc) === cur ? ' selected' : ''}>${esc(s.label)}</option>`).join('')}</select>
        <span class="sp"></span>
        <div class="pl-speed" role="group" aria-label="Speed">${PL_SPEEDS.map(([n, v]) => `<button type="button" data-speed="${v}" class="${v === PL.speed ? 'on' : ''}">${n}</button>`).join('')}</div>
        <button type="button" class="pl-btn" data-pl="close" title="Close (Esc)" aria-label="Close">×</button>
      </div>
      <div class="pl-bottom">
        <div class="pl-controls">
          <button type="button" class="pl-btn" data-pl="prev" title="Previous (←)" aria-label="Previous">‹</button>
          <button type="button" class="pl-btn big" data-pl="toggle" title="Pause / play (Space)" aria-label="Pause"></button>
          <button type="button" class="pl-btn" data-pl="next" title="Next (→)" aria-label="Next">›</button>
          <span class="pl-count"></span>
        </div>
        <div class="pl-track" title="Jump to a memory"><div class="pl-track-in"></div></div>
      </div>`;
    PL.scopes = scopes;
    // The little timeline at the bottom: chapters, every memory, and where you are.
    const evs = PL.list;
    const a = Math.min(...evs.map((e) => extent(e).a));
    const b = Math.max(...evs.map((e) => Math.min(extent(e).b, Math.max(Date.now(), extent(e).a + DAY))));
    const span = Math.max(b - a, DAY);
    PL.range = { a, span };
    const pct = (t) => `${clamp(((t - a) / span) * 100, 0, 100).toFixed(3)}%`;
    const track = $('.pl-track-in', playerEl);
    track.innerHTML =
      S.data.chapters.map((c) => {
        const r = chapterExtent(c);
        if (r.b < a || r.a > b) return '';
        return `<i class="pl-ch" style="left:${pct(r.a)};right:calc(100% - ${pct(r.b)});background:${c.color}" title="${esc(c.name)}"></i>`;
      }).join('') +
      evs.map((e, i) => `<b class="pl-dot" data-i="${i}" style="left:${pct(extent(e).a)};background:${evColor(e)}"></b>`).join('') +
      '<span class="pl-here"></span><span class="pl-years"></span>';
    $('.pl-years', track).innerHTML = `<em style="left:0">${new Date(a).getUTCFullYear()}</em><em style="right:0">${new Date(b - DAY).getUTCFullYear()}</em>`;
  }
  function slideMarkup(ev, photoIdx) {
    const pics = ev.photos || [];
    const cov = coverOf(ev);
    const order = cov ? [cov, ...pics.filter((p) => p.id !== cov.id)] : pics;
    const p = order[photoIdx] || null;
    const layer = layerById(ev.layerId);
    const ex = extent(ev);
    const age = ageAt(ex.a);
    const chs = S.data.chapters.filter((c) => {
      const r = chapterExtent(c);
      return ex.a >= r.a && ex.a < r.b;
    });
    const who = peopleOf(ev);
    const notes = ev.notes.length > 420 ? `${ev.notes.slice(0, 400).trimEnd()}…` : ev.notes;
    const year = new Date(ex.a).getUTCFullYear();
    const color = evColor(ev);
    return `<div class="pl-slide${p ? ' has-photo' : ''}" style="--c:${color}">
      ${p ? `<div class="pl-photo"><img src="${photoUrl(p.file)}" alt="" class="kb${photoIdx % 2 ? ' kb2' : ''}"></div>` : `<div class="pl-noimg"><span>${esc(layer && layer.icon ? layer.icon : '✦')}</span></div>`}
      <div class="pl-text">
        <div class="pl-year">${year}</div>
        <div class="pl-when">${esc(whenText(ev))}${age != null && age >= 0 ? ` · ${age === 0 ? 'the year you were born' : `you were ${age}`}` : ''}</div>
        <h1>${esc(ev.title)}</h1>
        <div class="pl-tags">
          ${layer ? `<span>${layerMark(layer, 'lmark sm')}${esc(layer.name)}</span>` : ''}
          ${chs.map((c) => `<span><i style="background:${c.color}"></i>${esc(c.name)}</span>`).join('')}
          ${ev.place ? `<span>⌖ ${esc(ev.place.name)}</span>` : ''}
          ${who.length ? `<span>with ${esc(who.map((x) => x.name).join(', '))}</span>` : ''}
        </div>
        ${notes ? `<p class="pl-notes">${esc(notes)}</p>` : ''}
        ${order.length > 1 ? `<div class="pl-pics">${order.map((_, k) => `<i class="${k === photoIdx ? 'on' : ''}"></i>`).join('')}</div>` : ''}
      </div>
    </div>`;
  }
  // How long a slide stays: longer with notes, a little for each extra photo.
  function slideMs(ev) {
    const base = 4200 + Math.min(4000, (ev.notes || '').length * 18);
    return base * PL.speed;
  }
  function showSlide(i, photoIdx = 0) {
    if (!PL || !PL.list) return;
    clearTimeout(PL.timer);
    PL.i = clamp(i, 0, PL.list.length - 1);
    PL.photo = photoIdx;
    const ev = PL.list[PL.i];
    const box = $('.pl-slides', playerEl);
    const old = $$('.pl-slide', box);
    box.insertAdjacentHTML('beforeend', slideMarkup(ev, photoIdx));
    const fresh = box.lastElementChild;
    requestAnimationFrame(() => fresh.classList.add('in'));
    old.forEach((el) => {
      el.classList.remove('in');
      setTimeout(() => el.remove(), 700);
    });
    const cov = coverOf(ev);
    const pics = cov ? [cov, ...ev.photos.filter((p) => p.id !== cov.id)] : ev.photos;
    const bg = pics[photoIdx] || cov;
    $('.pl-bg', playerEl).style.cssText = bg ? `background-image:url("${photoUrl(bg.thumb)}")` : `background:radial-gradient(circle at 30% 30%, ${evColor(ev)}55, transparent 60%)`;
    $('.pl-count', playerEl).textContent = `${PL.i + 1} of ${PL.list.length}`;
    const here = $('.pl-here', playerEl);
    here.style.left = `${clamp(((extent(ev).a - PL.range.a) / PL.range.span) * 100, 0, 100)}%`;
    $$('.pl-dot', playerEl).forEach((d) => d.classList.toggle('on', Number(d.dataset.i) === PL.i));
    // Load the next picture ahead of time.
    const nx = PL.list[PL.i + 1];
    const ncov = nx && coverOf(nx);
    if (ncov) new Image().src = photoUrl(ncov.file);
    if (pics[photoIdx + 1]) new Image().src = photoUrl(pics[photoIdx + 1].file);
    PL.pics = pics.length;
    syncPlayButton();
    if (PL.playing) schedule();
  }
  function schedule() {
    clearTimeout(PL.timer);
    const ev = PL.list[PL.i];
    const ms = PL.photo === 0 ? slideMs(ev) : 3200 * PL.speed;
    PL.timer = setTimeout(advance, ms);
  }
  function advance() {
    if (!PL || !PL.list) return;
    if (PL.photo + 1 < PL.pics && PL.photo < 5) return showSlide(PL.i, PL.photo + 1);
    if (PL.i + 1 < PL.list.length) return showSlide(PL.i + 1);
    PL.playing = false;
    syncPlayButton();
    const box = $('.pl-slides', playerEl);
    box.insertAdjacentHTML('beforeend', `<div class="pl-slide pl-end"><div class="pl-text"><div class="pl-year">${new Date().getFullYear()}</div><h1>To be continued…</h1><p class="pl-notes">${plural(PL.list.length, 'memory', 'memories')} so far. Every one you add makes the story longer.</p><div class="pl-end-actions"><button type="button" class="btn primary" data-pl="replay">Play again</button><button type="button" class="btn" data-pl="close">Back to the timeline</button></div></div></div>`);
    const end = box.lastElementChild;
    requestAnimationFrame(() => end.classList.add('in'));
    $$('.pl-slide:not(.pl-end)', box).forEach((el) => {
      el.classList.remove('in');
      setTimeout(() => el.remove(), 700);
    });
  }
  function syncPlayButton() {
    const b = $('[data-pl="toggle"]', playerEl);
    if (!b) return;
    b.textContent = PL.playing ? '❚❚' : '▶';
    b.setAttribute('aria-label', PL.playing ? 'Pause' : 'Play');
    playerEl.classList.toggle('paused', !PL.playing);
  }
  function togglePlay() {
    PL.playing = !PL.playing;
    if (PL.playing) {
      if ($('.pl-end', playerEl)) return showSlide(0);
      schedule();
    } else clearTimeout(PL.timer);
    syncPlayButton();
  }
  playerEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pl]');
    if (b) {
      const a = b.dataset.pl;
      if (a === 'close') closePlayer();
      else if (a === 'toggle') togglePlay();
      else if (a === 'next') showSlide(PL.i + 1);
      else if (a === 'prev') showSlide(PL.photo ? PL.i : PL.i - 1);
      else if (a === 'replay') {
        PL.playing = true;
        showSlide(0);
      }
      return;
    }
    const sp = e.target.closest('[data-speed]');
    if (sp) {
      PL.speed = Number(sp.dataset.speed);
      $$('[data-speed]', playerEl).forEach((x) => x.classList.toggle('on', x === sp));
      if (PL.playing) schedule();
      return;
    }
    const track = e.target.closest('.pl-track');
    if (track) {
      const dot = e.target.closest('[data-i]');
      if (dot) return showSlide(Number(dot.dataset.i));
      const r = track.getBoundingClientRect();
      const t = PL.range.a + ((e.clientX - r.left) / r.width) * PL.range.span;
      let best = 0;
      PL.list.forEach((ev, i) => {
        if (Math.abs(extent(ev).a - t) < Math.abs(extent(PL.list[best]).a - t)) best = i;
      });
      showSlide(best);
    }
  });
  playerEl.addEventListener('change', (e) => {
    if (!e.target.matches('.pl-scope')) return;
    const s = PL.scopes[Number(e.target.value)];
    if (!s) return;
    const list = playList(s.sc);
    if (!list.length) {
      toast('There are no memories to play there yet.');
      e.target.value = String(PL.scopes.findIndex((x) => JSON.stringify(x.sc) === JSON.stringify(PL.sc)));
      return;
    }
    Object.assign(PL, { sc: s.sc, list, playing: true });
    drawPlayerFrame();
    showSlide(0);
    const scopeEl = playerEl.querySelector('.pl-scope'); // the list was redrawn: keep keyboard focus on the new one (Esc still leaves Play)
    if (scopeEl) scopeEl.focus();
  });
  // The controls fade away while you watch, and come back when you move the mouse.
  let plIdle = 0;
  playerEl.addEventListener('pointermove', () => {
    playerEl.classList.remove('idle');
    clearTimeout(plIdle);
    plIdle = setTimeout(() => playerEl.classList.add('idle'), 2600);
  });

  // ═══════════════════════════════════════════════════════════ life in numbers
  const fmtInt = (n) => Math.round(n).toLocaleString();
  function lengthText(ms) {
    const y = ms / YEAR;
    if (y >= 1.5) return `${Math.round(y)} years`;
    if (y >= 0.95) return '1 year';
    const mo = Math.round(ms / MONTH);
    if (mo >= 1) return plural(mo, 'month', 'months');
    return plural(Math.max(1, Math.round(ms / DAY)), 'day', 'days');
  }
  function openStats() {
    const now = Date.now();
    const bm = birthMs();
    const placed = S.data.events.filter((e) => e.start);
    const photos = S.data.events.reduce((n, e) => n + e.photos.length, 0);
    const pc = personCounts();
    const people = S.data.people.filter((p) => pc.get(p.id));
    const tiles = [];
    if (bm != null) {
      tiles.push(['Days lived', fmtInt((now - bm) / DAY), `${ageAt(now)} years`]);
      tiles.push(['Weeks lived', fmtInt((now - bm) / (7 * DAY)), `of about ${fmtInt((90 * YEAR) / (7 * DAY))} in 90 years`]);
    }
    tiles.push(['Memories', fmtInt(S.data.events.length), placed.length < S.data.events.length ? `${S.data.events.length - placed.length} still unplaced` : 'all placed in time']);
    tiles.push(['Photos', fmtInt(photos), `in ${plural(S.data.events.filter((e) => e.photos.length).length, 'memory', 'memories')}`]);
    tiles.push(['People', fmtInt(people.length), people.length ? `most often ${people.sort((a, b) => pc.get(b.id) - pc.get(a.id))[0].name}` : 'add them to memories']);
    tiles.push(['Chapters', fmtInt(S.data.chapters.length), S.data.chapters.length ? sortedChapters().map((c) => c.name).slice(0, 2).join(', ') + (S.data.chapters.length > 2 ? '…' : '') : 'name the big stretches']);

    // Where the time went: the longest periods on each layer.
    const lenOf = (e) => {
      const ex = extent(e);
      return Math.min(ex.b, Math.max(now, ex.a + DAY)) - ex.a;
    };
    const layersWithTime = S.data.layers
      .filter((l) => !l.hidden)
      .map((l) => ({ l, ps: S.data.events.filter((e) => e.layerId === l.id && e.start && isPeriod(e)).sort((a, b) => lenOf(b) - lenOf(a)) }))
      .filter((x) => x.ps.length);
    const maxLen = Math.max(DAY, ...layersWithTime.flatMap((x) => x.ps.map(lenOf)));
    const timeHtml = layersWithTime
      .map(({ l, ps }) => {
        const rows = ps
          .slice(0, 5)
          .map((e) => `<div class="st-row" data-ev="${e.id}"><span class="st-name">${esc(e.title)}</span><span class="st-track"><i style="width:${Math.max(1.5, (lenOf(e) / maxLen) * 100).toFixed(2)}%;background:${evColor(e)}"></i></span><span class="st-val">${esc(lengthText(lenOf(e)))}${e.ongoing ? ' so far' : ''}</span></div>`)
          .join('');
        const more = ps.length > 5 ? `<div class="st-more">and ${plural(ps.length - 5, 'other', 'others')}</div>` : '';
        return `<div class="st-layer"><h4>${layerMark(l, 'lmark sm')}${esc(l.name)}</h4>${rows}${more}</div>`;
      })
      .join('');

    // Highlights.
    const hi = [];
    const longest = placed.filter(isPeriod).sort((a, b) => lenOf(b) - lenOf(a))[0];
    if (longest) hi.push(['Longest stretch', longest.title, `${lengthText(lenOf(longest))} · ${whenText(longest)}`, longest.id]);
    const top = people.sort((a, b) => pc.get(b.id) - pc.get(a.id))[0];
    if (top) {
      const sp = personSpan(top.id);
      hi.push(['In the most memories', top.name, `${plural(pc.get(top.id), 'memory', 'memories')}${sp ? ` · ${sp.text}` : ''}`]);
    }
    const byYear = new Map();
    for (const e of placed) {
      const y = parseD(e.start).y;
      byYear.set(y, (byYear.get(y) || 0) + 1);
    }
    const busiest = [...byYear.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
    const birthY = bm != null ? parseD(S.data.settings.birth).y : null;
    const yearAgeText = (y) => (birthY == null ? '' : y < birthY ? ' · before you were born' : y === birthY ? ' · the year you were born' : ` · age ${y - birthY}`);
    if (busiest && busiest[1] > 1) hi.push(['Busiest year', String(busiest[0]), `${plural(busiest[1], 'memory', 'memories')} began then${yearAgeText(busiest[0])}`]);
    const lc = [...S.data.chapters].sort((a, b) => chapterExtent(b).b - chapterExtent(b).a - (chapterExtent(a).b - chapterExtent(a).a))[0];
    if (lc) hi.push(['Longest chapter', lc.name, `${lengthText(chapterExtent(lc).b - chapterExtent(lc).a)} · ${chapterYears(lc)}`]);
    const recent = [...placed].sort((a, b) => extent(b).a - extent(a).a).find((e) => extent(e).a <= now);
    if (recent) hi.push(['Most recent', recent.title, whenText(recent), recent.id]);

    // Memories by decade (one series: no legend; the busiest decade is labeled, the rest are in the tooltip and table).
    const decades = [];
    if (placed.length) {
      const d0 = Math.floor(Math.min(...placed.map((e) => parseD(e.start).y), bm != null ? new Date(bm).getUTCFullYear() : 9999) / 10) * 10;
      const d1 = Math.floor(Math.max(new Date(now).getUTCFullYear(), ...placed.map((e) => parseD(e.start).y)) / 10) * 10;
      for (let d = d0; d <= d1; d += 10) decades.push({ d, n: placed.filter((e) => Math.floor(parseD(e.start).y / 10) * 10 === d).length });
    }
    const dMax = Math.max(1, ...decades.map((x) => x.n));
    const peak = decades.reduce((a, b) => (b.n > a.n ? b : a), decades[0] || { n: 0 });
    const ageOfDecade = (d) => {
      if (bm == null) return '';
      const a1 = Math.max(0, ageAt(Date.UTC(d, 0, 1)));
      const a2 = ageAt(Date.UTC(d + 9, 11, 31));
      return a2 < 0 ? 'before you were born' : `age ${a1}–${a2}`;
    };
    const decHtml = decades
      .map((x) => `<div class="st-col" data-tip="${esc(`${x.d}s · ${plural(x.n, 'memory', 'memories')}${ageOfDecade(x.d) ? ` · ${ageOfDecade(x.d)}` : ''}`)}"><span class="st-cap">${x === peak && x.n ? x.n : ''}</span><i style="height:calc((100% - 22px) * ${(x.n / dMax).toFixed(3)})"></i><b>${x.d}s</b><small>${esc(ageOfDecade(x.d).replace('before you were born', '—'))}</small></div>`)
      .join('');
    const decTable = `<table class="sr-only"><caption>Memories by decade</caption><tr><th>Decade</th><th>Memories</th></tr>${decades.map((x) => `<tr><td>${x.d}s</td><td>${x.n}</td></tr>`).join('')}</table>`;

    const weekLayers = S.data.layers.filter((l) => !l.hidden && S.data.events.some((e) => e.layerId === l.id && e.start && isPeriod(e)));
    const by = S.data.chapters.length ? 'chapters' : (weekLayers[0] && weekLayers[0].id) || 'chapters';
    openModal(
      `<div class="stats">
        <div class="snap-head"><h2>Your life in numbers</h2><span class="sp"></span><button type="button" class="x" data-close aria-label="Close">×</button></div>
        <div class="st-tiles">${tiles.map(([k, v, s]) => `<div class="st-tile"><span>${esc(k)}</span><b>${esc(v)}</b><small>${esc(s)}</small></div>`).join('')}</div>
        ${hi.length ? `<div class="st-hi">${hi.map(([k, v, s, id]) => `<div class="st-hl"${id ? ` data-ev="${id}" role="button" tabindex="0"` : ''}><span>${esc(k)}</span><b>${esc(v)}</b><small>${esc(s)}</small></div>`).join('')}</div>` : ''}
        <section class="st-sec"><h3>Your life in weeks</h3>
          ${bm == null ? '<p class="hint">Add your birthday in <b>Settings</b> to see every week of your life as a little square.</p><button type="button" class="btn small" data-settings>Open Settings</button>' : `<p class="hint">Every square is one week, and every column one year of your life. Filled squares are the weeks you’ve lived; hover one to see what was going on.</p>
          <div class="st-weeks-head"><label class="field inline"><span>Color the weeks by</span><select data-weeks-by>${S.data.chapters.length ? `<option value="chapters"${by === 'chapters' ? ' selected' : ''}>Chapters</option>` : ''}${weekLayers.map((l) => `<option value="${l.id}"${by === l.id ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label></div>
          <div class="st-weeks"></div><div class="st-legend"></div>`}
        </section>
        ${timeHtml ? `<section class="st-sec"><h3>Where the time went</h3><div class="st-time">${timeHtml}</div></section>` : ''}
        ${decades.length ? `<section class="st-sec"><h3>Memories by decade</h3><div class="st-decades">${decHtml}</div>${decTable}</section>` : ''}
      </div>`,
      { wide: true }
    );
    const root = $('.stats', modalCard);
    const sb = $('[data-settings]', root);
    if (sb) sb.addEventListener('click', () => openSettings('you'));
    root.addEventListener('click', (e) => {
      const r = e.target.closest('[data-ev]');
      if (r) {
        closeModal();
        focusEvent(r.dataset.ev);
      }
    });
    root.addEventListener('pointermove', (e) => {
      const c = e.target.closest('[data-tip]');
      const r = e.target.closest('.st-row');
      if (c) tipText(c.dataset.tip, e);
      else if (r) {
        const ev = eventById(r.dataset.ev);
        if (ev) tipText(`${ev.title} · ${whenText(ev)} · ${lengthText(lenOf(ev))} · click to see it`, e);
      } else if (!e.target.closest('.st-weeks svg')) hideTooltip();
    });
    root.addEventListener('pointerleave', hideTooltip);
    if (bm != null) {
      const draw = (key) => drawWeeks($('.st-weeks', root), $('.st-legend', root), key);
      draw(by);
      $('[data-weeks-by]', root).addEventListener('change', (e) => draw(e.target.value));
    }
  }
  // A plain text tooltip for charts.
  function tipText(text, e) {
    if (tip.dataset.id !== `t:${text}`) {
      tip.innerHTML = text.split(' · ').map((s, i) => (i ? `<span>${esc(s)}</span>` : `<b>${esc(s)}</b>`)).join('');
      tip.dataset.id = `t:${text}`;
    }
    tip.hidden = false;
    const r = tip.getBoundingClientRect();
    tip.style.left = `${clamp(e.clientX + 14, 8, innerWidth - r.width - 8)}px`;
    tip.style.top = `${clamp(e.clientY + 18, 8, innerHeight - r.height - 8)}px`;
  }

  // Your life in weeks: one column per year of your life, 52 squares each.
  function drawWeeks(box, legendEl, key) {
    const bm = birthMs();
    const now = Date.now();
    const age = ageAt(now);
    const years = Math.max(80, Math.ceil((age + 8) / 10) * 10);
    const C = 9;
    const G = 2;
    const L = 26;
    const T = 16;
    const W = L + years * (C + G);
    const H = T + 52 * (C + G);
    const spans =
      key === 'chapters'
        ? S.data.chapters.map((c) => ({ ...chapterExtent(c), color: c.color, name: c.name }))
        : S.data.events
            .filter((e) => e.layerId === key && e.start && isPeriod(e))
            .map((e) => ({ ...extent(e), color: evColor(e), name: e.title, id: e.id }));
    spans.sort((a, b) => a.a - b.a);
    // Give each memory its own colour, so three countries in one blue layer stay tellable apart.
    const taken = new Set();
    for (const sp of spans) {
      let c = sp.color;
      if (key !== 'chapters' && taken.has(c.toLowerCase())) c = SWATCHES.find((h) => !taken.has(h.toLowerCase())) || c;
      taken.add(c.toLowerCase());
      sp.shade = c;
    }
    const weekStart = (y, w) => {
      const p = parseD(S.data.settings.birth);
      return Date.UTC(p.y + y, (p.m || 1) - 1, (p.d || 1) + w * 7);
    };
    const used = new Map();
    const cells = [];
    for (let y = 0; y < years; y++) {
      for (let w = 0; w < 52; w++) {
        const t = weekStart(y, w);
        const mid = t + 3.5 * DAY;
        const x = L + y * (C + G);
        const yy = T + w * (C + G);
        if (t > now) {
          cells.push(`<rect x="${x}" y="${yy}" width="${C}" height="${C}" rx="2" class="wk-future"/>`);
          continue;
        }
        let s = null;
        for (const sp of spans) if (sp.a <= mid && sp.b > mid) s = sp; // the latest one to start wins
        if (s) used.set(s.name + s.shade, s);
        const cur = mid > now - 7 * DAY;
        const cls = [s ? '' : 'wk-past', cur ? 'wk-now' : ''].filter(Boolean).join(' ');
        cells.push(`<rect x="${x}" y="${yy}" width="${C}" height="${C}" rx="2"${s ? ` fill="${s.shade}"` : ''}${cls ? ` class="${cls}"` : ''}/>`);
      }
    }
    const labels = [];
    for (let y = 0; y < years; y += 10) labels.push(`<text x="${L + y * (C + G)}" y="10" class="wk-lbl">${y}</text>`);
    labels.push(`<text x="0" y="${T + 7}" class="wk-lbl">wk 1</text><text x="0" y="${T + 51 * (C + G) + 7}" class="wk-lbl">52</text>`);
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Your life in weeks">${labels.join('')}${cells.join('')}</svg>`;
    const items = [...used.values()].sort((a, b) => a.a - b.a);
    legendEl.innerHTML = items.length
      ? items.map((s) => `<span><i style="background:${s.shade}"></i>${esc(s.name)}</span>`).join('') + '<span><i class="wk-past-key"></i>Nothing recorded</span><span><i class="wk-future-key"></i>Still to come</span>'
      : '<span class="hint">Nothing to color by yet — add periods of time to this layer.</span>';
    const svg = $('svg', box);
    svg.addEventListener('pointermove', (e) => {
      const r = svg.getBoundingClientRect();
      const sx = ((e.clientX - r.left) / r.width) * W;
      const sy = ((e.clientY - r.top) / r.height) * H;
      const y = Math.floor((sx - L) / (C + G));
      const w = Math.floor((sy - T) / (C + G));
      if (y < 0 || y >= years || w < 0 || w >= 52) return hideTooltip();
      const t = weekStart(y, w);
      const mid = t + 3.5 * DAY;
      const going = S.data.events
        .filter((ev) => ev.start && extent(ev).a < t + 7 * DAY && extent(ev).b > t)
        .sort((a, b) => Number(isPeriod(a)) - Number(isPeriod(b)))
        .slice(0, 4)
        .map((ev) => ev.title);
      const ch = S.data.chapters.filter((c) => chapterExtent(c).a <= mid && chapterExtent(c).b > mid).map((c) => c.name);
      const parts = [`Week of ${fmtD(msToD(t, 'd'))}`, `age ${y}, week ${w + 1}`];
      if (t > now) parts.push('still to come');
      else {
        if (ch.length) parts.push(ch.join(', '));
        parts.push(...(going.length ? going : ['no memories here yet']));
      }
      tipText(parts.join(' · '), e);
    });
    svg.addEventListener('pointerleave', hideTooltip);
  }

  // ═══════════════════════════════════════════════════════════ on this day
  // What happened on this calendar day in earlier years (Direction B, "side by side"): a reading panel
  // docked on the right in the day sheet's place, the timeline narrowed beside it with everything but
  // that day's memories faded. Read-only: it never commits, saves or adds an Undo step.
  // What matches a day: a full-day moment (or imported day) on it; a span whose full-day start or end
  // is that day; every day of a span of 14 days or fewer; a chapter's full-day start or end. Chapters,
  // longer periods and countries that certainly covered the day add one quiet line per year. Never:
  // year- or month-only dates, a span's fuzzy edge, the "now" of something still going on, this year
  // (so never a future day), or a hidden layer. On 28 February of a non-leap year, 29 February shows too.
  // The day on show is always a month-day of this year: stepping wraps round, and no year is shown.
  const otdEl = $('#otdPanel');
  const O = { open: false, cur: '', today: '', res: null, more: new Set(), back: null, opener: null, stamp: '', prevFilter: null, claim: false };
  const otdLive = $('#otdLive');
  const OTD_SHORT = 14; // a span this many days or shorter shows on each of its days
  const OTD_PER_YEAR = 6; // then "Show N more"
  const OTD_PLAY = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.5 4.6v10.8L15.4 10z"/></svg>';
  const isLeapYear = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const otdDay = (s) => {
    const p = parseD(s);
    return p && p.m && p.d ? buildD(p.y, p.m, p.d) : '';
  };
  // The same month-day in today's year (‹ › wrap round the year, so the header never needs a year);
  // 29 February becomes 28 February in a year without one (where it shows too).
  const otdNorm = (d, today) => {
    const y = today.slice(0, 4);
    return d.slice(4) === '-02-29' && !isLeapYear(+y) ? `${y}-02-28` : `${y}${d.slice(4)}`;
  };
  // "13 December", with the year when it isn't this year's.
  function otdDateLabel(date, today) {
    const p = parseD(date);
    return `${p.d} ${MONTHS_LONG[p.m - 1]}${today && date.slice(0, 4) !== today.slice(0, 4) ? ` ${p.y}` : ''}`;
  }
  let otdCache = { key: '', data: null, map: null, ctx: null };
  // One pass over the timeline: month-day ("12-13") → what is dated that day; plus the chapters and
  // periods that can give a year its context line. Kept until the timeline changes.
  const otdKey = () => `${S.data.updatedAt || ''}|${S.data.events.length}|${S.data.chapters.length}|${S.data.layers.map((l) => `${l.id}${l.hidden ? '-' : '+'}`).join(',')}`;
  function otdIndex() {
    const key = otdKey();
    if (otdCache.data === S.data && otdCache.key === key) return otdCache;
    // A drag moves a memory's dates in place before it saves (or Esc puts them back without a save):
    // never keep an index built from them.
    if (S.evDrag && otdCache.data === S.data) return otdCache;
    const map = new Map();
    const ctx = [];
    const add = (date, x) => {
      const md = date.slice(5);
      let a = map.get(md);
      if (!a) map.set(md, (a = []));
      a.push({ ...x, date });
    };
    for (const ev of S.data.events) {
      const lay = ev.start && layerById(ev.layerId);
      if (!lay || lay.hidden) continue;
      const s = otdDay(ev.start);
      if (!isPeriod(ev)) {
        if (s) add(s, { ev, how: 'day' });
        continue;
      }
      const e = ev.ongoing ? '' : otdDay(ev.end);
      if (s && e) {
        const a = dStart(s);
        const n = Math.round((dStart(e) - a) / DAY) + 1;
        if (n >= 1 && n <= OTD_SHORT) {
          for (let i = 0; i < n; i++) add(msToD(a + i * DAY, 'd'), n === 1 ? { ev, how: 'day' } : { ev, how: i === 0 ? 'began' : i === n - 1 ? 'ended' : 'during', k: i + 1, n });
          continue;
        }
      }
      if (s) add(s, { ev, how: 'began' });
      if (e && e !== s) add(e, { ev, how: 'ended' });
      otdCtx(ctx, ev, ev.title, isCountryLayer(lay) ? 1 : 2);
    }
    for (const c of S.data.chapters) {
      if (!parseD(c.start)) continue;
      const s = otdDay(c.start);
      const e = c.ongoing ? '' : otdDay(c.end);
      if (s) add(s, { ch: c, how: 'began' });
      if (e && e !== s) add(e, { ch: c, how: 'ended' });
      otdCtx(ctx, c, c.name, 0);
    }
    otdCache = { key, data: S.data, map, ctx };
    return otdCache;
  }
  // A context item with its bounds worked out once: its latest possible start (lo) and earliest
  // possible end (hi; Infinity while it is still going on).
  function otdCtx(ctx, o, name, rank) {
    if (!parseD(o.start)) return;
    const hi = o.ongoing ? Infinity : parseD(o.end) ? dStart(o.end) : null;
    if (hi == null) return;
    ctx.push({ o, name, rank, lo: dEnd(o.start) - DAY, hi, from: dStart(o.start) });
  }
  // Did this chapter or period certainly cover day t (its latest possible start is on or before it,
  // its earliest possible end on or after it)? Something still going on covers up to today.
  const coversDay = (c, t, todayMs) => c.lo <= t && t <= Math.min(c.hi, todayMs);
  // What is dated on this month-day in any year, with 29 February on 28 February when this year has
  // no 29 February.
  function otdAll(date, today) {
    const { map } = otdIndex();
    const md = date.slice(5);
    const y = today.slice(0, 4);
    let list = map.get(md) || [];
    if (md === '02-28' && !isLeapYear(+y)) {
      // A trip over 28 and 29 February counts once a year (on the 28th).
      const key = (x) => `${x.ev ? 'e' : 'c'}${(x.ev || x.ch).id}|${x.date.slice(0, 4)}`;
      const seen = new Set(list.map(key));
      list = list.concat((map.get('02-29') || []).filter((x) => !seen.has(key(x))));
    }
    return list;
  }
  // Earlier years only (never this year, so never the future).
  const otdList = (date, today) => otdAll(date, today).filter((x) => x.date.slice(0, 4) < today.slice(0, 4));
  // The memories dated this day this year: they show here from next year.
  const otdThisYear = (date, today) => new Set(otdAll(date, today).filter((x) => x.ev && x.date.slice(0, 4) === today.slice(0, 4)).map((x) => x.ev.id)).size;
  // How many memories (a trip that began and ended on this day in different years is one memory).
  const otdCount = (date, today) => new Set(otdList(date, today).filter((x) => x.ev).map((x) => x.ev.id)).size;
  // "2 memories and 1 chapter in 3 years"; chapters are counted apart from memories.
  function otdCountText(r) {
    const what = [r.count ? plural(r.count, 'memory', 'memories') : '', r.chapters ? plural(r.chapters, 'chapter', 'chapters') : ''].filter(Boolean).join(' and ');
    return what ? `${what} in ${plural(r.years.length, 'year', 'years')}` : '';
  }
  const otdTime = (x) => (x.ev ? String((postsOf(x.ev).map((p) => p.time).filter(Boolean).sort()[0] || '').slice(11)) : '');
  // "Last year", "12 years ago" (only earlier years ever show).
  function otdAgo(y, today) {
    const d = +today.slice(0, 4) - y;
    return d === 1 ? 'Last year' : `${d} years ago`;
  }
  function otdAge(date) {
    const a = ageAt(dStart(date));
    if (a == null) return '';
    if (a < 0) return 'before you were born';
    if (date === otdDay(S.data.settings.birth)) return 'the day you were born';
    return `age ${a}`;
  }
  // The day's results, grouped by year (newest first), each year in time order.
  function otdFor(date, today) {
    const list = otdList(date, today);
    const { ctx } = otdIndex();
    const todayMs = dStart(today);
    const byYear = new Map();
    for (const x of list) {
      const y = +x.date.slice(0, 4);
      let g = byYear.get(y);
      if (!g) byYear.set(y, (g = []));
      g.push(x); // otdList already counts a trip over 28 and 29 February once
    }
    const ids = new Set();
    const chs = new Set();
    const years = [...byYear.keys()].sort((a, b) => b - a).map((y) => {
      const items = byYear.get(y).sort((a, b) => a.date.localeCompare(b.date) || otdTime(a).localeCompare(otdTime(b)) || String((a.ev || a.ch).title || (a.ch || {}).name || '').localeCompare(String((b.ev || b.ch).title || (b.ch || {}).name || '')));
      items.forEach((x) => (x.ev ? ids.add(x.ev.id) : chs.add(x.ch.id)));
      const day = items[0].date;
      const t = dStart(day);
      const own = new Set(items.map((x) => x.ev || x.ch));
      const around = ctx.filter((c) => !own.has(c.o) && coversDay(c, t, todayMs)).sort((a, b) => a.rank - b.rank || b.from - a.from);
      const names = [...new Set(around.map((c) => c.name))];
      return {
        year: y,
        day,
        ago: otdAgo(y, today),
        age: otdAge(day),
        weekday: WEEKDAYS[new Date(t).getUTCDay()],
        context: names.slice(0, 3).join(' · '),
        items,
      };
    });
    return { date, today, years, count: ids.size, chapters: chs.size, ids };
  }
  // The days nearest to this one (within half a year) that have memories: up to two before and two after.
  function otdNearest(date, today) {
    const out = [];
    for (const dir of [-1, 1]) {
      let found = 0;
      for (let i = 1; i <= 183 && found < 2; i++) {
        const d = otdNorm(shiftD(date, dir * i, 'd'), today);
        if (d === date || out.some((x) => x.date === d)) continue; // already counted (29 February shows on the 28th)
        const n = otdCount(d, today);
        if (n) {
          out.push({ date: d, n });
          found++;
        }
      }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }

  // ── The panel
  const otdHow = (x) => {
    if (x.how === 'began') return 'Began this day';
    if (x.how === 'ended') return 'Ended this day';
    if (x.how === 'during') return `day ${x.k} of ${x.n}`;
    return '';
  };
  function otdItemHtml(x, date) {
    const leapNote = x.date.slice(5) !== date.slice(5) ? otdDateLabel(x.date, '') : '';
    if (x.ch) {
      const c = x.ch;
      const meta = ['Chapter', otdHow(x), leapNote].filter(Boolean).join(' · ');
      return `<article class="otd-item" style="--otd-c:${c.color}"><button type="button" class="otd-open" data-otd-ch="${esc(c.id)}"><span class="otd-t" dir="auto">${esc(c.name)}</span><span class="otd-meta">${esc(meta)}</span></button></article>`;
    }
    const ev = x.ev;
    const lay = layerById(ev.layerId);
    const plat = isSheetDay(ev) ? sheetPlatform(ev) : null;
    const posts = postsOf(ev);
    let title = ev.title;
    let note = String(ev.notes || '').trim();
    if (plat) {
      title = sheetDayTitle(ev, plat);
      const first = [...posts].sort((a, b) => String(a.time || '').localeCompare(String(b.time || ''))).find((p) => (p.text || p.title || '').trim());
      note = first ? String(first.text || first.title).trim() : '';
    }
    const who = evPeopleIds(ev).map(personById).filter(Boolean).map((p) => p.name);
    const meta = [lay ? lay.name : '', otdHow(x), leapNote, who.slice(0, 3).join(', ') + (who.length > 3 ? ` and ${who.length - 3} more` : '')].filter(Boolean).join(' · ');
    const photos = ev.photos || [];
    const shown = photos.slice(0, 4);
    const rest = photos.length - shown.length + (ev.videos || []).length;
    const thumbs = shown.length
      ? `<div class="otd-thumbs">${shown.map((p) => `<button type="button" class="otd-th" data-otd-photo="${esc(p.id)}" data-otd-ev="${esc(ev.id)}" aria-label="${esc(p.cap ? `See it large: ${p.cap}` : `See the photo from “${ev.title}” large`)}"><img src="${photoUrl(p.thumb)}" alt="" loading="lazy"></button>`).join('')}${rest > 0 ? `<span class="otd-plus" aria-label="${esc(`${rest} more`)}">+${rest}</span>` : ''}</div>`
      : '';
    const color = evColor(ev);
    return `<article class="otd-item" style="--otd-c:${color}"><button type="button" class="otd-open" data-otd-open="${esc(ev.id)}" title="${esc(plat ? 'Open the day' : 'Show it on the timeline')}"><span class="otd-t" dir="auto">${plat ? plat.svg : ''}<span>${esc(title)}</span></span>${meta ? `<span class="otd-meta">${lay ? layerMark(lay, 'lmark sm') : ''}<span>${esc(meta)}</span></span>` : ''}${note ? `<span class="otd-note" dir="auto">${esc(note)}</span>` : ''}</button>${thumbs}</article>`;
  }
  function otdHtml(r) {
    const { date, today } = r;
    const prev = otdNorm(shiftD(date, -1, 'd'), today);
    const next = otdNorm(shiftD(date, 1, 'd'), today);
    const nEv = r.ids.size;
    const count = otdCountText(r) || 'Nothing from earlier years';
    let body;
    if (r.years.length) {
      body = r.years.map((g) => {
        const all = O.more.has(g.year);
        const items = all ? g.items : g.items.slice(0, OTD_PER_YEAR);
        const left = g.items.length - items.length;
        const ago = [g.ago, g.age].filter(Boolean).join(' · ');
        const agoHtml = [g.ago, g.age].filter(Boolean).map((s) => `<span class="otd-nw">${esc(s)}</span>`).join(' · ');
        return `<section class="otd-year" aria-label="${esc(`${g.year}, ${ago}`)}"><div class="ds-margin otd-margin"><p class="otd-y">${g.year}</p><p class="otd-ago">${agoHtml}</p><p class="otd-wd">${esc(g.weekday)}</p>${g.context ? `<p class="otd-ctx" dir="auto">${esc(g.context)}</p>` : ''}</div><div class="otd-items">${items.map((x) => otdItemHtml(x, date)).join('')}${left ? `<button type="button" class="btn small otd-more" data-otd-more="${g.year}">Show ${left} more</button>` : ''}</div></section>`;
      }).join('');
    } else {
      const near = otdNearest(date, today);
      const label = otdDateLabel(date, '');
      const now = otdThisYear(date, today);
      // What you added this year waits for next year; so does its "Add" button (it would add one more).
      const why = now
        ? `${now === 1 ? 'One memory is' : `${now} memories are`} dated ${esc(label)} this year. ${now === 1 ? 'It' : 'They'} will show here from next year.`
        : 'Only memories with a full date (day, month and year) can show here. A memory dated by its year or month alone has no day to match.';
      body = `<div class="otd-empty"><p class="otd-empty-h">Nothing from earlier years on ${esc(label)}</p>
        <p class="otd-empty-p">${why}</p>
        ${near.length ? `<p class="otd-near-l">Nearest days with memories</p><div class="otd-near">${near.map((x) => `<button type="button" class="btn small" data-otd-go="${x.date}">${esc(otdDateLabel(x.date, today))} · ${plural(x.n, 'memory', 'memories')}</button>`).join('')}</div>` : ''}
        ${now ? '' : `<button type="button" class="btn primary otd-add" data-otd-add>${date === today ? 'Add a memory for today' : `Add a memory on ${esc(label)}`}</button>`}</div>`;
    }
    return `<header class="ds-head otd-head">
        <div class="ds-top otd-top">
          <h2 class="otd-title" id="otdTitle">On this day</h2>
          <div class="otd-nav">
            <button type="button" class="ds-btn" data-otd-step="-1" title="${esc(otdDateLabel(prev, today))} (←)" aria-label="${esc(`The day before: ${otdDateLabel(prev, today)}`)}">${DS_IC.prev}</button>
            <p class="ds-date otd-date">${esc(otdDateLabel(date, today))}</p>
            <button type="button" class="ds-btn" data-otd-step="1" title="${esc(otdDateLabel(next, today))} (→)" aria-label="${esc(`The day after: ${otdDateLabel(next, today)}`)}">${DS_IC.next}</button>
          </div>
          ${date !== today ? '<button type="button" class="btn small" data-otd-today>Today</button>' : ''}
          <span class="sp"></span>
          <button type="button" class="ds-btn ghost" data-otd-close title="Close (Esc)" aria-label="Close On this day">${DS_IC.close}</button>
        </div>
        <div class="ds-subrow"><p class="ds-sub otd-count">${esc(count)}</p>${nEv ? `<button type="button" class="btn small otd-play" data-otd-play title="Play only these memories">${OTD_PLAY}Play these</button>` : ''}</div>
      </header>
      <div class="ds-page otd-page" tabindex="-1">${body}</div>`;
  }
  // The day's highlight, with its ids (so fading a memory is a lookup).
  const otdFilter = () => (O.res && O.res.ids.size ? { type: 'otd', id: O.res.date, ids: O.res.ids, today: O.today, stamp: O.stamp } : null);
  // One highlight at a time: this day's, unless a person, tag or colour was picked while the panel is open.
  function otdTakeHighlight() {
    if (O.claim || !S.filter || S.filter.type === 'otd') S.filter = otdFilter();
    O.claim = false;
  }
  // Draws the day: the list, its count, the faded timeline and the lens bar, all in the same frame.
  function otdShow(date, { focus = null, keepScroll = false } = {}) {
    if (date !== O.cur) O.more = new Set();
    const page0 = $('.otd-page', otdEl);
    const top = keepScroll && page0 ? page0.scrollTop : 0;
    O.cur = date;
    O.res = otdFor(date, O.today);
    O.stamp = otdIndex().key;
    otdEl.innerHTML = otdHtml(O.res);
    otdEl.hidden = false;
    wireOnThisDay();
    $('.otd-page', otdEl).scrollTop = top;
    otdTakeHighlight();
    const live = `${otdDateLabel(date, O.today)}: ${otdCountText(O.res) || 'nothing from earlier years'}`;
    if (otdLive.textContent !== live) otdLive.textContent = live;
    renderLensState(); // only the highlight changed: no recount of colours, people and tags
    renderFilterBar();
    requestRender();
    if (focus) {
      const el = typeof focus === 'string' ? $(focus, otdEl) : null;
      (el && !el.disabled ? el : $('.otd-page', otdEl)).focus({ preventScroll: true });
    }
  }
  // Opens on today (or the day given); never opens by itself.
  function openOnThisDay(date, today) {
    if (T.on) return; // the tour's card would cover it
    today = otdDay(today) || todayFileStamp();
    date = otdNorm(otdDay(date) || today, today);
    if (O.open && O.back && S.sheet) {
      otdBackFromSheet();
      return;
    }
    if (LB.open) closeLibrary({ restoreFocus: false });
    if (PP.open) closePeople({ restoreFocus: false });
    if (PH.open) closePhotos({ restoreFocus: false });
    if (!O.open) O.opener = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    closePopover();
    hideTooltip();
    hideCtx();
    menu.hidden = true;
    if (S.sheet) closeDaySheet({ toOtd: true }); // the keyboard goes to the panel, not back to the timeline
    if (!O.open) {
      O.prevFilter = S.filter && S.filter.type !== 'otd' ? S.filter : null; // given back on close
      O.claim = true;
    }
    O.open = true;
    O.today = today;
    O.back = null;
    otdShow(date, { focus: '.otd-page' });
  }
  function closeOnThisDay({ restoreFocus = true } = {}) {
    if (!O.open) return;
    const had = otdEl.contains(document.activeElement) || document.activeElement === document.body;
    O.open = false;
    O.back = null;
    O.res = null;
    O.cur = '';
    otdEl.hidden = true;
    otdEl.innerHTML = '';
    if (!S.filter || S.filter.type === 'otd') S.filter = O.prevFilter;
    O.prevFilter = null;
    otdLive.textContent = '';
    renderFilterBar(); // first: it drops a highlight whose person, tag or colour has gone
    renderLensBar();
    requestRender();
    if (restoreFocus && had) {
      const back = O.opener && O.opener.isConnected && !otdEl.contains(O.opener) && O.opener.offsetParent !== null ? O.opener : null;
      (back || lanesSvg).focus({ preventScroll: true });
    }
    O.opener = null;
  }
  // The day before or after; the keyboard stays on the same arrow.
  function otdStep(dir) {
    if (!O.open) return;
    otdShow(otdNorm(shiftD(O.cur, dir, 'd'), O.today), { focus: otdEl.contains(document.activeElement) ? `[data-otd-step="${dir}"]` : null });
  }
  // An imported day opens in the day sheet, in this slot, with "‹ On this day" to come back.
  function otdToSheet(id) {
    const ev = eventById(id);
    if (!ev) return;
    const page = $('.otd-page', otdEl);
    stopAnim(); // a glide to a memory clicked just before stops here (its card would close this sheet)
    O.back = { date: O.cur, from: O.cur, more: new Set(O.more), scroll: page ? page.scrollTop : 0, id };
    otdEl.hidden = true;
    openDaySheet(id, { fromOtd: true });
    glideToDay(ev);
  }
  function otdBackFromSheet() {
    const back = O.back;
    if (!O.open || !back) return;
    O.back = null;
    closeDaySheet({ toOtd: true });
    // The years opened with "Show N more" stay open, so the row to come back to is still there
    // (unless midnight moved the panel to another day meanwhile).
    O.cur = back.date;
    O.more = back.date === back.from ? back.more : new Set();
    otdShow(back.date);
    $('.otd-page', otdEl).scrollTop = back.scroll;
    const row = $(`[data-otd-open="${CSS.escape(back.id)}"]`, otdEl);
    (row || $('.otd-page', otdEl)).focus({ preventScroll: true });
  }
  // After any change (an edit, an undo): the panel shows the day as the timeline now has it.
  // Behind a day sheet opened from it, only the day's results (and so the highlight) are worked out again.
  // Behind a day sheet opened from the panel: the day's results, the highlight, the lens bar and a
  // search's count are worked out again; the panel itself is drawn when you go back to it.
  function otdBehindSheet(date) {
    if (date !== O.cur) O.more = new Set();
    O.cur = date;
    O.res = otdFor(date, O.today);
    O.stamp = otdIndex().key;
    otdTakeHighlight();
    renderLensState();
    renderFilterBar();
    requestRender();
  }
  function refreshOnThisDay() {
    if (!O.open) return;
    if (otdIndex().key === O.stamp && otdCache.data === S.data) return;
    if (otdEl.hidden) return otdBehindSheet(O.cur);
    const ae = document.activeElement;
    const sel = ae && otdEl.contains(ae) ? ['data-otd-open', 'data-otd-ch', 'data-otd-step', 'data-otd-more'].map((a) => (ae.hasAttribute(a) ? `[${a}="${CSS.escape(ae.getAttribute(a))}"]` : '')).find(Boolean) || '.otd-page' : null;
    otdShow(O.cur, { focus: sel, keepScroll: true });
  }
  function wireOnThisDay() {
    $$('[data-otd-step]', otdEl).forEach((b) => b.addEventListener('click', () => otdStep(+b.dataset.otdStep)));
    $('[data-otd-close]', otdEl).addEventListener('click', () => closeOnThisDay());
    const today = $('[data-otd-today]', otdEl);
    if (today) today.addEventListener('click', () => otdShow(O.today, { focus: '[data-otd-step="1"]' }));
    const play = $('[data-otd-play]', otdEl);
    if (play) play.addEventListener('click', () => playLife({ filter: otdFilter() }));
    $$('[data-otd-open]', otdEl).forEach((b) => b.addEventListener('click', () => {
      const ev = eventById(b.dataset.otdOpen);
      if (!ev) return;
      if (isSheetDay(ev)) otdToSheet(ev.id);
      else {
        // The timeline glides to it and its card opens; the panel stays. Not if, meanwhile, the panel
        // closed, went to another day or gave its slot to a day sheet.
        const cur = O.cur;
        focusEvent(ev.id, () => O.open && !otdEl.hidden && !S.sheet && O.cur === cur);
      }
    }));
    $$('[data-otd-ch]', otdEl).forEach((b) => b.addEventListener('click', () => {
      const c = chapterById(b.dataset.otdCh);
      if (c) zoomToChapter(c);
    }));
    $$('[data-otd-photo]', otdEl).forEach((b) => b.addEventListener('click', () => {
      const ev = eventById(b.dataset.otdEv);
      if (ev) openLightbox(ev, b.dataset.otdPhoto);
    }));
    $$('[data-otd-more]', otdEl).forEach((b) => b.addEventListener('click', () => {
      const y = +b.dataset.otdMore;
      const n = $$('[data-otd-open], [data-otd-ch]', b.parentElement).length;
      O.more.add(y);
      otdShow(O.cur, { keepScroll: true });
      const sec = $$('.otd-year', otdEl).find((s) => $('.otd-y', s).textContent === String(y));
      const first = sec && $$('[data-otd-open], [data-otd-ch]', sec)[n];
      (first || $('.otd-page', otdEl)).focus({ preventScroll: true });
    }));
    $$('[data-otd-go]', otdEl).forEach((b) => b.addEventListener('click', () => otdShow(b.dataset.otdGo, { focus: '.otd-page' })));
    const add = $('[data-otd-add]', otdEl);
    // A day still to come this year starts the new memory on its date last year (never a future day).
    // 29 February goes to the most recent year that had one.
    if (add) add.addEventListener('click', () => openEventForm(null, { start: otdAddDay(O.cur, O.today) }, null));
  }
  function otdAddDay(cur, today) {
    if (cur <= today) return cur;
    let y = +today.slice(0, 4) - 1;
    if (cur.slice(5) === '02-29') while (!isLeapYear(y)) y--;
    return otdNorm(cur, String(y));
  }
  // The lens-bar button: shown with a count when today has memories (checked again when the date changes).
  // The index is kept until the timeline changes, so counting is a lookup (a rebuild after an edit
  // takes 15-20 ms with 36,000 memories).
  function renderOtdButton() {
    const btn = $('#otdBtn');
    if (!btn) return;
    const today = todayFileStamp();
    const n = otdCount(today, today);
    btn.hidden = !n && !O.open;
    $('#otdCount').textContent = n || '';
    btn.classList.toggle('on', O.open);
    btn.setAttribute('aria-pressed', String(O.open));
    btn.title = n ? `${plural(n, 'memory', 'memories')} from this day in earlier years (T)` : 'On this day (T)';
  }
  let otdLastDay = todayFileStamp();
  const otdDayCheck = () => {
    const d = todayFileStamp();
    if (d === otdLastDay || !S.data) return;
    const was = otdLastDay;
    otdLastDay = d;
    // An open panel moves to the new day too: "today", the Today button and the count stay true.
    if (O.open && O.today === was) {
      const cur = O.cur === was ? d : otdNorm(O.cur, d);
      O.today = d;
      if (O.back) O.back.date = O.back.date === was ? d : otdNorm(O.back.date, d);
      if (!otdEl.hidden) {
        const ae = document.activeElement;
        otdShow(cur, { keepScroll: cur === O.cur, focus: ae && otdEl.contains(ae) ? '.otd-page' : null });
      } else otdBehindSheet(cur);
    }
    renderOtdButton();
  };
  setInterval(otdDayCheck, 60 * 1000);
  window.addEventListener('focus', otdDayCheck);

  // Tests: open the panel on a month-day ("12-13") as if today were the date given, so no check
  // depends on the clock; find() returns what it would show; state() what it shows now.
  window.__allmylifeOnThisDay = {
    open(md, today) {
      today = otdDay(today) || todayFileStamp();
      openOnThisDay(md ? `${today.slice(0, 4)}-${md}` : today, today);
    },
    find(md, today) {
      today = otdDay(today) || todayFileStamp();
      const r = otdFor(otdDay(`${today.slice(0, 4)}-${md}`) || today, today);
      return {
        date: r.date,
        count: r.count,
        chapters: r.chapters,
        years: r.years.map((g) => ({
          year: g.year, ago: g.ago, age: g.age, weekday: g.weekday, context: g.context,
          items: g.items.map((x) => ({ id: (x.ev || x.ch).id, title: x.ev ? x.ev.title : x.ch.name, chapter: !!x.ch, date: x.date, how: otdHow(x) })),
        })),
      };
    },
    state: () => ({
      open: O.open,
      shown: O.open && !otdEl.hidden,
      date: O.cur,
      today: O.today,
      count: O.res ? O.res.count : 0,
      ids: O.res ? [...O.res.ids] : [],
      back: !!O.back,
      filter: S.filter ? `${S.filter.type}:${S.filter.id}` : '',
      filterIds: S.filter && S.filter.ids ? [...S.filter.ids] : [],
    }),
    play: (sc) => playList(sc).map((e) => e.id),
    scope: () => otdFilter(), // what Play these plays
    count: (md, today) => otdCount(`${today.slice(0, 4)}-${md}`, today), // what the lens-bar button counts
    addDay: otdAddDay,
    multi: (ids) => setMulti(ids),
  };

  // ═══════════════════════════════════════════════════════════ scrubber
  // Drag along the date ruler (Direction C, "card on the line", 15 Dec 2026): a line follows the
  // pointer through every layer, and a card beside it shows the age at that moment, the country you
  // lived in (from the Country layer) and one post from then, picked at random from that month.
  // Built only from the timeline, read-only: never commits, saves or adds an Undo step.
  const scrubEl = $('#scrub');
  const scrubLine = $('#scrubLine');
  const scrubKnob = $('#scrubKnob');
  const scrubCard = $('#scrubCard');
  const scrubLive = $('#scrubLive');
  const SC = { open: false, t: 0, seed: 1, shift: 0, html: '', live: '', drag: null, raf: 0, stamp: '', idx: null, opener: null };
  const SCRUB_REACH = 12; // months either side to look for the nearest post
  const SCRUB_TRIP = 92 * DAY; // a country this short is a visit, not where you lived
  const SCRUB_IC = {
    shuffle: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 6h2.6c1.6 0 2.6.7 3.5 2.1l1.8 3.8c.9 1.4 1.9 2.1 3.5 2.1H17M3 14h2.6c1 0 1.8-.3 2.4-.9M12 6.9c.6-.6 1.4-.9 2.4-.9H17M15 4l2 2-2 2M15 12l2 2-2 2"/></svg>',
    play: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 5v10l8-5z"/></svg>',
  };
  const scrubMonthKey = (t) => {
    const d = new Date(t);
    return d.getUTCFullYear() * 12 + d.getUTCMonth();
  };
  const scrubMonth = (k) => `${MONTHS_LONG[k % 12]} ${Math.floor(k / 12)}`;
  const scrubDay = (s) => {
    const p = parseD(s);
    return p && p.d ? `${p.d} ${MONTHS_LONG[p.m - 1]} ${p.y}` : fmtD(s);
  };
  function scrubHash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  // One pass over the memories: posts by month (with a photo or video, words only, and your own
  // memories with photos as a last resort), and the Country layer's memories. Cached until a change.
  function scrubIndex() {
    const hid = S.data.layers.filter((l) => l.hidden).map((l) => l.id).join(',');
    const stamp = `${S.data.updatedAt}|${S.data.events.length}|${hid}`;
    if (SC.idx && SC.stamp === stamp) return SC.idx;
    const months = new Map();
    const bucket = (k) => {
      if (!months.has(k)) months.set(k, { media: [], words: [], own: [] });
      return months.get(k);
    };
    const countries = [];
    for (const ev of S.data.events) {
      if (!parseD(ev.start)) continue;
      const layer = layerById(ev.layerId);
      if (!layer) continue;
      if (isCountryLayer(layer)) {
        const ex = extent(ev);
        countries.push({ ev, a: ex.a, b: ev.ongoing ? Infinity : ex.b });
        continue;
      }
      if (layer.hidden) continue;
      const photoBy = new Map((ev.photos || []).map((p) => [p.id, p]));
      const videoBy = new Map((ev.videos || []).map((v) => [v.id, v]));
      if (isSheetDay(ev)) {
        const b = bucket(scrubMonthKey(dStart(ev.start)));
        const posts = postsOf(ev);
        for (const p of posts) {
          const ph = (p.photos || []).map((id) => photoBy.get(id)).find(Boolean);
          const vi = ph ? null : (p.videos || []).map((id) => videoBy.get(id)).find(Boolean);
          const words = String(p.text || p.title || '').trim();
          const item = { ev, post: p, photo: ph || null, video: vi || null, words, key: `${ev.id}/${p.id}` };
          if (ph || (vi && vi.poster)) b.media.push(item);
          else if (words) b.words.push(item);
        }
        // A photos day (album uploads) has pictures but no posts of its own.
        if (!posts.length) {
          for (const ph of ev.photos || []) b.media.push({ ev, post: null, photo: ph, video: null, words: String(ph.cap || '').trim(), key: `${ev.id}/${ph.id}` });
          for (const vi of ev.videos || []) if (vi.poster) b.media.push({ ev, post: null, photo: null, video: vi, words: '', key: `${ev.id}/${vi.id}` });
        }
        continue;
      }
      // Your own memory with photos, if it happened within a month.
      const ph = (ev.cover && photoBy.get(ev.cover)) || (ev.photos || [])[0];
      if (!ph) continue;
      const p = parseD(ev.start);
      if (!p.m) continue;
      const ex = extent(ev);
      if (ex.b - ex.a > 31 * DAY) continue;
      bucket(scrubMonthKey(ex.a)).own.push({ ev, post: null, photo: ph, video: null, words: ev.title, own: true, key: ev.id });
    }
    SC.idx = { months, countries };
    SC.stamp = stamp;
    return SC.idx;
  }

  // Where you lived at t: the longest Country memory covering it; a shorter one is a visit.
  function scrubCountry(t) {
    const here = scrubIndex().countries.filter((c) => c.a <= t && t < c.b).sort((p, q) => q.b - q.a - (p.b - p.a));
    if (!here.length) return null;
    const home = here[0];
    const visit = here.length > 1 ? here[here.length - 1] : null;
    return { home, visit: visit && visit.b - visit.a < home.b - home.a ? visit : null };
  }

  // One post from t's month (a photo or video first, then words, then your own memories with photos);
  // with none, the nearest month within a year. The pick is random but stays put while you stay in
  // the month, until Another post.
  function scrubPick(t) {
    const { months } = scrubIndex();
    const k0 = scrubMonthKey(t);
    for (let d = 0; d <= SCRUB_REACH; d++) {
      for (const k of d ? [k0 - d, k0 + d] : [k0]) {
        const b = months.get(k);
        if (!b) continue;
        const list = b.media.length ? b.media : b.words.length ? b.words : b.own;
        if (!list.length) continue;
        const i = (scrubHash(`${SC.seed}:${k}`) + SC.shift) % list.length;
        return { item: list[i], i, n: list.length, k, near: d > 0 };
      }
    }
    return null;
  }

  function scrubPlaceHtml(c, visit) {
    const ev = c.ev;
    const cc = flagCc(ev);
    const flag = cc ? `<span class="scrub-flag"><svg viewBox="0 0 24 16" aria-hidden="true">${LLFlags.svg(cc, 24, 16)}</svg></span>` : '';
    const p = parseD(ev.start);
    const since = visit ? whenText(ev) : `since ${p.m ? `${MONTHS[p.m - 1]} ` : ''}${p.y}`;
    return `<p class="scrub-place${visit ? ' visit' : ''}">${flag}<span class="scrub-pl" dir="auto">${visit ? 'Visiting ' : ''}<b>${esc(ev.title)}</b></span><span class="scrub-since">${esc(since)}</span></p>`;
  }

  function scrubPostHtml(pick) {
    if (!pick) return `<p class="scrub-none">Nothing posted within a year of this.</p>`;
    const { item } = pick;
    const ev = item.ev;
    const plat = item.own ? null : sheetPlatform(ev);
    const pic = item.photo ? photoUrl(item.photo.thumb) : item.video && item.video.poster ? photoUrl(item.video.poster) : '';
    const len = item.video ? clipLength(item.video.dur) : '';
    const what = item.own ? `Open “${shortName(ev.title)}”` : `Open ${scrubDay(ev.start)} from ${plat ? plat.name : 'your timeline'}`;
    const media = pic
      ? `<button type="button" class="scrub-media" data-scrub-open aria-label="${esc(what)}"><img src="${pic}" alt="" draggable="false">${item.video ? `<span class="scrub-play">${SCRUB_IC.play}${len ? `<span>${len}</span>` : ''}</span>` : ''}</button>`
      : '';
    const from = item.own ? `<span class="scrub-layer" style="--c:${evColor(ev)}"></span>${esc(layerById(ev.layerId).name)}` : plat ? plat.svg : '';
    const words = item.words ? `<button type="button" class="scrub-words" data-scrub-open${pic ? ' tabindex="-1"' : ` aria-label="${esc(what)}"`} dir="auto">${esc(item.words)}</button>` : '';
    const where = pick.near ? `Nearest: ${scrubMonth(pick.k)}` : `From ${scrubMonth(pick.k)}`;
    const count = pick.n > 1 ? `${pick.i + 1} of ${pick.n} · ${where}` : where;
    const another = pick.n > 1 ? `<button type="button" class="scrub-next" data-scrub-next>${SCRUB_IC.shuffle}Another post</button>` : '';
    return `${media}<p class="scrub-meta">${from}<span>${esc(item.own ? whenText(ev) : scrubDay(ev.start))}</span></p>${words}<div class="scrub-foot">${another}<span class="scrub-count">${esc(count)}</span></div>`;
  }

  function scrubCardHtml(t) {
    const day = msToD(t, 'd');
    const age = ageAt(t);
    const born = birthMs();
    const head =
      born == null
        ? `<p class="scrub-age"><b>${esc(scrubDay(day))}</b></p>`
        : t < born
          ? `<p class="scrub-age"><b class="pre">Before you were born</b></p><p class="scrub-date">${esc(scrubDay(day))}</p>`
          : `<p class="scrub-age"><span>Age</span><b>${age}</b></p><p class="scrub-date">${esc(scrubDay(day))}</p>`;
    const c = scrubCountry(t);
    const place = c ? scrubPlaceHtml(c.home, c.home.b - c.home.a < SCRUB_TRIP) + (c.visit ? scrubPlaceHtml(c.visit, true) : '') : '';
    const pick = scrubPick(t);
    SC.pick = pick;
    SC.live = [born == null || t < born ? '' : `Age ${age}`, scrubDay(day), c ? c.home.ev.title : '', pick && pick.item.words ? pick.item.words.slice(0, 80) : ''].filter(Boolean).join(', ');
    return `<div class="scrub-head">${head}<button type="button" class="scrub-x" data-scrub-close aria-label="Close" title="Close (Esc)">×</button></div>${place}<div class="scrub-post">${scrubPostHtml(pick)}</div>`;
  }

  // The x of t on the timeline, in the timeline's own pixels (null when t is out of view).
  function scrubX(t) {
    const L = S.layout;
    if (!L) return null;
    const x = L.g + ((t - L.range.start) / L.span) * L.plotW;
    return x >= L.g - 0.5 && x <= L.width + 0.5 ? x : null;
  }
  // The last moment you can scrub to: today (your life so far), never before 1800.
  const scrubClamp = (t) => clamp(t, Date.UTC(1800, 0, 1), Math.max(Date.UTC(1800, 0, 1), dEnd(todayFileStamp()) - 1));

  // Draws the line, the knob and the card for SC.t (called after every render while open).
  function placeScrub() {
    if (!SC.open || !S.layout) return;
    const html = scrubCardHtml(SC.t);
    if (html !== SC.html) {
      const keep = scrubCard.contains(document.activeElement) && document.activeElement.hasAttribute('data-scrub-next');
      scrubCard.innerHTML = html;
      SC.html = html;
      if (keep) ($('[data-scrub-next]', scrubCard) || scrubKnob).focus({ preventScroll: true });
    }
    const x = scrubX(SC.t);
    scrubEl.classList.toggle('off', x == null);
    if (x == null) return;
    const tl = timelineEl.getBoundingClientRect();
    const ax = axisWrap.getBoundingClientRect();
    const lw = lanesWrap.getBoundingClientRect();
    const top = ax.top - tl.top;
    scrubLine.style.left = `${Math.round(x) - 1}px`;
    scrubLine.style.top = `${top}px`;
    scrubLine.style.height = `${Math.max(0, lw.top + lanesWrap.clientHeight - ax.top)}px`;
    scrubKnob.style.left = `${Math.round(x)}px`;
    scrubKnob.style.top = `${top + AXIS_H}px`;
    // The card sits under the ruler beside the line, on whichever side has room.
    const cw = scrubCard.offsetWidth || 300;
    const room = tl.width - x - 18;
    const flip = room < cw + 8 && x - 18 - cw >= 8;
    const left = flip ? x - 16 - cw : Math.min(x + 16, tl.width - cw - 8);
    const cTop = top + AXIS_H + 10;
    scrubCard.style.left = `${Math.max(8, Math.round(left))}px`;
    scrubCard.style.top = `${cTop}px`;
    scrubCard.style.maxHeight = `${Math.max(160, tl.height - cTop - 10)}px`;
    scrubCard.classList.toggle('flip', flip);
    scrubKnob.setAttribute('aria-valuenow', String(Math.floor(SC.t / DAY)));
    scrubKnob.setAttribute('aria-valuemax', String(Math.floor(scrubClamp(Infinity) / DAY)));
    scrubKnob.setAttribute('aria-valuetext', SC.live);
  }

  function openScrub(t, { focus = false } = {}) {
    if (!S.layout || T.on) return;
    if (!SC.open) {
      SC.seed = (Math.random() * 1e9) | 0;
      SC.shift = 0;
      SC.opener = document.activeElement;
    }
    SC.open = true;
    SC.t = scrubClamp(t);
    SC.html = '';
    scrubEl.hidden = false;
    hideTooltip();
    placeScrub();
    if (focus) scrubKnob.focus({ preventScroll: true });
  }
  function closeScrub({ restoreFocus = true } = {}) {
    if (!SC.open) return;
    SC.open = false;
    SC.drag = null;
    cancelAnimationFrame(SC.raf);
    document.body.classList.remove('scrubbing');
    scrubEl.hidden = true;
    scrubCard.innerHTML = '';
    SC.html = '';
    const back = SC.opener;
    SC.opener = null;
    if (restoreFocus && (scrubEl.contains(document.activeElement) || document.activeElement === document.body) && back && back.isConnected && back.focus) back.focus({ preventScroll: true });
  }
  // Moves the moment to t; the view follows when it would leave the screen.
  function scrubTo(t) {
    SC.t = scrubClamp(t);
    const span = S.view.end - S.view.start;
    const pad = span * 0.04;
    if (SC.t < S.view.start + pad) setView(SC.t - pad, SC.t - pad + span);
    else if (SC.t > S.view.end - pad) setView(SC.t + pad - span, SC.t + pad);
    placeScrub();
    if (scrubLive.textContent !== SC.live) scrubLive.textContent = SC.live;
  }
  function scrubAtClient(cx) {
    const L = S.layout;
    const x = clamp(cx - timelineEl.getBoundingClientRect().left, L.g, L.width);
    return tAtX(x);
  }
  // Pressing on the ruler (or the knob) starts a scrub; the card stays where you let go.
  function startScrub(e) {
    if (!S.layout) return;
    e.preventDefault();
    stopAnim();
    hideTooltip();
    S.cursorX = null;
    updateCursor();
    openScrub(scrubAtClient(e.clientX));
    SC.drag = { cx: e.clientX };
    document.body.classList.add('scrubbing');
    cancelAnimationFrame(SC.raf);
    SC.raf = requestAnimationFrame(scrubTick);
  }
  // Near either end of the timeline, it keeps travelling while you hold the line there.
  function scrubTick() {
    if (!SC.drag) return;
    SC.raf = requestAnimationFrame(scrubTick);
    const L = S.layout;
    const x = SC.drag.cx - timelineEl.getBoundingClientRect().left;
    const Z = 28;
    let v = 0;
    if (x < L.g + Z) v = -Math.min(1, (L.g + Z - x) / Z);
    else if (x > L.width - Z) v = Math.min(1, (x - (L.width - Z)) / Z);
    if (v) {
      const span = S.view.end - S.view.start;
      setView(S.view.start + v * Math.abs(v) * span * 0.012, S.view.end + v * Math.abs(v) * span * 0.012);
    }
    const t = scrubClamp(scrubAtClient(SC.drag.cx));
    if (t !== SC.t) {
      SC.t = t;
      placeScrub();
    }
  }
  // cx: where the mouse let go (pointerup), placed now: the queued frame never runs.
  function endScrubDrag(cx) {
    if (!SC.drag) return;
    if (cx != null && S.layout) {
      const t = scrubClamp(scrubAtClient(cx));
      if (t !== SC.t) {
        SC.t = t;
        placeScrub();
      }
    }
    SC.drag = null;
    cancelAnimationFrame(SC.raf);
    document.body.classList.remove('scrubbing');
    if (scrubLive.textContent !== SC.live) scrubLive.textContent = SC.live;
  }
  scrubKnob.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    startScrub(e);
  });
  // The knob is a slider: ← → a month (a day when zoomed in to days), Shift a year.
  scrubKnob.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const d = new Date(SC.t);
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth();
    const dd = d.getUTCDate();
    let t = null;
    // The same day in another month, or that month's last day when it is shorter (31 Jan → 29 Feb).
    const monthAt = (yy, mm) => Date.UTC(yy, mm, Math.min(dd, new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate()));
    const step = (dir) => {
      if (e.shiftKey) return monthAt(y + dir, m);
      if (clickPrecision() === 'd') return SC.t + dir * DAY;
      return monthAt(y, m + dir);
    };
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') t = step(-1);
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') t = step(1);
    else if (e.key === 'PageUp') t = monthAt(y - 1, m);
    else if (e.key === 'PageDown') t = monthAt(y + 1, m);
    else return;
    e.preventDefault();
    e.stopPropagation();
    scrubTo(t);
  });
  scrubCard.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-scrub-close')) {
      closeScrub();
      return;
    }
    if (b.hasAttribute('data-scrub-next')) {
      SC.shift++;
      placeScrub();
      scrubLive.textContent = SC.live;
      return;
    }
    if (b.hasAttribute('data-scrub-open') && SC.pick) {
      const item = SC.pick.item;
      closeScrub({ restoreFocus: false });
      if (item.own) focusEvent(item.ev.id);
      else openDaySheet(item.ev.id);
    }
  });
  // ⋯ → Scrub through your life: opens at the middle of the view, with the keyboard on the knob.
  function openScrubFromMenu() {
    const mid = (S.view.start + S.view.end) / 2;
    openScrub(SC.open && scrubX(SC.t) != null ? SC.t : mid, { focus: true });
    scrubLive.textContent = SC.live;
  }

  window.__allmylifeScrub = {
    open: (date) => openScrub(dStart(date)),
    to: (date) => scrubTo(dStart(date)),
    close: () => closeScrub(),
    next: () => $('[data-scrub-next]', scrubCard) && $('[data-scrub-next]', scrubCard).click(),
    state: () => ({
      open: SC.open,
      date: SC.open ? msToD(SC.t, 'd') : '',
      x: SC.open ? scrubX(SC.t) : null,
      pick: SC.pick ? { id: SC.pick.item.ev.id, post: SC.pick.item.post ? SC.pick.item.post.id : null, own: !!SC.pick.item.own, n: SC.pick.n, near: SC.pick.near } : null,
      text: SC.open ? scrubCard.innerText : '',
    }),
  };

  // ═══════════════════════════════════════════════════════════ chapters
  function zoomToChapter(c) {
    const { a, b } = chapterExtent(c);
    const pad = (b - a) * 0.06 + 20 * DAY;
    animateTo({ start: a - pad, end: b + pad });
  }
  function addChapterAt(t, anchor) {
    openChapterForm(null, { t }, anchor);
  }
  function deleteChapter(c) {
    closePopover();
    S.data.chapters = S.data.chapters.filter((x) => x.id !== c.id);
    commit(`Delete chapter “${shortName(c.name)}”`);
    toast(`Deleted the chapter “${shortName(c.name)}” — its memories are untouched`, { label: 'Undo', fn: undo });
  }
  function showChapterTip(c, e) {
    if (tip.dataset.id !== `ch:${c.id}`) {
      // Like a memory's: the name, then its dates and age (the strip itself shows no dates).
      const pseudo = { start: c.start, end: c.end || (c.ongoing ? '' : c.start), ongoing: c.ongoing };
      const bits = [chapterWhen(c), ageText(pseudo)].filter(Boolean).join(' · ');
      tip.innerHTML = `<b>${esc(c.name)}</b>${bits ? `<span>${esc(bits)}</span>` : ''}`;
      tip.dataset.id = `ch:${c.id}`;
    }
    tip.hidden = false;
    const r = tip.getBoundingClientRect();
    tip.style.left = `${clamp(e.clientX + 14, 8, innerWidth - r.width - 8)}px`;
    tip.style.top = `${clamp(e.clientY + 18, 8, innerHeight - r.height - 8)}px`;
  }

  function openChapterForm(c, preset = {}, anchor = null) {
    const isNew = !c;
    let target = c || null;
    const used = new Set(S.data.chapters.map((x) => x.color));
    const color = c ? c.color : SWATCHES.find((x) => !used.has(x)) || SWATCHES[0];
    const start = c ? parseD(c.start) : preset.t != null ? parseD(msToD(preset.t, clickPrecision() === 'd' ? 'm' : clickPrecision())) : null;
    const end = c && c.end ? parseD(c.end) : null;
    const histGroup = `chapter:${uid()}`;
    const html = `<form class="chapter-form" autocomplete="off" novalidate>
      <div class="pop-head"><h3>${isNew ? 'New chapter' : 'Edit chapter'}</h3><span class="autosave-note">Saves as you type</span><button type="button" class="x" data-close aria-label="Close">×</button></div>
      <input class="title-in" name="name" type="text" maxlength="80" placeholder="e.g. Growing up in Beirut, University, Canada" value="${esc(c ? c.name : '')}" aria-label="Chapter name">
      <div class="field"><span>From</span><div class="date-row">${dateInputs('s', start)}</div></div>
      <div class="field"><span>Until</span><div class="date-row">${dateInputs('e', end)}</div>
        <label class="check"><input type="checkbox" name="ongoing"${c && c.ongoing ? ' checked' : ''}> Still going on</label></div>
      <div class="field"><span>Color</span>${swatchPicker(color)}</div>
      <label class="field"><span>Notes <em>(optional)</em></span><textarea name="notes" rows="2" placeholder="What was this time of your life about?">${esc(c ? c.notes : '')}</textarea></label>
      <p class="form-err" hidden></p>
      <div class="pop-actions">
        <button type="button" class="btn ghost danger" data-del>${isNew ? 'Discard' : 'Delete'}</button>
        <span class="sp"></span>
        ${isNew ? '' : '<button type="button" class="btn" data-zoom>Zoom in</button>'}
        <button type="submit" class="btn primary">Done</button>
      </div>
    </form>`;
    openPopover(html, anchor, 'pop-form', () => apply());
    const form = $('form', pop);
    const field = (n) => $(`[name="${n}"]`, form);
    wireDateRow(form, 's');
    wireDateRow(form, 'e');
    let timer = 0;
    function apply() {
      clearTimeout(timer);
      const name = field('name').value.trim();
      if (!name) return showFormErr(form, target ? 'A chapter needs a name.' : ''), false;
      const s = readDate(form, 's');
      if (s.err) return showFormErr(form, s.err), false;
      if (!s.s) return showFormErr(form, 'When did this chapter start? The year is enough.'), false;
      const ongoing = field('ongoing').checked;
      let endS = '';
      if (!ongoing) {
        const en = readDate(form, 'e');
        if (en.err) return showFormErr(form, en.err), false;
        if (en.s && dEnd(en.s) <= dStart(s.s)) return showFormErr(form, 'The end is before the start.'), false;
        endS = en.s || '';
      }
      showFormErr(form, '');
      const rec = { name, start: s.s, end: endS, ongoing, color: field('color').value, notes: field('notes').value.trim() };
      if (!target) {
        target = { id: uid(), ...rec };
        S.data.chapters.push(target);
      } else if (Object.keys(rec).every((k) => target[k] === rec[k])) {
        return true;
      } else Object.assign(target, rec);
      commit(`${isNew ? 'Add' : 'Edit'} chapter “${shortName(name)}”`, histGroup);
      return true;
    }
    const ongoing = field('ongoing');
    const syncOngoing = () => {
      ['ey', 'em'].forEach((n) => (field(n).disabled = ongoing.checked));
      field('ed').disabled = ongoing.checked || !field('em').value;
    };
    ongoing.addEventListener('change', syncOngoing);
    syncOngoing();
    form.addEventListener('input', (e) => {
      clearTimeout(timer);
      timer = setTimeout(apply, e.target.matches('.yr') ? 800 : 400);
    });
    form.addEventListener('change', apply);
    wireSwatches(form, apply);
    $$('[data-close]', form).forEach((b) => b.addEventListener('click', closePopover));
    const z = $('[data-zoom]', form);
    if (z) z.addEventListener('click', () => {
      closePopover();
      zoomToChapter(target);
    });
    $('[data-del]', form).addEventListener('click', () => {
      S.popOnClose = null;
      clearTimeout(timer);
      if (isNew) {
        if (target) {
          S.data.chapters = S.data.chapters.filter((x) => x !== target);
          commit('Discard a new chapter', histGroup);
        }
        closePopover();
        return;
      }
      apply();
      deleteChapter(target);
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!apply() && (target || field('name').value.trim())) return;
      closePopover();
    });
    field('name').focus();
  }

  let lastChClick = {};
  function handleChapterClick(e, d) {
    const at = { x: e.clientX, y: e.clientY };
    const chEl = d.target.closest && d.target.closest('[data-ch]');
    if (chEl) {
      const c = chapterById(chEl.dataset.ch);
      if (!c) return;
      const now = performance.now();
      if (lastChClick.id === c.id && now - lastChClick.t < 450) {
        lastChClick = {};
        stopAnim();
        openChapterForm(c, {}, at);
        return;
      }
      lastChClick = { id: c.id, t: now };
      zoomToChapter(c);
      return;
    }
    if (d.popWasOpen) return;
    const x = e.clientX - chaptersSvg.getBoundingClientRect().left;
    if ((d.target.closest && d.target.closest('[data-ch-add]')) || x >= S.layout.g) openChapterForm(null, x >= S.layout.g ? { t: tAtX(x) } : {}, at);
  }
  chaptersWrap.addEventListener('pointermove', (e) => {
    if (drag || e.pointerType === 'touch') return;
    const chEl = e.target.closest && e.target.closest('[data-ch]');
    const c = chEl && chapterById(chEl.dataset.ch);
    if (c && pop.hidden) showChapterTip(c, e);
    else hideTooltip();
  });
  chaptersWrap.addEventListener('pointerleave', () => hideTooltip());
  chaptersWrap.addEventListener('contextmenu', (e) => {
    if (!S.layout) return;
    e.preventDefault();
    const at = { x: e.clientX, y: e.clientY };
    const chEl = e.target.closest('[data-ch]');
    const c = chEl && chapterById(chEl.dataset.ch);
    if (c) {
      const items = [
        { label: 'Zoom in', fn: () => zoomToChapter(c) },
        { label: 'Edit', key: 'double-click', fn: () => openChapterForm(c, {}, at) },
      ];
      if (typeof playLife === 'function') items.push({ label: 'Play this chapter', fn: () => playLife({ chapter: c.id }) });
      items.push({ sep: true }, { label: 'Delete chapter', danger: true, fn: () => deleteChapter(c) });
      openCtx(items, at);
    } else {
      const x = e.clientX - chaptersSvg.getBoundingClientRect().left;
      openCtx([{ label: 'Start a chapter here', fn: () => openChapterForm(null, x >= S.layout.g ? { t: tAtX(x) } : {}, at) }], at);
    }
  });

  // Deletes a layer and the memories on it, once you say yes (Undo brings both back). From the layer
  // editor's Delete layer, or a right-click on the layer.
  async function deleteLayer(l) {
    const count = S.data.events.filter((e) => e.layerId === l.id).length;
    const ok = await confirmBox(
      `Delete the “${l.name}” layer?`,
      count ? `This also deletes the ${plural(count, 'memory', 'memories')} on it. You can undo right after.` : 'This layer has no memories on it.'
    );
    if (!ok || !layerById(l.id)) return;
    S.data.layers = S.data.layers.filter((x) => x.id !== l.id);
    S.data.events = S.data.events.filter((e) => e.layerId !== l.id);
    if (S.multi.size) setMulti([...S.multi].filter((id) => eventById(id))); // the selection bar counts only what's left
    commit(`Delete the “${l.name}” layer`);
    toast(`Deleted the “${l.name}” layer`, { label: 'Undo', fn: undo });
  }

  function toggleFold(l) {
    if (!l) return;
    l.folded = !l.folded;
    commit(`${l.folded ? 'Fold' : 'Unfold'} the “${l.name}” layer`);
  }

  // ═══════════════════════════════════════════════════════════ layer editor (saves as you change it)
  function openLayerEditor(id, anchor) {
    const isNew = !id;
    let target = isNew ? null : layerById(id);
    if (!isNew && !target) return;
    const used = new Set(S.data.layers.map((l) => l.color));
    const init = target || { name: '', icon: '', glyph: '', color: SWATCHES.find((c) => !used.has(c)) || SWATCHES[0], kind: 'moment', size: SIZE_DEFAULT };
    let glyph = init.glyph || '';
    let kind = init.kind === 'period' ? 'period' : 'moment';
    let size = init.size || SIZE_DEFAULT;
    const count = isNew ? 0 : S.data.events.filter((e) => e.layerId === id).length;
    const histGroup = `layer:${uid()}`;
    const html = `<form class="layer-form" autocomplete="off" novalidate>
      <div class="pop-head"><h3>${isNew ? 'New layer' : 'Edit layer'}</h3><span class="autosave-note">Saves as you change it</span><button type="button" class="x" data-close aria-label="Close">×</button></div>
      <label class="field"><span>Name</span><input name="name" type="text" value="${esc(init.name)}" maxlength="40" placeholder="e.g. Work, Travel, Pets"></label>
      <div class="field"><span>Icon</span>
        <div class="glyph-grid" role="radiogroup" aria-label="Icon" style="color:${init.color}">${Object.entries(GLYPHS)
          .map(([id, g]) => `<button type="button" role="radio" aria-checked="${glyph === id}" class="${glyph === id ? 'on' : ''}" data-glyph="${id}" title="${esc(g.label)}" aria-label="${esc(g.label)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${g.d}"/></svg></button>`)
          .join('')}</div>
        <label class="emoji-alt">Or an emoji <input name="icon" type="text" value="${glyph ? '' : esc(init.icon)}" maxlength="8" placeholder="✨" aria-label="Emoji instead of an icon"></label>
      </div>
      <div class="field"><span>Color</span>${swatchPicker(init.color)}</div>
      <div class="field"><span>New memories here are usually</span>
        <div class="seg" data-kind-seg><button type="button" data-kind="moment" class="${kind === 'period' ? '' : 'on'}">Moments</button><button type="button" data-kind="period" class="${kind === 'period' ? 'on' : ''}">Periods of time</button></div>
      </div>
      <div class="field"><span>Size <em>— bigger layers show bigger photos and the dates under each title</em></span>
        <div class="size-row">
          <input type="range" min="${SIZE_MIN}" max="${SIZE_MAX}" step="2" value="${size}" data-size aria-label="Layer size">
          <div class="seg" data-size-seg>${SIZE_PRESETS.map(([n, v]) => `<button type="button" data-v="${v}" class="${v === size ? 'on' : ''}">${n}</button>`).join('')}</div>
        </div>
        ${S.data.layers.length > 1 ? '<button type="button" class="link-btn small size-all" data-size-all>Use this size for every layer</button>' : ''}
      </div>
      ${isNew ? '' : `<div class="layer-tools">
        <button type="button" class="btn small" data-move="-1">↑ Move up</button>
        <button type="button" class="btn small" data-move="1">↓ Move down</button>
        <button type="button" class="btn small" data-fold-btn>${init.folded ? 'Unfold' : 'Fold to a strip'}</button>
        <button type="button" class="btn small" data-hide>${init.hidden ? 'Show layer' : 'Hide layer'}</button>
        <button type="button" class="btn small" data-lock aria-pressed="${!!init.locked}" title="Locked memories can’t be dragged by accident">${init.locked ? 'Unlock positions' : 'Lock positions'}</button>
      </div>`}
      <p class="form-err" hidden></p>
      <div class="pop-actions">
        <button type="button" class="btn ghost danger" data-del>${isNew ? 'Discard' : 'Delete layer'}</button>
        <span class="sp"></span>
        <button type="submit" class="btn primary">Done</button>
      </div>
    </form>`;
    openPopover(html, anchor, 'pop-form', () => finalize());
    const form = $('form', pop);
    const field = (n) => $(`[name="${n}"]`, form);

    function apply() {
      const name = field('name').value.trim();
      if (!name) {
        showFormErr(form, target ? 'A layer needs a name.' : '');
        return false;
      }
      field('name').classList.remove('invalid');
      showFormErr(form, '');
      // A line icon also stores its emoji, so older builds and plain-text lists still show something.
      const rec = { name, icon: glyph ? GLYPHS[glyph].emoji : field('icon').value.trim(), glyph, color: field('color').value, kind, size };
      if (!target) {
        target = { id: uid(), hidden: false, ...rec };
        S.data.layers.push(target);
        requestAnimationFrame(() => (lanesWrap.scrollTop = lanesWrap.scrollHeight));
      } else if (Object.keys(rec).every((k) => target[k] === rec[k])) {
        return true;
      } else {
        Object.assign(target, rec);
      }
      commit(`${isNew ? 'Add' : 'Edit'} the “${name}” layer`, histGroup);
      return true;
    }
    function finalize() {
      apply();
      if (isNew && target) toast(`Added the “${target.name}” layer`);
    }

    const grid = $('.glyph-grid', form);
    const markGlyph = () =>
      $$('[data-glyph]', grid).forEach((b) => {
        b.classList.toggle('on', b.dataset.glyph === glyph);
        b.setAttribute('aria-checked', String(b.dataset.glyph === glyph));
      });
    form.addEventListener('input', (e) => {
      if (e.target.matches('[name="icon"]')) {
        glyph = '';
        markGlyph();
      }
      if (e.target.matches('[name="name"], [name="icon"]')) apply();
    });
    wireSwatches(form, () => {
      grid.style.color = field('color').value;
      return apply();
    });
    grid.addEventListener('click', (e) => {
      const b = e.target.closest('[data-glyph]');
      if (!b) return;
      glyph = glyph === b.dataset.glyph ? '' : b.dataset.glyph;
      field('icon').value = '';
      markGlyph();
      apply();
    });
    $$('[data-kind-seg] [data-kind]', form).forEach((b) =>
      b.addEventListener('click', () => {
        kind = b.dataset.kind;
        $$('[data-kind-seg] button', form).forEach((x) => x.classList.toggle('on', x === b));
        apply();
      })
    );
    const slider = $('[data-size]', form);
    const setSize = (v) => {
      size = clamp(Number(v) || SIZE_DEFAULT, SIZE_MIN, SIZE_MAX);
      slider.value = size;
      $$('[data-size-seg] button', form).forEach((x) => x.classList.toggle('on', Number(x.dataset.v) === size));
      apply();
    };
    slider.addEventListener('input', () => setSize(slider.value));
    $$('[data-size-seg] [data-v]', form).forEach((b) => b.addEventListener('click', () => setSize(b.dataset.v)));
    const all = $('[data-size-all]', form);
    if (all) {
      all.addEventListener('click', () => {
        if (!apply() && !target) return;
        S.data.layers.forEach((l) => (l.size = size));
        commit('Resize every layer');
        toast('Every layer now uses this size');
      });
    }

    $$('[data-move]', form).forEach((b) =>
      b.addEventListener('click', () => {
        const arr = S.data.layers;
        const i = arr.indexOf(target);
        const j = i + Number(b.dataset.move);
        if (i < 0 || j < 0 || j >= arr.length) return;
        [arr[i], arr[j]] = [arr[j], arr[i]];
        commit(`Move the “${target.name}” layer`, histGroup);
      })
    );
    const foldBtn = $('[data-fold-btn]', form);
    if (foldBtn) {
      foldBtn.addEventListener('click', () => {
        closePopover();
        toggleFold(target);
      });
    }
    const hideBtn = $('[data-hide]', form);
    if (hideBtn) {
      hideBtn.addEventListener('click', () => {
        target.hidden = !target.hidden;
        closePopover();
        commit(`${target.hidden ? 'Hide' : 'Show'} the “${target.name}” layer`);
      });
    }
    $$('[data-close]', form).forEach((b) => b.addEventListener('click', closePopover));
    $('[data-del]', form).addEventListener('click', async () => {
      S.popOnClose = null;
      if (isNew) {
        if (target) {
          const gone = target;
          S.data.layers = S.data.layers.filter((l) => l !== gone);
          commit('Discard a new layer', histGroup);
        }
        closePopover();
        return;
      }
      apply();
      deleteLayer(target);
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      // No name yet: say so and keep the form open, so the layer isn't lost.
      if (!field('name').value.trim()) {
        showFormErr(form, 'Give this layer a name before you press Done.');
        field('name').classList.add('invalid');
        field('name').focus();
        return;
      }
      apply();
      closePopover();
    });
    field('name').addEventListener('input', () => {
      if (field('name').value.trim()) field('name').classList.remove('invalid');
    });
    const lockBtn = $('[data-lock]', form);
    if (lockBtn) {
      lockBtn.addEventListener('click', () => {
        setLayerLock(target, !target.locked);
        lockBtn.textContent = target.locked ? 'Unlock positions' : 'Lock positions';
        lockBtn.setAttribute('aria-pressed', String(!!target.locked));
      });
    }
    field('name').focus();
  }

  // ═══════════════════════════════════════════════════════════ color code editor (saves as you change it)
  function openColorEditor(id, anchor) {
    const isNew = !id;
    let target = isNew ? null : colorById(id);
    if (!isNew && !target) return;
    const used = new Set(S.data.colors.map((c) => c.hex));
    const init = target || { name: '', hex: SWATCHES.find((x) => !used.has(x)) || SWATCHES[0] };
    const count = isNew ? 0 : S.data.events.filter((e) => evCodeIds(e).includes(id)).length;
    const histGroup = `color:${uid()}`;
    const html = `<form class="color-form" autocomplete="off" novalidate>
      <div class="pop-head"><h3>${isNew ? 'New color code' : 'Edit color code'}</h3><span class="autosave-note">Saves as you change it</span><button type="button" class="x" data-close aria-label="Close">×</button></div>
      <label class="field"><span>What does this color mean?</span><input name="name" type="text" value="${esc(init.name)}" maxlength="40" placeholder="e.g. Adventure, Lesson learned, Proud"></label>
      <div class="field"><span>Color</span>${swatchPicker(init.hex)}</div>
      <p class="form-err" hidden></p>
      <div class="pop-actions">
        <button type="button" class="btn ghost danger" data-del>${isNew ? 'Discard' : 'Delete'}</button>
        <span class="sp"></span>
        <button type="submit" class="btn primary">Done</button>
      </div>
    </form>`;
    openPopover(html, anchor, 'pop-form', () => apply());
    const form = $('form', pop);
    const field = (n) => $(`[name="${n}"]`, form);
    function apply() {
      const name = field('name').value.trim();
      if (!name) {
        showFormErr(form, target ? 'Say what this color stands for.' : '');
        return false;
      }
      showFormErr(form, '');
      const rec = { name, hex: field('color').value };
      if (!target) {
        target = { id: uid(), ...rec };
        S.data.colors.push(target);
      } else if (target.name === rec.name && target.hex === rec.hex) {
        return true;
      } else {
        Object.assign(target, rec);
      }
      commit(`${isNew ? 'Add' : 'Edit'} color code “${name}”`, histGroup);
      return true;
    }
    field('name').addEventListener('input', apply);
    wireSwatches(form, apply);
    $$('[data-close]', form).forEach((b) => b.addEventListener('click', closePopover));
    $('[data-del]', form).addEventListener('click', () => {
      S.popOnClose = null;
      if (!target) {
        closePopover();
        return;
      }
      if (isNew) {
        const gone = target;
        S.data.colors = S.data.colors.filter((x) => x !== gone);
        closePopover();
        commit('Discard a new color code', histGroup);
        return;
      }
      const gone = target;
      S.data.colors = S.data.colors.filter((x) => x.id !== gone.id);
      for (const ev of S.data.events) {
        if (ev.colorId === gone.id) ev.colorId = null;
        for (const p of postsOf(ev)) if (p.colorId === gone.id) delete p.colorId;
      }
      if (S.filter && S.filter.type === 'color' && S.filter.id === gone.id) S.filter = null;
      closePopover();
      commit(`Delete color code “${gone.name}”`);
      toast(count ? `Deleted “${gone.name}” — its ${plural(count, 'memory now uses', 'memories now use')} the layer color` : `Deleted “${gone.name}”`, { label: 'Undo', fn: undo });
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!apply() && target) return;
      closePopover();
    });
    field('name').focus();
  }

  // ═══════════════════════════════════════════════════════════ welcome, settings, help
  // Keeps an "I was born" memory in step with the birthday in Settings.
  function syncBornEvent(oldBirth) {
    const st = S.data.settings;
    if (!st.birth) return;
    const existing = S.data.events.find((e) => e.title === 'I was born' && (!oldBirth || e.start === oldBirth));
    if (existing) {
      existing.start = st.birth;
      return;
    }
    if (oldBirth) return; // they removed or renamed it on purpose
    const layer = S.data.layers.find((l) => l.name.toLowerCase() === 'events') || S.data.layers[S.data.layers.length - 1];
    const milestone = S.data.colors.find((c) => c.name.toLowerCase() === 'milestone');
    if (!layer) return;
    S.data.events.push({
      id: uid(),
      layerId: layer.id,
      title: 'I was born',
      start: st.birth,
      end: '',
      ongoing: false,
      approx: false,
      colorId: milestone ? milestone.id : null,
      hex: null,
      notes: '',
      photos: [],
      cover: null,
      links: [],
      people: [],
      tags: [],
      related: [],
      place: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    });
  }

  function openWelcome() {
    openModal(
      `<div class="welcome">
        ${$('.logo').outerHTML}
        <h2>Welcome to AllMyLife</h2>
        <p class="lead">A layered map of your life. Add memories whenever they come back to you — through the day, in any order — and watch your whole story take shape.</p>
        <div class="layers-preview">${S.data.layers.map((l) => `<span class="tag">${layerMark(l, 'lmark sm')}${esc(l.name)}</span>`).join('')}</div>
        <form autocomplete="off" novalidate>
          <label class="field"><span>Your first name <em>(optional)</em></span><input name="name" type="text" maxlength="40" placeholder="e.g. Sam"></label>
          <div class="field"><span>When were you born? <em>(the year is enough)</em></span><div class="date-row">${dateInputs('b', null)}</div></div>
          <p class="hint">Your birthday lets AllMyLife show how old you were at every point on the timeline. You can change all of this later in Settings.</p>
          <p class="form-err" hidden></p>
          <div class="modal-actions"><button type="button" class="btn ghost" data-skip>Skip for now</button><span class="sp"></span><button type="submit" class="btn primary">Start my timeline</button></div>
        </form>
      </div>`,
      {
        onClose: () => {
          setTourDone(false);
          tourStartSoon();
        },
      }
    );
    const form = $('form', modalCard);
    wireDateRow(form, 'b');
    $('[data-skip]', modalCard).addEventListener('click', () => closeModal());
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const b = readDate(form, 'b');
      if (b.err) {
        showFormErr(form, b.err);
        return;
      }
      S.data.settings.name = $('[name="name"]', form).value.trim();
      S.data.settings.birth = b.s;
      syncBornEvent('');
      S.data.settings.tourDone = false;
      closeModal(true);
      commit('Set up your timeline');
      fitLife(false);
      tourStartSoon();
    });
    $('[name="name"]', form).focus();
  }

  // What leaves the computer: shown in Settings (Your files) and About.
  const SONG_PRIVACY = 'When you search for a song, only the words you type go to Apple’s song search, and a song’s name, artist and length go to MusicBrainz to find its ISRC. When you search for a movie, series or game, only the words you type go to TMDB or RAWG, with your own key.';
  function storageNote() {
    return Store.mode === 'server'
      ? `Everything is saved on this computer as you go, and AllMyLife keeps a backup for each of the last 30 days. Your memories are never sent anywhere. ${SONG_PRIVACY}`
      : '<b>You opened AllMyLife straight from its file, so memories are saved in this browser only, and photos can’t be added.</b> To keep everything safely in files, start AllMyLife with <code>Start AllMyLife.cmd</code> — and use <b>Export backup</b> now and then.';
  }

  // ---- Where memories are saved (Settings → Your files) ----
  function storageConfirm(d) {
    const where = `<div class="storage-path">${esc(d.target)}</div>`;
    if (d.problem) {
      openModal(`<h2>Pick another folder</h2><p>${esc(d.problem)}</p>
        <div class="modal-actions"><span class="sp"></span><button type="button" class="btn primary" data-close>OK</button></div>`);
      return;
    }
    if (d.existing) {
      const when = d.existing.updatedAt && !isNaN(Date.parse(d.existing.updatedAt)) ? `, last changed ${new Date(d.existing.updatedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}` : '';
      openModal(`<h2>That folder already has a timeline</h2>${where}
        <p>It has ${d.existing.memories} ${d.existing.memories === 1 ? 'memory' : 'memories'}${when}. You can open that timeline, or replace it with yours (its timeline is kept in that folder’s backups).</p>
        <p class="hint">Either way, your current folder keeps its copy.</p>
        <p class="form-err" data-storage-err hidden></p>
        <div class="modal-actions"><button type="button" class="btn" data-close>Cancel</button><span class="sp"></span>
          <button type="button" class="btn" data-storage-go="replace">Replace it with mine</button>
          <button type="button" class="btn primary" data-storage-go="use">Open that timeline</button></div>`);
    } else {
      openModal(`<h2>Move your memories here?</h2>${where}
        <p>AllMyLife copies your timeline, photos and backups to this folder, checks that every file arrived, then restarts and saves everything there from now on.</p>
        <p class="hint">Your current folder keeps its copy until you delete it. A folder that syncs, like OneDrive or Dropbox, works too.</p>
        <p class="form-err" data-storage-err hidden></p>
        <div class="modal-actions"><button type="button" class="btn" data-close>Cancel</button><span class="sp"></span>
          <button type="button" class="btn primary" data-storage-go="move">Move here</button></div>`);
    }
    modalCard.dataset.storageTarget = d.target;
  }
  if (Desk && Desk.storage) {
    Desk.storage.onProgress((pct) => {
      const b = $('[data-storage-go].busy', modalCard);
      if (b) b.textContent = `Moving… ${pct}%`;
    });
    document.addEventListener('click', async (e) => {
      const act = e.target.closest('[data-storage-act]');
      if (act) {
        const a = act.dataset.storageAct;
        if (a === 'open') Desk.storage.open();
        else {
          const d = a === 'default' ? await Desk.storage.describeDefault() : await Desk.storage.pick();
          if (d && !d.canceled) storageConfirm(d);
        }
        return;
      }
      const go = e.target.closest('[data-storage-go]');
      if (!go) return;
      for (const b of modalCard.querySelectorAll('button')) b.disabled = true;
      go.classList.add('busy');
      go.textContent = go.dataset.storageGo === 'use' ? 'Opening…' : 'Moving…';
      const r = await Desk.storage.apply(modalCard.dataset.storageTarget, go.dataset.storageGo);
      if (r && r.error) {
        for (const b of modalCard.querySelectorAll('button')) b.disabled = false;
        go.classList.remove('busy');
        go.textContent = go.dataset.storageGo === 'use' ? 'Open that timeline' : go.dataset.storageGo === 'replace' ? 'Replace it with mine' : 'Move here';
        const err = $('[data-storage-err]', modalCard);
        err.textContent = r.error;
        err.hidden = false;
      } else if (r && r.ok) {
        go.textContent = 'Restarting…';
      }
    });
  }

  // ---- Settings ----
  // One row per section: its name on the left, its controls on the right. Changes save as you
  // go, and the header says where saving stands (it follows the save pill in the top bar). On the
  // desktop, Backup says when and where the last backup file went (main.cjs remembers it), and
  // Updates shows the updater's state with "Check for updates".
  const LS_LAST_BACKUP = 'allmylife.lastBackup'; // browser version: when the last backup file was handed over
  let backupState = { last: null, failed: null }; // desktop: from main.cjs
  let backupError = ''; // a backup AllMyLife couldn't make this session (the reason)
  let settingsInvalid = false; // a year in Settings that isn't saved yet

  // When something happened, for Settings: "today at 14:02", "yesterday at 09:15", "3 December 2026 at 09:15".
  // Not called whenText: that name is taken by a memory's dates, and a second function with the same
  // name would silently replace it everywhere (1.7.0 shipped with every date reading "Invalid Date").
  function stampText(ms) {
    const d = new Date(ms);
    const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const ago = Math.round((day(new Date()) - day(d)) / 86400000);
    if (ago === 0) return `today at ${time}`;
    if (ago === 1) return `yesterday at ${time}`;
    return `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })} at ${time}`;
  }
  function agoText(ms) {
    const m = Math.floor((Date.now() - ms) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m} ${m === 1 ? 'minute' : 'minutes'} ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h} ${h === 1 ? 'hour' : 'hours'} ago`;
    return stampText(ms);
  }
  // A long folder path, shortened in the middle so the drive and the last folders stay visible.
  function shortPath(p, max = 58) {
    if (!p || p.length <= max) return p || '';
    const sep = p.includes('\\') ? '\\' : '/';
    const parts = p.split(sep);
    const head = [parts[0]];
    const tail = [parts[parts.length - 1]];
    const fits = (h, t) => [...h, '…', ...t].join(sep).length <= max;
    let i = parts.length - 2;
    while (i > 0 && fits(head, [parts[i], ...tail])) tail.unshift(parts[i--]);
    let j = 1;
    while (j <= i && fits([...head, parts[j]], tail)) head.push(parts[j++]);
    return [...head, '…', ...tail].join(sep);
  }

  // Settings' line icons (one weight, like the rest of the app).
  const SET_SVG = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const SET_ICON = {
    you: SET_SVG('<circle cx="12" cy="8" r="4"/><path d="M4.5 20c1.2-3.6 4-5.5 7.5-5.5s6.3 1.9 7.5 5.5"/>'),
    timeline: SET_SVG('<path d="M1 12h1.8M7.2 12h2.6M14.2 12h2.6M21.2 12h1.8"/><circle cx="5" cy="12" r="2.2"/><circle cx="12" cy="12" r="2.2"/><circle cx="19" cy="12" r="2.2"/>'),
    safe: SET_SVG('<path d="M12 3l7 3v5.5c0 4.3-3 7.7-7 9.5-4-1.8-7-5.2-7-9.5V6z"/>'),
    keys: SET_SVG('<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l2 2M14 9l2 2"/>'),
    app: SET_SVG('<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M3 9h18M6.5 6.8h.01M9 6.8h.01"/>'),
    erase: SET_SVG('<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4.5h4.5"/>'),
    warn: SET_SVG('<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.2v.01"/>'),
    disk: SET_SVG('<rect x="3" y="13" width="18" height="7" rx="1.5"/><path d="M6 13l2-8h8l2 8M17 16.5h.01"/>'),
    folder: SET_SVG('<path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4l2 2h9A1.5 1.5 0 0 1 21 9.5v8A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z"/>'),
    lock: SET_SVG('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
    pencil: SET_SVG('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>'),
  };

  // Your files: where memories are saved. The desktop app can show the folder and move it.
  function storageRowHtml() {
    if (Store.mode !== 'server') return `<div class="storage-note">${storageNote()}</div>`;
    const desk = Desk && Desk.storage;
    return `<div class="set-card" data-storage>${SET_ICON.folder}<div><p class="set-card-t">Saved in</p><div class="set-pathbox" data-storage-path>…</div>
        ${desk ? `<div class="set-acts">
          <button type="button" class="btn" data-storage-act="open">Show in File Explorer</button>
          <button type="button" class="btn" data-storage-act="change">Move to another folder…</button>
          <button type="button" class="link-btn" data-storage-act="default" hidden>Use the standard folder</button>
        </div>` : ''}</div></div>
      <p class="set-priv" data-privacy>${SET_ICON.lock}<span>${storageNote()}</span></p>`;
  }
  async function fillStorageBox() {
    const box = $('[data-storage]', modalCard);
    if (!box) return;
    let info = null;
    try {
      info = Desk && Desk.storage ? await Desk.storage.get() : await fetch('api/where', { cache: 'no-store' }).then((r) => r.json());
    } catch {}
    const full = (info && info.dataDir) || '';
    const el = $('[data-storage-path]', box);
    el.textContent = full ? shortPath(full) : 'Unknown';
    el.title = full;
    const def = $('[data-storage-act="default"]', box);
    if (def) def.hidden = !(info && info.custom);
  }

  // Backup: when (and on the desktop, where) the last backup file went, or why it wasn't made.
  function lastBackup() {
    if (Desk && Desk.backup) return backupState.last;
    const t = Number(lsGet(LS_LAST_BACKUP));
    return t > 0 ? { at: t } : null;
  }
  function backupRowHtml() {
    const last = lastBackup();
    const failed = Desk && Desk.backup ? backupState.failed : null;
    const acts = (label, primary) =>
      `<div class="set-acts"><button type="button" class="btn${primary ? ' primary' : ''}" data-backup>${label}</button><button type="button" class="link-btn" data-restore>Restore from backup…</button></div>`;
    if (failed || backupError) {
      const title = failed ? 'Today’s backup wasn’t made.' : 'The backup wasn’t made.';
      const reason = backupError.charAt(0).toUpperCase() + backupError.slice(1);
      const what = failed
        ? `AllMyLife couldn’t save it${failed.folder ? ` to ${esc(shortPath(failed.folder))}` : ''}. Plug the drive in, or pick another place, then try again.`
        : `${esc(reason)}. Close AllMyLife, open it again, then try again.`;
      const lastGood = last ? `Last good backup: ${stampText(last.at)}. ` : '';
      return `<div class="set-card bad" role="alert">${SET_ICON.warn}<div><p class="set-card-t">${title}</p><p>${what}</p><p class="set-note">${lastGood}Your memories on this computer are safe.</p>${acts('Try again', true)}</div></div>`;
    }
    const card = (body) => `<div class="set-card">${SET_ICON.disk}<div><p class="set-card-t">Backup</p>${body}</div></div>`;
    if (!last) return card(`<p>No backup yet</p><p class="set-note">Save one to another drive, so your memories are safe if this computer breaks.</p>${acts('Back up now')}`);
    let where = '';
    if (last.folder) {
      where = `<p class="set-note"><span title="${esc(last.folder)}">In ${esc(shortPath(last.folder, 46))}</span> · <button type="button" class="link-btn small" data-backup-show>Show</button></p>`;
      if (last.sameDrive) where += `<p class="set-note">That’s the same drive as your memories. Another drive is safer.</p>`;
    }
    return card(`<p>Last backup: ${stampText(last.at)}</p>${where}${acts('Back up now')}`);
  }
  // For the "Saved" chip's tooltip and its click message.
  function backupStatusText() {
    const last = lastBackup();
    return last ? `Last backup: ${stampText(last.at)}` : 'No backup yet';
  }
  function refreshBackupRow() {
    const row = $('[data-backup-row]', modalCard);
    if (row) {
      // Try again turns into Back up now: the keyboard stays on it instead of falling out of the window.
      const had = row.contains(document.activeElement);
      row.innerHTML = backupRowHtml();
      const b = had && $('[data-backup]', row);
      if (b) b.focus();
      paintSetFlags();
    }
    const pill = $('#savePill');
    if (pill.classList.contains('saved')) pill.title = savedTitle(); // it says when the last backup was
  }
  // Start over waits here for its backup download to end (saved, cancelled or failed): it says so
  // itself, so the usual "Backup saved" toast doesn't replace its Undo. { url: its blob: address, resolve }
  let backupWaiter = null;
  if (Desk && Desk.backup) {
    Desk.backup.get().then((s) => { if (s) (backupState = s), refreshBackupRow(); }).catch(() => {});
    Desk.backup.onState((s) => {
      const before = backupState.last && backupState.last.at;
      backupState = s || { last: null, failed: null };
      const done = s && s.done;
      if (done && backupWaiter && done.url && done.url === backupWaiter.url) {
        const w = backupWaiter;
        backupWaiter = null;
        if (done.outcome === 'completed') backupError = '';
        refreshBackupRow();
        return w.resolve(done);
      }
      if (done && done.outcome === 'cancelled') return refreshBackupRow(); // the person chose that: nothing to say
      if (backupState.last && backupState.last.at !== before) {
        backupError = '';
        toast(`Backup saved in ${shortPath(backupState.last.folder, 46)}`, { label: 'Show', fn: () => Desk.backup.show() });
      } else if (backupState.failed && !$('[data-backup-row]', modalCard)) toast('The backup wasn’t saved.', { label: 'See why', fn: () => openSettings('safe') });
      refreshBackupRow();
    });
  }

  // Updates (desktop): one card with where it stands, its one action and "What's new in <version>"
  // (the version that's coming, or the one you have).
  function settingsUpdateHtml() {
    const u = updateState;
    const cur = esc(u.current || '');
    const v = esc(u.version || '');
    const card = (title, body, bad) => `<div class="set-card${bad ? ' bad' : ''}">${bad ? SET_ICON.warn : SET_ICON.app}<div><p class="set-card-t">${title}</p>${body}</div></div>`;
    const note = (t) => `<p class="set-note">${t}</p>`;
    const acts = (...b) => `<div class="set-acts">${b.join('')}</div>`;
    const check = (busy) => `<button type="button" class="btn" data-update-act="check"${busy ? ' disabled' : ''}>Check for updates</button>`;
    const btn = (label, act) => `<button type="button" class="btn primary" data-update-act="${act}">${label}</button>`;
    const coming = `<button type="button" class="link-btn" data-update-act="notes">What’s new in ${v}</button>`;
    const mine = cur ? `<button type="button" class="link-btn" data-whatsnew>What’s new in ${cur}</button>` : '';
    switch (u.status) {
      case 'checking':
        return card(`AllMyLife ${cur}`, note('Checking for updates…') + acts(check(true), mine));
      case 'latest':
        return card(`AllMyLife ${cur} is up to date <span class="set-ok" aria-hidden="true">✓</span>`, (u.checkedAt ? note(`Checked ${agoText(u.checkedAt)}`) : '') + acts(check(false), mine));
      case 'available':
        if (u.downloadFailed) return card(`AllMyLife ${v} is available`, '<p>The download didn’t finish. Are you online?</p>' + acts(btn('Try again', 'now'), coming), true);
        return card(`AllMyLife ${v} is available`, note(`You have ${cur}.`) + acts(btn('Update now', 'now'), coming));
      case 'downloading':
        return card(`Downloading AllMyLife ${v}… ${u.percent || 0}%`, `<span class="update-bar set-bar"><i style="width:${u.percent || 0}%"></i></span>` + note('You can keep using AllMyLife while it downloads.'));
      case 'ready':
        return card(`AllMyLife ${v} is ready to install`, note(`You have ${cur}. AllMyLife closes for a moment and opens again.`) + acts(btn('Restart to update', 'restart'), coming));
      case 'error':
        return card(`AllMyLife ${cur}`, note('Couldn’t check for updates. Are you online?') + acts(check(false), mine));
      case 'portable':
        return card(`AllMyLife ${cur}`, note(`This portable copy doesn’t update itself. Get new versions on <a href="${REPO_URL}/releases/latest" target="_blank" rel="noopener noreferrer">GitHub</a>.`) + acts(mine));
      default:
        return card(`AllMyLife ${cur}`, note('Updates work in the installed app.') + acts(mine));
    }
  }
  // Redrawn every minute and on every change: keyboard focus stays on the same control (by what it
  // does), or the nearest one left, instead of falling out of the window.
  function refreshSettingsUpdate() {
    const el = $('[data-set-update]', modalCard);
    if (!el) return;
    paintSetFlags();
    const html = settingsUpdateHtml();
    if (el.shownHtml === html) return;
    const had = el.contains(document.activeElement) ? document.activeElement.dataset.updateAct || '' : null;
    el.innerHTML = html;
    el.shownHtml = html;
    if (had === null) return;
    const to = $(`[data-update-act="${had}"]:not(:disabled)`, el) || $('button:not(:disabled), a[href]', el) || el.closest('.set-pane').querySelector('[data-update-auto]');
    if (to) to.focus();
  }
  if (Desk) setInterval(refreshSettingsUpdate, 60000); // keeps "Checked 5 minutes ago" true

  // The header: where saving stands, like the save pill in the top bar. "All changes saved" shows
  // for a few seconds after a change made here, then fades; "Saving…" and "Not saved" stay.
  let setFlashUntil = 0;
  let setFlashTimer = 0;
  function settingsSaved() {
    setFlashUntil = Date.now() + 3000;
    paintSettingsStatus();
  }
  function paintSettingsStatus() {
    const el = document.querySelector('#modalCard [data-set-status]'); // (runs from the save pill, too)
    if (!el) return;
    const pill = $('#savePill').classList;
    let html = '<span class="ok" aria-hidden="true">✓</span>All changes saved';
    let cls = '';
    if (settingsInvalid) (html = 'Not saved yet'), (cls = 'wait');
    else if (pill.contains('error')) (html = '<span aria-hidden="true">!</span>Not saved'), (cls = 'bad');
    else if (pill.contains('saving')) (html = 'Saving…'), (cls = 'wait'), (setFlashUntil = Math.max(setFlashUntil, Date.now() + 3000));
    const quiet = !cls && Date.now() >= setFlashUntil;
    el.className = `set-status ${cls}${quiet ? ' gone' : ''}`;
    if (el.dataset.html !== html) (el.innerHTML = html), (el.dataset.html = html);
    clearTimeout(setFlashTimer);
    if (!cls && !quiet) setFlashTimer = setTimeout(paintSettingsStatus, setFlashUntil - Date.now() + 30);
  }

  // The marks in the list: a failed backup needs you; an update is waiting.
  function setFlags() {
    return { safe: !!((Desk && Desk.backup && backupState.failed) || backupError), app: !!(Desk && updateFound(updateState)) };
  }
  function paintSetFlags() {
    const f = setFlags();
    const safe = $('[data-set-flag="safe"]', modalCard);
    if (safe) safe.hidden = !f.safe;
    const app = $('[data-set-flag="app"]', modalCard);
    if (app) {
      app.hidden = !f.app;
      app.textContent = updateState.status === 'ready' ? 'Update ready' : 'Update available';
    }
  }

  // Settings: the groups listed on the left, one group shown on the right. `focus` opens a group
  // ('you', 'timeline', 'safe', 'keys', 'app'; 'keys' also puts the keyboard in the first key box
  // to fill); else the group that needs you (a failed backup, an update), else the last one used,
  // else You.
  let setLastPane = '';
  function openSettings(focus) {
    const st = S.data.settings;
    const range = lifeRange(true);
    const autoFirst = new Date(range.first).getUTCFullYear();
    const autoLast = new Date(range.last).getUTCFullYear();
    const thisYear = new Date().getFullYear();
    const autoEndText = autoLast > thisYear ? String(autoLast) : 'today';
    const server = Store.mode === 'server';
    const keys = server && titlesOn();
    settingsInvalid = false;
    setFlashUntil = 0;
    const I = SET_ICON;
    const groups = [['you', 'You', I.you], ['timeline', 'Your timeline', I.timeline], ['safe', 'Keeping your memories safe', I.safe], ...(keys ? [['keys', 'Search keys', I.keys]] : []), ['app', 'The app', I.app]];
    const flag = (id) => (id === 'safe' ? '<span class="set-flag bad" data-set-flag="safe" hidden>Needs attention</span>' : id === 'app' ? '<span class="set-flag new" data-set-flag="app" hidden>Update ready</span>' : '');
    const tab = ([id, name, icon]) => `<button type="button" class="set-tab" role="tab" id="setT-${id}" aria-controls="setP-${id}" aria-selected="false" tabindex="-1" data-set-tab="${id}">${icon}<span>${name}</span>${flag(id)}</button>`;
    const pane = (id, html, attrs = '') => `<section class="set-pane" role="tabpanel" id="setP-${id}" aria-labelledby="setT-${id}" data-set-pane="${id}"${attrs} hidden>${html}</section>`;
    // A year box: a pencil while it's automatic; once you type a year, × takes it back to automatic.
    const yr = (n, auto) => `<span class="set-yr"><input name="${n}" id="set${n[0].toUpperCase() + n.slice(1)}" type="number" inputmode="numeric" min="1800" max="2200" placeholder="Automatic (${auto})" value="${st[n] || ''}">${I.pencil}<button type="button" class="set-yr-x" data-auto="${n}" aria-label="Back to automatic (${auto})" title="Back to automatic (${auto})" hidden>×</button></span>`;
    openModal(`<form class="settings" autocomplete="off" novalidate>
      <div class="set-head"><h2>Settings</h2><span class="set-status gone" data-set-status aria-live="polite"></span></div>
      <div class="set-shell">
        <nav class="set-nav">
          <div class="set-tabs" role="tablist" aria-orientation="vertical" aria-label="Settings">${groups.map(tab).join('')}</div>
          <div class="set-nav-foot"><button type="button" class="set-tab set-erase" data-erase title="Empties your timeline. You’re asked first, and offered a backup.">${I.erase}<span>Start over…</span></button></div>
        </nav>
        <div class="set-main">
          ${pane('you', `<h3>You</h3>
            <label class="field"><span>Your name</span><input name="name" type="text" maxlength="40" value="${esc(st.name)}" placeholder="Shown on your timeline and snapshots"></label>
            <div class="field"><span>Birthday</span><div class="date-row">${dateInputs('b', parseD(st.birth))}</div></div>
            <p class="form-err" data-err="birth" hidden></p>
            <p class="set-note">Your age is shown everywhere on the timeline.</p>`)}
          ${pane('timeline', `<h3>Your timeline</h3>
            <div class="set-sub"><h4>Years shown</h4>
              <div class="row2">
                <div class="grow"><div class="field"><label for="setStartYear">Starts in</label>${yr('startYear', autoFirst)}</div></div>
                <div class="grow"><div class="field"><label for="setEndYear">Ends in</label>${yr('endYear', autoEndText)}</div></div>
              </div>
              <p class="form-err" data-err="years" hidden></p>
              <div class="set-preview" data-preview></div>
            </div>
            <div class="set-sub"><h4>Appearance</h4><div class="seg" data-theme-seg>${['auto', 'light', 'dark']
              .map((v) => `<button type="button" data-v="${v}" class="${(st.theme || 'auto') === v ? 'on' : ''}">${v === 'auto' ? 'Match system' : v === 'light' ? 'Light' : 'Dark'}</button>`)
              .join('')}</div></div>
            ${server || S.data.events.some((ev) => ev.source) ? `<div class="set-sub"><h4 id="setSocialH">Social media layers</h4><div class="seg" role="radiogroup" aria-labelledby="setSocialH" data-social-seg>${SOCIAL_MODES
              .map(([v, t]) => `<button type="button" role="radio" data-v="${v}" class="${socialMode() === v ? 'on' : ''}" aria-checked="${socialMode() === v}" tabindex="${socialMode() === v ? 0 : -1}">${t}</button>`)
              .join('')}</div><p class="set-note" data-social-note>${esc(socialNote())}</p></div>` : ''}`)}
          ${pane('safe', `<h3>Keeping your memories safe</h3><div data-backup-row>${backupRowHtml()}</div>${storageRowHtml()}`)}
          ${keys ? pane('keys', `<h3>Search keys</h3>${titleKeysRowHtml()}`, ' data-set-keys') : ''}
          ${pane('app', `<h3>The app</h3>${
            Desk
              ? `<div data-set-update>${settingsUpdateHtml()}</div>${autoUpdateHtml()}`
              : server
                ? `<div class="set-card">${I.app}<div><p class="set-card-t" data-version>AllMyLife</p><div class="set-acts"><button type="button" class="link-btn" data-whatsnew data-version-notes>What’s new</button></div></div></div>`
                : ''
          }<div class="set-acts"><button type="button" class="link-btn" data-about>About AllMyLife</button></div>`)}
          <div class="set-foot"><button type="submit" class="btn">Done</button></div>
        </div>
      </div>
    </form>`, { cls: 'settings-card' });
    fillStorageBox();
    fillTitleKeys(modalCard, focus === 'keys');
    paintSettingsStatus();
    paintSetFlags();
    const verEl = $('[data-version]', modalCard);
    if (verEl)
      fetch('api/version').then((r) => r.json()).then((v) => {
        if (!v || !v.version) return;
        verEl.textContent = `AllMyLife ${v.version}`;
        const notes = $('[data-version-notes]', modalCard);
        if (notes) notes.textContent = `What’s new in ${v.version}`;
      }).catch(() => {});
    const form = $('form', modalCard);
    const field = (n) => $(`[name="${n}"]`, form);
    const showErr = (which, msg) => {
      const p = $(`[data-err="${which}"]`, form);
      p.textContent = msg || '';
      p.hidden = !msg;
    };
    let theme = st.theme || 'auto';
    let timer = 0;
    const histGroup = `settings:${uid()}`;
    wireDateRow(form, 'b');

    // Years shown: your own layers, shrunk, over the years, with your age under them. What the
    // timeline won't show is veiled, with a dashed edge at the year you typed. Drawn at its real
    // width, so its labels stay 12 px, and again as you type a year.
    const preview = $('[data-preview]', form);
    function drawPreview() {
      for (const n of ['startYear', 'endYear']) $(`[data-auto="${n}"]`, form).hidden = !field(n).value.trim();
      const W = preview.clientWidth;
      if (!W) return; // its group isn't shown: drawn when it is
      const sy = yearOrNull(field('startYear').value.trim());
      const ey = yearOrNull(field('endYear').value.trim());
      const s = sy ? Date.UTC(sy, 0, 1) : range.first;
      let e = ey ? Date.UTC(ey + 1, 0, 1) : range.last;
      if (e <= s) e = s + YEAR; // (an end before the start is said in words under the boxes)
      const lo = Math.min(range.first, s);
      const hi = Math.max(range.last, e);
      const pad = 4;
      const x = (t) => pad + ((t - lo) / (hi - lo)) * (W - 2 * pad);
      const f1 = (n) => n.toFixed(1);
      const byLayer = new Map();
      for (const ev of S.data.events) if (ev.start) (byLayer.get(ev.layerId) || byLayer.set(ev.layerId, []).get(ev.layerId)).push(ev);
      const lays = visibleLayers().filter((l) => byLayer.has(l.id));
      const pitch = lays.length ? Math.min(10, 64 / lays.length) : 0;
      const rowH = Math.max(2, Math.round(pitch * 1.2) / 2);
      const axisY = lays.length ? Math.round((lays.length - 1) * pitch + rowH) + 8 : 2;
      const y0 = new Date(lo).getUTCFullYear();
      const y1 = new Date(hi).getUTCFullYear();
      const step = [1, 2, 5, 10, 20, 50, 100].find((n) => (y1 - y0) / n <= 7) || 100;
      const marks = [];
      for (let y = Math.ceil((y0 + 1) / step) * step; y <= y1; y += step) marks.push(y);
      let g = '';
      for (const y of marks) g += `<line class="pv-grid" x1="${f1(x(Date.UTC(y, 0, 1)))}" y1="0" x2="${f1(x(Date.UTC(y, 0, 1)))}" y2="${axisY}"/>`;
      // Bars for periods and dots for moments, in each layer's colour; a day layer with thousands
      // of days draws one dot per pixel.
      lays.forEach((l, i) => {
        const top = i * pitch;
        const seen = new Set();
        const col = esc(l.color);
        for (const ev of byLayer.get(l.id)) {
          const ex = extent(ev);
          const a = x(ex.a);
          const b = x(ex.b);
          if (isPeriod(ev) && b - a >= 2) {
            const k = `${Math.round(a)}-${Math.round(b)}`;
            if (!seen.has(k)) seen.add(k), (g += `<rect x="${f1(a + 0.5)}" y="${f1(top)}" width="${f1(Math.max(1.5, b - a - 1))}" height="${rowH}" rx="${rowH / 2}" fill="${col}"/>`);
          } else {
            const k = `d${Math.round(a)}`;
            if (!seen.has(k)) seen.add(k), (g += `<circle cx="${f1(a)}" cy="${f1(top + rowH / 2)}" r="${Math.min(3.5, rowH / 2 + 0.5)}" fill="${col}"/>`);
          }
        }
      });
      const cutS = !!sy && s > lo;
      const cutE = !!ey && e < hi;
      if (cutS) g += `<rect class="pv-cut" x="0" y="-2" width="${f1(x(s))}" height="${axisY + 2}"/><line class="pv-edge" x1="${f1(x(s))}" y1="-2" x2="${f1(x(s))}" y2="${axisY}"/>`;
      if (cutE) g += `<rect class="pv-cut" x="${f1(x(e))}" y="-2" width="${f1(W - x(e))}" height="${axisY + 2}"/><line class="pv-edge" x1="${f1(x(e))}" y1="-2" x2="${f1(x(e))}" y2="${axisY}"/>`;
      g += `<line class="pv-axis" x1="0" y1="${axisY}" x2="${W}" y2="${axisY}"/>`;
      // The years along the line and your age under each: the years you typed first, then both
      // ends, then the marks between that still have room.
      const bp = parseD(S.data.settings.birth);
      const by = bp ? bp.y : null;
      const age = (y) => (by != null && y >= by ? (y === by ? 'Born' : `Age ${y - by}`) : '');
      const taken = [];
      const label = (t, text, ageText, cls, anchor) => {
        const X = x(t);
        const at = anchor === 'start' ? X + 18 : anchor === 'end' ? X - 18 : X;
        if (taken.some((p) => Math.abs(p - at) < 46)) return;
        taken.push(at);
        g += `<line class="pv-tick" x1="${f1(X)}" y1="${axisY}" x2="${f1(X)}" y2="${axisY + 4}"/>`;
        g += `<text class="${cls}" x="${f1(X)}" y="${axisY + 18}" text-anchor="${anchor}">${text}</text>`;
        if (ageText) g += `<text class="age ${cls}" x="${f1(X)}" y="${axisY + 34}" text-anchor="${anchor}">${ageText}</text>`;
      };
      if (cutS) label(s, sy, age(sy), 'edge', 'middle');
      if (cutE) label(e, ey, age(ey), 'edge', 'middle');
      label(lo, y0, age(y0), cutS ? 'hid' : '', 'start');
      const today = !ey && hi <= Date.now() + DAY;
      const now = ageAt(Date.now());
      label(hi, today ? 'today' : new Date(hi - 1).getUTCFullYear(), today ? (now != null && now >= 0 ? `Age ${now}` : '') : age(new Date(hi - 1).getUTCFullYear()), cutE ? 'hid' : '', 'end');
      for (const y of marks) label(Date.UTC(y, 0, 1), y, age(y), (sy && y < sy) || (ey && y > ey) ? 'hid' : '', 'middle');
      const H = axisY + (by != null ? 40 : 24);
      preview.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="Your timeline shows ${sy || autoFirst} to ${ey || autoEndText}">${g}</svg>`;
    }
    const previewRo = new ResizeObserver(() => (preview.isConnected ? drawPreview() : previewRo.disconnect()));
    previewRo.observe(preview);

    function apply() {
      clearTimeout(timer);
      const b = readDate(form, 'b');
      showErr('birth', b.err || '');
      const rawStart = field('startYear').value.trim();
      const rawEnd = field('endYear').value.trim();
      const sy = yearOrNull(rawStart);
      const ey = yearOrNull(rawEnd);
      let yearErr = '';
      if ((rawStart && !sy) || (rawEnd && !ey)) yearErr = 'Type a year from 1800 to 2200. Not saved yet.';
      else if (sy && ey && ey < sy) yearErr = 'The timeline can’t end before it starts. Not saved yet.';
      showErr('years', yearErr);
      field('startYear').classList.toggle('bad', !!(rawStart && (!sy || yearErr && ey && ey < sy)));
      field('endYear').classList.toggle('bad', !!(rawEnd && (!ey || yearErr && sy && ey < sy)));
      settingsInvalid = !!(b.err || yearErr);
      paintSettingsStatus();
      drawPreview();
      if (settingsInvalid) return false;
      const name = field('name').value.trim();
      if (name === st.name && b.s === st.birth && theme === st.theme && sy === st.startYear && ey === st.endYear) return true;
      const oldBirth = st.birth;
      const limitsChanged = sy !== st.startYear || ey !== st.endYear;
      const themeChanged = theme !== st.theme;
      Object.assign(st, { name, birth: b.s, theme, startYear: sy, endYear: ey });
      if (b.s !== oldBirth) syncBornEvent(oldBirth);
      if (themeChanged) applyTheme();
      commit('Change settings', histGroup);
      settingsSaved();
      if (limitsChanged) fitLife();
      return true;
    }
    form.addEventListener('input', (e) => {
      clearTimeout(timer);
      if (e.target.name === 'startYear' || e.target.name === 'endYear') drawPreview();
      timer = setTimeout(apply, e.target.type === 'number' ? 800 : 400);
    });
    form.addEventListener('change', apply);
    $$('[data-auto]', form).forEach((btn) =>
      btn.addEventListener('click', () => {
        const input = field(btn.dataset.auto);
        input.value = '';
        apply();
        input.focus();
      })
    );
    $$('[data-theme-seg] [data-v]', form).forEach((btn) =>
      btn.addEventListener('click', () => {
        theme = btn.dataset.v;
        $$('[data-theme-seg] button', form).forEach((x) => x.classList.toggle('on', x === btn));
        apply();
      })
    );
    // Social media on their own layers, shared or on one: memories already imported move at once, as their own Undo step.
    $$('[data-social-seg] [data-v]', form).forEach((btn) =>
      btn.addEventListener('click', () => {
        const shared = btn.dataset.v;
        if (shared === socialMode()) return;
        apply();
        const mv = socialMoves(shared);
        setSocialLayers(shared);
        commit(socialLabel(shared));
        settingsSaved();
        if (FB.open) {
          Object.assign(FB, { shared, sharedPicked: false }); // an open import screen follows
          fbiFill();
        }
        $$('[data-social-seg] button', form).forEach((x) => {
          x.classList.toggle('on', x === btn);
          x.setAttribute('aria-checked', String(x === btn));
          x.tabIndex = x === btn ? 0 : -1;
        });
        $('[data-social-note]', form).textContent = socialNote();
        if (mv.length) toast(`Moved ${andList(mv.map((m) => fpl(m.n, `${m.name} memory`, `${m.name} memories`)))} to ${shared === 'one' ? 'one layer' : shared === 'shared' ? 'the shared layers' : 'their own layers'}`, { label: 'Undo', fn: undo });
      })
    );
    // Arrow keys pick the other choice, as in any radio group (and don't move the timeline).
    const socialSeg = $('[data-social-seg]', form);
    if (socialSeg) {
      socialSeg.addEventListener('keydown', (e) => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        const i = SOCIAL_MODES.findIndex(([v]) => v === socialMode());
        const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
        const next = $(`[data-v="${SOCIAL_MODES[(i + step + SOCIAL_MODES.length) % SOCIAL_MODES.length][0]}"]`, socialSeg);
        next.click();
        next.focus();
      });
    }
    const tabs = $$('[data-set-tab]', form);
    const showPane = (id, focusTab) => {
      if (!tabs.some((t) => t.dataset.setTab === id)) id = 'you';
      setLastPane = id;
      for (const t of tabs) {
        const on = t.dataset.setTab === id;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
        $(`[data-set-pane="${t.dataset.setTab}"]`, form).hidden = !on;
        if (on && focusTab) t.focus();
      }
      if (id === 'timeline') drawPreview();
    };
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => showPane(t.dataset.setTab));
      t.addEventListener('keydown', (e) => {
        const k = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
        if (k === undefined) return;
        e.preventDefault();
        e.stopPropagation(); // (the arrows don't move the timeline)
        showPane(tabs[(k + tabs.length) % tabs.length].dataset.setTab, true);
      });
    });
    const needs = setFlags();
    showPane(focus || (needs.safe ? 'safe' : needs.app ? 'app' : setLastPane) || 'you');

    modalOnClose = () => apply();
    form.addEventListener('click', async (e) => {
      if (e.target.closest('[data-backup]')) {
        apply();
        await exportData();
        refreshBackupRow();
      } else if (e.target.closest('[data-backup-show]')) {
        const shown = await Desk.backup.show();
        if (!shown) toast('That backup file isn’t there any more. Is the drive plugged in?');
      } else if (e.target.closest('[data-restore]')) {
        if (!apply()) return showProblem();
        closeModal(true);
        pickRestoreFile();
      } else if (e.target.closest('[data-about]')) {
        apply();
        openAbout();
      } else if (e.target.closest('[data-whatsnew], [data-update-act="notes"]')) apply();
    });
    $('[data-erase]', form).addEventListener('click', async () => {
      apply();
      const ok = await confirmErase();
      if (!ok) return;
      S.data = freshData(S.data.settings);
      syncBornEvent('');
      commit('Start over');
      LLListUI.forget();
      fitLife(false);
      // One toast slot: where the backup went and Undo share it.
      toast(`${ok.backup ? `${ok.backup} · ` : ''}Your timeline is empty again`, { label: 'Undo', fn: undo });
    });
    // Not saved because of a year or birthday that isn't right: show its page and put the keyboard there.
    const showProblem = () => {
      const err = $$('[data-err]', form).find((p) => !p.hidden);
      const pane = err && err.closest('[data-set-pane]');
      if (!pane) return;
      if (pane.hidden) showPane(pane.dataset.setPane);
      const bad = $('input.bad', pane) || $('input', err.closest('.field, .set-row') || pane);
      if (bad) bad.focus();
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (apply()) closeModal(true);
      else showProblem();
    });
  }

  // Start over: a clear warning, with a backup saved first (ticked by default). Resolves
  // { backup: 'in <folder>' | '' } once it's safe to erase, or null. On the desktop it waits until
  // the backup file is really written; a cancelled or failed save erases nothing and says why.
  function confirmErase() {
    const n = S.data.events.length;
    const np = S.data.people.length;
    const extra = `${np ? `, ${plural(np, 'person', 'people')} and their profiles` : ''}${S.data.chapters.length ? ', your chapters' : ''}`;
    const keep = n || np; // anything worth a backup
    return new Promise((r) => {
      let settled = false;
      const resolve = (v) => {
        if (!settled) (settled = true), r(v);
      };
      openModal(
        `<h2>Start over with an empty timeline?</h2>
        <p class="erase-warn"><b>Everything on your timeline will be deleted:</b> ${n ? `all ${plural(n, 'memory', 'memories')}` : 'your layers'}${extra}, and your layers and color codes go back to the starting set. Only your name, birthday and timeline years are kept.${LLListUI.state().list ? ' The list you haven’t finished adding is forgotten too.' : ''}</p>
        ${keep ? `<label class="check erase-backup"><input type="checkbox" data-backup checked><span>Save a backup file first <em>(recommended)</em><small>You can bring everything back later with Settings → Restore from backup.</small></span></label>` : ''}
        <p class="form-err erase-msg" data-erase-msg role="alert" hidden></p>
        <div class="modal-actions"><span class="sp"></span>
          <button type="button" class="btn" data-no>Cancel</button>
          <button type="button" class="btn danger" data-yes>${keep ? 'Back up and erase' : 'Erase everything'}</button>
        </div>`,
        { onClose: () => resolve(null) }
      );
      const box = $('[data-backup]', modalCard);
      const yes = $('[data-yes]', modalCard);
      const msg = $('[data-erase-msg]', modalCard);
      if (box)
        box.addEventListener('change', () => {
          yes.textContent = box.checked ? 'Back up and erase' : 'Erase everything';
          msg.hidden = true;
        });
      $('[data-no]', modalCard).addEventListener('click', () => closeModal());
      yes.addEventListener('click', async () => {
        let backup = '';
        if (box && box.checked) {
          yes.disabled = true;
          box.disabled = true;
          yes.textContent = 'Saving backup…';
          msg.hidden = true;
          const saved = await exportData({ wait: true, stillWanted: () => !settled && yes.isConnected });
          if (settled || !yes.isConnected) return; // this window was closed meanwhile: erase nothing
          if (!saved.ok) {
            // No backup, no erase: the window stays open, says why, and the person decides again.
            yes.disabled = false;
            box.disabled = false;
            yes.textContent = box.checked ? 'Back up and erase' : 'Erase everything';
            msg.textContent = saved.msg || 'The backup wasn’t saved, so nothing was erased.';
            msg.hidden = false;
            return;
          }
          backup = saved.where ? `Backup saved ${saved.where}` : saved.handed ? 'Backup sent to your browser’s downloads' : '';
        }
        closeModal(true);
        resolve({ backup });
      });
      $('[data-no]', modalCard).focus();
    });
  }

  const REPO_URL = 'https://github.com/alistotleLB/AllMyLife';
  function openAbout() {
    const local = Store.mode === 'server';
    openModal(`<div class="about">
        <button type="button" class="x about-x" data-close aria-label="Close">×</button>
        <img class="about-icon" src="icon.svg" alt="" width="64" height="64">
        <h2>AllMyLife</h2>
        <p class="about-version" data-about-version>${local ? 'Version …' : 'Version not available when opened straight from its file'}</p>
        ${updateRowHtml()}
        <p class="about-tag">Your life, layer by layer.</p>
        <p class="about-credit">Created by Ali Chehade Farhat</p>
        <p class="about-link">${local ? '<a href="#" data-whatsnew>What’s new</a> · ' : ''}<a href="${REPO_URL}" target="_blank" rel="noopener noreferrer">AllMyLife on GitHub</a></p>
        <p class="about-data">Map from Natural Earth. Places from <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames</a> (CC BY 4.0).</p>
        <p class="about-note">${local ? `Your memories and photos stay on this computer. ${SONG_PRIVACY}` : 'Start AllMyLife with <code>Start AllMyLife.cmd</code> to keep your memories safely in files.'}</p>
        <div class="modal-actions"><span class="sp"></span><button type="button" class="btn primary" data-close>Done</button><span class="sp"></span></div>
      </div>`);
    if (local) {
      const el = $('[data-about-version]', modalCard);
      fetch('api/version').then((r) => r.json()).then((v) => { el.textContent = `Version ${v.version}`; }).catch(() => { el.textContent = 'Version unknown'; });
    }
  }

  // ---- What's new ----
  // Always everything since the version you had, however many versions were skipped (Ali's rule, 18 Dec 2026).
  // Before updating: openUpdateDialog (above), from the new version's CHANGELOG.md on GitHub.
  // After updating: once, the first time a new version opens, from CHANGELOG.md (/api/whats-new);
  // About opens the same again (settings.updatedFrom).
  function whatsNewListHtml(items) {
    return `<ul class="whatsnew-list">${items
      .map((t) => {
        const i = t.indexOf(': ');
        return `<li>${i > 0 && i < 48 ? `<b>${esc(t.slice(0, i))}</b>: ${esc(t.slice(i + 2))}` : esc(t)}</li>`;
      })
      .join('')}</ul>`;
  }
  function openWhatsNew({ version, changes }, since) {
    openModal(`<div class="snap-head"><h2>What’s new in AllMyLife ${esc(version || '')}</h2><button type="button" class="x" data-close aria-label="Close">×</button></div>
      ${changes.length > 1 ? `<p class="update-since">Everything that’s changed since ${esc(since)}:</p>` : ''}
      <div class="update-changes">${changesHtml(changes)}</div>
      <div class="modal-actions"><span class="sp"></span><button type="button" class="btn primary" data-close>Done</button></div>`);
  }
  async function fetchWhatsNew(since) {
    try {
      const r = await fetch(`api/whats-new${since ? `?since=${encodeURIComponent(since)}` : ''}`, { cache: 'no-store' });
      const wn = r.ok ? await r.json() : null;
      return wn && wn.version && Array.isArray(wn.changes) ? wn : null;
    } catch {
      return null;
    }
  }
  const versionNum = (v) => String(v || '0.0.0').split('.').reduce((n, x) => n * 1000 + (Number(x) || 0), 0);
  function setSeenVersion(v) {
    const st = S.data && S.data.settings;
    if (!st || st.seenVersion === v) return;
    if (st.seenVersion && versionNum(st.seenVersion) < versionNum(v)) st.updatedFrom = st.seenVersion;
    else delete st.updatedFrom;
    st.seenVersion = v;
    S.data.updatedAt = nowIso();
    histSync(); // not an Undo step
    Store.schedule();
  }
  // fresh: a brand-new timeline (welcome screen), so there is nothing "new" to show yet.
  async function maybeShowWhatsNew(fresh) {
    if (Store.mode !== 'server' || !S.data) return;
    const seen = S.data.settings.seenVersion;
    const wn = await fetchWhatsNew(seen);
    if (!wn || !S.data) return;
    if (seen === wn.version) return;
    setSeenVersion(wn.version);
    if (fresh || (seen && versionNum(seen) > versionNum(wn.version))) return;
    if (!wn.changes.length || T.on || S.data.settings.tourDone === false || !modal.hidden) return;
    openWhatsNew(wn, seen);
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-whatsnew]');
    if (!a) return;
    e.preventDefault();
    const since = S.data && S.data.settings.updatedFrom;
    fetchWhatsNew(since).then((wn) => wn && openWhatsNew(wn, since));
  });

  function openHelp() {
    openModal(`<div class="snap-head"><h2>Tips &amp; shortcuts</h2><button type="button" class="x" data-close aria-label="Close">×</button></div>
      <h3 class="help-h">Add memories</h3>
      <ul class="help-tips">
        <li><b>Click anywhere on a layer</b> to add a memory at that point in time. Everything you type is saved as you go — there’s no Save button to forget.</li>
        <li><b>Can’t remember when?</b> Leave the year empty and the memory waits in <b>Unplaced</b>. Only know the year? That’s enough — month and day are optional.</li>
        <li><b>Photos:</b> drop a whole batch on the timeline (or ⋯ → Add photos) and each lands on the day it was taken — with its place, if your phone recorded it. Photos taken close together become one memory.</li>
        <li><b>Facebook, Instagram and X:</b> ⋯ → Import from social media lets you pick Facebook, Instagram or X, then brings the posts, photos and videos in your backup onto new layers. Each can have layers of its own or share Facebook’s; you can change that later in Settings. You see where they’ll land on the timeline before anything is added.</li>
        <li><b>Chapters</b> are the big stretches of your life (“University”, “Canada”). Add them in the strip under the dates, or right-click the timeline; click one to zoom to it.</li>
        <li><b>People:</b> open <b>People</b> in the bar under the timeline to see everyone, add someone with <b>Add person</b>, and open their profile: photo, how you met, contact details and every memory you share. Add people to a memory in its form.</li>
          <li><b>Tags:</b> add them in a memory’s form. Click a person or a tag on a memory, or a tag in the bar under the timeline, to light up everything with them.</li>
        <li><b>Places:</b> give a memory a town or country, or pick a spot on the map. <b>⋯ → Your map</b> shows everywhere your life has been — it works without the internet.</li>
      </ul>
      <h3 class="help-h">Change memories</h3>
      <ul class="help-tips">
        <li><b>Double-click a memory</b> to edit it. <b>Right-click</b> it to change its color or layer, tag it, duplicate it or delete it.</li>
        <li><b>Drag a memory</b> to move it to another time or layer. <b>Drag either end of a bar</b> to change when it started or ended. It moves a year at a time when you’re zoomed out, and a month or a day at a time as you zoom in. Press Esc mid-drag to put it back.</li>
        <li><b>Pick several</b> with <b>Shift + click</b>, or <b>Shift + drag</b> a box around them. Then change them all from the bar at the bottom, or drag one to move them all.</li>
        <li><b>Undo anything</b> with Ctrl + Z — many steps back, even after closing AllMyLife. Ctrl + Y puts it back again.</li>
      </ul>
      <h3 class="help-h">Move around</h3>
      <ul class="help-tips">
        <li><b>Drag along the years</b> at the top to scrub through your life: a card follows the line with your age, the country you lived in and a post from that month, picked at random. Let go to keep it there; Esc closes it.</li>
        <li><b>Scroll</b> to travel through time (or drag an empty spot). Hold <b>Alt</b> while scrolling to zoom. Scroll over the layer names, or hold <b>Shift</b>, to move between layers. The arrow by a layer’s name folds it into a thin strip.</li>
        <li><b>Search</b> for words, people and places, or for a time: “2011”, “1990s”, “June 2011”, “age 15”, or a chapter’s name.</li>
      </ul>
      <h3 class="help-h">See and keep your story</h3>
      <ul class="help-tips">
        <li><b>Play</b> shows your life as a slideshow — all of it, a chapter, a layer, or the times with one person. <b>⋯ → Your life in numbers</b> has your life in weeks and where the time went.</li>
        <li><b>On this day</b> (press <b>T</b>, or ⋯ → On this day) shows what happened on today’s date in earlier years. Only memories with a full date can show there. ‹ and › go to the day before and after.</li>
        <li><b>Your photos</b> (press <b>P</b>, or ⋯ → Your photos) shows every photo and video in your memories, in the order of your life. Point at one to see its memory on the timeline; tick photos to make a memory from them or add them to one.</li>
        <li><b>Settings → Back up now</b> saves your timeline and all your photos in one file. <b>Restore from backup</b> puts it all back.</li>
      </ul>
      <h3 class="help-h">Keyboard shortcuts</h3>
      <div class="help-grid">
        <kbd>N</kbd><span>New memory</span>
        <kbd>F</kbd><span>Whole life</span>
        <kbd>T</kbd><span>On this day</span>
        <kbd>P</kbd><span>Your photos</span>
        <kbd>+</kbd><span>Zoom in</span>
        <kbd>−</kbd><span>Zoom out</span>
        <kbd>Alt + scroll</kbd><span>Zoom in and out</span>
        <kbd>Shift + scroll</kbd><span>Move between layers</span>
        <kbd>← →</kbd><span>Move through time (or between photos and days)</span>
        <kbd>/</kbd><span>Search</span>
        <kbd>Ctrl Z</kbd><span>Undo</span>
        <kbd>Ctrl Y</kbd><span>Redo</span>
        <kbd>Shift + click</kbd><span>Pick several memories</span>
        <kbd>Delete</kbd><span>Delete the picked memories</span>
        <kbd>Space</kbd><span>Pause or play (in Play)</span>
        <kbd>Esc</kbd><span>Close, or clear what’s picked or lit up</span>
      </div>`);
  }

  // ═══════════════════════════════════════════════════════════ snapshot (whole-life picture)
  let snapUrl = null;
  // Desktop: "Save picture…" opens a Save window; main.cjs says where the picture went (once, here).
  if (Desk && Desk.snapshot) {
    Desk.snapshot.onState((s) => {
      if (!s) return;
      if (s.outcome === 'completed') toast(`Picture saved in ${shortPath(s.folder || '', 46)}`, { label: 'Show', fn: () => Desk.snapshot.show() });
      else if (s.outcome === 'failed') toast('The picture wasn’t saved. Try again, or pick another folder.');
    });
  }
  async function buildSnapshot() {
    const W = 1800;
    const SCALE = 2;
    const g = 210;
    const t = themeColors();
    const range = lifeRange();
    const L = computeLayout(range, W, { g, noDim: true, snapshot: true });

    // Pictures inside an exported image must be embedded, so fetch the thumbnails first.
    const names = new Set();
    for (const ln of L.lanes) for (const it of ln.items) if (it.cover && (it.th || it.s)) names.add(it.cover.thumb);
    const embedded = new Map();
    await Promise.all(
      Array.from(names).map(async (n) => {
        try {
          const r = await fetch(thumbSrc(n));
          if (r.ok) embedded.set(n, await blobToDataUrl(await r.blob()));
        } catch {
          /* leave a placeholder */
        }
      })
    );

    const HEAD = 116;
    const FOOT = 50;
    const CH = L.ch.rows ? L.ch.h : 0;
    const H = HEAD + AXIS_H + CH + Math.max(L.height, 40) + FOOT;
    const st = S.data.settings;
    const title = st.name ? `${st.name}’s life` : 'My life';
    const placed = S.data.events.filter((e) => e.start);
    const sub = `${new Date(range.first).getUTCFullYear()} – ${range.limitedEnd ? st.endYear : 'today'}   ·   ${plural(placed.length, 'memory', 'memories')}   ·   ${plural(L.lanes.length, 'layer', 'layers')}`;
    const legend = [];
    let lx = W - 32;
    const usedColors = new Set(placed.filter((e) => !e.hex && evCode(e) && L.lanes.some((ln) => ln.layer.id === e.layerId)).map((e) => evCode(e).id));
    for (const c of [...S.data.colors].filter((c) => usedColors.has(c.id)).reverse()) {
      const w = textW(c.name, `500 13px ${FONT}`) + 22;
      lx -= w;
      legend.push(`<circle cx="${r1(lx + 6)}" cy="84" r="6" fill="${c.hex}"/><text x="${r1(lx + 17)}" y="88.5" font-size="13" font-weight="500" fill="${t.muted}">${esc(c.name)}</text>`);
      lx -= 14;
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W * SCALE}" height="${H * SCALE}" viewBox="0 0 ${W} ${H}" font-family='${FONT}'>
      <rect width="${W}" height="${H}" fill="${t.bg}"/>
      <text x="32" y="58" font-size="30" font-weight="700" fill="${t.text}">${esc(title)}</text>
      <text x="32" y="89" font-size="15" font-weight="500" fill="${t.muted}">${esc(sub)}</text>
      ${legend.join('')}
      <g transform="translate(0 ${HEAD})">${axisMarkup(L, t, true)}</g>
      ${CH ? `<g transform="translate(0 ${HEAD + AXIS_H})">${chaptersMarkup(L, t, true)}</g>` : ''}
      <g transform="translate(0 ${HEAD + AXIS_H + CH})">${lanesMarkup(L, t, { snapshot: true, img: (n) => embedded.get(n) || null })}</g>
      <text x="32" y="${H - 20}" font-size="12" fill="${t.faint}">AllMyLife · snapshot taken ${esc(todayLabel())}</text>
    </svg>`;
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('the picture could not be drawn'));
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    });
    const canvas = document.createElement('canvas');
    canvas.width = W * SCALE;
    canvas.height = H * SCALE;
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('the picture could not be saved'))), 'image/png')
    );
  }

  async function openSnapshot() {
    openModal(
      `<div class="snap-head"><h2>Snapshot of your life</h2><span class="sp"></span><button type="button" class="x" data-close aria-label="Close">×</button></div>
      <div class="snap-body"><div class="snap-loading">Developing your snapshot…</div></div>
      <div class="modal-actions">
        <span class="hint">Every visible layer, with photo thumbnails.</span><span class="sp"></span>
        <button type="button" class="btn" data-copy disabled>Copy image</button>
        <button type="button" class="btn primary" data-dl disabled>Save picture…</button>
      </div>`,
      {
        wide: true,
        onClose: () => {
          if (snapUrl) URL.revokeObjectURL(snapUrl);
          snapUrl = null;
        },
      }
    );
    const card = modalCard;
    try {
      const blob = await buildSnapshot();
      if (modal.hidden || !$('.snap-body', card)) return;
      if (snapUrl) URL.revokeObjectURL(snapUrl);
      snapUrl = URL.createObjectURL(blob);
      $('.snap-body', card).innerHTML = `<img src="${snapUrl}" alt="A picture of your whole AllMyLife">`;
      const dl = $('[data-dl]', card);
      const cp = $('[data-copy]', card);
      dl.disabled = false;
      cp.disabled = false;
      dl.addEventListener('click', () => download(blob, `AllMyLife snapshot ${todayFileStamp()}.png`));
      cp.addEventListener('click', async () => {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          toast('Snapshot copied — paste it anywhere');
        } catch {
          toast('Copying isn’t available here — use Save picture instead');
        }
      });
    } catch (err) {
      const body = $('.snap-body', card);
      if (body) body.innerHTML = `<p class="form-err">Couldn’t make the snapshot: ${esc(err.message)}</p>`;
    }
  }

  // ═══════════════════════════════════════════════════════════ export / import
  // Returns the blob: address, which main.cjs echoes back for a backup (so Start over knows its own).
  // keep: the caller revokes it (once the Save window is answered).
  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return a.href;
  }
  // One file with everything: the timeline and every photo (made by the server as a .zip).
  // opts.wait (Start over, which erases right after): download the whole backup before returning
  // and say nothing on success, since Start over's own toast says where it went. On the desktop it
  // also waits for the Save window and the file write: main.cjs reports how the download ended.
  // Returns { ok, where: 'in <folder>' | '', msg: why not, for Start over's window }.
  // The browser version can't see where the file went, so it notes the time it was handed over.
  async function exportData(opts = {}) {
    const deskBackup = !!(Desk && Desk.backup);
    const handedOver = () => {
      if (deskBackup) return;
      lsSet(LS_LAST_BACKUP, String(Date.now()));
      refreshBackupRow();
    };
    const fail = (msg) => {
      if (!opts.wait) toast(msg);
      return { ok: false, where: '', msg: `${msg} Nothing was erased.` };
    };
    if (Store.mode !== 'server') {
      const jsonBlob = new Blob([fileText(S.data, 2)], { type: 'application/json' });
      if (opts.wait && deskBackup) return waitForSave(jsonBlob, `AllMyLife backup ${backupFileStamp()}.json`);
      download(jsonBlob, `AllMyLife backup ${backupFileStamp()}.json`);
      handedOver();
      if (!opts.wait) toast('Backup downloaded');
      return { ok: true, where: '', handed: true, msg: '' };
    }
    // The backup is made from the saved file, so wait until the latest changes are in it.
    await Store.flush();
    for (let i = 0; i < 50 && (Store.saving || Store.dirty) && !Store.blocked; i++) {
      await new Promise((r) => setTimeout(r, 100));
      if (!Store.saving && Store.dirty) await Store.flush();
    }
    if (Store.saving || Store.dirty) return fail('Your latest changes aren’t saved yet, so a backup would miss them. Try again in a moment.');
    const unreachable = (err) => (err.message === 'Failed to fetch' ? (Desk ? 'AllMyLife can’t reach its save folder' : 'AllMyLife’s black window seems to be closed') : err.message);
    let info;
    try {
      const r = await fetch('api/backup.zip?check=1', { cache: 'no-store' });
      if (r.status === 404) throw new Error('AllMyLife’s black window needs a restart to make backups — close it and start AllMyLife again');
      if (!r.ok) throw new Error(`the server answered ${r.status}`);
      info = await r.json();
    } catch (err) {
      backupError = unreachable(err);
      return fail(`Couldn’t make a backup: ${backupError}.`);
    }
    backupError = '';
    const mb = info.bytes / 1048576;
    const files = [info.photos ? plural(info.photos, 'photo', 'photos') : '', info.videos ? plural(info.videos, 'video', 'videos') : ''].filter(Boolean).join(' and ');
    const what = `your timeline${files ? ` and ${files}` : ''}`;
    const name = `AllMyLife backup ${backupFileStamp()}.zip`;
    // Desktop: the Save window saves the file as the server writes it (a big backup is never held in
    // the page); main.cjs reports how the download ended.
    if (opts.wait && deskBackup) return waitForSave(new URL(`api/backup.zip?t=${Date.now()}`, location.href).href, name);
    if (opts.wait) {
      let blob;
      try {
        const r = await fetch(`api/backup.zip?t=${Date.now()}`, { cache: 'no-store' });
        if (!r.ok) throw new Error(`the server answered ${r.status}`);
        blob = await r.blob();
      } catch (err) {
        backupError = unreachable(err);
        return fail(`Couldn’t make a backup: ${backupError}.`);
      }
      // Start over was closed while the backup was being made: don't save it.
      if (opts.stillWanted && !opts.stillWanted()) return { ok: false, where: '', msg: '' };
      download(blob, name);
      handedOver();
      return { ok: true, where: '', handed: true, msg: '' };
    }
    const a = document.createElement('a');
    a.href = `api/backup.zip?t=${Date.now()}`;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    handedOver();
    toast(`Backing up ${what} into one file (${mb < 1 ? 'under 1 MB' : mb < 1000 ? `${Math.round(mb)} MB` : `${(mb / 1024).toFixed(1)} GB`})`);
    return { ok: true, where: '', msg: '' };

    // Desktop: Windows' Save window asks where; erase only once this file (matched by its address,
    // which is its own, since a Back up now may still be writing) is really written.
    async function waitForSave(url, name) {
      if (backupWaiter) backupWaiter.resolve({ outcome: 'cancelled', folder: '' }); // never two waiting at once
      const waiter = { url, resolve: null };
      const ended = new Promise((res) => (waiter.resolve = res));
      backupWaiter = waiter;
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      const d = await ended;
      // Start over was closed while its Save window was open: nothing is erased, but say where the file went.
      if (opts.stillWanted && !opts.stillWanted()) {
        if (d.outcome === 'completed') toast(`Backup saved in ${shortPath(d.folder || '', 46)} · Nothing was erased`, { label: 'Show', fn: () => Desk.backup.show() });
        return { ok: false, where: '', msg: '' };
      }
      if (d.outcome === 'completed') return { ok: true, where: d.folder ? `in ${shortPath(d.folder, 40)}` : '', msg: '' };
      if (d.outcome === 'cancelled') return { ok: false, where: '', msg: 'No backup was saved, because the Save window was closed. Nothing was erased.' };
      return {
        ok: false,
        where: '',
        msg: `The backup couldn’t be saved${d.folder ? ` to ${shortPath(d.folder, 46)}` : ''}, so nothing was erased. Plug the drive in, or pick another place, then try again.`,
      };
    }
  }

  // Reading a backup .zip in the browser, one piece at a time (no need to load it all). A backup past
  // 4 GB or 65,535 files has ZIP64 records (writeZip in server.js; the server reads them in zipIndex).
  async function readZip(file) {
    const tailLen = Math.min(file.size, 65557);
    const tailAt = file.size - tailLen;
    const tail = new DataView(await file.slice(tailAt).arrayBuffer());
    let eocd = -1;
    for (let i = tailLen - 22; i >= 0; i--) {
      if (tail.getUint32(i, true) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Error('it isn’t a zip file');
    let count = tail.getUint16(eocd + 10, true);
    let cdSize = tail.getUint32(eocd + 12, true);
    let cdOff = tail.getUint32(eocd + 16, true);
    if (tailAt + eocd >= 20) {
      const loc = new DataView(await file.slice(tailAt + eocd - 20, tailAt + eocd).arrayBuffer());
      if (loc.getUint32(0, true) === 0x07064b50) {
        const at = Number(loc.getBigUint64(8, true));
        const rec = new DataView(await file.slice(at, at + 56).arrayBuffer());
        if (rec.byteLength < 56 || rec.getUint32(0, true) !== 0x06064b50) throw new Error('the zip file is damaged');
        count = Number(rec.getBigUint64(32, true));
        cdSize = Number(rec.getBigUint64(40, true));
        cdOff = Number(rec.getBigUint64(48, true));
      }
    }
    const cd = new DataView(await file.slice(cdOff, cdOff + cdSize).arrayBuffer());
    const dec = new TextDecoder();
    const entries = [];
    let p = 0;
    for (let i = 0; i < count && p + 46 <= cd.byteLength; i++) {
      if (cd.getUint32(p, true) !== 0x02014b50) throw new Error('the zip file is damaged');
      const nlen = cd.getUint16(p + 28, true);
      const xlen = cd.getUint16(p + 30, true);
      const e = {
        method: cd.getUint16(p + 10, true),
        csize: cd.getUint32(p + 20, true),
        usize: cd.getUint32(p + 24, true),
        lho: cd.getUint32(p + 42, true),
        name: dec.decode(new Uint8Array(cd.buffer, p + 46, nlen)).split('\\').join('/'),
      };
      // Values that read 0xffffffff are in the ZIP64 extra field (id 1), in this order.
      const x0 = p + 46 + nlen;
      for (let q = x0; q + 4 <= x0 + xlen && q + 4 <= cd.byteLength; q += 4 + cd.getUint16(q + 2, true)) {
        if (cd.getUint16(q, true) !== 1) continue;
        let r = q + 4;
        const stop = Math.min(r + cd.getUint16(q + 2, true), cd.byteLength);
        for (const k of ['usize', 'csize', 'lho']) {
          if (e[k] === 0xffffffff && r + 8 <= stop) {
            e[k] = Number(cd.getBigUint64(r, true));
            r += 8;
          }
        }
        break;
      }
      entries.push(e);
      p += 46 + nlen + xlen + cd.getUint16(p + 32, true);
    }
    const blobOf = async (e, type = '') => {
      const h = new DataView(await file.slice(e.lho, e.lho + 30).arrayBuffer());
      const at = e.lho + 30 + h.getUint16(26, true) + h.getUint16(28, true);
      const raw = file.slice(at, at + e.csize);
      if (e.method === 0) return raw.slice(0, raw.size, type);
      if (e.method === 8) return new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob().then((b) => b.slice(0, b.size, type));
      throw new Error('it uses a kind of compression AllMyLife can’t read');
    };
    return { entries, blobOf };
  }
  const MIME_OF = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', bmp: 'image/bmp' };

  // Restore from backup…: the desktop app asks with its own Open window, which starts in the folder
  // of the last backup; the browser version uses the hidden file input. Both end in restoreFile().
  let restorePicking = false;
  async function pickRestoreFile() {
    if (!(Desk && Desk.backup && Desk.backup.pickRestore)) return $('#importFile').click();
    if (restorePicking) return; // one restore at a time
    restorePicking = true;
    try {
      await pickAndRestore();
    } finally {
      restorePicking = false;
    }
  }
  async function pickAndRestore() {
    let picked;
    try {
      picked = await Desk.backup.pickRestore();
    } catch {
      picked = null;
    }
    if (!picked || picked.canceled) return;
    if (picked.error) return toast(picked.error);
    // The server reads the backup where it is: first the timeline inside it, then, after Replace,
    // its photos and videos straight into the photos folder. A big backup on a slow drive can take a
    // moment to open: after a short pause a locked "Reading your backup…" dialog says so.
    const base = `api/restore/${encodeURIComponent(picked.token)}`;
    const why = async (r) => (r.status === 422 ? (await r.text()) || 'AllMyLife couldn’t read it' : r.status === 404 ? 'it was chosen too long ago. Choose it again' : 'AllMyLife couldn’t read it');
    let info;
    let data;
    let busy = false;
    const slow = setTimeout(() => {
      if (!modal.hidden) return; // another dialog is open: don't cover it
      busy = true;
      openModal('<div data-restore-busy><h2>Restoring your backup</h2><p>Reading your backup…</p></div>', { locked: true });
    }, 300);
    try {
      const r = await fetch(`${base}/timeline`, { cache: 'no-store' });
      if (!r.ok) throw new Error(await why(r));
      info = await r.json();
      data = normalize(info.timeline);
    } catch (err) {
      return toast(`That file couldn’t be restored: ${err.message === 'Failed to fetch' || !err.message ? 'AllMyLife couldn’t read it' : err.message}`);
    } finally {
      clearTimeout(slow);
      if (busy && $('[data-restore-busy]', modalCard)) closeModal(true);
    }
    // One answer per line: { done, total } as it goes, then { failed, end } or { error }.
    const putBack = async (prog) => {
      const r = await fetch(`${base}/media`, { method: 'POST', cache: 'no-store' });
      if (!r.ok) throw new Error(await why(r));
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = '';
      let last = null;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        for (let i; (i = buf.indexOf('\n')) >= 0; ) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 1);
          if (!line) continue;
          last = JSON.parse(line);
          if (last.total) prog(last.done, last.total);
        }
      }
      if (!last || (!last.end && !last.error)) throw new Error('AllMyLife stopped reading it');
      // Stopped part-way (a full disk): the files not reached count as not put back.
      return last.failed + (last.error ? last.total - last.done : 0);
    };
    await replaceWithBackup({ name: picked.name, data, nPhotos: info.photos, nVideos: info.videos, files: info.files, putBack });
  }
  $('#importFile').addEventListener('change', (e) => {
    const input = e.target;
    const file = input.files && input.files[0];
    input.value = '';
    if (file) restoreFile(file);
  });
  // "AllMyLife backup 2026-12-03.zip" (or one saved by LifeLine, the app's old name) -> "Saved 3 December 2026. ",
  // or '' for any other name.
  function backupSavedText(name) {
    const m = /^(?:AllMyLife|LifeLine) backup (\d{4})-(\d{2})-(\d{2})/i.exec(name || '');
    if (!m) return '';
    const d = new Date(+m[1], +m[2] - 1, +m[3]);
    if (isNaN(d) || d.getMonth() !== +m[2] - 1) return '';
    return `Saved ${d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}. `;
  }

  async function restoreFile(file) {
    let data;
    let zip = null;
    let photoEntries = [];
    try {
      if (/\.zip$/i.test(file.name) || /zip/.test(file.type)) {
        zip = await readZip(file);
        // Backups saved before the app was renamed (LifeLine, up to 1.15.0) hold lifeline.json instead.
        const timelineIn = (re) => zip.entries.find((x) => re.test(x.name) && !/(^|\/)backups\//i.test(x.name));
        const je = timelineIn(/(^|\/)allmylife\.json$/i) || timelineIn(/(^|\/)lifeline\.json$/i);
        if (!je) throw new Error('there’s no timeline inside it');
        data = normalize(JSON.parse(await (await zip.blobOf(je)).text()));
        photoEntries = zip.entries.filter((x) => {
          const m = /(?:^|\/)photos\/([^/]+)$/.exec(x.name);
          return m && (PHOTO_NAME.test(m[1]) || VIDEO_NAME.test(m[1]));
        });
      } else data = normalize(JSON.parse(await file.text()));
    } catch (err) {
      toast(`That file couldn’t be restored: ${err.message}`);
      return;
    }
    const isVideo = (x) => VIDEO_NAME.test(x.name.split('/').pop());
    const nVideos = photoEntries.filter(isVideo).length;
    // Uploaded one at a time (the browser version: the server can't open a file picked in the page).
    const putBack = async (prog) => {
      if (Store.mode !== 'server') {
        toast(`The ${nVideos ? 'photos and videos' : 'photos'} in this backup need AllMyLife started with “Start AllMyLife.cmd” — only the timeline was restored.`);
        return 0;
      }
      let failed = 0;
      for (const [i, x] of photoEntries.entries()) {
        const name = x.name.split('/').pop();
        prog(i, photoEntries.length);
        try {
          if (await havePhoto(name)) continue; // already here (havePhoto reads each answer: see drained)
          if (VIDEO_NAME.test(name)) {
            // Streamed in (a video can be far bigger than a photo); blobOf gives a slice of the zip, not a copy.
            const type = /\.webm$/.test(name) ? 'video/webm' : 'video/mp4';
            const r = await drained(await fetch(`api/videos/${name}`, { method: 'PUT', headers: { 'Content-Type': type }, body: await zip.blobOf(x, type) }));
            if (!r.ok) throw new Error(`the upload failed (${r.status})`);
          } else {
            const type = MIME_OF[name.split('.').pop().toLowerCase()] || 'image/jpeg';
            await putPhoto(name, await zip.blobOf(x, type), type);
          }
        } catch {
          failed++;
        }
      }
      return failed;
    };
    await replaceWithBackup({
      name: file.name,
      data,
      nPhotos: photoEntries.filter((x) => !x.name.includes('.thumb.') && !isVideo(x)).length,
      nVideos,
      files: photoEntries.length,
      putBack,
    });
  }

  // The confirm, then the photos and videos put back (putBack(prog) gives how many failed), then the timeline.
  async function replaceWithBackup({ name, data, nPhotos, nVideos, files: nFiles, putBack }) {
    const files = [nPhotos ? plural(nPhotos, 'photo', 'photos') : '', nVideos ? plural(nVideos, 'video', 'videos') : ''].filter(Boolean).join(' and ');
    const ok = await confirmBox(
      'Replace your timeline with this backup?',
      `${backupSavedText(name)}Your current timeline (${plural(S.data.events.length, 'memory', 'memories')}) will be replaced by the backup’s ${plural(data.events.length, 'memory', 'memories')}${files ? ` and ${files}` : ''}. You can undo right after.`,
      'Replace',
      false
    );
    if (!ok) return;
    let failed = 0; // photos and videos that couldn't be put back
    if (nFiles) {
      const what = nVideos ? 'photos and videos' : 'photos';
      openModal(`<h2>Restoring your backup</h2><p data-prog>Putting your ${what} back…</p>`, { locked: true });
      const prog = $('[data-prog]', modalCard);
      try {
        failed = await putBack((done, total) => (prog.textContent = `Putting your ${what} back… ${Math.min(done + 1, total).toLocaleString()} of ${total.toLocaleString()}`));
      } catch (err) {
        closeModal(true);
        toast(`That file couldn’t be restored: ${err.message === 'Failed to fetch' || !err.message ? 'AllMyLife couldn’t read it' : err.message}`);
        return; // nothing was replaced
      }
      closeModal(true);
    }
    S.data = data;
    S.filter = null;
    O.prevFilter = null; // an open On this day gives back nothing from the old timeline
    // Nothing picked or searched in the old timeline carries over.
    S.multi = new Set();
    S.search = '';
    S.tq = null;
    S.ageTq = null;
    searchIn.value = '';
    searchResults.hidden = true;
    renderSelBar();
    renderFilterBar();
    // A good backup is the way out of a "couldn't read your file" state. You chose to replace
    // that file, so this save mustn't be refused as "changed in another window".
    if (Store.blocked) Store.force = true;
    Store.blocked = false;
    applyTheme();
    commit('Restore a backup');
    fitLife(false);
    // One message, so a failure is never hidden behind "restored" (a second message replaces the first).
    toast(failed ? `Backup restored, but ${plural(failed, 'file', 'files')} couldn’t be put back` : `Backup restored${files ? ` with ${files}` : ''}`, { label: 'Undo', fn: undo });
  }

  // ═══════════════════════════════════════════════════════════ search
  function renderSearchResults() {
    const q = S.search.trim().toLowerCase();
    if (!q) {
      searchResults.hidden = true;
      return;
    }
    const tq = S.tq;
    const all = S.data.events
      .filter((ev) => searchHit(ev, q) && !libOnly(ev))
      .sort((a, b) => (a.start ? dStart(a.start) : Infinity) - (b.start ? dStart(b.start) : Infinity));
    const res = all.slice(0, 40);
    const goRow = (tq, which) => {
      if (tq.needBirth) return `<div class="none">Add your birthday in <b>Settings</b> to search by age.</div>`;
      const ages = ageAt(tq.a) != null && ageAt(tq.a) >= 0 && !/^age/.test(tq.label) ? ageRange(tq.a, tq.b) : '';
      const sub = [plural(S.data.events.filter((ev) => overlaps(ev, tq)).length, 'memory', 'memories'), ages, /^age/.test(tq.label) ? yearRangeText(tq.a, tq.b) : ''].filter(Boolean).join(' · ');
      return `<button type="button" class="go" data-go="${which}"><span class="go-ico">↦</span><span class="t">Go to ${esc(tq.label)}</span><span class="w">${esc(sub)}</span></button>`;
    };
    // A bare number ("32") keeps its word matches and also offers its age.
    const head = (tq ? goRow(tq, 'time') : '') + (S.ageTq ? goRow(S.ageTq, 'age') : '');
    // Words that hold an age ("when I was 32") point to the way that searches for it.
    const n = /\b(\d{1,3})\b/.exec(q);
    const ageTip = !tq && n && +n[1] >= 1 && +n[1] <= 120 ? ` For an age, type “age ${+n[1]}”.` : '';
    searchResults.innerHTML =
      head +
      (res.length
        ? res
            .map((ev) => {
              const cov = coverOf(ev);
              const mark = cov ? `<img src="${photoUrl(cov.thumb)}" alt="">` : `<i style="background:${evColor(ev)}"></i>`;
              return `<button type="button" data-id="${ev.id}">${mark}<span class="t">${esc(ev.title)}</span><span class="w">${esc(whenText(ev))}</span></button>`;
            })
            .join('')
        : head ? '' : `<div class="none">No memories match “${esc(S.search.trim())}”.${ageTip}</div>`);
    searchResults.hidden = false;
  }
  function ageRange(a, b) {
    const a1 = ageAt(a);
    const a2 = ageAt(b - DAY);
    return a1 === a2 ? `age ${a1}` : `age ${Math.max(0, a1)}–${a2}`;
  }
  function yearRangeText(a, b) {
    const y1 = new Date(a).getUTCFullYear();
    const y2 = new Date(b - DAY).getUTCFullYear();
    return y1 === y2 ? String(y1) : `${y1}–${y2}`;
  }
  // Show the time you searched for, with a little room on both sides.
  function goToTime(tq) {
    if (!tq || tq.a == null) return;
    searchResults.hidden = true;
    searchIn.blur();
    const pad = (tq.b - tq.a) * 0.12 + 10 * DAY;
    animateTo({ start: tq.a - pad, end: tq.b + pad });
  }
  // "Go to age 32" from a bare number does what typing "age 32" does: the search becomes that age, so the
  // memories then are unfaded and its band is shaded, then the view moves there.
  function goToAge() {
    const tq = S.ageTq;
    if (!tq || tq.a == null) return;
    searchIn.value = `age ${+S.search.trim()}`;
    S.search = searchIn.value;
    S.tq = tq;
    S.ageTq = null;
    renderFilterBar();
    requestRender();
    goToTime(tq);
  }
  // Typing a chapter's name searches its time, too.
  function chapterQuery(q) {
    if (q.length < 2) return null;
    const c = sortedChapters().find((x) => x.name.toLowerCase().includes(q));
    if (!c) return null;
    const { a, b } = chapterExtent(c);
    return { a, b, label: `“${c.name}”`, chapter: c.id };
  }
  searchIn.addEventListener('input', () => {
    S.search = searchIn.value;
    const q = S.search.trim().toLowerCase();
    S.tq = timeQuery(q) || chapterQuery(q);
    S.ageTq = /^\d{1,3}$/.test(q) && +q >= 1 && +q <= 120 ? timeQuery(`age ${+q}`) : null;
    renderSearchResults();
    renderFilterBar();
    requestRender();
  });
  // One way out of a search, for Esc, the × in the box and the × in the bar: the whole timeline comes back.
  function clearSearch() {
    searchIn.value = '';
    S.search = '';
    S.tq = null;
    S.ageTq = null;
    searchResults.hidden = true;
    if (document.activeElement === searchIn) searchIn.blur();
    renderFilterBar();
    requestRender();
  }
  $('#searchClear').addEventListener('click', () => {
    clearSearch();
    searchIn.focus(); // ready to search again
  });
  searchIn.addEventListener('focus', () => {
    if (S.search.trim()) renderSearchResults();
  });
  searchIn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      if (S.tq && S.tq.a != null) return goToTime(S.tq);
      const first = $('button[data-id]', searchResults);
      if (first) focusEvent(first.dataset.id);
      else if (S.ageTq && S.ageTq.a != null) goToAge();
    } else if (e.key === 'ArrowDown') {
      const first = $('button[data-id], button[data-go]', searchResults);
      if (first) {
        e.preventDefault();
        first.focus();
      }
    }
  });
  searchResults.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    if (go) return go.dataset.go === 'age' ? goToAge() : goToTime(S.tq);
    const b = e.target.closest('[data-id]');
    if (b) focusEvent(b.dataset.id);
  });
  searchResults.addEventListener('keydown', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (e.key === 'ArrowDown' && b.nextElementSibling) {
      e.preventDefault();
      b.nextElementSibling.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      (b.previousElementSibling || searchIn).focus();
    }
  });

  // ═══════════════════════════════════════════════════════════ pointer & keyboard
  let drag = null;
  let ovDrag = null;
  let resize = null;

  // Close floating things when clicking elsewhere.
  document.addEventListener(
    'pointerdown',
    (e) => {
      S.popJustClosed = false;
      if (
        !pop.hidden &&
        !pop.contains(e.target) &&
        !e.target.closest('.modal, .lightbox, #toast button') && // a message's own button (Undo) acts on the open form
        performance.now() - S.popOpenedAt > 300
      ) {
        closePopover();
        S.popJustClosed = true;
      }
      if (SC.open && !SC.drag && !scrubEl.contains(e.target) && !axisWrap.contains(e.target) && !e.target.closest('.modal, .menu-wrap, #ctxMenu, #toast')) {
        closeScrub({ restoreFocus: false });
        S.popJustClosed = true; // the press only closes it, as it does for a card
      }
      if (!menu.hidden && !e.target.closest('.menu-wrap')) menu.hidden = true;
      if (!ctxEl.hidden && !ctxEl.contains(e.target)) hideCtx();
      if (!searchResults.hidden && !e.target.closest('.search')) searchResults.hidden = true;
    },
    true
  );

  function onDragStart(e) {
    if (!S.layout || e.button !== 0 || e.target.closest('button')) return;
    stopAnim();
    // Pressing on the ruler's dates scrubs through your life (its own "Layers +" and birthday link still click).
    if (e.currentTarget === axisWrap && e.clientX - axisWrap.getBoundingClientRect().left >= S.layout.g && !e.target.closest('[data-act], [data-layer-add]')) {
      startScrub(e);
      return;
    }
    const rz = e.target.closest('[data-resize]');
    if (rz) {
      const lane = S.layout.lanes.find((l) => l.layer.id === rz.dataset.resize);
      if (lane) {
        // A day layer: 2 px of height a step of size, never under the usual height.
        resize = lane.dl
          ? { layer: lane.layer, y: e.clientY, size: Math.max(SIZE_DEFAULT, lane.layer.size || SIZE_DEFAULT), rows: 2, min: SIZE_DEFAULT }
          : { layer: lane.layer, y: e.clientY, size: lane.folded ? lane.layer.size || SIZE_DEFAULT : lane.M.rowH, rows: lane.rows };
        document.body.classList.add('resizing');
        hideTooltip();
        e.preventDefault();
        return;
      }
    }
    // Pressing on a memory (with a mouse or pen) starts moving it once the pointer travels a little;
    // pressing on the end of a bar changes when it starts or ends. Fingers still scroll the timeline.
    const evEl = e.pointerType !== 'touch' && e.currentTarget === lanesWrap ? e.target.closest('[data-ev]') : null;
    const edgeEl = evEl && e.target.closest('[data-edge]');
    const lblEl = !evEl && e.pointerType !== 'touch' && e.currentTarget === lanesWrap && !e.target.closest('[data-hide], [data-fold]') ? e.target.closest('[data-layer-label]') : null;
    drag = {
      x: e.clientX,
      y: e.clientY,
      cx: e.clientX,
      cy: e.clientY,
      view: { ...S.view },
      scroll: lanesWrap.scrollTop,
      moved: false,
      target: e.target,
      popWasOpen: S.popJustClosed,
      src: e.currentTarget,
      ev: evEl ? evEl.dataset.ev : null,
      edge: edgeEl ? edgeEl.dataset.edge : null,
      layer: lblEl ? lblEl.dataset.layerLabel : null,
      mode: null,
    };
    if (lblEl) e.preventDefault();
    // Shift + drag on an empty spot draws a box that picks every memory it touches.
    if (!evEl && e.shiftKey && e.currentTarget === lanesWrap && localX(e) >= S.layout.g) drag.box = true;
    if (evEl || drag.box) e.preventDefault(); // no text selection while dragging
  }

  function updateSelBox() {
    const d = drag;
    const x0 = Math.min(d.x, d.cx);
    const y0 = Math.min(d.y, d.cy);
    Object.assign(selBox.style, { left: `${x0}px`, top: `${y0}px`, width: `${Math.abs(d.cx - d.x)}px`, height: `${Math.abs(d.cy - d.y)}px` });
    selBox.hidden = false;
  }
  function endSelBox(d) {
    selBox.hidden = true;
    const r = { l: Math.min(d.x, d.cx), r: Math.max(d.x, d.cx), t: Math.min(d.y, d.cy), b: Math.max(d.y, d.cy) };
    if (r.r - r.l < 4 && r.b - r.t < 4) return;
    const ids = new Set(S.multi);
    for (const el of $$('#lanes [data-ev]:not(.dragging)')) {
      const s = $('.shape', el);
      if (!s) continue;
      const b = s.getBoundingClientRect();
      if (b.right >= r.l && b.left <= r.r && b.bottom >= r.t && b.top <= r.b) ids.add(el.dataset.ev);
    }
    closePopover();
    setMulti(ids);
  }

  // ── Moving a memory, or changing how long it lasted
  const timeAtPx = (px) => S.view.start + ((px - S.layout.g) / S.layout.plotW) * (S.view.end - S.view.start);
  const inYears = (s) => {
    const p = parseD(s);
    return !!p && p.y >= 1800 && p.y < 2200;
  };
  // The biggest step between 0 and k (same sign) that still gives a valid date.
  function bestStep(k, ok) {
    for (let j = k; j !== 0; j -= Math.sign(j)) if (ok(j)) return j;
    return 0;
  }
  function laneAtY(py) {
    const lanes = S.layout.lanes;
    if (!lanes.length || (S.layout.preview && py >= S.layout.preview.y)) return null; // the import's preview layers
    return lanes.find((ln) => py < ln.y + ln.h) || lanes[lanes.length - 1];
  }

  function startEvDrag() {
    const d = drag;
    const ev = eventById(d.ev);
    if (!ev || !ev.start) {
      d.ev = null; // nothing to move: scroll the timeline instead
      return false;
    }
    // An imported day keeps the date it happened: it can be deleted, not moved. Dragging one pans the
    // timeline instead (day layers are full of them), with a word the first time.
    if (isSheetDay(ev)) {
      d.ev = null;
      if (!startEvDrag.told) toast(`${sheetPlatform(ev).name} days stay on the date they happened. You can delete one, but not move it.`);
      startEvDrag.told = true;
      return false;
    }
    if (isLocked(ev)) {
      d.ev = null;
      const l = layerById(ev.layerId);
      toast(l && l.locked && !ev.locked ? `The “${l.name}” layer is locked. Right-click it to unlock.` : `“${shortName(ev.title)}” is locked in place. Right-click it to unlock.`);
      return false;
    }
    if (d.edge && !isPeriod(ev)) d.edge = null;
    d.mode = d.edge ? 'edge' : 'move';
    d.orig = { ...ev };
    // Dragging one of several picked memories moves them all (in time; they keep their layers).
    d.group = d.mode === 'move' && S.multi.size > 1 && S.multi.has(ev.id)
      ? selectedEvents().filter((x) => x.start && x.id !== ev.id && !isLocked(x) && !isSheetDay(x)).map((x) => ({ ev: x, orig: { ...x } }))
      : null;
    d.t0 = timeAtPx(d.x - lanesSvg.getBoundingClientRect().left);
    d.b0 = extent(ev).b;
    S.evDrag = { id: ev.id, orig: d.orig, row: 0 };
    S.sel = ev.id;
    S.cursorX = null;
    updateCursor();
    hideTooltip();
    document.body.classList.add(d.mode === 'edge' ? 'edging' : 'moving');
    d.raf = requestAnimationFrame(evDragTick);
    return true;
  }

  function updateEvDrag() {
    const d = drag;
    const ev = d && eventById(d.ev);
    if (!ev || !S.layout) return;
    const o = d.orig;
    const L = S.layout;
    const box = lanesSvg.getBoundingClientRect();
    const dt = timeAtPx(clamp(d.cx - box.left, L.g, L.width)) - d.t0;
    // The zoom decides the step: years when zoomed out, then months, then days.
    const u = clickPrecision();
    const k = Math.round(dt / UNIT_MS[u]);
    const before = `${ev.start}|${ev.end}|${ev.ongoing}|${ev.layerId}|${S.evDrag.row}`;

    if (d.mode === 'move') {
      const sideOf = (x) => (isPeriod(x) ? 'start' : 'mid');
      const okFor = (x, n) => inYears(stepD(x.start, n, u, sideOf(x))) && (!x.end || inYears(stepD(x.end, n, u, 'end')));
      const j = bestStep(k, (n) => okFor(o, n) && (!d.group || d.group.every((m) => okFor(m.orig, n))));
      ev.start = stepD(o.start, j, u, sideOf(o));
      ev.end = o.end ? stepD(o.end, j, u, 'end') : '';
      if (d.group) {
        for (const m of d.group) {
          m.ev.start = stepD(m.orig.start, j, u, sideOf(m.orig));
          m.ev.end = m.orig.end ? stepD(m.orig.end, j, u, 'end') : '';
        }
      }
      const py = d.cy - box.top;
      const ln = d.group ? null : laneAtY(py);
      if (ln && ln.layer.locked && ln.layer.id !== o.layerId) {
        // A locked layer takes no new memories by dragging.
        ev.layerId = o.layerId;
        S.evDrag.row = 0;
      } else if (ln) {
        ev.layerId = ln.layer.id;
        S.evDrag.row = ln.layer.id === o.layerId ? 0 : clamp(Math.floor((py - ln.y - LANE_PAD) / (ln.stride || ln.M.rowH)), 0, ln.rows - 1);
      }
    } else if (d.edge === 'start') {
      const endMs = o.end ? dEnd(o.end) : Infinity;
      ev.start = stepD(o.start, bestStep(k, (n) => {
        const s = stepD(o.start, n, u, 'start');
        return inYears(s) && dStart(s) < endMs;
      }), u, 'start');
    } else if (o.end) {
      const startMs = dStart(o.start);
      const end = stepD(o.end, bestStep(k, (n) => {
        const s = stepD(o.end, n, u, 'end');
        return inYears(s) && dEnd(s) > startMs;
      }), u, 'end');
      // Something that had ended, dragged up to today, becomes "still going on".
      // (A period that already ends in the future keeps its planned end.)
      const now = Date.now();
      const toNow = dEnd(o.end) <= now && dEnd(end) > now;
      ev.ongoing = toNow;
      ev.end = toNow ? '' : end;
    } else {
      // "Still going on": drag the end back into the past to say when it ended.
      const B = nearestBoundary(d.b0 + dt, u);
      if (B > Date.now()) {
        ev.ongoing = true;
        ev.end = '';
      } else {
        ev.ongoing = false;
        ev.end = msToD(Math.max(B - 1, dStart(o.start)), u);
      }
    }

    if (`${ev.start}|${ev.end}|${ev.ongoing}|${ev.layerId}|${S.evDrag.row}` !== before) requestRender();
    showDragTip(ev, d);
  }

  function showDragTip(ev, d) {
    const layer = layerById(ev.layerId);
    const lines = [whenText(ev), [durationText(ev), ageText(ev)].filter(Boolean).join(' · ')];
    if (d.mode === 'move' && ev.layerId !== d.orig.layerId && layer) lines.push(`→ ${layer.icon ? `${layer.icon} ` : ''}${layer.name}`);
    if (d.group) lines.push(`Moving ${d.group.length + 1} memories together`);
    const step = { y: 'a year', m: 'a month', d: 'a day' }[clickPrecision()];
    tip.innerHTML =
      `<b>${esc(ev.title)}</b>${lines.filter(Boolean).map((s) => `<span>${esc(s)}</span>`).join('')}` +
      `<span class="tip-hint">Moves ${step} at a time · Alt + scroll to zoom</span>`;
    tip.classList.remove('has-img');
    tip.dataset.id = '';
    tip.hidden = false;
    const r = tip.getBoundingClientRect();
    tip.style.left = `${clamp(d.cx + 16, 8, innerWidth - r.width - 8)}px`;
    tip.style.top = `${clamp(d.cy + 18, 8, innerHeight - r.height - 8)}px`;
  }

  // Near the edges, the timeline scrolls by itself so you can drag a memory further.
  function evDragTick() {
    const d = drag;
    if (!d || !d.mode) return;
    d.raf = requestAnimationFrame(evDragTick);
    const L = S.layout;
    const box = lanesWrap.getBoundingClientRect();
    const x = d.cx - box.left;
    const y = d.cy - box.top;
    const Z = 36;
    let vx = 0;
    if (x < L.g + Z && d.cx < d.x - 8) vx = -Math.min(1, (L.g + Z - x) / Z);
    else if (x > L.width - Z && d.cx > d.x + 8) vx = Math.min(1, (x - (L.width - Z)) / Z);
    if (vx) {
      const span = S.view.end - S.view.start;
      const step = Math.sign(vx) * vx * vx * span * 0.012;
      setView(S.view.start + step, S.view.end + step);
    }
    if (d.mode === 'move') {
      let vy = 0;
      if (y < 28 && d.cy < d.y) vy = -Math.min(1, (28 - y) / 28);
      else if (y > box.height - 28 && d.cy > d.y) vy = Math.min(1, (y - box.height + 28) / 28);
      if (vy) lanesWrap.scrollTop += vy * 14;
    }
    updateEvDrag(); // also follows zooming with the wheel mid-drag
  }

  function endEvDrag(cancel) {
    const d = drag;
    drag = null;
    cancelAnimationFrame(d.raf);
    document.body.classList.remove('moving', 'edging');
    S.evDrag = null;
    setTimeout(songIdsAfterDrag, 0); // once the move below is saved (or put back)
    setTimeout(titleDetailsAfterDrag, 0);
    hideTooltip();
    const ev = eventById(d.ev);
    const o = d.orig;
    const changed = ev && (ev.start !== o.start || ev.end !== o.end || ev.ongoing !== o.ongoing || ev.layerId !== o.layerId);
    if (!changed || cancel) {
      if (ev) Object.assign(ev, { start: o.start, end: o.end, ongoing: o.ongoing, layerId: o.layerId });
      for (const m of d.group || []) Object.assign(m.ev, { start: m.orig.start, end: m.orig.end });
      requestRender();
      return;
    }
    ev.updatedAt = nowIso();
    if (d.group) {
      for (const m of d.group) m.ev.updatedAt = nowIso();
      commit(`Move ${d.group.length + 1} memories`);
      toast(`Moved ${d.group.length + 1} memories`, { label: 'Undo', fn: undo });
      return;
    }
    // Moving "I was born" moves your birthday too, so ages stay right.
    if (ev.title === 'I was born' && S.data.settings.birth === o.start) S.data.settings.birth = ev.start;
    commit(d.mode === 'move' ? `Move “${shortName(ev.title)}”` : `Change when “${shortName(ev.title)}” ${d.edge === 'start' ? 'started' : 'ended'}`);
    const name = ev.title.length > 40 ? `${ev.title.slice(0, 39)}…` : ev.title;
    const layer = ev.layerId !== o.layerId ? layerById(ev.layerId) : null;
    const msg =
      d.mode === 'move'
        ? `Moved “${name}” to ${whenText(ev)}${layer ? ` on ${layer.name}` : ''}`
        : `“${name}” is now ${whenText(ev)}`;
    toast(msg, { label: 'Undo', fn: undo });
  }
  // ── Moving a layer: drag its name up or down; a line shows where it will go.
  const layerDrop = $('#layerDrop');
  // The gap the pointer is nearest: 0 = above the first layer shown, lanes.length = below the last.
  function layerSlotAt(cy) {
    const lanes = S.layout.lanes;
    const y = cy - lanesSvg.getBoundingClientRect().top;
    let k = lanes.findIndex((ln) => y < ln.y + ln.h / 2);
    if (k < 0) k = lanes.length;
    return k;
  }
  function updateLayerDrag(d) {
    const lanes = S.layout.lanes;
    const box = lanesWrap.getBoundingClientRect();
    if (d.cy < box.top + 24) lanesWrap.scrollTop -= 12;
    else if (d.cy > box.bottom - 24) lanesWrap.scrollTop += 12;
    const k = layerSlotAt(d.cy);
    d.slot = k;
    const i = lanes.findIndex((ln) => ln.layer.id === d.layer);
    const same = k === i || k === i + 1;
    const svgTop = lanesSvg.getBoundingClientRect().top;
    const yy = k < lanes.length ? lanes[k].y : lanes[lanes.length - 1].y + lanes[lanes.length - 1].h;
    const y = clamp(svgTop + yy, box.top, box.bottom);
    Object.assign(layerDrop.style, { left: `${box.left}px`, width: `${lanesWrap.clientWidth}px`, top: `${Math.round(y) - 1}px` });
    layerDrop.hidden = same;
    const l = layerById(d.layer);
    tip.innerHTML = `<b>${esc(l ? l.name : '')}</b><span>${same ? 'Drag up or down to move this layer' : 'Let go to move it here'}</span>`;
    tip.dataset.id = '';
    tip.hidden = false;
    tip.style.left = `${clamp(d.cx + 16, 8, innerWidth - tip.offsetWidth - 8)}px`;
    tip.style.top = `${clamp(d.cy + 18, 8, innerHeight - tip.offsetHeight - 8)}px`;
  }
  function endLayerDrag(d, cancel) {
    layerDrop.hidden = true;
    document.body.classList.remove('moving');
    const lbl = lanesSvg.querySelector(`[data-layer-label="${CSS.escape(d.layer)}"]`);
    if (lbl) lbl.classList.remove('lifted');
    hideTooltip();
    if (cancel || d.slot == null || !S.layout) return;
    const lanes = S.layout.lanes;
    const l = layerById(d.layer);
    const i = lanes.findIndex((ln) => ln.layer.id === d.layer);
    if (!l || i < 0 || d.slot === i || d.slot === i + 1) return;
    const before = d.slot < lanes.length ? lanes[d.slot].layer : null;
    const after = before ? null : lanes[lanes.length - 1].layer;
    const arr = S.data.layers.filter((x) => x !== l);
    const at = before ? arr.indexOf(before) : arr.indexOf(after) + 1;
    arr.splice(at, 0, l);
    S.data.layers = arr;
    commit(`Move the “${l.name}” layer`);
  }

  lanesWrap.addEventListener('pointerdown', onDragStart);
  axisWrap.addEventListener('pointerdown', onDragStart);
  chaptersWrap.addEventListener('pointerdown', onDragStart);

  overviewWrap.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !S.ovRange) return;
    const L = S.layout;
    const x = e.clientX - overviewSvg.getBoundingClientRect().left;
    if (x < L.g) {
      fitLife();
      return;
    }
    stopAnim();
    const R = S.ovRange;
    const tAt = (px) => R.start + ((px - L.g) / (L.width - L.g)) * (R.end - R.start);
    const t = tAt(x);
    const span = S.view.end - S.view.start;
    const offset = t >= S.view.start && t <= S.view.end ? t - S.view.start : span / 2;
    ovDrag = { offset, span, tAt };
    setView(t - offset, t - offset + span);
    e.preventDefault();
  });

  window.addEventListener('pointermove', (e) => {
    // The mouse button was let go where AllMyLife couldn't see it (another window took focus):
    // stop, as if the drag had been cancelled, rather than keep following the pointer.
    if ((drag || resize || ovDrag || SC.drag) && e.pointerType === 'mouse' && !(e.buttons & 1)) return cancelPointer();
    if (SC.drag) {
      SC.drag.cx = e.clientX;
      return;
    }
    if (resize) {
      const size = clamp(Math.round((resize.size + (e.clientY - resize.y) / resize.rows) / 2) * 2, resize.min || SIZE_MIN, SIZE_MAX);
      if (size !== resize.layer.size) {
        resize.layer.size = size;
        requestRender();
      }
      tip.innerHTML = `<b>${esc(resize.layer.name)}</b><span>Size ${size}</span>`;
      tip.dataset.id = '';
      tip.hidden = false;
      tip.style.left = `${e.clientX + 14}px`;
      tip.style.top = `${e.clientY + 14}px`;
      return;
    }
    if (ovDrag) {
      const t = ovDrag.tAt(e.clientX - overviewSvg.getBoundingClientRect().left);
      setView(t - ovDrag.offset, t - ovDrag.offset + ovDrag.span);
      return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (drag.box) {
      drag.cx = e.clientX;
      drag.cy = e.clientY;
      drag.moved = true;
      updateSelBox();
      return;
    }
    if (drag.layer) {
      drag.cx = e.clientX;
      drag.cy = e.clientY;
      if (!drag.layerMoving) {
        if (Math.hypot(dx, dy) <= 4) return;
        drag.layerMoving = true;
        document.body.classList.add('moving');
        const lbl = lanesSvg.querySelector(`[data-layer-label="${CSS.escape(drag.layer)}"]`);
        if (lbl) lbl.classList.add('lifted');
      }
      updateLayerDrag(drag);
      return;
    }
    if (drag.ev) {
      drag.cx = e.clientX;
      drag.cy = e.clientY;
      if (drag.mode) {
        updateEvDrag();
        return;
      }
      if (Math.hypot(dx, dy) <= 4) return;
      if (startEvDrag()) {
        updateEvDrag();
        return;
      }
    }
    if (!drag.moved && Math.hypot(dx, dy) > 4) {
      drag.moved = true;
      document.body.classList.add('panning');
      hideTooltip();
      S.cursorX = null;
    }
    if (drag.moved) {
      const dt = (-dx / S.layout.plotW) * (drag.view.end - drag.view.start);
      setView(drag.view.start + dt, drag.view.end + dt);
      if (drag.src === lanesWrap) lanesWrap.scrollTop = drag.scroll - dy;
    }
  });

  window.addEventListener('pointerup', (e) => {
    if (SC.drag) {
      endScrubDrag(e.clientX);
      return;
    }
    if (resize) {
      const rl = resize.layer;
      resize = null;
      document.body.classList.remove('resizing');
      hideTooltip();
      commit(`Resize the “${rl.name}” layer`);
      return;
    }
    if (ovDrag) {
      ovDrag = null;
      return;
    }
    if (!drag) return;
    if (drag.mode) {
      endEvDrag(false);
      return;
    }
    const d = drag;
    drag = null;
    document.body.classList.remove('panning');
    if (d.layerMoving) {
      endLayerDrag(d, false);
      return;
    }
    if (d.box) {
      if (d.moved) endSelBox(d);
      return;
    }
    if (d.moved) return;
    if (d.src === axisWrap) {
      if (d.target.closest && d.target.closest('[data-act="settings"]')) openSettings('you');
      else if (d.target.closest && d.target.closest('[data-layer-add]')) openLayerEditor(null, { x: e.clientX, y: e.clientY });
      return;
    }
    if (d.src === chaptersWrap) {
      handleChapterClick(e, d);
      return;
    }
    handleLaneClick(e, d);
  });
  function cancelPointer() {
    if (resize) {
      commit(`Resize the “${resize.layer.name}” layer`);
      hideTooltip();
    }
    if (drag && drag.mode) endEvDrag(true);
    if (drag && drag.layerMoving) endLayerDrag(drag, true);
    endScrubDrag();
    drag = null;
    ovDrag = null;
    resize = null;
    selBox.hidden = true;
    document.body.classList.remove('panning', 'resizing');
  }
  window.addEventListener('pointercancel', cancelPointer);
  window.addEventListener('blur', () => {
    if (drag || resize || ovDrag || SC.drag) cancelPointer();
  });

  let lastEvClick = {};
  function handleLaneClick(e, d) {
    const target = d.target;
    if (!target.closest) return;
    const hideEl = target.closest('[data-hide]');
    if (hideEl) {
      const l = layerById(hideEl.dataset.hide);
      if (l) {
        l.hidden = true;
        commit(`Hide the “${l.name}” layer`);
        toast(`Hid “${l.name}”. Show it again from under the timeline.`);
      }
      return;
    }
    const foldEl = target.closest('[data-fold]');
    if (foldEl) {
      toggleFold(layerById(foldEl.dataset.fold));
      return;
    }
    const evEl = target.closest('[data-ev]');
    if (evEl) {
      const id = evEl.dataset.ev;
      const at = { x: e.clientX, y: e.clientY };
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        toggleMulti(id);
        return;
      }
      if (S.multi.size) setMulti([]);
      // A second click on the same memory, quickly: straight to editing it.
      const now = performance.now();
      if (lastEvClick.id === id && now - lastEvClick.t < 450) {
        lastEvClick = {};
        const ev = eventById(id);
        if (ev) openEventForm(ev, {}, at);
        return;
      }
      lastEvClick = { id, t: now, x: e.clientX, y: e.clientY };
      openEventCard(id, at);
      return;
    }
    const monEl = target.closest('[data-dlm]');
    if (monEl && !S.multi.size && !d.popWasOpen) {
      hideTooltip();
      zoomToMonth(+monEl.dataset.dlm); // a month column on a day layer
      return;
    }
    if (S.multi.size) {
      setMulti([]); // clicking an empty spot clears the selection first
      return;
    }
    if (d.popWasOpen) return;
    const lbl = target.closest('[data-layer-label]');
    if (lbl) {
      openLayerEditor(lbl.dataset.layerLabel, { x: e.clientX, y: e.clientY });
      return;
    }
    const lane = target.closest('[data-lane]');
    if (lane) {
      const x = localX(e);
      if (x < S.layout.g) return;
      const lay = layerById(lane.dataset.lane);
      if (lay && lay.folded) {
        toggleFold(lay); // clicking a folded layer opens it back up
        return;
      }
      openEventForm(null, { layerId: lane.dataset.lane, t: tAtX(x) }, { x: e.clientX, y: e.clientY });
      return;
    }
    if (S.sel) {
      S.sel = null;
      requestRender();
    }
  }
  // Double-clicking a memory edits it. The first click opens its card, which dims the timeline, so
  // the second press lands on the dimmed backdrop, or on the card itself when the card had to sit
  // over the memory (narrow windows). When Windows counts it as a double-click at the same spot,
  // edit the memory that was just clicked.
  function editOnSecondPress(e) {
    const last = lastEvClick;
    if (e.button !== 0 || !last.id) return;
    if (e.detail < 2 || performance.now() - last.t > 1500 || Math.hypot(e.clientX - last.x, e.clientY - last.y) > 10) {
      if (e.currentTarget === pop) lastEvClick = {}; // a fresh click on the card: the user is using the card
      return;
    }
    const ev = eventById(last.id);
    lastEvClick = {};
    if (!ev) return;
    e.preventDefault();
    e.stopPropagation();
    closePopover();
    openEventForm(ev, {}, { x: e.clientX, y: e.clientY });
  }
  popDim.addEventListener('mousedown', editOnSecondPress);
  pop.addEventListener('mousedown', (e) => {
    if (pop.classList.contains('pop-card')) editOnSecondPress(e);
  }, true);

  lanesWrap.addEventListener('pointermove', (e) => {
    if (drag || ovDrag || resize || SC.drag || e.pointerType === 'touch') return;
    S.cursorX = localX(e);
    S.cursorY = e.clientY - lanesSvg.getBoundingClientRect().top;
    const evEl = e.target.closest && e.target.closest('[data-ev]');
    const monEl = !evEl && e.target.closest && e.target.closest('[data-dlm]'); // a month on a day layer
    S.cursorOnEv = !!evEl || !!monEl || !!(e.target.closest && e.target.closest('.lane-resize, .lane-label'));
    updateCursor();
    const edge = evEl && e.target.closest('[data-edge]');
    if (monEl && pop.hidden) tipText(monEl.dataset.tip, e);
    else if (!evEl || !pop.hidden) hideTooltip();
    else if (edge) tipText(`↔ Drag to change when it ${edge.dataset.edge === 'start' ? 'started' : 'ended'}`, e);
    // A day on a day layer: its day and what it holds.
    else if (evEl.dataset.tip) tipText(evEl.dataset.tip, e);
    // The tooltip only helps when the timeline cuts or hides the memory's name or dates.
    else if (evEl.dataset.full) hideTooltip();
    else showTooltip(evEl.dataset.ev, e);
  });
  lanesWrap.addEventListener('pointerleave', () => {
    if (drag || resize) return;
    S.cursorX = null;
    updateCursor();
    hideTooltip();
  });

  // Scroll wheel: travel through time (down = later). Alt + scroll zooms (so do Ctrl + scroll and
  // pinching on a touchpad). Shift + scroll, or scrolling over the layer names, moves between layers.
  let altWheelUsed = false;
  timelineEl.addEventListener(
    'wheel',
    (e) => {
      if (!S.layout) return;
      const L = S.layout;
      const x = e.clientX - lanesSvg.getBoundingClientRect().left;
      const zoom = e.altKey || e.ctrlKey;
      if (!zoom && lanesWrap.contains(e.target) && x < L.g) return; // the browser scrolls through layers
      e.preventDefault();
      stopAnim();
      const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1;
      const dx = e.deltaX * unit;
      const dy = e.deltaY * unit;
      const main = Math.abs(dx) > Math.abs(dy) ? dx : dy; // some systems turn Alt/Shift + wheel sideways
      if (zoom) {
        if (e.altKey) altWheelUsed = true;
        const centered = overviewWrap.contains(e.target) || x < L.g;
        const t = centered ? (S.view.start + S.view.end) / 2 : tAtX(clamp(x, L.g, L.width));
        if (main) zoomAt(Math.exp(clamp(main, -240, 240) * 0.0018), t);
      } else if (e.shiftKey) {
        lanesWrap.scrollTop += main;
      } else if (main) {
        const dt = (main / L.plotW) * (S.view.end - S.view.start);
        setView(S.view.start + dt, S.view.end + dt);
      }
      hideTooltip();
    },
    { passive: false }
  );
  // Letting go of Alt after zooming shouldn't jump to the browser's menu.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Alt') altWheelUsed = false;
  });
  document.addEventListener('keyup', (e) => {
    if (e.key === 'Alt' && altWheelUsed) e.preventDefault();
  });

  document.addEventListener('keydown', (e) => {
    if (!playerEl.hidden) {
      const k = e.key;
      // Escape always leaves Play, even with the "Your whole life" list focused.
      if (k !== 'Escape' && e.target.matches && e.target.matches('select')) return;
      if (k === 'Escape') closePlayer();
      else if (k === ' ' || k === 'k') togglePlay();
      else if (k === 'ArrowRight') showSlide(PL.i + 1);
      else if (k === 'ArrowLeft') showSlide(PL.photo ? PL.i : PL.i - 1);
      else return;
      e.preventDefault();
      return;
    }
    if (!ctxEl.hidden) {
      if (e.key === 'Escape') {
        e.preventDefault();
        hideCtx();
      }
      return;
    }
    if (drag && drag.mode) {
      if (e.key === 'Escape') {
        e.preventDefault();
        endEvDrag(true); // put it back where it was
      }
      return;
    }
    if (!lb.hidden) {
      if (e.key === 'Escape') closeLightbox();
      else if (e.key === 'ArrowLeft') stepLightbox(-1);
      else if (e.key === 'ArrowRight') stepLightbox(1);
      else return;
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape') {
      if (!modal.hidden) {
        if (!modal.dataset.locked) closeModal();
        return;
      }
      if (!pop.hidden) {
        closePopover();
        return;
      }
      if (S.sheet) {
        if (O.open && O.back) otdBackFromSheet(); // a day opened from On this day goes back to it
        else closeDaySheet();
        return;
      }
      if (!menu.hidden) {
        menu.hidden = true;
        return;
      }
      // Esc closes the import only from the drawer or a From/To edge; elsewhere it clears a search, selection or filter.
      const fbiAe = document.activeElement;
      if (FB.open && (fbiEl.contains(fbiAe) || !!(fbiAe && fbiAe.closest && fbiAe.closest('[data-fbi-edge]')))) {
        fbiEscape();
        return;
      }
      // A search goes first (even with the box closed and unfocused), then the picked memories, then a filter.
      if (document.activeElement === searchIn || !searchResults.hidden || S.search.trim()) {
        clearSearch();
        return;
      }
      if (SC.open) {
        closeScrub();
        return;
      }
      if (O.open) {
        closeOnThisDay();
        return;
      }
      if (LB.open) {
        // First the ticks go, then the panel.
        if (LB.pick.size) libUnpick();
        else closeLibrary();
        return;
      }
      if (PP.open) {
        closePeople();
        return;
      }
      if (PH.open) {
        // First the picks go, then the panel.
        if (PH.sel.size) phoAct('clear');
        else closePhotos();
        return;
      }
      if (S.multi.size) {
        setMulti([]);
        return;
      }
      if (S.filter) {
        setFilter(null);
        return;
      }
      return;
    }
    const typing = e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]');
    if (typing || !modal.hidden) return;
    // In the day sheet, ← and → go to the day before and after (a playing video keeps its own keys).
    if (e.target.closest && e.target.closest('video')) return; // a video's own keys (seek, volume)
    // In On this day, ← and → go to the day before and after.
    if (O.open && !otdEl.hidden && pop.hidden && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.altKey && !e.ctrlKey && !e.metaKey && otdEl.contains(e.target)) {
      e.preventDefault();
      otdStep(e.key === 'ArrowLeft' ? -1 : 1);
      return;
    }
    if (S.sheet && pop.hidden && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.altKey && !e.ctrlKey && !e.metaKey && sheetEl.contains(e.target)) {
      e.preventDefault();
      stepDaySheet(e.key === 'ArrowLeft' ? -1 : 1);
      return;
    }
    // Not from a side panel (On this day, Your library, People, Your photos) or the scrubber: Delete there never removes memories.
    const aside = otdEl.contains(e.target) || libEl.contains(e.target) || pplEl.contains(e.target) || phoEl.contains(e.target) || scrubEl.contains(e.target);
    if ((e.key === 'Delete' || e.key === 'Backspace') && S.multi.size && pop.hidden && !aside) {
      e.preventDefault();
      deleteMany(selectedEvents());
      return;
    }
    // Delete removes the memory that's selected (or open in its card) straight away; Undo brings it back.
    // In the day sheet, that is the open day, whatever else was picked on the timeline.
    const delId = S.sheet && sheetEl.contains(e.target) ? S.sheet : S.sel;
    if (e.key === 'Delete' && delId && eventById(delId) && (pop.hidden || $('.ev-card', pop)) && !T.on && !aside) {
      e.preventDefault();
      deleteEvent(delId);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[zy]$/i.test(e.key)) {
      e.preventDefault();
      if (e.key.toLowerCase() === 'y' || e.shiftKey) redo();
      else undo();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.key) {
      case 'n':
      case 'N':
        e.preventDefault();
        openEventForm(null, {}, null);
        break;
      case 'f':
      case 'F':
        fitLife();
        break;
      case 't':
      case 'T':
        e.preventDefault();
        if (T.on) break; // not during the tour
        // T opens and closes it; from a day sheet opened in it, T goes back to it.
        if (O.open && !otdEl.hidden) closeOnThisDay();
        else openOnThisDay();
        break;
      case 'p':
      case 'P':
        e.preventDefault();
        if (T.on) break; // not during the tour
        if (PH.open) closePhotos();
        else openPhotos();
        break;
      case '+':
      case '=':
        zoomBy(0.6);
        break;
      case '-':
      case '_':
        zoomBy(1 / 0.6);
        break;
      case 'ArrowLeft':
        e.preventDefault();
        panBy(-0.2);
        break;
      case 'ArrowRight':
        e.preventDefault();
        panBy(0.2);
        break;
      case '/':
        e.preventDefault();
        searchIn.focus();
        searchIn.select();
        break;
      case '?':
        openHelp();
        break;
      default:
    }
  });

  // ═══════════════════════════════════════════════════════════ toolbar wiring
  const anchorOf = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.right - 6, y: r.top - 6 };
  };
  // Add memory: its menu (a memory, or a movie, series, song or game on its own); the tour's step opens the form.
  $('#addBtn').addEventListener('click', (e) => (T.on || (!songsOn() && !titlesOn()) ? openEventForm(null, {}, null) : openAddMenu(e.currentTarget)));
  $('#zoomIn').addEventListener('click', () => zoomBy(0.6));
  $('#zoomOut').addEventListener('click', () => zoomBy(1 / 0.6));
  $('#fitBtn').addEventListener('click', () => fitLife());
  $('#snapBtn').addEventListener('click', openSnapshot);
  $('#playBtn').addEventListener('click', () => playLife({}));
  $('#savePill').addEventListener('click', () => {
    toast($('#savePill').title);
    if (Store.failed && !Store.blocked) Store.flush();
  });
  const closeHelpSub = () => {
    const sub = $('.menu-sub', menu);
    sub.classList.remove('open');
    $('[data-sub]', sub).setAttribute('aria-expanded', 'false');
  };
  $('#updateBtn').addEventListener('click', () => openUpdateDialog());
  $('#menuBtn').addEventListener('click', () => {
    menu.hidden = !menu.hidden;
    closeHelpSub();
  });
  menu.addEventListener('click', (e) => {
    const sb = e.target.closest('[data-sub]');
    if (sb) {
      const open = sb.parentElement.classList.toggle('open');
      sb.setAttribute('aria-expanded', String(open));
      if (open) $('.inner button', sb.parentElement).focus();
      return;
    }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    menu.hidden = true;
    closeHelpSub();
    const act = b.dataset.act;
    if (act === 'settings') openSettings();
    else if (act === 'export') exportData(); // "Back up…": the same backup as Settings → Back up now
    else if (act === 'import') pickRestoreFile();
    else if (act === 'help') openHelp();
    else if (act === 'tour') tourStart();
    else if (act === 'about') openAbout();
    else if (act === 'photos') $('#photoImportFile').click();
    else if (act === 'social') openFbImport();
    else if (act === 'stats') openStats();
    else if (act === 'otd') openOnThisDay();
    else if (act === 'library') openLibrary();
    else if (act === 'list') LLListUI.open();
    else if (act === 'yourphotos') (PH.open ? closePhotos() : openPhotos());
    else if (act === 'scrub') openScrubFromMenu();
    else if (act === 'map') openMap({});
  });
  $('#photoImportFile').addEventListener('change', (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length) openPhotoImport(files, null);
  });

  $('#addLayerRow').addEventListener('click', (e) => openLayerEditor(null, anchorOf(e.currentTarget)));
  $('#hiddenRow').addEventListener('click', (e) => {
    const b = e.target.closest('[data-show]');
    const l = b && layerById(b.dataset.show);
    if (!l) return;
    l.hidden = false;
    commit(`Show the “${l.name}” layer`);
  });
  wireLensBar();

  modal.addEventListener('pointerdown', (e) => {
    if (e.target === modal && !modal.dataset.locked) closeModal();
  });

  new ResizeObserver(() => {
    requestRender();
    positionPopover();
  }).observe(lanesWrap);
  window.addEventListener('resize', positionPopover);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    themeCache = null;
    requestRender();
  });

  // Desktop app: called before the window closes. Saves an open form and waits until
  // the last change is on disk. Returns false when it couldn't be saved.
  window.__allmylifePrepareToClose = async () => {
    if (S.importing) {
      toast(importState.running ? `Your ${LLImport.platform(FB.kind).name} posts are still being imported. Close AllMyLife again to stop and quit anyway.` : 'Your photos are still being added. Close AllMyLife again to stop and quit anyway.');
      return false;
    }
    if (S.uploads) {
      toast('A photo or video is still being added. Close AllMyLife again to stop and quit anyway.');
      return false;
    }
    if (S.popOnClose) closePopover();
    flushPerson();
    await LLListUI.flush(); // a list being added just now is part of the last change
    for (let i = 0; i < 40 && (Store.dirty || Store.saving) && !Store.blocked; i++) {
      if (!Store.saving) await Store.flush();
      else await new Promise((r) => setTimeout(r, 100));
      if (Store.failed) break;
    }
    const ok = !Store.dirty && !Store.saving;
    if (!ok) toast('Your last change isn’t saved yet. Close AllMyLife again to quit anyway.');
    else await HistFile.flush();
    if (!(await LLListUI.flush()) && ok) {
      toast('Your newest answers for the list you’re adding aren’t saved yet. Close AllMyLife again to quit anyway.');
      return false;
    }
    return ok && !Store.dirty && !Store.saving;
  };

  window.addEventListener('beforeunload', (e) => {
    if (S.popOnClose) closePopover(); // save a form that's still open
    flushPerson();
    if (Store.dirty || Store.saving || S.importing || S.uploads || LLListUI.unsaved()) {
      Store.flush();
      e.preventDefault();
      e.returnValue = '';
    }
  });
  window.addEventListener('pagehide', () => {
    if (S.popOnClose) closePopover();
    flushPerson();
    Store.flushOnExit();
    HistFile.flushOnExit();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') Store.flush();
    else Store.refresh();
  });

  // ═══════════════════════════════════════════════════════════ tour (first-run coaching)
  // A calm, learn-by-doing walk through adding a first memory. A ring spotlights one real control and a
  // small card says what to do; a step finishes when she does it (or presses Next). Esc or "Skip tour"
  // ends it at once. Clicks outside what the step needs do nothing, so she can't get lost.
  // Saved as settings.tourDone: false = started but not finished (starts again at start-up), true = done.
  // Tests: window.__allmylifeTour, and #tour[data-step] (the DOM contract is in tests/).
  const tourEl = $('#tour');
  const tourDim = $('#tourDim');
  const tourRing = $('#tourRing');
  const tourCard = $('#tourCard');
  const TOUR_STEPS = ['add', 'title', 'year', 'done', 'memory', 'whole', 'finish'];
  const TOUR_FORM_STEPS = ['title', 'year', 'done'];
  const T = { on: false, step: null, form: null, getTarget: null, evId: null, unplaced: false, wait: false, raf: 0, key: '', entry: 0 };
  const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

  function setTourDone(v) {
    if (!S.data || S.data.settings.tourDone === v) return;
    S.data.settings.tourDone = v;
    S.data.updatedAt = nowIso();
    histSync(); // not an Undo step
    Store.schedule();
  }
  // The layer a tour memory goes on: Events, else the first visible layer that isn't Country.
  function tourLayer() {
    const ok = S.data.layers.filter((l) => !isCountryLayer(l));
    const vis = ok.filter((l) => !l.hidden);
    return vis.find((l) => /^\s*events?\s*$/i.test(l.name)) || vis[0] || ok[0] || null;
  }
  const tourWantsForm = (preset) => T.on && T.step === 'add' && !(preset && preset.layerId);
  // In a narrow window the form opens at the left so the card fits beside it.
  const tourAnchor = () => (innerWidth >= 1180 ? null : { x: 0, y: 0 });

  function tourCopy(step) {
    const ev = T.evId ? eventById(T.evId) : null;
    const name = ev ? ev.title : '';
    switch (step) {
      case 'add':
        return { title: 'Start a memory', body: 'Think of a day you’d like to remember. Then click Add memory.' };
      case 'title':
        return { title: 'What do you remember?', body: 'Type a short name for it, like “Sunday lunch with Mum”. A few words are enough.', next: 'Next' };
      case 'year':
        return { title: 'About what year?', body: 'Type the year it happened. Your best guess is fine.', next: 'Next', alt: true };
      case 'done':
        return T.form && !$('[name="sy"]', T.form).value.trim()
          ? { title: 'Almost there', body: 'Your words are already saved. Click Done to close this form. Your memory will wait in Unplaced.' }
          : { title: 'Almost there', body: 'Your words are already saved. Click Done to close this form and see your timeline.' };
      case 'memory':
        return T.unplaced
          ? { title: 'Kept safe for later', body: `“${name}” is waiting in Unplaced. You can give it a year whenever you remember.`, next: 'Next' }
          : { title: 'There it is', body: `“${name}” is now on your timeline. Later, you can click it to read it or change it. Next time, click straight on a layer at the year you want.`, next: 'Next' };
      case 'whole':
        return { title: 'Never get lost', body: 'Whole life always brings you back to your full timeline. Click Whole life now.' };
      default:
        return {
          title: 'You’re all set',
          body: 'Add memories whenever they come back to you, in any order. To see this tour again, open the ⋯ menu and choose Help → Show me around.',
          next: 'Finish',
        };
    }
  }

  function tourTarget(step) {
    const f = T.form && T.form.isConnected ? T.form : null;
    switch (step) {
      case 'add': return $('#addBtn');
      case 'title': return f && $('.title-in', f);
      case 'year': return f && $('[name="sy"]', f);
      case 'done': return f && $('button[type="submit"]', f);
      case 'memory': return T.unplaced ? $('#unplacedBtn') : T.evId ? lanesSvg.querySelector(`[data-ev="${CSS.escape(T.evId)}"]`) : null;
      case 'whole': return $('#fitBtn');
      default: return null;
    }
  }
  const tourShown = (el) => !!el && el.isConnected && !el.closest('[hidden]') && el.getClientRects().length > 0;
  function tourNote(msg) {
    const p = $('.tour-note', tourCard);
    p.textContent = msg || '';
    p.hidden = !msg;
  }
  const tourTitleVal = () => (T.form ? $('.title-in', T.form).value.trim() : '');

  function tourStart() {
    if (!S.data) return;
    menu.hidden = true;
    hideTooltip();
    T.on = true;
    T.form = null;
    T.getTarget = null;
    T.evId = null;
    T.key = '';
    if (!pop.hidden) closePopover(); // saves an open form
    if (S.sheet) closeDaySheet(); // the tour's card goes where these sit (and ends On this day waiting behind it)
    closeOnThisDay({ restoreFocus: false });
    closeLibrary({ restoreFocus: false });
    closePeople({ restoreFocus: false });
    closePhotos({ restoreFocus: false });
    closeScrub({ restoreFocus: false });
    if (!T.raf) T.raf = requestAnimationFrame(tourFrame);
    tourGo('add');
  }
  // After the Welcome dialog (or at start-up), once the current click or start-up has finished.
  function tourStartSoon() {
    setTimeout(() => {
      if (!T.on && S.data && S.data.settings.tourDone === false) tourStart();
    }, 0);
  }
  function tourEnd(how) {
    if (!T.on) return;
    T.on = false;
    T.step = null;
    T.form = null;
    T.getTarget = null;
    T.wait = false;
    T.entry++;
    cancelAnimationFrame(T.raf);
    T.raf = 0;
    const hadFocus = tourCard.contains(document.activeElement);
    tourEl.hidden = true;
    delete tourEl.dataset.step;
    if (hadFocus) document.activeElement.blur();
    setTourDone(true);
    if (how === 'skip') toast('Tour closed. You can find it again in the ⋯ menu.');
  }

  async function tourGo(step) {
    if (!T.on) return;
    const n = ++T.entry;
    T.step = step;
    tourEl.dataset.step = step;
    T.key = '';
    tourNote('');
    if (step === 'add') {
      T.evId = null;
      T.unplaced = false;
      const l = tourLayer();
      if (!l) {
        // Nowhere to put a memory.
        tourEnd('quiet');
        return toast('Add a layer first. Then choose Help → Show me around in the ⋯ menu.');
      }
      if (l.hidden) {
        l.hidden = false; // her memory must land somewhere she can see
        commit(`Show the “${l.name}” layer`);
      }
    }
    if (step === 'memory') {
      const ev = T.evId ? eventById(T.evId) : null;
      T.unplaced = !!ev && !ev.start;
      T.wait = true; // hidden while her memory comes into view
      try {
        if (ev && ev.start) await tourReveal(ev);
        await nextFrame();
        await nextFrame();
      } finally {
        if (n === T.entry) T.wait = false;
      }
      if (n !== T.entry || !T.on) return;
    }
    const target = step === 'finish' ? null : tourTarget(step);
    if (step !== 'finish' && !tourShown(target)) {
      // A missing or hidden control: move on rather than hang.
      if (step === 'add') return tourEnd('quiet');
      return tourGo(TOUR_STEPS[TOUR_STEPS.indexOf(step) + 1]);
    }
    const c = tourCopy(step);
    $('.tour-progress', tourCard).textContent = `Step ${TOUR_STEPS.indexOf(step) + 1} of ${TOUR_STEPS.length}`;
    $('.tour-title', tourCard).textContent = c.title;
    $('.tour-body', tourCard).textContent = c.body;
    const next = $('[data-tour="next"]', tourCard);
    next.hidden = !c.next;
    next.textContent = c.next || 'Next';
    $('[data-tour="alt"]', tourCard).hidden = !c.alt;
    $('[data-tour="skip"]', tourCard).hidden = step === 'finish';
    if (TOUR_FORM_STEPS.includes(step)) target.scrollIntoView({ block: 'nearest' });
    // Move focus only when she is on the card (she just pressed Next) or it was lost — never out of a field.
    const a = document.activeElement;
    const inCard = tourCard.contains(a);
    const lost = !a || a === document.body || !a.isConnected;
    tourLayout(); // show the card first, so it can take focus
    if ((step === 'year' || step === 'done') && inCard) target.focus({ preventScroll: true });
    else if (step === 'whole' && (inCard || lost)) target.focus({ preventScroll: true });
    else if (['memory', 'finish'].includes(step) && (inCard || lost)) next.focus({ preventScroll: true });
    tourLayout();
  }

  // Brings her new memory into view without opening anything.
  async function tourReveal(ev) {
    const ex = extent(ev);
    const span = S.view.end - S.view.start;
    const m = span * 0.08;
    if (ex.a < S.view.start + m || ex.b > S.view.end - m) {
      let target;
      if (ex.b - ex.a < span * 0.7) {
        const c = (ex.a + ex.b) / 2;
        target = { start: c - span / 2, end: c + span / 2 };
      } else {
        const pad = (ex.b - ex.a) * 0.2;
        target = { start: ex.a - pad, end: ex.b + pad };
      }
      if (!(await animateTo(target))) return; // something else moved the view meanwhile
    }
    S.keepEv = ev.id;
    render();
    const el = evMark(ev.id);
    if (!el) return;
    const wr = lanesWrap.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (r.top < wr.top || r.bottom > wr.bottom) lanesWrap.scrollTop += r.top - wr.top - wr.height / 3;
  }

  // Keeps the ring and card on their target as things move (resize, scrolling, the form moving).
  function tourFrame() {
    T.raf = T.on ? requestAnimationFrame(tourFrame) : 0;
    tourLayout();
  }
  function tourLayout() {
    if (!T.on) return;
    const paused = !modal.hidden || T.wait; // a dialog is open: step aside until it closes
    if (paused) {
      if (!tourEl.hidden) tourEl.hidden = true;
      T.key = '';
      return;
    }
    if (tourEl.hidden) {
      tourEl.classList.add('snap'); // appear in place, no glide from the old spot
      tourEl.hidden = false;
      requestAnimationFrame(() => requestAnimationFrame(() => tourEl.classList.remove('snap')));
    }
    const target = T.step === 'finish' ? null : tourTarget(T.step);
    const r = tourShown(target) ? target.getBoundingClientRect() : null;
    const formStep = TOUR_FORM_STEPS.includes(T.step);
    const pr = formStep && !pop.hidden ? pop.getBoundingClientRect() : null;
    const box = (b) => (b ? [b.left, b.top, b.width, b.height].map(Math.round).join(',') : '-');
    const key = `${T.step}|${innerWidth}x${innerHeight}|${box(r)}|${box(pr)}|${tourCard.offsetWidth}x${tourCard.offsetHeight}`;
    if (key === T.key) return;
    T.key = key;
    const vw = innerWidth;
    const vh = innerHeight;
    // The ring: a few pixels around the control, kept on screen.
    if (r) {
      const pad = 5;
      const L = clamp(r.left - pad, 2, vw - 6);
      const Tp = clamp(r.top - pad, 2, vh - 6);
      const R = clamp(r.right + pad, L + 4, vw - 2);
      const B = clamp(r.bottom + pad, Tp + 4, vh - 2);
      Object.assign(tourRing.style, { left: `${L}px`, top: `${Tp}px`, width: `${R - L}px`, height: `${B - Tp}px` });
      tourRing.hidden = false;
      // The dim has a hole over the control. The memory form sits above the dim, so it is never dimmed.
      if (formStep) Object.assign(tourDim.style, { left: `${vw / 2}px`, top: `${vh / 2}px`, width: '0px', height: '0px' });
      else Object.assign(tourDim.style, { left: `${L}px`, top: `${Tp}px`, width: `${R - L}px`, height: `${B - Tp}px` });
    } else {
      tourRing.hidden = true;
      Object.assign(tourDim.style, { left: `${vw / 2}px`, top: `${vh / 2}px`, width: '0px', height: '0px' });
    }
    tourPlaceCard(r, pr);
  }
  // The card goes beside the form, or below / above / beside the control — never over it, never off screen.
  function tourPlaceCard(r, pr) {
    const vw = innerWidth;
    const vh = innerHeight;
    const m = 12;
    const gap = 18;
    const cw = tourCard.offsetWidth;
    const ch = tourCard.offsetHeight;
    const fit = (x, y) => ({ x: clamp(x, m, Math.max(m, vw - cw - m)), y: clamp(y, m, Math.max(m, vh - ch - m)) });
    let best;
    if (!r) best = fit((vw - cw) / 2, (vh - ch) / 2);
    else {
      const avoid = { l: r.left - 10, t: r.top - 10, r: r.right + 10, b: r.bottom + 10 };
      const cands = [];
      if (pr) {
        const pb = { l: pr.left, t: pr.top, r: pr.right, b: pr.bottom };
        cands.push({ ...fit(pr.right + gap, r.top - 24), not: pb }, { ...fit(pr.left - gap - cw, r.top - 24), not: pb });
      }
      const cx = r.left + r.width / 2 - cw / 2;
      const cy = r.top + r.height / 2 - ch / 2;
      cands.push(fit(cx, r.bottom + gap), fit(cx, r.top - gap - ch), fit(r.right + gap, cy), fit(r.left - gap - cw, cy));
      const over = (p, b) => Math.max(0, Math.min(p.x + cw, b.r) - Math.max(p.x, b.l)) * Math.max(0, Math.min(p.y + ch, b.b) - Math.max(p.y, b.t));
      let bestO = Infinity;
      for (const p of cands) {
        const o = over(p, avoid) * 4 + (p.not ? over(p, p.not) : 0);
        if (o === 0) {
          best = p;
          break;
        }
        if (o < bestO) {
          bestO = o;
          best = p;
        }
      }
    }
    tourCard.style.left = `${Math.round(best.x)}px`;
    tourCard.style.top = `${Math.round(best.y)}px`;
  }

  // The memory form tells the tour when it opens; the tour watches for it to close.
  function tourFormOpened(form, getTarget) {
    if (!T.on || T.step !== 'add') return;
    T.form = form;
    T.getTarget = getTarget;
    form.addEventListener('input', (e) => {
      if (T.form !== form) return;
      if (T.step === 'title' && e.target.matches('.title-in') && tourTitleVal()) tourNote('');
      if (T.step === 'year' && e.target.matches('[name="sy"]')) tourNote('');
    });
    // She moved on to the year by herself: follow her.
    form.addEventListener('focusin', (e) => {
      if (T.form === form && T.step === 'title' && e.target.matches('[name="sy"]') && tourTitleVal()) tourGo('year');
    });
    tourGo('title');
  }
  new MutationObserver(() => {
    if (!T.on || !T.form || (!pop.hidden && pop.contains(T.form))) return;
    const ev = T.getTarget ? T.getTarget() : null;
    T.form = null;
    T.getTarget = null;
    if (!TOUR_FORM_STEPS.includes(T.step)) return;
    if (ev && eventById(ev.id)) {
      T.evId = ev.id;
      tourGo('memory'); // saved (even if Done came early)
    } else tourGo('add'); // closed with nothing saved: start again
  }).observe(pop, { attributes: true, attributeFilter: ['hidden'], childList: true });
  // A dialog opening or closing hides or shows the tour straight away (not only on the next frame).
  new MutationObserver(() => tourLayout()).observe(modal, { attributes: true, attributeFilter: ['hidden'] });
  window.addEventListener('resize', () => tourLayout());
  // Year check for "Next" on the year step. Keeps what she typed and says what's wrong.
  function tourYearProblem() {
    const yi = $('[name="sy"]', T.form);
    if (yi.validity && yi.validity.badInput) return 'That doesn’t look like a year. Try four numbers, like 1975.';
    const v = yi.value.trim();
    if (!v) return 'Type a year, or choose “I don’t remember”.';
    const y = Number(v);
    if (!Number.isInteger(y) || y < 1800 || y > 2200) return 'AllMyLife needs a year between 1800 and 2200. Try four numbers, like 1975.';
    return '';
  }

  tourCard.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tour]');
    if (!b || !T.on) return;
    const act = b.dataset.tour;
    if (act === 'skip') return tourEnd('skip');
    if (act === 'alt' && T.step === 'year' && T.form) {
      // "I don't remember": no year. It waits in Unplaced.
      ['sy', 'sm', 'sd'].forEach((n) => ($(`[name="${n}"]`, T.form).value = ''));
      $('[name="sm"]', T.form).dispatchEvent(new Event('change', { bubbles: true }));
      return tourGo('done');
    }
    if (act !== 'next') return;
    if (T.step === 'title') {
      if (!tourTitleVal()) return tourNote('Type a few words first.');
      return tourGo(T.form && !tourYearProblem() ? 'done' : 'year'); // she already gave a year
    }
    if (T.step === 'year') {
      const p = T.form ? tourYearProblem() : '';
      if (p) return tourNote(p);
      return tourGo('done');
    }
    if (T.step === 'memory') return tourGo('whole');
    if (T.step === 'whole') return tourGo('finish');
    if (T.step === 'finish') return tourEnd('finish');
  });
  // Whole life really works; using it finishes the step.
  $('#fitBtn').addEventListener('click', () => {
    if (T.on && T.step === 'whole' && modal.hidden) tourGo('finish');
  });

  // Clicks on the dimmed background do nothing. Only what the step needs can be used.
  function tourAllowed(t) {
    if (!(t instanceof Element)) return true;
    if (t.closest('#tourCard, #toast, .modal, .lightbox, .player')) return true;
    if (T.step === 'add') return !!t.closest('#addBtn');
    if (TOUR_FORM_STEPS.includes(T.step)) return !!t.closest('#popover');
    if (T.step === 'whole') return !!t.closest('#fitBtn');
    return false;
  }
  function tourGuard(e) {
    if (!T.on || !modal.hidden) return;
    // Pressing the card must not count as a click outside the open form (which would close it).
    if (e.type === 'pointerdown' && e.target instanceof Element && e.target.closest('#tourCard')) return e.stopPropagation();
    if (tourAllowed(e.target)) return;
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
  }
  ['pointerdown', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu'].forEach((t) => window.addEventListener(t, tourGuard, true));
  window.addEventListener('wheel', tourGuard, { capture: true, passive: false });
  // Esc ends the coaching at once; in the memory form it closes just the form and goes back a step.
  window.addEventListener(
    'keydown',
    (e) => {
      if (!T.on || !modal.hidden || !lb.hidden || !playerEl.hidden) return;
      if (e.key !== 'Escape') {
        // The app's one-key shortcuts stay quiet during the tour; typing in the form and Tab still work.
        if (e.key !== 'Tab' && !tourAllowed(e.target)) e.stopPropagation();
        return;
      }
      if (e.target instanceof Element && e.target.closest('#popover .dd-menu')) return; // Esc closes the form's open list first
      e.preventDefault();
      e.stopPropagation();
      if (TOUR_FORM_STEPS.includes(T.step) && T.form && !pop.hidden && pop.contains(T.form)) {
        // Esc in her memory form closes only the form, just like a click outside: the tour's form watcher then goes
        // on to her saved memory, or back to "Click Add memory" if nothing was saved.
        closePopover();
        return;
      }
      tourEnd('skip');
    },
    true
  );

  // ═══════════════════════════════════════════════════════════ Facebook and Instagram import
  // The engine is in import.js (LLImport) and the readers in fbimport.js (LLFacebook) and igimport.js
  // (LLInstagram); options.kind picks the platform. This part does
  // what needs the page: the guards, the files' trip to photos/, one Undo step and one save.
  // Nothing in the timeline changes until every file is copied, so a cancel or a failure leaves it as it was.
  const importState = { running: false, phase: '', done: 0, total: 0 };
  // The desktop app keeps the import's step and file number (never names or words), so if AllMyLife
  // stops responding its log can say where the import was (electron/health.cjs). At most once a second.
  let healthAt = 0;
  let healthPhase = '';
  function reportImport(p, end) {
    const h = window.allmylifeDesktop && window.allmylifeDesktop.health;
    if (!h) return;
    const now = Date.now();
    if (!end && p.phase === healthPhase && now - healthAt < 1000) return;
    healthAt = now;
    healthPhase = end ? '' : p.phase;
    try {
      h.report(end ? { end } : { phase: p.phase, done: p.done || 0, total: p.total || 0 });
    } catch {}
  }
  // The timeline file's size in bytes (UTF-8), as the server counts it against its limit.
  const dataBytes = () => new Blob([fileText(S.data)]).size;
  // Waits until the timeline is saved: a slow save for as long as it takes, a failed one tried
  // again a few times. True when it is on disk.
  async function settleSave() {
    for (let tries = 0; (Store.dirty || Store.saving) && !Store.blocked; ) {
      if (Store.saving) await new Promise((r) => setTimeout(r, 50));
      else {
        if (Store.failed && ++tries > 3) break;
        if (Store.failed) await new Promise((r) => setTimeout(r, 500));
        await Store.flush();
      }
    }
    return !(Store.dirty || Store.saving || Store.failed || Store.blocked);
  }
  // This AllMyLife's version, asked once (the import's list of files it couldn't use is per version).
  let appVer = null;
  const appVersion = () =>
    (appVer = appVer || fetch('api/version', { cache: 'no-store' })
      .then((r) => r.json())
      .then((v) => String((v && v.version) || ''))
      .catch(() => {
        appVer = null; // ask again next time
        return '';
      }));
  // The files an earlier import couldn't use, while they still count (written by this version).
  const failedNow = (r, ver) => (r && Array.isArray(r.failed) && String(r.failedIn || '') === ver ? r.failed : []);
  // Social media platforms on layers of their own ('own'), sharing two ('shared') or all on one ('one')
  // (settings.socialLayers, LLImport.regroup).
  const SOCIAL_MODES = [['own', 'Own layers'], ['shared', 'Shared layers'], ['one', 'One layer']];
  const socialMode = () => (S.data && ['shared', 'one'].includes(S.data.settings.socialLayers) ? S.data.settings.socialLayers : 'own');
  const socialLabel = (mode) => (mode === 'one' ? 'Put all social media on one layer' : mode === 'shared' ? 'Put social media on shared layers' : 'Put each social media platform on its own layers');
  // Changes the setting and moves memories already imported to match (no commit: the caller's step).
  // Returns whether anything changed.
  function setSocialLayers(mode) {
    if (socialMode() === mode) return false;
    S.data.settings.socialLayers = mode;
    // A copy AllMyLife 1.14 keeps (it drops 'one'), so the choice survives a file it saved (normalize).
    if (mode === 'one') S.data.settings.oneLayer = true;
    else delete S.data.settings.oneLayer;
    if (window.LLImport) LLImport.regroup(S.data, mode, { uid });
    return true;
  }
  // How many imported memories a change of the setting would move, by platform name.
  function socialMoves(mode) {
    if (!window.LLImport || !S.data) return [];
    const r = LLImport.regroup(S.data, mode, { uid }, true);
    return Object.entries(r.moved).filter(([, n]) => n).map(([k, n]) => ({ name: LLImport.platform(k).name, n }));
  }

  function socialNote() {
    const mode = socialMode();
    if (mode === 'own') return 'Facebook, Instagram and X each get layers of their own.';
    const n = window.LLImport ? LLImport.layerNames(S.data, 'instagram', mode) : { posts: 'Social media posts', media: 'Social media photos' };
    if (mode === 'one') return `Facebook, Instagram and X share one layer: ${n.posts}. Posts and photos from the same day are one mark.`;
    return `Facebook, Instagram and X share two layers: ${n.posts} and ${n.media}.`;
  }

  // Posts with pictures go on the photos layers (1.15.0): those imported before move there once, at
  // start-up, as their own Undo step (settings.photoPosts; until something moves, it looks again).
  // Undoing it keeps settings.photoPosts (stepTo), so it doesn't run again at the next start.
  function movePhotoPosts() {
    if (!window.LLImport || S.data.settings.photoPosts === true) return;
    // Nothing that could move: no copy of a large timeline taken at every start.
    if (!S.data.events.some((e) => e.source && LLImport.homeSlot(e.source) === 'posts' && postsOf(e).some(LLImport.hasPics))) return;
    const before = snap(S.data);
    const stamp = S.data.updatedAt;
    const r = LLImport.sortPhotoPosts(S.data, socialMode(), { uid, now: nowIso });
    // Nothing moved (it looks again next time), or, as for an import, the file would no longer fit
    // what the server takes: the timeline stays as it was.
    if (!r.posts || dataBytes() > 0.9 * LLImport.MAX_JSON) {
      S.data = unsnap(before);
      S.data.updatedAt = stamp;
      return;
    }
    S.data.settings.photoPosts = true;
    commit('Move posts with pictures to the photos layers');
    toast(`Posts with photos or videos now sit on the photos layers: ${fpl(r.posts, 'post', 'posts')} moved`, { label: 'Undo', fn: undo });
  }

  async function runImport(source, opts = {}) {
    const L = window.LLImport;
    if (!L) throw new Error('the import part of AllMyLife (import.js) is missing');
    const t0 = performance.now();
    const res = L.result();
    const version = Store.mode === 'server' ? await appVersion() : '';
    const o = L.options({ shared: socialMode(), ...opts, version }); // the layers as set, unless the screen chose
    const shared0 = socialMode(); // the setting when this import started
    const lap = (k, since) => (res.ms[k] = Math.round(performance.now() - since));
    const stop = (reason) => {
      res.reason = reason;
      res.ms.total = Math.round(performance.now() - t0);
      return res;
    };
    if (Store.mode !== 'server') return stop('needs-server');
    if (Store.blocked || S.importing) return stop('busy');
    S.importing++;
    const progress = (p) => {
      Object.assign(importState, { phase: p.phase, done: p.done || 0, total: p.total || 0 });
      if (!o.dryRun) reportImport(p);
      if (o.onProgress) o.onProgress(p);
    };
    Object.assign(importState, { running: true, phase: 'read', done: 0, total: 0 });
    try {
      let t = performance.now();
      let records = o.records;
      if (!records) {
        const reader = L.platform(o.kind).reader();
        if (!reader) return stop('unreadable');
        progress({ phase: 'read', done: 0, total: 0 });
        records = await reader.read(source, { signal: o.signal, placeName: nearestPlace, onProgress: (x) => progress({ phase: 'read', done: x.done, total: x.total }) });
      }
      lap('read', t);
      if (!records || records.ok === false) return stop(records && records.problem === 'no-backup' ? 'no-backup' : 'unreadable');
      for (const w of (records.report && records.report.warnings) || []) if (w && w.code) res.problems.push({ code: String(w.code), n: Number(w.n) || 0 });
      const filtered = L.filter(records, o);
      if (filtered.reason) return stop(filtered.reason);
      res.posts.filteredOut = filtered.filteredOut;
      res.posts.empty = filtered.empty;
      const planned = L.plan(filtered, L.index(S.data.events, S.data.removedImports, version, o.kind));
      res.plan = { memories: planned.memories, posts: planned.posts.length, photos: planned.photos, videos: planned.videos, bytes: planned.bytes };
      res.posts.already = planned.already;
      res.posts.removed = planned.removed; // deleted by you: not brought back
      res.photos.removed = planned.mediaRemoved;
      res.photos.failedBefore = planned.mediaFailed; // couldn't come in last time: not tried again
      res.photos.absent = planned.mediaAbsent; // not in the chosen folder: left out, tried again next time
      if (o.dryRun) {
        res.ok = true;
        // For the import screen's preview: what was chosen and what would come in (not enumerable, so
        // a test that reads the result as JSON never carries it).
        Object.defineProperty(res, 'dry', { value: { filtered, planned } });
        return stop('');
      }
      if (dataBytes() + planned.json > 0.8 * L.MAX_JSON) return stop('too-big');
      if (planned.bytes) {
        let free = null;
        try {
          free = (await (await fetch('api/where', { cache: 'no-store' })).json()).free;
        } catch {
          free = null;
        }
        // Only a warning: files an earlier, cancelled run already copied are counted here but take
        // no new space. A disk that really fills stops the copy ('disk-full', from the server).
        if (typeof free === 'number' && planned.bytes * 1.1 > free) res.problems.push({ code: 'low-space', n: Math.round(planned.bytes - free) });
      }
      t = performance.now();
      const host = { uploadPhoto, putPhoto, head: havePhoto };
      const copied = await L.copy(source, planned, { ...opts, onProgress: progress }, host);
      lap('media', t);
      res.photos = { ...copied.photos, removed: planned.mediaRemoved, failedBefore: planned.mediaFailed, absent: planned.mediaAbsent };
      res.videos = copied.videos;
      const failures = [['photos-failed', copied.photos.failed], ['videos-failed', copied.videos.failed], ['videos-unplayable', copied.videos.unplayable], ['videos-too-big', copied.videos.tooBig]];
      for (const [code, n] of failures) if (n) res.problems.push({ code, n });
      if (copied.cancelled) {
        res.cancelled = true;
        return stop('');
      }
      if (copied.stop) return stop(copied.stop);
      t = performance.now();
      progress({ phase: 'build', done: 0, total: 1 });
      // An open memory form would write its own copy of a day back over what the import adds:
      // it is saved and closed first (its edit is its own Undo step).
      settleForHistory();
      const before = snap(S.data);
      const stamp0 = S.data.updatedAt;
      let made;
      let regrouped = false;
      try {
        // Layers chosen differently on the import screen (opts.shared): the setting follows, and
        // memories already imported move to match, in the import's own Undo step. Otherwise the import
        // follows the setting as it is now (changed in Settings, or undone, while the files copied).
        o.shared = opts.shared === undefined || L.modeOf(opts.shared) === shared0 ? socialMode() : L.modeOf(opts.shared);
        if (o.shared !== socialMode()) regrouped = setSocialLayers(o.shared);
        made = L.build(S.data, filtered, copied.stored, o, { uid, now: nowIso }); // o carries the version
      } catch (err) {
        console.error(err);
        S.data = unsnap(before); // build changes the timeline in place: put it back, so "nothing was added" is true
        S.data.updatedAt = stamp0;
        requestRender();
        return stop('failed');
      }
      // The estimate above is rough: the real file must still fit what the server takes.
      if (made.days && dataBytes() > 0.9 * L.MAX_JSON) {
        const stamp = S.data.updatedAt;
        S.data = unsnap(before); // build and this check run in one go: nothing else changed meanwhile
        S.data.updatedAt = stamp;
        return stop('too-big'); // the copied files stay in photos/ and are reused next time
      }
      Object.assign(res, { made: made.made, extended: made.extended, layerIds: made.layerIds, eventIds: made.eventIds });
      res.posts.added = made.added;
      res.posts.byCategory = made.byCategory;
      if (made.dayFull) res.problems.push({ code: 'day-full', n: made.dayFull });
      lap('build', t);
      // Files that can never come in are remembered (in the same Undo step), so a later import doesn't
      // offer them again; it counts them as couldn't be read before.
      const never = [...new Set((copied.never || []).filter((k) => typeof k === 'string' && k))];
      if (never.length) {
        const r = S.data.removedImports || {};
        // A list from another version is replaced: its files were just tried again.
        S.data.removedImports = { posts: [], media: [], postMedia: [], ...r, failed: [...new Set([...failedNow(r, version), ...never])].slice(-REMOVED_MAX), failedIn: version };
      }
      if (made.days || never.length || regrouped) {
        t = performance.now();
        progress({ phase: 'save', done: 0, total: 1 });
        const stepBefore = Hist.past[Hist.past.length - 1] || null;
        try {
          const from = L.platform(o.kind).name;
          if (made.days) commit(`Import ${plural(made.days, 'day', 'days')} from ${from}`); // one Undo step, one save, one draw
          else if (regrouped) commit(socialLabel(o.shared)); // nothing new, but memories moved layers
          else commit(`Note ${from} files that couldn’t be imported`); // not the screen's Undo: nothing was added
        } catch (err) {
          // The memories are in (and saving was asked for) but drawing them failed: said on Done.
          console.error(err);
          res.problems.push({ code: 'end-failed', n: 1 });
          Store.schedule();
        }
        const step = Hist.past[Hist.past.length - 1] || null;
        if (made.days && step !== stepBefore) res.histStep = step; // this import's own step, for the screen's Undo
        const saved = await settleSave();
        lap('save', t);
        // The memories stay in the timeline (Undo takes them away), and saving goes on trying.
        if (!saved) return stop('not-saved');
      }
      res.ok = true;
      return stop('');
    } finally {
      S.importing--;
      importState.running = false;
      if (!o.dryRun) reportImport(null, res.cancelled ? 'cancelled' : res.ok ? 'done' : res.reason || 'failed');
    }
  }
  // For tests: the engine without the screen (spec 6.4).
  let importCtl = null;
  const needImport = () => {
    if (!window.LLImport) throw new Error('the import part of AllMyLife (import.js) is missing');
    return window.LLImport;
  };
  window.__allmylifeImport = {
    source: (files) => (files ? needImport().folderSource(files) : needImport().devSource()),
    async scan(source, { names = false, kind = 'facebook' } = {}) {
      const L = needImport();
      const reader = L.platform(kind).reader();
      if (!reader) throw new Error(`the ${L.platform(kind).name} reader is missing`);
      return L.summary(await reader.read(source || (await L.devSource()), { placeName: nearestPlace }), { names });
    },
    async run(source, options = {}) {
      const L = needImport();
      const src = source || (await L.devSource());
      // A second call while one runs gets 'busy' and leaves the running one's cancel alone.
      if (S.importing || Store.blocked) return runImport(src, options);
      const ctl = new AbortController();
      if (options.signal) {
        if (options.signal.aborted) ctl.abort();
        else options.signal.addEventListener('abort', () => ctl.abort(), { once: true });
      }
      importCtl = ctl;
      try {
        return await runImport(src, { ...options, signal: ctl.signal });
      } finally {
        if (importCtl === ctl) importCtl = null;
      }
    },
    cancel: () => {
      if (importCtl) importCtl.abort();
    },
    state: () => ({ running: importState.running, phase: importState.phase, done: importState.done, total: importState.total }),
  };

  // ═══════════════════════════════════════════════════════════ Facebook and Instagram import screen
  // ⋯ → Import from social media…: a drawer docked under the timeline (#fbDrawer) in four steps. Backup: pick
  // Facebook or Instagram (FB.kind; '' until picked, and a folder of either kind sets it), then pick
  // or drop the unzipped folder, read once. Choose: kinds, months, videos and (once Instagram is in
  // play) whether the platforms share layers (FB.shared, settings.socialLayers); every change is a dry run of
  // runImport on the records already read, and the numbers and the two preview layers on the timeline
  // (previewMarkup, drawn under the real layers through computeLayout's opts.preview) are redrawn in the
  // same frame. Import: one bar and Cancel. Done: what happened, Show me, and Undo while the import is
  // still the latest change. Nothing on the timeline changes before Import.
  const fbiEl = $('#fbDrawer');
  const FB = { open: false, step: 'backup', state: '', seq: 0, kind: '', shared: 'own' };
  const fnum = (n) => Math.round(Number(n) || 0).toLocaleString('en-GB');
  const fpl = (n, one, many) => `${fnum(n)} ${n === 1 ? one : many}`;
  // Months are counted as year * 12 + month (0–11).
  const monthKey = (day) => {
    const m = /^(\d{4})-(\d\d)/.exec(String(day || ''));
    return m ? +m[1] * 12 + +m[2] - 1 : null;
  };
  const monthMs = (k) => Date.UTC(Math.floor(k / 12), k % 12, 1);
  const monthShort = (k) => `${MONTHS[k % 12]} ${Math.floor(k / 12)}`;
  const monthLong = (k) => `${MONTHS_LONG[k % 12]} ${Math.floor(k / 12)}`;
  const monthArg = (k) => `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`;
  function fbiSize(b) {
    const GB = 1024 ** 3;
    const MB = 1024 ** 2;
    if (b >= GB) return `${b >= 100 * GB ? fnum(b / GB) : (b / GB).toFixed(1)} GB`;
    if (b >= MB) return `${fnum(b / MB)} MB`;
    return b > 0 ? 'under 1 MB' : '0 MB';
  }
  // A long folder name, cut in the middle so its start and end stay readable.
  const midCut = (s, max) => (s.length <= max ? s : `${s.slice(0, Math.ceil((max - 1) / 2))}…${s.slice(s.length - Math.floor((max - 1) / 2))}`);
  const andList = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

  const FBI_TICK = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.4 6.3 4.9 8.7 9.7 3.5"/></svg>';
  // What differs between the platforms on this screen: the words, and Instagram's Stories row.
  const FBI_PLATFORMS = {
    facebook: {
      never: 'Messages, work, schools, cities and relationships are never imported.',
      how: ['On Facebook, open <b>Settings</b>, then <b>Download your information</b>.', 'Choose <b>Download or transfer information</b>, then your posts, photos and videos.', 'Pick <b>HTML</b> as the format and <b>All time</b> as the dates. Facebook tells you when the file is ready.'],
      folder: 'facebook-yourname-2025',
      inside: '<b>your_activity_across_facebook</b> or <b>posts</b>',
    },
    instagram: {
      never: 'Messages, comments, likes and followers are never imported.',
      how: ['On Instagram, open <b>Settings</b>, then <b>Accounts Center</b>, then <b>Your information and permissions</b>.', 'Choose <b>Download your information</b>, then <b>Download or transfer information</b> and your Instagram account.', 'Pick <b>HTML</b> as the format and <b>All time</b> as the dates. Instagram tells you when the file is ready.'],
      folder: 'instagram-yourname-2025',
      inside: '<b>your_instagram_activity</b> or <b>media</b>',
      stories: { key: 'stories', label: 'Stories', hint: 'Photos and videos you shared as stories', default: true },
    },
    x: {
      never: 'Messages, likes, followers and Grok chats are never imported.',
      how: ['On X, open <b>More</b>, then <b>Settings and privacy</b>, then <b>Your account</b>.', 'Choose <b>Download an archive of your data</b> and confirm it’s you.', 'X tells you when your archive is ready. That can take a day or more.'],
      folder: 'twitter-2025-01-31-…',
      inside: '<b>data</b>, next to a file called <b>Your archive.html</b>',
    },
    // Before a platform is picked.
    '': {
      never: 'Messages are never imported.',
      folder: 'facebook-yourname-2025</b>, <b>instagram-yourname-2025</b> or <b>twitter-2025-01-31-…',
      inside: '<b>your_activity_across_facebook</b>, <b>your_instagram_activity</b> or <b>data</b>',
    },
  };
  const FBI_KINDS = ['facebook', 'instagram', 'x'];
  const fbiPf = () => FBI_PLATFORMS[FB.kind] || FBI_PLATFORMS[''];
  const fbiName = () => (FB.kind ? LLImport.platform(FB.kind).name : 'Facebook, Instagram or X');
  const fbiNote = () => `<div class="fbi-note"><svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4.5" y="9" width="11" height="8" rx="2"/><path d="M7 9V6.8a3 3 0 0 1 6 0V9"/></svg>${fbiPf().never} Nothing leaves this computer.</div>`;
  const FBI_STEPS = [['backup', 'Backup'], ['choose', 'Choose'], ['import', 'Import'], ['done', 'Done']];
  // Problems with the backup (step 1), each with "Choose another folder".
  const fbiReadErrors = (n = fbiName()) => ({
    'no-backup': [`This folder isn’t ${/^[IX]/.test(n) ? 'an' : 'a'} ${n} backup`, `Choose the folder you unzipped from ${n}. Inside it is a folder called ${fbiPf().inside}.`],
    unreadable: ['Some pages in this backup can’t be read', `The backup may have been cut short while it downloaded or unzipped. Download it again from ${n}, unzip it, then choose the new folder.`],
    dates: ['AllMyLife can’t tell the dates in this backup', `Too many posts have dates AllMyLife can’t read, so it won’t bring in only half of them. Download the backup again with ${n} set to English, then choose it here.`],
    nothing: ['There’s nothing to bring in from this backup', 'AllMyLife read it but found no posts, photos or videos with a date. Check that you chose the right folder.'],
    'needs-server': [`${FB.kind ? n : 'Social media'} import works in the AllMyLife app`, 'This is AllMyLife in a web browser, which can’t keep your photos and videos. Open the AllMyLife app on your computer and import from there.'],
  });
  // Problems while importing (step 3). [title, words, what the timeline holds now]
  const FBI_RUN_ERRORS = {
    'disk-full': ['Your disk is full.', 'Free some space, then import again. Nothing was added.'],
    'server-gone': ['AllMyLife stopped answering.', 'The part of AllMyLife that keeps your files stopped while copying them. Nothing was added. Close AllMyLife, open it again, then import again.'],
    moving: ['Your memories folder is being moved.', 'Import again once the move has finished. Nothing was added.'],
    'too-big': ['That’s more memories than one timeline file can hold.', 'Choose fewer kinds or fewer months, then import again. Nothing was added.'],
    'not-saved': ['Your posts are on your timeline, but they aren’t saved yet.', 'AllMyLife keeps trying to save them. Keep it open until the top bar says Saved.'],
    busy: ['Another import is still running.', 'Wait until it has finished, then import again. Nothing was added.'],
    failed: ['Something went wrong.', 'Nothing was added. Close this and try again.'],
  };

  function fbiStepsHtml() {
    const at = FBI_STEPS.findIndex(([k]) => k === FB.step);
    return `<ol class="fbi-steps" aria-label="Steps">${FBI_STEPS.map(([k, label], i) => {
      const cls = i < at ? 'done' : i === at ? 'now' : '';
      const mark = i < at ? FBI_TICK : i + 1;
      const link = i < FBI_STEPS.length - 1 ? `<li class="fbi-link${i < at ? ' done' : ''}" aria-hidden="true"></li>` : '';
      return `<li class="fbi-step ${cls}"${i === at ? ' aria-current="step"' : ''}><i aria-hidden="true">${mark}</i>${label}${i < at ? '<span class="sr-only">, done</span>' : ''}</li>${link}`;
    }).join('')}</ol>`;
  }
  const fbiNameHtml = () => `<code class="fbi-code" title="${esc(FB.path || FB.name)}">${esc(midCut(FB.name || 'folder', 34))}</code>`;
  function fbiSubHtml() {
    if (!FB.sum) return FB.state === 'reading' && FB.name ? `Reading ${fbiNameHtml()}…` : 'Bring your posts, photos and videos onto your timeline. Nothing leaves this computer.';
    const s = FB.sum;
    const posts = s.posts.total - s.posts.empty;
    const secs = FB.secs < 0.1 ? 'under a second' : `${FB.secs < 10 ? FB.secs.toFixed(1) : fnum(FB.secs)} seconds`;
    const m = [s.media.photos.n ? `<b>${fpl(s.media.photos.n, 'photo', 'photos')}</b>` : '', s.media.videos.n ? `<b>${fpl(s.media.videos.n, 'video', 'videos')}</b>` : ''].filter(Boolean);
    const size = `(${fbiSize(s.media.photos.bytes + s.media.videos.bytes)})`;
    if (!posts && m.length) return `Read ${fbiNameHtml()} in ${secs}: ${andList(m)} ${size}, and no posts.`;
    let t = `Read ${fbiNameHtml()} in ${secs}: <b>${fpl(posts, 'post', 'posts')}</b>`;
    if (posts && FB.pFirst != null) t += ` from <b>${monthLong(FB.pFirst)}</b> to <b>${monthLong(FB.pLast)}</b>, on <b>${fpl(s.posts.days, 'day', 'days')}</b>`;
    if (m.length) t += `, with ${andList(m)} ${size}`;
    return `${t}.`;
  }
  function fbiDraw() {
    const body = FB.step === 'choose' ? fbiChooseHtml() : FB.step === 'import' ? fbiImportHtml() : FB.step === 'done' ? fbiDoneHtml() : fbiBackupHtml();
    fbiEl.innerHTML = `<div class="fbi-grab" aria-hidden="true"></div>
      <div class="fbi-head"><div class="fbi-icon" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M2.8 6.2a1.5 1.5 0 0 1 1.5-1.5h3.4l1.6 1.8h6.4a1.5 1.5 0 0 1 1.5 1.5v6.8a1.5 1.5 0 0 1-1.5 1.5H4.3a1.5 1.5 0 0 1-1.5-1.5z"/><path d="M10 9v4.4M8 11.4l2 2 2-2"/></svg></div>
        <div class="fbi-titles"><h2 class="fbi-title" id="fbiTitle">Bring in your ${FB.kind ? fbiName() : 'social media'} posts</h2><div class="fbi-sub" id="fbiSub">${fbiSubHtml()}</div></div>${fbiStepsHtml()}</div>
      <div class="fbi-body">${body.main}</div>
      <div class="fbi-foot">${body.foot}</div>`;
    const sub = $('#fbiSub', fbiEl);
    sub.title = sub.textContent;
    if (FB.step === 'choose') fbiFill();
  }
  // Puts the keyboard on the step's main button.
  function fbiFocus() {
    const b = $('.fbi-foot .btn.primary:not(:disabled)', fbiEl) || $('.fbi-body .btn.primary', fbiEl) || $('.fbi-foot .btn:not(:disabled)', fbiEl);
    if (b) b.focus({ preventScroll: true });
  }

  // ── step 1: the backup
  function fbiBackupHtml() {
    const foot = `${fbiNote()}<span class="sp"></span>`;
    // Opening (the folder's files are still being listed) and reading look the same: something is
    // moving from the moment a folder is picked or dropped.
    if (FB.state === 'reading' || FB.state === 'opening') {
      const msg = FB.state === 'opening' ? 'Opening your folder…' : 'Reading your backup…';
      return {
        main: `<div class="fbi-pane one"><div><p class="fbi-msg">${msg}</p><p class="fbi-text" id="fbiReadText">${fbiReadText()}</p>
          <div class="fbi-progress${fbiBusy() ? ' busy' : ''}" role="progressbar" aria-label="${msg.slice(0, -1)}" aria-valuemin="0" aria-valuemax="100"><b id="fbiReadBar"></b></div></div></div>`,
        foot: `${foot}<button type="button" class="btn" data-fbi="cancel-read">Cancel</button>`,
      };
    }
    const plats = FBI_KINDS.map((k) => {
      const on = FB.kind === k;
      // Today's logo (X's, not the bird it had before 2023).
      const logo = window.LLPlatforms ? LLPlatforms.platform(k, new Date().toISOString()).icon : '';
      return `<button type="button" role="radio" class="${on ? 'on' : ''}" data-fbi="plat" data-kind="${k}" aria-checked="${on}" tabindex="${on || (!FB.kind && k === FBI_KINDS[0]) ? 0 : -1}">${logo}<span>${LLImport.platform(k).name}</span></button>`;
    }).join('');
    const steps = FB.kind
      ? `<h3>How to get your backup</h3><ol class="fbi-how">
      ${fbiPf().how.map((x) => `<li>${x}</li>`).join('\n      ')}
      <li>Download it and <b>unzip</b> it, then choose that folder here.</li></ol>`
      : '<p class="fbi-text">Pick one to see how to download your backup from it.</p>';
    const how = `<div><h3 id="fbiPlatH">Where is your backup from?</h3><div class="seg fbi-plats" role="radiogroup" aria-labelledby="fbiPlatH">${plats}</div>${steps}</div>`;
    const err = fbiReadErrors()[FB.state];
    let pick;
    if (FB.state === 'needs-server') pick = `<div class="fbi-pick" role="alert"><p class="fbi-msg">${err[0]}</p><p>${err[1]}</p></div>`;
    else if (err) {
      pick = `<div class="fbi-pick" role="alert"><p class="fbi-msg bad">${err[0]}</p><p>${err[1]}</p>${FB.name ? `<p>Folder: ${fbiNameHtml()}</p>` : ''}
        <button type="button" class="btn primary" data-fbi="choose">Choose another folder</button></div>`;
    } else {
      pick = `<div class="fbi-pick"><p class="fbi-msg">Choose the folder you unzipped</p><p>It’s called something like <b>${fbiPf().folder}</b>. You can also drop the folder here.</p>
        <button type="button" class="btn primary" data-fbi="choose">Choose your backup folder…</button></div>`;
    }
    return { main: `<div class="fbi-pane">${how}${pick}</div>`, foot: `${foot}<button type="button" class="btn" data-fbi="close">Cancel</button>` };
  }
  // Facebook or Instagram, picked on the backup step: its own how-to; a problem with the other's folder doesn't carry over.
  function fbiPickPlatform(k) {
    if (!FBI_KINDS.includes(k) || !FB.open || FB.step !== 'backup' || FB.state === 'reading' || FB.state === 'opening' || k === FB.kind) return;
    Object.assign(FB, { kind: k, state: FB.state === 'needs-server' ? FB.state : '', name: '', path: '' });
    fbiDraw();
    const b = $(`[data-fbi="plat"][data-kind="${k}"]`, fbiEl);
    if (b) b.focus({ preventScroll: true });
  }
  const fbiReadText = () =>
    FB.state === 'opening'
      ? FB.found
        ? `Found ${fpl(FB.found, 'file', 'files')} so far…`
        : 'Looking through its files. A big backup can take a moment.'
      : FB.read.total
        ? `${fnum(FB.read.done)} of ${fpl(FB.read.total, 'page', 'pages')}`
        : FB.listed && FB.listed.done < FB.listed.total
          ? `Looking through its files… ${fnum(FB.listed.done)} of ${fnum(FB.listed.total)}`
          : 'Finding the pages in your backup…';
  // No total yet: the bar moves on its own, so it never sits empty looking stuck.
  const fbiBusy = () => FB.state === 'opening' || !FB.read.total;
  function fbiReadProgress() {
    const t = $('#fbiReadText', fbiEl);
    const bar = $('#fbiReadBar', fbiEl);
    if (!t || !bar) return;
    t.textContent = fbiReadText();
    const busy = fbiBusy();
    bar.parentElement.classList.toggle('busy', busy);
    if (busy) {
      bar.style.width = '';
      bar.parentElement.removeAttribute('aria-valuenow');
      return;
    }
    const pc = Math.round((FB.read.done / FB.read.total) * 100);
    bar.style.width = `${pc}%`;
    bar.parentElement.setAttribute('aria-valuenow', pc);
  }
  // From the moment the folder is picked or dropped until its files are listed (which, for a big
  // backup, can take a few seconds before the app is handed anything).
  function fbiOpening() {
    Object.assign(FB, { state: 'opening', found: 0, name: '', path: '' });
    fbiDraw();
    fbiFocus();
  }
  // Choose: the system's folder picker. When it closes and the window has focus again, the
  // listing has begun: say so unless the folder has already arrived (or the picker was cancelled).
  function fbiChoose() {
    const tok = {};
    FB.pick = tok;
    window.addEventListener(
      'focus',
      () =>
        setTimeout(() => {
          if (FB.pick === tok && FB.open && FB.step === 'backup' && FB.state !== 'reading' && FB.state !== 'opening' && FB.state !== 'needs-server') fbiOpening();
        }, 250),
      { once: true }
    );
    $('#fbFolderInput').click();
  }
  const fbiCanTake = () => FB.open && FB.step === 'backup' && FB.state !== 'reading' && FB.state !== 'needs-server';
  // A picked folder (<input webkitdirectory>), or the files of a dropped one.
  function fbiUseFiles(files) {
    if (!fbiCanTake() || !files || !files.length) return false;
    fbiRead(files);
    return true;
  }
  async function fbiRead(files) {
    const src = LLImport.folderSource(files);
    Object.assign(FB, { source: src, name: src.name, path: src.name, state: 'reading', read: { done: 0, total: 0 }, listed: null, sum: null, records: null });
    // Listing a big folder takes a moment the first time: the screen counts the files as it goes.
    const list = src.list;
    src.list = () =>
      list((done, total) => {
        if (FB.source !== src || FB.state !== 'reading') return;
        FB.listed = { done, total };
        fbiReadProgress();
      });
    const ctl = new AbortController();
    FB.ctl = ctl;
    fbiDraw();
    fbiFocus();
    const t0 = performance.now();
    let rec;
    const readAs = (kind) =>
      LLImport.platform(kind).reader().read(src, {
        signal: ctl.signal,
        placeName: nearestPlace,
        onProgress: (p) => {
          if (FB.ctl !== ctl) return;
          FB.read = { done: p.done || 0, total: p.total || 0 };
          fbiReadProgress();
        },
      });
    // Reading runs at full speed even with the window covered (the shell turns Chromium's slowing off
    // while it hears of an import): listing a big folder pauses between slices, which a covered window
    // would stretch to a second each.
    reportImport({ phase: 'read', done: 0, total: 0 });
    try {
      // Not picked yet: read as Facebook first.
      const first = FB.kind || FBI_KINDS[0];
      rec = await readAs(first);
      let got = first;
      // Another platform's backup, chosen here: it is read as what it is, and the screen follows
      // (with that platform's own words, also for a problem with it).
      for (const other of FBI_KINDS) {
        if (other === first || !rec || rec.problem !== 'no-backup' || !LLImport.platform(other).reader() || FB.ctl !== ctl) continue;
        const alt = await readAs(other);
        if (alt && alt.problem !== 'no-backup') {
          rec = alt;
          got = other;
        }
      }
      if (FB.ctl === ctl && rec && rec.problem !== 'no-backup') FB.kind = got;
    } catch (err) {
      rec = err && err.aborted ? null : { ok: false, problem: 'unreadable' };
    } finally {
      reportImport(null, 'read');
    }
    if (FB.ctl !== ctl || !FB.open) return; // closed, or cancelled and something else started
    FB.ctl = null;
    if (!rec) {
      FB.state = ''; // cancelled
      fbiDraw();
      fbiFocus();
      return;
    }
    FB.secs = (performance.now() - t0) / 1000;
    if (!rec.ok) {
      FB.state = rec.problem === 'no-backup' || rec.problem === 'dates' ? rec.problem : 'unreadable';
      fbiDraw();
      fbiFocus();
      return;
    }
    await fbiTake(rec);
  }
  // The backup is read: its months, kinds and totals, then the choose step.
  async function fbiTake(rec) {
    let k0 = Infinity;
    let k1 = -Infinity;
    let p0 = Infinity;
    let p1 = -Infinity;
    for (const p of rec.posts) {
      const k = p && p.cat !== 'empty' ? monthKey(p.day) : null;
      if (k == null) continue;
      k0 = Math.min(k0, k);
      k1 = Math.max(k1, k);
      p0 = Math.min(p0, k);
      p1 = Math.max(p1, k);
    }
    for (const m of rec.media) {
      const k = m ? monthKey(m.day) : null;
      if (k == null) continue;
      k0 = Math.min(k0, k);
      k1 = Math.max(k1, k);
    }
    // A picture that is only part of a post (Instagram's) is drawn with its post, not on the photos lane.
    const own = rec.media.filter((m) => m && !m.postOnly && monthKey(m.day) != null);
    const pics = fbiPicsOf(rec, true);
    if (k0 === Infinity) {
      FB.state = 'nothing';
      fbiDraw();
      fbiFocus();
      return;
    }
    const sum = LLImport.summary(rec);
    const n = k1 - k0 + 1;
    const perP = new Array(n).fill(0);
    const perM = new Array(n).fill(0);
    let vids = 0;
    // A post with pictures is drawn on the photos lane, as its pictures (where it goes, from 1.15.0).
    for (const p of rec.posts) if (p && p.cat !== 'empty' && monthKey(p.day) != null) (pics.n(p) ? perM : perP)[monthKey(p.day) - k0] += pics.n(p) || 1;
    for (const m of rec.media) {
      if (!m || monthKey(m.day) == null) continue;
      if (!m.postOnly && !pics.inPost.has(m.key)) perM[monthKey(m.day) - k0]++;
      if (m.type === 'video') vids++;
    }
    let busy = null;
    perP.forEach((v, i) => {
      if (v && (!busy || v > busy.n)) busy = { k: k0 + i, n: v };
    });
    const reader = LLImport.platform(FB.kind).reader();
    const cats = (reader && reader.CATEGORIES) || [];
    const kinds = cats.filter((c) => c && c.key !== 'empty' && sum.posts.byCategory[c.key] > 0);
    // Instagram's stories are a kind of their own: ticking it brings in the stories layer.
    const st = fbiPf().stories;
    if (st && own.some((m) => m.story)) kinds.push(st);
    Object.assign(FB, {
      records: rec, sum, K0: k0, K1: k1, pFirst: p0 === Infinity ? null : p0, pLast: p1 === -Infinity ? null : p1,
      maxP: Math.max(1, ...perP), maxM: Math.max(1, ...perM), maxAll: Math.max(1, ...perP.map((v, i) => v + perM[i])), busy, hasMedia: own.length > 0 || rec.posts.some((p) => p && pics.n(p)), vidsAll: vids,
      kinds, cats: new Set(kinds.filter((c) => c.default && !(c.offWith && S.data.events.some((ev) => ev.source && ev.source.kind === c.offWith && ev.source.part === 'posts'))).map((c) => c.key)), mode: 'all', from: k0, to: k1, keep: null, videos: true,
      calc: null, free: null, allIn: false, state: '', step: 'choose', prevView: FB.prevView || { ...S.view },
    });
    const all = await runImport(FB.source, { records: rec, dryRun: true, categories: 'all', kind: FB.kind });
    if (!FB.open || FB.records !== rec) return;
    FB.allIn = !!(all.ok && all.dry && !all.dry.planned.posts.length && !all.dry.planned.media.length && !all.dry.planned.topUp.some((t) => t.media.length));
    fetch('api/where', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => {
        if (FB.records !== rec || typeof j.free !== 'number') return;
        FB.free = j.free;
        if (FB.step === 'choose') fbiFill();
      })
      .catch(() => {});
    fbiDraw();
    await fbiPlan();
    fbiFocus();
    // The view goes to the backup's years (at least a year and a half), and the preview layers into sight.
    const a = monthMs(k0);
    const b = monthMs(k1 + 1);
    const span = Math.max(b - a, 1.5 * YEAR) * 1.08;
    const mid = (a + b) / 2;
    const toPreview = () => {
      if (FB.records === rec && FB.step === 'choose') lanesWrap.scrollTop = lanesWrap.scrollHeight;
    };
    toPreview();
    animateTo({ start: mid - span / 2, end: mid + span / 2 }).then(() => requestAnimationFrame(toPreview));
  }
  // onCount(n) hears how many files were found so far (now and then); if it throws, the walk stops.
  async function fbiEntries(entries, onCount = () => {}) {
    const out = [];
    const walk = async (en) => {
      if (en.isFile) {
        const f = await new Promise((res, rej) => en.file(res, rej));
        Object.defineProperty(f, 'webkitRelativePath', { value: en.fullPath.replace(/^\/+/, '') });
        out.push(f);
        if (out.length % 100 === 0) onCount(out.length);
      } else if (en.isDirectory) {
        const r = en.createReader();
        for (;;) {
          const batch = await new Promise((res, rej) => r.readEntries(res, rej));
          if (!batch.length) break;
          for (const c of batch) await walk(c);
        }
      }
    };
    for (const en of entries) await walk(en);
    return out;
  }

  // ── step 2: choose
  function fbiOptions() {
    const months = FB.mode === 'months';
    const st = fbiPf().stories;
    return {
      kind: FB.kind,
      ...(FB.sharedPicked ? { shared: FB.shared } : {}), // only a choice made on this screen
      records: FB.records,
      categories: [...FB.cats].filter((k) => !st || k !== st.key),
      // Instagram: the stories layer comes when Stories is ticked. Facebook: nothing ticked, nothing comes
      // in (a backup without posts: its pictures do).
      mediaLayer: st && FB.kinds.some((k) => k.key === st.key) ? FB.cats.has(st.key) : FB.cats.size > 0 || !FB.kinds.length,
      videos: FB.videos,
      from: months ? monthArg(FB.from) : '',
      to: months ? monthArg(FB.to) : '',
    };
  }
  // One dry run on the backup already read; the numbers and the preview follow in the same frame.
  async function fbiPlan() {
    if (!FB.records) return;
    const seq = ++FB.seq;
    const res = await runImport(FB.source, { ...fbiOptions(), dryRun: true });
    if (seq !== FB.seq || !FB.open || FB.step !== 'choose') return;
    if (!res.ok || !res.dry) return; // busy for a moment (Add photos): the last numbers stay
    FB.calc = fbiCalc(res.dry);
    fbiFill();
    render();
  }
  // The pictures of a backup's posts: n(post) counts those that would come with it (videos only when
  // they are chosen, or all: true); inPost holds every picture the posts point at (drawn with its post).
  // posts: whose pictures count as in a post (default all); the import skips the album copy of a
  // picture only when its post comes in (LLImport.filter), so the choose step passes the chosen posts.
  function fbiPicsOf(rec, all, posts = rec.posts) {
    const byKey = new Map(rec.media.filter(Boolean).map((m) => [m.key, m]));
    const inPost = new Set(posts.flatMap((p) => (p && Array.isArray(p.media) ? p.media : [])));
    const n = (p) => (Array.isArray(p.media) ? p.media : []).filter((k) => {
      const m = byKey.get(k);
      return m && m.path && (all || m.type !== 'video' || FB.videos);
    }).length;
    return { n, inPost };
  }
  // Month by month, what comes in, what is already in, and what isn't coming. Posts with pictures are
  // counted on the photos lane, as their pictures.
  function fbiCalc({ filtered, planned }) {
    const R = FB.records;
    const gone = S.data.removedImports || {};
    const gonePosts = new Set(Array.isArray(gone.posts) ? gone.posts : []);
    const goneMedia = new Set([...(Array.isArray(gone.media) ? gone.media : []), ...failedNow(gone, FB.ver || '')]);
    const n = FB.K1 - FB.K0 + 1;
    const z = () => new Array(n).fill(0);
    const P = { add: z(), ink: z(), grey: z() };
    const M = { add: z(), ink: z(), grey: z() };
    const addP = new Set(planned.posts.map((p) => p.key));
    const inP = new Set(filtered.posts.map((p) => p.key));
    const addM = new Set(planned.media.map((m) => m.key));
    const inM = new Set(filtered.media.map((m) => m.key));
    const days = new Set(planned.posts.map((p) => p.day));
    const a = FB.mode === 'months' ? FB.from : -Infinity;
    const b = FB.mode === 'months' ? FB.to : Infinity;
    const kinds = {};
    let vids = 0;
    const pics = fbiPicsOf(R, false, filtered.posts);
    // What each preview lane adds: posts with words only on the posts lane; posts with pictures and
    // pictures in no post on the photos lane (one each).
    const add = { posts: 0, photos: 0 };
    for (const p of R.posts) {
      const k = p && p.cat !== 'empty' ? monthKey(p.day) : null;
      if (k == null) continue;
      const i = k - FB.K0;
      const np = pics.n(p);
      const row = np ? M : P;
      if (addP.has(p.key)) {
        row.add[i] += np || 1;
        add[np ? 'photos' : 'posts']++;
      }
      else if (inP.has(p.key) && !gonePosts.has(p.key)) row.ink[i] += np || 1;
      else row.grey[i] += np || 1;
      if (k >= a && k <= b) kinds[p.cat] = (kinds[p.cat] || 0) + 1;
    }
    for (const m of R.media) {
      const k = m ? monthKey(m.day) : null;
      if (k == null) continue;
      const i = k - FB.K0;
      if (m.type === 'video' && k >= a && k <= b) vids++;
      if (m.postOnly || pics.inPost.has(m.key)) continue; // drawn with its post
      if (addM.has(m.key)) M.add[i]++, add.photos++;
      else if (inM.has(m.key) && !goneMedia.has(m.key)) M.ink[i]++;
      else M.grey[i]++;
      if (m.story && k >= a && k <= b) kinds.stories = (kinds.stories || 0) + 1;
    }
    const fix = (planned.topUp || []).filter((t) => t.media.length);
    return {
      fix: fix.length, fixFiles: fix.reduce((n, t) => n + t.media.length, 0),
      P, M, add, kinds, vids, days: days.size, failed: planned.mediaFailed || 0, absent: planned.mediaAbsent || 0, posts: planned.posts.length, media: planned.media.length, photos: planned.photos, videos: planned.videos,
      bytes: planned.bytes, already: planned.already, chosen: filtered.posts.length, chosenMedia: filtered.media.length,
    };
  }
  // Own or shared layers, chosen on this screen: Import applies it (fbiOptions).
  function fbiPickLayers(shared) {
    Object.assign(FB, { shared, sharedPicked: true });
    fbiFill();
    render(); // the preview layers' names
    const b = $(`[data-fbi="lay-${shared}"]`, fbiEl);
    if (b && fbiEl.contains(document.activeElement) && document.activeElement.matches('[data-fbi^="lay-"]')) b.focus({ preventScroll: true });
  }
  // Shared or own layers: offered once two platforms are in play (an Instagram or X import, their
  // memories already in, or layers already shared). The words below say where it goes (fbiFill).
  // "Shared with" names the platforms whose posts would share the layers with this one: the others with
  // posts on the timeline, in FBI_KINDS order (as LLImport.findLayer ranks them), else Facebook
  // (Instagram on a Facebook import).
  function fbiLayersHtml() {
    const has = (k) => S.data.events.some((ev) => ev.source && ev.source.kind === k && ev.source.part === 'posts');
    const others = FBI_KINDS.filter((k) => k !== FB.kind && has(k));
    const other = others[0] || (FB.kind !== 'facebook' ? 'facebook' : 'instagram');
    const show = FB.kind !== 'facebook' || FB.shared !== 'own' || has(other);
    if (!show) return '';
    const withNames = andList((others.length ? others : [other]).map((k) => LLImport.platform(k).name));
    return `<div class="fbi-sep tight"></div><div class="fbi-lay"><h3 id="fbiLayH">Layers</h3>
      <div class="seg" role="radiogroup" aria-labelledby="fbiLayH"><button type="button" role="radio" data-fbi="lay-own">Own layers</button><button type="button" role="radio" data-fbi="lay-shared">Shared with ${esc(withNames)}</button><button type="button" role="radio" data-fbi="lay-one">One layer</button></div></div>
      <p class="fbi-hint" id="fbiLayS"></p>`;
  }
  function fbiChooseHtml() {
    const kinds = FB.kinds.map((c) => `<label class="fbi-kind" title="${esc(c.hint || '')}"><input type="checkbox" value="${esc(c.key)}"${FB.cats.has(c.key) ? ' checked' : ''}><span class="fbi-box">${FBI_TICK}</span><span class="nm">${esc(c.label)}</span><span class="tr" aria-hidden="true"><b></b></span><span class="n"></span></label>`).join('');
    const mOpts = MONTHS_LONG.map((m, i) => `<option value="${i}">${m}</option>`).join('');
    let yOpts = '';
    for (let y = Math.floor(FB.K0 / 12); y <= Math.floor(FB.K1 / 12); y++) yOpts += `<option value="${y}">${y}</option>`;
    const vid = FB.vidsAll
      ? `<div class="fbi-sep"></div><div class="fbi-swrow"><button type="button" class="fbi-tog" id="fbiVid" data-fbi="vid" role="switch" aria-checked="${FB.videos}" aria-labelledby="fbiVidT" aria-describedby="fbiVidS"></button><div><div class="t" id="fbiVidT">Bring in videos too</div><div class="s" id="fbiVidS"></div></div></div>`
      : '';
    const main = `<div class="fbi-cols">
      <div class="fbi-col"><div class="fbi-ch"><h3 id="fbiKindsH">What kinds</h3><span id="fbiKindsHead"></span></div><div role="group" aria-labelledby="fbiKindsH">${kinds || `<p class="fbi-text">This backup has no posts to bring in, only photos and videos. They all come in, on the ${esc(LLImport.layerNames(S.data, FB.kind, FB.shared).media)} layer.</p>`}</div>${fbiLayersHtml()}</div>
      <div class="fbi-col"><div class="fbi-ch"><h3>When</h3><span>Your posts: ${monthShort(FB.K0)} – ${monthShort(FB.K1)}</span></div>
        <div class="seg" role="radiogroup" aria-label="When"><button type="button" role="radio" data-fbi="all">All time</button><button type="button" role="radio" data-fbi="months">Choose months</button></div>
        <div class="fbi-when">
          <label for="fbiFromM">From</label><select class="fbi-sel edge" id="fbiFromM" aria-label="From month">${mOpts}</select><select class="fbi-sel" id="fbiFromY" aria-label="From year">${yOpts}</select>
          <label for="fbiToM">To</label><select class="fbi-sel edge" id="fbiToM" aria-label="To month">${mOpts}</select><select class="fbi-sel" id="fbiToY" aria-label="To year">${yOpts}</select>
        </div>
        <div class="fbi-hint">Or drag the <span class="tk"></span>teal edges on the timeline above.</div>${vid}</div>
      <div class="fbi-col" aria-live="polite"><div class="fbi-ch"><h3>What will be added</h3></div>
        <div id="fbiAdd"><div class="fbi-big"><span class="num" id="fbiBigN"></span><span class="u" id="fbiBigU"></span><span class="d" id="fbiBigD"></span></div>
          <div class="fbi-stats"><div><b id="fbiStPh"></b><span>photos</span></div><div><b id="fbiStVid"></b><span>videos</span></div><div><b id="fbiStGB"></b><span>to copy</span></div></div>
          <div class="fbi-space" id="fbiSpace" hidden><span id="fbiSpaceT"></span><span class="ok" id="fbiSpaceOk"></span><div class="bar" aria-hidden="true"><b id="fbiSpaceB"></b></div></div>
          <div class="fbi-already" id="fbiAlready" hidden><i aria-hidden="true"></i><span id="fbiAlreadyT"></span></div></div>
        <div class="fbi-empty" id="fbiEmpty" hidden></div></div>
    </div>`;
    const foot = `${fbiNote()}<span class="sp"></span><button type="button" class="btn ghost" data-fbi="back">Back</button><button type="button" class="btn" data-fbi="close">Cancel</button>
      <button type="button" class="btn primary" data-fbi="import" id="fbiGo"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3.8v9.4M6.2 9.6 10 13.4l3.8-3.8M4.5 16.2h11"/></svg><span id="fbiGoT">Import</span></button>`;
    return { main, foot };
  }
  // Writes the latest numbers into the choose step (its controls stay, so focus never jumps).
  function fbiFill() {
    const c = FB.calc;
    const q = (id) => $(`#${id}`, fbiEl);
    if (!c || !q('fbiGo')) return;
    const max = Math.max(1, ...FB.kinds.map((k) => c.kinds[k.key] || 0));
    for (const row of $$('.fbi-kind', fbiEl)) {
      const box = $('input', row);
      const n = c.kinds[box.value] || 0;
      box.checked = FB.cats.has(box.value);
      $('.n', row).textContent = fnum(n);
      $('.tr b', row).style.width = n ? `${Math.max(3, Math.round((n / max) * 100))}%` : '0';
    }
    q('fbiKindsHead').textContent = FB.kinds.length ? `${FB.cats.size} of ${FB.kinds.length} ticked · ${fpl(c.chosen, 'post', 'posts')}` : 'Photos and videos only';
    for (const [act, on] of [['all', FB.mode === 'all'], ['months', FB.mode === 'months']]) {
      const b = $(`[data-fbi="${act}"]`, fbiEl);
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    }
    if (q('fbiLayS')) {
      for (const [act, on] of SOCIAL_MODES.map(([v]) => [`lay-${v}`, FB.shared === v])) {
        const b = $(`[data-fbi="${act}"]`, fbiEl);
        b.classList.toggle('on', on);
        b.setAttribute('aria-checked', String(on));
        b.tabIndex = on ? 0 : -1;
      }
      const n = LLImport.layerNames(S.data, FB.kind, FB.shared);
      const mv = FB.shared !== socialMode() ? socialMoves(FB.shared) : [];
      const moving = mv.length ? ` ${andList(mv.map((m) => fpl(m.n, `${m.name} memory`, `${m.name} memories`)))} already in move ${FB.shared === 'own' ? 'back' : 'there'} too.` : '';
      q('fbiLayS').innerHTML = `On <b>${esc(n.posts)}</b>${FB.hasMedia && n.media !== n.posts ? ` and <b>${esc(n.media)}</b>` : ''}.${moving} Change it any time in Settings.`;
    }
    q('fbiFromM').value = String(FB.from % 12);
    q('fbiFromY').value = String(Math.floor(FB.from / 12));
    q('fbiToM').value = String(FB.to % 12);
    q('fbiToY').value = String(Math.floor(FB.to / 12));
    if (q('fbiVid')) {
      q('fbiVid').setAttribute('aria-checked', String(FB.videos));
      q('fbiVidS').textContent = FB.videos ? `${fpl(c.vids, 'video', 'videos')} in the months you chose.` : `${fpl(c.vids, 'video stays', 'videos stay')} in the backup. Their posts still come in.`;
    }
    const any = c.posts + c.media + c.fix > 0;
    q('fbiAdd').hidden = !any;
    q('fbiEmpty').hidden = any;
    if (any) {
      // Only pictures missing from posts already in: the count is those pictures.
      const onlyFix = !c.posts && !c.media && c.fix;
      q('fbiBigN').textContent = fnum(onlyFix ? c.fixFiles : c.posts);
      q('fbiBigU').textContent = onlyFix ? (c.fixFiles === 1 ? 'missing picture' : 'missing pictures') : c.posts === 1 ? 'post' : 'posts';
      q('fbiBigD').innerHTML = onlyFix ? `for <b>${fpl(c.fix, 'post', 'posts')}</b> already on your timeline` : c.posts ? `on <b>${fpl(c.days, 'day', 'days')}</b>` : '';
      q('fbiStPh').textContent = fnum(c.photos);
      q('fbiStVid').textContent = fnum(c.videos);
      q('fbiStGB').textContent = fbiSize(c.bytes);
      const sp = q('fbiSpace');
      sp.hidden = FB.free == null;
      if (FB.free != null) {
        const short = c.bytes * 1.1 > FB.free;
        sp.classList.toggle('short', short);
        q('fbiSpaceT').textContent = short ? `Up to ${fbiSize(c.bytes)} to copy, and ${fbiSize(FB.free)} is free on this computer` : `${fbiSize(c.bytes)} of the ${fbiSize(FB.free)} free on this computer`;
        q('fbiSpaceOk').innerHTML = short ? 'May not fit' : `<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 7.4 5.8 10 11 4.2"/></svg>Plenty of space`;
        q('fbiSpaceB').style.width = c.bytes ? `${Math.min(100, Math.max(1.5, (c.bytes / Math.max(1, FB.free)) * 100))}%` : '0';
      }
      q('fbiAlready').hidden = !c.already && !c.failed && !c.absent;
      $('#fbiAlready > i', fbiEl).hidden = !c.already; // the square means “already on your timeline”, nothing else
      q('fbiAlreadyT').innerHTML = [
        c.already ? `<b>${c.already === 1 ? '1 post is' : `${fnum(c.already)} posts are`} already on your timeline</b> from an earlier import. ${c.fix ? `They aren’t added twice; ${c.fix === 1 ? 'the one missing pictures gets them' : `the ${fnum(c.fix)} missing pictures get them`} now.` : 'They stay as they are and aren’t added twice.'}` : '',
        fbiAbsentText(c),
        fbiFailedText(c),
      ].filter(Boolean).join(' ');
    } else {
      const none = c.chosen + c.chosenMedia === 0;
      q('fbiEmpty').innerHTML = !FB.cats.size && FB.kinds.length
        ? 'Nothing to add with these choices.<small>Tick a kind of post to bring it in.</small>'
        : none
          ? 'Nothing to add with these choices.<small>Tick another kind, or choose more months.</small>'
          : FB.allIn
            ? `Everything in this backup is already on your timeline.<small>${['Nothing is added twice.', fbiAbsentText(c), fbiFailedText(c)].filter(Boolean).join(' ')}</small>`
            : `Everything you chose is already on your timeline.<small>${['Nothing is added twice.', fbiAbsentText(c), fbiFailedText(c)].filter(Boolean).join(' ')}</small>`;
    }
    const go = q('fbiGo');
    go.disabled = !any;
    q('fbiGoT').textContent = c.posts ? `Import ${fpl(c.posts, 'post', 'posts')}` : c.media ? `Import ${fpl(c.media, 'photo or video', 'photos and videos')}` : c.fix ? `Add ${fpl(c.fixFiles, 'missing picture', 'missing pictures')}` : 'Import';
  }
  // Files an earlier import could never bring in: left out, and said so.
  // Files the backup names that aren't in the chosen folder: left out this time, never remembered.
  const fbiAbsentText = (c) => (c.absent ? `<b>${fpl(c.absent, 'photo or video isn’t', 'photos and videos aren’t')} in this folder</b>, so ${c.absent === 1 ? 'it’s' : 'they’re'} left out. If ${fbiName()} split your download into parts, unzip them all into one folder and choose that.` : '');
  const fbiFailedText = (c) => (c.failed ? `${fpl(c.failed, 'photo or video', 'photos and videos')} that couldn’t be read last time ${c.failed === 1 ? 'is' : 'are'} left out.` : '');
  function fbiSetEdge(which, v) {
    if (FB.step !== 'choose') return;
    const from = which === 'from' ? clamp(v, FB.K0, FB.to) : FB.from;
    const to = which === 'to' ? clamp(v, FB.from, FB.K1) : FB.to;
    if (from === FB.from && to === FB.to && FB.mode === 'months') return;
    Object.assign(FB, { from, to, mode: 'months', keep: null });
    fbiPlan();
  }
  function fbiBack() {
    const back = FB.prevView;
    Object.assign(FB, { step: 'backup', state: '', records: null, sum: null, calc: null, prevView: null });
    FB.seq++;
    fbiDraw();
    fbiFocus();
    if (back) animateTo(back);
    else requestRender();
  }

  // ── step 3: importing
  function fbiImportHtml() {
    const c = FB.calc || { posts: 0, media: 0 };
    if (FB.state === 'running') {
      const what = c.posts ? fpl(c.posts, 'post', 'posts') : c.media ? fpl(c.media, 'photo or video', 'photos and videos') : fpl(c.fixFiles || 0, 'missing picture', 'missing pictures');
      return {
        main: `<div class="fbi-pane one"><div><p class="fbi-msg">Importing ${what}</p>
          <div class="fbi-progress" id="fbiBarWrap" role="progressbar" aria-label="Import progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><b id="fbiBar"></b></div>
          <p class="fbi-phase" id="fbiPhase">Reading…</p>
          <p class="fbi-text">You can keep using your timeline meanwhile. Nothing is added until every file is copied.</p></div></div>`,
        foot: `${fbiNote()}<span class="sp"></span><button type="button" class="btn" data-fbi="stop" id="fbiStop">Cancel</button>`,
      };
    }
    const err = FB.state === 'stopped' ? ['Stopped. Nothing was added to your timeline.', 'The files already copied are kept for a week, so importing again soon is quicker.'] : FBI_RUN_ERRORS[FB.state] || FBI_RUN_ERRORS.failed;
    const kept = FB.state === 'not-saved';
    return {
      main: `<div class="fbi-pane one"><div role="alert"><p class="fbi-msg${FB.state === 'stopped' ? '' : ' bad'}">${err[0]}</p><p class="fbi-text">${err[1]}</p></div></div>`,
      foot: `${fbiNote()}<span class="sp"></span>${kept ? '' : '<button type="button" class="btn ghost" data-fbi="again">Back to your choices</button>'}<button type="button" class="btn${kept ? '' : ' primary'}" data-fbi="close">Close</button>${kept ? '<button type="button" class="btn primary" data-fbi="show">Show me</button>' : ''}`,
    };
  }
  function fbiProgress(p) {
    if (FB.step !== 'import') return;
    let text = '';
    let frac = 0;
    const of = (what) => `Copying ${what} ${fnum(Math.min(p.done + 1, p.total))} of ${fnum(p.total)}`;
    if (p.phase === 'photos' || p.phase === 'videos') {
      if (!p.total) return; // nothing of this kind to copy
      text = of(p.phase === 'photos' ? 'photo' : 'video');
      frac = 0.92 * (p.bytesTotal ? p.bytesDone / p.bytesTotal : p.done / p.total);
    } else if (p.phase === 'build') {
      text = 'Adding to your timeline…';
      frac = 0.95;
    } else if (p.phase === 'save') {
      text = 'Saving…';
      frac = 0.98;
    } else {
      text = 'Reading…';
    }
    const t = $('#fbiPhase', fbiEl);
    const bar = $('#fbiBar', fbiEl);
    if (t) t.textContent = text;
    if (bar) {
      bar.style.width = `${Math.round(frac * 1000) / 10}%`;
      bar.parentElement.setAttribute('aria-valuenow', Math.round(frac * 100));
    }
    const stop = $('#fbiStop', fbiEl);
    if (stop && (p.phase === 'build' || p.phase === 'save')) stop.disabled = true; // too late to stop cleanly
  }
  async function fbiStart() {
    const c = FB.calc;
    if (!c || !(c.posts + c.media + c.fix) || FB.step !== 'choose') return;
    const ctl = new AbortController();
    Object.assign(FB, { ctl, step: 'import', state: 'running', result: null, undoStep: null });
    FB.seq++;
    fbiDraw();
    fbiFocus();
    let res;
    const stepBefore = Hist.past[Hist.past.length - 1] || null;
    try {
      res = await runImport(FB.source, { ...fbiOptions(), signal: ctl.signal, onProgress: fbiProgress });
    } catch (err) {
      console.error(err);
      res = null;
      // Never "nothing was added" when the import's step is on the timeline: Done says so, with Undo.
      const step = Hist.past[Hist.past.length - 1] || null;
      if (step && step !== stepBefore && /^Import .* from (Facebook|Instagram|X)$/.test(step.label || '')) {
        res = { ok: true, posts: { added: 0 }, photos: { copied: 0, reused: 0 }, videos: { copied: 0, reused: 0 }, eventIds: [], problems: [{ code: 'end-failed', n: 1 }], histStep: step, unsure: true };
      }
    }
    if (FB.ctl === ctl) FB.ctl = null;
    // Only the import's own step: never a change made meanwhile (copying can take minutes).
    FB.undoStep = (res && res.histStep) || null;
    FB.result = res;
    const kept = fbiEl.contains(document.activeElement); // the keyboard stays where the person is working
    if (!res) FB.state = 'failed';
    else if (res.cancelled) FB.state = 'stopped';
    else if (!res.ok) FB.state = res.reason || 'failed';
    else Object.assign(FB, { step: 'done', state: '' });
    fbiDraw();
    if (kept) fbiFocus();
    requestRender();
  }

  // ── step 4: done
  const fbiCanUndo = () => !!FB.undoStep && Hist.past[Hist.past.length - 1] === FB.undoStep;
  function fbiDoneHtml() {
    const r = FB.result;
    const ph = r.photos.copied + r.photos.reused;
    const vd = r.videos.copied + r.videos.reused;
    const parts = [];
    if (r.posts.added) {
      // The days that really got posts (an earlier day can gain one), not the preview's guess.
      const ids = new Set(r.eventIds || []);
      const days = S.data.events.filter((ev) => ids.has(ev.id) && ev.source && ev.source.part === 'posts').length;
      parts.push(days ? `${fpl(r.posts.added, 'post', 'posts')} on ${fpl(days, 'day', 'days')}` : fpl(r.posts.added, 'post', 'posts'));
    }
    if (ph) parts.push(fpl(ph, 'photo', 'photos'));
    if (vd) parts.push(fpl(vd, 'video', 'videos'));
    const was = (n) => (n === 1 ? 'was' : 'were');
    const lines = [];
    const line = (n, text, cls) => n && lines.push(`<li class="${cls}">${text}</li>`);
    line(r.posts.already, `${fnum(r.posts.already)} ${was(r.posts.already)} already on your timeline`, 'in');
    line(r.posts.removed, `${fnum(r.posts.removed)} you deleted before ${was(r.posts.removed)} left out`, '');
    line(r.photos.removed, `${fpl(r.photos.removed, 'picture', 'pictures')} you took off before ${was(r.photos.removed)} left out`, '');
    line(r.photos.failed, `${fpl(r.photos.failed, 'photo', 'photos')} couldn’t be read`, 'warn');
    line(r.videos.unplayable, `${fpl(r.videos.unplayable, 'video', 'videos')} can’t be played`, 'warn');
    line(r.videos.failed, `${fpl(r.videos.failed, 'video', 'videos')} couldn’t be read`, 'warn');
    line(r.videos.tooBig, `${fpl(r.videos.tooBig, 'video is', 'videos are')} too big for AllMyLife (over 2 GB)`, 'warn');
    line(r.photos.absent, `${fpl(r.photos.absent, 'photo or video wasn’t', 'photos and videos weren’t')} in the folder you chose`, 'warn');
    line(r.photos.failedBefore, `${fpl(r.photos.failedBefore, 'photo or video', 'photos and videos')} that couldn’t be read last time ${r.photos.failedBefore === 1 ? 'was' : 'were'} left out`, '');
    const endFailed = (r.problems || []).some((p) => p && p.code === 'end-failed');
    if (endFailed) lines.push('<li class="warn">Something went wrong at the end of the import. Check your timeline; Undo takes the whole import back.</li>');
    const head = r.unsure ? 'Your posts were added.' : parts.length ? `Added ${andList(parts)}.` : 'Nothing new was added.';
    return {
      main: `<div class="fbi-pane one"><div role="status"><p class="fbi-done-big" id="fbiDoneHead">${head}</p>${lines.length ? `<ul class="fbi-lines" id="fbiDoneLines">${lines.join('')}</ul>` : ''}</div></div>`,
      foot: `${fbiNote()}<span class="sp"></span><button type="button" class="btn ghost" data-fbi="undo"${fbiCanUndo() ? '' : ' hidden'}>Undo</button><button type="button" class="btn" data-fbi="close">Close</button>${parts.length && !r.unsure ? '<button type="button" class="btn primary" data-fbi="show">Show me</button>' : ''}`,
    };
  }
  // Closes the drawer and keeps the view on what came in.
  function fbiShowMe() {
    const ids = new Set((FB.result && FB.result.eventIds) || []);
    let a = Infinity;
    let b = -Infinity;
    for (const ev of S.data.events) {
      if (!ids.has(ev.id) || !ev.start) continue;
      const ex = extent(ev);
      a = Math.min(a, ex.a);
      b = Math.max(b, ex.b);
    }
    fbiClose(false);
    if (a < b) {
      const span = Math.max(b - a, YEAR) * 1.08;
      const mid = (a + b) / 2;
      animateTo({ start: mid - span / 2, end: mid + span / 2 });
    }
  }
  function fbiUndo() {
    if (!fbiCanUndo()) return;
    undo(); // one step takes the whole import back, with its own "Undid" message and Redo
    fbiClose(true);
  }
  // The timeline changed (anything, from anywhere): the choose step counts again, and Done's Undo
  // goes once the import is no longer the latest change.
  function fbiDataChanged() {
    if (!FB.open) return;
    if (!FB.sharedPicked) FB.shared = socialMode(); // the setting changed or was undone: the screen follows
    if (FB.step === 'choose' && FB.calc) fbiPlan();
    const u = FB.step === 'done' && $('[data-fbi="undo"]', fbiEl);
    if (u) u.hidden = !fbiCanUndo();
  }

  // ── open, close
  // Opens on the backup step with no platform picked (kind: 'facebook', 'instagram' or 'x' picks one).
  function openFbImport(kind = '') {
    const want = FBI_KINDS.includes(kind) ? kind : '';
    if (FB.open) {
      if (want) fbiPickPlatform(want);
      fbiFocus();
      return;
    }
    FB.kind = want;
    Object.assign(FB, { shared: socialMode(), sharedPicked: false });
    const can = Store.mode === 'server' && window.LLImport && LLImport.platform(want || FBI_KINDS[0]).reader();
    if (can) appVersion().then((v) => (FB.ver = v));
    Object.assign(FB, { open: true, step: 'backup', state: can ? '' : 'needs-server', name: '', path: '', source: null, records: null, sum: null, calc: null, result: null, undoStep: null, prevView: null, ctl: null });
    closePopover();
    fbiEl.hidden = false;
    document.body.classList.add('fbi-open');
    fbiDraw();
    fbiFocus();
  }
  function fbiClose(restore = true) {
    if (!FB.open || (FB.step === 'import' && FB.state === 'running')) return; // an import stops with Cancel first
    if (FB.ctl) FB.ctl.abort();
    const back = FB.prevView;
    FB.seq++;
    Object.assign(FB, { open: false, ctl: null, source: null, records: null, sum: null, calc: null, result: null, undoStep: null, prevView: null, pick: null, walk: null });
    const ae = document.activeElement;
    const had = fbiEl.contains(ae) || !!(ae && ae.closest && ae.closest('[data-fbi-edge]')); // an edge on the timeline too
    fbiEl.hidden = true;
    fbiEl.innerHTML = '';
    fbiEl.classList.remove('drop-on');
    document.body.classList.remove('fbi-open');
    if (restore && back) animateTo(back);
    else requestRender();
    if (had) $('#menuBtn').focus({ preventScroll: true });
  }
  function fbiEscape() {
    if (FB.step === 'import' && FB.state === 'running') return; // Cancel stops it; Esc never does by accident
    fbiClose(true);
  }
  const fbiToggleVideos = () => {
    FB.videos = !FB.videos;
    fbiPlan();
  };
  fbiEl.addEventListener('click', (e) => {
    if (e.target.closest('#fbiVidT')) return fbiToggleVideos();
    const b = e.target.closest('[data-fbi]');
    if (!b || b.disabled) return;
    const a = b.dataset.fbi;
    if (a === 'choose') fbiChoose();
    else if (a === 'plat') fbiPickPlatform(b.dataset.kind);
    else if (/^lay-(own|shared|one)$/.test(a)) fbiPickLayers(a.slice(4)); else if (a === 'close') fbiClose(true);
    else if (a === 'cancel-read' && FB.state === 'opening') {
      // Still listing the folder: back to the start; the folder, when it arrives, is let go.
      Object.assign(FB, { state: '', pick: FB.pick ? 'off' : null, walk: null });
      fbiDraw();
      fbiFocus();
    } else if (a === 'cancel-read' || a === 'stop') {
      if (FB.ctl) FB.ctl.abort();
      b.disabled = true;
    } else if (a === 'back') fbiBack();
    else if (a === 'all' && FB.mode !== 'all') {
      Object.assign(FB, { keep: { from: FB.from, to: FB.to }, mode: 'all', from: FB.K0, to: FB.K1 });
      fbiPlan();
    } else if (a === 'months' && FB.mode !== 'months') {
      if (FB.keep) Object.assign(FB, { from: FB.keep.from, to: FB.keep.to });
      FB.mode = 'months';
      fbiPlan();
    } else if (a === 'vid') fbiToggleVideos();
    else if (a === 'import') fbiStart();
    else if (a === 'again') {
      Object.assign(FB, { step: 'choose', state: '' });
      fbiDraw();
      fbiPlan().then(fbiFocus);
    } else if (a === 'undo') fbiUndo();
    else if (a === 'show') fbiShowMe();
  });
  fbiEl.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    const lay = e.target.closest && e.target.closest('[data-fbi^="lay-"]');
    if (lay) {
      // Own, shared or one layer: the arrows move along the three, round at the ends.
      e.preventDefault();
      e.stopPropagation();
      const i = SOCIAL_MODES.findIndex(([v]) => v === FB.shared);
      const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
      fbiPickLayers(SOCIAL_MODES[(i + step + SOCIAL_MODES.length) % SOCIAL_MODES.length][0]);
      $(`[data-fbi="lay-${FB.shared}"]`, fbiEl).focus({ preventScroll: true });
      return;
    }
    const b = e.target.closest && e.target.closest('[data-fbi="plat"]');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation(); // not also a move of the timeline
    const i = FBI_KINDS.indexOf(b.dataset.kind);
    fbiPickPlatform(FBI_KINDS[(i + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? FBI_KINDS.length - 1 : 1)) % FBI_KINDS.length]);
  });
  fbiEl.addEventListener('change', (e) => {
    const t = e.target;
    if (FB.step !== 'choose') return;
    if (t.matches('.fbi-kind input')) {
      if (t.checked) FB.cats.add(t.value);
      else FB.cats.delete(t.value);
      fbiPlan();
    } else if (t.matches('select.fbi-sel')) {
      const v = (id) => +$(id, fbiEl).value;
      const k = t.id.startsWith('fbiFrom') ? v('#fbiFromY') * 12 + v('#fbiFromM') : v('#fbiToY') * 12 + v('#fbiToM');
      const from = t.id.startsWith('fbiFrom') ? clamp(k, FB.K0, FB.K1) : FB.from;
      const to = t.id.startsWith('fbiFrom') ? Math.max(FB.to, from) : clamp(k, FB.K0, FB.K1);
      Object.assign(FB, { from: Math.min(from, to), to, mode: 'months', keep: null });
      fbiPlan();
    }
  });
  $('#fbFolderInput').addEventListener('change', (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    const pick = FB.pick;
    FB.pick = null;
    if (pick === 'off') return; // Cancel was pressed while the folder was still opening
    if (!fbiUseFiles(files) && fbiCanTake()) {
      FB.state = 'no-backup'; // an empty folder: as a dropped one, say it isn't a backup
      fbiDraw();
      fbiFocus();
    }
  });
  // The picker closed without a folder: if "Opening your folder…" showed meanwhile, go back.
  $('#fbFolderInput').addEventListener('cancel', () => {
    const pick = FB.pick;
    FB.pick = null;
    if (pick && FB.open && FB.state === 'opening') {
      FB.state = '';
      fbiDraw();
      fbiFocus();
    }
  });
  // A folder dropped on the drawer works like a picked one.
  fbiEl.addEventListener('dragover', (e) => {
    if (!Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault(); // never let a file dropped here open in the window
    const ok = fbiCanTake() && FB.state !== 'opening';
    e.dataTransfer.dropEffect = ok ? 'copy' : 'none';
    fbiEl.classList.toggle('drop-on', ok);
  });
  fbiEl.addEventListener('dragleave', (e) => {
    if (!fbiEl.contains(e.relatedTarget)) fbiEl.classList.remove('drop-on');
  });
  fbiEl.addEventListener('drop', async (e) => {
    fbiEl.classList.remove('drop-on');
    if (!Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    if (!fbiCanTake() || FB.state === 'opening') return;
    const entries = Array.from(e.dataTransfer.items || []).map((it) => it.webkitGetAsEntry && it.webkitGetAsEntry()).filter(Boolean);
    const loose = Array.from(e.dataTransfer.files || []);
    let files = loose;
    if (entries.some((en) => en.isDirectory)) {
      // Listing a big backup takes a while: show it opening, with a running count, at once.
      const tok = {};
      fbiOpening();
      FB.walk = tok;
      try {
        files = await fbiEntries(entries, (n) => {
          if (FB.walk !== tok) throw new Error('stopped');
          FB.found = n;
          fbiReadProgress();
        });
      } catch {
        files = [];
      }
      if (FB.walk !== tok) return; // cancelled, or the drawer closed
      FB.walk = null;
    }
    if (!fbiUseFiles(files) && fbiCanTake()) {
      FB.state = 'no-backup';
      fbiDraw();
    }
  });

  // ── the preview on the timeline
  // Two lanes under the real layers while you choose (and while it imports): Facebook posts and photos.
  function importPreview() {
    if (!FB.open || !FB.calc || !(FB.step === 'choose' || (FB.step === 'import' && FB.state === 'running')) || window.innerWidth <= 720) return null;
    const hP = 124;
    // One layer: everything on one lane, as it will land.
    const one = LLImport.modeOf(FB.shared) === 'one';
    const hM = FB.hasMedia && !one ? 84 : 0;
    const hK = 30;
    return { hP, hM, hK, h: hP + hM + hK, one };
  }
  const FBI_ICONS = {
    posts: '<path d="M4 4.5h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H9l-3.6 2.8V13.5H4a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z"/>',
    photos: '<rect x="2.8" y="4.5" width="14.4" height="11" rx="2"/><circle cx="7.3" cy="8.4" r="1.4"/><path d="m3.5 14 4.3-3.6 3 2.4 2.4-2 3.3 2.8"/>',
  };
  function previewMarkup(L, t) {
    const P = L.preview;
    const c = FB.calc;
    const { g, width: W, xOf } = L;
    const yP = P.y;
    const yM = yP + P.hP;
    const yK = yM + P.hM;
    const n = FB.K1 - FB.K0 + 1;
    const xk = (k) => xOf(monthMs(k));
    const F13 = `600 13px ${FONT}`;
    const halo = `paint-order="stroke" stroke="${t.lane}" stroke-width="3" stroke-linejoin="round"`;
    const q = [];
    q.push('<defs><pattern id="fbiH" patternUnits="userSpaceOnUse" width="3.4" height="3.4" patternTransform="rotate(45)"><rect width="3.4" height="3.4" style="fill:var(--preview)" opacity="0.26"/><rect width="1.25" height="3.4" style="fill:var(--preview)"/></pattern>' +
      '<pattern id="fbiHs" patternUnits="userSpaceOnUse" width="4" height="4" patternTransform="rotate(45)"><rect width="4" height="4" style="fill:var(--preview)" opacity="0.14"/><rect width="1.2" height="4" style="fill:var(--preview)" opacity="0.75"/></pattern>' +
      `<pattern id="fbiShade" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(-45)"><rect width="6" height="6" fill="${t.shade}"/><rect width="1" height="6" fill="${t.shade}"/></pattern></defs>`);
    const names = LLImport.layerNames(S.data, FB.kind, FB.shared);
    const lanes = P.hM ? [['posts', names.posts, yP, P.hP, c.add.posts], ['photos', names.media, yM, P.hM, c.add.photos]] : [['posts', names.posts, yP, P.hP, c.add.posts + c.add.photos]];
    // No photos lane (one layer): the posts lane's columns hold the pictures too.
    const both = (rows, i) => rows.P[i] + (P.hM ? 0 : rows.M[i]);
    const maxP = P.hM ? FB.maxP : FB.maxAll;
    lanes.forEach(([, , y, h], i) => {
      q.push(`<rect x="0" y="${y}" width="${W}" height="${h}" fill="${(L.lanes.length + i) % 2 ? t.laneAlt : t.lane}"/><rect x="${g}" y="${y}" width="${W - g}" height="${h}" style="fill:var(--preview)" opacity="0.035"/>`);
    });
    for (const tk of L.ticks) {
      const x = Math.round(xOf(tk.t)) + 0.5;
      if (x > g && x < W) q.push(`<line x1="${x}" x2="${x}" y1="${yP}" y2="${yK}" stroke="${tk.major ? t.gridMajor : t.grid}"/>`);
    }
    // The columns: one a month, as tall as its posts (or pictures). Already in at the bottom, solid; then
    // what comes in, hatched; then what isn't coming, grey.
    const kP = (P.hP - 38) / maxP;
    const baseP = yP + P.hP - 10;
    const kM = (P.hM - 26) / FB.maxM;
    const baseM = yM + P.hM - 8;
    const ppm = xk(FB.K0 + 1) - xk(FB.K0);
    const gap = ppm > 6 ? 1.5 : ppm > 3 ? 0.6 : 0;
    const stack = (x, w, base, kk, ink, add, grey, pat, cap) => {
      let y = base;
      let out = '';
      if (ink) {
        const h = ink * kk;
        y -= h;
        out += `<rect class="fbi-c-in" x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" style="fill:var(--preview-ink)"/>`;
      }
      if (add) {
        const h = add * kk;
        y -= h;
        out += `<rect class="fbi-c-add" x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" fill="url(#${pat})"/><rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${cap}" style="fill:var(--preview-line)"/>`;
      }
      if (grey) {
        const h = grey * kk;
        y -= h;
        out += `<rect class="fbi-c-out" x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" style="fill:var(--not-coming)"/><rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="1.3" style="fill:var(--not-coming-cap)"/>`;
      }
      return out;
    };
    q.push('<g clip-path="url(#clipL)" pointer-events="none">');
    // A few count lines on the posts lane.
    const stepN = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000].find((s) => maxP / s <= 3) || 10000;
    for (let v = stepN; v <= maxP; v += stepN) {
      const yy = r1(baseP - v * kP);
      q.push(`<line x1="${g}" x2="${W}" y1="${yy}" y2="${yy}" stroke="${t.gridMajor}" stroke-dasharray="2 4"/><text x="${W - 6}" y="${yy + 4.5}" font-size="13" text-anchor="end" fill="${t.faint}" ${halo}>${fnum(v)}</text>`);
    }
    for (let i = 0; i < n; i++) {
      const k = FB.K0 + i;
      const x0 = xk(k);
      const x1 = xk(k + 1);
      if (x1 < g || x0 > W) continue;
      const w = Math.max(0.6, x1 - x0 - gap);
      q.push(stack(x0 + gap / 2, w, baseP, kP, both({ P: c.P.ink, M: c.M.ink }, i), both({ P: c.P.add, M: c.M.add }, i), both({ P: c.P.grey, M: c.M.grey }, i), 'fbiH', 1.6));
      if (P.hM) q.push(stack(x0 + gap / 2, w, baseM, kM, c.M.ink[i], c.M.add[i], c.M.grey[i], 'fbiHs', 1.5));
    }
    q.push(`<line x1="${g}" x2="${W}" y1="${baseP + 0.5}" y2="${baseP + 0.5}" stroke="${t.gridMajor}"/>`);
    if (P.hM) q.push(`<line x1="${g}" x2="${W}" y1="${baseM + 0.5}" y2="${baseM + 0.5}" stroke="${t.gridMajor}"/>`);
    // The busiest month, once.
    if (FB.busy) {
      const x = (xk(FB.busy.k) + xk(FB.busy.k + 1)) / 2;
      if (x > g && x < W) {
        const bi = FB.busy.k - FB.K0;
        const top = baseP - (P.hM ? FB.busy.n : both({ P: c.P.ink, M: c.M.ink }, bi) + both({ P: c.P.add, M: c.M.add }, bi) + both({ P: c.P.grey, M: c.M.grey }, bi)) * kP;
        const label = `${monthShort(FB.busy.k)}: ${fpl(FB.busy.n, 'post', 'posts')}`;
        const right = x + 30 + textW(label, F13) < W - 4;
        const ty = yP + 18;
        q.push(`<line x1="${r1(x)}" x2="${r1(right ? x + 26 : x - 26)}" y1="${r1(top - 3)}" y2="${ty - 4}" stroke="${t.text}"/><circle cx="${r1(x)}" cy="${r1(top - 3)}" r="2" fill="${t.text}"/>` +
          `<text x="${r1(right ? x + 30 : x - 30)}" y="${ty}" font-size="13" font-weight="600" fill="${t.text}" text-anchor="${right ? 'start' : 'end'}" ${halo}>${esc(label)}</text>`);
      }
    }
    q.push('</g>');
    // Outside the chosen months: shaded, on every layer.
    const xf = xk(FB.from);
    const xt = xk(FB.to + 1);
    const sf = clamp(xf, g, W);
    const stt = clamp(xt, g, W);
    if (sf > g) q.push(`<rect x="${g}" y="0" width="${r1(sf - g)}" height="${yK}" fill="url(#fbiShade)" pointer-events="none"/>`);
    if (stt < W) q.push(`<rect x="${r1(stt)}" y="0" width="${r1(W - stt)}" height="${yK}" fill="url(#fbiShade)" pointer-events="none"/>`);
    if (stt > sf) q.push(`<rect x="${r1(sf)}" y="0" width="${r1(stt - sf)}" height="4" fill="url(#fbiH)" pointer-events="none"/>`);
    // The layer names, with the Preview pill and how many come in.
    lanes.forEach(([k, name, y, h, cnt], i) => {
      const cy = y + 26;
      q.push(`<rect x="0" y="${y}" width="${g}" height="${h}" fill="${(L.lanes.length + i) % 2 ? t.laneAlt : t.lane}"/><rect x="0" y="${y + 1}" width="4" height="${h - 1}" fill="url(#fbiH)"/>`);
      q.push(`<g transform="translate(16 ${cy - 10})" fill="none" style="stroke:var(--preview-ink)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${FBI_ICONS[k]}</g>`);
      q.push(`<text x="44" y="${cy + 5}" font-size="14" font-weight="600" fill="${t.text}">${esc(fit(name, g - 52, `600 14px ${FONT}`))}</text>`);
      q.push(`<rect x="44.5" y="${cy + 14.5}" width="64" height="21" rx="10.5" fill="url(#fbiHs)" style="stroke:var(--preview-line)"/><text x="76.5" y="${cy + 29.5}" font-size="13" font-weight="700" text-anchor="middle" style="fill:var(--preview-ink)">Preview</text>`);
      q.push(`<text x="44" y="${cy + 54}" font-size="13" fill="${t.muted}">${esc(fit(`${fnum(cnt)} to add`, g - 52, `400 13px ${FONT}`))}</text>`);
      q.push(`<line x1="0" x2="${W}" y1="${y + h - 0.5}" y2="${y + h - 0.5}" stroke="${t.border}"/>`);
    });
    q.push(`<line x1="${g - 0.5}" x2="${g - 0.5}" y1="${yP}" y2="${yK}" stroke="${t.border}"/>`);
    // The From and To edges: drag them, or focus one and use the arrow keys (a month at a time).
    const live = FB.step === 'choose';
    const lf = `From ${monthShort(FB.from)}`;
    const lt = `To ${monthShort(FB.to)}`;
    const wF = textW(lf, F13) + 18;
    const wT = textW(lt, F13) + 18;
    const apart = xt - xf >= wF + wT + 6;
    const edge = (which, x, label, w, toLeft) => {
      if (x < g - 1 || x > W + 1) return '';
      const gy = yP + P.hP / 2 - 15;
      const ly = yK - 26;
      const bx = toLeft ? -w : 0;
      const k = which === 'from' ? FB.from : FB.to;
      const attrs = live ? ` tabindex="0" role="slider" aria-label="${which === 'from' ? 'From month' : 'To month'}" aria-valuemin="${FB.K0}" aria-valuemax="${FB.K1}" aria-valuenow="${k}" aria-valuetext="${which === 'from' ? 'From' : 'To'} ${monthLong(k)}"` : '';
      return `<g class="fbi-edge" data-fbi-edge="${which}" transform="translate(${r1(x)} 0)"${attrs}>` +
        `<rect x="-8" y="0" width="16" height="${yK}" fill="transparent"/>` +
        `<line x1="0" x2="0" y1="0" y2="${yK}" style="stroke:var(--preview-line)" stroke-width="2"/>` +
        (live ? `<rect class="ring" x="-9.5" y="${gy - 4.5}" width="19" height="39" rx="9.5" fill="none" stroke="${t.accent}" stroke-width="2"/>` +
          `<rect class="fbi-grip" x="-5.5" y="${gy}" width="11" height="30" rx="5.5" fill="${t.panel}" style="stroke:var(--preview-line)" stroke-width="1.6"/>` +
          `<path d="M-1.6 ${gy + 9}v12M1.6 ${gy + 9}v12" style="stroke:var(--preview-line)" stroke-width="1.2"/>` : '') +
        `<rect x="${r1(bx)}" y="${ly}" width="${r1(w)}" height="23" rx="5" style="fill:var(--preview-ink)"/><text x="${r1(bx + 9)}" y="${ly + 16}" font-size="13" font-weight="600" fill="${t.panel}">${esc(label)}</text></g>`;
    };
    q.push(edge('from', xf, lf, wF, !apart));
    q.push(edge('to', xt, lt, wT, apart));
    // The legend line.
    let kx = g;
    q.push(`<rect x="0" y="${yK}" width="${W}" height="${P.hK}" style="fill:var(--panel-2)"/><line x1="0" x2="${W}" y1="${yK + 0.5}" y2="${yK + 0.5}" stroke="${t.border}"/>`);
    const key = (fill, label, extra = '') => {
      const lw = textW(label, `400 13px ${FONT}`);
      if (kx + 20 + lw > W - 8) return;
      q.push(`<rect x="${r1(kx)}" y="${yK + 9.5}" width="14" height="11" rx="2" ${fill} ${extra}/><text x="${r1(kx + 20)}" y="${yK + 19.5}" font-size="13" fill="${t.muted}">${label}</text>`);
      kx += 20 + lw + 24;
    };
    key('fill="url(#fbiH)"', 'Will be added', 'style="stroke:var(--preview-line)"');
    key('style="fill:var(--preview-ink)"', 'Already on your timeline');
    key('style="fill:var(--not-coming);stroke:var(--not-coming-cap)"', 'Not coming: outside your months, or kinds not ticked');
    const one = 'One column is one month';
    if (kx + textW(one, `400 13px ${FONT}`) < W - 12) q.push(`<text x="${W - 12}" y="${yK + 19.5}" font-size="13" fill="${t.muted}" text-anchor="end">${one}</text>`);
    return q.join('');
  }
  // Dragging an edge snaps to whole months.
  lanesSvg.addEventListener('pointerdown', (e) => {
    const h = e.target.closest && e.target.closest('[data-fbi-edge]');
    if (!h || e.button !== 0) return;
    e.stopPropagation(); // not a pan of the timeline
    e.preventDefault();
    if (FB.step !== 'choose') return;
    const which = h.dataset.fbiEdge;
    h.focus({ preventScroll: true });
    document.body.classList.add('fbi-dragging');
    const move = (ev) => {
      // The button was let go where AllMyLife couldn't see it: stop, as the other drags do.
      if (ev.pointerType === 'mouse' && !(ev.buttons & 1)) return up();
      const tm = tAtX(ev.clientX - lanesSvg.getBoundingClientRect().left);
      const d = new Date(tm);
      const k = d.getUTCFullYear() * 12 + d.getUTCMonth();
      const b = Math.round(k + (tm - monthMs(k)) / (monthMs(k + 1) - monthMs(k)));
      fbiSetEdge(which, which === 'from' ? b : b - 1);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      document.body.classList.remove('fbi-dragging');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });
  lanesSvg.addEventListener('keydown', (e) => {
    const h = e.target.closest && e.target.closest('[data-fbi-edge]');
    if (!h || FB.step !== 'choose') return;
    const from = h.dataset.fbiEdge === 'from';
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -12, PageUp: 12 }[e.key];
    let v = from ? FB.from : FB.to;
    if (step) v += step;
    else if (e.key === 'Home') v = from ? FB.K0 : FB.from;
    else if (e.key === 'End') v = from ? FB.to : FB.K1;
    else return;
    e.preventDefault();
    e.stopPropagation(); // not a pan of the timeline
    fbiSetEdge(from ? 'from' : 'to', v);
  });
  // For tests: hands the screen a folder's files, as the folder picker would, and tells where it is.
  window.__allmylifeImportScreen = {
    files: (list) => fbiUseFiles(Array.from(list || [])),
    state: () => ({
      open: FB.open, kind: FB.kind, step: FB.step, state: FB.state, mode: FB.mode || '', from: FB.records ? monthArg(FB.from) : '', to: FB.records ? monthArg(FB.to) : '',
      calc: FB.calc ? { add: { ...FB.calc.add }, posts: FB.calc.posts, media: FB.calc.media, photos: FB.calc.photos, videos: FB.calc.videos, days: FB.calc.days, already: FB.calc.already, failed: FB.calc.failed, absent: FB.calc.absent, chosen: FB.calc.chosen, fix: FB.calc.fix, fixFiles: FB.calc.fixFiles } : null,
      undo: FB.step === 'done' && fbiCanUndo(),
      view: { ...S.view },
    }),
  };

  // Tests: change the timeline, undo, redo and look at the history without clicking through the UI.
  window.__allmylifeUndo = {
    data: () => S.data,
    change(fn, label = 'Test change', group = null) {
      fn(S.data);
      commit(label, group);
    },
    undo: () => undo(),
    redo: () => redo(),
    steps: () => ({ past: Hist.past.length, future: Hist.future.length, bytes: JSON.stringify(Hist.past).length + JSON.stringify(Hist.future).length }),
    labels: () => Hist.past.map((e) => e.label),
    flash: () => (S.flash ? [...S.flash] : []),
    save: async () => {
      await Store.flush();
      await HistFile.flush();
    },
  };
  window.__allmylifeTour = {
    start: () => tourStart(),
    stop: () => tourEnd('quiet'),
    get step() {
      return T.on ? T.step : null;
    },
  };

  // ═══════════════════════════════════════════════════════════ coming from LifeLine
  // Updating LifeLine (the app's name up to 1.15.0) installs AllMyLife and removes the LifeLine app,
  // never its memories folder. On the first start, before the timeline loads, the desktop app copies
  // that folder's timeline, photos and videos across (LifeLine's folder stays as it was, as a backup);
  // then a dialog says so once. It asks again on a later start only while this timeline has no memories.
  let lifelineWelcome = null;
  const countText = (n, one, many) => `${Number(n || 0).toLocaleString()} ${n === 1 ? one : many}`;
  const lifelineWhat = (st) => {
    const parts = [countText(st.memories, 'memory', 'memories')];
    if (st.photos) parts.push(countText(st.photos, 'photo', 'photos'));
    if (st.videos) parts.push(countText(st.videos, 'video', 'videos'));
    return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0];
  };
  // A dialog with "Not now" and "Try again": resolves true for Try again.
  function lifelineAsk(html) {
    return new Promise((resolve) => {
      openModal(
        `${html}<p class="hint">With Not now, AllMyLife starts empty and asks again next time it opens, as long as you haven’t added any memories here.</p>
        <div class="modal-actions"><span class="sp"></span>
          <button type="button" class="btn" data-no>Not now</button>
          <button type="button" class="btn primary" data-yes>Try again</button></div>`,
        { locked: true }
      );
      $('[data-no]', modalCard).addEventListener('click', () => (closeModal(true), resolve(false)));
      const yes = $('[data-yes]', modalCard);
      yes.addEventListener('click', () => (closeModal(true), resolve(true)));
      yes.focus();
    });
  }
  async function fromLifeLine() {
    if (!(Desk && Desk.lifeline)) return;
    const state = async () => {
      try {
        return await Desk.lifeline.state();
      } catch {
        return null;
      }
    };
    let st = await state();
    for (let tries = 0; st && st.step !== 'welcome' && tries < 20; tries++) {
      if (st.step === 'missing') {
        const where = st.dir ? `<p>LifeLine kept them in <b>${esc(st.dir)}</b>.</p>` : '';
        if (!(await lifelineAsk(`<h2>AllMyLife can’t reach your LifeLine memories</h2>${where}<p>Plug in that drive, or let the cloud folder finish syncing, then choose Try again.</p>`))) return;
      } else if (st.step === 'copy') {
        openModal(
          `<h2>Bringing your timeline across from LifeLine</h2>
          <p>LifeLine is now called AllMyLife. Copying ${esc(lifelineWhat(st))}…</p>
          <div class="update-row update-row-left"><span class="update-msg" data-ll-pct>0%</span><span class="update-bar"><i data-ll-bar style="width:0%"></i></span></div>
          <p class="hint">LifeLine’s own folder stays as it is, as a backup.</p>`,
          { locked: true }
        );
        let r;
        try {
          r = await Desk.lifeline.copy();
        } catch {
          r = { error: 'AllMyLife stopped answering' };
        }
        closeModal(true);
        if (r && r.ok) {
          st = await state();
          break;
        }
        const why = String((r && r.error) || 'something went wrong');
        if (!(await lifelineAsk(`<h2>Your LifeLine timeline couldn’t be copied</h2><p>${esc(why.charAt(0).toUpperCase() + why.slice(1))}. Nothing in LifeLine’s folder was changed.</p>${r && r.space ? '<p>Free up some space (empty the Recycle Bin, say), then choose Try again.</p>' : ''}`))) return;
      }
      st = await state();
    }
    if (st && st.step === 'welcome') lifelineWelcome = st;
  }
  if (Desk && Desk.lifeline) {
    Desk.lifeline.onProgress((pct) => {
      const t = $('[data-ll-pct]', modalCard);
      const b = $('[data-ll-bar]', modalCard);
      if (t) t.textContent = `${pct}%`;
      if (b) b.style.width = `${pct}%`;
    });
  }
  function openLifeLineWelcome(st) {
    openModal(
      `<h2>LifeLine is now AllMyLife</h2>
      <p>Your timeline came across: ${esc(lifelineWhat(st))}.</p>
      <p class="hint">LifeLine’s own folder is still on this computer, untouched, as a backup.</p>
      <div class="modal-actions"><button type="button" class="link-btn" data-whatsnew>See what’s new</button><span class="sp"></span><button type="button" class="btn primary" data-close>Show my timeline</button></div>`
    );
    $('[data-close]', modalCard).focus();
    Desk.lifeline.welcomed().catch(() => {});
  }

  // ═══════════════════════════════════════════════════════════ start
  async function init() {
    let raw = null;
    let loadErr = null;
    await fromLifeLine(); // first start after LifeLine: its timeline is copied in before it loads
    try {
      raw = await Store.load();
    } catch (err) {
      loadErr = err;
    }
    if (raw) {
      try {
        S.data = normalize(raw);
        Store.base = String(raw.updatedAt ?? '');
      } catch (err) {
        loadErr = err;
      }
    }
    if (loadErr) {
      // Never overwrite a file we couldn't read.
      Store.blocked = true;
      S.data = freshData();
    }
    const first = !raw && !loadErr;
    if (first) S.data = freshData();
    histReset();
    // Adding a list of titles (listui.js): what it shares with the app. A list half done carries on.
    const listHost = {
      clean: () => !(Store.dirty || Store.saving || Store.blocked),
      data: () => S.data, esc, uid, nowIso, fmtInt, commit, toast, undo: () => undo(), confirmBox, openModal, closeModal, TITLES_MAX,
      titleKeys, keyPart: tkPart, mountKeys: mountTitleKeys, KEY_NOTE: TK_PRIVATE,
      server: () => Store.mode === 'server',
      blocked: () => Store.blocked,
      fits: (more) => dataBytes() + more <= 0.9 * MAX_SAVE,
      // True once everything up to now is in the file (however long that takes).
      saved: async () => {
        while (!listHost.clean()) await new Promise((r) => setTimeout(r, 250));
        return true;
      },
      tour: () => T.on,
      details: lookUpListDetails,
      // `make`: for one with a date, which shows there (see saving the item form).
      homeLayer: (kind, make = false) => (itemLayer(kind, make) || S.data.layers.find((l) => !isCountryLayer(l)) || S.data.layers[0]).id,
      openLibrary: (kind) => {
        openLibrary();
        LB.kind = kind;
        LB.q = ''; // an old search would hide what was just added
        renderLibrary();
      },
      // Titles put on the timeline at their release dates: all of them in view, and their layer.
      showDated: async (ids) => {
        const evs = ids.map(eventById).filter((e) => e && e.start);
        if (!evs.length) return;
        const a = Math.min(...evs.map((e) => extent(e).a));
        const b2 = Math.max(...evs.map((e) => extent(e).b));
        const pad = Math.max((b2 - a) * 0.04, YEAR / 2);
        if (!(await animateTo({ start: a - pad, end: b2 + pad }))) return; // you scrolled meanwhile
        render();
        // By its place in the layout: a layer far below isn't drawn yet. In the middle, or from its top when it's tall.
        const ln = S.layout.lanes.find((l) => l.layer.id === evs[0].layerId);
        const top = lanesWrap.scrollTop;
        const room = lanesWrap.clientHeight;
        if (ln && (ln.y < top || ln.y + Math.min(ln.h, room) > top + room)) lanesWrap.scrollTop = ln.y - Math.max(0, room - ln.h) / 2;
      },
    };
    LLListUI.init(listHost);
    if (raw && !loadErr) await HistFile.load(); // Undo carries on from the last time
    applyTheme();
    const v = loadView() || lifeRange();
    S.view = { start: v.start, end: v.end };
    setView(v.start, v.end);
    renderLensBar();
    renderHeader();
    render();
    if (loadErr) {
      setSaveStatus('error', 'saving is paused to protect your data');
      openModal(
        `<h2>Your saved memories couldn’t be opened</h2>
        <p>${esc(loadErr.message)} AllMyLife won’t save anything until this is sorted out, so nothing gets overwritten.</p>
        <p>${Store.mode === 'server' ? 'Daily copies are kept in the <code>backups</code> folder next to your timeline. If closing and reopening AllMyLife doesn’t help, use <b>Settings → Restore from backup</b>.' : 'If you have a backup file, use <b>Settings → Restore from backup</b>.'}</p>
        <div class="modal-actions"><span class="sp"></span><button type="button" class="btn primary" data-close>OK</button></div>`,
        { locked: true }
      );
    } else {
      setSaveStatus('saved');
      if (first) {
        openWelcome();
        maybeShowWhatsNew(true);
      } else {
        placeCountries();
        setTimeout(songIdsAtStart, 4000); // ISRCs that MusicBrainz was too busy to give last time
        setTimeout(phoTimesAtStart, 6000); // when older photos in long memories were taken (Your photos)
        setTimeout(titleDetailsAtStart, 5000); // movie and series details TMDB couldn't give last time
        if (lifelineWelcome) {
          openLifeLineWelcome(lifelineWelcome);
          maybeShowWhatsNew(true); // the welcome says what's new: only remember this version
        } else if (S.data.settings.tourDone === false) tourStartSoon(); // she closed AllMyLife mid-tour
        else maybeShowWhatsNew(false);
        movePhotoPosts();
      }
    }
  }

  // Countries added before the Country layer had its country box ("UAE", "Lebanon") get their place on the map.
  function placeCountries() {
    const todo = () => S.data.events.filter((e) => isCountryLayer(layerById(e.layerId)) && !(e.place && e.place.name));
    if (!todo().length) return;
    loadMap().then(() => {
      const found = todo().map((e) => [e, countryByName(e.title)]).filter((x) => x[1]);
      if (!found.length) return;
      for (const [e, p] of found) {
        e.place = { ...p };
        e.updatedAt = nowIso();
      }
      commit(`Add ${plural(found.length, 'country', 'countries')} to the map`);
      toast(`${plural(found.length, 'country', 'countries')} added to Your map`, { label: 'Undo', fn: undo });
    }, () => {});
  }

  init();
})();
