// Trip rules shared by the server and the browser. Pure functions, no I/O.
export const KINDS = ['flight', 'car', 'move', 'food', 'sight', 'shop', 'stay', 'other'];
export const STATUSES = ['todo', 'done', 'na'];
export const LANGS = ['zh', 'en', 'ja'];

export class OpError extends Error {
  constructor(code, extra) { super(code); this.code = code; this.extra = extra; }
}

const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const time = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v || '') ? v : '');
const id = (v) => (/^[\w-]{1,40}$/.test(v || '') ? v : '');

export function safeUrl(v) {
  let s = str(v, 1000);
  if (!s) return '';
  if (!/^[a-z][a-z\d+.-]*:/i.test(s)) s = 'https://' + s;
  // Apps Script has no URL class, so this is checked by pattern.
  if (!/^https?:\/\/[^\s/?#@\\]+([/?#]\S*)?$/i.test(s)) return '';
  return /^https?:\/\/[^/?#]+$/i.test(s) ? s + '/' : s;
}

export function mapUrl(v) {
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) return safeUrl(v);
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(v);
}

const text3 = (t, max) => {
  const o = {};
  for (const l of LANGS) { const s = str(t?.[l], max); if (s) o[l] = s; }
  return o;
};

export function cleanItem(x) {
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

export function cleanTrip(t) {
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
export function applyOp(input, op, role) {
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
export function staysOn(trip, i) {
  const all = [];
  trip.days.slice(0, i + 1).forEach((d, j) => {
    for (const x of d.items) if (x.kind === 'stay' && j + x.nights > i) all.push(x);
  });
  const chosen = all.filter((x) => x.chosen);
  return { chosen, options: all.filter((x) => !x.chosen) };
}

/** A hotel nobody picked, once another one that night has been picked. */
export const isDropped = (day, x) =>
  x.kind === 'stay' && !x.chosen && day.items.some((y) => y.kind === 'stay' && y.chosen);
