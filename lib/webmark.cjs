/*
 * Windows' "this came from the internet" mark, a small stream beside a file's own bytes (NTFS: name.pdf:Zone.Identifier).
 * Word and Excel open a marked file without running anything in it, so a copy of a document takes the mark along. It is
 * never worth a failed copy: a drive that has no such streams, or a mark that can't be read, changes nothing.
 *   carry(from, to)       the mark of one file onto another. Before the copy gets its own times: writing it is a change.
 *   lend(from, kept)      the same for a copy that was kept long ago: only if it has none, and nothing else about it changes
 *   zoneOf(file)          the number in it (3: the internet), or null: no mark
 *   mark(file, zone)      a mark that says no more than that
 */
'use strict';
const fsp = require('fs').promises;
const win = process.platform === 'win32';
const at = (file) => `${file}:Zone.Identifier`;
const MOST = 64 * 1024;

async function read(file) {
  if (!win) return null;
  let fh = null;
  try {
    fh = await fsp.open(at(file), 'r');
    const b = Buffer.alloc(MOST);
    const { bytesRead } = await fh.read(b, 0, MOST, 0);
    return bytesRead && bytesRead < MOST ? b.subarray(0, bytesRead) : null;
  } catch {
    return null;
  } finally {
    if (fh) await fh.close().catch(() => {});
  }
}
const write = async (file, bytes) => win && fsp.writeFile(at(file), bytes).then(() => true, () => false);
async function carry(from, to) {
  const b = await read(from);
  return b ? write(to, b) : false;
}
async function lend(from, kept) {
  const b = await read(from);
  if (!b) return false;
  let fh = null;
  try {
    fh = await fsp.open(kept, 'r+'); // first: one that another program holds, or that is read-only, isn't touched at all
    const { atime, mtime, mtimeMs } = await fh.stat();
    // Writing the mark changes the file's time, and Node can only put back whole milliseconds. AllMyLife's own copies have
    // those; a file another program saved has more to it, and is left alone.
    if (Math.abs(mtimeMs - Math.round(mtimeMs)) > 0.001) return false;
    await fsp.writeFile(at(kept), b, { flag: 'wx' }); // (never over the mark it has)
    await fh.utimes(atime, mtime);
    return true;
  } catch {
    return false;
  } finally {
    if (fh) await fh.close().catch(() => {});
  }
}
async function zoneOf(file) {
  const b = await read(file);
  const m = b && /^ZoneId=([0-4])\s*$/m.exec(b.toString('latin1'));
  return m ? Number(m[1]) : null;
}
const mark = (file, zone) => (Number.isInteger(zone) && zone >= 0 && zone <= 4 ? write(file, `[ZoneTransfer]\r\nZoneId=${zone}\r\n`) : Promise.resolve(false));

module.exports = { carry, lend, zoneOf, mark };
