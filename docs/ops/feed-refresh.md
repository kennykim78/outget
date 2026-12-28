# Product feed: manual refresh

The feed is a static file (`server/product-feed/aliexpress.json`). Nothing refreshes it automatically (automatic refresh is not approved).

## How fast it goes stale

Counted from the oldest `generatedAt` / row `fetchedAt` in the file (`server/src/engine/feed-types.ts`):

| Age | Effect on the site |
|---|---|
| over 72 hours | prices are hidden |
| over 168 hours | the whole feed block is removed |

To keep prices visible, refresh every 3 days. To keep the block, refresh at least weekly.

## Before the first run

- Kenny has approved turning the feed on (see `deploy.md` for the variables).
- `terms.checkedAt` and `terms.displayFields` are filled in `server/product-feed/aliexpress.json`. The date is valid for 90 days. Only Kenny decides these values.
- `server/.env` has `ALIEXPRESS_APP_KEY`, `ALIEXPRESS_APP_SECRET`, `ALIEXPRESS_TRACKING_ID`. Never print or commit the values.

## Each refresh

1. Build the server: `npm run build -w server`
2. Generate a trial file: `node scripts/dev/gen-product-feed.mjs --live`
   It writes `_workspace/feed-trial/aliexpress.json` only, never `server/product-feed/`.
   Exit 3 means a key is missing; exit 4 means the terms date is missing.
3. Check by eye: `node scripts/dev/feed-review.mjs` prints the file age and a tick list of titles per item. Titles must belong to the item and the animal; title filtering can miss rows. Run it on `server/product-feed/aliexpress.json` to see how long the live file has left.
   Then run `node scripts/dev/feed-diff.mjs`: it removes the rows an earlier eye check rejected (`scripts/dev/feed-drops.json`), writes `_workspace/feed-trial/aliexpress.clean.json` and lists only the new rows that the site would show; new rows its title rule already hides are only counted. Rows of `GENERAL_INFO` animals (parrots, robo hamster) are left out of the file, because the site shows no products for them; when such an animal becomes `VERIFIED`, all its rows are listed for checking. `(!)` marks a photo rejected before for another animal. Look at the title and photo of each new row. `node scripts/dev/feed-sheet.mjs` puts the new photos on one numbered page, `_workspace/feed-trial/sheet.html`, to open in a browser (`--all` for every shown row) and prints their keys. Zoom in on photos with text: a phone number, messenger ID or web address on the photo means the row must go, and the title rule cannot see it. If the photo shows a size below the animal's minimum, add its file name and size to `server/src/engine/feed-photo-size.ts`: the row then goes to the bottom of the list with 「이 동물엔 작아요」 and is never recommended. For a wrong one, add its key (the text before the title) to `feed-drops.json` and run the command again.
   `WARNING` lines name each animal and item that lost all or over half of its rows, and count rows without a price. A failed call is skipped and the script still ends normally, so look for skipped calls in the output of step 2 before accepting a loss.
4. On a new branch, copy `aliexpress.clean.json` over `server/product-feed/aliexpress.json`.
5. Build with the feed on and scan, as the deploy does (CI builds with the feed off, so bad rows would first show up in the deploy). In Git Bash:

   ```sh
   npm run build -w client && npm run build -w server
   export NODE_ENV=production SITE_ORIGIN=https://withsmall.kr WS_INDEXABLE=1 WS_PRODUCT_FEED=public WS_AFFILIATE_ORIGINS=https://withsmall.kr
   node scripts/prerender.mjs && node scripts/precompress.mjs && node scripts/compliance-scan.mjs --require-output
   find client/dist -name index.feed.html | wc -l
   unset NODE_ENV SITE_ORIGIN WS_INDEXABLE WS_PRODUCT_FEED WS_AFFILIATE_ORIGINS
   ```

   The scan must end with 0 FAIL and the count must not be 0 (186 on 2026-12-24): with a missing variable the feed stays off without an error. Then commit, open a PR, merge and deploy (`deploy.md`).
6. After the deploy, open one item page and confirm the rows and prices show. `node scripts/dev/live-check.mjs --launch --feed=<refresh date, YYYY-MM-DD>` checks the price check date and prints when the prices hide again.

## Turning it off

Remove `WS_PRODUCT_FEED` from the server `server.env` and restart. The feed pages and JSON then return 404 (`deploy.md`).

## Automatic refresh (`scripts/dev/auto-refresh.mjs`)

Runs the steps above unattended, in a clone nobody else works in. Not scheduled by this repository; registering a schedule needs Kenny's approval. `server/.env` stays where it is, or pass `--env-file FILE`.

- Acts only when the feed on `origin/main` is 44 hours old or more.
- Publishes only rows listed in `scripts/dev/feed-approved.json` (same key and same title). New rows are written to `_workspace/auto-refresh/held-<date>.json`; after an eye check, add their `key` and `title` to the list. Do the same after a manual refresh, or the next automatic run drops the new rows.
- Stops without deploying on: a failed command or skipped API call, an animal/item slot emptied or down over half, total under 70% of the current file, a row without price, scan FAIL or 0 feed pages, a change beyond the feed JSON, CI not green, `main` moved, or a dirty tree. A failed live check is reported only (no retry, no rollback).
- Also stops unless the last run that touched the server was a successful deploy, and everything since that commit is the feed JSON. Any other change on `main`, except `scripts/dev/feed-approved.json`, needs a manual deploy first. It dispatches `deploy.yml` with `expected_sha`, which fails if `main` moved. Unreadable feed timestamps stop the run. Child output is not logged.
- Two failed runs in a row pause it until `--reset`. A stop after the merge leaves `main` fresh but the site old: deploy by hand.
- `--dry-run [--trial FILE]` runs no command and calls no API; it judges an existing trial file.
- Log, state and lock: `_workspace/auto-refresh/`.
