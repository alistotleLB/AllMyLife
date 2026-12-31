/*
 * For checks written before 3.0.0: a saved timeline with its memories' pictures in the old shape.
 * From 3.0.0 a memory holds library items (ev.items, ev.coverItem, ev.noCoverItem, ev.itemOwn, ev.postItems;
 * docs/ARCHITECTURE.md, "Pictures in memories are items"); this reads library.db beside the timeline
 * (read-only) and gives each memory ev.photos, ev.videos, ev.cover, ev.noCover and its posts'
 * p.photos / p.videos again, as public/app.js's evPics() and postPics() do in the page.
 */
'use strict';
const path = require('path');

const name = (f) => (typeof f === 'string' && f.startsWith('photos/') ? f.slice(7) : '');
function keysOf(s) {
  try {
    const a = JSON.parse(s || '');
    return Array.isArray(a) ? a.filter((k) => typeof k === 'string') : [];
  } catch {
    return [];
  }
}
// An item as a memory's record (recOfItem in app.js); own: the memory's own details of it.
function recOf(it, own) {
  if (!it || it.absent || !name(it.file)) return null;
  const video = it.kind === 'video';
  const r = video
    ? { id: it.id, file: name(it.file), poster: name(it.poster), w: it.w ?? 0, h: it.h ?? 0, dur: it.secs ?? 0, size: it.bytes ?? 0 }
    : { id: it.id, file: name(it.file), thumb: name(it.thumb) || name(it.file), w: it.w ?? 0, h: it.h ?? 0 };
  if (it.ikey) r.key = it.ikey;
  if (it.time) r.time = it.time;
  if (it.caption) r.cap = it.caption;
  if (it.album) r.album = it.album;
  if (it.story) r.story = true;
  const keys = keysOf(it.keys);
  if (keys.length) r.keys = keys;
  for (const [k, v] of Object.entries(own || {})) {
    if (k === 'file') continue;
    if (v === null) delete r[k];
    else r[k] = v;
  }
  return r;
}
function readItems(dir) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path.join(dir, 'library.db'), { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout = 3000');
    return new Map(db.prepare('SELECT * FROM items').all().map((r) => [r.id, r]));
  } finally {
    db.close();
  }
}
const holdsItems = (e) => !!(e && (e.items || e.postItems || e.coverItem || e.noCoverItem || e.itemOwn));
// d: the parsed allmylife.json of folder dir. Returns d itself when no memory holds items.
function oldShape(d, dir) {
  if (!d || !Array.isArray(d.events) || !d.events.some(holdsItems)) return d;
  let items;
  try {
    items = readItems(dir);
  } catch {
    return d;
  }
  return {
    ...d,
    events: d.events.map((e) => {
      if (!holdsItems(e)) return e;
      const { items: ids = [], coverItem, noCoverItem, itemOwn = {}, postItems = {}, ...rest } = e;
      const photos = [];
      const videos = [];
      const shown = new Set();
      for (const id of ids) {
        const r = shown.has(id) ? null : recOf(items.get(id), itemOwn[id]);
        if (!r) continue;
        shown.add(id);
        (items.get(id).kind === 'video' ? videos : photos).push(r);
      }
      for (const r of e.photos || []) photos.push(r);
      for (const r of e.videos || []) videos.push(r);
      const out = { ...rest, photos, cover: e.cover != null ? e.cover : coverItem && shown.has(coverItem) ? coverItem : null, noCover: !!(e.noCover || noCoverItem) };
      if (videos.length) out.videos = videos;
      if (Array.isArray(e.posts)) {
        out.posts = e.posts.map((p) => {
          const its = (p && postItems[p.id]) || [];
          if (!its.length) return p;
          const ph = its.filter((id) => shown.has(id) && items.get(id).kind !== 'video');
          const vi = its.filter((id) => shown.has(id) && items.get(id).kind === 'video');
          const q = { ...p };
          if (ph.length) q.photos = [...ph, ...(p.photos || [])];
          if (vi.length) q.videos = [...vi, ...(p.videos || [])];
          return q;
        });
      }
      return out;
    }),
  };
}
module.exports = { oldShape };
