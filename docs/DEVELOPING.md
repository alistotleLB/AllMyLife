# Developing AllMyLife

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
npm install
npm run app        # the desktop app, from source
npm start          # the browser version at http://localhost:4747
npm test           # every check; desktop windows open behind yours, without taking focus
npm run dist:win   # Windows installer + portable .exe in release/
```

**The installer** is AllMyLife's own: `build/installer.nsh` sets its pages, colours and words, and `node tools/installer-art.cjs` redraws its artwork from `tools/installer-art.html`. Every page of the installer (Welcome, Installing with its three slides, Finish) and the uninstaller (Remove, Removing, done) is drawn as pictures by `node tools/installer-slides.cjs` from `tools/installer-slides/pages.html` and `slides.html`, at four display scalings, into `build/slides/` (not in git; `npm run dist:win` and `npm run publish` draw them first). `installer.nsh` hides Windows' own controls and puts the pictures in their place. The buttons and checkboxes can be clicked, and a 30 ms timer steps each button through its hover and press frames (`<button>_h1`-`h3`, `_p`). The uninstaller's "Save a backup of my timeline first" runs `AllMyLife.exe --backup-to <file>` (the same .zip as ⋯ → Back up everything) into Documents before anything is removed. The photos are made-up people and places. `tools/installer-check.ps1` clicks those pictures and saves a picture of each page and slide; `-Cancel` checks Cancel, and `-Uninstall` runs the test copy's uninstaller (Remove with the backup ticked, then Finish). To check it without anything appearing on screen, build a renamed test copy and click through it on a hidden desktop. The test copy keeps its memories in `%APPDATA%\AllMyLife Install Test` (keep `extraMetadata.productName`, or it would read your real ones). This installs the test copy, so uninstall it afterwards with `"%LOCALAPPDATA%\Programs\AllMyLife Install Test\Uninstall AllMyLife Install Test.exe" /S`:

```bash
node tools/installer-slides.cjs
npx electron-builder --win nsis --publish never -c.extraMetadata.name=allmylife-installtest "-c.extraMetadata.productName=AllMyLife Install Test" "-c.productName=AllMyLife Install Test" -c.appId=com.alichehadefarhat.allmylife.installtest "-c.nsis.shortcutName=AllMyLife Install Test" -c.nsis.artifactName=AllMyLife-InstallTest.exe -c.directories.output=release-test
powershell -File tools/installer-check.ps1 -Installer release-test/AllMyLife-InstallTest.exe -Out <folder>
```

How it fits together is in [ARCHITECTURE.md](ARCHITECTURE.md). The README screenshots come from a made-up life (`demo/demo-timeline.json`, with AI-made sample photos in `demo/photos/`): run `node tools/screenshots.cjs` to retake them with headless Edge.

## Files

```
electron/            the Windows desktop app (main.cjs, preload.cjs, quiet.cjs)
server.js            tiny local server that saves your timeline and photos
public/              the app itself (index.html, app.js, styles.css)
public/map/          the world map (Natural Earth, public domain) and the list of towns and regions
                     (GeoNames cities1000, CC BY 4.0; rebuild with node tools/build-places.cjs <folder>)
public/flags.js      the offline flag library (flags drawn stretched along a Country bar)
tests/run.cjs        all checks (npm test)
scripts/publish.cjs  builds and uploads a release to GitHub
tools/               README screenshots (headless Edge)
demo/                a made-up life used for the screenshots
Start AllMyLife.cmd   double-click to run the browser version
data/                your memories and photos in the browser version (never committed)
```

