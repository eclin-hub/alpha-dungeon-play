# Blind benchmark: launch gate

The current ladder uses **five hand-authored references**, not AI-generated entries. The in-game inspection separates the active strategy from its pending provider slot.
The pinned v1 system prompt is [published verbatim](src/data/blind-prompt.txt). It specifies the original close-and-state Forge schema; the two volume references below are not submissions to that protocol.
No benchmark API responses have been captured. A reviewed capture can be inspected and cloned separately; it is not silently substituted into the current Daily roster.

## G2 volume references

The Liquidity Scout and the Rebound Keeper use the last observed volume divided by the mean of the preceding 20 observed volumes, plus causal volatility and price signals. They are hand-authored and only replace two rivals in G2. On paired synthetic seeds 220–251, attempt zero, without a broker contract, both traded on all 32 tapes per floor. The Scout cleared floors 3–6 in **8 / 5 / 4 / 1** of 32 isolated attempts, with no liquidations; the Keeper cleared **5 / 3 / 0 / 1**, with one liquidation. Survival is not qualification; these are not real-market returns or provider results. Reproduce in the source checkout with `node scripts/check-rival-volume.cjs`.

## A single temperature cannot be enforced across these models

| Label | API identity | Sampling support |
| --- | --- | --- |
| GPT-6.3 Astra | [`gpt-6.3-astra`](https://developers.openai.com/api/docs/models/gpt-6.3-astra) | [Omit temperature with reasoning](https://developers.openai.com/api/docs/guides/deployment-checklist); Astra does not document reasoning `none`. |
| Claude Fable 5.2 | [`claude-fable-5-2`](https://platform.claude.com/docs/en/models/fable-5-2/overview) | [Non-default values cause HTTP 400](https://platform.claude.com/docs/en/build-with-claude/thinking). |
| Gemini 4 Carbon | [`gemini-4-carbon`](https://aistudio.google.com/docs/whats-new-gemini-4-carbon#migrate-to-gemini-4-carbon) | Custom temperature is ignored. |
| Grok 4.7 | [`grok-4.7`](https://docs.grok.com/developers/models/grok-4.7) | [API documents 0 as valid](https://docs.grok.com/developers/rest-api-reference/inference/chat); no live call performed. |
| DeepSeek V4.1 Flash | [`deepseek-flash` → `DeepSeek-V4.1-Flash-1214`](https://api-docs.deepseek.com/updates/) | [Turn off thinking to use temperature 0](https://api-docs.deepseek.com/guides/thinking_mode/); record the returned model because the alias moves. |

## Proposed cross-provider protocol (not run)

1. Freeze the same exact prompt bytes, Forge schema and capture procedure. Do not send the seed, tape, results, past submissions, history or tools.
2. Run once per provider. Send zero only where supported, omit it elsewhere, and log each setting as sent, ignored or unsupported. Retain refusals or invalid JSON as failures, not retries.
3. Record the request and response IDs, API method, requested and returned model ID, effective settings only when supported/observable, UTC time, and exact response bytes. Strip keys and private account identifiers from any public receipts.
4. Require the exact parsed rules to match the rules executed. Compare prompt and raw-output SHA-256; those hashes prove integrity, not provider authorship.
5. Freeze the accepted DSL before choosing evaluation seeds. Replay independently at 30 bps on the Daily and on a fixed set of out-of-sample seeds if making claims beyond a single synthetic run.

Deterministic replay is a property of the market generator and the DSL, not proof that a model would emit identical rules again.

## Integrating reviewed captures

`src/data/ai-benchmarks.json` declares protocol version, the exact prompt
hash, one attempt, blinding and 30 bps. A `pending_preset` slot has a local
Forge ruleset with no receipt, timestamp or raw model response. To promote
a slot, retain its genuine provider receipt, set its status to `verified`,
and supply the UTC capture time, exact raw JSON string, sample settings
and the matching parsed squad. Record the pinned returned model ID rather
than guessing it from the display label. For DeepSeek, record that thinking
was disabled and the provider resolved the specific V4.1 Flash version.

The build rejects mismatched hashes, model slots, receipt controls, and replay
rules. It does not retrieve or authenticate records from providers. The
all-five notice requires five reviewed, consistent captures; mixed rosters
announce their mix explicitly.
