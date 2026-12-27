import { KINDS, STATUSES, staysOn, isDropped, mapUrl, safeUrl } from './core.js';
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

const P = {
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>', maptab: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>', daily: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  bookings: '<path d="M4 5h16v4a3 3 0 0 0 0 6v4H4v-4a3 3 0 0 0 0-6z"/><path d="M14 6v12" stroke-dasharray="2 3"/>', more: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/>',
  flight: '<path d="M21 4c-1-1-3-1-4 1l-3 4-9-3-2 2 7 4-3 4-3-.5L3 17l4 1 1 4 1.5-1-.5-3 4-3 4 7 2-2-3-9 4-3c1.5-1 2-3 1-4z"/>',
  car: '<path d="M3 13l2-6a2 2 0 0 1 2-1h10a2 2 0 0 1 2 1l2 6v5H3zM3 13h18"/><circle cx="7.5" cy="18" r="2"/><circle cx="16.5" cy="18" r="2"/>',
  move: '<path d="M5 20V10a4 4 0 0 1 4-4h10M15 2l4 4-4 4"/>', food: '<path d="M7 3v18M4 3v5a3 3 0 0 0 6 0V3M17 21v-7h-3c0-6 1-10 3-11z"/>',
  sight: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>', shop: '<path d="M5 8h14l1 13H4zM8 8a4 4 0 0 1 8 0"/>',
  stay: '<path d="M3 19V6M3 16h18v3M21 16v-3a3 3 0 0 0-3-3h-8v6"/><circle cx="6.5" cy="11.5" r="1.5"/>', other: '<circle cx="12" cy="12" r="8"/><path d="M12 8v5M12 16v.1"/>',
  go: '<path d="m9 5 7 7-7 7"/>', back: '<path d="m15 5-7 7 7 7"/>', map: '<path d="M12 21s7-6 7-12a7 7 0 0 0-14 0c0 6 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  call: '<path d="M6 3h3l2 5-2.5 2a12 12 0 0 0 5.5 5.5L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3z"/>', web: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', edit: '<path d="M4 20l1-5L16 4l4 4L9 19z"/>', lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', ok: '<path d="m4 12 5 6L20 6"/>',
};
const ic = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;
const arrow = '<svg viewBox="0 0 24 40" aria-hidden="true"><path d="M12 38V4M3 14l9-10 9 10"/></svg>';
const btn = (act, label, { icon, cls = '', arg = '' } = {}) =>
  `<button type="button" class="btn ${cls}" data-act="${act}" data-arg="${esc(arg)}">${icon ? ic(icon) : ''}${esc(label)}</button>`;
const link = (href, label, icon, cls = '') =>
  `<a class="btn ${cls}" href="${esc(href)}"${href.startsWith('tel:') ? '' : ' target="_blank" rel="noopener noreferrer"'}>${ic(icon)}${esc(label)}</a>`;
const tag = (x) => (x.status === 'na' ? '' : `<span class="tag ${x.status}-t">${t(x.status)}</span>`);

