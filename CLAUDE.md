# AllMyLife

A layered timeline of your life: a Windows desktop app (Electron) around a small local Node server. It also runs in the browser. Details are in `docs/ARCHITECTURE.md`; where the work stands is in `PROJECT.md`.

## Map

- `public/`: the whole app UI (`app.js`, `index.html`, `styles.css`, `map/`). `photos.js` is the Your photos window (views, albums, bulk changes); `dupes.js`, `dupes-worker.js` and `lookalike.js` are Find duplicates (view and merge, the check, what counts as the same photo); `whatcanido.js` is What can I do?, with its made-up pictures in `example/`.
- `server.js`: the local server, with saving, photos and backups. It has no dependencies.
- `lib/`: plain-Node parts of the photo library: `library.cjs` and `library-worker.cjs` (the database, `library.db`, Node's built-in SQLite in a worker thread; library changes land only with the timeline save that names them, `libCommits`) `scan.cjs` (the folder scan) and the import (`import-engine.cjs`, `library-import.cjs`, `imports.cjs`, `pvfolder.cjs`; it runs in a process of its own, `electron/library-worker.cjs`), the photo optimizer (`optimizer.cjs`, `keep-optimize.cjs`; its tools are in `vendor/avif/`). `office-view.cjs` reads Word and PowerPoint files for their pages, in a process of its own (`office.cjs`; .doc and .ppt go through `office-old.cjs` first; drawn by `public/officepages.js` and `officecharts.js`). `public/mediameta.js` reads photo and video metadata in the page and in Node.
- `electron/`: the desktop shell (`main.cjs`, `preload.cjs`, `quiet.cjs`; `health.cjs` and `trouble.html` are the problem log and the "stopped responding" message).
- `tests/run.cjs`: all checks. `scripts/publish.cjs`: release to GitHub.

## Rules that break things when missed

- **Testing:** run `npm test` (or `npm test -- --only desktop`). It uses a temp data folder, so real memories are never touched. Test windows open at full size behind Ali's windows without taking focus (`electron/quiet.cjs`); look at them with the computer-use `app_*` tools. Never run `npm start` or `npm run app` while testing: they open the real memories. The browser version for the preview pane is `ALLMYLIFE_PORT=4748 ALLMYLIFE_DATA_DIR=<temp> node server.js`.
- **The test browser never goes online.** Start Edge only through `tests/edge.cjs` (`launch()`, or `findEdge()` with `...OFFLINE`). A fresh Edge profile otherwise downloads Edge's own extras on every run, which used up to 107 GB of Ali's limited data in ten days (Dec 2026). Older branches without `OFFLINE` in that file: merge the fix before running tests there.
- The version lives only in `package.json`.
- Saved files: new versions only add fields, and the loader in `app.js` repairs older files.
- Never commit `data/` or `ui-audit-screens/` (personal memories).
- **"What can I do?" stays current (Ali, 24 Dec 2026).** This screen (from 3.0.0) shows new users the big things AllMyLife can do. Whenever a big feature is added, renamed, changed or removed, update its list, wording, picture and button in the same commit. Big features only, nothing technical and no small details; never promise something the app can't do yet. If you aren't sure a feature is big enough, ask Ali. What is on it and why: `docs/mockups/what-can-i-do/plan.md`.
- Release with the `desktop-release` skill. `npm run publish` refuses to run with uncommitted or unpushed work.
