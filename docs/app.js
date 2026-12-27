import { KINDS, STATUSES, staysOn, isDropped, mapUrl, safeUrl } from './core.js';
import { ICONS } from './icons.js';
import { words, hasWord, WEEK } from './i18n.js';
import { call, setToken, demo } from './net.js';

const store = {
  get(k) { try { return localStorage.getItem('trip.' + k) || ''; } catch { return ''; } },
  set(k, v) { try { v ? localStorage.setItem('trip.' + k, v) : localStorage.removeItem('trip.' + k); } catch { /* private mode */ } },
};
const app = document.getElementById('app');
const S = { trip: null, rev: 0, role: '', screen: 'loading', offline: false, filter: 'all', nav: { v: 'home' }, form: null, dirty: false, extra: {} };
S.lang = ['zh', 'ja', 'en'].includes(store.get('lang')) ? store.get('lang') : 'zh';
S.size = store.get('size') || '0';
let t = words(S.lang);

/* ---------- small helpers ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const tx = (o) => (o && (o[S.lang] || o.zh)) || '';
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parts = (date) => { const [y, m, d] = date.split('-').map(Number); return { m, d, w: WEEK[S.lang][new Date(y, m - 1, d).getDay()] }; };
const dateText = (date) => { const p = parts(date); return S.lang === 'en' ? `${p.w} ${p.m}/${p.d}` : `${p.m}月${p.d}日（${p.w}）`; };
const timeText = (x) => (x.time ? x.time + (x.end ? ' – ' + x.end : '') : '');
const stamp = (ts) => { const d = new Date(ts); return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const owner = () => S.role === 'organiser';
const canEdit = () => S.trip && owner() && !S.trip.locked && !S.offline;
const find = (id) => { for (const day of S.trip.days) { const item = day.items.find((x) => x.id === id); if (item) return { day, item }; } };
const pending = (day) => {
  const undecided = day.items.some((x) => x.kind === 'stay') && !day.items.some((x) => x.kind === 'stay' && x.chosen);
  return day.items.filter((x) => x.status === 'todo' && x.kind !== 'stay').length
    + (undecided ? 1 : day.items.filter((x) => x.chosen && x.status === 'todo').length);
};
const allPending = () => S.trip.days.reduce((n, d) => n + pending(d), 0);
const todayIndex = () => S.trip.days.findIndex((d) => d.date === ymd(new Date()));

const ic = (n) => `<svg viewBox="0 0 256 256" aria-hidden="true">${ICONS[n]}</svg>`;
const btn = (act, label, { icon, cls = '', arg = '' } = {}) =>
  `<button type="button" class="btn ${cls}" data-act="${act}" data-arg="${esc(arg)}">${icon ? ic(icon) : ''}${esc(label)}</button>`;
const link = (href, label, icon, cls = '') =>
  `<a class="btn ${cls}" href="${esc(href)}"${href.startsWith('tel:') ? '' : ' target="_blank" rel="noopener noreferrer"'}>${ic(icon)}${esc(label)}</a>`;
const pill = (href, label, icon, cls = '') => link(href, label, icon, 'pill ' + cls);
const badge = (k) => `<span class="ico k-${k}">${ic(k)}</span>`;
const tag = (x) => (x.status === 'na' ? '' : `<span class="tag ${x.status}-t">${t(x.status)}</span>`);

// A photo and a map position travel with an item as two specially named links,
// so the Google script did not have to change to carry them.
const PHOTO = '[photo]', GEO = '[geo]', VIA = '[via]', SHORT = '[short]', BOOK = '[book]'; // via: a point the road must pass, such as a ferry
const special = (l) => [PHOTO, GEO, VIA, SHORT, BOOK].includes(l.label?.zh);
const latLng = (url) => { const m = /[?&]q=(-?[\d.]+),(-?[\d.]+)/.exec(url); return m && { lat: +m[1], lng: +m[2] }; };
const viasOf = (d) => d.items.flatMap((x) => x.links.filter((l) => l.label?.zh === VIA).map((l) => latLng(l.url)).filter(Boolean));
const webLinks = (x) => x.links.filter((l) => !special(l));
const photoOf = (x) => x.links.filter((l) => l.label?.zh === PHOTO).pop(); // the newest wins
// Head count and hotel rooms: { n: 'people', r: [{ who, type, num }] }, kept after the # of a link in the same way.
function bookOf(x) {
  try { return JSON.parse(decodeURIComponent(x.links.filter((l) => l.label?.zh === BOOK).pop().url.split('#')[1])); } catch { return {}; }
}
function bookLink({ n = '', r = [] }) {
  const cut = (v, max) => String(v ?? '').trim().slice(0, max);
  const rooms = r.slice(0, 5).map((o) => ({ who: cut(o?.who, 50), type: cut(o?.type, 30), num: cut(o?.num, 30) }));
  while (rooms.length && !Object.values(rooms.at(-1)).some(Boolean)) rooms.pop();
  if (!cut(n, 30) && !rooms.length) return [];
  return [{ url: 'https://www.google.com/maps#' + JSON.stringify({ n: cut(n, 30), r: rooms }).replace(/[%#\s]/g, encodeURIComponent), label: { zh: BOOK } }];
}
const roomsOf = (x) => { const r = bookOf(x).r || []; return Array.from({ length: Math.max(3, r.length) }, (_, i) => r[i] || {}); };
function geoOf(x) {
  const g = x.links.find((l) => l.label?.zh === GEO);
  const m = g ? /[?&]q=(-?[\d.]+),(-?[\d.]+)/.exec(g.url) : /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(x.map);
  return m && { lat: +m[1], lng: +m[2], rough: g?.label.en === 'rough' };
}
const img = (url, alt = '', eager) => `<img src="${esc(url)}" alt="${esc(alt)}"${/^https:\/\/upload\.wikimedia\.org\//.test(url) ? ' crossorigin="anonymous"' : ''} ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
function credit(p) {
  if (!p?.label.en) return '';
  const f = /\/thumb\/.\/..\/([^/]+)\//.exec(p.url);
  return `<p class="credit">${f ? `<a href="https://commons.wikimedia.org/wiki/File:${esc(f[1])}" target="_blank" rel="noopener noreferrer">${esc(t('photoBy', p.label.en))}</a>` : esc(t('photoFrom', p.label.en))}</p>`;
}
const dayPhoto = (d) => { const has = d.items.filter(photoOf), best = has.find((x) => x.kind === 'sight') || has.find((x) => x.kind !== 'stay') || has[0]; return best && photoOf(best); };
// Google Maps, embedded. Names come first: given coordinates, Google labels the stop after whatever is next door.
const spot = (x) => { if (x.map && !/^https?:/i.test(x.map)) return x.map; const g = geoOf(x); return g ? `${g.lat},${g.lng}` : ''; };
const HL = { zh: 'zh-TW', ja: 'ja', en: 'en' };
const frame = (query, title) => `<iframe src="${esc(`https://www.google.com/maps?${query}&hl=${HL[S.lang]}&output=embed`)}" title="${esc(title)}" loading="lazy" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
const placeMap = (x) => frame(`q=${encodeURIComponent(x.map || spot(x))}&z=15`, tx(x.title));
const blank = (d) => `<span class="road-art">${ic(d?.items.some((x) => x.kind === 'flight') ? 'flight' : 'move')}</span>`;
const plate = (date) => { const p = parts(date); return `<span class="date">${p.m}/${p.d}<small>${p.w}</small></span>`; };
// What a stop is, in words and in its own colour. The same colour marks its icon everywhere.
const cat = (k) => `<span class="cat">${t('c_' + k)}</span>`;
/** A big photo card. */
function photoCard(x, day) {
  return `<button type="button" class="card c-${x.kind}" data-act="item" data-arg="${x.id}">${img(photoOf(x).url)}<span class="shade">${plate(day.date)}<span class="kind">${ic(x.kind)}${t('c_' + x.kind)}</span><span class="on"><span class="big">${esc(tx(x.title))}</span></span></span></button>`;
}

