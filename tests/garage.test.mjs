import test from 'node:test';
import assert from 'node:assert';
// Helpers in garage-core.js. Run with: node --test tests/garage.test.mjs
import {
  defaultCategories, sortCategories, garageVehicles, reportList, oilList, shiftVehicle, oilMissWhy,
  itemGroups, serviceList, searchGarage, cleanItem, cleanService, cleanLink,
  addMonths, daysBetween, currentKm, reminderState, reminderList, serviceDue, cleanReminder, nextReminder, cleanOdo,
  stamps, trashList, trashGroups, trashExpired, restoreWrites, toCsv, csvRows, TRASH_DAYS
} from '../garage-core.js';
import { editKeys, editWas, editList, editDrops, withEdit, ITEM_KEYS, SERVICE_KEYS, PROBLEM_KEYS, EDITS_MAX } from '../garage-core.js';
import { problemMarks, problemUnread, oilMarks, mergeShifts, matchesAll, problemWords, monthWeeks, rangePick, dayOf } from '../garage-core.js';
import { categoryFields, cleanFields, fieldsText, fieldNames, entryFields, entryTitle, hasContent } from '../garage-core.js';
import { cleanProblem } from '../garage-core.js';

// The time clock's vanKey (timeclock/tc-core.js): "Van 12", "van12" and "12" are the same vehicle
const vanKey = name => String(name || '').toLowerCase().replace(/\b(?:van|vehicle)(?=\b|\d)/g, '').replace(/[^a-z0-9]/g, '');

test('starting categories, sorted by their order', () => {
  const cats = sortCategories(defaultCategories());
  assert.deepStrictEqual(cats.map(c => c.name), ['Lights', 'Fluids', 'Tires', 'Filters', 'Wipers', 'Battery', 'Plate / VIN', 'Notes']);
  assert.deepStrictEqual(sortCategories({ b: { name: 'B', order: 1 }, a: { name: 'A', order: 0 }, x: { name: '  ' } }).map(c => c.id), ['a', 'b']);
});

test('vehicles: by name only; the time clock\'s vans, ones added here, and ones with entries; removed ones hidden', () => {
  const clock = [{ id: 'van_a', name: 'Van 12' }, { id: 'van_b', name: '12' }, { id: 'van_c', name: '3' }, { id: 'van_d', name: '5' }];
  const stored = {
    7: { name: 'Van 7', items: { i: { cat: 'lights', label: 'Headlight' } } },
    9: { name: 'Van 9' },
    14: { name: '14', listed: true },
    5: { name: '5', removed: true, items: { i: { cat: 'lights', label: 'x' } } },
    12: { name: 'Van 12', listed: true }
  };
  assert.deepStrictEqual(garageVehicles(clock, stored, vanKey), [
    { key: '3', name: '3', inClock: true, listed: false },
    { key: '12', name: 'Van 12', inClock: true, listed: true },
    { key: '14', name: '14', inClock: false, listed: true },
    { key: '7', name: 'Van 7', inClock: false, listed: false }
  ]);
});

test('problems: open first, then newest; fixed ones stay in the list', () => {
  const r = reportList({
    a: { at: 1, text: 'old open', status: 'open', vehicleId: 'gps1', vehicleName: 'Van 12' },
    b: { at: 5, text: 'fixed', status: 'fixed', vehicleName: 'Van 3' },
    c: { at: 3, text: 'new open', status: 'open', vehicleId: 'gps1', vehicleName: '12' },
    d: { at: 9, status: 'open' }
  }, vanKey);
  // the GPS unit (gps1) says nothing about the vehicle: only the name counts
  assert.deepStrictEqual(r.map(x => [x.id, x.vkey]), [['c', '12'], ['a', '12'], ['b', '3']]);
});

test('oil checks: by vehicle, missed ones are open until seen, not-due ones left out', () => {
  // A stand-in for tc-core's oilState
  const oilState = s => !s.vehicleId && !s.vans ? 'none' : s.oil && s.oil.due === false ? 'notdue' : s.oil && s.oil.done ? 'checked' : typeof s.out === 'number' ? 'missed' : 'waiting';
  const shifts = { 'matt@ec,com': [
    { id: 's1', in: 100, out: 200, vehicleId: 'g12', vehicleName: '12', oil: { done: true, at: 150 } },
    { id: 's2', in: 300, out: 400, vehicleId: 'g12', vehicleName: '12' },
    { id: 's3', in: 500, out: 600, vehicleId: 'g12', vehicleName: '12', oil: { done: false, at: 600, seenBy: 'justin@ec.com' } },
    { id: 's4', in: 700, out: 800, vehicleId: 'g3', vehicleName: '3', oil: { due: false, at: 700 } },
    { id: 's5', in: 900, shop: true },
    { id: 's0', in: 10, out: 20, vehicleId: 'g12', vehicleName: '12' }
  ], 'dave@ec,com': [
    { id: 'd1', in: 1000, vans: { a: { at: 1000, vehicleId: 'g3', vehicleName: '3' } } }
  ] };
  const o = oilList(shifts, 50, oilState, vanKey);
  assert.deepStrictEqual(o.map(x => [x.s.id, x.state, x.open, x.vkey]), [
    ['d1', 'waiting', false, '3'], ['s3', 'missed', false, '12'], ['s2', 'missed', true, '12'], ['s1', 'checked', false, '12']
  ]);
  assert.deepStrictEqual(shiftVehicle({ vans: { a: { at: 2, vehicleId: 'g3', vehicleName: '3' }, b: { at: 1, vehicleId: 'g9', vehicleName: '9' } } }), { id: 'g3', name: '3' });
});

test('oil check answered at a vehicle swap: listed under the vehicle handed off', () => {
  const oilState = s => s.oil && s.oil.done ? 'checked' : typeof s.out === 'number' ? 'missed' : 'waiting';
  const shifts = { 'matt@ec,com': [
    { id: 'h1', in: 100, out: 900, vehicleId: 'g9', vehicleName: '9', oil: { done: false, at: 300, how: 'swap', vehicle: '12' } },
    { id: 'h2', in: 1000, vehicleId: 'g9', vehicleName: '9', oil: { done: true, at: 1100, how: 'swap', vehicle: '12' } }
  ] };
  const o = oilList(shifts, 50, oilState, vanKey);
  assert.deepStrictEqual(o.map(x => [x.s.id, x.state, x.vkey]), [['h2', 'checked', '12'], ['h1', 'missed', '12']]);
  assert.strictEqual(oilMissWhy(shifts['matt@ec,com'][0]), "Said when handing off vehicle 12 they didn't check it");
  assert.strictEqual(oilMissWhy({ in: 1, out: 2, outTap: 2, oil: { done: false, at: 2, how: 'out' } }), "Said at punch out they didn't check it");
});

test('entries grouped by category; a deleted category\'s entries go under Other', () => {
  const cats = sortCategories(defaultCategories()).slice(0, 2);
  const gr = itemGroups({ a: { cat: 'lights', label: 'Tail light' }, b: { cat: 'lights', label: 'Headlight' }, c: { cat: 'gone', label: 'Mirror' } }, cats);
  assert.deepStrictEqual(gr.map(x => [x.cat.name, x.items.map(i => i.label)]), [['Lights', ['Headlight', 'Tail light']], ['Fluids', []], ['Other', ['Mirror']]]);
});

test('service log newest first', () => {
  assert.deepStrictEqual(serviceList({ a: { day: '2026-01-02', what: 'Brakes' }, b: { day: '2026-03-01', what: 'Oil change' }, c: { what: 'no date' } }).map(e => e.id), ['b', 'a']);
});

