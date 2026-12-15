# Institutional Gauntlet (G2)

[G2 remains playable as an archived campaign](https://eclin-hub.github.io/alpha-dungeon-play/?mode=gauntlet&rules=G2);
the default is [G3](GAUNTLET-G3.md). The [archived G1 arcade](https://eclin-hub.github.io/alpha-dungeon-play/?mode=gauntlet&rules=G1)
retains its own saves, physics and card status. The Daily, ghost compatibility
and [historical Replay](https://eclin-hub.github.io/alpha-dungeon-play/replay.html)
remain separate. No real orders are placed.

## What is and is not simulated

G2 uses synthetic OHLCV, **not exchange data**. Each tick represents one
synthetic trading day, 252 per year. Prices exhibit clustered volatility;
stress days reduce baseline dollar volume to 40% and raise modeled innovation
correlations toward 0.85. A persistent latent drift decays with difficulty.
No fixed −18% two-tick jump is injected. Only prior candles and current state
are released to the strategy; the next opening price is an execution mark,
not an input to the signal.

Write a common rule or override it separately for each instrument. There
are one, two, three or four independent asset allocations, equal-weighted at
room entry. Multiple Forge signals are combined into one target per asset
before execution; their weights represent votes using that asset's current
shared position state. Blank overrides reuse the common rule. Available
volume functions include `volume_sma(n)`, approximate bar `vwap(n)` using
HLC/3, rolling signed-volume `obv(n)`, and `rel_volume(n)` versus the previous
N bars. They use only sealed bars. Historical Replay applies the same
indicative volume definitions to the data actually supplied.

## Execution

Normalize marks and costs to starting portfolio value. Baseline commission
is 3–10 bp per unit of turnover. Order notional is the actual allocated sleeve
NAV × target weight change × starting AUM. Divide it by the **last observed**
bar dollar volume for participation. The stylized impact rate is trailing
20-bar simple-return sigma × sqrt(participation). The commission is separate;
impact is not a forecast of executable order-book fills, and high-participation
extrapolation is not an empirically calibrated capacity model. See
[limitations of the square-root rule](https://arxiv.org/abs/1412.2152).

Short borrow is 2–6% annual, divided by 252 and charged on short *notional*:
approximately **0.79–2.38 bp per tick** at full short exposure. Dividing by 252
does not give 0.01–0.025 bp. Broker fees, impact, borrow and any hedge premium
are displayed separately as bp of initial NAV. Borrow in G2 is not a
perpetual funding feed. G2's maker contract waives commission on adds and
applies base +2 bp on reductions, capped at 10 bp; impact is never waived.
Other contracts retain cooldown, leverage and protection mechanics. Portfolio
drawdown is observed at opening marks, after costs, and at closing marks;
no unknown intrabar asset path is fabricated. A liquidation still costs a life.

## Progression and grades

| Floor | Allocations | AUM | Commission | Borrow / year | Minimum Sharpe (strict) | Max DD (strict) | PF |
|---:|---|---:|---:|---:|---:|---:|---:|
| 1 | EQ | $25k | 3 bp | 2.00% | > 0.50 | < 20.0% | — |
| 2 | EQ | $100k | 4 bp | 2.25% | > 0.70 | < 16.0% | — |
| 3 | EQ | $500k | 4 bp | 2.50% | > 0.90 | < 12.0% | — |
| 4 | EQ / Rates | $2.5m | 5 bp | 2.75% | > 1.10 | < 8.0% | — |
| 5 | EQ / Rates | $10m | 5 bp | 3.00% | > 1.20 | < 7.5% | — |
| 6 | EQ / Rates | $50m | 6 bp | 3.50% | > 1.30 | < 7.0% | — |
| 7 | EQ / Rates | $200m | 7 bp | 4.00% | > 1.40 | < 6.0% | — |
| 8 | EQ / Rates / Gold | $750m | 8 bp | 4.50% | > 1.50 | < 4.9% | > 1.50 |
| 9 | EQ / Rates / Gold | $2bn | 9 bp | 5.00% | > 1.65 | < 4.8% | > 1.50 |
| 10 | EQ / Rates / Gold / Crypto | $5bn | 10 bp | 6.00% | > 1.80 | < 4.7% | > 1.50 |

Positive net return and a complete run are always required. Endless keeps
Floor 10's hurdles and increases capacity pressure via AUM, capped at $50bn
in the simulation. The campaign hurdle and Alpha Score are separate.
For G2, 1–2 assets use Sharpe ≥ .85, PF ≥ 1.35 and max DD ≤ 14%, with a
penalty above 6% DD. Three or more use ≥ 1.15, ≥ 1.50 and ≤ 7%, with penalty
above 3.5%. The other red gates and the rolling close-to-close DD20 penalty
remain. Daily and G1 keep their prior score.

## Initial balance check

32 fixed campaign seeds were evaluated using the first offered
contract at every floor; each rule was unchanged across floors and assets.
The table is **isolated first-attempt clears**, not sequential clearance.
No data, risk or contract was optimized after seeing a future bar.

| Causal rule | F1 | F2 | F3 | F4 | F5 | F6 | F7 | F8 | F9 | F10 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `rel_volume(120) < .68 ? -.12 : .12` | 20 | 14 | 6 | 5 | 2 | 4 | 2 | 0 | 0 | 0 |
| `rel_volume(120) < .68 ? -.08 : .16` | 20 | 16 | 10 | 4 | 3 | 5 | 2 | 0 | 0 | 0 |
| `rel_volume(80) < .60 ? -.14 : .12` | 19 | 11 | 5 | 5 | 2 | 3 | 0 | 0 | 0 | 0 |
| `rel_volume(60) < .65 ? -.10 : close > vwap(25) ? .15 : 0` | 18 | 12 | 2 | 3 | 1 | 2 | 1 | 0 | 0 | 0 |
| `rel_volume(100) < .60 ? 0 : .10` | 21 | 14 | 7 | 4 | 4 | 4 | 4 | 0 | 0 | 0 |

One of these five rules cleared Floor 4 in sequence on one seed; none
cleared Floor 8 in isolation. This is a feasibility **probe**, not proof of
an unbeatable or a fully calibrated campaign. The final strict PF gate is
unchanged, and passing on real data is not inferred. Re-run with
`node scripts/balance-g2.cjs` in the source checkout.

## Volume preset check (R4.5.2)

The volume quick-fill uses this unchanged, causal rule:

```text
return(8) < -0.025 || vol(10) > 0.032 ? 0 : (close > sma(25) * 1.01 && volume > volume_sma(20) * 0.9 ? 0.65 : (pos > 0 && close > sma(30) * 0.992 ? pos : 0))
```

On campaign seeds 0–31, using the first offered broker card and the normal
three lives, **15/32** cleared Floor 1, **3/32** cleared Floor 2, **2/32**
cleared Floor 3 and **0/32** cleared Floor 4. A non-liquidation hurdle miss
stops this test because replaying the same rule and tape cannot change it.
In separate first-attempt tests without contracts, passes from Floors 1
through 10 were 15, 8, 4, 3, 1, 3, 0, 0, 0, 0 out of 32. The preset is
not characterized as full-campaign calibrated.
