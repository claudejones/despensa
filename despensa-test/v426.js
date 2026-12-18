/* v4.26 — the catalogue and the sync patch, checked against the live build.

   Written on 14 Nov after a container reset took the working suite with it.
   What came back was an archive of 4.9-era copies that test functions the app
   no longer has, so this file is not a restoration — it is current coverage
   for the thing that actually changed: catalogue data and a sync patch.

   Everything here is derived. No item count, no price, no receipt total is
   typed in: the figures come from catalogue.js and sync/latest.json at run
   time, so this keeps holding after the next shop. The one literal is the
   14 Nov receipt total, and it is here precisely so that a patch which stops
   tying cannot reach a phone quietly. */
const { chromium } = require('playwright');
const fs = require('fs');

const PATCH = JSON.parse(fs.readFileSync(
  require('path').resolve(__dirname, '..') + '/sync/latest.json', 'utf8'));
/* The printed figures for every trip reconciled so far. This replaces a
   hardcoded 14 Nov total, which did its job once and then went stale the
   moment the next shop happened — and a literal that must be edited monthly
   gets edited to match whatever the patch says, which is no check at all.
   Keyed by trip id, so it also catches a patch overwriting the wrong trip:
   the figures simply will not match. */
const PAPER = JSON.parse(fs.readFileSync(__dirname + '/receipts.json', 'utf8'));
const REPO  = require('path').resolve(__dirname, '..');
const CAT   = fs.readFileSync(REPO + '/despensa-src/catalogue.js', 'utf8');

