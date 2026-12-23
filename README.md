# Alpha Dungeon · R4.7.0

**Same market. Same fees. Outtrade the ghost.** A browser roguelike for trading rules. Pick a tutorial rule or write your own, then race five reference strategies on the same simulated market.

[![Play today's blind daily seed](https://img.shields.io/badge/PLAY_TODAY'S_BLIND_DAILY_SEED-00a673?style=for-the-badge)](https://eclin-hub.github.io/alpha-dungeon-play/)

[Formal review · institutional view](https://eclin-hub.github.io/alpha-dungeon-play/?tone=institutional) · [Historical Replay](https://eclin-hub.github.io/alpha-dungeon-play/replay.html)

[![Six seconds of Alpha Dungeon](assets/rogue-demo.gif)](https://eclin-hub.github.io/alpha-dungeon-play/) · [MP4](assets/rogue-demo.mp4)

[Gauntlet: 80-event deck](https://eclin-hub.github.io/alpha-dungeon-play/?mode=gauntlet) · [Classic Ironman](https://eclin-hub.github.io/alpha-dungeon-play/?mode=gauntlet&rules=Ironman)

**How it works.** The Daily runs on a shared UTC seed. Rules see only data available at the decision point, and Daily turnover costs 30 bp per unit. The institutional view changes terminology and the exported PNG tear sheet, not signals, prices, costs or scoring. Use the header padlock to switch views.

**What it doesn't prove.** The Daily and standard Gauntlet run on synthetic markets, and the five rivals are hand-authored references, not verified model runs. [Historical Block-Bootstrap](https://eclin-hub.github.io/alpha-dungeon-play/?mode=gauntlet&tape=bootstrap) stress-tests rules on seeded blocks of 10–15 observed daily candles from a [local training pack](docs/BOOTSTRAP-DATA.md). The sequence between sampled blocks is simulated, not historical chronology. The training pack must contain consecutive UTC calendar days (24/7 markets, 2018–2025); chronological Replay is separate. At Floor 10, the median Sharpe of four distinct parameter neighbors must retain at least 70% of the positive base Sharpe on the same tape. No bundled exchange data, order-book replay or claim of live profitability.

## Play

- **Daily**: 252 ticks and one ranked run per UTC day on this device.
- **Expedition**: four rooms and 1,008 ticks, with its own local daily entry.
- **Practice**: replay any board, experiment, or race a challenger. The score card labels Practice.
- **Ghost**: share the exact seed and rule as a link. The challenge conceals the rule in the interface until after the run. The link still contains the rule and any nickname you supplied.
- **Gauntlet G3**: ten floors, 20 persistent regimes and 60 possible breaking-news shocks. Draft a headwind between floors, survive the surprises, or choose **Classic Ironman** to run the same baseline without either event type. [How G3 works](GAUNTLET-G3.md). [Institutional G2](https://eclin-hub.github.io/alpha-dungeon-play/?mode=gauntlet&rules=G2) and the [original G1](https://eclin-hub.github.io/alpha-dungeon-play/?mode=gauntlet&rules=G1) keep separate saves and rules.
- **Historical Replay**: import local OHLC(V) and timestamped signals to replay one rule with explicit fees and slippage. Missing inputs fail the run rather than being filled in. Replay is unranked; it does not change your Daily or Gauntlet progress.

## Market rules

- **Daily R3/R4 and Expedition:** synthetic scenarios. A rule sees only data through the last known close and position state. Daily R4 offers (since R4.5.4) explicitly synthetic candle and volume proxies derived from that close history, with original closes unchanged. Archived R3 stays close-only. Orders fill at the next close, and absolute target turnover costs 30 bp per sleeve, including exits. A full short-to-long flip uses two units. No financing is modeled here.
- **Gauntlet (G2/G3):** seeded synthetic OHLCV, next-open execution, and separate broker commission, square-root volume impact (recent volatility × √participation) and short borrow. G3 starts with a positive baseline drift and allows scenario-dependent shifts in drift, volatility and liquidity. The fictional headlines are not news and the costs are not a quote or a capacity forecast.
- **Historical Block-Bootstrap:** observed OHLCV within sampled training blocks; block order is simulated and synthetic event shocks are disabled. The game expects a contiguous 24/7 daily calendar and annualizes at 365 observations per year. Conventional weekday-only equity feeds do not meet this input contract.
- **Historical Replay:** decisions use supplied bars and available timestamped signals; orders fill at the next open with the enabled simulated costs. The optional example fixture is fictional. No mode places real orders.

Scores and streaks are stored locally. This is not a trusted global leaderboard; anyone can inspect the browser code and seed. The rivals are hand-authored **reference strategies**, not model results. The [benchmark ledger](BENCHMARK.md) tracks pending captures separately; G2 has two volume-aware references. Daily share links replay the same ghost; Gauntlet share links open the campaign, not an exact replay. Grades and [Alpha Scores](ALPHA-SCORE.md) reflect this game, not investment performance or an employer affiliation. X score cards report net performance, cash fees, and the gross−net gap separately.

**Export Run JSON** downloads a local audit with the strategy, seed, observed
events, score and cost attribution. Review it before sharing: it includes the
exact rule. The audit distinguishes individual execution receipts from
per-tick aggregates where archived modes do not expose individual fills.

## Alpha Score

Points, not a percent. A run must finish net positive, avoid liquidation,
and clear the risk gates below. Missing annualization means no score.

| Rule set | Min. Sharpe | Min. profit factor | Max. drawdown | Drawdown penalty starts above |
| --- | ---: | ---: | ---: | ---: |
| R4 Daily / Expedition | 1.00 | 1.50 | 8% | 3% |
| G2/G3 / Historical Block-Bootstrap, one or two assets | 0.85 | 1.35 | 14% | 6% |
| G2/G3 / Historical Block-Bootstrap, three or more assets | 1.15 | 1.50 | 7% | 3.5% |

With drawdowns expressed as fractions and `Smin`, `PFmin`, `DDstart` from the
table, a qualifying run scores
`round(1000 × exp(1.45×(Sharpe−Smin) + 1.15×(PF−PFmin) − 38×max(0,DD−DDstart) − 25×max(0,DD20−0.025)) × (1+0.12×rivalsBeaten))`.
Here `DD20` is the worst drawdown within 20 ticks; rivals count only on strict
wins at basis-point precision. A failed gate scores
`floor(clamp(120 × max(0,Sharpe) × min(PF,2) × exp(−15×DD), 0, 999))`.
Passing the gates does not guarantee 1,000 points and is not the same as
clearing a campaign floor. G3 can apply a disclosed score modifier from an active regime; Ironman and Historical Block-Bootstrap do not. Synthetic game modes use 252 observations per simulated year; Bootstrap uses 365 calendar-day observations. Historical Replay is unranked and reports its own return, drawdown, costs and fills rather than a game Alpha Score.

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
Daily R4 and Gauntlet also support `open`, `high`, `low`, `volume`,
`volume_sma(n)`, `vwap(n)`, `obv(n)`, and `rel_volume(n)`.
Windows must be integer literals from 2 to 200. Out-of-range final numbers are
clamped; unresolved/non-finite executed arithmetic falls back to cash.

## Contribute and test

[Community ladder](https://eclin-hub.github.io/alpha-dungeon-play/community.html):
submit a strict Forge JSON file under `community/strategies/`. See [the
contributor guide](CONTRIBUTING.md). The public review scores the 30 prior
complete UTC dates, not a real-market holdout or proof of trading edge.

Use Node.js 22+ for the published community runner. This public repository contains the already-built game in `site/`, not the private development source, so no build installation step is required.

```sh
npm test
npm run validate
npm run check:pages
npm run community -- --out site/community.html
```

The last command regenerates the local rolling community table. To preview the packaged game without modifying its assets, serve `site/` from the repository root (Python 3):

```sh
python3 -m http.server 8000 --directory site
```

Open [http://localhost:8000/](http://localhost:8000/). The entry point is `site/index.html`; the fingerprinted CSS and JavaScript are already included. See [BALANCE.md](BALANCE.md) for the archived development balance study, [CHANGELOG.md](CHANGELOG.md) and [LICENSE](LICENSE). Full game builds and balance scripts belong to the separate development source repository and are not commands available here.

**Roadmap:** real-device checks, accessible animation alternatives, and
provenance-backed competitions only if genuine run receipts become available.
**Suggested GitHub topics:** quant, trading, roguelike, daily-game, backtesting.
