# The Gauntlet

Ten deterministic floors in a separate local campaign, followed by Endless
Ascension. The current campaign seed and attempt are shown in Loadout.
Daily length, calendar and journal controls do not apply.

You start with **3 margin calls**. A liquidation consumes one life on its
terminal tick. With lives left, you retry the same floor and contract on a fresh
deterministic tape derived from the campaign seed, floor and attempt index.
Missing a hurdle without liquidation does not consume a life or change the tape.
The third liquidation wipes progress and immediately saves a new seed at Floor 1
with three lives; the completed result still shows the old floor and stop tick
for sharing. Reset only affects the local campaign. There is no backend,
multiplayer anti-cheat or global campaign leaderboard.

A first clear unlocks the next floor. Draft exactly one of three seeded
broker offers in Post-Mortem; the selection survives reload and Loadout only
shows the equipped contract. Reloading before drafting restores the draft,
not an invented report. Existing Gauntlet saves migrate with three lives.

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

## Endless Ascension

Floor 10 unlocks Floor 11 after its broker draft. Each Endless floor keeps four
rooms, 1,008 ticks, a +120 bp volatility surcharge, and the same strict
beat-all-five and Calmar >1.5 hurdle. Base turnover rises by 5 bp per floor
(55 bp on Floor 11, 65 bp on Floor 13). The base liquidation drawdown starts
at 9.5% and tightens by 0.5 percentage point per floor to a 6% minimum on Floor
18. The Leveraged Mandate still reduces the **effective** threshold by 3
additional points. Each room has a seeded two-tick downward gap; severity
starts at 18.8–24.8% combined on Floor 11 and caps at 35–41%. At extreme
levels, total turnover charges are bounded to 100%, and persisted floor IDs
are bounded at 1,000,000.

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
