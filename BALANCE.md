# Arena balance audit

R4 keeps the causal engine and 30 bp of applied target turnover, but changes the tutorial cards and reference opponents. The three cards now put editable expressions in the Lab. These expressions are also the precise plans evaluated here. The five R4 opponents are hand-authored game archetypes, not model outputs. Their rules remain inspectable and cloneable.

## Reproduce (archived R3/R4 study)

These commands are for the separate development source checkout, not this public pre-built Pages repository; the balance script is not included here. The reported panel concerns the earlier R3/R4 grade policy, not a fresh validation of all R4.7.0 Alpha Score or Bootstrap modes.

```sh
# Exploratory tuning panel, 90 Daily and 24 Expedition dates in 2024:
node scripts/balance.mjs --tune
# Snapshot of the first validation with the ±45% Reversion prototype:
node scripts/balance.mjs --prototype --sample-controls
# Frozen final R3/R4 comparison, full independent 2023 panel:
node scripts/balance.mjs --confirm --output=balance-results.json
```

The first validation used 365 UTC Daily dates in 2025 and 100 evenly spaced Expedition dates. The final confirmation uses the equivalent panel in **2023**. Both are disjoint from tuning (90 days starting 2024-04-01). The final Reversion card limits an introductory countertrend strategy to ±25% of NAV; it was frozen before opening the 2023 results. Each Daily is 252 ticks; each Expedition is four rooms and 1,008 ticks. R3 and R4's namespaces generate different tapes for the same date, so comparing them describes the overall policy change, not a same-tape ablation of any single rule.

All ranks compare returns displayed as integer basis points (`Math.round(net * 10_000)`): solo first requires strict superiority to each of the five rivals. Ties are not wins. A traded first requires at least one simulator-counted trade and uses all seeds in the denominator, including cash-only runs. A positive traded first further requires a strictly positive net run; it does not imply per-lot attribution. Buy & hold and the three cards are tested separately against the same five opponents; the card win counts can overlap. “Rival ahead of all cards” is also strict after basis-point rounding. Grades use the historical R3 formula or final R4 formula respectively, with cash at 0.1 in R3 and 25.0 in R4.

The benchmark caches known-close observations across strategies and keeps the production ranking and grading functions. A parity gate compares the complete linked results (net/gross curves, actual fees, trades, drawdowns and terminal returns) against production replay for all named plans and the first 12 random controls on both boundary dates of each mode and version: 184 run-level checks in the complete comparison. The simulator still fills at the next close after the last close known to the rule. Neither rival plans nor random controls receive the regime, schedule, future candles, or seed.

## First validation: 2025, Reversion prototype at ±45%

Entries are traded solo wins / total, then median grade. R4 median grades for the named examples are below 80 except Expedition Reversion (80.8).

| Plan | R3 Daily wins · grade | R4 Daily wins · grade | R3 Expedition wins · grade | R4 Expedition wins · grade |
|---|---:|---:|---:|---:|
| Cash | 0/365 · 0.1 | 0/365 · 25.0 | 0/100 · 0.1 | 0/100 · 25.0 |
| Buy & hold | 114/365 · 70.6 | 11/365 · 60.0 | 31/100 · 69.65 | 0/100 · 60.0 |
| Placeholder | 165/365 · 79.5 | 19/365 · 72.0 | 19/100 · 73.35 | 0/100 · 75.65 |
| Trend | 165/365 · 76.7 | 23/365 · 73.8 | 3/100 · 67.2 | 0/100 · 74.8 |
| Reversion | 63/365 · 29.3 | 41/365 · 24.2 | 0/100 · 0.1 | 0/100 · 80.8 |
| Breakout | 69/365 · 69.6 | 19/365 · 73.0 | 1/100 · 67.2 | 0/100 · 74.0 |

The top rival beat all cards on 134/365 Daily and 96/100 Expedition seeds in R3, versus 319/365 and 100/100 in prototype R4. Only 5 placeholder, 6 Trend, 6 Reversion and 6 Breakout Daily wins in prototype R4 had positive net return.

## Final confirmation: 2023, Reversion capped at ±25%

| Plan | R3 Daily wins · grade | R4 Daily wins · grade | R3 Expedition wins · grade | R4 Expedition wins · grade |
|---|---:|---:|---:|---:|
| Cash | 0/365 · 0.1 | 0/365 · 25.0 | 0/100 · 0.1 | 0/100 · 25.0 |
| Buy & hold | 131/365 · 72.9 | 17/365 · 60.0 | 33/100 · 69.6 | 0/100 · 60.0 |
| Placeholder | 183/365 · 80.2 | 19/365 · 72.9 | 34/100 · 75.65 | 0/100 · 75.5 |
| Trend | 189/365 · 79.2 | 29/365 · 71.9 | 1/100 · 67.2 | 0/100 · 74.0 |
| Reversion | 42/365 · 28.2 | 38/365 · 24.5 | 0/100 · 0.1 | 0/100 · 81.3 |
| Breakout | 77/365 · 69.6 | 20/365 · 72.8 | 7/100 · 67.2 | 0/100 · 73.6 |