/* ---------- pages ---------- */
function rowOf(x, { day, number } = {}) {
  const time = timeText(x);
  return `<button type="button" class="row" data-act="item" data-arg="${x.id}">${badge(x.kind)}<span>
    ${day || time ? `<span class="t">${day ? esc(dateText(day.date)) + ' ' : ''}<span class="nw">${esc(time)}</span></span>` : ''}
    <span class="n">${esc(tx(x.title))}</span>
    ${number && x.resv ? `<span class="num">${esc(x.resv)}</span>` : ''}${tag(x)}</span><span class="go">${ic('go')}</span></button>`;
}

// The day at a glance, in the corner of its card: a word or two per stop ("zh|ja|en"), no times, hotels or drives.
function short(x) {
  const [zh, ja, en] = (x.links.find((l) => l.label?.zh === SHORT)?.label.en || '').split('|');
  return zh ? tx({ zh, ja, en }) : tx(x.title);
}
function mini(d) {
  const all = d.items.filter((x) => x.kind !== 'stay' && x.kind !== 'move').map(short), rows = all.length > 5 ? all.slice(0, 4) : all;
  if (!all.length) return '';
  return `<span class="glance">${rows.map((x) => `<span>${esc(x)}</span>`).join('')}${all.length > rows.length ? `<span>+${all.length - rows.length}</span>` : ''}</span>`;
}

function home() {
  const T = S.trip, now = todayIndex(), n = allPending();
  const left = Math.round((new Date(T.days[0].date + 'T00:00') - new Date(ymd(new Date()) + 'T00:00')) / 864e5);
  const when = left > 0 ? t('daysLeft', left) : now >= 0 ? `${t('today')} ${t('dayN', now + 1)}` : t('ended');
  const hero = T.days.slice(Math.max(0, now)).concat(T.days).map(dayPhoto).find(Boolean);
  return `<section class="hero tall">${hero ? img(hero.url, '', true) : ''}<div class="shade"><div class="on"><h1>${esc(tx(T.title))}</h1>
      <p>${esc(dateText(T.days[0].date))} – ${esc(dateText(T.days[T.days.length - 1].date))}</p><p class="count">${esc(when)}</p></div></div></section>
    ${T.locked ? `<p class="state ok">${ic('lock')}${t('locked')}</p>` : canEdit() && n ? `<button type="button" class="todo" data-act="todo"><span>${t('pendingN', n)}</span><span>${t('see')}</span></button>` : `<p class="state">${ic('edit')}${t(owner() ? 'planning' : 'planningView')}</p>`}
    <ol class="days">${T.days.map((d, i) => {
      const st = staysOn(T, i), p = dayPhoto(d);
      const hotel = st.chosen.length ? st.chosen.map((x) => tx(x.title)).join('、') : st.options.length ? t('undecided') : '';
      return `<li><button type="button" class="card${i === now ? ' now' : ''}" data-act="day" data-arg="${i}">${p ? img(p.url) : blank(d)}<span class="shade">${plate(d.date)}${mini(d)}
        <span class="on"><span class="big">${esc(tx(d.to))}</span>${hotel ? `<span class="sub">${ic('stay')}${esc(hotel)}</span>` : ''}</span></span></button></li>`;
    }).join('')}</ol>`;
}

// One stop on a day's timeline: its icon on the line, then time, kind and name, with a small picture on the right.
function stopRow(x) {
  const p = photoOf(x), time = timeText(x);
  return `<button type="button" class="row stop c-${x.kind}" data-act="item" data-arg="${x.id}"><span class="rail">${badge(x.kind)}</span>
    <span><span class="top-line">${time ? `<b class="nw">${esc(time)}</b>` : ''}${cat(x.kind)}</span><span class="n">${esc(tx(x.title))}</span>${tag(x)}</span>${p ? `<span class="thumb">${img(p.url)}</span>` : `<span class="go">${ic('go')}</span>`}</button>`;
}
function dayPage() {
  const T = S.trip, i = S.nav.d, d = T.days[i], st = staysOn(T, i), p = dayPhoto(d);
  const plans = d.items.filter((x) => x.kind !== 'stay');
  const same = !tx(d.from) || tx(d.from) === tx(d.to);
  return `<section class="hero">${p ? img(p.url, '', true) : blank(d)}<div class="shade"><div class="on"><p>${esc(dateText(d.date))}</p><h1>${esc(tx(d.to))}</h1>
      ${same && !d.km ? '' : `<p>${same ? '' : esc(t('fromPlace', tx(d.from)))} ${d.km ? `<b>${esc(d.km)}</b>` : ''}</p>`}</div></div></section>
    <nav class="strip" aria-label="${t('daily')}" style="grid-template-columns:repeat(${Math.min(7, T.days.length)},1fr)">${T.days.map((x, k) => { const q = parts(x.date); return `<button type="button" data-act="day" data-arg="${k}"${k === i ? ' aria-current="date"' : ''} aria-label="${esc(dateText(x.date))}">${q.d}<small>${q.w}</small></button>`; }).join('')}</nav>
    <div class="plan">${plans.map(stopRow).join('') || `<p class="center">${t('nothing')}</p>`}</div>
    ${canEdit() ? `<div class="stack">${btn('add', t('addItem'), { icon: 'plus', arg: d.id })}</div>` : ''}
    ${st.chosen.length || st.options.length ? `<h2 class="sec">${t('tonight')}</h2>${stays(st)}` : ''}
    <div class="stack"><div class="pair">
      ${i > 0 ? btn('day', t('prevDay'), { icon: 'back', arg: i - 1 }) : '<span></span>'}
      ${i < T.days.length - 1 ? btn('day', t('nextDay'), { cls: 'main', arg: i + 1 }) : ''}</div>
      ${canEdit() ? btn('editday', t('editDay'), { icon: 'edit', arg: i }) : ''}</div>`;
}

const everything = () => S.trip.days.flatMap((day) => day.items.map((x) => ({ day, x })));
function sightsPage() {
  const all = everything(), sets = { sight: all.filter(({ x }) => x.kind === 'sight' || x.kind === 'shop'), food: all.filter(({ x }) => x.kind === 'food') };
  const on = S.see === 'food' ? 'food' : 'sight', name = { sight: t('sights'), food: t('g_food') };
  return `<div class="page"><h1 class="title">${name[on]}</h1>
    <div class="kinds" role="group">${Object.keys(sets).map((k) => `<button type="button" class="c-${k}" data-act="see" data-arg="${k}" aria-pressed="${on === k}">${ic(k)}<span>${name[k]}</span></button>`).join('')}</div>
    <div class="plan">${sets[on].map(({ day, x }) => (photoOf(x) ? photoCard(x, day) : rowOf(x, { day }))).join('') || `<p class="center">${t('nothing')}</p>`}</div></div>`;
}

