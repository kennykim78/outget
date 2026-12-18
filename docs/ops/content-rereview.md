# Content re-review before expiry

Reviewed rows are shown for 180 days (`STALE_DAYS`, `server/src/engine/domain.ts`; day 181 is hidden).
The site is prerendered, so a static page changes at the next build and deploy.

## Dates (seed as of 2026-12-18)

| Last day shown | What | Rows |
|---|---|---|
| 2027-04-25 | one GENERAL_INFO row in `supply-requirements.json` (drafted 2026-10-27) | 1 |
| 2027-05-15 | every VERIFIED row (signed 2026-11-16) | 107 |
| 2027-05-21 | `budget-tips.json` checkedAt 2026-11-22 (all DRAFT today) | |
| 2027-05-22 | GENERAL_INFO animal types, care profiles, supply items, requirements (drafted 2026-11-23) | 54 |
| 2027-05-29 | `photos.json` licence check records | 124 |

Recompute these after any seed change. Start in the first week of April 2027.

`node scripts/dev/rereview-list.mjs --within 45` lists the rows that are due, with their source links.

## VERIFIED rows

1. List what expires: run `npm run seed:validate` (W-STALE appears after expiry; with #92, W-STALE-SOON 30 days before).
2. For each row, open its `source` links again. Fix the fact if the source changed; update `source[].accessedAt`.
3. Fill a check result file (`withsmall.review-check-result/v1`, see the header of
   `scripts/apply-review-signatures.mjs`) from the packet in `scripts/review-packets/`.
   The signer is a person (Kenny). Never write a signature or a date for someone who did not check.
4. `node scripts/apply-review-signatures.mjs --packet <p> --result <r> --dry-run`, then without `--dry-run`.
   It writes `server/seed` and the `seed-draft` copy and refreshes the signature manifest.
5. A changed fact needs a newer `verifiedAt`: `node scripts/seed-review-diff.mjs --base origin/main` (rule R4).
6. Rows that pass through `--stage review` (NEEDS_REVIEW) need their own merge before the final stage (R1, R2).

`AI_DRAFT` never becomes VERIFIED.

## GENERAL_INFO rows

They carry `draftedAt` and `crossCheck` instead of a signature. Repeat the cross-check against the
sources, record it, then move `draftedAt`. Do not move the date without repeating the check.

## Photos and tips

Re-open each licence page or article; update `checkedAt` only for the ones checked.

## Tests that move with the dates

Tests use a fixed reference day (`FIXTURE_AS_OF` in `server/src/__tests__/fixtures/prerender-seed.ts`,
plus `DWARF_PREVIEW_AS_OF` and the `NOW` values in the `seed.*` tests). A seed date after that day fails
many tests as a future date. Raise the reference day to the newest seed date in the same branch, and
regenerate the frozen baseline (`server/src/__tests__/fixtures/affiliate/gen-baseline.ts`). Plan this as
its own change, separate from code.

## After merging

Deploy (manual, see `deploy.md`) before 2027-04-25, then check one page per animal on the live site.