All four R4 solo-first rates are below the 15% aggregate ceiling in both modes. Reversion's 81.3 Expedition median misses the <80 target; on Expedition it can earn a good risk-adjusted grade without beating the rivals. No named baseline won R4 Expedition outright. This is a risk for perceived attainability, not evidence that winning is impossible. The strongest rival outranked all three cards on **323/365 Daily (88.5%) and 100/100 Expedition** seeds; R3 was **128/365 (35.1%) and 93/100**. Only 1 placeholder, 3 Trend, 5 Reversion and 5 Breakout Daily wins in final R4 had positive net results.

### Daily regime breakdown, final R4

Cell entries are traded solo wins / median grade. Every individual R4 card win was in Volatility Crash. Aggregate targets can hide regime-specific imbalances.

| Room | Seeds | Strongest rival ahead of all cards | Placeholder | Trend | Reversion | Breakout |
|---|---:|---:|---:|---:|---:|---:|
| Steady Bull | 93 | 93/93 | 0 · 83.2 | 0 · 83.0 | 0 · 23.9 | 0 · 82.9 |
| Volatility Crash | 90 | 48/90 | 19 · 18.25 | 29 · 19.95 | 38 · 24.05 | 20 · 18.2 |
| Choppy Range | 90 | 90/90 | 0 · 18.8 | 0 · 12.3 | 0 · 93.9 | 0 · 14.1 |
| Parabolic Rug-Pull | 92 | 92/92 | 0 · 75.25 | 0 · 75.3 | 0 · 24.8 | 0 · 73.85 |

In the Crash room the rival lead missed 60%. Reversion placed first with trades in 38/90 Crash seeds but was positive in only 5 of those wins. Bull has a strong long drift in the synthetic generator; Buy & Hold tied the Index Keeper there rather than winning alone. Confirmed R4 rival split (Daily / Expedition top finishes, including ties): Index Keeper 122 / 2, Tape Rider 104 / 25, Range Hunter 96 / 73, Crash Warden 10 / 0, Breakout Smith 33 / 0. Range Hunter's 73/100 Expedition top finishes suggest a concentrated opposition even though three distinct rivals led on at least one date.

### Full seeded Forge controls

Generated 200 schema-valid, single-sleeve Forge plans with PRNG seed `0xa1975ee3`, using 1–5 rules, 1–2 conditions per rule, and both hold and cash defaults. Each rule ran on **every seed** of the independent 2023 panel in both versions: 73,000 Daily plus 20,000 Expedition runs per version, **186,000** in all. These are stress controls, not plausible out-of-sample trader performance. The same 200 plans are used for both versions; seeds and rules are deliberately reused, so those 186,000 rows are not independent statistical observations.

| Controls | Traded solo first | Traded solo first with positive net | Positive net overall | Median grade |
|---|---:|---:|---:|---:|
| R3 Daily | 10,484/73,000 (14.36%) | 10,243 | 41.20% | 49.65 |
| R4 Daily | 6,288/73,000 (8.61%) | 4,446 | 41.37% | 25.0 |
| R3 Expedition | 1,041/20,000 (5.21%) | 1,041 | 48.65% | 53.7 |
| R4 Expedition | 92/20,000 (0.46%) | 92 | 48.52% | 25.0 |

R4 recorded 6,900 raw Daily solo-first results including 612 with no trades. This is why the traded-first requirement matters: staying flat can lead a losing slate but does not count as a balance success. The 92 positive, traded Expedition wins demonstrate that it is possible to beat the R4 field without removing fees. It remained rare in this control distribution.

Leave the <80 Reversion Expedition grade miss and the Crash-room rival lead miss visible. Changing weights or rivals after reading the confirmation would require a new, unopened panel. No strategy, grade, or leaderboard result on these synthetic tapes establishes market profitability.

## Independent confirmation: ranks and grade distributions

Mean rank uses competition ranking: one plus the number of strictly better returns at the displayed basis-point precision. Tied players share a rank; the next rank skips all tied places. Grade percentiles interpolate linearly. Bands, in column order: **<20 / 20–<40 / 40–<60 / 60–<80 / 80–100**. Values are percentages of each row’s runs and may not add to exactly 100 due to rounding.

### Named plans: vs. all five rivals