test('search finds entries on every vehicle; every word has to match', () => {
  const cats = sortCategories(defaultCategories());
  const vehicles = [{ key: '12', name: '12', inClock: true }, { key: '3', name: '3', inClock: true }];
  const stored = {
    12: { items: { a: { cat: 'lights', label: 'Headlight', value: 'H11' }, b: { cat: 'wipers', label: 'Driver wiper', value: '22 in' } }, service: { s: { day: '2026-10-01', what: 'Oil change' } } },
    3: { items: { a: { cat: 'lights', label: 'Headlight', value: '9006' } }, reminders: { r: { what: 'Brake pads', dueKm: 200000 } } }
  };
  assert.deepStrictEqual(searchGarage('h11', vehicles, stored, cats).map(h => h.vehicle.key + ':' + h.entry.id), ['12:a']);
  assert.deepStrictEqual(searchGarage('headlight', vehicles, stored, cats).map(h => h.vehicle.key), ['3', '12']);
  assert.deepStrictEqual(searchGarage('lights van 3', vehicles, stored, cats).map(h => h.vehicle.key), ['3']);
  assert.deepStrictEqual(searchGarage('oil', vehicles, stored, cats).map(h => h.kind), ['service']);
  assert.deepStrictEqual(searchGarage('brake', vehicles, stored, cats).map(h => h.kind), ['reminder']);
  assert.deepStrictEqual(searchGarage('  ', vehicles, stored, cats), []);
});

test('entries: name and category needed; links must be web addresses', () => {
  assert.deepStrictEqual(cleanItem({ cat: 'lights', label: ' Headlight ', value: 'H11', part: '', link: 'partsource.ca/h11', note: '' }),
    { ok: true, value: { cat: 'lights', label: 'Headlight', value: 'H11', link: 'https://partsource.ca/h11' } });
  assert.strictEqual(cleanItem({ cat: 'lights', label: '' }).ok, false);
  assert.strictEqual(cleanItem({ cat: '', label: 'x' }).ok, false);
  assert.strictEqual(cleanItem({ cat: 'lights', label: 'x', link: 'javascript:alert(1)' }).ok, false);
  assert.strictEqual(cleanLink(''), '');
  assert.strictEqual(cleanLink('ftp://x'), null);
});

test('service entries: date and what; km and cost as numbers', () => {
  assert.deepStrictEqual(cleanService({ day: '2026-10-18', what: 'Oil change', km: '182,500', cost: '$89.999', note: '' }),
    { ok: true, value: { day: '2026-10-18', what: 'Oil change', km: 182500, cost: 90 } });
  assert.strictEqual(cleanService({ day: '', what: 'x' }).ok, false);
  assert.strictEqual(cleanService({ day: '2026-10-18', what: '' }).ok, false);
  assert.strictEqual(cleanService({ day: '2026-10-18', what: 'x', km: 'lots' }).ok, false);
  assert.strictEqual(cleanService({ day: '2026-10-18', what: 'x', cost: '-5' }).ok, false);
});

test('dates: months ahead keep the day, or the last day of a shorter month', () => {
  assert.strictEqual(addMonths('2026-01-31', 1), '2026-02-28');
  assert.strictEqual(addMonths('2026-10-18', 6), '2027-04-18');
  assert.strictEqual(addMonths('2026-12-05', 1), '2027-01-05');
  assert.strictEqual(daysBetween('2026-10-18', '2026-11-01'), 14);
  assert.strictEqual(daysBetween('2026-03-01', '2026-02-27'), -2);
});

test('km: the larger of the reading entered and the service log', () => {
  assert.strictEqual(currentKm({}), null);
  assert.strictEqual(currentKm({ odo: { km: 180000 }, service: { a: { km: 182500 }, b: { km: 100 } } }), 182500);
  assert.strictEqual(currentKm({ odo: { km: 190000 }, service: { a: { km: 182500 } } }), 190000);
});

test('reminders: overdue, due soon (1000 km or 14 days), or fine; most urgent first', () => {
  assert.strictEqual(reminderState({ dueKm: 190000 }, 190500, '2026-10-18').state, 'overdue');
  assert.strictEqual(reminderState({ dueKm: 190000 }, 189200, '2026-10-18').state, 'soon');
  assert.strictEqual(reminderState({ dueKm: 190000 }, 180000, '2026-10-18').state, 'ok');
  assert.strictEqual(reminderState({ dueKm: 190000 }, null, '2026-10-18').state, 'ok');
  assert.strictEqual(reminderState({ dueDay: '2026-10-18' }, null, '2026-10-18').state, 'overdue');
  assert.strictEqual(reminderState({ dueDay: '2026-11-01' }, null, '2026-10-18').state, 'soon');
  assert.strictEqual(reminderState({ dueDay: '2026-11-02', dueKm: 190000 }, 189999, '2026-10-18').state, 'soon');
  const list = reminderList({ a: { what: 'Tires', dueDay: '2027-05-01' }, b: { what: 'Oil', dueKm: 182000 }, c: { what: 'Wipers', dueDay: '2026-10-25' } }, 182500, '2026-10-18');
  assert.deepStrictEqual(list.map(r => [r.id, r.st.state]), [['b', 'overdue'], ['c', 'soon'], ['a', 'ok']]);
  assert.strictEqual(serviceDue({ service: { s: { km: 182500 } }, reminders: { b: { what: 'Oil', dueKm: 182000 } } }, '2026-10-18'), 'overdue');
  assert.strictEqual(serviceDue({}, '2026-10-18'), '');
});

test('reminders from the form: a km or a date, or how often; the first one counted from now', () => {
  const t = '2026-10-18';
  assert.deepStrictEqual(cleanReminder({ what: 'Oil change', dueKm: '190,000' }, 182500, t), { ok: true, value: { what: 'Oil change', dueKm: 190000 } });
  assert.deepStrictEqual(cleanReminder({ what: 'Oil change', everyKm: '8000', everyMonths: '6' }, 182500, t),
    { ok: true, value: { what: 'Oil change', everyKm: 8000, everyMonths: 6, dueKm: 190500, dueDay: '2027-04-18' } });
  assert.strictEqual(cleanReminder({ what: 'Oil change', everyKm: '8000' }, null, t).ok, false); // km unknown
  assert.strictEqual(cleanReminder({ what: 'Oil change' }, 1, t).ok, false);
  assert.strictEqual(cleanReminder({ what: '', dueKm: '1' }, 1, t).ok, false);
  assert.strictEqual(cleanReminder({ what: 'x', everyMonths: '1.5' }, 1, t).ok, false);
  assert.strictEqual(cleanReminder({ what: 'x', dueDay: '18/10/2026' }, 1, t).ok, false);
});

test('a done reminder moves to the next time, or is finished', () => {
  assert.deepStrictEqual(nextReminder({ dueKm: 190000, everyKm: 8000 }, 189000, '2026-10-18'), { dueKm: 197000 });
  assert.deepStrictEqual(nextReminder({ dueKm: 190000, everyKm: 8000 }, undefined, '2026-10-18'), { dueKm: 198000 });
  assert.deepStrictEqual(nextReminder({ dueDay: '2026-10-01', everyMonths: 6, everyKm: 8000 }, 189000, '2026-10-18'), { dueKm: 197000, dueDay: '2027-04-18' });
  assert.strictEqual(nextReminder({ dueKm: 190000 }, 189000, '2026-10-18'), null);
  assert.strictEqual(cleanOdo({ km: '182,500' }).value.km, 182500);
  assert.strictEqual(cleanOdo({ km: '' }).ok, false);
});

test('editing keeps who added it; the last change is at/by', () => {
  assert.deepStrictEqual(stamps(null, 'justin@ec.com', 5), { at: 5, by: 'justin@ec.com', added: 5, addedBy: 'justin@ec.com' });
  assert.deepStrictEqual(stamps({ added: 1, addedBy: 'celeste@ec.com', at: 3, by: 'x' }, 'justin@ec.com', 5), { at: 5, by: 'justin@ec.com', added: 1, addedBy: 'celeste@ec.com' });
  // older entries only had at/by: that was when they were added
  assert.deepStrictEqual(stamps({ at: 2, by: 'desirae@ec.com' }, 'justin@ec.com', 5), { at: 5, by: 'justin@ec.com', added: 2, addedBy: 'desirae@ec.com' });
});

