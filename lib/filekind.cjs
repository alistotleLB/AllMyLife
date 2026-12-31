/*
 * What a file found in an import is, for the look (lib/scan.cjs) and again when it is copied (lib/import-engine.cjs):
 * a photo, a video, a document or none of them, and whether it comes in. Always by what is in it, never by its name alone.
 *   whatIs(fh, { size, head, file, name, side }) → { rec, status, reason }
 *     rec      what it says about itself (LLMediaMeta's record; a document's: { kind, format, locked })
 *     status   'import' | 'waiting' | 'not' | 'unknown', reason: why it doesn't come in (LLMediaMeta.importAs)
 *     head     its first bytes, read already       side    'doc': an import begun in Documents
 */
'use strict';
const M = require('../public/mediameta.js');
const docs = require('./docs.cjs');

// Names that promise a photo or video (or a document): one whose bytes are nothing of the kind is damaged, or misnamed.
const MEDIA_NAME = /\.(jpe?g|jpe|jfif|png|gif|webp|avif|bmp|ico|jxl|heic|heif|hif|tiff?|tga|pcx|p[bgpn]m|jp2|j2k|cr2|cr3|nef|nrw|arw|sr2|srf|raf|orf|rw2|pef|dng|srw|3fr|iiq|x3f|mp4|m4v|mov|qt|webm|avi|wmv|asf|mpe?g|vob|3gp|3g2|mkv|flv|mts|m2ts|ts|mod|tod|dv|ogv)$/i;
const DOC_NAME = new RegExp(`\\.(${[...new Set(Object.values(docs.ENDINGS).flat())].map((e) => e.slice(1)).join('|')})$`, 'i');
const TEXT = new RegExp(`(${[...docs.TEXT_NAMES].join('|').replace(/\./g, '\\.')})$`, 'i');
const DAMAGED = 'damaged, or not what its name says';

async function record(fh, { size, head, name }) {
  return M.read({
    size,
    head,
    read: async (off, len) => {
      const b = Buffer.allocUnsafe(len);
      return b.subarray(0, (await fh.read(b, 0, len, off)).bytesRead);
    },
  }, { name });
}

async function whatIs(fh, { size, head, file, name, side = null }) {
  // Words first: a note that begins "The free world…" has the letters of a video in the right place.
  const text = TEXT.test(name) ? await docs.identify(file, name) : null;
  if (text && text.format === 'txt') {
    // A phone's or Google's folders are full of .csv and .md files that nobody wrote.
    return side === 'doc' || /\.txt$/i.test(name) ? document(text) : { rec: { kind: 'other', format: null, errors: [] }, status: 'not', reason: 'not a photo or video' };
  }
  const rec = await record(fh, { size, head, name });
  const as = M.importAs(rec);
  if (!size || !(rec.kind === 'document' || rec.kind === 'other' || as.status === 'unknown') || rec.format === 'psd' || rec.format === 'appledouble') return { rec, ...as };
  const is = await docs.identify(file, name);
  if (is) return document(is);
  if (rec.kind !== 'document') return { rec, ...as, reason: rec.kind === 'other' && !rec.format && (MEDIA_NAME.test(name) || DOC_NAME.test(name)) ? DAMAGED : as.reason };
  const reason = ['pdf', 'rtf'].includes(rec.format) ? 'its name doesn’t fit what is in it' : DOC_NAME.test(name) || MEDIA_NAME.test(name) ? DAMAGED : 'another kind of document';
  return { rec: { ...rec, kind: 'other' }, status: 'not', reason };
}
const document = (is) => ({ rec: { kind: 'document', format: is.format, ...(is.locked ? { locked: true } : {}), errors: [] }, status: 'import', reason: null });

// What Word and its like put beside a document while it is open (~$letter.docx): gone when it is closed, and nobody's. By
// its size too: a photo or a document that only has such a name is what is in it.
const isOwner = (name, size) => size <= 4096 && /^~\$.*\.(do[ct][xm]?|xl[a-z]{1,2}|pp[a-z]{1,2}|po[a-z]{1,2}|rtf|od[tsp])$/i.test(name);

module.exports = { whatIs, isOwner };
