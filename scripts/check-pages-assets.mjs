import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(process.argv[2] ?? 'site');
const origin = new URL('https://eclin-hub.github.io/alpha-dungeon-play/');
let failures = 0, checked = 0;
for (const page of ['index.html', 'classic.html', 'replay.html', 'replay-format.html', 'community.html', '404.html']) {
  const file = path.join(root, page);
  if (!fs.existsSync(file)) { console.error(`Missing page: ${page}`); failures++; continue; }
  const html = fs.readFileSync(file, 'utf8');
  const tags = html.matchAll(/<(?:script|link)\b[^>]*>/gi);
  for (const [tag] of tags) {
    if (/^<link/i.test(tag) && !/\brel\s*=\s*["']stylesheet["']/i.test(tag)) continue;
    const attr = /^<link/i.test(tag) ? 'href' : 'src';
    const url = new RegExp(`\\b${attr}\\s*=\\s*(?:"([^"]+)"|'([^']+)'|([^\\s>]+))`, 'i').exec(tag);
    if (!url) continue;
    const raw = url[1] ?? url[2] ?? url[3];
    try {
      const resolved = new URL(raw, new URL(page, origin));
      if (resolved.origin !== origin.origin) continue;
      if (!resolved.pathname.startsWith(origin.pathname)) throw Error('outside the GitHub Pages subpath');
      const target = path.resolve(root, decodeURIComponent(resolved.pathname.slice(origin.pathname.length)));
      if (!target.startsWith(root + path.sep) || !fs.statSync(target).isFile()) throw Error('not a packaged file');
      checked++;
    } catch (error) { console.error(`${page}: ${raw} (${error.message})`); failures++; }
  }
}
if (!checked || failures) process.exitCode = 1;
console.log(`Pages asset audit: ${checked} local script/style references, ${failures} errors`);

