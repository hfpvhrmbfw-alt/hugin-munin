// Regeln nach Ideen aus Magpie (github.com/diet103/magpie): Einkauf ohne Doppelte, „meintest du“, Papierkorb, Zutaten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shoppingAdd, closestNames, editDistance, search, trash, mergeRemote, pendingIds, ingredientLines, splitQuickAdd } from '../src/logic.js';
import { change, sanitizeItem } from '../src/model.js';

const item = (id, title, extra = {}) => ({ id, list: 'L', title, done: false, deleted: false, changedAt: 1, sort: 1, ...extra });

test('Einkauf: offen vorhanden → nichts anlegen', () => {
  assert.deepEqual(shoppingAdd([item('a', 'Milch')], 'L', 'Milch'), { action: 'open', id: 'a' });
});

test('Einkauf: abgehakt vorhanden → zurückholen, das zuletzt geänderte', () => {
  const items = [item('a', 'Milch', { done: true, changedAt: 5 }), item('b', 'milch', { done: true, changedAt: 9 })];
  assert.deepEqual(shoppingAdd(items, 'L', 'Milch'), { action: 'revive', id: 'b' });
});

test('Einkauf: offen schlägt abgehakt', () => {
  const items = [item('a', 'Milch', { done: true, changedAt: 9 }), item('b', 'Milch')];
  assert.deepEqual(shoppingAdd(items, 'L', 'Milch'), { action: 'open', id: 'b' });
});

test('Einkauf: neu, auch wenn es auf einer anderen Liste steht', () => {
  assert.deepEqual(shoppingAdd([item('a', 'Milch', { list: 'X' })], 'L', 'Milch'), { action: 'new', id: null });
  assert.deepEqual(shoppingAdd([item('a', 'Milch')], 'L', 'Brot'), { action: 'new', id: null });
});

test('Einkauf: „ milch “ = „Milch“, auch mit doppeltem Leerzeichen', () => {
  assert.equal(shoppingAdd([item('a', 'Milch')], 'L', ' milch ').action, 'open');
  assert.equal(shoppingAdd([item('a', 'Hafer Milch')], 'L', 'hafer  milch').action, 'open');
});

test('Einkauf: gelöschte Einträge zählen nicht', () => {
  assert.equal(shoppingAdd([item('a', 'Milch', { deleted: true })], 'L', 'Milch').action, 'new');
  assert.equal(shoppingAdd([item('a', 'Milch', { deleted: true, done: true })], 'L', 'Milch').action, 'new');
});

const data = (over = {}) => ({ lists: [], items: [], events: [], notes: [], contacts: [], gifts: [], meals: [], expenses: [], chores: [], ...over });
const ev = (id, title) => ({ id, title, notes: '', startDate: '2026-12-01', deleted: false });

test('Editierdistanz', () => {
  assert.equal(editDistance('zahnartz', 'zahnarzt'), 1);
  assert.equal(editDistance('', 'abc'), 3);
  assert.equal(editDistance('milch', 'milch'), 0);
  assert.equal(editDistance('mlich', 'milch'), 1);
  assert.equal(editDistance('kitten', 'sitting'), 3);
});

test('Meintest du: „Zahnartz“ → „Zahnarzt“, die normale Suche findet nichts', () => {
  const d = data({ events: [ev('a', 'Zahnarzt Dr. Weber'), ev('b', 'Elternabend')] });
  assert.deepEqual(search(d, 'Zahnartz'), []);
  assert.deepEqual(closestNames(d, 'Zahnartz').map((h) => h.title), ['Zahnarzt Dr. Weber']);
});

test('Meintest du: kein Vorschlag bei einem ganz anderen Wort', () => {
  const d = data({ events: [ev('a', 'Zahnarzt'), ev('b', 'Elternabend')] });
  assert.deepEqual(closestNames(d, 'Fahrrad'), []);
  assert.deepEqual(closestNames(d, 'x'), []);
});

test('Meintest du: Umlaute und ß zählen wie ohne', () => {
  const d = data({ contacts: [{ id: 'c', name: 'Jürgen Strauß', deleted: false }] });
  assert.deepEqual(closestNames(d, 'jurgen strauss').map((h) => h.area), ['contacts']);
  assert.deepEqual(closestNames(d, 'Jörgen').map((h) => h.title), ['Jürgen Strauß']);
});

test('Meintest du: höchstens drei, ähnlichste zuerst, jeder Name einmal', () => {
  const d = data({ events: ['Termin', 'Termine', 'Termin', 'Terminx', 'Terminal'].map((t, i) => ev(`e${i}`, t)) });
  const near = closestNames(d, 'Termun');
  assert.equal(near.length, 3);
  assert.equal(near[0].title, 'Termin');
  assert.equal(new Set(near.map((h) => h.title)).size, 3);
});

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 3, 12);