// A photo and a map position travel with an item as two specially named links,
// so the Google script did not have to change to carry them.
const PHOTO = '[photo]', GEO = '[geo]';
const special = (l) => l.label?.zh === PHOTO || l.label?.zh === GEO;
const webLinks = (x) => x.links.filter((l) => !special(l));
const photoOf = (x) => x.links.find((l) => l.label?.zh === PHOTO);
function geoOf(x) {
  const g = x.links.find((l) => l.label?.zh === GEO);
  const m = g ? /[?&]q=(-?[\d.]+),(-?[\d.]+)/.exec(g.url) : /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(x.map);
  return m && { lat: +m[1], lng: +m[2], rough: g?.label.en === 'rough' };
}
const img = (url, alt = '', eager) => `<img src="${esc(url)}" alt="${esc(alt)}"${/^https:\/\/upload\.wikimedia\.org\//.test(url) ? ' crossorigin="anonymous"' : ''} ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
function credit(p) {
  if (!p?.label.en) return '';
  const f = /\/thumb\/.\/..\/([^/]+)\//.exec(p.url);
  return `<p class="credit">${f ? `<a href="https://commons.wikimedia.org/wiki/File:${esc(f[1])}" target="_blank" rel="noopener noreferrer">${esc(t('photoBy', p.label.en))}</a>` : esc(t('photoBy', p.label.en))}</p>`;
}
const dayPhoto = (d) => { const has = d.items.filter(photoOf), best = has.find((x) => x.kind === 'sight') || has.find((x) => x.kind !== 'stay') || has[0]; return best && photoOf(best); };
const TILE = 'https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png';
// A small still map, for places without a photo.
function miniMap({ lat, lng, rough }) {
  const z = rough ? 12 : 16, n = 2 ** z, r = (lat * Math.PI) / 180;
  const x = ((lng + 180) / 360) * n, y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  let out = '';
  for (let i = -2; i <= 2; i++) for (let j = -1; j <= 1; j++) {
    const tx0 = Math.floor(x) + i, ty0 = Math.floor(y) + j;
    out += `<img src="${TILE.replace('{z}', z).replace('{x}', tx0).replace('{y}', ty0)}" alt="" loading="lazy" style="left:calc(50% + ${Math.round((tx0 - x) * 256)}px);top:calc(50% + ${Math.round((ty0 - y) * 256)}px)">`;
  }
  return `<span class="mini-map">${out}${rough ? '' : `<span class="pin">${ic('stay')}</span>`}<small>国土地理院</small></span>`;
}
const plate = (date) => { const p = parts(date); return `<span class="date">${p.m}/${p.d}<small>${p.w}</small></span>`; };
/** A big photo card. */
function photoCard(x, day) {
  return `<button type="button" class="card" data-act="item" data-arg="${x.id}">${img(photoOf(x).url)}<span class="shade">${day ? plate(day.date) : ''}<span class="on">
    ${timeText(x) && !day ? `<span class="t">${esc(timeText(x))}</span>` : ''}<span class="big">${esc(tx(x.title))}</span></span></span></button>`;
}

/* ---------- pages ---------- */
function rowOf(x, { day, number } = {}) {
  const time = timeText(x);
  return `<button type="button" class="row" data-act="item" data-arg="${x.id}"><span class="ico">${ic(x.kind)}</span><span>
    ${day || time ? `<span class="t">${day ? esc(dateText(day.date)) + ' ' : ''}<span class="nw">${esc(time)}</span></span>` : ''}
    <span class="n">${esc(tx(x.title))}</span>
    ${number && x.resv ? `<span class="num">${esc(x.resv)}</span>` : ''}${tag(x)}</span><span class="go">${ic('go')}</span></button>`;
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
      return `<li><button type="button" class="card${i === now ? ' now' : ''}" data-act="day" data-arg="${i}">${p ? img(p.url) : `<span class="road-art">${arrow}</span>`}<span class="shade">${plate(d.date)}
        <span class="on"><span class="big">${esc(tx(d.to))}</span>${hotel ? `<span class="sub">${ic('stay')}${esc(hotel)}</span>` : ''}</span></span></button></li>`;
    }).join('')}</ol>`;
}

function dayPage() {
  const T = S.trip, i = S.nav.d, d = T.days[i], st = staysOn(T, i), p = dayPhoto(d);
  const plans = d.items.filter((x) => x.kind !== 'stay');
  const same = !tx(d.from) || tx(d.from) === tx(d.to);
  return `<section class="hero">${p ? img(p.url, '', true) : `<span class="road-art">${arrow}</span>`}<div class="shade"><div class="on"><p>${esc(dateText(d.date))}</p><h1>${esc(tx(d.to))}</h1>
      ${same && !d.km ? '' : `<p>${same ? '' : esc(t('fromPlace', tx(d.from)))} ${d.km ? `<b>${esc(d.km)}</b>` : ''}</p>`}</div></div></section>
    <nav class="strip" aria-label="${t('daily')}" style="grid-template-columns:repeat(${Math.min(7, T.days.length)},1fr)">${T.days.map((x, k) => { const q = parts(x.date); return `<button type="button" data-act="day" data-arg="${k}"${k === i ? ' aria-current="date"' : ''} aria-label="${esc(dateText(x.date))}">${q.d}<small>${q.w}</small></button>`; }).join('')}</nav>
    <div class="plan">${plans.map((x) => (photoOf(x) ? photoCard(x) : rowOf(x))).join('') || `<p class="center">${t('nothing')}</p>`}</div>
    ${canEdit() ? `<div class="stack">${btn('add', t('addItem'), { icon: 'plus', arg: d.id })}</div>` : ''}
    ${st.chosen.length || st.options.length ? `<h2 class="sec">${ic('stay')}${t('tonight')}</h2>${stays(st)}` : ''}
    <div class="stack"><div class="pair">
      ${i > 0 ? btn('day', t('prevDay'), { icon: 'back', arg: i - 1 }) : '<span></span>'}
      ${i < T.days.length - 1 ? btn('day', t('nextDay'), { cls: 'main', arg: i + 1 }) : ''}</div>
      ${canEdit() ? btn('editday', t('editDay'), { icon: 'edit', arg: i }) : ''}</div>`;
}

