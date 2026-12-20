# Your library, redesigned, with each item's details inside it (20 Dec 2026)

Ali's request: "I would like to improve the layout of the library. I also want to be able to see the item's details through the library, without having to click on the timeline entry."

## What was wrong
Tiny covers, about three lines per item, pills repeating what is already there, so few items on screen. Details open only through a pill, which moves the timeline and blurs everything behind the card.

## Directions (Astra mockups, made-up titles)
- A, `direction-a.png`: a poster wall in the side panel; a click turns the panel into that item's page.
- B, `direction-b.png`: the library takes the whole window; a wall of covers with a details column.
- C, `direction-c.png`: one tight list in the side panel; the row opens in place.

## Ali's choice: C
His words: "I like C .. but make the background image fade slowly." Read as: the wide picture melts gradually into the card, over a long soft gradient with no visible lower edge, like the header photo of a person's profile ("melts slowly into the page", `docs/mockups/people-profile/`). Not an animation.

## What the mockup shows that isn't wanted
- The top bar, timeline, layers and icons stay as they are in the app; the mockup redrew some wrongly. The app's own kind icons, stars (`starsMarkup`) and colours are used.
- Its stars read 3.5 for a rating of 4.5; the real ones are right.
- Game pictures are wide screenshots, songs have square covers: the small cover in a row must suit all of them.

## Must survive
- Ticking several rows and deleting them together (2.11.0: `libPick`, `libMarks`, `libDelete`, check `library`), dragging a row onto a memory, the find box, the kinds with counts, chapter groups, "Add a list…" and "Look up … without details", the TMDB and RAWG credit, Esc's order, the keyboard staying on its row after a redraw.
- The item's memories on the timeline light up while its row is open.

## Settled while building (2.12.0)
- **Order menu: kept**, with Along your life, Your stars (a heading for each rating) and A to Z. It goes back to Along your life when the app closes. Year was left out: it is nearly the same as along your life.
- **Several times, several memories:** the open row shows the first time you watched it, then an "Also watched …" part for each other time with its own stars, notes, photos and Edit; "Part of" lists the memories. The row in the list sits at the earliest day you watched, played or listened to it, else at its first memory.
- **Width:** 400 to 540 px; in a window under 1000 px at least 400; under 720 px the whole window.
- **Differences from the mockup:** the app's own bar, icons and stars; "Released" or "In a memory" under a date that isn't the day you watched it; a first letter when there is no cover; the tick takes the kind icon's place; games and songs have a softened cover behind the top (as on their cards), since they have no wide picture; long stories and notes are cut to three lines with More; the links to add a list and look up details stay at the bottom, and the TMDB and RAWG credit ends the list; an item that is only in memories has no Edit (there is no day or stars of its own to edit).