test('edit history: what each changed field said before, who edited it and when; the newest 20 are kept', () => {
  const old = { cat: 'lights', label: 'Headlight', value: 'H11', note: 'both sides', extra: { xA: 'red' }, at: 1, by: 'celeste@ec.com' };
  const next = { cat: 'lights', label: 'Headlight', value: 'H11B', part: '9008', extra: { xA: 'red', xB: 'LED' }, at: 2, by: 'justin@ec.com' };
  const keys = editKeys(old, next, ['cat'].concat(ITEM_KEYS));
  assert.deepStrictEqual(keys, ['cat', 'label', 'value', 'part', 'link', 'note', 'xA', 'xB']);
  // empty before: "", and at/by/added aren't fields
  assert.deepStrictEqual(editWas(old, next, keys), { value: 'H11', part: '', note: 'both sides', xB: '' });
  assert.deepStrictEqual(editWas(old, Object.assign({}, old, { at: 9 }), keys), {});
  assert.deepStrictEqual(editWas({ day: '2026-10-01', what: 'Oil', km: 180000 }, { day: '2026-10-01', what: 'Oil', km: 181000, cost: 90 }, SERVICE_KEYS), { km: 180000, cost: '' });
  assert.deepStrictEqual(editWas({ text: 'Light out', status: 'open' }, { text: 'Left light out' }, PROBLEM_KEYS), { text: 'Light out' });

  // newest first; one still being saved (a server time, not a number yet) is the newest; empty ones are left out
  assert.deepStrictEqual(editList({ a: { at: 1, by: 'x', was: { note: 'a' } }, b: { at: { '.sv': 'timestamp' }, was: { note: 'b' } }, c: { at: 3, was: { note: 'c' } }, d: { at: 4, was: {} } }).map(e => e.id), ['b', 'c', 'a']);
  assert.deepStrictEqual(editList(undefined), []);

  // saved with the entry: old edits kept, the new one added; nothing changed keeps what it had
  assert.deepStrictEqual(withEdit({ edits: { e1: { at: 1, by: 'x', was: { note: '' } } } }, { note: 'n' }, 'e2', 'justin@ec.com', 5),
    { e1: { at: 1, by: 'x', was: { note: '' } }, e2: { at: 5, by: 'justin@ec.com', was: { note: 'n' } } });
  assert.strictEqual(withEdit({}, {}, 'e1', 'j', 5), null);
  assert.deepStrictEqual(withEdit({ edits: { e1: { at: 1, was: { note: '' } } } }, {}, 'e2', 'j', 5), { e1: { at: 1, was: { note: '' } } });
  const many = {};
  for (let i = 0; i < EDITS_MAX; i++) many['e' + String(i).padStart(2, '0')] = { at: i, was: { note: String(i) } };
  assert.deepStrictEqual(editDrops(many), ['e00']);
  const kept = withEdit({ edits: many }, { note: 'new' }, 'new', 'j', 100);
  assert.strictEqual(Object.keys(kept).length, EDITS_MAX);
  assert.ok(!kept.e00 && kept.e01 && kept.new);
  assert.deepStrictEqual(editDrops({ a: { at: 1, was: { text: 'x' } } }), []);
});

test('trash: newest first, gone after 30 days, and put back where it was', () => {
  const day = 86400000, now = 100 * day;
  const trash = {
    a: { at: now - day, kind: 'item', vkey: '12', id: 'i1', data: { cat: 'lights', label: 'Headlight' } },
    b: { at: now - (TRASH_DAYS + 1) * day, kind: 'service', vkey: '12', id: 's1', data: { day: '2026-01-01', what: 'Oil' } },
    c: { at: now - 2 * day, kind: 'vehicle', vkey: '14', vname: '14', id: '', data: { name: '14', listed: true, items: { i: { cat: 'x', label: 'y' } }, odo: { km: 5 } } }
  };
  assert.deepStrictEqual(trashList(trash).map(t => t.tid), ['a', 'c', 'b']);
  assert.deepStrictEqual(trashExpired(trash, now), ['b']);
  assert.deepStrictEqual(restoreWrites(trash.a, 'garage/vehicles'), { 'garage/vehicles/12/items/i1': { cat: 'lights', label: 'Headlight' } });
  assert.deepStrictEqual(restoreWrites(trash.c, 'garage/vehicles'), {
    'garage/vehicles/14/removed': null, 'garage/vehicles/14/name': '14', 'garage/vehicles/14/listed': true,
    'garage/vehicles/14/odo': { km: 5 }, 'garage/vehicles/14/items/i': { cat: 'x', label: 'y' }
  });
  assert.strictEqual(restoreWrites({ kind: 'item', vkey: '12' }, 'garage/vehicles'), null);
});

test('spreadsheet: quotes where needed, and text that looks like a formula is made plain text', () => {
  assert.strictEqual(toCsv([['a', 'b,c', 'say "hi"', '=SUM(A1)', '-5W30', -12, 3.5, null]]), 'a,"b,c","say ""hi""",\'=SUM(A1),\'-5W30,-12,3.5,\r\n');
  const cats = sortCategories(defaultCategories());
  const rows = csvRows([{ key: '12', name: '12' }], { 12: {
    items: { a: { cat: 'lights', label: 'Headlight', value: 'H11', by: 'justin@ec.com' } },
    service: { s: { day: '2026-10-01', what: 'Oil change', km: 182500, cost: 89.99 } },
    reminders: { r: { what: 'Oil change', dueKm: 190500, everyKm: 8000 } }
  } }, cats, [{ vkey: '12', text: 'Light out', status: 'fixed', fixNote: 'bulb', at: 7, name: 'Matt' }], ts => 'T' + ts);
  assert.deepStrictEqual(rows.slice(1).map(r => [r[1], r[3]]), [['Info', 'Headlight'], ['Service', 'Oil change'], ['Reminder', 'Oil change'], ['Problem', 'Light out']]);
  assert.strictEqual(rows[4][10], 'Fixed: bulb');
  assert.ok(rows.every(r => r.length === rows[0].length));
});

test('category fields: old categories have all five; a category can keep only the ones it wants, renamed, and add its own', () => {
  assert.deepStrictEqual(categoryFields({ name: 'Lights' }).map(f => [f.key, f.name, f.on]),
    [['label', 'What', true], ['value', 'Type or size', true], ['part', 'Part number', true], ['link', 'Where to buy (link)', true], ['note', 'Note', true]]);
  const only = cleanFields([{ key: 'label', name: '', on: false }, { key: 'value', name: ' Model number ', on: true }, { key: 'part', on: false }, { key: 'link', on: false }, { key: 'note', on: false }]);
  assert.strictEqual(only.ok, true);
  assert.deepStrictEqual(only.value.value, { name: 'Model number', order: 1 });
  assert.deepStrictEqual(only.value.label, { name: 'What', order: 0, off: true });
  const cats = sortCategories({ m: { name: 'Model', order: 0, fields: only.value } });
  assert.strictEqual(fieldsText(cats[0].fields), 'Model number');
  // its own fields, in the order given
  const own = cleanFields([{ key: 'xA1', name: 'Colour', on: true }, { key: 'label', name: 'Item', on: true }, { key: 'bad key', name: 'x', on: true }]);
  assert.deepStrictEqual(categoryFields({ fields: own.value }).filter(f => f.on).map(f => f.key + ':' + f.name), ['xA1:Colour', 'label:Item']);
  assert.strictEqual(cleanFields([{ key: 'label', name: 'x', on: false }]).ok, false);
  assert.strictEqual(cleanFields([{ key: 'xA', name: '', on: true }]).ok, false);
  assert.strictEqual(cleanFields([{ key: 'label', name: 'Size', on: true }, { key: 'value', name: 'size', on: true }]).ok, false);
});