test('Papierkorb: nur Gelöschtes der letzten 30 Tage, neueste zuerst, mit Bereich', () => {
  const d = data({
    lists: [{ id: 'L', kind: 'shopping', name: 'Wocheneinkauf', deleted: false, changedAt: 1 }],
    items: [item('a', 'Milch', { deleted: true, changedAt: NOW - 2 * DAY }), item('b', 'Brot', { deleted: true, changedAt: NOW - 31 * DAY }), item('c', 'Käse')],
    notes: [{ id: 'n', title: '', body: 'WLAN-Code\n1234', deleted: true, changedAt: NOW - DAY }],
    calendars: [],
  });
  assert.deepEqual(trash(d, NOW, null).map((r) => [r.id, r.collection, r.area, r.title]), [['n', 'notes', 'notes', 'WLAN-Code'], ['a', 'items', 'shopping', 'Milch']]);
});

test('Papierkorb: genau 30 Tage zählt noch, fremde private Geschenkideen nicht', () => {
  const d = data({
    items: [item('a', 'Milch', { deleted: true, changedAt: NOW - 30 * DAY })],
    gifts: [{ id: 'g1', title: 'Buch', private: true, owner: 'u2', deleted: true, changedAt: NOW }, { id: 'g2', title: 'Schal', private: true, owner: 'u1', deleted: true, changedAt: NOW }],
  });
  assert.deepEqual(trash(d, NOW, 'u1').map((r) => r.id), ['g2', 'a']);
});

test('Papierkorb: Wiederherstellen ist eine neue Änderung und setzt sich beim Abgleich durch', () => {
  const gone = sanitizeItem({ ...item('aaaaaaaaaaaaaaa', 'Milch'), list: 'lllllllllllllll', household: 'hhhhhhhhhhhhhhh', deleted: true, changedAt: NOW - DAY, changedBy: 'uuuuuuuuuuuuuu2' });
  assert.ok(gone);
  const back = change('items', gone, { deleted: false }, NOW, 'uuuuuuuuuuuuuu1');
  assert.equal(back.deleted, false);
  assert.ok(back.changedAt > gone.changedAt);
  // Das andere Gerät hat noch den gelöschten Stand: der neuere (wiederhergestellte) gewinnt.
  const { put } = mergeRemote([gone], [back], new Set());
  assert.equal(put[0].deleted, false);
  assert.equal(trash(data({ items: [back] }), NOW, null).length, 0);
});

test('Noch nicht gesendet: IDs aus dem Ausgang', () => {
  assert.deepEqual([...pendingIds({ 'items/abc': 5, 'events/xyz': 7 })], ['abc', 'xyz']);
  assert.equal(pendingIds(null).size, 0);
  assert.equal(pendingIds({}).size, 0);
});

test('Zutaten: jede Zeile eine, Aufzählungszeichen und leere Zeilen weg', () => {
  assert.deepEqual(ingredientLines('- 500 g Hackfleisch\n\n• Zwiebeln  \r\n* Tomaten\n   \nSpaghetti'), ['500 g Hackfleisch', 'Zwiebeln', 'Tomaten', 'Spaghetti']);
  assert.deepEqual(ingredientLines(''), []);
  assert.deepEqual(ingredientLines(null), []);
});

test('Zutaten auf die Liste: nichts doppelt, Abgehaktes kommt zurück, Menge wird erkannt', () => {
  const items = [item('a', 'Zwiebeln'), item('b', 'Spaghetti', { done: true })];
  const plan = splitQuickAdd(ingredientLines('500 g Hackfleisch\nzwiebeln\nSpaghetti\nHackfleisch').join('\n')).map((p) => {
    const hit = shoppingAdd(items, 'L', p.title);
    if (hit.action === 'new') items.push(item(`n${items.length}`, p.title, { quantity: p.quantity }));
    if (hit.action === 'revive') items.find((i) => i.id === hit.id).done = false;
    return [p.title, p.quantity, hit.action];
  });
  assert.deepEqual(plan, [['Hackfleisch', '500 g', 'new'], ['zwiebeln', null, 'open'], ['Spaghetti', null, 'revive'], ['Hackfleisch', null, 'open']]);
});

test('Papierkorb: gelöschte Listen nur, wenn etwas darin stand', () => {
  const d = data({
    lists: [{ id: 'L', kind: 'shopping', name: 'Einkauf', deleted: true, changedAt: NOW }, { id: 'M', kind: 'tasks', name: 'Umzug', deleted: true, changedAt: NOW }],
    items: [item('a', 'Kartons', { list: 'M' })],
  });
  assert.deepEqual(trash(d, NOW, null).map((r) => [r.title, r.area]), [['Umzug', 'tasks']]);
});
