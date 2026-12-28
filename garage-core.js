// Garage helpers with no Firebase in them, so tests/garage.test.mjs can run them in Node.
// garage.html imports the time clock's own helpers (vanKey, manualVans, oilState...) from ../timeclock/tc-core.js
// and passes vanKey in where a vehicle name has to be turned into its key.
//
// Everything is matched by the vehicle's NAME (its key, vanKey(name)), never by a GPS unit: the GPS units move
// from vehicle to vehicle, so they say nothing about which vehicle a record is about.
//
// Database layout (same Firebase project as the time clock, see README):
//   garage/categories/{catId}                    { name, order, fields }  the sections every vehicle has (Lights, Fluids...)
//       fields/{key}                               { name, order, off }  which fields its entries have and what each is
//                                                  called (see categoryFields); no fields: the five built-in ones
//   garage/vehicles/{vkey}                       vkey is vanKey(name), the same key timeclock/oil_last uses
//       name                                       the vehicle's name
//       listed                                     true: added in Garage (it isn't in the time clock's van list)
//       removed                                    true: removed in Garage (hidden even if the time clock lists it)
//       items/{id}                                 { cat, label, value, part, link, note, extra, added, addedBy, at, by }
//                                                  extra/{key}: the category's own fields; at least one field is filled in
//                                                  ai/{field} { at, by }: filled in by an AI, not confirmed yet;
//                                                  ok/{field} { at, by }: confirmed (see fillPlan / carryMarks)
//       service/{id}                               { day: "YYYY-MM-DD", what, km, cost, note, added, addedBy, at, by }
//       reminders/{id}                             { what, dueKm, dueDay, everyKm, everyMonths, note, added, addedBy, at, by }
//       odo                                        { km, day, at, by }  the last km reading someone entered
//   garage/trash/{id}                            { at, by, kind, vkey, vname, id, data }  deleted things, kept 30 days
//   garage/history/{vkey}/{id}                   { at, by, text }  what changed on each vehicle ("_all": all vehicles)
//   garage/changelog/{id}                        { at, by, cat, vkey, vname, text, before, after }  every change anyone makes
//                                                in Garage (the Change log tab); the rules only let a new one be added,
//                                                never changed or deleted. My vehicles are private and aren't in it.
//   garage/problem_reads/{reportId}              { at, by }  a problem marked as read: it no longer counts on the tab
//   garage/problem_sent/{reportId}               { at, by }  a problem sent to the group chat (Send to chat)
//   garage/problem_cleared/{reportId}            { at, by }  a fixed problem taken off the Vehicle checks tab
//   garage/oil_cleared/{ek}/{shiftId}            { at, by }  an oil check taken off the Vehicle checks tab
//   garage/oil_shown/{ek}/{shiftId}              { at, by }  a cleared oil check brought back from search (shows even when older)
//   garage_personal/{uid}/vehicles|trash|history|problems|problem_edits|problem_reads|problem_sent|problem_cleared
//                                                each person's own vehicles and problems (My vehicles), the same shapes as above;
//                                                the rules let only that signed-in person read or write theirs
//   (added/addedBy: who first saved it and when; at/by: the last change)
// Read from the time clock:
//   timeclock/vans/{id}                          the time clock's vans (Admin → Vehicles → Vehicles without GPS)
//   developer/dispatch_dashboard/drivers         the RouteWatcher vehicles (GPS), when GPS_UNITS_ARE_VEHICLES in garage.html
//   timeclock/van_reports/{id}                   Vehicle Check reports (problems); Garage adds, fixes and reopens them
//   timeclock/shifts/{ek}/{id}/oil               the oil check on each shift; Garage marks a missed one as seen
//   timeclock/oil_plan, timeclock/oil_last       the oil check schedule (edited here) and the last check per vehicle

export const DEFAULT_CATEGORIES = [
    ["lights", "Lights"], ["fluids", "Fluids"], ["tires", "Tires"], ["filters", "Filters"],
    ["wipers", "Wipers"], ["battery", "Battery"], ["plate", "Plate / VIN"], ["notes", "Notes"]
];
export function defaultCategories() {
    const out = {};
    DEFAULT_CATEGORIES.forEach(([id, name], i) => { out[id] = { name: name, order: i }; });
    return out;
}

// The longest text each field takes (database.rules.json checks the same numbers)
export const MAX = { catName: 40, vname: 60, label: 60, value: 200, part: 80, link: 500, note: 500, what: 120, by: 100, problem: Infinity, fixNote: Infinity, history: 300 }; // problems and fix notes: no limit
export const KM_MAX = 10000000, COST_MAX = 1000000, EVERY_KM_MAX = 1000000, EVERY_MONTHS_MAX = 120;
export const TRASH_DAYS = 30;                  // deleted things can be put back for this long
export const SOON_DAYS = 14, SOON_KM = 1000;    // a service reminder is "due soon" this close to its date or km
export const HISTORY_ALL = "_all";             // garage/history key for changes that aren't about one vehicle

export function sortCategories(cats) {
    return Object.entries(cats || {})
        .filter(([, c]) => c && String(c.name || "").trim())
        .map(([id, c]) => ({ id: id, name: String(c.name).trim(), order: typeof c.order === "number" ? c.order : 999, fields: categoryFields(c) }))
        .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

// ---------- A category's fields ----------
// The five fields every entry could always have. A category can turn each off and give it its own name, and add its
// own text fields (key "x" + an id, saved in the entry's extra/{key}).
export const BUILTIN_FIELDS = [
    { key: "label", name: "What", max: MAX.label, placeholder: "Headlight" },
    { key: "value", name: "Type or size", max: MAX.value, placeholder: "H11" },
    { key: "part", name: "Part number", max: MAX.part, placeholder: "Optional" },
    { key: "link", name: "Where to buy (link)", max: MAX.link, placeholder: "Optional, https://…", link: true, wide: true },
    { key: "note", name: "Note", max: MAX.note, placeholder: "Optional", long: true, wide: true }
];
export const EXTRA_MAX = 200, FIELDS_MAX = 20;
export const isExtraKey = k => /^x[A-Za-z0-9_-]{1,30}$/.test(k);
const builtin = k => BUILTIN_FIELDS.find(f => f.key === k);

// A category's fields in order, the ones turned off too: [{ key, name, on, extra, max, placeholder, link, long, wide }].
// A category saved before fields existed (or the "Other" group) has the five built-in ones, all on.
export function categoryFields(cat) {
    const raw = cat && cat.fields && typeof cat.fields === "object" ? cat.fields : null;
    if (!raw) return BUILTIN_FIELDS.map(f => Object.assign({}, f, { on: true, extra: false }));
    const list = BUILTIN_FIELDS.map((f, i) => {
        const r = raw[f.key];
        const name = r && String(r.name || "").trim();
        return Object.assign({}, f, { name: name || f.name, on: !!r && !r.off, extra: false, order: r && typeof r.order === "number" ? r.order : 100 + i, placeholder: !name || name === f.name ? f.placeholder : "" });
    });
    for (const [k, r] of Object.entries(raw)) {
        const name = r && String(r.name || "").trim();
        if (isExtraKey(k) && name) list.push({ key: k, name: name, on: !r.off, extra: true, max: EXTRA_MAX, placeholder: "", order: typeof r.order === "number" ? r.order : 999 });
    }
    return list.sort((a, b) => a.order - b.order).map(f => { delete f.order; return f; });
}

// The fields from the category editor ([{ key, name, on }], in order) ready to save as garage/categories/{id}/fields:
// { ok: true, value } or { ok: false, error }
export function cleanFields(rows) {
    const value = {};
    let on = 0;
    const names = new Set();
    for (const [i, f] of (rows || []).entries()) {
        const b = builtin(f.key);
        if (!b && !isExtraKey(f.key)) continue;
        const name = trim(f.name, MAX.catName) || (b ? b.name : "");
        if (!name) { if (f.on) return { ok: false, error: "Give each field you check a name." }; continue; }
        if (f.on) {
            if (names.has(name.toLowerCase())) return { ok: false, error: "Two fields are called " + name + ". Give each one its own name." };
            names.add(name.toLowerCase()); on++;
        }
        value[f.key] = { name: name, order: i };
        if (!f.on) value[f.key].off = true;
    }
    if (!on) return { ok: false, error: "Check at least one field." };
    if (Object.keys(value).length > FIELDS_MAX) return { ok: false, error: "A category can have " + FIELDS_MAX + " fields at most." };
    return { ok: true, value: value };
}

// What a category's fields come to, for the Changes list: "Model number, Note"
export const fieldsText = fields => fields.filter(f => f.on).map(f => f.name).join(", ");

// Every field name any category gives a key, so an entry's own fields still have a name after it moves category.
export function fieldNames(cats) {
    const out = {};
    for (const c of cats || []) for (const f of c.fields || []) if (f.extra && !out[f.key]) out[f.key] = f.name;
    return out;
}

// The fields an entry shows, in its category's order, with its text: the category's fields that are on, plus any
// other field the entry has something in (so nothing saved is ever hidden). [{ ...field, text }]
export function entryFields(it, cat, names) {
    const fields = cat && cat.fields ? cat.fields : categoryFields(null);
    const text = f => String((f.extra ? (it && it.extra || {})[f.key] : it && it[f.key]) || "");
    const out = fields.filter(f => f.on || text(f)).map(f => Object.assign({}, f, { text: text(f) }));
    for (const [k, v] of Object.entries((it && it.extra) || {}))
        if (v && !out.some(f => f.key === k)) out.push({ key: k, name: (names && names[k]) || "Other field", on: false, extra: true, max: EXTRA_MAX, placeholder: "", text: String(v) });
    return out;
}

const hasText = v => v !== undefined && v !== null && String(v).trim() !== "";
export const hasContent = it => !!(it && (["label", "value", "part", "link", "note"].some(k => hasText(it[k])) || Object.values(it.extra || {}).some(hasText)));
// What an entry is called in lists and the Changes list: its name, or else the first thing filled in
export function entryTitle(it) {
    if (!it) return "";
    for (const k of ["label", "value", "part"]) if (hasText(it[k])) return String(it[k]);
    const x = Object.values(it.extra || {}).find(hasText);
    return x ? String(x) : hasText(it.note) ? String(it.note).slice(0, 60) : hasText(it.link) ? String(it.link) : "";
}

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
const byKey = (a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }) || byName(a, b);
export const hasData = s => !!(s && (s.items || s.service || s.reminders || s.odo));

