# kumamoto2027

A phone-first trip website in 中文, 日本語 and English. The pages are on GitHub Pages. The trip itself lives in a private Google Sheet.

**This repository is public. Never commit the itinerary, booking numbers, or the invite link.** `.gitignore` blocks `*.trip.json`, `*.xlsx` and `private/`.

## Set up (once)

1. Open https://script.google.com/create in a browser.
2. Replace everything in the editor with [`apps-script/Code.gs`](apps-script/Code.gs) and save. The script creates its own private Google Sheet, "Trip site data", during step 6.
3. **Deploy → New deployment → Web app**. Execute as **Me**, access **Anyone**. Approve the permissions and copy the address ending in `/exec`.
4. Put that address in [`docs/config.js`](docs/config.js) and commit.
5. In this repository, **Settings → Pages → Deploy from a branch → `main` / `docs`**.
6. Open the site and paste the itinerary JSON. It then opens at your private editing link: save that link, it is the only key.
7. In 設定, copy the family link and send it to the group. It is view-only.

"Anyone" lets phones reach the script. The script still shows nothing without one of the two links.

## How it works

- The last 200 versions are kept in the sheet's `data` tab and can be restored from 設定. Don't edit that tab by hand.
- Photos are linked from Wikimedia Commons with credit, the trip map is MapLibre (`docs/vendor`, BSD) with OpenStreetMap data from OpenFreeMap and roads from the public OSRM server, single places are Google Maps embeds, and icons are Phosphor (MIT). An item stores its photo and pin as two links labelled `[photo]` and `[geo]`, and its head count and hotel rooms as one labelled `[book]`. Add `?update` before the `#` of the editing link to change several items at once.
- The site opens with the last saved copy when there is no signal.
- Lost editing link: in Apps Script, **Project Settings → Script Properties**, delete `code`, then repeat step 6.

## Develop

Needs only Node 22. `npm run dev` serves everything on http://localhost:8787 with a stand-in for Google. `npm test` runs the tests. After changing `docs/core.js` or `server/server.js`, run `npm run build`, paste `Code.gs` into Apps Script again, and use **Deploy → Manage deployments → Edit → New version** so the address stays the same.
