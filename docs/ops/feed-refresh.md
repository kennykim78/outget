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
   Then run `node scripts/dev/feed-diff.mjs`: it removes the rows an earlier eye check rejected (`scripts/dev/feed-drops.json`), writes `_workspace/feed-trial/aliexpress.clean.json` and lists only the new rows that the site would show; new rows its title rule already hides are only counted. `(!)` marks a photo rejected before for another animal. Look at the title and photo of each new row. For a wrong one, add its key (the text before the title) to `feed-drops.json` and run the command again.
4. On a new branch, copy `aliexpress.clean.json` over `server/product-feed/aliexpress.json`.
5. Run `node scripts/compliance-scan.mjs`, commit, open a PR, merge and deploy (`deploy.md`).
6. After the deploy, open one item page and confirm the rows and prices show. `node scripts/dev/live-check.mjs --launch --feed=<refresh date, YYYY-MM-DD>` checks the price check date and prints when the prices hide again.

## Turning it off

Remove `WS_PRODUCT_FEED` from the server `server.env` and restart. The feed pages and JSON then return 404 (`deploy.md`).
