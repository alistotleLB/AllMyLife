# Settings, direction A "Sections on the side" (Ali chose A, 17 Dec 2026)

Mockup: `direction-a.png`. Three directions: `compare.html`. Working sample (style tile): `tile.html`, screenshots in
`combined/`. Astra's review round (its redraws next to the first sample): `astra-round/compare.html`.

## Decisions

- 17 Dec: Ali chose direction A.
- 17 Dec: after Astra's visual review, Ali agreed to a combined version: the first sample plus Astra's four wins (one
  filled button, the backup and folder cards built the same way, full-size key buttons, one "What's new" link), the
  live timeline preview with ages, and Start over in grey. **No version history** (Ali). The update link reads
  **"What's new in 2.4.0"** (Ali: "What's New in"; written in sentence case like the app's own "What's new in
  AllMyLife 2.3.0" dialog). Start over keeps its name. Search keys keeps its explanation line; the other groups lose
  their subtitles.

## Walkthrough

Maya sees the toast "The backup wasn't saved". She opens Settings, which opens on **Keeping your memories safe**
because that group needs attention: the problem is first, as a red card, and Try again is the only filled button on
screen. She plugs the drive in and clicks Try again. The card says "Backing up…", then becomes the normal Backup card
("Last backup: just now"), focus moves to Back up now, and the red "Needs attention" under the group's name goes.
Throughout, the left list stays visible, so she knows where she is and that nothing else needs her.

## Plan

- **Layout:** one dialog, 920 x 664 (smaller windows: the window's height less 32 px), with the same height for every
  group, so switching groups doesn't make it jump. The left list (268 px) holds the five groups, with Start over at its
  foot. The right pane shows one group: its title, then its controls. Done (a plain button) sits bottom right.
- **Groups** (with what moves where from today's ten rows):
  1. **You:** name, birthday.
  2. **Your timeline:** years shown (with the preview), Appearance, Social media layers (only after an import, as now).
  3. **Keeping your memories safe:** the Backup card first (Back up now, Restore from backup), then the Saved in card
     (Show in File Explorer, Move to another folder, Use the standard folder), then the line about what leaves the
     computer.
  4. **Search keys:** its one explanation line, then TMDB and RAWG, as now (only where search works, as now). Save
     and Remove are full-size buttons, the height of the key box.
  5. **The app:** one card with the version and its state (Up to date / ready to install / downloading…), its action
     (Check for updates / Restart to update) and **"What's new in <version>"** (the version you have, or the one that's
     ready). Then Download updates automatically and About AllMyLife (moved here from the dialog's footer). No version
     history. The browser version shows only the version line.
  - **Start over:** at the foot of the list, grey, turning red only when pointed at or focused (red means a problem
    everywhere else). It opens the same "are you sure, with a backup" dialog as now, and isn't a group.
- **Cards:** Backup, Saved in and the update share one build: icon and title on one row, everything else lined up
  under the title. A problem is the same card with a red edge, a faint red wash and a red title. **Only one filled
  button at a time:** the fix of a problem (Try again) or the update (Restart to update); everything else, Done
  included, is a plain button or a link.
- **Signature element: the years preview** under Years shown. It draws your own layers, shrunk, in their own colours
  (bars for periods, dots for moments), over the years, with your age under each decade (Born, Age 10, Age 20…,
  today / Age 36). As you type a start or end year, the part the timeline won't show is veiled and a dashed accent
  edge marks the cut, labelled with that year and your age then; marks too close to it give way. Drawn at its real
  pixel width, so its labels stay 12 px. It replaces today's plain ruler. With no birthday, there's no age row.
- **The list:** each group gets a line icon and its name. A line under the name appears only when something there
  needs you: red "Needs attention" (backup failed) or indigo "Update ready". A missing search key isn't a problem, so
  it gets no mark.
- **Which group opens:** the one that needs attention; else the one a link asked for ("Add it in Settings" → Search
  keys, "Add birthday" → You, the backup toast → Keeping your memories safe, the update status → The app); else the
  last group used this session; else You.
- **Saving:** every change saves as you type, as now. "All changes saved" shows top right for 3 seconds after a change,
  then fades (the main window's Saved chip still shows it all the time). A year that isn't valid says so under the
  boxes, as now ("Not saved yet").
- **Year boxes:** while automatic they show "Automatic (1990)" / "Automatic (today)" with a small pencil, so they
  read as editable; the pencil goes once a year is typed.
- **Live response:** a click or ↑/↓ in the list switches the group at once, with no animation. Typing a year redraws
  the preview in the same frame. Try again and Check for updates change their card and the list in place.
- **Small windows** (the app's minimum is 640 x 480): the list narrows to 176 px and the pane scrolls on its own.
  The list and the title never scroll away.
- **Palette, type and density:** the app's own tokens (indigo accent, warm greys, red for problems only). Segoe UI
  Variable at 20 px for the group title, 15 px for card titles, 14 px for controls and lines, 13 px for notes, 12 px
  for the preview's labels. The folder path is in Consolas. Light and dark come from the existing tokens.
- **Keyboard and screen readers:** the list is a vertical tab list (↑/↓, Home/End), and each pane is its tab panel.
  Focus is visible everywhere. When Try again turns into the normal Backup card, focus moves to Back up now, so it
  isn't lost. The preview has a text label ("Your timeline shows 2005 to today").

## What the mockups show that won't be built

- direction-a.png: its text is larger than the app's real sizes (drawn at about 1.3x); the timeline behind the dialog
  is invented. The real one is dimmed and blurred, as for every dialog.
- Astra's redraws: the invented coloured bars on You, the version history, the shorter Search keys line, and every
  new name for Start over ("Reset app settings…" and others, which would mislead).