test('entries in a category with only a Model number field', () => {
  const cats = sortCategories({ m: { name: 'Model', order: 0, fields: { label: { name: 'What', order: 0, off: true }, value: { name: 'Model number', order: 1 }, xC: { name: 'Colour', order: 2 } } } });
  const fields = cats[0].fields;
  const shown = entryFields({}, cats[0], fieldNames(cats));
  assert.deepStrictEqual(shown.map(f => f.name), ['Model number', 'Colour']);
  assert.deepStrictEqual(cleanItem({ cat: 'm', value: ' ABC-123 ', extra: { xC: 'white', 'bad key': 'x' } }, shown), { ok: true, value: { cat: 'm', value: 'ABC-123', extra: { xC: 'white' } } });
  assert.strictEqual(cleanItem({ cat: 'm', value: ' ' }, shown).ok, false);
  // a field the category no longer uses still shows while the entry has something in it
  assert.deepStrictEqual(entryFields({ label: 'Old', value: '1' }, cats[0], {}).map(f => f.key), ['label', 'value', 'xC']);
  assert.deepStrictEqual(entryFields({ extra: { xGone: 'z' } }, cats[0], { xGone: 'Size' }).map(f => f.name), ['Model number', 'Colour', 'Size']);
  assert.strictEqual(entryTitle({ value: 'ABC-123' }), 'ABC-123');
  assert.strictEqual(entryTitle({ extra: { xC: 'white' } }), 'white');
  assert.strictEqual(hasContent({ cat: 'm' }), false);
  const gr = itemGroups({ a: { cat: 'm', value: 'B2' }, b: { cat: 'm', label: 'A1' }, c: { cat: 'm' } }, cats);
  assert.deepStrictEqual(gr[0].items.map(i => i.id), ['b', 'a']);
  const vehicles = [{ key: '12', name: '12' }];
  assert.strictEqual(searchGarage('white', vehicles, { 12: { items: { a: { cat: 'm', extra: { xC: 'white' } } } } }, cats).length, 1);
  const rows = csvRows(vehicles, { 12: { items: { a: { cat: 'm', value: 'B2', extra: { xC: 'white' } } } } }, cats, [], String);
  assert.strictEqual(rows[1][rows[0].indexOf('Other fields')], 'Colour: white');
  assert.ok(fields.length === 6);
});

test('Vehicle checks: read and cleared problems; only a fixed one counts as cleared', () => {
  const list = reportList({ a: { at: 1, text: 'Light out', status: 'open', vehicleName: '12' }, b: { at: 2, text: 'Wiper', status: 'fixed', vehicleName: '3' }, c: { at: 3, text: 'Mirror', status: 'open' } }, vanKey);
  const m = problemMarks(list, { a: { at: 5 } }, { b: { at: 6 }, c: { at: 6 } });
  assert.deepStrictEqual(m.map(r => [r.id, r.read, r.cleared, problemUnread(r)]), [['c', false, false, true], ['a', true, false, false], ['b', false, true, false]]);
  assert.ok(matchesAll('van 12 light', problemWords(m[1])));
  assert.ok(!matchesAll('light 3', problemWords(m[1])));
  assert.ok(matchesAll('', []));
});

test('Vehicle checks: cleared and brought-back oil checks; shifts merged once each', () => {
  const s = { id: 's1', in: 100 };
  const o = oilMarks([{ ek: 'matt@ec,com', s: s }, { ek: 'dave@ec,com', s: { id: 's1', in: 100 } }], { 'matt@ec,com': { s1: { at: 1 } } }, { 'dave@ec,com': { s1: { at: 2 } } });
  assert.deepStrictEqual(o.map(x => [x.ek, x.cleared, x.shown]), [['matt@ec,com', true, false], ['dave@ec,com', false, true]]);
  const merged = mergeShifts({ a: [s] }, { a: [{ id: 's1', in: 1 }, { id: 's2', in: 2 }], b: [{ id: 's3', in: 3 }] });
  assert.deepStrictEqual(Object.fromEntries(Object.entries(merged).map(([k, l]) => [k, l.map(x => x.id + ':' + x.in)])), { a: ['s1:100', 's2:2'], b: ['s3:3'] });
});

test('calendar: weeks start on Monday; first tap starts, second ends, an earlier day swaps', () => {
  const w = monthWeeks(2026, 9); // October 2026 starts on a Thursday
  assert.deepStrictEqual(w[0], [null, null, null, '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04']);
  assert.strictEqual(w[w.length - 1].filter(Boolean).pop(), '2026-10-31');
  assert.strictEqual(monthWeeks(2024, 1).flat().filter(Boolean).length, 29);
  assert.strictEqual(dayOf(2026, 0, 5), '2026-01-05');
  let r = rangePick({ from: '', to: '' }, '2026-10-10');
  assert.deepStrictEqual(r, { from: '2026-10-10', to: '' });
  assert.deepStrictEqual(rangePick(r, '2026-10-20'), { from: '2026-10-10', to: '2026-10-20' });
  assert.deepStrictEqual(rangePick(r, '2026-09-01'), { from: '2026-09-01', to: '2026-10-10' });
  assert.deepStrictEqual(rangePick({ from: '2026-10-10', to: '2026-10-20' }, '2026-10-15'), { from: '2026-10-15', to: '' });
});

import { VEHICLE_CAT_ID, VEHICLE_CAT_FIELDS, vehicleCat, vehicleSummary, isPlate, aiParts, aiText, AI_TARGETS } from '../garage-core.js';

test('Ask AI: the Vehicle category has year, make, model, trim and engine as its own fields, which the rules take', () => {
  const f = categoryFields({ fields: VEHICLE_CAT_FIELDS });
  assert.deepStrictEqual(f.filter(x => x.on).map(x => x.name), ['Year', 'Make', 'Model', 'Trim', 'Engine', 'Note']);
  assert.ok(f.filter(x => x.on && x.key !== 'note').every(x => x.extra));
  assert.ok(Object.keys(VEHICLE_CAT_FIELDS).every(k => /^(label|value|part|link|note|x[A-Za-z0-9_-]{1,30})$/.test(k)));
  assert.ok(cleanFields(f.map(x => ({ key: x.key, name: x.name, on: x.on }))).ok);
  // an entry with only the year filled in is fine (the What field is off)
  assert.ok(cleanItem({ cat: VEHICLE_CAT_ID, extra: { xyear: '2019' } }, entryFields({}, { fields: f }, {})).ok);
});

test('Ask AI: the Vehicle category is found by id, or by a name someone gave it; the summary reads like a car', () => {
  const cats = sortCategories({ lights: { name: 'Lights', order: 0 }, [VEHICLE_CAT_ID]: { name: 'Vehicle', order: -1, fields: VEHICLE_CAT_FIELDS } });
  assert.strictEqual(vehicleCat(cats).id, VEHICLE_CAT_ID);
  assert.strictEqual(vehicleCat(sortCategories({ a: { name: 'Vehicle info', order: 0 } })).id, 'a');
  assert.strictEqual(vehicleCat(sortCategories({ a: { name: 'Lights', order: 0 } })), null);
  const s = { items: { a: { cat: VEHICLE_CAT_ID, extra: { xyear: '2019', xmake: 'Ford', xmodel: 'Transit 250', xengine: '3.7L V6' } } } };
  assert.strictEqual(vehicleSummary(s, cats), '2019 Ford Transit 250');
  assert.strictEqual(vehicleSummary({}, cats), '');
});

test('Ask AI: the plate is not the VIN', () => {
  for (const t of ['Plate', 'Licence plate', 'license', 'Plates']) assert.ok(isPlate(t), t);
  for (const t of ['VIN', 'Plate / VIN', 'Headlight', 'Template', '']) assert.ok(!isPlate(t), t);
});

