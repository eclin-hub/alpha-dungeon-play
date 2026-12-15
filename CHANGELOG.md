# Changelog

## R4.7.0: Historical block stress tests
- Added Historical Block-Bootstrap, using seeded 10–15-day aligned blocks sourced from a local 2018–2025 pack. Bootstrap and synthetic campaigns have separate progress; no fictional macro shocks are applied to historical blocks.
- Added Parameter Stability in modern Gauntlet results, with four distinct replays when supported and a mandatory positive-base, 70%-median retention gate at Bootstrap Floor 10. JSON audits include the pack fingerprint, split, and neighbor details.
- Added Adaptive Z-Score quick-fill; kept the synthetic Gauntlet and the independent historical Replay.

## R4.6.0: Gauntlet event deck

- G3 adds 20 macro-regime cards and 60 one-off shock cards. Draft a regime between floors, keep up to three active, and read the mechanical modifiers before committing.
- Breaking-news banners appear only when a shock hits. The post-run replay and score card preserve the events you saw.
- The new baseline scales by floor. Classic Ironman runs that baseline with no event deck. Daily, archived G1 and archived G2 retain their existing progress and rules.
- The header padlock switches between default X Arena and bilingual institutional terminology without changing the simulation. The institutional PNG is a quantitative tear sheet.
- The run audit exports the exact rule, score, observed events and available execution records. Fixed turnover charges and volume impact are reported separately.

## R4.5.5: Benchmark transparency and sharing

- Rival inspection separates five pending provider slots from the hand-authored squads actually played. No provider sampling or model results are claimed without a capture.
- Two volume-aware G2 rivals can be cloned in Forge. Daily and arcade G1 keep their prior rosters.
- Share-card loading, X captions and touch controls are verified at phone widths.

## R4.5.4: OHLCV in the Arena

- Daily R4 and archived arcade Gauntlet run volume rules end to end using deterministic synthetic candle and volume proxies, without changing historical closes or fees. Archived R2/R3 ghosts retain their original rules.
- The Forge supports candle fields and volume averages. The quick-fill is available wherever the Arena has OHLCV inputs.

## R4.5.3: Launch hardening

- Hidden panels and controls stay hidden when layout rules set their display.
- Independent asset rules and Historical Replay validate as you type; Replay flags missing volume or too little history before running.
- Historical Replay has its own share metadata and reuses the public static social card.

## R4.5.2: Gauntlet first paint

- Direct Gauntlet URLs hide Daily widgets and show campaign copy even while the game bundle loads. Switching modes restores the correct controls immediately.
- The volume quick-fill now uses the requested momentum, volatility, volume and hold/exit formula.

## R4.5.1: Gauntlet controls polish

- Mode-specific hero and execution copy; G2 makes the synthetic volume model explicit.
- Always-available rule chips target the last focused field, including per-asset overrides.
- Auto-Diversify fills independent causal templates per unlocked asset without touching the common rule or starting a run.

## R4.5: Institutional Gauntlet

- G2 uses synthetic OHLCV, multi-asset portfolios, square-root liquidity impact and a stated per-year short borrow rate. The arcade G1 campaign is archived with separate saves.
- Volume-aware rules, one target per asset, risk hurdles calibrated by floor, and separate commission/impact/borrow telemetry.
- G2 scales the Alpha Score risk gates by portfolio size. Historical Replay gains the same volume indicators; the Daily is unchanged.

## R4.4: Historical Replay

- Separate, unranked local replay for OHLCV files and causal auxiliary signals. Missing data fails explicitly.
- Fetch real BTC–USD spot candles without an account; model next-open execution, costs and optional supplied funding settlements.
- Added validated CSV/JSON formats and an exportable execution log. Daily, Gauntlet and old ghosts are unchanged.

## R4.3: Alpha Score and Market Queen

- Exponential Alpha Score with hard risk gates, ten parody ranks and a roast based on run metrics.
- Annualized return, Sharpe, profit factor, overall/20-bar drawdown and fee drag in live Arena, Post-Mortem and the PNG.
- Original vector art for the Market Queen, Sir Alpha, strategy and broker cards, and all ten rank portraits.
- The synthetic tapes, Daily eligibility, archived ghost results and Gauntlet progression are unchanged.

## R4.2: Gauntlet Hardcore & Endless

- Three persistent margin calls. A liquidation changes the retry tape; the third starts a fresh campaign and produces a wipe score card.
- Contracts are drafted in Post-Mortem only and equipped in Loadout. An unfinished draft survives reload.
- Floor 10 unlocks Endless Ascension with higher turnover costs, tighter drawdown stops and stronger gaps. The score card and X text show the exact floor.
- Gauntlet and Daily use separate loadout copy and controls.

## R4.1.1: Mobile hotfix

- Fixed squeezed rival controls and wrapped expanded rules. The arena HUD fits in one row on phones, and the rule editor and floors stay usable without iOS focus zoom.
- Removed the invalid link score shown at the end of Gauntlet runs without a challenger.

## R4.1: The Gauntlet

- Separate ten-floor campaign with new seed on reset, per-floor hazards and a pre-launch hurdle.
- Actual liquidation stops execution on the breach tick; the Arena shows the moving peak-based laser.
- Deterministic broker offers, one contract carried per floor, and Gauntlet-specific share cards.
- Daily, Classic, community results and existing ghost links are unchanged.

## R4.0: Daily launch pass

- Ranked once per UTC day and mode on this device, with streak, best rank and
  30-day history. Extra runs, old dates and ghost challenges are Practice.
- Five hand-authored rival archetypes, no model impersonation. R4 tutorial
  cards now fill the editable rule without immediately running it.
- Bounded rule parser with arithmetic, Boolean logic, nested ternaries and a
  live illustrative signal. Invalid syntax explains where it broke.
- Neutral cash grade of 25, losses below cash, 0.1 for ruin; positive grades
  use Calmar, rank, excess vs buy & hold and downside limits.
- A challenger preview shows reconstructed equity, rank and grade while hiding
  the strategy in the interface until you finish. Optional public nickname.
- Eight-tile X result, Practice watermark, cash fees shown as a deduction,
  and a QR to the exact shared challenge when the link fits the tile. The PNG also carries the full link as metadata.
- Community submissions and a deterministic 30-date static leaderboard.
- R2/R3 positions and benchmark results are pinned; Classic AD1/D1 stays intact.
