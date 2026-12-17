# People on their own, and a profile for each person: directions (17 Dec 2026)

Ali asked: add people without adding a memory, and give each person a profile page with a photo, relationship (Family, Friend, Coworker, Significant other, Teacher), date met, country, how you met, phone and email, notes (all optional), and the memories you share, filled in by the app.

## What's there today
- A person is only `{ id, name }` in `data.people`. You can only make one by typing a name in a memory's People field.
- The loader deletes anyone who is in no memory (`normalize` in `app.js`, "nobody left who isn't in a memory"), and the People menu lists only people with memories. Both have to change.
- People ▾ (the bar under the timeline) lists people by how many memories they share; a click lights up those memories, the pencil opens "Edit person" (rename, delete).
- Each person already has a steady colour and initials (`personColor`, `initials`), used for avatars.

## What stays the same in every direction
- **Adding someone:** "+ Add person" at the top of the People list. It asks only for a name, then opens the new profile with the cursor in it. Everything else is optional.
- **Empty fields are "+" chips**, as in the memory form ("+ Photo", "+ Relationship", "+ Date met", "+ Country", "+ How you met", "+ Phone", "+ Email", "+ Notes"). A filled field shows as itself. Saves as you type, one Undo step per visit.
- **Date met** takes a year, a month and year, or a full day, like a memory's date ("2001", "Sep 2001"). The profile adds "Known for 25 years" and your age then.
- **Country** uses the app's flags and country list.
- **Phone and email** are links (call, write) with a copy button.
- **Memories together** come from the memories they're in (posts included, as everywhere), in date order, with a count and the years they span. Opening a profile lights up those memories on the timeline (today's person highlight), and clicking one opens it.
- **Saved data:** the person record only gains optional fields (`photo`, `rel`, `met`, `cc`, `how`, `phone`, `email`, `notes`), left out when empty, so older files stay the same. The loader keeps people with no memories.

## Directions (mockups by Codex, job `mockup`)
Same fictional sample in all three: Maya Okafor's timeline; the profile is **Chidinma Eze**, a friend from Queen's College Ibadan, met September 2001, Nigeria, 23 memories together, 2001 to 2026.

- **A, "Beside your timeline"** (`direction-a.png`): the profile opens in the right-hand panel (where the day sheet and Your library open); the timeline stays in view, narrowed, with Chidinma's memories lit up. Signature: a "together line" under her name, a thin strip from the day you met to today with a dot for each shared memory, matching the lit-up bars.
- **B, "Your people"** (`direction-b.png`): a full window like Your map. Left: everyone, with search and "+ Add person", grouped by relationship (Family, Significant other, Friends, Coworkers, Teachers, Not sorted yet). Right: the open profile, the facts in a tidy two-column block, then Memories together as photo tiles by year. An address book of your life.
- **C, "Their story"** (`direction-c.png`): the profile is a dark 16:9 title card like a memory's card: her photo fills it and fades, name and "Friend · met Sep 2001 · known 25 years" on the fade. Below, "Your story together": the memories as a vertical timeline, "How you met" first as its opening line, the contact details and notes in the margin. Reads like the day sheet (Sitka for reading, Segoe UI for labels).

Mockups made on Astra (job `mockup`, medium), from `ref-light.png` and `ref-timeline.jpg`.

Mockup slips not to copy: A puts "+ Add person" in the top bar (it belongs in the People list) and its together line has fewer than 23 marks; B and A show an "Edit" button (the plan is saves-as-you-type with "+" chips, so a pencil isn't needed); B's Tunde row lacks a count; C invents a "?" button, leaves the phone number unlinked, doesn't dim the background and draws a Windows taskbar.

## C2, "Their story, beside your timeline" (`direction-c2.png`, Ali's idea: C as a side bar)
C's content in A's docked panel. "‹ All people" and × only; a ~220 px photo header with the name and facts on its fade; the warm paper page (day sheet look) with Phone, Email, Notes in a compact block; "Your story together" as a full-width vertical timeline (years in the margin, a dot per memory in its layer colour, How you met first). Pointing at a memory in the story rings it on the timeline. Inset: Hannah Cole, new, no photo: initials and "+" chips, "No memories together yet…". No pencil, no "Show on timeline", no together line (the lit-up timeline does that job).

Fixes for the build, from looking at C2: labels in the facts block small and grey (bold dark labels compete with the story heading); thumbnails smaller (~72 px, not ~120) so more of the story fits; the year in the margin only once per year; "+ Add person" belongs in the People list, not the top bar; the no-photo header gets the person's own colour (the inset left it out). Mockup slip: the "Best friends with Chidinma" bar starts in 2008, not 2001.

## Ali's choice (17 Dec 2026)
**C2**, C as a side panel beside the timeline, with the fixes above, and "keep the fade at the bottom of the header". Built in 2.3.0; after seeing it, Ali asked for the photo to blend into the page instead of a dark fade (the name now in the page's text colour), then for the fade to stretch further down and a spot for a profile picture: the round picture is its own photo (lists use it), the header photo is optional and falls back to a soft blur of the picture (see ARCHITECTURE, "People and their profiles").

Decided while building (easy to change):
- People ▾ opens the panel's list (the old pop-up is gone); a person's name on a memory still just lights up their memories.
- The profile has an **Edit** button after all: filled-in values (the email link, say) can't also be text boxes, and Delete person needs a home. Empty fields are "+" chips that open the form at that field.
- The phone number has a copy button but no call link (a PC can't call); the email opens the mail app.
- The highlight stays when the panel closes (as picking a person always did); someone in no memory lights up nothing.
- The list has no group headings until someone has a relationship.
- A name typed in a memory now makes a person who stays after leaving every memory, until deleted from their profile.