test('Ask AI: the text has the question, the checked parts, the VIN, no plate and no names', () => {
  const cats = sortCategories({
    [VEHICLE_CAT_ID]: { name: 'Vehicle', order: -1, fields: VEHICLE_CAT_FIELDS },
    lights: { name: 'Lights', order: 0 }, plate: { name: 'Plate / VIN', order: 1 }
  });
  const s = {
    odo: { km: 182400, day: '2026-10-20' },
    items: {
      v: { cat: VEHICLE_CAT_ID, extra: { xyear: '2019', xmake: 'Ford', xmodel: 'Transit' } },
      h: { cat: 'lights', label: 'Headlight', value: 'H11', part: 'H11LL', note: 'Both sides\nsame' },
      p: { cat: 'plate', label: 'Plate', value: 'ABCD 123' },
      n: { cat: 'plate', label: 'VIN', value: '1FTYR2CM5KKA12345' },
      o: { cat: 'gone', label: 'Old thing' }
    },
    service: { a: { day: '2026-09-10', what: 'Oil change', km: 175000, cost: 89.99, by: 'justin@x.ca' } },
    reminders: { r: { what: 'Oil change', dueKm: 183000, everyKm: 8000 } }
  };
  const problems = [
    { id: '1', status: 'open', at: 1, text: 'Brakes squeal', name: 'Matt Driver' },
    { id: '2', status: 'fixed', at: 2, doneAt: 3, text: 'Wiper torn', fixNote: 'New blade', by: 'desirae@x.ca' }
  ];
  const oils = [{ state: 'checked' }, { state: 'checked' }, { state: 'missed' }];
  const base = { question: 'Why do the brakes squeal?', name: 'Van 3', s, cats, problems, oils, oilLast: { at: 9 }, oilDays: 30, today: '2026-10-26', day: t => '2026-10-0' + t };
  const parts = aiParts(cats, true, problems);
  assert.deepStrictEqual(parts.filter(p => p.group).map(p => [p.key, p.group, p.name]), [['p:1', 'open', 'Brakes squeal'], ['p:2', 'fixed', 'Wiper torn']]);
  const all = new Set(parts.filter(p => p.on).map(p => p.key));
  const t = aiText(Object.assign({ pick: all }, base));
  assert.ok(t.startsWith('Why do the brakes squeal?\n'));
  for (const want of ['VEHICLE: Van 3', 'VEHICLE\n- Year: 2019; Make: Ford; Model: Transit', 'Km: 182,400 km (read on 2026-10-20)', '- Headlight: H11; Part number: H11LL; Note: Both sides same',
    '- VIN: 1FTYR2CM5KKA12345', 'OTHER', 'OPEN PROBLEMS', '- 2026-10-01: Brakes squeal', '- 2026-10-02: Wiper torn | fixed 2026-10-03: New blade',
    '- 2026-09-10: Oil change; 175,000 km; $89.99', 'Oil change, due at 183,000 km (600 km to go); every 8,000 km; due soon',
    '- Last checked 2026-10-09', '- Last 30 days: checked on 2 shifts, not checked on 1']) assert.ok(t.includes(want), want + '\n' + t);
  for (const no of ['ABCD 123', 'Matt', 'desirae', 'justin']) assert.ok(!t.includes(no), no);
  assert.ok(aiText(Object.assign({}, base, { pick: new Set(all).add('plate') })).includes('Plate: ABCD 123'));
  // only what's checked
  const few = aiText(Object.assign({}, base, { question: '', pick: new Set(['c:plate']) }));
  assert.ok(few.includes('VIN: 1FTYR2CM5KKA12345'));
  for (const no of ['Km:', 'Headlight', 'Year: 2019', 'PROBLEMS', 'SERVICE', 'OIL', 'OTHER']) assert.ok(!few.includes(no), no);
  assert.ok(few.startsWith("Tell me what's useful"));
  // one problem on its own
  const one = aiText(Object.assign({}, base, { pick: new Set(['p:2']) }));
  assert.ok(one.includes('FIXED PROBLEMS') && one.includes('Wiper torn') && !one.includes('Brakes') && !one.includes('OPEN PROBLEMS'));
  assert.deepStrictEqual(AI_TARGETS.map(x => x.name), ['Gemini', 'ChatGPT', 'Claude']);
});

import { fillGaps, fillPrompt, parseFill, fillPlan, fillRaw, carryMarks, isListCat } from '../garage-core.js';

const fillCats = () => sortCategories({
  vehicle: { name: 'Vehicle', order: 0, fields: VEHICLE_CAT_FIELDS },
  lights: { name: 'Lights', order: 1 },
  wipers: { name: 'Wipers', order: 2, fields: { label: { name: 'What', order: 0 }, value: { name: 'Size', order: 1 }, xbrand: { name: 'Brand', order: 2 } } }
});
const fillVan = () => ({ items: {
  v1: { cat: 'vehicle', extra: { xyear: '2019', xmake: 'Ford' } },
  l1: { cat: 'lights', label: 'Headlight', value: 'H11' },
  w1: { cat: 'wipers', label: 'Driver', value: '26"', extra: { xbrand: 'Bosch' } }
} });

test('fill: one-entry and list categories, and what each entry is missing', () => {
  const cats = fillCats();
  assert.deepStrictEqual(cats.map(isListCat), [false, true, true]);
  const gaps = fillGaps(fillVan(), cats);
  assert.deepStrictEqual(gaps.map(g => [g.cat.id, g.entries.map(e => [e.id, e.missing.map(f => f.key)]), g.full]), [
    ['vehicle', [['v1', ['xmodel', 'xtrim', 'xengine', 'note']]], []],
    ['lights', [['l1', ['part', 'link', 'note']]], []],
    ['wipers', [], ['Driver']]
  ]);
  const p = fillPrompt('Van 3', fillVan(), cats);
  assert.match(p, /"garage_fill": "Van 3"/);
  assert.match(p, /Entry "Headlight" \(id: l1\): missing part, link, note/);
  assert.match(p, /Category "Wipers" \(cat: wipers\) - LIST\. Fields: label = What, value = Size, xbrand = Brand/);
  assert.match(p, /Already complete: "Driver"/);
  assert.doesNotMatch(p, /missing xyear/);
});

test('fill: reads the JSON block from the AI\'s whole answer', () => {
  const answer = 'Here you go.\n\n**Part number**\n```\n9008\n```\n\n```json\n{"garage_fill": "Van 3", "entries": [\n {"cat": "lights", "id": "l1", "fields": {"part": "9008",}},\n]}\n```\nHope that helps.';
  const r = parseFill(answer);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.vehicle, 'Van 3');
  assert.deepStrictEqual(r.entries, [{ cat: 'lights', id: 'l1', fields: { part: '9008' } }]);
  // no code fence (pasted only the block's text)
  assert.strictEqual(parseFill('{"garage_fill":"3","entries":[{"cat":"x","fields":{"a":"b"}}]}').entries.length, 1);
  assert.strictEqual(parseFill('just words').ok, false);
  assert.strictEqual(parseFill('```\n{"entries": [oops\n```').ok, false);
});

test('fill: only empty fields, known categories and fields; new entries merge into ones with the same name', () => {
  const plan = fillPlan([
    { cat: 'lights', id: 'l1', fields: { value: 'H7', part: ' 9008 ', link: 'partsource.ca/x', bogus: 'x' } },
    { cat: 'lights', fields: { label: 'headlight', note: 'both sides' } },          // same as l1
    { cat: 'lights', fields: { label: 'Brake light', value: '7443' } },
    { cat: 'lights', fields: { label: 'Brake light', part: '7443A' } },              // merges with the one above
    { cat: 'lights', fields: { value: 'no name' } },                                  // a list entry needs its What
    { cat: 'vehicle', fields: { xmake: 'Chevy', xmodel: 'Transit 250', xtrim: 'x'.repeat(300) } }, // one-entry: fills v1
    { cat: 'Wipers', fields: { label: 'Passenger', Size: '22"', link: 'javascript:alert(1)' } },  // by name; link not a field here
    { cat: 'nope', fields: { label: 'x' } },
    { cat: 'lights', id: 'l1', fields: { link: 'ftp://x' } }
  ], fillVan(), fillCats());
  assert.deepStrictEqual(plan.map(p => [p.cat, p.id, p.title, p.fields.map(f => f.key + '=' + f.value)]), [
    ['vehicle', 'v1', 'Vehicle', ['xmodel=Transit 250', 'xtrim=' + 'x'.repeat(200)]],
    ['lights', 'l1', 'Headlight', ['part=9008', 'link=https://partsource.ca/x', 'note=both sides']],
    ['lights', null, 'Brake light', ['label=Brake light', 'value=7443', 'part=7443A']],
    ['wipers', null, 'Passenger', ['label=Passenger', 'value=22"']]
  ]);
});

test('fill: the entry to save, and AI / check marks kept only while the value stays the same', () => {
  const old = fillVan().items.v1;
  const raw = fillRaw(old, 'vehicle', { xmodel: 'Transit', note: 'AWD' });
  assert.deepStrictEqual(raw, { cat: 'vehicle', extra: { xyear: '2019', xmake: 'Ford', xmodel: 'Transit' }, note: 'AWD' });
  const it = { cat: 'lights', label: 'Headlight', value: 'H11', part: '9008', ai: { part: { at: 1 }, value: { at: 1 } }, ok: { label: { at: 2 } } };
  assert.deepStrictEqual(carryMarks(it, { cat: 'lights', label: 'Headlight', value: 'H7', part: '9008' }),
    { cat: 'lights', label: 'Headlight', value: 'H7', part: '9008', ai: { part: { at: 1 } }, ok: { label: { at: 2 } } });
  assert.deepStrictEqual(carryMarks(it, { cat: 'lights', label: 'Low beam' }), { cat: 'lights', label: 'Low beam' });
  assert.deepStrictEqual(carryMarks(null, { cat: 'lights', label: 'x', ai: { label: 1 } }), { cat: 'lights', label: 'x' });
});

