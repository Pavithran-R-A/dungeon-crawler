// W-RELIC-CHOICE probe: count relic offers the bot actually sees / replaces /
// rejects on Delver seeds 13-24, to decide whether the one allowed
// adjustment should be a bot-policy tweak or nothing (arm exhausted).
// Reuses the sweep's boot + entry point; wraps G.offerRelic /
// G.resolveRelicOffer AFTER boot (internal calls resolve through the
// vm global, so the wrap intercepts them — validated by counters > 0).
const { boot, script } = require('./vm-boot.cjs');
const bot = require('./skilled-bot.cjs');
const measure = require('./mc9-measure.cjs');
const HARD_CEILING = 3000, ITER_CAP = 20000;
const cells = []; // per-cell outcome/floors to validate vs the sweep JSON (argv[2])
const stats = {
  runs: 0, offers: 0, replaced: 0, rejected: 0,
  bySource: {}, replacedBySource: {}, rejectedBySource: {},
  unidentified: 0, unidentifiedRejected: 0,
  identifiedRejectedGap: [], // incoming - weakest for identified rejects
  identifiedReplacedGap: [],
  offersPerRun: [], runsWithOffer: 0, runsAtCap: 0,
};
for (let seed = 13; seed <= 24; seed++) {
  for (const cls of ['knight', 'rogue', 'acolyte', 'ranger']) {
    const G = boot(script);
    const s = { offers: 0, replaced: 0, rejected: 0 };
    const origOffer = G.offerRelic;
    const origResolve = G.resolveRelicOffer;
    // Signatures are offerRelic(p, id, opts) and
    // resolveRelicOffer(p, choice) — an earlier revision wrapped them
    // as (id, opts) / (action), which dropped opts (all sources read
    // "field") and forced every resolve to reject (choice=undefined).
    G.offerRelic = function (p, id, opts) {
      const before = G.player && G.player.pendingRelicOffer;
      const out = origOffer.call(G, p, id, opts);
      const offer = G.player && G.player.pendingRelicOffer;
      if (offer && offer !== before) {
        stats.offers++; s.offers++;
        stats.bySource[offer.source] = (stats.bySource[offer.source] || 0) + 1;
        if (offer.unidentified) stats.unidentified++;
      }
      return out;
    };
    G.resolveRelicOffer = function (p, choice) {
      const offer = G.player && G.player.pendingRelicOffer;
      let gap = null, unid = false;
      if (offer) {
        unid = !!offer.unidentified;
        if (!unid && G.relicValue) {
          const vals = G.player.relics.map(r => G.relicValue(r));
          gap = G.relicValue(offer.id) - Math.min.apply(null, vals);
        }
      }
      const out = origResolve.call(G, p, choice);
      if (offer && out && out.ok) {
        if (choice && choice.action === 'replace') {
          stats.replaced++; s.replaced++;
          stats.replacedBySource[offer.source] = (stats.replacedBySource[offer.source] || 0) + 1;
          if (gap !== null) stats.identifiedReplacedGap.push(+gap.toFixed(2));
        } else {
          stats.rejected++; s.rejected++;
          stats.rejectedBySource[offer.source] = (stats.rejectedBySource[offer.source] || 0) + 1;
          if (unid) stats.unidentifiedRejected++;
          if (gap !== null) stats.identifiedRejectedGap.push(+gap.toFixed(2));
        }
      }
      return out;
    };
    measure.startSeededRun(G, cls, 'delver', seed);
    const ctx = { rng: bot.mulberry32((seed * 2654435761) ^ (3 + 1) * 40503), tradedFloor: 0 };
    let iters = 0;
    while (G.gameState === 'playing' && G.turnCount < HARD_CEILING && iters < ITER_CAP) {
      iters++;
      bot.stepSkilledV12(G, ctx);
    }
    stats.runs++;
    stats.offersPerRun.push(s.offers);
    if (s.offers > 0) stats.runsWithOffer++;
    if (G.player && G.player.relics && G.player.relics.length >= 8) stats.runsAtCap++;
    cells.push({ seed, class: cls, outcome: G.gameState, floorsReached: G.floorNum });
  }
}
const sweep = JSON.parse(require('fs').readFileSync(process.argv[2], 'utf8'));
let mism = 0;
for (const c of cells) {
  const r = sweep.results.find(x => x.seed === c.seed && x.class === c.class && x.difficulty === 'delver');
  if (!r || r.outcome !== c.outcome || r.floorsReached !== c.floorsReached) {
    mism++;
    if (mism <= 10) console.log('TRAJECTORY MISMATCH', JSON.stringify(c), 'sweep:', r ? r.outcome + '/' + r.floorsReached : 'none');
  }
}
console.log('trajectory mismatches vs sweep:', mism, '/', cells.length);
const mean = a => a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2) : null;
console.log(JSON.stringify({
  runs: stats.runs,
  runsAtCap: stats.runsAtCap,
  runsWithOffer: stats.runsWithOffer,
  offers: stats.offers,
  replaced: stats.replaced,
  rejected: stats.rejected,
  bySource: stats.bySource,
  replacedBySource: stats.replacedBySource,
  rejectedBySource: stats.rejectedBySource,
  unidentified: stats.unidentified,
  unidentifiedRejected: stats.unidentifiedRejected,
  meanOffersPerRun: mean(stats.offersPerRun),
  meanOffersPerRunWithOffer: mean(stats.offersPerRun.filter(n => n > 0)),
  maxOffersOneRun: Math.max.apply(null, stats.offersPerRun),
  meanIdentifiedReplacedGap: mean(stats.identifiedReplacedGap),
  meanIdentifiedRejectedGap: mean(stats.identifiedRejectedGap),
  identifiedRejectedGaps: stats.identifiedRejectedGap,
  identifiedReplacedGaps: stats.identifiedReplacedGap,
}, null, 1));