// Every vehicle Garage shows, one per key:
//   the time clock's vehicles (clock: [{ name }], the vans in Admin → Vehicles → Vehicles without GPS),
//   plus the ones added in Garage (listed), plus any that still have something saved here,
//   minus the ones removed in Garage.
// [{ key, name, inClock, listed }]. A vehicle with neither inClock nor listed only has old entries (it left the list).
export function garageVehicles(clock, stored, keyOf) {
    const map = new Map();
    stored = stored || {};
    for (const v of clock || []) {
        const key = keyOf(v.name);
        if (!key || map.has(key) || (stored[key] && stored[key].removed)) continue;
        map.set(key, { key: key, name: String(v.name).trim(), inClock: true, listed: !!(stored[key] && stored[key].listed) });
    }
    for (const [key, s] of Object.entries(stored)) {
        if (map.has(key) || !s || s.removed || !(s.listed || hasData(s))) continue;
        map.set(key, { key: key, name: String(s.name || key), inClock: false, listed: !!s.listed });
    }
    // In key order, so "Van 12" sorts between "3" and "14"
    const shown = v => v.inClock || v.listed;
    return Array.from(map.values()).sort((a, b) => shown(b) - shown(a) || byKey(a, b));
}

// Vehicle Check reports as a list: open ones first, then the newest. Fixed ones stay in the list.
// vkey: the vehicle the report names (by its name only).
export function reportList(reports, keyOf) {
    return Object.entries(reports || {})
        .filter(([, r]) => r && r.text)
        .map(([id, r]) => Object.assign({ id: id, vkey: keyOf(r.vehicleName || "") }, r))
        .sort((a, b) => (b.status === "open") - (a.status === "open") || (b.at || 0) - (a.at || 0));
}

// The vehicle a shift's oil check is about: the shift's vehicle, or the last one in its van history
export function shiftVehicle(s) {
    if (s.vehicleName || s.vehicleId) return { id: s.vehicleId || "", name: s.vehicleName || "" };
    const last = Object.values(s.vans || {}).filter(v => v && v.vehicleName && typeof v.at === "number").sort((a, b) => a.at - b.at).pop();
    return last ? { id: last.vehicleId || "", name: last.vehicleName } : { id: "", name: "" };
}

// Why a shift that's over has no oil check (the same wording the admin panel used)
export function oilMissWhy(s) {
    if (s.oil && s.oil.done === false && s.oil.how === "swap") return "Said when handing off vehicle " + (s.oil.vehicle || "") + " they didn't check it";
    if (s.oil && s.oil.done === false) return "Said at punch out they didn't check it";
    if (typeof s.outTap !== "number" && (s.src === "admin" || s.edited)) return "Punched out by the office, so they weren't asked";
    return "Didn't answer at punch out";
}

// Oil checks from shifts: [{ ek, s, state, open, vkey, vname }], newest first. state is oilState() from tc-core:
// "checked" | "waiting" (on the clock, not checked yet) | "missed"; "none" and "notdue" are left out.
// open: a missed check nobody has marked as seen yet.
export function oilList(shiftsByEk, since, oilState, keyOf) {
    const out = [];
    for (const [ek, list] of Object.entries(shiftsByEk || {})) {
        for (const s of list || []) {
            if (!s || typeof s.in !== "number" || s.in < since) continue;
            const st = oilState(s);
            if (st === "none" || st === "notdue") continue;
            // A driver asked at a vehicle swap answered for the vehicle they handed off (oil.how "swap", oil.vehicle)
            const v = s.oil && s.oil.how === "swap" && typeof s.oil.vehicle === "string" && s.oil.vehicle ? { id: "", name: s.oil.vehicle } : shiftVehicle(s);
            out.push({ ek: ek, s: s, state: st, open: st === "missed" && !(s.oil && s.oil.seenBy), vkey: keyOf(v.name), vname: v.name });
        }
    }
    return out.sort((a, b) => (b.state === "waiting") - (a.state === "waiting") || b.s.in - a.s.in);
}

// ---------- The Vehicle checks tab: read, cleared and search ----------
// Problems with read (marked as read, so it no longer counts on the tab) and cleared (taken off the tab).
// Only a fixed problem can be cleared: a reopened one shows again even if its cleared mark is still there.
export function problemMarks(list, reads, cleared) {
    return list.map(r => Object.assign({}, r, { read: !!(reads && reads[r.id]), cleared: r.status !== "open" && !!(cleared && cleared[r.id]) }));
}
// The ones that count on the tab: open and not read yet
export const problemUnread = r => r.status === "open" && !r.read;
// Oil checks (oilList() output) with cleared, and shown (brought back from search)
export function oilMarks(list, cleared, shown) {
    const has = (m, o) => !!(m && m[o.ek] && m[o.ek][o.s.id]);
    return list.map(o => Object.assign({}, o, { cleared: has(cleared, o), shown: has(shown, o) }));
}
// Shifts by employee from several places, each shift once (the first one found wins)
export function mergeShifts(...maps) {
    const out = {};
    for (const m of maps) for (const [ek, list] of Object.entries(m || {})) {
        const have = new Set((out[ek] || []).map(s => s.id));
        out[ek] = (out[ek] || []).concat((list || []).filter(s => s && !have.has(s.id)));
    }
    return out;
}
// Every word typed has to be in one of the texts
export function matchesAll(q, texts) {
    const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
    const hay = texts.filter(t => t !== undefined && t !== null && t !== "").join(" ").toLowerCase();
    return words.every(w => hay.includes(w));
}
export const problemWords = r => [r.text, r.vehicleName, r.vehicleName ? "van " + r.vehicleName : "", r.name, r.fixNote, r.by, r.status === "open" ? "open" : "fixed"];

// ---------- The date range calendar ----------
const pad2 = n => String(n).padStart(2, "0");
export const dayOf = (y, m, d) => y + "-" + pad2(m + 1) + "-" + pad2(d); // m: 0 is January
// A month's weeks, Monday first, with null before the 1st and after the last day
export function monthWeeks(y, m) {
    const lead = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7;
    const n = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const cells = Array(lead).fill(null);
    for (let d = 1; d <= n; d++) cells.push(dayOf(y, m, d));
    while (cells.length % 7) cells.push(null);
    const weeks = [];
    for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    return weeks;
}
// Tapping a day: the first tap picks the start, the second the end (an earlier day swaps them), a third starts again
export function rangePick(range, day) {
    const from = range && range.from, to = range && range.to;
    if (!from || to) return { from: day, to: "" };
    return day < from ? { from: day, to: from } : { from: from, to: day };
}

// A vehicle's entries grouped by category, in category order. Entries whose category was deleted go under "Other".
export function itemGroups(items, cats) {
    const list = Object.entries(items || {}).filter(([, it]) => hasContent(it)).map(([id, it]) => Object.assign({ id: id }, it))
        .sort((a, b) => entryTitle(a).localeCompare(entryTitle(b), undefined, { numeric: true, sensitivity: "base" }));
    const known = new Set(cats.map(c => c.id));
    const groups = cats.map(c => ({ cat: c, items: list.filter(it => it.cat === c.id) }));
    const other = list.filter(it => !known.has(it.cat));
    if (other.length) groups.push({ cat: { id: "", name: "Other" }, items: other });
    return groups;
}

// Service log, newest day first
export function serviceList(service) {
    return Object.entries(service || {}).filter(([, e]) => e && e.what && e.day).map(([id, e]) => Object.assign({ id: id }, e))
        .sort((a, b) => b.day.localeCompare(a.day) || (b.at || 0) - (a.at || 0));
}

// Search every vehicle's entries, service log and reminders. Every word must appear somewhere in the entry (or the
// vehicle or category name). [{ vehicle, kind: "item" | "service" | "reminder", catName, entry }]
export function searchGarage(q, vehicles, stored, cats) {
    const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const catName = id => (cats.find(c => c.id === id) || { name: "Other" }).name;
    const hit = text => words.every(w => text.toLowerCase().includes(w));
    const out = [];
    for (const v of vehicles) {
        const s = stored && stored[v.key];
        if (!s) continue;
        for (const [id, it] of Object.entries(s.items || {})) {
            if (!hasContent(it)) continue;
            const cn = catName(it.cat);
            if (hit([v.name, "van " + v.name, cn, it.label, it.value, it.part, it.note].concat(Object.values(it.extra || {})).filter(Boolean).join(" "))) out.push({ vehicle: v, kind: "item", catName: cn, entry: Object.assign({ id: id }, it) });
        }
        for (const [id, e] of Object.entries(s.service || {})) {
            if (!e || !e.what) continue;
            if (hit([v.name, "van " + v.name, "service", e.what, e.note, e.day].filter(Boolean).join(" "))) out.push({ vehicle: v, kind: "service", catName: "Service log", entry: Object.assign({ id: id }, e) });
        }
        for (const [id, r] of Object.entries(s.reminders || {})) {
            if (!r || !r.what) continue;
            if (hit([v.name, "van " + v.name, "reminder due", r.what, r.note, r.dueDay].filter(Boolean).join(" "))) out.push({ vehicle: v, kind: "reminder", catName: "Service due", entry: Object.assign({ id: id }, r) });
        }
    }
    return out.sort((a, b) => byName(a.vehicle, b.vehicle) || a.catName.localeCompare(b.catName));
}

// ---------- Dates ("YYYY-MM-DD" day keys, as the time clock's dayKey() makes them) ----------
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const dayUtc = k => { const [y, m, d] = k.split("-").map(Number); return Date.UTC(y, m - 1, d); };
export function daysBetween(from, to) { return Math.round((dayUtc(to) - dayUtc(from)) / 86400000); }
// n months after a day; the 31st becomes the last day of a shorter month
export function addMonths(key, n) {
    const [y, m, d] = key.split("-").map(Number);
    const t = new Date(Date.UTC(y, m - 1 + n, 1));
    const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
    return t.getUTCFullYear() + "-" + String(t.getUTCMonth() + 1).padStart(2, "0") + "-" + String(Math.min(d, last)).padStart(2, "0");
}

// ---------- Km and service reminders ----------
// The vehicle's km as far as we know: the larger of the last reading entered and the km on the service log
export function currentKm(s) {
    let km = s && s.odo && typeof s.odo.km === "number" ? s.odo.km : null;
    for (const e of Object.values((s && s.service) || {})) if (e && typeof e.km === "number" && (km === null || e.km > km)) km = e.km;
    return km;
}

// How a reminder stands: { state: "overdue" | "soon" | "ok", kmLeft, daysLeft } (kmLeft null when the km isn't known)
export function reminderState(r, km, today) {
    const kmLeft = typeof r.dueKm === "number" && typeof km === "number" ? r.dueKm - km : null;
    const daysLeft = typeof r.dueDay === "string" && DAY_RE.test(r.dueDay) ? daysBetween(today, r.dueDay) : null;
    const state = (kmLeft !== null && kmLeft <= 0) || (daysLeft !== null && daysLeft <= 0) ? "overdue"
        : (kmLeft !== null && kmLeft <= SOON_KM) || (daysLeft !== null && daysLeft <= SOON_DAYS) ? "soon" : "ok";
    return { state: state, kmLeft: kmLeft, daysLeft: daysLeft };
}
const STATE_ORDER = { overdue: 0, soon: 1, ok: 2 };
// A vehicle's reminders, the most urgent first: [{ id, ...reminder, st: reminderState }]
export function reminderList(reminders, km, today) {
    return Object.entries(reminders || {}).filter(([, r]) => r && r.what).map(([id, r]) => Object.assign({ id: id }, r, { st: reminderState(r, km, today) }))
        .sort((a, b) => STATE_ORDER[a.st.state] - STATE_ORDER[b.st.state] || (a.dueDay || "9").localeCompare(b.dueDay || "9") || (a.dueKm || 0) - (b.dueKm || 0));
}
// The most urgent state of a vehicle's reminders ("overdue", "soon", or "" when nothing is due)
export function serviceDue(s, today) {
    const list = reminderList(s && s.reminders, currentKm(s), today);
    return list.length && list[0].st.state !== "ok" ? list[0].st.state : "";
}

