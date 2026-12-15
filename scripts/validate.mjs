import { join } from 'node:path';
import { ROOT, isMain, parseArgs, readSubmissions } from './community-lib.mjs';

export function run(args) {
  const opts = parseArgs(args, ['strategies'], { strategies:join(ROOT,'community','strategies') });
  const entries = readSubmissions(opts.strategies);
  console.log(`Validated ${entries.length} Forge strategies.`);
  return entries;
}
if (isMain(import.meta.url)) {
  try { run(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
