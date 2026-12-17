# Memories of a place on Your map: directions (17 Dec 2026)

Ali asked for the map to show the memories from the selected location. Today a pin click swaps the places list (`.map-side`) for plain titles (`openMap` in `app.js`). Mockups by Codex (Sol 6.2, medium) from `current-map.png`. Same fictional sample in all three: Lisbon, 20 memories, 2019 to today.

- **A, "Place album"** (`direction-a.png`): the side panel becomes a page about the place: "< All places", flag and name, "20 memories · 2019 to today", a "When you were here" year bar, a photo mosaic (+47), then memory cards in date order with a thumbnail or layer stripe, photo count, and Open on hover.
- **B, "What you see is what you get"** (`direction-b.png`): the visible map area is the selection. The list shows only the memories in view, updated live as you zoom and drag, grouped by year; hovering a row rings its pin with a leader line. By year / By place switch.
- **C, "Film strip"** (`direction-c.png`): the map goes full width (no side list). A pin shows a photo-stack callout; a drawer under the map holds a year axis with a mark per memory and a scrolling row of photo cards in date order (layer-coloured tiles when there's no photo). "Show on the timeline" and ×.

Mockup slips not to copy: A draws the Lisbon pin twice; B shades city districts (the app only has country shapes; pins and town names would do) and folds 2024 into "13 more"; all three added a world inset Codex invented (not in the brief, optional).

## Ali's choice
**C, "Film strip"** (17 Dec 2026). Built on branch `map-memories` as:

- **Layout:** the map full width on top; a drawer of fixed height docked under it, so the map never jumps. No side list.
- **Drawer, no place picked:** "23 places" and the places as chips (flag, name, count), so the old list and its keyboard way in stay, plus the "N memories have no place yet" hint. No places: says how to add one.
- **Drawer, a place picked:** flag, name, "20 memories · 2018 to today", "Show on the timeline" (closes the map and highlights that place's memories with the usual filter bar: Play these, Show them all, ×) and "All places" (back). A year axis: a tick per moment, a thin bar per period, in the memory's colour; under it a scrolling row of cards in date order (cover photo 16:10 or a tile tinted in the layer colour with its icon; title, two lines; layer dot, date, photo count). ‹ › page the row.
- **Signature + live response:** the axis carries a soft band marking the years of the cards in view; scrolling the strip slides it, and a click on the axis scrolls the strip to that date. Hover or focus a card and its mark lights up.
- **On the map:** the selected pin gets a callout with up to three fanned cover photos and "Lisbon · 20" (just the label when there are no photos), kept in place while you pan and zoom.
- A card click opens the memory on the timeline, as before. "See on map" from a memory picks its place and scrolls to its card. Picking a place for a memory has no drawer. The world inset Codex added is left out.
