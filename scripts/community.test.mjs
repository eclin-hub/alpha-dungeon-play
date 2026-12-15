import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseChangedPaths } from './pr-data.mjs';
import { ROOT, MAX_BYTES, MAX_STRATEGIES, parseSubmission, readSubmissions, previousDates, evaluate, renderLadder, parseArgs, loadRuntime } from './community-lib.mjs';

const path = join(ROOT,'community','strategies','tape-keeper.json');
const fixture = fs.readFileSync(path);
const object = () => JSON.parse(fixture);
const bytes = value => Buffer.from(JSON.stringify(value));
function temporary(t) {
  const dst=fs.mkdtempSync(join(tmpdir(),'alpha-community-'));
  t.after(()=>fs.rmSync(dst,{recursive:true,force:true}));
  return dst;
}

test('strict Forge submission schema bounds inputs and rejects control characters and incorrect handles',()=>{
  assert.equal(parseSubmission(fixture).squad.name,'Tape Keeper');
  for(const entry of [
    {...object(),handle:'@example'},
    {...object(),handle:'someone_else'},
    {...object(),thesis:'extra field'},
    {...object(),squad:{...object().squad,provenance:'not in community schema'}},
    {...object(),squad:{...object().squad,name:'Control\u202e'}},
    {...object(),squad:{...object().squad,sleeves:[{...object().squad.sleeves[0],weight:.25}]}},
  ]) assert.throws(()=>parseSubmission(bytes(entry)));
  for(const body of [Buffer.alloc(0),Buffer.alloc(MAX_BYTES+1,32),Buffer.from([0xff]),Buffer.from('[1')])
    assert.throws(()=>parseSubmission(body));
  assert.throws(()=>parseSubmission(Buffer.from(fixture.toString().replace('"Tape Keeper"', '"One","name":"Two"'))),/Duplicate/);
  assert.throws(()=>parseSubmission(Buffer.from(fixture.toString().replace('"Tape Keeper"', '"One","\\u006eame":"Two"'))),/Duplicate/);
});

test('filesystem ingestion only allows small, regularly named JSON files', t=>{
  const dir=temporary(t);
  fs.writeFileSync(join(dir,'okay.json'),fixture);
  assert.equal(readSubmissions(dir).length,1);
  fs.writeFileSync(join(dir,'readme.md'),'not a submission');
  assert.throws(()=>readSubmissions(dir),/Unexpected/);
  fs.unlinkSync(join(dir,'readme.md'));
  fs.writeFileSync(join(dir,'too-big.json'),Buffer.alloc(MAX_BYTES+1));
  assert.throws(()=>readSubmissions(dir),/regular file/);
  fs.unlinkSync(join(dir,'too-big.json'));
  if(process.platform!=='win32'){
    fs.symlinkSync(path,join(dir,'shortcut.json'));
    assert.throws(()=>readSubmissions(dir),/regular file/);
    fs.unlinkSync(join(dir,'shortcut.json'));
  }
  for(let i=0;i<MAX_STRATEGIES;i++)fs.writeFileSync(join(dir,`strategy-${i}.json`),fixture);
  assert.throws(()=>readSubmissions(dir),/capped/);
});

test('rolling window uses only 30 completed UTC days, including leap day',()=>{
  const leap=previousDates('2024-03-01');
  assert.equal(leap.length,30);
  assert.equal(leap[0],'2024-01-31');
  assert.equal(leap.at(-1),'2024-02-29');
  assert.equal(previousDates('2027-01-01').at(-1),'2026-12-31');
  assert.throws(()=>previousDates('2026-02-29'));
  assert.throws(()=>previousDates('2026-12-16T00:00:00Z'));
  assert.throws(()=>parseArgs(['--as-of','--out'],['as-of'],{}));
});

test('deterministic ranking uses median net, mean net then drawdown and escapes every user title',()=>{
  const dates=previousDates('2026-12-15');
  const rank = [
    {file:'b.json',handle:'a',squad:{name:'<b>& "tag"',net:.05,maxDD:.02,costs:.003}},
    {file:'a.json',handle:'x',squad:{name:'Equal',net:.05,maxDD:.02,costs:.001}},
    {file:'c.json',handle:'x',squad:{name:'Risky',net:.05,maxDD:.03,costs:.003}},
  ];
  let count=0;
  const engine={
    E:{daily(date,version){assert.equal(version,'R4');return {date};}},
    P:{options(){return {feeBps:30,turnover:'target'};},markets(e,day,exp){assert.equal(exp,false);count++;return [{ticks:252,day}];},planFor(c){assert.equal(c.kind,'forge');return c.squad;}},
    L:{bps:n=>Math.round(n*10000),replay(e,r,s){return s;}},
  };
  const rows=evaluate(rank,dates,engine);
  assert.equal(count,30);
  assert.deepEqual(rows.map(x=>[x.file,x.rank,x.positive]),[['a.json',1,30],['b.json',1,30],['c.json',3,30]]);
  assert.deepEqual(rows,evaluate(rank.slice().reverse(),dates,engine));
  assert.match(renderLadder(rows,dates),/&lt;b&gt;&amp; &quot;tag&quot;/);
  assert.doesNotMatch(renderLadder(rows,dates),/<b>& "tag"/);
  assert.match(renderLadder(rows,dates),/−0\.30%/);
});

test('sample submission deterministically replays against the trusted R4 simulator',()=>{
  const entries = readSubmissions(join(ROOT,'community','strategies'));
  const dates=previousDates('2026-12-15');
  const runtime=loadRuntime().engine();
  const first=evaluate(entries,dates,runtime), second=evaluate(entries,dates,runtime);
  assert.deepEqual(first,second);
  assert.equal(first[0].rank,1);
  assert.equal(first[0].name,'Tape Keeper');
});

test('PR guard permits only one exact allowlisted strategy path',()=>{
  const text=(...fields)=>fields.join('\0')+'\0';
  assert.deepEqual(parseChangedPaths(text('A','community/strategies/safe-entry.json')),
    {status:'A',path:'community/strategies/safe-entry.json'});
  for(const payload of [
    '', text('A','community/strategies/../file.json'), text('A','community/strategies/example.js'),
    text('M','community/strategies/another.json','M','.github/workflows/demo.yml'),
    text('A','.github/workflows/demo.yml'), text('D','community/strategies/example.json'),
    text('A','community/strategies/subdir/other.json'), text('A','community/strategies/evil\nname.json'),
  ]) assert.throws(()=>parseChangedPaths(payload));
});
