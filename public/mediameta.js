/* AllMyLife: what a photo or video file says about itself (window.LLMediaMeta; Node can require it too).
 *
 * read(input, { name }) looks at the start of a file and returns one record: its kind and format (from
 * its bytes, never its name), pixel size and orientation, every EXIF field it can read (IFD0, Exif, GPS
 * and Interop, under their real names), camera, lens, place, the XMP packet and IPTC block exactly as
 * they are, the colour profile's name, and for MP4/MOV the QuickTime dates, place, length, size and codec.
 * `input` is bytes (a Uint8Array or ArrayBuffer: the first HEAD bytes are enough for a photo, and
 * `{ size }` says how long the whole file is), a Blob or File, or a source `{ size, read(offset, length) }`.
 * Given only bytes, a record whose answer lies further in the file (a video's `moov` at its end, a HEIC's
 * EXIF in its `mdat`) lists the ranges it still needs in `need`; given a Blob or a source, it reads them.
 *
 * taken(record, { name }) applies the date rules (plan section 2): what counts as "date taken", from
 * where, and how sure. importAs(record) says whether today's version stores the file, or it waits for a
 * later version, or it isn't imported, and why. No dependencies, no network, nothing written anywhere. */
(function () {
  'use strict';

  const HEAD = 128 * 1024; // a JPEG's EXIF is in its first 64 KB; the rest of a photo's facts follow it
  const MAX_EXTRA = 8 * 1024 * 1024; // bytes one file may read beyond its start (a video's headers, a HEIC's EXIF)
  const EMPTY = new Uint8Array(0);

  // ── Bytes ──────────────────────────────────────────────────────────────
  const u16 = (b, o, le) => (le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]);
  const u24le = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
  const u32 = (b, o, le) => (le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 0x1000000 : b[o] * 0x1000000 + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]));
  const i16 = (b, o, le) => (u16(b, o, le) << 16) >> 16;
  const i32 = (b, o, le) => u32(b, o, le) | 0;
  const u64 = (b, o) => u32(b, o) * 4294967296 + u32(b, o + 4);
  const latin = (b, s, e) => {
    let r = '';
    for (let i = s; i < Math.min(e, b.length); i++) r += String.fromCharCode(b[i]);
    return r;
  };
  const fourcc = (b, o) => latin(b, o, o + 4);
  const td = typeof TextDecoder === 'function' ? new TextDecoder('utf-8', { fatal: true }) : null;
  const utf8 = (b) => {
    try {
      return td ? td.decode(b) : latin(b, 0, b.length);
    } catch {
      return latin(b, 0, b.length);
    }
  };
  const utf16 = (b, s, e, le) => {
    let r = '';
    for (let i = s; i + 1 < Math.min(e, b.length); i += 2) r += String.fromCharCode(u16(b, i, le));
    return r;
  };
  const cstr = (b, s) => {
    let e = s;
    while (e < b.length && b[e]) e++;
    return [utf8(b.subarray(s, e)), e + 1];
  };
  const clean = (s) => (typeof s === 'string' ? s.replace(/\0[\s\S]*$/, '').trim() || null : null);
  const printable = (t) => /^[\x20-\x7e\xa9]{4}$/.test(t);

  // ── Where the bytes come from ──────────────────────────────────────────
  function source(input, opts) {
    if (input && typeof input.read === 'function' && typeof input.size === 'number') return input;
    if (input instanceof ArrayBuffer) input = new Uint8Array(input);
    if (ArrayBuffer.isView(input)) {
      const b = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
      const size = Math.max(+opts.size || 0, b.length);
      return { size, head: b, partial: size > b.length, read: async (off, len) => b.subarray(Math.min(off, b.length), Math.min(b.length, off + len)) };
    }
    if (input && typeof input.slice === 'function' && typeof input.size === 'number') {
      return { size: input.size, read: async (off, len) => new Uint8Array(await input.slice(off, off + len).arrayBuffer()) };
    }
    throw new TypeError('LLMediaMeta.read needs bytes, a Blob or a source');
  }
  // A reader over a source: the first HEAD bytes are read once and kept; reads past them count against MAX_EXTRA.
  function reader(src, rec) {
    let head = src.head || null;
    let extra = 0;
    return {
      size: src.size,
      async at(off, len) {
        if (!(off >= 0) || !(len > 0) || off >= src.size) return EMPTY;
        len = Math.min(len, src.size - off);
        if (!head) head = await src.read(0, Math.min(HEAD, src.size));
        if (off + len <= head.length) return head.subarray(off, off + len);
        if (extra + len > MAX_EXTRA) {
          if (!rec.errors.includes('too-much-to-read')) rec.errors.push('too-much-to-read');
          return EMPTY;
        }
        extra += len;
        const b = await src.read(off, len);
        if (b.length < len && src.partial && !rec.need.some((n) => n.offset === off)) rec.need.push({ offset: off, length: len });
        return b;
      },
    };
  }
  // A reader over bytes already in hand (an EXIF block, a QuickTime `udta`).
  const memR = (b) => ({ size: b.length, at: async (off, len) => (off >= 0 && len > 0 ? b.subarray(Math.min(off, b.length), Math.min(b.length, off + len)) : EMPTY) });
  // A reader over part of another one (a JPEG inside a RAF).
  const subR = (R, base, size) => ({ size, at: (off, len) => (off >= 0 && off < size ? R.at(base + off, Math.min(len, size - off)) : Promise.resolve(EMPTY)) });

  // ── Tag names (EXIF 3.0, TIFF 6, DNG) ──────────────────────────────────
  const T_IFD0 = {
    0x00fe: 'NewSubfileType', 0x00ff: 'SubfileType', 0x0100: 'ImageWidth', 0x0101: 'ImageLength', 0x0102: 'BitsPerSample', 0x0103: 'Compression',
    0x0106: 'PhotometricInterpretation', 0x0107: 'Thresholding', 0x010a: 'FillOrder', 0x010d: 'DocumentName', 0x010e: 'ImageDescription',
    0x010f: 'Make', 0x0110: 'Model', 0x0111: 'StripOffsets', 0x0112: 'Orientation', 0x0115: 'SamplesPerPixel', 0x0116: 'RowsPerStrip',
    0x0117: 'StripByteCounts', 0x011a: 'XResolution', 0x011b: 'YResolution', 0x011c: 'PlanarConfiguration', 0x011d: 'PageName', 0x0128: 'ResolutionUnit',
    0x012d: 'TransferFunction', 0x0131: 'Software', 0x0132: 'DateTime', 0x013b: 'Artist', 0x013c: 'HostComputer', 0x013d: 'Predictor',
    0x013e: 'WhitePoint', 0x013f: 'PrimaryChromaticities', 0x0140: 'ColorMap', 0x0142: 'TileWidth', 0x0143: 'TileLength', 0x0144: 'TileOffsets',
    0x0145: 'TileByteCounts', 0x014a: 'SubIFDs', 0x0152: 'ExtraSamples', 0x0153: 'SampleFormat', 0x0201: 'JPEGInterchangeFormat',
    0x0202: 'JPEGInterchangeFormatLength', 0x0211: 'YCbCrCoefficients', 0x0212: 'YCbCrSubSampling', 0x0213: 'YCbCrPositioning',
    0x0214: 'ReferenceBlackWhite', 0x02bc: 'XMLPacket', 0x4746: 'Rating', 0x4749: 'RatingPercent', 0x8298: 'Copyright', 0x83bb: 'IPTC-NAA',
    0x8649: 'ImageResources', 0x8769: 'ExifIFD', 0x8773: 'InterColorProfile', 0x8825: 'GPSInfo', 0x9c9b: 'XPTitle', 0x9c9c: 'XPComment',
    0x9c9d: 'XPAuthor', 0x9c9e: 'XPKeywords', 0x9c9f: 'XPSubject', 0xc4a5: 'PrintIM', 0xc612: 'DNGVersion', 0xc613: 'DNGBackwardVersion',
    0xc614: 'UniqueCameraModel', 0xc615: 'LocalizedCameraModel', 0xc62f: 'CameraSerialNumber', 0xc630: 'DNGLensInfo', 0xea1c: 'Padding',
  };
  const T_EXIF = {
    0x829a: 'ExposureTime', 0x829d: 'FNumber', 0x8822: 'ExposureProgram', 0x8824: 'SpectralSensitivity', 0x8827: 'PhotographicSensitivity',
    0x8828: 'OECF', 0x8830: 'SensitivityType', 0x8831: 'StandardOutputSensitivity', 0x8832: 'RecommendedExposureIndex', 0x8833: 'ISOSpeed',
    0x8834: 'ISOSpeedLatitudeyyy', 0x8835: 'ISOSpeedLatitudezzz', 0x9000: 'ExifVersion', 0x9003: 'DateTimeOriginal', 0x9004: 'DateTimeDigitized',
    0x9010: 'OffsetTime', 0x9011: 'OffsetTimeOriginal', 0x9012: 'OffsetTimeDigitized', 0x9101: 'ComponentsConfiguration',
    0x9102: 'CompressedBitsPerPixel', 0x9201: 'ShutterSpeedValue', 0x9202: 'ApertureValue', 0x9203: 'BrightnessValue', 0x9204: 'ExposureBiasValue',
    0x9205: 'MaxApertureValue', 0x9206: 'SubjectDistance', 0x9207: 'MeteringMode', 0x9208: 'LightSource', 0x9209: 'Flash', 0x920a: 'FocalLength',
    0x9214: 'SubjectArea', 0x927c: 'MakerNote', 0x9286: 'UserComment', 0x9290: 'SubSecTime', 0x9291: 'SubSecTimeOriginal',
    0x9292: 'SubSecTimeDigitized', 0x9400: 'Temperature', 0x9401: 'Humidity', 0x9402: 'Pressure', 0x9403: 'WaterDepth', 0x9404: 'Acceleration',
    0x9405: 'CameraElevationAngle', 0x9c9b: 'XPTitle', 0x9c9c: 'XPComment', 0x9c9d: 'XPAuthor', 0x9c9e: 'XPKeywords', 0x9c9f: 'XPSubject',
    0xa000: 'FlashpixVersion', 0xa001: 'ColorSpace', 0xa002: 'PixelXDimension', 0xa003: 'PixelYDimension', 0xa004: 'RelatedSoundFile',
    0xa005: 'InteroperabilityIFD', 0xa20b: 'FlashEnergy', 0xa20c: 'SpatialFrequencyResponse', 0xa20e: 'FocalPlaneXResolution',
    0xa20f: 'FocalPlaneYResolution', 0xa210: 'FocalPlaneResolutionUnit', 0xa214: 'SubjectLocation', 0xa215: 'ExposureIndex', 0xa217: 'SensingMethod',
    0xa300: 'FileSource', 0xa301: 'SceneType', 0xa302: 'CFAPattern', 0xa401: 'CustomRendered', 0xa402: 'ExposureMode', 0xa403: 'WhiteBalance',
    0xa404: 'DigitalZoomRatio', 0xa405: 'FocalLengthIn35mmFilm', 0xa406: 'SceneCaptureType', 0xa407: 'GainControl', 0xa408: 'Contrast',
    0xa409: 'Saturation', 0xa40a: 'Sharpness', 0xa40b: 'DeviceSettingDescription', 0xa40c: 'SubjectDistanceRange', 0xa420: 'ImageUniqueID',
    0xa430: 'CameraOwnerName', 0xa431: 'BodySerialNumber', 0xa432: 'LensSpecification', 0xa433: 'LensMake', 0xa434: 'LensModel',
    0xa435: 'LensSerialNumber', 0xa436: 'ImageTitle', 0xa437: 'Photographer', 0xa438: 'ImageEditor', 0xa439: 'CameraFirmware',
    0xa43a: 'RAWDevelopingSoftware', 0xa43b: 'ImageEditingSoftware', 0xa43c: 'MetadataEditingSoftware', 0xa460: 'CompositeImage',
    0xa461: 'SourceImageNumberOfCompositeImage', 0xa462: 'SourceExposureTimesOfCompositeImage', 0xa500: 'Gamma', 0xea1c: 'Padding', 0xea1d: 'OffsetSchema',
  };
  const T_GPS = {
    0: 'GPSVersionID', 1: 'GPSLatitudeRef', 2: 'GPSLatitude', 3: 'GPSLongitudeRef', 4: 'GPSLongitude', 5: 'GPSAltitudeRef', 6: 'GPSAltitude',
    7: 'GPSTimeStamp', 8: 'GPSSatellites', 9: 'GPSStatus', 10: 'GPSMeasureMode', 11: 'GPSDOP', 12: 'GPSSpeedRef', 13: 'GPSSpeed', 14: 'GPSTrackRef',
    15: 'GPSTrack', 16: 'GPSImgDirectionRef', 17: 'GPSImgDirection', 18: 'GPSMapDatum', 19: 'GPSDestLatitudeRef', 20: 'GPSDestLatitude',
    21: 'GPSDestLongitudeRef', 22: 'GPSDestLongitude', 23: 'GPSDestBearingRef', 24: 'GPSDestBearing', 25: 'GPSDestDistanceRef', 26: 'GPSDestDistance',
    27: 'GPSProcessingMethod', 28: 'GPSAreaInformation', 29: 'GPSDateStamp', 30: 'GPSDifferential', 31: 'GPSHPositioningError',
  };
  const T_INTEROP = { 1: 'InteroperabilityIndex', 2: 'InteroperabilityVersion', 0x1000: 'RelatedImageFileFormat', 0x1001: 'RelatedImageWidth', 0x1002: 'RelatedImageLength' };
  const POINTERS = new Set([0x8769, 0x8825, 0xa005, 0x014a]);
  const BLOCKS = { 0x02bc: 'xmp', 0x83bb: 'iptc', 0x8773: 'icc' }; // kept as blocks, not as fields
  const TYPE_SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4];

  // ── TIFF / EXIF ────────────────────────────────────────────────────────
  async function tiffHead(R, base) {
    const h = await R.at(base, 8);
    if (h.length < 8) return null;
    const le = h[0] === 0x49 && h[1] === 0x49;
    if (!le && !(h[0] === 0x4d && h[1] === 0x4d)) return null;
    const magic = u16(h, 2, le);
    if (magic !== 42 && magic !== 0x4f52 && magic !== 0x5352 && magic !== 0x55) return null; // TIFF, Olympus ORF, Panasonic RW2
    return { R, base, le, first: u32(h, 4, le), seen: new Set() };
  }
  async function ifd(T, off) {
    if (!off || T.seen.has(off) || T.seen.size > 64) return null;
    T.seen.add(off);
    const c = await T.R.at(T.base + off, 2);
    if (c.length < 2) return null;
    const n = u16(c, 0, T.le);
    if (!n || n > 1000) return null;
    const b = await T.R.at(T.base + off + 2, n * 12 + 4);
    const entries = [];
    for (let i = 0; i < n && i * 12 + 12 <= b.length; i++) {
      const o = i * 12;
      const type = u16(b, o + 2, T.le);
      const count = u32(b, o + 4, T.le);
      const size = (TYPE_SIZE[type] || 0) * count;
      entries.push({ tag: u16(b, o, T.le), type, count, size, at: size <= 4 ? T.base + off + 2 + o + 8 : T.base + u32(b, o + 8, T.le) });
    }
    return { entries, next: b.length >= n * 12 + 4 ? u32(b, n * 12, T.le) : 0 };
  }
  async function rawBytes(T, e, cap) {
    if (!e || !e.size || e.size > cap) return null;
    const b = await T.R.at(e.at, e.size);
    return b.length === e.size ? b : null;
  }
  async function value(T, e) {
    const { type, count, size } = e;
    if (!TYPE_SIZE[type] || !count) return null;
    if (size > 64 * 1024 || ((type === 7 || type === 1) && size > 1024 && e.tag !== 0x9286)) return { bytes: size };
    const b = await T.R.at(e.at, size);
    if (b.length < size) return null;
    if (type === 2) return clean(utf8(b));
    if (type === 7) return b.slice();
    if (count > 256) return { count };
    const le = T.le;
    const out = [];
    for (let i = 0; i < count; i++) {
      const o = i * TYPE_SIZE[type];
      let v;
      if (type === 1) v = b[o];
      else if (type === 6) v = (b[o] << 24) >> 24;
      else if (type === 3) v = u16(b, o, le);
      else if (type === 8) v = i16(b, o, le);
      else if (type === 4 || type === 13) v = u32(b, o, le);
      else if (type === 9) v = i32(b, o, le);
      else if (type === 5 || type === 10) {
        const n = type === 5 ? u32(b, o, le) : i32(b, o, le);
        const d = type === 5 ? u32(b, o + 4, le) : i32(b, o + 4, le);
        v = d ? n / d : null;
      } else {
        const dv = new DataView(b.buffer, b.byteOffset + o, type === 11 ? 4 : 8);
        v = type === 11 ? dv.getFloat32(0, le) : dv.getFloat64(0, le);
      }
      out.push(v);
    }
    return count === 1 ? out[0] : out;
  }
  function tidy(name, v) {
    if (v == null) return v;
    if (v instanceof Uint8Array) {
      if (/Version$/.test(name) && name !== 'GPSVersionID') return latin(v, 0, v.length);
      if (name === 'UserComment' || name === 'GPSProcessingMethod' || name === 'GPSAreaInformation') return comment(v);
      if (name === 'FileSource' || name === 'SceneType') return v[0];
      if (name === 'MakerNote') return { bytes: v.length };
      return v.length <= 64 ? Array.from(v) : { bytes: v.length };
    }
    if (/^XP/.test(name) && Array.isArray(v)) return clean(utf16(Uint8Array.from(v), 0, v.length, true));
    if (name === 'GPSVersionID' && Array.isArray(v)) return v.join('.');
    return v;
  }
  function comment(b) {
    const code = latin(b, 0, 8);
    const body = b.subarray(8);
    if (/^UNICODE/.test(code)) return clean(utf16(body, 0, body.length, !(body[0] === 0 && body[1] !== 0)));
    if (/^ASCII/.test(code) || /^\0{8}$/.test(code)) return clean(utf8(body));
    return clean(utf8(b));
  }
  // The fields of one IFD under their names, plus the blocks (XMP, IPTC, colour profile) kept whole.
  async function fields(T, dir, names, rec) {
    const out = {};
    if (!dir) return out;
    for (const e of dir.entries) {
      if (POINTERS.has(e.tag) && names === T_IFD0) continue;
      if (e.tag === 0xa005 && names === T_EXIF) continue;
      const block = names === T_IFD0 && BLOCKS[e.tag];
      if (block) {
        const b = await rawBytes(T, e, 4 * 1024 * 1024);
        if (!b) continue;
        if (block === 'xmp' && !rec.xmp) rec.xmp = utf8(b);
        if (block === 'iptc' && !rec.iptc) rec.iptc = b.slice();
        if (block === 'icc' && !rec.icc) rec.icc = iccName(b);
        continue;
      }
      const name = names[e.tag] || `Tag0x${e.tag.toString(16).padStart(4, '0')}`;
      try {
        const v = tidy(name, await value(T, e));
        if (v !== null && v !== undefined) out[name] = v;
      } catch {
        /* one unreadable field never stops the others */
      }
    }
    return out;
  }
  const entry = (dir, tag) => (dir ? dir.entries.find((e) => e.tag === tag) : null);
  async function pointer(T, dir, tag) {
    const e = entry(dir, tag);
    if (!e) return null;
    const v = await value(T, { ...e, type: e.type === 13 ? 13 : 4, size: 4, count: 1 });
    return typeof v === 'number' ? v : null;
  }
  // The whole EXIF tree of a TIFF structure at `base`: IFD0, Exif, GPS and Interop.
  async function exifTree(R, base, rec, opts = {}) {
    const T = await tiffHead(R, base);
    if (!T) {
      rec.errors.push('exif-unreadable');
      return null;
    }
    const exif = rec.exif || (rec.exif = { ifd0: {}, exif: {}, gps: {}, interop: {} });
    const names = opts.as || T_IFD0;
    const d0 = await ifd(T, T.first);
    if (!d0) {
      rec.errors.push('exif-unreadable');
      return T;
    }
    const target = names === T_EXIF ? exif.exif : names === T_GPS ? exif.gps : exif.ifd0;
    Object.assign(target, await fields(T, d0, names, rec));
    if (names !== T_IFD0) return T;
    const ex = await ifd(T, await pointer(T, d0, 0x8769));
    Object.assign(exif.exif, await fields(T, ex, T_EXIF, rec));
    Object.assign(exif.interop, await fields(T, await ifd(T, await pointer(T, ex, 0xa005)), T_INTEROP, rec));
    Object.assign(exif.gps, await fields(T, await ifd(T, await pointer(T, d0, 0x8825)), T_GPS, rec));
    T.d0 = d0;
    return T;
  }

  // ── Colour profiles, Photoshop blocks, XMP ─────────────────────────────
  function iccName(b) {
    if (!b || b.length < 132) return null;
    const n = Math.min(u32(b, 128), 200);
    for (let i = 0; i < n && 144 + i * 12 <= b.length; i++) {
      if (fourcc(b, 132 + i * 12) !== 'desc') continue;
      const off = u32(b, 136 + i * 12);
      if (off + 12 > b.length) return null;
      const t = fourcc(b, off);
      if (t === 'desc') return clean(latin(b, off + 12, off + 12 + Math.max(0, u32(b, off + 8) - 1)));
      if (t === 'mluc' && u32(b, off + 8) && off + 28 <= b.length) return clean(utf16(b, off + u32(b, off + 24), off + u32(b, off + 24) + u32(b, off + 20), false));
      return null;
    }
    return null;
  }
  // Photoshop's image resource blocks (JPEG APP13): resource 0x0404 is the IPTC block.
  function photoshopIptc(b, o) {
    while (o + 12 <= b.length && latin(b, o, o + 4) === '8BIM') {
      const id = u16(b, o + 4);
      const nl = b[o + 6];
      const p = o + 6 + 1 + nl + ((1 + nl) & 1);
      if (p + 4 > b.length) break;
      const size = u32(b, p);
      if (id === 0x0404) return b.slice(p + 4, Math.min(b.length, p + 4 + size));
      o = p + 4 + size + (size & 1);
    }
    return null;
  }
  function xmpGet(xmp, name) {
    if (typeof xmp !== 'string' || !xmp.includes(name)) return null;
    const n = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = new RegExp(`${n}\\s*=\\s*(["'])([^"']*)\\1`).exec(xmp) || new RegExp(`<${n}>\\s*([^<]*?)\\s*</${n}>`).exec(xmp);
    return m ? (m[2] !== undefined ? m[2] : m[1]).trim() || null : null;
  }

  // ── Recognising a file by its bytes ────────────────────────────────────
  const ASF = [0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11];
  const ASF_VIDEO = [0xc0, 0xef, 0x19, 0xbc, 0x4d, 0x5b, 0xcf, 0x11, 0xa8, 0xfd, 0x00, 0x80, 0x5f, 0x5c, 0x44, 0x2b];
  const starts = (b, arr, o = 0) => arr.every((x, i) => b[o + i] === x);
  const has = (b, arr) => {
    outer: for (let i = 0; i + arr.length <= b.length; i++) {
      for (let j = 0; j < arr.length; j++) if (b[i + j] !== arr[j]) continue outer;
      return true;
    }
    return false;
  };
  const F = (kind, format, parse) => ({ kind, format, parse: parse || null });
  function sniff(b, name) {
    const s = latin(b, 0, 16);
    const ext = (/\.([a-z0-9]+)$/i.exec(name || '') || [])[1];
    const e = ext ? ext.toLowerCase() : '';
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return F('photo', 'jpeg', 'jpeg');
    if (s.startsWith('\x89PNG\r\n\x1a\n')) return F('photo', 'png', 'png');
    if (s.startsWith('GIF87a') || s.startsWith('GIF89a')) return F('photo', 'gif', 'gif');
    if (s.startsWith('RIFF') && b.length >= 12) {
      const t = latin(b, 8, 12);
      if (t === 'WEBP') return F('photo', 'webp', 'webp');
      if (t === 'AVI ' || t === 'AVIX') return F('video', 'avi', 'avi');
      if (t === 'WAVE') return F('audio', 'wav');
      return F('other', null);
    }
    if (s.startsWith('II*\0') || s.startsWith('MM\0*') || s.startsWith('IIRO') || s.startsWith('IIRS') || s.startsWith('MMOR') || s.startsWith('IIU\0')) return F('photo', 'tiff', 'tiff');
    if (s.startsWith('FUJIFILMCCD-RAW')) return F('photo', 'raf', 'raf');
    if (b.length >= 12 && fourcc(b, 4) === 'ftyp') return F('video', 'mp4', 'bmff'); // the brand decides (bmff)
    if (b.length >= 8 && ['moov', 'mdat', 'wide', 'free', 'skip', 'pnot'].includes(fourcc(b, 4)) && u32(b, 0) >= 8) return F('video', 'mov', 'bmff');
    if (starts(b, [0x1a, 0x45, 0xdf, 0xa3])) return F('video', /webm/.test(latin(b, 0, 64)) ? 'webm' : 'mkv', null);
    if (starts(b, ASF)) return F('video', 'wmv', 'asf'); // asf() looks for a video stream: none means sound only (WMA)
    if (starts(b, [0, 0, 1, 0xba]) || starts(b, [0, 0, 1, 0xb3])) return F('video', 'mpeg');
    if ((b[0] === 0x47 && b[188] === 0x47 && b[376] === 0x47) || (b[4] === 0x47 && b[196] === 0x47 && b[388] === 0x47)) return F('video', 'mpeg-ts');
    if (s.startsWith('FLV\x01')) return F('video', 'flv');
    if (s.startsWith('OggS')) return /theora/.test(latin(b, 0, 512)) ? F('video', 'ogv') : F('audio', 'ogg');
    if (s.startsWith('8BPS')) return F('other', 'psd');
    if (s.startsWith('%PDF')) return F('document', 'pdf');
    if (s.startsWith('PK\x03\x04')) return F('document', 'zip');
    if (starts(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return F('document', 'ole');
    if (s.startsWith('{\\rtf')) return F('document', 'rtf');
    if (s.startsWith('ID3') || (b[0] === 0xff && [0xfb, 0xfa, 0xf3, 0xf2, 0xe3].includes(b[1]))) return F('audio', 'mp3');
    if (s.startsWith('fLaC')) return F('audio', 'flac');
    if ((b[0] === 0xff && b[1] === 0x0a) || starts(b, [0, 0, 0, 0x0c, 0x4a, 0x58, 0x4c, 0x20, 0x0d, 0x0a, 0x87, 0x0a])) return F('photo', 'jxl');
    if (starts(b, [0, 0, 0, 0x0c, 0x6a, 0x50, 0x20, 0x20]) || starts(b, [0xff, 0x4f, 0xff, 0x51])) return F('photo', 'jp2');
    if (starts(b, [0, 0, 1, 0]) && b[4] && !b[5] && b.length > 22 && !b[9] && u32(b, 14, true) > 0) return F('photo', 'ico');
    if (starts(b, [0, 5, 0x16, 0x07])) return F('other', 'appledouble');
    if (b[0] === 0x42 && b[1] === 0x4d && b.length >= 26 && [12, 40, 52, 56, 64, 108, 124].includes(u32(b, 14, true))) return F('photo', 'bmp', 'bmp');
    if (/^P[1-7]\s/.test(s)) return F('photo', 'pnm');
    if (b[0] === 0x0a && [0, 2, 3, 4, 5].includes(b[1]) && b[2] === 1 && [1, 2, 4, 8].includes(b[3]) && e === 'pcx') return F('photo', 'pcx');
    if (e === 'tga' && [0, 1].includes(b[1]) && [1, 2, 3, 9, 10, 11].includes(b[2])) return F('photo', 'tga');
    if (e === 'dv' && b[0] === 0x1f && b[1] === 0x07) return F('video', 'dv');
    if (/<x:xmpmeta|<\?xpacket/.test(latin(b, 0, 256))) return F('other', 'xmp');
    return F('other', null);
  }
  function brandFormat(major, compat) {
    const all = [major, ...compat];
    if (all.includes('crx ')) return F('photo', 'cr3');
    if (major === 'avif' || major === 'avis' || ((major === 'mif1' || major === 'msf1') && all.includes('avif'))) return F('photo', 'avif');
    if (['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1', 'heif'].includes(major)) return F('photo', 'heic');
    if (major === 'qt  ') return F('video', 'mov');
    if (/^3g/.test(major)) return F('video', '3gp');
    if (/^M4[ABP] /.test(major)) return F('audio', 'm4a');
    if (/^M4V/.test(major)) return F('video', 'm4v');
    return F('video', 'mp4');
  }

  // ── JPEG ───────────────────────────────────────────────────────────────
  const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  async function jpeg(R, rec, opts) {
    const icc = [];
    let o = 2;
    for (let n = 0; n < 1000 && o + 4 <= R.size; n++) {
      const h = await R.at(o, 4);
      if (h.length < 4) break;
      if (h[0] !== 0xff) {
        rec.errors.push('jpeg-markers');
        break;
      }
      const m = h[1];
      if (m === 0xff) {
        o++;
        continue;
      }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
        o += 2;
        continue;
      }
      if (m === 0xda || m === 0xd9) break;
      const len = u16(h, 2);
      if (len < 2) break;
      if (m === 0xe1 || m === 0xe2 || m === 0xed) {
        const seg = await R.at(o + 4, len - 2);
        const id = latin(seg, 0, 36);
        if (m === 0xe1 && id.startsWith('Exif\0')) {
          if (!rec.exif) {
            const t = seg.subarray(6);
            if (opts.raw) rec.rawExif = t.slice();
            await exifTree(memR(t), 0, rec);
          }
        } else if (m === 0xe1 && id.startsWith('http://ns.adobe.com/xap/1.0/\0')) {
          if (!rec.xmp) rec.xmp = utf8(seg.subarray(29));
        } else if (m === 0xe1 && id.startsWith('http://ns.adobe.com/xmp/extension/\0')) {
          rec.xmpExtended = true;
        } else if (m === 0xe2 && id.startsWith('ICC_PROFILE\0')) {
          icc[seg[12]] = seg.subarray(14);
        } else if (m === 0xed && id.startsWith('Photoshop 3.0\0')) {
          if (!rec.iptc) rec.iptc = photoshopIptc(seg, 14);
        }
      } else if (SOF.has(m)) {
        const seg = await R.at(o + 4, 6);
        if (seg.length >= 5) {
          rec.height = u16(seg, 1);
          rec.width = u16(seg, 3);
        }
      }
      o += 2 + len;
    }
    const parts = icc.filter(Boolean);
    if (parts.length && !rec.icc) {
      const all = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
      let at = 0;
      for (const p of parts) {
        all.set(p, at);
        at += p.length;
      }
      rec.icc = iccName(all);
    }
  }

  // ── PNG, GIF, WebP, BMP ────────────────────────────────────────────────
  async function png(R, rec) {
    let o = 8;
    for (let n = 0; n < 500 && o + 8 <= R.size; n++) {
      const h = await R.at(o, 8);
      if (h.length < 8) break;
      const len = u32(h, 0);
      const type = fourcc(h, 4);
      if (!printable(type)) {
        rec.errors.push('png-chunks');
        break;
      }
      if (type === 'IDAT' || type === 'IEND') break;
      if (type === 'IHDR') {
        const d = await R.at(o + 8, 8);
        rec.width = u32(d, 0);
        rec.height = u32(d, 4);
      } else if ((type === 'eXIf' || type === 'iTXt' || type === 'iCCP' || type === 'tEXt') && len < 4 * 1024 * 1024) {
        const d = await R.at(o + 8, len);
        if (type === 'eXIf' && !rec.exif) await exifTree(memR(d), latin(d, 0, 4) === 'Exif' ? 6 : 0, rec);
        else if (type === 'iCCP') rec.icc = rec.icc || cstr(d, 0)[0] || null;
        else {
          const [key, at] = cstr(d, 0);
          if (type === 'iTXt' && key === 'XML:com.adobe.xmp' && d[at] === 0) {
            let p = at + 2;
            p = cstr(d, p)[1];
            p = cstr(d, p)[1];
            rec.xmp = rec.xmp || utf8(d.subarray(p));
          } else if (type === 'tEXt' && key && d.length - at < 2048) (rec.text || (rec.text = {}))[key] = latin(d, at, d.length);
        }
      }
      o += 12 + len;
    }
  }
  async function gif(R, rec) {
    const b = await R.at(0, 2048);
    rec.width = u16(b, 6, true);
    rec.height = u16(b, 8, true);
    if (latin(b, 0, b.length).includes('NETSCAPE2.0')) rec.animated = true;
  }
  async function webp(R, rec) {
    let o = 12;
    for (let n = 0; n < 200 && o + 8 <= R.size; n++) {
      const h = await R.at(o, 8);
      if (h.length < 8) break;
      const type = fourcc(h, 0);
      const len = u32(h, 4, true);
      if (type === 'VP8 ' || type === 'VP8L' || type === 'VP8X') {
        const d = await R.at(o + 8, 16);
        if (type === 'VP8 ' && d.length >= 10) {
          rec.width = rec.width || u16(d, 6, true) & 0x3fff;
          rec.height = rec.height || u16(d, 8, true) & 0x3fff;
        } else if (type === 'VP8L' && d.length >= 5) {
          const bits = u32(d, 1, true);
          rec.width = rec.width || (bits & 0x3fff) + 1;
          rec.height = rec.height || ((bits >>> 14) & 0x3fff) + 1;
        } else if (type === 'VP8X' && d.length >= 10) {
          rec.width = u24le(d, 4) + 1;
          rec.height = u24le(d, 7) + 1;
          if (d[0] & 2) rec.animated = true;
        }
      } else if ((type === 'EXIF' || type === 'XMP ' || type === 'ICCP') && len < 4 * 1024 * 1024) {
        const d = await R.at(o + 8, len);
        if (type === 'EXIF' && !rec.exif) await exifTree(memR(d), latin(d, 0, 4) === 'Exif' ? 6 : 0, rec);
        if (type === 'XMP ') rec.xmp = rec.xmp || utf8(d);
        if (type === 'ICCP') rec.icc = rec.icc || iccName(d);
      } else if (type === 'ANIM') rec.animated = true;
      o += 8 + len + (len & 1);
    }
  }
  async function bmp(R, rec) {
    const b = await R.at(0, 30);
    if (u32(b, 14, true) === 12) {
      rec.width = u16(b, 18, true);
      rec.height = u16(b, 20, true);
    } else {
      rec.width = Math.abs(i32(b, 18, true));
      rec.height = Math.abs(i32(b, 22, true));
    }
  }

  // ── TIFF-based RAW and TIFF ────────────────────────────────────────────
  async function tiffFile(R, rec, name) {
    const h = await R.at(0, 16);
    const T = await exifTree(R, 0, rec);
    const i0 = (rec.exif && rec.exif.ifd0) || {};
    const make = String(i0.Make || '').toUpperCase();
    const tif = /\.tiff?$/i.test(name || '');
    if (i0.DNGVersion) rec.format = 'dng';
    else if (latin(h, 8, 10) === 'CR') rec.format = 'cr2';
    else if (latin(h, 0, 4) === 'IIRO' || latin(h, 0, 4) === 'IIRS' || latin(h, 0, 4) === 'MMOR') rec.format = 'orf';
    else if (latin(h, 0, 4) === 'IIU\0') rec.format = 'rw2';
    else if (!tif && /NIKON/.test(make)) rec.format = 'nef';
    else if (!tif && /SONY/.test(make)) rec.format = 'arw';
    else if (!tif && /PENTAX|RICOH/.test(make)) rec.format = 'pef';
    else if (!tif && /SAMSUNG/.test(make)) rec.format = 'srw';
    else rec.format = 'tiff';
    rec.width = i0.ImageWidth || null;
    rec.height = i0.ImageLength || null;
    // RAW files often start with a small preview; the full-size picture is in a SubIFD.
    if (T && T.d0 && (i0.NewSubfileType === 1 || rec.format !== 'tiff')) {
      const e = entry(T.d0, 0x014a);
      let subs = e ? await value(T, { ...e, type: 4 }) : null;
      subs = typeof subs === 'number' ? [subs] : Array.isArray(subs) ? subs.slice(0, 8) : [];
      for (const off of subs) {
        const d = await ifd(T, off);
        const f = await fields(T, d, T_IFD0, rec);
        if (!f.NewSubfileType && f.ImageWidth && f.ImageWidth * (f.ImageLength || 0) > (rec.width || 0) * (rec.height || 0)) {
          rec.width = f.ImageWidth;
          rec.height = f.ImageLength;
        }
      }
    }
  }
  async function raf(R, rec) {
    const h = await R.at(0, 100);
    const off = u32(h, 84);
    const len = u32(h, 88);
    if (off && len) await jpeg(subR(R, off, len), rec, {}); // the camera's JPEG preview holds the EXIF
    rec.width = rec.width || null;
  }

  // ── ISO media (MP4, MOV, 3GP, HEIC, AVIF, CR3) ─────────────────────────
  // The boxes between `start` and `end`: only their headers are read.
  async function kids(R, start, end, loose) {
    const out = [];
    let o = start;
    while (o + 8 <= end && out.length < 4096) {
      const h = await R.at(o, 16);
      if (h.length < 8) break;
      let size = u32(h, 0);
      const type = fourcc(h, 4);
      let hdr = 8;
      if (size === 1) {
        if (h.length < 16) break;
        size = u64(h, 8);
        hdr = 16;
      } else if (size === 0) size = end - o;
      if (size < hdr || (!loose && !printable(type))) break;
      out.push({ type, off: o, size, hdr, s: o + hdr, e: Math.min(end, o + size) });
      o += size;
    }
    return out;
  }
  const kid = (list, type) => list.find((k) => k.type === type);
  async function body(R, box, cap) {
    return R.at(box.s, Math.min(box.e - box.s, cap));
  }
  async function bmff(R, rec, opts) {
    const top = await kids(R, 0, R.size);
    const ft = kid(top, 'ftyp');
    if (ft) {
      const b = await body(R, ft, 256);
      const compat = [];
      for (let i = 8; i + 4 <= b.length; i += 4) compat.push(fourcc(b, i));
      const f = brandFormat(fourcc(b, 0), compat);
      rec.kind = f.kind;
      rec.format = f.format;
      rec.brand = fourcc(b, 0);
    }
    for (const box of top) {
      if (box.type === 'meta' && rec.kind === 'photo') await heif(R, box, rec, opts);
      else if (box.type === 'moov') await moov(R, box, rec);
      else if (box.type === 'uuid') {
        const b = await body(R, box, 16);
        if (hex(b, 0, 16) === 'be7acfcb97a942e89c71999491e3afac' && box.e - box.s < 4 * 1024 * 1024) rec.xmp = rec.xmp || utf8((await body(R, box, 4 * 1024 * 1024)).subarray(16));
        // An optimized photo of ours (lib/optimizer.cjs, KEPT): the blocks of its JPEG that AVIF has no place for.
        if (hex(b, 0, 16) === 'a11e5f1ed0c84a7b9c3e6a70656773e0' && !rec.iptc) {
          const d = await body(R, box, MAX_EXTRA);
          for (let o = 16; o + 4 <= d.length && d[o] === 0xff && d[o + 1] !== 0xd9; o += 2 + u16(d, o + 2)) {
            if (d[o + 1] === 0xed && latin(d, o + 4, o + 18) === 'Photoshop 3.0\0') rec.iptc = photoshopIptc(d.subarray(o + 4, o + 2 + u16(d, o + 2)), 14);
          }
        }
      }
    }
    if (rec.kind === 'video' && rec.video) {
      if (!rec.video.codec && rec.video.audioCodec) rec.kind = 'audio';
      rec.width = rec.video.width || null;
      rec.height = rec.video.height || null;
    }
    if (rec.kind === 'video' && !rec.video && !rec.need.length) rec.errors.push('no-moov');
  }
  const hex = (b, s, e) => Array.from(b.subarray(s, e), (x) => x.toString(16).padStart(2, '0')).join('');
  const QT_EPOCH = Date.UTC(1904, 0, 1);
  const qtTime = (secs) => {
    if (!secs) return null;
    const ms = QT_EPOCH + secs * 1000;
    const d = new Date(ms);
    if (!Number.isFinite(ms) || d.getUTCFullYear() < 1971 || d.getUTCFullYear() > 2199) return null; // a 1904 or 1970 "zero" date counts as none
    return d.toISOString().slice(0, 19);
  };
  async function moov(R, box, rec) {
    const v = rec.video || (rec.video = { container: rec.format, codec: null, audioCodec: null, duration: null, width: null, height: null, rotation: 0, created: null, modified: null, createdRaw: null, tags: {} });
    const list = await kids(R, box.s, box.e);
    for (const k of list) {
      if (k.type === 'mvhd') {
        const b = await body(R, k, 120);
        const v1 = b[0] === 1;
        const c = v1 ? u64(b, 4) : u32(b, 4);
        const m = v1 ? u64(b, 12) : u32(b, 8);
        const scale = v1 ? u32(b, 20) : u32(b, 12);
        const dur = v1 ? u64(b, 24) : u32(b, 16);
        v.createdRaw = c;
        v.created = qtTime(c);
        v.modified = qtTime(m);
        if (scale && dur && dur !== 0xffffffff) v.duration = Math.round((dur / scale) * 1000) / 1000;
      } else if (k.type === 'trak') await trak(R, k, v);
      else if (k.type === 'udta') await udta(memR(await body(R, k, 1024 * 1024)), v.tags);
      else if (k.type === 'meta') await qtMeta(memR(await body(R, k, 1024 * 1024)), v.tags);
      else if (k.type === 'uuid') await canonUuid(R, k, rec);
    }
    const loc = v.tags['com.apple.quicktime.location.ISO6709'] || v.tags['©xyz'];
    const p = iso6709(loc);
    if (p) {
      v.location = loc;
      v.lat = p.lat;
      v.lon = p.lon;
      v.alt = p.alt;
    }
    v.appleDate = v.tags['com.apple.quicktime.creationdate'] || null;
    if (!rec.make) rec.make = clean(v.tags['com.apple.quicktime.make'] || v.tags['©mak'] || null);
    if (!rec.model) rec.model = clean(v.tags['com.apple.quicktime.model'] || v.tags['©mod'] || null);
  }
  async function trak(R, box, v) {
    const list = await kids(R, box.s, box.e);
    let w = 0;
    let h = 0;
    let rot = 0;
    const tk = kid(list, 'tkhd');
    if (tk) {
      const b = await body(R, tk, 96);
      const at = b[0] === 1 ? 52 : 40;
      if (b.length >= at + 44) {
        const a = i32(b, at);
        const bb = i32(b, at + 4);
        rot = a === 0 && bb > 0 ? 90 : a < 0 && bb === 0 ? 180 : a === 0 && bb < 0 ? 270 : 0;
        w = Math.round(u32(b, at + 36) / 65536);
        h = Math.round(u32(b, at + 40) / 65536);
      }
    }
    const md = kid(list, 'mdia');
    if (!md) return;
    const ml = await kids(R, md.s, md.e);
    const hd = kid(ml, 'hdlr');
    const handler = hd ? fourcc(await body(R, hd, 12), 8) : '';
    const mi = kid(ml, 'minf');
    const st = mi && kid(await kids(R, mi.s, mi.e), 'stbl');
    const sd = st && kid(await kids(R, st.s, st.e), 'stsd');
    const sb = sd ? await body(R, sd, 64) : EMPTY;
    const codec = sb.length >= 16 ? fourcc(sb, 12) : null;
    if (handler === 'vide' && !v.codec) {
      v.codec = codec;
      if (!w && sb.length >= 44) {
        w = u16(sb, 40);
        h = u16(sb, 42);
      }
      v.width = w || null;
      v.height = h || null;
      v.rotation = rot;
    } else if (handler === 'soun' && !v.audioCodec) v.audioCodec = codec;
  }
  // QuickTime user data: "©xyz", "©day", "©mak"… as text atoms (or iTunes-style `data` boxes).
  async function udta(M, tags) {
    for (const k of await kids(M, 0, M.size)) {
      if (k.type === 'meta') {
        await qtMeta(memR(await body(M, k, M.size)), tags);
        continue;
      }
      if (k.type.charCodeAt(0) !== 0xa9) continue;
      const b = await body(M, k, 4096);
      if (fourcc(b, 4) === 'data') {
        const val = dataValue(b.subarray(8, u32(b, 0)));
        if (val != null) tags[k.type] = val;
      } else if (b.length >= 4) tags[k.type] = clean(utf8(b.subarray(4, 4 + u16(b, 0))));
    }
  }
  function dataValue(d) {
    if (d.length < 8) return null;
    const t = u32(d, 0) & 0xffffff;
    const v = d.subarray(8);
    if (t === 1) return clean(utf8(v));
    if (t === 2) return clean(utf16(v, 0, v.length, false));
    if ((t === 21 || t === 22) && v.length && v.length <= 4) {
      let n = 0;
      for (const x of v) n = n * 256 + x;
      if (t === 21 && v[0] & 0x80) n -= 2 ** (8 * v.length);
      return n;
    }
    if (t === 23 && v.length >= 4) return new DataView(v.buffer, v.byteOffset, 4).getFloat32(0);
    if (t === 24 && v.length >= 8) return new DataView(v.buffer, v.byteOffset, 8).getFloat64(0);
    return null;
  }
  // `meta` with `keys` and `ilst` (Apple's com.apple.quicktime.* keys), or iTunes-style ©-tags.
  async function qtMeta(M, tags) {
    let start = 0;
    const peek = await M.at(4, 4);
    if (!printable(fourcc(peek, 0)) || fourcc(peek, 0) === '\0\0\0\0') start = 4; // a full box: version and flags first
    const list = await kids(M, start, M.size);
    const keys = [];
    const ks = kid(list, 'keys');
    if (ks) {
      const b = await body(M, ks, M.size);
      let o = 8;
      for (let i = 0; i < u32(b, 4) && o + 8 <= b.length; i++) {
        const sz = u32(b, o);
        if (sz < 8) break;
        keys.push(utf8(b.subarray(o + 8, o + sz)));
        o += sz;
      }
    }
    const il = kid(list, 'ilst');
    if (!il) return;
    for (const item of await kids(M, il.s, il.e, true)) {
      const b = await body(M, item, 64 * 1024);
      if (fourcc(b, 4) !== 'data') continue;
      const val = dataValue(b.subarray(8, u32(b, 0)));
      if (val == null) continue;
      const idx = u32(await M.at(item.off + 4, 4), 0);
      const name = keys.length && idx >= 1 && idx <= keys.length ? keys[idx - 1] : item.type;
      if (!(name in tags)) tags[name] = val;
    }
  }
  // Canon CR3: the EXIF lives in a `uuid` box inside `moov`, as small TIFF blocks.
  async function canonUuid(R, box, rec) {
    const id = await body(R, box, 16);
    if (hex(id, 0, 16) !== '85c0b687820f11e08111f4ce462b6a48') return;
    for (const k of await kids(R, box.s + 16, box.e)) {
      const as = { CMT1: T_IFD0, CMT2: T_EXIF, CMT4: T_GPS }[k.type];
      if (as) await exifTree(R, k.s, rec, { as });
    }
  }
  // HEIC / AVIF: the `meta` box lists the items; the Exif item's bytes hold a TIFF block.
  async function heif(R, box, rec, opts) {
    const b = await body(R, box, 4 * 1024 * 1024);
    const M = memR(b);
    const list = await kids(M, 4, b.length);
    const p = kid(list, 'pitm');
    let primary = p ? (b[p.s] === 0 ? u16(b, p.s + 4) : u32(b, p.s + 4)) : null;
    const items = new Map();
    const inf = kid(list, 'iinf');
    if (inf) {
      const v = b[inf.s];
      for (const e of await kids(M, inf.s + (v === 0 ? 6 : 8), inf.e)) {
        if (e.type !== 'infe') continue;
        const ver = b[e.s];
        if (ver < 2) continue;
        let o = e.s + 4;
        const id = ver === 2 ? u16(b, o) : u32(b, o);
        o += (ver === 2 ? 2 : 4) + 2;
        const type = fourcc(b, o);
        let [, at] = cstr(b, o + 4);
        let ct = '';
        if (type === 'mime') [ct] = cstr(b, at);
        items.set(id, { id, type, ct, extents: [], method: 0 });
      }
    }
    const loc = kid(list, 'iloc');
    if (loc) {
      const v = b[loc.s];
      let o = loc.s + 4;
      const offSize = b[o] >> 4;
      const lenSize = b[o] & 15;
      const baseSize = b[o + 1] >> 4;
      const idxSize = v === 1 || v === 2 ? b[o + 1] & 15 : 0;
      o += 2;
      const num = (n) => {
        let x = 0;
        for (let i = 0; i < n; i++) x = x * 256 + b[o + i];
        o += n;
        return x;
      };
      const count = v < 2 ? num(2) : num(4);
      for (let i = 0; i < count && o < loc.e; i++) {
        const id = v < 2 ? num(2) : num(4);
        const method = v === 1 || v === 2 ? num(2) & 15 : 0;
        num(2);
        const base = num(baseSize);
        const n = num(2);
        const extents = [];
        for (let j = 0; j < n; j++) {
          if (idxSize) num(idxSize);
          extents.push([base + num(offSize), num(lenSize)]);
        }
        const it = items.get(id);
        if (it) Object.assign(it, { extents, method });
      }
    }
    const idat = kid(list, 'idat');
    const itemBytes = async (it) => {
      const parts = [];
      for (const [off, len] of it.extents.slice(0, 16)) {
        if (len > 4 * 1024 * 1024) return null;
        parts.push(it.method === 1 ? (idat ? b.subarray(idat.s + off, idat.s + off + len) : EMPTY) : await R.at(off, len));
      }
      const all = new Uint8Array(parts.reduce((a, x) => a + x.length, 0));
      let at = 0;
      for (const x of parts) {
        all.set(x, at);
        at += x.length;
      }
      return all;
    };
    // Size, rotation and colour profile: the primary item's properties.
    const pr = kid(list, 'iprp');
    if (pr) {
      const pl = await kids(M, pr.s, pr.e);
      const co = kid(pl, 'ipco');
      const props = co ? await kids(M, co.s, co.e) : [];
      const ma = kid(pl, 'ipma');
      let mine = [];
      if (ma) {
        const v = b[ma.s];
        const wide = b[ma.s + 3] & 1;
        let o = ma.s + 8;
        for (let i = 0; i < u32(b, ma.s + 4) && o < ma.e; i++) {
          const id = v < 1 ? u16(b, o) : u32(b, o);
          o += v < 1 ? 2 : 4;
          const n = b[o++];
          const idx = [];
          for (let j = 0; j < n; j++) {
            idx.push(wide ? u16(b, o) & 0x7fff : b[o] & 0x7f);
            o += wide ? 2 : 1;
          }
          if (primary == null) primary = id;
          if (id === primary) mine = idx;
        }
      }
      const use = mine.length ? mine.map((i) => props[i - 1]).filter(Boolean) : props;
      for (const pp of use) {
        if (pp.type === 'ispe' && !rec.width) {
          rec.width = u32(b, pp.s + 4);
          rec.height = u32(b, pp.s + 8);
        } else if (pp.type === 'irot') rec.rotation = (b[pp.s] & 3) * 90;
        else if (pp.type === 'colr' && !rec.icc && ['prof', 'rICC'].includes(fourcc(b, pp.s))) {
          rec.icc = iccName(b.subarray(pp.s + 4, pp.e));
          if (opts.raw) rec.rawIcc = b.subarray(pp.s + 4, pp.e).slice();
        } else if (pp.type === 'imir') rec.mirror = b[pp.s] & 1;
      }
      // An AVIF picture says itself which way is up, whatever its tags say: [turned not, 90, 180, 270], by its mirror.
      if (rec.format === 'avif') {
        rec.turned = (rec.mirror === undefined ? [1, 8, 3, 6] : rec.mirror === 0 ? [4, 5, 2, 7] : [2, 7, 4, 5])[(rec.rotation || 0) / 90];
        delete rec.mirror;
      }
    }
    for (const it of items.values()) {
      if (it.type === 'Exif' && !rec.exif) {
        const d = await itemBytes(it);
        if (d && d.length > 8) {
          if (opts.raw) rec.rawExif = d.subarray(4 + u32(d, 0)).slice();
          await exifTree(memR(d), 4 + u32(d, 0), rec);
        }
      } else if (it.type === 'mime' && /rdf\+xml/.test(it.ct) && !rec.xmp) {
        const d = await itemBytes(it);
        if (d) rec.xmp = utf8(d);
      }
    }
  }

  // ── WMV / WMA (ASF): only whether it holds a picture ──────────────────
  async function asf(R, rec) {
    const h = await R.at(16, 8);
    const size = h.length === 8 ? u32(h, 0, true) + u32(h, 4, true) * 4294967296 : 0;
    const b = await R.at(0, Math.min(size || 64 * 1024, 1024 * 1024)); // the header object lists every stream
    rec.video = { container: 'asf', codec: null, tags: {} };
    if (!has(b, ASF_VIDEO)) {
      rec.kind = 'audio';
      rec.format = 'wma';
      rec.video = null;
    }
  }

  // ── AVI ────────────────────────────────────────────────────────────────
  async function avi(R, rec) {
    const b = await R.at(0, 64 * 1024);
    const v = (rec.video = { container: 'avi', codec: null, audioCodec: null, duration: null, width: null, height: null, rotation: 0, created: null, tags: {} });
    let usPerFrame = 0;
    let frames = 0;
    let last = '';
    const walk = (s, e, depth) => {
      let o = s;
      while (o + 8 <= e && depth < 4) {
        const id = fourcc(b, o);
        const size = u32(b, o + 4, true);
        if (id === 'LIST') {
          const lt = fourcc(b, o + 8);
          if (lt === 'movi') return;
          walk(o + 12, Math.min(e, o + 8 + size), depth + 1);
        } else if (id === 'avih' && o + 48 <= b.length) {
          usPerFrame = u32(b, o + 8, true);
          frames = u32(b, o + 24, true);
          v.width = u32(b, o + 40, true) || null;
          v.height = u32(b, o + 44, true) || null;
        } else if (id === 'strh' && o + 16 <= b.length) {
          last = fourcc(b, o + 8);
          if (last === 'vids' && !v.codec) v.codec = clean(fourcc(b, o + 12)) || null;
          if (last === 'auds' && !v.audioCodec) v.audioCodec = 'audio';
        } else if (id === 'strf' && last === 'vids' && o + 28 <= b.length) {
          const c = clean(fourcc(b, o + 24));
          if (c && /^[\x20-\x7e]{4}$/.test(fourcc(b, o + 24))) v.codec = c;
        }
        o += 8 + size + (size & 1);
      }
    };
    walk(12, b.length, 0);
    if (usPerFrame && frames) v.duration = Math.round(((usPerFrame * frames) / 1e6) * 1000) / 1000;
    rec.width = v.width;
    rec.height = v.height;
  }

  // ── The record ─────────────────────────────────────────────────────────
  function dms(v, ref, neg) {
    const a = Array.isArray(v) ? v : typeof v === 'number' ? [v] : null;
    if (!a || a.some((x) => typeof x !== 'number' || !Number.isFinite(x))) return null;
    const d = (a[0] || 0) + (a[1] || 0) / 60 + (a[2] || 0) / 3600;
    return String(ref || '').toUpperCase().startsWith(neg) ? -d : d;
  }
  function iso6709(s) {
    const m = /^\s*([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)?/.exec(s || '');
    if (!m) return null;
    const part = (t, degDigits) => {
      const sign = t[0] === '-' ? -1 : 1;
      const [ip, fp = ''] = t.slice(1).split('.');
      const frac = fp ? +`0.${fp}` : 0;
      if (ip.length <= degDigits) return sign * (+ip + frac);
      if (ip.length === degDigits + 2) return sign * (+ip.slice(0, degDigits) + (+ip.slice(degDigits) + frac) / 60);
      return sign * (+ip.slice(0, degDigits) + +ip.slice(degDigits, degDigits + 2) / 60 + (+ip.slice(degDigits + 2) + frac) / 3600);
    };
    const lat = part(m[1], 2);
    const lon = part(m[2], 3);
    if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || (lat === 0 && lon === 0)) return null;
    return { lat, lon, alt: m[3] ? +m[3] : null };
  }
  function finish(rec) {
    const e = rec.exif || {};
    const i0 = e.ifd0 || {};
    const ex = e.exif || {};
    const g = e.gps || {};
    rec.make = clean(i0.Make) || rec.make || null;
    rec.model = clean(i0.Model) || rec.model || null;
    rec.lens = clean(ex.LensModel) || clean(xmpGet(rec.xmp, 'exifEX:LensModel')) || clean(xmpGet(rec.xmp, 'aux:Lens')) || null;
    const o = typeof i0.Orientation === 'number' ? i0.Orientation : null;
    rec.orientation = rec.turned || (o >= 1 && o <= 8 ? o : null);
    delete rec.turned;
    if (!rec.width && typeof ex.PixelXDimension === 'number') {
      rec.width = ex.PixelXDimension;
      rec.height = typeof ex.PixelYDimension === 'number' ? ex.PixelYDimension : null;
    }
    let lat = dms(g.GPSLatitude, g.GPSLatitudeRef, 'S');
    let lon = dms(g.GPSLongitude, g.GPSLongitudeRef, 'W');
    if (lat == null || lon == null || !(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || (lat === 0 && lon === 0)) lat = lon = null;
    rec.lat = lat;
    rec.lon = lon;
    if (lat != null) {
      rec.alt = typeof g.GPSAltitude === 'number' && Number.isFinite(g.GPSAltitude) ? (g.GPSAltitudeRef === 1 ? -g.GPSAltitude : g.GPSAltitude) : null;
      rec.direction = typeof g.GPSImgDirection === 'number' && Number.isFinite(g.GPSImgDirection) ? g.GPSImgDirection : null;
      if (rec.direction != null) rec.directionRef = g.GPSImgDirectionRef === 'M' ? 'magnetic' : 'true';
    } else if (rec.video && rec.video.lat != null) {
      rec.lat = rec.video.lat;
      rec.lon = rec.video.lon;
      rec.alt = rec.video.alt;
    }
  }
  function blank(size) {
    return { kind: 'other', format: null, size, width: null, height: null, orientation: null, make: null, model: null, lens: null, lat: null, lon: null, alt: null, direction: null, exif: null, xmp: null, iptc: null, icc: null, video: null, errors: [], need: [] };
  }
  async function read(input, opts = {}) {
    const src = source(input, opts);
    const rec = blank(src.size);
    if (!src.size) {
      rec.errors.push('empty');
      return rec;
    }
    const R = reader(src, rec);
    try {
      const f = sniff(await R.at(0, 1024), opts.name);
      rec.kind = f.kind;
      rec.format = f.format;
      if (f.parse === 'jpeg') await jpeg(R, rec, opts);
      else if (f.parse === 'png') await png(R, rec);
      else if (f.parse === 'gif') await gif(R, rec);
      else if (f.parse === 'webp') await webp(R, rec);
      else if (f.parse === 'bmp') await bmp(R, rec);
      else if (f.parse === 'tiff') await tiffFile(R, rec, opts.name);
      else if (f.parse === 'raf') await raf(R, rec);
      else if (f.parse === 'bmff') await bmff(R, rec, opts);
      else if (f.parse === 'avi') await avi(R, rec);
      else if (f.parse === 'asf') await asf(R, rec);
      else if (rec.kind === 'video') rec.video = { container: rec.format, codec: null, tags: {} };
    } catch (err) {
      rec.errors.push(`damaged: ${(err && err.message) || err}`);
    }
    try {
      finish(rec);
    } catch {
      /* the record keeps what it has */
    }
    return rec;
  }

  // ── The date rules (plan section 2) ────────────────────────────────────
  const validDay = (y, m, d) => y >= 1800 && y < 2200 && m >= 1 && m <= 12 && d >= 1 && new Date(Date.UTC(y, m - 1, d)).getUTCDate() === d;
  const pad = (n) => String(n).padStart(2, '0');
  // "2019:05:12 14:03:22" (EXIF) or "2019-05-12T14:03:22.45+02:00" (XMP, QuickTime). The clock time is kept as written.
  function moment(s, sub) {
    if (typeof s !== 'string') return null;
    const m = /^\s*(\d{4})[:\-/](\d{2})[:\-/](\d{2})(?:(?:[ T]+)(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,](\d+))?)?)?\s*(Z|[+-]\d{2}:?\d{2})?\s*$/.exec(s);
    if (!m || !validDay(+m[1], +m[2], +m[3])) return null;
    let t = `${m[1]}-${m[2]}-${m[3]}`;
    if (m[4] != null && +m[4] < 24 && +m[5] < 60 && !(m[6] && +m[6] > 59)) {
      t += `T${pad(+m[4])}:${m[5]}:${m[6] || '00'}`;
      const frac = m[7] || (typeof sub === 'string' && /^\s*\d+\s*$/.test(sub) ? sub.trim() : '');
      if (frac && m[6]) t += `.${frac.slice(0, 6)}`;
    }
    return { t, off: offset(m[8]) };
  }
  function offset(s) {
    if (typeof s !== 'string') return null;
    if (/^\s*Z\s*$/.test(s)) return 0;
    const m = /^\s*([+-])(\d{2}):?(\d{2})\s*$/.exec(s);
    if (!m || +m[2] > 14 || +m[3] > 59) return null;
    return (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]);
  }
  function nameDate(name) {
    const base = String(name || '').split(/[\\/]/).pop();
    const m = /(?:^|[^0-9])((?:19|20)\d{2})[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?=[^0-9]|$)/.exec(base);
    return m && validDay(+m[1], +m[2], +m[3]) ? `${m[1]}-${m[2]}-${m[3]}` : null;
  }
  // { taken, takenOff (minutes, when the file says), takenFrom, takenSure, takenRaw, nameDate, scanned }.
  // Never EXIF DateTime (0x0132, the last save), never DateTimeDigitized (a scan's date: `scanned`), never
  // the file's own dates. A date in the file name is only `nameDate`.
  function taken(rec, opts = {}) {
    const out = { taken: null, takenOff: null, takenFrom: null, takenSure: false, takenRaw: null, nameDate: nameDate(opts.name), scanned: null };
    if (!rec) return out;
    const ex = (rec.exif && rec.exif.exif) || {};
    const dig = moment(ex.DateTimeDigitized, ex.SubSecTimeDigitized);
    if (dig) out.scanned = dig.t;
    const set = (m, from, sure, raw, off) => Object.assign(out, { taken: m.t, takenOff: off !== undefined ? off : m.off, takenFrom: from, takenSure: sure, takenRaw: raw });
    if (rec.kind === 'photo') {
      const o = moment(ex.DateTimeOriginal, ex.SubSecTimeOriginal);
      if (o) return set(o, 'exif', true, ex.DateTimeOriginal, offset(ex.OffsetTimeOriginal));
      for (const n of ['exif:DateTimeOriginal', 'photoshop:DateCreated']) {
        const raw = xmpGet(rec.xmp, n);
        const x = moment(raw);
        if (x) return set(x, 'xmp', true, raw);
      }
    } else if (rec.kind === 'video' && rec.video) {
      const raw = rec.video.appleDate;
      const a = moment(typeof raw === 'string' ? raw : null);
      if (a) return set(a, 'qt-apple', true, raw);
      const c = moment(rec.video.created);
      if (c) return set(c, 'qt', false, rec.video.created, null); // may be the day it was exported: not sure
    }
    return out;
  }

  // ── What today's version does with it (plan section 1's table) ─────────
  const SHOWS = new Set(['jpeg', 'png', 'gif', 'webp', 'avif', 'bmp', 'ico', 'jxl']);
  const LATER_PHOTO = { heic: 'HEIC photo', tiff: 'TIFF picture', cr2: 'RAW photo', cr3: 'RAW photo', nef: 'RAW photo', arw: 'RAW photo', dng: 'RAW photo', orf: 'RAW photo', rw2: 'RAW photo', pef: 'RAW photo', raf: 'RAW photo', srw: 'RAW photo', tga: 'TGA picture', pcx: 'PCX picture', pnm: 'PNM picture', jp2: 'JPEG 2000 picture' };
  const PLAYS = new Set(['avc1', 'avc3', 'hvc1', 'hev1', 'vp08', 'vp09', 'av01', 'dvh1', 'dvhe']);
  function videoCodecName(c) {
    if (!c) return null;
    if (/^(jpeg|mjpa|mjpb|avdj|dmb1|mjpg)$/i.test(c)) return 'MJPEG video';
    if (/^(mp4v|xvid|divx|dx50|fmp4|m4s2|3iv2|dx40|div3)$/i.test(c)) return 'MPEG-4 video';
    if (/^(s263|h263|u263)$/i.test(c)) return 'H.263 video';
    if (/^(mp1v|mp2v|m1v |m2v1|mpg1|mpg2|mpeg|xdv.|hdv.|mx[345][np])$/i.test(c)) return 'MPEG-1/2 video';
    if (/^ap(cn|ch|cs|co|4h|4x)$/.test(c)) return 'ProRes video';
    if (/^(dvc |dvcp|dvpp|dv5n|dv5p|dvh5|dvh6|dvhp|dvhq|dvsd)$/i.test(c)) return 'DV video';
    if (/^(h264|x264|avc1)$/i.test(c)) return 'H.264 video in an AVI';
    if (/^(wmv\d|wvc1)$/i.test(c)) return 'WMV video';
    return 'video in another format';
  }
  const CONTAINER_LATER = { avi: null, wmv: 'WMV video', mpeg: 'MPEG-1/2 video', 'mpeg-ts': 'MTS/M2TS video', mkv: 'MKV video', flv: 'FLV video', ogv: 'OGV video', dv: 'DV video' };
  // { status: 'import' | 'waiting' | 'not', reason }: what 2.14.0 does with the file (section 1's table).
  function importAs(rec) {
    if (!rec || rec.errors.includes('empty')) return { status: 'not', reason: 'empty file' };
    if (rec.need.length) return { status: 'unknown', reason: 'needs more of the file' };
    if (rec.kind === 'photo') {
      if (SHOWS.has(rec.format)) return { status: 'import', reason: null };
      return { status: 'waiting', reason: LATER_PHOTO[rec.format] || 'picture in another format' };
    }
    if (rec.kind === 'video') {
      const v = rec.video || {};
      if (rec.format === 'webm') return { status: 'import', reason: null };
      if (rec.format in CONTAINER_LATER) return { status: 'waiting', reason: CONTAINER_LATER[rec.format] || (rec.format === 'avi' ? `${videoCodecName(v.codec) || 'video'} (AVI)` : 'video in another format') };
      if (!v.codec) return v.audioCodec ? { status: 'not', reason: 'sound only' } : { status: 'not', reason: 'damaged video (no picture found)' };
      if (PLAYS.has(v.codec)) return { status: 'import', reason: null };
      return { status: 'waiting', reason: videoCodecName(v.codec) };
    }
    if (rec.kind === 'audio') return { status: 'not', reason: 'sound only' };
    if (rec.kind === 'document') return { status: 'not', reason: 'document' };
    if (rec.format === 'psd') return { status: 'not', reason: 'Photoshop file' };
    if (rec.format === 'appledouble') return { status: 'not', reason: 'Mac system file' };
    return { status: 'not', reason: 'not a photo or video' };
  }

  const api = { HEAD, read, taken, nameDate, importAs, sniff, iso6709, moment, TAGS: { ifd0: T_IFD0, exif: T_EXIF, gps: T_GPS, interop: T_INTEROP } };
  if (typeof window !== 'undefined') window.LLMediaMeta = api;
  if (typeof module === 'object' && module.exports) module.exports = api; // Node reads it too (lib/scan.cjs, the tests)
})();