// A number from a form box ("182,500", "$89.99"): undefined when empty, "bad" when it isn't a number in range
function num(v, max, min) {
    const s = String(v === null || v === undefined ? "" : v).replace(/[$,\s]/g, "");
    if (!s) return undefined;
    const n = Number(s);
    return Number.isFinite(n) && n >= (min || 0) && n <= max ? n : "bad";
}

// A reminder from the form, ready to save. km: the vehicle's km now (null if unknown), today: a day key.
// It needs a km or a date it's due at, or how often it repeats (then the first one is counted from now).
export function cleanReminder(raw, km, today) {
    const what = trim(raw.what, MAX.what);
    if (!what) return { ok: false, error: "Say what's due, for example Oil change." };
    const dueKm = num(raw.dueKm, KM_MAX), everyKm = num(raw.everyKm, EVERY_KM_MAX, 1), everyMonths = num(raw.everyMonths, EVERY_MONTHS_MAX, 1);
    const dueDay = String(raw.dueDay || "");
    if (dueKm === "bad") return { ok: false, error: "The km it's due at should be a number, for example 190000." };
    if (everyKm === "bad") return { ok: false, error: "Every … km should be a number, for example 8000." };
    if (everyMonths === "bad" || (everyMonths !== undefined && !Number.isInteger(everyMonths))) return { ok: false, error: "Every … months should be a whole number from 1 to 120." };
    if (dueDay && !DAY_RE.test(dueDay)) return { ok: false, error: "Pick the date it's due." };
    const value = { what: what };
    if (dueKm !== undefined) value.dueKm = Math.round(dueKm);
    if (dueDay) value.dueDay = dueDay;
    if (everyKm !== undefined) value.everyKm = Math.round(everyKm);
    if (everyMonths !== undefined) value.everyMonths = everyMonths;
    if (value.dueKm === undefined && value.everyKm !== undefined) {
        if (typeof km !== "number" && value.dueDay === undefined && value.everyMonths === undefined) return { ok: false, error: "Enter the km it's due at, or update the vehicle's km first." };
        if (typeof km === "number") value.dueKm = km + value.everyKm;
    }
    if (value.dueDay === undefined && value.everyMonths !== undefined) value.dueDay = addMonths(today, value.everyMonths);
    if (value.dueKm === undefined && value.dueDay === undefined) return { ok: false, error: "Enter the km or the date it's due, or how often it repeats." };
    const note = trim(raw.note, MAX.note);
    if (note) value.note = note;
    return { ok: true, value: value };
}

// The next time a repeating reminder is due after it's done at doneKm (may be undefined) on doneDay.
// null: it doesn't repeat, so it's finished.
export function nextReminder(r, doneKm, doneDay) {
    if (!r.everyKm && !r.everyMonths) return null;
    const next = {};
    if (r.everyKm) {
        const from = typeof doneKm === "number" ? doneKm : typeof r.dueKm === "number" ? r.dueKm : null;
        if (from !== null) next.dueKm = from + r.everyKm;
    }
    if (r.everyMonths) next.dueDay = addMonths(doneDay, r.everyMonths);
    if (next.dueKm === undefined && next.dueDay === undefined) return null;
    return next;
}

export function cleanOdo(raw) {
    const km = num(raw.km, KM_MAX);
    if (km === undefined || km === "bad") return { ok: false, error: "Enter the km on the dash, for example 182500." };
    return { ok: true, value: { km: Math.round(km) } };
}

export function cleanProblem(raw) {
    const text = trim(raw.text, MAX.problem);
    if (!text) return { ok: false, error: "Say what's wrong, for example Passenger headlight out." };
    return { ok: true, value: { text: text } };
}

export function cleanVehicleName(raw) {
    const name = trim(raw, MAX.vname);
    if (!name) return { ok: false, error: "Give it a name, for example 14." };
    return { ok: true, value: name };
}

// ---------- Who saved it and when ----------
// The fields to save with an entry: who first added it is kept when it's edited, and at/by are the last change.
// Older entries only have at/by, which was when they were added.
export function stamps(old, who, ts) {
    const added = old ? (old.added !== undefined ? old.added : old.at) : ts;
    const addedBy = old ? (old.addedBy !== undefined ? old.addedBy : old.by) : who;
    const out = { at: ts, by: who };
    if (added !== undefined) out.added = added;
    if (addedBy !== undefined) out.addedBy = addedBy;
    return out;
}

// ---------- Edit history ----------
// Each edit to an entry or a problem keeps { at, by, was }: who edited it, when, and what each changed field said
// before ("" when it was empty). The newest EDITS_MAX are kept.
export const EDITS_MAX = 20;
export const ITEM_KEYS = ["label", "value", "part", "link", "note"];
export const SERVICE_KEYS = ["day", "what", "km", "cost", "note"];
export const REMINDER_KEYS = ["what", "dueKm", "dueDay", "everyKm", "everyMonths", "note"];
export const PROBLEM_KEYS = ["text", "fixNote"];
const fieldOf = (e, k) => {
    const v = e ? (isExtraKey(k) ? (e.extra || {})[k] : e[k]) : undefined;
    return v === undefined || v === null ? "" : v;
};
// An entry's keys to compare: the given ones plus any own field (x…) either version has
export function editKeys(old, next, keys) {
    const out = keys.slice();
    for (const e of [old, next]) for (const k of Object.keys((e && e.extra) || {})) if (isExtraKey(k) && !out.includes(k)) out.push(k);
    return out;
}
// { field: what it was } for each field that's different now; {} when nothing changed
export function editWas(old, next, keys) {
    const was = {};
    for (const k of keys) {
        const a = fieldOf(old, k), b = fieldOf(next, k);
        if (a !== b) was[k] = a;
    }
    return was;
}
// Newest first: [{ id, at, by, was }]. An edit still being saved (no number yet) counts as the newest.
export function editList(edits) {
    const t = e => typeof e.at === "number" ? e.at : Infinity;
    return Object.entries(edits || {}).filter(([, e]) => e && e.was && typeof e.was === "object" && Object.keys(e.was).length)
        .map(([id, e]) => ({ id: id, at: e.at, by: e.by || "", was: e.was })).sort((a, b) => t(b) - t(a));
}
// The ids of the oldest edits to delete so there's room for one more
export function editDrops(edits, max) {
    const list = editList(edits);
    return list.length < (max || EDITS_MAX) ? [] : list.slice((max || EDITS_MAX) - 1).map(e => e.id);
}
// The edits to save with an edited entry: the old ones (minus the oldest past EDITS_MAX) and the new one.
// null when nothing changed, so the entry keeps what it had.
export function withEdit(old, was, id, who, ts) {
    const kept = Object.assign({}, (old && old.edits) || {});
    if (!Object.keys(was).length) return Object.keys(kept).length ? kept : null;
    for (const d of editDrops(kept)) delete kept[d];
    kept[id] = { at: ts, by: who, was: was };
    return kept;
}

// ---------- Trash ----------
// Newest first: [{ tid, at, by, kind, vkey, vname, id, data }] (tid: its id in the trash, id: its id before)
export function trashList(trash) {
    return Object.entries(trash || {}).filter(([, t]) => t && t.kind && typeof t.at === "number")
        .map(([tid, t]) => Object.assign({}, t, { tid: tid })).sort((a, b) => b.at - a.at);
}
// trashList() with the entries that "Reset all info" trashed together (several items of one vehicle with the same
// time, since one write gives them all the same server time) joined into one: { group: true, tids, items: [...] }
export function trashGroups(list) {
    const out = [], seen = {};
    for (const t of list) {
        if (t.kind !== "item") { out.push(t); continue; }
        const k = t.vkey + "|" + t.at;
        if (seen[k]) { seen[k].items.push(t); continue; }
        seen[k] = { group: true, kind: "item", vkey: t.vkey, vname: t.vname, at: t.at, by: t.by, tid: t.tid, items: [t] };
        out.push(seen[k]);
    }
    return out.map(x => x.group && x.items.length === 1 ? x.items[0] : x);
}
// The trash older than TRASH_DAYS, to delete for good
export function trashExpired(trash, now) {
    return trashList(trash).filter(t => t.at < now - TRASH_DAYS * 86400000).map(t => t.tid);
}
// The database writes that put a trashed thing back (paths under garage/vehicles/{vkey}), or null if it can't be
export function restoreWrites(t, vehiclesPath) {
    const base = vehiclesPath + "/" + t.vkey;
    const sect = { item: "items", service: "service", reminder: "reminders" }[t.kind];
    if (sect) return t.id && t.data ? { [base + "/" + sect + "/" + t.id]: t.data } : null;
    if (t.kind !== "vehicle") return null;
    const d = t.data || {}, u = { [base + "/removed"]: null, [base + "/name"]: String(d.name || t.vname || t.vkey).slice(0, MAX.vname) };
    if (d.listed) u[base + "/listed"] = true;
    if (d.odo) u[base + "/odo"] = d.odo;
    for (const s of ["items", "service", "reminders"]) for (const [id, v] of Object.entries(d[s] || {})) u[base + "/" + s + "/" + id] = v;
    return u;
}

