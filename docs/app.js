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
const canEdit = () => S.trip && !S.trip.locked && !S.offline;
const find = (id) => { for (const day of S.trip.days) { const item = day.items.find((x) => x.id === id); if (item) return { day, item }; } };
const pending = (day) => {
  const undecided = day.items.some((x) => x.kind === 'stay') && !day.items.some((x) => x.kind === 'stay' && x.chosen);
  return day.items.filter((x) => x.status === 'todo' && x.kind !== 'stay').length
    + (undecided ? 1 : day.items.filter((x) => x.chosen && x.status === 'todo').length);
};
const allPending = () => S.trip.days.reduce((n, d) => n + pending(d), 0);
const todayIndex = () => S.trip.days.findIndex((d) => d.date === ymd(new Date()));

const P = {
  overview: '<path d="M4 5h16M4 12h16M4 19h16"/>', daily: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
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
  const last = T.days[T.days.length - 1].date;
  const when = left > 0 ? t('daysLeft', left) : now >= 0 ? `${t('today')} ${t('dayN', now + 1)}` : t('ended');
  return `<div class="sign"><div><h1>${esc(tx(T.title))}</h1><p>${esc(dateText(T.days[0].date))} – ${esc(dateText(last))}</p>
      <p class="foot"><b>${esc(when)}</b></p></div></div>
    ${T.locked ? `<p class="state ok">${ic('lock')}${t('locked')}</p>` : `<p class="state">${ic('edit')}${t('planning')}</p>`}
    ${n && !T.locked ? `<button type="button" class="todo" data-act="todo"><span>${t('pendingN', n)}</span><span>${t('see')}</span></button>` : ''}
    <ol class="road">${T.days.map((d, i) => {
      const p = parts(d.date), st = staysOn(T, i), pn = pending(d);
      const hotel = st.chosen.length ? st.chosen.map((x) => tx(x.title)).join('、') : st.options.length ? t('undecided') : '';
      return `<li${i === now ? ' class="now"' : ''}><button type="button" data-act="day" data-arg="${i}"><span class="date">${p.m}/${p.d}<small>${p.w}</small></span>
        <span><h2>${esc(tx(d.to))}</h2>${hotel ? `<p>${esc(hotel)}</p>` : ''}${pn && !T.locked ? `<p class="want">${t('pendingShort', pn)}</p>` : ''}</span><span class="go">${ic('go')}</span></button></li>`;
    }).join('')}</ol>`;
}

function dayPage() {
  const T = S.trip, i = S.nav.d, d = T.days[i], st = staysOn(T, i);
  const plans = d.items.filter((x) => x.kind !== 'stay');
  const same = !tx(d.from) || tx(d.from) === tx(d.to);
  return `<div class="sign"><div><div class="way">${same ? '' : arrow + `<p class="from">${esc(tx(d.from))}</p>`}<h1>${esc(tx(d.to))}</h1></div>
      <p class="foot"><span>${esc(dateText(d.date))}</span>${d.km ? `<b>${esc(d.km)}</b>` : ''}</p></div></div>
    <div>${plans.map((x) => rowOf(x)).join('') || `<p class="center">${t('nothing')}</p>`}</div>
    ${canEdit() ? `<div class="stack">${btn('add', t('addItem'), { icon: 'plus', arg: d.id })}</div>` : ''}
    ${st.chosen.length || st.options.length ? `<h2 class="sec">${ic('stay')}${t('tonight')}</h2>${stays(st)}` : ''}
    <div class="stack"><div class="pair">
      ${i > 0 ? btn('day', t('prevDay'), { icon: 'back', arg: i - 1 }) : '<span></span>'}
      ${i < T.days.length - 1 ? btn('day', t('nextDay'), { cls: 'main', arg: i + 1 }) : ''}</div>
      ${canEdit() ? btn('editday', t('editDay'), { icon: 'edit', arg: i }) : ''}</div>`;
}

function stays({ chosen, options }) {
  const opt = (x) => `<div class="opt">${rowOf(x)}${canEdit() ? btn('choose', t('pickThis'), { arg: x.id }) : ''}</div>`;
  if (!chosen.length) return `<div class="options"><p>${t('pickHotel', options.length)}</p>${options.map(opt).join('')}</div>`;
  return chosen.map((x) => rowOf(x)).join('')
    + (options.length && !S.trip.locked ? `<details><summary>${t('others')}</summary>${options.map(opt).join('')}</details>` : '');
}

