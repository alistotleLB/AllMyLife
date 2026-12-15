# The scrubber: plan and Ali's choices (15 Dec 2026)

Ali's words: "The ability to scrub the timeline, as it scrubs, a summary is generated in a bottom or side bar." Agreed on 15 Dec: as you drag across the timeline, the summary shows the age at that point, the country lived in (from the Countries layer) and a randomly picked post with its photo or video. Built only from your memories, offline, nothing sent anywhere (no AI).

## Directions (mockups by Codex, Sol 6.2 medium)
- A, "Bottom bar" (`direction-a.png`): a full-width strip under the timeline.
- B, "Side panel" (`direction-b.png`): the right-hand reading panel, like the day sheet; the timeline narrows.
- C, "Card on the line" (`direction-c.png`): a small card attached to the scrub line that travels with it.

## Ali's choices
- **Direction C**, the card on the line.
- **Scrubbing starts by dragging the date ruler** (the YEAR / AGE rows at the top). That drag used to pan; panning still works on the layers and the Whole life strip. The card stays where you let go; Esc or × closes it.

## Design (Direction C, in LifeLine's existing look)
- **Walkthrough:** Maya presses on "2008" in the ruler and drags right. A line runs through every layer, with a knob on the ruler; the card beside it reads "Age 22 · 2 March 2013", the UK flag with "United Kingdom · since Sep 2008", and a photo post from March 2013 with its words, "Another post" and "2 of 3 · From March 2013". She lets go; the card stays. She clicks the photo: that day opens in the day sheet.
- **Layout:** the timeline stays full size; the card (300 px) sits under the ruler right of the line, and flips left near the right edge.
- **Signature:** the line and knob, the timeline's own playhead; the card is dark in both themes like the memory card.
- **Live response:** every pointer move moves the line and updates the card in the same frame; the post stays the same while the month does.
- **Palette, type:** the memory card's dark tokens, Segoe UI, the age at 28 px, body 14 px, captions 12–13 px; flags from `flags.js`, platform logos from `platforms.js`. No new colours.
- **Decided without asking (easy to change):** never past today; a country on a hidden Countries layer still counts (it is where you lived); posts on hidden layers don't; your own memories with photos are the fallback when no post is near; keyboard way in via ⋯ → Scrub through your life, with ← → on the knob.
