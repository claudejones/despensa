# Despensa tests

**Run them from this directory**, in the repo:

    cd despensa-test && for f in *.js; do node "$f" || echo "FAIL $f"; done

Judge by **exit code**, never by grepping output for "fail" — several suites
print the word legitimately, and one's passing assertion is a deliberate
`BUILD FAILED`. A grep-based runner once reported a clean sweep over real
failures.

Do not copy them somewhere else to run. `v426` spent three reconciliations
validating the live build against a stale `/home/claude/despensa-src/`
left over from before the sources moved into the repo. The two files agreed,
so it never said anything — until a merge made them differ. Paths are
`__dirname`-relative now, which only works in place.

Nothing hardcodes a browser path: Playwright is asked where its own Chromium
is, because a hardcoded path is the same mistake as a hardcoded total — it
passed for months, then a new container moved Chromium and every suite died.

Nothing hardcodes an item count, a price or a receipt total either. The
printed figures live in `receipts.json`, one row per reconciled trip; `v426`
checks the live patch against the row for its own trip id, so it also catches
a patch overwriting the wrong trip, and fails loudly when a reconciliation
forgets to record the paper.

## The suites

| file | what it holds in place |
|---|---|
| `run.js` | broad smoke — the app boots, every screen renders, no NaN |
| `currency.js` | each figure converted once, at its own trip's rate |
| `categories.js` | one denominator per row, One-offs, the drill-down, `S.catFix` surviving a rebuild |
| `quicktrips.js` | real money everywhere, never a basket average or a duplicate |
| `sheets.js` | the overlay contract — sticky title, close target, one picker at a time |
| `v425.js` | price history records only what was observed |
| `v426.js` | the catalogue, the sync patch, and retiring an aisle-typed entry |
| `v427.js` | variant families group the list, open by default, and hold no money |
| `v428.js` | fixed chrome keeps off the content |

Named for what they test rather than for a version, because a version number
stops meaning anything the moment the file it described is gone.

## What is still uncovered

Honest list, so nine green suites are not mistaken for complete coverage:
restock cadence and the three-purchase minimum, catalogue name resolution
(longest-prefix and reverse match), tab navigation and the back behaviour,
and the month-by-month chart's own rendering.

## stale/

These test an app that no longer exists. Kept as a record of what was being
checked when a container reclaim took the originals. **Do not run them**: one
deleted `sync/latest.json` on the run that uncovered all this.