function bookings() {
  const T = S.trip, only = S.filter === 'todo' && !T.locked;
  const rows = T.days.flatMap((day) => day.items.map((x) => ({ day, x })))
    .filter(({ day, x }) => !isDropped(day, x) && (only ? x.status === 'todo' : x.status !== 'na' || x.resv));
  const groups = ['flight', 'stay', 'car', 'food', 'other'];
  const of = (x) => (groups.includes(x.kind) ? x.kind : 'other');
  return `<div class="page"><h1 style="margin-top:16px">${t('bookings')}</h1>
    ${T.locked ? '' : `<div class="seg">${['all', 'todo'].map((f) => `<button type="button" data-act="filter" data-arg="${f}" aria-pressed="${S.filter === f}">${t(f === 'all' ? 'all' : 'onlyTodo')}</button>`).join('')}</div>`}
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
  return `${backBtn()}<article class="item"><p class="when">${esc(dateText(day.date))} ${esc(timeText(x))}</p><h1>${esc(tx(x.title))}</h1>${tag(x)}
    <div class="stack">${map ? link(map, t('openMap'), 'map', 'main') : ''}${tel ? link('tel:' + tel, t('call'), 'call') : ''}
      ${x.links.map((l) => link(l.url, tx(l.label) || t('website'), 'web')).join('')}
      ${x.kind === 'stay' && canEdit() ? (x.chosen ? (day.items.filter((y) => y.kind === 'stay').length > 1 ? btn('unchoose', t('unpick'), { arg: x.id }) : '') : btn('choose', t('pickThis'), { arg: x.id })) : ''}</div>
    <dl class="facts">
      ${books ? `<div class="big"><div><dt>${t('resv')}</dt><dd>${x.resv ? `<b>${esc(x.resv)}</b>` : `<span class="none">${t('noResv')}</span>`}</dd></div>${x.resv ? `<button type="button" class="mini" data-act="copy" data-arg="${esc(x.resv)}">${t('copy')}</button>` : ''}</div>` : ''}
      ${fact('resvName', x.resvName)}${fact('phone', x.phone)}
      ${x.title.ja && S.lang !== 'ja' ? `<div><dt>${t('jaName')}</dt><dd lang="ja">${esc(x.title.ja)}</dd></div>` : ''}
      ${fact('note', x.note)}</dl>
    ${canEdit() ? btn('edit', t('editThis'), { icon: 'edit', arg: x.id }) : ''}</article>`;
}
const backBtn = () => `<button type="button" class="backbtn" data-act="back">${ic('back')}${t('back')}</button>`;

/* ---------- forms ---------- */
const field = (name, label, value, o = {}) => `<label class="field"><span>${t(label)}</span>${o.help ? `<small>${t(o.help)}</small>` : ''}
  ${o.area ? `<textarea name="${name}" rows="3" maxlength="2000">${esc(value)}</textarea>` : `<input name="${name}" type="${o.type || 'text'}" value="${esc(value)}" maxlength="${o.max || 200}" ${o.attrs || ''}>`}</label>`;
const whoField = () => (S.askWho ? field('who', 'f_who', store.get('who'), { help: 'f_whoHelp', max: 30, attrs: 'autocomplete="name"' }) : '');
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
    <div id="links">${(x.links.length ? x.links : [{ url: '' }]).map(linkFields).join('')}</div>
    <div class="stack" style="margin-top:0">${btn('morelink', t('f_moreLink'), { icon: 'plus' })}</div>
    ${field('note', 'note', x.note, { area: true, help: 'f_private' })}
    <details><summary>${t('f_otherNames')}</summary>${field('ja', 'f_ja', x.title.ja)}${field('en', 'f_en', x.title.en)}</details>
    ${whoField()}
    ${isNew ? '' : `<div class="stack"><div class="pair">${btn('up', t('up'))}${btn('down', t('down'))}</div>${btn('del', t('del'), { cls: 'red' })}</div>`}
    ${saveBar()}</form>`;
}
function editDayPage() {
  const d = S.form.day;
  return `${backBtn()}<form id="form" novalidate><h1>${esc(dateText(d.date))} ${t('editDay')}</h1><div id="err" role="alert"></div>
    ${field('from', 'f_from', d.from.zh)}${field('to', 'f_to', d.to.zh)}${field('km', 'f_km', d.km, { max: 20 })}${whoField()}${saveBar()}</form>`;
}
function syncKind() {
  const k = document.querySelector('#form [name=kind]')?.value;
  if (k) for (const e of document.querySelectorAll('[data-only]')) e.hidden = (e.dataset.only === 'stay') !== (k === 'stay');
}