test('ask AI: values an AI filled in say they aren\'t checked yet', () => {
  const s = { items: { l1: { cat: 'lights', label: 'Headlight', value: 'H11', part: '9008', ai: { part: { at: 1 } }, ok: { value: { at: 1 } } } } };
  const t = aiText({ question: 'q', name: '3', s: s, cats: fillCats(), problems: [], oils: [], today: '2026-11-09', day: () => '', pick: new Set(['c:lights']) });
  assert.match(t, /- Headlight: H11; Part number: 9008 \(filled in by AI, not checked yet\)/);
});

// ---------- Change log ----------
import { CHANGE_CATS, changeCategory, changeEntry, beforeAfter, changeList, changeFilter, changeCounts, HISTORY_ALL } from '../garage-core.js';

test('change log: every kind of line Garage writes gets its own kind of change', () => {
  const cases = {
    vehicles: ['Vehicle added in Garage', 'Vehicle removed from Garage', 'Km updated to 182,500 km'],
    parts: ['Added Lights: Headlight H11', 'Changed Fluids: Oil 5W-30', 'Deleted Wipers: Front 22"', 'AI filled in Lights: Headlight (Type or size)', 'Confirmed Lights · Headlight: H11'],
    service: ['Logged service: Oil change, 18 Oct', 'Changed service: Brakes, 2 Nov', 'Deleted service: Tires, 1 Oct', 'Oil check logged for 3 Nov'],
    reminders: ['Added reminder: Oil change', 'Changed reminder: Oil change', 'Deleted reminder: Brakes', 'Reminder done: Oil change. Next at 190,000 km', 'Reminder done and finished: Tires'],
    problems: ['Problem added: Headlight out', 'Problem fixed: Headlight out (new bulb)', 'Problem reopened: Headlight out', 'Problem edited: x (was: y)', 'Fix note edited: x (was: y)',
      'Problem sent to the chat: x', 'Sent to chat check taken off: x', 'Fixed problem cleared from Vehicle checks: x', 'Problem brought back to Vehicle checks: x', 'Problem marked as read: x'],
    oil: ['Oil check: every shift', 'Oil check for all vehicles: once a day', 'Asked for an oil check at the next shift', 'Missed oil check read (Sam, 3 Nov)',
      'Cleared 3 oil checks from Vehicle checks (Sam 3 Nov)', 'Cleared oil check from Vehicle checks (Sam, 3 Nov)', 'Brought back oil check to Vehicle checks (Sam, 3 Nov)'],
    categories: ['Category Brakes added', 'Category Lights renamed to Bulbs', 'Category Brakes deleted', 'Category Vehicle added, with Plate', 'Category Lights fields: Name, Type', 'Categories reordered: Lights moved up'],
    trash: ['Deleted for good from the Trash: Brakes', 'Put back from the Trash: Lights: Headlight', 'Emptied 2 things from the Trash after 30 days (done by itself)']
  };
  for (const [cat, texts] of Object.entries(cases)) for (const t of texts) assert.strictEqual(changeCategory(t), cat, t);
  assert.strictEqual(changeCategory('Something new'), 'other');
  assert.deepStrictEqual(CHANGE_CATS.map(c => c[0]), ['vehicles', 'parts', 'service', 'reminders', 'problems', 'oil', 'categories', 'trash', 'other']);
});

test('change log: an entry has the kind, the vehicle (not for all vehicles) and before/after only when given', () => {
  assert.deepStrictEqual(changeEntry({ vkey: '12', text: 'Km updated to 1 km', before: 'Km: 0 km', after: 'Km: 1 km' }, 'Van 12'),
    { cat: 'vehicles', text: 'Km updated to 1 km', vkey: '12', vname: 'Van 12', before: 'Km: 0 km', after: 'Km: 1 km' });
  assert.deepStrictEqual(changeEntry({ vkey: HISTORY_ALL, text: 'Category Brakes added' }), { cat: 'categories', text: 'Category Brakes added' });
  assert.deepStrictEqual(changeEntry({ text: 'Cleared 2 oil checks', cat: 'oil' }), { cat: 'oil', text: 'Cleared 2 oil checks' });
  assert.strictEqual(changeEntry({ text: 'x'.repeat(400) }).text.length, 300);
  assert.strictEqual(changeEntry({ vkey: 'Van 12', text: 'x' }).vkey, undefined); // not a key: no vehicle
  assert.strictEqual(changeEntry({ text: 'x', cat: 'nope' }).cat, 'other');
});

test('change log: before and after list only the fields that changed', () => {
  assert.deepStrictEqual(beforeAfter([['Type', 'H11', 'H7'], ['Part', '9008', '9008'], ['Note', '', 'both sides']]),
    { before: 'Type: H11 · Note: (empty)', after: 'Type: H7 · Note: both sides' });
  assert.deepStrictEqual(beforeAfter([['Type', 'H11', 'H11']]), {});
  assert.ok(beforeAfter([['Note', 'a', 'b'.repeat(400)]]).after.length <= 300);
});

test('change log: the log plus older Changes lines from before it started, newest first; filters and counts', () => {
  const log = {
    c1: { at: 100, by: 'justin@ec.com', cat: 'parts', vkey: '12', vname: 'Van 12', text: 'Added Lights: Headlight H11' },
    c2: { at: 200, by: 'desirae@ec.com', cat: 'oil', text: 'Cleared 2 oil checks from Vehicle checks' }
  };
  const history = {
    '12': { h1: { at: 50, by: 'celeste@ec.com', text: 'Logged service: Oil change, 1 Oct' }, h2: { at: 100, by: 'justin@ec.com', text: 'Added Lights: Headlight H11' } },
    _all: { h3: { at: 60, by: 'justin@ec.com', text: 'Category Brakes added' } }
  };
  const list = changeList(log, history, 100);
  assert.deepStrictEqual(list.map(e => [e.text, e.cat, e.vkey || '', !!e.old]), [
    ['Cleared 2 oil checks from Vehicle checks', 'oil', '', false],
    ['Added Lights: Headlight H11', 'parts', '12', false],
    ['Category Brakes added', 'categories', '', true],
    ['Logged service: Oil change, 1 Oct', 'service', '12', true]
  ]);
  // no change log yet: every Changes line; no history: only the log
  assert.strictEqual(changeList({}, history, null).length, 3);
  assert.strictEqual(changeList(log, null, 100).length, 2);
  assert.deepStrictEqual(changeFilter(list, { cat: 'parts' }).map(e => e.text), ['Added Lights: Headlight H11']);
  assert.deepStrictEqual(changeFilter(list, { by: 'JUSTIN@ec.com' }).length, 2);
  assert.deepStrictEqual(changeFilter(list, { vkey: '12' }).length, 2);
  assert.deepStrictEqual(changeFilter(list, { q: 'oil vehicle' }).map(e => e.cat), ['oil']);
  assert.deepStrictEqual(changeCounts(list), { oil: 1, parts: 1, categories: 1, service: 1 });
});

test('problems have no length limit', () => {
  const long = 'x'.repeat(5000);
  assert.strictEqual(cleanProblem({ text: '  ' + long + '  ' }).value.text, long);
  assert.strictEqual(cleanProblem({ text: '   ' }).ok, false);
});

import { AI_QUESTIONS, defaultAiPrompts, aiPromptList, cleanAiPrompt } from '../garage-core.js';

test('quick questions: the starting three until some are saved, then the saved ones in order', () => {
    assert.deepStrictEqual(aiPromptList(null).map(q => q.name), AI_QUESTIONS.map(q => q.name));
    assert.deepStrictEqual(aiPromptList({}).map(q => q.id), ['q1', 'q2', 'q3']);
    assert.deepStrictEqual(Object.keys(defaultAiPrompts()), ['q1', 'q2', 'q3']);
    const raw = { a: { name: 'Brakes', text: 'Why do the brakes squeal?', order: 2 }, b: { name: ' Tires ', text: 'What tires fit?', order: 0 }, c: { name: '', text: 'x', order: 1 }, d: null };
    assert.deepStrictEqual(aiPromptList(raw), [{ id: 'b', name: 'Tires', text: 'What tires fit?', order: 0 }, { id: 'a', name: 'Brakes', text: 'Why do the brakes squeal?', order: 2 }]);
    assert.deepStrictEqual(aiPromptList({ c: { name: '', text: '' } }).map(q => q.id), ['q1', 'q2', 'q3']);
});

