// Built by `npm run build` from docs/core.js and server/server.js. Edit those, not this.
// Trip rules shared by the server and the browser. Pure functions, no I/O.
const KINDS = ['flight', 'car', 'move', 'food', 'sight', 'shop', 'stay', 'other'];
const STATUSES = ['todo', 'done', 'na'];
const LANGS = ['zh', 'en', 'ja'];

class OpError extends Error {
  constructor(code, extra) { super(code); this.code = code; this.extra = extra; }
}

const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const time = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v || '') ? v : '');
const id = (v) => (/^[\w-]{1,40}$/.test(v || '') ? v : '');

function safeUrl(v) {
  let s = str(v, 1000);
  if (!s) return '';
  if (!/^[a-z][a-z\d+.-]*:/i.test(s)) s = 'https://' + s;
  // Apps Script has no URL class, so this is checked by pattern.
  if (!/^https?:\/\/[^\s/?#@\\]+([/?#]\S*)?$/i.test(s)) return '';
  return /^https?:\/\/[^/?#]+$/i.test(s) ? s + '/' : s;
}

function mapUrl(v) {
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) return safeUrl(v);
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(v);
}

const text3 = (t, max) => {
  const o = {};
  for (const l of LANGS) { const s = str(t?.[l], max); if (s) o[l] = s; }
  return o;
};

function cleanItem(x) {
  const title = text3(x?.title);
  if (!title.zh) throw new OpError('need_title');
  const it = {
    id: id(x.id), v: Number.isInteger(x.v) ? x.v : 1,
    kind: KINDS.includes(x.kind) ? x.kind : 'other',
    title,
    status: STATUSES.includes(x.status) ? x.status : 'todo',
    time: time(x.time), end: time(x.end),
    resv: str(x.resv), resvName: str(x.resvName), phone: str(x.phone, 40),
    map: str(x.map, 1000), note: str(x.note, 2000),
    links: (Array.isArray(x.links) ? x.links : []).slice(0, 8)
      .map((l) => ({ url: safeUrl(l?.url), label: text3(l?.label, 80) })).filter((l) => l.url),
  };
  if (!it.id) throw new OpError('bad_request');
  if (it.kind === 'stay') {
    it.nights = Math.min(30, Math.max(1, Math.trunc(+x.nights) || 1));
    it.chosen = x.chosen === true;
  }
  return it;
}

function cleanTrip(t) {
  if (!t || !Array.isArray(t.days) || !t.days.length || t.days.length > 60) throw new OpError('bad_file');
  const seen = new Set();
  const uniq = (v) => { if (!v || seen.has(v)) throw new OpError('bad_file'); seen.add(v); return v; };
  return {
    title: text3(t.title),
    locked: t.locked === true,
    days: t.days.map((d) => {
      if (!/^\d{4}-\d\d-\d\d$/.test(d?.date || '')) throw new OpError('bad_file');
      return {
        id: uniq(id(d.id)), date: d.date, v: Number.isInteger(d.v) ? d.v : 1,
        from: text3(d.from), to: text3(d.to), km: str(d.km, 20),
        items: (d.items || []).slice(0, 80).map((x) => { const i = cleanItem(x); uniq(i.id); return i; }),
      };
    }),
  };
}

const locate = (trip, itemId) => {
  for (const day of trip.days) {
    const i = day.items.findIndex((x) => x.id === itemId);
    if (i >= 0) return { day, i, item: day.items[i] };
  }
  return null;
};
const dayOf = (trip, dayId) => {
  const d = trip.days.find((x) => x.id === dayId);
  if (!d) throw new OpError('gone');
  return d;
};

// If the Chinese text changes, the old translations no longer match, so drop
// the ones the editor did not also change. Readers then see the Chinese.
function syncText(prev, next) {
  if (!prev || prev.zh === next.zh) return next;
  const out = { zh: next.zh };
  for (const l of ['en', 'ja']) if (next[l] && next[l] !== prev[l]) out[l] = next[l];
  return out;
}

/** Applies one change. Returns { trip, what }; throws OpError when refused. */
function applyOp(input, op, role) {
  const trip = JSON.parse(JSON.stringify(input));
  const organiser = role === 'organiser';
  if (op.type === 'lock') {
    if (!organiser) throw new OpError('forbidden');
    trip.locked = op.locked === true;
    return { trip, what: { act: trip.locked ? 'lock' : 'unlock' } };
  }
  if (trip.locked) throw new OpError('locked');
  switch (op.type) {
    case 'replace': {
      if (!organiser) throw new OpError('forbidden');
      return { trip: { ...cleanTrip(op.trip), locked: false }, what: { act: 'replace' } };
    }
    case 'add': {
      const day = dayOf(trip, op.dayId);
      if (day.items.length >= 80) throw new OpError('bad_request');
      const item = cleanItem({ ...op.item, v: 1 });
      if (locate(trip, item.id)) throw new OpError('bad_request');
      day.items.push(item);
      return { trip, what: { act: 'add', name: item.title.zh } };
    }
    case 'put': {
      const at = locate(trip, op.item?.id);
      if (!at) throw new OpError('gone');
      if (!op.force && at.item.v !== op.item.v) throw new OpError('conflict', { item: at.item });
      const item = cleanItem({ ...op.item, v: at.item.v + 1 });
      item.title = syncText(at.item.title, item.title);
      const target = op.dayId ? dayOf(trip, op.dayId) : at.day;
      if (target === at.day) at.day.items[at.i] = item;
      else { at.day.items.splice(at.i, 1); target.items.push(item); }
      return { trip, what: { act: 'put', name: item.title.zh } };
    }
    case 'remove': {
      const at = locate(trip, op.id);
      if (!at) throw new OpError('gone');
      at.day.items.splice(at.i, 1);
      return { trip, what: { act: 'remove', name: at.item.title.zh } };
    }
    case 'shift': {
      const at = locate(trip, op.id);
      if (!at) throw new OpError('gone');
      const same = (x) => (x.kind === 'stay') === (at.item.kind === 'stay');
      const step = op.by < 0 ? -1 : 1;
      let j = at.i + step;
      while (at.day.items[j] && !same(at.day.items[j])) j += step;
      if (at.day.items[j]) [at.day.items[at.i], at.day.items[j]] = [at.day.items[j], at.day.items[at.i]];
      return { trip, what: { act: 'shift', name: at.item.title.zh } };
    }
    case 'choose': {
      const at = locate(trip, op.id);
      if (!at || at.item.kind !== 'stay') throw new OpError('gone');
      for (const x of at.day.items) if (x.kind === 'stay') {
        const on = op.on !== false && x.id === op.id;
        if (x.chosen !== on) { x.chosen = on; x.v++; }
      }
      return { trip, what: { act: op.on === false ? 'unchoose' : 'choose', name: at.item.title.zh } };
    }
    case 'day': {
      const day = dayOf(trip, op.dayId);
      if (!op.force && day.v !== op.v) throw new OpError('conflict');
      const to = text3(op.to);
      if (!to.zh) throw new OpError('need_title');
      day.from = syncText(day.from, text3(op.from));
      day.to = syncText(day.to, to);
      day.km = str(op.km, 20);
      day.v++;
      return { trip, what: { act: 'day', name: day.date } };
    }
    default: throw new OpError('bad_request');
  }
}

/** Hotels for the night of day i, including stays that began earlier. */
function staysOn(trip, i) {
  const all = [];
  trip.days.slice(0, i + 1).forEach((d, j) => {
    for (const x of d.items) if (x.kind === 'stay' && j + x.nights > i) all.push(x);
  });
  const chosen = all.filter((x) => x.chosen);
  return { chosen, options: all.filter((x) => !x.chosen) };
}

/** A hotel nobody picked, once another one that night has been picked. */
const isDropped = (day, x) =>
  x.kind === 'stay' && !x.chosen && day.items.some((y) => y.kind === 'stay' && y.chosen);

// Apps Script side. `npm run build` joins this with docs/core.js into apps-script/Code.gs.
/* global SpreadsheetApp, PropertiesService, CacheService, LockService, ContentService, Utilities */
const KEEP = 200;       // versions kept for undo
const CHUNK = 45000;    // a Sheets cell holds at most 50,000 characters
const TRIES = 10;       // wrong passwords allowed per 15 minutes
const READS = ['state', 'invite', 'history'];

function doGet() { return reply({ ok: true }); }
function doPost(e) {
  let lock;
  try {
    const req = JSON.parse(e.postData.contents);
    if (e.postData.contents.length > 600000) throw new OpError('bad_request');
    if (!READS.includes(req.path)) { lock = LockService.getScriptLock(); lock.waitLock(20000); }
    return reply(route(req));
  } catch (err) {
    if (err instanceof OpError) return reply({ error: err.code, ...err.extra });
    console.error(err);
    return reply({ error: 'server' });
  } finally { if (lock) { SpreadsheetApp.flush(); lock.releaseLock(); } }
}
const reply = (o) => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);

const props = () => PropertiesService.getScriptProperties();
const cache = () => CacheService.getScriptCache();
const random = () => Utilities.getUuid().replace(/-/g, '');
const sha = (s) => Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8));