function settings() {
  const org = S.role === 'organiser', T = S.trip;
  return `<div class="page"><h1 style="margin-top:16px">${t('more')}</h1>
    <h2 class="sec">${t('textSize')}</h2><div class="seg" style="margin-top:14px">${[0, 1, 2].map((n) => `<button type="button" data-act="size" data-arg="${n}" aria-pressed="${S.size === String(n)}">${t('s' + n)}</button>`).join('')}</div>
    <h2 class="sec">${t('organiser')}</h2>
    ${!org ? `<form id="login" class="stack"><p>${t('orgHelp')}</p><div id="err" role="alert"></div>${field('code', 'code', '', { type: 'password', attrs: 'autocomplete="current-password"' })}<button class="btn">${t('signIn')}</button></form>` : `
      <div class="stack"><p>${t(T.locked ? 'unlockH' : 'lockH')}</p>${btn('lock', t(T.locked ? 'unlockT' : 'lockT'), { icon: 'lock', cls: 'main' })}</div>
      <h2 class="sec">${t('invite')}</h2><div class="stack"><p>${t('inviteH')}</p>${btn('invite', t('inviteCopy'))}<p id="inv" class="hint"></p>${btn('reinvite', t('inviteReset'))}</div>
      <h2 class="sec">${t('history')}</h2><div class="stack">${btn('history', t('history'))}</div>
      <h2 class="sec">${t('backup')}</h2><div class="stack">${demo ? '' : btn('download', t('download'))}${T.locked ? '' : `${btn('pickfile', t('upload'))}<input type="file" id="file" accept=".json,application/json" hidden>`}</div>
      ${demo ? '' : `<div class="stack">${btn('signout', t('signOut'))}</div>`}`}</div>`;
}
function historyPage() {
  const list = S.extra.history || [];
  return `${backBtn()}<div class="page"><h1>${t('history')}</h1><ol class="log">${list.map((h, i) => `<li><p><b>${esc(t('a_' + h.what.act))}</b> ${esc(h.what.ts ? stamp(h.what.ts) : h.what.name || '')}</p>
    <p class="d">${stamp(h.ts)} ${esc(h.who)}</p>${i && !S.trip.locked ? `<button type="button" class="mini" data-act="restore" data-arg="${h.rev}">${t('restore')}</button>` : ''}</li>`).join('')}</ol></div>`;
}
const setupPage = () => `<div class="page center"><h1>${t('setupT')}</h1><p>${t('setupH')}</p><form id="setup" class="stack"><div id="err" role="alert"></div>
  <label class="field"><span>${t('setupFile')}</span><input type="file" name="file" accept=".json,application/json"></label>
  ${field('code', 'code', '', { type: 'password', attrs: 'autocomplete="new-password"' })}<button class="btn main">${t('setupGo')}</button></form></div>`;
const gatePage = () => `<div class="page center"><h1>${t('gateT')}</h1><p>${t('gateH')}</p>
  <details><summary>${t('organiser')}</summary><form id="login"><div id="err" role="alert"></div>${field('code', 'code', '', { type: 'password', attrs: 'autocomplete="current-password"' })}<button class="btn">${t('signIn')}</button></form></details></div>`;

