/*
 * AllMyLife: the X (Twitter) archive reader (window.LLX).
 *
 * Turns an unzipped "Download an archive of your data" folder from X into the same records as the
 * Facebook reader (fbimport.js, see docs/plans/facebook-import-spec.md, section 2.3), so the import
 * engine (import.js) and the import screen work on it too. It never touches the page, S, or the
 * network, and never opens a media file: the engine reads the files' first bytes itself.
 *
 *   LLX.CATEGORIES          [{ key, label, hint, default }], in display order
 *   LLX.read(source, opts)  → Promise<ReadResult>; never throws for a bad archive (only when cancelled)
 *   LLX.parseTime(text)     → ms | null: a post's created_at, as the archive writes it (for tests)
 *   opts: { timeZone (IANA, default this computer's), onProgress({ done, total }), signal,
 *           placeName(lat, lon) → Promise<{ name, lat, lon }> }
 *
 * What is read (everything else, such as messages, likes, followers, Grok chats and the account's
 * email address or phone number, is never opened):
 *   data/tweets.js (tweet.js in archives before 2020; tweets-partN.js in big ones): the posts
 *   data/note-tweet.js: the whole words of posts longer than 280 characters
 *   data/manifest.js: only the account's id and name, to tell a thread from a reply to someone else
 *   (data/account.js instead, only in an archive without manifest.js; it also holds the email address,
 *   which is never kept)
 *   data/tweets_media/ (tweet_media/): the posts' photos and videos, named "<post id>-<file>"
 *   data/js/tweets/YYYY_MM.js: the older archive ("Grailbird", before 2018), read the same way
 * The files are JavaScript ("window.YTD.tweets.part0 = [ … ]"); only the JSON after "=" is read, never run.
 *
 * Times are written in UTC ("Wed Oct 10 20:19:24 +0000 2018") and turned into this computer's time.
 * Every picture belongs to its post (postOnly); a post with pictures goes on the photos layer. X has no stories.
 * A post Facebook or Instagram sent to X (its source names that app) is a kind of its own, "Shared from …".
 */
