# Alpha Score

This is a fictional game score on seeded synthetic prices, not an
investment recommendation, institutional accreditation or endorsement.
Rank names are parody. Trade eligibility, campaign hurdles, rival rankings
and historic ghost replays do not depend on the new score.

## Risk desk

Every simulated year has 252 ticks. On a run or observed prefix with N
executed ticks, CAGR is `(1 + net return)^(252/N) − 1`. Standard deviation
uses the population convention on simple after-fee tick returns; Sharpe is
mean divided by that deviation, times √252. Zero variance gives a neutral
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

- Red gates: Sharpe < 1, profit factor < 1.50, max drawdown > 8%, net return
  ≤ 0, or liquidation. A failed gate caps the score below 1,000:
  `floor(clamp(120 × max(0,Sharpe) × min(PF,2) × exp(−15 × maxDD),0,999))`.
- Otherwise compute
  `round(1,000 × exp(1.45 × (Sharpe−1) + 1.15 × (PF−1.50) − 38 × max(0,maxDD−.03) − 25 × max(0,DD20−.025)) × (1 + .12 × rivalsBeaten))`.
  Passing the gates unlocks this formula, not a guaranteed minimum score.
  The rival bonus counts only strict wins at basis-point precision.
- The display is in points, not percent. Rank boundaries are 0, 100, 300,
  600, 1,000, 2,500, 6,000, 15,000, 40,000 and 100,000 points.
  Legacy percentage grades are shown for old R2/R3 replays only.