| Version / mode | Strategy | Mean rank / 6 | Grade p10 / p50 / p90 | Share in grade bands, % |
|---|---|---:|---:|---:|
| R3 Daily | Cash | 3.75 | 0.10 / 0.10 / 0.10 | 100.0 / 0.0 / 0.0 / 0.0 / 0.0 |
| R3 Daily | Buy & hold | 3.09 | 25.54 / 72.90 / 84.30 | 5.5 / 14.2 / 17.0 / 38.1 / 25.2 |
| R3 Daily | Placeholder | 3.17 | 22.72 / 80.20 / 86.00 | 5.5 / 37.3 / 3.6 / 2.7 / 51.0 |
| R3 Daily | Trend | 3.03 | 7.34 / 79.20 / 86.00 | 31.5 / 9.0 / 0.8 / 13.2 / 45.5 |
| R3 Daily | Reversion | 4.44 | 7.34 / 28.20 / 92.60 | 33.7 / 22.5 / 16.7 / 0.3 / 26.8 |
| R3 Daily | Breakout | 3.15 | 34.60 / 69.60 / 86.00 | 1.4 / 28.8 / 14.0 / 34.0 / 21.9 |
| R3 Expedition | Cash | 4.61 | 0.10 / 0.10 / 0.10 | 100.0 / 0.0 / 0.0 / 0.0 / 0.0 |
| R3 Expedition | Buy & hold | 2.11 | 67.59 / 69.60 / 72.00 | 0.0 / 0.0 / 0.0 / 100.0 / 0.0 |
| R3 Expedition | Placeholder | 1.91 | 67.20 / 75.65 / 86.00 | 0.0 / 0.0 / 0.0 / 52.0 / 48.0 |
| R3 Expedition | Trend | 3.14 | 64.80 / 67.20 / 81.20 | 1.0 / 2.0 / 0.0 / 83.0 / 14.0 |
| R3 Expedition | Reversion | 6.00 | 0.10 / 0.10 / 5.24 | 100.0 / 0.0 / 0.0 / 0.0 / 0.0 |
| R3 Expedition | Breakout | 2.69 | 67.20 / 67.20 / 83.60 | 0.0 / 0.0 / 0.0 / 72.0 / 28.0 |
| R4 Daily | Cash | 4.62 | 25.00 / 25.00 / 25.00 | 0.0 / 100.0 / 0.0 / 0.0 / 0.0 |
| R4 Daily | Buy & hold | 3.45 | 7.28 / 60.00 / 87.70 | 35.9 / 0.0 / 0.0 / 38.1 / 26.0 |
| R4 Daily | Placeholder | 4.46 | 16.20 / 72.90 / 83.30 | 35.6 / 9.6 / 0.0 / 24.1 / 30.7 |
| R4 Daily | Trend | 4.30 | 12.00 / 71.90 / 83.10 | 37.0 / 9.9 / 0.0 / 25.5 / 27.7 |
| R4 Daily | Reversion | 4.54 | 23.40 / 24.50 / 95.06 | 0.3 / 67.9 / 0.0 / 4.7 / 27.1 |
| R4 Daily | Breakout | 4.22 | 13.00 / 72.80 / 83.10 | 40.8 / 1.6 / 0.0 / 26.3 / 31.2 |
| R4 Expedition | Cash | 5.99 | 25.00 / 25.00 / 25.00 | 0.0 / 100.0 / 0.0 / 0.0 / 0.0 |
| R4 Expedition | Buy & hold | 4.49 | 60.00 / 60.00 / 60.00 | 0.0 / 0.0 / 0.0 / 100.0 / 0.0 |
| R4 Expedition | Placeholder | 5.72 | 74.39 / 75.50 / 77.10 | 0.0 / 0.0 / 0.0 / 94.0 / 6.0 |
| R4 Expedition | Trend | 5.59 | 71.98 / 74.00 / 75.61 | 0.0 / 0.0 / 0.0 / 100.0 / 0.0 |
| R4 Expedition | Reversion | 5.99 | 78.80 / 81.30 / 81.70 | 0.0 / 1.0 / 0.0 / 12.0 / 87.0 |
| R4 Expedition | Breakout | 5.21 | 70.99 / 73.60 / 74.90 | 0.0 / 0.0 / 0.0 / 100.0 / 0.0 |

### Rival breakdown: vs. the other four rivals and Buy & Hold

For this diagnostic each listed rival replaces the human player. Buy & Hold is the fifth comparator and the same benchmark used by the grade. These ranks differ from the original **roster top finishes**, which compare the five rivals to one another and omit Buy & Hold.

