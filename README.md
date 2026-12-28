# E&C Garage

| Page | URL | Who |
| --- | --- | --- |
| Garage | `https://app.eandccourier.ca/garage/` (opens `garage.html`) | The time clock admins (`justin@ec.com`, `desirae@ec.com`, `celeste@ec.com`): everything. Staff (accounts with `staff/{uid}` set to `true`, the flag the other staff tools check): the vehicle records |

One page for everything we know about each vehicle:

**Staff** see the Vehicles and Trash tabs: info and parts, the service log, service reminders, **Update km**,
search, **Ask AI** and the export, and they can put entries, service and reminders back from the Trash. The
time clock's Vehicle checks and oil checks (which come from every driver's shifts), the oil schedule, the
categories, adding, removing or putting back vehicles, and **Delete for good** stay with the admins.

**Removing a company vehicle:** only `justin@ec.com` (the button is hidden for everyone else, and the database rules
refuse it). Admins and staff can still put a removed vehicle back from the Trash. On My vehicles each person
removes their own.

**My vehicles:** the toggle at the top of the Vehicles page switches between **Company vehicles** and
**My vehicles** — each person's own vehicles (parts, service, reminders, km, their own Trash), kept under
`garage_personal/{uid}`. Only that signed-in person can see or change theirs. Each personal vehicle has
its own Problems section too (report, mark fixed, reopen, edit), and an **Oil checks** card that logs
the days the oil was checked (no schedule; each log is a service entry named *Oil checked*).

- **Info and parts:** headlight and other bulb types, fluids, tire sizes, filters, wipers,
  battery, plate and VIN, notes. Each entry has a name, a type or size, and optionally a part
  number, a *where to buy* link and a note. Each one shows who added it and who last changed it.
- **Categories:** the sections every vehicle has. The page starts with Lights, Fluids, Tires,
  Filters, Wipers, Battery, Plate / VIN and Notes; on **Categories** you can rename, reorder,
  delete or add your own. Deleting one moves its entries to *Other* on each vehicle; nothing
  is deleted with it.
- **Fields:** each category picks the fields its entries have (**Fields** on its row, or when you
  add one). Check the ones it uses, name each one (for example only a *Model number*), put them
  in order, and add fields of its own. Categories from before this have all five built-in fields
  (What, Type or size, Part number, Where to buy, Note). Unchecking a field hides it on new
  entries; an entry that already has something in it still shows it, and a field of its own
  can only be removed once no entry uses it.
- **Vehicle problems:** the reports drivers send from **Vehicle Check** on the time clock, plus
  any an admin adds with **+ Add problem**. **Mark fixed** saves a note, who fixed it and when;
  fixed problems stay on the vehicle and on the **Vehicle checks** tab, and **Reopen** opens one again.
  A new problem counts on the Vehicle checks tab until someone taps **Mark as read** (it stays open until it's fixed).
  On the Vehicle checks tab, **Clear** takes a problem off the list, but only once it's marked fixed; it stays on the
  vehicle's own page. The search box finds problems by what's wrong, the vehicle, the driver or the fix, cleared ones
  too, and tapping a cleared one brings it back.
- **Oil checks:** each vehicle's last check and its checks from the last 60 days (**Show older**
  goes back 90 days more each time). The **Vehicle checks** tab lists the last two weeks across
  all vehicles; a missed one counts on the tab until **Mark as read**. Drivers on the clock who haven't checked yet
  show too. **Clear** (or **Clear all**) takes checks off the tab (a missed one is marked as read too). The search
  box finds checks by driver, vehicle or day in the last 60 days, cleared ones too; the dates button opens a calendar
  for any month to search a range of days instead. Tapping a cleared check brings it back to the tab, however old.
- **Oil check schedule:** how often drivers are asked to check each vehicle's oil (moved here
  from the time clock admin panel), on the **Oil schedule** tab or on each vehicle.
