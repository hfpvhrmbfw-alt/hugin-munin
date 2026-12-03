// Regeln nach Ideen aus Magpie (github.com/diet103/magpie): Einkauf ohne Doppelte, „meintest du“, Papierkorb, Zutaten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shoppingAdd } from '../src/logic.js';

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
