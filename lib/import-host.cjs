/*
 * The tests' stand-in for the desktop app's part of an import (electron/main.cjs): the import's process is an
 * ordinary Node one, and there is no hidden window (no small pictures, no playback check). ALLMYLIFE_TEST_LOOKS names a
 * module whose look() stands in for that one, to answer late, or not at all.
 * spawn is also how the browser version starts the reader of Word and PowerPoint files (lib/office.cjs).
 */
'use strict';
const { fork } = require('child_process');

const spawn = (file, env) => {
  const p = fork(file, [], { env, stdio: ['ignore', 'inherit', 'inherit', 'ipc'], serialization: 'advanced', windowsHide: true });
  p.on('error', () => {});
  return { post: (m) => p.connected && p.send(m, () => {}), onMessage: (fn) => p.on('message', fn), onExit: (fn) => p.on('exit', fn), kill: () => p.kill() };
};
const looks = process.env.ALLMYLIFE_TEST_LOOKS;
module.exports = { spawn, forTests: () => ({ spawn, pictures: () => process.env.ALLMYLIFE_TEST_PICTURES || undefined, ...(looks ? { look: require(looks).look } : {}) }) };
