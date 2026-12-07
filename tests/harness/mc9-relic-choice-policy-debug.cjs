// Focused debug: boot one Delver run, step until a relic offer is
// pending, then call bot.relicChoiceForOffer directly and print the
// choice + the values it sees. Isolates the policy from resolve.
const { boot, script } = require('./vm-boot.cjs');
const bot = require('./skilled-bot.cjs');
const measure = require('./mc9-measure.cjs');
const seed = 13, cls = 'knight';
const G = boot(script);
measure.startSeededRun(G, cls, 'delver', seed);
const ctx = { rng: bot.mulberry32((seed * 2654435761) ^ (3 + 1) * 40503), tradedFloor: 0 };
let iters = 0, seen = 0;
while (G.gameState === 'playing' && G.turnCount < 3000 && iters < 20000 && seen < 5) {
  iters++;
  bot.stepSkilledV12(G, ctx);
  if (G.player && G.player.pendingRelicOffer) {
    const offer = G.player.pendingRelicOffer;
    const choice = bot.relicChoiceForOffer(G);
    const vals = (G.player.relics || []).map(id => ({ id, v: G.relicValue(id) }));
    console.log(JSON.stringify({
      floor: G.floorNum, turn: G.turnCount,
      offerId: offer.id, offerVal: G.relicValue(offer.id),
      unidentified: offer.unidentified, source: offer.source,
      carried: vals,
      weakest: vals.length ? vals.reduce((a, b) => b.v < a.v ? b : a) : null,
      choice,
    }));
    seen++;
    // Resolve with the bot's own choice so the run continues naturally.
    if (choice) G.dispatchAction('relicOffer', choice);
  }
}
console.log('done, offers examined:', seen, 'gameState:', G.gameState, 'floor:', G.floorNum);