// Made at script.google.com rather than from inside a sheet: keep one of our own.
function ownBook() {
  const id = props().getProperty('book');
  if (id) return SpreadsheetApp.openById(id);
  const book = SpreadsheetApp.create('Trip site data');
  props().setProperty('book', book.getId());
  return book;
}
function sheet() {
  const book = SpreadsheetApp.getActiveSpreadsheet() || ownBook();
  return book.getSheetByName('data') || book.insertSheet('data');
}
// Every cell starts with ~ so that nothing anyone types can run as a formula.
const cell = (s) => '~' + s;
const uncell = (s) => String(s).slice(1);
function readRow(r) {
  const [rev, ts, who, what, ...rest] = r;
  return { rev, ts, who: uncell(who), what: JSON.parse(uncell(what)), trip: () => JSON.parse(rest.filter(String).map(uncell).join('')) };
}
function latest() {
  const rev = Number(props().getProperty('rev'));
  const hit = cache().get('trip' + rev);
  if (hit) return { rev, trip: JSON.parse(hit) };
  const s = sheet(), row = readRow(s.getRange(s.getLastRow(), 1, 1, s.getLastColumn()).getValues()[0]);
  return { rev: row.rev, trip: row.trip() };
}
function save(trip, who, what) {
  const rev = Number(props().getProperty('rev') || 0) + 1, text = JSON.stringify(trip), cells = [];
  for (let i = 0; i < text.length; i += CHUNK) cells.push(cell(text.slice(i, i + CHUNK)));
  const s = sheet();
  s.appendRow([rev, Date.now(), cell(String(who || '').trim().slice(0, 30)), cell(JSON.stringify(what)), ...cells]);
  if (s.getLastRow() > KEEP) s.deleteRows(1, s.getLastRow() - KEEP);
  try { cache().put('trip' + rev, text, 21600); } catch (e) { /* too large to cache: read from the sheet */ }
  props().setProperty('rev', String(rev));
  return { rev, trip };
}

