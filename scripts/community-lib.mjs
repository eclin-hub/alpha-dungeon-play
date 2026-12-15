import fs from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TextDecoder } from 'node:util';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const MAX_BYTES = 16_384;
export const MAX_STRATEGIES = 128;
export const PATH_RE = /^community\/strategies\/[a-z0-9]+(?:-[a-z0-9]+)*\.json$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*\.json$/;
const CONTROL = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;
const require = createRequire(import.meta.url);

export function loadRuntime(root = ROOT) {
  const sources = join(root, 'src', 'engine');
  const dir = fs.existsSync(join(sources, 'loadout.cjs'))
    ? sources : join(root, 'community', 'runtime');
  const Loadout = require(join(dir, 'loadout.cjs'));
  return {
    Loadout,
    engine: () => ({
      E: require(join(dir, 'rogue.cjs')),
      L: require(join(dir, 'ladder.cjs')),
      P: require(join(dir, 'play-policy.cjs')),
    }),
  };
}

// At most 16 KB is materialized. Reject ambiguous duplicate keys before using
// parsed data; scan valid JSON tokens (JSON.parse already checks the grammar).
function rejectDuplicateKeys(text) {
  const token = /"(?:[^"\\]|\\.)*"|[{}\[\]:,]|[^\s{}\[\]:,"]+/gy;
  let index = 0;
  function next() {
    while (index < text.length && /[ \n\t\r]/.test(text[index])) index++;
    token.lastIndex = index;
    const match = token.exec(text);
    if (!match) throw Error('Malformed JSON');
    index = token.lastIndex;
    return match[0];
  }
  function visit(tok, depth) {
    if (depth > 20) throw Error('JSON nesting exceeds 20 levels');
    if (tok === '{') {
      const keys = new Set();
      let key = next();
      if (key === '}') return;
      for (;;) {
        const name = JSON.parse(key);
        if (keys.has(name)) throw Error('Duplicate JSON object key');
        keys.add(name);
        if (next() !== ':') throw Error('Malformed JSON object');
        visit(next(), depth + 1);
        const sep = next();
        if (sep === '}') return;
        if (sep !== ',') throw Error('Malformed JSON object');
        key = next();
      }
    } else if (tok === '[') {
      let item = next();
      if (item === ']') return;
      for (;;) {
        visit(item, depth + 1);
        const sep = next();
        if (sep === ']') return;
        if (sep !== ',') throw Error('Malformed JSON array');
        item = next();
      }
    }
  }
  visit(next(), 0);
}

export function parseSubmission(bytes, validate = loadRuntime().Loadout.validateCommunity) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 1 || bytes.length > MAX_BYTES)
    throw Error('Strategy file must be 1–16384 bytes');
  let text, raw;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); raw = JSON.parse(text); }
  catch { throw Error('Malformed UTF-8 JSON'); }
  rejectDuplicateKeys(text);
  const entry = validate(raw);
  if (!/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(entry.handle) || entry.handle.length > 39)
    throw Error('Use a valid GitHub handle without @');
  if (CONTROL.test(entry.squad.name) || entry.squad.provenance !== undefined)
    throw Error('Squad name must be plain display text; omit provenance');
  return entry;
}

function readBounded(path) {
  const stat = fs.lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_BYTES) throw Error('Not a small regular file');
  const fd = fs.openSync(path, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const actual = fs.fstatSync(fd);
    if (!actual.isFile() || actual.size > MAX_BYTES) throw Error('Not a small regular file');
    const buf = Buffer.alloc(MAX_BYTES + 1);
    let read = 0;
    while (read <= MAX_BYTES) {
      const size = fs.readSync(fd, buf, read, buf.length - read, null);
      if (!size) break;
      read += size;
    }
    return buf.subarray(0, read);
  } finally { fs.closeSync(fd); }
}

export function readSubmissions(dir, validate = loadRuntime().Loadout.validateCommunity) {
  const contents = fs.readdirSync(dir).sort();
  if (contents.length > MAX_STRATEGIES) throw Error('Community capped at 128 entries per build');
  return contents.map(file => {
    if (file.length > 69 || !SLUG_RE.test(file)) throw Error('Unexpected non-strategy file in the community directory');
    try { return { file, ...parseSubmission(readBounded(join(dir, file)), validate) }; }
    catch (error) { throw Error(`${file}: ${error.message}`); }
  });
}

export function parseArgs(args, allowed, defaults) {
  const result = { ...defaults }, seen = new Set();
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i].slice(2);
    if (!args[i].startsWith('--') || !allowed.includes(key) || !args[i + 1] || args[i+1].startsWith('--') || seen.has(key))
      throw Error('Invalid CLI arguments');
    seen.add(key);
    result[key] = args[i + 1];
  }
  return result;
}

export function previousDates(asOf) {
  if (typeof asOf !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(asOf))
    throw Error('--as-of must be a UTC date YYYY-MM-DD');
  const date = new Date(asOf + 'T00:00:00Z');
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== asOf)
    throw Error('--as-of must be a real UTC date');
  return Array.from({ length: 30 }, (_, i) =>
    new Date(date.valueOf() - (30 - i) * 86_400_000).toISOString().slice(0, 10));
}

