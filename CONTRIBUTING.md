# Submit a strategy

1. Fork the public demo repository.
2. Copy `community/strategies/tape-keeper.json` into a new lower-kebab-case `.json` file in the same folder.
3. Set `handle` to your own GitHub login (no leading `@`).
4. Use a short squad name and one to three positive sleeve weights summing to one.
5. Put ordered rules in each sleeve. The first matching rule sets a target from `-1` to `1`. Its conditions use `all` (AND) or `any` (OR). No match uses the sleeve's `cash` or `hold` fallback.
6. Recreate the strategy in the Forge. Include a challenge link and one situation where it does poorly.
7. Run `npm run validate` on Node 22+.
8. Open a PR changing only your strategy JSON. By submitting, you agree to license it under the repository's MIT license.

The validation job on a qualifying PR compares the candidate against the current community on the latest 30 completed UTC R4 Daily seeds. After maintainer review and merge, the same computation publishes [the community ladder](https://eclin-hub.github.io/alpha-dungeon-play/community.html). The published window rolls forward after UTC midnight. Rank is by median simulated net return; ties use average net return and then median drawdown. It is not a live-market claim or verified model ranking.

The only accepted submissions are Forge data, not JavaScript, scripts, dependencies, private data or workflow changes. No credentials or real positions are necessary. A passing schema check is not endorsement.
