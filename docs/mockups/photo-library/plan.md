# Photos library: logic, UI and three directions (17 Dec 2026)

Ali asked: add a photos library. Brainstorm the logic, then the UI, and make three mockups.

## What's there today
- A photo only exists inside a memory: `ev.photos[]` = `{ id, file, thumb, w, h }` (plus a caption on imported ones), videos in `ev.videos[]` (`file`, `poster`, size, length). Files live in `photos/`, named by content, with a 640 px `.thumb.jpg`.
- Photos are seen one memory at a time: the card's peek and details, the day sheet, the photo viewer (`openLightbox`, which steps only through that memory's photos).
- A photo keeps no date of its own. `readPhotoMeta` reads the EXIF date at import, but only to date the new memory; it isn't saved on the photo.
- Real scale: Ali's own timeline has 11,324 photo and video files (4.9 GB), most from the Facebook and Instagram imports.

## The logic

1. **One home per photo, no second copy.** The library is a view of the photos already in memories, worked out from the timeline (like Your library and On this day). Nothing is copied, backups don't change, and deleting a memory takes its photos out of the library (Undo brings them back).
2. **When a photo was taken.** A new optional field `photo.taken` (a full day, and the time when known), saved from EXIF at import from now on. For photos already in, a quiet one-time pass reads the EXIF date from the stored original (JPGs keep it), a few at a time after start-up, not an Undo step (like a song's ISRC). With no EXIF date the photo uses its memory's start date. This matters for long memories: "Lisbon years" holds photos from 2019 to now, and they should spread over those years, not pile up in 2019.
3. **The same picture in two memories shows once** (the file name is its content), with "In 2 memories" on it.
4. **Order and groups:** newest first or oldest first (a switch), grouped by **chapter of your life** (heading with years and ages, like Your library), then month. Undated memories' photos go last under "No date yet".
5. **Narrowing down (filters, all optional):** where from (Your memories, Facebook, Instagram, X), photos or videos, a person (photos from memories they're in), a layer, a country, and the search box (memory titles, places, tags, captions). Counts are true for what's shown ("1,204 of 11,324").
6. **The timeline follows.** The month you're looking at in the library shows on the timeline (the scrubber's line), and the memory a photo belongs to lights up when you point at it. Clicking the timeline jumps the library to that time.
7. **The viewer walks the whole library**, not just one memory: ← → go to the next photo in the library's order (inside the current filter), and the caption says the memory, the date, your age, and has "Go to memory".
8. **What you can do with photos** (one or many selected): make a new memory from them (the existing photo import's grouping, prefilled), add them to a memory, set one as its memory's cover, take them out of their memory (asks first, Undo restores), and save copies to a folder (desktop). Dragging photos onto a memory on the timeline adds them there (like dragging a Your library row). Every change is one Undo step.
9. **Adding photos from the library** goes through the existing photo import (it groups by day and offers matching memories). Every photo still ends in a memory, so nothing new has to be stored.
10. **Speed with 11,000+ files:** only thumbnails, only the rows on screen are drawn (like the timeline's `BAND`), and the index is built once per timeline change (like `otdIndex`). Nothing leaves the computer.

### Saved file
- Only one new optional field, `photo.taken`, left out when unknown. Older versions keep it (`keepUnknown`) and ignore it.

### Questions for Ali (each changes the build)
- **Loose photos:** should the library hold photos that belong to no memory yet (an "Unsorted" pile you sort later)? This plan says no for now: everything stays in a memory, so backups, Undo and the clean-up stay as they are.
- **Favourites:** a heart on photos, and a "Favourites" filter? Small to add (`photo.fav`), left out of the plan until asked.
- **People profile photos:** in the library, or left out? This plan leaves them out (they aren't memories).

## The UI (what stays the same in every direction)
- **Way in:** ⋯ → Your photos (after Your library), and a "Photos" button in the bar under the timeline beside People ▾, with the count. A key: `P`.
- **Each photo tile:** the thumbnail, a small play mark and length on videos, a small platform logo on imported ones, "In 2 memories" when shared. Pointing shows the memory's name and date.
- **Selecting:** click opens the viewer; a tick in the corner (or Ctrl/Shift-click) selects. A bar appears with the actions in point 8 and "N selected · Clear".
- **Empty states:** no photos yet: "Your photos show here. Drop photos on the timeline or use Add photos." with the Add photos button. A filter with no match says which filter and offers "Clear filters".
- **Wording:** "Your photos", "Photos and videos", "Make a memory from these", "Add to a memory", "Use as cover", "Take out of this memory", "Save copies…".

## Three directions (mockups by Codex, job `mockup`)
Same fictional sample in all three: Maya Okafor's timeline (born 1990; chapters Childhood in Lagos, School years, University in London, Lisbon years), 2,431 photos and 86 videos, from her own memories, Facebook and Instagram.

- **A, "Beside your timeline"** (`direction-a.png`): the library docks in the right-hand panel (the day sheet's slot, like People and Your library). A tight grid grouped by chapter and month; the timeline stays usable on the left with a line at the month being looked at and the pointed photo's memory lit up. Signature: the chapter headings with years and ages, read as her life, not a camera roll.
- **B, "Your photos"** (`direction-b.png`): a full window like Your map. A large justified grid (photos keep their shapes), filter chips across the top, and on the right a tall "life rail": years down the side with her age and the chapters as coloured bands, the photo count per year as a quiet bar; drag it to fly through her life. Signature: the life rail.
- **C, "Contact sheet under the timeline"** (`direction-c.png`): a drawer docked under the timeline (like the import screen), a film strip of thumbnails laid along the same time axis as the timeline above, so busy years show as dense strips and quiet years as gaps. Panning or zooming the timeline moves the strip and the reverse. Signature: photos and memories share one axis.

Mockups made on Astra (job `mockup`, medium), from `ref-timeline.jpg`, `ref-light.png` and `ref-panel.png` (the people profile, direction C2).

Mockup slips not to copy (all three): "2,517 photos and videos (2431 photos + 86 videos)" says the count twice (keep "2,517 photos and videos"); the top bar shows "?" where the app has ⋯. A: the filters take two rows and the selection bar wraps to two rows (in the build: one row of filters with Photos/Videos and Person in a "More" menu, and the bar's less-used actions under "⋯"). B: invents a "?" button in the dialog. C: drifted from the brief: the drawer is mostly an ordinary grid, and the film strip at its foot is sparse and repeats the Whole life strip (two time strips at once); the timeline is squashed to one thin row per layer. If Ali likes C, it needs a second mockup with the strip as the main thing.

## Ali's choice (17 Dec 2026)
**A, "Beside your timeline"**, with the slips above fixed. The three open questions weren't answered, so the plan's answers stand: no loose photos, no favourites, no profile photos in the library (each easy to add later).

Decided while building (easy to change):
- Built on its own branch `photo-library` from main (1fb4209), because the People session (2.3.0, not committed yet) and the folder-sync session were editing the same files in the main folder. It merges after 2.3.0 is committed; the panel then also closes People (one slot).
- "Make a memory from these" and "Add to a memory" add the same pictures to the new memory without taking them out of the old one (nothing is copied on disk; the library shows them once, "In 2 memories"). "Take out of their memory" is the only way to remove.
- Every layer's photos are in the library, hidden layers too.
