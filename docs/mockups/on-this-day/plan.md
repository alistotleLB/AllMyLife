# On this day: plan (Fable helper, 13 Dec 2026)

Read-only plan; line numbers refer to `public/app.js` on 22f0647.

## What can match a day
- Dates are `YYYY`, `YYYY-MM` or `YYYY-MM-DD` strings with no time zone; "today" is the local calendar day (`todayFileStamp`).
- **Matches:** a full-day moment or imported (Facebook/Instagram) day on that month-day; a span whose full-day start ("began") or end ("ended") is that day; a span of 14 days or fewer that covers it ("day 4 of 7"); a chapter whose full-day start or end is that day.
- **Context only** (one quiet line per matched year): chapters, long periods and countries that certainly covered that day.
- **Never:** year-only or month-only dates, undated memories, a span's fuzzy edge, the "now" end of an ongoing memory, future dates, hidden layers.
- People have no birthdays; the only birthday is `settings.birth`, through the "I was born" memory.

## Behaviour
1. Opens on today; ‹ › step one day; "Today" returns.
2. 29 February: on 28 February of a non-leap year, 29 February memories also show (under their own date).
3. Grouped by year, newest first; within a year, by time.
4. Labels: "Last year", "N years ago", the weekday date, and age ("before you were born" where it applies).
5. Each result: layer mark and colour, title, two-line note, up to 4 thumbnails plus "+N", people. Imported days: platform logo, counts, first post's words.
6. Click a row: close, then `focusEvent(id)` (pans and opens the card or day sheet). Click a thumbnail: the lightbox, in place.
7. Empty: "Nothing is dated 13 December yet", why year/month-only memories can't appear, the nearest days that have memories, "Add a memory for today".
8. Speed: one pass builds a month-day index (cached on `updatedAt`), then every day is a lookup. 6 results per year, then "Show N more".
9. Keyboard: `T` opens it, ← → step days, Esc closes and focus returns.
10. Never opens itself; the entry button shows a count when today has matches.
11. Read-only: no Undo step, no save, no change to the saved file.

## Questions for Ali
1. Entry points: ⋯ menu + a button with a count under the timeline + `T`?
2. Years with nothing dated that day: leave them out (recommended for now)?
3. Fade the rest of the timeline while it's open, with "Play these"? (Yes if the docked panel is chosen.)
4. Version: 1.10.0 is unreleased and its What's new is full, so this becomes 1.11.0.

## Ali's choices (13 Dec 2026)
- **Direction B, "Side by side"** (`direction-b.png`). Not A (dialog) or C (drawer).
- Entry points: ⋯ → On this day (after Your life in numbers), a button with a count in the lens bar (like Unplaced, hidden when today has nothing), and `T`. Never opens by itself.
- Only years with memories on that day; each matched year may carry its one quiet context line.
- Version 1.11.0 (1.10.0 stays as it is, unreleased).

## Design (direction B)
- **Walkthrough:** Maya presses `T` on 13 December. The panel docks on the right in the day sheet's place and the timeline narrows beside it, staying usable. On the timeline, everything except that day's matches fades (like the person/tag highlight), and the matches keep full colour; the Whole life strip shows where they are. She reads the years top to bottom, clicks "Moving to London": the timeline glides to it and its card opens, the panel stays. She clicks "4 posts from Facebook": the day sheet takes the slot, with "‹ On this day" in its header to come back to the same day and scroll position. › steps to 14 December: the list and the faded timeline change in the same frame.
- **Layout:** header row: "On this day", ‹ "13 December" ›, Today (only when not today), "6 memories in 4 years", Play these (plays only the matches, via the existing Play with the highlight), ✕. Body scrolls: one block per year.
- **Signature:** the diary margin, as in the day sheet: the year in large Sitka numerals, "12 years ago · age 25" under it, a hairline, then the memories on the right: layer colour bar, serif title, a meta line (layer · began this day / day 4 of 7 / people), up to 4 thumbnails + "+N", an imported day's platform logo and first words. The year's context line (chapters, long periods, country covering that day) sits under the age in the margin, small.
- **Identity zones:** the margin, the empty state (warm paper, "Nothing is dated 13 December yet", why year/month-only memories can't appear, nearest days with memories as links, "Add a memory for today").
- **Live response:** ‹ › and ← → (when focus is in the panel) step days; list, count, highlight and lens-bar state update in the same frame. Nothing animates except the timeline glide that `focusEvent` already does.
- **Palette, type, density:** the day sheet's own tokens (warm paper #faf7f2, LifeLine ink, Sitka for reading, Segoe UI for labels, tabular figures for years and counts). No new colours.
- **Mutual exclusion:** one right-hand slot. Opening the day sheet from the panel replaces it (with the way back); opening a day sheet from the timeline closes On this day; opening On this day closes the day sheet.

## Build
- New "on this day" section in `app.js` after Life in numbers: `otdIndex`, `coversDay`, `otdFor`, `otdNearest`, `otdHtml`, `openOnThisDay`, `otdStep`.
- `index.html`: menu item `data-act="otd"`, bar button `#otdBtn` with a count (like `#unplacedBtn`).
- `openEventForm` takes `preset.start` for "Add a memory for today".
- Test hook `window.__lifelineOnThisDay = { open(md, today), find(md, today), state() }`.
- Check `onthisday` in `tests/run.cjs`: matching (in and out cases), 29 Feb, order and labels, entry points, keyboard, click-through, empty state, no Undo step or save, speed with 20,000 days.
- Docs: ARCHITECTURE section, CHANGELOG, GUIDE row, PROJECT entry; `package.json` 1.11.0.
