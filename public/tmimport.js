/*
 * AllMyLife: the Tumblr backup reader (window.LLTumblr).
 *
 * Turns an unzipped "Export" of a Tumblr blog into the same records as the Facebook reader
 * (fbimport.js, see docs/plans/facebook-import-spec.md, section 2.3), so the import engine
 * (import.js) and the import screen work on it too. It never touches the page, S, or the network,
 * and never opens a picture or video: the engine reads the files' first bytes itself.
 *
 *   LLTumblr.CATEGORIES          [{ key, label, hint, default }], in display order
 *   LLTumblr.read(source, opts)  → Promise<ReadResult>; never throws for a bad backup (only when cancelled)
 *   LLTumblr.parseTime(text)     → { time, day } | null: a post's date, as Tumblr writes it (for tests)
 *   opts: { onProgress({ done, total }), signal }
 *
 * What is read (everything else, such as messages and comments, is never opened):
 *   posts.zip, inside the backup: html/<post id>.html, one page per post, and
 *     html/submissions/<id>.html, what others sent you. An unzipped posts.zip is read the same way.
 *     Pages in any other folder there (drafts, private posts…) are a kind of their own, off unless ticked;
 *     messages, which older backups kept beside the posts, are never read as posts.
 *   media/: the posts' photos and videos, named "<post id>_<n>.<ext>". A file no post uses (Tumblr puts
 *     pictures from messages there too) is left alone.
 *
 * Times are kept as Tumblr wrote them ("October 6th, 2013 9:20pm"): the backup doesn't say their time zone.
 * Every picture belongs to its post (postOnly). Everything in a page is untrusted: it goes through
 * DOMParser, whose document runs nothing and loads nothing, and only words and addresses come out.
 */