// ---------- Spreadsheet export ----------
// Text a spreadsheet would otherwise run as a formula gets a ' in front
const cell = v => {
    let s = v === null || v === undefined ? "" : String(v);
    if (/^[=+@\t\r]/.test(s) || (/^-/.test(s) && !/^-?\d+(\.\d+)?$/.test(s))) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
export function toCsv(rows) { return rows.map(r => r.map(cell).join(",")).join("\r\n") + "\r\n"; }

export const CSV_HEAD = ["Vehicle", "Section", "Category", "What", "Type or size", "Part #", "Link", "Date", "Km", "Cost", "Status", "Note", "Added by", "Last changed by", "Other fields"];
// Every vehicle's info, service log, reminders and problems as spreadsheet rows (the header row first).
// fmtTs turns a time into text; problems: reportList() output.
export function csvRows(vehicles, stored, cats, problems, fmtTs) {
    const rows = [CSV_HEAD];
    const catName = id => (cats.find(c => c.id === id) || { name: "Other" }).name;
    const names = fieldNames(cats);
    // The category's own fields, "Model number: 1234; Colour: white"
    const extras = it => entryFields(it, cats.find(c => c.id === it.cat), names).filter(f => f.extra && f.text).map(f => f.name + ": " + f.text).join("; ");
    const ts = v => typeof v === "number" ? fmtTs(v) : "";
    for (const v of vehicles) {
        const s = stored[v.key] || {};
        for (const gr of itemGroups(s.items, cats)) for (const it of gr.items)
            rows.push([v.name, "Info", catName(it.cat), it.label, it.value, it.part, it.link, "", "", "", "", it.note, it.addedBy || it.by, it.by, extras(it)]);
        for (const e of serviceList(s.service))
            rows.push([v.name, "Service", "", e.what, "", "", "", e.day, e.km, e.cost, "Done", e.note, e.addedBy || e.by, e.by, ""]);
        for (const r of Object.values(s.reminders || {})) if (r && r.what)
            rows.push([v.name, "Reminder", "", r.what, [r.everyKm ? "every " + r.everyKm + " km" : "", r.everyMonths ? "every " + r.everyMonths + " months" : ""].filter(Boolean).join(", "),
                "", "", r.dueDay, r.dueKm, "", "Due", r.note, r.addedBy || r.by, r.by, ""]);
        for (const p of problems.filter(p => p.vkey === v.key))
            rows.push([v.name, "Problem", "", p.text, "", "", "", ts(p.at), "", "", p.status === "open" ? "Open" : "Fixed" + (p.fixNote ? ": " + p.fixNote : ""), "", p.name || "", p.by || "", ""]);
    }
    return rows;
}

const trim = (v, n) => String(v === null || v === undefined ? "" : v).trim().slice(0, n);

// Only plain web links are saved (no javascript: or other schemes). "" when it's empty, null when it isn't a link.
export function cleanLink(v) {
    let s = trim(v, MAX.link);
    if (!s) return "";
    if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = "https://" + s;
    try {
        const u = new URL(s);
        if (u.protocol !== "https:" && u.protocol !== "http:") return null;
        return u.href.length <= MAX.link ? u.href : null;
    } catch (e) { return null; }
}

// An entry from the form, ready to save: { ok: true, value } or { ok: false, error }
// raw: { cat, label, value, part, link, note, extra: { key: text } }. fields: the fields the form showed (entryFields);
// when the category has its "What" field on, that one has to be filled in, otherwise any one field will do.
export function cleanItem(raw, fields) {
    if (!raw.cat) return { ok: false, error: "Pick a category." };
    const labelField = fields ? fields.find(f => f.key === "label" && f.on) : builtin("label");
    const label = trim(raw.label, MAX.label);
    if (labelField && !label) return { ok: false, error: labelField.name === "What" ? "Give it a name, for example Headlight." : "Fill in " + labelField.name + "." };
    const link = cleanLink(raw.link);
    const linkName = (fields && fields.find(f => f.key === "link") || { name: "The link" }).name;
    if (link === null) return { ok: false, error: (linkName === "Where to buy (link)" ? "The link" : linkName) + " should be a web address, for example https://www.partsource.ca/…" };
    const value = { cat: String(raw.cat).slice(0, 40) };
    const v = trim(raw.value, MAX.value), part = trim(raw.part, MAX.part), note = trim(raw.note, MAX.note);
    if (label) value.label = label;
    if (v) value.value = v;
    if (part) value.part = part;
    if (link) value.link = link;
    if (note) value.note = note;
    const extra = {};
    for (const [k, x] of Object.entries(raw.extra || {})) { const t = trim(x, EXTRA_MAX); if (isExtraKey(k) && t) extra[k] = t; }
    if (Object.keys(extra).length) value.extra = extra;
    if (!hasContent(value)) return { ok: false, error: "Fill in at least one field." };
    return { ok: true, value: value };
}

export function cleanService(raw) {
    const what = trim(raw.what, MAX.what);
    if (!DAY_RE.test(String(raw.day || ""))) return { ok: false, error: "Pick the date it was done." };
    if (!what) return { ok: false, error: "Say what was done, for example Oil change." };
    const value = { day: raw.day, what: what };
    const km = num(raw.km, KM_MAX), cost = num(raw.cost, COST_MAX);
    if (km === "bad") return { ok: false, error: "The km should be a number, for example 182500." };
    if (cost === "bad") return { ok: false, error: "The cost should be a number, for example 89.99." };
    if (km !== undefined) value.km = Math.round(km);
    if (cost !== undefined) value.cost = Math.round(cost * 100) / 100;
    const note = trim(raw.note, MAX.note);
    if (note) value.note = note;
    return { ok: true, value: value };
}

export function fmtKm(n) { return Math.round(n).toLocaleString("en-CA") + " km"; }
export function fmtMoney(n) { return "$" + Number(n).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

// ---------- Ask AI ----------
// The Vehicle category: year, make, model, trim and engine, as the category's own fields (like any field added in
// the category window), so each vehicle has one entry in it. Garage adds it the first time someone asks for it.
export const VEHICLE_CAT_ID = "vehicle";
export const VEHICLE_CAT_FIELDS = {
    xyear: { name: "Year", order: 0 }, xmake: { name: "Make", order: 1 }, xmodel: { name: "Model", order: 2 },
    xtrim: { name: "Trim", order: 3 }, xengine: { name: "Engine", order: 4 },
    label: { name: "What", order: 5, off: true }, value: { name: "Type or size", order: 6, off: true },
    part: { name: "Part number", order: 7, off: true }, link: { name: "Where to buy (link)", order: 8, off: true },
    note: { name: "Note", order: 9 }
};
// The Vehicle category in sortCategories() output: the one Garage added, or one someone already called Vehicle
export const vehicleCat = cats => (cats || []).find(c => c.id === VEHICLE_CAT_ID) || (cats || []).find(c => /^vehicle( info| details)?$/i.test(c.name)) || null;
// "2019 Ford Transit 250 XLT", from the vehicle's entries in the Vehicle category ("" when nothing's saved)
export function vehicleSummary(s, cats) {
    const cat = vehicleCat(cats);
    if (!cat) return "";
    const got = {};
    for (const it of Object.values((s && s.items) || {})) {
        if (!it || it.cat !== cat.id) continue;
        for (const f of entryFields(it, cat, fieldNames(cats))) if (f.text && !got[f.name.toLowerCase()]) got[f.name.toLowerCase()] = f.text.trim();
    }
    return ["year", "make", "model", "trim"].map(k => got[k]).filter(Boolean).join(" ");
}

// The licence plate (not the VIN) is only sent when it's checked: an entry called Plate, or a field called Plate
const PLATE_RE = /\b(plates?|licen[cs]e)\b/i, VIN_RE = /\bvin\b/i;
export const isPlate = t => PLATE_RE.test(String(t || "")) && !VIN_RE.test(String(t || ""));

// ---------- Ask AI: our other vehicles ----------
// Ask AI can add the problems, fixes and service of our other company vehicles, so the AI can see when another van of
// the same make and model had the same problem and what fixed it. Matched by make and model from the Vehicle category.
const FACT_NAMES = ["year", "make", "model", "trim", "engine"];
// { year, make, model, trim, engine } of a vehicle (only the ones saved), from its Vehicle category entry
export function vehicleFacts(s, cats) {
    const cat = vehicleCat(cats), out = {};
    if (!cat) return out;
    for (const it of Object.values((s && s.items) || {})) {
        if (!it || it.cat !== cat.id) continue;
        for (const f of entryFields(it, cat, fieldNames(cats))) {
            const k = String(f.name || "").trim().toLowerCase(), t = String(f.text || "").trim();
            if (t && FACT_NAMES.includes(k) && !out[k]) out[k] = t;
        }
    }
    return out;
}
// The Vehicle category's field for each fact: { year: "xyear", ... } (by the field's name, so a renamed key still works)
export function factFields(cat) {
    const out = {};
    for (const f of (cat && cat.fields) || []) {
        const k = String(f.name || "").trim().toLowerCase();
        if (FACT_NAMES.includes(k) && !out[k] && f.key !== "label") out[k] = f.key;
    }
    return out;
}
// "gmc|savana": the make and the model's first word, so a Savana 2500 and a Savana Cargo 3500 match. Weight numbers
// stuck to it go (Transit-250, E350, F150). Connect and City stay, as they're other vehicles (Transit Connect).
// "" when the make or the model is missing.
const MAKE_SAME = { chevy: "chevrolet", vw: "volkswagen", mercedes: "mercedesbenz", benz: "mercedesbenz" };
export function modelKey(f) {
    const make = String((f && f.make) || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const words = String((f && f.model) || "").toLowerCase().split(/[^a-z0-9]+/)
        .map(w => /[a-z]/.test(w.replace(/\d+(hd)?$/, "")) ? w.replace(/\d+(hd)?$/, "") : w)
        .filter(w => w && !/^\d+(hd)?$/.test(w));
    if (!make || !words.length) return "";
    return (MAKE_SAME[make] || make) + "|" + words[0] + (words[1] === "connect" || words[1] === "city" ? words[1] : "");
}
// "2018 GMC Savana 2500 LT"
export const factsText = f => ["year", "make", "model", "trim"].map(k => f[k]).filter(Boolean).join(" ");

// The other company vehicles to send: [{ key, name, facts, s, problems }], ones with nothing to send left out.
// o: { key (this vehicle), mode ("same" | "all"), vehicles ([{ key, name }]), stored, cats, problems (reportList() of
// every vehicle) }. Same make and model first by the nearest year, then by name.
export function otherVehicles(o) {
    const facts = k => vehicleFacts(o.stored[k], o.cats);
    const mine = facts(o.key), mk = modelKey(mine), year = parseInt(mine.year, 10);
    if (o.mode !== "all" && o.mode !== "same") return [];
    if (o.mode === "same" && !mk) return [];
    const out = [];
    for (const v of o.vehicles || []) {
        if (!v || v.key === o.key) continue;
        const f = facts(v.key), same = !!mk && modelKey(f) === mk;
        if (o.mode === "same" && !same) continue;
        const s = o.stored[v.key] || {}, problems = (o.problems || []).filter(p => p.vkey === v.key);
        if (!problems.length && !serviceList(s.service).length) continue;
        const y = parseInt(f.year, 10);
        out.push({ key: v.key, name: v.name, facts: f, s: s, problems: problems, same: same, gap: isNaN(year) || isNaN(y) ? 99 : Math.abs(year - y) });
    }
    return out.sort((a, b) => (b.same - a.same) || a.gap - b.gap || String(a.name).localeCompare(String(b.name), undefined, { numeric: true }));
}
// How many of the vehicles have no make or model saved (they can't be matched)
export const unmatched = (vehicles, stored, cats) => (vehicles || []).filter(v => !modelKey(vehicleFacts(stored[v.key], cats))).length;

// The other vehicles, as text to add under this vehicle's records. Each one's newest OTHER_MAX problems and service
// entries go (the rest are counted), so the whole fleet still pastes. Plates, VINs and people's names aren't sent.
export const OTHER_MAX = 25;
export function otherText(list, o) {
    if (!list.length) return "";
    const day = t => typeof t === "number" ? o.day(t) : "";
    const flat = t => String(t || "").replace(/\s+/g, " ").trim();
    const capped = (lines, n, what) => lines.slice(0, OTHER_MAX).concat(n > OTHER_MAX ? ["  (" + (n - OTHER_MAX) + " older " + what + " not sent)"] : []);
    const out = ["", "", o.mode === "same" ? "OUR OTHER VEHICLES OF THE SAME MAKE AND MODEL (" + o.model + ")" : "OUR OTHER VEHICLES",
        "Our records for our other " + (o.mode === "same" ? "vehicles of the same make and model" : "company vehicles") + ". If one of them had the same or a " +
        "similar problem, say which vehicle, what fixed it, and whether it came back. Don't mix up their records with the vehicle above."];
    for (const v of list) {
        const km = currentKm(v.s), f = v.facts;
        out.push("", "OTHER VEHICLE: " + [v.name, factsText(f), f.engine ? "engine " + f.engine : "", km === null ? "" : fmtKm(km)].filter(Boolean).join(" · "));
        const open = v.problems.filter(p => p.status === "open"), fixed = v.problems.filter(p => p.status !== "open");
        if (open.length) out.push("Open problems:", ...capped(open.map(p => "- " + day(p.at) + ": " + flat(p.text)), open.length, "open problems"));
        if (fixed.length) out.push("Fixed problems:", ...capped(fixed.map(p => "- " + day(p.at) + ": " + flat(p.text) + " | fixed" + (p.doneAt ? " " + day(p.doneAt) : "") +
            (p.fixNote ? ": " + flat(p.fixNote) : "")), fixed.length, "fixed problems"));
        const svc = serviceList(v.s.service);
        if (svc.length) out.push("Service log (newest first):", ...capped(svc.map(e => "- " + [e.day + ": " + e.what, typeof e.km === "number" ? fmtKm(e.km) : "",
            e.note ? flat(e.note) : ""].filter(Boolean).join("; ")), svc.length, "service entries"));
    }
    return out.join("\n");
}

// ---------- Year, make and model of every vehicle ----------
// The VIN saved on a vehicle: an entry called VIN, or a field called VIN ("" when there's none)
export function vinOf(s, cats) {
    const names = fieldNames(cats);
    for (const it of Object.values((s && s.items) || {})) {
        if (!it) continue;
        const cat = (cats || []).find(c => c.id === it.cat) || null;
        const fs = entryFields(it, cat, names).filter(f => String(f.text || "").trim());
        const named = fs.find(f => f.key !== "label" && VIN_RE.test(f.name));
        if (named) return named.text.trim().toUpperCase();
        const lab = fs.find(f => f.key === "label");
        if (lab && VIN_RE.test(lab.text)) {
            const v = fs.find(f => f.key === "value") || fs.find(f => f.key === "part") || fs.find(f => f.key !== "label" && f.key !== "note" && f.key !== "link");
            if (v) return v.text.trim().toUpperCase();
        }
    }
    return "";
}
// The question for the AI: read the year, make, model, trim and engine from each VIN. rows: [{ name, vin }]
const MODELS_TAG = "garage_models";
export function modelsPrompt(rows) {
    return ["Decode each VIN below and tell me the vehicle's model year, make, model, trim and engine.", "",
        "RULES",
        "- Go by the VIN. Leave a value out (empty) when you can't be sure of it. Don't guess.",
        "- Model without the make, for example Savana 2500, not GMC Savana 2500.",
        "- Engine short, for example 6.0L V8.",
        "- Answer with one code block of JSON, exactly like this:",
        '{"' + MODELS_TAG + '": [{"vehicle": "Van 7", "year": "2018", "make": "GMC", "model": "Savana 2500", "trim": "", "engine": "6.0L V8"}]}',
        "", "VEHICLES"].concat(rows.map(r => "- " + r.name + ": VIN " + r.vin)).join("\n");
}
// The AI's answer: { ok, rows: [{ vehicle, year, make, model, trim, engine }] } or { ok: false, error }
export function parseModels(text) {
    const t = String(text || "").replace(/[“”]/g, '"');
    const tries = [], fence = /```[a-zA-Z]*\s*\n?([\s\S]*?)```/g;
    let m;
    while ((m = fence.exec(t))) tries.push(m[1]);
    const at = t.indexOf(MODELS_TAG), open = at < 0 ? -1 : t.lastIndexOf("{", at);
    if (open >= 0 && t.lastIndexOf("}") > open) tries.push(t.slice(open, t.lastIndexOf("}") + 1));
    for (const raw of tries) {
        if (raw.indexOf(MODELS_TAG) < 0) continue;
        let j;
        try { j = JSON.parse(raw.replace(/,\s*([}\]])/g, "$1").trim()); } catch (e) { continue; }
        if (!j || !Array.isArray(j[MODELS_TAG])) continue;
        const rows = j[MODELS_TAG].filter(r => r && typeof r === "object" && String(r.vehicle || "").trim()).map(r => {
            const o = { vehicle: String(r.vehicle).trim() };
            for (const k of FACT_NAMES) o[k] = String(r[k] === undefined || r[k] === null ? "" : r[k]).trim().slice(0, EXTRA_MAX);
            return o;
        });
        return { ok: true, rows: rows };
    }
    return { ok: false, error: "Couldn't find Garage's part of the answer. Copy the AI's whole answer (or its code block that starts with {\"" + MODELS_TAG + "\") and paste it here." };
}

// The parts that can be sent, in order: [{ key, name, on, group, at }] (on: checked to start with). "c:" + id is a
// category, "c:" alone the Other group (entries whose category was deleted), there when other is true. Each problem
// (problems: reportList() for this vehicle) is "p:" + its id, with group "open" or "fixed" and at (when reported).
export function aiParts(cats, other, problems) {
    const prob = (list, group) => list.map(p => ({ key: "p:" + p.id, name: String(p.text).replace(/\s+/g, " "), on: true, group: group, at: p.at }));
    const ps = problems || [];
    return [{ key: "km", name: "Km", on: true }]
        .concat((cats || []).map(c => ({ key: "c:" + c.id, name: c.name, on: true })), other ? [{ key: "c:", name: "Other", on: true }] : [])
        .concat([{ key: "plate", name: "Licence plate", on: false }],
            prob(ps.filter(p => p.status === "open"), "open"), prob(ps.filter(p => p.status !== "open"), "fixed"),
            [{ key: "service", name: "Service log", on: true }, { key: "reminders", name: "Service due", on: true }, { key: "oil", name: "Oil checks", on: true }]);
}
// The two groups the problems are in
export const AI_GROUPS = { open: "Open problems", fixed: "Fixed problems" };

// Questions to start from
export const AI_QUESTIONS = [
    { name: "Diagnose problems", text: "What could be causing the open problems below, and what should we check first?" },
    { name: "Maintenance due", text: "What maintenance should this vehicle have at its current km, and is anything overdue going by the service log?" },
    { name: "Recalls and common issues", text: "What are the common problems and any recalls for this vehicle? Use the VIN if it's below." }
];

// Quick questions: the buttons under Ask AI's question box. Everyone shares one list in garage/ai_prompts/{id}
// { name, text, order }, which admins and staff can change; until someone does, it's AI_QUESTIONS.
export const AI_PROMPT_IDS = ["q1", "q2", "q3"];       // AI_QUESTIONS' ids when they're first saved
export function defaultAiPrompts() {
    const out = {};
    AI_QUESTIONS.forEach((q, i) => { out[AI_PROMPT_IDS[i]] = { name: q.name, text: q.text, order: i }; });
    return out;
}
// [{ id, name, text, order }] in order; AI_QUESTIONS when nothing is saved (or none of it is usable)
export function aiPromptList(raw) {
    const list = Object.entries(raw || {})
        .filter(([, q]) => q && String(q.name || "").trim() && String(q.text || "").trim())
        .map(([id, q]) => ({ id: id, name: String(q.name).trim(), text: String(q.text).trim(), order: typeof q.order === "number" ? q.order : 999 }))
        .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
    return list.length ? list : Object.entries(defaultAiPrompts()).map(([id, q]) => Object.assign({ id: id }, q));
}
// A quick question to save: { name, text } trimmed (no length limit), or null when either is empty
export function cleanAiPrompt(name, text) {
    const n = String(name || "").trim(), t = String(text || "").trim();
    return n && t ? { name: n, text: t } : null;
}

// Where the text goes. None of them fills its box from a link for this much text, so it's copied and pasted.
export const AI_TARGETS = [
    { key: "gemini", name: "Gemini", url: "https://gemini.google.com/app" },
    { key: "chatgpt", name: "ChatGPT", url: "https://chatgpt.com/" },
    { key: "claude", name: "Claude", url: "https://claude.ai/new" }
];

// The question and the checked parts of a vehicle's records, as text to paste into an AI chat.
// o: { question, name, s (garage/vehicles/{key}), cats, problems (reportList() for this vehicle), oils (oilList() for
// this vehicle), oilLast ({ at } or null), oilDays, today (day key), day (time → day key), pick (Set of aiParts keys) }.
// People's names aren't sent.
export function aiText(o) {
    const pick = k => o.pick.has(k), s = o.s || {}, out = [];
    const day = t => typeof t === "number" ? o.day(t) : "";
    const section = (title, lines) => { if (lines.length) out.push("", title, ...lines); };
    out.push(String(o.question || "").trim() || "Tell me what's useful to know about this vehicle.");
    out.push("", "Below are our fleet records for this vehicle. Use them in your answer, look up anything else you need " +
        "(for example from the VIN), and say clearly when something is a guess.");
    out.push("", "VEHICLE: " + o.name, "Today: " + o.today);
    if (pick("km")) {
        const km = currentKm(s);
        out.push("Km: " + (km === null ? "not known" : fmtKm(km) + (s.odo && s.odo.km === km ? " (read on " + (s.odo.day || day(s.odo.at)) + ")" : " (from the service log)")));
    }
    const names = fieldNames(o.cats);
    for (const gr of itemGroups(s.items, o.cats)) {
        if (!pick("c:" + gr.cat.id)) continue;
        const lines = [];
        for (const it of gr.items) {
            let fs = entryFields(it, gr.cat.id ? gr.cat : null, names).filter(f => f.text.trim());
            if (!pick("plate")) {
                const lab = fs.find(f => f.key === "label");
                if (isPlate(lab ? lab.text : entryTitle(it))) continue;
                fs = fs.filter(f => !isPlate(f.name));
            }
            if (!fs.length) continue;
            // a value an AI filled in that nobody has confirmed yet says so, so it isn't taken as checked
            fs = fs.map(f => it.ai && it.ai[f.key] ? Object.assign({}, f, { text: f.text + " (filled in by AI, not checked yet)" }) : f);
            const lab = fs.find(f => f.key === "label");
            const val = fs.find(f => f.key === "value");
            const head = lab ? lab.text + (val ? ": " + val.text : "") : "";
            const rest = fs.filter(f => !lab || (f !== lab && f !== val)).map(f => f.name + ": " + f.text.replace(/\s+/g, " "));
            lines.push("- " + [head].concat(rest).filter(Boolean).join("; "));
        }
        section(gr.cat.name.toUpperCase(), lines);
    }
    const probs = (o.problems || []).filter(p => pick("p:" + p.id));
    section("OPEN PROBLEMS (reported by drivers or the office)", probs.filter(p => p.status === "open").map(p => "- " + day(p.at) + ": " + p.text.replace(/\s+/g, " ")));
    section("FIXED PROBLEMS", probs.filter(p => p.status !== "open").map(p => "- " + day(p.at) + ": " + p.text.replace(/\s+/g, " ") +
        " | fixed" + (p.doneAt ? " " + day(p.doneAt) : "") + (p.fixNote ? ": " + p.fixNote.replace(/\s+/g, " ") : "")));
    if (pick("service")) section("SERVICE LOG (newest first)", serviceList(s.service).map(e => "- " + [e.day + ": " + e.what,
        typeof e.km === "number" ? fmtKm(e.km) : "", typeof e.cost === "number" ? fmtMoney(e.cost) : "", e.note ? e.note.replace(/\s+/g, " ") : ""].filter(Boolean).join("; ")));
    if (pick("reminders")) section("SERVICE DUE", reminderList(s.reminders, currentKm(s), o.today).map(r => {
        const st = r.st, due = [];
        if (typeof r.dueKm === "number") due.push("at " + fmtKm(r.dueKm) + (st.kmLeft === null ? "" : st.kmLeft < 0 ? " (" + fmtKm(-st.kmLeft) + " overdue)" : " (" + fmtKm(st.kmLeft) + " to go)"));
        if (r.dueDay) due.push("on " + r.dueDay);
        const every = [r.everyKm ? "every " + fmtKm(r.everyKm) : "", r.everyMonths ? "every " + r.everyMonths + (r.everyMonths === 1 ? " month" : " months") : ""].filter(Boolean).join(" or ");
        return "- " + [r.what + (due.length ? ", due " + due.join(" or ") : ""), every, st.state === "overdue" ? "OVERDUE" : st.state === "soon" ? "due soon" : "", r.note ? r.note.replace(/\s+/g, " ") : ""].filter(Boolean).join("; ");
    }));
    if (pick("oil")) {
        const done = (o.oils || []).filter(x => x.state === "checked").length, missed = (o.oils || []).filter(x => x.state === "missed").length;
        const lines = [];
        if (o.oilLast && typeof o.oilLast.at === "number") lines.push("- Last checked " + day(o.oilLast.at));
        if (done || missed) lines.push("- Last " + o.oilDays + " days: checked on " + done + (done === 1 ? " shift" : " shifts") + ", not checked on " + missed);
        section("OIL LEVEL CHECKS (drivers are asked on the time clock to check the oil)", lines);
    }
    return out.join("\n");
}

// ---------- Fill in what's missing, with an AI ----------
// "Fill missing info" in Ask AI puts a prompt in the question box listing every category's fields this vehicle has
// nothing in yet. The AI answers each one in its own code box (so each has a copy button), then in one JSON block
// that's pasted back into Garage ("Save AI answer"), which shows each value to check before it's filled in.
// A value filled in this way keeps ai/{field}: { at, by } on its entry until someone confirms it, which turns it into
// ok/{field}: { at, by } (the check mark). Changing the field by hand drops both: it's then that person's own value.
const FILL_TAG = "garage_fill";
// A category whose "What" field is off holds one entry per vehicle (like Vehicle: year, make, model); one with it on
// holds a list (Lights: Headlight, Brake light...)
export const isListCat = cat => !!(cat && (cat.fields || categoryFields(null)).some(f => f.key === "label" && f.on));
const fieldText = (it, k) => String((isExtraKey(k) ? ((it && it.extra) || {})[k] : it && it[k]) || "").trim();

// What's missing, by category: [{ cat, list, fields (the ones that are on), entries: [{ id, title, missing: [field] }],
// full: [titles of list entries with nothing missing] }]. Entries already filled in completely are left out of entries.
export function fillGaps(s, cats) {
    const out = [];
    for (const gr of itemGroups((s && s.items) || {}, cats || [])) {
        if (!gr.cat.id) continue;
        const fields = gr.cat.fields.filter(f => f.on), list = isListCat(gr.cat);
        const entries = [], full = [];
        for (const it of gr.items) {
            const missing = fields.filter(f => !fieldText(it, f.key));
            if (missing.length) entries.push({ id: it.id, title: entryTitle(it), missing: missing });
            else full.push(entryTitle(it));
        }
        if (list || entries.length || !gr.items.length) out.push({ cat: gr.cat, list: list, fields: fields, entries: entries, full: full, none: !gr.items.length });
    }
    return out;
}

// The prompt that goes in the question box. name: the vehicle's name.
export function fillPrompt(name, s, cats) {
    const gaps = fillGaps(s, cats);
    const q = t => '"' + String(t).replace(/"/g, "'") + '"';
    const lines = [
        "Fill in what's missing from our fleet records for this vehicle (" + name + "). Use the VIN, year, make, model and anything else in the records below, and look up the rest.",
        "",
        "RULES",
        "- Only fill in what's listed under WHAT'S MISSING. Never change anything we already have.",
        "- Each answer is only the value that goes in the field, nothing else. For example H11, not \"The low beam bulb is an H11\".",
        "- Leave out anything you can't find or aren't sure of. Don't guess. A wrong part number is worse than none.",
        "- A link must be a full https:// web address of a page that exists.",
        "- A note is one short line, only when it's worth knowing.",
        "- For a category marked LIST, also suggest the entries it should have for this vehicle that we don't have yet, each with its fields filled in.",
        "",
        "HOW TO ANSWER",
        "1. For people: under a heading for each category (and each entry), write each field's name, then its answer alone in its own code block, so it has a copy button.",
        "2. Last, for Garage: ONE code block of JSON with every answer, exactly in this shape:",
        "```json",
        "{\"" + FILL_TAG + "\": " + q(name) + ", \"entries\": [",
        "  {\"cat\": \"category id\", \"id\": \"entry id\", \"fields\": {\"field key\": \"answer\"}},",
        "  {\"cat\": \"category id\", \"fields\": {\"field key\": \"answer\"}}",
        "]}",
        "```",
        "\"cat\" is the category id and the field keys are the ones listed below. Use \"id\" only for an entry we already have; leave it out for a new one.",
        "",
        "WHAT'S MISSING"
    ];
    if (!gaps.length) lines.push("Nothing: every category is filled in. Suggest only new entries for the LIST categories, if any are worth adding.");
    for (const gp of gaps) {
        lines.push("", "Category " + q(gp.cat.name) + " (cat: " + gp.cat.id + ")" + (gp.list ? " - LIST" : " - one entry") +
            ". Fields: " + gp.fields.map(f => f.key + " = " + f.name).join(", "));
        for (const e of gp.entries) lines.push("- " + (gp.list ? "Entry " + q(e.title) : "Its entry") + " (id: " + e.id + "): missing " + e.missing.map(f => f.key).join(", "));
        if (!gp.list && gp.none) lines.push("- No entry yet: fill in each field (no id).");
        if (gp.list) {
            if (gp.full.length) lines.push("- Already complete: " + gp.full.map(q).join(", "));
            lines.push("- New entries: suggest the ones this vehicle should have that aren't above (no id; give each one its " + (gp.fields.find(f => f.key === "label") || { name: "What" }).name + ").");
        }
    }
    return lines.join("\n");
}

// The JSON at the end of the AI's answer: { ok: true, vehicle, entries: [{ cat, id, fields }] } or { ok: false, error }
export function parseFill(text) {
    const t = String(text || "");
    const tries = [];
    const fence = /```[a-zA-Z]*\s*\n?([\s\S]*?)```/g;
    let m;
    while ((m = fence.exec(t))) tries.push(m[1]);
    tries.reverse();
    const at = t.indexOf(FILL_TAG), open = at < 0 ? t.indexOf("{") : t.lastIndexOf("{", at);
    if (open >= 0 && t.lastIndexOf("}") > open) tries.push(t.slice(open, t.lastIndexOf("}") + 1));
    for (const raw of tries) {
        if (!/"entries"/.test(raw)) continue;
        const clean = raw.replace(/[“”]/g, '"').replace(/,\s*([}\]])/g, "$1").trim();
        let j;
        try { j = JSON.parse(clean); } catch (e) { continue; }
        if (!j || !Array.isArray(j.entries)) continue;
        const entries = j.entries.filter(e => e && typeof e === "object" && e.fields && typeof e.fields === "object")
            .map(e => ({ cat: String(e.cat || "").trim(), id: e.id ? String(e.id).trim() : "", fields: e.fields }));
        return { ok: true, vehicle: typeof j[FILL_TAG] === "string" ? j[FILL_TAG] : "", entries: entries };
    }
    return { ok: false, error: "Couldn't find Garage's part of the answer. Copy the AI's whole answer (or just its last code block, the one that starts with {\"" + FILL_TAG + "\") and paste it here." };
}

