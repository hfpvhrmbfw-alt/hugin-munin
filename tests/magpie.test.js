// Regeln nach Ideen aus Magpie (github.com/diet103/magpie): Einkauf ohne Doppelte, „meintest du“, Papierkorb, Zutaten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shoppingAdd, closestNames, editDistance, search } from '../src/logic.js';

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
  assert.equal(editDistance('zahnartz', 'zahnarzt'), 2);
  assert.equal(editDistance('', 'abc'), 3);
  assert.equal(editDistance('milch', 'milch'), 0);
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
