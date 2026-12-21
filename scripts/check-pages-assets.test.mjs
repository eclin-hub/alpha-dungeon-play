import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const run = root => spawnSync(process.execPath, ['scripts/check-pages-assets.mjs', root], { encoding: 'utf8' });
test('published site files pass the subpath guard', () => {
  const r = run('site');
  assert.equal(r.status, 0, r.stderr);
});
test('guard blocks a missing hashed CSS file and a project-root bypass', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'alpha-pages-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const name of ['index', 'classic', 'replay', 'replay-format', 'community', '404']) fs.writeFileSync(path.join(root,name+'.html'), '<!doctype html>');
  fs.writeFileSync(path.join(root, 'index.html'), '<link rel="stylesheet" href="./missing.css"><script src="/outside.js"></script>');
  const r = run(root);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /missing\.css/);
  assert.match(r.stderr, /outside the GitHub Pages subpath/);
});