'use strict';
(() => {
  const CATEGORIES = Object.freeze([
    Object.freeze({ key: 'posts', label: 'Your posts', hint: 'What you posted, threads included, with its photos and videos', default: true }),
    // Facebook's old "share to Twitter" setting posted a copy of a Facebook post on X, and Instagram's
    // did the same. Ticked unless that platform's posts are already on the timeline (offWith: the
    // import screen reads it).
    Object.freeze({ key: 'facebook', label: 'Shared from Facebook', hint: 'Posts Facebook also put on X for you. They may already be on your timeline from your Facebook backup.', default: true, offWith: 'facebook' }),
    Object.freeze({ key: 'instagram', label: 'Shared from Instagram', hint: 'Posts Instagram also put on X for you. They may already be on your timeline from your Instagram backup.', default: true, offWith: 'instagram' }),
    Object.freeze({ key: 'reply', label: 'Replies to others', hint: 'What you wrote in reply to other people’s posts', default: true }),
    Object.freeze({ key: 'repost', label: 'Reposts', hint: 'Other people’s posts you reposted (retweets)', default: false }),
  ]);

  const pad = (n) => String(n).padStart(2, '0');
  const norm = (s) => String(s == null ? '' : s).normalize('NFC').replace(/\s+/g, ' ').trim();
  function tidy(s) {
    return String(s == null ? '' : s)
      .replace(/\r\n?/g, '\n')
      .replace(/ /g, ' ')
      .split('\n').map((line) => line.trim()).join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .normalize('NFC');
  }
  // cyrb53 (seed 0), as in fbimport.js. Keys are written in base 36.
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
  // X writes &, < and > as HTML entities in a post's words (and only those).
  const unescape = (s) => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const ID = /^\d{1,25}$/;
  // A list from the archive, or an empty one when it isn't a list (a hostile or broken entry).
  const arr = (v) => (Array.isArray(v) ? v : []);
  const idOf = (v) => (ID.test(String(v == null ? '' : v)) ? String(v) : '');

  // ═══════════════════════════════════════════════════════════ dates
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function utc(y, mo, d, h, mi, s, off) {
    if (!(y >= 1990 && y <= 2200 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && h >= 0 && h <= 23 && mi >= 0 && mi <= 59 && s >= 0 && s <= 60)) return null;
    if (d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null;
    const m = /^([+-])(\d\d):?(\d\d)$/.exec(off || '+0000');
    if (!m) return null;
    const shift = (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]) * 60000;
    return Date.UTC(y, mo - 1, d, h, mi, Math.min(s, 59)) - shift;
  }
  // "Wed Oct 10 20:19:24 +0000 2018" (today's archives), "2013-01-31 22:40:05 +0000" (Grailbird),
  // or an ISO time ("2023-02-01T10:00:00.000Z", note-tweet.js).
  function parseTime(text) {
    const t = String(text == null ? '' : text).trim();
    if (!t || t.length > 40) return null;
    let m = /^[a-z]{3} ([a-z]{3}) (\d{1,2}) (\d\d):(\d\d):(\d\d) ([+-]\d{4}) (\d{4})$/i.exec(t);
    if (m) {
      const mo = MONTHS.indexOf(m[1].toLowerCase()) + 1;
      return mo ? utc(+m[7], mo, +m[2], +m[3], +m[4], +m[5], m[6]) : null;
    }
    m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d):(\d\d)(?:\.\d+)? ?(Z|[+-]\d\d:?\d\d)?$/i.exec(t);
    if (m) return utc(+m[1], +m[2], +m[3], +m[4], +m[5], +m[6], !m[7] || /z/i.test(m[7]) ? '+0000' : m[7]);
    return null;
  }
  const formatters = new Map();
  function clockAt(ms, timeZone) {
    if (!Number.isFinite(ms) || Math.abs(ms) > 8.64e15) return null;
    let f = formatters.get(timeZone || '');
    if (!f) {
      const make = (tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
      try {
        f = make(timeZone || undefined);
      } catch {
        f = make(undefined); // an unknown zone name: this computer's
      }
      formatters.set(timeZone || '', f);
    }
    const p = {};
    for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value;
    const day = `${p.year}-${p.month}-${p.day}`;
    return { time: `${day}T${pad(+p.hour % 24)}:${p.minute}:${p.second}`, day };
  }

  // ═══════════════════════════════════════════════════════════ the archive's files
  const pathParts = (p) => String(p == null ? '' : p).replace(/\\/g, '/').split('/').filter((x) => x && x !== '.');
  const lower = (s) => s.toLowerCase();
  // The files that hold posts, by name; the rest of the archive is never opened.
  function fileOf(path) {
    const parts = pathParts(path);
    const name = lower(parts[parts.length - 1] || '');
    const dir = lower(parts[parts.length - 2] || '');
    if (/^tweets?(-part\d+)?\.js$/.test(name)) return { path, kind: 'tweets', order: 0, n: +((/part(\d+)/.exec(name) || [])[1] || 0), root: parts.slice(0, -1).join('/') };
    if (/^\d{4}_\d\d\.js$/.test(name) && dir === 'tweets' && lower(parts[parts.length - 3] || '') === 'js') return { path, kind: 'grailbird', order: 1, n: +name.slice(0, 4) * 12 + +name.slice(5, 7), root: parts.slice(0, -3).join('/') };
    if (/^note-tweet(-part\d+)?\.js$/.test(name)) return { path, kind: 'notes', order: 2, n: 0, root: parts.slice(0, -1).join('/') };
    if (name === 'user_details.js' && dir === 'js') return { path, kind: 'manifest', order: 3, n: 0, root: parts.slice(0, -2).join('/'), grail: true };
    if (name === 'manifest.js') return { path, kind: 'manifest', order: 3, n: 0, root: parts.slice(0, -1).join('/') };
    if (name === 'account.js') return { path, kind: 'account', order: 4, n: 0, root: parts.slice(0, -1).join('/') };
    return null;
  }
  // A post's photos and videos, by their file name ("<post id>-<file>"), in a tweets_media folder.
  function indexMedia(listing) {
    const byName = new Map();
    for (const it of Array.isArray(listing) ? listing : []) {
      if (!it || typeof it.path !== 'string') continue;
      const parts = pathParts(it.path);
      if (!/^tweets?_media$/i.test(parts[parts.length - 2] || '')) continue;
      const b = lower(parts[parts.length - 1] || '');
      if (!byName.has(b)) byName.set(b, { path: it.path, size: Number(it.size) || 0 }); // two downloads: the first
    }
    return byName;
  }
  // "window.YTD.tweets.part0 = [ … ]" or "Grailbird.data.tweets_2013_01 = [ … ]": the JSON after "=".
  // manifest.js holds one object ("window.__THAR_CONFIG = { … }"): returned as a list of one.
  function readJs(text) {
    const t = String(text || '');
    const at = t.indexOf('=');
    if (at < 0) return null;
    try {
      const v = JSON.parse(t.slice(at + 1).trim().replace(/;\s*$/, ''));
      return Array.isArray(v) ? v : v && typeof v === 'object' ? [v] : null;
    } catch {
      return null;
    }
  }
  const baseName = (u) => lower((String(u || '').split(/[?#]/)[0].split('/').pop()) || '');

  // ═══════════════════════════════════════════════════════════ one post
  // The words as written: no reply names X put in front, no links to its own pictures, the short
  // t.co links as the addresses they stand for, and &amp; as &.
  function wordsOf(tw, longText, noteUrls) {
    const ents = tw.entities && typeof tw.entities === 'object' ? tw.entities : {};
    let text = longText != null ? String(longText) : String(tw.full_text != null ? tw.full_text : tw.text || '');
    const range = Array.isArray(tw.display_text_range) ? tw.display_text_range.map(Number) : null;
    if (longText == null && range && range[0] > 0 && range[0] < 400) text = Array.from(text).slice(range[0]).join('');
    const media = [...arr((tw.extended_entities || {}).media), ...arr(ents.media)];
    for (const m of media) if (m && typeof m.url === 'string' && m.url) text = text.split(m.url).join('');
    const links = [];
    // A long post's own links (note-tweet.js: shortUrl, expandedUrl) as the tweet's own (url, expanded_url).
    const notes = arr(noteUrls).map((u) => u && { url: u.shortUrl, expanded_url: u.expandedUrl });
    for (const u of [...arr(ents.urls), ...notes]) {
      if (!u || typeof u.url !== 'string' || !u.url) continue;
      // Only a link the words hold: a long post's truncated copy ends with a link to the post itself,
      // which isn't in its whole words.
      if (!text.includes(u.url)) continue;
      const to = typeof u.expanded_url === 'string' && /^https?:\/\//i.test(u.expanded_url) ? u.expanded_url : '';
      text = text.split(u.url).join(to || u.url);
      if (to && !links.some((l) => l.url === to) && links.length < 10) links.push({ url: to, label: '' });
    }
    // A link that ends the post is shown as its card under the words, so it isn't in them twice.
    let words = tidy(unescape(text));
    for (let cut = true; cut; ) {
      cut = false;
      for (const l of links) {
        if (words.length > l.url.length && words.endsWith(l.url)) {
          words = words.slice(0, -l.url.length).trimEnd();
          cut = true;
        }
      }
    }
    return { text: words, links };
  }
  // posts, reply (to someone else) or repost; and the line that says so.
  function kindOf(tw, me) {
    const rt = /^RT @([A-Za-z0-9_]{1,15}):\s?/.exec(String(tw.full_text != null ? tw.full_text : tw.text || ''));
    if (rt || tw.retweeted_status) {
      const who = rt ? rt[1] : String(((tw.retweeted_status || {}).user || {}).screen_name || '');
      return { cat: 'repost', title: who ? `Reposted from @${who}` : 'Reposted', cut: rt ? rt[0].length : 0 };
    }
    const toId = idOf(tw.in_reply_to_user_id_str || tw.in_reply_to_user_id);
    const toName = String(tw.in_reply_to_screen_name || '');
    const self = (me.id && toId === me.id) || (me.name && lower(toName) === lower(me.name));
    if ((toId || toName) && !self) return { cat: 'reply', title: /^[A-Za-z0-9_]{1,15}$/.test(toName) ? `Replying to @${toName}` : 'A reply', cut: 0 };
    const app = sentBy(tw);
    if (app) return { cat: app, title: '', cut: 0 };
    return { cat: 'posts', title: '', cut: 0 };
  }
  // The platform whose share-to-X setting sent a post ('facebook', 'instagram' or ''), from the app
  // X names for it: <a href="http://www.facebook.com/twitter" …>Facebook</a>. Only read as text, never as markup.
  function sentBy(tw) {
    const s = String(tw.source || '');
    const href = (/href="([^"]*)"/i.exec(s) || [])[1] || '';
    const name = s.replace(/<[^>]*>/g, '').trim();
    for (const k of ['facebook', 'instagram']) {
      if (new RegExp(`^https?://(www\\.)?${k}\\.com(/|$)`, 'i').test(href) || new RegExp(`^${k}$`, 'i').test(name)) return k;
    }
    return '';
  }
  // A post's photos and videos, as file names to look for in the media folder (best first).
  // ids: the post's id first, then its other versions' (an edited post's files may carry either).
  function mediaNames(tw, ids) {
    const id = ids[0];
    const ext = arr((tw.extended_entities || {}).media);
    const list = (ext.length ? ext : arr((tw.entities || {}).media)).filter((m) => m && typeof m === 'object');
    return list.map((m) => {
      const video = m.type === 'video' || m.type === 'animated_gif';
      let names = [];
      if (video && m.video_info && Array.isArray(m.video_info.variants)) {
        names = arr(m.video_info.variants)
          .filter((v) => v && /mp4/i.test(String(v.content_type || '')) && typeof v.url === 'string')
          .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0))
          .map((v) => baseName(v.url));
      }
      if (!video) names = [baseName(m.media_url_https || m.media_url)];
      names = names.filter(Boolean).flatMap((n) => ids.map((v) => `${v}-${n}`));
      const mid = idOf(m.id_str || m.id);
      return { key: mid ? `xm-${mid}` : `xm-h${hash(`${id}|${names[0] || ''}`)}`, type: video ? 'video' : 'photo', names };
    });
  }
  // A place: GeoJSON's [longitude, latitude].
  function pointOf(tw) {
    const c = tw.coordinates && Array.isArray(tw.coordinates.coordinates) ? tw.coordinates.coordinates.map(Number) : null;
    if (c && c.length === 2 && c.every(Number.isFinite)) return { lat: c[1], lon: c[0] };
    const g = tw.geo && Array.isArray(tw.geo.coordinates) ? tw.geo.coordinates.map(Number) : null;
    if (g && g.length === 2 && g.every(Number.isFinite)) return { lat: g[0], lon: g[1] };
    return { lat: null, lon: null };
  }

  // ═══════════════════════════════════════════════════════════ read
  async function read(source, opts) {
    const o = opts || {};
    const report = { pages: [], zone: 'UTC', merged: 0, missingFiles: 0, notInBackup: 0, undated: 0, edits: 0, longPosts: 0, warnings: [] };
    const answer = (problem, records) => ({ ok: !problem, problem, format: 'json', posts: [], media: [], albums: [], ...records, report });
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
    const zone = o.timeZone || undefined;
    try {
      stopIfCancelled();
      const listing = await source.list();
      let found = (Array.isArray(listing) ? listing : []).map((it) => it && fileOf(it.path)).filter(Boolean);
      if (!found.some((f) => f.kind === 'tweets' || f.kind === 'grailbird')) return answer('no-backup');
      // Today's archive holds the older one's posts too: Grailbird files only count when there is no tweets.js.
      if (found.some((f) => f.kind === 'tweets')) found = found.filter((f) => f.kind !== 'grailbird');
      // account.js also holds the email address: it is only opened when there is no manifest.js.
      if (found.some((f) => f.kind === 'manifest')) found = found.filter((f) => f.kind !== 'account');
      found.sort((a, b) => a.order - b.order || a.root.localeCompare(b.root) || a.n - b.n);
      const media = indexMedia(listing);
      const total = found.length;
      progress(0, total);

      const read = [];
      const me = { id: '', name: '' };
      const notes = [];
      for (let i = 0; i < found.length; i++) {
        stopIfCancelled();
        const f = found[i];
        let text;
        try {
          text = await source.text(f.path);
        } catch {
          return answer('unreadable');
        }
        const list = readJs(text);
        if (!list) {
          if (f.kind === 'tweets' || f.kind === 'grailbird') return answer('unreadable');
          continue; // a side file that can't be read only loses what it adds
        }
        if (f.kind === 'manifest' || f.kind === 'account') {
          // manifest.js: userInfo { accountId, userName }; account.js: account { accountId, username };
          // the older archive's js/user_details.js: { id, screen_name }.
          const a = (list[0] && (f.grail ? list[0] : f.kind === 'manifest' ? list[0].userInfo : list[0].account)) || {};
          me.id = me.id || idOf(f.grail ? a.id : a.accountId);
          const name = f.grail ? a.screen_name : f.kind === 'manifest' ? a.userName : a.username;
          me.name = me.name || (/^[A-Za-z0-9_]{1,15}$/.test(name || '') ? name : '');
        } else if (f.kind === 'notes') {
          for (const x of list) {
            const n = x && (x.noteTweet || x);
            const core = n && n.core;
            const at = n && parseTime(n.createdAt);
            if (core && typeof core.text === 'string' && at != null) notes.push({ at, text: core.text, urls: arr(core.urls), used: false });
          }
        } else read.push({ f, list });
        progress(i + 1, total);
        await new Promise((r) => setTimeout(r, 0)); // the window stays responsive
      }

      // Edited posts: X keeps every version; only the latest comes in, known by the first version's id.
      const all = [];
      for (const { f, list } of read) {
        const page = { path: f.path, kind: f.kind, entries: list.length, dated: 0, fastPath: true };
        report.pages.push(page);
        for (const x of list) {
          const tw = x && typeof x === 'object' ? x.tweet || x : null;
          if (!tw || typeof tw !== 'object') continue;
          const id = idOf(tw.id_str || tw.id);
          if (!id) continue;
          all.push({ tw, id, page });
        }
      }
      const have = new Set(all.map((x) => x.id));
      const byId = new Map(all.map((x) => [x.id, x.tw]));
      const chainOf = (tw) => {
        const ei = tw.edit_info || {};
        const ids = arr((ei.initial || (ei.edit && ei.edit.editControlInitial) || {}).editTweetIds).map(idOf).filter(Boolean);
        return ids.length > 1 ? ids : null;
      };
      const firstOf = new Map(); // a post's id → the id of its first version
      const stale = new Set();
      for (const { tw } of all) {
        const ids = chainOf(tw);
        if (!ids) continue;
        const latest = [...ids].reverse().find((v) => have.has(v));
        for (const v of ids) {
          firstOf.set(v, ids[0]);
          if (latest && v !== latest) stale.add(v);
        }
      }
      report.edits = [...stale].filter((v) => have.has(v)).length;
      stopIfCancelled();
      // Each edited post's versions, listed once (looking through them all for every post took seconds).
      const versions = new Map(); // the first version's id → the ids of them all
      for (const [v, f] of firstOf) {
        if (!versions.has(f)) versions.set(f, []);
        versions.get(f).push(v);
      }
      // A long post's words as they are compared, cleaned once each (not once for every post: half a minute, frozen).
      const bare = (t) => norm(unescape(String(t || '').replace(/https:\/\/t\.co\/\w+/g, '')));
      const headOf = (n) => n.head ?? (n.head = bare(n.text).replace(/^(@[A-Za-z0-9_]{1,15} )+/, ''));
      // The first unused one in the file written within 5 seconds of one of these times that starts with these words.
      // They are looked up by time: going through them all for every post took seconds in a big archive.
      notes.forEach((n, i) => (n.nth = i));
      const byTimeWritten = [...notes].sort((a, b) => a.at - b.at);
      const noteOf = (times, start) => {
        let best = null;
        for (const t of times) {
          let lo = 0;
          for (let hi = byTimeWritten.length; lo < hi; ) {
            const mid = (lo + hi) >> 1;
            if (byTimeWritten[mid].at < t - 5000) lo = mid + 1;
            else hi = mid;
          }
          for (let n; (n = byTimeWritten[lo]) && n.at <= t + 5000; lo++) {
            if (!n.used && (!best || n.nth < best.nth) && headOf(n).startsWith(start)) best = n;
          }
        }
        return best;
      };

      const posts = [];
      const items = [];
      const byKey = new Map();
      const places = new Map();
      const placeOf = async ({ lat, lon }) => {
        if (lat == null || lon == null || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0) || typeof o.placeName !== 'function') return null;
        const k = `${lat.toFixed(3)},${lon.toFixed(3)}`;
        if (!places.has(k)) {
          let p = null;
          try {
            p = await o.placeName(lat, lon);
          } catch {
            p = null;
          }
          places.set(k, p && p.name ? { name: String(p.name), address: '', lat: Number(p.lat ?? lat), lon: Number(p.lon ?? lon) } : null);
        }
        return places.get(k);
      };
      const seen = new Set();
      for (let i = 0; i < all.length; i++) {
        const { tw, id, page } = all[i];
        if (i % 500 === 0) {
          if (i) await new Promise((r) => setTimeout(r, 0)); // the window stays responsive, and Cancel is heard
          stopIfCancelled();
        }
        if (stale.has(id)) continue;
        // An edited post is dated when it was first posted, not when it was last edited.
        const firstTw = firstOf.has(id) ? byId.get(firstOf.get(id)) : null;
        const msLast = parseTime(tw.created_at);
        const ms = (firstTw && parseTime(firstTw.created_at)) ?? msLast;
        const when = ms == null ? null : clockAt(ms, zone);
        if (!when) {
          report.undated++;
          page.undated = (page.undated || 0) + 1;
          continue;
        }
        page.dated++;
        const key = `xp-${firstOf.get(id) || id}`;
        if (seen.has(key)) {
          report.merged++; // the same post twice (two downloads in one folder)
          continue;
        }
        seen.add(key);
        // A post longer than 280 characters: its whole words are in note-tweet.js, written within a
        // few seconds of it and starting the same way.
        const range = arr(tw.display_text_range).map(Number);
        const shown = range[0] > 0 && range[0] < 400 ? Array.from(String(tw.full_text || '')).slice(range[0]).join('') : String(tw.full_text || '');
        const short = norm(unescape(shown.replace(/https:\/\/t\.co\/\w+/g, ''))).replace(/…$/, '').replace(/^(@[A-Za-z0-9_]{1,15} )+/, '').slice(0, 60);
        const grail = page.kind === 'grailbird';
        const note = short.length >= 10 ? noteOf([ms, msLast], short.slice(0, 40)) : null;
        if (note) {
          note.used = true;
          report.longPosts++;
        }
        const kind = kindOf(tw, me);
        let { text, links } = wordsOf(tw, note ? note.text : null, note ? note.urls : null);
        if (kind.cut && text.startsWith('RT @')) text = tidy(text.replace(/^RT @[A-Za-z0-9_]{1,15}:\s?/, ''));
        // Older replies (and the older archive) keep the name replied to at the start of the words; it
        // is said once, in the "Replying to" line (and a thread's own name isn't said at all).
        const to = String(tw.in_reply_to_screen_name || '');
        if (/^[A-Za-z0-9_]{1,15}$/.test(to) && lower(text).startsWith(`@${lower(to)} `)) text = tidy(text.slice(to.length + 2));
        const keys = [];
        for (const m of mediaNames(tw, [id, ...(versions.get(firstOf.get(id)) || []).filter((v) => v !== id)])) {
          const file = m.names.map((n) => media.get(n)).find(Boolean) || null;
          // The older archive (before 2018) never held pictures: they are only on X's servers.
          if (grail && !file) {
            report.notInBackup++;
            continue;
          }
          const had = byKey.get(m.key);
          if (had && !had.path && file) {
            // The same picture in another post (a repost of your own), whose copy is in the folder.
            Object.assign(had, { path: file.path, size: file.size });
            report.missingFiles--;
          }
          if (!had) {
            if (!file) report.missingFiles++;
            const item = { key: m.key, type: m.type, path: file ? file.path : '', size: file ? file.size : 0, time: when.time, day: when.day, taken: null, album: { key: '', name: '', kind: 'none' }, caption: '', story: false, postKey: key, postOnly: true };
            byKey.set(m.key, item);
            items.push(item);
          }
          if (!keys.includes(m.key)) keys.push(m.key);
        }
        const cat = text || keys.length || links.length ? kind.cat : 'empty';
        const place = await placeOf(pointOf(tw));
        posts.push({ key, time: when.time, day: when.day, cat, by: 'layout', title: kind.title, text, links, media: keys, place, item: '', with: '', event: null, edited: null, url: `https://x.com/i/web/status/${id}` });
      }
      const dated = report.pages.reduce((n, p) => n + p.dated, 0);
      // An archive that can't be dated isn't half-read: nothing comes in until it is.
      if (report.undated > 1 && report.undated > 0.05 * (dated + report.undated)) return answer('dates');
      if (report.undated) report.warnings.push({ code: 'undated-entries', n: report.undated });

      const byTime = (a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
      posts.sort(byTime);
      items.sort(byTime);
      return answer('', { posts, media: items });
    } catch (e) {
      if (e && e.aborted) throw e;
      return answer('unreadable');
    }
  }

  window.LLX = { CATEGORIES, read, parseTime };
})();