// What the answer would fill in, checked against what the vehicle has now: [{ cat, id (null: a new entry), title,
// fields: [{ key, name, value }] }], in the categories' order. Only empty fields are filled; unknown categories and
// fields are left out, a link that isn't a web address is dropped, and each value is cut to its field's length.
// A new entry with the same "What" as one the vehicle has (or any new one in a one-entry category that has its
// entry) fills in that entry instead.
export function fillPlan(entries, s, cats) {
    const items = (s && s.items) || {};
    const out = [];
    const findCat = c => (cats || []).find(x => x.id === c) || (cats || []).find(x => x.name.toLowerCase() === String(c).toLowerCase());
    for (const e of entries || []) {
        const cat = findCat(e.cat);
        if (!cat) continue;
        const fields = cat.fields.filter(f => f.on), list = isListCat(cat);
        const vals = {};
        for (const [k, v] of Object.entries(e.fields)) {
            const f = fields.find(x => x.key === k) || fields.find(x => x.name.toLowerCase() === String(k).toLowerCase());
            if (!f || v === null || v === undefined || typeof v === "object") continue;
            let text = f.long ? String(v).trim() : String(v).replace(/\s+/g, " ").trim();
            if (f.key === "link") text = cleanLink(text) || "";
            text = text.slice(0, f.max);
            if (text) vals[f.key] = text;
        }
        if (!Object.keys(vals).length) continue;
        const mine = Object.entries(items).filter(([, it]) => it && it.cat === cat.id && hasContent(it));
        let id = e.id && items[e.id] && items[e.id].cat === cat.id ? e.id : null;
        if (!id && !list && mine.length) id = mine[0][0];
        if (!id && vals.label) { const same = mine.find(([, it]) => fieldText(it, "label").toLowerCase() === vals.label.toLowerCase()); if (same) id = same[0]; }
        if (!id) {
            const pend = out.find(p => !p.id && p.cat === cat.id && (!list || (p.values.label || "").toLowerCase() === (vals.label || "").toLowerCase()));
            if (pend) { for (const [k, v] of Object.entries(vals)) if (!pend.values[k]) pend.values[k] = v; continue; }
            if (list && !vals.label) continue;
            out.push({ cat: cat.id, id: null, values: vals });
            continue;
        }
        const it = items[id];
        const pend = out.find(p => p.id === id) || (out.push({ cat: cat.id, id: id, values: {} }), out[out.length - 1]);
        for (const [k, v] of Object.entries(vals)) if (!fieldText(it, k) && !pend.values[k]) pend.values[k] = v;
    }
    const order = c => (cats || []).findIndex(x => x.id === c);
    return out.filter(p => Object.keys(p.values).length).sort((a, b) => order(a.cat) - order(b.cat)).map(p => {
        const cat = findCat(p.cat), fields = cat.fields.filter(f => f.on);
        return {
            cat: p.cat, catName: cat.name, id: p.id,
            title: !isListCat(cat) ? cat.name : p.id ? entryTitle(items[p.id]) : p.values.label,
            fields: fields.filter(f => p.values[f.key]).map(f => ({ key: f.key, name: f.name, value: p.values[f.key], max: f.max, long: !!f.long }))
        };
    });
}

