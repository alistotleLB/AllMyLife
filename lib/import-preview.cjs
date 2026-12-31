/*
 * What an import would really add, for the import drawer (public/importdrawer.js): the scan's summary counts
 * every file it found, also those AllMyLife has already. previewOf(items, known, sources) goes over the scan's
 * items again and answers only for the new ones, with the same rules as the copying (lib/import-engine.cjs):
 *
 *   { photos, videos, bytes, places,
 *     days: [[day, sure, check, named]…]   new files a day: a date to trust; a date to check (a video that
 *                                          only says when it was saved); only a date in the file's name
 *     check: [[path, taken]…], named: [[path, date]…]   those files, for their lists
 *     already, deleted: [path…]            here already; in Recently deleted
 *     twice: [[path, the first one]…]      a second copy of a file in these folders
 *     folders: [[path, files]…],           the folders that become albums, with the files directly in each
 *     docs: { n, bytes, list: [path…], already, deleted, twice, folders,   the same of what goes to Documents: kept
 *             inPhotos: [path…] } }        apart, so all the rest is true whether they come in or not. inPhotos: pictures
 *                                          that are in Photos already, and stay there
 *
 * In an import begun in Documents (side 'doc') the pictures are counted there too; its videos go to Photos.
 * known: what a file is known by (sameOf) -> 'live' | 'deleted' (what the library has). across: those of them that are on
 * the other side of the library than this import would put them: they join no album. Plain Node; nothing is read here.
 */
'use strict';

// Photos and videos are the same by their quick key; what goes to Documents by all of its bytes (lib/import-engine.cjs, compare).
const sameOf = (it) => it.same || it.key;
const toDocs = (it, side) => it.kind === 'document' || (side === 'doc' && it.kind === 'photo');

// Of files that are the same, the first by path is the one that is kept: the copying goes in that order.
function firstOf(items) {
  const first = new Map(); // sameOf -> its path
  for (const it of items) if (it.status === 'import' && !(first.get(sameOf(it)) <= it.path)) first.set(sameOf(it), it.path);
  return first;
}

function previewOf(items, known, sources, { side = null, across = new Set() } = {}) {
  const out = { photos: 0, videos: 0, bytes: 0, places: 0, days: [], check: [], named: [], already: [], deleted: [], twice: [], folders: [], docs: { n: 0, bytes: 0, list: [], already: [], deleted: [], twice: [], inPhotos: [], folders: [] } };
  const first = firstOf(items);
  const days = new Map();
  const folders = new Map();
  const docFolders = new Map();
  const onDay = (date, i) => {
    const day = date.slice(0, 10);
    if (!days.has(day)) days.set(day, [day, 0, 0, 0]);
    days.get(day)[i]++;
  };
  for (const it of items) {
    if (it.status !== 'import') continue;
    const same = sameOf(it);
    const doc = toDocs(it, side);
    const o = doc ? out.docs : out;
    const twice = first.get(same) !== it.path;
    // A picture here already still joins its folder's album; one you deleted is left where it is.
    const its = doc ? docFolders : folders;
    if (known[same] !== 'deleted' && !across.has(same) && !sources[it.source].files) its.set(it.folder, (its.get(it.folder) || 0) + 1);
    if (known[same]) o[known[same] === 'deleted' ? 'deleted' : doc && across.has(same) ? 'inPhotos' : 'already'].push(it.path);
    else if (twice) o.twice.push([it.path, first.get(same)]);
    else if (doc) {
      o.n++;
      o.bytes += it.size;
      o.list.push(it.path);
    }
    else {
      out[it.kind === 'video' ? 'videos' : 'photos']++;
      out.bytes += it.size;
      if (it.lat != null && it.lon != null) out.places++;
      if (it.taken && (it.takenSure || it.dayAgrees)) onDay(it.taken, 1);
      else if (it.taken) {
        onDay(it.taken, 2);
        out.check.push([it.path, it.taken]);
      } else if (it.nameDate) {
        onDay(it.nameDate, 3);
        out.named.push([it.path, it.nameDate]);
      }
    }
  }
  out.days = [...days.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const sorted = (m) => [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  out.folders = sorted(folders);
  out.docs.folders = sorted(docFolders);
  return out;
}

module.exports = { previewOf, firstOf, sameOf, toDocs };
