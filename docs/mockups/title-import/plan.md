# Import a list of titles: logic and three directions (19 Dec 2026)

Ali asked: let people import games, movies, series and songs from a text file, one title per line. Good output matters more than speed, as long as progress is visible. Ask the person to pick when the app is unsure.

## The flow
1. **Add a list** (from Your library, and the ⋯ menu): choose the kind, then pick, drop or paste the list. Shows how many titles were found and which are repeated or already in the library.
2. **No key yet:** connect RAWG (games) or TMDB (movies, series) right there, or add the list as plain entries. Songs need no key. Plain entries can get their details later.
3. **Matching, with visible progress.** Progress is saved, so closing the app or losing the internet carries on later. Pause and Cancel.
4. **Need a look:** the likely choices as pictures with year and platforms; the likeliest first, never picked for you. Several versions can be chosen. Skip, none of these, search with other words, or keep as a plain entry.
5. **Not found** is a separate list; unrelated games are never offered as choices. **Matched** can be looked over and changed.
6. **Add to library:** everything in one Undo step, undated. A year in brackets is the release year, never the date played.

## The matching test (19 Dec 2026, Ali's real list of 560 games, 752 RAWG requests, no errors, under 2 minutes of lookups)
- 500 matched by themselves (read through by eye, none found wrong), 45 need a choice and the right game is offered, 15 aren't on RAWG.
- The rules were tuned on this same list, so other lists may do somewhat worse. Movies, series and songs are not tested yet.
- Rules that mattered:
  - Compare names without ™ ® ©, accents, punctuation, curly quotes and the (year) RAWG puts after a name; II and 2 are the same; the and of, version, game, movie don't count.
  - Ask for 20 results, not the 6 of the normal search. Titles still unsure get more searches: precise, numerals swapped, no punctuation, each part around the colon. Leave out "(itch)", demos and betas.
  - Same name, same year (give or take one): one game, the best known. Different years: ask. A namesake 20 times better known ("Fortnite" and "Fortnite Battle Royale", "Crash Bandicoot: Warped" and "Crash Bandicoot 3: Warped"): ask.
  - "Pokémon Red" matches the shared entry "Pokémon Red, Blue, Yellow": keep the person's own title with its picture and year.
  - A title listed twice is one question ("Which two?"). Two different lines that match one game (Hades 2, Hades II) are asked too.
  - Numbers at the start are part of the name (13 Sentinels, 50 Cent) unless the whole list is numbered.
- The server's limit of 40 lookups a minute has to be higher for an import; RAWG took about 6 a second, 5 at a time.

## Three directions (mockups by Codex, job `mockup`)
All three keep AllMyLife's look and the same sample (Maya Okafor, 560 games). Two images each: 1 matching, 2 choosing.

- **A, "Beside your timeline"**: the panel where Your library opens. The list itself is the progress: each line as it was typed turns into a game row, and an unsure line opens in place with its choices. The timeline stays usable. Risk: a long list in a half-width panel.
- **B, "The wall"**: a full window like Your map. One tile per title, 560 at once; typed names on paper turn into pictures as they're found. Unsure tiles stay marked, and the choices open in a tray while the wall stays in view. Signature: the wall is the progress bar, and the review. Risk: small tiles.
- **C, "One question at a time"**: the screen asks one question with large pictures, while matching carries on in a strip of the whole list below, so you can start answering at once. Signature: the strip, one mark per title. Risk: less overview.

Files: `direction-a-1-matching.png`, `direction-a-2-choosing.png`, and the same for b and c (Astra, medium, from `docs/img/08-your-photos.png` and `docs/mockups/import-screen/build-choose.png`).