| Version / mode | Strategy | Mean rank / 6 | Grade p10 / p50 / p90 | Share in grade bands, % |
|---|---|---:|---:|---:|
| R3 Daily | Archived slot 1 | 2.45 | 40.84 / 78.80 / 91.50 | 0.0 / 9.0 / 10.7 / 41.9 / 38.4 |
| R3 Daily | Archived slot 2 | 4.71 | 40.90 / 53.50 / 77.96 | 0.0 / 7.9 / 73.4 / 10.1 / 8.5 |
| R3 Daily | Archived slot 3 | 3.97 | 0.10 / 55.00 / 94.60 | 41.1 / 1.1 / 19.2 / 21.9 / 16.7 |
| R3 Daily | Archived slot 4 | 2.72 | 27.82 / 76.40 / 93.40 | 5.5 / 11.8 / 1.9 / 43.0 / 37.8 |
| R3 Daily | Archived slot 5 | 4.07 | 45.40 / 69.40 / 80.06 | 0.0 / 0.0 / 43.6 / 46.0 / 10.4 |
| R3 Expedition | Archived slot 1 | 2.35 | 67.20 / 69.60 / 83.60 | 0.0 / 0.0 / 0.0 / 65.0 / 35.0 |
| R3 Expedition | Archived slot 2 | 5.99 | 19.30 / 26.85 / 36.32 | 11.0 / 87.0 / 2.0 / 0.0 / 0.0 |
| R3 Expedition | Archived slot 3 | 5.01 | 50.81 / 72.15 / 73.60 | 0.0 / 1.0 / 38.0 / 61.0 / 0.0 |
| R3 Expedition | Archived slot 4 | 1.57 | 67.20 / 86.00 / 86.00 | 0.0 / 0.0 / 0.0 / 35.0 / 65.0 |
| R3 Expedition | Archived slot 5 | 3.97 | 66.08 / 66.80 / 67.20 | 0.0 / 0.0 / 0.0 / 99.0 / 1.0 |
| R4 Daily | The Index Keeper | 2.98 | 10.90 / 60.00 / 87.70 | 35.1 / 0.0 / 0.0 / 38.9 / 26.0 |
| R4 Daily | The Tape Rider | 2.52 | 9.30 / 84.90 / 93.30 | 17.5 / 0.0 / 0.0 / 28.5 / 54.0 |
| R4 Daily | The Range Hunter | 3.94 | 10.70 / 72.70 / 97.70 | 21.9 / 0.5 / 0.0 / 33.2 / 44.4 |
| R4 Daily | The Crash Warden | 3.68 | 11.50 / 82.40 / 95.16 | 20.3 / 0.0 / 0.0 / 26.6 / 53.2 |
| R4 Daily | The Breakout Smith | 3.93 | 5.00 / 65.00 / 84.70 | 41.9 / 0.3 / 0.0 / 26.6 / 31.2 |
| R4 Expedition | The Index Keeper | 3.34 | 60.00 / 60.00 / 60.00 | 0.0 / 0.0 / 0.0 / 100.0 / 0.0 |
| R4 Expedition | The Tape Rider | 1.93 | 60.00 / 60.05 / 61.60 | 0.0 / 0.0 / 0.0 / 100.0 / 0.0 |
| R4 Expedition | The Range Hunter | 1.31 | 60.00 / 62.55 / 65.71 | 0.0 / 0.0 / 0.0 / 100.0 / 0.0 |
| R4 Expedition | The Crash Warden | 4.29 | 67.70 / 70.70 / 73.01 | 0.0 / 0.0 / 0.0 / 100.0 / 0.0 |
| R4 Expedition | The Breakout Smith | 5.64 | 60.00 / 60.00 / 63.91 | 1.0 / 0.0 / 0.0 / 99.0 / 0.0 |

### Forge controls: vs. all five rivals

| Version / mode | Strategy | Mean rank / 6 | Grade p10 / p50 / p90 | Share in grade bands, % |
|---|---|---:|---:|---:|
| R3 Daily | All 200 Forge controls | 3.95 | 0.10 / 49.65 / 89.50 | 24.6 / 15.0 / 19.3 / 17.8 / 23.4 |
| R3 Expedition | All 200 Forge controls | 4.42 | 0.10 / 53.70 / 74.50 | 41.3 / 6.9 / 3.1 / 42.1 / 6.6 |
| R4 Daily | All 200 Forge controls | 4.40 | 4.10 / 25.00 / 87.40 | 44.3 / 14.4 / 0.0 / 17.4 / 24.0 |
| R4 Expedition | All 200 Forge controls | 5.64 | 0.70 / 25.00 / 75.30 | 44.3 / 7.2 / 0.0 / 46.2 / 2.4 |

The generated JSON includes the exact 200 Forge configurations and each rule’s Daily and Expedition wins, mean rank, grade quantiles, and band counts. Re-running the full panel to add these fields left the previously reported win counts, returns, median grades and 184 production parity checks unchanged.