(async () => {
  const b = await chromium.launch({});
  const pg = await b.newPage({ viewport: { width: 390, height: 844 } });
  pg.setDefaultTimeout(6000);
  const errs = [];
  pg.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
  pg.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE: ' + m.text()); });
  await pg.goto('file:///home/claude/despensa/index.html');
  await pg.waitForTimeout(1200);

  let fails = 0;
  const step = async (l, fn) => {
    try { await fn(); console.log('  ok  ' + l); }
    catch (e) { fails++; console.log('FAIL  ' + l + ' — ' + e.message); }
  };

  console.log('--- the build reaches the phone ---');

  await step('the app boots with no error and seeds itself', async () => {
    const r = await pg.evaluate(() => ({
      items: Object.keys(S.items).length, trips: S.trips.length,
      catFP: S.catFP, liveFP: CAT_FP, ver: APP_VERSION }));
    if (r.items < 100) throw new Error('only ' + r.items + ' items seeded');
    if (r.catFP !== r.liveFP) throw new Error('catalogue fingerprint did not take');
    console.log('      ' + r.ver + ' · ' + r.items + ' items · ' + r.trips + ' trips · fp ' + r.catFP);
  });

  await step('every catalogue entry the source declares is live', async () => {
    const want = [...CAT.matchAll(/\bes:"((?:[^"\\]|\\.)*)"/g)].map(m => m[1])
      .filter(n => n !== 'chedraui' && n !== 'dac');
    const got = await pg.evaluate(() => Object.values(S.items).map(i => i.es));
    const missing = want.filter(n => !got.includes(n));
    if (missing.length) throw new Error(missing.length + ' never arrived, e.g. ' + missing[0]);
    console.log('      ' + want.length + ' declared, ' + want.length + ' live');
  });

  await step('no entry carries a price of zero or nothing', async () => {
    const bad = await pg.evaluate(() => Object.values(S.items)
      .filter(i => i.active && !(i.p > 0)).map(i => i.es));
    if (bad.length) throw new Error(bad.join(', '));
  });

  console.log('--- the sync patch ---');

  await step('the patch names a trip id, never a seeded one', async () => {
    const ids = Object.keys(PATCH.trips).concat(PATCH.removeTrips || []);
    const seeded = ids.filter(i => i.indexOf('seed-') === 0);
    if (seeded.length) throw new Error('names seeded data: ' + seeded.join(', '));
    if (!ids.length) throw new Error('patch carries no trip');
  });

  await step('its lines tie to the receipt total, to the centavo', async () => {
    const id = Object.keys(PATCH.trips)[0];
    const t = PATCH.trips[id];
    const paper = PAPER[id];
    if (!paper)
      throw new Error('trip ' + id + ' is not in receipts.json — record its ' +
                      'printed figures there as part of the reconciliation, or ' +
                      'this suite is checking the patch against itself');
    const sum = Math.round(t.lines.reduce((s, l) => s + l.lineMXN, 0) * 100) / 100;
    if (Math.abs(sum - t.receiptTotal) > 0.005)
      throw new Error('lines ' + sum.toFixed(2) + ' vs receipt ' + t.receiptTotal.toFixed(2));
    if (Math.abs(t.receiptTotal - paper.total) > 0.005)
      throw new Error('patch says ' + t.receiptTotal + ', the ' + paper.date +
                      ' paper says ' + paper.total);
    const pos = Math.round(t.lines.filter(l => l.lineMXN > 0)
                  .reduce((s, l) => s + l.lineMXN, 0) * 100) / 100;
    if (Math.abs(pos - paper.subtotal) > 0.005)
      throw new Error('subtotal ' + pos.toFixed(2) + ', the paper says ' + paper.subtotal);
    if (t.offList !== 0) throw new Error('offList is ' + t.offList + ', a reconciled trip owes nothing');
    if (Math.abs(t.listed - t.receiptTotal) > 0.005) throw new Error('listed != receiptTotal');
    console.log('      ' + paper.date + ': ' + t.lines.length + ' lines · MX$' +
                sum.toFixed(2) + ' · US$' + t.totalUSD);
  });

  await step('a discount is its own line, never netted into an item', async () => {
    const t = PATCH.trips[Object.keys(PATCH.trips)[0]];
    const neg = t.lines.filter(l => l.lineMXN < 0);
    const paper = PAPER[Object.keys(PATCH.trips)[0]];
    /* A shop with no promotion that day is ordinary. The ledger says whether
       to expect one, so a clean receipt stops reading as a broken patch. */
    if (!paper.discount) {
      if (neg.length)
        throw new Error(neg.length + ' discount lines, but the ' + paper.date +
                        ' paper shows no promotion');
      console.log('      no promotion on this receipt, and none invented');
      return;
    }
    if (!neg.length)
      throw new Error('the ' + paper.date + ' paper shows ' + paper.discount +
                      ' off, and the patch carries no discount line');
    const sum = Math.round(-neg.reduce((s, l) => s + l.lineMXN, 0) * 100) / 100;
    if (Math.abs(sum - paper.discount) > 0.005)
      throw new Error('discounts total ' + sum.toFixed(2) + ', the paper says ' + paper.discount);
    console.log('      ' + neg.length + ' discount lines, MX$' + sum.toFixed(2));
  });

  await step('every priced line resolves to a real catalogue item', async () => {
    const t = PATCH.trips[Object.keys(PATCH.trips)[0]];
    const ids = t.lines.filter(l => l.lineMXN >= 0).map(l => l.id);
    const orphans = await pg.evaluate(xs => xs.filter(i => !S.items[i]), ids);
    if (orphans.length) throw new Error('orphan lines: ' + orphans.join(', '));
  });

  await step('a weighed line carries its weight and its rate', async () => {
    const t = PATCH.trips[Object.keys(PATCH.trips)[0]];
    const w = t.lines.filter(l => l.kg);
    if (!w.length) throw new Error('no weighed lines');
    const bad = w.filter(l => !(l.rate > 0) || Math.abs(l.kg * l.rate - l.lineMXN) > 0.02);
    if (bad.length) throw new Error(JSON.stringify(bad[0]));
    console.log('      ' + w.length + ' weighed lines, each reproducing its own line total');
  });

  await step('the patch applies, and the trip lands once', async () => {
    const r = await pg.evaluate(p => {
      const before = S.trips.length;
      syncApply(p, syncPlan(p));
      const id = Object.keys(p.trips)[0];
      return { before, after: S.trips.length,
               hits: S.trips.filter(t => t.id === id).length,
               spend: spendOf(S.trips.filter(t => t.id === id)[0]) };
    }, PATCH);
    if (r.hits !== 1) throw new Error('the trip appears ' + r.hits + ' times');
    const want = PAPER[Object.keys(PATCH.trips)[0]].total;
    if (Math.abs(r.spend - want) > 0.005)
      throw new Error('spend reads ' + r.spend + ', paper says ' + want);
    console.log('      ' + r.before + ' trips -> ' + r.after + ', counted once at MX$' + r.spend.toFixed(2));
  });

  await step('applying it twice changes nothing', async () => {
    const r = await pg.evaluate(p => {
      const before = S.trips.length;
      syncApply(p, syncPlan(p));
      return { before, after: S.trips.length };
    }, PATCH);
    if (r.before !== r.after) throw new Error(r.before + ' -> ' + r.after + ' on a replay');
  });

  await step('its syncId is the one the ledger records, and the highest yet', async () => {
    /* A published syncId is immutable. The app applies a patch only when its
       id EXCEEDS what the phone stored, so editing a patch in place after
       someone has applied it is a change that can never arrive — which is
       what happened to patch 9, and it reached a phone before anyone noticed.
       A correction gets a new id. Recording the id per trip makes that
       visible here rather than three weeks later. */
    const id = Object.keys(PATCH.trips)[0];
    const paper = PAPER[id];
    if (paper.syncId === undefined)
      throw new Error('receipts.json does not record a syncId for ' + id);
    if (PATCH.syncId !== paper.syncId)
      throw new Error('patch is #' + PATCH.syncId + ', the ledger says #' + paper.syncId +
                      ' — one of them was changed without the other');
    const others = Object.keys(PAPER).filter(k => k.indexOf('trip-') === 0 && k !== id)
                         .map(k => PAPER[k].syncId).filter(n => n !== undefined);
    const highest = Math.max.apply(null, others.concat([0]));
    if (!(PATCH.syncId > highest))
      throw new Error('#' + PATCH.syncId + ' is not above every id already published (#' +
                      highest + '); a phone that applied that one would ignore this');
    console.log('      patch #' + PATCH.syncId + ', above every id published before it');
  });

  await step('a catalogue correction can shorten a history', async () => {
    /* A rebuild keeps the phone's history when it is LONGER than the shipped
       one, so a point removed from catalogue.js survives on a phone that
       already has it. Only a patch can take it back out. */
    const c = PATCH.catalogue || {};
    const ids = Object.keys(c).filter(k => Array.isArray(c[k].hist));
    if (!ids.length) { console.log('      no history rewritten in this patch'); return; }
    const bad = await pg.evaluate(xs => xs.filter(i => !S.items[i]), ids);
    if (bad.length) throw new Error('rewrites history for unknown items: ' + bad.join(', '));
    const shapes = ids.filter(i => c[i].hist.some(h =>
      typeof h !== 'object' || !h.d || typeof h.p !== 'number'));
    if (shapes.length)
      throw new Error('history points must be {d, p, shop} objects: ' + shapes.join(', '));
    const r = await pg.evaluate(p => {
      syncApply(p, syncPlan(p));
      const id = Object.keys(p.catalogue)[0];
      return { n: S.items[id].hist.length, want: p.catalogue[id].hist.length, es: S.items[id].es };
    }, PATCH);
    if (r.n !== r.want)
      throw new Error(r.es + ' kept ' + r.n + ' points, the patch sent ' + r.want);
    console.log('      ' + r.es + ' trimmed to ' + r.n + ' point(s)');
  });

  await step('a corrected trip REPLACES the one already stored', async () => {
    /* The case that bit on 18 Dec: a phone had already applied the previous
       patch, so the trip was present when the corrected one arrived. If
       syncApply skipped a trip it already held, the correction would land
       nowhere and still look applied. It replaces, and this proves it on the
       stored state rather than on a clean boot. */
    const id = Object.keys(PATCH.trips)[0];
    const want = PATCH.trips[id].lines.map(l => l.id).join('|');
    const r = await pg.evaluate(([p, tid]) => {
      /* Each fetch parses its own object, and syncApply stores the trip it is
         handed BY REFERENCE. Applying the same in-memory patch twice would
         mean mutating the stored trip also mutates the patch, so the second
         apply would hand back the corruption. Parse a separate copy for the
         first apply, as a real second fetch would. */
      const first = JSON.parse(JSON.stringify(p));
      syncApply(first, syncPlan(first));
      const t = S.trips.find(x => x.id === tid);
      const was = p.trips[tid].lines.length;
      t.lines[0].id = 'wrong-item-id';     /* as a stale patch would leave it */
      t.lines.push({ id: 'phantom', es: 'x', lineMXN: 0 });
      S.syncId = p.syncId - 1;             /* and the phone one patch behind */
      syncApply(p, syncPlan(p));
      const after = S.trips.find(x => x.id === tid);
      return { ids: after.lines.map(l => l.id).join('|'), was: was,
               n: after.lines.length, dupes: S.trips.filter(x => x.id === tid).length };
    }, [PATCH, id]);
    if (r.dupes !== 1) throw new Error('the trip is stored ' + r.dupes + ' times');
    if (r.n !== r.was) throw new Error('left ' + r.n + ' lines, the patch has ' + r.was);
    if (r.ids !== want) throw new Error('the stored lines were not replaced by the patch\'s');
    console.log('      a stale copy of the trip is overwritten, not merged or skipped');
  });

  console.log('--- retiring a one-off entry ---');

  /* Every reconciliation that turned an aisle-typed line into a proper
     catalogue entry left the ad-hoc original on the phone. Eighteen of them
     had piled up, one with no price at all, before a patch could remove any.
     These assertions exist so that backlog cannot rebuild. */

  await step('a retired id is never a catalogue entry', async () => {
    const ids = PATCH.removeItems || [];
    if (!ids.length) { console.log('      nothing retired in this patch'); return; }
    const clash = await pg.evaluate(xs => xs.filter(i => S.items[i] && !S.items[i].custom), ids);
    if (clash.length)
      throw new Error('would retire catalogue entries the build owns: ' + clash.join(', '));
    console.log('      ' + ids.length + ' named for retirement');
  });

  await step('applying it removes them, and leaves the catalogue alone', async () => {
    const ids = PATCH.removeItems || [];
    if (!ids.length) return;
    const r = await pg.evaluate(p => {
      /* plant one of each so the assertion holds whatever the phone has */
      S.items['probe-custom-x1y2'] = { id: 'probe-custom-x1y2', es: 'Probe custom',
        en: 'probe', cat: 'pantry', q: 1, p: 1, active: true, hist: [], custom: true };
      const real = Object.keys(S.items).filter(i => !S.items[i].custom)[0];
      const q = JSON.parse(JSON.stringify(p));
      q.removeItems = (q.removeItems || []).concat(['probe-custom-x1y2', real]);
      const before = Object.keys(S.items).length;
      const plan = syncPlan(q);
      syncApply(q, plan);
      return { gone: !S.items['probe-custom-x1y2'], realKept: !!S.items[real],
               real: real, refused: plan.refused, dropped: plan.dropped.length,
               before: before, after: Object.keys(S.items).length };
    }, PATCH);
    if (!r.gone) throw new Error('the custom probe survived');
    if (!r.realKept) throw new Error('it deleted the catalogue entry ' + r.real);
    if (r.refused < 1) throw new Error('deleting a catalogue entry was not refused');
    console.log('      ' + r.dropped + ' dropped, ' + r.refused +
                ' refused · ' + r.before + ' items -> ' + r.after);
  });

  await step('a retired item takes no trip history with it', async () => {
    /* A line carries its own es, cat and amount, so the money survives the
       item that was once behind it. */
    const bad = await pg.evaluate(() => {
      const out = [];
      S.trips.forEach(t => (t.lines || []).forEach(l => {
        if (!l.es || l.lineMXN === undefined || l.lineMXN === null || !l.cat)
          out.push(t.id + ' / ' + (l.id || '?'));
      }));
      return out;
    });
    if (bad.length) throw new Error(bad.length + ' lines lost their data, e.g. ' + bad[0]);
    const spend = await pg.evaluate(() =>
      Math.round(S.trips.reduce((s, t) => s + spendOf(t), 0) * 100) / 100);
    if (!(spend > 0)) throw new Error('total spend collapsed to ' + spend);
    console.log('      every line intact, MX$' + spend.toFixed(2) + ' across every trip');
  });

  console.log('--- nothing broken on the way through ---');

  await step('no NaN, undefined or null on any tab', async () => {
    for (const s of ['dash', 'cat', 'hist', 'set']) {
      await pg.click('#tabs [data-go="' + s + '"]');
      await pg.waitForTimeout(400);
      const t = await pg.evaluate(() => document.body.innerText);
      const m = t.match(/NaN|undefined|\bnull\b/);
      if (m) throw new Error(s + ' shows ' + m[0]);
    }
  });

  await step('nothing overflows the viewport', async () => {
    const w = await pg.evaluate(() => document.documentElement.scrollWidth);
    if (w > 390) throw new Error('scrollWidth ' + w);
  });

  await step('a weighed item still does not multiply its money', async () => {
    const bad = await pg.evaluate(() => Object.keys(S.items)
      .filter(id => S.items[id].active && S.items[id].p > 0 && byWeight(S.items[id]))
      .filter(id => lineTotal(S.items[id], { q: 1, paid: null })
                 !== lineTotal(S.items[id], { q: 6, paid: null })));
    if (bad.length) throw new Error(bad.length + ' multiply again, e.g. ' + bad[0]);
  });

  console.log('\nerrors: ' + (errs.length ? errs.join('\n  ') : 'none'));
  if (!fails && !errs.length) console.log('\nall passed');
  await b.close();
  process.exit(fails || errs.length ? 1 : 0);
})();