// An entry with the picked values filled in (values: { field: text }), in the shape cleanItem() takes
export function fillRaw(old, cat, values) {
    const raw = { cat: cat, extra: Object.assign({}, (old && old.extra) || {}) };
    for (const k of ITEM_KEYS) if (old && old[k] !== undefined) raw[k] = old[k];
    for (const [k, v] of Object.entries(values)) { if (isExtraKey(k)) raw.extra[k] = v; else raw[k] = v; }
    return raw;
}

// The AI marks and check marks an edited entry keeps: only the ones on fields that still say the same thing.
// Adds ai/ok to value (the entry about to be saved) and returns it.
export function carryMarks(old, value) {
    for (const m of ["ai", "ok"]) {
        const kept = {};
        for (const [k, x] of Object.entries((old && old[m]) || {})) if (x && fieldText(old, k) && fieldText(old, k) === fieldText(value, k)) kept[k] = x;
        if (Object.keys(kept).length) value[m] = kept; else delete value[m];
    }
    return value;
}

// ---------- Change log (the Change log tab) ----------
// The kinds of change the Change log can filter by, in the order its buttons show
export const CHANGE_CATS = [
    ["vehicles", "Vehicles"], ["parts", "Parts & info"], ["service", "Service log"], ["reminders", "Service due"],
    ["problems", "Problems"], ["oil", "Oil checks"], ["categories", "Categories"], ["trash", "Trash"], ["other", "Other"]
];
export const CHANGE_CAT_IDS = CHANGE_CATS.map(c => c[0]);
export const CHANGE_MAX = { text: 300, side: 300 };   // database.rules.json checks the same numbers
// The kind of change a Changes line is about, from how its text starts (every line Garage writes starts one of these ways)
export function changeCategory(text) {
    const t = String(text || "").trim();
    if (/^(Vehicle (added|removed)|Km updated)/i.test(t)) return "vehicles";
    if (/^((Logged|Changed|Deleted) service|Oil check logged)/i.test(t)) return "service";
    if (/^(Reminder done|(Added|Changed|Deleted) reminder)/i.test(t)) return "reminders";
    if (/^Categor(y|ies) /i.test(t)) return "categories";
    if (/^(Deleted for good from the Trash|Put back from the Trash|Emptied .*Trash)/i.test(t)) return "trash";
    if (/^(Problem|Fix note edited|Fixed problem|Sent to chat)/i.test(t)) return "problems";
    if (/^(Oil check|Asked for an oil check|Missed oil check|Cleared .*oil check|Brought back .*oil check)/i.test(t)) return "oil";
    if (/^(Added|Changed|Deleted|AI filled in|Confirmed) /i.test(t)) return "parts";
    return "other";
}
const cut = (t, n) => { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "\u2026" : t; };
// The change log entry for one change (h: { vkey, text, cat, before, after }), without at/by (garage.html adds those).
// vkey "_all" (or none) is a change that isn't about one vehicle.
export function changeEntry(h, vname) {
    const e = { cat: CHANGE_CAT_IDS.includes(h.cat) ? h.cat : changeCategory(h.text), text: cut(h.text, CHANGE_MAX.text) || "Changed" };
    const vkey = h.vkey && h.vkey !== HISTORY_ALL && /^[a-z0-9]{1,60}$/.test(h.vkey) ? h.vkey : "";
    if (vkey) { e.vkey = vkey; e.vname = cut(vname || vkey, 60); }
    const b = cut(h.before, CHANGE_MAX.side), a = cut(h.after, CHANGE_MAX.side);
    if (b || a) { if (b) e.before = b; if (a) e.after = a; }
    return e;
}
// What changed, as two short texts: { before: "Type: H11 · Note: both", after: "Type: H7 · Note: (empty)" }.
// rows: [[field name, old text, new text]]; rows that say the same are left out. {} when nothing changed.
export function beforeAfter(rows) {
    const diff = rows.filter(r => String(r[1] ?? "") !== String(r[2] ?? ""));
    if (!diff.length) return {};
    const side = i => cut(diff.map(r => r[0] + ": " + (String(r[i] ?? "") || "(empty)")).join(" \u00b7 "), CHANGE_MAX.side);
    return { before: side(1), after: side(2) };
}
// Newest first: [{ id, at, by, cat, vkey, vname, text, before, after, old }] from garage/changelog plus, for the time
// before the change log started (from: the first change log entry's time, or null when there's none yet), the older
// lines from garage/history (old: true; their kind is worked out from the text).
export function changeList(log, history, from) {
    const out = [];
    for (const [id, e] of Object.entries(log || {})) if (e && e.text) out.push(Object.assign({ id: id }, e, { cat: CHANGE_CAT_IDS.includes(e.cat) ? e.cat : "other" }));
    for (const [vkey, lines] of Object.entries(history || {})) {
        for (const [id, h] of Object.entries(lines || {})) {
            if (!h || !h.text || (typeof from === "number" && !(typeof h.at === "number" && h.at < from))) continue;
            out.push({ id: "h_" + vkey + "_" + id, at: h.at, by: h.by || "", cat: changeCategory(h.text), vkey: vkey === HISTORY_ALL ? "" : vkey, text: h.text, old: true });
        }
    }
    const t = e => typeof e.at === "number" ? e.at : Infinity; // one still being saved counts as the newest
    return out.sort((a, b) => t(b) - t(a) || (a.id < b.id ? 1 : -1));
}
// The entries a filter shows: f = { cat, by, vkey, q } (each optional; q: words that must all be found)
export function changeFilter(list, f) {
    f = f || {};
    const words = String(f.q || "").toLowerCase().split(/\s+/).filter(Boolean);
    return list.filter(e => (!f.cat || e.cat === f.cat) && (!f.by || (e.by || "").toLowerCase() === f.by.toLowerCase()) && (!f.vkey || e.vkey === f.vkey) &&
        (!words.length || (h => words.every(w => h.includes(w)))([e.text, e.vname, e.vkey, e.by, e.before, e.after].join(" ").toLowerCase())));
}
// How many entries of each kind (for the numbers on the filter buttons)
export function changeCounts(list) {
    const n = {};
    for (const e of list) n[e.cat] = (n[e.cat] || 0) + 1;
    return n;
}

