#!/usr/bin/env node
/*
 * Publish the Windows installers to GitHub Releases.
 *   npm run publish            build, then create release v<version> with every file at once
 *   npm run publish -- --draft the same, as a draft (nothing public until you publish it)
 *   npm run publish -- --built upload the files already in release/ (the ones that were tried), built after the last commit
 * Refuses to run with uncommitted or unpushed work, so a release always matches GitHub.
 *
 * It builds with --publish never and uploads with `gh release create`, because electron-builder's
 * own upload twice created the release and then lost the big files (HTTP 422 race).
 */
'use strict';
const { execSync, execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const run = (cmd, opts = {}) => execSync(cmd, { cwd: ROOT, encoding: 'utf8', ...opts });
const stop = (msg) => {
  console.error(`\n  Not published: ${msg}\n`);
  process.exit(1);
};

if (run('git status --porcelain').trim()) stop('there are uncommitted changes. Commit them first.');
run('git fetch -q origin');
const head = run('git rev-parse HEAD').trim();
if (!run('git branch -r --contains HEAD').includes('origin/')) stop('this commit is not pushed yet.');

const version = require('../package.json').version;
const draft = process.argv.includes('--draft');
const notes = path.join(ROOT, 'docs', `RELEASE-NOTES-${version}.md`);
if (!fs.existsSync(notes)) stop(`docs/RELEASE-NOTES-${version}.md is missing.`);
try {
  run(`gh release view v${version}`, { stdio: 'pipe' });
  stop(`release v${version} already exists on GitHub.`);
} catch {}

const built = process.argv.includes('--built');
if (!built) {
  console.log(`\n  Building AllMyLife ${version}…\n`);
  fs.rmSync(path.join(ROOT, 'release'), { recursive: true, force: true });
  run('node tools/installer-slides.cjs', { stdio: 'inherit' }); // the installer's pictures (build/slides, not in git)
  run('npx electron-builder --win --publish never', { stdio: 'inherit' });
}

const rel = (f) => path.join(ROOT, 'release', f);
const files = [`AllMyLife-Setup-${version}.exe`, `AllMyLife-Setup-${version}.exe.blockmap`, `AllMyLife-${version}-portable.exe`, 'latest.yml'];
for (const f of files) if (!fs.existsSync(rel(f))) stop(`the build did not make ${f}.`);
if (built && fs.statSync(rel(files[0])).mtimeMs < Number(run('git log -1 --format=%ct')) * 1000) stop('the installer is older than the last commit. Build it again.');
const yml = fs.readFileSync(rel('latest.yml'), 'utf8');
const sha = crypto.createHash('sha512').update(fs.readFileSync(rel(files[0]))).digest('base64');
if (!yml.includes(`version: ${version}`) || !yml.includes(`sha512: ${sha}`)) stop('latest.yml does not match the installer.');
// A copy with no version in its name, so the README's button (releases/latest/download/AllMyLife-Setup.exe) never goes stale.
fs.copyFileSync(rel(files[0]), rel('AllMyLife-Setup.exe'));
files.push('AllMyLife-Setup.exe');

console.log(`\n  Uploading v${version}${draft ? ' as a draft' : ''}…\n`);
execFileSync('gh', ['release', 'create', `v${version}`, '--target', head, '--title', `AllMyLife ${version}`, '--notes-file', notes, ...(draft ? ['--draft'] : []), ...files.map(rel)], { cwd: ROOT, stdio: 'inherit' });
console.log(`\n  Done: https://github.com/alistotleLB/AllMyLife/releases/tag/v${version}\n`);
