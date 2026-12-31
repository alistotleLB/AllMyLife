/*
 * Makes the small videos the "Find duplicates" checks use (tests/fixtures/films), from the app's own example pictures and
 * made-up sounds. Needs ffmpeg; the checks don't: the videos are kept with them.  node tools/make-films.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const OUT = path.join(__dirname, '..', 'tests', 'fixtures', 'films');
const pic = (n) => path.join(__dirname, '..', 'public', 'example', `${n}.webp`);
const TUNE = '0.4*sin(2*PI*440*t)*abs(sin(1.7*t*t))';
const OTHER = '0.4*sin(2*PI*300*t)*abs(cos(5*t))';
// The camera moves slowly over the picture.
const move = (from = 0, tall = false) => `scale=1600:-2,crop=${tall ? '540:960' : '960:540'}:x='(iw-ow)*(0.5+0.5*sin(0.5*(t+${from})))':y='(ih-oh)*(t+${from})/9',format=yuv420p`;
function make(name, { src = 'lisbontram', from = 0, tall = false, w = 960, fps = 30, crf = 31, sound = TUNE, extra = '', secs = 6 }) {
  const audio = sound ? ['-f', 'lavfi', '-i', `aevalsrc='${sound}':s=22050:d=${secs}`, '-c:a', 'aac', '-b:a', '32k'] : ['-an'];
  const input = sound ? audio.slice(0, 4) : [];
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-loop', '1', '-framerate', '30', '-t', String(secs), '-i', pic(src), ...input,
    '-vf', `${move(from, tall)}${extra},scale=${w}:-2`, '-r', String(fps), '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-pix_fmt', 'yuv420p',
    ...(sound ? audio.slice(4) : audio), '-t', String(secs), '-map_metadata', '-1', '-movflags', '+faststart', path.join(OUT, `${name}.mp4`)], { windowsHide: true });
}
fs.mkdirSync(OUT, { recursive: true });
make('tram', {}); // the best one
make('tram-small', { w: 480, fps: 24, crf: 33 }); // the same, smaller, at another frame rate
make('tram-mute', { w: 1280, crf: 34, sound: '' }); // more pixels, without its sound
make('tram-music', { w: 640, sound: OTHER }); // with another sound
make('tram-words', { w: 720, extra: ',drawbox=x=300:y=380:w=360:h=70:color=white:t=fill' }); // with something written over it
make('tram-scene', { w: 800, extra: ",drawbox=x=200:y=100:w=560:h=340:color=white:t=fill:enable='between(t,2.2,2.8)'" }); // with a title card for half a second
make('tram-late', { from: 1 / 6, w: 880, sound: TUNE.replaceAll('t)', '(t+1/6))').replace('1.7*t*', '1.7*(t+1/6)*') }); // the same, begun five frames later
make('tram-later', { from: 3 }); // another part of it, just as long
make('cape', { src: 'capetown', from: 0 }); // another video, just as long
make('cape-small', { src: 'capetown', w: 400, crf: 33 });
make('tall', { src: 'lisbontram', tall: true, w: 540, from: 1, sound: '' }); // held upright, both without sound
make('tall-small', { src: 'lisbontram', tall: true, w: 270, from: 1, crf: 33, sound: '' });
// A camera that stands still, without sound: the best one, a smaller copy, and one whose last four pictures are something else.
function still(name, { w, crf = 31, end = '' }) {
  const other = end ? ['-loop', '1', '-framerate', '30', '-t', '4', '-i', pic(end)] : [];
  const fit = 'scale=960:540:force_original_aspect_ratio=increase,crop=960:540,format=yuv420p';
  const vf = `[0:v]${fit}[a]${end ? `;[1:v]${fit}[b];[a][b]overlay=enable='gte(t,3.85)'[a]` : ''};[a]scale=${w}:-2[v]`;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-loop', '1', '-framerate', '30', '-t', '4', '-i', pic('lemontree'), ...other, '-filter_complex', vf, '-map', '[v]', '-an',
    '-r', '30', '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-t', '4', '-map_metadata', '-1', '-movflags', '+faststart', path.join(OUT, `${name}.mp4`)], { windowsHide: true });
}
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=320x180:r=10:d=4', '-an', '-c:v', 'libx264', '-crf', '40', '-pix_fmt', 'yuv420p', '-map_metadata', '-1', '-movflags', '+faststart', path.join(OUT, 'black.mp4')], { windowsHide: true }); // nothing to see at any moment
still('still', { w: 960 });
still('still-small', { w: 480, crf: 33 });
still('still-end', { w: 720, end: 'capetown' });
console.log(fs.readdirSync(OUT).map((f) => `${f} ${Math.round(fs.statSync(path.join(OUT, f)).size / 1024)} KB`).join('\n'));
