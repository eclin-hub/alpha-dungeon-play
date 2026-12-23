# Alpha Score

This is a game score on synthetic scenarios or sampled historical candles, not an
investment recommendation, institutional accreditation or endorsement.
Rank names are parody. Campaign progression can additionally require a score
hurdle, so qualification for the scoring formula is not a floor clear.
Historic R2/R3 ghosts retain their legacy percentage grade; rival ranks
continue to compare net returns, not Alpha Score.

## Risk desk

Synthetic modes use 252 ticks per simulated year. Historical Block-Bootstrap
uses 365 because its accepted input is consecutive UTC calendar-day OHLCV.
Historical Replay has a separate, unranked result page showing return,
drawdown, costs and fills, without a game Alpha Score. The score engine
returns no score when its annualization is unknown. With A observations per
year and N executed ticks, CAGR is `(1 + net return)^(A/N) − 1`. Standard
deviation uses the population convention on simple after-fee tick returns;
Sharpe is mean divided by that deviation, times √A. Zero variance gives a neutral
Sharpe of zero, not infinity. Profit factor divides the sum of positive
net tick returns by the absolute sum of negative ones. It is zero without
trades and displays 9.99 when profitable with no losing ticks.

Drawdown is a percentage below the preceding peak. The short-window
statistic is the worst drawdown whose peak and trough are within 20
ticks of one another, not the drawdown from an older peak. Fee drag
is the compounded gross return minus the compounded net return,
in percentage points of starting NAV; this is not cash fees paid.
The raw cash charges appear separately in the debrief. Arena metrics
use only the observed prefix. A Gauntlet stop uses the actual tick count,
not the originally planned number of ticks.

## Score and rank

Risk gates depend on mode and portfolio width:

| Rule set | Min. Sharpe | Min. profit factor | Max. drawdown | Drawdown penalty starts above |
| --- | ---: | ---: | ---: | ---: |
| R4 Daily / Expedition | 1.00 | 1.50 | 8% | 3% |
| G2/G3 / Historical Block-Bootstrap, one or two assets | 0.85 | 1.35 | 14% | 6% |
| G2/G3 / Historical Block-Bootstrap, three or more assets | 1.15 | 1.50 | 7% | 3.5% |

- Red gates: Sharpe below the mode-specific minimum, profit factor below the
  minimum, max drawdown above its limit, net return ≤ 0, or liquidation.
  A failed gate caps the score below 1,000 (unknown annualization yields no score):
  `floor(clamp(120 × max(0,Sharpe) × min(PF,2) × exp(−15 × maxDD),0,999))`.
- Otherwise compute
  `round(1,000 × exp(1.45 × (Sharpe−Smin) + 1.15 × (PF−PFmin) − 38 × max(0,maxDD−DDstart) − 25 × max(0,DD20−.025)) × (1 + .12 × rivalsBeaten))`.
  Drawdowns are fractions; Smin, PFmin and DDstart come from the table.
  Passing the gates unlocks this formula, not a guaranteed minimum score.
  G3 can apply a disclosed score multiplier; Ironman and Bootstrap do not.
  The rival bonus counts only strict wins at basis-point precision.
- The display is in points, not percent. Rank boundaries are 0, 100, 300,
  600, 1,000, 2,500, 6,000, 15,000, 40,000 and 100,000 points.
  Legacy percentage grades are shown for old R2/R3 replays only.
