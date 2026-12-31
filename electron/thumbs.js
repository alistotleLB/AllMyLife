/*
 * The hidden window's work (electron/looks.cjs): looks at one file with the app's own decoders and says whether
 * it shows or plays on this computer, its size and length, and gives a small picture of it (640 pixels at most).
 *   look({ kind, url, audio }) → { shows: 1 | 0 | null, why, w, h, secs, jpeg (base64) }
 *   look({ kind: 'pdf', url }) → { shows: 1 | null, pages, made (as it is written there), jpeg (its first page) }: whatever is
 *                                missing couldn't be read (a password, damage)
 *   look({ kind: 'picture', type, data (base64) }) → as for a photo
 * null: it couldn't be told (the file couldn't be read); it is tried again another time.
 */
'use strict';
const SIDE = 640;

async function small(source, w, h) {
  const k = Math.min(1, SIDE / Math.max(w, h));
  const c = new OffscreenCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, 0, 0, c.width, c.height);
  g.globalCompositeOperation = 'destination-over';
  g.fillStyle = '#fff'; // behind a picture with see-through parts
  g.fillRect(0, 0, c.width, c.height);
  const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 })).arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}

// A JPEG has no see-through parts: what is empty in one was never read, because its file is cut short or damaged.
// With next to nothing of it there (under a tenth), it can't be opened; it would only show as a white picture.
function bare(blob, pic) {
  if (!/jpe?g/i.test(blob.type)) return false;
  const c = new OffscreenCanvas(32, 40);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(pic, 0, 0, 32, 40);
  const px = g.getImageData(0, 0, 32, 40).data;
  let n = 0;
  for (let i = 3; i < px.length; i += 4) if (px[i] > 127) n++;
  return n < 128;
}

async function photo(url) {
  const r = await fetch(url).catch(() => null);
  if (!r || !r.ok) return { shows: null };
  return shown(await r.blob());
}
const picture = (type, data) => shown(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type }));
async function shown(blob) {
  let pic;
  try {
    pic = await createImageBitmap(blob); // turned the way its EXIF says
  } catch {
    // Formats with no fixed size, or that only an <img> takes (ICO).
    const img = new Image();
    img.src = URL.createObjectURL(blob);
    try {
      await img.decode();
      if (bare(blob, img)) return { shows: 0, why: 'is damaged and cannot be opened' }; // (a file cut short comes here)
      return { shows: 1, w: img.naturalWidth, h: img.naturalHeight, jpeg: await small(img, img.naturalWidth, img.naturalHeight) };
    } catch {
      return { shows: 0, why: 'cannot be shown on this computer' };
    } finally {
      URL.revokeObjectURL(img.src);
    }
  }
  try {
    if (bare(blob, pic)) return { shows: 0, why: 'is damaged and cannot be opened' };
    return { shows: 1, w: pic.width, h: pic.height, jpeg: await small(pic, pic.width, pic.height) };
  } finally {
    pic.close();
  }
}

