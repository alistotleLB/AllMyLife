# One box for songs, movies, series and games: directions (15 Dec 2026)

Ali's idea: combine the memory form's Songs box and Watched and played box into one search. The three services (Apple for songs, TMDB for movies and series, RAWG for games) are asked side by side, so one box is no slower than the slowest one. What it costs: every search uses one of Apple's ~20 song searches a minute, results get busier ("titanic" finds the film, the soundtrack, a series and a game), and only movies and games need keys.

Mockups by Codex (Sol 6.2, medium), from `current-form.jpg` (the real form today). `add-memory-form-full.png` is the whole form with More details open. The mockups draw the form card wider than the real one (about 420 px).

- **A, "Kind chips"** (`direction-a.png`): All · Songs · Movies & series · Games chips under the box; one picked searches only that service. Results grouped with counts; a group still waiting says "searching…".
- **B, "Tabs with counts"** (`direction-b.png`): results in tabs (Songs 3 · Movies & series 3 · Games 1), counts filling in as each service answers; the tab with the closest match opens by itself; only one kind shows at once.
- **C, "One mixed list, shaped covers"** (`direction-c.png`): one list by closest match, kinds mixed; the cover's shape tells the kind (album with a vinyl edge, tall poster, wide game picture) with a kind word too; added items as a small shelf of covers; "Only: …" filter by the label.

## Ali's choice (15 Dec 2026)
**B, tabs with counts**, with two changes: an **All** tab, chosen by default, and **Movies and Series as separate tabs**: All · Songs · Movies · Series · Games.

## How it works (decided without asking, easy to change)
- One field, "Songs, movies, series and games", in place of Songs and Watched and played. Saved data is unchanged (`ev.songs`, `ev.titles`); the songs and the titles added show in one list (songs first), each saying its kind.
- All asks Apple, TMDB and RAWG side by side; each kind shows as soon as its service answers ("searching…" until then). All shows 3 of each kind and "See all 8 songs", which opens that tab.
- A kind's tab asks only its service (Songs: Apple; Movies and Series: TMDB; Games: RAWG), which spares Apple's limit of about 20 searches a minute and keeps a slow service from holding up another's tab (Codex review, 15 Dec).
- Tabs show once 2 letters are typed. A count is a real count; a kind whose service has no key or failed shows no count, and a note says why.
- Enter adds the open tab's top result; ↓ moves into the results; ← → move between tabs (standard tab keys; Tab still moves focus).
- Add by hand: title, "It's a" song / movie / series / game (starting from the open tab), then the artist (a song) or the year.
