# Historical bootstrap and Replay data (local only)

Alpha Dungeon does **not** redistribute exchange prices. The optional block-bootstrap pack is a local input; the default game tape is not an exchange replay. The pack models selected spot markets and should not be called representative of unlisted instruments, leveraged products or all market regimes. Sampling aligned blocks preserves within-block variation across the selected assets but cannot validate a strategy out of sample.

## Make separate packs

Use Python 3 (standard library only). Start with your own daily OHLCV or data whose terms permit your intended use. The tool does not verify a user-entered license. Keep source and output files outside your repository and don't upload them into a community strategy submission.

The exact CSV header is `time,open,high,low,close,volume`. Each source row uses a UTC date `YYYY-MM-DD` or 13-digit epoch milliseconds for the **bucket open at UTC midnight**, OHLC prices in a consistent quote currency, and volume in underlying asset units. Use one or multiple nonoverlapping files for each of BTC, ETH, SOL. The game needs at least 252 contiguous, nonzero-volume bars per active asset and 252 overlapping days. This is a 24/7 calendar-day input contract, with exactly 86,400,000 milliseconds between successive UTC bucket opens. A weekday-only equity series is not admissible; do not fabricate weekend bars. Bootstrap annualizes at 365 observations per year; the default synthetic game uses 252. Specify `--quote USD`, `USDT` or `USDC` for CSV bootstrap packs (default USD); the latter two are treated as USD proxies, not rate-converted. No implicit forward fill, timezone guess, or partial-day candle. Supply the official completed daily bars. Individual asset date ranges may start later (e.g. later listing); the bootstrap engine can use an explicitly aligned common overlap. A gap inside a selected sequence fails validation instead of being silently filled or shifted.

Example, with date endpoints exclusive:

```sh
python scripts/bootstrap-data.py bootstrap --start 2018-01-01 --end 2026-01-01 \
  --format csv --input BTC=~/data/btc-train.csv --input ETH=~/data/eth-train.csv \
  --source 'My licensed daily spot feed (USD)' --license 'Local research rights' \
  --output ~/data/bootstrap.json

python scripts/bootstrap-data.py replay --start 2026-01-01 --end 2026-12-01 \
  --format csv --input BTC=~/data/btc-heldout.csv \
  --source 'My licensed daily spot feed (USD)' --license 'Local research rights' \
  --output ~/data/replay.json
```

The partitions meet at **2026-01-01 00:00 UTC**. Bootstrap is restricted to 2018–2025; Replay reserves 2026, into the latest available completed bar. The builder refuses files containing bars on the opposite side of the partition, as well as future selections. Replay takes one symbol and emits actual bucket-open timestamp plus candle close at the end of that UTC day (last millisecond). Candle close is a bucket timestamp, not proof of an exchange publication latency or an achievable fill. Keeps 2026 out of calibration files; once inspected or used for choosing a rule, 2026 is no longer an untouched holdout for that rule. Pin strategy and parameters before opening Replay.

## Optional official Binance Vision source

[Official bulk-data formats and archive links](https://github.com/binance/binance-public-data#klines) describe monthly spot `BTCUSDT`, `ETHUSDT`, and `SOLUSDT` `1d` ZIP archives from data.binance.vision. Obtain each desired ZIP and its matching `ZIP.CHECKSUM` from the official source yourself only if its [dataset terms](https://github.com/binance/binance-public-data/blob/master/TERMS_AND_CONDITIONS.md) and your situation permit. The data is not MIT: Binance states **CC BY-NC-SA 4.0**, with additional terms, and requires written enterprise licensing for commercial utilization. This workflow is local only for nonproduction personal research; not a redistribution permission, not an endorsement, and not wired to the public site. No download is performed by the script. Keep the 2026 ZIPs physically separate from training ZIPs.

For local archives, use `--format binance --input BTC=/path/BTCUSDT-1d-2025-12.zip` (repeat per archive/symbol) and omit the CSV source/license flags. The converter checks ZIPs against publisher sidecars and verifies open/close bucket boundaries, including the 2025 migration from millisecond to microsecond timestamps. A matched sidecar is an integrity check, not an independent signed provenance check. If a pair has no full monthly calendar sequence, choose a contiguous span explicitly; don't splice unaligned observations into the same series. The same normalized input yields the same output byte-for-byte; the script prints the pack SHA-256 and actual per-asset coverage on success. For later replays, keep the input archives/checksums under your license, since a provider may revise its current archives.

## Format

Bootstrap: `schema: 'alpha-dungeon.bootstrap.v1'`, `trainingBefore: '2026-01-01'`, `intervalMs: 86400000`, `source`, `license`, `series` of candle objects `{time,open,high,low,close,volume}` under instrument keys. Metadata records source kind, per-asset effective coverage, requested date range, and file hashes. Binance base quantities are denominated in the listed asset; quotes are USDT, not USD.
Replay: existing `version: 1` Replay JSON schema, single time series with `openTime` and `time` (close) and no inferred point-in-time auxiliary features.

## In the game

Select **Historical Block-Bootstrap** in Gauntlet and import the training JSON. The corpus stays in memory; re-import the same bytes after reload to restore its separate local progress. The seed and file SHA-256 reproducibly identify the setup. Every strategy sees the same aligned 10–15-day blocks; stage length and commission progress as in the synthetic campaign. Price levels are rebased, daily OHLC ratios and observed volumes are kept, correlation is retained only inside aligned blocks, and macro shocks are disabled. Sampled close × observed volume approximates notional liquidity, not a reconstruction of order-book queues, spread, or fills.

The four-neighbor check adjusts lookbacks or comparison thresholds without changing position sizes. It uses ±15% perturbations where distinct variants exist; a lone scalar uses ±5% inner neighbors as well, and rounded duplicate variants do not count. Floor 10 requires four distinct valid variants and median neighbor Sharpe at least 70% of a positive baseline plus normal clearing thresholds. An expression with only a short integer lookback (for example 3) and zero comparison thresholds may have too few distinct perturbations after rounding, so inspect its parameter-stability result on earlier floors before relying on it for stage 10. An early-liquidated neighbor is penalized with zero Sharpe. This is a local sensitivity test, not a correction for selecting the best of hundreds of attempts and not independent validation. On a static site the seed and available training pack can be inspected or regenerated; don't treat it as a sealed competition leaderboard.
