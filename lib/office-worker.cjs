/*
 * The process that reads Word and PowerPoint files for their pages (lib/office-view.cjs), so that a file that is damaged,
 * huge or made to do harm can only take this process down. lib/office.cjs starts it, times it and ends it.
 *   in:  { id, cmd: 'view' | 'picture' | 'look', args: { file, part?, format?, thumb?, limits? } }   out: { id, ok, value } or { id, error }
 * A view goes back as the bytes of its JSON: the server passes them on as they are.
 * The reading is done in a thread of it, because only a thread can be given a memory limit in Node and in Electron alike (a
 * process of Electron's takes 4 GB, whatever it is told). Past the limit the process ends, and the plain preview is shown.
 */
'use strict';
const { Worker, isMainThread, parentPort } = require('worker_threads');

if (isMainThread) {
  const port = process.parentPort; // Electron's; null under fork
  const send = (m) => (port ? port.postMessage(m) : process.send(m, () => {}));
  const reader = new Worker(__filename, { resourceLimits: { maxOldGenerationSizeMb: Number(process.env.ALLMYLIFE_OFFICE_HEAP) || 1024 } });
  reader.on('message', send);
  reader.on('error', () => process.exit(1));
  reader.on('exit', () => process.exit(1));
  const onMessage = (m) => reader.postMessage(m);
  if (port) port.on('message', (e) => onMessage(e.data));
  else {
    process.on('message', onMessage);
    process.on('disconnect', () => process.exit(0));
  }
} else {
  const V = require('./office-view.cjs');
  const docs = require('./docs.cjs');
  const MOST = 64 * 1024 * 1024; // of one view
  const DO = {
    async view({ file, limits }) {
      const m = await V.read(file, { limits });
      if (m.problem) return { problem: m.problem };
      const json = JSON.stringify(m);
      return json.length > MOST ? { problem: 'big' } : { json: Buffer.from(json) };
    },
    picture: ({ file, part, limits }) => V.picture(file, part, limits),
    async look({ file, format, thumb: wanted }) { const { thumb, ...said } = await docs.look(file, format); return wanted && thumb ? { ...said, thumb } : said; },
  };
  parentPort.on('message', async ({ id, cmd, args }) => {
    let out;
    try {
      out = { id, ok: true, value: await DO[cmd](args) };
    } catch (err) {
      out = { id, error: err.code || err.message };
    }
    parentPort.postMessage(out);
  });
}
