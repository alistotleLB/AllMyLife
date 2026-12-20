#!/usr/bin/env node
/*
 * Draws the installer artwork from tools/installer-art.html with headless Edge
 * (nothing opens on screen) and saves the 24-bit BMPs NSIS needs:
 *   build/installerSidebar.bmp, build/uninstallerSidebar.bmp (328 x 628, shown at 164 x 314)
 *   build/installerHeader.bmp (300 x 114, shown at 150 x 57)
 *   node tools/installer-art.cjs
 */
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { findEdge, OFFLINE } = require('../tests/edge.cjs');

const ROOT = path.join(__dirname, '..');
module.exports = { decodePng, crop, writeBmp };

if (require.main === module) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'allmylife-art-'));
  const shot = path.join(tmp, 'art.png');

  // The page is 328 px wide: the sidebar, a 20 px gap, then the header.
  execFileSync(findEdge(), [...OFFLINE, '--headless=new', '--disable-gpu', '--hide-scrollbars', `--user-data-dir=${path.join(tmp, 'p')}`, `--screenshot=${shot}`, '--window-size=328,762', `file:///${path.join(__dirname, 'installer-art.html').replace(/\\/g, '/')}`], { stdio: 'ignore', windowsHide: true });

  const img = decodePng(finishedPng(shot));
  writeBmp(path.join(ROOT, 'build', 'installerSidebar.bmp'), crop(img, 0, 0, 328, 628));
  writeBmp(path.join(ROOT, 'build', 'uninstallerSidebar.bmp'), crop(img, 0, 0, 328, 628));
  writeBmp(path.join(ROOT, 'build', 'installerHeader.bmp'), crop(img, 0, 648, 300, 114));
  console.log('  ✓ installer artwork saved in build/');
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* Edge may still hold a file */ }
}

// The Edge started above hands over to another Edge and returns at once, about a second before the picture is saved.
// So wait for the whole file: a PNG ends with its IEND chunk.
function finishedPng(file) {
  const until = Date.now() + 30000;
  while (Date.now() < until) {
    try {
      const buf = fs.readFileSync(file);
      if (buf.length > 12 && buf.toString('latin1', buf.length - 8, buf.length - 4) === 'IEND') return buf;
    } catch { /* not there yet, or still being written */ }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  }
  throw new Error('Edge did not save the installer picture within 30 seconds');
}

function decodePng(buf) {
  let pos = 8;
  let width, height, colorType;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colorType = data[9];
      if (data[8] !== 8 || data[12] !== 0) throw new Error('unexpected PNG format');
    } else if (type === 'IDAT') idat.push(data);
    pos += 12 + len;
  }
  const bpp = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp] : 0;
      let v = src[x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[y * stride + x] = v & 255;
    }
  }
  return { width, height, bpp, data: out };
}

function crop(img, x0, y0, w, h) {
  const data = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const s = ((y0 + y) * img.width + x0 + x) * img.bpp;
      img.data.copy(data, (y * w + x) * 3, s, s + 3);
    }
  return { width: w, height: h, data };
}

function writeBmp(file, { width, height, data }) {
  const row = Math.ceil((width * 3) / 4) * 4;
  const size = 54 + row * height;
  const b = Buffer.alloc(size);
  b.write('BM', 0);
  b.writeUInt32LE(size, 2);
  b.writeUInt32LE(54, 10);
  b.writeUInt32LE(40, 14);
  b.writeInt32LE(width, 18);
  b.writeInt32LE(height, 22);
  b.writeUInt16LE(1, 26);
  b.writeUInt16LE(24, 28);
  b.writeUInt32LE(row * height, 34);
  for (let y = 0; y < height; y++) {
    const dst = 54 + (height - 1 - y) * row; // BMP rows go bottom-up, pixels are BGR
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 3;
      b[dst + x * 3] = data[s + 2];
      b[dst + x * 3 + 1] = data[s + 1];
      b[dst + x * 3 + 2] = data[s];
    }
  }
  fs.writeFileSync(file, b);
}
