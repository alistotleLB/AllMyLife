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

## Open points, to settle while building
- The sort control ("Along your life") is in the mockup; today there is only that order. Offer others only if they earn their place (title, your stars, year), else leave the control out.
- An item can be in several memories and on its own more than once: the open card lists each, with its own date, stars and notes.
- Width: the panel is 380 to 480 px today; the mockup is about 520. It must still work in a small window (1000 x 640).