const median = values => {
  const sorted = values.slice().sort((a,b) => a-b), n = sorted.length;
  return n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
};
const cmp = (a,b) => a < b ? -1 : a > b ? 1 : 0;
export function evaluate(entries, dates, { E, L, P }) {
  // Prepare the same seed/shocks once per date for all submissions.
  const market = dates.map(date => {
    const day = E.daily(date, 'R4');
    if (!day) throw Error('R4 Daily version missing from the trusted runtime');
    const rooms = P.markets(E, day, false), opts = P.options(day);
    if (!Array.isArray(rooms) || rooms.length!==1 || rooms[0].ticks!==252 || opts.turnover!=='target' || opts.feeBps!==30)
      throw Error('Community runtime must explicitly use one 252-tick room and 30 bps target turnover');
    return { day, rooms, opts };
  });
  const result = entries.map(({ file, handle, squad }) => {
    const results = market.map(({ day, rooms, opts }) =>
      L.replay(E, rooms, P.planFor({ kind:'forge', squad }, day), opts));
    if (results.some(x => !Number.isFinite(x.net) || !Number.isFinite(x.maxDD) || !Number.isFinite(x.costs)))
      throw Error('Non-finite simulation result');
    return {
      file, handle, name:squad.name,
      medianNet:L.bps(median(results.map(x => x.net))),
      meanNet:L.bps(results.reduce((sum, x) => sum + x.net, 0) / results.length),
      medianDD:L.bps(median(results.map(x => x.maxDD))),
      meanFees:L.bps(results.reduce((sum, x) => sum + x.costs, 0) / results.length),
      positive:results.filter(x => L.bps(x.net)>0).length,
    };
  });
  result.sort((a,b)=>b.medianNet-a.medianNet||b.meanNet-a.meanNet||a.medianDD-b.medianDD||cmp(a.file,b.file));
  let prev;
  return result.map((item, index) => {
    const tied = prev && item.medianNet === prev.medianNet && item.meanNet === prev.meanNet && item.medianDD === prev.medianDD;
    const row = { rank: tied ? prev.rank : index + 1, ...item };
    prev = row;
    return row;
  });
}

export const escapeHTML = value => String(value).replace(/[&<>"']/g, c => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;',
})[c]);
const pct = n => (n<0?'−':'')+Math.abs(n/100).toFixed(2)+'%';
export function renderLadder(rows, dates) {
  const start = escapeHTML(dates[0]), end = escapeHTML(dates.at(-1)), size = dates.length;
  const lines = rows.map(r => `<tr><td>${r.rank}</td><th scope="row">${escapeHTML(r.name)}<small>@${escapeHTML(r.handle)}</small></th><td>${pct(r.medianNet)}</td><td>${pct(r.meanNet)}</td><td>${pct(r.medianDD)}</td><td>${pct(-r.meanFees)}</td><td>${r.positive}/${size}</td></tr>`).join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="description" content="Alpha Dungeon's synthetic community ladder over 30 completed Daily seeds."><title>Community ladder | Alpha Dungeon</title>
<style>html{background:#08090d;color:#eef8fc;color-scheme:dark;font:1rem/1.5 system-ui,sans-serif}body{max-width:70rem;margin:2rem auto;padding:0 1rem}a{color:#74ffba;display:inline-flex;align-items:center;min-height:44px}h1{font-size:clamp(1.7rem,5vw,3rem)}p{max-width:75ch;color:#b9c9de}div{overflow:auto}table{width:100%;border-collapse:collapse;min-width:40rem;font-variant-numeric:tabular-nums}th,td{text-align:left;padding:.6rem;border-bottom:1px solid #415267}tbody th{font-weight:620}thead th{background:#1c2633}caption{text-align:left;color:#b9c9de;padding:.6rem}small{display:block;color:#9eb2c7}</style></head>
<body><main><a href="./">← Play Alpha Dungeon</a><h1>Community ladder</h1><p>R4 Daily, ${size} completed UTC seeds from ${start} to ${end}, 30 bps on target turnover. All strategies saw the same synthetic prices on each date.</p><div tabindex="0" role="region" aria-label="Community scores"><table><caption>Rank by median after-fee return, then average net, then lower median drawdown.</caption><thead><tr><th scope="col">Rank</th><th scope="col">Strategy</th><th scope="col">Median net</th><th scope="col">Mean net</th><th scope="col">Median max DD</th><th scope="col">Mean cash fees</th><th scope="col">Positive runs</th></tr></thead><tbody>${lines||'<tr><td colspan="7">No strategies merged yet.</td></tr>'}</tbody></table></div><p>Synthetic results, not investment performance. <a href="https://github.com/eclin-hub/alpha-dungeon-play/blob/main/CONTRIBUTING.md">Submit a Forge strategy</a></p></main></body></html>\n`;
}

export function isMain(moduleURL) {
  return process.argv[1] && fileURLToPath(moduleURL) === resolve(process.argv[1]);
}
