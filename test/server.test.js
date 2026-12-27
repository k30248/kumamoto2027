import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../scripts/fake-google.mjs';
const seed = (note = '') => ({ title: { zh: '旅行' }, days: [{ id: 'd1', date: '2030-01-01', to: { zh: '甲' }, items: [{ id: 'a', v: 1, kind: 'food', title: { zh: '午餐' }, status: 'todo', links: [], note }] }] });
const ready = () => { const g = load(); const org = g.post({ path: 'setup', code: 'long-enough', trip: seed() }).token; return { ...g, org, invite: g.post({ path: 'invite', token: org }).invite }; };
const edit = (v, zh) => ({ type: 'put', item: { id: 'a', v, kind: 'food', title: { zh }, links: [] } });

test('setup works once and needs a real password', () => {
  const g = load();
  assert.equal(g.post({ path: 'state' }).setup, true);
  assert.equal(g.post({ path: 'setup', code: 'short', trip: seed() }).error, 'short_code');
  assert.ok(g.post({ path: 'setup', code: 'long-enough', trip: seed() }).token);
  assert.equal(g.post({ path: 'setup', code: 'long-enough', trip: seed() }).error, 'forbidden');
});
test('nothing is readable without the invite', () => {
  const g = ready();
  for (const token of [undefined, '', 'null', 'x']) for (const path of ['state', 'op', 'invite', 'history', 'restore', 'reinvite']) assert.equal(g.post({ path, token }).error, 'auth');
});
test('the family link only views; replacing it cuts off the old one', () => {
  const g = ready();
  assert.equal(g.post({ path: 'op', token: g.org, who: '=1+1', op: edit(1, '=晚餐') }).trip.days[0].items[0].title.zh, '=晚餐');
  assert.ok(g.rows.flat().every((x) => typeof x === 'number' || x.startsWith('~')));
  for (const path of ['op', 'invite', 'history', 'restore', 'reinvite']) assert.equal(g.post({ path, token: g.invite, op: edit(2, 'x') }).error, 'forbidden');
  g.post({ path: 'reinvite', token: g.org });
  assert.equal(g.post({ path: 'state', token: g.invite }).error, 'auth');
});
test('history restores an earlier version, also without the cache', () => {
  const g = ready();
  g.post({ path: 'op', token: g.org, op: edit(1, '晚餐') });
  const list = g.post({ path: 'history', token: g.org }).list;
  assert.equal(list.length, 2);
  for (const k in g.cache) delete g.cache[k];
  assert.equal(g.post({ path: 'restore', token: g.org, rev: list[1].rev }).trip.days[0].items[0].title.zh, '午餐');
});
test('lock is enforced on the server', () => {
  const g = ready();
  g.post({ path: 'op', token: g.org, op: { type: 'lock', locked: true } });
  assert.equal(g.post({ path: 'op', token: g.org, op: edit(1, 'x') }).error, 'locked');
});
test('long plans span several cells and old versions are trimmed', () => {
  const g = ready(), trip = seed();
  trip.days[0].items = Array.from({ length: 60 }, (_, i) => ({ id: 'i' + i, kind: 'food', title: { zh: 'x' }, note: '字'.repeat(1900) }));
  g.post({ path: 'op', token: g.org, op: { type: 'replace', trip } });
  for (const k in g.cache) delete g.cache[k];
  assert.equal(g.post({ path: 'state', token: g.org }).trip.days[0].items.length, 60);
  for (let i = 0; i < 210; i++) g.post({ path: 'op', token: g.org, op: { type: 'lock', locked: i % 2 === 0 } });
  assert.equal(g.rows.length, 200);
});
test('wrong passwords are limited', () => {
  const g = ready();
  for (let i = 0; i < 10; i++) assert.equal(g.post({ path: 'login', code: 'nope' }).error, 'bad_code');
  assert.equal(g.post({ path: 'login', code: 'long-enough' }).error, 'too_many');
});
test('a standalone script makes one sheet and keeps using it', () => {
  const g = load({ standalone: true });
  assert.equal(g.post({ path: 'state' }).setup, true);
  const token = g.post({ path: 'setup', code: 'long-enough', trip: seed() }).token;
  g.post({ path: 'op', token, op: edit(1, '晚餐') });
  assert.equal(g.post({ path: 'history', token }).list.length, 2);
  assert.equal(g.made.length, 1);
});