/* ---------- drawing ---------- */
const PAGES = { home, day: dayPage, book: bookings, more: settings, item: itemPage, edit: editPage, editday: editDayPage, history: historyPage };
const TABS = [['home', 'overview'], ['day', 'daily'], ['book', 'bookings'], ['more', 'more']];
function draw({ top = false } = {}) {
  t = words(S.lang);
  document.documentElement.lang = { zh: 'zh-Hant', ja: 'ja', en: 'en' }[S.lang];
  document.documentElement.dataset.size = S.size;
  const live = S.screen === 'ready', v = S.nav.v, tab = S.nav.tab || v;
  const editing = v === 'edit' || v === 'editday';
  const langs = `<div class="langs">${[['zh', '中文', 'zh-Hant'], ['ja', '日本語', 'ja'], ['en', 'English', 'en']].map(([k, n, l]) => `<button type="button" lang="${l}" data-act="lang" data-arg="${k}" aria-pressed="${S.lang === k}">${n}</button>`).join('')}</div>`;
  const strip = live && v === 'day' ? `<nav class="strip" aria-label="${t('daily')}" style="grid-template-columns:repeat(${Math.min(7, S.trip.days.length)},1fr)">${S.trip.days.map((d, i) => { const p = parts(d.date); return `<button type="button" data-act="day" data-arg="${i}"${i === S.nav.d ? ' aria-current="date"' : ''} aria-label="${esc(dateText(d.date))}">${p.d}<small>${p.w}</small></button>`; }).join('')}</nav>` : '';
  const body = live ? PAGES[v]() : S.screen === 'setup' ? setupPage() : S.screen === 'gate' ? gatePage()
    : S.screen === 'config' ? `<p class="center">${t('config')}</p>` : S.screen === 'error' ? `<div class="stack center"><p>${t('offline')}</p>${btn('retry', t('retry'))}</div>` : `<p class="center">${t('loading')}</p>`;
  const y = scrollY;
  app.innerHTML = `<header class="top">${langs}${strip}</header>${demo ? `<p class="bar">${t('demo')}</p>` : ''}${S.offline ? `<p class="bar" role="status">${t('offline')}</p>` : ''}
    <main tabindex="-1">${body}</main>${live && !editing ? `<nav class="tabs"><div>${TABS.map(([k, w]) => `<button type="button" data-act="tab" data-arg="${k}"${tab === k ? ' aria-current="page"' : ''}>${ic(w)}${t(w)}</button>`).join('')}</div></nav>` : ''}`;
  if (live) document.title = tx(S.trip.title) || document.title;
  syncKind();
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
  if (d.trip) { S.trip = d.trip; if (!demo) store.set('last', JSON.stringify({ trip: d.trip, rev: d.rev })); }
}
function clampNav() { if (S.nav.v === 'day') S.nav.d = Math.min(S.nav.d, S.trip.days.length - 1); }
let started = false;
function start() {
  started = true;
  const now = todayIndex();
  if (now >= 0) S.nav = { v: 'day', d: now };
  try { history.replaceState({ nav: S.nav, depth: 0 }, ''); } catch { /* sandboxed */ }
  draw({ top: true });
}
// The server takes a second or two, so open with the last saved copy meanwhile.
function openSaved() {
  try {
    const c = JSON.parse(store.get('last'));
    if (c?.trip) { Object.assign(S, { trip: c.trip, rev: c.rev, screen: 'ready' }); start(); }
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
    else if (e.code === 'auth') {
      if (store.get('org')) { store.set('org', ''); setToken(store.get('invite')); return load(); }
      S.trip = null; S.screen = 'gate'; store.set('last', '');
    } else {
      S.offline = !!S.trip; S.screen = S.trip ? 'ready' : 'error';
    }
  }
  if (S.screen === 'ready' && !started) return start();
  if (S.trip) clampNav();
  const busy = ['edit', 'editday'].includes(S.nav.v) && S.screen === 'ready' || app.contains(document.activeElement) && document.activeElement.matches('input,textarea,select') || document.querySelector('.ask');
  if (!busy && before !== S.rev + S.role + S.offline + S.screen) draw();
}
const send = async (op) => accept(await call('op', { op, who: store.get('who') }));
async function quick(op, msg) {
  toast(t('saving'));
  try { await send(op); draw(); toast(msg || t('saved')); } catch (e) { toast(errText(e)); if (e.code !== 'net') load(); }
}

