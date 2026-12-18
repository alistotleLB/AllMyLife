# Facebook import groundwork: the build spec

*10 December 2026. Merges the reader design and the app design under `docs/plans/facebook-import.md`. This file is the only brief for three builders (R reader, S server, A app) working in parallel in this worktree on separate files. Where it differs from an earlier draft, this file wins. Line numbers are for LifeLine 1.7.0.*

**Rules for every builder**

- Touch only the files listed for you in section 9. Never read or write `C:\Users\USER\Desktop\My Software\LifeLine` (another session is working there).
- Nothing from Ali's real backup goes into the repo, a test, a log or a report: no post text, names, album names, links or pictures. Tests use only the made-up fixture. Counts are fine.
- No new screen. The guided import, the crowded-layer look and the day-card design wait for Ali's mockup choice. The only UI change here is a plain list inside the existing memory card.
- Everything from a backup is untrusted text: `esc()` every string that reaches markup, `cleanUrl()` every address, never `innerHTML` backup text, never fetch an address found in a backup.
- Run only your own test module while building (`node tests/<yours>.cjs`). Never `npm start` or `npm run app`.

## 1. Decisions

| # | Decision | Reason |
|---|---|---|
| 1 | Two layers, "Facebook posts" and "Facebook photos"; one memory per day per layer; the day's posts live in `posts[]` on that memory | Ali's direction |
| 2 | Eight post categories (section 3). On by default: `photos`, `status`, `link`. Off: `reshare`, `checkin`, `app`, `review`, `wall` | Default on = the backup holds your own words or pictures. Measured: link posts have a median of 85 characters of the person's own words and only 10% have 15 or fewer, so links are on (the reader draft had them off). Ali confirms at the mockups |
| 3 | The photos layer does not follow the post categories. It holds every dated photo and video in the date range, filtered only by its own switches (`photos`, `videos`, `stories`, `albums`) | 900 album photos are also in posts; following categories would split albums in a way nobody could predict |
| 4 | Stories are a separate switch on the photos layer, on by default | They were never posts; 204 here. Ali confirms |
| 5 | Date range is inclusive, by day, as `from` / `to`; both empty = all time | Ali's request |
| 6 | A day is the date printed in the HTML (the export's time zone). JSON times (UTC) are converted to this computer's zone | HTML carries no zone; converting would be a guess. Known cost: years lived far away can land a day late |
| 7 | Entries with nothing in them (`empty`) are never imported and never a choice; they are only counted | 256 here; the backup holds nothing to show |
| 8 | The reader reads JSON exports too, built from published descriptions only | The plan promises both; no real JSON export has been seen, so every JSON field is marked unverified (section 2.6) |
| 9 | The reader never opens a media file. The engine decides photo or video from the first bytes | 91 real files have no extension; one place for the rule |
| 10 | Media is stored under a name made from its content (`fb` + 22 hex of SHA-256) | A cancelled import resumes, the same picture under two paths is stored once, a second import never re-copies |
| 11 | Videos are stored in `data/photos/` under a new `VIDEO_NAME` | Moving the memories folder already carries that folder, even in older builds |
| 12 | Video upload is a streamed `PUT /api/videos/<name>`, cap 2 GB; serving supports Range | Largest real video is 143 MB against today's 40 MB whole-body limit; seeking needs Range |
| 13 | CSP gains `media-src 'self' blob:` | The still picture is taken from the local file before upload. Only LifeLine's own scripts can make a `blob:` address, and `img-src` already allows it |
| 14 | Requests `GET/HEAD /photos/*` no longer count as "active" | A paused video keeps its request open and would delay quitting by 5 s and a folder move by 30 s |
| 15 | Backups include videos in use; big files are streamed into the zip; the 4 GB refusal stays for now | ZIP64 is the chosen answer but is its own step (writer, reader, restore, review) before any full import. Ali's full import is about 2.8 GB and the one-month test 31 MB |
| 16 | The dev source route exists only when server.js is run directly (`node server.js`) with `LIFELINE_IMPORT_DIR` set | The desktop app loads server.js as a module, so it can never serve it; no change to `electron/` needed |
| 17 | Saved file `version` goes 2 to 3; every new field is optional and left out when empty | Old files stay byte-for-byte the same; old undo steps still apply |
| 18 | Post words are mirrored into `notes`, under an ownership rule | Search and older builds keep the words (approved plan); text the person typed is never replaced |
| 19 | A post already in the timeline = same `key` and a day at most 1 apart | The key survives a time-zone change; the day window stops two different short posts years apart from being taken as one. Since 2.1.1, when the key misses, a post with the same words at the same seconds within its quarter hour also counts (`twinSlot` in `import.js`): Facebook's later downloads add headlines that the key includes |
| 20 | A video the browser cannot play (FLV, damaged) is skipped and counted, never stored | Nothing to show; the file stays in the Facebook backup |
| 21 | New layers are created folded when they will hold more than 200 memories | Unfolded, thousands of moments stack into hundreds of rows until the crowded-layer design exists |
| 22 | The engine takes an already-read backup (`options.records`) | The guided screen reads once for "LifeLine found…" and again never; builder A can test without the reader |
| 23 | New app code lives in `public/import.js` (`LLImport`) plus a short section in `app.js` | Keeps `app.js` growth small; pure parts are testable alone |

## 2. The reader: `public/fbimport.js` → `window.LLFacebook` (builder R)

A plain script (no modules, no dependencies, `'use strict'`, wrapped in a function). It must not touch `S`, the DOM of the page, or the network.

```js
LLFacebook.CATEGORIES            // section 3: [{ key, label, hint, default }], in display order
LLFacebook.read(source, opts)    // → Promise<ReadResult>; never throws for a bad backup
LLFacebook.parseDate(text)       // → { time: 'YYYY-MM-DDTHH:mm:ss', day: 'YYYY-MM-DD' } | null   (English form; for tests)
LLFacebook.categorize(post)      // → { cat, by }   (pure; for tests)
// opts: { timeZone: IANA name used for JSON times (default: this computer's), onProgress({ done, total }), signal }
```

### 2.1 The backup source (made by builder A, used by R; duck-typed)
```js
Source = {
  name,                                   // short label, e.g. the folder name or 'dev'
  list():     Promise<[{ path, size }]>,  // every regular file; '/' separators; relative to whatever was picked
  file(path): Promise<Blob | null>,       // exact path from list(); null when gone
  text(path): Promise<string>,            // UTF-8; rejects when gone
}
```

The picked folder may be the export folder, its parent (also a parent holding several downloaded parts), or the activity folder itself. The reader calls `list()` once and builds a lower-case index from each path's **suffix starting at `posts/`, `stories/` or `photos_and_videos/`** to the listed path (first one wins). Pages and media are found through that index, so every layout below and multi-part folders work. A media address in a page (`getAttribute('src')`, never `.src`) is looked up by its own suffix from `posts/` on.

### 2.2 Files read (everything else is ignored: `messages/`, `groups/`, `events/`, `pages/`, comments, profile information, `archive`, `trash`)
| Page (suffix; `.html` or `.json`) | Gives |
|---|---|
| `posts/your_posts__check_ins__photos_and_videos_N` (N = 1, 2…, in number order); older `posts/your_posts_N` | posts |
| `posts/album/N`; older `photos_and_videos/album/N` | album photos: one entry per photo, upload time, caption, "Taken" |
| `posts/your_uncategorized_photos` | photos in no album |
| `posts/your_videos`; older `photos_and_videos/your_videos` | videos |
| `stories/archived_stories` | only marks which files are stories |

If both formats are present, JSON wins. No posts page at all → `ok: false`, `problem: 'no-backup'`.

### 2.3 Result
```js
ReadResult = {
  ok: true | false,
  problem: '' | 'no-backup' | 'dates' | 'unreadable',     // set when ok is false; posts and media are then []
  format: 'html' | 'json',
  posts:  [Post],        // sorted by time; includes cat 'empty'
  media:  [MediaItem],   // one per file, sorted by time
  albums: [{ key, name, kind, count, description }],
  report: { pages: [{ path, kind, entries, dated, fastPath }], zone: '+hh:mm' | '', merged, missingFiles, notInBackup, undated,
            warnings: [{ code, n }] }   // codes: 'fallback-layout', 'titles-not-english', 'locale-dates', 'json-unverified', 'undated-entries'
}
Post = {
  key:   'fbp-<hash>-<q>',          // 2.5
  time:  '2019-03-02T21:05:30',     // clock time, no zone
  day:   '2019-03-02',
  cat:   one of the 8 keys, or 'empty',
  by:    'title' | 'layout',
  title: 'shared a link.',          // the owner's name removed; '' when none
  text:  '',                        // plain text, \n line breaks
  links: [{ url, label }],          // http(s) only, redirect unwrapped; label '' when it is just the address
  media: ['fbm-…'],                 // keys into ReadResult.media, in page order
  place: { name, address, lat, lon } | null,
  item:  '',                        // name of the shared Page, app story or book
  with:  '',                        // the tag line as written
  event: { start } | null,
  edited: time | null,
  url:   '',                        // the post's own page: the facebook.com https address its date links to
                                    // (an opaque facebook.com/dyi/l/?l=… that opens the post once signed in); '' when none
}
MediaItem = {
  key:   'fbm-<digits>',            // the number that ends the file name (before any extension); if none: 'fbm-h' + cyrb53(suffix path)
  type:  'photo' | 'video',         // what the page says (img or video); the engine checks the bytes
  path:  '…',                       // exact path for source.file(); '' when the file is not in the listing (counted in missingFiles)
  size:  0,                         // from list()
  time, day,                        // upload time from its page; replaced by its earliest post's time when it is in a post
  taken: time | null,               // kept, not used for the day
  album: { key, name, kind },       // kind: 'named' | 'mobile' | 'timeline' | 'profile' | 'cover' | 'instagram' | 'untitled' | 'none'; key '' and name '' for 'none'
  caption: '',                      // '' when it only repeats its post's text
  story: false,
  postKey: 'fbp-…' | null,
}
```

Album `key` = `'a' + cyrb53(name)` in base 36 (says nothing personal). Album name comes from the page (`<title>` / first header line; JSON `name`), never from the folder name. Kinds come from the English names (Mobile uploads, Timeline photos, Profile pictures, Cover photos, Instagram Photos, Untitled album) and fall back to `named`.

### 2.4 HTML parsing (`new DOMParser().parseFromString(text, 'text/html')`: inert, nothing runs or loads)
Facebook's class names change between exports, so they are hints only. The class-free path below gave the identical result on all 4,706 real entries and on every page type.

1. **Container.** `[role="main"]`, accepted when at least 90% of its element children end in a date. Otherwise (fallback, `fallback-layout` warning): for every text node that parses as a date, climb while it is still the last text of the ancestor, one vote to each ancestor's parent; the most-voted element is the container. A page with no entries is valid and empty.
2. **Entry.** Footer = last child whose text is a date (the post time). Of the other children: two or more → title, then body; exactly one → a title if it holds only text (no `div`, `img`, `video`, `table`), else the body.
3. **Flat media entry** (album, uncategorized, videos pages): the body's own children include `a > img`, `video` or `table`. Media = that `img`/`video`; caption = the `div` after it; `taken` = the value of the first table row whose value parses as a date. **Read nothing else from the table.** Those tables print the upload IP address and camera details beside every item; they must never reach a record.
4. **Sectioned entry** (posts): sections are the element children of the body's single wrapper `div`. A section whose children contain further `div`s is the attachments; one whose children hold text, `br`, `a` or `span` directly is text. The last text section is the post; a text section before another section, with exactly one child, is the tag line (`with`). Empty sections are skipped.
5. **Text.** In the text section, a child that is 1 to 3 words followed by a full date is the edited stamp (`edited`), not text. The rest: text nodes as they are, `<br>` → `\n`, a blank line between child `div`s (never `innerText`). Then a tag `@[<id>:<type>:<name>]` → its name (`\:` in a name → `:`), non-breaking space → space, trim line ends, 3+ newlines → 2, trim, NFC. A page's `<base>` tag is removed before parsing (the app's CSP forbids it, and the reader never uses it). An `a` in the text becomes its label, or its full `href` when the label is the address shortened (no scheme, cut with `…`).
6. **Attachment blocks**, by content: `img[src]`/`video[src]` with a relative path → own media (the nearest `div` around it holds, in order, album name or video title, then caption) · `video[src]` starting `http` → not in the backup (`notInBackup++`, no MediaItem, still counts as "own media" for the category) · text matching `(-?\d+\.\d+, -?\d+\.\d+)` or `^Place:` → place (name from the `a`, coordinates, `^Address:` line) · a line that is or contains a date after `From` → event · `a[href^=http]` with no media inside → link (unwrap `l.facebook.com` / `lm.facebook.com` / `facebook.com/l.php` / `/flx/warn/` through their `u` parameter; drop `fbclid`) · an `a` whose `href` is not http(s) (`javascript:`, `data:`…) is ignored, label and all · other text → `item` · nothing → an empty slot (someone else's content).
7. **Owner's name** = the word sequence most titles start with. It is cut from titles and never stored or returned.
8. **Twins.** Two posts with the same `time` and the same non-empty `text` are one post: keep one, with the union of their media (`merged++`; 12 in the real backup).
9. **Stories.** Files listed by `stories/archived_stories` get `story: true`.
10. **Health.** Per page: entries found, entries dated, fast path or fallback. A page that doesn't end in `</html>` (cut short, or empty) → `ok: false`, `problem: 'unreadable'`. Any page with more than one undated entry and more than 5% undated → `ok: false`, `problem: 'dates'`: import nothing rather than half. Up to that, undated entries are left out and counted (`undated-entries` warning). The fast path and the fallback allow the same one odd child.

**Dates.** One form everywhere in English exports: `Mon DD, YYYY h:mm:ss` + `am`/`pm` (`12:..am` is hour 0). Rule: `^(\p{L}{3,})\.? (\d{1,2}), (\d{4}),? (\d{1,2}):(\d{2})(?::(\d{2}))? ?([ap])\.?m\.?$`, case-insensitive, month by its first three letters. If under 95% of footers parse that way: pull out the 4-digit year, the time and am/pm marker, the remaining number as the day and the remaining word as the month; match month words against tables built at run time from `Intl.DateTimeFormat(locale, { month: 'short' | 'long' })` for about 30 common locales and use the locale in which every month word on the page resolves (`locale-dates` warning). Two locales that both fit but read a word as different months (Polish and Croatian `listopada`) decide nothing. All-number dates: settle day/month order by a value over 12, else fail. A page read in another language, or not fully dated, is read again with the reader chosen from the date lines of all such pages together (a one-month album page can't tell Polish from Croatian, a small page day/month order); the better reading of each page is kept. `report.zone` is the `UTC+hh:mm` printed in the page header, kept for information only.

### 2.5 Keys
`cyrb53` (the well-known 53-bit string hash, seed 0), written in base 36. `norm(s)` = NFC, runs of white space → one space, trimmed.

- Post: `'fbp-' + cyrb53([norm(title), norm(text).slice(0, 300), media keys sorted and joined by ',', first link url or '', place name or '', item].join('|')) + '-' + q`, with `q = (minute % 15) * 60 + second`. `q` is the same in every time zone, so a backup made elsewhere gives the same key. Keys are made after the twin merge. An edited text gives a new key (accepted).
- Media: the file's own Facebook number (unique across all 4,237 real files).

### 2.6 JSON (unverified: built from public descriptions, never checked against a real export; add the `json-unverified` warning)
- Posts file: an array of `{ timestamp, title?, data?: [{ post }, { update_timestamp }], attachments?: [{ data: [ … ] }], tags?: [{ name }] }`. Attachment data items: `{ media: { uri, creation_timestamp, title, description, media_metadata: { photo_metadata: { exif_data: [{ taken_timestamp }] } } } }`, `{ external_context: { url, name, source } }`, `{ place: { name, coordinate: { latitude, longitude }, address, url } }`, `{ event: { name, start_timestamp } }`, `{ text }`, `{ name }`.
- Album: `{ name, photos: [media], description }`. Videos: `{ videos_v2: [media] }` (older: `videos`). Uncategorized: `{ other_photos_v2: [media] }`. Stories file shape is unknown: read it only if it parses to a list of items with `media.uri` or `uri`; otherwise no item is marked as a story.
- Mapping: `timestamp` (Unix seconds, UTC) → `time`/`day` in `opts.timeZone`; `data[].post` → `text`; `media.title` → album name; `media.description` → caption; `external_context.url` → link (`name` → label); `place` → place; `event.start_timestamp` → event; `{ name }` → `item`; `tags` → `with`; an attachment with no data → empty slot; `media.uri` → looked up like an HTML `src`. Read only the fields named here: never `upload_ip` or any other metadata.
- **Text repair:** Facebook writes UTF-8 bytes as Latin-1 characters. For every string: if all code points are ≤ 255, decode those bytes as strict UTF-8; on failure keep the original.
- The same categories, keys, twin rule and health check apply. A page that cannot be parsed at all (broken JSON, an HTML page with no entry container) → `ok: false`, `problem: 'unreadable'`. Not known: whether keys match the HTML of the same account exactly (line breaks, link form).

## 3. Categories

`LLFacebook.CATEGORIES`, in this order. Counts are Ali's backup after the twin merge (4,694 entries; other/unknown = 0).

| key | label | hint (one line under it) | default | posts |
|---|---|---|---|---|
| `photos` | Photos and videos you posted | Posts with your own pictures or videos, and what you wrote with them | on | 872 |
| `status` | Things you wrote | Status updates: posts that are just your words | on | 2,151 |
| `link` | Links you shared | Web links, with your comment | on | 1,000 |
| `reshare` | Things you shared from other people | Their posts, photos, videos, events and "memories". The backup keeps only your comment, not the original | off | 251 |
| `sticker` | Stickers | Posts that are only a sticker, such as one of your avatar (added in 2.8.2) | off | 0 |
| `checkin` | Check-ins | Posts that only say where you were | off | 6 |
| `app` | Apps, games and automatic posts | Quiz results, "added a book", posts made by other apps | off | 63 |
| `review` | Recommendations and reviews | Places and Pages you recommended or reviewed | off | 90 |
| `wall` | Posts on friends' timelines | What you wrote on someone else's profile | off | 5 |
| `empty` | (not in `CATEGORIES`) | entries with nothing in them | never | 256 |

Defaults: 4,023 posts on about 2,350 days. Everything: 4,438 posts on 2,499 days, at most 18 on one day.

**Detection: first match wins.** "Own media" = an `img`/`video` attachment of the person's own (including a video that is only a web address). Titles are English with the name removed; posts are processed in time order.

1. `review`: title `^(recommends|doesn't recommend|reviewed) `.
2. `wall`: title `^wrote on .+'s (profile|timeline|wall)`.
3. `app`: title `^posted something via X` where X is not Facebook's own (Facebook, Facebook for …, Instagram, Messenger); or `^added .+ to (books|movies|tv shows|music)`; or `^marked (him|her|them)sel(f|ves) safe`; or a link to `apps.facebook.com`.
4. `reshare`: title `^shared a memory`; or own media that all belongs to an earlier post already.
5. `photos`: any own media, whatever the title.
6. Title `^shared ` (not "shared a link"): `reshare` when there is a comment, event or named item; otherwise `empty`.
7. `link`: a link attachment.
8. `reshare`: an event block; or a title plus an empty slot.
9. `app`: a named-item block.
10. `checkin`: title `^(was|is) (at|in) `; or a place and no words.
11. `link`: the text is nothing but web addresses.
12. `status`: any words (it keeps its place, if any).
13. `empty`: nothing left.

`by` is `'title'` when a title rule decided, else `'layout'`. **Other languages:** when fewer than half the titles match any English pattern above, skip the title rules (1, 2, and the title parts of 3, 4, 6, 10) and add the `titles-not-english` warning. Layout still sorts every entry; on the real backup this moves 3.4% of entries to a coarser category and none to unknown. A screen should hide a category that found nothing.

## 4. Server: `server.js` (builder S)

### 4.1 Constants
`MAX_VIDEO = 2 * 1024 ** 3` · `VIDEO_NAME = /^[a-z0-9]{6,40}\.(?:mp4|webm)$/` (`PHOTO_NAME` is unchanged) · `MIME` gains `.mp4` → `video/mp4` and `.webm` → `video/webm` · `CSP` gains `"media-src 'self' blob:"`.

### 4.2 `PUT /api/videos/<name>` (new `handleVideoUpload`; never uses `readBody`)
Checks, in this order, with the answer when one fails:

1. `fromThisMachine` → 403 · `frozen` → 503 · method PUT → 405 · name matches `VIDEO_NAME` → 400 · `Content-Type` starts with `video/` → 415.
2. `Content-Length` present and a whole number → 411 · not 0 → 400 · not over `MAX_VIDEO` → 413, before reading a byte.
3. First bytes: `.mp4` needs `ftyp` at offset 4, `.webm` needs `1A 45 DF A3` at 0 → 415.
4. More bytes than declared → 413 · the request ends early or the size differs from `Content-Length` → 400 · disk full (`ENOSPC`) → 507 · `frozen` became true while it was arriving → 503.
5. Stored → 200 `{ "ok": true, "file": "<name>", "size": n }`.

Stream the body into `photos/<name>.<pid>-<seq>.tmp`, then swap it in with the same retry loop as `writeAtomic` (factor that loop out as `swapIn(tmp, file)`). Every failure path removes the temp file. An existing file of that name is replaced (names are content hashes).

### 4.3 `GET/HEAD /photos/<name>`
- `PHOTO_NAME`: as today.
- `VIDEO_NAME`: `stat` for the size (404 when gone); always `Accept-Ranges: bytes`, `Content-Type` from `MIME`, the same immutable `Cache-Control`, `nosniff`. No `Range`: 200, `Content-Length`, the file streamed. `Range: bytes=a-b`, `a-` or `-n` (one range only): 206 with `Content-Range: bytes a-b/size` and `Content-Length`, streamed with `fs.createReadStream({ start, end })`. A malformed, multi-part or out-of-range header: 416 with `Content-Range: bytes */size`. HEAD: headers only. A closed connection destroys the stream. Never read a whole video into memory.
- The `active` counter (line 528) must not count `GET`/`HEAD` requests to `/photos/*`.
- `/api/where` gains `free`: bytes free for the data folder (`fs.promises.statfs`, `bavail * bsize`), or `null` when it cannot be read. `dataDir` stays.

### 4.4 Dev import source (read-only)
Enabled only when `require.main === module` **and** `LIFELINE_IMPORT_DIR` names an existing folder. Otherwise both routes answer 404, exactly like any unknown path under `/api/`.

- `GET /api/import-src/list` → 200 JSON `[{ "p": "<path with />", "s": <bytes> }]` for every regular file under the folder (recursive; links and junctions are not followed).
- `GET|HEAD /api/import-src/file?p=<relative path>` → 200, the file streamed, `Content-Type: application/octet-stream`, `Content-Length`.
- Both: `fromThisMachine` (403); `Sec-Fetch-Site: cross-site` → 403; other methods 405; headers `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: same-origin`.
- Containment for `p`: refuse `\0`, an absolute path, a drive letter, a leading `\\` (400); `path.resolve(root, p)` must start with `root + sep`; `fs.realpath` of the file must start with `realpath(root) + sep`; regular files only. Anything else: 404. No route ever writes there.

### 4.5 Backups
- `photosInUse` → `mediaInUse`: also every `ev.videos[].file` and `ev.videos[].poster`.
- `backupContents` keeps names matching `PHOTO_NAME` or `VIDEO_NAME`; returns `photos` (not thumbnails, not videos) and `videos`. `?check` answers `{ ok, photos, videos, bytes }`. Videos go into the zip as `photos/<name>`, stored (not deflated).
- `writeZip`: a file over 8 MB is streamed in two passes (checksum in chunks with a running CRC, then header and chunks); sizes from `stat`. The zip stays a plain zip, byte-compatible with today's reader and the `backup` check.
- `ZIP_LIMIT` and the 413 / `TOO_BIG` refusal stay. `README_TXT` and the refusal text say "photos and videos". `--backup-to` shares all of this.

## 5. Saved format and loader (builder A)

`freshData()` writes `version: 3`. All new fields are optional and **left out when empty**. Readers use `ev.posts || []`, `ev.videos || []`, `ev.source || null`.

```json
{ "source": { "kind": "facebook", "part": "posts", "day": "2019-03-02" },
  "posts":  [{ "id": "p1", "key": "fbp-…-615", "time": "2019-03-02T21:05:30", "cat": "photos", "title": "added a new photo.", "text": "…",
               "links": [{ "url": "https://…", "label": "" }], "place": { "name": "…", "lat": 6.45, "lon": 3.39 }, "item": "", "with": "",
               "photos": ["ph1"], "videos": ["v1"] }],
  "videos": [{ "id": "v1", "file": "fb3a…e1.mp4", "poster": "fb3a…e1.thumb.jpg", "w": 1280, "h": 720, "dur": 12.4, "size": 2900000,
               "key": "fbm-…", "time": "…", "cap": "", "album": "", "story": true }],
  "photos": [{ "id": "ph1", "file": "fb77…0a.jpg", "thumb": "fb77…0a.thumb.jpg", "w": 960, "h": 720,
               "key": "fbm-…", "time": "…", "cap": "", "album": "Lagos weekend", "story": true }] }
```

- `source.part`: `posts` (a day on the posts layer) or `media` (a day on the photos layer). It marks the day's home memory; later imports find it by `source`, not by layer, title or date, so moving or renaming keeps working.
- `posts` exists only on posts-layer days; a post points at photos and videos **in the same memory** by id. A photos-layer day has no `posts`.
- The posts day and the photos day each hold their own photo object naming the **same file**. Backups work by file name, so nothing is doubled.
- Post links are not copied into `ev.links`.
- **One post's own details (added 11 Dec 2026):** in the day sheet each post can be edited on its own (pictures and the "More details" fields) or deleted. Its color code, people, tags and linked memories are saved on the post (`colorId`, `people`, `tags`, `related`), its place and links in its existing `place` and `links`. A day counts as having a detail when the day itself or any of its posts does (filters, counts, search, the map, linked memories, the color badge: the day's own code, else the first coded post's).
- **`removedImports`** (top level): the keys of posts you deleted (`posts`) and of pictures that left an imported day (`postMedia` from a posts day, `media` from a photos day; a picture another post still shows stays and isn't remembered). `plan()` skips deleted posts, leaves `postMedia` pictures off posts, and skips `media` pictures on the photos layer (`removed`, `mediaRemoved` in its result; `posts.removed` and `photos.removed` in the run's result); a picture still on a photos-layer day counts as already in, not removed. Deleting a day's last post takes the day away unless it holds something you gave it (a note, links, people, a color code or fill, a place, linked memories; not tags, since every imported day has the import's own).

### 5.1 `normalize()` (inside the event map, line 452) and `idsSafe()` (line 1084)
| Field | Rule |
|---|---|
| `source` | kept only if `kind` matches `/^[a-z]{1,20}$/`, `part` is `posts` or `media`, and `cleanD(day)` is a full day |
| photo extras | `key` `/^[A-Za-z0-9:._-]{1,96}$/`; `keys` (other keys of the same file, when a backup holds it twice; up to 20 of the same pattern); `time` `/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/`; `cap` ≤ 2,000; `album` ≤ 120; `story` only when `true`. Each written only when non-empty |
| `videos` | own `idFixer()`; keep items whose `file` matches `VIDEO_NAME`; `poster` must match `PHOTO_NAME` and contain `.thumb.`, else `''`; `w`, `h` 0–20,000; `dur` 0–1e6 rounded to 0.1; `size` a whole number ≥ 0; extras as for photos; at most 200 |
| `posts` | own `idFixer()`; at most 1,000 |
| `post.key`, `post.time` | patterns above, else `''` |
| `post.cat` | `/^[a-z][a-z0-9-]{0,23}$/`, else `'other'` (a pattern, so a newer build's categories survive) |
| `post.title` ≤ 200 · `post.text` ≤ 70,000 · `post.item` ≤ 200 · `post.with` ≤ 300 | strings; the last two written only when non-empty |
| `post.links` | each `{ url: cleanUrl(url), label ≤ 300 }`; dropped when not http(s) or over 2,048 characters; at most 10; left out when empty |
| `post.place` | `cleanPlace()`; `cc` kept only when it is a valid code (a place picked in Edit post has one); left out when null |
| `post.colorId`, `post.people`, `post.tags`, `post.related` (11 Dec: one post edited in the day sheet) | `colorId` through `colorId.ref`; `people` through `personId.ref`, no repeats; `tags` through `cleanTags`; `related` through `eventId.ref` once every memory is read, never the post's own day; each left out when empty |
| `removedImports` (top level, 11 Dec) | `{ posts: [post keys], media: [picture keys taken off photos-layer days], postMedia: [picture keys taken off posts-layer days] }`, each key matching the key pattern, no repeats, at most 100,000 (the newest kept); left out when all are empty |
| `post.photos`, `post.videos` | each id through that memory's `photoId.ref` / `videoId.ref`; kept only if it exists in this memory; no repeats |

`idsSafe()` adds: video and post ids match `ID_OK`; `file` matches `VIDEO_NAME`; `poster` is `''` or matches `PHOTO_NAME`; post refs (pictures, people, linked memories, color code) match `ID_OK`. `VIDEO_NAME` is a second constant in `app.js`, identical to the server's.

### 5.2 Notes, title and search
- `LLImport.mirror(ev)`: per post, its text; if none, the first link's label or address (cut to 200); if none, the title. Posts joined by a blank line. For a photos day: album names and captions.
- **Ownership rule:** the importer sets `ev.notes = mirror(ev)` only when notes is empty or still equals the mirror from before its change. The same for the title with `LLImport.autoTitle(ev)`.
- The card shows the notes paragraph only when `ev.notes !== LLImport.mirror(ev)`.
- `matches()` (line 632) also searches `posts[].text/title/item/with/links` and photo and video `cap`/`album`.

**Older builds (release notes only, nothing to build):** LifeLine 1.7 opens such a file and shows the words (notes) and photos. Once it saves, `source`, `posts`, `videos` and the photo extras are gone from the file, and video files stay in `photos/` unused. Importing again then adds complete days beside the stripped ones (media is not copied twice).

## 6. The import engine (builder A): `public/import.js` → `window.LLImport`, plus glue in `app.js`

`index.html` loads `flags.js`, `fbimport.js`, `import.js`, `app.js`, in that order. `app.js` checks `window.LLImport` and `window.LLFacebook` before use, so a missing file never stops the app.

```js
LLImport.folderSource(files)          // Source from an <input webkitdirectory> FileList or an array of File (path = webkitRelativePath)
LLImport.devSource()                  // Source over /api/import-src/*; rejects with a plain message when the route answers 404
LLImport.memorySource(name, map)      // Source from { path: Blob | string }; for tests
LLImport.sniff(blob)                  // → { kind: 'photo' | 'video' | null, type: mime, ext }  from the first 16 bytes
LLImport.mediaId(blob, kind)          // → 'fb' + 22 hex of SHA-256: whole file for photos; size + first and last 1 MB for videos
LLImport.poster(blob)                 // → { poster: Blob | null, w, h, dur } | null when it cannot be played
LLImport.putVideo(name, blob, { onProgress, signal })   // XMLHttpRequest PUT /api/videos/<name>; rejects with { status }
LLImport.filter(records, options)     // → { posts, media, filteredOut }   (pure)
LLImport.plan(filtered, existing)     // → what to add and copy (pure); existing = keys already in the timeline
LLImport.summary(records, { names })  // → scan summary (pure; below)
LLImport.autoTitle(ev), LLImport.mirror(ev)
```

`sniff`: `FF D8` → jpg · `89 50 4E 47` → png · `GIF8` → gif · `RIFF….WEBP` → webp · `ftyp` at 4 → mp4 · `1A 45 DF A3` → webm · anything else → `null`. The blob is re-wrapped with the real type before use (fixes files with no extension).

`poster`: an off-page `<video muted playsinline preload="auto">` on `URL.createObjectURL(blob)`; wait for `loadeddata` (8 s); an error, a timeout or `videoWidth === 0` → `null` (unplayable). If the length is over 2 s, seek to `min(1, duration × 0.25)` (4 s limit, else use the first frame). Draw to a canvas at most 640 px wide, `toBlob('image/jpeg', 0.85)`. Clear `src`, `load()`, revoke the address. One video at a time.

### 6.1 Options and result
```js
options = {
  records: null,                         // a ReadResult already read; else the engine calls LLFacebook.read(source)
  categories: 'default' | 'all' | [keys],   // posts layer; [] = no posts layer. 'default' = CATEGORIES with default true
  mediaLayer: true,                      // build the photos layer
  photos: true, videos: true,            // copy this kind of file at all (both layers)
  stories: true,                         // photos layer only
  albums: 'all' | [album keys],          // photos layer only; items in no album are always included
  from: '' , to: '',                     // '' | 'YYYY' | 'YYYY-MM' | 'YYYY-MM-DD'
  layers: { posts: 'Facebook posts', media: 'Facebook photos' },
  tag: 'Facebook', fold: 'auto' | true | false, dryRun: false, signal, onProgress,
}
result = {
  ok, cancelled,
  reason: '' | 'needs-server' | 'busy' | 'no-backup' | 'unreadable' | 'bad-range' | 'too-big' | 'disk-full' | 'moving'
        | 'server-gone'   // the server stopped answering during the copy; nothing was built
        | 'not-saved',    // built and committed (one Undo step), but the save didn't land; saving keeps trying
  plan:   { memories, posts, photos, videos, bytes },
  made:   { postDays, mediaDays }, extended: { days },
  posts:  { added, already, filteredOut, empty, byCategory: { key: n } },
  photos: { copied, reused, failed }, videos: { copied, reused, failed, unplayable, tooBig },
  ms:     { read, media, build, save, total },
  layerIds: { posts, media }, eventIds: [], problems: [{ code, n }],   // the reader's warnings, plus 'photos-failed',
  // 'videos-failed', 'videos-unplayable', 'videos-too-big', 'low-space' (n = bytes short), 'day-full' (posts or videos past a day's 1,000 / 200)
}
```

**Date range.** `from` is widened to its first day and `to` to its last (`2014-12` means 1 to 31 December 2014); a record is in when `from ≤ record.day ≤ to`, compared as text. `''` leaves that end open. `from` after `to` → `reason: 'bad-range'`. Posts are filtered by the post's day, photos-layer items by the item's day (a file in a post has its post's day, so the two layers agree). A post in range always brings its own media to the posts layer.

**Scan summary** (`LLImport.summary`): `{ format, posts: { total, days, first, last, empty, byCategory, byYear: { '2014': { total, byCategory } }, withPhotos, withVideos }, media: { photos: { n, bytes }, videos: { n, bytes }, stories, days, byYear, albums: [{ key, kind, photos, videos, name? }], missingFiles, notInBackup }, report }`. Album names appear only with `names: true`.

### 6.2 Steps of `runImport(source, options)` in `app.js`
1. **Guards.** `Store.mode === 'server'` (`needs-server`), not `Store.blocked`, not already `S.importing` (`busy`). Set `S.importing = true`; clear it in `finally`. `Store.refresh` returns early while it is set.
2. **Read** (unless `options.records`). `ok: false` → `reason` from `problem` (`no-backup`, else `unreadable`), nothing changed.
3. **Filter** (`LLImport.filter`): categories (never `empty`), date range, media switches, stories, albums.
4. **Plan** (`LLImport.plan`). A post is already in when the timeline holds the same `key` on a day at most 1 away (decision 19); a photos-layer item when its `key` is in a `source.part: 'media'` memory. A post that is in but lacks some of its media (an earlier run with `videos: false`) gets only the missing media. `dryRun` returns here. Refuse with `too-big` when the projected file passes 80% of `MAX_JSON` (all in UTF-8 bytes; a post's words count twice, for the notes mirror, and captions and album names are counted). When `plan.bytes × 1.1` is more than `/api/where`'s `free`, add the `low-space` problem but go on: files an earlier, cancelled run copied are counted there but take no new space, and a disk that really fills stops the copy with `disk-full`.
5. **Copy media**, each path once (a `Map` from path to the stored record):
   - `path === ''` or `source.file()` gives null → `failed`; the post keeps its words.
   - `sniff`; neither photo nor video → `failed` (a video container that is not mp4/webm → `unplayable`).
   - Name = `mediaId`. Photos: `uploadPhoto(file, { id })` (new optional id; same decode, same 640 px thumbnail, same `PUT /api/photos`); when `HEAD photos/<name>` and its thumbnail both answer 200, skip the upload (`reused`). Three at a time.
   - Videos, one at a time: over `MAX_VIDEO` → `tooBig`; `HEAD photos/<name>` 200 → `reused` (still needs `w`, `h`, `dur`: run `poster` on the local blob); `poster` null → `unplayable`, nothing uploaded; else `PUT` the poster as `<id>.thumb.jpg` through the photo route, then `putVideo`.
   - 503 → stop with `moving`; 507 → `disk-full` (photos and videos alike); no answer at all (status 0) → `server-gone`. A refused upload is answered after its body has been read, so the page sees the status. A file that can't be read counts as `failed`; the copy never stops on it.
   - Over 40 MB, a photo is `failed` before it is read. A video whose still can't be made because the browser tab is in the background waits until it is visible again; one that times out while visible is `failed`, not `unplayable`.
   - `onProgress({ phase: 'read' | 'photos' | 'videos' | 'build' | 'save', done, total, bytesDone, bytesTotal })`, at most 10 a second.
   - **Cancel** (`signal`): checked between items; a running video upload is aborted. The timeline has not been touched. Copied files stay and are reused next time; no memory uses them, so they never enter a backup.
6. **Build**, with the index taken again from `S.data` now:
   - Layer for each part: the layer holding the most memories with that `source.part`; else one with the option's name (any case); else a new moment layer at the end. New layers: posts `icon: '💬'`, `glyph: ''`, `#5468c4`; photos `glyph: 'camera'`, `#2aa9c4` (interim; Ali picks with the design). `fold: 'auto'` → folded when it will hold more than 200 memories.
   - One memory per day per layer: `start` = the day, no end, `tags: [options.tag]`, `source`, `cover` = the day's first photo, `notes` and `title` under the ownership rule. A day that has its home memory is extended: new posts added in time order, missing media added, `updatedAt` set. A photos-layer day whose every file failed makes no memory; a post whose media failed keeps its words.
   - `autoTitle`, posts day: the first line of the first post with text, cut at a word to 48 characters plus `…`; with more posts add ` (+2)`; no text at all: the link label, else `3 posts`, else the category label for a single post. Photos day: `Album name (5 photos)` when all from one album, else `5 photos · 1 video`.
   - Photo and video objects carry `key`, `time`, `cap`, `album` (the name, only for kind `named`), `story`. The same file under a second key adds that key to `keys`; a memory changes (and counts as extended) only when a post, file or key was really added. A day keeps at most 1,000 posts and 200 videos (`normalize`'s limits); more are left out and counted (`day-full`).
   - Before building, an open memory form is saved and closed. After building, the real file size is checked: over 90% of `MAX_JSON` → everything built is taken back and the answer is `too-big`.
7. **Commit once**: `commit('Import N days from Facebook')`: one Undo step, one save, one draw. Nothing to add → no commit. Then wait for the save (as long as it is running; a failed one is tried three more times): not on disk → `ok: false`, `not-saved`.

Also in `app.js`: `duplicateMany` deletes `source` from a copy; restore from a backup (line 7093) also takes `photos/<VIDEO_NAME>` entries and puts them back with `PUT /api/videos/<name>` after a `HEAD` (type from the extension; `blobOf` gives a slice, not a copy); backup messages count `info.videos` too; `widthCache` limit 6,000 → 20,000.

### 6.3 Interim display in `openEventCard` (existing classes only, about 15 lines of new CSS)
- **Posts day:** `<div class="card-posts">`, one `<section class="card-post">` per post in time order: a small line with the time (`9:05 pm`, from `post.time` as written), the category label (from `LLFacebook.CATEGORIES`, when loaded), `esc(title)`, and `with` / place name / `item` when present · `<p class="notes" dir="auto">` with `esc(text)` · links as the existing `.card-links` rows (`target="_blank" rel="noopener noreferrer"`) · photos as `.card-photos` buttons with `data-photo` (the existing lightbox handler) and `loading="lazy"` · videos as `<video controls preload="none" playsinline poster="photos/<poster>" src="photos/<file>">`.
- The existing "other photos" grid then shows only photos no post points at. A reference to a photo or video that is gone is skipped.
- **Photos day:** media grouped by `album` (stories under "Stories", no album under no heading), each group a small heading with the count, a `.card-photos` grid, then its videos. A caption is the thumbnail's `title`.
- **Hero:** unchanged; with no cover photo but a video poster, the poster fills it.
- CSS: a hairline between posts, `.card-post .notes { max-height: none }`, width and rounded corners for `.card-post video`. No new colours, no new type sizes.

### 6.4 Dev and test hook
`window.__lifelineImport = { source(files), scan(source, { names = false }), run(source, options), cancel(), state() }`: `source()` with no argument and a null `source` mean `devSource()`; `scan` gives the summary, `run` the result, `state()` `{ running, phase, done, total }`.

## 7. Test fixture (builder R makes it; R and A both test against it)

`tests/fixtures/facebook-html/your_activity_across_facebook/…`, laid out and marked up like the real export (section 2.4 structure, Facebook-style class names, `<base href="../../">`, a header line with `UTC+00:00`), for the made-up **Maya Okafor**. All text invented; in the pages every title starts with her name ("Maya Okafor shared a link."). `tests/fixtures/facebook-expected.json` holds the counts below so neither test hard-codes them twice.

| # | Time (2019) | Entry | cat |
|---|---|---|---|
| 1 | Mar 02 9:15:00am | no title; words | status |
| 2 | Mar 02 1:40:10pm | "shared a link."; words + link | link |
| 3 | Mar 02 9:05:30pm | "added a new photo."; words + photo P1 (album "Lagos weekend") | photos |
| 4 | Mar 10 6:20:00pm | no title; words + photos P2, P3 (Mobile uploads) | photos |
| 5 | Mar 10 6:20:00pm | same time and words as 4, no photo (a twin: merged) | — |
| 6 | Mar 18 | "shared a post."; a comment + an empty slot | reshare |
| 7 | Mar 21 | "was at Tarkwa Bay."; place block with coordinates, no words | checkin |
| 8 | Apr 01 | "posted something via QuizApp."; named item | app |
| 9 | Apr 05 | "recommends Balogun Bakery."; title only | review |
| 10 | Apr 09 | "wrote on Tunde Bello's profile."; words | wall |
| 11 | Apr 14 | no title; words + video V1 | photos |
| 12 | Apr 20 | no title; a date and nothing else | empty |
| 13 | May 03 8:00:00am | no title; the words are `<img src=x onerror="window.__xss=1">` (as text); an attachment whose `href` is `javascript:alert(1)` | status |
| 14 | May 03 7:30:00pm | "shared a link."; link only, no words | link |
| 15 | May 12 | no title; words + photo P4, whose file is **not in the fixture** | photos |
| 16 | May 20 | no title; words + video V3 (a `.mp4` full of junk bytes) | photos |
| 17 | May 27 | no title; words with accents and a line in Arabic + photo P5 (a PNG **with no extension**, in `media/your_posts/`) | photos |
| 18 | May 30 | no title; words + a video whose `src` is `https://video.example.invalid/…` | photos |

- Pages: `posts/album/0.html` "Lagos weekend": P1 (same time as post 3) and P6 (Mar 03, album only; its table has a "Taken" row on Feb 27 and an "Upload IP address" row `203.0.113.7`) · `posts/album/1.html` "Mobile uploads": P2 · `posts/your_uncategorized_photos.html`: P5, P7 (Apr 25) · `posts/your_videos.html`: V1, V2 (Apr 16, videos page only, an MP4 **with no extension**), V3 · `stories/archived_stories.html`: P7 · decoy `messages/inbox/decoy/message_1.html` with a photo, which must be ignored.
- Files: P1, P2, P3, P6, P7 small JPGs (about 64×48, each a different colour or shape); P5 PNG; V1 a real playable MP4 of about 4 KB (copy `C:\Users\USER\AppData\Local\Temp\claude\s\540767724890\scratchpad\clip-test.mp4`, a generated colour-bar clip, or make one with `tools/make-fb-fixture.cjs`: `MediaRecorder('video/mp4;codecs=avc1.42E01E')` in headless Edge); V2 = V1 plus an 8-byte `free` box (`00 00 00 08 66 72 65 65`), so it plays but has different content. Every file name ends in its own made-up number of 10+ digits.
- **Expected:** 18 entries → 17 posts (`merged` 1): photos 7, status 2, link 2, reshare 1, checkin 1, app 1, review 1, wall 1, empty 1 → 16 importable on 13 days; Mar 02 has 3 posts. `missingFiles` 1, `notInBackup` 1. Dated media items 10 (P1–P7, V1–V3; P7 is a story). A full import stores 6 photos and 2 videos = 16 files in `photos/` (6 × 2 + 2 + 2 posters); fails: P4 (`photos.failed` 1), V3 (`videos.unplayable` 1). Photos layer: 7 days (6 with `stories: false`). P1, P2, P3, P5 and V1 are on both layers with the same file. The string `203.0.113.7` appears nowhere in the `ReadResult`.
- `tests/fixtures/facebook-json/`: the same 18 entries as JSON pages only (section 2.6 shapes, text written with Facebook's Latin-1 damage, timestamps = the HTML times taken as UTC). The test builds its source from these pages plus the HTML fixture's media files.

## 8. Tests

Each module exports `async function check()` that resolves, or throws an `Error` with a plain-English message; and runs alone: `if (require.main === module) check().then(() => console.log('ok'), (e) => { console.error(e.message); process.exitCode = 1; })`. Browser checks use `tests/browser.cjs` (`open({ dataDir })` gives `ev`, `waitFor`, `errors`, `close`; it starts `node server.js` with `process.env`, a free port and a temp folder). Always `close()` in `finally`; remove temp folders. No fixed ports.

**`tests/import-reader.cjs` (R).** Opens the app page, adds `fbimport.js` with a `<script>` element if `window.LLFacebook` is missing, sends the fixture files into the page as base64, and builds a plain `Source` object there (no `LLImport` needed).
1. HTML fixture: every expected count; each post's `cat`, `day` and media count; Mar 02 has 3; the twin is merged; text of post 17 keeps its accents, Arabic and line breaks; post 13's text is the literal markup and it has no link; post 18 has no media.
2. The same pages with every `class` and `role` attribute stripped give deep-equal posts and media, with the `fallback-layout` warning.
3. Source rooted three ways (export folder, its parent, the activity folder) gives the same result.
4. `JSON.stringify(result)` holds neither `203.0.113.7` nor "Upload IP"; P6 has `taken` on Feb 27 and `day` Mar 03.
5. Dates: `parseDate` on `12:00:05am`, `12:00:05pm`, single-digit hours; a page whose footers are in French or German month names is read through the locale fallback; a page with unreadable dates gives `ok: false`, `problem: 'dates'`.
6. Titles replaced by non-English sentences: `titles-not-english`, no post becomes unknown, the 7 media posts stay `photos`.
7. JSON fixture with `timeZone: 'UTC'`: the same count, and per post the same `day`, `cat`, `text`, media keys and `key` as HTML; accents repaired.
8. No source page → `ok: false`, `problem: 'no-backup'`. `b.errors` is empty.

**`tests/server-media.cjs` (S).** Starts `node server.js` on a free port with a temp data folder (and, for the dev route, a temp folder of its own files). Fake videos: `ftyp` magic plus filler.
1. Upload: 200 and the file on disk with no `.tmp` left; each refusal in 4.2 (400 name, 415 type, 415 first bytes, 411, 413 by header, 400 short body); a 12 MB upload arrives intact (compare a hash) while the server's memory does not grow by its size.
2. Serving: 200 whole; `bytes=0-99` → 206, right `Content-Range`, 100 bytes; `bytes=100-`; `bytes=-10`; start past the end → 416 with `bytes */size`; HEAD has `Accept-Ranges` and `Content-Length`; a photo still serves as before.
3. Idle: with a video response left open and unread, `whenIdle` is not held up (require `server.js` in a child script and time it, or show a save still completes and the process exits promptly on SIGTERM).
4. CSP on `/` contains `media-src 'self' blob:` and still `script-src 'self'`. `/api/where` has a numeric or null `free`.
5. Dev route: without the variable both paths give 404; with it, `list` matches the folder; `file` returns exact bytes; `../package.json`, `%2e%2e/…`, an absolute path, a drive letter and a NUL are refused; `Sec-Fetch-Site: cross-site` → 403; a foreign `Origin` → 403; PUT → 405.
6. Backup: a timeline using a video and its poster, plus one unused video → the zip lists `photos/<video>` and the poster and not the unused one; `?check` has `videos: 1`; a 9 MB video's entry has the right CRC and size (streamed path); the existing photo behaviour is unchanged.

**`tests/import-flow.cjs` (A).** `check({ alone })`; `node tests/import-flow.cjs --alone` runs part 1 only.
- *Part 1, engine alone* (needs neither R nor S): hand-built `records` (two days, three posts, two photos drawn on a canvas in the page) through `run(LLImport.memorySource(…), { records, videos: false })`. Checks: memories, `posts[]`, tag, layers, notes mirror, search hit, card shows `.card-post` sections, second run adds nothing and no Undo step, Undo removes everything and Redo restores it, reload keeps `posts` and `source`, a crafted file (bad video name, post pointing at a missing photo, unsafe ids, a 3,000-character link, `javascript:` link) is repaired as 5.1 says, date range and category filters, `dryRun` changes nothing, `folderSource` and `memorySource` list the same paths for the same files.
- *Part 2, everything* (needs R, S and the fixture; set `process.env.LIFELINE_IMPORT_DIR` to the fixture before `browser.open`, delete it after): `scan()` equals `facebook-expected.json`; the same numbers through `folderSource` with `File` objects built in the page; `run(null, { categories: 'all' })` gives 16 posts on 13 days and 7 media days, the stated file count in `photos/`, the stated failures, the extensionless PNG and MP4 stored with the right extension; the Mar 02 card has 3 `.card-post`, the Apr 14 card a `<video>` with a poster; `window.__xss` is undefined and no `javascript:` address is in the page; `Range: bytes=0-99` on the stored video gives 206; a second run adds nothing and copies nothing; `videos: false` then `videos: true` adds the videos to existing posts; `from: '2019-04', to: '2019-04'` imports only April; `stories: false` leaves P7 out; Undo and Redo; the backup zip lists the videos and posters; after the stored videos are deleted from the temp folder, restoring that zip through `#importFile` puts them back; a cancel during the video phase leaves the memory count unchanged and no `.tmp` file. `b.errors` is empty throughout.

## 9. Who builds what

| | R (reader) | S (server) | A (app) |
|---|---|---|---|
| **Files** | `public/fbimport.js`; `tests/fixtures/facebook-html/**`, `tests/fixtures/facebook-json/**`, `tests/fixtures/facebook-expected.json`; `tools/make-fb-fixture.cjs` (optional); `tests/import-reader.cjs` | `server.js`; `tests/server-media.cjs` | `public/app.js`, `public/import.js`, `public/index.html`, `public/styles.css`; `tests/import-flow.cjs` |
| **Builds** | sections 2, 3, 7 | section 4 | sections 5, 6 |
| **Done when** | `node tests/import-reader.cjs` passes; `node --check public/fbimport.js`; no personal text anywhere | `node tests/server-media.cjs` passes; `npm test -- --only server`, `--only safety` and `--only backup` still pass | `node tests/import-flow.cjs --alone` passes; `npm test -- --only undo`, `--only safety`, `--only add` still pass; part 2 passes once R and S are in |
| **May assume** | The `Source` shape in 2.1 (its test builds one by hand). `index.html` will load the file; until then the test adds the script itself | Nothing from the others. The page will send `Content-Type: video/mp4` or `video/webm` and a `Content-Length` | `ReadResult` exactly as 2.3 and `CATEGORIES` as section 3; the server exactly as section 4. Until they exist: `options.records` and `memorySource` for the engine, and treat a missing `LLFacebook` as "labels unknown" in the card |
| **Must not touch** | anything else | anything else, including `electron/` | `server.js`, `fbimport.js`, fixtures |

**Integration, afterwards (not a builder):** register `reader`, `media` and `import` in `tests/run.cjs` and add the two new scripts to its `syntax` list; run the full `npm test`; `electron/storage.cjs` `timelineInfo` stops counting videos as photos; `docs/ARCHITECTURE.md`, `CHANGELOG.md`, `PROJECT.md`; then the one-month test; then ZIP64 as its own step.

## 10. The one-month test on the real backup (December 2014)

Run by the main session, into a temporary folder, never Ali's timeline. Report counts and timings only; Ali looks at the posts himself on screen.

1. Make a temp data folder (outside the repo) holding `lifeline.json` = `demo/demo-timeline.json` with `settings.tourDone: true` and `seenVersion` set to the current version.
2. Start: `LIFELINE_PORT=4748 LIFELINE_DATA_DIR="<temp>" LIFELINE_IMPORT_DIR="<Ali's Facebook backup folder, read-only>" node server.js`, and open `http://localhost:4748/` in the preview pane.
3. `await __lifelineImport.scan()` (no names). Expect: `ok`, format `html`, 4,706 entries read, 12 merged → 4,694; photos 872, status 2,151, link 1,000, reshare 251, checkin 6, app 63, review 90, wall 5, empty 256; media 3,884 photos + 269 videos with a date, 204 stories, `missingFiles` 0, `notInBackup` 8; no `fallback-layout` warning; every page 100% dated. Note the read time (target under 3 s).
4. `await __lifelineImport.run(null, { from: '2014-12', to: '2014-12', categories: 'default', dryRun: true })` → expect 41 posts planned (photos 20, status 13, link 8) and nothing changed.
5. `await __lifelineImport.run(null, { from: '2014-12', to: '2014-12', categories: 'all' })`. Expect: 46 posts on 24 days (photos 20, status 13, link 8, reshare 5; none empty); 14 photos and 6 videos in those posts; photos layer 21 items (15 photos, 6 videos) on 15 days; about 31 MB copied; `photos.failed` 0 and `videos.failed/unplayable/tooBig` 0, or each one explained. All categories are on so Ali sees every kind before choosing defaults.
6. Measure and report: counts per category; days per layer; photos and videos copied, reused, failed; `result.ms` (read, media, build, save, total); files and bytes in the temp `photos/` folder (expect 15 × 2 + 6 × 2 = 42 files); the size of `lifeline.json`; page errors.
7. Check by hand with Ali: open a day with several posts, a day on the photos layer, play a video and seek in it; search for a word from a post; zoom to December 2014 at month level.
8. Run step 5 again: expect `posts.added` 0, nothing copied, no new Undo step. Then Undo: both layers and all 39 memories go; Redo brings them back.
9. `GET /api/backup.zip?check=1` → `videos: 6`. Stop the server and delete the temp folder.

## 11. Risks

1. **Days follow the export's time zone.** About a quarter of the real posts were written in a far-away time zone and can land a day late. Only a JSON export (UTC) or a later "I lived in … then" setting can fix it.
2. **JSON is unverified.** Before release, Ali should request a small JSON export (one month) to check section 2.6 and whether keys match HTML.
3. **Private rows** on album and video pages (upload IP address). Guarded by rule 2.4.3 and reader test 4.
4. **Other account languages:** dates use the locale fallback; categories lose the title rules. Under 95% dated stops the import.
5. **Crowded days and layers:** up to 148 photos or 18 posts on one day, 2,500 memories on a layer. The interim card just lists them; new layers fold above 200.
6. **Re-import:** an edited post text makes a duplicate. An import after LifeLine 1.7 has saved the file adds days beside the stripped ones.
7. **Speed after a full import:** every commit re-reads all memories as text (`snap`) and every save sends the whole file (about 8 MB). Measure at the full import; the fix, if needed, is a per-record cache.
8. **Backups over 4 GB** are refused until ZIP64 is built. Must be settled before release.
9. **Three builders, one contract:** any change to sections 2.1, 2.3, 3, 4 or 5 must be made in this file first.

## 12. Not in this groundwork

The guided import screen and its menu entry · the look of a crowded layer, Whole life strip and Snapshot with thousands of marks · the designed day card, play marks on bars, video in the lightbox · ZIP64 · reading Facebook's `.zip` files directly · Instagram and other services · a "day the photo was taken" option · a "saved by a newer LifeLine" dialog · the README, What's new and the 1.8.0 release · the full import of Ali's backup.
