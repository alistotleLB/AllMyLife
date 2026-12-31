/*
 * Starts and stops the hidden (headless) Edge that the screen checks and picture tools use, so that no copy is ever
 * left running.
 *
 * Why this exists (4 December 2026): 71 hidden Edge copies (about 580 processes, 32 GB of memory) had piled up over a
 * day of test runs, enough to freeze Task Manager and make Windows stutter. Two causes:
 *  - The Edge process a script starts hands over to a new Edge process and exits, so killing it (or its process tree)
 *    stopped nothing: every run leaked a whole browser, even a run that finished normally.
 *  - A run that was cut off (a timeout, a crash, Ctrl+C) never reached its "close Edge" line at all.
 *
 * So Edge is found by its own profile folder (every one of its processes carries it on its command line), and:
 *  1. stop() closes every process that uses that folder.
 *  2. Any way out of this Node process (normal end, error, Ctrl+C) stops every Edge it started.
 *  3. A tiny hidden watchdog, on guard before Edge starts, waits for this Node process to end and then closes that Edge,
 *     which also covers the one case Node cannot react to: being killed outright, for example by a command timeout.
 *     guard(child) does the same for the test server.
 *  4. Each start first closes copies left by older runs: their profile folder has no owner file, or its owner (the
 *     Node process that started it) has gone. Copies of a run still going are never touched.
 *
 * Every Edge started here is also kept off the internet (OFFLINE, 20 December 2026): a fresh profile makes Edge download
 * its own extras (language models, extensions), gigabytes a day over many test runs. Anything that starts Edge without
 * launch() must add ...OFFLINE to its arguments; the syntax check fails if a file finds msedge.exe by itself.
 *
 *   const { launch, stop } = require('./edge.cjs');   // from tools/: require('../tests/edge.cjs')
 *   const edge = launch(['--headless=new', ..., `--user-data-dir=${profile}`, ...]);   // profile name starts "allmylife-"
 *   ...
 *   stop(edge);
 */