test('quick questions: a name and a question are both needed, any length', () => {
    assert.strictEqual(cleanAiPrompt(' ', 'x'), null);
    assert.strictEqual(cleanAiPrompt('x', ''), null);
    assert.deepStrictEqual(cleanAiPrompt(' Brakes ', ' Why? '), { name: 'Brakes', text: 'Why?' });
    const q = cleanAiPrompt('n'.repeat(500), 't'.repeat(30000));
    assert.strictEqual(q.name.length, 500);
    assert.strictEqual(q.text.length, 30000);
});

import { vehicleFacts, factFields, modelKey, otherVehicles, otherText, unmatched, vinOf, modelsPrompt, parseModels, OTHER_MAX } from '../garage-core.js';

test('other vans: make and model match on the model\'s first word, weight numbers ignored', () => {
  const k = (make, model) => modelKey({ make, model });
  assert.strictEqual(k('GMC', 'Savana 2500'), 'gmc|savana');
  assert.strictEqual(k('gmc', 'Savana Cargo 3500'), 'gmc|savana');
  assert.strictEqual(k('Ford', 'Transit-250'), 'ford|transit');
  assert.strictEqual(k('Ford', 'Transit250'), 'ford|transit');
  assert.strictEqual(k('Ford', 'Transit Connect'), 'ford|transitconnect');
  assert.strictEqual(k('Chevy', 'Express 2500'), 'chevrolet|express');
  assert.strictEqual(k('GMC', 'Sierra 2500HD'), 'gmc|sierra');
  assert.strictEqual(k('GMC', ''), '');
  assert.strictEqual(k('', 'Savana'), '');
});

test('other vans: same make and model first by nearest year; nothing private or empty sent', () => {
  const cats = [{ id: 'vehicle', name: 'Vehicle', order: 0, fields: Object.entries(VEHICLE_CAT_FIELDS).map(([key, f]) => ({ key, name: f.name, on: !f.off, extra: key.startsWith('x') })) },
    { id: 'plate', name: 'Plate / VIN', order: 1, fields: null }];
  const car = (year, make, model, more) => Object.assign({ items: { v: { cat: 'vehicle', extra: { xyear: year, xmake: make, xmodel: model } } } }, more);
  const stored = {
    1: car('2018', 'GMC', 'Savana 2500', { items: { v: { cat: 'vehicle', extra: { xyear: '2018', xmake: 'GMC', xmodel: 'Savana 2500', xengine: '6.0L V8' } }, p: { cat: 'plate', label: 'VIN', value: '1gtw7afg5k1234567' } } }),
    2: car('2015', 'GMC', 'Savana 3500', { service: { s: { day: '2026-01-02', what: 'Brake pads', km: 150000 } } }),
    3: car('2019', 'GMC', 'Savana 2500'),
    4: car('2020', 'Ford', 'Transit 250', { service: { s: { day: '2026-02-02', what: 'Oil change' } } }),
    5: { service: { s: { day: '2026-03-03', what: 'Tires' } } }
  };
  assert.deepStrictEqual(vehicleFacts(stored[1], cats), { year: '2018', make: 'GMC', model: 'Savana 2500', engine: '6.0L V8' });
  assert.deepStrictEqual(factFields(cats[0]), { year: 'xyear', make: 'xmake', model: 'xmodel', trim: 'xtrim', engine: 'xengine' });
  assert.strictEqual(vinOf(stored[1], cats), '1GTW7AFG5K1234567');
  assert.strictEqual(vinOf(stored[2], cats), '');
  const vehicles = [1, 2, 3, 4, 5].map(n => ({ key: String(n), name: 'Van ' + n }));
  const problems = [{ id: 'a', vkey: '3', status: 'fixed', at: 10, doneAt: 20, text: 'Brake light  stays on', fixNote: 'New brake light switch' },
    { id: 'b', vkey: '1', status: 'open', at: 30, text: 'Brake light on' }];
  const base = { key: '1', vehicles, stored, cats, problems };
  // 3 is a year off and has a problem; 2 is three years off; 4 is a Ford; 5 has no make
  assert.deepStrictEqual(otherVehicles(Object.assign({ mode: 'same' }, base)).map(v => v.key), ['3', '2']);
  assert.deepStrictEqual(otherVehicles(Object.assign({ mode: 'all' }, base)).map(v => v.key), ['3', '2', '4', '5']);
  assert.deepStrictEqual(otherVehicles(Object.assign({ mode: 'none' }, base)), []);
  assert.deepStrictEqual(otherVehicles(Object.assign({ mode: 'same' }, base, { key: '5' })), []);
  assert.strictEqual(unmatched(vehicles, stored, cats), 1);
  const text = otherText(otherVehicles(Object.assign({ mode: 'same' }, base)), { mode: 'same', model: 'GMC Savana 2500', day: t => 'd' + t });
  assert.match(text, /OUR OTHER VEHICLES OF THE SAME MAKE AND MODEL \(GMC Savana 2500\)/);
  assert.match(text, /OTHER VEHICLE: Van 3 · 2019 GMC Savana 2500/);
  assert.match(text, /- d10: Brake light stays on \| fixed d20: New brake light switch/);
  assert.match(text, /OTHER VEHICLE: Van 2 · 2015 GMC Savana 3500 · 150,000 km/);
  assert.doesNotMatch(text, /1GTW7AFG5K1234567|Van 1\b|Oil change/);
  assert.strictEqual(otherText([], { mode: 'same' }), '');
});

test('other vans: each van sends only its newest problems and service', () => {
  const service = {};
  for (let i = 0; i < OTHER_MAX + 3; i++) service['s' + i] = { day: '2026-01-' + String(i + 1).padStart(2, '0'), what: 'Job ' + i };
  const text = otherText([{ key: '2', name: 'Van 2', facts: {}, s: { service }, problems: [] }], { mode: 'all', day: String });
  assert.match(text, /Job 27/);
  assert.doesNotMatch(text, /Job 2\b/);
  assert.match(text, /\(3 older service entries not sent\)/);
});

test('year, make and model from the VINs: the question, and the answer read back', () => {
  const q = modelsPrompt([{ name: 'Van 7', vin: '1GTW7AFG5K1234567' }]);
  assert.match(q, /- Van 7: VIN 1GTW7AFG5K1234567/);
  assert.match(q, /"garage_models"/);
  const r = parseModels('Here you go:\n```json\n{"garage_models": [{"vehicle": "Van 7", "year": 2019, "make": "GMC", "model": "Savana 2500", "trim": null, "engine": "6.0L V8"},]}\n```');
  assert.deepStrictEqual(r, { ok: true, rows: [{ vehicle: 'Van 7', year: '2019', make: 'GMC', model: 'Savana 2500', trim: '', engine: '6.0L V8' }] });
  assert.strictEqual(parseModels('{“garage_models”: [{“vehicle”: “12”, “make”: “Ford”}]}').rows[0].make, 'Ford');
  assert.strictEqual(parseModels('no json here').ok, false);
});

test('trashGroups joins items trashed together by Reset all info', () => {
  const list = [
    { tid: 'a', kind: 'item', vkey: '12', at: 5, data: {} },
    { tid: 'b', kind: 'item', vkey: '12', at: 5, data: {} },
    { tid: 'c', kind: 'item', vkey: '14', at: 5, data: {} },
    { tid: 'd', kind: 'service', vkey: '12', at: 5, data: {} },
    { tid: 'e', kind: 'item', vkey: '12', at: 4, data: {} }
  ];
  const g = trashGroups(list);
  assert.strictEqual(g.length, 4);
  assert.ok(g[0].group);
  assert.deepStrictEqual(g[0].items.map(t => t.tid), ['a', 'b']);
  assert.deepStrictEqual(g.slice(1).map(t => t.tid), ['c', 'd', 'e']);
});

