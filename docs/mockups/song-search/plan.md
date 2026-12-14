# Songs in memories: plan

Decided with Ali on 13–14 Dec 2026. Mockups in this folder (`a-while-you-type.html` was chosen; `b-search-then-choose.html` was the other option). Run them with the `song-mockups` entry in `.claude/launch.json` (http://localhost:4790).

## The goal

People add songs to memories, and later play songs and playlists inside LifeLine. A saved song belongs to no one service: it is LifeLine's own record, and which service plays it is a separate choice made later.

## Decided

- **Search: Apple's free song search** (`https://itunes.apple.com/search?media=music&entity=song`). No key or account. It puts the best-known version first, finds half-typed words, has Arabic and recent music, and allows about 20 searches a minute per computer. It doesn't return the ISRC.
- **The search box: mockup A, "results while you type".** One box. It searches about 450 ms after typing stops, from 2 letters. One row per song (all its albums folded together), studio original first, "Other versions (n)" opens under the row. Enter adds the top result, ↓ moves into the list, and a key typed in the list goes back to the box. "Can't find it? Add it by hand" is always there (song and optional artist).
- **What a song saves:** facts plus a list of IDs. The facts are `title`, `artist`, `album`, `year`, `length` (ms), `kind` (Studio, Live, Acoustic, Remix, Remastered…) and `versionTitle`. The IDs are `ids: { apple, isrc, musicbrainz }`, and later `youtube` and `spotify`, added the first time a song plays there. Apple's ID is never the song's main ID. Always save the length: later matching depends on it.
- **Covers come from Apple and show only while online.** They are never copied into the memories folder or backups, because Apple's terms allow its artwork only to promote its store. Each song has an "Open in Apple Music" link. Offline, it shows the plain music-note cover.
- **ISRC and MusicBrainz ID are looked up quietly after adding.** One MusicBrainz request a second at most. MusicBrainz is often busy (13 of 17 test requests got "busy" on 13 Dec), so a busy answer only means "try later" (again at the next start). The lookup (`findIds` in `core.js`):
  - search the exact title and artist; if that finds nothing, every word with fuzzy matching ("Nasini" vs "Nassini");
  - keep matches within 3 s of Apple's length;
  - prefer the same album name;
  - check up to 3 recordings for an ISRC.
- **Playback comes later, as a separate step.** YouTube is realistic: free, the player stays visible, matched by name, artist and length, and the result remembered per song. Its search quota (100 a day per app) needs a plan: more quota from Google, a user's own key under Advanced, or a pasted link. Spotify is blocked for a public app (5 users, non-commercial) unless LifeLine becomes a verified business. Apple Music works for subscribers with the $99/year developer account and the castLabs Electron build. Changing player never changes saved songs.

## Rejected, and why

- Deezer: its developer terms need an approved app (new approvals closed), and copying its images is forbidden.
- MusicBrainz as the search: it doesn't know which version is famous (Queen's original Bohemian Rhapsody missing from the title search), and it's often busy. Kept for the ISRC lookup only.
- Spotify and Tidal for search: Spotify's developer limits; Tidal gives other apps only previews.
- song.link: its free service is reported closed (July 2026).
- Local song files, microphone recordings and 30-second previews: not what Ali wants.

## Step one: to build

Ali chose A. These parts still need his OK when the build starts:

1. **The memory form:** a "Songs" field with the saved songs (cover, title, artist · album (year) · length, Open in Apple Music, Remove) and the mockup A search below it. Undo covers adding and removing, as one step each.
2. **Where songs show:** a music note on timeline marks with songs; song lines in the memory card and the day sheet; a Music library (⋯ menu) listing every song and its memories. *(Proposed in chat; not yet confirmed by Ali.)*
3. **Saved file:** a top-level `songs` list (one record per song, by LifeLine id) and `ev.songs: [songId]` on memories. New optional fields only. The loader in `app.js` (`normalize`) repairs and fills them.
4. **Keep fields LifeLine doesn't know:** `normalize` rebuilds the file from known fields, so today an older build drops newer fields when it saves. From this version, keep unknown top-level and per-memory fields as they are. Builds before this one will still drop songs; say so in the notes.
5. **Network:** LifeLine's page allows only its own server (`connect-src 'self'`, `img-src 'self' data: blob:`). Recommended: `server.js` passes the searches through (`/api/songs/search`, `/api/songs/ids`), with timeouts, the rate limits above and a stub address for tests (for example `LIFELINE_SONGS_API`). Covers get one narrow `img-src` exception for `https://*.mzstatic.com`; the other choice is a pass-through that stores nothing. Searches send only the typed text; no LifeLine data leaves the computer.
6. **Privacy wording:** Settings says "Nothing is sent anywhere." (`storageNote` in `app.js`). Change it to say song searches go to Apple, and ISRC lookups to MusicBrainz.
7. **Store country:** the user's own Apple store, from the system locale, falling back to US. The mockups use US.
8. **Messages, from the mockups:** "Searching…", "Apple's song search is busy. Trying again in N s…", offline, couldn't reach, no songs found for "…" with Add it by hand, failed searches never shown as an empty list.
9. **Tests:** a new `songs` check against a local stub of Apple and MusicBrainz (the tests never go online): search, grouping, adding, Undo, saving and reopening, an older file opening, unknown fields kept, busy and offline messages, ISRC lookup retried after busy.
10. **Version:** the next MINOR after what's on main when this lands (1.11.0 is On this day, not yet merged). Add a CHANGELOG entry, a What's new item, and a docs/ARCHITECTURE.md section.

## Mockup notes (for the build)

- **Grouping:** title without version bits plus Apple's artist ID; songs keep Apple's order, with sound-alikes (karaoke, tribute, "cover") pushed down. Version order: kind, then original album, deluxe or reissue, compilation, then oldest first. Same kind, title and album name count once (Apple lists some albums twice).
- **Known gap:** Apple doesn't mark "best of" albums (Oasis's *Stop the Clocks*), so some show as "Album". They still come after the original.
- **Checks run on the mockups:** design probe passed after fixes (Add and Choose stay visible; links at least 32 px tall). Text sizes are 12, 13, 14 and 18 px, as in LifeLine.