'use strict';
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// test-edge.exe (24 December 2026) is Ali's shared starter: Edge on its own invisible desktop, so Explorer doesn't keep a copy of every page's icon and break,
// and closed with this run however it ends. Computers without it use the installed Edge.
const EDGE_PATHS = [
  path.join(os.homedir(), '.claude', 'bin', 'test-edge.exe'),
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
// No downloads: Edge's own background fetching is off, and only this computer can be reached (the test server).
const OFFLINE = ['--disable-component-update', '--disable-background-networking', '--disable-extensions', '--disable-sync', '--disable-default-apps',
  '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE localhost'];
const OURS = 'allmylife-';        // hidden profile folders are named allmylife-..., directly inside the temp folder; nothing else is touched
const TEMP = path.resolve(os.tmpdir());
const OWNER = 'allmylife-owner.txt';   // "<pid> <start time in ms>" of the Node process that started this Edge

const running = new Map();       // profile folder -> watchdog pid
const guards = new Map();        // other child process pid (the test server) -> watchdog pid
let swept = false;
let hooked = false;
const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function findEdge() {
  const found = EDGE_PATHS.find((p) => fs.existsSync(p));
  if (!found) throw new Error('Microsoft Edge was not found, so the screen checks cannot run (looked in Program Files and Program Files (x86))');
  return found;
}

const psQuote = (s) => `'${String(s).replace(/'/g, "''")}'`;

// The Edge processes started with exactly this profile folder (quoted or not, and not a longer name that starts the same).
function matchScript(profile) {
  return `@(Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -match ('--user-data-dir="?' + [regex]::Escape(${psQuote(profile)}) + '("|\\s|$)') })`;
}
function closeScript(profile) {
  return `${matchScript(profile)} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
}

function runPs(script) {
  return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
}

// A watchdog waits for this Node process to end, then runs `then`. It is started by Windows' own process service (WMI),
// not as a child of Node: a terminal or a command timeout that ends Node also ends everything Node started, which would
// take the watchdog with it at exactly the moment it is needed. Its window is hidden (ShowWindow 0).
function startWatchdog(then) {
  const encoded = Buffer.from(`Wait-Process -Id ${process.pid} -ErrorAction SilentlyContinue; ${then}`, 'utf16le').toString('base64');
  const start = `$si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }; ` +
    `$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = 'powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand ${encoded}'; ProcessStartupInformation = $si }; $r.ProcessId`;
  const pid = Number(String(runPs(start).stdout || '').trim());
  if (!(pid > 0)) throw new Error('edge.cjs: could not start the watchdog that closes Edge if this run is cut off, so Edge was not started');
  return pid;
}
const dismiss = (pid) => { try { process.kill(pid); } catch {} };

// Closes this Edge and checks that it has really gone (asks up to 5 times). The watchdog stays on guard if it has not.
function close(profile) {
  let left = -1;
  for (let i = 0; i < 5 && left !== 0; i++) {
    if (i) sleepSync(500);
    left = Number(String(runPs(`${closeScript(profile)}; Start-Sleep -Milliseconds 300; ${matchScript(profile)}.Count`).stdout || '').trim());
    if (Number.isNaN(left)) left = -1;
  }
  if (left !== 0) { console.error(`  ! Edge (${path.basename(profile)}) may still be running; its watchdog stays on guard`); return false; }
  if (running.has(profile)) dismiss(running.get(profile));
  running.delete(profile);
  return true;
}

// Copies left by earlier runs: profile folder inside the temp folder, and its owner file missing or its owner gone
// (the same pid with the same start time, so a reused pid does not count).
function sweepLeftovers() {
  if (swept) return;
  swept = true;
  const script = [
    `$temp = ${psQuote(TEMP)}`,
    "$dirs = @(Get-CimInstance Win32_Process -Filter \"Name='msedge.exe'\" | Where-Object { $_.CommandLine -match '--headless' } | ForEach-Object { if ($_.CommandLine -match '--user-data-dir=(?:\"([^\"]+)\"|(\\S+))') { if ($matches[1]) { $matches[1] } else { $matches[2] } } } | Where-Object { (Split-Path $_ -Leaf).StartsWith('" + OURS + "') -and [string]::Equals((Split-Path $_ -Parent).TrimEnd('\\'), $temp.TrimEnd('\\'), [StringComparison]::OrdinalIgnoreCase) } | Sort-Object -Unique)",
    "foreach ($d in $dirs) { $gone = $true; try { $o = (Get-Content (Join-Path $d '" + OWNER + "') -ErrorAction Stop).Trim() -split ' '; $p = Get-Process -Id ([int]$o[0]) -ErrorAction Stop; $born = [DateTimeOffset]::new($p.StartTime).ToUnixTimeMilliseconds(); if ([Math]::Abs($born - [double]$o[1]) -lt 5000) { $gone = $false } } catch { }; if ($gone) { $d } }",
  ].join('; ');
  const dirs = String(runPs(script).stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  let closed = 0;
  for (const d of dirs) {
    if (path.dirname(path.resolve(d)).toLowerCase() !== TEMP.toLowerCase() || !path.basename(d).startsWith(OURS)) continue;
    if (close(d)) { closed++; try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch {} }
  }
  if (closed) console.log(`  (closed ${closed} hidden Edge cop${closed === 1 ? 'y' : 'ies'} left by earlier runs)`);
}

function stopAll() {
  for (const profile of [...running.keys()]) close(profile);
  for (const [pid, guard] of guards) { try { process.kill(pid); } catch {} dismiss(guard); }
  guards.clear();
}

function hookExit() {
  if (hooked) return;
  hooked = true;
  process.on('exit', stopAll);   // also runs after process.exit() and after an uncaught error
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
    process.on(signal, () => { stopAll(); process.exit(130); });
  }
}

function launch(args) {
  const dirArg = args.find((a) => a.startsWith('--user-data-dir='));
  const profile = dirArg ? path.resolve(dirArg.slice('--user-data-dir='.length).replace(/"/g, '')) : '';
  if (!profile || !path.basename(profile).startsWith(OURS) || path.dirname(profile).toLowerCase() !== TEMP.toLowerCase()) {
    throw new Error(`edge.cjs: give Edge a --user-data-dir directly inside ${TEMP} whose name starts with "${OURS}"`);
  }
  sweepLeftovers();
  hookExit();
  fs.mkdirSync(profile, { recursive: true });
  fs.writeFileSync(path.join(profile, OWNER), `${process.pid} ${Math.round(Date.now() - process.uptime() * 1000)}`);
  running.set(profile, startWatchdog(closeScript(profile)));   // on guard before Edge exists
  const edge = spawn(findEdge(), [...OFFLINE, ...args], { stdio: 'ignore', windowsHide: true });
  edge.profile = profile;
  return edge;
}

function stop(edge) {
  if (edge && edge.profile) close(edge.profile);
}

// Another child that must not outlive this run (the test server): stopped with it, even when the run is killed outright.
function guard(child) {
  if (!child || !child.pid) return child;
  hookExit();
  const pid = child.pid;
  guards.set(pid, startWatchdog(`Stop-Process -Id ${pid} -Force -ErrorAction SilentlyContinue`));
  child.on('exit', () => { const g = guards.get(pid); if (g) dismiss(g); guards.delete(pid); });
  return child;
}

module.exports = { launch, stop, guard, findEdge, OFFLINE };