function hotelCard(x, { choice } = {}) {
  const p = photoOf(x), map = mapUrl(x.map), web = webLinks(x)[0];
  return `<article class="hotel">${p || spot(x) ? `<div class="pics">${p ? `<button type="button" class="pic" data-act="item" data-arg="${x.id}" aria-label="${esc(tx(x.title))}">${img(p.url)}</button>` : ''}${spot(x) ? `<div class="pic">${placeMap(x)}</div>` : ''}</div>` : ''}
    <button type="button" class="name" data-act="item" data-arg="${x.id}"><h3>${esc(tx(x.title))}</h3>${ic('go')}</button>${x.title.ja && x.title.ja !== tx(x.title) ? `<p lang="ja">${esc(x.title.ja)}</p>` : ''}${x.resv ? `<p class="num">${esc(x.resv)}</p>` : ''}${x.status === 'done' ? tag(x) : ''}
    <div class="pills">${map ? pill(map, t('maptab'), 'map') : ''}${web ? pill(web.url, t('website'), 'web') : ''}${choice && canEdit() ? btn('choose', t('pickThis'), { arg: x.id, cls: 'pill main', icon: 'ok' }) : ''}</div></article>`;
}
function hotelsPage() {
  const T = S.trip;
  return `<div class="page"><h1 class="title">${t('hotels')}</h1>${T.days.map((d) => {
    const all = d.items.filter((x) => x.kind === 'stay'); if (!all.length) return '';
    const chosen = all.filter((x) => x.chosen), rest = all.filter((x) => !x.chosen);
    return `<section class="night"><header>${plate(d.date)}<div><h2>${esc(tx(d.to))}</h2><p>${t('nightsN', (chosen[0] || all[0]).nights)}</p></div></header>
      ${chosen.length ? chosen.map((x) => hotelCard(x)).join('') : `<p class="options">${t('pickHotel', rest.length)}</p>${rest.map((x) => hotelCard(x, { choice: true })).join('')}`}
      ${chosen.length && rest.length && !T.locked ? `<details><summary>${t('others')}</summary>${rest.map((x) => hotelCard(x, { choice: true })).join('')}</details>` : ''}</section>`;
  }).join('')}</div>`;
}

/** The places to drive between on day i, starting from last night's hotel. */
function stopsOn(i) {
  const T = S.trip, d = T.days[i], out = [];
  const plans = d.items.filter((x) => x.kind !== 'stay' && x.kind !== 'flight' && spot(x));
  const real = plans.filter((x) => x.kind !== 'move' || photoOf(x));
  if (i > 0) out.push(...staysOn(T, i - 1).chosen.slice(0, 1));
  out.push(...(real.length ? real : plans), ...staysOn(T, i).chosen.slice(0, 1));
  return out.filter((x, k) => spot(x) && (!k || (spot(x) !== spot(out[k - 1]) && x.map !== out[k - 1].map)));
}
/** One stop for each night, for the whole-trip map. */
const wholeTrip = () => S.trip.days.map((d, i) => { const st = staysOn(S.trip, i); return st.chosen[0] || st.options[0]; }).filter((x, i, a) => x && spot(x) && x !== a[i - 1]);
const letter = (n) => String.fromCharCode(65 + n);