// Plays a moment of it, then moves to another place: picture, sound (when it has any) and a seek must all work.
async function video(url, audio) {
  const v = document.createElement('video');
  v.muted = true;
  v.preload = 'auto';
  const when = (name, ms) => new Promise((resolve) => {
    const end = (x) => {
      clearTimeout(t);
      v.removeEventListener(name, yes);
      v.removeEventListener('error', no);
      resolve(x);
    };
    const yes = () => end('ok');
    const no = () => end(v.error && v.error.code === 2 ? 'unread' : 'error');
    const t = setTimeout(() => end('slow'), ms);
    v.addEventListener(name, yes);
    v.addEventListener('error', no);
  });
  const cannot = { shows: 0, why: 'does not play on this computer' };
  const failed = (x) => (x === 'error' ? cannot : { shows: null });
  document.body.append(v);
  try {
    const ready = when('loadeddata', 15000);
    v.src = url;
    const a = await ready;
    if (a !== 'ok') return failed(a);
    if (!v.videoWidth) return cannot; // sound only, as far as this computer can tell
    const secs = Number.isFinite(v.duration) ? v.duration : null;
    const from = v.currentTime;
    v.play().catch(() => {});
    for (let i = 0; i < 80 && !v.error && !v.ended && v.currentTime < from + 0.4; i++) await new Promise((r) => setTimeout(r, 50));
    if (v.error) return cannot;
    if (!v.ended && v.currentTime <= from) return { shows: null }; // never got going: not the file's fault, perhaps
    if (!v.getVideoPlaybackQuality().totalVideoFrames) return cannot; // it runs, but shows nothing
    if (audio && !v.webkitAudioDecodedByteCount) return { shows: 0, why: 'its sound does not play on this computer' };
    v.pause();
    const moved = when('seeked', 15000);
    v.currentTime = secs ? Math.min(secs * 0.1, 3) : 0;
    const b = await moved;
    if (b !== 'ok') return failed(b);
    return { shows: 1, w: v.videoWidth, h: v.videoHeight, secs, jpeg: await small(v, v.videoWidth, v.videoHeight) };
  } finally {
    v.removeAttribute('src');
    v.load();
    v.remove();
  }
}
// A PDF: how many pages, the day it says it was made, and its first page. In a worker of its own, which ends with it.
const WAITS = 20000; // to open and read it: longer, and nothing is known (null). Then as long to draw a page: longer, and it has no picture
let pdfjs = null;
async function pdf(url) {
  pdfjs = pdfjs || import('./pdfjs/pdf.min.mjs');
  const P = await pdfjs;
  // This window is never shown, and a window that isn't shown draws no frames: pdf.js would wait for one for ever.
  window.requestAnimationFrame = (fn) => setTimeout(() => fn(performance.now()), 0);
  const here = new URL('./pdfjs/', location.href).href;
  P.GlobalWorkerOptions.workerSrc = `${here}pdf.worker.min.mjs`;
  const worker = new P.PDFWorker({ verbosity: 0 });
  // (The same choices as the page's viewer, public/docpages.js, which says why.)
  const task = P.getDocument({
    url: new URL(url, location.href).href, worker, verbosity: 0, isEvalSupported: false, enableXfa: false, useWasm: false, wasmUrl: `${here}decoders/`,
    cMapUrl: `${here}cmaps/`, cMapPacked: true, standardFontDataUrl: `${here}fonts/`, useWorkerFetch: true, useSystemFonts: true,
    disableAutoFetch: true, disableStream: true, stopAtErrors: false, maxImageSize: 100e6,
  });
  const out = { shows: 1 };
  let late;
  const within = (job) => Promise.race([job, new Promise((_, no) => (late = setTimeout(() => no(Object.assign(new Error('slow'), { name: 'slow' })), WAITS)))]).finally(() => clearTimeout(late));
  try {
    let page;
    try {
      await within((async () => {
        const doc = await task.promise;
        out.pages = doc.numPages;
        const said = await doc.getMetadata().catch(() => null);
        if (said && said.info && typeof said.info.CreationDate === 'string') out.made = said.info.CreationDate.slice(0, 60);
        page = await doc.getPage(1);
      })());
    } catch (e) {
      return e && ['ResponseException', 'slow'].includes(e.name) ? { shows: null } : out;
    }
    await within((async () => {
      const real = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: SIDE / Math.max(real.width, real.height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      await page.render({ canvas, viewport, annotationMode: P.AnnotationMode.ENABLE, background: '#fff' }).promise;
      out.jpeg = await small(canvas, canvas.width, canvas.height);
    })()).catch(() => {});
    return out;
  } finally {
    task.destroy().catch(() => {});
    worker.destroy();
  }
}
window.look = ({ kind, url, audio, type, data }) => (kind === 'video' ? video(url, audio) : kind === 'pdf' ? pdf(url) : kind === 'picture' ? picture(type, data) : photo(url));
