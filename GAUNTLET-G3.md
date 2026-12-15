# Gauntlet G3 · Market events

[Play G3](https://eclin-hub.github.io/alpha-dungeon-play/?mode=gauntlet) ·
[Classic Ironman](https://eclin-hub.github.io/alpha-dungeon-play/?mode=gauntlet&rules=Ironman) ·
[Archived G2](https://eclin-hub.github.io/alpha-dungeon-play/?mode=gauntlet&rules=G2) ·
[Archived G1](https://eclin-hub.github.io/alpha-dungeon-play/?mode=gauntlet&rules=G1)

G3 is a synthetic game, not a reconstruction of past news or an execution
forecast. A campaign has its own local save, seed and three lives. A reload
doesn't draw a new tape. Reset and a third liquidation start a fresh campaign.
Ironman uses the G3 baseline, with its own separate save and no event effects
or draft. The rules, checkpoints, and tape of an existing G1 or G2 save
are not migrated.

## What scales by floor

The base values are interpolated linearly from floor 1 to 10. Alpha thresholds
are rounded to integer points. Portfolio width and run length change in steps,
so entrants don't need to manage four markets on the first floor.

| Baseline | Floor 1 | Floor 10 |
| --- | ---: | ---: |
| Starting AUM for impact | $25,000 | $300 million |
| Broker commission per unit of turnover | 3 bp | 10 bp |
| Annualized short borrow | 2% | 6% |
| Hard drawdown limit | 20% | 6% |
| Required Alpha Score | 35 points | 190 points |
| Assets | 1 | 4 |
| Playable ticks | 252 | 1,008 |

A clear requires positive net return, a complete tape, no liquidation and
the displayed drawdown and point thresholds. The raw Alpha Score formula is
shared with G2; any disclosed G3 multiplier is applied once. The ranking of
reference rivals can affect Alpha Score under the existing formula, but is
not a separate hurdle. Base and effective broker fees are shown separately
when a regime changes them; the combined rate is bounded to 0–50 bp.

## What the deck changes

- **20 persistent regimes.** After a clear, choose one of three cards for
  the next floor. A chosen regime cannot be chosen again in that campaign.
  A card passed over can be offered again: nine drafts of three cannot all
  contain unseen cards drawn from a 20-card deck. Only the most recent three
  chosen regimes remain active.
- **60 one-off shocks.** A seeded draw chooses distinct headlines for the
  campaign. The game reveals a shock only when the affected tick is reached,
  even though the deterministic stream can be recreated. The headline, the
  chart pin and the post-run souvenir are telemetry, not inputs to a rule.
  Headline copy represents in-game fiction or fictionalized scenarios.
  A shock that has actually been seen is spent for that floor. A liquidation
  before its tick doesn't spend it.
- **Classic Ironman.** No macro changes, no one-off shocks, no hidden event
  modifier to your score or execution. The baseline still has normal price
  and volume noise and modeled transaction costs.

## Causality and interpretation

The base synthetic tape starts with a 4% annual risk-free price-drift proxy
plus stylized annual premiums of 6% (equities), 2% (rates), 3% (gold) and
12% (crypto). Cash earns no interest in the simulator.
Regimes can invert or amplify that drift and alter volatility, liquidity,
fees or other disclosed conditions. A one-off impulse affects its own bar
and may decay into following bars. The simulator still supplies only closed
bars to the rule and executes a subsequent order at the next opening mark.
An overnight shock can hit an existing position before a new decision based
on the affected bar can be filled. No mode places real orders.

The cash fees shown in results are separate from the difference between
gross and net returns. Scores compare game runs, not live strategies.

## Early balance check

On 20 fixed synthetic campaign seeds, the unchanged expression
`return(3) > 0 ? .2 : 0` reached stage 10 twice and cleared it once with a
fixed draft policy based only on visible effects. The successful final
stage returned +19.41% net with 2.62% max drawdown and 213 Alpha points
(190 required). These are headless engine results on a small exploratory
sample, not a population success rate or actual trading performance.
