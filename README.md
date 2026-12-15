# Alpha Dungeon

[![Play today's blind daily seed](https://img.shields.io/badge/PLAY_TODAY%27S_BLIND_DAILY_SEED-08090d?style=for-the-badge&color=00ad73)](https://eclin-hub.github.io/alpha-dungeon-play/)

[![Six seconds of Alpha Dungeon: pick a card, run the Daily, get your score](assets/rogue-demo.gif)](https://eclin-hub.github.io/alpha-dungeon-play/)

**Same tape. Same fees. Outtrade the ghost.** Pick a card, race five rivals, and see what 30 bps of turnover friction does to your edge. Try the 252-tick Daily or all four rooms in the 1,008-tick Expedition. [Six-second MP4](assets/rogue-demo.mp4)

The current rivals are **local reference strategies**, not model outputs. The Inspect drawer shows the rules and capture status for all five. Races are synthetic, not evidence of live profitability.

## Zero-Lookahead & Turnover Friction Guarantee

Rules see only prices already observed and pretrade state. Neither the fill price nor any later price is supplied to the rule. In current R3 runs, each sleeve pays `|pos_t − pos_(t−1)| × 0.0030` of its NAV for target changes. A full short-to-long flip is two units of turnover. There are no live quotes, orders or borrow costs.

## Submit Your Strategy via PR

1. Fork this public demo repository.
2. Open [`src/data/community-presets.json`](src/data/community-presets.json).
3. Copy the example entry.
4. Put your GitHub handle (without `@`) in `handle`.
5. Enter a unique `squad.name` and one to three positive sleeve weights summing to one.
6. Keep ordered rules with the first match winning; put risk exits before entries.
7. Pick `all` (AND) or `any` (OR) and exposure between `-1` and `1`.
8. Set the sleeve’s fallback to `cash` or `hold`.
9. Recreate it in the Forge and include one ghost link plus a failure case at 30 bps.
10. Open a PR changing only the preset file. Submissions are reviewed before appearing in the game.

[Contributor guide](CONTRIBUTING.md) · This repository ships the playable build and community submissions. The development source is kept separate.
