# AllMyLife user guide

Everything AllMyLife can do, and how. New here? Start with the [quick start](../README.md#quick-start), or open **⋯ → What can I do?** in the app: it shows the big things one at a time, with a picture and a button to try each.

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

**To back up your timeline, use ⋯ → Settings → Back up now.** It downloads one `.zip` file with your timeline and the photos kept with your memories. What is in your Photos and Videos folder (imported photos and videos, and all documents) isn't in it: give that folder its own backup on the same page of Settings. **Settings → Restore from backup…** puts it all back (on this computer or a new one). Copying the whole `data` folder works too, but doesn't hold the Photos and Videos folder either.

> If you open `public/index.html` directly instead of using `Start AllMyLife.cmd`, memories are saved inside that browser only, and photos and the map can’t be used.

## Every action, in one table

| To… | Do this |
| --- | --- |
| See the big things AllMyLife can do | **⋯ → What can I do?** (**Show me how to add a memory** there walks you through your first one) |
| Add a memory at a point in time | Click anywhere on a layer |
| Add a memory quickly | **Add memory** button, or press **N** |
| Add a movie, series, song or game | The small arrow beside **Add memory** |
| Move between the timeline, people, libraries and map | The bar at the bottom: **Timeline**, **People**, **Personal Media Library**, **Entertainment Library**, **Map**. It stays there in all of them. In a narrow window, what doesn't fit is under **More**, with Tags and Unplaced |
| See a memory | Click it |
| Edit a memory | Double-click it (or click it, then **Edit**) |
| Change color, layer, tags, or duplicate / delete | Right-click the memory |
| Move a memory to another time or layer | Drag it (Esc while dragging puts it back) |
| Change when something started or ended | Drag either end of its bar. Drag the end up to today to make it "still going on" |
| Pick several memories | **Shift + click** them, or **Shift + drag** a box around them. Change them together from the bar at the bottom, or drag one to move them all |
| Undo / redo | **Ctrl + Z** / **Ctrl + Y** — any change, many steps back |
| Add photos to a memory | In its form: **+ Add photos**, drag pictures onto the form, or paste one. If the memory has no date yet, AllMyLife offers the day the photo was taken |
| Keep a document with a memory | In its form: **Documents**, or drop the file on the form. PDF, Word, Excel, PowerPoint and text files. Click it on the memory's card to read it |
| Import folders of documents | **Personal Media Library → Documents → Import documents** (Windows app). AllMyLife keeps a copy; your own files stay as they are |
| Move a scan out of your photos | Right-click it in Personal Media Library: **Move to Documents**. **Move to Photos** takes it back |
| Add a batch of photos to the timeline | Drop them on the timeline, or **⋯ → Import… → Photos, videos and documents… → A few photos as memories** (in the browser version it is right under **Import…**). Each lands on the day it was taken; photos taken close together become one memory, named after the place if the phone recorded it |
| Add one movie, series or game | The small arrow beside **Add memory**, then **Movie**, **Series** or **Game**. Type its title and press **Add by hand** (a year can go behind it: Dune (2021)). To have covers and details found for you, press **Look it up…** once and follow the steps; **Settings**, **Movie and game lookup** shows what is set up |
| Add a list of movies, series or games | The small arrow beside **Add memory**, **A list of movies, series or games…**, then say what's on it and choose, drop or paste a list with one title per line. **Look them up** finds their covers and details (it needs a one-time setup), **Add by name only** always works. Once they're found, turn on **Also put them on the timeline** to place each one on its release date |
| Put a movie, series or game on the day it came out | In its form: **Add date**, then **Release date**. A series goes on the day of its first episode |
| See everything about a movie, series, game or song | **Entertainment Library** in the bar at the bottom, then click it: it opens beside the others, with its picture, story, your stars, notes and photos, and the memories it is part of. Click a star to rate it. Click the top again to close it. The list at the top right puts them along your life, by your stars, or A to Z |
| Delete several movies, series, games or songs at once | **Entertainment Library** in the bar at the bottom: point at one and click the circle beside its cover. Click more of them, **Shift + click** for a run of them, or **Select all**, then **Delete**. Memories that hold one stay, without it |
| Add photos or videos to a movie, series, song or game | On its card, the photo button beside the ×; or **Edit**, then **Photos and videos** |
| Choose a memory's thumbnail | Click ★ on one of its photos |
| Say who was there | **People** in a memory's form. Click a person on a memory to light up everything you shared. **People** in the bar at the bottom shows everyone; **Show on timeline** on someone's page lights up your memories together |
| Add two people with the same name | Type the name again and choose **Add another…**. A few words tell them apart (“Sam · school”); change them in their profile, **Edit → Tells them apart** |
| Tag memories | **Tags** in a memory's form, or right-click several at once |
| Link memories that belong together | **Linked memories** in a memory's form — the link shows on both |
| Say where it happened | **Place** in a memory's form: type a town or country, or pick a spot on the map |
| See everywhere your life has been | **Map** in the bar at the bottom. Click a town to see what happened there; its exact spots are listed under it. Type in **Find a place** to look for a town, a country or a spot |
| Fill in missing places | In **Map**: **Put them on the map** for names you typed that have no spot yet, **Show them** for memories without a place |
| Name the big stretches of your life | **Chapters**: click the **+** beside CHAPTERS, click the strip under the dates, or right-click an empty spot of the timeline. Click a chapter to zoom to it; double-click to edit it |
| Add a link (album, video, article…) | In a memory's form, under **Links** |
| Make a layer bigger or smaller | Drag the bottom edge of the layer's name, or right-click the name: **Smaller**, **Larger**, **Same size for every layer** |
| Fold a layer into a thin strip | The arrow next to the layer's name (click the strip to open it again) |
| Move through time | Scroll the mouse wheel over the timeline, drag an empty spot, or **← / →** |
| Zoom | Hold **Alt** and scroll, or **+ / −** (pinching on a touchpad works too) |
| Move between layers | Scroll over the layer names, or hold **Shift** and scroll |
| Find something | Type in the search box: words, people, places, tags — or a time: `2011`, `1990s`, `June 2011`, `age 15`. The results are in groups: chapters, people, memories, photos and videos, documents, entertainment. **Enter** opens the first one. The list stays beside what you open, so you can look at one result after another; **Close list** puts it away. A person’s name is found with or without its accents (“Jose” finds José) |
| Narrow it down | Light up a person, tag, color or place, then search too: only memories that have both stay bright. Each has its own **×**; **Clear all** brings everything back |
| See your photos on the timeline | Zoomed in, each day shows its photo. Zoomed out, they are small stacks with a count: click one to go to its days |
| Turn a photo into a memory | Open it in Personal Media Library: **Make a memory** or **Add to a memory…**. On a photo day of the timeline: **Make a memory from this day** |
| Name a photo day | Open the day on the timeline: **Name this day** |
| See the photos of one person | **Personal Media Library → People**: first the photos they are tagged on, then the ones from memories they are in |
| Give photos a date | Select them, then **Details → Set date**. The tick box **Also show it on the timeline** puts them on their day |
| See your whole life | **Whole life** button, or **F** |
| Watch your life as a slideshow | **Explore → Play your life** — all of it, one chapter, one layer, or the times with one person. After a search, or with a person or tag lit up, **Play these** plays only those |
| See what happened on this day in earlier years | **Explore → On this day**, or press **T**. On a day without memories it offers the nearest days that have some. **‹ ›** or **← / →** go to the day before or after; click a memory to find it on the timeline. Only memories with a full date (day, month and year) can show |
| See your life in numbers | **Explore → Your life in numbers**: your life in weeks, where the time went, memories by decade. Click a number with an arrow to see what it counts |
| Limit the timeline to certain years | **⋯ → Settings → Timeline starts in / ends in** |
| Get a picture of your whole life | **Explore → Snapshot** → Save picture… or Copy image |
| Add, rename, recolor, reorder or hide a layer | **Layers +** above the layer names adds one. Click a layer's name to edit it; right-click it for its size, its place among the others, fold, lock and delete; point at it and click the eye to hide it. Hidden layers wait under the timeline. A memory you open from a hidden layer is shown alone; the layer stays hidden until you choose **Show the whole layer** |
| Mark memories with a meaning | **⋯ → Color codes…**: a code shows as a small dot on the memory. Click one to highlight only those memories; right-click to edit it |
| Save something you can't date yet | Leave the year empty — it waits under **More → Unplaced**, in the bar at the bottom |

Dates can be as fuzzy as your memory: a year alone is fine, and month and day are optional. Memories are either **moments** (a dot, or the photo) or **periods of time** (a bar, which can be "still going on").

When you drag, the zoom decides the step: a year at a time when you're zoomed out, then a month, then a day as you zoom in. The label next to your mouse says which. Dragging a year-only memory while zoomed in gives it a month (or day). Hold a memory near the edge of the timeline to scroll further.

Bigger layers show bigger photo thumbnails and the dates under each title. Labels that would run off the right edge move to the left of their memory.

Add your birthday in **⋯ → Settings** to see how old you were at every point on the timeline, and to see your life in weeks.

