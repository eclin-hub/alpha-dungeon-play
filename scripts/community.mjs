import fs from 'node:fs';
import { dirname, join } from 'node:path';
import { ROOT, evaluate, isMain, loadRuntime, parseArgs, previousDates, readSubmissions, renderLadder } from './community-lib.mjs';

export function run(args) {
  const opts = parseArgs(args, ['as-of','strategies','out','json'], {
    'as-of':new Date().toISOString().slice(0,10), strategies:join(ROOT,'community','strategies'),
    out:join(ROOT,'dist','community.html'),
  });
  const dates = previousDates(opts['as-of']), runtime = loadRuntime();
  const entries = readSubmissions(opts.strategies, runtime.Loadout.validateCommunity);
  const rows = evaluate(entries, dates, runtime.engine());
  fs.mkdirSync(dirname(opts.out), { recursive:true });
  fs.writeFileSync(opts.out, renderLadder(rows, dates));
  if (opts.json) {
    fs.mkdirSync(dirname(opts.json),{recursive:true});
    fs.writeFileSync(opts.json, JSON.stringify({version:'R4',frictionBps:30,dates,rows},null,2)+'\n');
  }
  console.log(`Evaluated ${entries.length} Forge strategies across ${dates.length} completed UTC seeds (${dates[0]}–${dates.at(-1)}).`);
  return rows;
}
if (isMain(import.meta.url)) {
  try { run(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