const sessions = () => JSON.parse(props().getProperty('sessions') || '[]');
function newSession() {
  const t = random();
  props().setProperty('sessions', JSON.stringify([sha(t), ...sessions()].slice(0, 20)));
  return t;
}
function roleOf(token) {
  if (typeof token !== 'string' || !token) return null;
  if (token === props().getProperty('invite')) return 'guest';
  return sessions().includes(sha(token)) ? 'organiser' : null;
}

function route(req) {
  const hash = props().getProperty('code');
  if (req.path === 'setup') {
    if (hash) throw new OpError('forbidden');
    if (typeof req.code !== 'string' || req.code.length < 8) throw new OpError('short_code');
    const trip = cleanTrip(req.trip), salt = random();
    save(trip, '', { act: 'replace' });
    props().setProperties({ salt, invite: random(), code: sha(salt + req.code) });
    return { token: newSession() };
  }
  if (!hash) return { setup: true };
  if (req.path === 'login') {
    const n = Number(cache().get('fails') || 0);
    if (n >= TRIES) throw new OpError('too_many');
    if (sha(props().getProperty('salt') + String(req.code || '')) !== hash) {
      cache().put('fails', String(n + 1), 900);
      throw new OpError('bad_code');
    }
    cache().remove('fails');
    return { token: newSession() };
  }

  const role = roleOf(req.token);
  if (!role) throw new OpError('auth');
  if (req.path === 'state') {
    const rev = Number(props().getProperty('rev'));
    return Number(req.rev) === rev ? { rev, role } : { ...latest(), role };
  }
  if (req.path === 'op') {
    const { trip, what } = applyOp(latest().trip, req.op || {}, role);
    return { ...save(trip, req.who, what), role };
  }
  if (role !== 'organiser') throw new OpError('forbidden');
  if (req.path === 'invite') return { invite: props().getProperty('invite') };
  if (req.path === 'reinvite') { props().setProperty('invite', random()); return { invite: props().getProperty('invite') }; }
  const s = sheet();
  if (req.path === 'history') {
    const n = Math.min(60, s.getLastRow());
    return { list: s.getRange(s.getLastRow() - n + 1, 1, n, 4).getValues().reverse().map(readRow).map(({ rev, ts, who, what }) => ({ rev, ts, who, what })) };
  }
  if (req.path === 'restore') {
    if (latest().trip.locked) throw new OpError('locked');
    const row = s.getRange(1, 1, s.getLastRow(), s.getLastColumn()).getValues().find((r) => r[0] === Number(req.rev));
    if (!row) throw new OpError('gone');
    const old = readRow(row);
    return { ...save({ ...old.trip(), locked: false }, req.who, { act: 'restore', ts: old.ts }), role };
  }
  throw new OpError('bad_request');
}
