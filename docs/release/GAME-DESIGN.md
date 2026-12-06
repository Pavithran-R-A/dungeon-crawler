# Game Design — commercial roguelike targets (DRAFT, Phase 3)

Identity to preserve: moss-covered ancient crypts, torch-lit exploration,
claustrophobic underground atmosphere, tactical turn-based combat,
procedural exploration, permanent death, the Bone King mythology.

## Baseline game (00d9424 — Phase 0 snapshot, NOT the current game)

> Correction 2026-12-06 (MC-090): this section is a Phase 0 snapshot.
> The current game has 25 floors, 5 biomes, 4 classes, relics,
> achievements, and a local-only save system (suspend/resume, settings,
> achievements, statistics — on-device only, never transmitted).

- 5 floors, 3 ordinary enemy types (Skeleton / Bat / Slime) + 1 boss
  (the Bone King, floor 5). Weapons: 5 tiers (Rusty → Kingsbane).
- Potions heal 16. Gold piles, potion drops (35% on kill), one weapon
  upgrade per floor 1–4. Boss: 50 HP, ATK 6, BONE SHATTER +4 every 4th turn.
- No classes, no relics, no biomes, no achievements, no save system.

## Commercial targets (mission §7 — targets, not checkboxes)

| Feature | Target | Notes |
|---|---|---|
| Dungeon floors | 15–25 | Keep 5-floor run as the "classic" mode? Decide in Phase 3 design. |
| Distinct biomes | 4–5 | Mossy crypt (base) + flooded depths / ember halls / bone vault / root warren (names provisional) |
| Ordinary enemy archetypes | 15–25 | Distinct attack behaviours, not reskins |
| Boss encounters | 4–6 | One per biome gate + final Bone King |
| Playable classes | 3–5 | Different playstyles (knight baseline; rogue/mage/cleric TBD) |
| Weapons | 20–30 | Trade-offs, not linear upgrades |
| Relics / artifacts | 30–50 | Build-defining combinations |
| Difficulty options | ≥3 | Novice / Delver / Nightmare (names provisional) |
| Achievements | 25–40 | |
| Environmental encounters | Meaningful procedural variety | Traps, hazards, secrets, elites, merchants, cursed items |

## Rules for Phase 3

- Never create repetitive filler merely to meet a number; reduce a target
  only with playtest/design evidence, documented here.
- Every system must contribute meaningful decisions, replayability, or
  atmosphere. No complexity for its own sake.
- Study Brogue / Shattered Pixel Dungeon / Crown Trick / DCSS principles;
  do not copy artwork, code, characters, narrative, or protected expression.
- Fair monetisation only: premium one-time purchase preferred; no ads,
  microtransactions, loot boxes, or mandatory accounts without an explicit
  owner decision.
