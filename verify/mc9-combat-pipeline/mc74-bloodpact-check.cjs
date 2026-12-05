// Targeted MC-074 blood-pact cycle check (corrected fill list: neutral
// in BOTH bonusAtk and maxhp). Boots the real game via vm-boot.cjs.
const { boot, gameScript } = require('/home/hatch/workspace/dungeon-crawler-worktrees/ws-mc9-sot/tests/harness/vm-boot.cjs');
const G = boot(gameScript());
G.resetRun('knight');
// Same fresh-player shape as the harness's freshPlayer(): 30/30.
const p = { x:1, y:1, hp:30, maxhp:30, weaponIdx:0, potions:2, flash:0,
  classId:'knight', classAtkBonus:0, classCritBonus:0, classDodgeBonus:0,
  relics:[], bonusMaxHp:0, bonusAtk:0, potionBonus:0, goldMult:1,
  critChance:0, dodgeChance:0, lifesteal:0, thorns:0,
  consumables:{ bomb:1, bandage:1, smoke:0 } };
G.applyRelic(p, 'blood-pact');
const atk1 = p.bonusAtk, hp1 = p.maxhp;
for (const id of ['vampiric-fang','lucky-coin','swift-boots','thornmail','golden-chalice','alchemists-flask','crimson-thirst','iron-spikes']) G.applyRelic(p, id);
const retired = !p.relics.includes('blood-pact');
const atkR = p.bonusAtk, hpR = p.maxhp;
G.applyRelic(p, 'blood-pact');
console.log(JSON.stringify({ retired, atk1, hp1, atkR, hpR, atkFinal: p.bonusAtk, hpFinal: p.maxhp }));
const ok = retired && atk1 === 4 && hp1 === 20 && atkR === 0 && hpR === 30 && p.bonusAtk === 4 && p.maxhp === 20;
console.log(ok ? 'BLOOD-PACT CYCLE PASS' : 'BLOOD-PACT CYCLE FAIL');
process.exit(ok ? 0 : 1);
