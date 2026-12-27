# kumamoto2027

A phone-first trip website in 中文, 日本語 and English. The pages are on GitHub Pages. The trip itself lives in a private Google Sheet.

**This repository is public. Never commit the itinerary, booking numbers, or the invite link.** `.gitignore` blocks `*.trip.json`, `*.xlsx` and `private/`.

## Set up (once)

1. Open https://script.google.com/create in a browser.
2. Replace everything in the editor with [`apps-script/Code.gs`](apps-script/Code.gs) and save. The script creates its own private Google Sheet, "Trip site data", during step 6.
3. **Deploy → New deployment → Web app**. Execute as **Me**, access **Anyone**. Approve the permissions and copy the address ending in `/exec`.
4. Put that address in [`docs/config.js`](docs/config.js) and commit.
5. In this repository, **Settings → Pages → Deploy from a branch → `main` / `docs`**.
6. Open the site straight away, choose the `.trip.json` file and set an organiser password. Whoever does this first becomes the organiser.
7. In 設定, tap 複製邀請連結 and send the link to the group.

"Anyone" lets phones reach the script. The script still refuses to show or change anything without the invite link or an organiser sign-in.

## How it works

- Anyone with the invite link can view, and can edit until the organiser locks the plan. The lock is enforced by the script.
- The last 200 versions are kept in the sheet's `data` tab and can be restored from 設定 → 修改紀錄. Don't edit that tab by hand.
- The site opens with the last saved copy when there is no signal.
- Forgotten organiser password: in Apps Script, **Project Settings → Script Properties**, delete `code`, then open the site and set it up again with a trip file.

## Develop

Needs only Node 22. `npm run dev` serves everything on http://localhost:8787 with a stand-in for Google. `npm test` runs the tests. After changing `docs/core.js` or `server/server.js`, run `npm run build`, paste `Code.gs` into Apps Script again, and use **Deploy → Manage deployments → Edit → New version** so the address stays the same.
