// Builds a single-file preview: node scripts/preview.mjs <trip.json> <out.html>
import { readFileSync as r, writeFileSync } from 'node:fs';
const [, , tripFile, out] = process.argv;
const strip = (f) => r(new URL('../docs/' + f, import.meta.url), 'utf8').replace(/^import .*$/gm, '').replace(/^export /gm, '');
const net = `const demo = true; const setToken = () => {};
let list = [{ rev: 1, ts: Date.now(), who: '', what: { act: 'replace' }, trip: cleanTrip(SEED) }];
async function call(path, body) {
  const cur = list[0], out = () => ({ rev: list[0].rev, trip: structuredClone(list[0].trip), role: 'organiser' });
  if (path.startsWith('state')) return out();
  if (path === 'op') { const { trip, what } = applyOp(cur.trip, body.op, 'organiser'); list.unshift({ rev: cur.rev + 1, ts: Date.now(), who: body.who || '', what, trip }); return out(); }
  if (path === 'history') return { list };
  if (path === 'restore') { const h = list.find((x) => x.rev === body.rev); list.unshift({ rev: cur.rev + 1, ts: Date.now(), who: '', what: { act: 'restore', ts: h.ts }, trip: h.trip }); return out(); }
  if (path === 'invite') return { invite: 'preview' };
}`;
const seed = JSON.stringify(JSON.parse(r(tripFile, 'utf8'))).replace(/</g, '\\u003c');
writeFileSync(out, `<!DOCTYPE html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>九州之旅網站預覽</title>
<meta name="claude:search" content="Preview of a phone-first family trip website in Traditional Chinese, Japanese and English. Shows an overview, daily itinerary, bookings, editing and a plan lock, styled like blue Japanese road signs. Changes are not kept.">
<style>${r(new URL('../docs/app.css', import.meta.url), 'utf8')}</style></head><body><div id="app"></div>
<script type="module">
${strip('core.js')}
${strip('i18n.js')}
const SEED = ${seed};
${net}
${strip('app.js')}
</script></body></html>`);
