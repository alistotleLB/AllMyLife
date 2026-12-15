# Movies, series and games in memories, and Your library: plan and Ali's choices (15 Dec 2026)

Batch 4 of 1.15.0. From PROJECT.md: games, movies and series attached to memories, like songs, plus a "Your library" view.

## Where the facts come from
Checked on 15 Dec 2026 before choosing:
- **Apple's search** (the songs' source) was the first idea for movies and series, but it only lists what Apple sells in the country's store (no Netflix shows; *Friends* and *The Bear* were missing in the US store), and its movie search returns nothing at all today (`media=movie`, a fault also reported on Apple's developer forums).
- **Movies and series: TMDB** (The Movie Database). Nearly every film and series, with posters. Free key, non-commercial use, must credit TMDB.
- **Games: RAWG.** Ali didn't want people to need a Twitch account (IGDB). RAWG: email sign-up, 20,000 searches a month, must link to RAWG; its picture is a screenshot from the game, not the box. MobyGames was considered: its key may now need a paid plan, and about one search a second.
- **Keys: each person's own** (Ali: a key built into LifeLine isn't sustainable: one shared monthly limit, a key anyone can dig out of an open-source app, and one block stops everyone). The first time someone searches, LifeLine shows how to get the two free keys and where to paste them. The keys stay on this computer, never in the timeline file or backups.

## Directions (mockups by Codex, Sol 6.2 medium)
- A, "Shelf" (`direction-a.png`): a dialog of covers with tabs; one field with a Movie / Series / Game switch.
- B, "Along your life" (`direction-b.png`): a full-screen library with covers placed by age; one box that searches all three, results grouped by kind.
- C, "Reading list" (`direction-c.png`): a side panel listed by chapter of life, the timeline stays visible and lights up the memory; three separate fields.

## Ali's choices
- **Library: C**, the reading list in the side panel.
- **Form field: B**, one box ("Watched and played") that searches movies, series and games at once, results grouped by kind.
- **What's new (1.15.0):** the two social media lines (Photo posts, One layer) merge into one, to make room for this feature.

## Design (in LifeLine's existing look)
- **Walkthrough:** Maya edits "First apartment in Hackney", types "padd" in Watched and played. Results arrive grouped: Movies (Paddington, Paddington 2, Paddington in Peru), Series, Games. Enter adds the top one; the row joins the field ("Paddington · Movie · 2014 · Paul King · 1h 35m"). Later, ⋯ → Your library opens the panel on the right: everything she attached, by chapter of her life; clicking Paddington lights up "Shared house in Peckham" on the timeline; its pill takes her there.
- **Layout:** the panel takes the day sheet's slot (the timeline narrows but stays usable), like On this day.
- **Signature:** the chapter headings: the library reads as her life, not a catalogue.
- **Live response:** results while typing (450 ms after typing stops, from 2 letters), the highlight on the timeline as a row is picked.
- **Palette, type:** the day sheet's tokens, Segoe UI, no new colours; covers 32 px in the panel, 40 px in the form.

## Decided without asking (easy to change)
- A series is saved whole (not a season); the line shows its years and number of seasons.
- Covers are TMDB's and RAWG's addresses, shown while online only, never copied (like Apple's song covers).
- No new mark on the timeline's bars (the songs' music note is enough clutter); the card and day sheet list them.
- Your music stays in the ⋯ menu (it has the saved ISRC details); Your library also lists songs under Music.
- "Can't find it? Add it by hand": a title, the kind, and an optional year.
