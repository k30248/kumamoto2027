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