function mapStops() {
  const k = S.mapDay ?? -1, stops = k < 0 ? wholeTrip() : stopsOn(k), days = S.trip.days, path = [];
  const dayAt = (x) => days.findIndex((d) => d.items.includes(x));
  stops.forEach((x, n) => {
    if (n && k < 0) for (let d = dayAt(stops[n - 1]) + 1; d <= dayAt(x); d++) path.push(...viasOf(days[d]));
    if (n === 1 && k >= 0) path.push(...viasOf(days[k]));
    const g = geoOf(x); if (g) path.push(g);
  });
  return { stops, path };
}
const roads = {};
async function findRoad(path, detail) {
  if (path.length < 2) return [];
  const at = path.map((g) => `${g.lng},${g.lat}`).join(';'), key = detail + at;
  if (roads[key]) return roads[key];
  let line = store.get('road.' + key);
  if (!line) {
    try {
      const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${at}?overview=${detail}&geometries=polyline`, { signal: AbortSignal.timeout?.(5000) });
      line = (await r.json()).routes[0].geometry; store.set('road.' + key, line);
    } catch { return path; } // no signal: straight lines between the stops
  }
  const out = []; let i = 0, lat = 0, lng = 0;
  const next = () => { let b, sh = 0, v = 0; do { b = line.charCodeAt(i++) - 63; v |= (b & 31) << sh; sh += 5; } while (b >= 32); return v & 1 ? ~(v >> 1) : v >> 1; };
  while (i < line.length) { lat += next(); lng += next(); out.push({ lat: lat / 1e5, lng: lng / 1e5 }); }
  return (roads[key] = out);
}
/* One interactive map, kept between visits to the tab. The road and the letters are part of it, so they move with it. */
let mapper = null;
function openMapper() {
  return (mapper ||= (async () => {
    const [gl, { mapStyle }] = await Promise.all([import('./vendor/maplibre.js'), import('./mapstyle.js')]);
    document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'vendor/maplibre.css' }));
    gl.setWorkerUrl(new URL('vendor/maplibre-worker.js', document.baseURI).href);
    const el = Object.assign(document.createElement('div'), { className: 'canvas' });
    const style = (lang) => { const s = mapStyle(lang); s.sources.trip = { type: 'geojson', data: line([]) }; return s; };
    const map = new gl.Map({ container: el, style: style(S.lang), center: [130.3, 33], zoom: 7, minZoom: 5, maxZoom: 18, attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, fadeDuration: 150 });
    map.touchZoomRotate.disableRotation(); map.keyboard.disableRotation();
    map.addControl(new gl.AttributionControl({ compact: true, customAttribution: 'OSRM' }), 'bottom-left');
    const M = { gl, map, el, style, lang: S.lang, pins: [], marks: [], road: [], sign: '' };
    M.put = () => map.getSource('trip')?.setData(line(M.road));
    map.on('style.load', M.put); map.on('zoom', () => letters(M));
    map.on('sourcedata', (e) => { if (e.sourceId === 'osm' && e.sourceDataType === 'metadata') M.fed = true; });
    map.on('error', () => { if (!M.fed && !S.noMap ) setTimeout(() => { if (!M.fed && !S.noMap) { S.noMap = true; showMap(); } }, 4000); });
    return M;
  })().catch((e) => { mapper = null; throw e; }));
}
const line = (road) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: road.map((g) => [g.lng, g.lat]) } });
const around = (M, pts) => pts.reduce((b, g) => b.extend([g.lng, g.lat]), new M.gl.LngLatBounds());
function letters(M) { // stops too close to tell apart share one label; tapping it zooms in until they part
  const groups = [];
  for (const p of M.pins) {
    const at = M.map.project([p.g.lng, p.g.lat]), near = groups.find((m) => Math.hypot(m.at.x - at.x, m.at.y - at.y) < 34);
    if (near) near.l.push(p); else groups.push({ at, l: [p] });
  }
  const sign = groups.map((m) => m.l.map((p) => p.x.id).join()).join('/'); if (sign === M.sign) return;
  M.sign = sign; M.marks.forEach((m) => m.remove());
  M.marks = groups.map(({ l }) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'letter', textContent: l.map((p) => letter(p.n)).join(' ') });
    b.setAttribute('aria-label', l.map((p) => `${letter(p.n)} ${tx(p.x.title)}`).join('、'));
    b.onclick = () => {
      const apart = l.some((p) => Math.abs(p.g.lat - l[0].g.lat) + Math.abs(p.g.lng - l[0].g.lng) > 2e-4);
      if (l.length > 1 && apart) M.map.fitBounds(around(M, l.map((p) => p.g)), { padding: 70, maxZoom: 17 }); else ACT.item(l[0].x.id);
    };
    const mid = (k) => l.reduce((a, p) => a + p.g[k], 0) / l.length;
    return new M.gl.Marker({ element: b }).setLngLat([mid('lng'), mid('lat')]).addTo(M.map);
  });
}
async function showMap() {
  const hole = document.getElementById('gmap'); if (!hole?.querySelector('.zoom')) return;
  const day = S.mapDay, { stops, path } = mapStops(), here = () => hole.isConnected && day === S.mapDay;
  let M; try { M = await openMapper(); if (S.noMap) throw 0; } catch { // a phone that cannot draw the map gets Google's own
    if (here()) { const at = stops.map(spot).map(encodeURIComponent); hole.innerHTML = frame(at.length > 1 ? `saddr=${at[0]}&daddr=${at.slice(1).join('+to:')}&dirflg=d` : `q=${at[0]}`, t('maptab')); }
    return;
  }
  if (!here()) return;
  hole.prepend(M.el); M.map.resize();
  const key = `${day}/${path.map((g) => g.lat + ',' + g.lng).join()}`, moved = key !== M.key;
  M.pins = stops.map((x, n) => ({ x, n, g: geoOf(x) })).filter((p) => p.g); M.sign = '';
  if (M.lang !== S.lang) { M.lang = S.lang; M.map.setStyle(M.style(S.lang), { diff: false }); M.key = ''; }
  M.fit = (animate) => { const pts = [...M.pins.map((p) => p.g), ...M.road]; if (pts.length) M.map.fitBounds(around(M, pts), { padding: { top: 44, bottom: 56, left: 44, right: 44 }, maxZoom: 15, animate, duration: 700 }); };
  if (moved) { M.road = []; M.put(); M.fit(false); }
  letters(M);
  const road = await findRoad(path, (day ?? -1) < 0 ? 'simplified' : 'full'); if (!here()) return;
  M.road = road; M.key = key;
  M.put();
  if (moved) M.fit(true);
}

function mapPage() {
  const k = S.mapDay ?? -1, stops = k < 0 ? wholeTrip() : stopsOn(k), at = stops.map(spot).map(encodeURIComponent);
  const open = at.length > 1 ? `https://www.google.com/maps/dir/?api=1&origin=${at[0]}&destination=${at[at.length - 1]}${at.length > 2 ? `&waypoints=${at.slice(1, -1).join('%7C')}` : ''}&travelmode=driving` : at.length ? `https://www.google.com/maps/search/?api=1&query=${at[0]}` : '';
  return `<div class="mapwrap"><div class="chips" role="group">${[-1, ...S.trip.days.keys()].map((n) => `<button type="button" data-act="mapday" data-arg="${n}" aria-pressed="${k === n}">${n < 0 ? t('wholeTrip') : esc(`${parts(S.trip.days[n].date).m}/${parts(S.trip.days[n].date).d}`)}</button>`).join('')}</div>
    <div class="gmap" id="gmap">${at.length ? `<div class="zoom"><button type="button" data-act="zoom" data-arg="1" aria-label="${t('zoomIn')}">${ic('plus')}</button><button type="button" data-act="zoom" data-arg="-1" aria-label="${t('zoomOut')}">${ic('minus')}</button><button type="button" data-act="zoom" data-arg="0" aria-label="${t('all')}">${ic('fit')}</button></div>` : `<p class="center">${t('nothing')}</p>`}</div>
    <ol class="stops">${open ? `<li>${pill(open, t('openGoogle'), 'route', 'main')}</li>` : ''}${stops.map((x, n) => `<li><button type="button" data-act="item" data-arg="${x.id}"><span class="pic">${photoOf(x) ? img(photoOf(x).url) : badge(x.kind)}<b class="letter">${letter(n)}</b></span><span>${esc(tx(x.title))}</span></button></li>`).join('')}</ol></div>`;
}

function stays({ chosen, options }) {
  const opt = (x) => `<div class="opt">${stopRow(x)}${canEdit() ? btn('choose', t('pickThis'), { arg: x.id, cls: 'pill', icon: 'ok' }) : ''}</div>`;
  if (!chosen.length) return `<div class="options"><p>${t('pickHotel', options.length)}</p>${options.map(opt).join('')}</div>`;
  return chosen.map((x) => stopRow(x)).join('')
    + (options.length && !S.trip.locked ? `<details><summary>${t('others')}</summary>${options.map(opt).join('')}</details>` : '');
}

function bookings() {
  const T = S.trip, only = S.filter === 'todo' && canEdit();
  const rows = T.days.flatMap((day) => day.items.map((x) => ({ day, x })))
    .filter(({ day, x }) => !isDropped(day, x) && (only ? x.status === 'todo' : x.status !== 'na' || x.resv));
  const groups = ['flight', 'stay', 'car', 'food', 'other'];
  const of = (x) => (groups.includes(x.kind) ? x.kind : 'other');
  return `<div class="page"><h1 class="title">${t('bookings')}</h1>
    ${!canEdit() ? '' : `<div class="seg">${['all', 'todo'].map((f) => `<button type="button" data-act="filter" data-arg="${f}" aria-pressed="${S.filter === f}">${t(f === 'all' ? 'all' : 'onlyTodo')}</button>`).join('')}</div>`}
    ${groups.map((g) => { const r = rows.filter(({ x }) => of(x) === g); return r.length ? `<h2 class="sec">${badge(g)}${t('g_' + g)}</h2>${r.map(({ day, x }) => rowOf(x, { day, number: true })).join('')}` : ''; }).join('')}
    ${rows.length ? '' : `<p class="center state ok">${ic('ok')}${t('allDone')}</p>`}</div>`;
}

const fact = (k, v) => (v ? `<div><dt>${t(k)}</dt><dd>${esc(v)}</dd></div>` : '');
const dash = '<span class="none">–</span>'; // a spot still waiting to be filled in
const spotFor = (k, v) => `<div><dt>${t(k)}</dt><dd>${v ? esc(v) : dash}</dd></div>`;
const phoneFact = (v) => { const n = v.replace(/[^\d+]/g, ''); return `<div><dt>${t('phone')}</dt><dd>${n ? `<a href="tel:${n}">${esc(v)}</a>` : dash}</dd></div>`; };
function itemPage() {
  const at = find(S.nav.id);
  if (!at) return `${backBtn()}<p class="center">${t('e_gone')}</p>`;
  const { day, item: x } = at, map = mapUrl(x.map);
  const tel = x.phone.replace(/[^\d+]/g, '');
  const books = x.status !== 'na' || x.resv;
  const ph = photoOf(x);
  return `${ph ? `<section class="hero">${img(ph.url, tx(x.title), true)}</section>` : backBtn()}<article class="item c-${x.kind}"><p class="kindline">${badge(x.kind)}${cat(x.kind)}</p><p class="when">${esc(dateText(day.date))} ${esc(timeText(x))}</p><h1>${esc(tx(x.title))}</h1>${tag(x)}
    <div class="pills">${map ? pill(map, t('openMap'), 'map', 'main') : ''}${tel ? pill('tel:' + tel, t('call'), 'call') : ''}
      ${webLinks(x).map((l) => pill(l.url, tx(l.label) || t('website'), 'web')).join('')}
      ${x.kind === 'stay' && canEdit() ? (x.chosen ? (day.items.filter((y) => y.kind === 'stay').length > 1 ? btn('unchoose', t('unpick'), { arg: x.id, cls: 'pill' }) : '') : btn('choose', t('pickThis'), { arg: x.id, cls: 'pill', icon: 'ok' })) : ''}</div>
    ${(!ph || x.kind === 'stay') && spot(x) ? `<div class="gmap small">${placeMap(x)}</div>` : ''}
    <dl class="facts">
      ${books ? `<div class="big"><div><dt>${t('resv')}</dt><dd>${x.resv ? `<b>${esc(x.resv)}</b>` : dash}</dd></div>${x.resv ? `<button type="button" class="mini" data-act="copy" data-arg="${esc(x.resv)}">${t('copy')}</button>` : ''}</div>
      <div class="two">${spotFor('resvName', x.resvName)}${spotFor('people', bookOf(x).n)}</div><div class="two tel">${phoneFact(x.phone)}${spotFor('resvPhoto', '')}</div>` : fact('resvName', x.resvName) + (x.phone ? phoneFact(x.phone) : '')}
      ${x.kind === 'stay' ? `<div><table class="rooms"><thead><tr><th>${t('rooms')}</th><th>${t('r_who')}</th><th>${t('r_type')}</th><th>${t('r_num')}</th></tr></thead><tbody>${roomsOf(x).map((r, i) => `<tr><th>${i + 1}</th>${['who', 'type', 'num'].map((k) => `<td>${r[k] ? esc(r[k]) : dash}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''}
      ${x.title.ja && S.lang !== 'ja' ? `<div><dt>${t('jaName')}</dt><dd lang="ja">${esc(x.title.ja)}</dd></div>` : ''}
      ${fact('note', x.note)}</dl>${credit(ph)}
    ${canEdit() ? btn('edit', t('editThis'), { icon: 'edit', arg: x.id }) : ''}</article>`;
}
const backBtn = () => `<button type="button" class="backbtn" data-act="back">${ic('back')}${t('back')}</button>`;

/* ---------- forms ---------- */
const field = (name, label, value, o = {}) => `<label class="field"><span>${t(label)}</span>${o.help ? `<small>${t(o.help)}</small>` : ''}
  ${o.area ? `<textarea name="${name}" rows="3" maxlength="2000">${esc(value)}</textarea>` : `<input name="${name}" type="${o.type || 'text'}" value="${esc(value)}" maxlength="${o.max || 200}" ${o.attrs || ''}>`}</label>`;
const saveBar = () => `<div class="savebar"><button type="button" class="btn" data-act="back">${t('cancel')}</button><button class="btn main">${t('save')}</button></div>`;
const linkFields = (l, i) => `<div class="linkset" data-link>${field('url' + i, 'f_link', l.url, { max: 1000, attrs: 'inputmode="url" autocapitalize="off"' })}
  ${i || tx(l.label) ? field('lab' + i, 'f_linkName', tx(l.label)) : ''}</div>`;

function editPage() {
  const f = S.form, x = f.item, isNew = f.isNew;
  return `${backBtn()}<form id="form" novalidate><h1>${t(isNew ? 'addItem' : 'editThis')}</h1><div id="err" role="alert"></div>
    <label class="field"><span>${t('f_kind')}</span><select name="kind">${KINDS.map((k) => `<option value="${k}"${k === x.kind ? ' selected' : ''}>${t('k_' + k)}</option>`).join('')}</select></label>
    ${field('zh', 'f_title', x.title.zh, { attrs: 'required' })}
    <label class="field"><span>${t('f_day')}</span><select name="day">${S.trip.days.map((d) => `<option value="${d.id}"${d.id === f.dayId ? ' selected' : ''}>${esc(dateText(d.date) + ' ' + tx(d.to))}</option>`).join('')}</select></label>
    <div class="pair" data-only="plan">${field('time', 'f_start', x.time, { type: 'time' })}${field('end', 'f_end', x.end, { type: 'time' })}</div>
    <div data-only="stay">${field('nights', 'f_nights', x.nights || 1, { type: 'number', attrs: 'min="1" max="30" inputmode="numeric"' })}</div>
    <fieldset><legend>${t('f_status')}</legend><div class="seg">${STATUSES.map((s) => `<label><input type="radio" name="status" value="${s}"${s === x.status ? ' checked' : ''}>${t(s)}</label>`).join('')}</div></fieldset>
    ${field('resv', 'resv', x.resv, { attrs: 'autocapitalize="characters" autocomplete="off"' })}
    ${field('resvName', 'resvName', x.resvName, { attrs: 'autocomplete="off"' })}
    ${field('people', 'people', bookOf(x).n, { max: 30, attrs: 'autocomplete="off"' })}
    ${field('phone', 'phone', x.phone, { type: 'tel', max: 40, attrs: 'autocomplete="off"' })}
    <div data-only="stay">${roomsOf(x).map((r, i) => `<fieldset class="linkset" data-room><legend>${t('roomN', i + 1)}</legend>${field('who' + i, 'r_who', r.who, { max: 50, attrs: 'autocomplete="off"' })}<div class="pair">${field('type' + i, 'r_type', r.type, { max: 30 })}${field('num' + i, 'r_num', r.num, { max: 30, attrs: 'autocomplete="off"' })}</div></fieldset>`).join('')}</div>
    ${field('map', 'f_map', x.map, { help: 'f_mapHelp', max: 1000 })}
    <div id="links">${(webLinks(x).length ? webLinks(x) : [{ url: '' }]).map(linkFields).join('')}</div>
    <div class="stack" style="margin-top:0">${btn('morelink', t('f_moreLink'), { icon: 'plus' })}</div>
    ${field('photo', 'f_photo', photoOf(x)?.url, { help: 'f_photoHelp', max: 1000, attrs: 'inputmode="url" autocapitalize="off"' })}
    ${field('note', 'note', x.note, { area: true, help: 'f_private' })}
    <details><summary>${t('f_otherNames')}</summary>${field('ja', 'f_ja', x.title.ja)}${field('en', 'f_en', x.title.en)}</details>
    ${isNew ? '' : `<div class="stack"><div class="pair">${btn('up', t('up'))}${btn('down', t('down'))}</div>${btn('del', t('del'), { cls: 'red' })}</div>`}
    ${saveBar()}</form>`;
}
function editDayPage() {
  const d = S.form.day;
  return `${backBtn()}<form id="form" novalidate><h1>${esc(dateText(d.date))} ${t('editDay')}</h1><div id="err" role="alert"></div>
    ${field('from', 'f_from', d.from.zh)}${field('to', 'f_to', d.to.zh)}${field('km', 'f_km', d.km, { max: 20 })}${saveBar()}</form>`;
}
function syncKind() {
  const k = document.querySelector('#form [name=kind]')?.value;
  if (k) for (const e of document.querySelectorAll('[data-only]')) e.hidden = (e.dataset.only === 'stay') !== (k === 'stay');
}

const langs = () => `<div class="seg" role="group" aria-label="${t('language')}">${[['zh', '中文', 'zh-Hant'], ['ja', '日本語', 'ja'], ['en', 'English', 'en']].map(([k, n, l]) => `<button type="button" lang="${l}" data-act="lang" data-arg="${k}" aria-pressed="${S.lang === k}">${n}</button>`).join('')}</div>`;
// A small see-through panel under the menu button; tapping anywhere else closes it.
function menuPop() {
  const row = (act, icon, label) => `<button type="button" class="row" data-act="${act}">${ic(icon)}<span>${label}</span></button>`;
  return `<button type="button" class="away" data-act="menu" tabindex="-1" aria-label="${t('close')}"></button>
    <div class="pop" id="pop" role="dialog" aria-label="${t('menu')}" tabindex="-1">${langs()}
      <div class="seg" role="group" aria-label="${t('textSize')}">${[0, 1, 2].map((n) => `<button type="button" data-act="size" data-arg="${n}" aria-pressed="${S.size === String(n)}">${t('s' + n)}</button>`).join('')}</div>
      ${owner() ? row('invite', 'web', t('inviteCopy')) + row('lock', 'lock', t(S.trip.locked ? 'unlockT' : 'lockT')) + row('history', 'edit', t('history')) + '<p id="inv"></p>' : ''}</div>`;
}
function historyPage() {
  const list = S.extra.history || [];
  return `${backBtn()}<div class="page"><h1>${t('history')}</h1><ol class="log">${list.map((h, i) => `<li><p><b>${esc(t('a_' + h.what.act))}</b> ${esc(h.what.ts ? stamp(h.what.ts) : h.what.name || '')}</p>
    <p class="d">${stamp(h.ts)} ${esc(h.who)}</p>${i && !S.trip.locked ? `<button type="button" class="mini" data-act="restore" data-arg="${h.rev}">${t('restore')}</button>` : ''}</li>`).join('')}</ol></div>`;
}
// Shown only before the itinerary has been put in.
const setupPage = () => `<div class="page center"><h1>${t('setupT')}</h1><form id="setup" class="stack"><div id="err" role="alert"></div>
  <label class="field"><span>${t('setupPaste')}</span><textarea name="trip" rows="8"></textarea></label><button class="btn main">${t('setupGo')}</button></form></div>`;
// Opened with ?update on the editing link: several changes at once, as
// [{"id":"i5","resv":"A1","status":"done","people":"6","rooms":[{"who":"..","type":"..","num":".."}],"addLinks":[{"url":"..."}]}]
const updatePage = () => `<div class="page"><h1 style="margin-top:16px">${t('updateT')}</h1><form id="update"><div id="err" role="alert"></div>
  <label class="field"><span>JSON</span><textarea name="list" rows="8"></textarea></label><button class="btn main">${t('save')}</button></form>
  <ol class="log">${S.trip.days.flatMap((d) => d.items.map((x) => `<li>${esc(x.id)} ${esc(dateText(d.date))} ${esc(x.title.zh)}</li>`)).join('')}</ol></div>`;
async function updateMany(list) {
  const ops = list.map(({ id, addLinks = [], people, rooms, ...change }) => {
    const at = find(id); if (!at) throw { code: 'gone' };
    const had = bookOf(at.item), book = bookLink({ n: people ?? had.n, r: rooms ?? had.r });
    const links = [...book, ...(change.links || at.item.links).filter((l) => l.label?.zh !== BOOK), ...addLinks];
    return { type: 'put', item: { ...at.item, ...change, title: { ...at.item.title, ...change.title }, links } };
  });
  for (const op of ops) await send(op);
}
const gatePage = () => `<div class="page center"><h1>${t('gateT')}</h1><p>${t('gateH')}</p></div>`;

/* ---------- drawing ---------- */
const PAGES = { sights: sightsPage, hotels: hotelsPage, map: mapPage, home, day: dayPage, book: bookings, item: itemPage, edit: editPage, editday: editDayPage, history: historyPage, update: updatePage };
const TABS = [['home', 'overview', 'tDaily'], ['sights', 'sights', 'tSight'], ['hotels', 'hotels', 'tStay'], ['map', 'maptab', 'tMap'], ['book', 'bookings', 'tBook']];
function draw({ top = false } = {}) {
  t = words(S.lang);
  document.documentElement.lang = { zh: 'zh-Hant', ja: 'ja', en: 'en' }[S.lang];
  document.documentElement.dataset.size = S.size;
  const live = S.screen === 'ready', v = S.nav.v, tab = S.nav.v === 'day' || S.nav.tab === 'day' ? 'home' : S.nav.tab || v;
  const editing = v === 'edit' || v === 'editday';
  const body = live ? PAGES[v]() : S.screen === 'setup' ? setupPage() : S.screen === 'gate' ? gatePage()
    : S.screen === 'config' ? `<p class="center">${t('config')}</p>` : S.screen === 'error' ? `<div class="stack center"><p>${t('offline')}</p>${btn('retry', t('retry'))}</div>` : `<p class="center">${t('loading')}</p>`;
  const y = scrollY;
  const over = live && (v === 'home' || v === 'day' || (v === 'item' && find(S.nav.id) && photoOf(find(S.nav.id).item)));
  const head = v === 'map' && live ? '' : `<header class="top${over ? ' over' : ''}">${live && v === 'item' && over ? `<button type="button" class="round" data-act="back" aria-label="${t('back')}">${ic('back')}</button>` : '<span></span>'}
    ${live ? (editing ? '' : `<button type="button" class="round" id="menu" data-act="menu" aria-expanded="${!!S.menu}">${ic('menu')}<span>${t('menu')}</span></button>${S.menu ? menuPop() : ''}`) : langs()}</header>`;
  app.innerHTML = `${head}${demo ? `<p class="bar">${t('demo')}</p>` : ''}${S.offline ? `<p class="bar" role="status">${t('offline')}</p>` : ''}
    <main tabindex="-1" class="v-${live ? v : 'plain'}">${body}</main>${live && !editing ? `<nav class="tabs"><div>${TABS.map(([k, w, i]) => `<button type="button" data-act="tab" data-arg="${k}"${tab === k ? ' aria-current="page"' : ''}>${ic(tab === k ? i + 'On' : i)}${t(w)}</button>`).join('')}</div></nav>` : ''}`;
  if (live) document.title = tx(S.trip.title) || document.title;
  syncKind();
  if (live && v === 'map') showMap();
  if (top) app.querySelector('main').focus({ preventScroll: true });
  scrollTo(0, top ? 0 : y);
}
function toast(msg) {
  document.querySelector('.toast')?.remove();
  const e = Object.assign(document.createElement('div'), { className: 'toast', textContent: msg });
  e.setAttribute('role', 'status'); document.body.append(e);
  setTimeout(() => e.remove(), 2600);
}
function ask(msg, yes, { no = t('cancel'), red = false } = {}) {
  return new Promise((done) => {
    const from = document.activeElement, e = document.createElement('div');
    e.className = 'ask';
    e.innerHTML = `<div role="alertdialog" aria-modal="true" aria-label="${esc(msg)}"><p>${esc(msg)}</p><div class="stack" style="margin-bottom:0"><button type="button" class="btn main ${red ? 'red' : ''}">${esc(yes)}</button><button type="button" class="btn">${esc(no)}</button></div></div>`;
    const [a, b] = e.querySelectorAll('button');
    const end = (r) => { e.remove(); from?.focus?.({ preventScroll: true }); done(r); };
    a.onclick = () => end(true); b.onclick = () => end(false);
    e.onkeydown = (k) => { if (k.key === 'Escape') end(false); if (k.key === 'Tab') { k.preventDefault(); (document.activeElement === a ? b : a).focus(); } };
    document.body.append(e); b.focus();
  });
}
const errText = (e) => t(hasWord('e_' + e.code) ? 'e_' + e.code : 'e_other');
function showErr(e) {
  const box = document.getElementById('err');
  if (!box) return toast(errText(e));
  box.innerHTML = `<p class="err">${esc(errText(e))}</p>`;
  box.scrollIntoView({ block: 'center' });
}

/* ---------- moving between pages (the phone's own back button works too) ---------- */
let depth = 0;
const push = (nav) => { try { history.pushState({ nav, depth: depth + 1 }, ''); depth++; } catch { /* sandboxed */ } };
function go(nav) { S.nav = nav; S.menu = false; push(nav); draw({ top: true }); }
const parent = () => (S.nav.tab === 'day' ? { v: 'day', d: S.nav.d ?? 0 } : { v: S.nav.tab || 'home' });
function back() { if (depth > 0) history.back(); else { S.nav = parent(); draw({ top: true }); } }
let leaving = false;
addEventListener('popstate', async (e) => {
  const next = PAGES[e.state?.nav?.v] ? e.state.nav : { v: 'home' };
  if (S.dirty && !leaving) {
    push(S.nav);
    if (!(await ask(t('leaveAsk'), t('leaveYes'), { no: t('stay') }))) return;
    leaving = true; S.dirty = false; history.back(); return;
  }
  leaving = false; S.dirty = false; S.menu = false;
  depth = e.state?.depth || 0;
  // A finished form is not a page to come back to.
  if (next.v === 'edit' || next.v === 'editday') { if (depth > 0) return history.back(); S.nav = parent(); } else S.nav = next;
  draw({ top: true });
});

/* ---------- data ---------- */
function accept(d) {
  S.rev = d.rev; S.role = d.role; S.offline = false;
  if (d.trip) { S.trip = d.trip; if (!demo) store.set('last', JSON.stringify({ trip: d.trip, rev: d.rev, role: d.role })); }
}
function clampNav() { if (S.nav.v === 'day') S.nav.d = Math.min(S.nav.d, S.trip.days.length - 1); }
let started = false;
function start() {
  started = true;
  const now = todayIndex();
  if (now >= 0) S.nav = { v: 'day', d: now };
  if (location.search === '?update' && canEdit()) S.nav = { v: 'update' };
  try { history.replaceState({ nav: S.nav, depth: 0 }, ''); } catch { /* sandboxed */ }
  draw({ top: true });
}
// The server takes a second or two, so open with the last saved copy meanwhile.
function openSaved() {
  try {
    const c = JSON.parse(store.get('last'));
    if (c?.trip) { Object.assign(S, { trip: c.trip, rev: c.rev, role: c.role, screen: 'ready' }); start(); }
  } catch { /* nothing saved yet */ }
}
async function load() {
  const before = S.rev + S.role + S.offline + S.screen;
  try {
    const d = await call('state', { rev: S.trip ? S.rev : 0 });
    if (d.setup) S.screen = 'setup';
    else { accept(d); S.screen = 'ready'; }
  } catch (e) {
    if (e.code === 'config') S.screen = 'config';
    else if (e.code === 'auth') { S.trip = null; S.screen = 'gate'; store.set('last', ''); }
    else { S.offline = !!S.trip; S.screen = S.trip ? 'ready' : 'error'; }
  }
  if (S.screen === 'ready' && !started) return start();
  if (S.trip) clampNav();
  const busy = ['edit', 'editday'].includes(S.nav.v) && S.screen === 'ready' || app.contains(document.activeElement) && document.activeElement.matches('input,textarea,select') || document.querySelector('.ask');
  if (!busy && before !== S.rev + S.role + S.offline + S.screen) draw();
}
const send = async (op) => accept(await call('op', { op }));
async function quick(op, msg) {
  toast(t('saving'));
  try { await send(op); draw(); toast(msg || t('saved')); } catch (e) { toast(errText(e)); if (e.code !== 'net') load(); }
}

function readItem(form) {
  const g = (n) => form.elements[n]?.value ?? '', old = S.form.item, shown = webLinks(old), links = [];
  form.querySelectorAll('[data-link]').forEach((_, i) => {
    const raw = g('url' + i).trim(); if (!raw) return;
    const url = safeUrl(raw); if (!url || !/^https?:\/\/[^/?#]*\.[^/?#]{2,}/i.test(url)) throw { code: 'bad_url' };
    const was = shown[i]?.label || {}, name = g('lab' + i).trim();
    links.push({ url, label: name === tx(was) ? was : name ? { zh: name } : {} });
  });
  const was = photoOf(old), photo = g('photo').trim();
  if (photo && photo !== was?.url && !safeUrl(photo)) throw { code: 'bad_url' };
  if (photo) links.push(photo === was?.url ? was : { url: safeUrl(photo), label: { zh: PHOTO } });
  const geo = old.links.find((l) => l.label?.zh === GEO);
  const renamed = ['zh', 'ja', 'en'].some((l) => g(l).trim() !== (old.title?.[l] || '')); // a new name needs a new short name
  links.push(...old.links.filter((l) => l.label?.zh === VIA || (l.label?.zh === SHORT && !renamed)));
  links.unshift(...bookLink({ n: g('people'), r: g('kind') === 'stay' ? [...form.querySelectorAll('[data-room]')].map((_, i) => ({ who: g('who' + i), type: g('type' + i), num: g('num' + i) })) : [] }));
  if (geo && g('map').trim() === old.map) links.push(geo); // a changed place no longer matches its pin
  return { ...old, kind: g('kind'), title: { zh: g('zh'), ja: g('ja'), en: g('en') }, time: g('time'), end: g('end'), nights: +g('nights') || 1,
    status: g('status'), resv: g('resv'), resvName: g('resvName'), phone: g('phone'), map: g('map'), note: g('note'), links };
}
async function submit(form, op) {
  const b = form.querySelector('.main'); b.disabled = true; b.textContent = t('saving');
  try {
    await send(op); S.dirty = false; back(); toast(t('saved'));
  } catch (e) {
    b.disabled = false; b.textContent = t('save');
    if (e.code !== 'conflict') return showErr(e);
    if (await ask(t('conflict'), t('conflictMine'), { no: t('conflictTheirs') })) return submit(form, { ...op, force: true });
    S.dirty = false; await load(); back();
  }
}
async function copyText(s) {
  try { await navigator.clipboard.writeText(s); return true; } catch {
    const a = Object.assign(document.createElement('textarea'), { value: s }); document.body.append(a); a.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* blocked */ } a.remove(); return ok;
  }
}
function openForm(nav, form) { S.form = form; S.dirty = false; go(nav); }
const inviteUrl = (k) => location.origin + location.pathname + '#' + k;

/* ---------- actions ---------- */
const ACT = {
  lang(a) {
    if (a === S.lang) return;
    // Keep what someone has typed when they switch language in a form.
    const form = document.getElementById('form'), kept = form && [...form.elements].filter((e) => e.name).map((e) => [e.name, e.type === 'radio' ? e.value : null, e.type === 'radio' ? e.checked : e.value]);
    const extra = form ? form.querySelectorAll('[data-link]').length : 0;
    S.lang = a; store.set('lang', a); draw();
    if (kept) {
      const f = document.getElementById('form');
      while (f.querySelectorAll('[data-link]').length < extra) ACT.morelink();
      for (const [n, r, v] of kept) { const e = r ? f.querySelector(`[name="${n}"][value="${r}"]`) : f.elements[n]; if (e) r ? (e.checked = v) : (e.value = v); }
      syncKind();
    }
  },
  size(a) { S.size = a; store.set('size', a); draw(); },
  menu() {
    S.menu = !S.menu; draw();
    document.getElementById(S.menu ? 'pop' : 'menu')?.focus({ preventScroll: true });
    // iPhones only allow copying right after a tap, so have the link ready beforehand.
    if (S.menu && owner()) call('invite').then((r) => { S.extra.invite = r.invite; }, () => {});
  },
  tab(a) {
    if (a === 'book') S.filter = 'all';
    go({ v: a });
  },
  day(a) { go({ v: 'day', d: +a }); },
  async zoom(a) { const M = await openMapper().catch(() => null); if (!M) return; if (+a) M.map.zoomTo(M.map.getZoom() + +a); else M.fit(true); },
  mapday(a) { S.mapDay = +a; draw(); },
  todo() { S.filter = 'todo'; go({ v: 'book' }); },
  filter(a) { S.filter = a; draw(); },
  see(a) { S.see = a; draw(); scrollTo(0, 0); },
  item(a) { go({ v: 'item', id: a, d: S.nav.d, tab: S.nav.tab || S.nav.v }); },
  back() { if (S.dirty && depth === 0) { S.dirty = false; } back(); },
  retry() { S.screen = 'loading'; draw(); load(); },
  async copy(a) { toast(t((await copyText(a)) ? 'copied' : 'e_other')); },
  add(a) {
    const id = 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    openForm({ v: 'edit', tab: 'day', d: S.nav.d }, { isNew: true, dayId: a, item: { id, v: 1, kind: 'sight', title: {}, status: 'todo', time: '', end: '', resv: '', resvName: '', phone: '', map: '', note: '', links: [] } });
  },
  edit(a) { const { day, item } = find(a); openForm({ v: 'edit', tab: S.nav.tab, d: S.nav.d }, { dayId: day.id, item: structuredClone(item) }); },
  editday(a) { openForm({ v: 'editday', tab: 'day', d: S.nav.d }, { day: structuredClone(S.trip.days[a]) }); },
  morelink() { const box = document.getElementById('links'); box.insertAdjacentHTML('beforeend', linkFields({ url: '' }, box.querySelectorAll('[data-link]').length)); },
  choose(a) { quick({ type: 'choose', id: a }); },
  unchoose(a) { quick({ type: 'choose', id: a, on: false }); },
  up() { quickShift(-1); }, down() { quickShift(1); },
  async del() {
    const x = S.form.item;
    if (!(await ask(t('delAsk', tx(x.title)), t('delYes'), { red: true }))) return;
    try {
      await send({ type: 'remove', id: x.id }); S.dirty = false;
      if (depth > 1) { depth -= 2; history.go(-2); } else { S.nav = parent(); draw({ top: true }); }
      toast(t('deleted'));
    } catch (e) { showErr(e); }
  },
  async lock() {
    const to = !S.trip.locked, n = allPending();
    if (to && !(await ask(n ? t('lockAsk', n) : t('lockH'), t('lockT')))) return;
    S.menu = false;
    quick({ type: 'lock', locked: to }, t(to ? 'locked' : 'unlockT'));
  },
  async invite() {
    try { const u = inviteUrl(S.extra.invite ||= (await call('invite')).invite); if (await copyText(u)) { S.menu = false; draw(); toast(t('copied')); } else document.getElementById('inv').textContent = u; } catch (e) { toast(errText(e)); }
  },
  async history() { try { S.extra.history = (await call('history')).list; go({ v: 'history', tab: 'home' }); } catch (e) { toast(errText(e)); } },
  async restore(a) {
    const h = S.extra.history.find((x) => x.rev === +a);
    if (!(await ask(t('restoreAsk', stamp(h.ts)), t('restore')))) return;
    try { accept(await call('restore', { rev: +a })); toast(t('restored')); back(); } catch (e) { toast(errText(e)); }
  },
};
async function quickShift(by) {
  toast(t('saving'));
  try { await send({ type: 'shift', id: S.form.item.id, by }); toast(t('saved')); } catch (e) { showErr(e); }
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b) ACT[b.dataset.act](b.dataset.arg);
});
addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.menu && !document.querySelector('.ask')) ACT.menu(); });
// A photo that will not load leaves the plain blue panel behind it.
document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.classList.add('gone'); }, true);
document.addEventListener('input', (e) => { if (e.target.form?.id === 'form') S.dirty = true; });
document.addEventListener('change', (e) => {
  if (e.target.name === 'kind') syncKind();
});
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, v = (n) => f.elements[n].value;
  try {
    if (f.id === 'form' && S.nav.v === 'editday') {
      const d = S.form.day;
      await submit(f, { type: 'day', dayId: d.id, v: d.v, from: { ...d.from, zh: v('from') }, to: { ...d.to, zh: v('to') }, km: v('km') });
    } else if (f.id === 'form') {
      const item = readItem(f);
      if (!item.title.zh.trim()) throw { code: 'need_title' };
      await submit(f, { type: S.form.isNew ? 'add' : 'put', dayId: v('day'), item });
    } else if (f.id === 'update') {
      let list; try { list = JSON.parse(v('list')); } catch { throw { code: 'bad_file' }; }
      f.querySelector('.main').disabled = true;
      try { await updateMany(list); } finally { f.querySelector('.main').disabled = false; }
      S.nav = { v: 'home' }; draw({ top: true }); toast(t('saved'));
    } else {
      let trip; try { trip = JSON.parse(v('trip')); } catch { throw { code: 'bad_file' }; }
      // No password to remember: the private link that comes back is the key.
      const code = [...crypto.getRandomValues(new Uint8Array(24))].map((n) => n.toString(16).padStart(2, '0')).join('');
      const key = (await call('setup', { code, trip })).token;
      document.activeElement?.blur(); location.hash = key;
    }
  } catch (x) { showErr(x); }
});

/* ---------- start ---------- */
// The key stays in the address so a bookmark or home-screen icon keeps working.
function readKey() {
  const k = location.hash.slice(1);
  if (!demo && /^[a-f\d]{32}$/.test(k)) {
    if (k !== store.get('key')) store.set('last', '');
    store.set('key', k);
  }
  setToken(store.get('key'));
}
readKey();
addEventListener('hashchange', () => { readKey(); load(); });
addEventListener('beforeunload', (e) => { if (S.dirty) e.preventDefault(); });
if (!demo && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
draw(); if (!demo) openSaved(); load();
if (!demo) {
  setInterval(() => { if (!document.hidden && S.screen === 'ready') load(); }, 45000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  addEventListener('online', load);
}
