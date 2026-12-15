import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, basename } from 'node:path';
import { ROOT, MAX_BYTES, PATH_RE, parseSubmission, readSubmissions, isMain, parseArgs } from './community-lib.mjs';

const SHA = /^[a-f0-9]{40}$/;
const PR_NUMBER = /^[1-9]\d{0,8}$/;
const git = (args, maxBuffer = 32_768) => execFileSync('git', args, {
  cwd:ROOT, timeout:40_000, maxBuffer, stdio:['ignore','pipe','pipe'],
});
function oid(s) {
  if (!SHA.test(s)) throw Error('Expected an exact GitHub commit SHA');
  return s;
}
export function parseChangedPaths(raw) {
  if (!raw || !raw.endsWith('\0')) throw Error('No eligible strategy changes found');
  const tokens=raw.slice(0,-1).split('\0');
  if (tokens.length!==2) throw Error('A community PR must change exactly one strategy JSON file');
  const [status,path]=tokens;
  if (!['A','M'].includes(status)||!PATH_RE.test(path)||basename(path).length>69)
    throw Error('A community PR may only add or amend one strategy JSON file');
  return { status,path };
}

export function prChanges(base, candidate) {
  const mb=oid(git(['merge-base',oid(base),oid(candidate)]).toString().trim());
  return parseChangedPaths(git(['diff','--no-ext-diff','--no-renames','--name-status','-z',mb,candidate]).toString('utf8'));
}

function bodyAt(commit,path) {
  const tree = git(['ls-tree',oid(commit),'--',path]).toString().trimEnd();
  if (!/^100644 blob [a-f0-9]{40}\t/.test(tree) || tree.split('\t')[1] !== path)
    throw Error('Strategy must be a non-executable regular JSON file');
  const obj=tree.slice('100644 blob '.length,'100644 blob '.length+40);
  const size=git(['cat-file','-s',obj]).toString().trim();
  if (!/^[1-9]\d{0,4}$/.test(size) || Number(size)>MAX_BYTES) throw Error('Strategy exceeds the JSON byte limit');
  return git(['cat-file','blob',obj],MAX_BYTES);
}

export function prepare({out,base,head,pr,login}) {
  oid(base);oid(head);
  if (!PR_NUMBER.test(pr)) throw Error('Invalid numeric PR ID');
  if (typeof login!=='string' || !/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(login) || login.length>39)
    throw Error('Invalid submitter login');
  if (git(['rev-parse','HEAD']).toString().trim()!==base)
    throw Error('Workflow must be running the trusted base checkout');
  // Download only a Git object. Never check out the candidate or use its workflow
  // or package files. The PR ref must still identify the event's exact commit.
  git(['fetch','--no-tags','--no-recurse-submodules','origin','refs/pull/'+pr+'/head']);
  if (git(['rev-parse','FETCH_HEAD']).toString().trim()!==head)
    throw Error('PR has since changed; wait for its newest run');
  const {status,path}=prChanges(base,head);
  const bytes=bodyAt(head,path), file=basename(path);
  const candidate=parseSubmission(bytes);
  if (candidate.handle.toLowerCase()!==login.toLowerCase())
    throw Error('Use your own GitHub login as the strategy handle');
  const existing = join(ROOT,path);
  if(status==='M'){
    const original=parseSubmission(bodyAt(base,path));
    if(original.handle.toLowerCase()!==login.toLowerCase())
      throw Error("A contributor can only amend their own strategy");
  } else if (fs.existsSync(existing)) {
    throw Error('Strategy filename was taken on the main branch; choose a different slug');
  }
  const baseFolder=join(ROOT,'community','strategies');
  const original=readSubmissions(baseFolder);
  fs.mkdirSync(out); // fresh path only
  for (const {file:other} of original) fs.copyFileSync(join(baseFolder,other),join(out,other),fs.constants.COPYFILE_EXCL);
  fs.writeFileSync(join(out,file),bytes);
  console.log(`Validated one data-only contribution: ${file}`);
}

if (isMain(import.meta.url)) {
  try {
    const {out}=parseArgs(process.argv.slice(2),['out'],{});
    if(!out)throw Error('Missing --out');
    prepare({out,base:process.env.BASE_SHA,head:process.env.HEAD_SHA,pr:process.env.PR_NUMBER,login:process.env.PR_LOGIN});
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
