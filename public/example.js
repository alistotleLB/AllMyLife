/*
 * The example (Explore an example, on the welcome screen): Maya's made-up life in the whole app, at the address "?example".
 * It is a page of its own, never the person's timeline with other memories in it, and nothing in it can be written: this file runs
 * before every other one and turns off each way a page has to keep, read back or send something. The timeline is public/example/life.json
 * (made by scripts/example-life.cjs). What the app does differently there: "the example" in app.js (EX).
 * The desktop's own bridge isn't offered to this page at all (electron/preload.cjs).
 */
'use strict';
(() => {
  if (location.search !== '?example') return;
  const off = () => {};
  for (const k of ['setItem', 'removeItem', 'clear']) Storage.prototype[k] = off;
  Storage.prototype.getItem = () => null; // (how the person's own library is folded, when they last made a backup: not Maya's)
  navigator.sendBeacon = () => true;
  // Only the app's own files, read: no memories, no library, no search on the internet.
  const real = window.fetch.bind(window);
  const may = (url) => url.origin === location.origin && /^\/(?:example|map|pdfjs)\/|^\/api\/(?:version|whats-new)$/.test(url.pathname);
  window.fetch = (what, opts = {}) => {
    const url = new URL(typeof what === 'string' || what instanceof URL ? what : what.url, location.href);
    const how = String(opts.method || (what && what.method) || 'GET').toUpperCase();
    return may(url) && (how === 'GET' || how === 'HEAD') ? real(what, opts) : Promise.reject(new TypeError('Nothing is saved or looked up in the example'));
  };
  window.LLExample = { file: 'example/life.json' };
})();
