# AllMyLife

A layered timeline of your life: a Windows desktop app (Electron) around a small local Node server. It also runs in the browser. Details are in `docs/ARCHITECTURE.md`; where the work stands is in `PROJECT.md`.

## Map

- `public/`: the whole app UI (`app.js`, `index.html`, `styles.css`, `map/`).
- `server.js`: the local server, with saving, photos and backups. It has no dependencies.
- `electron/`: the desktop shell (`main.cjs`, `preload.cjs`, `quiet.cjs`; `health.cjs` and `trouble.html` are the problem log and the "stopped responding" message).
- `tests/run.cjs`: all checks. `scripts/publish.cjs`: release to GitHub.

## Rules that break things when missed

- **Testing:** run `npm test` (or `npm test -- --only desktop`). It uses a temp data folder, so real memories are never touched. Test windows open at full size behind Ali's windows without taking focus (`electron/quiet.cjs`); look at them with the computer-use `app_*` tools. Never run `npm start` or `npm run app` while testing: they open the real memories. The browser version for the preview pane is `ALLMYLIFE_PORT=4748 ALLMYLIFE_DATA_DIR=<temp> node server.js`.
- **The test browser never goes online.** Start Edge only through `tests/edge.cjs` (`launch()`, or `findEdge()` with `...OFFLINE`). A fresh Edge profile otherwise downloads Edge's own extras on every run, which used up to 107 GB of Ali's limited data in ten days (Dec 2026). Older branches without `OFFLINE` in that file: merge the fix before running tests there.
- The version lives only in `package.json`.
- Saved files: new versions only add fields, and the loader in `app.js` repairs older files.
- Never commit `data/` or `ui-audit-screens/` (personal memories).
- Release with the `desktop-release` skill. `npm run publish` refuses to run with uncommitted or unpushed work.
