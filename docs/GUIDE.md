# AllMyLife user guide

Everything AllMyLife can do, and how. New here? Start with the [quick start](../README.md#quick-start).

## Saving is automatic

There is no Save button. Every change — each word you type, each photo, each color — is saved to disk within a fraction of a second. The **Saved ✓** badge at the top shows it; if something goes wrong it turns red and keeps retrying.

Every change can be undone: **Ctrl + Z** goes back step by step, **Ctrl + Y** goes forward again. Undo still works after you close AllMyLife and open it again, and the memory it changed comes into view and glows for a moment.

## Where your memories are saved

**⋯ → Settings** shows the folder under "Where your memories are saved". In the Windows app it starts as `%APPDATA%\AllMyLife\data`. There, **Show in File Explorer** opens it, and **Change folder…** moves everything to a folder you pick:

- AllMyLife copies the timeline, photos and backups, checks every file, and then restarts on the new folder. The old folder keeps its copy until you delete it.
- If you pick a folder that already has other things in it (like Documents), AllMyLife makes a `AllMyLife` folder inside it.
- If the folder already has an AllMyLife timeline, you choose: open that timeline, or replace it with yours. The replaced one is kept in that folder's `backups`.
- If the folder can't be found when AllMyLife starts (a USB drive unplugged, a folder renamed), AllMyLife says so and offers **Try again**, **Find the folder…** or **Use the standard folder**. It never starts an empty timeline there.

The browser version uses the `data` folder next to `server.js`. In both:

- `data/allmylife.json` — your whole timeline.
- `data/photos/` — your photos (the originals, plus small thumbnails).
- `data/backups/` — a copy of the timeline for each day you use AllMyLife (the last 30 days).

Everything stays on this computer. The server only accepts connections from this machine.

**To back up everything, use ⋯ → Settings → Back up now.** It downloads one `.zip` file with your timeline and all your photos. **Settings → Restore from backup…** puts it all back (on this computer or a new one). Copying the whole `data` folder works too.

> If you open `public/index.html` directly instead of using `Start AllMyLife.cmd`, memories are saved inside that browser only, and photos and the map can’t be used.

## Every action, in one table

| To… | Do this |
| --- | --- |
| Add a memory at a point in time | Click anywhere on a layer |
| Add a memory quickly | **Add memory** button, or press **N** |
| See a memory | Click it |
| Edit a memory | Double-click it (or click it, then **Edit**) |
| Change color, layer, tags, or duplicate / delete | Right-click the memory |
| Move a memory to another time or layer | Drag it (Esc while dragging puts it back) |
| Change when something started or ended | Drag either end of its bar. Drag the end up to today to make it "still going on" |
| Pick several memories | **Shift + click** them, or **Shift + drag** a box around them. Change them together from the bar at the bottom, or drag one to move them all |
| Undo / redo | **Ctrl + Z** / **Ctrl + Y** — any change, many steps back |
| Add photos to a memory | In its form: **+ Add photos**, drag pictures onto the form, or paste one. If the memory has no date yet, AllMyLife offers the day the photo was taken |
| Add a batch of photos to the timeline | Drop them on the timeline, or **⋯ → Add photos to the timeline…**. Each lands on the day it was taken; photos taken close together become one memory, named after the place if the phone recorded it |
| Add a list of movies, series or games | **⋯ → Add a list of movies, series or games…**, then choose, drop or paste a list with one title per line. Once they're found, turn on **Also put them on the timeline** to place each one on its release date |
| Put a movie, series or game on the day it came out | In its form: **Add date**, then **Release date**. A series goes on the day of its first episode |
| See everything about a movie, series, game or song | **⋯ → Your library**, then click its row: it opens right there, with its picture, story, your stars, notes and photos, and the memories it is part of. Click a star to rate it. Click the top again to close it. The list at the top right puts them along your life, by your stars, or A to Z |
| Delete several movies, series, games or songs at once | **⋯ → Your library**: point at a row and click the circle beside its cover. Click more rows, **Shift + click** for a run of them, or **Select all**, then **Delete**. Memories that hold one stay, without it |
| Add photos or videos to a movie, series, song or game | On its card, the photo button beside the ×; or **Edit**, then **Photos and videos** |
| Choose a memory's thumbnail | Click ★ on one of its photos |
| Say who was there | **People** in a memory's form. Click a person (on a memory, or under **People** in the bar under the timeline) to light up everything you shared |
| Tag memories | **Tags** in a memory's form, or right-click several at once |
| Link memories that belong together | **Linked memories** in a memory's form — the link shows on both |
| Say where it happened | **Place** in a memory's form: type a town or country, or pick a spot on the map |
| See everywhere your life has been | **⋯ → Your map** |
| Name the big stretches of your life | **Chapters**: click the strip under the dates, right-click the timeline, or right-click the timeline. Click a chapter to zoom to it; double-click to edit it |
| Add a link (album, video, article…) | In a memory's form, under **Links** |
| Make a layer bigger or smaller | Drag the bottom edge of the layer's name, or use **Size** in the layer's settings |
| Fold a layer into a thin strip | The arrow next to the layer's name (click the strip to open it again) |
| Move through time | Scroll the mouse wheel over the timeline, drag an empty spot, or **← / →** |
| Zoom | Hold **Alt** and scroll, or **+ / −** (pinching on a touchpad works too) |
| Move between layers | Scroll over the layer names, or hold **Shift** and scroll |
| Find something | Type in the search box: words, people, places, tags — or a time: `2011`, `1990s`, `June 2011`, `age 15`, a chapter's name |
| See your whole life | **Whole life** button, or **F** |
| Watch your life as a slideshow | **Play** — all of it, one chapter, one layer, or the times with one person |
| See what happened on this day in earlier years | **On this day** in the bar under the timeline (it shows a count when today has memories), **⋯ → On this day**, or press **T**. **‹ ›** or **← / →** go to the day before or after; click a memory to find it on the timeline. Only memories with a full date (day, month and year) can show |
| See your life in numbers | **⋯ → Your life in numbers**: your life in weeks, where the time went, memories by decade |
| Limit the timeline to certain years | **⋯ → Settings → Timeline starts in / ends in** |
| Get a picture of your whole life | **Snapshot** → Save picture… or Copy image |
| Add, rename, recolor, reorder or hide a layer | **Layers +** above the layer names adds one. Click a layer's name to edit it; point at it and click the eye to hide it. Hidden layers wait under the timeline |
| Mark memories with a meaning | **Color codes** in the bar under the timeline: a code shows as a small dot on the memory. Click one to highlight only those memories; right-click to edit it |
| Save something you can't date yet | Leave the year empty — it waits in **Unplaced** |

Dates can be as fuzzy as your memory: a year alone is fine, and month and day are optional. Memories are either **moments** (a dot, or the photo) or **periods of time** (a bar, which can be "still going on").

When you drag, the zoom decides the step: a year at a time when you're zoomed out, then a month, then a day as you zoom in. The label next to your mouse says which. Dragging a year-only memory while zoomed in gives it a month (or day). Hold a memory near the edge of the timeline to scroll further.

Bigger layers show bigger photo thumbnails and the dates under each title. Labels that would run off the right edge move to the left of their memory.

Add your birthday in **⋯ → Settings** to see how old you were at every point on the timeline, and to see your life in weeks.

