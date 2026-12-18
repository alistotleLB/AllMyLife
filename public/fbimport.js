/*
 * AllMyLife: the Facebook backup reader (window.LLFacebook).
 *
 * Turns a Facebook backup ("Download your information", as HTML or JSON) into plain records: posts,
 * dated photos and videos, albums, and a report of how well it could be read. It only reads. It
 * never touches the timeline, this page or the network, and it never opens a photo or video file.
 * What is kept is decided later by the import engine (import.js).
 *
 * Everything in a backup is untrusted text. Pages go through DOMParser, which gives a document
 * where no script runs and nothing loads; addresses are read with getAttribute, and only http(s)
 * links are kept. Whoever shows these records must still escape them.
 *
 * Facebook renames its CSS classes from one export to the next, so pages are read by their layout
 * (docs/plans/facebook-import-spec.md, section 2.4), never by class names.
 *
 * The parts are in this order: categories · small helpers · dates · the backup's files ·
 * HTML pages · JSON pages · sorting into categories · putting it together. The first four are
 * not about Facebook, so a reader for another service (Instagram…) can share them.
 */
(function () {
  'use strict';

  // ═══════════════════════════════════════════════════════════ categories (spec section 3)
  // In the order a screen should list them. Entries with nothing in them get 'empty', which is
  // never a choice and so is not in this list.
  const CATEGORIES = Object.freeze([
    { key: 'photos', label: 'Photos and videos you posted', hint: 'Posts with your own pictures or videos, and what you wrote with them', default: true },
    { key: 'status', label: 'Things you wrote', hint: 'Status updates: posts that are just your words', default: true },
    { key: 'link', label: 'Links you shared', hint: 'Web links, with your comment', default: true },
    { key: 'reshare', label: 'Things you shared from other people', hint: 'Their posts, photos, videos, events and "memories". The backup keeps only your comment, not the original', default: false },
    { key: 'sticker', label: 'Stickers', hint: 'Posts that are only a sticker, such as one of your avatar', default: false },
    { key: 'checkin', label: 'Check-ins', hint: 'Posts that only say where you were', default: false },
    { key: 'app', label: 'Apps, games and automatic posts', hint: 'Quiz results, "added a book", posts made by other apps', default: false },
    { key: 'review', label: 'Recommendations and reviews', hint: 'Places and Pages you recommended or reviewed', default: false },
    { key: 'wall', label: "Posts on friends' timelines", hint: "What you wrote on someone else's profile", default: false },
  ].map(Object.freeze));

  // ═══════════════════════════════════════════════════════════ small helpers
  const pad = (n) => String(n).padStart(2, '0');
  const str = (v) => (typeof v === 'string' ? v : '');
  // One line, for comparing and hashing: NFC, runs of white space → one space, trimmed.
  const norm = (s) => String(s == null ? '' : s).normalize('NFC').replace(/\s+/g, ' ').trim();
  // Text as it is kept: line breaks stay, the rest is tidied (spec 2.4, rule 5).
  // Facebook writes a tagged person or page as @[<id>:<type>:<name>], with a ':' in the name
  // written '\:'. Only the name is kept, as Facebook shows it.
  function tidy(s) {
    return String(s == null ? '' : s)
      .replace(/@\[\d+:(?:\d+:)?((?:\\.|[^\]\\\n])*)\]/g, (_, name) => name.replace(/\\(.)/g, '$1'))
      .replace(/\r\n?/g, '\n')
      .replace(/\u00a0/g, ' ')
      .split('\n').map((line) => line.trim()).join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .normalize('NFC');
  }
  // cyrb53: the well-known 53-bit string hash (seed 0). Keys are written in base 36.
  function cyrb53(text) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
    h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
    h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
  }
  const hash = (text) => cyrb53(text).toString(36);

  // ═══════════════════════════════════════════════════════════ dates
  // English exports print one form everywhere: "Mar 02, 2019 9:05:30pm". Event lines use
  // "Sep 5, 2012, 8:00 PM", which the same rule reads.
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const DATE = /^(\p{L}{3,})\.? (\d{1,2}), (\d{4}),? (\d{1,2}):(\d{2})(?::(\d{2}))? ?([ap])\.?m\.?$/iu;
  const DATE_INSIDE = /\p{L}{3,}\.? \d{1,2}, \d{4},? \d{1,2}:\d{2}(?::\d{2})? ?[ap]\.?m\.?/iu; // the same, anywhere in a line

  // A clock time with no zone, or null when the numbers are not a real moment.
  function stamp(y, mo, d, h, mi, s) {
    if (!(y >= 1900 && y <= 2200 && mo >= 1 && mo <= 12 && d >= 1 && h >= 0 && h <= 23 && mi >= 0 && mi <= 59 && s >= 0 && s <= 59)) return null;
    if (d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null;
    const day = `${y}-${pad(mo)}-${pad(d)}`;
    return { time: `${day}T${pad(h)}:${pad(mi)}:${pad(s)}`, day };
  }
  // 12:05am is hour 0, 12:05pm is hour 12.
  const to24 = (h, ap) => (h >= 1 && h <= 12 ? (h % 12) + (ap === 'p' ? 12 : 0) : -1);

  function parseDate(text) {
    const t = String(text == null ? '' : text);
    if (t.length > 80) return null;
    const m = DATE.exec(t.replace(/\s+/g, ' ').trim());
    if (!m) return null;
    const mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1;
    return mo ? stamp(+m[3], mo, +m[2], to24(+m[4], m[7].toLowerCase()), +m[5], +(m[6] || 0)) : null;
  }
  const ENGLISH = { parse: parseDate, locale: '' };

  // Other account languages. Facebook prints month names in the account's language, so when the
  // English rule fails the date is taken apart instead: the 4-digit year, the time, an am/pm mark,
  // the number left over (the day) and the word left over (the month). Month words come from the
  // browser's own tables, so nothing is hard-coded here.
  const LOCALES = ['en', 'fr', 'de', 'es', 'it', 'pt', 'nl', 'sv', 'da', 'nb', 'fi', 'pl', 'cs', 'sk', 'hu', 'ro', 'tr', 'el', 'ru', 'uk', 'bg', 'hr', 'sr', 'sl', 'lt', 'lv', 'et', 'id', 'ms', 'vi', 'fil', 'ar', 'he', 'hi', 'th'];
  const word = (s) => String(s).normalize('NFC').toLowerCase().replace(/\./g, '').trim();
  const localeCache = new Map();
  function localeWords(locale) {
    if (localeCache.has(locale)) return localeCache.get(locale);
    const months = new Map();
    let am = '', pm = '';
    try {
      for (let m = 0; m < 12; m++) {
        const d = new Date(Date.UTC(2021, m, 15, 12));
        for (const style of ['long', 'short']) {
          // Both spellings: the month on its own, and as written inside a date (they differ in
          // Russian, Polish and others).
          const alone = new Intl.DateTimeFormat(locale, { month: style, timeZone: 'UTC' }).format(d);
          const inDate = new Intl.DateTimeFormat(locale, { day: 'numeric', month: style, timeZone: 'UTC' }).formatToParts(d).find((p) => p.type === 'month');
          for (const w of [alone, inDate && inDate.value]) if (w && word(w) && !months.has(word(w))) months.set(word(w), m + 1);
        }
      }
      const mark = (hour) => {
        const p = new Intl.DateTimeFormat(locale, { hour: 'numeric', hour12: true, timeZone: 'UTC' }).formatToParts(new Date(Date.UTC(2021, 0, 15, hour))).find((x) => x.type === 'dayPeriod');
        return p ? word(p.value) : '';
      };
      am = mark(1);
      pm = mark(13);
    } catch {
      // A browser that does not know this language just has no words for it.
    }
    const out = { locale, months, am, pm, order: '' };
    localeCache.set(locale, out);
    return out;
  }

  // The pieces of something that may be a date in any language, or null.
  function looseParts(text) {
    let t = String(text == null ? '' : text);
    if (t.length > 60) return null;
    t = t.normalize('NFC').replace(/\s+/g, ' ').trim();
    const tm = /(?<!\d)(\d{1,2}):(\d{2})(?::(\d{2}))?(?!\d)/.exec(t);
    if (!tm) return null;
    t = `${t.slice(0, tm.index)} ${t.slice(tm.index + tm[0].length)}`;
    const ym = /(?<!\d)(\d{4})(?!\d)/.exec(t);
    if (!ym) return null;
    t = `${t.slice(0, ym.index)} ${t.slice(ym.index + 4)}`;
    let ap = '';
    t = t.replace(/(?<!\p{L})([ap])(?:\.\s?)?m\.?(?!\p{L})/iu, (all, c) => {
      ap = c.toLowerCase();
      return ' ';
    });
    return {
      y: +ym[1], h: +tm[1], mi: +tm[2], s: +(tm[3] || 0), ap,
      nums: (t.match(/\d+/g) || []).map(Number),
      words: (t.match(/\p{L}[\p{L}\p{M}.]*/gu) || []).map(word).filter(Boolean),
    };
  }
  function looseDate(p, loc) {
    if (!p) return null;
    let mo = 0, ap = p.ap, other = 0;
    for (const w of p.words) {
      if (!mo && loc.months.has(w)) mo = loc.months.get(w);
      else if (w === loc.pm) ap = 'p';
      else if (w === loc.am) ap = 'a';
      else other++;
    }
    if (other > 2) return null; // a sentence that mentions a date is not a date
    let day;
    if (mo) {
      if (p.nums.length !== 1) return null;
      day = p.nums[0];
    } else if (p.nums.length === 2 && loc.order) {
      day = p.nums[loc.order === 'dm' ? 0 : 1];
      mo = p.nums[loc.order === 'dm' ? 1 : 0];
    } else return null;
    return stamp(p.y, mo, day, ap ? to24(p.h, ap) : p.h, p.mi, p.s);
  }

  // The date reader, chosen from the texts that should be dates (the entries' last lines): first
  // those of one page, then (read() does this) those of every page together. English unless under
  // 95% of them read as English; then the language in which every month word resolves; for
  // all-number dates, day or month first is settled by a value over 12. When two languages fit but
  // read a word as different months (Polish and Croatian "listopada": November and October), or
  // nothing fits, English is returned and the page fails its health check: never a month off.
  function pickDates(samples) {
    const all = samples.filter((t) => t && t.trim());
    // One entry of a page may go undated (see read()), so one odd text doesn't make a language.
    const odd = all.length - all.filter((t) => parseDate(t)).length;
    if (!all.length || odd <= Math.max(all.length >= 2 ? 1 : 0, 0.05 * all.length)) return ENGLISH;
    const parts = all.map(looseParts).filter(Boolean);
    if (!parts.length) return ENGLISH;
    const fits = LOCALES.map(localeWords).filter((l) => l.months.size && parts.every((p) => p.words.some((w) => l.months.has(w))));
    const monthOf = (l, p) => l.months.get(p.words.find((w) => l.months.has(w)));
    if (parts.some((p) => fits.some((l) => monthOf(l, p) !== monthOf(fits[0], p)))) return ENGLISH;
    let loc = fits[0];
    if (!loc) {
      const dayFirst = parts.some((p) => p.nums[0] > 12);
      const monthFirst = parts.some((p) => p.nums[1] > 12);
      if (!parts.every((p) => p.nums.length === 2) || dayFirst === monthFirst) return ENGLISH;
      loc = { locale: 'numbers', months: new Map(), am: '', pm: '', order: dayFirst ? 'dm' : 'md' };
    }
    return { parse: (t) => parseDate(t) || looseDate(looseParts(t), loc), locale: loc.locale };
  }

  // JSON exports hold Unix seconds (UTC). They become clock times in the given time zone.
  function clockIn(timeZone) {
    const make = (tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    let fmt;
    try {
      fmt = make(timeZone || undefined);
    } catch {
      fmt = make(undefined); // an unknown zone name: this computer's
    }
    return (seconds) => {
      if (typeof seconds !== 'number' && typeof seconds !== 'string') return null;
      let n = Number(seconds);
      if (!Number.isFinite(n) || n <= 0 || seconds === '') return null;
      if (n > 1e11) n /= 1000; // milliseconds
      const p = {};
      for (const x of fmt.formatToParts(new Date(n * 1000))) p[x.type] = x.value;
      return stamp(+p.year, +p.month, +p.day, +p.hour % 24, +p.minute, +p.second);
    };
  }

  // ═══════════════════════════════════════════════════════════ the backup's files
  // The person may pick the export folder, its parent (also one holding several downloaded parts)
  // or the activity folder itself. So every file is known by the end of its path, from `posts/`,
  // `stories/` or `photos_and_videos/` on, and pages and media are found through that.
  const ROOTS = ['posts', 'stories', 'photos_and_videos'];
  const NOT_OURS = ['messages', 'groups', 'events', 'pages']; // areas of a backup that are never read
  const HOME = 'your_activity_across_facebook';

  const pathParts = (path) => String(path == null ? '' : path).replace(/\\/g, '/').split('/').filter((p) => p && p !== '.');
  // `roots`: the folders (lower case, as 'a/b') that hold a page of the backup, found by indexFiles.
  // A file under one of them is known from there, so a folder above the backup that happens to be
  // called "Posts" or "Messages" changes nothing.
  function suffixOf(path, roots) {
    const parts = pathParts(path);
    const low = parts.map((p) => p.toLowerCase());
    if (roots && roots.size) {
      for (let i = 0; i < parts.length - 1; i++) if (ROOTS.includes(low[i]) && roots.has(low.slice(0, i).join('/'))) return parts.slice(i).join('/');
    }
    // Otherwise the first such folder after the activity folder (when there is one).
    const home = low.lastIndexOf(HOME);
    const at = low.findIndex((p, i) => i > home && ROOTS.includes(p));
    if (at < 0 || at === parts.length - 1) return '';
    // A folder called "posts" inside messages/ or groups/ is not the person's posts. Only the
    // folders between the activity folder and the match count.
    if (low.slice(home + 1, at).some((p) => NOT_OURS.includes(p))) return '';
    return parts.slice(at).join('/');
  }
  // Lower-case path end → { path as listed, suffix, size }. The first file listed wins.
  function indexFiles(listing) {
    const index = new Map();
    const files = (Array.isArray(listing) ? listing : []).filter((f) => f && typeof f.path === 'string');
    const roots = new Set();
    for (const f of files) {
      const low = pathParts(f.path).map((p) => p.toLowerCase());
      for (let i = 0; i < low.length - 1; i++) {
        if (ROOTS.includes(low[i]) && PAGES.some(([, rule]) => rule.test(low.slice(i).join('/')))) roots.add(low.slice(0, i).join('/'));
      }
    }
    for (const f of files) {
      const path = f.path;
      const suffix = suffixOf(path, roots);
      const key = suffix.toLowerCase();
      if (suffix && !index.has(key)) index.set(key, { path, suffix, size: Number(f.size) > 0 ? Number(f.size) : 0 });
    }
    return index;
  }
  // The file a page's `src` points at, or null when it is not in the backup.
  function findFile(index, src) {
    const tries = [String(src || '')];
    tries.push(tries[0].split(/[?#]/)[0]);
    try {
      tries.push(decodeURIComponent(tries[1]));
    } catch {
      // not percent-encoded
    }
    // A JSON address is written like JSON text, UTF-8 spelled out as Latin-1 ("Ã‰tÃ©" for "Été").
    // Only the lookup tries the repaired spelling: keys stay made from the address as written.
    tries.push(repair(tries[1]));
    for (const t of tries) {
      const hit = index.get(suffixOf(t).toLowerCase());
      if (hit) return hit;
    }
    return null;
  }
  // A file's own Facebook number ends its name (before any extension) and never repeats. Short
  // numbers could repeat, so a name without a long one gets a hash of its path instead.
  const isSticker = (src) => /(^|\/)stickers_used\//i.test(String(src || ''));
  function mediaKey(src) {
    const suffix = suffixOf(src) || String(src || '');
    const name = suffix.split(/[?#]/)[0].split('/').pop().replace(/\.(?=[a-z0-9]*[a-z])[a-z0-9]{1,5}$/i, '');
    const m = /(\d{8,})$/.exec(name);
    return m ? `fbm-${m[1]}` : `fbm-h${hash(suffix.toLowerCase())}`;
  }

  // The pages that are read (spec 2.2), in reading order. Everything else in a backup is ignored.
  const PAGES = [
    ['posts', /^posts\/your_posts__check_ins__photos_and_videos_(\d+)\.(html|json)$/],
    ['posts', /^posts\/your_posts_(\d+)\.(html|json)$/], // older exports
    ['album', /^posts\/album\/(\d+)\.(html|json)$/],
    ['album', /^photos_and_videos\/album\/(\d+)\.(html|json)$/], // older exports
    ['photos', /^posts\/your_uncategorized_photos()\.(html|json)$/],
    ['videos', /^posts\/your_videos()\.(html|json)$/],
    ['videos', /^photos_and_videos\/your_videos()\.(html|json)$/], // older exports
    ['stories', /^stories\/archived_stories()\.(html|json)$/],
  ];
  function findPages(index) {
    const found = [];
    for (const [key, file] of index) {
      PAGES.some(([kind, rule], order) => {
        const m = rule.exec(key);
        if (m) found.push({ kind, order, n: +m[1] || 0, format: m[2], path: file.path, suffix: file.suffix });
        return !!m;
      });
    }
    // When a backup holds both formats, JSON wins (it knows the real time of each post).
    const format = found.some((p) => p.kind === 'posts' && p.format === 'json') ? 'json' : 'html';
    return { format, pages: found.filter((p) => p.format === format).sort((a, b) => a.order - b.order || a.n - b.n) };
  }

  // What every page reader returns.
  const newPage = () => ({ entries: [], count: 0, dated: 0, fastPath: true, locale: '', zone: '', name: '', description: '', stories: [], unreadable: false });
  // One entry of a page, before it becomes a post or a media item.
  //   media:  [{ src, type, album, caption, taken }]   the person's own files, as the page names them
  //   remote: [src]   videos that are only a web address (the file is not in the backup)
  //   slots:  how many attachments were empty (someone else's content, which a backup never holds)
  //   url:    the post's own page on Facebook ('' when the backup gives none)
  const blank = (when) => ({ time: when.time, day: when.day, title: '', text: '', links: [], media: [], remote: [], place: null, item: '', with: '', event: null, edited: null, slots: 0, url: '' });

  // ═══════════════════════════════════════════════════════════ addresses
  const isRelative = (src) => !!src && !/^[a-z][a-z0-9+.-]*:/i.test(src) && !src.startsWith('//') && !src.startsWith('#');
  const isWeb = (src) => /^https?:\/\//i.test(src || '');

  // A link as it is kept: http(s) only, Facebook's redirect wrapper removed, tracking id dropped,
  // and written out by the URL parser (so it can hold no stray spaces or quotes).
  // Anything else (javascript:, data:, a relative path) gives ''.
  function webAddress(href) {
    let u;
    try {
      u = new URL(String(href == null ? '' : href).trim());
    } catch {
      return '';
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    const host = u.hostname.toLowerCase();
    const wrapper = /^lm?\.facebook\.com$/.test(host) || (/(^|\.)facebook\.com$/.test(host) && (u.pathname === '/l.php' || u.pathname.startsWith('/flx/warn/')));
    const inner = wrapper ? u.searchParams.get('u') : '';
    if (inner) {
      try {
        u = new URL(inner);
      } catch {
        return '';
      }
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    }
    if (u.searchParams.has('fbclid')) u.searchParams.delete('fbclid');
    return u.href;
  }
  // True when a link's label is only its address, whole or shortened ("example.org/a-long-pa…").
  const bare = (s) => String(s).trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/+$/, '');
  function sameAddress(label, url) {
    const l = String(label || '').trim();
    if (!l || !url || /\s/.test(l)) return false;
    const cut = /(…|\.\.\.)$/.test(l);
    const a = bare(url);
    const b = bare(l.replace(/(…|\.\.\.)$/, ''));
    return !!b && (cut ? a.startsWith(b) : a === b);
  }
  // Videos that are only a web address are counted once, by file name: the same video can be on
  // the posts page and on the videos page.
  function remoteName(src) {
    try {
      return new URL(src).pathname.split('/').pop() || src;
    } catch {
      return src;
    }
  }

  // ═══════════════════════════════════════════════════════════ HTML pages
  const kids = (el) => Array.from(el.children);
  const flat = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');

  function lastTextNode(el) {
    for (let c = el.lastChild; c; c = c.previousSibling) {
      if (c.nodeType === 3) {
        if (c.nodeValue.trim()) return c;
      } else if (c.nodeType === 1) {
        const t = lastTextNode(c);
        if (t) return t;
      }
    }
    return null;
  }
  const endOf = (el) => {
    const t = lastTextNode(el);
    return t ? t.nodeValue : '';
  };
  function textNodes(root) {
    const out = [];
    const walk = root.ownerDocument.createTreeWalker(root, 4); // 4 = text nodes
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.nodeValue.trim()) out.push(n);
    return out;
  }

  // Up to 10% of an element's children (or `slack` of them) may miss: see read() on undated entries.
  const fewMiss = (miss, n, slack) => miss <= Math.max(slack || 0, 0.1 * n);
  // True when nearly all an element's children each have a child whose whole text is a date (an
  // entry's footer). With `strict`, that child must not be all the entry holds.
  const listsEntries = (el, dates, strict, slack) => {
    const all = kids(el);
    const n = all.filter((e) => {
      const k = kids(e);
      return (!strict || k.length >= 2) && k.some((c) => dates.parse(flat(c)));
    }).length;
    return all.length > 0 && fewMiss(all.length - n, all.length, slack);
  };

  // Rule 1: the element whose children are the entries.
  // Fast path: [role="main"] (or the wrapper inside it that holds the entries), when at least 90%
  // of its children end in a date and hold a date line of their own.
  // Fallback, with no class or role to go by: every text that is a date votes for the parents it
  // closes, and the element with the most votes holds the entries.
  // `forced`: the date reader chosen for the whole backup (read() does that), used as it is.
  function findContainer(doc, forced) {
    const body = doc.body;
    if (!body) return null;
    const judge = (el) => {
      const ends = kids(el).map(endOf);
      const dates = forced || pickDates(ends);
      return { el, dates, n: ends.length, miss: ends.filter((t) => !dates.parse(t)).length };
    };
    let main = doc.querySelector('[role="main"]');
    // A wrapper between it and the entries: its one child lists the entries itself.
    for (let one = main && kids(main); one && one.length === 1 && listsEntries(one[0], judge(one[0]).dates); one = kids(main)) main = one[0];
    const byRole = main ? judge(main) : null;
    const slack = byRole && byRole.n >= 2 ? 1 : 0;
    if (byRole && fewMiss(byRole.miss, byRole.n, slack) && listsEntries(main, byRole.dates, false, slack)) return { el: main, dates: byRole.dates, fastPath: true };

    const nodes = textNodes(body);
    let dates = forced || ENGLISH;
    for (let round = 0; round < 2; round++) {
      if (round) {
        if (forced) break;
        // No English dates to vote with: try the page's own language.
        dates = pickDates(nodes.map((n) => n.nodeValue).filter(looseParts));
        if (dates === ENGLISH) break;
      }
      const el = vote(nodes, dates, body);
      const byVote = el ? judge(el) : null;
      if (byVote && fewMiss(byVote.miss, byVote.n)) return { el, dates: byVote.dates, fastPath: false };
    }
    // A page that has its entries but no date we can read: return them, so the health check
    // can say "the dates can't be read" instead of "empty".
    return byRole ? { el: main, dates: byRole.dates, fastPath: true } : null;
  }
  function vote(nodes, dates, body) {
    const votes = new Map();
    for (const n of nodes) {
      if (!dates.parse(n.nodeValue)) continue;
      // Climb for as long as this date is still the last text of the element.
      for (let a = n.parentElement; a && a !== body && lastTextNode(a) === n; a = a.parentElement) {
        const up = a.parentElement;
        if (up) votes.set(up, (votes.get(up) || 0) + 1);
      }
    }
    if (!votes.size) return null;
    const ranked = [...votes].sort((x, y) => y[1] - x[1]);
    // On a page with one or two entries several elements tie (or a "Taken" date adds a vote to
    // the entry itself). The container is the one whose children each hold a date line and
    // something more; among equals, the innermost (ties are ranked from the inside out), so the
    // header block around a single entry with no words is never taken for it.
    let best = null;
    for (const [el, n] of ranked) {
      if (best && n < best[1]) break;
      if (!best && listsEntries(el, dates, true)) best = [el, n];
    }
    return best ? best[0] : ranked[0][0];
  }

  // `forced`: the backup's date reader, when read() has chosen one (see pickDates).
  function readHtmlPage(text, kind, forced) {
    const page = newPage();
    // Facebook writes every page whole, ending in </html>. A page without it was cut off (an
    // interrupted copy) or is empty: the parser would quietly close it and give half the entries.
    if (!/<\/html>\s*$/i.test(String(text))) {
      page.fastPath = false;
      page.unreadable = true;
      return page;
    }
    // Every Facebook page sets <base href="../">. The app's rules forbid a base address, so the
    // browser would log a blocked-action error for each page read; the reader never needs it.
    const doc = new DOMParser().parseFromString(String(text).replace(/<base\b[^>]*>/gi, ''), 'text/html');
    const found = findContainer(doc, forced);
    const box = found ? found.el : null;
    // The texts that should be dates, for choosing one date reader for the whole backup.
    page.samples = box ? kids(box).map(endOf) : doc.body ? textNodes(doc.body).map((n) => n.nodeValue).filter(looseParts) : [];

    // The lines printed above the entries: the page's name, an album's description, and
    // "Generated by <name> on <date> at <time> UTC+hh:mm".
    const above = [];
    const below = [];
    if (doc.body) {
      const walk = doc.createTreeWalker(doc.body, 4);
      for (let n = walk.nextNode(); n && !(box && box.contains(n)); n = walk.nextNode()) if (n.nodeValue.trim()) above.push(n.nodeValue.replace(/\s+/g, ' ').trim());
      for (let el = box; el && el !== doc.body; el = el.parentElement) for (let s = el.nextElementSibling; s; s = s.nextElementSibling) below.push(flat(s));
    }
    const GENERATED = /^Generated by |UTC ?[+\-\u2212]\d/i;
    // The owner's name, only to cut it from titles (never kept): "Generated by <name> on <date>".
    const by = above.map((l) => /^Generated by (.{1,80}?) on /.exec(l)).find(Boolean);
    if (by) page.owner = norm(by[1]);
    const zone = /UTC ?([+\-\u2212])(\d{1,2})(?::?(\d{2}))?/.exec(above.concat(below).filter((l) => l.length < 300).join('\n'));
    if (zone) page.zone = `${zone[1] === '+' ? '+' : '-'}${pad(+zone[2])}:${zone[3] || '00'}`;
    if (kind === 'album') {
      // The album's name is the page's title (the folder name is a cleaned-up copy and often
      // differs). The generated line holds the owner's name and must not become a description.
      const head = above.filter((l) => !GENERATED.test(l));
      page.name = norm(flat(doc.querySelector('title')) || head[0] || '');
      const at = head.indexOf(page.name);
      if (at >= 0) head.splice(at, 1);
      // The description is the second header line. A class name is only ever a hint, but while
      // the page has class names at all, a line without that hint is not trusted to be the
      // description: a header may print other things (the owner's name must never get out).
      const hint = doc.querySelector('._a70f');
      page.description = tidy(hint ? flat(hint) : doc.body.querySelector('[class]') ? '' : head[0] || '');
    }

    if (!found) {
      // No entries were found. A page that is nearly empty really is empty (an album with no
      // photos); one full of text has a layout this reader does not know.
      page.fastPath = false;
      page.unreadable = flat(doc.body).length > 1000;
      return page;
    }
    page.fastPath = found.fastPath;
    page.locale = found.dates.locale;
    for (const el of kids(box)) {
      page.count++;
      const entry = readEntry(el, found.dates);
      if (!entry) continue;
      page.dated++;
      page.entries.push(entry);
    }
    // The stories page only says which files were stories.
    if (kind === 'stories') {
      for (const el of box.querySelectorAll('img, video')) {
        const src = mediaSrc(el);
        if (isRelative(src)) page.stories.push(src);
      }
    }
    return page;
  }

  // Rule 2: an entry is [title] [body] footer, where the footer is the last child whose whole
  // text is a date (when it was posted). Null when it has no date.
  function readEntry(el, dates) {
    const parts = kids(el);
    let when = null;
    let f = parts.length - 1;
    for (; f >= 0; f--) {
      if (parts[f].textContent.length > 120) continue;
      when = dates.parse(flat(parts[f]));
      if (when) break;
    }
    if (!when) return null;
    const rest = parts.slice(0, f);
    let titleEl = null, bodyEl = null;
    if (rest.length >= 2) [titleEl, bodyEl] = rest;
    else if (rest.length === 1) {
      // One part: a title when it holds only text, otherwise the body.
      if (rest[0].querySelector('div, img, video, table')) bodyEl = rest[0];
      else titleEl = rest[0];
    }
    const raw = blank(when);
    raw.url = postAddress(parts[f]);
    if (titleEl) raw.title = norm(flat(titleEl));
    if (bodyEl) {
      const isFlat = kids(bodyEl).some((c) => c.tagName === 'TABLE' || c.tagName === 'VIDEO' || c.tagName === 'IMG' || (c.tagName === 'A' && kids(c).some((x) => x.tagName === 'IMG')));
      if (isFlat) readFlat(bodyEl, raw, dates);
      else readSections(withoutTables(bodyEl), raw, dates);
    }
    return raw;
  }

  // The post's own page: Facebook links each entry's date to it (an opaque facebook.com/dyi/l/
  // address that opens the post once the person is signed in). Only a facebook.com https address
  // is kept; anything else gives ''.
  function postAddress(footer) {
    const a = footer.tagName === 'A' ? footer : footer.querySelector('a[href]');
    const url = a ? webAddress(a.getAttribute('href')) : '';
    return /^https:\/\/(www\.|m\.)?facebook\.com\//i.test(url) && url.length <= 2048 ? url : '';
  }

  // Where a picture or video lives. Always getAttribute: `.src` would resolve against AllMyLife's
  // own address.
  function mediaSrc(el) {
    const own = (el.getAttribute('src') || '').trim();
    if (own) return own;
    if (el.tagName === 'VIDEO') {
      const inside = el.querySelector('source[src], a[href]');
      return inside ? (inside.getAttribute('src') || inside.getAttribute('href') || '').trim() : '';
    }
    const a = el.parentElement;
    return a && a.tagName === 'A' ? (a.getAttribute('href') || '').trim() : '';
  }
  // Adds one picture or video to an entry. True when it is the person's own: a file in the
  // backup, or a video that is only a web address (never fetched).
  function addMedia(raw, el, extra) {
    const src = mediaSrc(el);
    const video = el.tagName === 'VIDEO';
    if (isRelative(src)) raw.media.push({ src, type: video ? 'video' : 'photo', album: '', caption: '', taken: null, ...extra });
    else if (video && isWeb(src)) raw.remote.push(src);
    else return false;
    return true;
  }
  // The lines printed under a picture or video, up to the next one.
  function divsAfter(el) {
    const top = el.tagName === 'IMG' && el.parentElement && el.parentElement.tagName === 'A' ? el.parentElement : el;
    const out = [];
    for (let s = top.nextElementSibling; s && s.tagName === 'DIV' && !s.querySelector('img, video, table'); s = s.nextElementSibling) out.push(s);
    return out;
  }
  const ownMedia = (root) => Array.from(root.querySelectorAll('img, video')).filter((el) => !el.closest('table') && !(el.tagName === 'IMG' && el.closest('video')));

  // PRIVATE ROWS, in a post. Only readFlat reads a table (its "Taken" date). In a post a table is
  // never read at all: it goes, with any box that held nothing else, from a copy of the body.
  function withoutTables(body) {
    const copy = body.cloneNode(true);
    const only = kids(copy);
    const wrap = only.length === 1 && only[0].tagName === 'DIV' ? only[0] : copy;
    for (const t of copy.querySelectorAll('table')) {
      let el = t;
      while (el.parentElement && el.parentElement !== copy && el.parentElement !== wrap && el.parentElement.children.length === 1 && norm(el.parentElement.textContent) === norm(el.textContent)) el = el.parentElement;
      el.remove();
    }
    return copy;
  }

  // Rule 3: a flat media entry (album, uncategorized photos and videos pages).
  function readFlat(body, raw, dates) {
    // PRIVATE ROWS. The table beside every photo and video prints the upload IP address and
    // camera details. Only one thing is ever read from it: the first row whose value is a date
    // ("Taken"). No label and no other value may leave this function.
    let taken = null;
    const table = body.querySelector('table');
    if (table) {
      for (const row of table.querySelectorAll('tr')) {
        const d = dates.parse(endOf(row));
        if (d) {
          taken = d.time;
          break;
        }
      }
    }
    for (const el of ownMedia(body)) {
      // The caption is the line under the picture; under a video a title may come before it.
      const caption = divsAfter(el).map(textOf).filter(Boolean).pop() || '';
      addMedia(raw, el, { caption, taken });
    }
  }

  // Rule 4: a post. Its sections are the children of the body's single wrapper:
  //   [tag line] [attachments] [the words]
  // Attachments sit two levels down (section > list > one block each); words sit one level down.
  function readSections(body, raw, dates) {
    const only = kids(body);
    const wrap = only.length === 1 && only[0].tagName === 'DIV' ? only[0] : body;
    const sections = kids(wrap).map((el) => {
      const attach = !!el.querySelector('img, video') || kids(el).some((k) => k.querySelector('div'));
      return { el, kind: attach ? 'attach' : flat(el) ? 'text' : 'empty' };
    });
    const texts = sections.filter((s) => s.kind === 'text');
    // The last text section is the post. A text section is the tag line ("You tagged …") when it
    // is not the last one, or when it is a single line with another section after it (an empty
    // one counts: a tagged post may have no words).
    let post = texts.length ? texts[texts.length - 1] : null;
    const tags = [];
    for (const s of texts) {
      const oneLine = kids(s.el).length === 1;
      const tag = s !== post || (oneLine && sections.indexOf(s) < sections.length - 1) || (oneLine && sections.length === 1 && /^You tagged /i.test(flat(s.el)));
      if (!tag) continue;
      tags.push(norm(flat(s.el)));
      if (s === post) post = null;
    }
    raw.with = tags.join(' ');
    for (const s of sections) if (s.kind === 'attach') readAttachments(s.el, raw, dates);
    if (post) {
      const t = readText(post.el, dates);
      raw.text = t.text;
      raw.edited = t.edited;
    }
  }

  // Rule 5: the words of a post. Never innerText or textContent: an unrendered document has no
  // line breaks, and a link must become readable text.
  function inline(node) {
    if (node.nodeType === 3) return node.nodeValue;
    if (node.nodeType !== 1) return '';
    const tag = node.tagName;
    if (tag === 'BR') return '\n';
    if (tag === 'A') return linkText(node);
    if (tag === 'VIDEO' || tag === 'IMG' || tag === 'TABLE' || tag === 'SCRIPT' || tag === 'STYLE') return '';
    let out = '';
    for (const c of node.childNodes) out += inline(c);
    return tag === 'DIV' || tag === 'P' ? `\n\n${out}\n\n` : out;
  }
  const textOf = (el) => tidy(inline(el));
  // A link inside the words becomes its label, or its whole address when the label is only the
  // address cut short.
  function linkText(a) {
    let label = '';
    for (const c of a.childNodes) label += inline(c);
    const href = a.getAttribute('href');
    const url = webAddress(href);
    return url && (sameAddress(label, url) || sameAddress(label, href)) ? url : label;
  }
  // "Updated Apr 08, 2019 12:10:53pm": one to three words, then a full date.
  function editedStamp(line, dates) {
    const w = line.split(' ');
    for (let k = 1; k <= 3 && k < w.length; k++) {
      const d = dates.parse(w.slice(k).join(' '));
      if (d) return d.time;
    }
    return null;
  }
  function readText(section, dates) {
    const parts = [];
    let loose = '';
    let edited = null;
    for (const c of section.childNodes) {
      if (c.nodeType === 1 && (c.tagName === 'DIV' || c.tagName === 'P')) {
        if (loose.trim()) parts.push(loose);
        loose = '';
        const when = editedStamp(flat(c), dates);
        if (when) edited = when;
        else parts.push(inline(c));
      } else loose += inline(c);
    }
    if (loose.trim()) parts.push(loose);
    return { text: parts.map(tidy).filter(Boolean).join('\n\n'), edited };
  }

  // Rule 6: attachments, one block each, told apart by what they hold.
  function readAttachments(section, raw, dates) {
    for (const list of kids(section)) {
      const blocks = kids(list);
      if (blocks.length) for (const block of blocks) readBlock(block, raw, dates);
      else if (flat(list)) readBlock(list, raw, dates);
    }
  }
  function readBlock(block, raw, dates) {
    // The person's own pictures and videos. Under a picture: its album, then its caption. Under a
    // video: its title, then its caption (a title stands in for a missing caption).
    let own = false;
    for (const el of ownMedia(block)) {
      const under = divsAfter(el);
      const first = under[0] ? norm(textOf(under[0])) : '';
      const caption = under[1] ? textOf(under[1]) : '';
      if (addMedia(raw, el, el.tagName === 'VIDEO' ? { caption: caption || first } : { album: first, caption })) own = true;
    }
    if (own) return;
    const lines = leafLines(block);
    // An event may name its place, so events are looked for first.
    if (readEvent(lines, raw, dates) || readPlace(lines, raw)) return;
    // A web link. Any other kind of address (javascript:, data:…) is ignored, label and all.
    let linked = false;
    for (const a of block.querySelectorAll('a[href]')) {
      const href = a.getAttribute('href');
      const url = webAddress(href);
      if (!url) continue;
      linked = true;
      if (raw.links.some((l) => l.url === url)) continue;
      const label = norm(flat(a));
      raw.links.push({ url, label: sameAddress(label, url) || sameAddress(label, href) ? '' : label });
    }
    if (linked) return;
    // Any other words name the shared Page, app story or book. Facebook glues that thing's
    // address onto the name; only the name is kept.
    const words = norm(blockWords(block));
    if (words) raw.item = raw.item || words.replace(/\s*https?:\/\/\S+$/i, '').trim() || words;
    else raw.slots++; // nothing at all: someone else's content, which the backup does not hold
  }
  // A block's words, without what a video shows when it cannot play and without unsafe links.
  function blockWords(node) {
    if (node.nodeType === 3) return node.nodeValue;
    if (node.nodeType !== 1) return '';
    const tag = node.tagName;
    if (tag === 'VIDEO' || tag === 'SCRIPT' || tag === 'STYLE' || (tag === 'A' && node.hasAttribute('href'))) return ' ';
    let out = '';
    for (const c of node.childNodes) out += blockWords(c);
    return tag === 'DIV' ? ` ${out} ` : out;
  }
  // The innermost lines of a block, each with its element.
  function leafLines(block) {
    const leaves = Array.from(block.querySelectorAll('div')).filter((d) => !d.querySelector('div'));
    return (leaves.length ? leaves : [block]).map((el) => ({ el, text: flat(el) })).filter((l) => l.text);
  }
  const COORDS = /\((-?\d+\.\d+), ?(-?\d+\.\d+)\)/;
  function readPlace(lines, raw) {
    const line = lines.find((l) => /^Place:/i.test(l.text) || COORDS.test(l.text));
    if (!line) return false;
    const at = COORDS.exec(line.text);
    const a = line.el.querySelector('a');
    const address = lines.find((l) => /^Address:/i.test(l.text));
    if (!raw.place) {
      raw.place = {
        name: norm(a ? flat(a) : line.text.replace(/^Place:/i, '').replace(COORDS, '')),
        address: address ? norm(address.text.replace(/^Address:/i, '')) : '',
        lat: at ? +at[1] : null,
        lon: at ? +at[2] : null,
      };
    }
    return true;
  }
  // An event: a line that is a date, or "From <date> to <date>".
  function readEvent(lines, raw, dates) {
    for (const l of lines) {
      const from = /^From (.+?)(?: to .+)?$/i.exec(l.text);
      const inside = from ? DATE_INSIDE.exec(l.text) : null;
      const when = dates.parse(l.text) || (from ? dates.parse(from[1]) : null) || (inside ? parseDate(inside[0]) : null);
      if (!when) continue;
      if (!raw.event) raw.event = { start: when.time };
      return true;
    }
    return false;
  }

  // ═══════════════════════════════════════════════════════════ JSON pages
  // UNVERIFIED: built from public descriptions of the JSON export, never checked against a real
  // one (spec 2.6). Only the fields named there are read: never `upload_ip` or other metadata.

  // Facebook writes JSON text as UTF-8 bytes spelled out as Latin-1 characters ("Ã©" for "é").
  // When every character fits in a byte and those bytes are valid UTF-8, decode them; otherwise
  // the text is kept as it is.
  const utf8 = typeof TextDecoder === 'function' ? new TextDecoder('utf-8', { fatal: true }) : null;
  function repair(v) {
    if (typeof v !== 'string') return '';
    if (!utf8 || !/[\u0080-\u00ff]/.test(v) || /[^\u0000-\u00ff]/.test(v)) return v;
    try {
      return utf8.decode(Uint8Array.from(v, (c) => c.charCodeAt(0)));
    } catch {
      return v;
    }
  }
  const VIDEO_FILE = /\.(mp4|m4v|mov|webm|avi|3gp|flv|mkv|wmv|mpe?g)$/i;

  // One `media` object. JSON does not say picture or video, so the address decides (the import
  // engine checks the file's first bytes anyway).
  function jsonMedia(m, raw, when, isVideoPage) {
    if (!m || typeof m !== 'object') return false;
    const src = str(m.uri).trim();
    if (isWeb(src)) {
      raw.remote.push(src); // only a web address: not in the backup, never fetched
      return true;
    }
    if (!isRelative(src)) return false;
    const video = isVideoPage || VIDEO_FILE.test(src) || /(^|\/)videos\//i.test(src);
    const title = norm(repair(m.title));
    const caption = tidy(repair(m.description));
    let taken = null;
    const exif = m.media_metadata && m.media_metadata.photo_metadata && m.media_metadata.photo_metadata.exif_data;
    for (const x of Array.isArray(exif) ? exif : []) {
      const t = x && typeof x === 'object' ? when(x.taken_timestamp) : null;
      if (t) {
        taken = t.time;
        break;
      }
    }
    raw.media.push({ src, type: video ? 'video' : 'photo', album: video ? '' : title, caption: caption || (video ? title : ''), taken });
    return true;
  }
  // One item of an attachment. False when nothing in it could be used.
  function jsonItem(it, raw, when) {
    if (!it || typeof it !== 'object') return false;
    if (it.media) return jsonMedia(it.media, raw, when, false);
    if (it.external_context && typeof it.external_context === 'object') {
      const url = webAddress(repair(it.external_context.url));
      if (!url) return false;
      const label = norm(repair(it.external_context.name));
      if (!raw.links.some((l) => l.url === url)) raw.links.push({ url, label: sameAddress(label, url) ? '' : label });
      return true;
    }
    if (it.place && typeof it.place === 'object') {
      const c = it.place.coordinate && typeof it.place.coordinate === 'object' ? it.place.coordinate : {};
      const ok = typeof c.latitude === 'number' && typeof c.longitude === 'number' && Number.isFinite(c.latitude) && Number.isFinite(c.longitude);
      if (!raw.place) raw.place = { name: norm(repair(it.place.name)), address: norm(repair(it.place.address)), lat: ok ? c.latitude : null, lon: ok ? c.longitude : null };
      return true;
    }
    if (it.event && typeof it.event === 'object') {
      const start = when(it.event.start_timestamp);
      if (!raw.event) raw.event = { start: start ? start.time : '' };
      return true;
    }
    const name = norm(repair(it.name)) || norm(repair(it.text));
    if (!name) return false;
    raw.item = raw.item || name;
    return true;
  }
  function jsonPosts(data, when) {
    const page = newPage();
    if (!Array.isArray(data)) {
      page.unreadable = true;
      return page;
    }
    for (const e of data) {
      page.count++;
      const at = e && typeof e === 'object' ? when(e.timestamp) : null;
      if (!at) continue;
      page.dated++;
      const raw = blank(at);
      raw.title = norm(repair(e.title));
      const words = [];
      for (const d of Array.isArray(e.data) ? e.data : []) {
        if (!d || typeof d !== 'object') continue;
        if (typeof d.post === 'string') words.push(tidy(repair(d.post)));
        const edited = when(d.update_timestamp);
        if (edited) raw.edited = edited.time;
      }
      raw.text = tidy(words.filter(Boolean).join('\n\n'));
      for (const att of Array.isArray(e.attachments) ? e.attachments : []) {
        let used = false;
        for (const it of att && Array.isArray(att.data) ? att.data : []) if (jsonItem(it, raw, when)) used = true;
        if (!used) raw.slots++; // an attachment with no data: someone else's content
      }
      raw.with = (Array.isArray(e.tags) ? e.tags : []).map((t) => norm(repair(t && t.name))).filter(Boolean).join(', ');
      page.entries.push(raw);
    }
    return page;
  }
  function jsonMediaPage(data, kind, when) {
    const page = newPage();
    if (!data || typeof data !== 'object') {
      page.unreadable = true;
      return page;
    }
    const list = kind === 'album' ? data.photos : kind === 'videos' ? data.videos_v2 || data.videos : data.other_photos_v2 || data.other_photos;
    if (kind === 'album') {
      page.name = norm(repair(data.name));
      page.description = tidy(repair(data.description));
    }
    for (const m of Array.isArray(list) ? list : []) {
      page.count++;
      const at = m && typeof m === 'object' ? when(m.creation_timestamp) : null;
      if (!at) continue;
      page.dated++;
      const raw = blank(at);
      jsonMedia(m, raw, when, kind === 'videos');
      page.entries.push(raw);
    }
    return page;
  }
  // The shape of the stories file is not known. It is read only when it is a list of items with
  // `media.uri` or `uri`; otherwise no file is marked as a story.
  function jsonStories(data) {
    const page = newPage();
    const list = Array.isArray(data) ? data : data && typeof data === 'object' ? Object.values(data).find(Array.isArray) : null;
    for (const it of list || []) {
      if (!it || typeof it !== 'object') continue;
      // `media` may be one object or a list of them.
      for (const m of [it].concat(it.media || [])) {
        const uri = m && typeof m === 'object' ? str(m.uri) : '';
        if (isRelative(uri)) page.stories.push(uri);
      }
    }
    page.count = page.dated = page.stories.length;
    return page;
  }
  function readJsonPage(text, kind, when) {
    const data = JSON.parse(String(text).replace(/^\ufeff/, ''));
    if (kind === 'posts') return jsonPosts(data, when);
    if (kind === 'stories') return jsonStories(data);
    return jsonMediaPage(data, kind, when);
  }

  // ═══════════════════════════════════════════════════════════ sorting into categories (spec section 3)
  // What an English title says about its post (the owner's name already cut off):
  //   review, wall, app, checkin: decide the category on their own
  //   memory, reshare:            "shared a memory", "shared a post/photo/video/event…"
  //   link:                       "shared a link"
  //   neutral:                    says nothing ("updated her status", "added a new photo",
  //                               "posted something via Facebook for Android")
  //   unknown:                    any other title
  const FACEBOOKS_OWN = /^(facebook( for .+)?|facebook lite|instagram|messenger|mobile|iphone|android)$/i;
  function titleKind(t) {
    if (!t) return '';
    if (/^(recommends|doesn['\u2019]t recommend|reviewed|rated) /i.test(t)) return 'review';
    if (/^wrote on .+(profile|timeline|wall)\.?$/i.test(t) || /^posted (on|in|to) .+(profile|timeline|wall)\.?$/i.test(t)) return 'wall';
    const via = /^posted something via (.+?)\.?$/i.exec(t);
    if (via) return FACEBOOKS_OWN.test(via[1].trim()) ? 'neutral' : 'app';
    if (/^shared a memory/i.test(t)) return 'memory';
    if (/^shared a link/i.test(t)) return 'link';
    if (/^shared /i.test(t)) return 'reshare';
    if (/^(was|is) (at|in) /i.test(t) || /^checked in/i.test(t)) return 'checkin';
    if (/^added .+ to (books|movies|tv shows|music|.+ (he|she|they)(['\u2019]s|['\u2019]ve| has| have) )/i.test(t) || /^marked (him|her|them)sel(f|ves) safe/i.test(t) || /^(played|is playing|earned|scored|took the quiz)/i.test(t)) return 'app';
    if (/^(updated (his|her|their) status|added (a new|\d+ new) (photo|video)s?|was live|is live|uploaded|posted)/i.test(t) || /^(was|is) (with|feeling|eating|drinking|watching|reading|celebrating|travel)/i.test(t) || t === '.') return 'neutral';
    return 'unknown';
  }
  // How an English title starts once the owner's name is cut off. Used to tell whether the
  // titles are English at all, and to know where a name must end.
  const OPENERS = new Set(('shared added updated posted was is wrote recommends doesn\'t doesn\u2019t reviewed rated marked checked played earned scored took uploaded changed created '
    + 'likes liked went started commented replied published feeling celebrated attended joined became got sent watched tagged asked answered voted moved '
    + 'traveled travelled has edited completed donated registered responded planned bought sold listed left graduated reacted saved followed invited').split(' '));
  const opensInEnglish = (title) => OPENERS.has(String(title).split(' ')[0]);
  // Words that follow a name in other languages' titles ("Maya Okafor a partagé…", "… hat geteilt"),
  // and so can never be part of it.
  const AUX = new Set(['a', 'ha', 'hat', 'has', 'heeft', 'har', 'ma', 'è', 'est', 'ist']);
  const endsName = (w, i) => OPENERS.has(w) || (i > 0 && AUX.has(w.toLowerCase()));

  // The owner's name is the word sequence most titles start with ("Maya Okafor shared a link.").
  // It is cut from every title and never stored or returned. `hint`: the name the page header
  // prints ("Generated by <name> on …"), used when at least half the titles start with it.
  function ownerName(titles, hint) {
    if (hint && titles.filter((t) => t === hint || t.startsWith(`${hint} `)).length >= Math.max(1, titles.length / 2)) return hint;
    const lists = titles.map((t) => t.split(' '));
    if (lists.length < 3) {
      // Too few titles to count: the name is what stands before a known verb.
      for (const w of lists) {
        const at = w.findIndex(endsName);
        if (at > 0 && at <= 5) return w.slice(0, at).join(' ');
      }
      return '';
    }
    let name = '';
    let had = 0;
    for (let k = 1; k <= 5; k++) {
      const tally = new Map();
      for (const w of lists) {
        if (w.length <= k) continue; // a title is more than a name
        const start = w.slice(0, k).join(' ');
        tally.set(start, (tally.get(start) || 0) + 1);
      }
      let top = '';
      let n = 0;
      for (const [start, c] of tally) if (c > n) [top, n] = [start, c];
      // The first word must start most titles; each further word must be shared by nearly all
      // of those (a verb is not: titles go on in many ways after the name).
      if (k === 1 ? n <= lists.length / 2 : n < 0.9 * had) break;
      if (endsName(top.split(' ')[k - 1], k - 1) || (name && !top.startsWith(`${name} `))) break;
      name = top;
      had = n;
    }
    return name;
  }

  // Which category a post belongs to: the first rule that matches wins (spec section 3). Pure.
  //   post: a Post (title with the owner's name removed). The reader also passes three hints
  //         that a finished Post does not carry: `remote` (videos that are only a web address),
  //         `slots` (empty attachments) and `repeat` (all its media was in an earlier post).
  //         Stickers are not in `media` here: `stickers` is how many it has.
  //   opts: { english: false } skips the rules that need English titles; layout still decides.
  // These are the rules the counts in the spec were measured with. They are a little finer than
  // the spec's short list in three places, each marked "finer" below.
  function categorize(post, opts) {
    const p = post || {};
    const hasTitle = !!norm(p.title);
    const kind = !opts || opts.english !== false ? titleKind(norm(p.title)) : hasTitle ? 'unknown' : '';
    const text = norm(p.text);
    const links = Array.isArray(p.links) ? p.links : [];
    const media = Array.isArray(p.media) ? p.media.length : 0;
    const own = media + (Number(p.remote) || 0); // a video that is only a web address is still the person's own
    const byTitle = (cat) => ({ cat, by: 'title' });
    const byLayout = (cat) => ({ cat, by: 'layout' });

    if (kind === 'review') return byTitle('review'); // 1
    if (kind === 'wall') return byTitle('wall'); // 2
    if (kind === 'app') return byTitle('app'); // 3
    if (links.some((l) => /^https?:\/\/apps\.facebook\.com(\/|$)/i.test(String((l && l.url) || '')))) return byLayout('app');
    // Nothing but a sticker (2.8.2). Facebook titles these "shared a post.", so one with words is a
    // status, not somebody else's post.
    if (Number(p.stickers) > 0 && !own && !p.event && !p.item && !links.length) {
      if (text) return byLayout('status');
      if (!p.place) return byLayout('sticker');
    }
    // 4: an old picture of their own, shared again. (Finer: a memory with no picture of their
    // own falls to rule 6, so one with nothing added is not kept.)
    if (media && kind === 'memory') return byTitle('reshare');
    if (media && p.repeat) return byLayout('reshare');
    if (own) return byLayout('photos'); // 5: whatever the title
    // 6: "shared a post / photo / video / event…". The original is not in a backup, so the post
    // is kept only when the person added something. (Finer: a link or a place counts too.)
    if (kind === 'reshare' || kind === 'memory') return byTitle(text || p.event || p.item || links.length || p.place ? 'reshare' : 'empty');
    if (links.length) return byLayout('link'); // 7
    if (p.event) return byLayout('reshare'); // 8
    // 8, continued: a title over an empty slot is someone else's content. (Finer: it is kept only
    // when the person wrote something with it; and a title that says nothing, like "updated her
    // status" or "posted something via Facebook for Android", does not make a share, so those
    // posts go on to the rules below and are usually a status.)
    if (hasTitle && Number(p.slots) > 0 && kind !== 'neutral') return byLayout(text ? 'reshare' : 'empty');
    if (p.item) return byLayout('app'); // 9
    if (kind === 'checkin') return byTitle('checkin'); // 10
    if (p.place && !text) return byLayout('checkin');
    // 11: nothing but web addresses. Word by word: one pattern over the whole text backtracks for
    // hours on a long run of addresses that each hold a second "http://".
    if (text && text.split(' ').every((w) => /^https?:\/\/\S+$/i.test(w))) return byLayout('link');
    if (text) return byLayout('status'); // 12: it keeps its place, if any
    return byLayout('empty'); // 13
  }

  // ═══════════════════════════════════════════════════════════ putting it together
  const ALBUM_KINDS = [['mobile', /^mobile uploads$/i], ['timeline', /^timeline photos$/i], ['profile', /^profile pictures$/i], ['cover', /^cover photos$/i], ['instagram', /^instagram photos$/i], ['untitled', /^untitled album$/i]];
  // The key is a hash of the name, so it says nothing personal.
  function albumOf(name) {
    const n = norm(name);
    if (!n) return { key: '', name: '', kind: 'none' };
    const known = ALBUM_KINDS.find(([, rule]) => rule.test(n));
    return { key: `a${hash(n)}`, name: n, kind: known ? known[0] : 'named' };
  }

  // Twins: the same moment and the same words, once with the picture and once without.
  function mergeTwin(kept, twin) {
    for (const m of twin.media) if (!kept.media.some((x) => x.key === m.key)) kept.media.push(m);
    for (const src of twin.remote) if (!kept.remote.includes(src)) kept.remote.push(src);
    for (const k of ['title', 'with', 'item', 'place', 'event', 'edited', 'url']) kept[k] = kept[k] || twin[k];
    if (!kept.links.length) kept.links = twin.links;
    kept.slots = Math.max(kept.slots, twin.slots);
  }
  const byTime = (a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0);

  function assemble(pages, index, report) {
    // Every picture and video is known by its Facebook number.
    for (const p of pages) for (const e of p.entries) for (const m of e.media) m.key = mediaKey(m.src);

    // ── posts: names off the titles, twins merged, then in time order
    let posts = [];
    for (const p of pages) if (p.kind === 'posts') posts.push(...p.entries);
    const hint = (pages.find((p) => p.kind === 'posts' && p.owner) || {}).owner || '';
    const name = ownerName(posts.map((p) => p.title).filter(Boolean), hint);
    if (name) {
      for (const p of posts) {
        if (p.title === name) p.title = '';
        else if (p.title.startsWith(`${name} `)) p.title = p.title.slice(name.length + 1).trim();
      }
    }
    const firsts = new Map();
    posts = posts.filter((p) => {
      const id = p.text ? `${p.time}\n${p.text}` : '';
      const kept = id ? firsts.get(id) : null;
      if (!kept) {
        if (id) firsts.set(id, p);
        return true;
      }
      mergeTwin(kept, p);
      report.merged++;
      return false;
    });
    posts.sort(byTime); // a stable sort: posts of the same second keep their page order

    // ── media: one item per file. The album, uncategorized and videos pages first (they hold the
    // upload time, the album and "Taken"), then the posts, which give a file its day.
    const items = new Map();
    const remote = new Set();
    const descriptions = new Map();
    const itemFor = (m, at) => {
      let it = items.get(m.key);
      if (!it) {
        const file = findFile(index, m.src);
        it = { key: m.key, type: m.type, path: file ? file.path : '', size: file ? file.size : 0, time: at.time, day: at.day, taken: null, album: albumOf(''), caption: '', post: null, sticker: isSticker(m.src) };
        items.set(m.key, it);
      }
      if (m.type === 'video') it.type = 'video';
      if (m.taken && !it.taken) it.taken = m.taken;
      if (m.caption && !it.caption) it.caption = m.caption;
      return it;
    };
    for (const p of pages) {
      if (p.kind === 'posts' || p.kind === 'stories') continue;
      for (const e of p.entries) {
        for (const src of e.remote) remote.add(remoteName(src));
        for (const m of e.media) {
          const it = itemFor(m, e);
          if (p.kind === 'videos') it.type = 'video';
          const album = albumOf(p.kind === 'album' ? p.name : m.album);
          if (it.album.kind === 'none') it.album = album;
        }
      }
      if (p.kind === 'album' && p.name && p.description) descriptions.set(albumOf(p.name).key, p.description);
    }
    const seen = new Set(); // media already in an earlier post
    for (const p of posts) {
      p.keys = [];
      for (const m of p.media) {
        if (p.keys.includes(m.key)) continue;
        p.keys.push(m.key);
        const it = itemFor(m, p);
        if (!it.post) {
          // In a post: the file takes its earliest post's time, so both layers agree on the day.
          it.post = p;
          it.time = p.time;
          it.day = p.day;
        }
        if (it.album.kind === 'none') it.album = albumOf(m.album);
      }
      p.repeat = p.keys.length > 0 && !p.remote.length && p.keys.every((k) => seen.has(k));
      for (const k of p.keys) seen.add(k);
      for (const src of p.remote) remote.add(remoteName(src));
    }
    report.notInBackup = remote.size;

    // ── categories, in time order (a picture posted again is a reshare)
    const titles = posts.map((p) => p.title).filter(Boolean);
    const inEnglish = titles.filter(opensInEnglish).length;
    const english = !titles.length || inEnglish >= titles.length / 2;
    if (!english) report.warnings.push({ code: 'titles-not-english', n: titles.length - inEnglish });
    for (const p of posts) {
      const pics = p.keys.filter((k) => !items.get(k).sticker);
      Object.assign(p, categorize({ title: p.title, text: p.text, links: p.links, media: pics, place: p.place, item: p.item, event: p.event, remote: p.remote.length, slots: p.slots, repeat: p.repeat, stickers: p.keys.length - pics.length }, { english }));
      // The key (spec 2.5). q is the same in every time zone, because zones differ by multiples
      // of 15 minutes; so a backup made somewhere else gives the same key.
      const q = (+p.time.slice(14, 16) % 15) * 60 + +p.time.slice(17, 19);
      p.key = `fbp-${hash([norm(p.title), norm(p.text).slice(0, 300), p.keys.slice().sort().join(','), p.links[0] ? p.links[0].url : '', p.place ? p.place.name : '', p.item].join('|'))}-${q}`;
    }

    // ── finishing the media
    const stories = new Set();
    for (const p of pages) for (const src of p.stories) stories.add(mediaKey(src));
    const albums = new Map();
    const media = [...items.values()].sort(byTime).map((it) => {
      // A caption that only repeats its post's words is shown once, with the post.
      const caption = it.post && norm(it.caption) === norm(it.post.text) ? '' : it.caption;
      if (!it.path) report.missingFiles++;
      if (it.album.kind !== 'none') {
        const a = albums.get(it.album.key) || { key: it.album.key, name: it.album.name, kind: it.album.kind, count: 0, description: descriptions.get(it.album.key) || '' };
        a.count++;
        albums.set(a.key, a);
      }
      return { key: it.key, type: it.type, path: it.path, size: it.size, time: it.time, day: it.day, taken: it.taken, album: it.album, caption, story: stories.has(it.key), postKey: it.post ? it.post.key : null, ...(it.sticker ? { sticker: true, postOnly: true } : {}) };
    });
    // Files in the media folders that no page mentions have no date anywhere: counted, left out.
    const used = new Set(media.map((m) => m.path).filter(Boolean));
    for (const [key, f] of index) {
      if (/^(posts\/media|photos_and_videos)\//.test(key) && !/\.(html|json)$/.test(key) && !isSticker(key) && !used.has(f.path)) report.undated++;
    }

    return {
      posts: posts.map((p) => ({ key: p.key, time: p.time, day: p.day, cat: p.cat, by: p.by, title: p.title, text: p.text, links: p.links, media: p.keys, place: p.place, item: p.item, with: p.with, event: p.event, edited: p.edited, url: p.url || '' })),
      media,
      albums: [...albums.values()],
    };
  }

  // Reads a backup. Never throws for a bad backup: the answer then has ok false and a `problem`.
  // (A cancelled read is the one exception: it rejects with an error named AbortError.)
  //   source: { name, list(), file(path), text(path) }   (spec 2.1)
  //   opts:   { timeZone, onProgress({ done, total }), signal }
  async function read(source, opts) {
    const o = opts || {};
    const report = { pages: [], zone: '', merged: 0, missingFiles: 0, notInBackup: 0, undated: 0, warnings: [] };
    let format = 'html';
    const answer = (problem, records) => ({ ok: !problem, problem, format, posts: [], media: [], albums: [], ...records, report });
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
      const index = indexFiles(await source.list());
      const found = findPages(index);
      format = found.format;
      if (!found.pages.some((p) => p.kind === 'posts')) return answer('no-backup');

      const when = clockIn(o.timeZone);
      const pages = [];
      progress(0, found.pages.length);
      for (const p of found.pages) {
        stopIfCancelled();
        let page;
        try {
          const text = await source.text(p.path);
          page = format === 'json' ? readJsonPage(text, p.kind, when) : readHtmlPage(text, p.kind);
        } catch {
          page = newPage(); // gone, or not JSON at all
          page.unreadable = true;
        }
        pages.push({ ...page, kind: p.kind, path: p.path });
        // The path is given from `posts/` on, so a report never carries the name of the folder
        // the person picked.
        report.pages.push({ path: p.suffix, kind: p.kind, entries: page.count, dated: page.dated, fastPath: page.fastPath });
        if (!report.zone && page.zone) report.zone = page.zone;
        progress(pages.length, found.pages.length);
      }
      // One date reader for the whole backup: a small page may hold too few dates to tell the
      // language (or day/month order) on its own. Pages read in another language, or not fully
      // dated, are read again with the reader all their dates choose together, and the better
      // reading of each page is kept.
      if (format === 'html') {
        const odd = pages.filter((p) => p.locale || p.count > p.dated);
        const shared = odd.length ? pickDates(odd.flatMap((p) => p.samples || [])) : ENGLISH;
        if (shared !== ENGLISH) {
          for (let i = 0; i < pages.length; i++) {
            if (!odd.includes(pages[i])) continue;
            stopIfCancelled();
            let again;
            try {
              again = readHtmlPage(await source.text(pages[i].path), pages[i].kind, shared);
            } catch {
              continue;
            }
            if (again.unreadable || again.dated < pages[i].dated) continue;
            pages[i] = { ...again, kind: pages[i].kind, path: pages[i].path };
            Object.assign(report.pages[i], { entries: again.count, dated: again.dated, fastPath: again.fastPath });
          }
        }
      }
      const count = (code, n) => {
        if (n) report.warnings.push({ code, n });
      };
      count('fallback-layout', pages.filter((p) => !p.fastPath).length);
      count('locale-dates', pages.filter((p) => p.locale).length);
      if (format === 'json') count('json-unverified', pages.length);

      // Health: import nothing rather than half.
      if (pages.some((p) => p.unreadable)) return answer('unreadable');
      // At most one entry, or 5%, of a page may go without a date (it is left out and counted);
      // more than that means the dates can't be read.
      if (pages.some((p) => p.count - p.dated > Math.max(1, 0.05 * p.count))) return answer('dates');
      count('undated-entries', pages.reduce((n, p) => n + (p.count - p.dated), 0));
      stopIfCancelled();
      return answer('', assemble(pages, index, report));
    } catch (e) {
      if (e && e.aborted) throw e;
      return answer('unreadable');
    }
  }

  // pickDates is shared with the Instagram reader (igimport.js), whose pages print dates the same way.
  window.LLFacebook = { CATEGORIES, read, parseDate, categorize, tidy, pickDates };
})();
