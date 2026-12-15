# The Gauntlet

Ten deterministic floors in a separate local campaign. The current campaign
seed is shown in Loadout. A clear opens the next floor; choose one of three
seeded broker offers to enter it. A retry or reload keeps the same tape and
contract. Reset starts a fresh seed and clears only this campaign. No backend
or global leaderboard is used.

## Floors

| Floor | Ticks | Base costs / hazard | Hard drawdown | Clear condition |
|---|---:|---|---:|---|
| 1 · Retail Sandbox | 252 | 15 bp | 25% | Net > 0% |
| 2 · Prop Desk Trial | 504 | 30 bp | 20% | Beat buy & hold |
| 3 · Liquidity Crunch | 504 | 30 bp; 100 total in a volatility spike | 18% | Net > 5% |
| 4 · Risk Manager’s Axe | 504 | 30 bp | 12% | Beat 3/5 rivals |
| 5 · The 4-Room Boss | 1,008 | 30 bp; bull → crash → range → rug | 15% | Beat buy & hold and finish |
| 6 · Funding Squeeze | 504 | 35 bp; 4 bp/tick on short notional | 14% | Beat 4/5 rivals |
| 7 · Flash Crash Gauntlet | 756 | 35 bp; seeded 2-bar gaps | 12% | Net > 10% |
| 8 · Choppy Purgatory | 756 | 40 bp; noisy mean-reversion | 12% | Calmar > 1.0 |
| 9 · Execution Hell | 1,008 | 45 bp; +120 on a spike; 4 bp/tick on shorts | 10% | Beat 4/5 rivals and net > 12% |
| 10 · Jane Street Final Boss | 1,008 | 50 bp; +120 on a spike | 10% | Beat all 5 rivals and Calmar > 1.5 |

The floor names are fictional game labels. Calmar is run net return divided by
maximum drawdown (a 1 bp denominator floor), not an annualized statistic. A
rival is beaten only at the displayed basis-point precision; ties don't count.
A hurdle that only requires outranking rivals can be met by cash if enough
rivals lose; floors with a positive-return hurdle cannot.

## The stop and the tape

The red laser is the running peak NAV times one minus the floor’s effective
drawdown limit. A breach lands on the exact simulated tick, forces the exit,
charges its costs and stops all later decisions. The account value at the stop
is reported; the game grade becomes **0.1% · Ruin**, not a claim that the
account is worth zero. Rivals and buy & hold use the same floor tape and
hazards, without the player’s broker contract.

The engine reads only already-closed prices and pre-fill state. High-volatility
turnover uses the current known 10-bar realized volatility versus the 80th
percentile of up to 120 **earlier** rolling readings. Floor 7 inserts one
seeded two-bar gap per room of −12% to −18% combined, not per bar; the rule
does not receive the shock schedule. Floor 8 uses seeded mean-reverting noise.
No live pricing or actual execution occurs.

## Broker contracts

- **Zero Maker Rebate**: raises/entries cost 0 bp, reductions/exit 70 bp. A flip
  splits at zero. This replaces the floor turnover tariff, but not short funding.
- **Cooldown Lock**: a new position holds for ten bars. Automatic room exits
  and forced liquidation take precedence.
- **Leveraged Mandate**: multiply targets by 1.5, capped at ±150%. The
  liquidation limit tightens by **3 percentage points**.
- **Tail Hedge Rebate**: reimburses 20% of market loss on a tick worse than
  −3%, not trading fees. Charge 15 bp of then-current NAV every 25 ticks.

The share card links to the Gauntlet itself, not to a Daily ghost. Daily R2/R3/R4
replay, leaderboard eligibility and community results are separate.