- **Edit history:** a problem (what's wrong, and what was done to fix it), an info entry, a service log
  entry and a reminder can all be edited. An edited one says *Edited by desirae · 22 Oct*, and **Show what
  it said before** lists each earlier version: the fields that changed, what they said, who changed them
  and when (the newest 20 edits of each).
- **Service log:** oil changes, brakes, tires and other work, with the date, km and cost.
- **Service due:** reminders such as "oil change at 190,000 km or in 6 months", with a *Due soon*
  tag 1,000 km or 14 days ahead and *Overdue* after. **Done** logs the service and moves a
  repeating reminder to the next time. The vehicle's km is the higher of **Update km** and the
  service log.
- **Changes:** each vehicle lists who changed what in Garage (the newest 10, and **Show more** adds 20
  at a time; an entry's earlier versions work the same way). Changes to the categories and to the
  schedule for all vehicles show on the Oil schedule and Categories tabs.
- **Change log:** its own tab (and a row on the phone's home screen) listing every change anyone makes in
  Garage on the company vehicles, newest first: who, what, when, which vehicle, and for an edit what it said
  before and after. Buttons filter by kind of change (Vehicles, Parts & info, Service log, Service due,
  Problems, Oil checks, Categories, Trash, Other), with a choice of person and vehicle and a search box.
  It shows the newest 300 (**Show older changes** adds 300). Nobody can change or delete a line, not even
  the admins: the database rules only let a new one be added. Changes from before the change log started
  are taken from the vehicles' Changes lists (they have no before and after). My vehicles are private and
  aren't in it.
- **Trash:** deleted entries, service, reminders and removed vehicles stay in **Trash** for 30
  days, where **Put back** restores them.
- **Search and filters:** search finds an entry on every vehicle, for example `H11` or `wiper`;
  the filters show only vehicles with open problems, oil due or service due.
- **Ask AI:** on a vehicle's page, **Ask AI** copies your question with the parts of the vehicle's
  records you check (**Check all** checks them all; each problem has its own box under **Open
  problems** and **Fixed problems**; the licence plate starts unchecked, the VIN is in **Plate / VIN**) and opens Gemini, ChatGPT or Claude in a new tab. None of them takes this much
  text from a link, so paste it there. People's names aren't sent. **Add them** (when no year, make
  or model is saved) adds a **Vehicle** category the first time, with Year, Make, Model, Trim and
  Engine as its own fields, like any field added in the category window.
- **Our other vans** (in Ask AI, company vehicles only): adds the open and fixed problems (with fix
  notes) and the service log of our other vans: **Same make and model** (matched by make and the
  model's first word, so a Savana 2500 and a Savana 3500 match; the default), **All company vans**, or
  **Only this van**. Each van sends its newest 25 problems and 25 service entries. Their plates, VINs,
  parts and people's names aren't sent. Nothing from My vehicles is ever sent.
- **Will it fit?** (a company vehicle's page): the back of the van and the side door (photos of our vans, `van-back.jpg` and `van-side.jpg`, with a
  lettered line on each size) and the floor, with the sizes in inches. Type a load's length,
  width and height to see if it goes in through the back doors or the side door (the back door narrows near
  the top, and a load taller than the latch in the middle goes in on one side of it; it tries the load turned too, beside the wheel wells, or tilted when it's longer than the floor).
  Everyone sees them; only the admins change them (**Change measurements**, or copy them from another van).
  Saved in `garage/oil_cleared/_fit_{vkey}` (its rules already let only the admins change it, so no new rules).
- **Year, make and model** (Quick questions page, or **Fill them in** in Ask AI): one list of every
  company vehicle to fill them in. **Copy for AI** copies a question asking an AI to read them from
  the saved VINs; pasting its answer back fills in the empty boxes only (outlined), and those are saved
  with the **AI · check** mark until someone confirms them.
- **Fill missing info with AI** (at the top of Ask AI, next to its title): puts a prompt in the question box listing every category's fields this
  vehicle has nothing in yet, and asks the AI for new entries in the list categories (a category whose *What*
  field is on). The AI answers each value in its own code box, so each has a copy button, and ends with one
  block for Garage. **Save AI answer** reads that block and shows each value next to its field, with a box to
  leave it out (values can be changed first); **Fill in** saves them. Garage only fills fields that are empty.
  Each filled value shows an **AI · check** mark until someone taps it and confirms it's right, which turns it
  into a green check mark. Changing a value by hand drops its mark: it's then that person's own value.
- **Export spreadsheet:** one CSV file with every vehicle's info, service, reminders and problems.
- **Install as an app** and **no signal:** Garage installs like the admin panel (the *Install app*
  button, or *Add to Home Screen* on an iPhone) and opens with no signal, showing the copy it saved
  on that device last time. Nothing can be saved until the signal is back. Signing out deletes the copy.

The vehicles are matched **by name only**, never by GPS unit: the GPS units move from vehicle to
vehicle. Garage lists the vehicles in RouteWatcher (GPS) and the vans in the time clock's
**Admin → Vehicles → Vehicles without GPS** (one vehicle when both have the same name), plus
any added here with **+ Add vehicle** (for one drivers don't pick), plus any that still have
entries after leaving that list (under *No longer in the van list*). "Van 12", "12" and
"Vehicle 12" are one vehicle. **Remove vehicle** hides one in Garage and puts its entries in
the Trash; it stays on the time clock. A problem or oil check a driver saves under a GPS
unit's own name (not a vehicle's) shows on the Vehicle checks tab but on no vehicle page.
To leave the RouteWatcher vehicles out, set `GPS_UNITS_ARE_VEHICLES` in `garage.html` to `false`.
Works on phones and computers.

## How it fits with the time clock

Garage is served by GitHub Pages next to the time clock (`app.eandccourier.ca/timeclock/`)
and loads the time clock's own code from there (`../timeclock/tc-core.js`): the Firebase
project and sign-in, the admin list, the vehicle list and the oil check rules. So both always
agree, and an admin signed in to the admin panel is already signed in here. The rest of
Firebase is loaded in the version `tc-core.js` names (`FIREBASE_SDK`; 12.19.0 if it doesn't).
Because a change in the timeclock repo can break Garage, a GitHub check here downloads the
current `tc-core.js` every day and fails if anything Garage uses is gone (`tests/timeclock.test.mjs`).

It uses the same Firebase Realtime Database (`eandccourier-36fcc`):

| Path | What | Written by |
| --- | --- | --- |
| `garage/categories/{id}` | `{ name, order, fields }`; `fields/{key}`: `{ name, order, off }`, key `label`, `value`, `part`, `link`, `note` or `x…` (its own); no `fields`: all five built-in ones | Garage |
| `garage/vehicles/{key}` | `{ name, listed, removed }`: `listed` added in Garage, `removed` removed in Garage | Garage |
| `garage/vehicles/{key}/items/{id}` | `{ cat, label, value, part, link, note, extra, added, addedBy, at, by }`; `extra/{key}`: the category's own fields; at least one field filled in; `edits` below | Garage |
| `garage/vehicles/{key}/service/{id}` | `{ day, what, km, cost, note, added, addedBy, at, by, edits }` | Garage |
| `garage/vehicles/{key}/reminders/{id}` | `{ what, dueKm, dueDay, everyKm, everyMonths, note, added, addedBy, at, by, edits }` | Garage |
| `…/{id}/edits/{editId}` | `{ at, by, was: { field: what it said before } }` for each edit of an entry, service or reminder (`""` when the field was empty); the newest 20 | Garage |
| `garage/vehicles/{key}/odo` | `{ km, day, at, by }`: the last km entered | Garage |
| `garage/trash/{id}` | `{ at, by, kind, vkey, vname, id, data }`, deleted after 30 days | Garage |
| `garage/problem_edits/{reportId}/{editId}` | `{ at, by, was: { text, fixNote } }`: each edit of a problem in `timeclock/van_reports`; the newest 20 | Garage |
| `garage/history/{key}/{id}` | `{ at, by, text }` (`_all`: changes for every vehicle) | Garage |
| `garage/changelog/{id}` | `{ at, by, cat, vkey, vname, text, before, after }`: the Change log tab; can only be added to | Garage |
| `garage/problem_reads/{reportId}` | `{ at, by }`: a problem marked as read | Garage |
| `garage/problem_cleared/{reportId}` | `{ at, by }`: a fixed problem cleared from the Vehicle checks tab (the rules refuse an open one) | Garage |
| `garage/oil_cleared/{ek}/{shiftId}` | `{ at, by }`: an oil check cleared from the Vehicle checks tab | Garage |
| `garage/oil_shown/{ek}/{shiftId}` | `{ at, by }`: a cleared oil check brought back from search | Garage |
| `timeclock/vans` | The time clock's vans without GPS (Garage's vehicle list) | Admin panel |
| `developer/dispatch_dashboard/drivers` | The RouteWatcher vehicles (GPS), read only (Garage's vehicle list) | RouteWatcher |
| `timeclock/van_reports` | Vehicle Check reports | Drivers and Garage; Garage marks them fixed, reopens them and edits `text` and `fixNote` |
| `timeclock/shifts/{ek}/{id}/oil` | The oil check on each shift | Drivers; Garage marks a missed one as read (`seenBy`, `seenAt`) |
| `timeclock/oil_plan`, `timeclock/oil_last` | The oil check schedule and each vehicle's last check | Garage (schedule), drivers (last check) |

`{key}` is the vehicle's name in lower case with only letters and digits, and "van" or
"vehicle" left out (`vanKey` in `tc-core.js`), the same key the oil check uses.

`added`/`addedBy` are who first saved something and when; `at`/`by` are the last change.

## Set up before first use

1. **Turn on GitHub Pages** for this repository: Settings → Pages → *Deploy from a branch*,
   `main`, `/ (root)`. The `ogpoopdogg.github.io` site's custom domain then serves it at
   `app.eandccourier.ca/garage/`.
2. **Add the database rules.** Firebase console → **Realtime Database** → **Rules**: add the
   `garage` block from `database.rules.json` next to the `timeclock` block. Don't replace
   the whole file, or you'll remove the rules the time clock and your other apps rely on.
   The three admins can read and change all of `garage/` except the Change log, where they (and staff) can
   only add lines, never change or delete one (`at` must be the server's time and `by` the signed-in email); staff (`staff/{uid}` true) can read the categories,
   change the vehicle records (`name`, `items`, `service`, `reminders`, `odo`), add to the Changes lists and
   use the Trash for entries. Staff also need to read `timeclock/vans` (the van list), which is in the
   `timeclock` block: its `.read` lets employees **or** staff read it. The time clock's rules already let
   the admins mark problems fixed, mark oil checks seen and change the schedule.
3. To add or remove an admin, change the email in `ADMIN_EMAILS` in the time clock's
   `tc-core.js` (lets them in) and in **both** `database.rules.json` files (lets them read
   and change the data), then publish the rules.

Until the rules are published, the page says it couldn't load (permission denied), with a
*Try again* button.

## Tests

- `node --test tests/garage.test.mjs`: the helpers in `garage-core.js` (vehicle list,
  problems, oil checks, reminders, trash, search, export, entries and service checks).
- `node --test tests/timeclock.test.mjs`: the time clock's current `tc-core.js` still has every
  name `garage.html` uses (`TC_CORE=path/to/tc-core.js` checks a local copy).
- `tests/rules/`: checks `database.rules.json` against the Firebase emulator
  (`npm ci && npm test` in that folder; needs Java 11 or later).

GitHub runs them on every push, and every day.
