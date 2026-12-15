(function(root){
'use strict';
const TICKS=252,WARMUP=200,DEFAULT_FEE=30,EPS=1e-12;
const REGIMES=Object.freeze([
 {id:'bull',name:'Steady Bull',slug:'steady-bull'},
 {id:'crash',name:'Volatility Crash',slug:'volatility-crash'},
 {id:'range',name:'Choppy Range',slug:'choppy-range'},
 {id:'rug',name:'Parabolic Rug-Pull',slug:'parabolic-rug-pull'}
].map(Object.freeze));
function room(seed,roomId){
 if(!Number.isInteger(seed)||seed<0||seed>0xffffffff)throw Error('Graine hors format.');
 const regime=REGIMES.find(r=>[r.id,r.slug,r.name].includes(roomId));
 if(!regime)throw Error('Régime inconnu.');
 let rand=seed>>>0;
 const prices=[100];
 function uniform(){rand=(Math.imul(rand,1664525)+1013904223)>>>0;return rand/4294967296;}
 for(let i=1;i<=WARMUP+TICKS;i++){
  const t=i-WARMUP, noise=uniform()*2-1;
  let move;
  if(t<0)move=.0004+.009*noise+.002*Math.sin(i/9);
  else if(regime.id==='bull')move=.003+.009*noise+.002*Math.sin(t/16);
  else if(regime.id==='range')move=.016*Math.sin(t/4)+.011*noise;
  else if(regime.id==='crash')move=t===87?-.24:t>86&&t<141?-.003+.047*noise:.001+.013*noise;
  else move=t===159?-.48:t<159?.001+.026*(t/159)**2+.017*noise:-.004+.023*noise;
  prices.push(prices[i-1]*(1+move));
 }
 return Object.freeze({...regime,seed,warmup:WARMUP,ticks:TICKS,prices:Object.freeze(prices)});
}
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
const sd=(a,m=mean(a))=>Math.sqrt(mean(a.map(v=>(v-m)**2)));
function metric(prices,name,n){
 if(!Number.isInteger(n)||n<2||n>WARMUP||prices.length<n)return null;
 const nPlus=prices.length>n, p=prices.slice(-n), last=p.at(-1),first=nPlus?prices.at(-n-1):null;
 const moves=()=>nPlus?prices.slice(-n-1,-1).map((x,i)=>p[i]/x-1):null;
 const ma=()=>mean(p);
 switch(name){
  case 'sma':return ma();
  case 'smaGap':return last/ma()-1;
  case 'ema':case 'emaGap':{
   const a=2/(n+1),v=p.reduce((m,x)=>m+a*(x-m));
   return name==='ema'?v:last/v-1;
  }
  case 'return':return nPlus?last/first-1:null;
  case 'logReturn':return nPlus?Math.log(last/first):null;
  case 'volatility':case 'downsideVol':case 'upShare':case 'sharpeLike':case 'acceleration':{
   const r=moves();if(!r)return null;
   if(name==='volatility')return sd(r);
   if(name==='downsideVol')return Math.sqrt(mean(r.map(v=>Math.min(v,0)**2)));
   if(name==='upShare')return r.filter(v=>v>0).length/n;
   if(name==='sharpeLike'){const sigma=sd(r);return sigma>Number.EPSILON?mean(r)/sigma:null;}
   const mid=Math.floor(n/2);return mean(r.slice(mid))-mean(r.slice(0,mid));
  }
  case 'rsi':case 'efficiency':{
   if(!nPlus)return null;
   const d=prices.slice(-n-1,-1).map((x,i)=>p[i]-x);
   const abs=d.reduce((s,x)=>s+Math.abs(x),0);
   if(name==='efficiency')return abs?Math.abs(last-first)/abs:0;
   return abs?100*d.reduce((s,x)=>s+Math.max(0,x),0)/abs:50;
  }
  case 'rangePosition':{
   const lo=Math.min(...p),hi=Math.max(...p);return hi===lo?.5:(last-lo)/(hi-lo);
  }
  case 'breakoutGap':return nPlus?last/Math.max(...prices.slice(-n-1,-1))-1:null;
  case 'drawup':return nPlus?last/Math.min(first,...p)-1:null;
  case 'maxDrawdown':{
   if(!nPlus)return null;
   let peak=first,worst=0;for(const x of p){peak=Math.max(peak,x);worst=Math.max(worst,1-x/peak);}return worst;
  }
  case 'medianGap':{
   const a=[...p].sort((a,b)=>a-b),mid=Math.floor(n/2);
   return last/(n%2?a[mid]:(a[mid-1]+a[mid])/2)-1;
  }
  case 'zScore':{const m=ma(),v=sd(p,m);return v?(last-m)/v:0;}
  case 'trendSlope':{
   const mid=(n-1)/2,m=ma();
   return p.reduce((s,v,i)=>s+(i-mid)*(v-m),0)/p.reduce((s,_,i)=>s+(i-mid)**2,0)/m;
  }
  default:return null;
 }
}
// Close-only R2/R3/R4 tapes remain bit-for-bit unchanged. These are explicit
// synthetic proxies, not observed OHLCV; a candle depends only on its own
// close, prior close and index (including warm-up). No RNG stream is consumed.
function syntheticBar(prices,i){
 const close=prices[i],open=i>0?prices[i-1]:close;
 const move=Math.abs(close/open-1),spread=.0005+Math.min(.03,move)*.25;
 let h=Math.imul(i+1,0x9e3779b9)^Math.floor(close*100)^Math.floor(open*100);
 h=Math.imul(h^(h>>>16),0x7feb352d);h=(h^(h>>>15))>>>0;
 const volume=800+800*(h/4294967296)+8000*Math.min(.25,move);
 return {open,high:Math.max(open,close)*(1+spread),low:Math.min(open,close)/(1+spread),close,volume};
}
function syntheticContext(priorPrices){
 const candle=syntheticBar(priorPrices,priorPrices.length-1);
 return {...candle,metric(name,n){
  if(name==='volume_sma'||name==='vwap'||name==='obv'||name==='rel_volume'){
   const volume=typeof module!=='undefined'&&module.exports?require('./volume-indicators.cjs'):root.RogueVolume;
   const lookback=n+Number(name==='obv'||name==='rel_volume');
   const start=Math.max(0,priorPrices.length-lookback);
   return volume.metric(Array.from({length:priorPrices.length-start},(_,i)=>syntheticBar(priorPrices,start+i)),name,n);
  }
  return metric(priorPrices,name,n);
 }};
}
function replay(scenario,decide,opts={}){
 if(typeof decide!=='function')throw Error('Règle manquante.');
 const {prices:p,warmup,ticks}=scenario??{};
 if(!Array.isArray(p)||!Number.isInteger(warmup)||warmup<1||ticks!==TICKS||
    p.length!==warmup+ticks+1||Array.from(p).some(x=>!Number.isFinite(x)||x<=0))throw Error('Scénario invalide.');
 const prices=p.slice(), feeBps=opts.feeBps??DEFAULT_FEE,cap=opts.initialCapital??1;
 if(!Number.isFinite(feeBps)||feeBps<0||feeBps>100||!Number.isFinite(cap)||cap<=0)throw Error('Coûts ou capital initial invalides.');
 const turnover=opts.turnover??'notional';
 if(!['notional','target'].includes(turnover))throw Error('Modèle de frais inconnu.');
 const fee=feeBps/10000;
 const equity=[1],gross=[1],positions=[],feesByBar=[0];
 const ledger=()=>({cash:1,shares:0,bust:false,target:0});
 const net=ledger(),raw=ledger();
 const value=(l,p)=>l.cash+l.shares*p;
 function mark(l,p){
  if(l.bust)return 0;
  const nav=value(l,p);
  if(nav<=EPS){l.bust=true;l.cash=0;l.shares=0;return 0;}
  return nav;
 }
 function fill(l,price,target,rate){
  const nav=mark(l,price);
  if(!nav)return {cost:0,trade:false};
  if(turnover==='target'){
   // R3: compare declared targets, not the position's mark-to-market drift.
   const change=Math.abs(target-l.target),cost=nav*change*rate;
   const afterFee=nav-cost;
   l.shares=target*afterFee/price;
   l.cash=(1-target)*afterFee;
   l.target=target;
   return {cost,trade:change>EPS};
  }
  const delta=target*nav-l.shares*price;
  const notional=delta/(1+(delta>=0?1:-1)*target*rate);
  const cost=Math.abs(notional)*rate;
  l.cash-=notional+cost;l.shares+=notional/price;
  return {cost,trade:Math.abs(notional)>EPS};
 }
 let trades=0,costs=0,peak=1,maxDD=0,barsInTrade=0,entryPrice=null,side=0,insolventAt=null;
 for(let tick=0;tick<TICKS;tick++){
  const i=warmup+tick,last=prices[i-1];
  // equity[-1] marks the next execution close, not the last publicly visible close.
  // Compute state from live shares against the previous close and known historic peaks.
  const prevNav=net.bust?0:value(net,last);
  const prevPeak=Math.max(1,...equity.slice(0,-1),prevNav);
  const pos=prevNav>EPS?(turnover==='target'?net.target:net.shares*last/prevNav):0;
  const tradePnl=entryPrice===null?0:side*(last/entryPrice-1);
  const dd=prevNav>0?Math.max(0,1-prevNav/prevPeak):net.bust?1:0;
  const state=Object.freeze({pos,barsInTrade,bars_in_trade:barsInTrade,tradePnl,trade_pnl:tradePnl,dd});
  let target=0;
  if(!net.bust){
   const priorPrices=Object.freeze(prices.slice(0,i));
   const ctx=Object.freeze({priorPrices,...syntheticContext(priorPrices),close:last,lastClose:last,bar:tick,tick,state,...state});
   target=decide(ctx);
   if(!Number.isFinite(target)||target< -1||target>1)throw Error('Position cible hors limites (−1 à +1).');
  }
  const action=fill(net,prices[i],target,fee);
  fill(raw,prices[i],target,0);
  if(net.bust&&insolventAt===null)insolventAt=tick;
  positions.push(net.bust?0:target);
  let charge=action.cost;
  if(action.trade)trades++;
  const newSide=net.bust?0:Math.sign(target);
  if(!newSide){entryPrice=null;barsInTrade=0;}else if(newSide!==side){entryPrice=prices[i];barsInTrade=1;}else barsInTrade++;
  side=newSide;
  const next=prices[i+1];
  if(tick===TICKS-1){
   const exit=fill(net,next,0,fee);fill(raw,next,0,0);
   charge+=exit.cost;if(exit.trade)trades++;
  }
  // Record the next valuation for reporting, but do not disclose it through
  // the callback or the insolvency state before that close can execute.
  const nav=net.bust?0:Math.max(0,value(net,next));
  const rawNav=raw.bust?0:Math.max(0,value(raw,next));
  if(net.bust&&insolventAt===null)insolventAt=tick;
  costs+=charge;feesByBar.push(charge);
  equity.push(nav);gross.push(rawNav);
  peak=Math.max(peak,nav);maxDD=Math.max(maxDD,Math.max(0,1-nav/peak));
 }
 return {net:equity.at(-1)-1,grossReturn:gross.at(-1)-1,maxDD,costs,trades,equity,gross,positions,feesByBar,
  insolvent:net.bust,insolventAt,initialCapital:cap,feeBps,
  endCapital:cap*equity.at(-1),finalPosition:0};
}
function baseline(scenario,opts){return replay(scenario,()=>1,opts);}
function daily(date=new Date(),version='R2'){
 if(!['R2','R3','R4'].includes(version))return null;
 if(date instanceof Date)date=Number.isFinite(date.getTime())?date.toISOString().slice(0,10):'';
 if(typeof date!=='string'||!(/^[1-9]\d{3}-\d\d-\d\d$/).test(date)||date.length!==10)return null;
 const t=new Date(date+'T00:00:00.000Z');
 if(!Number.isFinite(t.getTime())||t.toISOString().slice(0,10)!==date)return null;
 let seed=2166136261;for(const ch of version+':'+date)seed=Math.imul(seed^ch.charCodeAt(0),16777619)>>>0;
 return Object.freeze({id:version+':'+date,date,seed,roomId:REGIMES[seed%4].id});
}
const api=Object.freeze({TICKS,WARMUP,DEFAULT_FEE,REGIMES,room,replay,baseline,daily,metric,syntheticBar,syntheticContext});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueEngine=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const LIMIT=480,MAX_TOKENS=256,MAX_NODES=200,MAX_NESTING=32,MAX_NUMBER=1e9;
const STATES=new Set(['close','pos','trade_pnl','bars_in_trade','dd','peak_dd']);
const FUNCTIONS=new Set(['sma','ema','return','vol','volatility','rsi','breakoutGap']);
const CANDLE_STATES=new Set(['open','high','low','volume']);
const CANDLE_METRICS=new Set(['volume_sma','vwap','obv','rel_volume']);
const TWO=new Set(['<=','>=','==','!=','&&','||']);
const ONE=new Set(['+','-','*','/','!','(',')','<','>','?',':']);
const NUMBER=/(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y,WORD=/[A-Za-z_][A-Za-z_0-9]*/y;
function syntax(code,message,index){
 const error=new SyntaxError(message+' (column '+(index+1)+')');
 error.code=code;error.index=index;error.column=index+1;return error;
}
function tokenize(text){
 if(typeof text!=='string')throw syntax('TEXT','Enter a rule',0);
 if(text.length>LIMIT)throw syntax('LIMIT','Rule exceeds '+LIMIT+' characters',LIMIT);
 const out=[];
 for(let pos=0;pos<text.length;){
  const at=pos,char=text[pos];if(char===' '||char==='\t'){pos++;continue;}
  let token;NUMBER.lastIndex=WORD.lastIndex=pos;
  const number=NUMBER.exec(text);
  if(number){
   const value=Number(number[0]);
   if(!Number.isFinite(value)||value>MAX_NUMBER)throw syntax('NUMBER','Number must be at most '+MAX_NUMBER,at);
   token={kind:'number',raw:number[0],value,at};
  }else{
   const word=WORD.exec(text),two=text.slice(pos,pos+2);
   if(word)token={kind:'word',raw:word[0],at};
   else if(TWO.has(two))token={kind:two,raw:two,at};
   else if(ONE.has(char))token={kind:char,raw:char,at};
   else throw syntax('CHARACTER','Unexpected character; use a single ASCII line',at);
  }
  if(out.length>=MAX_TOKENS)throw syntax('TOKENS','Rule has too many tokens',at);
  out.push(token);pos+=token.raw.length;
 }
 out.push({kind:'end',at:text.length});return out;
}
function parse(text,extraStates,extraMetrics){
 const tokens=tokenize(text);let i=0,depth=0,nodes=0;
 const peek=()=>tokens[i];
 const take=kind=>peek().kind===kind?tokens[i++]:null;
 const expect=(kind,message)=>take(kind)||(()=>{throw syntax('EXPECTED',message,peek().at);})();
 function nested(fn){
  if(depth>=MAX_NESTING)throw syntax('NESTING','Rule nesting exceeds '+MAX_NESTING,peek().at);
  depth++;try{return fn();}finally{depth--;}
 }
 function node(kind,token,fields){
  if(++nodes>MAX_NODES)throw syntax('NODES','Rule has too many parts',token.at);
  return {kind,...fields};
 }
 function primary(){
  const n=take('number');
  if(n)return node('number',n,{value:n.value});
  const w=take('word');
  if(w){
   if(FUNCTIONS.has(w.raw)||extraMetrics?.has(w.raw)){
    expect('(','Expected ( after '+w.raw);
    const arg=expect('number','Expected an integer lookback from 2 to 200');
    if(!/^\d+$/.test(arg.raw)||arg.value<2||arg.value>200)throw syntax('LOOKBACK','Lookback must be an integer from 2 to 200',arg.at);
    expect(')','Expected ) after lookback');
    return node('metric',w,{name:w.raw==='vol'?'volatility':w.raw,n:arg.value});
   }
   if(STATES.has(w.raw)||extraStates?.has(w.raw))return node('state',w,{name:w.raw});
   throw syntax('NAME','Unknown indicator or state: '+w.raw,w.at);
  }
  if(take('(')){
   const inner=nested(conditional);expect(')','Expected ) to close group');return inner;
  }
  throw syntax('EXPRESSION','Expected an expression',peek().at);
 }
 function unary(){
  const op=take('+')||take('-')||take('!');
  return op?node('unary',op,{op:op.kind,right:nested(unary)}):primary();
 }
 function binary(next,ops){
  let left=next();
  while(ops.includes(peek().kind)){
   const op=tokens[i++];left=node('binary',op,{op:op.kind,left,right:next()});
  }
  return left;
 }
 const times=()=>binary(unary,['*','/']);
 const add=()=>binary(times,['+','-']);
 const relation=()=>binary(add,['<','<=','>','>=']);
 const equality=()=>binary(relation,['==','!=']);
 const and=()=>binary(equality,['&&']);
 const or=()=>binary(and,['||']);
 function conditional(){
  const condition=or(),q=take('?');
  if(!q)return condition;
  const yes=nested(conditional);expect(':','Expected : after the true branch');
  return node('ternary',q,{condition,yes,no:nested(conditional)});
 }
 const ast=conditional();
 if(peek().kind!=='end')throw syntax('TRAILING','Unexpected token '+peek().raw,peek().at);
 return ast;
}
const MISSING=Symbol('missing'),INFINITE=Symbol('non-finite'),DIVIDE=Symbol('division-by-zero');
const special=value=>typeof value==='symbol';
function observation(value){
 return value===undefined||value===null?MISSING:Number.isFinite(value)?value:INFINITE;
}
const finite=value=>Number.isFinite(value)?value:INFINITE;
function evaluate(node,ctx){
 switch(node.kind){
 case 'number':return node.value;
 case 'state':return observation(node.name==='peak_dd'?(ctx?.peak_dd??ctx?.dd):ctx?.[node.name]);
 case 'metric':return observation(typeof ctx?.metric==='function'?ctx.metric(node.name,node.n):undefined);
 case 'unary':{
  const right=evaluate(node.right,ctx);
  if(special(right))return right;
  if(node.op==='!')return !right;
  return node.op==='-'?finite(-Number(right)):Number(right);
 }
 case 'ternary':{
  const condition=evaluate(node.condition,ctx);
  return special(condition)?condition:evaluate(condition?node.yes:node.no,ctx);
 }
 case 'binary':{
  const l=evaluate(node.left,ctx),op=node.op;
  if(special(l)&&l!==MISSING)return l;
  if(op==='&&'||op==='||'){
   if(l===MISSING)return MISSING;
   if(op==='&&'&&!l)return false;
   if(op==='||'&&l)return true;
   const r=evaluate(node.right,ctx);return special(r)?r:!!r;
  }
  const r=evaluate(node.right,ctx);
  if(special(r)&&r!==MISSING)return r;
  const cmp=op==='<'||op==='<='||op==='>'||op==='>='||op==='=='||op==='!=';
  if(l===MISSING||r===MISSING){
   // A warming-up observation is false only when compared directly.
   // Preserve the distinction from a missing value produced in arithmetic.
   const observed=n=>n.kind==='state'||n.kind==='metric';
   return cmp&&(l!==MISSING||observed(node.left))&&(r!==MISSING||observed(node.right))?false:MISSING;
  }
  const a=Number(l),b=Number(r);
  switch(op){
  case '+':return finite(a+b);
  case '-':return finite(a-b);
  case '*':return finite(a*b);
  case '/':return b===0?DIVIDE:finite(a/b);
  case '<':return a<b;
  case '<=':return a<=b;
  case '>':return a>b;
  case '>=':return a>=b;
  case '==':return a===b;
  case '!=':return a!==b;
  }
 }
 }
 return INFINITE;
}
function clamp(value){return Math.max(-1,Math.min(1,Number(value)))||0;}
function compileAst(ast){
 return ctx=>{const value=evaluate(ast,ctx);return special(value)?0:clamp(value);};
}
function previewAst(ast,ctx){
 const value=evaluate(ast,ctx);
 return special(value)?{value:null,issue:value.description}:{value:clamp(value)};
}
function compile(text){return compileAst(parse(text,CANDLE_STATES,CANDLE_METRICS));}
function preview(text,ctx){return previewAst(parse(text,CANDLE_STATES,CANDLE_METRICS),ctx);}
function compileLegacy(text){return compileAst(parse(text));}
function previewLegacy(text,ctx){return previewAst(parse(text),ctx);}
function normalize(text){
 parse(text,CANDLE_STATES,CANDLE_METRICS);return text.replace(/[ \t]+/g,' ').trim();
}
function compileReplay(text,{channels=[]}={}){
 const allowed=/^[A-Za-z][A-Za-z_0-9]{0,63}$/;
 for(const name of channels)if(typeof name!=='string'||!allowed.test(name)||STATES.has(name)||FUNCTIONS.has(name)||['open','high','low','volume','time','openTime','volume_sma','constructor','prototype','__proto__','toString'].includes(name))throw new Error('Invalid or reserved feature: '+name);
 const extraMetrics=new Set(['volume_sma','vwap','obv','rel_volume','logReturn','drawup','maxDrawdown','zScore','trendSlope','smaGap','emaGap','downsideVol','upShare','sharpeLike','acceleration','efficiency','rangePosition','medianGap']);
 for(const name of channels)if(extraMetrics.has(name))throw new Error('Invalid or reserved feature: '+name);
 const ast=parse(text,new Set(['open','high','low','volume',...channels]),extraMetrics);
 const inputs=new Set();let lookback=0;
 function visit(n){
  if(n.kind==='state'&&(['volume','open','high','low'].includes(n.name)||channels.includes(n.name)))inputs.add(n.name);
  if(n.kind==='metric'){
   if(['volume_sma','vwap','obv','rel_volume'].includes(n.name))inputs.add('volume');
   // One extra close is required for returns, volatility and breakout.
   lookback=Math.max(lookback,n.n);
  }
  for(const key of ['left','right','condition','yes','no'])if(n[key])visit(n[key]);
 }
 visit(ast);
 function decide(ctx){
  for(const name of inputs)if(!Number.isFinite(ctx?.[name]))throw Error('Missing input: '+name);
  const x=evaluate(ast,{...ctx,metric(name,n){
   const value=typeof ctx?.metric==='function'?ctx.metric(name,n):undefined;
   if(!Number.isFinite(value))throw Error('Unavailable signal: '+name+'('+n+')');
   return value;
  }});
  if(special(x))throw Error('Unavailable signal: '+x.description);
  return clamp(x);
 }
 return Object.freeze({decide,inputs:Object.freeze([...inputs]),lookback});
}
const api=Object.freeze({compile,compileReplay,compileLegacy,preview,previewLegacy,normalize,LIMIT});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueRule=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const NAMES=Object.freeze(['volume_sma','vwap','obv','rel_volume']);
const MIN_LOOKBACK=2,MAX_LOOKBACK=200;

function volume(bar){
 const n=bar?.volume;
 if(n===undefined||n===null)throw new RangeError('No recorded volume for a required bar.');
 if(typeof n!=='number'||!Number.isFinite(n)||n<0)throw new RangeError('Invalid recorded volume.');
 return n;
}
function observedPrice(bar,key){
 const n=bar?.[key];
 if(typeof n!=='number'||!Number.isFinite(n)||n<=0)throw new RangeError('Invalid observed '+key+' for volume indicator.');
 return n;
}
function output(n){
 if(!Number.isFinite(n))throw new RangeError('Volume indicator overflow.');
 return n===0?0:n;
}
// If the scaled sum almost rounds over one, cap that rounding error. It is
// impossible for a mean of nonnegative inputs to exceed the largest input.
function scaledMean(volumes,max){
 return Math.min(1,volumes.reduce((sum,n)=>sum+n/max,0)/volumes.length);
}
function metric(bars,name,n){
 if(!Array.isArray(bars))throw new TypeError('Expected observed bars.');
 if(!NAMES.includes(name))throw new RangeError('Unknown volume indicator.');
 if(!Number.isSafeInteger(n)||n<MIN_LOOKBACK||n>MAX_LOOKBACK)throw new RangeError('Volume lookback must be 2 to 200 bars.');
 const need=n+Number(name==='obv'||name==='rel_volume'),length=bars.length;
 // Only examine the relevant suffix of already observed data. For a cold
 // window, validate volume that is present before reporting insufficient history.
 const tail=[];
 for(let i=Math.max(0,length-need);i<length;i++){
  const bar=bars[i];
  tail.push({bar,volume:volume(bar)});
 }
 if(tail.length<need)return null;
 const volumes=tail.map(x=>x.volume);
 if(name==='rel_volume'){
  const current=volumes.pop(),max=Math.max(...volumes);
  return max===0?null:output((current/max)/scaledMean(volumes,max));
 }
 const weights=name==='obv'?volumes.slice(1):volumes;
 const max=Math.max(...weights);
 if(name==='volume_sma')return max===0?0:output(max*scaledMean(volumes,max));
 if(name==='obv'){
  let prev=observedPrice(tail[0].bar,'close'),sum=0;
  // Rolling OBV is anchored to zero at the first close; equal prices add zero.
  for(let i=1;i<need;i++){
   const close=observedPrice(tail[i].bar,'close');
   if(max!==0)sum+=(close>prev?1:close<prev?-1:0)*(volumes[i]/max);
   prev=close;
  }
  return output(max*sum);
 }
 const prices=tail.map(({bar})=>{
  const high=observedPrice(bar,'high'),low=observedPrice(bar,'low'),close=observedPrice(bar,'close');
  if(high<close||low>close)throw new RangeError('Invalid observed high/low for VWAP.');
  // Divide each field before adding to avoid overflowing a finite typical price.
  return Math.max(low,Math.min(high,high/3+low/3+close/3));
 });
 if(max===0)return null;
 const scale=Math.max(...prices.filter((_,i)=>volumes[i]>0));
 let weightSum=0,weightedPrice=0;
 for(let i=0;i<need;i++){
  const weight=volumes[i]/max;
  if(weight===0)continue;
  weightSum+=weight;weightedPrice+=weight*(prices[i]/scale);
 }
 return output(scale*Math.min(1,weightedPrice/weightSum));
}
const api=Object.freeze({NAMES,MIN_LOOKBACK,MAX_LOOKBACK,metric});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueVolume=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const checked=new WeakSet();
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
 [Object.prototype,null].includes(Object.getPrototypeOf(x));
function time(value,label='Timestamp'){
 if(Number.isSafeInteger(value)&&value>=0&&value<=253402300799999)return value;
 if(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(value)){
  const ms=Date.parse(value), canon=value.replace(/(?:\.(\d{1,3}))?Z$/,(_,frac)=>'.'+(frac??'').padEnd(3,'0')+'Z');
  if(ms>=0&&new Date(ms).toISOString()===canon)return ms;
 }
 throw new TypeError(label+' must be strict UTC ISO or epoch milliseconds.');
}
const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const keyOK=name=>/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(name)&&!Object.hasOwn(Object.prototype,name);
function validate(data){
 if(checked.has(data))return data;
 if(!record(data)||data.version!==1||typeof data.source!=='string'||!data.source.trim()||data.source.length>500||
    !Array.isArray(data.bars)||!data.bars.length||data.bars.length>1000000)throw new TypeError('Invalid replay dataset header.');
 let previous=-1;
 const explicitOpen=data.bars[0]?.openTime!==undefined;
 const bars=Array.from(data.bars,(b,i)=>{
  if(!record(b))throw new TypeError('Invalid bar '+i+'.');
  const stamp=time(b.time,'Bar '+i+' close time'),{open,high,low,close,volume}=b;
  if((b.openTime!==undefined)!==explicitOpen)throw new TypeError('Provide openTime for all bars or none.');
  const openTime=explicitOpen?time(b.openTime,'Bar '+i+' open time'):null;
  if(explicitOpen&&(openTime>=stamp||openTime<previous))throw new TypeError('Bar '+i+' open must precede its close without overlapping a prior bar.');
  if(stamp<=previous)throw new TypeError('Bar timestamps must increase strictly at row '+i+'.');
  if(![open,high,low,close].every(positive)||low>Math.min(open,close)||high<Math.max(open,close))
   throw new TypeError('Invalid OHLC envelope at row '+i+'.');
  if(volume!==undefined&&volume!==null&&(!Number.isFinite(volume)||volume<0))throw new TypeError('Invalid volume at row '+i+'.');
  previous=stamp;
  return Object.freeze({time:stamp,...(explicitOpen?{openTime}:{}),open,high,low,close,...(volume==null?{}:{volume})});
 });
 const input=data.features===undefined?{}:data.features;
 if(!record(input)||Object.keys(input).length>128)throw new TypeError('Invalid features object.');
 const features=Object.create(null);
 let eventCount=0;
 for(const [name,series] of Object.entries(input)){
  if(!keyOK(name)||!Array.isArray(series)||(eventCount+=series.length)>1000000)throw new TypeError('Invalid feature series: '+name);
  let obs=-1,pub=-1;
  features[name]=Object.freeze(Array.from(series,(sample,i)=>{
   if(!record(sample)||!Object.hasOwn(sample,'value')||sample.value!==null&&!Number.isFinite(sample.value))
    throw new TypeError('Invalid '+name+' sample '+i+'.');
   const observedAt=time(sample.observedAt,name+' observedAt'),availableAt=time(sample.availableAt,name+' availableAt');
   if(observedAt>availableAt||observedAt<=obs||availableAt<=pub)
    throw new TypeError(name+' sample '+i+' must have explicit causal, strictly increasing timestamps.');
   obs=observedAt;pub=availableAt;
   return Object.freeze({observedAt,availableAt,value:sample.value});
  }));
 }
 const result=Object.freeze({version:1,source:data.source.trim(),executionClock:explicitOpen?'explicit-next-open':'next-row-open-time-unspecified',bars:Object.freeze(bars),features:Object.freeze(features)});
 checked.add(result);
 return result;
}
// Latest published sample only, not the latest observation in the file. A missing
// sample (value:null) suppresses the series until a new explicit value appears.
// Freshness is measured since observation, not since publication.
function asOf(dataset,name,at,{maxAgeMs=0}={}){
 const x=validate(dataset), stamp=time(at,'As-of time');
 if(!Number.isSafeInteger(maxAgeMs)||maxAgeMs<0)throw new TypeError('maxAgeMs must be a nonnegative integer.');
 const series=x.features[name];
 if(!series)return null;
 let lo=0,hi=series.length;
 while(lo<hi){
  const mid=(lo+hi)>>>1;
  if(series[mid].availableAt<=stamp)lo=mid+1;else hi=mid;
 }
 const sample=series[lo-1];
 if(!sample||sample.value===null||stamp-sample.observedAt>maxAgeMs)return null;
 return Object.freeze({...sample,ageMs:stamp-sample.observedAt});
}
function fromCSV(csv,{source}={}){
 if(typeof csv!=='string'||csv.length>80000000)throw new TypeError('Invalid replay CSV.');
 const lines=csv.replace(/^\ufeff/,'').trimEnd().split(/\r?\n/);
 const header=lines.shift();
 if(!/^(?:openTime,)?time,open,high,low,close(?:,volume)?$/.test(header))throw new TypeError('Expected CSV header [openTime,]time,open,high,low,close[,volume].');
 const explicitOpen=header.startsWith('openTime,');
 const hasVolume=header.endsWith(',volume');
 const scalar=(text,i)=>{
  if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text))throw new TypeError('Invalid CSV number at row '+i+'.');
  return Number(text);
 };
 const bars=lines.map((line,i)=>{
  const cells=line.split(',');
  if(cells.length!==(hasVolume?6:5)+(explicitOpen?1:0))throw new TypeError('Invalid CSV field count at row '+(i+2)+'.');
  const stampOf=s=>/^\d+$/.test(s)?Number(s):s;
  const openTime=explicitOpen?stampOf(cells.shift()):null;
  const [stamp,o,h,l,c,v]=cells;
  return {time:stampOf(stamp),...(explicitOpen?{openTime}:{}),open:scalar(o,i+2),high:scalar(h,i+2),low:scalar(l,i+2),
   close:scalar(c,i+2),...(hasVolume&&v!==''?{volume:scalar(v,i+2)}:{})};
 });
 return validate({version:1,source,bars});
}
const api=Object.freeze({validate,asOf,fromCSV,time});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.ReplayData=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const common=typeof module!=='undefined'&&module.exports;
const Data=common?require('./replay-data.cjs'):root.ReplayData;
const Engine=common?require('./rogue.cjs'):root.RogueEngine;
const MAX_TICKS=100000, EPS=Number.EPSILON*32;
const f=Number.isFinite;
function getRate(value,label){
 if(!f(value)||value<0||value>1000)throw RangeError(label+' must be explicit, finite and from 0 to 1000 bps.');
 return value/10000;
}
function finite(x,label){
 if(!f(x))throw RangeError('Historical replay overflow: '+label+'.');
 return x;
}
function run({dataset,bars,features,source,decide,execution,initialCapital=1,from,to}={}){
 if(typeof decide!=='function')throw TypeError('Expected a historical decision callback.');
 if(!f(initialCapital)||initialCapital<=0)throw RangeError('Initial capital must be finite and positive.');
 if(!execution||typeof execution!=='object')throw TypeError('Historical execution assumptions must be explicit.');
 const fee=getRate(execution.feeBps,'Fee per side'),slip=getRate(execution.slippageBps,'Slippage per side');
 const includeFunding=execution.includeFunding??false, featureMaxAgeMs=execution.featureMaxAgeMs??0;
 if(typeof includeFunding!=='boolean'||!Number.isSafeInteger(featureMaxAgeMs)||featureMaxAgeMs<0)
  throw TypeError('Invalid historical execution options.');
 const x=Data.validate(dataset??{version:1,source,bars,features}),tape=x.bars;
 const start=from===undefined?tape[0].time:Data.time(from,'Replay start');
 const end=to===undefined?tape.at(-1).time:Data.time(to,'Replay end');
 const first=tape.findIndex(b=>b.time>=start&&b.time<=end);
 let last=first;
 if(first>=0)while(last+1<tape.length&&tape[last+1].time<=end)last++;
 if(first<0||last<=first)throw RangeError('Select at least two recorded bars between start and end.');
 if(last-first>MAX_TICKS)throw RangeError('Too many selected historical bars; narrow the period.');
 let events=[];
 if(includeFunding){
  const supplied=execution.fundingEvents??dataset?.fundingEvents;
  if(!Array.isArray(supplied)||supplied.length>MAX_TICKS*5)throw TypeError('Funding requires an explicit settlement event array.');
  if(x.executionClock!=='explicit-next-open')throw TypeError('Funding requires recorded openTime on every bar.');
  let previous=-1;
  events=Array.from(supplied,(event,i)=>{
   const at=Data.time(event?.time,'Funding event '+i);
   if(at<=previous||!f(event.rate)||Math.abs(event.rate)>1||!f(event.markPrice)||event.markPrice<=0)
    throw TypeError('Funding events require increasing times, decimal rates and positive actual markPrice.');
   previous=at;return {time:at,rate:event.rate,markPrice:event.markPrice};
  }).filter(event=>event.time>tape[first].time&&event.time<=tape[last].time);
 }else if(execution.fundingEvents!==undefined)throw TypeError('Explicit funding events require includeFunding: true.');
 const diagnostics={lookbackMisses:0,optionalFeatureMisses:0,fundingEventsApplied:0,missingVolumeBars:0};
 for(let i=first;i<=last;i++)if(tape[i].volume===undefined)diagnostics.missingVolumeBars++;
 const net={cash:initialCapital,shares:0},raw={cash:initialCapital,shares:0};
 const orders=[],settlements=[],decisions=[],equity=[1],gross=[1],feesByBar=[0],fundingByBar=[0],times=[tape[first].time];
 const feeBreakdown={turnover:0,slippage:0,funding:0},rawFees={turnover:0,slippage:0,funding:0};
 let target=0,eventIndex=0,netPeak=1,maxDD=0,liquidated=false,grossStopped=false,liquidationTick=null,
  liquidationReason=null,liquidationTime=null,liquidationMark=null,side=0,entryPrice=null,barsInTrade=0;
 const nav=(book,mark)=>finite(book.cash+book.shares*mark,'mark-to-market value');
 const sign=x=>Math.abs(x)<=Number.MIN_VALUE?0:Math.sign(x);
 const nonnegative=(book,mark)=>Math.max(0,nav(book,mark));
 function fill(book,mark,exposure,feeRate,slippageRate){
  const before=nav(book,mark);if(before<=0){book.cash=0;book.shares=0;return null;}
  const existing=finite(book.shares*mark,'held notional');
  const want=finite(exposure*before-existing,'target notional');
  if(Math.abs(want)<=EPS*Math.max(before,Math.abs(existing)))return null;
  const direction=Math.sign(want),tradePrice=finite(mark*(1+direction*slippageRate),'execution price');
  // Solve the desired after-cost exposure against the quoted open mark:
  // new position notional = target * (NAV - slippage - fee).
  const costPerMarkedNotional=slippageRate+feeRate*(1+direction*slippageRate);
  const delta=finite(want/(1+direction*exposure*costPerMarkedNotional),'order notional');
  const quantity=finite(delta/mark,'order quantity'),notional=finite(quantity*tradePrice,'filled notional');
  const paid=finite(Math.abs(notional)*feeRate,'turnover fee');
  const slipCost=finite(Math.abs(delta)*slippageRate,'slippage cost');
  book.shares=exposure===0?0:finite(book.shares+quantity,'post-trade quantity');
  book.cash=finite(book.cash-notional-paid,'post-trade cash');
  return {quantity,price:tradePrice,markPrice:mark,notional:Math.abs(notional),markedTurnover:Math.abs(delta),turnoverFee:paid,slippageCost:slipCost};
 }
 function stop(reason,point,time,mark){
  liquidated=true;liquidationReason=reason;liquidationTick=point;liquidationTime=time;liquidationMark=mark;net.cash=0;net.shares=0;
 }
 function settle(until,point){
  let charge=0;
  while(eventIndex<events.length&&events[eventIndex].time<=until&&!liquidated){
   const event=events[eventIndex++],qty=net.shares;
   const paid=finite(qty*event.markPrice*event.rate,'funding settlement');
   net.cash=finite(net.cash-paid,'cash after funding');
   charge=finite(charge+paid,'bar funding');
   settlements.push({...event,quantity:qty,charge:paid});
   diagnostics.fundingEventsApplied++;
   if(nav(net,event.markPrice)<=0)stop('funding-mark',point,event.time,event.markPrice);
  }
  return charge;
 }
 function exposureAt(book,mark,value=nav(book,mark)){
  return value>0?finite(book.shares*mark/value,'actual exposure'):0;
 }
 function checkedVolume(bar){
  if(bar.volume===undefined)throw RangeError('No recorded volume for '+new Date(bar.time).toISOString()+'.');
  return bar.volume;
 }
 function observed(bar){
  return Object.freeze({time:bar.time,openTime:bar.openTime??null,open:bar.open,high:bar.high,low:bar.low,close:bar.close,
   get volume(){return checkedVolume(bar);}});
 }
 function context(i){
  const bar=tape[i],point=i-first;
  const close=bar.close, entry=entryPrice;
  const fundingSinceClose=settlements.at(-1)?.time??null;
  const tradePnl=entry===null?0:finite(side*(close/entry-1),'trade return');
  const dd=1-equity.at(-1)/netPeak;
  const closes=tape.slice(Math.max(0,i-200),i+1).map(b=>b.close);
  const featureAsOf=(name,{maxAgeMs=featureMaxAgeMs,required=true}={})=>{
   if(typeof name!=='string'||!name||typeof required!=='boolean')throw TypeError('Invalid historical feature request.');
   const result=Data.asOf(x,name,bar.time,{maxAgeMs});
   if(result!==null)return result;
   if(required)throw RangeError('No available, fresh observation for '+name+' at '+new Date(bar.time).toISOString()+'.');
   diagnostics.optionalFeatureMisses++;return null;
  };
  return Object.freeze({time:bar.time,tick:point,knownBars:i+1,openTime:bar.openTime??null,open:bar.open,high:bar.high,low:bar.low,
   close,lastClose:close,get volume(){return checkedVolume(bar);},pos:exposureAt(net,close),
   barsInTrade,bars_in_trade:barsInTrade,tradePnl,trade_pnl:tradePnl,dd,peak_dd:dd,lastFundingTime:fundingSinceClose,
   metric(name,n){
    if(name==='volume_sma'){
     if(!Number.isInteger(n)||n<2||n>200)throw RangeError('Volume lookback must be 2 to 200 bars.');
     if(i+1<n){diagnostics.lookbackMisses++;return null;}
     let sum=0;for(let j=i+1-n;j<=i;j++)sum+=checkedVolume(tape[j])/n;
     return finite(sum,'known volume mean');
    }
    if(!['sma','ema','return','logReturn','volatility','rsi','breakoutGap','drawup','maxDrawdown','zScore','trendSlope',
          'smaGap','emaGap','downsideVol','upShare','sharpeLike','acceleration','efficiency','rangePosition','medianGap'].includes(name)||
       !Number.isInteger(n)||n<2||n>200)throw TypeError('Unknown indicator or invalid historical lookback.');
    const value=Engine.metric(closes,name,n);
    if(value===null){diagnostics.lookbackMisses++;return null;}
    return finite(value,'historical indicator output');
   },
   feature(name,options){return featureAsOf(name,options)?.value??null;},featureAsOf,
   history(n=200){
    if(!Number.isInteger(n)||n<1||n>201)throw RangeError('Historical lookback must be 1 to 201 bars.');
    return Object.freeze(tape.slice(Math.max(0,i+1-n),i+1).map(observed));
   }
  });
 }
 for(let i=first;i<=last;i++){
  const bar=tape[i],point=i-first;
  if(point){
   const prior=tape[i-1];
   // A settlement exactly at the next open applies to inventory carried into
   // that boundary, before the next-open rebalance. Prior-close settlements
   // were already applied when their decision was computed.
   let funding=includeFunding?settle(bar.openTime,point):0;
   let turnover=0,slippage=0;
   if(!liquidated&&nav(net,bar.open)<=0)stop('opening-mark',point,bar.openTime??null,bar.open);
   if(!grossStopped&&nav(raw,liquidated?liquidationMark:bar.open)<=0){raw.cash=0;raw.shares=0;grossStopped=true;}
   if(!liquidated){
    const fillResult=fill(net,bar.open,target,fee,slip);
    if(fillResult){
     turnover=fillResult.turnoverFee;slippage=fillResult.slippageCost;
     orders.push({...fillResult,target,decisionTime:prior.time,fillTime:bar.openTime??null,barTime:bar.time,
      exposureAfter:exposureAt(net,bar.open)});
    }
    const now=sign(net.shares);
    if(now!==side){entryPrice=now?bar.open:null;barsInTrade=0;}
    side=now;if(side)barsInTrade++;else barsInTrade=0;
    if(!grossStopped)fill(raw,bar.open,target,0,0);
   }
   if(includeFunding&&!liquidated)funding=finite(funding+settle(bar.time,point),'bar funding');
   if(!liquidated&&nav(net,bar.close)<=0)stop('closing-mark',point,bar.time,bar.close);
   if(!grossStopped&&nav(raw,liquidated?liquidationMark:bar.close)<=0){raw.cash=0;raw.shares=0;grossStopped=true;}
   const marked=finite(nonnegative(net,bar.close)/initialCapital,'normalized net NAV');
   const markedGross=finite(nonnegative(raw,liquidated?liquidationMark:bar.close)/initialCapital,'normalized gross NAV');
   rawFees.turnover=finite(rawFees.turnover+turnover,'total turnover fees');
   rawFees.slippage=finite(rawFees.slippage+slippage,'total slippage');
   rawFees.funding=finite(rawFees.funding+funding,'total funding');
   equity.push(marked);gross.push(markedGross);times.push(bar.time);
   feesByBar.push(finite((turnover+slippage)/initialCapital,'normalized market costs'));
   fundingByBar.push(finite(funding/initialCapital,'normalized funding costs'));
   netPeak=Math.max(netPeak,marked);maxDD=Math.max(maxDD,1-marked/netPeak);
   if(liquidated)break;
  }
  if(i<last){
   target=decide(context(i));
   if(!f(target)||target< -1||target>1)throw RangeError('A decision after '+new Date(bar.time).toISOString()+' must be a finite target from -1 to 1.');
   target=target===0?0:target;
   decisions.push({time:bar.time,target});
  }
 }
 for(const key of Object.keys(rawFees))feeBreakdown[key]=finite(rawFees[key]/initialCapital,'normalized total '+key);
 const costs=finite(feeBreakdown.turnover+feeBreakdown.slippage,'normalized market costs');
 const stopTime=times.at(-1),lastObserved=tape[first+times.length-1];
 return {source:x.source,executionClock:x.executionClock,execution:{feeBps:execution.feeBps,slippageBps:execution.slippageBps,
  funding:includeFunding?'supplied-events-only':'disabled',finalExit:'mark-only',intrabarLiquidation:false},
  startTime:times[0],endTime:stopTime,requestedEndTime:tape[last].time,ticks:times.length-1,initialCapital,
  equity,gross,times,feesByBar,fundingByBar,orders,decisions,settlements,trades:orders.length,maxDD,
  net:equity.at(-1)-1,grossReturn:gross.at(-1)-1,feeDrag:gross.at(-1)-equity.at(-1),costs,
  totalNetCosts:finite(costs+feeBreakdown.funding,'total signed costs'),feeBreakdown,
  finalPosition:exposureAt(net,lastObserved.close),liquidated,liquidationTick,liquidationReason,liquidationTime,
  completed:!liquidated,diagnostics};
}
const api=Object.freeze({run,MAX_TICKS});
if(common)module.exports=api;else root.HistoricalReplay=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const start=Date.UTC(2025,0,2),end=Date.UTC(2025,0,6),hour=3600000;
const url='https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=3600&start=2025-01-02T00%3A00%3A00Z&end=2025-01-06T00%3A00%3A00Z';
function convert(rows){
 if(!Array.isArray(rows)||rows.length>300)throw new Error('Réponse Coinbase inattendue.');
 const bars=[];
 for(const raw of rows){
  if(!Array.isArray(raw)||raw.length!==6||!raw.every(Number.isFinite)||!Number.isSafeInteger(raw[0]))throw new Error('Bougie Coinbase invalide.');
  const [stamp,low,high,open,close,volume]=raw,openTime=stamp*1000;
  if(openTime>=start&&openTime<end){if(openTime%hour!==0)throw new Error('Bougie hors cadence horaire.');bars.push({openTime,time:openTime+hour,open,high,low,close,volume});}
 }
 bars.sort((a,b)=>a.openTime-b.openTime);
 if(bars.length!==96||bars.some((x,i)=>x.openTime!==start+i*hour))throw new Error('Historique Coinbase incomplet ou doublon : aucune bougie ajoutée artificiellement.');
 return {version:1,source:'Coinbase Exchange · BTC-USD spot · 96 bougies horaires · 2–6 janvier 2025 UTC',bars,features:{}};
}
const api=Object.freeze({url,convert});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.ReplayCoinbase=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const KEY='alpha-dungeon.tone.v1';
const FIN='fintwit',INST='institutional';
const pair=(en,fr)=>Object.freeze({en,fr});
const language=lang=>lang==='fr'?'fr':'en';
const accepted=v=>v===INST||v===FIN;
const titles=Object.freeze([
 [0,'Risk Budget Breach','Dépassement du budget de risque'],
 [100,'Unqualified: Material Risk','Non qualifié : risque significatif'],
 [300,'Cost-Constrained Strategy','Stratégie pénalisée par les coûts'],
 [600,'Sub-Benchmark Risk Profile','Profil de risque sous le seuil'],
 [1000,'Preliminary Qualification','Qualification préliminaire'],
 [2500,'Validated Risk Profile','Profil de risque validé'],
 [6000,'Strong Risk-Adjusted Performance','Performance ajustée du risque élevée'],
 [15000,'Advanced Quantitative Strategy','Stratégie quantitative avancée'],
 [40000,'High-Conviction Systematic Alpha','Alpha systématique à forte conviction'],
 [100000,'Institutional Alpha','Alpha institutionnel']
].map(([min,en,fr])=>Object.freeze({min,en,fr})));
function rank(score,lang='en'){
 if(!Number.isFinite(score)||score<0)return copy('unrated',lang);
 return titles.findLast(t=>score>=t.min)[language(lang)];
}
const words=Object.freeze({
 toneToggle:pair('Toggle Institutional Mode','Basculer le mode institutionnel'),
 toneStatus:pair('INSTITUTIONAL MODE · STRICT QUANT TERMINOLOGY','MODE INSTITUTIONNEL · TERMINOLOGIE FINANCIÈRE'),
 unrated:pair('Not evaluated','Non évalué'),
 floor:pair('Risk test','Test de risque'),
 scenario:pair('Simulated market scenario','Scénario de marché simulé'),
 marketUpdate:pair('MARKET UPDATE','POINT DE MARCHÉ'),
 scoreCard:pair('Quantitative tear sheet','Fiche d’analyse quantitative'),
 drawdown:pair('Maximum drawdown','Perte maximale'),
 fixedFees:pair('Fixed turnover fees','Frais fixes de rotation'),
 volumeImpact:pair('Square-root volume impact','Impact de volume en racine carrée'),
 activeRegimes:pair('Active regimes','Régimes actifs'),
 reference:pair('Reference strategy','Stratégie de référence'),
 failed:pair('Risk and performance thresholds not met','Seuils de risque et de performance non atteints'),
 qualified:pair('Risk and performance thresholds met','Seuils de risque et de performance atteints'),
 review:pair('Performance review','Analyse de performance'),
 execution:pair('Execution review','Analyse de l’exécution'),
 tape:pair('Simulated market data','Données de marché simulées'),
 event:pair('Simulated market event','Événement de marché simulé'),
 runAudit:pair('Export Run JSON','Exporter le rapport JSON'),
 liquidation:pair('Risk limit triggered','Limite de risque déclenchée'),
 share:pair('Share results','Partager les résultats'),
 noShare:pair('Contains the original rule. Share only if you intend to disclose it.','Contient la règle d’origine. Ne partager que si tu souhaites la divulguer.')
});
function copy(key,lang='en'){return words[key]?.[language(lang)]??'';}
function diagnose(m={},cfg={},lang='en'){
 const fr=language(lang)==='fr',locale=fr?'fr-FR':'en-US';
 const n=x=>Number.isFinite(x)?new Intl.NumberFormat(locale,{maximumFractionDigits:2}).format(x):'—';
 const pc=x=>Number.isFinite(x)?new Intl.NumberFormat(locale,{style:'percent',minimumFractionDigits:1,maximumFractionDigits:2}).format(x):'—';
 const k=m.roastKey;
 const limited=fr?' Le barème de score restreint s’applique.':' The restricted scoring formula applies.';
 if(k==='liquidated'||m.liquidated)return fr?'La limite de risque a interrompu la simulation.':'The risk limit terminated the simulation.';
 if(k==='annualization')return fr?'Fréquence des barres inconnue : score non calculé.':'Bar frequency is unknown; no score is calculated.';
 if(k==='net')return (fr?'Le rendement net après coûts est inférieur ou égal à zéro.':'Net return after costs was nonpositive.')+limited;
 if(k==='drawdown')return (fr?'La perte maximale a dépassé le seuil de '+pc(cfg.maxDD)+'.':'Maximum drawdown exceeded the '+pc(cfg.maxDD)+' risk gate.')+limited;
 if(k==='sharpe')return (fr?'Le ratio de Sharpe annualisé est inférieur au seuil de '+n(cfg.minSharpe)+'.':'Annualized Sharpe fell below the '+n(cfg.minSharpe)+' threshold.')+limited;
 if(k==='profit-factor')return (fr?'Le facteur de profit est inférieur au seuil de '+n(cfg.minPF)+'.':'Profit factor fell below the '+n(cfg.minPF)+' threshold.')+limited;
 if(k==='drawdown20-penalty')return fr?'Le score intègre une pénalité liée au repli sur 20 barres.':'The score includes a drawdown penalty over a rolling 20-bar window.';
 if(k==='drawdown-penalty')return fr?'Le score intègre une pénalité liée à la perte maximale.':'The score includes a maximum drawdown penalty.';
 return fr?'Les critères de calcul du score ajusté du risque sont satisfaits.':'The risk-adjusted scoring criteria are satisfied.';
}
function event(entry,tone,lang='en'){
 const l=language(lang),serious=tone===INST,fields=entry?.[serious?INST:FIN]??(serious?null:entry);
 const title=fields?.['title_'+l]||copy('event',l),headline=fields?.['headline_'+l]||copy('scenario',l);
 return {title,headline,badge:serious?(entry?.category==='persistent'?(l==='fr'?'RÉGIME':'REGIME'):(l==='fr'?'OBSERVATION':'EVENT')):entry?.badge??''};
}
function create({storage,location,history}={}){
 let state=FIN;
 const raw=()=>new URL(location?.href??'https://eclin-hub.github.io/alpha-dungeon-play/');
 function save(){try{storage?.setItem(KEY,state);}catch{}}
 try{const prior=storage?.getItem(KEY);if(accepted(prior))state=prior;}catch{}
 let override;try{override=raw().searchParams.get('tone');}catch{}
 if(accepted(override)){state=override;save();}
 function get(){return state;}
 function isInstitutional(){return state===INST;}
 function href(url,{force=false}={}){
  const u=new URL(String(url),raw());
  if(u.origin===raw().origin&&(force||state===INST||u.searchParams.has('tone')))u.searchParams.set('tone',state);
  return u.href;
 }
 function set(value){
  if(!accepted(value))return get();
  state=value;save();
  try{history?.replaceState(history.state??null,'',href(raw(),{force:true}));}catch{}
  return get();
 }
 return Object.freeze({get,set,isInstitutional,href});
}
const api=Object.freeze({KEY,FIN,INST,TITLES:titles,create,rank,copy,diagnose,event});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueTone=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(){
'use strict';
const $=id=>document.getElementById(id);
let storage=null;try{storage=localStorage;}catch{}
const languageKey='alpha.r2.lang';
let lang='en';try{if(storage?.getItem(languageKey)==='fr')lang='fr';}catch{}
const t=(en,fr)=>lang==='fr'?fr:en;
const staticTexts=[...document.querySelectorAll('[data-replay-fr]')].map(n=>[n,n.textContent]);
const ariaTexts=[...document.querySelectorAll('[data-replay-aria-fr]')].map(n=>[n,n.getAttribute('aria-label')]);
let afterLocale=()=>{},refreshTone=()=>{};
function paintLocale(){
 document.documentElement.lang=lang;
 document.title=$('replayRule')?t('Alpha Dungeon · Historical Replay','Alpha Dungeon · Replay historique'):t('Replay Format · Alpha Dungeon','Format du Replay · Alpha Dungeon');
 for(const [n,en] of staticTexts)n.textContent=t(en,n.dataset.replayFr);
 for(const [n,en] of ariaTexts)n.setAttribute('aria-label',t(en,n.dataset.replayAriaFr));
 $('replayEn').setAttribute('aria-pressed',String(lang==='en'));$('replayFr').setAttribute('aria-pressed',String(lang==='fr'));
 refreshTone();afterLocale();
}
function setLocale(next){lang=next;try{storage?.setItem(languageKey,lang);}catch{}paintLocale();}
$('replayEn').onclick=()=>setLocale('en');$('replayFr').onclick=()=>setLocale('fr');

if(typeof RogueTone!=='undefined'&&$('toneToggle')){
 const tone=RogueTone.create({storage,location,history});
 const renderTone=()=>{
  document.documentElement.dataset.tone=tone.get();delete document.documentElement.dataset.toneBoot;
  const serious=tone.isInstitutional(),button=$('toneToggle');
  button.textContent=serious?'🔒':'🔓';button.setAttribute('aria-pressed',String(serious));button.setAttribute('aria-label',RogueTone.copy('toneToggle',lang));
  $('toneStatus').textContent=serious?RogueTone.copy('toneStatus',lang):'X Arena';
  document.querySelectorAll('a[href^="./"],a[data-tone-href]').forEach(a=>{const base=a.dataset.toneHref??a.getAttribute('href');a.dataset.toneHref=base;a.setAttribute('href',serious?tone.href(base):base);});
 };
 $('toneToggle').onclick=()=>{tone.set(tone.isInstitutional()?'fintwit':'institutional');renderTone();};refreshTone=renderTone;
}
paintLocale();
if(!$('replayRule'))return;

let dataset=null,fundingEvents=null,inputEpoch=0,last=null,kind='';
const nFmt=x=>new Intl.NumberFormat(t('en-US','fr-FR'),{maximumFractionDigits:2}).format(x);
const nPercent=x=>new Intl.NumberFormat(t('en-US','fr-FR'),{style:'percent',minimumFractionDigits:2,maximumFractionDigits:2}).format(x);
const utc=t=>new Date(t).toISOString().replace('T',' ').slice(0,16)+' UTC';
function showRule(){
 const input=$('replayRule'), status=$('replayRuleStatus');
 input.removeAttribute('aria-invalid');
 let rule;
 try{rule=RogueRule.compileReplay(input.value.trim(),{channels:Object.keys(dataset?.features||{})});}
 catch(e){input.setAttribute('aria-invalid','true');status.dataset.state='invalid';status.textContent=t('INVALID RULE · ','RÈGLE INVALIDE · ')+e.message;$('replayRun').disabled=true;return;}
 const issue=!dataset?t('Load bars to check the required data.','Charge des bougies pour vérifier les données nécessaires.'):
  dataset.bars.length<=rule.lookback+1?t('Not enough history for this window.','Historique trop court pour cette fenêtre.'):
  rule.inputs.includes('volume')&&dataset.bars.some(b=>!Object.hasOwn(b,'volume'))?t('Some bars are missing volume.','Volume manquant dans certaines bougies.'):null;
 status.dataset.state=issue?'sample-missing':'valid';
 status.textContent=issue?t('VALID SYNTAX · ','SYNTAXE VALIDE · ')+issue:t('VALID SYNTAX · Ready to replay.','SYNTAXE VALIDE · Prête pour le replay.');
 $('replayRun').disabled=!dataset||!!issue;
}
$('replayRule').addEventListener('input',showRule);

function reset(){
 ++inputEpoch;dataset=null;fundingEvents=null;last=null;
 showRule();$('replayFunding').checked=false;$('replayResult').hidden=true;$('replayError').textContent='';
 return inputEpoch;
}
function accept(raw,label,events=null){
 const data=ReplayData.validate(raw);
 if(data.bars.length<2||data.bars.length>75000)throw new Error(t('Replay accepts 2 to 75,000 bars.','Le replay accepte de 2 à 75 000 bougies.'));
 dataset=data;fundingEvents=events;kind=label;paintDataset();showRule();
}
const kindLabel=()=>({csv:t('CSV import','CSV importé'),json:t('JSON import','JSON importé'),sample:t('FICTIONAL','FICTIF'),coinbase:t('HISTORICAL · Coinbase','HISTORIQUE · Coinbase')})[kind]??kind;
const sourceLabel=()=>kind==='sample'?t('Fictional bars for format testing','Bougies fictives pour vérifier le format'):dataset.source;
function paintDataset(){
 const data=dataset;
 const names=Object.keys(data.features),v=data.bars.filter(b=>Object.hasOwn(b,'volume')).length;
 $('fileStatus').textContent=kindLabel()+' · '+sourceLabel()+' · '+nFmt(data.bars.length)+t(' bars · volume: ',' bougies · volume : ')+v+'/'+data.bars.length+
  ' · '+(names.length?t('Signals: ','Signaux : ')+names.join(', '):t('no external signals','aucun signal externe'))+
  (data.executionClock==='explicit-next-open'?'':t(' · no open timestamp: uses the next-row convention.',' · heure d’ouverture non fournie : convention de la ligne suivante.'));
 showRule();
}
function problem(e){$('fileStatus').textContent=t('Data not loaded.','Données non chargées.');$('replayError').textContent=String(e?.message||e);}
$('dataset').addEventListener('change',async()=>{
 const epoch=reset(),f=$('dataset').files[0];
 if(!f){$('fileStatus').textContent=t('No data loaded.','Aucune donnée chargée.');return;}
 try{
  if(f.size>8*1024*1024)throw new Error(t('File is too large: maximum 8 MiB.','Fichier trop volumineux : maximum 8 Mio.'));
  const text=await f.text();if(epoch!==inputEpoch)return;
  if(/\.csv$/i.test(f.name)){accept(ReplayData.fromCSV(text,{source:f.name}),'csv');return;}
  const raw=JSON.parse(text);accept(raw,'json',raw.fundingEvents??null);
 }catch(e){if(epoch===inputEpoch)problem(e);}
});
$('replaySample').onclick=()=>{
 reset();$('dataset').value='';
 const start=Date.UTC(2025,0,2),h=3600000;
 const bars=Array.from({length:72},(_,i)=>{
  const open=100+i*.2+Math.sin(i/4),close=open+.2*Math.cos(i/3)+.09;
  return {openTime:start+i*h,time:start+(i+1)*h,open,high:Math.max(open,close)+.2,low:Math.min(open,close)-.2,close,volume:1000+25*(i%13)};
 });
 try{accept({version:1,source:'Bougies fictives pour vérifier le format',bars},'sample');}catch(e){problem(e);}
};
$('replayCoinbase').onclick=async()=>{
 const epoch=reset();$('dataset').value='';$('fileStatus').textContent=t('Fetching public Coinbase candles…','Récupération des bougies publiques Coinbase…');
 try{
  const res=await fetch(ReplayCoinbase.url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(14000)});
  if(!res.ok)throw new Error(t('Coinbase unavailable (HTTP ','Coinbase indisponible (HTTP ')+res.status+t('). You can import a file.',' ). Tu peux importer un fichier.'));
  const raw=await res.json();if(epoch!==inputEpoch)return;
  accept(ReplayCoinbase.convert(raw),'coinbase');
 }catch(e){if(epoch===inputEpoch)problem(e);}
};
function tile(name,value){
 const box=document.createElement('div'),label=document.createElement('span'),number=document.createElement('strong');
 box.className='metric';label.textContent=name;number.textContent=value;box.append(label,number);return box;
}
function draw(r){
 const all=[...r.equity,...r.gross];let lo=1,hi=1;for(const x of all){lo=Math.min(lo,x);hi=Math.max(hi,x);}
 const y=x=>hi>lo?149-138*(x-lo)/(hi-lo):80;
 for(const [name,data] of [['.player',r.equity],['.bench',r.gross]]){
  const step=Math.max(1,Math.ceil(data.length/850)),parts=[];
  const point=i=>[8+624*i/Math.max(1,data.length-1),y(data[i])].map(v=>v.toFixed(2)).join(' ');
  for(let i=0;i<data.length;i+=step)parts.push(point(i));
  if((data.length-1)%step)parts.push(point(data.length-1));
  $('replayChart').querySelector(name).setAttribute('d','M'+parts.join('L'));
 }
}
$('replayForm').onsubmit=e=>{
 e.preventDefault();$('replayError').textContent='';$('replayResult').hidden=true;last=null;
 if(!dataset)return;
 try{
  const rule=RogueRule.compileReplay($('replayRule').value.trim(),{channels:Object.keys(dataset.features)});
  if(dataset.bars.length<=rule.lookback+1)throw Error(t('Not enough history for this window and next-open execution.','Historique trop court pour cette fenêtre et une exécution à l’ouverture suivante.'));
  const maxAgeMs=Number($('replayAge').value)*60000;
  const includeFunding=$('replayFunding')?.checked===true;
  if(includeFunding&&!Array.isArray(fundingEvents))throw Error(t('The JSON file has no funding settlements.','Règlements de funding absents du fichier JSON.'));
  const execution={feeBps:Number($('replayFee').value),slippageBps:Number($('replaySlip').value),includeFunding,...(includeFunding?{fundingEvents}:{})};
  const r=HistoricalReplay.run({dataset,execution,decide(ctx){
   if(ctx.tick<rule.lookback)return 0;
   const provided={close:ctx.close,open:ctx.open,high:ctx.high,low:ctx.low,pos:ctx.pos,trade_pnl:ctx.trade_pnl,bars_in_trade:ctx.bars_in_trade,dd:ctx.dd,peak_dd:ctx.peak_dd};
   for(const name of rule.inputs){
    if(name==='volume')provided.volume=ctx.volume;
    else if(!Object.hasOwn(provided,name))provided[name]=ctx.feature(name,{maxAgeMs});
   }
   provided.metric=(name,n)=>RogueVolume.NAMES.includes(name)?RogueVolume.metric(ctx.history(Math.min(201,n+1)),name,n):ctx.metric(name,n);
   return rule.decide(provided);
  }});
  last={kind,source:dataset.source,executionClock:dataset.executionClock,rule:$('replayRule').value,ruleWarmup:rule.lookback,maxAgeMs,execution:{...execution,fundingEvents:undefined},result:r};
  paintResult(r);draw(r);$('replayResult').hidden=false;
 }catch(e){$('replayError').textContent=String(e?.message||e);}
};
function paintResult(r){
  $('resultSource').textContent=kindLabel()+' · '+sourceLabel()+' · '+utc(r.times[0])+' → '+utc(r.times.at(-1))+
   t(' · Final position marked to market, without forced exit.',' · Position finale valorisée, sans clôture forcée.');
  $('replayMetrics').replaceChildren(tile(t('Net return','Rendement net'),nPercent(r.net)),tile(t('Maximum drawdown','Baisse maximale'),nPercent(r.maxDD)),
   tile(t('Net costs','Coûts nets'),nPercent(r.totalNetCosts)),tile(t('Fills','Exécutions'),nFmt(r.orders.length)));
}
afterLocale=()=>{showRule();if(dataset)paintDataset();if(last)paintResult(last.result);};
$('exportReplay').onclick=()=>{
 if(!last)return;
 const blob=new Blob([JSON.stringify(last,null,2)],{type:'application/json'});
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='alpha-dungeon-replay.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
};
showRule();
})();