function readItem(form) {
  const g = (n) => form.elements[n]?.value ?? '', old = S.form.item, links = [];
  form.querySelectorAll('[data-link]').forEach((_, i) => {
    const raw = g('url' + i).trim(); if (!raw) return;
    const url = safeUrl(raw); if (!url || !/^https?:\/\/[^/?#]*\.[^/?#]{2,}/i.test(url)) throw { code: 'bad_url' };
    const was = old.links[i]?.label || {}, name = g('lab' + i).trim();
    links.push({ url, label: name === tx(was) ? was : name ? { zh: name } : {} });
  });
  return { ...old, kind: g('kind'), title: { zh: g('zh'), ja: g('ja'), en: g('en') }, time: g('time'), end: g('end'), nights: +g('nights') || 1,
    status: g('status'), resv: g('resv'), resvName: g('resvName'), phone: g('phone'), map: g('map'), note: g('note'), links };
}
async function submit(form, op) {
  if (form.elements.who?.value.trim()) store.set('who', form.elements.who.value.trim());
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
const readFile = async (f) => { try { return JSON.parse(await f.text()); } catch { throw { code: 'bad_file' }; } };
async function copyText(s) {
  try { await navigator.clipboard.writeText(s); return true; } catch {
    const a = Object.assign(document.createElement('textarea'), { value: s }); document.body.append(a); a.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* blocked */ } a.remove(); return ok;
  }
}
function openForm(nav, form) { S.form = form; S.dirty = false; S.askWho = !store.get('who') && !demo; go(nav); }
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
  tab(a) { if (a === 'day') { const n = todayIndex(); go({ v: 'day', d: S.lastDay ?? (n < 0 ? 0 : n) }); } else {
    if (a === 'book') S.filter = 'all';
    // iPhones only allow copying right after a tap, so have the link ready beforehand.
    if (a === 'more' && S.role === 'organiser') call('invite').then((r) => { S.extra.invite = r.invite; }, () => {});
    go({ v: a });
  } },
  day(a) { S.lastDay = +a; go({ v: 'day', d: +a }); },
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
  async reinvite() {
    if (!(await ask(t('inviteResetAsk'), t('inviteReset'), { red: true }))) return;
    try { document.getElementById('inv').textContent = inviteUrl(S.extra.invite = (await call('reinvite')).invite); toast(t('saved')); } catch (e) { toast(errText(e)); }
  },
  async history() { try { S.extra.history = (await call('history')).list; go({ v: 'history', tab: 'more' }); } catch (e) { toast(errText(e)); } },
  async restore(a) {
    const h = S.extra.history.find((x) => x.rev === +a);
    if (!(await ask(t('restoreAsk', stamp(h.ts)), t('restore')))) return;
    try { accept(await call('restore', { rev: +a, who: store.get('who') })); toast(t('restored')); back(); } catch (e) { toast(errText(e)); }
  },
  download() {
    const u = URL.createObjectURL(new Blob([JSON.stringify(S.trip, null, 1)], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: u, download: `backup-${ymd(new Date())}.trip.json` }).click();
    setTimeout(() => URL.revokeObjectURL(u), 5000);
  },
  pickfile() { document.getElementById('file').click(); },
  signout() { store.set('org', ''); setToken(store.get('invite')); S.role = ''; load(); },
};
async function quickShift(by) {
  toast(t('saving'));
  try { await send({ type: 'shift', id: S.form.item.id, by }); toast(t('saved')); } catch (e) { showErr(e); }
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b) ACT[b.dataset.act](b.dataset.arg);
});
document.addEventListener('input', (e) => { if (e.target.form?.id === 'form') S.dirty = true; });
document.addEventListener('change', async (e) => {
  if (e.target.name === 'kind') syncKind();
  if (e.target.id === 'file' && e.target.files[0]) {
    try {
      const trip = await readFile(e.target.files[0]); e.target.value = '';
      if (await ask(t('uploadAsk'), t('ok'), { red: true })) quick({ type: 'replace', trip });
    } catch (x) { toast(errText(x)); }
  }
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
    } else {
      let r;
      if (f.id === 'setup') {
        if (!f.elements.file.files[0]) throw { code: 'bad_file' };
        r = await call('setup', { code: v('code'), trip: await readFile(f.elements.file.files[0]) });
      } else r = await call('login', { code: v('code') });
      store.set('org', r.token); setToken(r.token); document.activeElement?.blur(); await load();
    }
  } catch (x) { showErr(x); }
});

/* ---------- start ---------- */
// The invite key stays in the address so a bookmark or home-screen icon keeps working.
const readInvite = () => { const k = location.hash.slice(1); if (!demo && /^[a-f\d]{32}$/.test(k)) store.set('invite', k); };
readInvite();
setToken(store.get('org') || store.get('invite'));
addEventListener('hashchange', () => { readInvite(); if (!store.get('org')) setToken(store.get('invite')); load(); });
addEventListener('beforeunload', (e) => { if (S.dirty) e.preventDefault(); });
if (!demo && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
draw(); if (!demo) openSaved(); load();
if (!demo) {
  setInterval(() => { if (!document.hidden && S.screen === 'ready') load(); }, 45000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  addEventListener('online', load);
}
