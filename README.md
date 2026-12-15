# Alpha Dungeon

**Same market. Same fees. Outtrade the ghost.** A browser roguelike for trading rules.
Pick a tutorial rule, run the Daily, and race five reference rivals on the same simulated tape.

[![Play today's blind daily seed](https://img.shields.io/badge/PLAY_TODAY'S_BLIND_DAILY_SEED-00a673?style=for-the-badge)](https://eclin-hub.github.io/alpha-dungeon-play/)

[![Six seconds of Alpha Dungeon](assets/rogue-demo.gif)](https://eclin-hub.github.io/alpha-dungeon-play/) · [MP4](assets/rogue-demo.mp4)

## Play

- **Daily**: 252 ticks and one ranked run per UTC day on this device.
- **Expedition**: four rooms and 1,008 ticks, with its own local daily entry.
- **Practice**: replay any board, experiment, or race a challenger. The score card labels Practice.
- **Ghost**: share the exact seed and rule as a link. The challenge conceals the rule in the interface until after the run. The link still contains the rule and any nickname you supplied.
- **The Gauntlet**: ten persistent campaign floors, exact-tick liquidation and one broker contract between floors. [Play the Gauntlet](https://eclin-hub.github.io/alpha-dungeon-play/?mode=gauntlet) · [Floor rules and fees](GAUNTLET.md).

## Market rules

Price paths are deterministic synthetic scenarios with drift, seeded noise, and
regime changes. A rule reads only closes already observed and position state.
The fill takes place at the next close; the simulation then marks the position
at the subsequent close. R3/R4 charges 30 bp times absolute change in target
exposure per sleeve, including exits. A full short-to-long flip uses two units.
There are no live quotes, orders, financing costs or capacity estimates.

Scores and streaks are stored locally. This is not a trusted global leaderboard; anyone can inspect the browser code and seed. The synthetic jumps are deliberately exaggerated.

The rivals are hand-authored **reference strategies**, not model results. Grades
reflect this game, not a financial return or an employer affiliation. R4 cash
scores 25%, a loss less than 25%, and ruin 0.1%; winners score at least 60%,
with bonuses for run Calmar, excess vs buy & hold, rivals beaten and drawdown
control, and a drawdown-dependent ceiling.

## Your Rule

One safe expression, evaluated as exposure from `-1` (short) through `0` (cash)
to `+1` (long). The live signal uses a fixed sample, not the day's market.

```text
return(10) > 0.01 && close > sma(20) ? 0.5 : (pos < 0 && trade_pnl < -0.02 ? 0 : -0.25)
```

Arithmetic `+ - * /`, comparisons `> < >= <= == !=`, logic `&& || !`,
grouping and nested ternaries. Context: `close`, `pos`, `trade_pnl`,
`bars_in_trade`, `dd`, `peak_dd`; signals: `sma(n)`, `ema(n)`,
`return(n)`, `vol(n)` (alias `volatility(n)`), `rsi(n)`, `breakoutGap(n)`.
Windows must be integer literals from 2 to 200. Out-of-range final numbers are
clamped; unresolved/non-finite executed arithmetic falls back to cash.

## Contribute and test

[Community ladder](https://eclin-hub.github.io/alpha-dungeon-play/community.html):
submit a strict Forge JSON file under `community/strategies/`. See [the
contributor guide](CONTRIBUTING.md). The public review scores the 30 prior
complete UTC dates, not a real-market holdout or proof of trading edge.

```sh
npm test
npm run validate
npm run community
```

[Balance audit](BALANCE.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE).
This repository contains the playable build and community runner. The complete development suite stays in the source repository.

**Roadmap:** real-device checks, accessible animation alternatives, and
provenance-backed competitions only if genuine run receipts become available.
**Suggested GitHub topics:** quant, trading, roguelike, daily-game, backtesting.