// ---------- Will it fit? ----------
// Each company vehicle's cargo opening sizes, in inches, typed in by an admin, and a check of whether a piece of freight
// (length, width, height) goes in through the back doors or the side door.
// Saved with no new database rules (Justin, 2026-12-27): in garage/oil_cleared, whose rules already let only the admins
// write, and whose entries are { at: number, by: text }:
//   garage/oil_cleared/_fit_{vkey}/{key}     { at: inches, by }   one per measurement (key: FIT_KEYS)
//   garage/oil_cleared/_fit_{vkey}/_saved    { at: time, by }     when they were last changed, and who by
// An employee key always has an @ in it, so "_fit_..." is never a real employee's cleared oil checks.
// The letters are the ones on the drawings; the keys are what's saved (they never change, the letters could).
export const FIT_FIELDS = [
    // [key, letter, name, which drawing it's on: back (the back doors), floor (inside), side (the side door)]
    ["doorW", "A", "Door width at the floor", "back"],
    ["doorTopW", "B", "Door width at the top", "back"],
    ["doorH", "C", "Floor to the very top (beside the latch)", "back"],
    ["narrowAt", "D", "Height where the sides start to narrow", "back"],
    ["wellsW", "E", "Between the wheel wells", "back"],
    ["wellH", "F", "Wheel well height", "back"],
    ["insideW", "G", "Inside width above the wheel wells", "back"],
    ["floorH", "H", "Floor height from the ground", "back"],
    ["latchH", "S", "Floor to the bottom of the latch (middle)", "back"],
    ["floorLen", "I", "Floor length (back doors to seats)", "floor"],
    ["doorToWell", "J", "Back doors to the wheel wells", "floor"],
    ["wellLen", "K", "Wheel well length", "floor"],
    ["insideH", "L", "Inside height", "floor"],
    ["wallW", "M", "Wall to wall, widest part", "floor"],
    ["sideW", "N", "Side door width", "side"],
    ["sideH", "O", "Side door height", "side"],
    ["sideCornerAt", "P", "Height where its top corners start", "side"],
    ["sideStep", "Q", "Step down below the floor", "side"],
    ["sideToBack", "R", "Side door to the back doors (inside)", "side"]
];
export const FIT_KEYS = FIT_FIELDS.map(f => f[0]);
// The latch in the middle at the top of the back doors is the same size on every van (Justin, 2026-12-28), so it isn't measured per van
export const FIT_LATCH_W = 2; // inches across (Justin, 2026-12-28)
export const FIT_LATCH_H = 2; // inches it hangs down from the very top (C), used when S isn't measured
export const FIT_MAX = 1200; // inches (100 ft)
export const FIT_PREFIX = "_fit_";
const fitLetter = k => (FIT_FIELDS.find(f => f[0] === k) || [])[1] || "";

