/*
 * Word and PowerPoint files for the page area, read in a process of its own (lib/office-worker.cjs) with a time and a memory
 * stop, one thing at a time.
 *   const office = createOffice({ spawn })             spawn(file, env): how the process is started (as in lib/imports.cjs)
 *   office.tag(file)                    -> what the file on the disk is now: another one after every edit
 *   office.view(file, signal)           -> { tag, json: Buffer } or { problem: 'locked' | 'damaged' | 'empty' | 'late' | 'big' }
 *   office.picture(file, tag, part, signal)  -> { type, data }, null (not a picture that is shown), or 'edited'
 *   office.look(file, format, signal, thumb)  -> what look in lib/docs.cjs says of any Office file, with its small picture only when
 *                                          thumb is true; { ended: true } when it ended the process, { late: true } when it took too long
 *   signal: whoever asked has gone. What nobody waits for any more is not read, and a long reading ends.
 * The last views are kept (KEEP), by file and tag, so an edited file is read again.
 */
'use strict';
const path = require('path');
const fsp = require('fs').promises;
const { createWork } = require('./job-process.cjs');

const MB = 1024 * 1024;
const WAIT = 15000; // ms for one file (the reader stops by itself after 8 s and shows what it has)
const PATIENCE = 400; // ms a reading nobody waits for may still take
const KEEP = { bytes: 48 * MB, files: 8 };
const MOST = 64 * MB; // of one view

const late = () => Object.assign(new Error('late'), { late: true });
const gone = () => Object.assign(new Error('nobody waits for it'), { name: 'AbortError' });

function createOffice({ spawn, worker = path.join(__dirname, 'office-worker.cjs'), wait = WAIT, limits, heap }) {
  const work = createWork({ spawn: () => spawn(worker, { ...process.env, ALLMYLIFE_OFFICE_HEAP: String(heap || '') }), answer() { throw new Error('not allowed'); }, onEvent() {} });
  const kept = new Map(); // file and tag -> { tag, json }, the oldest first
  let turn = Promise.resolve();
  let round = 0; // stop() ends it: what was still waiting then is not read any more

  // One at a time. Whoever is gone when their turn comes is passed over; gone in the middle, the process is ended.
  function run(cmd, args, signal, still) {
    const its = round;
    const mine = turn.then(async () => {
      if (signal?.aborted || its !== round) throw gone();
      if (still && !(await still())) return 'edited';
      if (signal?.aborted || its !== round) throw gone(); // (also while the file was asked about)
      let tooLate = false;
      const end = setTimeout(() => { tooLate = true; work.stop(); }, wait);
      let soon;
      const left = () => { soon = setTimeout(() => work.stop(), PATIENCE); };
      signal?.addEventListener('abort', left, { once: true });
      try {
        return await work.call(cmd, { ...args, limits });
      } catch (err) {
        throw signal?.aborted ? gone() : tooLate ? late() : err;
      } finally {
        clearTimeout(end);
        clearTimeout(soon);
        signal?.removeEventListener('abort', left);
        work.rest();
      }
    });
    turn = mine.catch(() => {});
    return mine;
  }

  async function tag(file) {
    const s = await fsp.stat(file, { bigint: true }); // (another file can take its name with the same size and time, or be written into this one)
    return [s.size, s.mtimeNs, s.ino, s.ctimeNs].map((n) => n.toString(36)).join('-');
  }
  function keep(key, v) {
    kept.delete(key);
    kept.set(key, v);
    let bytes = 0;
    for (const x of kept.values()) bytes += x.json.length;
    for (const [k, x] of kept) { if (kept.size <= KEEP.files && bytes <= KEEP.bytes) break; bytes -= x.json.length; kept.delete(k); }
    return v;
  }
  async function view(file, signal) {
    // (Saved again while it was read: once more, so that its pictures are of the same file.)
    for (let i = 0; ; i++) {
      const t = await tag(file);
      const key = `${file}|${t}`;
      if (kept.has(key)) return keep(key, kept.get(key));
      let r;
      try {
        r = await run('view', { file }, signal);
      } catch (err) {
        if (err.late) return { problem: 'late' };
        if (err.name === 'AbortError') throw err;
        if (/^E[A-Z]+$/.test(err.message)) throw Object.assign(new Error(err.message), { code: err.message }); // the disk's own word
        return { problem: 'damaged' }; // it ended the process, or the reader has a fault: the plain preview takes its place
      }
      if (t !== (await tag(file))) { if (i < 2) continue; throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); }
      if (r.problem) return { problem: r.problem };
      if (r.json.length > MOST) return { problem: 'big' };
      return keep(key, { tag: t, json: Buffer.from(r.json) });
    }
  }
  async function picture(file, its, part, signal) {
    // (Looked at when its turn comes and again afterwards: the picture of a newer file never goes under the older one's tag.)
    const still = async () => its === (await tag(file));
    if (!(await still())) return 'edited';
    const p = await run('picture', { file, part }, signal, still);
    if (p === 'edited' || !(await still())) return 'edited';
    return p && { type: p.type, data: Buffer.from(p.data) };
  }
  async function look(file, format, signal, thumb = false) {
    try {
      return await run('look', { file, format, thumb }, signal);
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      if (!err.late && /^E[A-Z]+$/.test(err.message)) throw Object.assign(new Error(err.message), { code: err.message });
      return err.late ? { late: true } : err.ended ? { ended: true } : {};
    }
  }
  return { view, picture, look, tag, stop() { round++; return work.stop(); }, get running() { return work.running; } };
}

module.exports = { createOffice };