// ---------- Will it fit? ----------
import { parseInches, fmtInches, fitMeasures, fitDoorWidthAt, fitSideWidthAt, fitCheck, fitStored, fitWrites, FIT_FIELDS, FIT_KEYS, FIT_MAX } from '../garage-core.js';

test('Will it fit: inches typed any usual way', () => {
  for (const [t, n] of [['47 1/4', 47.25], ['47.25', 47.25], ['47-1/4', 47.25], ['3/4', 0.75], ['47 in', 47], ['47"', 47], ["4' 2\"", 50], ['4 ft 2 in', 50], ["12'", 144], ['  52  ', 52]]) assert.strictEqual(parseInches(t), n, t);
  assert.strictEqual(parseInches(''), null);
  for (const t of ['abc', '1/0', '4 x 5', '-3']) assert.ok(Number.isNaN(parseInches(t)), t);
  assert.deepStrictEqual([47.25, 3, 0.5, 53.4, 49.375, 0.01].map(fmtInches), ['47 1/4', '3', '1/2', '53 3/8', '49 3/8', '0']);
});

test('Will it fit: every field has its own key and letter; only sensible numbers are kept', () => {
  assert.strictEqual(new Set(FIT_KEYS).size, FIT_FIELDS.length);
  assert.strictEqual(new Set(FIT_FIELDS.map(f => f[1])).size, FIT_FIELDS.length);
  assert.deepStrictEqual(fitMeasures({ m: { doorW: 53, doorH: 0, insideH: 'x', floorLen: FIT_MAX + 1, color: 3 } }), { doorW: 53 });
  assert.deepStrictEqual(fitMeasures(null), {});
});

const VAN = { doorW: 53.4, doorTopW: 47, doorH: 49.4, narrowAt: 38, wellsW: 52.5, insideW: 68, floorLen: 146, doorToWell: 20, wellLen: 30, insideH: 55.1, sideW: 45, sideH: 48, sideCornerAt: 44 };

test('Will it fit: the back door narrows above D, the side door has round top corners', () => {
  assert.strictEqual(fitDoorWidthAt(VAN, 10), 53.4);
  assert.strictEqual(fitDoorWidthAt(VAN, 38), 53.4);
  assert.ok(Math.abs(fitDoorWidthAt(VAN, 49.4) - 47) < 1e-9);
  assert.strictEqual(fitDoorWidthAt(VAN, 50), 0);
  assert.strictEqual(fitDoorWidthAt({ doorW: 50, doorH: 50 }, 49), 50); // no B or D: a plain rectangle
  assert.strictEqual(fitDoorWidthAt({ doorW: 50 }, 10), null);
  assert.strictEqual(fitSideWidthAt(VAN, 44), 45);
  assert.ok(fitSideWidthAt(VAN, 47) < 45 && fitSideWidthAt(VAN, 47) > 40);
  // Straight sides: the full width all the way up to the corners
  assert.strictEqual(fitSideWidthAt(VAN, 5), 45);
  assert.strictEqual(fitSideWidthAt(VAN, 30), 45);
});

test('Will it fit: fits, fits turned, too wide where the door narrows, beside the wheel wells, tilted, too long', () => {
  let r = fitCheck(VAN, { l: 48, w: 40, h: 44 });
  assert.strictEqual(r.back.ok, true); assert.strictEqual(r.back.asIs, true); assert.ok(Math.abs(r.back.spare - 3.4) < 1e-9); // 49.4 - 2 (the latch) - 44
  // 52 wide and 46 tall hits the top corners; laid on its side it goes in
  r = fitCheck(VAN, { l: 30, w: 52, h: 46 });
  assert.strictEqual(r.back.ok, true); assert.strictEqual(r.back.asIs, false);
  assert.match(r.back.was.why.join(' '), /where it narrows/);
  assert.ok(r.back.o.ht <= 38);
  // Turned so it sits between the wheel wells when it can
  r = fitCheck(VAN, { l: 18, w: 53, h: 30 });
  assert.strictEqual(r.back.ok, true); assert.strictEqual(r.back.place, ''); assert.strictEqual(r.back.o.len, 53);
  // Wider than between the wheel wells every way it fits the door: on the floor in front of them
  r = fitCheck(VAN, { l: 53, w: 53, h: 20 });
  assert.strictEqual(r.back.ok, true); assert.strictEqual(r.back.place, 'in front of the wheel wells');
  // Longer than the floor: only tilted up; much longer: no
  r = fitCheck(VAN, { l: 150, w: 6, h: 6 });
  assert.strictEqual(r.back.ok, true); assert.strictEqual(r.back.tilted, true);
  r = fitCheck(VAN, { l: 200, w: 6, h: 6 });
  assert.strictEqual(r.back.ok, false); assert.match(r.back.why[0], /Too long for the floor by 54 in/);
  // Not measured yet: says which letters are missing
  r = fitCheck({ doorW: 50 }, { l: 1, w: 1, h: 1 });
  assert.strictEqual(r.back.ok, null); assert.deepStrictEqual(r.back.need.sort(), ['C', 'E', 'I']);
  assert.deepStrictEqual(r.side.need, ['N', 'O']);
  assert.strictEqual(fitCheck(VAN, { l: 0, w: 1, h: 1 }), null);
});

test('Will it fit: kept with the cleared oil checks (no new rules), read back per vehicle', () => {
  const u = fitWrites('garage/oil_cleared', '12', { doorW: 53.375, doorH: 49.4 }, 'justin@ec.com', 5);
  assert.deepStrictEqual(u['garage/oil_cleared/_fit_12/doorW'], { at: 53.375, by: 'justin@ec.com' });
  assert.strictEqual(u['garage/oil_cleared/_fit_12/wellsW'], null);
  assert.deepStrictEqual(u['garage/oil_cleared/_fit_12/_saved'], { at: 5, by: 'justin@ec.com' });
  assert.deepStrictEqual(fitWrites('garage/oil_cleared', '12', {}, 'j', 5), { 'garage/oil_cleared/_fit_12': null });
  const cleared = { 'sam@ec,com': { s1: { at: 1, by: 'j' } }, _fit_12: { doorW: { at: 53.375, by: 'j' }, doorH: { at: 49.4, by: 'j' }, _saved: { at: 5, by: 'j' } } };
  assert.deepStrictEqual(fitStored(cleared), { 12: { m: { doorW: 53.375, doorH: 49.4 }, at: 5, by: 'j' } });
  assert.deepStrictEqual(fitMeasures(fitStored(cleared)['12']), { doorW: 53.375, doorH: 49.4 });
});

test('Will it fit: the latch at the top of the back doors (S, one latch size for every van)', () => {
  const L = Object.assign({}, VAN, { doorH: 50, latchH: 47 });
  // Under the latch: fine, and the room to spare counts from the latch
  let r = fitCheck(L, { l: 40, w: 30, h: 46 });
  assert.strictEqual(r.back.ok, true);
  assert.strictEqual(r.back.latch, false);
  // Taller than the latch every way round: too wide to go beside it
  const L2 = L;
  r = fitCheck(L2, { l: 48, w: 48, h: 48 });
  assert.strictEqual(r.back.ok, false);
  assert.match(r.back.why.join(' '), /under the latch/);
  // Standing up it goes in beside the latch, but lying down under it is better
  r = fitCheck(L2, { l: 40, w: 18, h: 48 });
  assert.strictEqual(r.back.ok, true);
  assert.strictEqual(r.back.asIs, false);
  assert.strictEqual(r.back.was.ok, true);
  assert.strictEqual(r.back.was.latch, true);
  // The side door doesn't care about the latch
  assert.strictEqual(fitCheck(L2, { l: 30, w: 30, h: 46 }).side.latch, false);
});

test('Will it fit: without S the latch hangs 2 in down from the top (C)', () => {
  const V = Object.assign({}, VAN, { doorH: 50 });
  delete V.latchH;
  assert.strictEqual(fitCheck(V, { l: 60, w: 50, h: 48 }).back.latch, false); // under it (48 <= 50 - 2)
  const r = fitCheck(V, { l: 60, w: 18, h: 49 });
  assert.strictEqual(r.back.ok, true);
  assert.strictEqual(r.back.asIs, false);
  assert.strictEqual(r.back.was.latch, true);
});
