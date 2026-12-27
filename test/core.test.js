import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, cleanTrip, staysOn, safeUrl, mapUrl } from '../docs/core.js';

const item = (id, o = {}) => ({ id, v: 1, kind: 'food', title: { zh: '午餐', en: 'Lunch', ja: '昼食' }, status: 'todo', links: [], ...o });
const trip = () => cleanTrip({ title: { zh: '旅行' }, days: [
  { id: 'd1', date: '2030-01-01', from: {}, to: { zh: '甲' }, items: [item('a'), item('h1', { kind: 'stay', nights: 2 }), item('b'), item('h2', { kind: 'stay', nights: 2 })] },
  { id: 'd2', date: '2030-01-02', from: {}, to: { zh: '乙' }, items: [] }] });
const code = (c) => (e) => e.code === c;

test('a locked plan refuses every edit, even from the organiser', () => {
  const t = applyOp(trip(), { type: 'lock', locked: true }, 'organiser').trip;
  for (const type of ['add', 'put', 'remove', 'shift', 'choose', 'day', 'replace']) assert.throws(() => applyOp(t, { type }, 'organiser'), code('locked'));
  assert.equal(applyOp(t, { type: 'lock', locked: false }, 'organiser').trip.locked, false);
});
test('the family link cannot change anything', () => {
  assert.throws(() => applyOp(trip(), { type: 'lock', locked: true }, 'guest'), code('forbidden'));
  assert.throws(() => applyOp(trip(), { type: 'put', item: item('a') }, 'guest'), code('forbidden'));
});
test('a stale edit is a conflict unless forced', () => {
  const t = applyOp(trip(), { type: 'put', item: item('a', { note: 'x' }) }, 'organiser').trip;
  assert.throws(() => applyOp(t, { type: 'put', item: item('a') }, 'organiser'), code('conflict'));
  assert.equal(applyOp(t, { type: 'put', item: item('a', { note: 'y' }), force: true }, 'organiser').trip.days[0].items[0].note, 'y');
});
test('changing the Chinese name drops outdated translations', () => {
  const x = applyOp(trip(), { type: 'put', item: item('a', { title: { zh: '晚餐', en: 'Lunch', ja: '夕食' } }) }, 'organiser').trip.days[0].items[0];
  assert.deepEqual(x.title, { zh: '晚餐', ja: '夕食' });
});
test('choosing a hotel is exclusive and covers later nights', () => {
  const t = applyOp(trip(), { type: 'choose', id: 'h2' }, 'organiser').trip;
  assert.deepEqual(staysOn(t, 1).chosen.map((x) => x.id), ['h2']);
  assert.equal(staysOn(t, 1).options.length, 1);
});
test('moving skips hotels, and an item can change day', () => {
  assert.deepEqual(applyOp(trip(), { type: 'shift', id: 'b', by: -1 }, 'organiser').trip.days[0].items.map((x) => x.id), ['b', 'h1', 'a', 'h2']);
  assert.equal(applyOp(trip(), { type: 'put', item: item('a'), dayId: 'd2' }, 'organiser').trip.days[1].items[0].id, 'a');
});
test('only web links are allowed', () => {
  assert.equal(safeUrl('javascript:alert(1)'), ''); assert.equal(safeUrl('example.com'), 'https://example.com/');
  assert.match(mapUrl('熊本城'), /^https:\/\/www\.google\.com\/maps/);
});