'use strict';
(() => {
  const CATEGORIES = Object.freeze([
    Object.freeze({ key: 'posts', label: 'Your posts', hint: 'What you posted, with its photos, videos and tags', default: true }),
    Object.freeze({ key: 'question', label: 'Sent to you', hint: 'Questions people asked you and posts they submitted, which you didn’t publish', default: false }),
    Object.freeze({ key: 'reblog', label: 'Reblogs', hint: 'Other people’s posts you reblogged, with anything you added', default: false }),
    Object.freeze({ key: 'apart', label: 'Not published', hint: 'Drafts, queued, private and other posts Tumblr keeps apart in the backup', default: false }),
  ]);
  const MAX_PAGE = 8 * 1024 * 1024; // one post's page, unzipped: far more than any real one
  const MAX_LIST = 256 * 1024 * 1024; // the zip's own list of its files: over a million posts
  const AT_ONCE = 8; // pages unzipped side by side
  const MAX_TEXT = 70000; // the words one post keeps (postRecord, import.js)

  const pad = (n) => String(n).padStart(2, '0');
  function tidy(s) {
    return String(s == null ? '' : s)
      .replace(/\r\n?/g, '\n')
      .replace(/\u00a0/g, ' ')
      .split('\n').map((line) => line.replace(/[ \t]+/g, ' ').trim()).join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .normalize('NFC');
  }

  // ═══════════════════════════════════════════════════════════ dates
  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  // "October 6th, 2013 9:20pm"
  function parseTime(text) {
    const m = /^([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4}),? (\d{1,2}):(\d\d)(?::(\d\d))? ?([ap])\.?m\.?$/i.exec(String(text == null ? '' : text).replace(/\s+/g, ' ').trim());
    if (!m) return null;
    const mo = MONTHS.findIndex((x) => x === m[1].toLowerCase() || x.slice(0, 3) === m[1].toLowerCase()) + 1;
    const [d, y, h, mi, s] = [+m[2], +m[3], +m[4], +m[5], +(m[6] || 0)];
    if (!mo || y < 1990 || y > 2200 || d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate() || h < 1 || h > 12 || mi > 59 || s > 59) return null;
    const day = `${y}-${pad(mo)}-${pad(d)}`;
    return { time: `${day}T${pad((h % 12) + (/p/i.test(m[7]) ? 12 : 0))}:${pad(mi)}:${pad(s)}`, day };
  }

  // ═══════════════════════════════════════════════════════════ the backup's files
  const pathParts = (p) => String(p == null ? '' : p).replace(/\\/g, '/').split('/').filter((x) => x && x !== '.');
  // "html/<id>.html" or "html/<folder>/<id>.html" → { id, folder }; anything else → null, and so are
  // messages ("html/messages/…" or "messages/html/…").
  function pageOf(path) {
    const parts = pathParts(path).map((x) => x.toLowerCase());
    const m = /^(\d{1,25})\.html?$/.exec(parts[parts.length - 1] || '');
    const at = parts.length - (parts[parts.length - 2] === 'html' ? 2 : 3);
    if (!m || parts[at] !== 'html') return null;
    const folder = at === parts.length - 3 ? parts[at + 1] : '';
    if (/message|conversation|chat|inbox/.test(folder) || /^(messages?|messaging|conversations?|chats?|inbox)$/.test(parts[at - 1] || '')) return null;
    return { id: m[1], folder };
  }
  const extOf = (name) => (/\.([a-z0-9]{2,5})$/i.exec(name) || [])[1]?.toLowerCase() || '';
  const typeOf = (name) => {
    const x = extOf(name);
    if (/^(mp4|m4v|mov|webm)$/.test(x)) return 'video';
    if (/^(mp3|m4a|aac|wav|ogg|oga|flac)$/.test(x)) return 'audio';
    return /^(jpe?g|png|pnj|gif|gifv|webp|avif|heic|bmp)$/.test(x) ? 'photo' : '';
  };
  // The backup a page or picture belongs to, when one folder holds several: the path up to html/, posts/ or media/.
  const rootOf = (path) => {
    const parts = pathParts(path);
    let n = parts.length - 1;
    const at = parts.map((x) => x.toLowerCase()).lastIndexOf('html', n);
    if (at >= 0 && at >= n - 2) n = at;
    else if ((parts[n - 1] || '').toLowerCase() === 'media') n--;
    if ((parts[n - 1] || '').toLowerCase() === 'posts') n--;
    return parts.slice(0, n).join('/');
  };
  // A number for a file's name that a post's key can't hold (Arabic letters, or a very long one): the same in every backup.
  // (cyrb53: 53 bits, far more than the few files of one post need.)
  const nameNumber = (name) => {
    let [a, b] = [0xdeadbeef, 0x41c6ce57];
    for (const ch of name.normalize('NFC')) {
      a = Math.imul(a ^ ch.codePointAt(0), 2654435761);
      b = Math.imul(b ^ ch.codePointAt(0), 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return `n${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
  };
  // Words in pieces no longer than a post keeps, cut at the end of a line, or of a word, where there is one.
  function pieces(text) {
    const out = [];
    let rest = text;
    while (rest.length > MAX_TEXT) {
      const least = MAX_TEXT / 2;
      let at = rest.lastIndexOf('\n', MAX_TEXT);
      if (at < least) at = rest.lastIndexOf(' ', MAX_TEXT);
      if (at < least) at = /[\ud800-\udbff]/.test(rest[MAX_TEXT - 1]) ? MAX_TEXT - 1 : MAX_TEXT; // never through one letter
      out.push(rest.slice(0, at).trimEnd());
      rest = rest.slice(at).trimStart();
    }
    return [...out, rest];
  }
  const ownName = (name, id) => name.startsWith(id) && /^[_.]/.test(name.slice(id.length));
  // The files in media/, by backup and name, and by the post whose id starts the name ("<id>_<n>.jpg").
  // find(root, name, id): that backup's own file; another's only when its name carries the post's id.
  // of(root, id): the names of a post's files in its own backup, or in another when its own has none
  // (one download saved in parts); never both, as an older copy's extra picture may be one taken off since.
  function indexMedia(listing) {
    const byName = new Map();
    const byPost = new Map();
    const put = (k, x) => (byPost.has(k) ? byPost.get(k).push(x) : byPost.set(k, [x]));
    for (const it of listing) {
      const parts = pathParts(it.path);
      const name = (parts[parts.length - 1] || '').toLowerCase();
      if ((parts[parts.length - 2] || '').toLowerCase() !== 'media' || !typeOf(name)) continue;
      const root = rootOf(it.path);
      const at = { path: it.path, size: Number(it.size) || 0 };
      if (byName.has(`${root}/${name}`)) continue;
      byName.set(`${root}/${name}`, at);
      const m = /^(\d{1,25})(?:_(\d{1,6}))?\.[a-z0-9]+$/.exec(name);
      if (!m) continue;
      put(`${root}/${m[1]}`, { name, n: +(m[2] || 0) });
      if (byName.has(`*/${name}`)) continue;
      byName.set(`*/${name}`, at);
      put(`*/${m[1]}`, { name, n: +(m[2] || 0) });
    }
    for (const list of byPost.values()) list.sort((a, b) => a.n - b.n || (a.name < b.name ? -1 : 1));
    const find = (root, name, id) => byName.get(`${root}/${name}`) || (ownName(name, id) && byName.get(`*/${name}`)) || null;
    const of = (root, id) => (byPost.get(`${root}/${id}`) || byPost.get(`*/${id}`) || []).map((x) => x.name);
    return { find, of };
  }

  const CRC = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  // The post pages inside a posts.zip, as [{ id, folder, text() }]. Reads the zip's own list at its end,
  // then each page when asked. Throws when the zip is damaged.
  async function zipPages(blob) {
    const view = async (a, b) => new DataView(await blob.slice(a, b).arrayBuffer());
    const from = Math.max(0, blob.size - 65557); // the end record and the longest comment after it
    const tail = await view(from, blob.size);
    let e = tail.byteLength - 22;
    while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('not a whole zip');
    let count = tail.getUint16(e + 10, true);
    let size = tail.getUint32(e + 12, true);
    let at = tail.getUint32(e + 16, true);
    // A blog of 65,535 posts or more, or a zip past 4 GB: the real numbers are in the ZIP64 record.
    if ((count === 0xffff || size === 0xffffffff || at === 0xffffffff) && e >= 20 && tail.getUint32(e - 20, true) === 0x07064b50) {
      const z = Number(tail.getBigUint64(e - 12, true));
      const r = await view(z, z + 56);
      if (r.byteLength < 56 || r.getUint32(0, true) !== 0x06064b50) throw new Error('not a whole zip');
      count = Number(r.getBigUint64(32, true));
      size = Number(r.getBigUint64(40, true));
      at = Number(r.getBigUint64(48, true));
    }
    if (at + size > blob.size || size > MAX_LIST) throw new Error('not a whole zip');
    const cd = await view(at, at + size);
    const dec = new TextDecoder();
    const pages = [];
    let p = 0;
    for (let i = 0; i < count; i++) {
      if (p + 46 > cd.byteLength || cd.getUint32(p, true) !== 0x02014b50) throw new Error('not a whole zip');
      const nlen = cd.getUint16(p + 28, true);
      const xlen = cd.getUint16(p + 30, true);
      const f = { method: cd.getUint16(p + 10, true), locked: !!(cd.getUint16(p + 8, true) & 1), crc: cd.getUint32(p + 16, true), csize: cd.getUint32(p + 20, true), usize: cd.getUint32(p + 24, true), lho: cd.getUint32(p + 42, true) };
      const x0 = p + 46 + nlen;
      if (x0 + xlen > cd.byteLength) throw new Error('not a whole zip');
      for (let q = x0; q + 4 <= x0 + xlen; q += 4 + cd.getUint16(q + 2, true)) {
        if (cd.getUint16(q, true) !== 1) continue;
        let r = q + 4;
        const stop = Math.min(r + cd.getUint16(q + 2, true), x0 + xlen);
        for (const k of ['usize', 'csize', 'lho']) {
          if (f[k] !== 0xffffffff || r + 8 > stop) continue;
          f[k] = Number(cd.getBigUint64(r, true));
          r += 8;
        }
        break;
      }
      f.name = new Uint8Array(cd.buffer, p + 46, nlen);
      const page = pageOf(dec.decode(f.name));
      if (page) pages.push({ ...page, text: () => zipText(blob, f) });
      p = x0 + xlen + cd.getUint16(p + 32, true);
    }
    if (p !== cd.byteLength) throw new Error('not a whole zip'); // more files than it says it has
    return pages;
  }
  async function zipText(blob, f) {
    if (f.locked || (f.method !== 0 && f.method !== 8) || f.usize > MAX_PAGE || f.csize > MAX_PAGE) throw new Error('a page that can’t be read');
    const h = new DataView(await blob.slice(f.lho, f.lho + 30).arrayBuffer());
    if (h.byteLength < 30 || h.getUint32(0, true) !== 0x04034b50) throw new Error('not a whole zip');
    // The name is written twice, and a page's name is its post's number: both must say the same.
    const nlen = h.getUint16(26, true);
    const name = new Uint8Array(await blob.slice(f.lho + 30, f.lho + 30 + nlen).arrayBuffer());
    if (name.length !== f.name.length || name.some((x, i) => x !== f.name[i])) throw new Error('not a whole zip');
    const at = f.lho + 30 + nlen + h.getUint16(28, true);
    const raw = blob.slice(at, at + f.csize);
    if (raw.size !== f.csize) throw new Error('not a whole zip');
    // Stops at the limit whatever size the zip claims.
    const reader = (f.method === 0 ? raw.stream() : raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).getReader();
    let sum = 0xffffffff;
    const parts = [];
    let n = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.length;
      if (n > MAX_PAGE) {
        await reader.cancel().catch(() => {});
        throw new Error('a page that can’t be read');
      }
      for (let i = 0; i < value.length; i++) sum = CRC[(sum ^ value[i]) & 255] ^ (sum >>> 8);
      parts.push(value);
    }
    if (n !== f.usize || (sum ^ 0xffffffff) >>> 0 !== f.crc) throw new Error('not a whole zip');
    return new Blob(parts).text();
  }

  // ═══════════════════════════════════════════════════════════ one post
  const parse = (html) => new DOMParser().parseFromString(html, 'text/html');
  const baseName = (u) => {
    const last = String(u || '').split(/[?#]/)[0].split('/').pop() || '';
    try {
      return decodeURIComponent(last).toLowerCase();
    } catch {
      return last.toLowerCase();
    }
  };
  // An address in the backup's own media folder ("../../media/123_0.jpg"), or a web one.
  const isLocal = (u) => !!u && !/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(u);
  // A real web address, without the wrappers Tumblr puts around links it sends you through; '' for others.
  function webUrl(u) {
    let v = String(u || '').trim();
    if (/^\/\//.test(v)) v = `https:${v}`;
    if (!/^https?:\/\//i.test(v)) return '';
    try {
      const x = new URL(v);
      let to = '';
      if (x.hostname === 't.umblr.com' && x.pathname === '/redirect') to = x.searchParams.get('z') || '';
      else if (x.hostname === 'href.li') to = x.search.slice(1);
      if (/^https?:\/\//i.test(to)) return new URL(to).href;
      return x.href;
    } catch {
      return '';
    }
  }
  // A player on the page → the page it plays from.
  function playerUrl(src) {
    const u = webUrl(src);
    if (!u) return '';
    const x = new URL(u);
    const host = x.hostname.replace(/^www\./, '');
    const id = (/^\/(?:embed|v)\/([A-Za-z0-9_-]{6,20})$/.exec(x.pathname) || [])[1];
    if (id && /^(youtube|youtube-nocookie)\.com$/.test(host)) return `https://www.youtube.com/watch?v=${id}`;
    const vim = host === 'player.vimeo.com' && (/^\/video\/(\d+)/.exec(x.pathname) || [])[1];
    return vim ? `https://vimeo.com/${vim}` : u;
  }
  const BLOCKS = new Set(['DIV', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'BLOCKQUOTE', 'FIGURE', 'FIGCAPTION', 'SECTION', 'ARTICLE', 'TABLE', 'HR', 'DL']);
  const SILENT = new Set(['VIDEO', 'AUDIO', 'IMG', 'IFRAME', 'SCRIPT', 'STYLE', 'OBJECT', 'EMBED', 'SVG', 'TEMPLATE', 'NOSCRIPT']);
  // The words of a page's element, with its line breaks. pre: spaces and breaks as written.
  function inline(node, pre = false) {
    if (node.nodeType === 3) return pre ? node.nodeValue : node.nodeValue.replace(/[ \t\r\n]+/g, ' ');
    if (node.nodeType !== 1) return '';
    const tag = node.tagName.toUpperCase();
    if (tag === 'BR') return '\n';
    if (SILENT.has(tag)) return '';
    const isPre = pre || tag === 'PRE';
    let out = '';
    let n = Math.max(1, Math.trunc(Number(node.getAttribute('start'))) || 1);
    for (const c of node.childNodes) {
      if (c.nodeType === 1 && c.tagName === 'LI') out += `\n${tag === 'OL' ? `${n++}.` : '•'} ${tidy(inline(c, isPre)).replace(/\n{2,}/g, '\n')}`;
      else out += inline(c, isPre);
    }
    if (tag === 'A') {
      // A label that is only the address, cut short, becomes the whole address.
      const to = webUrl(node.getAttribute('href'));
      const label = tidy(out);
      if (to && /…$|\.\.\.$/.test(label) && to.replace(/^https?:\/\/(www\.)?/, '').startsWith(label.replace(/^https?:\/\/(www\.)?/, '').replace(/(…|\.\.\.)$/, ''))) return to;
    }
    if (tag === 'TR') return `\n${out}`;
    if (tag === 'TD' || tag === 'TH') return `${out} `;
    return BLOCKS.has(tag) || tag === 'PRE' ? `\n\n${out}\n\n` : out;
  }
  // Tumblr escapes a quote's words, a question and the asker's name twice: the page's text still holds
  // "&lsquo;" and "<a href=…>". Read once more, only when it does, so an ordinary "<" is never lost.
  const TWICE = /&(#\d+|#x[0-9a-f]+|[a-z][a-z0-9]{1,30});|<\/?(a|b|i|u|br|p|em|strong|span|div|small|strike|blockquote|ul|ol|li)\b[^<>]*>/i;
  function readTwice(node) {
    const s = node.nodeValue;
    if (!TWICE.test(s)) return;
    const box = node.ownerDocument.createElement('span');
    // The parser drops the spaces at both ends: they stand between this and its neighbours.
    box.append(/^\s/.test(s) ? ' ' : '', ...parse(s).body.childNodes, /\s$/.test(s) ? ' ' : '');
    node.replaceWith(box);
  }

  // Is this link the name a quote is under (<p><a>blog</a>:</p><blockquote>…)?
  function namesQuote(a) {
    const blank = (n) => (n.nodeType === 3 ? /^[\s:]*$/.test(n.nodeValue) : n.nodeType !== 1 || n.nodeName === 'BR');
    for (let n = a; n.nodeName !== 'BODY' && n.nodeName !== 'BLOCKQUOTE'; n = n.parentNode) {
      let next = n.nextSibling;
      while (next && blank(next)) next = next.nextSibling;
      if (next) return next.nodeName === 'BLOCKQUOTE';
      let prev = n.previousSibling;
      while (prev && blank(prev)) prev = prev.previousSibling;
      if (prev || !n.parentNode) return false;
    }
    return false;
  }

  function readPage(html, folder) {
    const doc = parse(html);
    const body = doc.body;
    // Tumblr's own footer is the last thing on the page: one inside a post's words is only words.
    const foot = [...body.querySelectorAll('#footer')].pop() || body;
    const stamp = [...foot.querySelectorAll('#timestamp')].pop();
    if (!stamp) return { dated: '' };
    const dated = tidy(stamp.textContent);
    const tagEls = [...foot.querySelectorAll('.tag')];
    const tags = tagEls.map((t) => tidy(t.textContent).replace(/\s+/g, ' ')).filter(Boolean);
    for (const x of foot === body ? [stamp, ...tagEls] : [foot]) x.remove();

    // A page is [title] [words, or a quote's or question's bare text] [caption].
    const caption = [...body.children].find((x) => x.classList.contains('caption')) || null;
    // A question starts with its asker's name in bold; a quote (it has "— source" under it) can have bold words too.
    const first = [...body.childNodes].find((n) => n.nodeType === 1 || (n.nodeType === 3 && n.nodeValue.trim()));
    const asker = first && first.nodeName === 'STRONG' && /:\s*$/.test(first.textContent) && !(caption && /^\s*—/.test(caption.textContent)) ? first : null;
    const bareNodes = [...body.childNodes].filter((n) => n.nodeType === 3);
    const bare = bareNodes.some((n) => n.nodeValue.trim());
    bareNodes.forEach(readTwice);
    if (asker) [...asker.childNodes].filter((n) => n.nodeType === 3).forEach(readTwice);

    // Pictures, videos and sounds in the order they are shown; and the addresses worth keeping as links.
    const files = [];
    const links = [];
    const long = []; // an address longer than a memory's link can be stays in the words
    const link = (url, label = '') => {
      const to = url.length > 2048 ? long : links;
      if (url && !to.some((l) => l.url === url)) to.push({ url, label: tidy(label).replace(/\s+/g, ' ').slice(0, 300) });
    };
    // The blogs a reblog quotes: each is named right before its words. A name anywhere else is a mention.
    const quoted = [...body.querySelectorAll('a.tumblr_blog')].filter(namesQuote);
    let remote = 0;
    const alts = new Map(); // a picture's description, when its writer gave it one
    const file = (src, type, alt = '') => {
      const u = String(src || '').trim();
      if (!u || /^data:/i.test(u)) return;
      const name = baseName(u);
      // The media folder's address is often wrong in Tumblr's pages, so only the file's name counts.
      if (isLocal(u)) {
        if (typeOf(name) && !files.includes(name)) files.push(name);
        if (tidy(alt) && !/^(image|photo|picture|img)$/i.test(tidy(alt)) && !typeOf(tidy(alt))) alts.set(name, tidy(alt).slice(0, 2000));
        return;
      }
      // A picture that was never in Tumblr's own keeping: it stays a link, as nothing is ever fetched.
      remote++;
      link(webUrl(u), type);
    };
    for (const el of body.querySelectorAll('img, video, audio, source, iframe, a[href]')) {
      const tag = el.tagName;
      if (asker && asker.contains(el)) continue;
      if (tag === 'IMG') file(el.getAttribute('src'), 'Picture on the web', el.getAttribute('alt') || '');
      else if (tag === 'IFRAME') link(playerUrl(el.getAttribute('src')), el.getAttribute('title') || '');
      else if (tag === 'A') {
        const href = el.getAttribute('href');
        if (quoted.includes(el)) continue;
        if (isLocal(href)) typeOf(baseName(href)) && /(^|\/)media\//i.test(href) && file(href);
        else {
          const label = tidy(inline(el));
          link(webUrl(href), /^https?:|(…|\.\.\.)$/i.test(label) ? '' : label);
        }
      } else file(el.getAttribute('src'), tag === 'AUDIO' || (el.parentElement && el.parentElement.tagName === 'AUDIO') ? 'Sound on the web' : 'Video on the web');
    }

    let words = '';
    let lead = '';
    if (asker) {
      const who = tidy(asker.textContent).replace(/\s+/g, ' ').replace(/\s*:$/, '');
      lead = `${who || 'Someone'} asked: `;
    }
    for (const n of body.childNodes) {
      if (n !== asker && n !== caption) words += inline(n);
    }
    words = tidy(words);
    let under = caption ? tidy(inline(caption)) : '';
    // A quote: bare words, with "— where it is from" under them (only the dash when that is unknown).
    if (!asker && bare && /^—/.test(under)) {
      if (!/^[“"«‘']/.test(words)) words = `“${words}”`;
      under = tidy(under.replace(/^—\s*/, ''));
      if (under) under = `— ${under}`;
    }
    const said = tidy(`${lead}${asker ? words.trimStart() : words}\n\n${under}`);
    const by = quoted[0];
    const name = by ? tidy(by.textContent).replace(/^@/, '').replace(/\s+/g, ' ').slice(0, 60) : '';
    const from = by ? webUrl(by.getAttribute('href')) : '';
    if (from) (from.length > 2048 ? long : links).unshift({ url: from, label: name ? `The post on ${name}’s blog` : 'The post you reblogged' });
    // A memory's post keeps ten links: the rest stay in its words.
    const more = [...links.splice(10), ...long].map((l) => (l.label ? `${l.label}: ${l.url}` : l.url)).join('\n');
    const text = tidy(`${said}\n\n${more}\n\n${tags.map((t) => `#${t.replace(/^#/, '')}`).join(' ')}`);
    return {
      dated, text, links, files, alts, remote,
      cat: folder === 'submissions' ? 'question' : folder ? 'apart' : by ? 'reblog' : 'posts',
      title: by ? (name ? `Reblogged from @${name}` : 'Reblogged') : '',
    };
  }

  // ═══════════════════════════════════════════════════════════ read
  async function read(source, opts) {
    const o = opts || {};
    const report = { pages: [], zone: '', merged: 0, missingFiles: 0, notInBackup: 0, undated: 0, warnings: [] };
    const answer = (problem, records) => ({ ok: !problem, problem, format: 'html', posts: [], media: [], albums: [], ...records, report });
    const stopIfCancelled = () => {
      if (!o.signal || !o.signal.aborted) return;
      const e = new Error('The import was cancelled');
      e.name = 'AbortError';
      e.aborted = true;
      throw e;
    };
    const progress = (done, total) => {
      try {
        if (typeof o.onProgress === 'function') o.onProgress({ done, total });
      } catch {
        // a screen's mistake must not stop the read
      }
    };
    try {
      stopIfCancelled();
      const got = await source.list();
      const listing = (Array.isArray(got) ? got : []).filter((it) => it && typeof it.path === 'string');
      stopIfCancelled();
      const looseText = async (path) => {
        const blob = await source.file(path);
        if (!blob || blob.size > MAX_PAGE) throw new Error('a page that can’t be read');
        const t = await blob.text();
        // Nothing vouches for a page outside its zip but its own end: half a page isn't one.
        if (!/<\/html>\s*$/i.test(t)) throw new Error('a page cut short');
        return t;
      };
      let found = [];
      let damaged = false;
      let unread = 0;
      for (const it of listing) {
        if (!/^posts[ _-]?(\d+|\(\d+\))?\.zip$/i.test(pathParts(it.path).pop() || '')) continue;
        try {
          const blob = await source.file(it.path);
          if (!blob) throw new Error('that file is no longer there');
          const root = rootOf(it.path);
          for (const f of await zipPages(blob)) found.push({ ...f, root });
        } catch {
          damaged = true;
        }
        stopIfCancelled();
      }
      // After the zips' pages: a copy unzipped beside its zip is only used when the zip's can't be.
      for (const it of listing) {
        const f = pageOf(it.path);
        if (f) found.push({ ...f, root: rootOf(it.path), text: () => looseText(it.path) });
      }
      // Pages in a folder called "html" could be anyone's: Tumblr's end with the post's time. (Older
      // backups kept messages, which have none, beside the posts, so every page may be tried.)
      let tumblr = false;
      let torn = 0;
      for (const f of found) {
        const t = await f.text().catch(() => null);
        if (t == null) torn++;
        else if (/id=["']timestamp["']/.test(t)) {
          tumblr = true;
          break;
        }
        stopIfCancelled();
      }
      if (!tumblr) {
        if (torn) damaged = true;
        found = [];
      }
      // A zip called posts.zip says Tumblr only beside Tumblr's media folder.
      if (!found.length) return answer(damaged && listing.some((it) => pathParts(it.path).slice(-2)[0]?.toLowerCase() === 'media') ? 'unreadable' : 'no-backup');
      if (damaged) return answer('unreadable');

      // The same post twice (posts.zip and its unzipped folder, or two downloads) comes in once: the
      // first copy that can be read and has a date.
      const pages = [];
      const seen = new Map();
      for (const f of found) {
        const had = seen.get(f.id);
        if (had) {
          report.merged++;
          had.copies.push(f);
        } else {
          const one = { ...f, copies: [f] };
          seen.set(f.id, one);
          pages.push(one);
        }
      }
      const readBest = async (one) => {
        let best = null;
        for (const f of one.copies) {
          const t = await f.text().catch(() => null);
          if (t == null) continue;
          const p = { ...readPage(t, f.folder), root: f.root };
          p.when = p.dated ? parseTime(p.dated) : null;
          if (p.when) return p;
          best = best || p;
        }
        return best;
      };
      const { find, of } = indexMedia(listing);
      const page = { path: 'posts', kind: 'posts', entries: pages.length, dated: 0, fastPath: true };
      report.pages.push(page);
      const posts = [];
      const items = [];
      const byKey = new Map();
      let badDates = 0;
      let sounds = 0;
      progress(0, pages.length);
      for (let i = 0; i < pages.length; i += AT_ONCE) {
        stopIfCancelled();
        const some = pages.slice(i, i + AT_ONCE);
        const read8 = await Promise.all(some.map(readBest));
        for (const [k, f] of some.entries()) {
          const p = read8[k];
          if (!p) {
            unread++;
            continue;
          }
          const when = p.when;
          if (!when) {
            report.undated++;
            if (p.dated) badDates++; // a date is there, but not one this reader knows
            continue;
          }
          page.dated++;
          // The files the page shows, then any other in media/ that carries this post's id.
          const names = [...p.files, ...of(p.root, f.id).filter((n) => !p.files.includes(n))];
          const keys = [];
          for (const name of names) {
            const type = typeOf(name);
            if (type === 'audio') {
              sounds++;
              continue;
            }
            // A name without the post's number ("logo.png") says nothing outside this post.
            const plain = /^[a-z0-9._-]{1,60}$/.test(name);
            const key = plain && ownName(name, f.id) ? `tm-${name}` : `tm-${f.id}-${plain ? name : nameNumber(name)}`;
            if (!byKey.has(key)) {
              const at = find(p.root, name, f.id);
              if (!at) report.missingFiles++;
              // byPlace: what its key began with until 3.0.0 was finished, before its place in the post (plan, import.js).
              const item = { key, ...(plain ? {} : { byPlace: `tm-${f.id}-` }), type, path: at ? at.path : '', size: at ? at.size : 0, time: when.time, day: when.day, taken: null, album: { key: '', name: '', kind: 'none' }, caption: p.alts.get(name) || '', story: false, postKey: `tb-${f.id}`, postOnly: true };
              byKey.set(key, item);
              items.push(item);
            }
            if (!keys.includes(key)) keys.push(key);
          }
          report.notInBackup += p.remote;
          // Longer than a post keeps: the rest comes in as posts of its own, of the same moment.
          const [text, ...rest] = pieces(p.text);
          posts.push({ key: `tb-${f.id}`, time: when.time, day: when.day, cat: p.text || keys.length || p.links.length ? p.cat : 'empty', by: 'layout', title: p.title, text, links: p.links, media: keys, place: null, item: '', with: '', event: null, edited: null, url: '' });
          rest.forEach((more, n) => posts.push({ key: `tb-${f.id}-part${String(n + 2).padStart(3, '0')}`, time: when.time, day: when.day, cat: p.cat, by: 'layout', title: `Continued (${n + 2} of ${rest.length + 1})`, text: more, links: [], media: [], place: null, item: '', with: '', event: null, edited: null, url: '' }));
        }
        progress(Math.min(i + AT_ONCE, pages.length), pages.length);
        await new Promise((r) => setTimeout(r, 0)); // the window stays responsive
      }
      stopIfCancelled();
      // Half a backup is never brought in as if it were all of it.
      if (unread) return answer('unreadable');
      if (badDates > 1 && badDates > 0.05 * (page.dated + badDates)) return answer('dates');
      if (report.undated) report.warnings.push({ code: 'no-date', n: report.undated });
      if (sounds) report.warnings.push({ code: 'sounds', n: sounds });
      const byTime = (a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
      posts.sort(byTime);
      items.sort(byTime);
      return answer('', { posts, media: items });
    } catch (e) {
      if (e && e.aborted) throw e;
      return answer('unreadable');
    }
  }

  window.LLTumblr = { CATEGORIES, read, parseTime };
})();