const everything = () => S.trip.days.flatMap((day) => day.items.map((x) => ({ day, x })));
function sightsPage() {
  const all = everything(), sights = all.filter(({ x }) => x.kind === 'sight' || x.kind === 'shop' || (photoOf(x) && x.kind !== 'stay' && x.kind !== 'food'));
  const food = all.filter(({ x }) => x.kind === 'food');
  const list = (r) => r.map(({ day, x }) => (photoOf(x) ? photoCard(x, day) : rowOf(x, { day }))).join('');
  return `<div class="page"><h1 class="title">${t('sights')}</h1><div class="plan">${list(sights) || `<p class="center">${t('nothing')}</p>`}</div>
    ${food.length ? `<h2 class="sec">${ic('food')}${t('g_food')}</h2><div class="plan">${list(food)}</div>` : ''}</div>`;
}

function hotelCard(x, { choice } = {}) {
  const p = photoOf(x), g = geoOf(x), map = mapUrl(x.map), web = webLinks(x)[0];
  return `<article class="hotel"><button type="button" class="pic" data-act="item" data-arg="${x.id}" aria-label="${esc(tx(x.title))}">${p ? img(p.url) : g ? miniMap(g) : `<span class="road-art">${ic('stay')}</span>`}</button>
    <h3>${esc(tx(x.title))}</h3>${x.title.ja && x.title.ja !== tx(x.title) ? `<p lang="ja">${esc(x.title.ja)}</p>` : ''}${x.resv ? `<p class="num">${esc(x.resv)}</p>` : ''}${tag(x)}
    <div class="pair">${map ? link(map, t('openMap'), 'map') : ''}${web ? link(web.url, t('website'), 'web') : ''}</div>
    ${choice && canEdit() ? btn('choose', t('pickThis'), { arg: x.id, cls: 'main' }) : ''}</article>`;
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

const mapPage = () => `<div class="mapwrap"><div class="chips" role="group">${[-1, ...S.trip.days.keys()].map((k) => `<button type="button" data-act="mapday" data-arg="${k}" aria-pressed="${(S.mapDay ?? -1) === k}">${k < 0 ? t('all') : esc(`${parts(S.trip.days[k].date).m}/${parts(S.trip.days[k].date).d}`)}</button>`).join('')}</div><div id="map" aria-label="${t('maptab')}"></div></div>`;
let leaflet;
const loadLeaflet = () => (leaflet ||= new Promise((ok, bad) => {
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'vendor/leaflet.css' }));
  const js = Object.assign(document.createElement('script'), { src: 'vendor/leaflet.js', onload: () => ok(window.L), onerror: () => { leaflet = null; bad(); } });
  document.head.append(js);
}));
async function startMap() {
  let L; try { L = await loadLeaflet(); } catch { return; }
  const box = document.getElementById('map'); if (!box || box._leaflet_id) return;
  const only = S.mapDay ?? -1, m = L.map(box, { zoomControl: false });
  m.attributionControl.setPrefix(false);
  L.control.zoom({ position: 'bottomright' }).addTo(m);
  L.tileLayer(TILE, { minZoom: 5, maxZoom: 18, attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">国土地理院</a>' }).addTo(m);
  const pts = [], road = [];
  S.trip.days.forEach((d, i) => {
    if (only >= 0 && only !== i) return;
    for (const x of [...d.items.filter((y) => y.kind !== 'stay'), ...d.items.filter((y) => y.kind === 'stay')]) {
      const g = geoOf(x); if (!g || isDropped(d, x)) continue;
      const at = [g.lat, g.lng], stay = x.kind === 'stay', ph = photoOf(x);
      pts.push(at); if (!stay || x.chosen) road.push(at);
      L.marker(at, { title: tx(x.title), alt: tx(x.title), zIndexOffset: stay ? 0 : 500, icon: L.divIcon({ className: 'mk' + (stay ? ' bed' : ''), iconSize: [44, 44], iconAnchor: [22, 22], html: stay ? ic('stay') : `<b>${parts(d.date).d}</b>` }) }).addTo(m)
        .bindPopup(`<div class="pop">${ph ? img(ph.url) : ''}<b>${esc(tx(x.title))}</b><p>${esc(dateText(d.date))}</p>${btn('item', t('details'), { arg: x.id, cls: 'main' })}</div>`, { maxWidth: 250, minWidth: 220, closeButton: false });
    }
  });
  if (road.length > 1) L.polyline(road, { color: '#0a4a9b', weight: 4, opacity: 0.65, dashArray: '2 9', lineCap: 'round' }).addTo(m);
  if (pts.length) m.fitBounds(pts, { padding: [48, 48], maxZoom: 15 }); else m.setView([33.1, 130.3], 8);
}

function stays({ chosen, options }) {
  const opt = (x) => `<div class="opt">${rowOf(x)}${canEdit() ? btn('choose', t('pickThis'), { arg: x.id }) : ''}</div>`;
  if (!chosen.length) return `<div class="options"><p>${t('pickHotel', options.length)}</p>${options.map(opt).join('')}</div>`;
  return chosen.map((x) => rowOf(x)).join('')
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
    ${groups.map((g) => { const r = rows.filter(({ x }) => of(x) === g); return r.length ? `<h2 class="sec">${ic(g)}${t('g_' + g)}</h2>${r.map(({ day, x }) => rowOf(x, { day, number: true })).join('')}` : ''; }).join('')}
    ${rows.length ? '' : `<p class="center state ok">${ic('ok')}${t('allDone')}</p>`}</div>`;
}

const fact = (k, v) => (v ? `<div><dt>${t(k)}</dt><dd>${esc(v)}</dd></div>` : '');
function itemPage() {
  const at = find(S.nav.id);
  if (!at) return `${backBtn()}<p class="center">${t('e_gone')}</p>`;
  const { day, item: x } = at, map = mapUrl(x.map);
  const tel = x.phone.replace(/[^\d+]/g, '');
  const books = x.status !== 'na' || x.resv;
  const ph = photoOf(x);
  return `${ph ? `<section class="hero">${img(ph.url, tx(x.title), true)}</section>` : backBtn()}<article class="item"><p class="when">${esc(dateText(day.date))} ${esc(timeText(x))}</p><h1>${esc(tx(x.title))}</h1>${tag(x)}
    <div class="stack">${map ? link(map, t('openMap'), 'map', 'main') : ''}${tel ? link('tel:' + tel, t('call'), 'call') : ''}
      ${webLinks(x).map((l) => link(l.url, tx(l.label) || t('website'), 'web')).join('')}
      ${x.kind === 'stay' && canEdit() ? (x.chosen ? (day.items.filter((y) => y.kind === 'stay').length > 1 ? btn('unchoose', t('unpick'), { arg: x.id }) : '') : btn('choose', t('pickThis'), { arg: x.id })) : ''}</div>
    <dl class="facts">
      ${books ? `<div class="big"><div><dt>${t('resv')}</dt><dd>${x.resv ? `<b>${esc(x.resv)}</b>` : `<span class="none">${t('noResv')}</span>`}</dd></div>${x.resv ? `<button type="button" class="mini" data-act="copy" data-arg="${esc(x.resv)}">${t('copy')}</button>` : ''}</div>` : ''}
      ${fact('resvName', x.resvName)}${fact('phone', x.phone)}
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
    ${field('phone', 'phone', x.phone, { type: 'tel', max: 40, attrs: 'autocomplete="off"' })}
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

const langs = () => `<div class="seg" style="margin-top:14px">${[['zh', '中文', 'zh-Hant'], ['ja', '日本語', 'ja'], ['en', 'English', 'en']].map(([k, n, l]) => `<button type="button" lang="${l}" data-act="lang" data-arg="${k}" aria-pressed="${S.lang === k}">${n}</button>`).join('')}</div>`;
function settings() {
  const T = S.trip;
  return `${backBtn()}<div class="page"><h1>${t('more')}</h1>
    <h2 class="sec">${t('language')}</h2>${langs()}
    <h2 class="sec">${t('textSize')}</h2><div class="seg" style="margin-top:14px">${[0, 1, 2].map((n) => `<button type="button" data-act="size" data-arg="${n}" aria-pressed="${S.size === String(n)}">${t('s' + n)}</button>`).join('')}</div>
    ${!owner() ? '' : `
      <h2 class="sec">${t('invite')}</h2><div class="stack"><p>${t('inviteH')}</p>${btn('invite', t('inviteCopy'), { cls: 'main' })}<p id="inv" class="hint"></p></div>
      <h2 class="sec">${t('lockT')}</h2><div class="stack"><p>${t(T.locked ? 'unlockH' : 'lockH')}</p>${btn('lock', t(T.locked ? 'unlockT' : 'lockT'), { icon: 'lock' })}</div>
      <h2 class="sec">${t('history')}</h2><div class="stack">${btn('history', t('historySee'))}</div>`}</div>`;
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
// [{"id":"i5","resv":"A1","status":"done","addLinks":[{"url":"..."}]}]
const updatePage = () => `<div class="page"><h1 style="margin-top:16px">${t('updateT')}</h1><form id="update"><div id="err" role="alert"></div>
  <label class="field"><span>JSON</span><textarea name="list" rows="8"></textarea></label><button class="btn main">${t('save')}</button></form>
  <ol class="log">${S.trip.days.flatMap((d) => d.items.map((x) => `<li>${esc(x.id)} ${esc(dateText(d.date))} ${esc(x.title.zh)}</li>`)).join('')}</ol></div>`;
async function updateMany(list) {
  const ops = list.map(({ id, addLinks = [], ...change }) => {
    const at = find(id); if (!at) throw { code: 'gone' };
    const links = [...(change.links || at.item.links), ...addLinks];
    return { type: 'put', item: { ...at.item, ...change, title: { ...at.item.title, ...change.title }, links } };
  });
  for (const op of ops) await send(op);
}
const gatePage = () => `<div class="page center"><h1>${t('gateT')}</h1><p>${t('gateH')}</p></div>`;

/* ---------- drawing ---------- */
const PAGES = { sights: sightsPage, hotels: hotelsPage, map: mapPage, home, day: dayPage, book: bookings, more: settings, item: itemPage, edit: editPage, editday: editDayPage, history: historyPage, update: updatePage };
const TABS = [['home', 'overview', 'daily'], ['sights', 'sights', 'sight'], ['hotels', 'hotels', 'stay'], ['map', 'maptab', 'maptab'], ['book', 'bookings', 'bookings']];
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
    ${live ? (v === 'more' || editing ? '' : `<button type="button" class="round" data-act="tab" data-arg="more">${ic('menu')}<span>${t('menu')}</span></button>`) : langs()}</header>`;
  app.innerHTML = `${head}${demo ? `<p class="bar">${t('demo')}</p>` : ''}${S.offline ? `<p class="bar" role="status">${t('offline')}</p>` : ''}
    <main tabindex="-1" class="v-${live ? v : 'plain'}">${body}</main>${live && !editing ? `<nav class="tabs"><div>${TABS.map(([k, w, i]) => `<button type="button" data-act="tab" data-arg="${k}"${tab === k ? ' aria-current="page"' : ''}>${ic(i)}${t(w)}</button>`).join('')}</div></nav>` : ''}`;
  if (live) document.title = tx(S.trip.title) || document.title;
  syncKind();
  if (live && v === 'map') startMap();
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
function go(nav) { S.nav = nav; push(nav); draw({ top: true }); }
const parent = () => (S.nav.tab === 'day' ? { v: 'day', d: S.nav.d ?? 0 } : { v: S.nav.tab || 'home' });
function back() { if (depth > 0) history.back(); else { S.nav = parent(); draw({ top: true }); } }
let leaving = false;
addEventListener('popstate', async (e) => {
  const next = e.state?.nav || { v: 'home' };
  if (S.dirty && !leaving) {
    push(S.nav);
    if (!(await ask(t('leaveAsk'), t('leaveYes'), { no: t('stay') }))) return;
    leaving = true; S.dirty = false; history.back(); return;
  }
  leaving = false; S.dirty = false;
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
  tab(a) {
    if (a === 'book') S.filter = 'all';
    // iPhones only allow copying right after a tap, so have the link ready beforehand.
    if (a === 'more' && owner()) call('invite').then((r) => { S.extra.invite = r.invite; }, () => {});
    go({ v: a });
  },
  day(a) { go({ v: 'day', d: +a }); },
  mapday(a) { S.mapDay = +a; draw(); },
  todo() { S.filter = 'todo'; go({ v: 'book' }); },
  filter(a) { S.filter = a; draw(); },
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
    if (to && n && !(await ask(t('lockAsk', n), t('lockT')))) return;
    quick({ type: 'lock', locked: to }, t(to ? 'locked' : 'unlockT'));
  },
  async invite() {
    try { const u = inviteUrl(S.extra.invite ||= (await call('invite')).invite); const ok = await copyText(u); document.getElementById('inv').textContent = u; toast(t(ok ? 'copied' : 'e_other')); } catch (e) { toast(errText(e)); }
  },
  async history() { try { S.extra.history = (await call('history')).list; go({ v: 'history', tab: 'more' }); } catch (e) { toast(errText(e)); } },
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