// "47 1/4", "47.25", "47-1/4", "3/4", "4' 2\"", "4 ft 2 in", "12'" -> inches (a number); "" -> null; anything else -> NaN
export function parseInches(text) {
    let t = String(text === undefined || text === null ? "" : text).trim().toLowerCase().replace(/,/g, ".").replace(/[″”]/g, '"').replace(/[′’]/g, "'");
    if (!t) return null;
    let feet = 0;
    const f = t.match(/^(\d+(?:\.\d+)?)\s*(?:'|ft|feet|foot)\s*/);
    if (f) { feet = Number(f[1]); t = t.slice(f[0].length); }
    t = t.replace(/\s*(?:"|in|inch|inches)$/, "").trim();
    if (!t) return f ? feet * 12 : NaN;
    const m = t.match(/^(\d+(?:\.\d+)?)?(?:(?:\s+|\s*-\s*)?(\d+)\s*\/\s*(\d+))?$/);
    if (!m || (m[1] === undefined && m[2] === undefined)) return NaN;
    let n = m[1] !== undefined ? Number(m[1]) : 0;
    if (m[2] !== undefined) { const d = Number(m[3]); if (!d) return NaN; n += Number(m[2]) / d; }
    return feet * 12 + n;
}
// 47.25 -> "47 1/4" (to the nearest 1/8 inch), 3 -> "3", 0.5 -> "1/2"
export function fmtInches(n) {
    if (typeof n !== "number" || !isFinite(n)) return "";
    const neg = n < 0, eighths = Math.round(Math.abs(n) * 8), whole = Math.floor(eighths / 8);
    let num = eighths % 8, den = 8;
    while (num && num % 2 === 0) { num /= 2; den /= 2; }
    return (neg && eighths ? "-" : "") + (whole || !num ? String(whole) : "") + (num ? (whole ? " " : "") + num + "/" + den : "");
}
// The saved measurements (garage/fit/{vkey}), keeping only known keys with a sensible number
export function fitMeasures(raw) {
    const m = (raw && raw.m) || {}, out = {};
    for (const k of FIT_KEYS) if (typeof m[k] === "number" && isFinite(m[k]) && m[k] > 0 && m[k] <= FIT_MAX) out[k] = m[k];
    return out;
}
// The back doors' opening width at a height (inches up from the floor): A up to D, then narrowing in a straight line
// to B at the top (C). Unknown (no A or C): null. Above the door: 0.
export function fitDoorWidthAt(m, y) {
    const A = m.doorW, B = m.doorTopW, C = m.doorH, D = m.narrowAt;
    if (!A || !C) return null;
    if (y > C) return 0;
    if (!B || B >= A || !D || D >= C || y <= D) return A;
    return A - (A - B) * (y - D) / (C - D);
}
// The room a piece standing y tall on the floor has in the side door: the door's narrowest width from the floor up to y.
// Its sides are straight (N all the way up); above P its round top corners (radius O - P) take some off.
export function fitSideWidthAt(m, y) {
    const N = m.sideW, O = m.sideH, P = m.sideCornerAt;
    if (!N || !O) return null;
    if (y > O) return 0;
    let w = N;
    if (P && P < O && y > P) {
        const r = Math.min(O - P, N / 2), dy = Math.min(y - P, r);
        w = Math.min(w, N - 2 * (r - Math.sqrt(r * r - dy * dy)));
    }
    return w;
}
// The ways a box can be turned: { len (front to back), wid (across), ht (up) }
function fitTurns(d) {
    const [a, b, c] = d, seen = new Set(), out = [];
    for (const [len, wid, ht] of [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]]) {
        const k = len + "|" + wid + "|" + ht;
        if (!seen.has(k)) { seen.add(k); out.push({ len, wid, ht }); }
    }
    return out;
}
// Inside the van, for a piece lying len long (front to back), wid across and ht tall
function fitInside(m, o) {
    const need = [], why = [];
    let spare = Infinity, ok = true, tilted = false, place = "";
    if (m.insideH) {
        if (o.ht > m.insideH) { ok = false; why.push("Too tall inside by " + fmtInches(o.ht - m.insideH) + " in (L)"); }
        else spare = Math.min(spare, m.insideH - o.ht);
    }
    const wide = m.insideW || m.wallW;
    if (wide && o.wid > wide) { ok = false; why.push("Too wide inside by " + fmtInches(o.wid - wide) + " in (" + (m.insideW ? "G" : "M") + ")"); }
    else if (m.wellsW) {
        if (o.wid > m.wellsW) {
            // Wider than between the wheel wells: it has to sit on the floor behind them or in front of them
            const front = m.floorLen && m.doorToWell && m.wellLen ? m.floorLen - m.doorToWell - m.wellLen : null;
            if (m.doorToWell && o.len <= m.doorToWell) { place = "behind the wheel wells"; spare = Math.min(spare, m.doorToWell - o.len); }
            else if (front !== null && o.len <= front) { place = "in front of the wheel wells"; spare = Math.min(spare, front - o.len); }
            else {
                ok = false; why.push("Wider than between the wheel wells by " + fmtInches(o.wid - m.wellsW) + " in (E)");
                if (!m.doorToWell || !m.wellLen) need.push("J", "K");
            }
        } else spare = Math.min(spare, m.wellsW - o.wid);
    } else need.push("E");
    if (m.floorLen) {
        if (o.len > m.floorLen) {
            // Longer than the floor: maybe tilted up, from the floor at the back doors to the ceiling at the front
            const diag = m.insideH ? Math.sqrt(m.floorLen * m.floorLen + m.insideH * m.insideH) - o.ht : 0;
            if (m.insideH && o.len <= diag) { tilted = true; spare = Math.min(spare, diag - o.len); }
            else { ok = false; why.push("Too long for the floor by " + fmtInches(o.len - m.floorLen) + " in (I)"); }
        } else spare = Math.min(spare, m.floorLen - o.len);
    } else need.push("I");
    return { ok: ok ? (need.length ? null : true) : false, spare: spare === Infinity ? null : spare, tilted, place, why, need: Array.from(new Set(need)) };
}
// Through a door: widthAt(m, height) and the door's height key; the piece's end (wid across, ht up) goes through
function fitDoor(m, o, widthAt, hKey, wKey) {
    const w = widthAt(m, o.ht), H = m[hKey];
    if (w === null) return { ok: null, why: [], need: [fitLetter(wKey), fitLetter(hKey)].filter((l, i) => !m[[wKey, hKey][i]]) };
    if (o.ht > H) return { ok: false, why: ["Too tall for the door by " + fmtInches(o.ht - H) + " in (" + fitLetter(hKey) + ")"], need: [] };
    if (o.wid > w) return { ok: false, why: ["Too wide for the door by " + fmtInches(o.wid - w) + " in" + (w < m[wKey] ? (hKey === "doorH" ? ", where it narrows near the top" : ", at its round top corners") : " (" + fitLetter(wKey) + ")")], need: [] };
    const S = hKey === "doorH" ? (m.latchH && m.latchH < H ? m.latchH : H - FIT_LATCH_H) : H;
    if (o.ht > S) {
        // Taller than the bottom of the latch (S, in the middle at the top): it has to go in beside the latch, on one side
        const room = (w - FIT_LATCH_W) / 2;
        if (o.wid > room) return { ok: false, why: ["Too tall to go under the latch by " + fmtInches(o.ht - S) + " in" + (m.latchH ? " (S)" : "") + ", and too wide to go beside it by " + fmtInches(o.wid - Math.max(room, 0)) + " in"], need: [] };
        return { ok: true, spare: Math.min(H - o.ht, room - o.wid), latch: true, why: [], need: [] };
    }
    return { ok: true, spare: Math.min(S - o.ht, w - o.wid), why: [], need: [] };
}
// Does a piece of freight fit? dims = { l, w, h } in inches (l: its length, going into the van; w: across; h: up).
// Returns null for a missing size, or { back, side }, each:
//   { ok: true | false | null (some measurements aren't saved yet: need lists their letters),
//     o: { len, wid, ht } the way it goes in, door: how wide it is where it goes through the door, asIs: it goes in the way it was typed (false: turned),
//     latch: it's taller than the latch (S) so it goes in beside it, spare: inches to spare at the tightest place, tilted: only tilted up, place: where on the floor (beside the wells),
//     why: [what's in the way], need: [letters], was: the result the way it was typed when it had to be turned }
export function fitCheck(m, dims) {
    m = m || {};
    const d = [dims && dims.l, dims && dims.w, dims && dims.h].map(Number);
    if (d.some(x => !(x > 0))) return null;
    const given = { len: d[0], wid: d[1], ht: d[2] };
    const one = side => o => {
        // Through the side door the piece goes in sideways (its length across the van) or long side first and turned inside
        const door = side
            ? [Object.assign(fitDoor(m, { wid: o.wid, ht: o.ht }, fitSideWidthAt, "sideH", "sideW"), { across: o.wid }),
                Object.assign(fitDoor(m, { wid: o.len, ht: o.ht }, fitSideWidthAt, "sideH", "sideW"), { across: o.len })]
                .sort((a, b) => (b.ok === true) - (a.ok === true) || (b.spare || 0) - (a.spare || 0))[0]
            : fitDoor(m, o, fitDoorWidthAt, "doorH", "doorW");
        const ins = fitInside(m, o);
        const ok = door.ok === false || ins.ok === false ? false : door.ok === null || ins.ok === null ? null : true;
        const spare = [door.spare, ins.spare].filter(x => typeof x === "number");
        return { ok, o, door: door.across || o.wid, latch: !!door.latch, spare: spare.length ? Math.min(...spare) : null, tilted: ins.tilted, place: ins.place, why: door.why.concat(ins.why), need: Array.from(new Set(door.need.concat(ins.need))) };
    };
    const best = fn => {
        const asIs = fn(given);
        if (asIs.ok === true && !asIs.tilted && !asIs.place && !asIs.latch) return Object.assign(asIs, { asIs: true });
        // Flat on the floor between the wheel wells first, then beside them, then tilted; under the latch before beside it; the most room to spare
        const rank = r => (r.tilted ? 4 : 0) + (r.place ? 2 : 0) + (r.latch ? 1 : 0);
        const turned = fitTurns(d).map(fn).filter(r => r.ok === true).sort((a, b) => rank(a) - rank(b) || (b.spare || 0) - (a.spare || 0));
        if (turned.length && (asIs.ok !== true || rank(turned[0]) < rank(asIs))) {
            const r = turned[0], same = r.o.len === given.len && r.o.wid === given.wid && r.o.ht === given.ht;
            return Object.assign(r, { asIs: same }, same ? {} : { was: asIs });
        }
        return Object.assign(asIs, { asIs: true });
    };
    return {
        back: best(one(false)),
        side: m.sideW || m.sideH ? best(one(true)) : { ok: null, o: given, asIs: true, spare: null, tilted: false, place: "", why: [], need: ["N", "O"] }
    };
}

// Every vehicle's saved measurements from garage/oil_cleared: { vkey: { m: { key: inches }, at, by } }
export function fitStored(cleared) {
    const out = {};
    for (const [ek, recs] of Object.entries(cleared || {})) {
        if (!ek.startsWith(FIT_PREFIX) || !recs) continue;
        const m = {};
        for (const k of FIT_KEYS) if (recs[k] && typeof recs[k].at === "number") m[k] = recs[k].at;
        const saved = recs._saved || {};
        out[ek.slice(FIT_PREFIX.length)] = { m: m, at: typeof saved.at === "number" ? saved.at : null, by: saved.by || "" };
    }
    return out;
}
// The writes that save a vehicle's measurements (next: { key: inches }, only the ones filled in); none filled in: erases them
export function fitWrites(base, vkey, next, by, at) {
    const p = base + "/" + FIT_PREFIX + vkey, u = {};
    if (!Object.keys(next || {}).length) { u[p] = null; return u; }
    for (const k of FIT_KEYS) u[p + "/" + k] = typeof next[k] === "number" ? { at: next[k], by: by } : null;
    u[p + "/_saved"] = { at: at, by: by };
    return u;
}