### Mockup slips not to copy
- All: the game pictures are invented; the real ones come from RAWG (600 x 400).
- A: "AilMyLife" in the top bar; the Photos button is lit though another panel is open; Pause drawn as the main button; picture 2 is cut off at the right edge; titles still waiting for an answer already show a picture (they have none yet).
- B: the wall shows about 290 tiles (240 in picture 2), not 560, so real tiles are smaller or the wall scrolls; only the first tiles would show in picture 2 at this size. Pause drawn as the main button. The row of titles along the bottom of picture 2 repeats the amber tiles.
- C: the letters under the strip are evenly spaced, but real lists aren't (the sample has far more S than Q); far too few amber marks for 21 and 45.

### To settle in the build
- Games arrive about 5 a second, so any large "just found" picture (B's row, C's middle) must change at a calm pace, about one every 2 s, not flicker with every result.
- B and C fill the window, so "keep using AllMyLife" needs a small progress bar to shrink into.
- A wall of pictures needs names on hover and focus, and a list with names, or a wrong match is hard to spot.

## Ali's choice (19 Dec 2026): B and C together, games first
**Walkthrough.** Your library (or ⋯) → Add a list of games. Choose, drop or paste; "560 titles". Look up 560 games: the wall fills. At "21 need a look" you can press Start choosing: one question with large pictures, keys 1 to 5, while the wall goes on filling behind it. Closing the window (Esc, ×) shrinks it to a small bar over the timeline; closing AllMyLife carries on next time. At the end, Review shows every game with its name; a click changes one. Add 553 to library: one Undo step.

- **Layout:** a window that fills the app (like Your map, larger). Wall (B) while matching; question (C) with the strip of the whole list under it; review as a wall with names.
- **Signature:** the wall: one tile per title in list order, blank paper turning into pictures.
- **Live response:** each result turns its own tile at once; "Just found" changes every 2 s; an answer moves to the next question at once, and Back returns.
- **Palette, type, density:** AllMyLife's own tokens; serif for the title, the count and the question, Segoe UI for the rest; amber (new token `--look`) with a question mark for "need a look".

**Decisions while building**
- Changes from the mockups: no letters under the strip (a list needn't be alphabetical); Pause is an ordinary button; the top bar is covered by the window's shade, like every AllMyLife window; names on hover and focus, and under the pictures in Review.
- Your own words stay as the title when they mean the same game; RAWG's name is used when you pick one with another name. A shared entry (Pokémon Red) keeps your title.
- A title already in Your library isn't added twice; a plain one there gets its details instead.
- Plain games in Your library get "Look up N games without details": the same screens, so skipped titles can be settled any time.
- Progress is kept in `list-import.json` beside the timeline (never in backups), one list at a time.

## Movies and series (19 Dec 2026)
Ali had no list of his own, so two were made up from real titles: an ordinary one (600 lines) and a messy one (240: misspellings, initials, Arabic, ratings, notes, seasons). Ali chose **Movies, Series, or both**; both says it asks more often.

| List, looked up as | Right | Asked | Not found | Wrong |
|---|---|---|---|---|
| Ordinary, both | 431 | 159 | 1 | 0 |
| Ordinary, movies only / series only | 305 / 204 | 45 / 30 | 0 / 1 | 0 |
| Messy, both | 137 | 99 | 4 | 0 |
| Messy, movies only / series only | 89 / 65 | 47 / 33 | 4 / 2 | 0 |

Run on 20 Dec 2026 on the real TMDB, after the audit's fixes. Before them, both together was 448 right and 142 asked (ordinary), 143 and 93 (messy), and messy series 67 and 31: the rules now ask more often. 9 more ordinary lines are no titles at all and were rightly left alone.

The rules were tuned on these same lists, so a new list will do a little worse. Known misses: Arabic written in Latin letters ("Sokkar banat") and some very short or badly misspelled names.

- The same window, with posters. What's on the list is asked first; from a tab of Your library it is chosen already.
- TMDB's own title is used in the library, with what was typed shown under it in Review when it differs.
- One name that is both a movie and a series is always asked about, unless a heading, a season or a year settles it, or one of the two has fewer than 8 votes on TMDB (then hardly anyone can mean it).
