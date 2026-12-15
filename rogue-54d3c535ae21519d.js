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
const legacy=Object.freeze({
 fields:Object.freeze(['close','pos','bars_in_trade','trade_pnl','dd','peak_dd']),
 indicators:Object.freeze(['sma','ema','return','rsi','volatility','breakoutGap'])
});
const extended=Object.freeze({
 fields:Object.freeze(['open','high','low',...legacy.fields,'volume']),
 indicators:Object.freeze([...legacy.indicators,'volume_sma','rel_volume'])
});
const measurementGroups=({ohlcv=true}={})=>ohlcv?extended:legacy;
const WINDOW_MIN=2, WINDOW_MAX=20;
const ops=Object.freeze({'<':(a,b)=>a<b,'<=':(a,b)=>a<=b,'>':(a,b)=>a>b,'>=':(a,b)=>a>=b,'==':(a,b)=>a===b});
const validNumber=(x,l,h)=>Number.isFinite(x)&&x>=l&&x<=h;
function exact(x,keys,label){
 if(!x||typeof x!=='object'||Array.isArray(x)||![Object.prototype,null].includes(Object.getPrototypeOf(x)))throw Error(label+': plain object required.');
 if(Reflect.ownKeys(x).some(k=>!keys.includes(k)||!Object.hasOwn(Object.getOwnPropertyDescriptor(x,k),'value')))throw Error(label+': unexpected field.');
}
function list(x,l,h,label){
 if(!Array.isArray(x)||x.length<l||x.length>h||Array.from({length:x.length},(_,i)=>!Object.hasOwn(x,i)).some(Boolean))throw Error(label+': invalid length or holes.');
 return Array.from(x);
}
function validate(x,options){
 const measurements=measurementGroups(options);
 const {fields,indicators}=measurements;
 exact(x,['name','sleeves','provenance'],'Squad');
 if(typeof x.name!=='string'||!x.name.trim()||x.name.length>80)throw Error('Squad: name required.');
 if(x.provenance!==undefined&&(typeof x.provenance!=='string'||x.provenance.length>250))throw Error('Invalid provenance.');
 const sleeves=list(x.sleeves,1,3,'Sleeves').map(s=>{
  exact(s,['weight','rules','otherwise'],'Sleeve');
  if(!validNumber(s.weight,Number.EPSILON,1)||!['cash','hold'].includes(s.otherwise))throw Error('Invalid sleeve weight or default.');
  const rules=list(s.rules,1,8,'Rules').map(r=>{
   exact(r,['when','target','join'],'Rule');
   const join=Object.hasOwn(r,'join')?r.join:'all';
   if(join!=='all'&&join!=='any')throw Error('Rule join must be all or any.');
   if(!validNumber(r.target,-1,1))throw Error('Target must be within [-1,1].');
   const when=list(r.when,1,4,'Conditions').map(c=>{
    exact(c,['metric','window','op','value'],'Condition');
    if(!Object.hasOwn(ops,c.op)||!validNumber(c.value,-1e9,1e9))throw Error('Invalid comparator or value.');
    const {metric,window,op,value}=c;
    if(measurements===legacy&&(extended.fields.includes(metric)||extended.indicators.includes(metric))&&!fields.includes(metric)&&!indicators.includes(metric))
     throw Error('OHLCV measurements are unavailable on this legacy run.');
    if(indicators.includes(metric)){
     if(!Number.isInteger(window)||window<WINDOW_MIN||window>WINDOW_MAX)throw Error('Indicator window must be 2–20.');
     return Object.freeze({metric,window,op,value});
    }
    if(!fields.includes(metric)||window!==undefined)throw Error('Unknown field or unexpected window.');
    return Object.freeze({metric,op,value});
   });
   return Object.freeze({when:Object.freeze(when),target:r.target,join});
  });
  return Object.freeze({weight:s.weight,otherwise:s.otherwise,rules:Object.freeze(rules)});
 });
 if(Math.abs(sleeves.reduce((n,s)=>n+s.weight,0)-1)>1e-10)throw Error('Weights must sum to 1.');
 return Object.freeze({name:x.name.trim(),sleeves:Object.freeze(sleeves),...(x.provenance===undefined?{}:{provenance:x.provenance})});
}
function compileSleeves(x,options){
 return Object.freeze(validate(x,options).sleeves.map(s=>Object.freeze({weight:s.weight,decide(ctx){
  for(const r of s.rules)if(r.when[r.join==='any'?'some':'every'](c=>{
   const value=c.metric==='peak_dd'?(ctx?.peak_dd??ctx?.dd):c.window===undefined?ctx?.[c.metric]:ctx?.metric?.(c.metric,c.window);
   return Number.isFinite(value)&&ops[c.op](value,c.value);
  }))return r.target;
  return s.otherwise==='hold'&&validNumber(ctx?.pos,-1,1)?ctx.pos:0;
 }})));
}
function compile(x,options){const sleeves=compileSleeves(x,options);return ctx=>Math.max(-1,Math.min(1,sleeves.reduce((n,s)=>n+s.weight*s.decide(ctx),0)));}
function validateCommunity(entry,options){
 exact(entry,['handle','squad'],'Community entry');
 if(typeof entry.handle!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,38}$/.test(entry.handle))throw Error('Invalid community handle.');
 return Object.freeze({handle:entry.handle,squad:validate(entry.squad,options)});
}
const api=Object.freeze({validate,compile,compileSleeves,validateCommunity,measurementGroups,WINDOW_MIN,WINDOW_MAX});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueLoadout=api;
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
const common=typeof module!=='undefined'&&module.exports;
const F=common?require('./loadout.cjs'):root.RogueLoadout;
const Rule=common?require('./rule.cjs'):root.RogueRule;
const VERSIONS=new Set(['R2','R3','R4']);
const KEYS=new Set(['trend','revert','breakout']);
function versionOf(day){
 const version=typeof day==='string'?day.split(':')[0]:day?.id?.split(':')[0];
 if(!VERSIONS.has(version))throw new Error('Unsupported Rogue version');
 return version;
}
const isR4=day=>versionOf(day)==='R4';
const R4_QUICK=Object.freeze({
 trend:'vol(20) > .013 ? 0 : return(16) > .035 && return(4) > 0 ? .60 : return(16) < -.035 && return(4) < 0 ? -.60 : 0',
 revert:'return(25) > .045 || return(25) < -.045 ? 0 : rsi(10) <= 25 && return(3) > -.012 ? .25 : rsi(10) >= 75 && return(3) < .012 ? -.25 : 0',
 breakout:'return(10) > 4 * vol(20) ? .65 : return(10) < -4 * vol(20) ? -.65 : 0'
});
const R4_SAMPLE='close > sma(20) && return(10) > .01 ? .4 : 0';
const LEGACY_SAMPLE='close > sma(20)';
function placeholder(version){return isR4(version)?R4_SAMPLE:LEGACY_SAMPLE;}
function quickConfig(key,version){
 if(key==='break')key='breakout';
 if(!KEYS.has(key))throw new Error('Unknown Rogue card');
 return isR4(version)?{kind:'line',line:R4_QUICK[key]}:{kind:'preset',key};
}
const legacyQuick=(key,day)=>{
 if(key==='trend')return ctx=>Math.sign(ctx.metric('return',12)||0)*.75;
 if(key==='revert')return ctx=>{const v=ctx.metric('rsi',14);return (versionOf(day)==='R2'||Number.isFinite(v))&&v<=30?.6:v>=70?-.6:0;};
 return ctx=>{const v=ctx.metric('volatility',20),r=ctx.metric('return',10);return Number.isFinite(v)&&Number.isFinite(r)&&Math.abs(r)>v*2?Math.sign(r)*.65:0;};
};
const num='[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
const unit='(?:'+num+'|close|pos|bars_in_trade|trade_pnl|peak_dd|dd|(?:sma|ema|return|rsi|volatility|breakoutGap)\\(\\s*\\d{1,3}\\s*\\))';
const condition=new RegExp('^\\s*('+unit+')\\s*(>=|<=|==|>|<)\\s*('+unit+')\\s*(?:\\?\\s*('+num+')\\s*:\\s*('+num+')\\s*)?$');
const scalar=new RegExp('^'+num+'$');
const operators={'>':(a,b)=>a>b,'<':(a,b)=>a<b,'>=':(a,b)=>a>=b,'<=':(a,b)=>a<=b,'==':(a,b)=>a===b};
function oldLine(line){
 if(typeof line!=='string')throw new Error('Missing rule');
 const text=line.trim(), norm=x=>{const n=Number(x);if(!Number.isFinite(n)||Math.abs(n)>1)throw new Error('Exposure must be between −1 and +1.');return n;};
 if(scalar.test(text)){const exposure=norm(text);return ()=>exposure;}
 const m=condition.exec(text);
 if(!m)throw new Error('Legacy rules accept a scalar or one comparison with optional ternary.');
 const signal=x=>{
  if(scalar.test(x)){const v=Number(x);if(!Number.isFinite(v)||Math.abs(v)>1e9)throw new Error('Threshold is too large.');return ()=>v;}
  const token=/^([A-Za-z]+)\(\s*(\d+)\s*\)$/.exec(x);
  if(!token)return ctx=>x==='peak_dd'?(ctx.peak_dd??ctx.dd):ctx[x];
  const n=+token[2];if(n<2||n>200)throw new Error('Window must be between 2 and 200.');
  return ctx=>ctx.metric(token[1],n);
 };
 const a=signal(m[1]),b=signal(m[3]),yes=m[4]===undefined?1:norm(m[4]),no=m[5]===undefined?0:norm(m[5]),cmp=operators[m[2]];
 return ctx=>{const x=a(ctx),y=b(ctx);return Number.isFinite(x)&&Number.isFinite(y)&&cmp(x,y)?yes:no;};
}
function options(day){return {turnover:versionOf(day)==='R2'?'notional':'target',feeBps:30};}
function markets(E,day,expedition){
 const version=versionOf(day);
 const ids=expedition?['bull','crash','range','rug']:[day.roomId];
 if(expedition&&version==='R2'){const k=day.seed%4;ids.push(...ids.splice(0,k));}
 return ids.map((id,i)=>E.room((day.seed+Math.imul(i,0x6d2b79f5))>>>0,id));
}
function planFor(config,day){
 if(config?.kind==='preset'){
  const selection=quickConfig(config.key,day);
  return selection.kind==='line'?planFor(selection,day):[{weight:1,decide:legacyQuick(selection.key,day)}];
 }
 if(config?.kind==='line'){
  if(isR4(day))return [{weight:1,decide:Rule.compile(config.line)}];
  const text=typeof config.line==='string'?config.line.trim():'';
  // Keep the execution semantics of every historical line already representable.
  return [{weight:1,decide:(scalar.test(text)||condition.test(text)?oldLine:Rule.compileLegacy)(config.line)}];
 }
 if(config?.kind==='forge')return F.compileSleeves(config.squad,{ohlcv:isR4(day)});
 throw new Error('Unknown strategy plan');
}
const conditionOf=(metric,op,value,window)=>({metric,op,value,...(window===undefined?{}:{window})});
const r=(target,...when)=>({when,target,join:'all'});
const s=(rules,otherwise='cash',weight=1)=>({weight,rules,otherwise});
const ref=(name,thesis,sleeves)=>Object.freeze({kind:'forge',label:name,thesis,squad:F.validate({name,sleeves})});
const d=conditionOf;
const ARCHETYPES=Object.freeze([
 ref('The Index Keeper','Long bias with a volatility circuit breaker.',[
  s([r(0,d('volatility','>',.022,12)),r(1,d('volatility','<=',.022,12))])
 ]),
 ref('The Tape Rider','Catch sustained runs on both sides, with an explicit neutral exit.',[
  s([r(1,d('return','>',.019,8)),r(-1,d('return','<',-.023,8)),r(0,d('return','<',.004,8),d('pos','>',0)),r(0,d('return','>',-.004,8),d('pos','<',0))],'hold')
 ]),
 ref('The Range Hunter','Fast momentum with a low-volatility filter to limit whipsaw.',[
  s([r(.88,d('return','>',.011,3),d('volatility','<',.019,8)),r(-.88,d('return','<',-.011,3),d('volatility','<',.019,8))])
 ]),
 ref('The Crash Warden','Directional protection during high volatility, with reduced long exposure otherwise.',[
  s([r(-.9,d('return','<',-.035,5),d('volatility','>',.018,10)),r(0,d('volatility','>',.04,10)),r(.7,d('return','>',.012,8))])
 ]),
 ref('The Breakout Smith','Separate breakout and momentum sleeves to diversify re-entry.',[
  s([r(.95,d('breakoutGap','>',.001,12)),r(-.85,d('return','<',-.027,12))],'cash',.52),
  s([r(.8,d('return','>',.026,17)),r(-.7,d('return','<',-.031,17))],'hold',.48)
 ])
]);
// Separate G2 reference roster; do not rewrite the archived Daily/G1 opposition.
const G2_ARCHETYPES=Object.freeze(ARCHETYPES.map((entry,i)=>{
 if(i===2)return ref('The Liquidity Scout','Uses relative volume and a volatility ceiling to keep trend exposure out of thin, turbulent bars.',[
  s([{...r(0,d('rel_volume','<',.70,20),d('volatility','>',.022,20)),join:'any'},
    r(.35,d('return','>',.018,15)),r(0,d('return','<',-.005,15))],'hold')
 ]);
 if(i===4)return ref('The Rebound Keeper','Waits for a short reversal inside a liquid, low-volatility window, then exits as RSI recovers.',[
  s([{...r(0,d('rel_volume','<',.75,20),d('volatility','>',.019,20)),join:'any'},
    r(.25,d('rsi','<',52,10),d('return','>',.003,3)),r(0,d('rsi','>',63,10))],'hold')
 ]);
 return entry;
}));
function institutionalRivals(){return G2_ARCHETYPES;}
function rivalConfigs(version,legacySquads){
 if(isR4(version))return ARCHETYPES;
 if(!Array.isArray(legacySquads)||legacySquads.length!==5)throw new Error('Expected five archived rivals');
 return legacySquads.map(row=>{
  const squad=row.squad??row;
  return {kind:'forge',label:row.display_name??squad.name,thesis:row.thesis,squad};
 });
}
const api=Object.freeze({versionOf,quickConfig,placeholder,markets,planFor,options,rivalConfigs,institutionalRivals});
if(common)module.exports=api;else root.RoguePolicy=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const WINDOW=30,DAY_MS=86400000,BASE='alpha-dungeon.journal.v1.';
const IS_NODE=typeof module!=='undefined'&&module.exports;
const rule=()=>IS_NODE?require('./rule.cjs'):root.RogueRule;
const loadout=()=>IS_NODE?require('./loadout.cjs'):root.RogueLoadout;
const MODES=Object.freeze(['d','e']);
function milliseconds(value){
 if(value===undefined)return Date.now();
 if(value instanceof Date)return value.valueOf();
 if(typeof value==='number')return value;
 if(typeof value==='string')return Date.parse(value);
 return NaN;
}
function clock(now){
 const value=milliseconds(now);
 if(!Number.isFinite(value))return null;
 const ordinal=Math.floor(value/DAY_MS),date=new Date(ordinal*DAY_MS);
 if(!Number.isFinite(date.valueOf()))return null;
 const iso=date.toISOString().slice(0,10);
 return /^[1-9]\d{3}-\d{2}-\d{2}$/.test(iso)?{ordinal,iso,value}:null;
}
function dateOf(ordinal){return new Date(ordinal*DAY_MS).toISOString().slice(0,10);}
function countdown(now){
 const current=clock(now);
 return current?(current.ordinal+1)*DAY_MS-current.value:null;
}
function slot(ordinal,exp){return BASE+MODES[exp?1:0]+'.'+((ordinal%WINDOW+WINDOW)%WINDOW);}
const isPlain=v=>!!v&&typeof v==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const range=(v,lo,hi)=>Number.isFinite(v)&&v>=lo&&v<=hi;
const rankOf=v=>Number.isInteger(v)&&range(v,1,6);
function validateConfig(config){
 if(!isPlain(config))return null;
 if(config.kind==='preset'&&['trend','revert','breakout'].includes(config.key))return {kind:'preset',key:config.key};
 if(config.kind==='line'&&typeof config.line==='string')return {kind:'line',line:rule().normalize(config.line)};
 if(config.kind==='forge')return {kind:'forge',squad:loadout().validate(config.squad)};
 return null;
}
function shape(run,ordinal,exp,stored=false){
 if(!isPlain(run)||run.date!==dateOf(ordinal)||run.exp!==exp)return null;
 const tag='R4:'+run.date,seed=run.seed;
 if(!(seed===tag||exp&&seed===tag+':X'||Number.isInteger(seed)&&range(seed,0,0xffffffff)))return null;
 const {rank,net,maxDD,fees}=run;
 const grade=isPlain(run.grade)?run.grade.score:run.grade;
 if(!rankOf(rank)||!range(net,-1,1e9)||!range(maxDD,0,1)||!range(fees,0,1e9)||!range(grade,.1,100))return null;
 const config=validateConfig(run.config);
 if(!config||JSON.stringify(config).length>18000)return null;
 const out={date:run.date,seed,exp,config,rank,net,maxDD,fees,grade};
 if(stored){
  if(!Number.isSafeInteger(run.chain)||run.chain<1||run.chain>4000000||!rankOf(run.bestRank)||run.bestRank>rank)return null;
  out.chain=run.chain;out.bestRank=run.bestRank;
 }
 return out;
}
function create(storage){
 let available=true;
 try{available=!!storage&&typeof storage.getItem==='function'&&typeof storage.setItem==='function';}catch{available=false;}
 function readSlot(ordinal,exp){
  if(!available)return null;
  let raw;
  try{raw=storage.getItem(slot(ordinal,exp));}catch{available=false;return null;}
  if(typeof raw!=='string'||raw.length>18500)return null;
  try{
   const saved=JSON.parse(raw);
   const t=clock(saved?.date);
   if(!t||slot(t.ordinal,exp)!==slot(ordinal,exp))return null;
   const entry=shape(saved,t.ordinal,exp,true);
   return entry?{entry,ordinal:t.ordinal}:null;
  }catch{return null;}
 }
 function read(ordinal,exp){
  const found=readSlot(ordinal,exp);
  return found?.ordinal===ordinal?found.entry:null;
 }
 function bestInSlots(ordinal,exp){
  let best=null;
  for(let offset=0;offset<WINDOW&&available;offset++){
   const found=readSlot(ordinal-offset,exp);
   if(found&&found.ordinal<=ordinal)best=best===null?found.entry.bestRank:Math.min(best,found.entry.bestRank);
  }
  return best;
 }
 function rankedInWindow(ordinal,exp){
  const out=[];
  for(let offset=0;offset<WINDOW&&available;offset++){
   const entry=read(ordinal-offset,exp);
   if(entry)out.push(entry);
  }
  return out;
 }
 function snapshot(now,exp=false){
  const t=clock(now);
  if(!t||typeof exp!=='boolean')return {date:null,hasToday:false,streak:0,bestRank:null,history:[],available};
  const history=rankedInWindow(t.ordinal,exp);
  const recent=history[0];
  const hasToday=recent?.date===t.iso;
  const streak=recent&&(hasToday||recent.date===dateOf(t.ordinal-1))?recent.chain:0;
  let bestRank=history.length?null:bestInSlots(t.ordinal,exp);
  for(const entry of history)bestRank=bestRank===null?entry.bestRank:Math.min(bestRank,entry.bestRank);
  return {date:t.iso,hasToday,streak,bestRank,history,available};
 }
 function record(run,{now,eligible=true}={}){
  const t=clock(now);
  if(!eligible||!t||run?.date!==t.iso)return 'practice';
  if(!available)return 'untracked';
  if(typeof run.exp!=='boolean')return 'untracked';
  let candidate;
  try{candidate=shape(run,t.ordinal,run.exp);}catch{return 'untracked';}
  if(!candidate)return 'untracked';
  const existing=readSlot(t.ordinal,run.exp);
  if(existing?.ordinal===t.ordinal)return 'practice';
  if(existing?.ordinal>t.ordinal)return 'untracked'; // Don't overwrite a newer slot if the device clock went backward.
  const prior=read(t.ordinal-1,run.exp),best=bestInSlots(t.ordinal,run.exp);
  if(!available)return 'untracked';
  candidate.chain=prior?prior.chain+1:1;
  candidate.bestRank=Math.min(candidate.rank,best??candidate.rank);
  try{
   const name=slot(t.ordinal,run.exp),value=JSON.stringify(candidate);
   if(read(t.ordinal,run.exp))return 'practice';
   if(!available)return 'untracked';
   // Single-key write; localStorage is per browser origin and not a server-side lock.
   storage.setItem(name,value);
   const saved=storage.getItem(name);
   if(saved===value)return 'ranked';
   if(read(t.ordinal,run.exp))return 'practice';
   available=false;return 'untracked';
  }catch{available=false;return 'untracked';}
 }
 return Object.freeze({record,snapshot,countdown});
}
const api=Object.freeze({create,countdown,WINDOW,BASE});
if(IS_NODE)module.exports=api;else root.RogueJournal=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const WINDOW=10,HISTORY=120,PERCENTILE=.80,DD_FLOOR=.0001,TICKS=252,EPS=1e-12;
const STANDARD=['bull','crash','range','rug'];
function make(level,name,fr,rooms,bps,limit,hurdle,{funding=0,peakBps=0,tape='standard'}={}){
 const slippage=peakBps?Object.freeze({peakBps,extraBps:peakBps-bps,window:WINDOW,history:HISTORY,percentile:PERCENTILE}):null;
 return Object.freeze({level,name,fr,rooms:Object.freeze(rooms.slice()),ticks:rooms.length*TICKS,
  bps,limit,hurdle:Object.freeze(hurdle),funding,slippage,tape,ascension:level>5?level-5:null});
}
const FLOORS=Object.freeze([
 make(1,'Retail Sandbox','Bac à sable retail',['bull'],15,.25,{netAbove:0}),
 make(2,'Prop Desk Trial','Épreuve du desk prop',['bull','range'],30,.20,{buyHold:true}),
 make(3,'Liquidity Crunch','Crise de liquidité',['range','crash'],30,.18,{netAbove:.05},{peakBps:100}),
 make(4,"Risk Manager’s Axe",'La hache du risk manager',['range','rug'],30,.12,{beats:3}),
 make(5,'The 4-Room Boss','Le boss des quatre salles',STANDARD,30,.15,{buyHold:true}),
 make(6,'Funding Squeeze','Piège de financement',['crash','rug'],35,.14,{beats:4},{funding:4}),
 make(7,'Flash Crash Gauntlet','Le défi des krachs éclair',['bull','range','bull'],35,.12,{netAbove:.10},{tape:'flash'}),
 make(8,'Choppy Purgatory','Purgatoire du marché haché',['range','range','range'],40,.12,{calmarAbove:1},{tape:'chop'}),
 make(9,'Execution Hell','Enfer de l’exécution',['range','crash','bull','rug'],45,.10,{beats:4,netAbove:.12},{peakBps:165,funding:4}),
 make(10,'Jane Street Final Boss','Boss final Jane Street',STANDARD,50,.10,{beats:5,calmarAbove:1.5},{peakBps:170})
]);
function floor(level){
 if(!Number.isSafeInteger(level)||level<1)return null;
 if(level<=FLOORS.length)return FLOORS[level-1];
 const depth=level-10;
 // Keep effective fees within the ledger's 10,000 bp domain at extreme depth.
 const bps=Math.min(9880,50+5*depth), limit=Math.max(60,100-5*depth)/1000;
 return make(level,'Endless Depth '+depth,'Profondeur infinie '+depth,STANDARD,bps,limit,
  {beats:5,calmarAbove:1.5},{peakBps:bps+120,tape:'endless'});
}
function campaignProfile(value){
 const p=floor(typeof value==='number'?value:value?.level);
 if(!p)throw new RangeError('Unknown Gauntlet floor');
 return p;
}
function hashSeed(seed,level,index){
 let x=(seed^Math.imul(level,0x9e3779b9)^Math.imul(index+1,0x6d2b79f5))>>>0;
 x=Math.imul(x^(x>>>16),0x7feb352d)>>>0;x=Math.imul(x^(x>>>15),0x846ca68b)>>>0;
 return (x^(x>>>16))>>>0;
}
function random(seed){
 let x=seed;
 return ()=>{x=(Math.imul(x,1664525)+1013904223)>>>0;return x/4294967296;};
}
function modify(room,mode,depth=0){
 const {warmup,ticks,seed}=room, prices=room.prices.slice(0,warmup);
 const rng=random(seed^0xf17e54ba);
 if(mode==='flash'||mode==='endless'){
  // One two-close shock per room, in an interior window. Products are exact
  // to floating-point tolerance and no phase/hazard metadata reaches the DSL.
  const gap=32+Math.floor(rng()*(ticks-64));
  // Endless starts just beyond the campaign gap band and caps at 35–41%;
  // each leg stays strictly above zero, including at the largest floor.
  const total=.12+Math.min(.23,.06+.008*depth)*(mode==='endless'?1:0)+.06*rng();
  const first=1-total*(.35+.30*rng()), second=(1-total)/first;
  for(let t=0;t<=ticks;t++){
   const i=warmup+t;
   const move=t===gap?first:t===gap+1?second:room.prices[i]/room.prices[i-1];
   prices.push(prices[i-1]*move);
  }
 }else{
  // Discrete mean-reverting log-price noise (AR(1), phi=.57). No forward terms.
  const anchor=prices.at(-1),phi=.57;
  let gap=0;
  for(let t=0;t<=ticks;t++){
   gap=phi*gap+.035*(2*rng()-1);
   prices.push(anchor*Math.exp(gap));
  }
 }
 return Object.freeze({...room,prices:Object.freeze(prices)});
}
function markets(E,level,seed,attempt=0){
 const p=campaignProfile(level);
 if(!Number.isInteger(seed)||seed<0||seed>0xffffffff)throw new RangeError('Gauntlet seed must be uint32');
 if(!Number.isSafeInteger(attempt)||attempt<0)throw new RangeError('Gauntlet attempt must be a nonnegative safe integer');
 // Keep the 1–10 attempt-zero salt unchanged, then add a separate retry domain
 // and fold high words as well so values beyond uint32 do not repeat immediately.
 const hi=n=>Math.floor(n/4294967296);
 const retrySeed=attempt===0?seed:hashSeed(seed^hi(attempt),attempt,0x765d);
 const input=(retrySeed^hi(p.level))>>>0;
 return Object.freeze(p.rooms.map((id,i)=>{
  const room=E.room(hashSeed(input,p.level,i),id);
  if(p.tape==='standard')return room;
  return modify(room,p.tape,p.level-10);
 }));
}
function rates(profile,room){
 const p=campaignProfile(profile),{prices,warmup,ticks}=room??{};
 if(!Array.isArray(prices)||ticks!==TICKS||!Number.isInteger(warmup)||warmup<WINDOW+HISTORY+1||
    prices.length!==warmup+ticks+1||Array.from(prices).some(x=>!Number.isFinite(x)||x<=0))throw new RangeError('Malformed Gauntlet room');
 if(!p.slippage)return Object.freeze(Array(ticks).fill(p.bps));
 // Standard deviation of 10 simple close-to-close returns, trailing 120
 // completed windows excluding the latest window. Nearest-rank percentile.
 function sd(end){
  let sum=0;const rs=[];
  for(let i=end-WINDOW+1;i<=end;i++){
   const r=prices[i]/prices[i-1]-1;rs.push(r);sum+=r;
  }
  const mean=sum/WINDOW;
  return Math.sqrt(rs.reduce((a,r)=>a+(r-mean)**2,0)/WINDOW);
 }
 const history=Array.from({length:HISTORY},(_,k)=>sd(warmup-1-HISTORY+k));
 const out=[];
 for(let tick=0;tick<ticks;tick++){
  // The target may execute on close(warmup+tick). That close is NOT in either
  // the measured volatility or the comparison sample for this tick.
  const here=sd(warmup+tick-1);
  const cutoff=history.slice().sort((a,b)=>a-b)[Math.ceil(PERCENTILE*HISTORY)-1];
  out.push(here>cutoff?p.slippage.peakBps:p.bps);
  history.shift();history.push(here);
 }
 return Object.freeze(out);
}
const bps=value=>Math.round(value*10000)||0;
const yieldOf=run=>typeof run==='number'?run:run?.net;
const validNet=n=>Number.isFinite(n)&&n>=-1&&n<=Number.MAX_SAFE_INTEGER/10000;
function verdict(profile,{player,benchmark,rivals}={}){
 const p=campaignProfile(profile), net=yieldOf(player), dd=player?.maxDD;
 const calmar=validNet(net)&&Number.isFinite(dd)&&dd>=0&&dd<=1?net/Math.max(DD_FLOOR,dd):null;
 const rivalNets=Array.isArray(rivals)?rivals.map(yieldOf):[];
 const beats=validNet(net)&&rivalNets.length===5&&Array.from(rivalNets).every(validNet)?
  rivalNets.filter(x=>bps(x)<bps(net)).length:0;
 const actualTicks=player?.completedTicks??player?.ticks??(Array.isArray(player?.equity)?player.equity.length-1:null);
 const limit=Number.isFinite(player?.limit)?Math.min(p.limit,player.limit):p.limit;
 const healthy=calmar!==null&&net>-1&&actualTicks===p.ticks&&player?.completed!==false&&
  (!Array.isArray(player?.equity)||player.equity.length===p.ticks+1)&&dd<limit-EPS&&
  !player?.liquidated&&player?.liquidationTick==null&&!player?.insolvent;
 const h=p.hurdle;
 const buyHold=yieldOf(benchmark);
 // Comparing reconstructed NAV levels avoids treating 1.05 - 1 as strictly
 // better than 5% merely because of floating-point cancellation.
 const cleared=healthy&&(h.netAbove===undefined||1+net>1+h.netAbove)&&
  (!h.buyHold||validNet(buyHold)&&bps(net)>bps(buyHold))&&(h.beats===undefined||beats>=h.beats)&&
  (h.calmarAbove===undefined||1+net>1+h.calmarAbove*Math.max(DD_FLOOR,dd));
 return {cleared,calmar,beats};
}
const api=Object.freeze({FLOORS,floor,markets,rates,verdict,DD_FLOOR});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueGauntlet=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const common=typeof module!=='undefined'&&module.exports;
const EPS=1e-12;
function run({E,profile,rooms,plan,contract=null,rates}={}){
 if(!E||typeof E.metric!=='function'||!Number.isFinite(profile?.limit)||profile.limit<=0||profile.limit>=1||
    !Array.isArray(rooms)||!rooms.length||!Array.isArray(plan)||!plan.length||
    ![null,'maker','cooldown','leverage','hedge'].includes(contract))throw Error('Invalid Gauntlet run.');
 const sleeves=plan.filter(s=>s?.weight>0);
 const allocation=sleeves.reduce((sum,s)=>sum+s.weight,0);
 if(!plan.every(s=>Number.isFinite(s?.weight)&&s.weight>=0&&typeof s.decide==='function')||
    Math.abs(allocation-1)>1e-10)throw Error('Invalid Gauntlet sleeve weights.');
 const limit=profile.limit-(contract==='leverage'?.03:0),funding=profile.funding??0;
 if(limit<=0||!Number.isFinite(funding)||funding<0||funding>10000)throw Error('Invalid Gauntlet hazard.');
 const plannedTicks=rooms.reduce((sum,r)=>{
  if(!Array.isArray(r?.prices)||!Number.isInteger(r.warmup)||r.warmup<1||!Number.isInteger(r.ticks)||r.ticks<1||
     r.prices.length!==r.warmup+r.ticks+1)throw Error('Invalid Gauntlet room.');
  return sum+r.ticks;
 },0);
 const chooseRates=rates??(common?require('./gauntlet.cjs'):root.RogueGauntlet)?.rates;
 if(typeof chooseRates!=='function')throw Error('Missing Gauntlet fee schedule.');
 const out={equity:[1],gross:[1],laser:[1-limit],feesByBar:[0],positions:[],endpoints:[],roomStats:[],
  costs:0,feeBreakdown:{turnover:0,funding:0,hedge:0},trades:0,maxDD:0,liquidationTick:null,plannedTicks,limit};
 let peak=1;
 const ledger=cash=>({cash,shares:0});
 function price(p){
  if(!Number.isFinite(p)||p<=0)throw Error('Invalid Gauntlet price.');
  return p;
 }
 function value(l,p){
  const n=l.cash+l.shares*p;
  if(!Number.isFinite(n))throw Error('Invalid Gauntlet equity.');
  return Math.max(0,n);
 }
 function fill(l,p,target,cost=0){
  const n=Math.max(0,value(l,p)-cost);
  l.shares=n*target/p;l.cash=n*(1-target);
  return n;
 }
 function turnover(pos,target,bps){
  if(contract!=='maker')return Math.abs(pos-target)*bps/10000;
  const reduction=Math.sign(pos)===Math.sign(target)?Math.max(0,Math.abs(pos)-Math.abs(target)):Math.abs(pos);
  return .007*reduction;
 }
 const safeCost=(n,cost)=>Math.min(n,cost);
 const breached=(n,h)=>1-n/h>=limit-EPS;
 const sum=(states,key,p)=>states.reduce((total,s)=>total+value(s[key],p),0);
 for(const room of rooms){
  const {warmup,ticks,prices}=room, schedule=chooseRates(profile,room);
  if(!Array.isArray(schedule)||schedule.length!==ticks)throw Error('Invalid Gauntlet fee schedule.');
  const netStart=out.equity.at(-1),grossStart=out.gross.at(-1);
  const states=sleeves.map(({weight,decide})=>({weight:weight/allocation,decide,net:ledger(netStart*weight/allocation),
   raw:ledger(grossStart*weight/allocation),target:0,entry:null,entryTick:-1,knownPeak:netStart*weight/allocation}));
  let roomPeak=netStart,roomDD=0;
  for(let t=0;t<ticks;t++){
   const tick=out.equity.length,i=warmup+t,last=price(prices[i-1]),current=price(prices[i]),bps=schedule[t];
   if(!Number.isFinite(bps)||bps<0||bps>10000)throw Error('Invalid Gauntlet fee rate.');
   const priorPrices=Object.freeze(prices.slice(0,i));
   if(t===0)priorPrices.forEach(price);
   const metric=(name,n)=>E.metric(priorPrices,name,n);
   const paid={turnover:0,funding:0,hedge:0};
   for(const s of states){
    const visible=value(s.net,last);
    s.knownPeak=Math.max(s.knownPeak,visible);
    const pos=s.target,barsInTrade=s.entry===null?0:t-s.entryTick;
    const tradePnl=s.entry===null?0:Math.sign(pos)*(last/s.entry-1);
    const dd=s.knownPeak?Math.max(0,1-visible/s.knownPeak):0;
    // DSL state is in target units, so a "hold pos" rule cannot compound leverage.
    const state=Object.freeze({pos:contract==='leverage'?pos/1.5:pos,exposure:pos,
     barsInTrade,bars_in_trade:barsInTrade,tradePnl,trade_pnl:tradePnl,dd,peak_dd:dd});
    const ctx=Object.freeze({priorPrices,metric,...E.syntheticContext?.(priorPrices),close:last,lastClose:last,bar:t,tick:t,state,...state});
    let target=s.decide(ctx);
    if(!Number.isFinite(target)||target< -1||target>1)throw Error('Position must be within −1 and +1.');
    if(contract==='leverage')target*=1.5;
    if(contract==='cooldown'&&s.entry!==null&&barsInTrade<10)target=pos;
    const before=value(s.net,current),fee=safeCost(before,before*turnover(pos,target,bps));
    paid.turnover+=fee;
    if(Math.abs(target-pos)>EPS)out.trades++;
    const netFill=fill(s.net,current,target,fee);
    const borrow=safeCost(netFill,netFill*Math.max(0,-target)*funding/10000);
    // Funding debits cash (it is not another change in target exposure).
    s.net.cash-=borrow;paid.funding+=borrow;
    fill(s.raw,current,target);
    if(!target){s.entry=null;s.entryTick=-1;}
    else if(Math.sign(pos)!==Math.sign(target)){s.entry=current;s.entryTick=t;}
    s.target=target;
   }
   const positions=states.reduce((n,s)=>n+s.weight*s.target,0);
   const executionNAV=sum(states,'net',current);
   let mark=current,liquidated=breached(executionNAV,peak);
   if(!liquidated){
    mark=price(prices[i+1]);
    for(const s of states){
     // The hedge credits 20% of a >3%-of-NAV adverse holding P&L,
     // independent of trading and funding costs.
     if(contract==='hedge'){
      for(const l of [s.net,s.raw]){
       const marketLoss=l.shares*(current-mark);
       if(marketLoss>.03*value(l,current))l.cash+=.20*marketLoss;
      }
      if(tick%25===0){
       const premium=.0015*value(s.net,mark);
       s.net.cash-=premium;paid.hedge+=premium;
      }
     }
    }
    const beforeClose=sum(states,'net',mark);
    peak=Math.max(peak,beforeClose);roomPeak=Math.max(roomPeak,beforeClose);
    liquidated=breached(beforeClose,peak);
   }
   if(liquidated||t===ticks-1){
    for(const s of states){
     const n=value(s.net,mark),fee=n*turnover(s.target,0,bps);
     paid.turnover+=fee;
     if(Math.abs(s.target)>EPS)out.trades++;
     fill(s.net,mark,0,fee);fill(s.raw,mark,0);
    }
   }
   const nav=sum(states,'net',mark),raw=sum(states,'raw',mark);
   peak=Math.max(peak,nav);roomPeak=Math.max(roomPeak,nav);
   // Track a stop even when it is the scheduled exit fee that trips the barrier.
   liquidated=liquidated||breached(nav,peak);
   if(liquidated)out.liquidationTick=tick;
   const charge=paid.turnover+paid.funding+paid.hedge;
   out.costs+=charge;
   for(const key of Object.keys(paid))out.feeBreakdown[key]+=paid[key];
   out.equity.push(nav);out.gross.push(raw);out.feesByBar.push(charge);out.positions.push(positions);
   out.laser.push(peak*(1-limit));out.maxDD=Math.max(out.maxDD,1-nav/peak);
   roomDD=Math.max(roomDD,1-nav/roomPeak);
   if(liquidated)break;
  }
  out.endpoints.push(out.equity.length-1);
  out.roomStats.push({maxDD:roomDD,survived:out.liquidationTick===null,end:out.equity.length-1});
  if(out.liquidationTick!==null)break;
 }
 out.ticks=out.equity.length-1;
 out.liquidated=out.liquidationTick!==null;
 out.completed=!out.liquidated&&out.ticks===plannedTicks;
 out.net=out.equity.at(-1)-1;
 out.grossReturn=out.gross.at(-1)-1;
 out.feeDrag=out.grossReturn-out.net;
 out.insolvent=out.equity.at(-1)<=0;
 out.insolventAt=out.insolvent?out.liquidationTick:null;
 out.finalPosition=0;
 return out;
}
const api=Object.freeze({run});
if(common)module.exports=api;else root.RogueGauntletLedger=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const KEY='alpha-dungeon.gauntlet.v1';
const MAX_FLOOR=1000000;
const STORY_FLOORS=10,LIVES=3;
const IDS=Object.freeze(['maker','cooldown','leverage','hedge']);
const MAX_UINT=0xffffffff;
const uint=v=>Number.isInteger(v)&&v>=0&&v<=MAX_UINT;
function mix(n){
 n=Math.imul(n^(n>>>16),0x7feb352d)>>>0;
 n=Math.imul(n^(n>>>15),0x846ca68b)>>>0;
 return (n^(n>>>16))>>>0;
}
function floorOffers(seed,level){
 if(!uint(seed)||!Number.isInteger(level)||level<2||level>MAX_FLOOR)return Object.freeze([]);
 let state=mix(seed^Math.imul(level,0x9e3779b9));
 const pool=IDS.slice();
 for(let i=pool.length-1;i>0;i--){
  state=mix((state+0x9e3779b9)>>>0);
  const j=state%(i+1);
  [pool[i],pool[j]]=[pool[j],pool[i]];
 }
 return Object.freeze(pool.slice(0,3));
}
function init(seed,generation=0,receipt=null){return {v:2,seed,generation,selected:1,clears:0,contracts:'-',lives:LIVES,attempts:{},receipt};}
const int=(x,min,max)=>Number.isInteger(x)&&x>=min&&x<=max;
function parse(raw,maxFloor){
 if(typeof raw!=='string'||raw.length>MAX_FLOOR+2000)return null;
 try{
  let x=JSON.parse(raw);
  if(!x||!uint(x.seed)||!int(x.clears,0,maxFloor)||!int(x.selected,1,Math.min(maxFloor,x.clears+1)))return null;
  if(x.v===1){
   if(Object.keys(x).sort().join(',')!=='clears,contracts,seed,selected,v'||!Array.isArray(x.contracts)||
      x.contracts[0]!==null||x.contracts.some((id,i)=>i>0&&!floorOffers(x.seed,i+1).includes(id)))return null;
   x={...init(x.seed),clears:x.clears,selected:x.selected,contracts:'-'+x.contracts.slice(1).map(id=>IDS.indexOf(id)).join('')};
  }
  if(x.v!==2||!uint(x.generation)||!int(x.lives,1,LIVES)||typeof x.contracts!=='string'||!/^-[0-3]*$/.test(x.contracts)||
     x.contracts.length<Math.max(1,x.clears)||x.contracts.length>Math.min(maxFloor,x.clears+1)||
     !x.attempts||typeof x.attempts!=='object'||Array.isArray(x.attempts))return null;
  const entries=Object.entries(x.attempts);
  if(entries.some(([level,n])=>!/^\d+$/.test(level)||!int(+level,1,x.contracts.length)||!int(n,1,LIVES-1))||
     entries.reduce((sum,[,n])=>sum+n,0)!==LIVES-x.lives)return null;
  const r=x.receipt;
  if(r!==null&&(!r||!uint(r.seed)||!int(r.level,1,maxFloor)||!int(r.attempt,0,LIVES-1)||
      !int(r.lives,0,LIVES-1)||r.wiped!==(r.lives===0)||typeof r.attemptId!=='string'||
      !/^\d+:\d+:\d+:\d+$/.test(r.attemptId)||r.attemptId.length>40||
      r.tick!==null&&!int(r.tick,1,10000000)))return null;
  return {v:2,seed:x.seed,generation:x.generation,selected:x.selected,clears:x.clears,
   contracts:x.contracts,lives:x.lives,attempts:x.attempts,receipt:r&&
   {seed:r.seed,level:r.level,attempt:r.attempt,attemptId:r.attemptId,lives:r.lives,wiped:r.wiped,tick:r.tick}};
 }catch{return null;}
}
function create(storage,{newSeed,maxFloor=MAX_FLOOR}={}){
 if(!Number.isInteger(maxFloor)||maxFloor<1||maxFloor>MAX_FLOOR)throw new RangeError('Invalid floor count.');
 let available=true;
 try{available=!!storage&&typeof storage.getItem==='function'&&typeof storage.setItem==='function';}catch{available=false;}
 let serial=0,state;
 function nextSeed(previous){
  let seed;
  try{seed=typeof newSeed==='function'?newSeed():newSeed;}catch{}
  if(!uint(seed)){
   try{seed=root.crypto.getRandomValues(new Uint32Array(1))[0];}catch{}
  }
  if(!uint(seed))seed=mix((Date.now()+(++serial)*0x9e3779b9)>>>0);
  return seed===previous?((previous+0x9e3779b9)>>>0):seed;
 }
 function load(){
  if(!available)return null;
  try{return parse(storage.getItem(KEY),maxFloor);}catch{available=false;return null;}
 }
 function save(){
  if(!available)return;
  try{
   const json=JSON.stringify(state);
   storage.setItem(KEY,json);
   if(storage.getItem(KEY)!==json)available=false;
  }catch{available=false;}
 }
 state=load();
 if(!state)state=init(nextSeed());
 save();
 function refresh(){const stored=load();if(stored)state=stored;}
 function highest(){return Math.min(maxFloor,state.clears+1);}
 function waiting(){return state.contracts.length<highest()?highest():null;}
 function attemptFor(level){return state.attempts[level]??0;}
 function identity(level){return [state.generation,state.seed,level,attemptFor(level)].join(':');}
 function snapshot(){
  const unlocked=highest(),pending=waiting(),clears=state.clears;
  const contracts=Object.freeze(Array.from(state.contracts.slice(0,STORY_FLOORS),c=>IDS[+c]??null));
  return Object.freeze({
   seed:state.seed,unlocked,selected:state.selected,lives:state.lives,attempt:attemptFor(state.selected),
   attemptId:identity(state.selected),receipt:state.receipt&&Object.freeze({...state.receipt}),clears,
   cleared:Object.freeze(Array.from({length:Math.min(STORY_FLOORS,clears)},(_,i)=>i+1)),
   contract:IDS[+state.contracts[state.selected-1]]??null,contracts,pending,
   offers:pending===null?Object.freeze([]):floorOffers(state.seed,pending),
   available,maxFloor,canPlay:state.selected!==pending,completed:clears===maxFloor
  });
 }
 function selectFloor(level){
  refresh();
  if(Number.isInteger(level)&&level>=1&&level<=highest()&&level!==state.selected){
   state.selected=level;save();
  }
  return snapshot();
 }
 function record(result){
  refresh();
  if(!result||result.level!==state.selected||result.level===waiting()||
    result.seed!==undefined&&result.seed!==state.seed||
    result.attemptId!==undefined&&result.attemptId!==identity(result.level))return snapshot();
  if(result.liquidated===true){
   if(result.attemptId!==identity(result.level))return snapshot();
   const lives=state.lives-1,tick=int(result.liquidationTick,1,10000000)?result.liquidationTick:null;
   const receipt={seed:state.seed,level:result.level,attempt:attemptFor(result.level),attemptId:result.attemptId,lives,wiped:lives===0,tick};
   if(lives===0)state=init(nextSeed(state.seed),(state.generation+1)>>>0,receipt);
   else {state.attempts[result.level]=receipt.attempt+1;state.lives=lives;state.receipt=receipt;}
   save();return snapshot();
  }
  if(result.cleared!==true||result.level!==state.clears+1||result.level>maxFloor)return snapshot();
  state.clears++;state.receipt=null;save();return snapshot();
 }
 function choose(id){
  refresh();
  const level=waiting();
  if(level!==null&&floorOffers(state.seed,level).includes(id)){
   state.contracts+=IDS.indexOf(id);state.selected=level;save();
  }
  return snapshot();
 }
 function reset(){
  refresh();
  state=init(nextSeed(state.seed),(state.generation+1)>>>0);save();return snapshot();
 }
 return Object.freeze({snapshot,selectFloor,record,choose,reset});
}
const api=Object.freeze({create,floorOffers,IDS,MAX_FLOOR,KEY});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueGauntletProgress=api;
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
const nonnegative=(x)=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
function quote({aum,nav,turnover,dollarVolume,sigma,commissionBps=5,impactCoefficient=1,
 shortExposure=0,annualBorrowBps=0,periodsPerYear=252}={}){
 if(![aum,nav,turnover,sigma,impactCoefficient,shortExposure,annualBorrowBps].every(nonnegative)||
  aum<=0||!nonnegative(commissionBps)||commissionBps>10000||!Number.isFinite(periodsPerYear)||periodsPerYear<=0||
  turnover>0&&(!Number.isFinite(dollarVolume)||dollarVolume<=0))throw new RangeError('Invalid execution inputs.');
 const orderNAV=nav*turnover,orderDollars=aum*orderNAV;
 const participation=orderDollars===0?0:orderDollars/dollarVolume;
 const impactRate=sigma*impactCoefficient*Math.sqrt(participation);
 const commission=orderNAV*commissionBps/10000,impact=orderNAV*impactRate;
 const borrow=nav*shortExposure*annualBorrowBps/(10000*periodsPerYear);
 const total=commission+impact+borrow;
 if(!Number.isFinite(total)||!Number.isFinite(impactRate)||!Number.isFinite(participation))throw new RangeError('Execution costs overflowed.');
 return Object.freeze({commission,impact,borrow,total,impactBps:impactRate*10000,participation,orderDollars});
}
function realizedSigma(prices,end=prices.length-1,window=20){
 if(!Number.isInteger(end)||end<0||end>=prices.length||!Number.isInteger(window)||window<2)throw new RangeError('Invalid volatility window.');
 const start=Math.max(0,end-window);
 let mean=0,m2=0,n=0;
 for(let i=start+1;i<=end;i++){
  const a=prices[i-1],b=prices[i];
  if(!Number.isFinite(a)||a<=0||!Number.isFinite(b)||b<=0)throw new RangeError('Invalid historical close.');
  const r=b/a-1,d=r-mean;
  mean+=d/++n;m2+=d*(r-mean);
 }
 return n>=2?Math.sqrt(Math.max(0,m2/n)):0;
}
const api=Object.freeze({quote,realizedSigma});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueExecution=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const common=typeof module!=='undefined'&&module.exports;
const X=common?require('./execution.cjs'):root.RogueExecution;
const EPS=1e-12;
const volumeIndicators=new Set(['volume_sma','vwap','obv','rel_volume']);
const finitePositive=n=>Number.isFinite(n)&&n>0;
const clamp=n=>Math.max(0,n);
const ledger=cash=>({cash,shares:0});
function nav(l,price){return clamp(l.cash+l.shares*price);}
function rebalance(l,price,target,equity){
 l.shares=equity*target/price;l.cash=equity*(1-target);
}
const empty=()=>({commission:0,impact:0,borrow:0,hedge:0});
function run({E,profile,rooms,plan,contract=null,aum=profile?.aum,barsPerYear=profile?.barsPerYear??252,captureReceipts=false}={}){
 if(!E||typeof E.metric!=='function'||!finitePositive(aum)||!Array.isArray(rooms)||!rooms.length||
 !Array.isArray(plan)||!plan.length||!finitePositive(profile?.limit)||profile.limit>=1||
 ![null,'maker','cooldown','leverage','hedge'].includes(contract))throw new Error('Invalid institutional run.');
 const allocation=plan.reduce((sum,s)=>sum+s.weight,0);
 if(!plan.every(s=>Number.isFinite(s.weight)&&s.weight>0&&typeof s.decide==='function')||Math.abs(allocation-1)>1e-10)
  throw new Error('Sleeve weights must sum to 1.');
 const limit=profile.limit-(contract==='leverage'?.03:0),commissionBps=profile.commissionBps??5;
 if(limit<=0||!Number.isFinite(commissionBps)||commissionBps<(profile.version==='G3'?0:3)||commissionBps>(profile.version==='G3'?50:10))throw new Error('Invalid institutional hazard.');
 const plannedTicks=rooms.reduce((sum,room)=>{
  if(!Number.isInteger(room?.ticks)||room.ticks<=0||!Number.isInteger(room?.warmup)||room.warmup<1||!room.tapes)
   throw new Error('Invalid institutional room.');
  return sum+room.ticks;
 },0);
 const out={equity:[1],gross:[1],positions:[],assetPositions:[],laser:[1-limit],feesByBar:[0],
  executionByBar:[Object.freeze(empty())],maxDDByBar:[0],feeBreakdown:empty(),endpoints:[],roomStats:[],
  costs:0,trades:0,maxDD:0,plannedTicks,limit,liquidationTick:null,aum};
 const receipts=captureReceipts===true?[]:null;
 let peak=1;
 const breached=n=>1-n/peak>=limit-EPS;
 const sum=(states,key,marks)=>states.reduce((total,s,i)=>total+nav(s[key],marks[i]),0);
 function charge(s,market,price,target,paid,{funding=false,lock=false,receipt=null}={}){
  const n=nav(s.net,price),factor=s.net.shares*price;
  const before=n>0?factor/n:0;
  let turnover=lock?0:Math.abs(target-before);
  if(turnover<EPS)turnover=0;
  let commission=commissionBps;
  if(contract==='maker'&&turnover){
   const reduction=Math.sign(before)===Math.sign(target)?Math.max(0,Math.abs(before)-Math.abs(target)):Math.abs(before);
   commission=Math.min(10,commissionBps+2)*reduction/turnover;
  }
  const q=X.quote({aum,nav:n,turnover,dollarVolume:market.dollarVolume,sigma:market.sigma,commissionBps:commission,
   impactCoefficient:profile.impactCoefficient??1,
   shortExposure:funding?Math.max(0,-(lock?before:target)):0,
   annualBorrowBps:profile.annualBorrowBps??0,periodsPerYear:barsPerYear});
  const affordable=q.total>n?n/q.total:1;
  for(const key of ['commission','impact','borrow'])paid[key]+=q[key]*affordable;
  if(turnover>0){
   out.trades++;
   if(receipts&&receipt)receipts.push(Object.freeze({...receipt,asset:s.asset,executionPrice:price,positionBefore:before,
    target,turnover,orderInitialNAV:n*turnover,participation:q.participation,observedDollarVolume:market.dollarVolume,
    observedSigma:market.sigma,commission:q.commission*affordable,impact:q.impact*affordable,borrow:q.borrow*affordable}));
  }
  if(!lock){rebalance(s.net,price,target,clamp(n-(q.commission+q.impact)*affordable));rebalance(s.raw,price,target,nav(s.raw,price));}
  s.net.cash-=q.borrow*affordable;
  if(nav(s.net,price)<=EPS)rebalance(s.net,price,0,0);
 }
 for(const room of rooms){
  const {tapes,ticks,warmup}=room, symbols=Object.keys(tapes);
  if(!symbols.length)throw new Error('No institutional asset tapes.');
  const netStart=out.equity.at(-1),grossStart=out.gross.at(-1);
  const targetAsset=profile.assets?.[0]??symbols[0];
  const states=plan.map(s=>{
   const asset=s.asset??targetAsset,tape=tapes[asset];
   if(!Object.hasOwn(tapes,asset)||!Array.isArray(tape)||tape.length!==warmup+ticks)throw new Error('Invalid tape for '+asset+'.');
   const weight=s.weight/allocation;
   const closes=tape.slice(0,warmup).map(b=>b.close);
   if(!closes.every(finitePositive))throw new Error('Invalid warmup close.');
   return {asset,tape,weight,decide:s.decide,closes,net:ledger(netStart*weight),raw:ledger(grossStart*weight),
    target:0,entry:null,entryTick:-1,knownPeak:netStart*weight};
  });
  let roomPeak=netStart,roomDD=0;
  const markDrawdown=n=>{peak=Math.max(peak,n);roomPeak=Math.max(roomPeak,n);out.maxDD=Math.max(out.maxDD,1-n/peak);roomDD=Math.max(roomDD,1-n/roomPeak);};
  for(let t=0;t<ticks;t++){
   const tick=out.equity.length,i=warmup+t,paid=empty(),marks=[],observed=[];
   for(const s of states){
    const previous=s.tape[i-1],last=previous.close, priorPrices=Object.freeze(s.closes.slice());
    const visible=nav(s.net,last);
    s.knownPeak=Math.max(s.knownPeak,visible);
    const pos=s.target/(contract==='leverage'?1.5:1),barsInTrade=s.entry===null?0:t-s.entryTick;
    const tradePnl=s.entry===null?0:Math.sign(pos)*(last/s.entry-1),dd=s.knownPeak?1-visible/s.knownPeak:0;
    const state=Object.freeze({pos,exposure:s.target,barsInTrade,bars_in_trade:barsInTrade,tradePnl,trade_pnl:tradePnl,dd,peak_dd:dd});
    const ctx=Object.freeze({asset:s.asset,priorPrices,close:last,lastClose:last,open:previous.open,high:previous.high,low:previous.low,volume:previous.volume,bar:t,tick:t,state,...state,
     metric:(name,n)=>{
      if(!volumeIndicators.has(name))return E.metric(priorPrices,name,n);
      const volume=common?require('./volume-indicators.cjs'):root.RogueVolume;
      return volume.metric(s.tape.slice(0,i),name,n);
     }});
    const decision=s.decide(ctx);
    if(!Number.isFinite(decision)||Math.abs(decision)>1)throw new Error('Position must be within −1 and +1.');
    const lock=contract==='cooldown'&&s.entry!==null&&barsInTrade<10;
    const target=lock?s.target:decision*(contract==='leverage'?1.5:1);
    const open=s.tape[i].open;
    if(!finitePositive(open))throw new Error('Invalid execution open.');
    const dollarVolume=previous.dollarVolume??(previous.volume*last);
    if(!finitePositive(dollarVolume))throw new Error('Institutional impact requires positive observed dollar volume.');
    const market={dollarVolume,sigma:X.realizedSigma(priorPrices)};
    marks.push(open);observed.push({market,target,lock});
   }
   const atOpen=sum(states,'net',marks);
   markDrawdown(atOpen);
   let liquidated=breached(atOpen),executionPhase='open';
   if(!liquidated){
    states.forEach((s,j)=>{
     const {market,target,lock}=observed[j],open=marks[j];
     charge(s,market,open,target,paid,{funding:true,lock,
      receipt:receipts?{tick,room:room.id,phase:'open',reason:'rebalance',ruleObservedThroughTick:tick-1}:null});
     if(!target){s.entry=null;s.entryTick=-1;}
     else if(Math.sign(s.target)!==Math.sign(target)){s.entry=open;s.entryTick=t;}
     s.target=target;
    });
    const afterCosts=sum(states,'net',marks);markDrawdown(afterCosts);liquidated=breached(afterCosts);
   }
   if(!liquidated){
    executionPhase='close';
    states.forEach((s,j)=>{
     const next=s.tape[i].close,open=marks[j];
     if(!finitePositive(next))throw new Error('Invalid execution close.');
     if(contract==='hedge'){
      for(const l of [s.net,s.raw]){
       const loss=l.shares*(open-next);
       if(loss>.03*nav(l,open))l.cash+=.20*loss;
      }
      if(tick%25===0){const premium=.0015*nav(s.net,next);s.net.cash-=premium;paid.hedge+=premium;}
     }
     s.closes.push(next);marks[j]=next;
    });
    const m=sum(states,'net',marks);
    markDrawdown(m);liquidated=breached(m);
   }
   const assetPositions=Object.create(null),totalNav=sum(states,'net',marks);
   states.forEach((s,j)=>{assetPositions[s.asset]=(assetPositions[s.asset]??0)+(totalNav?s.net.shares*marks[j]/totalNav:0);});
   if(liquidated||t===ticks-1)states.forEach((s,j)=>charge(s,observed[j].market,marks[j],0,paid,receipts?{
    receipt:{tick,room:room.id,phase:executionPhase,reason:liquidated?'liquidation_exit':'room_exit',ruleObservedThroughTick:null}
   }:undefined));
   const value=sum(states,'net',marks),gross=sum(states,'raw',marks);
   markDrawdown(value);
   liquidated=liquidated||breached(value);
   if(liquidated)out.liquidationTick=tick;
   const fees=Object.values(paid).reduce((a,b)=>a+b,0);
   out.costs+=fees;for(const k of Object.keys(paid))out.feeBreakdown[k]+=paid[k];
   out.equity.push(value);out.gross.push(gross);out.feesByBar.push(fees);
   out.assetPositions.push(Object.freeze(assetPositions));out.positions.push(Object.values(assetPositions).reduce((a,b)=>a+b,0));
   out.executionByBar.push(Object.freeze(paid));out.laser.push(peak*(1-limit));
   out.maxDDByBar.push(out.maxDD);
   if(liquidated)break;
  }
  out.endpoints.push(out.equity.length-1);
  out.roomStats.push({maxDD:roomDD,survived:out.liquidationTick===null,end:out.equity.length-1});
  if(out.liquidationTick!==null)break;
 }
 out.ticks=out.equity.length-1;out.completedTicks=out.ticks;
 out.liquidated=out.liquidationTick!==null;out.completed=!out.liquidated&&out.ticks===plannedTicks;
 out.net=out.equity.at(-1)-1;out.grossReturn=out.gross.at(-1)-1;out.feeDrag=out.grossReturn-out.net;
 out.insolvent=out.equity.at(-1)<=0;out.finalPosition=0;
 if(receipts)out.executionReceipts=Object.freeze(receipts);
 return out;
}
const api=Object.freeze({run});
if(common)module.exports=api;else root.RoguePodLedger=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const BARS_PER_YEAR=252;
const VERSION='G2',WARMUP=201,DAY=86400000;
const instruments=Object.freeze({
 EQ:{price:100,sigma:.010,drift:.00042,volume:40e9,corr:.36},
 RATES:{price:100,sigma:.005,drift:.00016,volume:65e9,corr:-.25},
 GOLD:{price:150,sigma:.008,drift:.00022,volume:20e9,corr:.14},
 CRYPTO:{price:250,sigma:.020,drift:.00060,volume:10e9,corr:.28}
});
const rows=[
 [25000,3,200,.5,.20,0,1,1],[100000,4,225,.7,.16,0,1,2],[500000,4,250,.9,.12,0,1,2],
 [2500000,5,275,1.1,.08,0,2,2],[10000000,5,300,1.2,.075,0,2,4],[50000000,6,350,1.3,.07,0,2,2],[200000000,7,400,1.4,.06,0,2,3],
 [750000000,8,450,1.5,.049,1.5,3,3],[2000000000,9,500,1.65,.048,1.5,3,4],[5000000000,10,600,1.8,.047,1.5,4,4]
];
const names=['Retail Sandbox','Prop Desk Trial','Liquidity Crunch','Risk Manager’s Axe','The 4-Room Boss','Funding Squeeze','Flash Crash Gauntlet','Choppy Purgatory','Execution Hell','Jane Street Final Boss'];
function floor(level){
 if(!Number.isSafeInteger(level)||level<1)return null;
 const [aum,commissionBps,annualBorrowBps,sharpe,maxDD,pf,n,roomCount]=rows[Math.min(level,10)-1];
 const depth=Math.max(0,level-10);
 const assets=Object.freeze(Object.keys(instruments).slice(0,n));
 const hurdle=Object.freeze({sharpe,sharpeAbove:sharpe,maxDD,pf,pfAbove:pf,netAbove:0});
 return Object.freeze({version:VERSION,level,name:names[level-1]??'Endless Depth '+depth,fr:names[level-1]??'Profondeur infinie '+depth,
  aum:depth?Math.min(50e9,aum*(1+depth*.20)):aum,commissionBps,annualBorrowBps,bps:commissionBps,
  assets,sleeves:n,roomCount,ticks:roomCount*BARS_PER_YEAR,limit:maxDD,barsPerYear:BARS_PER_YEAR,hurdle});
}
const FLOORS=Object.freeze(rows.map((_,i)=>floor(i+1)));
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
function seedFor(seed,level,attempt){
 let h=2166136261;
 for(const c of VERSION+':'+seed+':'+level+':'+attempt)h=Math.imul(h^c.charCodeAt(0),16777619)>>>0;
 return h;
}
function markets(level,seed,attempt=0){
 const p=floor(level);
 if(!p||!Number.isInteger(seed)||seed<0||seed>0xffffffff||!Number.isSafeInteger(attempt)||attempt<0)throw new RangeError('Bad G2 seed, floor or attempt');
 let r=seedFor(seed,level,attempt);
 const uniform=()=>{r=(Math.imul(r,1664525)+1013904223)>>>0;return (r+.5)/4294967296;};
 const normal=()=>clamp(Math.sqrt(-2*Math.log(uniform()))*Math.cos(2*Math.PI*uniform()),-3.5,3.5);
 const states=p.assets.map(s=>({close:instruments[s].price,variance:instruments[s].sigma**2,shock:0}));
 const history=Object.fromEntries(p.assets.map(s=>[s,[]]));
 let stress=0,trend=0;
 const tier=Math.min(15,level), count=WARMUP+p.ticks;
 for(let t=0;t<count;t++){
  // Exogenous Markov stress and a decaying, common latent drift; neither is
  // exposed to strategies or reacts to player decisions.
  if(stress===0&&uniform()<.012+.001*tier)stress=8+Math.floor(uniform()*18);
  const crisis=stress>0;if(crisis)stress--;
  trend=.93*trend+.00015*normal();
  const common=normal();
  for(let i=0;i<p.assets.length;i++){
   const symbol=p.assets[i],spec=instruments[symbol],q=states[i];
   // In stress all standardized innovations have common loading sqrt(.85).
   const load=crisis?Math.sqrt(.85):spec.corr;
   q.variance=.07*spec.sigma**2+.10*q.shock**2+.83*q.variance;
   const sigma=clamp(Math.sqrt(q.variance)*(crisis?1.48:1),.002,.04);
   const epsilon=sigma*(load*common+Math.sqrt(1-load**2)*normal());
   q.shock=epsilon/(crisis?1.48:1);
   const drift=spec.drift+trend*(1-.025*tier)-(crisis?.00085:0);
   const overnight=clamp(.17*epsilon,-.012,.012);
   const open=q.close*Math.exp(overnight);
   const close=open*Math.exp(clamp(drift+epsilon-overnight,-.075,.075));
   const width=.28*sigma*Math.abs(normal());
   const high=Math.max(open,close)*Math.exp(width),low=Math.min(open,close)*Math.exp(-width);
   // Baseline daily notional, with a 60% multiplicative drought in stress.
   const volume=spec.volume*(.8+.4*uniform())*(crisis?.4:1)/close;
   history[symbol].push(Object.freeze({time:Date.UTC(2020,0,1)+t*DAY,open,high,low,close,volume}));
   q.close=close;
  }
 }
 const ids=['bull','crash','range','rug'];
 const rooms=Array.from({length:p.roomCount},(_,i)=>{
  const offset=i*BARS_PER_YEAR;
  const tapes=Object.fromEntries(p.assets.map(s=>[s,Object.freeze(history[s].slice(offset,offset+WARMUP+BARS_PER_YEAR))]));
  return Object.freeze({id:ids[i],warmup:WARMUP,ticks:BARS_PER_YEAR,tapes:Object.freeze(tapes)});
 });
 return Object.freeze({version:VERSION,barsPerYear:BARS_PER_YEAR,symbols:p.assets,rooms:Object.freeze(rooms)});
}
function verdict(profile,{player}={}){
 const p=floor(profile?.level??profile),h=p?.hurdle;
 if(!h||!player)return {cleared:false};
 const stats=player.stats??player.metrics??player.alphaStats??player;
 const {sharpe,profitFactor}=stats;
 const net=player.net??stats.net,maxDD=player.maxDD??stats.maxDD;
 const ticks=player.completedTicks??player.ticks??(player.equity?.length-1);
 const passed={net:Number.isFinite(net)&&net>0,sharpe:Number.isFinite(sharpe)&&sharpe>h.sharpe,
  maxDD:Number.isFinite(maxDD)&&maxDD>=0&&maxDD<h.maxDD,pf:h.pf===0||((Number.isFinite(profitFactor)||profitFactor===Infinity)&&profitFactor>h.pf)};
 return {cleared:ticks===p.ticks&&!player.liquidated&&!player.insolvent&&player.liquidationTick==null&&player.completed!==false&&Object.values(passed).every(Boolean),checks:passed,sharpe:Number.isFinite(sharpe)?sharpe:null,profitFactor,calmar:Number.isFinite(net)&&Number.isFinite(maxDD)?net/Math.max(.0001,maxDD):null};
}
const api=Object.freeze({VERSION,BARS_PER_YEAR,FLOORS,floor,markets,verdict});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueInstitutional=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const common=typeof module!=='undefined'&&module.exports;
const Rules=common?require('./rule.cjs'):root.RogueRule;
const P=common?require('./play-policy.cjs'):root.RoguePolicy;
// Equal allocations; one target/order per asset. Forge votes are netted
// as weighted signals using that asset's current shared position state.
function plan(config,assets,overrides={}){
 if(!Array.isArray(assets)||!assets.length||assets.length>4||new Set(assets).size!==assets.length)throw Error('Invalid pod assets.');
 return assets.flatMap(asset=>{
  const local=overrides[asset]?.trim()?{kind:'line',line:overrides[asset].trim()}:config;
  if(local.kind==='line'){
   const rule=Rules.compileReplay(local.line);
   return [{asset,weight:1/assets.length,decide:rule.decide}];
  }
  const votes=P.planFor(local,'R4'),sum=votes.reduce((a,s)=>a+s.weight,0);
  return [{asset,weight:1/assets.length,decide:ctx=>votes.reduce((a,s)=>a+s.weight*s.decide(ctx),0)/sum}];
 });
}
const api=Object.freeze({plan});
if(common)module.exports=api;else root.RoguePodPolicy=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const metricNames={
 open:['Dernière ouverture','Last open'],high:['Dernier plus haut','Last high'],low:['Dernier plus bas','Last low'],
 close:['Prix connu','Last close'],volume:['Dernier volume','Last volume'],pos:['Position','Position'],bars_in_trade:['Barres en position','Bars in position'],
 trade_pnl:['P&L du trade','Trade P&L'],dd:['Drawdown','Drawdown'],peak_dd:['Baisse depuis le pic','Drawdown from peak'],
 sma:['Moyenne simple','Simple moving average'],ema:['Moyenne exponentielle','Exponential moving average'],
 return:['Rendement','Return'],rsi:['RSI','RSI'],volatility:['Volatilité','Volatility'],breakoutGap:['Distance au plus haut','Gap to high'],
 volume_sma:['Moyenne des volumes','Volume SMA'],rel_volume:['Volume relatif','Relative volume']
};
function mount(container,{lang='en',squad=null,ohlcv=true,onSave=()=>{},onError=()=>{}}={}){
 const F=typeof module!=='undefined'&&module.exports?require('../engine/loadout.cjs'):root.RogueLoadout;
 const options={ohlcv};
 const {fields,indicators}=F.measurementGroups(options);
 const doc=container.ownerDocument,t=(fr,en)=>lang==='fr'?fr:en;
 const first=()=>({metric:'return',window:8,op:'>',value:.01});
 const blankRule=()=>({when:[first()],join:'all',target:.5});
 const blankSleeve=()=>({weight:1,rules:[blankRule()],otherwise:'cash'});
 let draft;
 try{
  draft=squad?JSON.parse(JSON.stringify(F.validate(squad,options))):{name:t('Ma stratégie','My strategy'),sleeves:[blankSleeve()]};
 }catch(e){container.replaceChildren();onError(e.message);return;}
 const make=(tag,label,cls)=>{const a=doc.createElement(tag);if(label!==undefined)a.textContent=label;if(cls)a.className=cls;return a;};
 const button=(label,fn)=>{const b=make('button',label);b.type='button';b.onclick=fn;return b;};
 const field=(label,control)=>{const a=make('label',label,'rogue-forge__field');a.append(control);return a;};
 const select=(options,current,change)=>{const e=make('select');options.forEach(([v,label])=>{const o=make('option',label);o.value=v;e.append(o);});e.value=current;e.onchange=()=>change(e.value);return e;};
 const number=(value,min,max,step,change)=>{const e=make('input');e.type='number';if(min!==null)e.min=min;if(max!==null)e.max=max;e.step=step;e.value=value??'';e.oninput=()=>change(e.value===''?null:Number(e.value));return e;};
 const equal=()=>{const n=draft.sleeves.length;draft.sleeves.forEach(s=>s.weight=1/n);};
 function draw(){
  container.replaceChildren();
  const ui=make('section',undefined,'rogue-forge');
  const name=make('input');name.type='text';name.maxLength=80;name.value=draft.name;name.oninput=()=>{draft.name=name.value;};
  ui.append(field(t('Nom','Name'),name),make('p',t('La première règle satisfaite l’emporte. Poids totaux : 1. Cible : -1 (short), 0 (cash), 1 (long).','First matching rule wins. Weights must total 1. Target: -1 short, 0 cash, 1 long.'),'rogue-forge__hint'));
  draft.sleeves.forEach((s,i)=>{
   const panel=make('fieldset',undefined,'rogue-forge__sleeve');
   panel.append(make('legend',t('Chevalier ','Sleeve ')+(i+1)));
   const top=make('div',undefined,'rogue-forge__row');
   top.append(field(t('Poids','Weight'),number(s.weight,0,1,'any',v=>s.weight=v)),field(t('Sans signal','Fallback'),select([['cash',t('Cash','Cash')],['hold',t('Maintenir','Hold')]],s.otherwise,v=>s.otherwise=v)));
   if(draft.sleeves.length>1)top.append(button(t('Retirer ce chevalier','Remove sleeve'),()=>{draft.sleeves.splice(i,1);equal();draw();}));
   panel.append(top);
   s.rules.forEach((r,j)=>{
    const card=make('section',undefined,'rogue-forge__rule');
    const actions=make('div',undefined,'rogue-forge__row');
    actions.append(make('strong',t('Règle ','Rule ')+(j+1)));
    const shift=d=>{[s.rules[j],s.rules[j+d]]=[s.rules[j+d],s.rules[j]];draw();};
    const up=button('↑',()=>shift(-1)),down=button('↓',()=>shift(1));
    up.disabled=j===0;down.disabled=j===s.rules.length-1;
    up.setAttribute('aria-label',t('Monter la règle ','Move rule up ')+(j+1));down.setAttribute('aria-label',t('Descendre la règle ','Move rule down ')+(j+1));
    actions.append(up,down);
    if(s.rules.length>1)actions.append(button(t('Retirer','Remove'),()=>{s.rules.splice(j,1);draw();}));
    card.append(actions);
    const logic=make('div',undefined,'rogue-forge__row');
    logic.append(field(t('Conditions','Conditions'),select([['all',t('Toutes (ET)','All (AND)')],['any',t('Une suffit (OU)','Any (OR)')]],r.join||'all',v=>r.join=v)),field(t('Cible','Target'),number(r.target,-1,1,'any',v=>r.target=v)));
    card.append(logic);
    r.when.forEach((c,k)=>{
     const row=make('div',undefined,'rogue-forge__condition');
     const metrics=[...fields,...indicators].map(m=>[m,t(...metricNames[m])]);
     row.append(field(t('Mesure','Metric'),select(metrics,c.metric,v=>{c.metric=v;if(indicators.includes(v)){c.window=c.window??8;}else delete c.window;draw();})));
     if(indicators.includes(c.metric))row.append(field(t('Fenêtre','Window'),number(c.window,F.WINDOW_MIN,F.WINDOW_MAX,1,v=>c.window=v)));
     row.append(field(t('Comparaison','Comparator'),select(['<','<=','>','>=','=='].map(v=>[v,v]),c.op,v=>c.op=v)),field(t('Seuil','Threshold'),number(c.value,-1e9,1e9,'any',v=>c.value=v)));
     if(r.when.length>1)row.append(button(t('Retirer cette condition','Remove condition'),()=>{r.when.splice(k,1);draw();}));
     card.append(row);
    });
    if(r.when.length<4)card.append(button(t('Ajouter une condition','Add condition'),()=>{r.when.push(first());draw();}));
    panel.append(card);
   });
   if(s.rules.length<8)panel.append(button(t('Ajouter une règle','Add rule'),()=>{s.rules.push(blankRule());draw();}));
   ui.append(panel);
  });
  const footer=make('div',undefined,'rogue-forge__row rogue-forge__footer');
  if(draft.sleeves.length<3)footer.append(button(t('Ajouter un chevalier','Add sleeve'),()=>{draft.sleeves.push(blankSleeve());equal();draw();}));
  if(draft.sleeves.length>1)footer.append(button(t('Équilibrer les poids','Equal weights'),()=>{equal();draw();}));
  const status=make('p',undefined,'rogue-forge__error');status.setAttribute('role','alert');
  const save=button(t('Enregistrer la stratégie','Save strategy'),()=>{
   status.textContent='';
   let safe;
   try{safe=F.validate(draft,options);}catch(e){status.textContent=e.message;onError(e.message);return;}
   onSave(safe);
  });
  save.className='rogue-forge__save';footer.append(save);ui.append(footer,status);container.append(ui);
 }
 draw();
}
const api=Object.freeze({mount});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueForge=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const loadout=typeof module!=='undefined'&&module.exports?require('./loadout.cjs'):root.RogueLoadout;
const ALPH='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const LIMIT=8192, PAYLOAD=6144, LEGACY_LINE_LIMIT=160, LINE_LIMIT=480, NAME_LIMIT=23, VERSION=1;
const PRESETS=Object.freeze(['trend','revert','breakout']);
const METRICS=['sma','ema','return','rsi','volatility','breakoutGap','close','pos','bars_in_trade','trade_pnl','dd','peak_dd','open','high','low','volume','volume_sma','vwap','obv','rel_volume'];
const OPS=['<','<=','>','>=','=='];
const num='[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
const unit='(?:'+num+'|close|pos|bars_in_trade|trade_pnl|peak_dd|dd|(?:sma|ema|return|rsi|volatility|breakoutGap)\\([ \\t]*\\d{1,3}[ \\t]*\\))';
const cond=new RegExp('^('+unit+')[ \\t]*(>=|<=|==|>|<)[ \\t]*('+unit+')(?:[ \\t]*\\?[ \\t]*('+num+')[ \\t]*:[ \\t]*('+num+'))?$');
const scalar=new RegExp('^'+num+'$');
const invalid=()=>{throw Error('Invalid ghost strategy or challenge.');};
const tuple=(x,n)=>Array.isArray(x)&&x.length===n;
function normalizeNumber(x,limit){
 const v=Number(x);if(!Number.isFinite(v)||Math.abs(v)>limit)invalid();
 if(v===0)return '0';
 const [whole,fraction='']=x.replace(/^[+-]/,'').split('.');
 const dec=fraction.replace(/0+$/,'');
 return (v<0?'-':'')+(whole.replace(/^0+/,'')||'0')+(dec?'.'+dec:'');
}
function legacyLine(x){
 if(typeof x!=='string'||x.length>LEGACY_LINE_LIMIT||/[\r\n\u2028\u2029]/.test(x))invalid();
 x=x.replace(/\s/g,' ');
 x=x.trim();if(scalar.test(x))return normalizeNumber(x,1);
 const m=cond.exec(x);if(!m)invalid();
 const operand=t=>{
  if(scalar.test(t))return normalizeNumber(t,1e9);
  return t.replace(/\([ \t]*(\d+)[ \t]*\)/,(_,n)=>{
   if(+n<2||+n>200)invalid();return '('+Number(n)+')';
  });
 };
 const a=operand(m[1]), b=operand(m[3]), yes=m[4]===undefined?'':normalizeNumber(m[4],1), no=m[5]===undefined?'':normalizeNumber(m[5],1);
 const result=a+' '+m[2]+' '+b+(m[4]===undefined?'':' ? '+yes+' : '+no);
 return result.length<=LEGACY_LINE_LIMIT?result:a+m[2]+b+(m[4]===undefined?'':'?'+yes+':'+no);
}
function enhancedLine(x){
 if(typeof x!=='string'||x.length>LINE_LIMIT||/[\r\n\u2028\u2029]/.test(x))invalid();
 const parser=typeof module!=='undefined'&&module.exports?require('./rule.cjs'):root.RogueRule;
 const normalized=parser.normalize(x);
 if(typeof normalized!=='string'||!normalized.length||normalized.length>LINE_LIMIT||/[^ -~]/.test(normalized))invalid();
 return normalized;
}
function compactLine(x){
 // Existing line plans keep their exact v1 wire representation. Only new DSL
 // syntax uses tuple 3: changing the v1 envelope would invalidate old URLs.
 try{return [1,legacyLine(x)];}catch{}
 const normalized=enhancedLine(x);
 // Excess input whitespace alone should not create a second canonical token.
 try{return [1,legacyLine(normalized)];}catch{}
 return [3,normalized];
}
function compact(plan){
 if(!plan||typeof plan!=='object')invalid();
 if(plan.kind==='preset'){
  const key=PRESETS.indexOf(plan.key);if(key<0)invalid();return [0,key];
 }
 if(plan.kind==='line')return compactLine(plan.line);
 if(plan.kind!=='forge')invalid();
 const squad=loadout.validate(plan.squad);
 return [2,squad.sleeves.map(s=>[s.weight,s.otherwise==='hold'?1:0,s.rules.map(r=>[r.target,r.when.map(c=>[METRICS.indexOf(c.metric),c.window??0,OPS.indexOf(c.op),c.value]),...(r.join==='any'?[1]:[])])])];
}
function expand(x){
 if(!tuple(x,2))invalid();
 if(x[0]===0&&PRESETS[x[1]]&&Number.isInteger(x[1]))return {kind:'preset',key:PRESETS[x[1]]};
 if(x[0]===1)return {kind:'line',line:legacyLine(x[1])};
 if(x[0]===3)return {kind:'line',line:enhancedLine(x[1])};
 if(x[0]!==2||!Array.isArray(x[1])||x[1].length<1||x[1].length>3)invalid();
 const sleeves=x[1].map(s=>{
  if(!tuple(s,3)||![0,1].includes(s[1])||!Array.isArray(s[2])||s[2].length<1||s[2].length>8)invalid();
  return {weight:s[0],otherwise:s[1]?'hold':'cash',rules:s[2].map(r=>{
   if(!(tuple(r,2)||tuple(r,3)&&r[2]===1)||!Array.isArray(r[1])||r[1].length<1||r[1].length>4)invalid();
   return {target:r[0],...(r[2]===1?{join:'any'}:{}),when:r[1].map(c=>{
    if(!tuple(c,4)||!Number.isInteger(c[0])||!METRICS[c[0]]||!Number.isInteger(c[1])||!Number.isInteger(c[2])||!OPS[c[2]])invalid();
    return {metric:METRICS[c[0]],op:OPS[c[2]],value:c[3],...(c[1]===0?{}:{window:c[1]})};
   })};
  })};
 });
 return {kind:'forge',squad:loadout.validate({name:'Ghost',sleeves})};
}
// Deterministic bounded LZ: literal blocks of 1–128 bytes, or byte-window backreferences of 3–130.
function compress(s){
 const out=[],lit=[];
 const flush=()=>{if(lit.length){out.push(lit.length-1,...lit);lit.length=0;}};
 for(let i=0;i<s.length;){
  let best=0,dist=0;
  for(let d=1;d<=255&&d<=i;d++){
   let n=0;
   while(n<130&&i+n<s.length&&s[i+n]===s[i+n-d])n++;
   if(n>best){best=n;dist=d;}
  }
  if(best>=3){flush();out.push(128+best-3,dist);i+=best;}
  else{lit.push(s.charCodeAt(i++));if(lit.length===128)flush();}
 }
 flush();return out;
}
function decompress(bytes){
 let out='';
 for(let i=0;i<bytes.length;){
  const t=bytes[i++];
  if(t<128){
   const size=t+1;if(i+size>bytes.length||out.length+size>PAYLOAD)invalid();
   for(let j=0;j<size;j++){const c=bytes[i++];if(c>127)invalid();out+=String.fromCharCode(c);}
  }else{
   const size=(t&127)+3,d=bytes[i++];
   if(!d||d>out.length||out.length+size>PAYLOAD)invalid();
   for(let j=0;j<size;j++)out+=out[out.length-d];
  }
 }
 return out;
}
function checksum(s){let h=2166136261;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619)>>>0;return h;}
function b64(bytes){
 let out='';
 for(let i=0;i<bytes.length;i+=3){
  const a=bytes[i],b=bytes[i+1],c=bytes[i+2];
  out+=ALPH[a>>2]+ALPH[((a&3)<<4)|((b??0)>>4)]+(b===undefined?'':ALPH[((b&15)<<2)|((c??0)>>6)])+(c===undefined?'':ALPH[c&63]);
 }
 return out;
}
function un64(t){
 if(typeof t!=='string'||t.length<8||t.length>LIMIT||t.length%4===1||/[^A-Za-z0-9_-]/.test(t))invalid();
 const bytes=[];let acc=0,bits=0;
 for(const ch of t){acc=(acc<<6)|ALPH.indexOf(ch);bits+=6;if(bits>=8){bits-=8;bytes.push((acc>>>bits)&255);}}
 if(bits&&(acc&((1<<bits)-1)))invalid();
 return bytes;
}
function encode(plan){
 const s=JSON.stringify(compact(plan));if(s.length>PAYLOAD)invalid();
 const h=checksum(s),token=b64([VERSION,(h>>>24)&255,(h>>>16)&255,(h>>>8)&255,h&255,...compress(s)]);
 if(token.length>LIMIT)invalid();return token;
}
function decode(token){
 try{
  const a=un64(token);if(a[0]!==VERSION)invalid();
  const expected=((a[1]<<24)|(a[2]<<16)|(a[3]<<8)|a[4])>>>0,s=decompress(a.slice(5));
  if(checksum(s)!==expected)invalid();
  const plan=expand(JSON.parse(s));
  if(JSON.stringify(compact(plan))!==s)invalid();
  return plan;
 }catch{return null;}
}
function parseSeed(value){
 if(typeof value==='number')value=String(value);
 if(typeof value!=='string'||value.length>19)return null;
 if(/^(?:0|[1-9]\d{0,9})$/.test(value)&&Number(value)<=0xffffffff)return value;
 const m=/^R[234]:([1-9]\d{3}-\d\d-\d\d)(?::X)?$/.exec(value);
 if(!m||m[0]!==value)return null;
 const t=new Date(m[1]+'T00:00:00.000Z');
 return Number.isFinite(t.getTime())&&t.toISOString().slice(0,10)===m[1]?value:null;
}
function nickname(value){
 if(typeof value!=='string'||value.length>NAME_LIMIT*4)throw Error('Invalid ghost nickname.');
 // NFC retains common French accents. Restrict the alphabet and ordinary spaces
 // to avoid cross-script homoglyphs, non-printing characters and fake handles.
 const normalized=value.normalize('NFC');
 if(/[^A-Za-z0-9À-ÖØ-öø-ÿŒœ ._-]/.test(normalized))throw Error('Invalid ghost nickname.');
 const name=normalized.replace(/ +/g,' ').replace(/^ | $/g,'');
 if(name.length<1||name.length>NAME_LIMIT||!/^[A-Za-z0-9À-ÖØ-öø-ÿŒœ](?:[A-Za-z0-9À-ÖØ-öø-ÿŒœ ._-]*[A-Za-z0-9À-ÖØ-öø-ÿŒœ])?$/.test(name))
  throw Error('Invalid ghost nickname.');
 return name;
}
function hash(seed,plan,options={}){
 const key=parseSeed(seed);if(key===null)invalid();
 return '#seed='+key+'&ghost='+encode(plan)+(options.nickname===undefined?'':'&name='+encodeURIComponent(nickname(options.nickname)));
}
function read(fragment){
 if(typeof fragment!=='string'||fragment.length>LIMIT+40+6*NAME_LIMIT+6)return null;
 const m=/^#?seed=([^&]+)&ghost=([A-Za-z0-9_-]+)(?:&name=([^&]+))?$/.exec(fragment);
 if(!m||m[0]!==fragment)return null;
 const seed=parseSeed(m[1]);if(seed===null)return null;
 let name;
 if(m[3]!==undefined){
  if(m[3].length>6*NAME_LIMIT)return null;
  try{name=nickname(decodeURIComponent(m[3]));if(m[3]!==encodeURIComponent(name))return null;}
  catch{return null;}
 }
 const plan=decode(m[2]);if(!plan)return null;
 return name===undefined?{seed,plan}:{seed,plan,nickname:name};
}
const api=Object.freeze({encode,decode,hash,read,parseSeed,nickname,NAME_LIMIT,LIMIT,LINE_LIMIT,PRESETS});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueGhost=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const ghost=typeof module!=='undefined'&&module.exports?require('./ghost.cjs'):root.RogueGhost;
const POS='🟩',NEG='🟥',TIE='⬛';
const SECTIONS=8,TEXT_BUDGET=255; // Strictly under 280, reserving 23 for X's URL plus separator.

function emoji(playerNAV,ghostNAV){
 if(!Array.isArray(playerNAV)||!Array.isArray(ghostNAV)||playerNAV.length!==ghostNAV.length||playerNAV.length<=SECTIONS)return '';
 const last=playerNAV.length-1;
 let tiles='';
 for(let i=1;i<=SECTIONS;i++){
  const at=Math.ceil(last*i/SECTIONS),a=playerNAV[at],b=ghostNAV[at];
  if(!Number.isFinite(a)||!Number.isFinite(b)||a<0||b<0)return '';
  tiles+=a>b?POS:a<b?NEG:TIE;
 }
 return tiles;
}

function weightedLength(value){
 let count=0;
 for(const char of value.normalize('NFC')){
  const n=char.codePointAt(0);
  // twitter-text single-weight ranges; other code points cost at most 2.
  // The format emits only single emoji code points (no compound sequences).
  count+=n<=4351||(n>=8192&&n<=8205)||(n>=8208&&n<=8223)||(n>=8242&&n<=8247)?1:2;
 }
 return count;
}
function percent(value,fr,kind){
 if(!Number.isFinite(value))return 'n/a';
 const n=kind==='net'?value:-Math.abs(value);
 const mag=Math.abs(n);
 const s=mag>=10000
  ? mag.toExponential(2).replace(/e([+-]?\d+)$/,(_,e)=>'e'+(Number(e)+2))
  : (mag*100).toFixed(2);
 const sign=s==='0.00'?'':n<0?'-':kind==='net'?'+':'';
 return sign+(fr?s.replace('.',','):s)+'%';
}

function alphaLine(score,tier,fr){
 if(score==null)return '';
 if(!Number.isSafeInteger(score)||score<0)throw RangeError('Invalid share score.');
 if(typeof tier!=='string'||tier!==tier.trim()||tier.length>40||!/^[A-Za-z0-9À-ÖØ-öø-ÿŒœ.'’ -]+$/.test(tier))throw RangeError('Invalid share tier.');
 return 'Alpha '+new Intl.NumberFormat(fr?'fr-FR':'en-US',{maximumFractionDigits:0}).format(score)+' pts · '+tier;
}
function append(parts,line){
 if(line&&weightedLength(parts.join('\n')+'\n'+line)<=TEXT_BUDGET)parts.push(line);
}
function caption(parts){
 const value=parts.join('\n');
 if(weightedLength(value)>TEXT_BUDGET)throw Error('Share text exceeds X budget.');
 return value;
}
function text(options={}){
 const {lang,tag,rank,total,practice,net,dd,fees,feeDrag,streak,playerNAV,ghostNAV,nickname,verdict,score,tier}=options;
 const fr=lang==='fr';
 const run=typeof tag==='string'&&/^R[234]:/.test(tag)?ghost.parseSeed(tag):null;
 if(run===null)throw Error('Invalid share run tag.');
 const ranks=Number.isInteger(rank)&&Number.isInteger(total)&&rank>0&&rank<=total&&total<=99?' #'+rank+'/'+total:'';
 const first='Alpha Dungeon '+run+ranks+(practice===false?'':fr?' · ENTRAÎNEMENT':' · PRACTICE');
 const facts=(fr?'Net ':'Net ')+percent(net,fr,'net')+' · DD '+percent(dd,fr,'drawdown')+' · '+(fr?'Frais ':'Fees ')+percent(fees,fr,'fees');
 const path=emoji(playerNAV,ghostNAV),alpha=alphaLine(score,tier,fr);
 const parts=[first,...(path?[path]:[]),...(alpha?[alpha]:[]),facts];
 if(Number.isFinite(feeDrag))parts[parts.length-1]+=' · '+(fr?'Écart ':'Drag ')+percent(-feeDrag,fr,'net');
 const series=Number.isInteger(streak)&&streak>=0&&streak<=9999?(fr?'Série ':'Streak ')+streak:'';
 append(parts,series);
 const challenger=(()=>{
  if(!['beat','tie','loss'].includes(verdict))return '';
  let name='';try{if(nickname!==undefined)name=ghost.nickname(nickname);}catch{}
  const rival=name?(fr?'le fantôme de '+name:name+'’s ghost'):(fr?'le fantôme rival':'the challenger ghost');
  if(fr)return verdict==='beat'?'J’ai battu '+rival+'.':verdict==='tie'?'À égalité avec '+rival+'.':rival[0].toUpperCase()+rival.slice(1)+' m’a battu.';
  return verdict==='beat'?'I beat '+rival+'.':verdict==='tie'?'I tied '+rival+'.':rival[0].toUpperCase()+rival.slice(1)+' beat me.';
 })();
 append(parts,challenger);
 append(parts,fr?'Même marché. Mêmes frais. Défie mon fantôme :':'Same tape. Same fees. Race my ghost:');
 return caption(parts);
}
function campaign(options={}){
 const {lang,tag,floor,cleared,wiped=false,liquidationTick=null,ticks=null,net,dd,fees,score,tier}=options,fr=lang==='fr';
 if(!Number.isSafeInteger(floor)||floor<1||!['G1','G2','G3','G3I','HB1'].some(k=>tag===k+'-F'+floor)||typeof cleared!=='boolean'||typeof wiped!=='boolean'||
    (liquidationTick!==null&&(!Number.isSafeInteger(liquidationTick)||liquidationTick<1||liquidationTick>1008))||
    (ticks!==null&&(!Number.isSafeInteger(ticks)||ticks<1||ticks>1008))||(cleared&&(wiped||liquidationTick!==null)))throw RangeError('Invalid share campaign result.');
 const floorText=floor>10?(fr?'NIVEAU SANS FIN ':'ENDLESS FLOOR ')+floor:(fr?'Étage ':'Floor ')+floor+'/10';
 const outcome=liquidationTick!==null?(fr?'Liquidé au tick ':'Liquidated at tick ')+liquidationTick:cleared?(fr?'Franchi':'Cleared'):(fr?'Tenté':'Attempted');
 const tick=liquidationTick??ticks;
 const headline=wiped?
  (fr?'Campagne perdue à l’étage ':'Wiped on Floor ')+floor+(tick===null?'':' · tick '+tick)+(floor>10?(fr?' · SANS FIN':' · ENDLESS'):''):
  cleared&&floor===10&&/^G[12]-/.test(tag)?(fr?'ÉTAGE 10 FRANCHI · MODE SANS FIN DÉBLOQUÉ':'FLOOR 10 CLEARED · ENDLESS UNLOCKED'):
  floorText+' · '+outcome;
 const alpha=alphaLine(score,tier,fr);
 const parts=['Alpha Dungeon · '+(tag.startsWith('HB1-')?(fr?'BOOTSTRAP HISTORIQUE':'HISTORICAL BLOCK-BOOTSTRAP'):'THE GAUNTLET '+tag.split('-')[0]),headline,...(alpha?[alpha]:[]),
  'Net '+percent(net,fr,'net')+' · DD '+percent(dd,fr,'drawdown')+' · '+(fr?'Frais ':'Fees ')+percent(fees,fr,'fees'),
  fr?'Lien du mode, pas un fantôme.':'Campaign entry, not a ghost replay.'];
 return caption(parts);
}
const api=Object.freeze({emoji,text,campaign,weightedLength,TEXT_BUDGET,SECTIONS});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueShare=api;
})(typeof globalThis==='undefined'?globalThis:this);

;
/* G3 scenario deck. Synthetic game modifiers, not historical news or forecasts. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RogueMarketEvents = factory();
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  function lexicon(title_en, title_fr, en, fr, prefixEn, prefixFr) {
    return Object.freeze({ title_en, title_fr, headline_en: prefixEn + en, headline_fr: prefixFr + fr });
  }
  const institutional = new Map([
    ["persistent-inflation", lexicon("Inflation Persistence", "Persistance de l’inflation", "Sticky price growth lifts nominal drift and increases execution costs.", "La persistance des hausses de prix soutient la dérive nominale et renchérit les transactions.", 'Scenario: ', 'Scénario : ')],
    ["deflationary-spiral", lexicon("Deflation With Relief Rallies", "Déflation et rebonds techniques", "A negative drift persists between intermittent countertrend rallies.", "Une dérive négative persiste entre des rebonds de contre-tendance intermittents.", 'Scenario: ', 'Scénario : ')],
    ["tariff-presidency", lexicon("Trade-Policy Reversals", "Revirements de politique commerciale", "Alternating trade-policy announcements create recurrent directional shocks on elevated volume.", "Des annonces commerciales contradictoires créent des chocs directionnels récurrents sur des volumes élevés.", 'Scenario: ', 'Scénario : ')],
    ["geopolitical-shock", lexicon("Cross-Asset Risk Repricing", "Réévaluation du risque multi-actifs", "A systemic shock reverses baseline drift and increases volatility and execution costs.", "Un choc systémique inverse la dérive de fond et accroît la volatilité et les coûts d’exécution.", 'Scenario: ', 'Scénario : ')],
    ["nuclear-winter", lexicon("Systemic Tail-Risk Stress", "Stress systémique de risque extrême", "Extreme volatility forces a tighter drawdown limit; this scenario also carries a higher tournament weight.", "Une volatilité extrême impose un seuil de perte plus strict ; ce scénario reçoit aussi un poids supérieur dans le tournoi.", 'Scenario: ', 'Scénario : ')],
    ["fed-qt", lexicon("Central Bank Balance-Sheet Runoff", "Réduction du bilan de la banque centrale", "Trading volume falls by half during sustained balance-sheet contraction.", "Le volume échangé diminue de moitié pendant une contraction prolongée du bilan.", 'Scenario: ', 'Scénario : ')],
    ["zirp-bubble", lexicon("Near-Zero Rate Expansion", "Expansion sous taux quasi nuls", "Low financing rates lift drift, interrupted by intermittent sharp downward repricing.", "Le faible coût du financement soutient la dérive, interrompue par des décrochages périodiques.", 'Scenario: ', 'Scénario : ')],
    ["ai-capex-supercycle", lexicon("Compute Investment Cycle", "Cycle d’investissement informatique", "Investment flows reinforce price momentum and periodically lift auction volumes.", "Les flux d’investissement renforcent la tendance et stimulent périodiquement les volumes d’enchères.", 'Scenario: ', 'Scénario : ')],
    ["stagflation-grind", lexicon("Stagflation Cost Stress", "Pression des coûts en stagflation", "Directional drift stalls while volatility and transaction costs remain elevated.", "La dérive directionnelle s’éteint alors que la volatilité et les coûts de transaction restent élevés.", 'Scenario: ', 'Scénario : ')],
    ["hft-dominance", lexicon("Short-Horizon Trend Reversal", "Inversion des tendances de court terme", "Trading flows fade recent price moves, increasing the frequency of reversals.", "Les flux jouent les variations récentes à contresens, ce qui multiplie les retournements.", 'Scenario: ', 'Scénario : ')],
    ["sleeping-desk", lexicon("Low-Activity Regime", "Régime de faible activité", "Price variation and traded volume both contract.", "Les variations des cours et les volumes échangés se contractent.", 'Scenario: ', 'Scénario : ')],
    ["echo-auction", lexicon("Alternating Auction Imbalances", "Déséquilibres alternés des enchères", "Scheduled auctions alternate buy and sell imbalances with higher traded volume.", "Les enchères programmées alternent excès d’achats et de ventes sur des volumes accrus.", 'Scenario: ', 'Scénario : ')],
    ["quarter-close", lexicon("Recurring Buy Rebalance", "Rééquilibrage acheteur récurrent", "A systematic basket rebalance produces recurring buy-side volume and price impulses.", "Un rééquilibrage systématique de panier génère des impulsions acheteuses récurrentes sur les volumes et les cours.", 'Scenario: ', 'Scénario : ')],
    ["coupon-leak", lexicon("Recurring Sell Rebalance", "Rééquilibrage vendeur récurrent", "Repeated basket sales create downward impulses in a thinner market.", "Des ventes répétées de paniers provoquent des impulsions baissières dans un marché moins profond.", 'Scenario: ', 'Scénario : ')],
    ["paper-crown", lexicon("Positive Score Adjustment", "Majoration du score", "The evaluation applies a positive score factor without changing returns or costs.", "L’évaluation majore le score sans modifier ni le rendement ni les coûts.", 'Scenario: ', 'Scénario : ')],
    ["audit-ink", lexicon("Negative Score Adjustment", "Minoration du score", "A lower score weighting applies independently of portfolio return.", "Une pondération inférieure du score s’applique indépendamment du rendement du portefeuille.", 'Scenario: ', 'Scénario : ')],
    ["stuck-elevator", lexicon("Drift Compression", "Compression de la dérive", "Underlying directional drift weakens and volatility eases slightly.", "La dérive directionnelle sous-jacente faiblit et la volatilité diminue légèrement.", 'Scenario: ', 'Scénario : ')],
    ["coal-futures", lexicon("Directional Flow Amplification", "Amplification des flux directionnels", "Stronger directional flows amplify baseline drift and raise volume.", "Des flux directionnels renforcés amplifient la dérive de fond et augmentent le volume.", 'Scenario: ', 'Scénario : ')],
    ["frost-broker", lexicon("Liquidity and Fee Pressure", "Pression sur la liquidité et les frais", "Quoted liquidity contracts while transaction charges and volatility increase.", "La liquidité cotée se contracte tandis que les frais et la volatilité augmentent.", 'Scenario: ', 'Scénario : ')],
    ["glass-bull", lexicon("Low-Volume Uptrend", "Tendance haussière à faible volume", "Positive drift coincides with reduced volume and higher volatility.", "Une dérive positive coïncide avec des volumes réduits et une volatilité accrue.", 'Scenario: ', 'Scénario : ')],
    ["property-credit-break", lexicon("Property Credit Event", "Incident de crédit immobilier", "A developer misses a debt payment, widening risk premia and pushing the basket lower.", "Un promoteur manque un paiement de dette ; les primes de risque s’élargissent et le panier recule.", 'Scenario: ', 'Scénario : ')],
    ["duration-bank-run", lexicon("Duration-Driven Bank Run", "Ruée bancaire liée au risque de taux", "Withdrawals force asset sales by a bank with long-duration holdings.", "Des retraits contraignent une banque exposée à la duration longue à céder des actifs.", 'Scenario: ', 'Scénario : ')],
    ["boj-ycc-pivot", lexicon("Yield-Curve Control Repricing", "Réévaluation du contrôle de la courbe", "A wider yield control band pressures duration-sensitive positions.", "L’élargissement de la bande de contrôle des taux pénalise les positions sensibles à la duration.", 'Scenario: ', 'Scénario : ')],
    ["sovereign-default", lexicon("Sovereign Coupon Default", "Défaut sur coupon souverain", "A missed sovereign coupon triggers broader credit repricing.", "Un coupon souverain impayé entraîne une réévaluation plus large du crédit.", 'Scenario: ', 'Scénario : ')],
    ["emergency-rate-hike", lexicon("Intermeeting Policy Tightening", "Resserrement monétaire entre réunions", "An unexpected increase in the policy rate produces simultaneous selling and higher volatility.", "Une hausse inattendue du taux directeur provoque des ventes et une volatilité accrue.", 'Scenario: ', 'Scénario : ')],
    ["exchange-wallet-breach", lexicon("Exchange Custody Interruption", "Interruption de la conservation sur plateforme", "A custody failure and withdrawal suspension reduce liquidity and pressure prices.", "Une défaillance de conservation et la suspension des retraits réduisent la liquidité et pèsent sur les cours.", 'Scenario: ', 'Scénario : ')],
    ["gox-style-unlock", lexicon("Creditor Asset Release", "Restitution d’actifs aux créanciers", "A material distribution to creditors adds near-term supply to the market.", "Une distribution importante aux créanciers accroît l’offre à court terme.", 'Scenario: ', 'Scénario : ')],
    ["stablecoin-depeg", lexicon("Settlement Token Peg Loss", "Rupture de parité du jeton de règlement", "A settlement token trades below par, triggering weaker bids and increased volatility.", "Un jeton de règlement cote sous sa parité, affaiblissant les achats et accentuant la volatilité.", 'Scenario: ', 'Scénario : ')],
    ["contrarian-tv-pick", lexicon("Crowded Short Reversal", "Retournement des positions vendeuses concentrées", "A crowded short trade reverses abruptly as dealers cover and price advances.", "Une position vendeuse encombrée se retourne brutalement lorsque les opérateurs se rachètent.", 'Scenario: ', 'Scénario : ')],
    ["fed-hot-mic", lexicon("Policy Communication Ambiguity", "Ambiguïté de communication monétaire", "Ambiguous policy communication elevates volatility without a strong directional signal.", "Une communication monétaire ambiguë ravive la volatilité sans signal directionnel net.", 'Scenario: ', 'Scénario : ')],
    ["shiba-ticker", lexicon("Speculative Retail Order Imbalance", "Déséquilibre des ordres spéculatifs particuliers", "Concentrated retail demand lifts prices on high turnover, with a possible reversal.", "Une demande concentrée de particuliers fait monter les cours sur un fort volume, avec un risque de retournement.", 'Scenario: ', 'Scénario : ')],
    ["treasury-auction-tail", lexicon("Weak Sovereign Auction", "Adjudication souveraine mal reçue", "A bond auction clears at a yield above the level indicated immediately before bidding.", "Une adjudication obligataire ressort à un rendement supérieur au niveau indiqué juste avant l’enchère.", 'Scenario: ', 'Scénario : ')],
    ["short-vol-unwind", lexicon("Volatility Exposure Reduction", "Réduction de l’exposition vendeuse de volatilité", "The closure of short-volatility positions spills into the underlying market.", "Le débouclage des positions vendeuses de volatilité se répercute sur le sous-jacent.", 'Scenario: ', 'Scénario : ')],
    ["yen-carry-unwind", lexicon("Currency Carry Unwind", "Débouclage des opérations de portage de devises", "Leveraged positions are cut as investors buy back the funding currency.", "Les investisseurs réduisent leurs positions à levier et rachètent la devise de financement.", 'Scenario: ', 'Scénario : ')],
    ["swap-line-surprise", lexicon("Emergency Liquidity Facility", "Facilité de liquidité d’urgence", "A new interbank funding facility relieves stress and lifts demand for risk assets.", "Une nouvelle facilité de financement interbancaire atténue les tensions et soutient la demande d’actifs risqués.", 'Scenario: ', 'Scénario : ')],
    ["reverse-repo-drop", lexicon("Money Market Liquidity Release", "Libération de liquidités monétaires", "Lower take-up at a reverse-repurchase facility frees liquidity and raises traded volume.", "Une moindre utilisation des prises en pension inversées libère des liquidités et accroît les volumes.", 'Scenario: ', 'Scénario : ')],
    ["miner-treasury-sale", lexicon("Producer Reserve Liquidation", "Liquidation des réserves d’un producteur", "A producer sells holdings to finance operating costs, increasing short-term supply.", "Un producteur cède des réserves pour financer ses coûts d’exploitation, augmentant l’offre à court terme.", 'Scenario: ', 'Scénario : ')],
    ["perp-funding-squeeze", lexicon("Perpetual Funding Shock", "Choc du taux de financement des perpétuels", "A funding rate swing drives rapid short covering in derivatives.", "Une variation du taux de financement précipite le rachat des positions vendeuses sur dérivés.", 'Scenario: ', 'Scénario : ')],
    ["oracle-staleness", lexicon("Reference Price Feed Delay", "Retard du flux de prix de référence", "Delayed reference prices prompt liquidity providers to reduce displayed size.", "Un retard des prix de référence pousse les apporteurs de liquidité à réduire les quantités affichées.", 'Scenario: ', 'Scénario : ')],
    ["bridge-pause", lexicon("Settlement Channel Outage", "Interruption d’un canal de règlement", "A transfer suspension fragments liquidity and diminishes quoted depth.", "Une suspension des transferts fragmente la liquidité et réduit la profondeur affichée.", 'Scenario: ', 'Scénario : ')],
    ["batch-auction-reopen", lexicon("Volatile Call-Auction Reopen", "Reprise volatile par enchère d’ouverture", "Accumulated orders cross at a single reopening price with a temporary rise in volatility.", "Les ordres accumulés se croisent à un prix de reprise unique avec un surcroît temporaire de volatilité.", 'Scenario: ', 'Scénario : ')],
    ["quote-stuffing-storm", lexicon("Quote Message Congestion", "Congestion des messages de cotation", "A surge in quote updates disrupts displayed liquidity and raises realised volatility.", "Un afflux de mises à jour perturbe la liquidité affichée et augmente la volatilité réalisée.", 'Scenario: ', 'Scénario : ')],
    ["gpu-guidance-beat", lexicon("Semiconductor Guidance Upgrade", "Relèvement des prévisions dans les semi-conducteurs", "Higher accelerator revenue guidance supports demand for the sector basket.", "Le relèvement des prévisions de ventes d’accélérateurs soutient la demande pour le panier sectoriel.", 'Scenario: ', 'Scénario : ')],
    ["quant-desk-glitch", lexicon("Automated Quote Withdrawal", "Retrait de cotations automatisées", "A systematic quoting interruption reduces depth while the pricing discrepancy is resolved.", "Une interruption des cotations systématiques réduit la profondeur pendant la résolution d’un écart de prix.", 'Scenario: ', 'Scénario : ')],
    ["fintwit-crowded-long", lexicon("Crowded Long Deleveraging", "Désendettement des positions acheteuses concentrées", "Crowded long positions unwind into a narrow exit and pressure the affected basket.", "Des positions acheteuses concentrées se débouclent simultanément et pèsent sur le panier concerné.", 'Scenario: ', 'Scénario : ')],
    ["candle-wick", lexicon("Transient Upside Overshoot", "Dépassement haussier transitoire", "Aggressive buying lifts the first print before the price impulse fades.", "Des achats agressifs relèvent le premier prix coté avant que l’impulsion ne s’estompe.", 'Scenario: ', 'Scénario : ')],
    ["porcelain-spread", lexicon("Liquidity Provider Retreat", "Retrait d’un apporteur de liquidité", "A temporary withdrawal of market-making quotes reduces available depth.", "Le retrait temporaire des cotations d’un teneur de marché réduit la profondeur disponible.", 'Scenario: ', 'Scénario : ')],
    ["moss-index", lexicon("Gradual Index Accumulation", "Accumulation indicielle progressive", "Persistent basket demand supports a slow rise with only moderate volume growth.", "Une demande de paniers persistante soutient une hausse graduelle, avec une progression modérée des volumes.", 'Scenario: ', 'Scénario : ')],
    ["hourglass-flip", lexicon("Transient Volatility Expansion", "Expansion passagère de la volatilité", "A brief rise in quote dispersion increases volatility without lasting directional pressure.", "L’écart entre les cotations accroît brièvement la volatilité sans pression directionnelle durable.", 'Scenario: ', 'Scénario : ')],
    ["auction-drought", lexicon("Low Auction Participation", "Faible participation aux enchères", "A shortage of executable lots depresses volume and amplifies price variability.", "Le manque de lots exécutables réduit le volume et accentue les variations des prix.", 'Scenario: ', 'Scénario : ')],
    ["iron-doorman", lexicon("Rejected Buy Basket", "Panier acheteur rejeté", "A rejected basket order removes expected demand and the market reprices lower.", "Le rejet d’un ordre sur panier retire une demande attendue et les cours sont revus à la baisse.", 'Scenario: ', 'Scénario : ')],
    ["pigeon-rally", lexicon("Synchronous Basket Purchases", "Achats simultanés de paniers", "Several buy tickets arrive together, temporarily raising volume and prices.", "Plusieurs ordres d’achat arrivent ensemble, relevant temporairement les volumes et les cours.", 'Scenario: ', 'Scénario : ')],
    ["volcano-yawn", lexicon("Non-Directional Volatility Jump", "Saut de volatilité sans direction nette", "Price variability spikes without an immediate signed price impulse.", "La variabilité des cours bondit sans impulsion directionnelle immédiate.", 'Scenario: ', 'Scénario : ')],
    ["marble-ledger", lexicon("Displayed Depth Expansion", "Expansion de la profondeur affichée", "Liquidity providers double quoted size, moderating short-horizon volatility.", "Les apporteurs de liquidité doublent les quantités affichées et atténuent la volatilité à court terme.", 'Scenario: ', 'Scénario : ')],
    ["green-umbrella", lexicon("Supportive Bid Inflow", "Renfort des ordres d’achat", "A wave of bids cushions prices and supports positive drift.", "Un afflux d’ordres d’achat soutient les prix et entretient une dérive positive.", 'Scenario: ', 'Scénario : ')],
    ["slippery-tile", lexicon("Aggressive Market Sell Orders", "Ordres de vente agressifs au marché", "A clustered sequence of market sells generates a brief, high-volume decline.", "Des ordres vendeurs au marché rapprochés provoquent une brève baisse sur un volume élevé.", 'Scenario: ', 'Scénario : ')],
    ["closing-bell-echo", lexicon("Closing Indication Revision", "Révision de l’indication de clôture", "A corrected closing indication triggers a temporary increase in two-sided trading.", "La correction d’un prix de clôture indicatif provoque une hausse temporaire des échanges dans les deux sens.", 'Scenario: ', 'Scénario : ')],
    ["caravan-arrival", lexicon("Replenishment of Resting Orders", "Reconstitution des ordres en attente", "New limit orders replenish a recently depleted book and improve executable volume.", "De nouveaux ordres à cours limité reconstituent un carnet récemment vidé et améliorent le volume exécutable.", 'Scenario: ', 'Scénario : ')],
    ["tunnel-breath", lexicon("Displayed Order Cancellations", "Annulations des ordres affichés", "Concentrated cancellations abruptly reduce displayed size and increase variability.", "Des annulations concentrées réduisent brutalement les quantités affichées et accroissent la variabilité.", 'Scenario: ', 'Scénario : ')],
    ["velvet-bid", lexicon("Low-Impact Buy Program", "Programme d’achat à faible impact", "A gradual buy program lifts prices while keeping volatility subdued.", "Un programme d’achat progressif relève les cours tout en maintenant une faible volatilité.", 'Scenario: ', 'Scénario : ')],
    ["silver-sell", lexicon("Block Sell Discount", "Décote sur vente de bloc", "A sell basket crosses below the last trade and adds temporary downward pressure.", "Un panier vendeur se traite sous le dernier cours et ajoute une pression baissière temporaire.", 'Scenario: ', 'Scénario : ')],
    ["mirror-basket", lexicon("Offsetting Basket Crosses", "Croisements de paniers opposés", "Matched buy and sell baskets raise volume with no net directional impulse.", "Des paniers acheteurs et vendeurs appariés accroissent le volume sans impulsion directionnelle nette.", 'Scenario: ', 'Scénario : ')],
    ["orchard-print", lexicon("Reinvestment of Proceeds", "Réinvestissement des produits de cession", "Reinvestment orders strengthen demand and support positive post-shock drift.", "Les ordres de réinvestissement renforcent la demande et soutiennent la dérive positive après le choc.", 'Scenario: ', 'Scénario : ')],
    ["cracked-cog", lexicon("Auction Mechanism Interruption", "Interruption du mécanisme d’enchères", "An interrupted auction reopens lower, with reduced size and elevated volatility.", "Une enchère interrompue reprend à un niveau inférieur, avec des volumes réduits et une volatilité accrue.", 'Scenario: ', 'Scénario : ')],
    ["golden-window", lexicon("Temporary Quoting Incentive", "Incitation temporaire à coter", "A short-lived quoting incentive attracts depth on both sides and dampens volatility.", "Une incitation temporaire à coter renforce la profondeur des deux côtés et atténue la volatilité.", 'Scenario: ', 'Scénario : ')],
    ["reversal-owl", lexicon("Sell Imbalance With Recovery", "Déséquilibre vendeur suivi d’un rattrapage", "Initial sell pressure lowers the market before staged bid replenishment.", "La pression vendeuse initiale entraîne un recul avant une reconstitution progressive des achats.", 'Scenario: ', 'Scénario : ')],
    ["ember-auction", lexicon("Auction Gain With Fade", "Hausse d’enchère suivie d’un reflux", "An upside auction print is followed by adverse drift as demand normalises.", "Une enchère haussière est suivie d’une dérive négative lorsque la demande se normalise.", 'Scenario: ', 'Scénario : ')],
    ["lantern-out", lexicon("Low-Trade Quote Withdrawal", "Retrait de cotations avec peu de transactions", "Quote reductions increase volatility while the initial traded price barely moves.", "Le retrait des cotations accroît la volatilité alors que le premier prix traité bouge à peine.", 'Scenario: ', 'Scénario : ')],
    ["vault-thud", lexicon("Large Bid Cancellation", "Annulation d’un ordre acheteur important", "Cancellation of a leading bid exposes weaker depth and prompts a sharp repricing.", "L’annulation d’un gros ordre d’achat révèle un carnet moins profond et provoque un décrochage marqué.", 'Scenario: ', 'Scénario : ')],
    ["granite-buyer", lexicon("Best-Offer Sweep", "Absorption de la meilleure offre", "An aggressive buy order clears the best offer and lifts the prevailing price.", "Un ordre d’achat agressif absorbe la meilleure offre et relève le prix courant.", 'Scenario: ', 'Scénario : ')],
    ["broken-abacus", lexicon("Quote Increment Disruption", "Perturbation du pas de cotation", "Disrupted quote increments temporarily increase the variation of executed prices.", "La perturbation du pas de cotation accroît temporairement la variation des prix exécutés.", 'Scenario: ', 'Scénario : ')],
    ["cash-cushion", lexicon("Reserve-Funded Demand", "Demande financée sur réserves", "Reserve funding supports firmer bids and lowers volatility during the adjustment.", "Un financement sur réserves renforce les achats et abaisse la volatilité pendant l’ajustement.", 'Scenario: ', 'Scénario : ')],
    ["snail-auction", lexicon("Slower Auction Cadence", "Ralentissement du rythme des enchères", "A slower auction cadence reduces both activity and observed volatility.", "Un rythme d’enchères ralenti réduit à la fois l’activité et la volatilité observée.", 'Scenario: ', 'Scénario : ')],
    ["straw-futures", lexicon("Weak Commodity Auction", "Adjudication faible sur une matière première", "A small shortfall in auction demand leads to sustained selling pressure.", "Un léger déficit de demande aux enchères se traduit par une pression vendeuse persistante.", 'Scenario: ', 'Scénario : ')],
    ["forge-clearance", lexicon("Inventory Clearance Demand", "Demande sur déstockage", "Strong orders at an inventory clearance lift price and traded volume.", "Des ordres soutenus lors d’un déstockage relèvent les cours et les volumes échangés.", 'Scenario: ', 'Scénario : ')],
    ["last-lot", lexicon("Thin-Market Terminal Print", "Dernier échange sur un marché peu profond", "A discounted final lot pushes prices lower where few bids are displayed.", "Un dernier lot décoté entraîne un recul des cours dans un carnet pauvre en achats.", 'Scenario: ', 'Scénario : ')],
    ["ink-wave", lexicon("Market Data Display Disruption", "Perturbation de l’affichage des données de marché", "An interruption to displayed pricing unsettles quotes without persistent signed order flow.", "Une interruption de l’affichage des prix perturbe les cotations sans flux directionnel persistant.", 'Scenario: ', 'Scénario : ')],
    ["deep-chorus", lexicon("Multi-Level Liquidity Inflow", "Arrivée de liquidité sur plusieurs niveaux", "New quotes populate several price levels, increasing depth and lowering variability.", "De nouvelles cotations alimentent plusieurs niveaux de prix, ce qui épaissit le carnet et réduit la variabilité.", 'Scenario: ', 'Scénario : ')],
    ["ivory-reopen", lexicon("Buy-Side Reopening Imbalance", "Déséquilibre acheteur à la réouverture", "Unfilled buy orders accumulate before reopening and raise the first execution price.", "Des ordres d’achat non exécutés s’accumulent avant la reprise et relèvent le premier prix traité.", 'Scenario: ', 'Scénario : ')],
    ["night-seller", lexicon("After-Hours Supply Shock", "Choc d’offre hors séance", "Concentrated selling into a thin late session causes a temporary price decline.", "Des ventes concentrées en fin de séance peu liquide provoquent une baisse temporaire des cours.", 'Scenario: ', 'Scénario : ')],
  ]);
  function card(category, id, badge, title_en, title_fr, en, fr, effects) {
    if (effects.pulse) Object.freeze(effects.pulse);
    const fintwit = lexicon(title_en, title_fr, en, fr, 'Simulation: ', 'Simulation : ');
    const neutral = institutional.get(id);
    if (!neutral) throw new Error('Missing institutional event copy: ' + id);
    return Object.freeze({ id, category, badge, ...fintwit, fintwit,
      institutional: neutral, effects: Object.freeze(effects) });
  }
  const p = (...args) => card('persistent', ...args);
  // All shocks are signed log returns. Duration includes the impact bar; decay
  // is the retained fraction per subsequent bar. Multipliers are dimensionless.
  const o = (id, badge, en, fr, enLine, frLine, jump, volMult, volumeMult, driftAdd, duration, decay) =>
    card('one_off', id, badge, en, fr, enLine, frLine, { jump, volMult, volumeMult, driftAdd, duration, decay });
  const EVENTS = Object.freeze([
    // Room-long effects. feeBps is additive; ddTighten is a fraction
    // of NAV; momentumAdd is additive. Pulse period is measured in bars.
    p("persistent-inflation", "DRIFT", "Persistent Inflation", "Inflation persistante", "Sticky prices lift nominal drift and raise trading costs.", "Des prix tenaces soutiennent la dérive nominale et renchérissent les transactions.", {driftAdd:.0004,volMult:1.35,feeBps:8}),
    p("deflationary-spiral", "DRIFT", "Deflationary Spiral", "Spirale déflationniste", "Falling prices grind lower, punctuated by countertrend relief rallies.", "La baisse des prix se prolonge, entrecoupée de rebonds techniques.", {driftAdd:-.0005,pulse:{every:22,jump:.022,volumeMult:1.25}}),
    p("tariff-presidency", "PULSE", "Tariff Presidency", "Présidence tarifaire", "A fictional administration alternates tariff threats and withdrawals.", "Une administration fictive alterne menaces tarifaires et retraits.", {pulse:{every:25,jump:.045,volumeMult:1.7,alternate:true}}),
    p("geopolitical-shock", "SHOCK", "Global Geopolitical Shock", "Choc géopolitique mondial", "A fictional crisis reverses the underlying drift as markets gap wider.", "Une crise fictive inverse la dérive de fond et creuse les écarts de cotation.", {driftScale:-1,volMult:1.8,feeBps:12}),
    p("nuclear-winter", "RISK", "Nuclear Winter (Fiction)", "Hiver nucléaire (fiction)", "An explicitly fictional endgame scenario brings severe volatility and tighter risk limits.", "Un scénario de fin de partie explicitement fictif combine forte volatilité et limites de risque resserrées.", {volMult:2.4,ddTighten:.03,scoreMult:1.5}),
    p("fed-qt", "DEPTH", "Fed QT", "Resserrement quantitatif de la Fed", "A hypothetical balance-sheet runoff cuts market volume in half.", "Une réduction hypothétique du bilan divise par deux le volume de marché.", {volumeMult:.5}),
    p("zirp-bubble", "PULSE", "ZIRP Bubble", "Bulle des taux zéro", "Zero rates lift the tape until recurring air pockets interrupt the rally.", "Les taux zéro soutiennent les cours, mais des trous d’air récurrents interrompent la hausse.", {driftAdd:.0007,pulse:{every:51,jump:-.08,volumeMult:1.6}}),
    p("ai-capex-supercycle", "TREND", "AI Capex Supercycle", "Supercycle des investissements IA", "A fictional wave of compute spending amplifies momentum and auction volumes.", "Une vague fictive d’investissements dans le calcul renforce la tendance et gonfle les volumes aux enchères.", {momentumAdd:.16,pulse:{every:18,jump:.009,volumeMult:1.85}}),
    p("stagflation-grind", "FEES", "Stagflation Grind", "Enlisement stagflationniste", "The baseline drift vanishes while inflation keeps volatility and turnover costs high.", "La dérive de fond disparaît tandis que l’inflation entretient la volatilité et les coûts de transaction.", {driftScale:0,volMult:1.5,feeBps:10}),
    p("hft-dominance", "TREND", "HFT Dominance", "Domination du trading haute fréquence", "Fictional fast desks fade short moves, turning the tape into a whipsaw.", "Des desks fictifs jouent les mouvements courts à contresens et multiplient les faux départs.", {momentumAdd:-.2,volMult:1.2}),
    p('sleeping-desk','VOL','Sleeping Desk','Desk assoupi','The floor snores; neither bids nor prices move much.','Le parquet ronfle : ni les offres ni les cours ne bougent beaucoup.',{volMult:.6,volumeMult:.7}),
    p('echo-auction','PULSE','Echo Auction','Enchère à écho','Alternating auctions kick the tape in opposite directions.','Les enchères successives poussent les cours dans des directions opposées.',{pulse:{every:17,jump:.014,volumeMult:1.7,alternate:true}}),
    p('quarter-close','PULSE','Quarter-Close Loop','Boucle de fin de trimestre','A clockwork basket buy repeats as if every day were quarter end.','Un panier d’achats se déclenche comme si le trimestre se terminait chaque jour.',{pulse:{every:24,jump:.012,volumeMult:1.5}}),
    p('coupon-leak','PULSE','Coupon Drain','Fuite de coupons','A mechanical seller returns with every toll of the bell.','Un vendeur mécanique revient à chaque coup de cloche.',{pulse:{every:20,jump:-.012,volumeMult:1.45},volumeMult:.85}),
    p('paper-crown','SCORE','Paper Crown','Couronne de papier','The tournament judge awards a narrow scoring bonus.','Le jury du tournoi accorde un léger bonus de score.',{scoreMult:1.1}),
    p('audit-ink','SCORE','Audit Ink','Encre d’audit','The judge marks every score down in purple ink.','Le juge révise tous les scores à la baisse à l’encre violette.',{scoreMult:.94}),
    p('stuck-elevator','DRIFT','Stuck Elevator','Ascenseur bloqué','Price discovery stalls between two floors.','La formation des prix se bloque entre deux étages.',{driftScale:.28,volMult:.95}),
    p('coal-futures','DRIFT','Coal Futures','Contrats sur charbon','Foundries bid with more conviction than usual.','Les fonderies achètent avec plus de conviction que d’habitude.',{driftScale:1.65,volumeMult:1.25}),
    p('frost-broker','FEES','Frost Broker','Courtier de givre','Ice coats the order book and pushes ticket fees up.','Le givre gagne le carnet et renchérit les ordres.',{volumeMult:.64,feeBps:4,volMult:1.12}),
    p('glass-bull','TREND','Glass Bull','Taureau de verre','A delicate bull carries prices higher on light volume.','Un taureau fragile porte les cours à la hausse sur de faibles volumes.',{driftAdd:.0011,volumeMult:.57,volMult:1.2}),
    o("property-credit-break", "SHOCK", "Property Credit Break", "Rupture du crédit immobilier", "In an Evergrande-inspired scenario, a fictional developer misses a debt payment.", "Dans un scénario inspiré d’Evergrande, un promoteur fictif manque un paiement de dette.", -.027,1.52,1.55,-.00042,8,.75),
    o("duration-bank-run", "SHOCK", "Duration Bank Run", "Ruée bancaire liée à la duration", "An SVB-inspired scenario sees a fictional bank sell bonds to meet withdrawals.", "Dans un scénario inspiré de SVB, une banque fictive vend des obligations pour honorer les retraits.", -.029,1.66,1.71,-.00039,8,.77),
    o("boj-ycc-pivot", "SHOCK", "BoJ YCC Pivot", "Virage de la BoJ sur la courbe des taux", "A hypothetical Bank of Japan widens its yield-curve control band; duration sells off.", "La Banque du Japon élargit hypothétiquement sa bande de contrôle des taux ; les obligations longues reculent.", -.015,1.55,1.43,-.00017,6,.71),
    o("sovereign-default", "SHOCK", "Sovereign Default", "Défaut souverain", "The fictional Republic of Serein misses a coupon and its bonds reprice.", "La république fictive de Serein manque un coupon et le prix de ses obligations décroche.", -.038,1.88,1.65,-.00062,12,.84),
    o("emergency-rate-hike", "SHOCK", "Emergency Rate Hike", "Hausse d’urgence des taux", "The fictional central bank hikes between meetings and the basket sells off.", "La banque centrale fictive relève ses taux entre deux réunions et le panier décroche.", -.023,1.52,1.61,-.00029,7,.75),
    o("exchange-wallet-breach", "SHOCK", "Exchange Wallet Breach", "Incident sur les portefeuilles d’une bourse", "Fictional crypto exchange Obsidian Vault pauses withdrawals after a wallet breach.", "La plateforme crypto fictive Obsidian Vault suspend les retraits après une compromission de portefeuille.", -.035,1.82,.48,-.00044,11,.83),
    o("gox-style-unlock", "SHOCK", "Mt Gox-Inspired Unlock", "Déblocage inspiré de Mt Gox", "In a Mt Gox-inspired replay, a hypothetical creditor distribution prompts selling.", "Dans un scénario inspiré de Mt Gox, une distribution hypothétique aux créanciers déclenche des ventes.", -.022,1.43,1.75,-.00018,8,.78),
    o("stablecoin-depeg", "SHOCK", "Stablecoin Depeg", "Décrochage d’un stablecoin", "Fictional stablecoin DUSD falls below its dollar peg and bids pull back.", "Le stablecoin fictif DUSD décroche de son ancrage au dollar et les acheteurs se retirent.", -.031,1.79,.45,-.00046,12,.85),
    o("contrarian-tv-pick", "RALLY", "Contrarian TV Indicator", "Indicateur télé contrarien", "A fictional loud market host calls the top, then the short book squeezes.", "Un animateur boursier fictif annonce le sommet, puis les vendeurs à découvert doivent se racheter.", .017,1.37,1.61,.00015,5,.65),
    o("fed-hot-mic", "VOL", "Fictional Fed Hot Mic", "Micro ouvert à la Fed (fiction)", "In a fictional open-mic moment, a remark about snacks is mistaken for policy guidance.", "Dans cette fiction, un micro resté ouvert transforme une remarque sur le goûter en signal monétaire.", .002,1.61,1.36,-.00009,4,.63),
    o("shiba-ticker", "RALLY", "Shiba Ticker Frenzy", "Folie du ticker Shiba", "A fictional shiba mascot trends and the paper meme basket rallies.", "Une mascotte shiba fictive devient virale et le panier de mèmes s’apprécie sur le papier.", .029,1.59,1.83,-.00031,7,.72),
    o("treasury-auction-tail", "SHOCK", "Treasury Auction Tail", "Adjudication souveraine décevante", "A hypothetical bond auction clears at a yield above the pre-auction quote.", "Une adjudication obligataire hypothétique ressort à un rendement supérieur à la cotation préalable.", -.013,1.31,1.37,-.00026,6,.72),
    o("short-vol-unwind", "SHOCK", "Short-Vol Unwind", "Débouclage vendeur de volatilité", "A fictional volatility fund cuts short exposure and implied volatility jumps.", "Un fonds fictif réduit ses ventes de volatilité et la volatilité implicite bondit.", -.014,1.89,1.91,-.00012,8,.76),
    o("yen-carry-unwind", "SHOCK", "Yen Carry Unwind", "Débouclage du carry en yen", "In a hypothetical risk-off move, traders buy back their yen funding.", "Dans un scénario hypothétique d’aversion au risque, les opérateurs rachètent leurs financements en yen.", -.024,1.73,1.69,-.00034,9,.8),
    o("swap-line-surprise", "RALLY", "Swap Line Surprise", "Ligne de swap surprise", "Two fictional central banks open a swap line and funding pressure eases.", "Deux banques centrales fictives ouvrent une ligne de swap et desserrent la pression sur le financement.", .019,1.16,1.44,.00021,8,.77),
    o("reverse-repo-drop", "DEPTH", "Reverse Repo Drop", "Baisse des prises en pension inversées", "A hypothetical reverse-repo drain sends more orders into the book.", "Un reflux hypothétique des prises en pension inversées ramène davantage d’ordres au carnet.", .002,.86,1.63,.00007,8,.76),
    o("miner-treasury-sale", "SHOCK", "Miner Treasury Sale", "Vente des réserves d’un mineur", "A fictional crypto miner sells reserve coins to pay an energy bill.", "Un mineur crypto fictif vend des pièces en réserve pour payer sa facture d’électricité.", -.017,1.31,1.42,-.00017,7,.74),
    o("perp-funding-squeeze", "RALLY", "Perp Funding Squeeze", "Rachats forcés sur les perpétuels", "A hypothetical funding swing prompts a rush to close crypto shorts.", "Un basculement hypothétique du taux de financement pousse les vendeurs de perpétuels crypto à se racheter.", .027,1.54,1.71,.00012,5,.67),
    o("oracle-staleness", "DEPTH", "Stale Oracle", "Oracle périmé", "A fictional reference feed stops refreshing and market makers reduce quoted size.", "Un flux de référence fictif cesse de se rafraîchir et les teneurs réduisent la taille affichée.", -.003,1.42,.51,0,9,.82),
    o("bridge-pause", "DEPTH", "Bridge Pause", "Pause d’un pont interchaînes", "A fictional cross-chain bridge pauses transfers and order-book depth dries up.", "Un pont interchaînes fictif suspend les transferts et la profondeur du carnet s’assèche.", -.007,1.49,.43,-.00011,10,.83),
    o("batch-auction-reopen", "VOL", "Batch Auction Reopen", "Réouverture par enchère groupée", "A fictional venue aggregates crossed quotes into one volatile reopening print.", "Une plateforme fictive rapproche les ordres dans une enchère de réouverture volatile.", .005,1.65,1.58,0,5,.69),
    o("quote-stuffing-storm", "VOL", "Quote Traffic Storm", "Tempête de messages de cotation", "A hypothetical burst of updates overwhelms the game’s quote display.", "Une rafale hypothétique de mises à jour sature l’affichage des cotations du jeu.", .001,1.71,.67,0,6,.73),
    o("gpu-guidance-beat", "RALLY", "GPU Guidance Beat", "Prévisions relevées pour les GPU", "Fictional chip maker Firglass raises its accelerator revenue outlook.", "Firglass, fabricant de puces fictif, relève ses prévisions de ventes d’accélérateurs.", .022,1.33,1.72,.00021,7,.74),
    o("quant-desk-glitch", "VOL", "Quant Desk Glitch", "Incident sur un desk quantitatif", "A fictional systematic desk discovers its demo quotes were keyed to the wrong symbol.", "Un desk systématique fictif découvre que ses cotations de démonstration utilisaient le mauvais symbole.", -.003,1.49,.74,0,5,.68),
    o("fintwit-crowded-long", "SHOCK", "FinTwit Crowded Long", "Achat surpeuplé sur FinTwit", "A fictional FinTwit poll crowns a favorite, then late longs head for the same exit.", "Un sondage FinTwit fictif désigne un favori, puis les derniers acheteurs se ruent vers la sortie.", -.021,1.46,1.61,-.00022,7,.73),
    o("candle-wick", "RALLY", "Candle Wick", "Mèche de bougie", "A giant green wick draws bids before the excitement fades.", "Une grande mèche verte attire les acheteurs avant que l’élan retombe.", .028,1.45,1.54,-.00072,10,.82),
    o("porcelain-spread", "DEPTH", "Porcelain Spread", "Fourchette de porcelaine", "The porcelain market maker steps aside for a few bars.", "Le teneur de marché de porcelaine s’efface pendant quelques barres.", -.004,1.31,.44,0,9,.84),
    o("moss-index", "RALLY", "Moss Index", "Indice de mousse", "A slow index basket grows one conspicuously green leaf.", "Un panier indiciel jusque-là discret pousse une feuille très verte.", .008,.96,1.15,.00048,12,.86),
    o("hourglass-flip", "VOL", "Hourglass Flip", "Sablier retourné", "Flipping the dungeon’s hourglass shakes quotes for a while.", "Retourner le sablier du donjon secoue les cotations pendant un moment.", -.003,1.61,1.11,0,8,.8),
    o("auction-drought", "DEPTH", "Auction Drought", "Sécheresse aux enchères", "Only a handful of lots appear at the dungeon auction.", "Seule une poignée de lots arrive aux enchères du donjon.", 0,1.29,.34,0,13,.89),
    o("iron-doorman", "SHOCK", "Iron Doorman", "Portier de fer", "The iron doorman rejects a buy basket and the tape dips.", "Le portier de fer refuse un panier d’achats et les cours fléchissent.", -.012,1.2,.71,-.0002,6,.68),
    o("pigeon-rally", "RALLY", "Pigeon Rally", "Rallye des pigeons", "Messenger pigeons deliver identical buy tickets in the same bar.", "Des pigeons voyageurs livrent des ordres d’achat identiques sur la même barre.", .014,1.31,1.41,.00014,4,.64),
    o("volcano-yawn", "VOL", "Volcano Yawn", "Bâillement du volcan", "The dormant volatility vent wakes up without choosing a side.", "L’évent de volatilité se réveille sans donner de direction au marché.", 0,1.87,1.25,0,8,.79),
    o("marble-ledger", "DEPTH", "Marble Ledger", "Grand livre de marbre", "The market makers open a larger ledger and double the displayed depth.", "Les teneurs ouvrent un grand livre et doublent la profondeur affichée.", .002,.92,2.0,0,8,.8),
    o("green-umbrella", "RALLY", "Green Umbrella", "Parapluie vert", "Fresh bids shelter the tape from an otherwise soggy session.", "De nouveaux acheteurs mettent les cours à l’abri d’une séance maussade.", .011,.86,1.42,.00025,8,.78),
    o("slippery-tile", "SHOCK", "Slippery Tile", "Dalle glissante", "A wave of sell tickets skids across the trading floor.", "Une vague d’ordres vendeurs dérape sur le parquet.", -.017,1.35,1.27,0,4,.62),
    o("closing-bell-echo", "VOL", "Closing Bell Echo", "Écho de clôture", "A false close brings one extra burst of two-way quoting.", "Une fausse clôture provoque une salve de cotations des deux côtés.", .003,1.48,1.47,0,5,.68),
    o("caravan-arrival", "DEPTH", "Caravan Arrival", "Arrivée de la caravane", "A caravan brings new quotes just as the old book looked empty.", "Une caravane apporte de nouvelles cotations au moment où le carnet semblait désert.", .005,.96,1.93,0,9,.8),
    o("tunnel-breath", "DEPTH", "Tunnel Breath", "Souffle du tunnel", "Most displayed orders vanish into a side tunnel.", "La plupart des ordres affichés disparaissent dans une galerie latérale.", -.006,1.42,.39,0,11,.86),
    o("velvet-bid", "RALLY", "Velvet Bid", "Offre de velours", "A patient buyer pushes through the offer with barely a ripple.", "Un acheteur patient franchit la meilleure offre sans grande secousse.", .009,.72,1.23,.00024,7,.73),
    o("silver-sell", "SHOCK", "Silver Sell", "Vente d’argent", "A ceremonial silver basket crosses the floor below its last trade.", "Un panier d’argent cérémoniel se traite sous son dernier cours.", -.013,1.05,1.18,-.0002,7,.73),
    o("mirror-basket", "VOL", "Mirror Basket", "Panier miroir", "Matching buy and sell baskets make volume jump without clear direction.", "Deux paniers opposés gonflent le volume sans donner de direction nette.", 0,1.15,2.08,0,7,.76),
    o("orchard-print", "RALLY", "Orchard Rally", "Rallye du verger", "The orchard guild rolls profitable paper bids into new orders.", "La guilde du verger réinvestit ses gains fictifs dans de nouveaux achats.", .016,1.06,1.24,.00027,7,.74),
    o("cracked-cog", "SHOCK", "Cracked Cog", "Engrenage fêlé", "A auction cog jams and bids reopen a notch lower.", "Un rouage des enchères se bloque et les acheteurs reviennent un cran plus bas.", -.01,1.48,.61,-.00008,8,.78),
    o("golden-window", "DEPTH", "Golden Window", "Fenêtre dorée", "A brief quote subsidy draws both sides into the book.", "Une subvention fictive attire brièvement acheteurs et vendeurs dans le carnet.", .001,.82,1.85,0,10,.84),
    o("reversal-owl", "SHOCK", "Reversal Owl", "Hibou du retournement", "The owl sells the first print, then drip-feeds bids into the book.", "Le hibou vend dès la première transaction puis revient à l’achat au compte-gouttes.", -.015,1.18,1.29,.0006,9,.81),
    o("ember-auction", "RALLY", "Ember Auction", "Enchère sur les braises", "One hot auction lifts prices, but momentum cools quickly.", "Une enchère brûlante soulève les cours, mais l’élan refroidit vite.", .022,1.31,1.56,-.00042,6,.71),
    o("lantern-out", "DEPTH", "Lantern Out", "Lanterne éteinte", "A trading lantern goes dark and quotes retreat without a big print.", "Une lanterne s’éteint et les cotations se retirent sans grosse transaction.", -.001,1.35,.43,0,9,.83),
    o("vault-thud", "SHOCK", "Vault Thud", "Choc du coffre", "The fictional vault shuts and the heaviest bid disappears.", "Le coffre fictif se referme et le plus gros ordre d’achat disparaît.", -.024,1.49,.62,-.00024,7,.78),
    o("granite-buyer", "RALLY", "Granite Buyer", "Acheteur de granit", "A granite statue takes every offer on the first row of the game book.", "Une statue de granit absorbe toutes les offres au premier niveau du carnet.", .018,1.17,1.31,.00019,8,.77),
    o("broken-abacus", "VOL", "Broken Abacus", "Boulier cassé", "One broken abacus scatters the quote increments across the floor.", "Un boulier cassé disperse les pas de cotation sur le parquet.", .004,1.81,.95,0,6,.73),
    o("cash-cushion", "DEPTH", "Cash Cushion", "Coussin de liquidités", "The paper treasury opens a reserve window and bids thicken.", "Le trésor de papier ouvre un guichet de réserve et les achats se densifient.", .005,.78,1.67,0,8,.77),
    o("snail-auction", "VOL", "Snail Auction", "Enchère des escargots", "The snails insist on slow bidding and the tape goes still.", "Les escargots imposent des enchères lentes et les cours se figent.", 0,.55,.72,0,12,.88),
    o("straw-futures", "SHOCK", "Straw Futures", "Contrats sur paille", "The straw market loses a small auction and drifts downward.", "Le marché de la paille manque une petite enchère et glisse ensuite.", -.008,1.11,.96,-.0005,12,.86),
    o("forge-clearance", "RALLY", "Forge Clearance", "Déstockage à la forge", "Buyers queue for the forge’s fictional surplus ingots.", "Les acheteurs font la queue pour les lingots fictifs dont la forge se sépare.", .012,1.22,1.82,.0001,6,.72),
    o("last-lot", "SHOCK", "Last Lot", "Dernier lot", "The last lot goes cheaply, pulling the tape down in sparse quotes.", "Le dernier lot part à bas prix et entraîne les cours dans un carnet clairsemé.", -.016,1.17,.54,-.00011,5,.66),
    o("ink-wave", "VOL", "Ink Wave", "Vague d’encre", "A spill makes the ticker flicker without directing the book.", "Une flaque d’encre fait vaciller le ruban sans orienter le marché.", -.002,1.63,.88,0,7,.78),
    o("deep-chorus", "DEPTH", "Deep Chorus", "Chœur des profondeurs", "The book gains another row each time the choir changes note.", "Le carnet gagne une ligne à chaque fois que le chœur change de note.", .002,.89,2.22,0,8,.79),
    o("ivory-reopen", "RALLY", "Ivory Reopen", "Réouverture ivoire", "The fictional ivory gate reopens to a small rush of basket bids.", "La porte d’ivoire fictive rouvre sur une petite ruée d’ordres d’achat.", .014,1.27,1.63,.00023,8,.79),
    o("night-seller", "SHOCK", "Night Seller", "Vendeur de nuit", "An anonymous game dealer sells into the quiet end of the session.", "Un teneur de marché anonyme du jeu vend à la fin d’une séance calme.", -.019,1.36,.6,-.00027,9,.83),
  ]);
  if (institutional.size !== EVENTS.length) throw new Error('Institutional event copy count mismatch');
  const byId = new Map(EVENTS.map(event => [event.id, event]));
  function copy(event, mode) {
    if (mode !== 'institutional' && mode !== 'fintwit') throw new TypeError('Unknown event copy mode');
    const card = byId.get(typeof event === 'string' ? event : event && event.id);
    if (!card) throw new TypeError('Unknown event');
    return card[mode];
  }
  return Object.freeze({ EVENTS, copy });
});

;
(function(root){
'use strict';
const common=typeof module!=='undefined'&&module.exports;
const BARS_PER_YEAR=252,WARMUP=201,DAY=86400000,STORY_FLOORS=10,VERSION='G3';
const ids=['bull','crash','range','rug'];
const names=['Retail Sandbox','Prop Desk Trial','Liquidity Crunch','Risk Manager’s Axe','The 4-Room Boss','Funding Squeeze','Flash Crash Gauntlet','Choppy Purgatory','Execution Hell','Jane Street Final Boss'];
const frNames=['Bac à sable retail','Épreuve du prop desk','Crise de liquidité','Couperet du risque','Boss des quatre salles','Tension sur le funding','Épreuve du krach éclair','Purgatoire du range','Enfer de l’exécution','Boss final Jane Street'];
const regimes=[1,1,1,2,2,2,3,3,4,4],sleev=[1,1,1,2,2,2,3,3,3,4];
const symbols=['EQ','RATES','GOLD','CRYPTO'];
const specifications=[
 [100,.010,.06,40e9,.35],
 [100,.005,.02,65e9,-.24],
 [150,.008,.03,20e9,.13],
 [250,.020,.12,10e9,.28]
];
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const lerp=(a,b,t)=>a+(b-a)*t;
const int=(x,lo,hi)=>Number.isInteger(x)&&x>=lo&&x<=hi;
function fetchEvents(){
 const data=common?require('../data/market-events.cjs'):root.RogueMarketEvents;
 return Array.isArray(data.EVENTS)?data.EVENTS:Object.values(data.EVENTS);
}
function getEvent(id){return fetchEvents().find(e=>e.id===id)??null;}
function hash(text){
 let h=2166136261;
 for(const c of String(text))h=Math.imul(h^c.charCodeAt(0),16777619)>>>0;
 return h;
}
function deck(seed,category){
 const list=fetchEvents().filter(e=>e.category===category).map(e=>e.id);
 let h=hash(VERSION+':'+seed+':'+category);
 for(let i=list.length-1;i>0;i--){
  h=(Math.imul(h,1664525)+1013904223)>>>0;
  const j=h%(i+1);[list[i],list[j]]=[list[j],list[i]];
 }
 return Object.freeze(list);
}
function shockFor(seed,level){return deck(seed,'one_off')[level-1]??null;}
function lookupActive(ids){
 if(!Array.isArray(ids)||ids.length>3||new Set(ids).size!==ids.length)throw Error('At most three distinct market modifiers.');
 return ids.map(id=>{const e=getEvent(id);if(e?.category!=='persistent')throw Error('Unknown persistent market modifier.');return e.effects;});
}
function floor(level,{ironman=false,active=[]}={}){
 if(!int(level,1,STORY_FLOORS))return null;
 const x=(level-1)/(STORY_FLOORS-1),ev=ironman?[]:lookupActive(active);
 const add=key=>ev.reduce((sum,e)=>sum+(e[key]??0),0),
  mul=key=>ev.reduce((v,e)=>v*(e[key]??1),1);
 const assets=Object.freeze(symbols.slice(0,sleev[level-1])),roomCount=regimes[level-1];
 const commissionBps=clamp(lerp(3,10,x)+add('feeBps'),0,50);
 const baseLimit=lerp(.20,.060,x),limit=clamp(baseLimit-add('ddTighten'),.028,.24);
 const hurdle=Object.freeze({netAbove:0,maxDD:limit,score:Math.round(lerp(35,190,x))});
 return Object.freeze({version:VERSION,level,name:names[level-1],fr:frNames[level-1],ironman,
  aum:lerp(25000,300e6,x),commissionBps,bps:commissionBps,baseCommissionBps:lerp(3,10,x),
  annualBorrowBps:lerp(200,600,x),impactCoefficient:1,baseLimit,
  scoreMultiplier:clamp(mul('scoreMult'),.25,4),assets,sleeves:assets.length,
  roomCount,ticks:roomCount*BARS_PER_YEAR,limit,barsPerYear:BARS_PER_YEAR,hurdle});
}
function shockTick(level,seed,shock){
 const f=floor(level);
 if(!f||!shock)return null;
 const x=hash(VERSION+':shock:'+seed+':'+level+':'+shock)/4294967296;
 // One global 1-based chart tick, strictly inside the playable tape.
 return 1+Math.floor(f.ticks*(.20+.57*x));
}
function markets(level,seed,attempt=0,{ironman=false,active=[],shock=undefined}={}){
 const p=floor(level,{ironman,active});
 if(!p||!int(seed,0,0xffffffff)||!int(attempt,0,0xffffffff))throw Error('Bad G3 seed, floor or attempt.');
 const selected=ironman?null:shock===undefined?shockFor(seed,level):shock;
 const shockDef=selected?getEvent(selected):null;
 if(selected&&shockDef?.category!=='one_off')throw Error('Unknown one-off market event.');
 const fired=shockDef?shockTick(level,seed,selected):null,off=shockDef?.effects;
 const ev=ironman?[]:lookupActive(active),x=(level-1)/9;
 const stack=(key,identity,fold)=>ev.reduce((v,e)=>fold(v,e[key]??identity),identity);
 const size=stack('volMult',1,(a,b)=>a*b),dollars=stack('volumeMult',1,(a,b)=>a*b);
 const driftScale=stack('driftScale',1,(a,b)=>a*b),driftAdd=stack('driftAdd',0,(a,b)=>a+b);
 const momentum=clamp(.19+stack('momentumAdd',0,(a,b)=>a+b),-.4,.65);
 let r=hash(VERSION+':baseline:'+seed+':'+level+':'+attempt);
 const uniform=()=>{r=(Math.imul(r,1664525)+1013904223)>>>0;return(r+.5)/4294967296;};
 const normal=()=>clamp(Math.sqrt(-2*Math.log(uniform()))*Math.cos(2*Math.PI*uniform()),-3.5,3.5);
 const states=p.assets.map((_,i)=>({close:specifications[i][0],var:specifications[i][1]**2,shock:0,priorReturn:0}));
 const history=Object.fromEntries(p.assets.map(a=>[a,[]]));
 let stress=0;
 for(let i=0;i<WARMUP+p.ticks;i++){
  const t=i-WARMUP+1;
  if(stress===0&&uniform()<lerp(.004,.012,x))stress=4+Math.floor(12*uniform());
  const crisis=stress>0;if(crisis)stress--;
  const shared=normal(),age=fired===null?-1:t-fired;
  const live=age>=0&&age<(off.duration??1),tail=live?(off.decay??1)**age:0;
  let jump=age===0?(off.jump??0):0,pulse=1;
  if(t>0)for(const e of ev){
   if(e.pulse&&t%e.pulse.every===0){
    jump+=e.pulse.jump*(e.pulse.alternate&&((t/e.pulse.every)%2===0)?-1:1);
    pulse*=e.pulse.volumeMult??1;
   }
  }
  for(let j=0;j<p.assets.length;j++){
   const symbol=p.assets[j],q=states[j],[,unitVol,premium,adv,corr]=specifications[j];
   q.var=.08*unitVol**2+.09*q.shock**2+.83*q.var;
   const stressVol=crisis?1.32:1;
   const sigma=clamp(Math.sqrt(q.var)*lerp(.86,1.14,x)*stressVol*size*(1+tail*((off?.volMult??1)-1)),.001,.09);
   const beta=crisis?.78:corr;
   const epsilon=sigma*(beta*shared+Math.sqrt(1-beta**2)*normal());
   q.shock=epsilon/Math.max(.35,stressVol*size);
   // Annualized 4% positive risk-free proxy plus per-asset premia, on risky
   // prices only. Cash ledger remains flat; no guaranteed player yield.
   const carry=(.04+premium)/BARS_PER_YEAR;
   const drift=carry*driftScale+driftAdd+tail*(off?.driftAdd??0)+(crisis?-.00035:0);
   const move=clamp(drift+epsilon+momentum*clamp(q.priorReturn,-.04,.04)+jump,-.24,.24);
   const gap=clamp(.14*epsilon+jump*.55,-.16,.16);
   const open=q.close*Math.exp(gap),close=q.close*Math.exp(move);
   const width=.25*sigma*Math.abs(normal());
   const volFactor=clamp(dollars*pulse*(crisis?.52:1)*(1+tail*((off?.volumeMult??1)-1)),.045,5);
   const volume=adv*(.82+.36*uniform())*volFactor/close;
   history[symbol].push(Object.freeze({time:Date.UTC(2020,0,1)+i*DAY,open,high:Math.max(open,close)*Math.exp(width),
    low:Math.min(open,close)*Math.exp(-width),close,volume}));
   q.close=close;q.priorReturn=move;
  }
 }
 const rooms=Array.from({length:p.roomCount},(_,i)=>{
  const offset=i*BARS_PER_YEAR;
  const tapes=Object.fromEntries(p.assets.map(a=>[a,Object.freeze(history[a].slice(offset,offset+WARMUP+BARS_PER_YEAR))]));
  return Object.freeze({id:ids[i],warmup:WARMUP,ticks:BARS_PER_YEAR,tapes:Object.freeze(tapes)});
 });
 const event=shockDef?Object.freeze({id:shockDef.id,tick:fired,category:'one_off'}):null;
 return Object.freeze({version:VERSION,barsPerYear:BARS_PER_YEAR,symbols:p.assets,rooms:Object.freeze(rooms),event,events:Object.freeze(event?[event]:[])});
}
function scoreFor(profile,player,rivals=[]){
 const Score=common?require('./alpha-score.cjs'):root.RogueAlphaScore;
 const risk={mode:profile.assets.length>=3?'multi':'single',barsPerYear:profile.barsPerYear};
 const count=player.equity.length;
 const aligned=rivals.map(r=>Array.from({length:count},(_,i)=>r.equity[Math.min(i,r.equity.length-1)]));
 const m=Score.evaluate(player,aligned,risk);
 const beaten=rivals.filter(r=>Math.round(r.net*10000)<Math.round(player.net*10000)).length;
 const exact={...m,dd:Math.max(m.dd,player.maxDDByBar?.at(-1)??0),beaten,liquidated:m.liquidated||!!player.liquidationTick};
 return {...exact,...Score.score(exact,risk)};
}
function verdict(profile,{player,rivals=[]}={}){
 if(!profile?.hurdle||!player)return {cleared:false};
 const h=profile.hurdle;
 const supplied=player.stats??player;
 const stats=supplied.score===undefined&&Array.isArray(player.equity)?scoreFor(profile,player,rivals):supplied;
 const rawScore=stats.score, score=Number.isFinite(rawScore)?Math.min(Number.MAX_SAFE_INTEGER,Math.round(rawScore*profile.scoreMultiplier)):null;
 const sharpe=stats.sharpe,profitFactor=stats.profitFactor??stats.pf;
 const net=player.net,maxDD=player.maxDD,ticks=player.completedTicks??player.ticks;
 const checks={net:Number.isFinite(net)&&net>h.netAbove,
  maxDD:Number.isFinite(maxDD)&&maxDD>=0&&maxDD<h.maxDD,score:score!==null&&score>=h.score};
 const cleared=ticks===profile.ticks&&!player.liquidated&&!player.insolvent&&player.liquidationTick==null&&player.completed!==false&&Object.values(checks).every(Boolean);
 return {cleared,checks,rawScore,score,sharpe:Number.isFinite(sharpe)?sharpe:null,profitFactor,
  calmar:Number.isFinite(net)&&Number.isFinite(maxDD)?net/Math.max(.0001,maxDD):null};
}
const api=Object.freeze({VERSION,STORY_FLOORS,BARS_PER_YEAR,get FLOORS(){return Object.freeze(names.map((_,i)=>floor(i+1)));},
 get EVENTS(){return Object.freeze(fetchEvents().slice());},floor,markets,verdict,scoreFor,deck,getEvent,shockFor,shockTick,hash});
if(common)module.exports=api;else root.RogueG3=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const common=typeof module!=='undefined'&&module.exports;
const G=common?require('./g3.cjs'):root.RogueG3;
const KEY='alpha-dungeon.gauntlet.g3.v1',IRONMAN_KEY='alpha-dungeon.gauntlet.g3.ironman.v1',MAX_FLOOR=10,LIVES=3;
const int=(x,lo,hi)=>Number.isInteger(x)&&x>=lo&&x<=hi;
function initial(seed,generation=0,receipt=null){
 return {v:1,seed,generation,selected:1,clears:0,picked:[],lives:LIVES,attempts:{},spent:[],receipt};
}
function offersFor(seed,level,picked){
 if(!int(level,2,MAX_FLOOR))return Object.freeze([]);
 const deck=G.deck(seed,'persistent'),shown=new Set();
 let offer=[];
 // Reconstruct choices deterministically rather than storing offers. Exhaust
 // unseen cards first; a later draft may recycle offers, never activations.
 for(let stage=2;stage<=level;stage++){
  const blocked=new Set(picked.slice(0,stage-2));
  const candidates=deck.filter(id=>!blocked.has(id));
  if(candidates.length<3)throw Error('Insufficient undrafted market modifiers.');
  candidates.sort((a,b)=>Number(shown.has(a))-Number(shown.has(b))||
   G.hash(seed+':'+stage+':'+a)-G.hash(seed+':'+stage+':'+b)||(a<b?-1:a>b?1:0));
  offer=candidates.slice(0,3);for(const id of offer)shown.add(id);
 }
 return Object.freeze(offer);
}
function validate(raw,ironman){
 if(typeof raw!=='string'||raw.length>5000)return null;
 try{
  const x=JSON.parse(raw);
  if(!x||x.v!==1||!int(x.seed,0,0xffffffff)||!int(x.generation,0,0xffffffff)||!int(x.lives,1,LIVES)||
   !int(x.clears,0,MAX_FLOOR)||!int(x.selected,1,Math.min(MAX_FLOOR,x.clears+1))||!Array.isArray(x.picked)||
   !Array.isArray(x.spent)||!x.attempts||typeof x.attempts!=='object'||Array.isArray(x.attempts))return null;
  const maxDraft=Math.min(MAX_FLOOR-1,x.clears);
  if(ironman?(x.picked.length!==0||x.spent.length!==0):
   (x.picked.length<Math.max(0,x.clears-1)||x.picked.length>maxDraft||
    x.picked.some((id,i)=>!offersFor(x.seed,i+2,x.picked.slice(0,i)).includes(id))))return null;
  const attempts=Object.entries(x.attempts);
  if(attempts.length>2||attempts.some(([k,v])=>!int(+k,1,Math.min(MAX_FLOOR,x.clears+1))||String(+k)!==k||!int(v,1,2))||
   attempts.reduce((a,[,v])=>a+v,0)!==LIVES-x.lives||
   new Set(x.spent).size!==x.spent.length||x.spent.some(k=>!int(k,1,Math.min(MAX_FLOOR,x.clears+1))))return null;
  const r=x.receipt;
  if(r!==null&&(!r||!int(r.level,1,MAX_FLOOR)||!int(r.seed,0,0xffffffff)||!int(r.lives,0,2)||r.wiped!==(r.lives===0)||
    !int(r.attempt,0,2)||typeof r.attemptId!=='string'||r.attemptId.length>40||
    (r.tick!==null&&!int(r.tick,1,1008))))return null;
  return {v:1,seed:x.seed,generation:x.generation,selected:x.selected,clears:x.clears,lives:x.lives,
   picked:x.picked,attempts:x.attempts,spent:x.spent,receipt:r&&
   {level:r.level,seed:r.seed,lives:r.lives,wiped:r.wiped,attempt:r.attempt,attemptId:r.attemptId,tick:r.tick}};
 }catch{return null;}
}
function create(storage,{ironman=false,newSeed}={}){
 const key=ironman?IRONMAN_KEY:KEY;
 let available=false,state,serial=0;
 try{available=!!storage&&typeof storage.getItem==='function'&&typeof storage.setItem==='function';}catch{}
 function seed(previous){
  let n;try{n=typeof newSeed==='function'?newSeed():newSeed;}catch{}
  if(!int(n,0,0xffffffff))try{n=root.crypto.getRandomValues(new Uint32Array(1))[0];}catch{}
  if(!int(n,0,0xffffffff))n=G.hash('G3:'+Date.now()+':'+(++serial));
  return n===previous?((n+0x9e3779b9)>>>0):n;
 }
 function load(){if(available)try{return validate(storage.getItem(key),ironman);}catch{available=false;}return null;}
 function save(){
  if(available)try{const raw=JSON.stringify(state);storage.setItem(key,raw);if(storage.getItem(key)!==raw)available=false;}
  catch{available=false;}
 }
 state=load()??initial(seed());save();
 function refresh(){state=load()??state;}
 const highest=()=>Math.min(MAX_FLOOR,state.clears+1);
 const pending=()=>!ironman&&state.clears<MAX_FLOOR&&state.picked.length<state.clears?state.clears+1:null;
 const attempt=()=>state.attempts[state.selected]??0;
 const attemptId=()=>[state.generation,state.seed,state.selected,attempt()].join(':');
 const shock=()=>ironman||state.selected<=state.clears||state.spent.includes(state.selected)?null:G.shockFor(state.seed,state.selected);
 function snapshot(){
  const wait=pending(),level=state.selected;
  return Object.freeze({
   seed:state.seed,selected:level,unlocked:highest(),clears:state.clears,lives:state.lives,attempt:attempt(),attemptId:attemptId(),
   clearTarget:MAX_FLOOR,ironman,maxFloor:MAX_FLOOR,available,canPlay:level!==wait,completed:state.clears===MAX_FLOOR,
   cleared:Object.freeze(Array.from({length:state.clears},(_,i)=>i+1)),contract:null,
   picked:Object.freeze(state.picked.slice()),active:Object.freeze(state.picked.slice(Math.max(0,level-4),level-1)),
   shock:shock(),pending:wait,offers:wait?offersFor(state.seed,wait,state.picked):Object.freeze([]),
   receipt:state.receipt&&Object.freeze({...state.receipt})
  });
 }
 function selectFloor(level){
  refresh();
  if(int(level,1,highest())){state.selected=level;save();}
  return snapshot();
 }
 function record(result){
  refresh();
  if(!result||result.level!==state.selected||result.level===pending()||result.attemptId!==attemptId()||
   result.seed!==undefined&&result.seed!==state.seed)return snapshot();
  const level=state.selected;
  if(result.liquidated===true){
   const tick=int(result.liquidationTick,1,1008)?result.liquidationTick:null, lives=state.lives-1;
   const receipt={level,tick,lives,seed:state.seed,wiped:lives===0,attempt:attempt(),attemptId:attemptId()};
   const activeShock=shock(),shockAt=activeShock?G.shockTick(level,state.seed,activeShock):null;
   if(lives===0)state=initial(seed(state.seed),(state.generation+1)>>>0,receipt);
   else {
    if(shockAt!==null&&tick!==null&&tick>=shockAt)state.spent.push(level);
    state.attempts[level]=attempt()+1;state.lives=lives;state.receipt=receipt;
   }
   save();
  }else {
   const activeShock=shock(),shockAt=activeShock?G.shockTick(level,state.seed,activeShock):null;
   const played=result.cleared===true?G.floor(level).ticks:result.completedTicks;
   if(shockAt!==null&&int(played,1,G.floor(level).ticks)&&played>=shockAt){
    state.spent.push(level);save();
   }
   if(result.cleared!==true||level!==state.clears+1)return snapshot();
   state.clears++;state.receipt=null;
   // In Ironman no draft interrupts progression; the UI can return to
   // Loadout with the freshly unlocked floor preselected.
   if(ironman&&level<MAX_FLOOR)state.selected=level+1;
   save();
  }
  return snapshot();
 }
 function choose(id){
  refresh();const level=pending();
  if(level&&offersFor(state.seed,level,state.picked).includes(id)){
   state.picked.push(id);state.selected=level;save();
  }
  return snapshot();
 }
 function reset(){refresh();state=initial(seed(state.seed),(state.generation+1)>>>0);save();return snapshot();}
 return Object.freeze({snapshot,selectFloor,record,choose,reset});
}
const api=Object.freeze({create,offersFor,KEY,IRONMAN_KEY,MAX_FLOOR,LIVES});
if(common)module.exports=api;else root.RogueG3Campaign=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const DAY=86400000,START=Date.UTC(2000,0,2);
const positive=x=>Number.isFinite(x)&&x>0;
const epoch=x=>Number.isSafeInteger(x)&&x>=0&&x<=253402300799999;
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&[null,Object.prototype].includes(Object.getPrototypeOf(x));
const validAsset=x=>/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,40}$/.test(x)&&!Object.hasOwn(Object.prototype,x);
const int=(x,min,max)=>Number.isInteger(x)&&x>=min&&x<=max;
// Source bucket timestamps must align across assets. Sampling never crosses
// a missing-candle gap or reads a row at or beyond an optional exclusive
// training cutoff. No raw source prices or dates are simulation inputs.
function generate({seed,series,ticks,warmup=201,minBlock=10,maxBlock=15,startTime=START,intervalMs=DAY,trainEnd}={}){
 if(!int(seed,0,0xffffffff)||!int(ticks,1,100000)||!int(warmup,0,5000)||
    !int(minBlock,10,15)||!int(maxBlock,minBlock,15)||!epoch(startTime)||
    !int(intervalMs,1,253402300799999)||!epoch(startTime-intervalMs)||
    !epoch(startTime+(ticks+warmup-1)*intervalMs)||trainEnd!==undefined&&!epoch(trainEnd))
  throw new RangeError('Invalid bootstrap seed, horizon, cadence or training cutoff.');
 if(!plain(series))throw new TypeError('Expected training-only OHLCV series.');
 const symbols=Object.keys(series).sort();
 if(symbols.length<1||symbols.length>32||!symbols.every(validAsset))throw new TypeError('Invalid training asset keys.');
 const first=series[symbols[0]];
 if(!Array.isArray(first)||first.length<maxBlock+1||first.length>100000)throw new RangeError('Insufficient or excessive training bars.');
 const n=first.length;
 for(const symbol of symbols){
  const rows=series[symbol];
  if(!Array.isArray(rows)||rows.length!==n)throw new TypeError('Training series lengths must match.');
  for(let i=0;i<n;i++){
   const bar=rows[i];
   if(!plain(bar)||!epoch(bar.time)||i>0&&bar.time<=rows[i-1].time||bar.time!==first[i].time)
    throw new TypeError('Training bucket timestamps must be strictly ordered and aligned across assets.');
   if(trainEnd!==undefined&&bar.time>=trainEnd)throw new RangeError('Validation/post-cutoff bar found in training input.');
   if(![bar.open,bar.high,bar.low,bar.close].every(positive)||!Number.isFinite(bar.volume)||bar.volume<0||
      bar.high<Math.max(bar.open,bar.close)||bar.low>Math.min(bar.open,bar.close)||
      !Number.isFinite(bar.close*bar.volume))throw new TypeError('Invalid training OHLCV.');
  }
 }
 const candidates=Array.from({length:maxBlock+1},()=>[]);
 // Every sampled candle has its preceding source close; every transition
 // in the block must span precisely one source interval.
 let run=0;
 for(let end=1;end<n;end++){
  run=first[end].time-first[end-1].time===intervalMs?run+1:0;
  for(let len=minBlock;len<=Math.min(maxBlock,run);len++)candidates[len].push(end-len+1);
 }
 const total=ticks+warmup, possible=new Uint8Array(total+1);
 possible[0]=1;
 const lengths=Array.from({length:maxBlock-minBlock+1},(_,i)=>minBlock+i).filter(len=>candidates[len].length);
 for(let i=1;i<=total;i++)if(lengths.some(len=>len<=i&&possible[i-len]))possible[i]=1;
 if(!possible[total])throw new RangeError('Cannot form the horizon entirely from contiguous 10–15-bar blocks.');
 let state=seed;
 function pick(n){state=(Math.imul(state,1664525)+1013904223)>>>0;return Math.floor(state*n/4294967296);}
 const tapes=Object.create(null),marks=Object.create(null),choices=[];
 for(const a of symbols){tapes[a]=[];marks[a]=100;}
 for(let offset=0;offset<total;){
  const fitting=lengths.filter(len=>len<=total-offset&&possible[total-offset-len]);
  const length=fitting[pick(fitting.length)],from=candidates[length][pick(candidates[length].length)];
  choices.push(Object.freeze({outputStart:offset,sourceStart:from,length,sourceFirstTime:first[from].time,sourceLastTime:first[from+length-1].time}));
  for(let k=0;k<length;k++){
   const idx=from+k,time=startTime+(offset+k)*intervalMs;
   for(const a of symbols){
    const src=series[a][idx],previous=series[a][idx-1].close,mark=marks[a];
    // One scale factor for a whole bar; the normalized market starts at
    // prior NAV-independent mark 100. Preserves overnight and intrabar moves.
    const open=mark*(src.open/previous),high=mark*(src.high/previous),
      low=mark*(src.low/previous),close=mark*(src.close/previous);
    if(![open,high,low,close].every(positive))throw new RangeError('Bootstrap price overflow or underflow.');
    const dollarVolume=src.close*src.volume;
    // Keep traded units for volume indicators; keep true sampled notional
    // separately for the impact model after the price is rebased.
    tapes[a].push(Object.freeze({time,open,high,low,close,volume:src.volume,dollarVolume}));
    marks[a]=close;
   }
  }
  offset+=length;
 }
 for(const a of symbols)Object.freeze(tapes[a]);
 return Object.freeze({version:'moving-block-v1',symbols:Object.freeze(symbols),intervalMs,
  warmup,ticks,tapes:Object.freeze(tapes),choices:Object.freeze(choices)});
}
const api=Object.freeze({generate});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueBlockBootstrap=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const common=typeof module!=='undefined'&&module.exports;
const G=common?require('./g3.cjs'):root.RogueG3;
const B=common?require('./block-bootstrap.cjs'):root.RogueBlockBootstrap;
const DAY=86400000,START=Date.UTC(2018,0,1),CUTOFF=Date.UTC(2026,0,1),WARMUP=201,MIN_HISTORY=252;
const text=(v,n)=>typeof v==='string'&&v.trim().length>0&&v.length<=n;
const positive=x=>Number.isFinite(x)&&x>0;
const fallbackAssets=Object.freeze(['BTC']);
const ZSCORE='((close - sma(20)) / (close * vol(20))) > 1.1 && volume > volume_sma(20) * 0.9 ? 0.75 : (((close - sma(20)) / (close * vol(20))) < -1.3 && return(5) < -0.02 ? -0.5 : (pos > 0 && close > sma(25) ? pos : (pos < 0 && close < sma(25) ? pos : 0)))';
function parse(input){
 if(typeof input!=='string'||input.length>6000000)throw Error('Choose a JSON pack of at most 6 MB.');
 const x=JSON.parse(input), pairs=Object.entries(x?.series??{});
 if(x?.schema!=='alpha-dungeon.bootstrap.v1'||x.trainingBefore!=='2026-01-01'||x.intervalMs!==DAY||!text(x.source,400)||
  !text(x.license,500)||!pairs.length||pairs.length>4)throw Error('Invalid bootstrap dataset header; expected daily bars and a 2026-01-01 training cutoff.');
 const quote=x.quoteCurrency??x.metadata?.instrumentQuote;
 if(!['USD','USDT','USDC'].includes(quote))throw Error('Use one declared quote currency: USD, USDT or USDC.');
 const assets=Object.freeze(pairs.map(([asset])=>asset)),series=Object.create(null);
 for(const [asset,rows] of pairs){
  if(!/^[A-Z][A-Z0-9]{0,11}$/.test(asset)||!Array.isArray(rows)||rows.length<MIN_HISTORY||rows.length>3000)throw Error('Each asset needs at least 252 daily observations.');
  let previous=null;
  series[asset]=Object.freeze(rows.map(({time,open,high,low,close,volume})=>{
   if(!Number.isSafeInteger(time)||time%DAY||time<START||time>=CUTOFF||previous!==null&&time-previous!==DAY||
       ![open,high,low,close].every(positive)||low>Math.min(open,close)||high<Math.max(open,close)||!positive(volume)||!positive(close*volume))
     throw Error('Invalid, non-contiguous or held-out bar in '+asset+'.');
   previous=time;return Object.freeze({time,open,high,low,close,volume});
  }));
 }
 return Object.freeze({schema:x.schema,trainingBefore:x.trainingBefore,source:x.source.trim(),license:x.license.trim(),assets,series:Object.freeze(series),intervalMs:DAY,quoteCurrency:quote});
}
function floor(level,pack){
 const original=G.floor(level,{ironman:true});
 const assets=pack?pack.assets.slice(0,original.sleeves):fallbackAssets;
 return Object.freeze({...original,assets:Object.freeze(assets),sleeves:assets.length,barsPerYear:365,tape:'bootstrap'});
}
function markets(profile,pack,seed,attempt){
 const selected=profile.assets.map(a=>[a,pack.series[a]]);
 const lo=Math.max(...selected.map(([,bars])=>bars[0].time)),hi=Math.min(...selected.map(([,bars])=>bars.at(-1).time));
 if(hi-lo<(MIN_HISTORY-1)*DAY)throw Error('The active assets need at least 252 overlapping days.');
 const series=Object.fromEntries(selected.map(([a,bars])=>[a,bars.filter(b=>b.time>=lo&&b.time<=hi)]));
 const {tapes}=B.generate({seed:G.hash('HB1:'+seed+':'+profile.level+':'+attempt),series,ticks:profile.ticks,warmup:WARMUP,minBlock:10,maxBlock:15,intervalMs:DAY,startTime:Date.UTC(2000,0,2),trainEnd:CUTOFF});
 // No synthetic event injection or room exits between sampled blocks.
 return Object.freeze({rooms:Object.freeze([{id:'historical',warmup:WARMUP,ticks:profile.ticks,tapes}]),barsPerYear:365,events:Object.freeze([])});
}
function applyStability(verdict,profile,result){
 const passed=result?.passed===true;
 return profile.tape==='bootstrap'&&profile.level===10
  ?{...verdict,checks:{...verdict.checks,parameterStability:passed},cleared:verdict.cleared&&passed}
  :verdict;
}
const api=Object.freeze({parse,floor,markets,applyStability,ZSCORE,VERSION:'HB1'});
if(common)module.exports=api;else root.RogueG3Bootstrap=api;
})(typeof globalThis==='undefined'?globalThis:this);

;
(function(root){
'use strict';
const common=typeof module!=='undefined'&&module.exports;
const Rule=common?require('./rule.cjs'):root.RogueRule;
const operators={'||':1,'&&':2,'==':3,'!=':3,'<':4,'<=':4,'>':4,'>=':4,'+':5,'-':5,'*':6,'/':6};
const comparisons=new Set(['==','!=','<','<=','>','>=']);
const lex=/(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z_][A-Za-z_0-9]*|<=|>=|==|!=|&&|\|\||[+*/<>()!?:-]/g;
function parameters(line){
 // Called only after the actual Forge compiler accepted the source. This
 // walk maps semantic roles back to spans without reimplementing execution.
 const ts=Array.from(line.matchAll(lex),m=>({raw:m[0],at:m.index,end:m.index+m[0].length}));
 let i=0;
 const found=new Map(),num=t=>Number.isFinite(Number(t.raw));
 function put(t,kind){const n=Number(t.raw);if(n!==0)found.set(t.at,{kind,at:t.at,end:t.end,value:n});}
 function primary(){
  const t=ts[i++];
  if(t.raw==='('){const x=expr();i++;return x;}
  if(['+','-','!'].includes(t.raw)){
   const x=primary();
   return t.raw!=='!'&&x.literal?x:{dynamic:x.dynamic};
  }
  if(num(t))return {literal:t,dynamic:false};
  if(ts[i]?.raw==='('){i++;put(ts[i++],'lookback');i++;}
  return {dynamic:true};
 }
 function expr(min=0){
  let x=primary();
  while((operators[ts[i]?.raw]??-1)>=min){
   const op=ts[i++].raw,y=expr(operators[op]+1);
   if(comparisons.has(op)){
    if(x.literal&&y.dynamic)put(x.literal,'threshold');
    if(y.literal&&x.dynamic)put(y.literal,'threshold');
    if(x.dynamic&&y.scaled)put(y.scaled,'threshold');
    if(y.dynamic&&x.scaled)put(x.scaled,'threshold');
   }
   const scaled=op==='*'?(x.literal&&y.dynamic?x.literal:y.literal&&x.dynamic?y.literal:null):null;
   x={dynamic:x.dynamic||y.dynamic,scaled};
  }
  if(min===0&&ts[i]?.raw==='?'){
   i++;const yes=expr();i++;const no=expr();
   x={dynamic:x.dynamic||yes.dynamic||no.dynamic};
  }
  return x;
 }
 expr();
 return [...found.values()].sort((a,b)=>a.at-b.at);
}
function variants(line,{compile=Rule.compileReplay}={}){
 let params;
 try{compile(line);params=parameters(line);}catch(e){return {status:'invalid-rule',parameters:[],variants:[],error:e.message};}
 if(!params.length)return {status:'no-parameters',parameters:params,variants:[]};
 const kinds=[...new Set(params.map(p=>p.kind))];
 const paired=kinds.length===1&&params.length>1;
 const plans=kinds.length===2?kinds.flatMap(kind=>[-.15,.15].map(delta=>({kind,delta}))):
  (paired?[-.15,.15,-.15,.15]:[-.15,-.05,.05,.15]).map((delta,j)=>({kind:kinds[0],delta,alternating:paired&&j>=2}));
 const seen=new Set([line]),neighbors=[];
 for(const {kind,delta,alternating=false} of plans){
  const changes=params.filter(p=>p.kind===kind).map((p,i)=>{
   const factor=alternating&&i%2?-delta:delta;
   const scaled=p.value*(1+factor),value=kind==='lookback'?Math.max(2,Math.min(200,Math.round(scaled))):Number(Math.min(1e9,scaled).toPrecision(14));
   return {...p,value,original:p.value,delta:factor};
  }).filter(p=>p.value!==p.original);
  if(!changes.length)continue;
  const rule=changes.reduceRight((s,p)=>s.slice(0,p.at)+String(p.value)+s.slice(p.end),line);
  if(seen.has(rule))continue;
  try{compile(rule);}catch{continue;}
  seen.add(rule);neighbors.push({rule,kind,delta,alternating,changes});
 }
 return {status:neighbors.length===4?'ready':'insufficient-neighbors',parameters:params,variants:neighbors};
}
function evaluate(line,{compile=Rule.compileReplay,run,baseSharpe}={}){
 const planned=variants(line,{compile});
 if(planned.status!=='ready')return planned;
 if(!Number.isFinite(baseSharpe)||baseSharpe<=0)return {...planned,status:'nonpositive-base',baseSharpe:Number.isFinite(baseSharpe)?baseSharpe:null};
 if(typeof run!=='function')throw TypeError('Parameter stability requires a synchronous replay callback.');
 const outcomes=planned.variants.map(v=>{
  try{
   const result=run(v.rule),sharpe=typeof result==='number'?result:result?.sharpe;
   if(!Number.isFinite(sharpe))throw Error('Replay Sharpe unavailable');
   return {...v,sharpe};
  }catch(e){return {...v,sharpe:null,error:String(e?.message??e)};}
 });
 if(outcomes.some(v=>v.sharpe===null))return {...planned,status:'replay-error',baseSharpe,variants:outcomes};
 const sorted=outcomes.map(v=>v.sharpe).sort((a,b)=>a-b);
 const worstSharpe=sorted[0],medianSharpe=sorted[1]/2+sorted[2]/2;
 const retention=medianSharpe/baseSharpe;
 const worstDropPct=Math.max(0,100*(1-worstSharpe/baseSharpe));
 if(!Number.isFinite(worstDropPct)||!Number.isFinite(retention))return {...planned,status:'unavailable-drop',baseSharpe,worstSharpe,variants:outcomes};
 return {...planned,status:'evaluated',baseSharpe,worstSharpe,worstDropPct,medianSharpe,retention,passed:medianSharpe>=.70*baseSharpe,variants:outcomes};
}
const api=Object.freeze({variants,evaluate});
if(common)module.exports=api;else root.RogueParameterStability=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const PRECEDENCE=Object.freeze(['survivor','slayer','overfit','fees']);
const definitions={
 survivor:['TAIL RISK SURVIVOR','The validated crash occurred; the position survived and maximum drawdown was strictly below 10%.'],
 slayer:['RIVAL SLAYER','Strictly beat at least four of the five rivals after rounding the net return to the nearest basis point.'],
 overfit:['OVERFIT TOURIST','The same setup was profitable at 6 bp and lost money at the actual higher fee. This is fee sensitivity, not proof of overfitting.'],
 fees:['FEE DONOR','Fees paid were positive and exceeded the positive portion of the gross return.']
};
const f=Number.isFinite,bps=x=>Math.round(x*10000)||0;
const unwrap=x=>x?.result??x;
function analyze({player,ais,at6,crash,comparison}={}){
 const run=unwrap(player),low=unwrap(at6),others=Array.isArray(ais)?ais.map(unwrap):[];
 if(!run||!f(run.net))return {badges:[],primary:null,facts:{beaten:null,feesPaid:null,referenceNet:null}};
 const paid=f(run.costs)?run.costs:f(run.feesPaid)?run.feesPaid:null;
 const allFive=others.length===5&&others.every(x=>f(x?.net));
 const beaten=allFive?others.filter(x=>bps(x.net)<bps(run.net)).length:null;
 const crashDD=f(crash?.maxDD)?crash.maxDD:run.maxDD;
 const actualRate=run.feeBps??player?.feeBps;
 const lowRate=low?.feeBps??at6?.feeBps;
 const eligible={
  survivor:crash?.occurred===true&&crash.survived===true&&run.insolvent!==true&&f(crashDD)&&crashDD>=0&&crashDD<.10,
  slayer:beaten!==null&&beaten>=4,
  overfit:f(low?.net)&&low.net>0&&run.net<0&&(actualRate===undefined||f(actualRate)&&actualRate>6)&&(lowRate===undefined||lowRate===6),
  fees:f(run.grossReturn)&&paid!==null&&paid>0&&paid>Math.max(0,run.grossReturn)
 };
 const badges=PRECEDENCE.filter(k=>eligible[k]).map(id=>({id,name:definitions[id][0],explain:definitions[id][1]}));
 const reference=unwrap(comparison);
 return {badges,primary:badges[0]??null,facts:{beaten,feesPaid:paid,referenceNet:f(reference?.net)?reference.net:null}};
}
const api=Object.freeze({analyze,PRECEDENCE});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueBadges=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const clip=x=>Math.max(0,Math.min(1,x));
// Match RogueLadder's displayed-basis-point comparison. Keep integer bps exact.
const bps=x=>Math.round(x*10000)||0;
const maxReturn=Number.MAX_SAFE_INTEGER/10000;
function fraction(value,min,max,label){
 if(!Number.isFinite(value)||value<min||value>max)throw new RangeError('Invalid '+label);
}
function getTier(score){
 return score>=90?'legend':score>=80?'jane':score>=70?'desk':
  score>=60?'profitable':score>=40?'survivor':score>=20?'rookie':'larperking';
}
function validInput(input){
 if(!input||typeof input!=='object')throw new TypeError('Expected an arena result');
 const {net,benchmarkNet,maxDD,costs,trades,rivals}=input;
 fraction(net,-1,maxReturn,'net return');
 fraction(benchmarkNet,-1,maxReturn,'benchmark return');
 fraction(maxDD,0,1,'maximum drawdown');
 fraction(costs,0,Infinity,'fees paid');
 if(!Number.isSafeInteger(trades)||trades<0)throw new RangeError('Invalid trade count');
 if(!Array.isArray(rivals)||rivals.length!==5)throw new RangeError('Expected five rival returns');
 for(let i=0;i<5;i++)fraction(rivals[i],-1,maxReturn,'rival return');
 return input;
}
function legacy(input){
 const {net,benchmarkNet,maxDD,costs,trades,rivals}=validInput(input);
 if(trades===0||net===-1)return {score:0.1,tier:'larperking'};
 const player=bps(net);
 const beaten=rivals.reduce((n,rival)=>n+(bps(rival)<player?1:0),0);
 const points=net>0
  ? 60+14*clip((net-benchmarkNet)/.15)+12*beaten/5+10*(1-clip(maxDD/.25))+4*(1-clip(costs/.05))
  : 59.9-34*clip(-net/.5)-16*clip(maxDD/.5)-9.8*clip(costs/.1);
 const score=Math.round(Math.max(.1,Math.min(100,points))*10)/10;
 return {score,tier:getTier(score)};
}
// Calmar here is run return / max(2%, run drawdown), not annualized.
// All ratios are clipped to [0,1] before being given their point weight.
const POLICY=Object.freeze({
 cash:25,ruin:.1,lossFloor:.2,lossSpan:24.7,lossDrawdown:2,
 profitable:60,calmarFloor:.02,calmarTarget:2,calmarPoints:14,
 excessTarget:.15,excessPoints:10,rivalPoints:8,drawdownTarget:.25,drawdownPoints:8,
 riskCapLimit:.5,maxScore:100
});
function grade(input){
 const {net,benchmarkNet,maxDD,rivals}=validInput(input);
 const p=POLICY;
 if(net===-1)return {score:p.ruin,tier:'larperking'};
 if(net===0)return {score:p.cash,tier:'benchwarmer'};
 if(net<0){
  const retained=1+net;
  const score=Math.round((p.lossFloor+p.lossSpan*retained*retained/(1+p.lossDrawdown*maxDD))*10)/10;
  return {score,tier:getTier(score)};
 }
 const player=bps(net);
 const beaten=rivals.reduce((n,rival)=>n+(bps(rival)<player?1:0),0);
 const calmar=net/Math.max(p.calmarFloor,maxDD);
 const points=p.profitable+p.calmarPoints*clip(calmar/p.calmarTarget)
   +p.excessPoints*clip((net-benchmarkNet)/p.excessTarget)
   +p.rivalPoints*beaten/rivals.length+p.drawdownPoints*(1-clip(maxDD/p.drawdownTarget));
 // E.g. a 30% drawdown caps a winner at 76, even if it beat every rival.
 const cap=p.maxScore-(p.maxScore-p.profitable)*clip(maxDD/p.riskCapLimit);
 const score=Math.round(Math.min(points,cap)*10)/10;
 return {score,tier:getTier(score)};
}
const api=Object.freeze({grade,legacy,POLICY});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueGrade=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const BARS_PER_YEAR=252,WINDOW=20,MAX_SCORE=Number.MAX_SAFE_INTEGER;
const RISK_MODES=Object.freeze({
 legacy:Object.freeze({minSharpe:1,minPF:1.5,maxDD:.08,ddPenaltyStart:.03}),
 // Use single calibration for one- and two-sleeve portfolios. Reserve
 // multi for three or more independently configured sleeves.
 single:Object.freeze({minSharpe:.85,minPF:1.35,maxDD:.14,ddPenaltyStart:.06}),
 multi:Object.freeze({minSharpe:1.15,minPF:1.5,maxDD:.07,ddPenaltyStart:.035})
});
function settings({mode='legacy',barsPerYear=BARS_PER_YEAR}={}){
 if(!Object.hasOwn(RISK_MODES,mode))throw RangeError('Unknown Alpha Score risk mode.');
 if(barsPerYear!==null&&(!Number.isFinite(barsPerYear)||barsPerYear<=0))throw RangeError('Invalid annualization: use a positive barsPerYear or null.');
 return {mode,barsPerYear,cfg:RISK_MODES[mode]};
}
const TIERS=Object.freeze([
 [0,'Exit Liquidity Cuck','red'],[100,"Wendy's Dumpster Intern",'red'],[300,'Fee-Cucked Simp','red'],
 [600,'0DTE Vol Clown','red'],[1000,'Overfit Larper','amber'],[2500,'Prop Firm Survivor','green'],
 [6000,'Sharpe-Pilled Assassin','green'],[15000,'Citadel Pod Demon','epic'],
 [40000,'Medallion Math Warlock','legendary'],[100000,'Jane Street Final Boss','mythic']
].map(([min,label,color])=>Object.freeze({min,label,color})));
const ROASTS=Object.freeze({
 liquidated:Object.freeze({en:'Risk stop tripped. Next run: survive the tape before chasing score.',fr:'La limite de risque a coupé le run. Au prochain, survis avant de viser le score.'}),
 net:Object.freeze({en:'After fees, this run could not beat cash.',fr:'Après frais, ce run ne fait pas mieux que les liquidités.'}),
 drawdown:Object.freeze({en:'Your equity took an 8%+ hit. A big finish cannot fix a broken risk budget.',fr:'Ton capital a décroché de plus de 8 %. Un bon finish ne répare pas le budget de risque.'}),
 sharpe:Object.freeze({en:'Sharpe below 1. The noise collected more rent than your signal.',fr:'Sharpe sous 1. Le bruit a pris plus de place que ton signal.'}),
 'profit-factor':Object.freeze({en:'Profit factor below 1.5. Your losses are eating the winning bars.',fr:'Profit factor sous 1,5. Tes pertes mangent les barres gagnantes.'}),
 'drawdown20-penalty':Object.freeze({en:'You cleared the gates, but the tape found a 20-bar air pocket.',fr:'Les seuils sont franchis, mais tu as pris un trou d’air sur 20 barres.'}),
 'drawdown-penalty':Object.freeze({en:'Clean enough to qualify, not clean enough to skip the drawdown tax.',fr:'Assez propre pour te qualifier, pas assez pour éviter la pénalité de drawdown.'}),
 annualization:Object.freeze({en:'No Alpha Score: the bar frequency is unknown.',fr:'Pas d’Alpha Score : la fréquence des barres est inconnue.'}),
 clean:Object.freeze({en:'The signal survived the tape, the fees, and the risk gates.',fr:'Ton signal a survécu au marché, aux frais et aux seuils de risque.'})
});
function tierFor(score){
 if(!Number.isSafeInteger(score)||score<0)throw RangeError('Invalid Alpha Score.');
 for(let i=TIERS.length-1;i>=0;i--)if(score>=TIERS[i].min)return TIERS[i];
}
const finite=Number.isFinite;
const percent=x=>finite(x)&&x>=0&&x<=1;
function calculateScore({net,sharpe,pf,dd,dd20,liquidated=false,beaten=0},{mode,cfg,barsPerYear}){
 if(!finite(net)||net< -1||(!finite(sharpe)&&!(sharpe===null&&barsPerYear===null))||!finite(pf)||pf<0||!percent(dd)||!percent(dd20)||dd20>dd||
  typeof liquidated!=='boolean'||!Number.isInteger(beaten)||beaten<0||beaten>5)throw RangeError('Invalid Alpha Score inputs.');
 const gates=[];
 if(sharpe===null)gates.push('annualization');
 else if(sharpe<cfg.minSharpe)gates.push('sharpe');
 if(pf<cfg.minPF)gates.push('profit-factor');
 if(dd>cfg.maxDD)gates.push('drawdown');
 if(net<=0)gates.push('net');
 if(liquidated)gates.push('liquidated');
 const drawdownPenalty=38*Math.max(0,dd-cfg.ddPenaltyStart),drawdown20Penalty=25*Math.max(0,dd20-.025);
 let score;
 if(sharpe===null)score=null;
 else if(gates.length){
  score=Math.floor(Math.max(0,Math.min(999,120*Math.max(0,sharpe)*Math.min(pf,2)*Math.exp(-15*dd))));
 }else{
  const e=1.45*(sharpe-cfg.minSharpe)+1.15*(pf-cfg.minPF)-drawdownPenalty-drawdown20Penalty;
  const raw=1000*Math.exp(e)*(1+.12*beaten);
  // Only constrain off-tape inputs exceeding exact integer representation.
  score=finite(raw)?Math.min(MAX_SCORE,Math.round(raw)):MAX_SCORE;
 }
 const roastKey=sharpe===null?'annualization':liquidated?'liquidated':net<=0?'net':dd>cfg.maxDD?'drawdown':sharpe<cfg.minSharpe?'sharpe':
  pf<cfg.minPF?'profit-factor':drawdown20Penalty>0&&drawdown20Penalty>=drawdownPenalty?'drawdown20-penalty':
  drawdownPenalty>0?'drawdown-penalty':'clean';
 let roast=ROASTS[roastKey];
 if(mode!=='legacy'){
  if(roastKey==='drawdown')roast={en:`Drawdown exceeded ${Math.round(cfg.maxDD*100)}%. That broke this run’s risk budget.`,fr:`Le drawdown a dépassé ${Math.round(cfg.maxDD*100)} %. Le budget de risque est dépassé.`};
  if(roastKey==='sharpe')roast={en:`Sharpe below ${cfg.minSharpe}. The noise beat your signal.`,fr:`Sharpe sous ${String(cfg.minSharpe).replace('.',',')}. Le bruit a pris le dessus sur ton signal.`};
  if(roastKey==='profit-factor')roast={en:`Profit factor below ${cfg.minPF}. Your losses are eating the winning bars.`,fr:`Profit factor sous ${String(cfg.minPF).replace('.',',')}. Tes pertes mangent les barres gagnantes.`};
 }
 return {score,gates,tier:score===null?null:tierFor(score),roast,roastKey,qualified:gates.length===0,drawdownPenalty,drawdown20Penalty};
}
function scoreRun(metrics,options){return calculateScore(metrics,settings(options));}
function sequence(x,message){
 if((!Array.isArray(x)&&!ArrayBuffer.isView(x))||!Number.isSafeInteger(x.length)||x.length<1)throw TypeError(message);
 return x;
}
function saneNAV(value,initial=false){
 if(!finite(value)||value<0||initial&&value===0)throw RangeError('Equity must be finite and nonnegative; initial equity must be positive.');
 return value;
}
const finiteCap=x=>x===Infinity?Number.MAX_VALUE:x===-Infinity?-Number.MAX_VALUE:x;
const beats=(a,b)=>Math.max(Math.abs(a),Math.abs(b))<=MAX_SCORE/10000?Math.round(a*10000)>Math.round(b*10000):a>b;
function scan(run,rivalRuns,collect,options){
 const config=settings(options),{barsPerYear}=config;
 if(!run||typeof run!=='object')throw TypeError('Expected an Alpha Dungeon replay.');
 const series=sequence(run.equity,'Expected a dense equity series.'),len=series.length;
 const gross=run.gross==null?null:sequence(run.gross,'Expected a gross equity series.');
 const fees=run.feesByBar==null?null:sequence(run.feesByBar,'Expected a per-bar cash fees series.');
 if(gross&&gross.length!==len||fees&&fees.length!==len)throw RangeError('Replay series lengths differ.');
 if(run.trades!=null&&(!Number.isSafeInteger(run.trades)||run.trades<0))throw RangeError('Invalid replay trade count.');
 if(run.costs!=null&&(!finite(run.costs)||run.costs<0))throw RangeError('Invalid replay cash fees.');
 if(!Array.isArray(rivalRuns)||rivalRuns.length>5)throw RangeError('Expected at most five rivals.');
 const rivals=Array.from(rivalRuns,v=>{
  const nav=sequence(v?.equity??v,'Missing rival equity series.');
  if(nav.length!==len)throw RangeError('Rival equity does not align with replay.');
  return {nav,start:saneNAV(nav[0],true)};
 });
 const start=saneNAV(series[0],true);
 const stop=run.liquidationTick??(run.liquidated===true?len-1:null);
 if(stop!==null&&(!Number.isSafeInteger(stop)||stop<1||stop>=len))throw RangeError('Liquidation tick does not align with replay.');
 if(gross&&saneNAV(gross[0],true)!==start)throw RangeError('Gross and net replays must share an initial equity.');
 const prefix=collect?new Array(len):null;
 let peak=start,dd=0,dd20=0,prev=start,cash=0,insolvent=false,scale=0,mean=0,m2=0,gains=0,losses=0,last;
 const deque=new Int32Array(WINDOW+2);
 let head=0,tail=0; // Lifetime is at most 21 equity observations.
 for(let i=0;i<len;i++){
  const nav=saneNAV(series[i]);
  if(insolvent&&nav>0)throw RangeError('An insolvent replay cannot revive.');
  if(nav===0)insolvent=true;
  const liquidated=insolvent||stop!==null&&i>=stop;
  const net=finiteCap(nav/start-1);
  // Cash fees are distinct from the difference between equity paths.
  const grossVal=gross?saneNAV(gross[i]):null;
  if(fees){
   const fee=fees[i];
   if(!finite(fee)||fee<0||i===0&&fee!==0)throw RangeError('Invalid cash fees per bar.');
   cash=finiteCap(cash+fee/start);
  }
  if(i){
   const r=prev===0?0:finiteCap(nav/prev-1);
   const abs=Math.abs(r);
   if(abs>scale){
    const ratio=scale/abs;
    mean*=ratio;m2*=ratio*ratio;gains*=ratio;losses*=ratio;scale=abs;
   }
   const normal=scale?r/scale:0;
   // Rescaled Welford: population SD of simple after-fee returns. Rescaling
   // leaves mean/SD and positive/negative sums ratios unchanged.
   const delta=normal-mean;
   mean+=delta/i;
   m2+=delta*(normal-mean);
   if(normal>0)gains+=normal;
   else if(normal<0)losses-=normal;
   prev=nav;
   peak=Math.max(peak,nav);
   dd=Math.max(dd,1-nav/peak);
  }
  // Trailing 20 return bars include i-20 through i valuation marks.
  // Expire stale peaks, then accumulate the worst such dip so far.
  while(head<tail&&deque[head%deque.length]<i-WINDOW)head++;
  while(head<tail&&series[deque[(tail-1)%deque.length]]<=nav)tail--;
  deque[tail%deque.length]=i;tail++;
  const windowPeak=series[deque[head%deque.length]];
  if(windowPeak>0)dd20=Math.max(dd20,1-nav/windowPeak);
  let beaten=0;
  for(const rival of rivals){
   const other=saneNAV(rival.nav[i]);
   if((collect||i===len-1)&&beats(net,finiteCap(other/rival.start-1)))beaten++;
  }
  if(!collect&&i!==len-1)continue;
  const sd=i?Math.sqrt(Math.max(0,m2/i)):0;
  // Sharpe is undefined at zero SD: use zero instead of infinite skill.
  const sharpe=barsPerYear===null?null:sd?finiteCap((mean/sd)*Math.sqrt(barsPerYear)):0;
  const pf=run.trades===0?0:losses>0?finiteCap(gains/losses):gains>0?9.99:0;
  const cagr=barsPerYear===null?null:i?(nav===0?-1:finiteCap(Math.expm1((Math.log(nav)-Math.log(start))*barsPerYear/i))):0;
  const feeDrag=gross?finiteCap((grossVal-nav)/start):null;
  const cashFees=fees?cash:i===len-1&&run.costs!=null?run.costs:null;
  const metrics={tick:i,net,cagr,sharpe,pf,dd,dd20,feeDrag,cashFees,liquidated,beaten};
  last={...metrics,...calculateScore(metrics,config)};
  if(collect)prefix[i]=last;
 }
 return collect?prefix:last;
}
function precompute(run,rivalRuns=[],options){return scan(run,rivalRuns,true,options);}
function evaluate(run,rivalRuns=[],options){return scan(run,rivalRuns,false,options);}
const api=Object.freeze({precompute,evaluate,score:scoreRun,tierFor,TIERS,RISK_MODES,BARS_PER_YEAR,WINDOW,MAX_SCORE});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueAlphaScore=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const colors=['#aca49a','#ff7184','#b1a1ff','#5de4be','#ffb954','#7dd9ff','#f99cec','#ffe88c'];
const SVG=(markup)=>'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 140" aria-hidden="true" focusable="false">'+markup+'</svg>';
const p=(d,fill='none',stroke='none',w=1)=>'<path d="'+d+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="'+w+'" stroke-linejoin="round" stroke-linecap="round"/>';
const c=(x,y,r,fill)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+fill+'"/>';
const star=(x,y,r,ink)=>p('M'+x+' '+(y-r)+'l'+r/3+' '+(2*r/3)+' '+(2*r/3)+' '+r/3+' -'+(2*r/3)+' '+r/3+' -'+r/3+' '+(2*r/3)+' -'+r/3+' -'+(2*r/3)+' -'+(2*r/3)+' -'+r/3+' '+(2*r/3)+' -'+r/3+'Z',ink);
const frame=(ink)=>p('M60 4 108 31V105L60 135 12 105V31Z','#101420',ink,2)+p('M60 12 101 35V101L60 126 19 101V35Z','none',ink,0.65)+c(60,70,37,'#1d2132');
const bust=(ink)=>p('M29 112 31 94 48 84H72L89 94 91 112Z','#20243a',ink,2)+p('M51 92 60 105 69 92 60 94Z',ink);
const faces=[
 'M42 70 42 57 53 51 71 52 79 60 77 76 63 87 49 81Z',
 'M36 69 42 51 60 43 78 51 82 69 68 87H50Z',
 'M37 68 48 52 69 52 83 63 74 84 60 89 46 83Z',
 'M40 57 60 47 80 57 75 78 60 90 45 78Z',
 'M39 62 57 52 80 57 78 76 66 87H50L43 78Z',
 'M31 70 45 49 74 46 88 64 77 78 60 88 43 80Z',
 'M36 62 48 43H72L84 62 75 82 60 94 45 82Z',
 'M33 59 60 41 87 59 78 81 60 96 42 81Z'
];
const head=[
 'M36 61V46L42 34 58 27 75 32 84 48V61L71 53 52 54Z',
 'M38 61 34 44 45 35 58 39 73 31 85 43 82 60 66 49 54 49Z',
 'M36 64 37 47 49 35 65 32 84 49 82 65 70 56 50 55Z',
 'M38 62 36 45 41 34 53 45 60 28 67 45 79 34 84 45 82 62Z',
 'M38 68 40 46 31 37 46 39 50 28 60 39 67 26 74 41 90 39 82 52 85 63Z',
 'M33 63 39 37 60 27 80 37 88 62 73 51 48 51Z',
 'M33 60 38 32 49 48 60 23 72 48 83 32 87 60Z',
 'M26 61 33 31 46 45 60 14 74 45 87 31 94 61Z'
];
const scene=[
 ink=>p('M15 42l22 4 22 21 21-4 23 32M85 97l18-2-1-17','none','#ff607d',3)+p('M33 95q-5 12 0 25h34q5-13 0-25Z','#664339',ink,2)+p('M33 101h34m-34 12h34M47 95v25m8-25v25','none',ink)+p('M45 95V75l5 3 6-3v20Z','#ddd2b4')+p('M48 75q-6-5 3-15 8 10-1 16Z','#ffba62'),
 ink=>p('M23 90h51l-6 28H31Z','#313956',ink,2)+p('M17 85h61v7H17Zm17 10v17m12-17v17m13-17v17','none',ink,2)+p('M33 83q-8-10 3-22-3 10 5 10 8-7 5-18 17 10 17 27Z','#ff885d')+p('M74 47l17-4 9 42-17 4Z','#111827',ink,2)+p('M80 55l10-2m-9 7 11 4m-9 9 11-2','none','#89f4bd',1.5),
 ink=>p('M32 113l12-15 19-4 15 13-27 2-17 9Z','#30344e',ink,2)+p('M52 93 47 74l18-9 14 15-13 16Z','#272e44',ink,2)+p('M56 70l3-17 18-3 7 13-12 11Z','#222842',ink,2)+p('M66 61h13m-2 23 16 2-1-15','none',ink,2)+c(93,68,6,'#ffd57b')+p('M86 46 99 37 108 39 100 48 94 62','none',ink,2),
 ink=>star(26,52,19,'#ffb954')+star(95,63,17,'#ff7184')+star(89,36,9,'#ffe88c')+p('M39 69 44 48 58 57 70 42 79 65 78 87 60 100 41 87Z','#322042',ink,2)+c(48,75,5,'#ffb954')+c(69,75,5,'#9b95ff')+c(59,83,4,'#ff7184')+p('M52 90q9 7 18-1','none','#ffe88c',2),
 ink=>p('M26 112l9-22 25-8 26 8 8 22Z','#292d42',ink,2)+p('M38 52l19-14 26 10v33L60 92 38 79Z','#45384a',ink,2)+p('M38 52l22 10 23-14M60 62v30M46 63l8 3m12 0 9-4','none',ink,2)+p('M46 74l9 3m12-3 9-4','none','#d2e0eb',2),
 ink=>p('M17 106h15v-7h14v8h22v-6h15v7h20v15H17Z','#413244',ink,2)+p('M43 100 47 71H74L83 101Z','#282f45',ink,2)+p('M42 67 48 51 59 44 72 49 81 66 66 77H52Z','#262d43',ink,2)+p('M49 66h24m-4 23 20-6 4 10-17 6','none',ink,2),
 ink=>p('M20 107 41 66 45 38 60 52 75 38 80 66 101 107 76 101 60 114 44 101Z','#181724',ink,2)+p('M40 66 60 50 80 66 74 83 60 96 46 83Z','#171221',ink,2)+p('M48 70l8 4m16-4-8 4','none','#ff647d',3),
 ink=>p('M23 45h74v53H23Z','#20233e',ink,2)+p('M31 51h58v38H31Z','#101420',ink)+p('M45 65 42 51 55 60h10l13-9-3 14-7 14H52Z','#99256f',ink,2)+p('M48 67h6m12 0h6M50 75l10 4 10-4m-18 27h16m-24 6h32','none',ink,2)+star(24,36,6,ink),
 ink=>p('M29 112 43 84 46 65 36 67 66 27 72 56 85 61 74 67 81 87 92 112Z','#2e2342',ink,2)+p('M54 68h14m-18 29 10-9 10 9','none',ink,2)+p('M27 67h9m-4-5v10M82 34l9 0-7 6 7 6h-9','none','#c99fff',2)+star(95,73,9,ink),
 ink=>p('M31 116V45H89V116Z','#28233e',ink,2)+p('M15 57h18v56H15Zm72 0h18v56H87Z','#161927',ink,2)+p('M19 69h10m-10 12h10m-10 12h10m62-24h10m-10 12h10m-10 12h10','none','#70edcd',2)+p('M43 100 49 76h22l6 24Z','#45355a',ink,2)+p('M48 59 43 44 54 51 60 39 67 51 77 44 72 59 68 75 60 81 52 75Z','#302344',ink,2)+p('M52 64h5m6 0h5','none',ink,2)+star(60,92,5,ink)
];
function rank(index){
 const i=Number.isInteger(index)&&index>=0&&index<scene.length?index:0,ink=colors[i]||['#c99fff','#ffd57b'][i-8];
 return SVG(frame(ink)+scene[i](ink));
}
const crowns=[
 'M33 56 29 35 45 46 60 31 75 46 91 35 87 56Z','M32 58 30 33 43 43 52 32 60 45 69 32 78 43 90 33 88 58Z',
 'M31 58 39 31 49 46 60 27 72 46 82 31 89 58Z','M28 58 29 29 45 48 60 22 75 48 91 29 92 58Z',
 'M31 58 34 22 50 43 60 32 70 43 86 22 89 58Z','M27 58 38 36 49 43 60 21 71 43 82 36 93 58Z',
 'M28 58 25 29 45 41 51 24 61 37 72 24 77 41 95 29 92 58Z','M27 58 33 25 49 42 60 20 71 42 87 25 93 58Z',
 'M25 57 32 21 46 40 60 16 75 40 88 21 95 57Z','M23 58 30 19 46 40 60 12 74 40 90 19 97 58Z'
];
const queenExtras=[
 'M34 102Q17 74 23 55M86 102Q103 74 97 55','M34 102 20 91 21 71M86 102 100 91 99 71',
 'M34 102 15 89 28 66M86 102 105 89 92 66','M34 102 16 83 30 73M86 102 104 83 90 73',
 'M32 104 14 95 17 61M88 104 106 95 103 61','M35 104Q12 91 24 64M85 104Q108 91 96 64',
 'M34 104 16 101 21 77 12 63M86 104 104 101 99 77 108 63','M31 104 13 83 20 54M89 104 107 83 100 54',
 'M30 104 13 95 12 73 20 60M90 104 107 95 108 73 100 60','M30 104 10 92 16 79 11 62M90 104 110 92 104 79 109 62'
];
const qInk=['#89d9be','#d5a5ff','#79ccff','#fa7595','#f8ca75','#89df91','#ff865e','#ce97f3','#ff596c','#ffe797'];
function queen(floor){
 const n=Number.isSafeInteger(floor)&&floor>0?Math.min(floor,10):1,i=n-1,ink=qInk[i];
 return SVG(frame(ink)+p('M60 17 99 68 60 117 21 68Z','#23283a',ink,1)+p(queenExtras[i],'none',ink,2)+bust(ink)+
  p('M35 111 42 66 55 42H65L78 66 85 111 71 105 60 95 49 105Z','#201b31',ink,1)+
  p('M43 62 60 55 77 62 72 80 60 92 48 80Z','#101420',ink,2)+p(crowns[i],'#2a2440',ink,2)+
  p(i<3?'M48 71q4-5 8 0m8 0q4-5 8 0M55 80q5 7 10 0':i<7?'M48 70 55 72M65 72 72 70M56 81h8':'M47 68l9 5m8 0 9-5M55 84l5-3 5 3','none',ink,1.8)+star(60,102,8,ink)+star(60,48,5,ink));
}
function knight(){
 const ink='#a7c7d8';
 return SVG('<g class="knight-body">'+p('M31 121 35 87 48 76H72L85 87 89 121 72 114 60 121 46 114Z','#242e42',ink,2)+
  p('M38 56 44 37 60 27 76 37 82 56 74 73 60 81 46 73Z','#20273c',ink,2)+
  p('M41 54 60 44 79 54 70 64H50Z','#10202b',ink,2)+p('M49 54h22m-17 14h12','none','#70edcd',2)+
  p('M28 79 46 85 43 104 28 116 13 104 10 85Z','#343a58',ink,2)+star(28,96,7,ink)+'</g>'+
  '<g class="knight-sword">'+p('M78 98 95 39 107 27 106 44 88 102 83 110Z','#c2d8e8',ink,1.5)+
  p('M83 97 99 45m-26 48 21 7m-13-3-7 17','none','#61728d',3)+'</g>'+
  '<g class="knight-crack" opacity="0">'+p('M61 45l-4 19 9 7-11 13 7 10-8 21','none','#ff668a',3)+'</g>'+
  '<g class="knight-fragments" opacity="0">'+p('M28 55 20 60 22 46ZM93 64l12-9-4 17ZM39 97l-10 4 5-13ZM76 101l8 10 1-15Z','#ff748f')+'</g>');
}
const symbols={
 trend:['#70edcd','M30 88 47 73 56 80 80 54M68 54H80V66M35 57l11-11 11 11'],
 revert:['#b8a4ff','M40 46H80M40 96H80M43 47Q42 60 60 71 78 82 77 95M77 47Q78 60 60 71 42 82 43 95'],
 breakout:['#ffbe75','M68 43 43 76H57L51 99 79 66H64Z'],
 maker:['#92e2b9','M38 57h44l8 13-8 13H38l-8-13Z M45 70h30m-21-9-9 9 9 9m12-18 9 9-9 9'],
 cooldown:['#a4d5ff','M60 44v52M37 57l46 26M37 83l46-26M54 49l6 6 6-6m-12 42 6-6 6 6'],
 leverage:['#ffac80','M31 90 55 62 67 73 88 49M74 49h14v14M45 89l11-12m10 15 10-12'],
 hedge:['#e4a5ff','M60 43 81 52v19Q79 86 60 97 41 86 39 71V52Z M52 69l6 7 11-13']
};
function card(key){
 const sig=Object.hasOwn(symbols,key)?symbols[key]:key==='break'?symbols.breakout:symbols.trend;
 const [ink,path]=sig;
 return SVG(frame(ink)+p('M60 26 95 70 60 114 25 70Z','#1b2234',ink,1)+p(path,'none',ink,3)+star(60,22,4,ink)+star(60,118,4,ink));
}
const api=Object.freeze({rank,queen,knight,card});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueArt=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const nice=[1,2,2.5,5,10];
const finite=Number.isFinite;
const bounded=(x,min,max)=>Math.min(max,Math.max(min,x));
const clean=x=>x===0?0:+x.toPrecision(14);

// Decimal returns, not NAV. The game cannot lose more than its starting capital.
// Domain can extend beyond outermost labeled ticks if it hits a physical bound.
function scale(minReturn,maxReturn){
 const a=finite(minReturn)?Math.max(-1,minReturn):0;
 const b=finite(maxReturn)?Math.max(-1,maxReturn):0;
 const lo=Math.min(0,a,b),hi=Math.max(0,a,b);
 const pad=Math.max((hi-lo)*.075,.001);
 const low=Math.max(-1,lo-pad), high=Math.min(Number.MAX_VALUE,hi+pad);
 const width=high-low;
 const order=Math.floor(Math.log10(width/4.5));
 let best=null,loss=Infinity;
 for(let shift=-1;shift<=1;shift++){
  const unit=10**(order+shift);
  for(const n of nice){
   const step=clean(unit*n);
   if(!finite(step)||step<=0)continue;
   const m=low/step,k=high/step;
   // Ratios infinitesimally beyond an integral boundary do not warrant a new tick.
   const before=Math.floor(m+1e-12),after=Math.ceil(k-1e-12);
   if(after-before>14)continue;
   const min=Math.max(-1,Math.min(low,clean(before*step)));
   const max=Math.min(Number.MAX_VALUE,Math.max(high,clean(after*step)));
   const ticks=[];
   for(let i=before;i<=after;i++){
    const tick=clean(i*step);
    if(finite(tick)&&tick>=min&&tick<=max)ticks.push(tick);
   }
   const extra=(low-min)/width+(max-high)/width;
   const score=Math.abs(ticks.length-5)+(ticks.length<4||ticks.length>6?4:0)+extra;
   if(score<loss){loss=score;best={min,max,step,ticks};}
  }
 }
 return best;
}

// Sample only the visible prefix. Keep each bucket's extrema in chronological
// order so individual crash/spike ticks survive even at expedition length.
function path(navArray,upto,total,y,x,maxPoints=260){
 if(!navArray||!Number.isInteger(navArray.length)||navArray.length<1||typeof y!=='function'||typeof x!=='function')return '';
 if(!finite(upto)||upto<0||!finite(total)||total<0)return '';
 const end=Math.min(Math.floor(upto),Math.floor(total),navArray.length-1);
 const budget=finite(maxPoints)?bounded(Math.floor(maxPoints),4,10000):260;
 function fmt(n){return Math.abs(n)<.005?'0':n.toFixed(2);}
 let out='',move=true;
 function add(i,value=navArray[i]){
  if(!finite(value)){move=true;return;}
  const px=x(i),py=y(value);
  if(!finite(px)||!finite(py)){move=true;return;}
  out+=(move?'M':'L')+fmt(px)+' '+fmt(py);move=false;
 }
 if(end+1<=budget){
  for(let i=0;i<=end;i++)add(i);
  return out;
 }
 add(0);
 const count=Math.floor((budget-2)/2),interior=end-1;
 for(let j=0;j<count;j++){
  const from=1+Math.floor(j*interior/count),to=1+Math.floor((j+1)*interior/count);
  let min=Infinity,max=-Infinity,imin=-1,imax=-1;
  for(let i=from;i<to;i++){
   const value=navArray[i];
   if(!finite(value))continue;
   if(value<min){min=value;imin=i;}
   if(value>max){max=value;imax=i;}
  }
  if(imin<0){move=true;continue;}
  if(imin<=imax){add(imin,min);if(imax!==imin)add(imax,max);}
  else{add(imax,max);add(imin,min);}
 }
 add(end);
 return out;
}
const api=Object.freeze({scale,path});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueScale=api;
})(typeof globalThis==='undefined'?globalThis:this);

;
(function(root){
'use strict';
const key='alphaDungeon.sfx.v1';
let on=false,ctx=null,master=null,noise=null,voices=0,resuming=false;
try{on=root.localStorage?.getItem(key)==='on';}catch{}
const last=Object.create(null), intervals=Object.freeze({hover:.075,click:.07,fee:.12,hit:.18,liquidation:.8,overtake:.33,clear:.4,win:.9});
let lastAny=-Infinity;
function enabled(){return on;}
function setEnabled(value){
 on=value===true;
 try{root.localStorage?.setItem(key,on?'on':'off');}catch{}
 if(master&&ctx){master.gain.cancelScheduledValues(ctx.currentTime);master.gain.setTargetAtTime(on ? .23 : 0,ctx.currentTime,.009);}
 return on;
}
// Invoke this synchronously in a click/tap handler; do not unlock on hover.
function unlock(cue){
 if(!on)return false;
 try{
  const Audio=root.AudioContext||root.webkitAudioContext;if(!Audio)return false;
  if(!ctx||ctx.state==='closed'){
   ctx=new Audio();master=ctx.createGain();master.gain.value=.23;master.connect(ctx.destination);
   noise=ctx.createBuffer(1,Math.floor(ctx.sampleRate*.16),ctx.sampleRate);
   const data=noise.getChannelData(0);for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;
   voices=0;lastAny=-Infinity;for(const name of Object.keys(last))delete last[name];
  }
  if(ctx.state==='running'){if(cue)play(cue);}
  else if(!resuming){
   resuming=true;
   // Call resume in the gesture stack; only the sound waits for it.
   let resume;try{resume=ctx.resume();}catch(e){resuming=false;return false;}
   Promise.resolve(resume).then(()=>{if(cue)play(cue);}).catch(()=>{}).finally(()=>{resuming=false;});
  }
  return true;
 }catch{return false;}
}
function voice(source,time,duration,amplitude,filter){
 if(voices>=6)return;
 const gain=ctx.createGain();gain.gain.setValueAtTime(.0001,time);
 gain.gain.exponentialRampToValueAtTime(amplitude,time+.007);
 gain.gain.exponentialRampToValueAtTime(.0001,time+duration);
 if(filter){source.connect(filter);filter.connect(gain);}else source.connect(gain);
 gain.connect(master);voices++;
 source.onended=()=>{voices=Math.max(0,voices-1);try{source.disconnect();filter?.disconnect();gain.disconnect();}catch{}};
 source.start(time);source.stop(time+duration+.01);
}
function tone(time,duration,amplitude,from,to,type='sine'){
 if(voices>=6)return;
 const source=ctx.createOscillator();source.type=type;
 source.frequency.setValueAtTime(from,time);source.frequency.exponentialRampToValueAtTime(to,time+duration);
 voice(source,time,duration,amplitude);
}
function grit(time,duration,amplitude,hz){
 if(voices>=6)return;
 const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter();source.buffer=noise;
 filter.type='bandpass';filter.frequency.value=hz;filter.Q.value=1.5;
 voice(source,time,duration,amplitude,filter);
}
function play(kind){
 if(!on||!ctx||ctx.state!=='running'||!Object.hasOwn(intervals,kind))return false;
 const now=ctx.currentTime;
 if(voices>=6||kind!=='liquidation'&&now-lastAny<.040||now-(last[kind]??-Infinity)<intervals[kind])return false;
 lastAny=now;last[kind]=now;
 const t=now+.004;
 try{switch(kind){
  case 'hover':grit(t,.022,.04,3800);tone(t,.035,.036,770,485);break;
  case 'click':grit(t,.043,.125,2700);tone(t,.057,.12,245,102,'triangle');break;
  case 'fee':grit(t,.054,.086,3900);tone(t+.006,.085,.141,1330,820,'triangle');break;
  case 'liquidation':tone(t,.44,.28,105,34,'sawtooth');tone(t,.51,.24,72,29);grit(t,.17,.13,420);break;
  case 'hit':tone(t,.164,.25,90,35);grit(t,.083,.15,780);break;
  case 'overtake':tone(t,.11,.128,620,740);tone(t+.054,.12,.143,940,1020);break;
  case 'clear':tone(t,.17,.13,392,410);tone(t+.067,.19,.15,587,623,'triangle');break;
  case 'win':[523.25,659.25,783.99].forEach((f,i)=>tone(t+i*.044,.29-i*.033,.165,f,f*1.03,i===0?'triangle':'sine'));break;
 }return true;}catch{return false;}
}
const api=Object.freeze({enabled,setEnabled,unlock,play});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueSynth=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const bps=x=>Math.round(x*10000)||0;
function rank(net,others){
 const n=bps(net),r=others.map(bps);
 return {rank:1+r.filter(v=>v>n).length,total:r.length+1,tied:r.includes(n)};
}
function reduceRoom(results){
 if(!results.length)throw Error('Empty squad');
 const len=results[0].result.equity.length;
 const aggregate=(key,fallback=0)=>Array.from({length:len},(_,i)=>results.reduce((a,{weight,result})=>a+weight*(result[key]?.[i]??fallback),0));
 return {equity:aggregate('equity'),gross:aggregate('gross'),feesByBar:aggregate('feesByBar'),trades:results.reduce((a,x)=>a+(x.weight>0?x.result.trades:0),0)};
}
function link(rooms){
 const out={equity:[1],gross:[1],feesByBar:[0],endpoints:[],roomStats:[],trades:0,costs:0,maxDD:0,net:0};
 let peak=1;
 for(const room of rooms){
  const netStart=out.equity.at(-1),grossStart=out.gross.at(-1);
  let roomPeak=1,roomDD=0;
  for(let i=1;i<room.equity.length;i++){
   roomPeak=Math.max(roomPeak,room.equity[i]);roomDD=Math.max(roomDD,1-room.equity[i]/roomPeak);
   const v=netStart*room.equity[i];
   out.equity.push(v);out.gross.push(grossStart*room.gross[i]);
   const paid=netStart*room.feesByBar[i];out.feesByBar.push(paid);out.costs+=paid;
   peak=Math.max(peak,v);out.maxDD=Math.max(out.maxDD,Math.min(1,1-v/peak));
  }
  if(netStart>0)out.trades+=room.trades;
  out.endpoints.push(out.equity.length-1);out.roomStats.push({maxDD:roomDD,survived:netStart>0&&out.equity.at(-1)>0,end:out.equity.length-1});
 }
 out.insolvent=out.equity.at(-1)<=0;out.net=out.equity.at(-1)-1;out.grossReturn=out.gross.at(-1)-1;
 out.feeDrag=out.grossReturn-out.net;
 return out;
}
function replay(E,market,sleeves,opts){
 return link(market.map(room=>reduceRoom(sleeves.map(({weight,decide})=>({weight,result:E.replay(room,decide,opts)})))));
}
// Playback only. Neither reveal pacing nor rival stamps change the simulation.
function closeRace(tick,total,playerNAV,rivalNAV){
 return Number.isInteger(tick)&&tick>=0&&tick<total&&total-tick<=25&&
  Number.isFinite(playerNAV)&&Number.isFinite(rivalNAV)&&Math.abs(playerNAV-rivalNAV)<=.015+1e-12;
}
function rivalStamp(netNAV,peakNAV,grossNAV,previous=''){
 const candidate=netNAV<=0?'LIQUIDATED':1-netNAV/peakNAV>.25?'REKT':grossNAV-netNAV>.10+1e-12?'FEE DONOR':'';
 const priority={'':0,'FEE DONOR':1,REKT:2,LIQUIDATED:3};
 return priority[candidate]>(priority[previous]??0)?candidate:previous;
}
function badge(player,ai,reference,probe=null){
 const advantage=player.net-reference.net;
 if(probe&&advantagesFlip(advantage,probe.net-probe.referenceNet))
  return {id:'overfit',name:'OVERFIT TOURIST',explain:'A lead of at least 1 pp here became a lag of at least 1 pp on a second synthetic seed. Not a diagnosis.'};
 if(ai.length&&ai.every(x=>bps(x.net)<bps(player.net)))
  return {id:'slayer',name:'AI SLAYER',explain:'Your net return is strictly above all five hand-authored presets at the displayed precision.'};
 if(player.costs>=.01||player.grossReturn>0&&player.net<=0&&player.costs>0)
  return {id:'fees',name:'FEE DONOR',explain:'Paid at least 1% of starting capital in fees, or finished below zero after a positive gross result.'};
 if(player.maxDD>.15&&player.net>0)
  return {id:'survivor',name:'DRAWDOWN SURVIVOR',explain:'Finished positive after a drawdown greater than 15%.'};
 return advantage>0?{id:'runner',name:'BENCHMARK BREAKER',explain:'Finished ahead of the net buy-and-hold curve.'}:{id:'runner',name:'DUNGEON RUNNER',explain:'Completed the simulated run.'};
}
function advantagesFlip(a,b){return a>=.01&&b<=-.01;}
const api={bps,rank,reduceRoom,link,replay,badge,closeRace,rivalStamp};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueLadder=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
/*
 * Vendor: QR Code Generator for JavaScript, qrcode-generator@1.4.4
 * Source: https://www.npmjs.com/package/qrcode-generator/v/1.4.4
 * Copyright (c) 2009 Kazuhiko Arase
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 *
 * Adaptation: vendor source wrapped in an isolated offline renderer, retaining
 * original encoding. Original UMD footer replaced with RogueQR export.
 */
(function(root){
'use strict';
//---------------------------------------------------------------------
//
// QR Code Generator for JavaScript
//
// Copyright (c) 2009 Kazuhiko Arase
//
// URL: http://www.d-project.com/
//
// Licensed under the MIT license:
//  http://www.opensource.org/licenses/mit-license.php
//
// The word 'QR Code' is registered trademark of
// DENSO WAVE INCORPORATED
//  http://www.denso-wave.com/qrcode/faqpatent-e.html
//
//---------------------------------------------------------------------

var qrcode = function() {

  //---------------------------------------------------------------------
  // qrcode
  //---------------------------------------------------------------------

  /**
   * qrcode
   * @param typeNumber 1 to 40
   * @param errorCorrectionLevel 'L','M','Q','H'
   */
  var qrcode = function(typeNumber, errorCorrectionLevel) {

    var PAD0 = 0xEC;
    var PAD1 = 0x11;

    var _typeNumber = typeNumber;
    var _errorCorrectionLevel = QRErrorCorrectionLevel[errorCorrectionLevel];
    var _modules = null;
    var _moduleCount = 0;
    var _dataCache = null;
    var _dataList = [];

    var _this = {};

    var makeImpl = function(test, maskPattern) {

      _moduleCount = _typeNumber * 4 + 17;
      _modules = function(moduleCount) {
        var modules = new Array(moduleCount);
        for (var row = 0; row < moduleCount; row += 1) {
          modules[row] = new Array(moduleCount);
          for (var col = 0; col < moduleCount; col += 1) {
            modules[row][col] = null;
          }
        }
        return modules;
      }(_moduleCount);

      setupPositionProbePattern(0, 0);
      setupPositionProbePattern(_moduleCount - 7, 0);
      setupPositionProbePattern(0, _moduleCount - 7);
      setupPositionAdjustPattern();
      setupTimingPattern();
      setupTypeInfo(test, maskPattern);

      if (_typeNumber >= 7) {
        setupTypeNumber(test);
      }

      if (_dataCache == null) {
        _dataCache = createData(_typeNumber, _errorCorrectionLevel, _dataList);
      }

      mapData(_dataCache, maskPattern);
    };

    var setupPositionProbePattern = function(row, col) {

      for (var r = -1; r <= 7; r += 1) {

        if (row + r <= -1 || _moduleCount <= row + r) continue;

        for (var c = -1; c <= 7; c += 1) {

          if (col + c <= -1 || _moduleCount <= col + c) continue;

          if ( (0 <= r && r <= 6 && (c == 0 || c == 6) )
              || (0 <= c && c <= 6 && (r == 0 || r == 6) )
              || (2 <= r && r <= 4 && 2 <= c && c <= 4) ) {
            _modules[row + r][col + c] = true;
          } else {
            _modules[row + r][col + c] = false;
          }
        }
      }
    };

    var getBestMaskPattern = function() {

      var minLostPoint = 0;
      var pattern = 0;

      for (var i = 0; i < 8; i += 1) {

        makeImpl(true, i);

        var lostPoint = QRUtil.getLostPoint(_this);

        if (i == 0 || minLostPoint > lostPoint) {
          minLostPoint = lostPoint;
          pattern = i;
        }
      }

      return pattern;
    };

    var setupTimingPattern = function() {

      for (var r = 8; r < _moduleCount - 8; r += 1) {
        if (_modules[r][6] != null) {
          continue;
        }
        _modules[r][6] = (r % 2 == 0);
      }

      for (var c = 8; c < _moduleCount - 8; c += 1) {
        if (_modules[6][c] != null) {
          continue;
        }
        _modules[6][c] = (c % 2 == 0);
      }
    };

    var setupPositionAdjustPattern = function() {

      var pos = QRUtil.getPatternPosition(_typeNumber);

      for (var i = 0; i < pos.length; i += 1) {

        for (var j = 0; j < pos.length; j += 1) {

          var row = pos[i];
          var col = pos[j];

          if (_modules[row][col] != null) {
            continue;
          }

          for (var r = -2; r <= 2; r += 1) {

            for (var c = -2; c <= 2; c += 1) {

              if (r == -2 || r == 2 || c == -2 || c == 2
                  || (r == 0 && c == 0) ) {
                _modules[row + r][col + c] = true;
              } else {
                _modules[row + r][col + c] = false;
              }
            }
          }
        }
      }
    };

    var setupTypeNumber = function(test) {

      var bits = QRUtil.getBCHTypeNumber(_typeNumber);

      for (var i = 0; i < 18; i += 1) {
        var mod = (!test && ( (bits >> i) & 1) == 1);
        _modules[Math.floor(i / 3)][i % 3 + _moduleCount - 8 - 3] = mod;
      }

      for (var i = 0; i < 18; i += 1) {
        var mod = (!test && ( (bits >> i) & 1) == 1);
        _modules[i % 3 + _moduleCount - 8 - 3][Math.floor(i / 3)] = mod;
      }
    };

    var setupTypeInfo = function(test, maskPattern) {

      var data = (_errorCorrectionLevel << 3) | maskPattern;
      var bits = QRUtil.getBCHTypeInfo(data);

      // vertical
      for (var i = 0; i < 15; i += 1) {

        var mod = (!test && ( (bits >> i) & 1) == 1);

        if (i < 6) {
          _modules[i][8] = mod;
        } else if (i < 8) {
          _modules[i + 1][8] = mod;
        } else {
          _modules[_moduleCount - 15 + i][8] = mod;
        }
      }

      // horizontal
      for (var i = 0; i < 15; i += 1) {

        var mod = (!test && ( (bits >> i) & 1) == 1);

        if (i < 8) {
          _modules[8][_moduleCount - i - 1] = mod;
        } else if (i < 9) {
          _modules[8][15 - i - 1 + 1] = mod;
        } else {
          _modules[8][15 - i - 1] = mod;
        }
      }

      // fixed module
      _modules[_moduleCount - 8][8] = (!test);
    };

    var mapData = function(data, maskPattern) {

      var inc = -1;
      var row = _moduleCount - 1;
      var bitIndex = 7;
      var byteIndex = 0;
      var maskFunc = QRUtil.getMaskFunction(maskPattern);

      for (var col = _moduleCount - 1; col > 0; col -= 2) {

        if (col == 6) col -= 1;

        while (true) {

          for (var c = 0; c < 2; c += 1) {

            if (_modules[row][col - c] == null) {

              var dark = false;

              if (byteIndex < data.length) {
                dark = ( ( (data[byteIndex] >>> bitIndex) & 1) == 1);
              }

              var mask = maskFunc(row, col - c);

              if (mask) {
                dark = !dark;
              }

              _modules[row][col - c] = dark;
              bitIndex -= 1;

              if (bitIndex == -1) {
                byteIndex += 1;
                bitIndex = 7;
              }
            }
          }

          row += inc;

          if (row < 0 || _moduleCount <= row) {
            row -= inc;
            inc = -inc;
            break;
          }
        }
      }
    };

    var createBytes = function(buffer, rsBlocks) {

      var offset = 0;

      var maxDcCount = 0;
      var maxEcCount = 0;

      var dcdata = new Array(rsBlocks.length);
      var ecdata = new Array(rsBlocks.length);

      for (var r = 0; r < rsBlocks.length; r += 1) {

        var dcCount = rsBlocks[r].dataCount;
        var ecCount = rsBlocks[r].totalCount - dcCount;

        maxDcCount = Math.max(maxDcCount, dcCount);
        maxEcCount = Math.max(maxEcCount, ecCount);

        dcdata[r] = new Array(dcCount);

        for (var i = 0; i < dcdata[r].length; i += 1) {
          dcdata[r][i] = 0xff & buffer.getBuffer()[i + offset];
        }
        offset += dcCount;

        var rsPoly = QRUtil.getErrorCorrectPolynomial(ecCount);
        var rawPoly = qrPolynomial(dcdata[r], rsPoly.getLength() - 1);

        var modPoly = rawPoly.mod(rsPoly);
        ecdata[r] = new Array(rsPoly.getLength() - 1);
        for (var i = 0; i < ecdata[r].length; i += 1) {
          var modIndex = i + modPoly.getLength() - ecdata[r].length;
          ecdata[r][i] = (modIndex >= 0)? modPoly.getAt(modIndex) : 0;
        }
      }

      var totalCodeCount = 0;
      for (var i = 0; i < rsBlocks.length; i += 1) {
        totalCodeCount += rsBlocks[i].totalCount;
      }

      var data = new Array(totalCodeCount);
      var index = 0;

      for (var i = 0; i < maxDcCount; i += 1) {
        for (var r = 0; r < rsBlocks.length; r += 1) {
          if (i < dcdata[r].length) {
            data[index] = dcdata[r][i];
            index += 1;
          }
        }
      }

      for (var i = 0; i < maxEcCount; i += 1) {
        for (var r = 0; r < rsBlocks.length; r += 1) {
          if (i < ecdata[r].length) {
            data[index] = ecdata[r][i];
            index += 1;
          }
        }
      }

      return data;
    };

    var createData = function(typeNumber, errorCorrectionLevel, dataList) {

      var rsBlocks = QRRSBlock.getRSBlocks(typeNumber, errorCorrectionLevel);

      var buffer = qrBitBuffer();

      for (var i = 0; i < dataList.length; i += 1) {
        var data = dataList[i];
        buffer.put(data.getMode(), 4);
        buffer.put(data.getLength(), QRUtil.getLengthInBits(data.getMode(), typeNumber) );
        data.write(buffer);
      }

      // calc num max data.
      var totalDataCount = 0;
      for (var i = 0; i < rsBlocks.length; i += 1) {
        totalDataCount += rsBlocks[i].dataCount;
      }

      if (buffer.getLengthInBits() > totalDataCount * 8) {
        throw 'code length overflow. ('
          + buffer.getLengthInBits()
          + '>'
          + totalDataCount * 8
          + ')';
      }

      // end code
      if (buffer.getLengthInBits() + 4 <= totalDataCount * 8) {
        buffer.put(0, 4);
      }

      // padding
      while (buffer.getLengthInBits() % 8 != 0) {
        buffer.putBit(false);
      }

      // padding
      while (true) {

        if (buffer.getLengthInBits() >= totalDataCount * 8) {
          break;
        }
        buffer.put(PAD0, 8);

        if (buffer.getLengthInBits() >= totalDataCount * 8) {
          break;
        }
        buffer.put(PAD1, 8);
      }

      return createBytes(buffer, rsBlocks);
    };

    _this.addData = function(data, mode) {

      mode = mode || 'Byte';

      var newData = null;

      switch(mode) {
      case 'Numeric' :
        newData = qrNumber(data);
        break;
      case 'Alphanumeric' :
        newData = qrAlphaNum(data);
        break;
      case 'Byte' :
        newData = qr8BitByte(data);
        break;
      case 'Kanji' :
        newData = qrKanji(data);
        break;
      default :
        throw 'mode:' + mode;
      }

      _dataList.push(newData);
      _dataCache = null;
    };

    _this.isDark = function(row, col) {
      if (row < 0 || _moduleCount <= row || col < 0 || _moduleCount <= col) {
        throw row + ',' + col;
      }
      return _modules[row][col];
    };

    _this.getModuleCount = function() {
      return _moduleCount;
    };

    _this.make = function() {
      if (_typeNumber < 1) {
        var typeNumber = 1;

        for (; typeNumber < 40; typeNumber++) {
          var rsBlocks = QRRSBlock.getRSBlocks(typeNumber, _errorCorrectionLevel);
          var buffer = qrBitBuffer();

          for (var i = 0; i < _dataList.length; i++) {
            var data = _dataList[i];
            buffer.put(data.getMode(), 4);
            buffer.put(data.getLength(), QRUtil.getLengthInBits(data.getMode(), typeNumber) );
            data.write(buffer);
          }

          var totalDataCount = 0;
          for (var i = 0; i < rsBlocks.length; i++) {
            totalDataCount += rsBlocks[i].dataCount;
          }

          if (buffer.getLengthInBits() <= totalDataCount * 8) {
            break;
          }
        }

        _typeNumber = typeNumber;
      }

      makeImpl(false, getBestMaskPattern() );
    };

    _this.createTableTag = function(cellSize, margin) {

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      var qrHtml = '';

      qrHtml += '<table style="';
      qrHtml += ' border-width: 0px; border-style: none;';
      qrHtml += ' border-collapse: collapse;';
      qrHtml += ' padding: 0px; margin: ' + margin + 'px;';
      qrHtml += '">';
      qrHtml += '<tbody>';

      for (var r = 0; r < _this.getModuleCount(); r += 1) {

        qrHtml += '<tr>';

        for (var c = 0; c < _this.getModuleCount(); c += 1) {
          qrHtml += '<td style="';
          qrHtml += ' border-width: 0px; border-style: none;';
          qrHtml += ' border-collapse: collapse;';
          qrHtml += ' padding: 0px; margin: 0px;';
          qrHtml += ' width: ' + cellSize + 'px;';
          qrHtml += ' height: ' + cellSize + 'px;';
          qrHtml += ' background-color: ';
          qrHtml += _this.isDark(r, c)? '#000000' : '#ffffff';
          qrHtml += ';';
          qrHtml += '"/>';
        }

        qrHtml += '</tr>';
      }

      qrHtml += '</tbody>';
      qrHtml += '</table>';

      return qrHtml;
    };

    _this.createSvgTag = function(cellSize, margin, alt, title) {

      var opts = {};
      if (typeof arguments[0] == 'object') {
        // Called by options.
        opts = arguments[0];
        // overwrite cellSize and margin.
        cellSize = opts.cellSize;
        margin = opts.margin;
        alt = opts.alt;
        title = opts.title;
      }

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      // Compose alt property surrogate
      alt = (typeof alt === 'string') ? {text: alt} : alt || {};
      alt.text = alt.text || null;
      alt.id = (alt.text) ? alt.id || 'qrcode-description' : null;

      // Compose title property surrogate
      title = (typeof title === 'string') ? {text: title} : title || {};
      title.text = title.text || null;
      title.id = (title.text) ? title.id || 'qrcode-title' : null;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var c, mc, r, mr, qrSvg='', rect;

      rect = 'l' + cellSize + ',0 0,' + cellSize +
        ' -' + cellSize + ',0 0,-' + cellSize + 'z ';

      qrSvg += '<svg version="1.1" xmlns="http://www.w3.org/2000/svg"';
      qrSvg += !opts.scalable ? ' width="' + size + 'px" height="' + size + 'px"' : '';
      qrSvg += ' viewBox="0 0 ' + size + ' ' + size + '" ';
      qrSvg += ' preserveAspectRatio="xMinYMin meet"';
      qrSvg += (title.text || alt.text) ? ' role="img" aria-labelledby="' +
          escapeXml([title.id, alt.id].join(' ').trim() ) + '"' : '';
      qrSvg += '>';
      qrSvg += (title.text) ? '<title id="' + escapeXml(title.id) + '">' +
          escapeXml(title.text) + '</title>' : '';
      qrSvg += (alt.text) ? '<description id="' + escapeXml(alt.id) + '">' +
          escapeXml(alt.text) + '</description>' : '';
      qrSvg += '<rect width="100%" height="100%" fill="white" cx="0" cy="0"/>';
      qrSvg += '<path d="';

      for (r = 0; r < _this.getModuleCount(); r += 1) {
        mr = r * cellSize + margin;
        for (c = 0; c < _this.getModuleCount(); c += 1) {
          if (_this.isDark(r, c) ) {
            mc = c*cellSize+margin;
            qrSvg += 'M' + mc + ',' + mr + rect;
          }
        }
      }

      qrSvg += '" stroke="transparent" fill="black"/>';
      qrSvg += '</svg>';

      return qrSvg;
    };

    _this.createDataURL = function(cellSize, margin) {

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var min = margin;
      var max = size - margin;

      return createDataURL(size, size, function(x, y) {
        if (min <= x && x < max && min <= y && y < max) {
          var c = Math.floor( (x - min) / cellSize);
          var r = Math.floor( (y - min) / cellSize);
          return _this.isDark(r, c)? 0 : 1;
        } else {
          return 1;
        }
      } );
    };

    _this.createImgTag = function(cellSize, margin, alt) {

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;

      var img = '';
      img += '<img';
      img += '\u0020src="';
      img += _this.createDataURL(cellSize, margin);
      img += '"';
      img += '\u0020width="';
      img += size;
      img += '"';
      img += '\u0020height="';
      img += size;
      img += '"';
      if (alt) {
        img += '\u0020alt="';
        img += escapeXml(alt);
        img += '"';
      }
      img += '/>';

      return img;
    };

    var escapeXml = function(s) {
      var escaped = '';
      for (var i = 0; i < s.length; i += 1) {
        var c = s.charAt(i);
        switch(c) {
        case '<': escaped += '&lt;'; break;
        case '>': escaped += '&gt;'; break;
        case '&': escaped += '&amp;'; break;
        case '"': escaped += '&quot;'; break;
        default : escaped += c; break;
        }
      }
      return escaped;
    };

    var _createHalfASCII = function(margin) {
      var cellSize = 1;
      margin = (typeof margin == 'undefined')? cellSize * 2 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var min = margin;
      var max = size - margin;

      var y, x, r1, r2, p;

      var blocks = {
        '██': '█',
        '█ ': '▀',
        ' █': '▄',
        '  ': ' '
      };

      var blocksLastLineNoMargin = {
        '██': '▀',
        '█ ': '▀',
        ' █': ' ',
        '  ': ' '
      };

      var ascii = '';
      for (y = 0; y < size; y += 2) {
        r1 = Math.floor((y - min) / cellSize);
        r2 = Math.floor((y + 1 - min) / cellSize);
        for (x = 0; x < size; x += 1) {
          p = '█';

          if (min <= x && x < max && min <= y && y < max && _this.isDark(r1, Math.floor((x - min) / cellSize))) {
            p = ' ';
          }

          if (min <= x && x < max && min <= y+1 && y+1 < max && _this.isDark(r2, Math.floor((x - min) / cellSize))) {
            p += ' ';
          }
          else {
            p += '█';
          }

          // Output 2 characters per pixel, to create full square. 1 character per pixels gives only half width of square.
          ascii += (margin < 1 && y+1 >= max) ? blocksLastLineNoMargin[p] : blocks[p];
        }

        ascii += '\n';
      }

      if (size % 2 && margin > 0) {
        return ascii.substring(0, ascii.length - size - 1) + Array(size+1).join('▀');
      }

      return ascii.substring(0, ascii.length-1);
    };

    _this.createASCII = function(cellSize, margin) {
      cellSize = cellSize || 1;

      if (cellSize < 2) {
        return _createHalfASCII(margin);
      }

      cellSize -= 1;
      margin = (typeof margin == 'undefined')? cellSize * 2 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var min = margin;
      var max = size - margin;

      var y, x, r, p;

      var white = Array(cellSize+1).join('██');
      var black = Array(cellSize+1).join('  ');

      var ascii = '';
      var line = '';
      for (y = 0; y < size; y += 1) {
        r = Math.floor( (y - min) / cellSize);
        line = '';
        for (x = 0; x < size; x += 1) {
          p = 1;

          if (min <= x && x < max && min <= y && y < max && _this.isDark(r, Math.floor((x - min) / cellSize))) {
            p = 0;
          }

          // Output 2 characters per pixel, to create full square. 1 character per pixels gives only half width of square.
          line += p ? white : black;
        }

        for (r = 0; r < cellSize; r += 1) {
          ascii += line + '\n';
        }
      }

      return ascii.substring(0, ascii.length-1);
    };

    _this.renderTo2dContext = function(context, cellSize) {
      cellSize = cellSize || 2;
      var length = _this.getModuleCount();
      for (var row = 0; row < length; row++) {
        for (var col = 0; col < length; col++) {
          context.fillStyle = _this.isDark(row, col) ? 'black' : 'white';
          context.fillRect(row * cellSize, col * cellSize, cellSize, cellSize);
        }
      }
    }

    return _this;
  };

  //---------------------------------------------------------------------
  // qrcode.stringToBytes
  //---------------------------------------------------------------------

  qrcode.stringToBytesFuncs = {
    'default' : function(s) {
      var bytes = [];
      for (var i = 0; i < s.length; i += 1) {
        var c = s.charCodeAt(i);
        bytes.push(c & 0xff);
      }
      return bytes;
    }
  };

  qrcode.stringToBytes = qrcode.stringToBytesFuncs['default'];

  //---------------------------------------------------------------------
  // qrcode.createStringToBytes
  //---------------------------------------------------------------------

  /**
   * @param unicodeData base64 string of byte array.
   * [16bit Unicode],[16bit Bytes], ...
   * @param numChars
   */
  qrcode.createStringToBytes = function(unicodeData, numChars) {

    // create conversion map.

    var unicodeMap = function() {

      var bin = base64DecodeInputStream(unicodeData);
      var read = function() {
        var b = bin.read();
        if (b == -1) throw 'eof';
        return b;
      };

      var count = 0;
      var unicodeMap = {};
      while (true) {
        var b0 = bin.read();
        if (b0 == -1) break;
        var b1 = read();
        var b2 = read();
        var b3 = read();
        var k = String.fromCharCode( (b0 << 8) | b1);
        var v = (b2 << 8) | b3;
        unicodeMap[k] = v;
        count += 1;
      }
      if (count != numChars) {
        throw count + ' != ' + numChars;
      }

      return unicodeMap;
    }();

    var unknownChar = '?'.charCodeAt(0);

    return function(s) {
      var bytes = [];
      for (var i = 0; i < s.length; i += 1) {
        var c = s.charCodeAt(i);
        if (c < 128) {
          bytes.push(c);
        } else {
          var b = unicodeMap[s.charAt(i)];
          if (typeof b == 'number') {
            if ( (b & 0xff) == b) {
              // 1byte
              bytes.push(b);
            } else {
              // 2bytes
              bytes.push(b >>> 8);
              bytes.push(b & 0xff);
            }
          } else {
            bytes.push(unknownChar);
          }
        }
      }
      return bytes;
    };
  };

  //---------------------------------------------------------------------
  // QRMode
  //---------------------------------------------------------------------

  var QRMode = {
    MODE_NUMBER :    1 << 0,
    MODE_ALPHA_NUM : 1 << 1,
    MODE_8BIT_BYTE : 1 << 2,
    MODE_KANJI :     1 << 3
  };

  //---------------------------------------------------------------------
  // QRErrorCorrectionLevel
  //---------------------------------------------------------------------

  var QRErrorCorrectionLevel = {
    L : 1,
    M : 0,
    Q : 3,
    H : 2
  };

  //---------------------------------------------------------------------
  // QRMaskPattern
  //---------------------------------------------------------------------

  var QRMaskPattern = {
    PATTERN000 : 0,
    PATTERN001 : 1,
    PATTERN010 : 2,
    PATTERN011 : 3,
    PATTERN100 : 4,
    PATTERN101 : 5,
    PATTERN110 : 6,
    PATTERN111 : 7
  };

  //---------------------------------------------------------------------
  // QRUtil
  //---------------------------------------------------------------------

  var QRUtil = function() {

    var PATTERN_POSITION_TABLE = [
      [],
      [6, 18],
      [6, 22],
      [6, 26],
      [6, 30],
      [6, 34],
      [6, 22, 38],
      [6, 24, 42],
      [6, 26, 46],
      [6, 28, 50],
      [6, 30, 54],
      [6, 32, 58],
      [6, 34, 62],
      [6, 26, 46, 66],
      [6, 26, 48, 70],
      [6, 26, 50, 74],
      [6, 30, 54, 78],
      [6, 30, 56, 82],
      [6, 30, 58, 86],
      [6, 34, 62, 90],
      [6, 28, 50, 72, 94],
      [6, 26, 50, 74, 98],
      [6, 30, 54, 78, 102],
      [6, 28, 54, 80, 106],
      [6, 32, 58, 84, 110],
      [6, 30, 58, 86, 114],
      [6, 34, 62, 90, 118],
      [6, 26, 50, 74, 98, 122],
      [6, 30, 54, 78, 102, 126],
      [6, 26, 52, 78, 104, 130],
      [6, 30, 56, 82, 108, 134],
      [6, 34, 60, 86, 112, 138],
      [6, 30, 58, 86, 114, 142],
      [6, 34, 62, 90, 118, 146],
      [6, 30, 54, 78, 102, 126, 150],
      [6, 24, 50, 76, 102, 128, 154],
      [6, 28, 54, 80, 106, 132, 158],
      [6, 32, 58, 84, 110, 136, 162],
      [6, 26, 54, 82, 110, 138, 166],
      [6, 30, 58, 86, 114, 142, 170]
    ];
    var G15 = (1 << 10) | (1 << 8) | (1 << 5) | (1 << 4) | (1 << 2) | (1 << 1) | (1 << 0);
    var G18 = (1 << 12) | (1 << 11) | (1 << 10) | (1 << 9) | (1 << 8) | (1 << 5) | (1 << 2) | (1 << 0);
    var G15_MASK = (1 << 14) | (1 << 12) | (1 << 10) | (1 << 4) | (1 << 1);

    var _this = {};

    var getBCHDigit = function(data) {
      var digit = 0;
      while (data != 0) {
        digit += 1;
        data >>>= 1;
      }
      return digit;
    };

    _this.getBCHTypeInfo = function(data) {
      var d = data << 10;
      while (getBCHDigit(d) - getBCHDigit(G15) >= 0) {
        d ^= (G15 << (getBCHDigit(d) - getBCHDigit(G15) ) );
      }
      return ( (data << 10) | d) ^ G15_MASK;
    };

    _this.getBCHTypeNumber = function(data) {
      var d = data << 12;
      while (getBCHDigit(d) - getBCHDigit(G18) >= 0) {
        d ^= (G18 << (getBCHDigit(d) - getBCHDigit(G18) ) );
      }
      return (data << 12) | d;
    };

    _this.getPatternPosition = function(typeNumber) {
      return PATTERN_POSITION_TABLE[typeNumber - 1];
    };

    _this.getMaskFunction = function(maskPattern) {

      switch (maskPattern) {

      case QRMaskPattern.PATTERN000 :
        return function(i, j) { return (i + j) % 2 == 0; };
      case QRMaskPattern.PATTERN001 :
        return function(i, j) { return i % 2 == 0; };
      case QRMaskPattern.PATTERN010 :
        return function(i, j) { return j % 3 == 0; };
      case QRMaskPattern.PATTERN011 :
        return function(i, j) { return (i + j) % 3 == 0; };
      case QRMaskPattern.PATTERN100 :
        return function(i, j) { return (Math.floor(i / 2) + Math.floor(j / 3) ) % 2 == 0; };
      case QRMaskPattern.PATTERN101 :
        return function(i, j) { return (i * j) % 2 + (i * j) % 3 == 0; };
      case QRMaskPattern.PATTERN110 :
        return function(i, j) { return ( (i * j) % 2 + (i * j) % 3) % 2 == 0; };
      case QRMaskPattern.PATTERN111 :
        return function(i, j) { return ( (i * j) % 3 + (i + j) % 2) % 2 == 0; };

      default :
        throw 'bad maskPattern:' + maskPattern;
      }
    };

    _this.getErrorCorrectPolynomial = function(errorCorrectLength) {
      var a = qrPolynomial([1], 0);
      for (var i = 0; i < errorCorrectLength; i += 1) {
        a = a.multiply(qrPolynomial([1, QRMath.gexp(i)], 0) );
      }
      return a;
    };

    _this.getLengthInBits = function(mode, type) {

      if (1 <= type && type < 10) {

        // 1 - 9

        switch(mode) {
        case QRMode.MODE_NUMBER    : return 10;
        case QRMode.MODE_ALPHA_NUM : return 9;
        case QRMode.MODE_8BIT_BYTE : return 8;
        case QRMode.MODE_KANJI     : return 8;
        default :
          throw 'mode:' + mode;
        }

      } else if (type < 27) {

        // 10 - 26

        switch(mode) {
        case QRMode.MODE_NUMBER    : return 12;
        case QRMode.MODE_ALPHA_NUM : return 11;
        case QRMode.MODE_8BIT_BYTE : return 16;
        case QRMode.MODE_KANJI     : return 10;
        default :
          throw 'mode:' + mode;
        }

      } else if (type < 41) {

        // 27 - 40

        switch(mode) {
        case QRMode.MODE_NUMBER    : return 14;
        case QRMode.MODE_ALPHA_NUM : return 13;
        case QRMode.MODE_8BIT_BYTE : return 16;
        case QRMode.MODE_KANJI     : return 12;
        default :
          throw 'mode:' + mode;
        }

      } else {
        throw 'type:' + type;
      }
    };

    _this.getLostPoint = function(qrcode) {

      var moduleCount = qrcode.getModuleCount();

      var lostPoint = 0;

      // LEVEL1

      for (var row = 0; row < moduleCount; row += 1) {
        for (var col = 0; col < moduleCount; col += 1) {

          var sameCount = 0;
          var dark = qrcode.isDark(row, col);

          for (var r = -1; r <= 1; r += 1) {

            if (row + r < 0 || moduleCount <= row + r) {
              continue;
            }

            for (var c = -1; c <= 1; c += 1) {

              if (col + c < 0 || moduleCount <= col + c) {
                continue;
              }

              if (r == 0 && c == 0) {
                continue;
              }

              if (dark == qrcode.isDark(row + r, col + c) ) {
                sameCount += 1;
              }
            }
          }

          if (sameCount > 5) {
            lostPoint += (3 + sameCount - 5);
          }
        }
      };

      // LEVEL2

      for (var row = 0; row < moduleCount - 1; row += 1) {
        for (var col = 0; col < moduleCount - 1; col += 1) {
          var count = 0;
          if (qrcode.isDark(row, col) ) count += 1;
          if (qrcode.isDark(row + 1, col) ) count += 1;
          if (qrcode.isDark(row, col + 1) ) count += 1;
          if (qrcode.isDark(row + 1, col + 1) ) count += 1;
          if (count == 0 || count == 4) {
            lostPoint += 3;
          }
        }
      }

      // LEVEL3

      for (var row = 0; row < moduleCount; row += 1) {
        for (var col = 0; col < moduleCount - 6; col += 1) {
          if (qrcode.isDark(row, col)
              && !qrcode.isDark(row, col + 1)
              &&  qrcode.isDark(row, col + 2)
              &&  qrcode.isDark(row, col + 3)
              &&  qrcode.isDark(row, col + 4)
              && !qrcode.isDark(row, col + 5)
              &&  qrcode.isDark(row, col + 6) ) {
            lostPoint += 40;
          }
        }
      }

      for (var col = 0; col < moduleCount; col += 1) {
        for (var row = 0; row < moduleCount - 6; row += 1) {
          if (qrcode.isDark(row, col)
              && !qrcode.isDark(row + 1, col)
              &&  qrcode.isDark(row + 2, col)
              &&  qrcode.isDark(row + 3, col)
              &&  qrcode.isDark(row + 4, col)
              && !qrcode.isDark(row + 5, col)
              &&  qrcode.isDark(row + 6, col) ) {
            lostPoint += 40;
          }
        }
      }

      // LEVEL4

      var darkCount = 0;

      for (var col = 0; col < moduleCount; col += 1) {
        for (var row = 0; row < moduleCount; row += 1) {
          if (qrcode.isDark(row, col) ) {
            darkCount += 1;
          }
        }
      }

      var ratio = Math.abs(100 * darkCount / moduleCount / moduleCount - 50) / 5;
      lostPoint += ratio * 10;

      return lostPoint;
    };

    return _this;
  }();

  //---------------------------------------------------------------------
  // QRMath
  //---------------------------------------------------------------------

  var QRMath = function() {

    var EXP_TABLE = new Array(256);
    var LOG_TABLE = new Array(256);

    // initialize tables
    for (var i = 0; i < 8; i += 1) {
      EXP_TABLE[i] = 1 << i;
    }
    for (var i = 8; i < 256; i += 1) {
      EXP_TABLE[i] = EXP_TABLE[i - 4]
        ^ EXP_TABLE[i - 5]
        ^ EXP_TABLE[i - 6]
        ^ EXP_TABLE[i - 8];
    }
    for (var i = 0; i < 255; i += 1) {
      LOG_TABLE[EXP_TABLE[i] ] = i;
    }

    var _this = {};

    _this.glog = function(n) {

      if (n < 1) {
        throw 'glog(' + n + ')';
      }

      return LOG_TABLE[n];
    };

    _this.gexp = function(n) {

      while (n < 0) {
        n += 255;
      }

      while (n >= 256) {
        n -= 255;
      }

      return EXP_TABLE[n];
    };

    return _this;
  }();

  //---------------------------------------------------------------------
  // qrPolynomial
  //---------------------------------------------------------------------

  function qrPolynomial(num, shift) {

    if (typeof num.length == 'undefined') {
      throw num.length + '/' + shift;
    }

    var _num = function() {
      var offset = 0;
      while (offset < num.length && num[offset] == 0) {
        offset += 1;
      }
      var _num = new Array(num.length - offset + shift);
      for (var i = 0; i < num.length - offset; i += 1) {
        _num[i] = num[i + offset];
      }
      return _num;
    }();

    var _this = {};

    _this.getAt = function(index) {
      return _num[index];
    };

    _this.getLength = function() {
      return _num.length;
    };

    _this.multiply = function(e) {

      var num = new Array(_this.getLength() + e.getLength() - 1);

      for (var i = 0; i < _this.getLength(); i += 1) {
        for (var j = 0; j < e.getLength(); j += 1) {
          num[i + j] ^= QRMath.gexp(QRMath.glog(_this.getAt(i) ) + QRMath.glog(e.getAt(j) ) );
        }
      }

      return qrPolynomial(num, 0);
    };

    _this.mod = function(e) {

      if (_this.getLength() - e.getLength() < 0) {
        return _this;
      }

      var ratio = QRMath.glog(_this.getAt(0) ) - QRMath.glog(e.getAt(0) );

      var num = new Array(_this.getLength() );
      for (var i = 0; i < _this.getLength(); i += 1) {
        num[i] = _this.getAt(i);
      }

      for (var i = 0; i < e.getLength(); i += 1) {
        num[i] ^= QRMath.gexp(QRMath.glog(e.getAt(i) ) + ratio);
      }

      // recursive call
      return qrPolynomial(num, 0).mod(e);
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // QRRSBlock
  //---------------------------------------------------------------------

  var QRRSBlock = function() {

    var RS_BLOCK_TABLE = [

      // L
      // M
      // Q
      // H

      // 1
      [1, 26, 19],
      [1, 26, 16],
      [1, 26, 13],
      [1, 26, 9],

      // 2
      [1, 44, 34],
      [1, 44, 28],
      [1, 44, 22],
      [1, 44, 16],

      // 3
      [1, 70, 55],
      [1, 70, 44],
      [2, 35, 17],
      [2, 35, 13],

      // 4
      [1, 100, 80],
      [2, 50, 32],
      [2, 50, 24],
      [4, 25, 9],

      // 5
      [1, 134, 108],
      [2, 67, 43],
      [2, 33, 15, 2, 34, 16],
      [2, 33, 11, 2, 34, 12],

      // 6
      [2, 86, 68],
      [4, 43, 27],
      [4, 43, 19],
      [4, 43, 15],

      // 7
      [2, 98, 78],
      [4, 49, 31],
      [2, 32, 14, 4, 33, 15],
      [4, 39, 13, 1, 40, 14],

      // 8
      [2, 121, 97],
      [2, 60, 38, 2, 61, 39],
      [4, 40, 18, 2, 41, 19],
      [4, 40, 14, 2, 41, 15],

      // 9
      [2, 146, 116],
      [3, 58, 36, 2, 59, 37],
      [4, 36, 16, 4, 37, 17],
      [4, 36, 12, 4, 37, 13],

      // 10
      [2, 86, 68, 2, 87, 69],
      [4, 69, 43, 1, 70, 44],
      [6, 43, 19, 2, 44, 20],
      [6, 43, 15, 2, 44, 16],

      // 11
      [4, 101, 81],
      [1, 80, 50, 4, 81, 51],
      [4, 50, 22, 4, 51, 23],
      [3, 36, 12, 8, 37, 13],

      // 12
      [2, 116, 92, 2, 117, 93],
      [6, 58, 36, 2, 59, 37],
      [4, 46, 20, 6, 47, 21],
      [7, 42, 14, 4, 43, 15],

      // 13
      [4, 133, 107],
      [8, 59, 37, 1, 60, 38],
      [8, 44, 20, 4, 45, 21],
      [12, 33, 11, 4, 34, 12],

      // 14
      [3, 145, 115, 1, 146, 116],
      [4, 64, 40, 5, 65, 41],
      [11, 36, 16, 5, 37, 17],
      [11, 36, 12, 5, 37, 13],

      // 15
      [5, 109, 87, 1, 110, 88],
      [5, 65, 41, 5, 66, 42],
      [5, 54, 24, 7, 55, 25],
      [11, 36, 12, 7, 37, 13],

      // 16
      [5, 122, 98, 1, 123, 99],
      [7, 73, 45, 3, 74, 46],
      [15, 43, 19, 2, 44, 20],
      [3, 45, 15, 13, 46, 16],

      // 17
      [1, 135, 107, 5, 136, 108],
      [10, 74, 46, 1, 75, 47],
      [1, 50, 22, 15, 51, 23],
      [2, 42, 14, 17, 43, 15],

      // 18
      [5, 150, 120, 1, 151, 121],
      [9, 69, 43, 4, 70, 44],
      [17, 50, 22, 1, 51, 23],
      [2, 42, 14, 19, 43, 15],

      // 19
      [3, 141, 113, 4, 142, 114],
      [3, 70, 44, 11, 71, 45],
      [17, 47, 21, 4, 48, 22],
      [9, 39, 13, 16, 40, 14],

      // 20
      [3, 135, 107, 5, 136, 108],
      [3, 67, 41, 13, 68, 42],
      [15, 54, 24, 5, 55, 25],
      [15, 43, 15, 10, 44, 16],

      // 21
      [4, 144, 116, 4, 145, 117],
      [17, 68, 42],
      [17, 50, 22, 6, 51, 23],
      [19, 46, 16, 6, 47, 17],

      // 22
      [2, 139, 111, 7, 140, 112],
      [17, 74, 46],
      [7, 54, 24, 16, 55, 25],
      [34, 37, 13],

      // 23
      [4, 151, 121, 5, 152, 122],
      [4, 75, 47, 14, 76, 48],
      [11, 54, 24, 14, 55, 25],
      [16, 45, 15, 14, 46, 16],

      // 24
      [6, 147, 117, 4, 148, 118],
      [6, 73, 45, 14, 74, 46],
      [11, 54, 24, 16, 55, 25],
      [30, 46, 16, 2, 47, 17],

      // 25
      [8, 132, 106, 4, 133, 107],
      [8, 75, 47, 13, 76, 48],
      [7, 54, 24, 22, 55, 25],
      [22, 45, 15, 13, 46, 16],

      // 26
      [10, 142, 114, 2, 143, 115],
      [19, 74, 46, 4, 75, 47],
      [28, 50, 22, 6, 51, 23],
      [33, 46, 16, 4, 47, 17],

      // 27
      [8, 152, 122, 4, 153, 123],
      [22, 73, 45, 3, 74, 46],
      [8, 53, 23, 26, 54, 24],
      [12, 45, 15, 28, 46, 16],

      // 28
      [3, 147, 117, 10, 148, 118],
      [3, 73, 45, 23, 74, 46],
      [4, 54, 24, 31, 55, 25],
      [11, 45, 15, 31, 46, 16],

      // 29
      [7, 146, 116, 7, 147, 117],
      [21, 73, 45, 7, 74, 46],
      [1, 53, 23, 37, 54, 24],
      [19, 45, 15, 26, 46, 16],

      // 30
      [5, 145, 115, 10, 146, 116],
      [19, 75, 47, 10, 76, 48],
      [15, 54, 24, 25, 55, 25],
      [23, 45, 15, 25, 46, 16],

      // 31
      [13, 145, 115, 3, 146, 116],
      [2, 74, 46, 29, 75, 47],
      [42, 54, 24, 1, 55, 25],
      [23, 45, 15, 28, 46, 16],

      // 32
      [17, 145, 115],
      [10, 74, 46, 23, 75, 47],
      [10, 54, 24, 35, 55, 25],
      [19, 45, 15, 35, 46, 16],

      // 33
      [17, 145, 115, 1, 146, 116],
      [14, 74, 46, 21, 75, 47],
      [29, 54, 24, 19, 55, 25],
      [11, 45, 15, 46, 46, 16],

      // 34
      [13, 145, 115, 6, 146, 116],
      [14, 74, 46, 23, 75, 47],
      [44, 54, 24, 7, 55, 25],
      [59, 46, 16, 1, 47, 17],

      // 35
      [12, 151, 121, 7, 152, 122],
      [12, 75, 47, 26, 76, 48],
      [39, 54, 24, 14, 55, 25],
      [22, 45, 15, 41, 46, 16],

      // 36
      [6, 151, 121, 14, 152, 122],
      [6, 75, 47, 34, 76, 48],
      [46, 54, 24, 10, 55, 25],
      [2, 45, 15, 64, 46, 16],

      // 37
      [17, 152, 122, 4, 153, 123],
      [29, 74, 46, 14, 75, 47],
      [49, 54, 24, 10, 55, 25],
      [24, 45, 15, 46, 46, 16],

      // 38
      [4, 152, 122, 18, 153, 123],
      [13, 74, 46, 32, 75, 47],
      [48, 54, 24, 14, 55, 25],
      [42, 45, 15, 32, 46, 16],

      // 39
      [20, 147, 117, 4, 148, 118],
      [40, 75, 47, 7, 76, 48],
      [43, 54, 24, 22, 55, 25],
      [10, 45, 15, 67, 46, 16],

      // 40
      [19, 148, 118, 6, 149, 119],
      [18, 75, 47, 31, 76, 48],
      [34, 54, 24, 34, 55, 25],
      [20, 45, 15, 61, 46, 16]
    ];

    var qrRSBlock = function(totalCount, dataCount) {
      var _this = {};
      _this.totalCount = totalCount;
      _this.dataCount = dataCount;
      return _this;
    };

    var _this = {};

    var getRsBlockTable = function(typeNumber, errorCorrectionLevel) {

      switch(errorCorrectionLevel) {
      case QRErrorCorrectionLevel.L :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 0];
      case QRErrorCorrectionLevel.M :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 1];
      case QRErrorCorrectionLevel.Q :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 2];
      case QRErrorCorrectionLevel.H :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 3];
      default :
        return undefined;
      }
    };

    _this.getRSBlocks = function(typeNumber, errorCorrectionLevel) {

      var rsBlock = getRsBlockTable(typeNumber, errorCorrectionLevel);

      if (typeof rsBlock == 'undefined') {
        throw 'bad rs block @ typeNumber:' + typeNumber +
            '/errorCorrectionLevel:' + errorCorrectionLevel;
      }

      var length = rsBlock.length / 3;

      var list = [];

      for (var i = 0; i < length; i += 1) {

        var count = rsBlock[i * 3 + 0];
        var totalCount = rsBlock[i * 3 + 1];
        var dataCount = rsBlock[i * 3 + 2];

        for (var j = 0; j < count; j += 1) {
          list.push(qrRSBlock(totalCount, dataCount) );
        }
      }

      return list;
    };

    return _this;
  }();

  //---------------------------------------------------------------------
  // qrBitBuffer
  //---------------------------------------------------------------------

  var qrBitBuffer = function() {

    var _buffer = [];
    var _length = 0;

    var _this = {};

    _this.getBuffer = function() {
      return _buffer;
    };

    _this.getAt = function(index) {
      var bufIndex = Math.floor(index / 8);
      return ( (_buffer[bufIndex] >>> (7 - index % 8) ) & 1) == 1;
    };

    _this.put = function(num, length) {
      for (var i = 0; i < length; i += 1) {
        _this.putBit( ( (num >>> (length - i - 1) ) & 1) == 1);
      }
    };

    _this.getLengthInBits = function() {
      return _length;
    };

    _this.putBit = function(bit) {

      var bufIndex = Math.floor(_length / 8);
      if (_buffer.length <= bufIndex) {
        _buffer.push(0);
      }

      if (bit) {
        _buffer[bufIndex] |= (0x80 >>> (_length % 8) );
      }

      _length += 1;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qrNumber
  //---------------------------------------------------------------------

  var qrNumber = function(data) {

    var _mode = QRMode.MODE_NUMBER;
    var _data = data;

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return _data.length;
    };

    _this.write = function(buffer) {

      var data = _data;

      var i = 0;

      while (i + 2 < data.length) {
        buffer.put(strToNum(data.substring(i, i + 3) ), 10);
        i += 3;
      }

      if (i < data.length) {
        if (data.length - i == 1) {
          buffer.put(strToNum(data.substring(i, i + 1) ), 4);
        } else if (data.length - i == 2) {
          buffer.put(strToNum(data.substring(i, i + 2) ), 7);
        }
      }
    };

    var strToNum = function(s) {
      var num = 0;
      for (var i = 0; i < s.length; i += 1) {
        num = num * 10 + chatToNum(s.charAt(i) );
      }
      return num;
    };

    var chatToNum = function(c) {
      if ('0' <= c && c <= '9') {
        return c.charCodeAt(0) - '0'.charCodeAt(0);
      }
      throw 'illegal char :' + c;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qrAlphaNum
  //---------------------------------------------------------------------

  var qrAlphaNum = function(data) {

    var _mode = QRMode.MODE_ALPHA_NUM;
    var _data = data;

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return _data.length;
    };

    _this.write = function(buffer) {

      var s = _data;

      var i = 0;

      while (i + 1 < s.length) {
        buffer.put(
          getCode(s.charAt(i) ) * 45 +
          getCode(s.charAt(i + 1) ), 11);
        i += 2;
      }

      if (i < s.length) {
        buffer.put(getCode(s.charAt(i) ), 6);
      }
    };

    var getCode = function(c) {

      if ('0' <= c && c <= '9') {
        return c.charCodeAt(0) - '0'.charCodeAt(0);
      } else if ('A' <= c && c <= 'Z') {
        return c.charCodeAt(0) - 'A'.charCodeAt(0) + 10;
      } else {
        switch (c) {
        case ' ' : return 36;
        case '$' : return 37;
        case '%' : return 38;
        case '*' : return 39;
        case '+' : return 40;
        case '-' : return 41;
        case '.' : return 42;
        case '/' : return 43;
        case ':' : return 44;
        default :
          throw 'illegal char :' + c;
        }
      }
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qr8BitByte
  //---------------------------------------------------------------------

  var qr8BitByte = function(data) {

    var _mode = QRMode.MODE_8BIT_BYTE;
    var _data = data;
    var _bytes = qrcode.stringToBytes(data);

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return _bytes.length;
    };

    _this.write = function(buffer) {
      for (var i = 0; i < _bytes.length; i += 1) {
        buffer.put(_bytes[i], 8);
      }
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qrKanji
  //---------------------------------------------------------------------

  var qrKanji = function(data) {

    var _mode = QRMode.MODE_KANJI;
    var _data = data;

    var stringToBytes = qrcode.stringToBytesFuncs['SJIS'];
    if (!stringToBytes) {
      throw 'sjis not supported.';
    }
    !function(c, code) {
      // self test for sjis support.
      var test = stringToBytes(c);
      if (test.length != 2 || ( (test[0] << 8) | test[1]) != code) {
        throw 'sjis not supported.';
      }
    }('\u53cb', 0x9746);

    var _bytes = stringToBytes(data);

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return ~~(_bytes.length / 2);
    };

    _this.write = function(buffer) {

      var data = _bytes;

      var i = 0;

      while (i + 1 < data.length) {

        var c = ( (0xff & data[i]) << 8) | (0xff & data[i + 1]);

        if (0x8140 <= c && c <= 0x9FFC) {
          c -= 0x8140;
        } else if (0xE040 <= c && c <= 0xEBBF) {
          c -= 0xC140;
        } else {
          throw 'illegal char at ' + (i + 1) + '/' + c;
        }

        c = ( (c >>> 8) & 0xff) * 0xC0 + (c & 0xff);

        buffer.put(c, 13);

        i += 2;
      }

      if (i < data.length) {
        throw 'illegal char at ' + (i + 1);
      }
    };

    return _this;
  };

  //=====================================================================
  // GIF Support etc.
  //

  //---------------------------------------------------------------------
  // byteArrayOutputStream
  //---------------------------------------------------------------------

  var byteArrayOutputStream = function() {

    var _bytes = [];

    var _this = {};

    _this.writeByte = function(b) {
      _bytes.push(b & 0xff);
    };

    _this.writeShort = function(i) {
      _this.writeByte(i);
      _this.writeByte(i >>> 8);
    };

    _this.writeBytes = function(b, off, len) {
      off = off || 0;
      len = len || b.length;
      for (var i = 0; i < len; i += 1) {
        _this.writeByte(b[i + off]);
      }
    };

    _this.writeString = function(s) {
      for (var i = 0; i < s.length; i += 1) {
        _this.writeByte(s.charCodeAt(i) );
      }
    };

    _this.toByteArray = function() {
      return _bytes;
    };

    _this.toString = function() {
      var s = '';
      s += '[';
      for (var i = 0; i < _bytes.length; i += 1) {
        if (i > 0) {
          s += ',';
        }
        s += _bytes[i];
      }
      s += ']';
      return s;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // base64EncodeOutputStream
  //---------------------------------------------------------------------

  var base64EncodeOutputStream = function() {

    var _buffer = 0;
    var _buflen = 0;
    var _length = 0;
    var _base64 = '';

    var _this = {};

    var writeEncoded = function(b) {
      _base64 += String.fromCharCode(encode(b & 0x3f) );
    };

    var encode = function(n) {
      if (n < 0) {
        // error.
      } else if (n < 26) {
        return 0x41 + n;
      } else if (n < 52) {
        return 0x61 + (n - 26);
      } else if (n < 62) {
        return 0x30 + (n - 52);
      } else if (n == 62) {
        return 0x2b;
      } else if (n == 63) {
        return 0x2f;
      }
      throw 'n:' + n;
    };

    _this.writeByte = function(n) {

      _buffer = (_buffer << 8) | (n & 0xff);
      _buflen += 8;
      _length += 1;

      while (_buflen >= 6) {
        writeEncoded(_buffer >>> (_buflen - 6) );
        _buflen -= 6;
      }
    };

    _this.flush = function() {

      if (_buflen > 0) {
        writeEncoded(_buffer << (6 - _buflen) );
        _buffer = 0;
        _buflen = 0;
      }

      if (_length % 3 != 0) {
        // padding
        var padlen = 3 - _length % 3;
        for (var i = 0; i < padlen; i += 1) {
          _base64 += '=';
        }
      }
    };

    _this.toString = function() {
      return _base64;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // base64DecodeInputStream
  //---------------------------------------------------------------------

  var base64DecodeInputStream = function(str) {

    var _str = str;
    var _pos = 0;
    var _buffer = 0;
    var _buflen = 0;

    var _this = {};

    _this.read = function() {

      while (_buflen < 8) {

        if (_pos >= _str.length) {
          if (_buflen == 0) {
            return -1;
          }
          throw 'unexpected end of file./' + _buflen;
        }

        var c = _str.charAt(_pos);
        _pos += 1;

        if (c == '=') {
          _buflen = 0;
          return -1;
        } else if (c.match(/^\s$/) ) {
          // ignore if whitespace.
          continue;
        }

        _buffer = (_buffer << 6) | decode(c.charCodeAt(0) );
        _buflen += 6;
      }

      var n = (_buffer >>> (_buflen - 8) ) & 0xff;
      _buflen -= 8;
      return n;
    };

    var decode = function(c) {
      if (0x41 <= c && c <= 0x5a) {
        return c - 0x41;
      } else if (0x61 <= c && c <= 0x7a) {
        return c - 0x61 + 26;
      } else if (0x30 <= c && c <= 0x39) {
        return c - 0x30 + 52;
      } else if (c == 0x2b) {
        return 62;
      } else if (c == 0x2f) {
        return 63;
      } else {
        throw 'c:' + c;
      }
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // gifImage (B/W)
  //---------------------------------------------------------------------

  var gifImage = function(width, height) {

    var _width = width;
    var _height = height;
    var _data = new Array(width * height);

    var _this = {};

    _this.setPixel = function(x, y, pixel) {
      _data[y * _width + x] = pixel;
    };

    _this.write = function(out) {

      //---------------------------------
      // GIF Signature

      out.writeString('GIF87a');

      //---------------------------------
      // Screen Descriptor

      out.writeShort(_width);
      out.writeShort(_height);

      out.writeByte(0x80); // 2bit
      out.writeByte(0);
      out.writeByte(0);

      //---------------------------------
      // Global Color Map

      // black
      out.writeByte(0x00);
      out.writeByte(0x00);
      out.writeByte(0x00);

      // white
      out.writeByte(0xff);
      out.writeByte(0xff);
      out.writeByte(0xff);

      //---------------------------------
      // Image Descriptor

      out.writeString(',');
      out.writeShort(0);
      out.writeShort(0);
      out.writeShort(_width);
      out.writeShort(_height);
      out.writeByte(0);

      //---------------------------------
      // Local Color Map

      //---------------------------------
      // Raster Data

      var lzwMinCodeSize = 2;
      var raster = getLZWRaster(lzwMinCodeSize);

      out.writeByte(lzwMinCodeSize);

      var offset = 0;

      while (raster.length - offset > 255) {
        out.writeByte(255);
        out.writeBytes(raster, offset, 255);
        offset += 255;
      }

      out.writeByte(raster.length - offset);
      out.writeBytes(raster, offset, raster.length - offset);
      out.writeByte(0x00);

      //---------------------------------
      // GIF Terminator
      out.writeString(';');
    };

    var bitOutputStream = function(out) {

      var _out = out;
      var _bitLength = 0;
      var _bitBuffer = 0;

      var _this = {};

      _this.write = function(data, length) {

        if ( (data >>> length) != 0) {
          throw 'length over';
        }

        while (_bitLength + length >= 8) {
          _out.writeByte(0xff & ( (data << _bitLength) | _bitBuffer) );
          length -= (8 - _bitLength);
          data >>>= (8 - _bitLength);
          _bitBuffer = 0;
          _bitLength = 0;
        }

        _bitBuffer = (data << _bitLength) | _bitBuffer;
        _bitLength = _bitLength + length;
      };

      _this.flush = function() {
        if (_bitLength > 0) {
          _out.writeByte(_bitBuffer);
        }
      };

      return _this;
    };

    var getLZWRaster = function(lzwMinCodeSize) {

      var clearCode = 1 << lzwMinCodeSize;
      var endCode = (1 << lzwMinCodeSize) + 1;
      var bitLength = lzwMinCodeSize + 1;

      // Setup LZWTable
      var table = lzwTable();

      for (var i = 0; i < clearCode; i += 1) {
        table.add(String.fromCharCode(i) );
      }
      table.add(String.fromCharCode(clearCode) );
      table.add(String.fromCharCode(endCode) );

      var byteOut = byteArrayOutputStream();
      var bitOut = bitOutputStream(byteOut);

      // clear code
      bitOut.write(clearCode, bitLength);

      var dataIndex = 0;

      var s = String.fromCharCode(_data[dataIndex]);
      dataIndex += 1;

      while (dataIndex < _data.length) {

        var c = String.fromCharCode(_data[dataIndex]);
        dataIndex += 1;

        if (table.contains(s + c) ) {

          s = s + c;

        } else {

          bitOut.write(table.indexOf(s), bitLength);

          if (table.size() < 0xfff) {

            if (table.size() == (1 << bitLength) ) {
              bitLength += 1;
            }

            table.add(s + c);
          }

          s = c;
        }
      }

      bitOut.write(table.indexOf(s), bitLength);

      // end code
      bitOut.write(endCode, bitLength);

      bitOut.flush();

      return byteOut.toByteArray();
    };

    var lzwTable = function() {

      var _map = {};
      var _size = 0;

      var _this = {};

      _this.add = function(key) {
        if (_this.contains(key) ) {
          throw 'dup key:' + key;
        }
        _map[key] = _size;
        _size += 1;
      };

      _this.size = function() {
        return _size;
      };

      _this.indexOf = function(key) {
        return _map[key];
      };

      _this.contains = function(key) {
        return typeof _map[key] != 'undefined';
      };

      return _this;
    };

    return _this;
  };

  var createDataURL = function(width, height, getPixel) {
    var gif = gifImage(width, height);
    for (var y = 0; y < height; y += 1) {
      for (var x = 0; x < width; x += 1) {
        gif.setPixel(x, y, getPixel(x, y) );
      }
    }

    var b = byteArrayOutputStream();
    gif.write(b);

    var base64 = base64EncodeOutputStream();
    var bytes = b.toByteArray();
    for (var i = 0; i < bytes.length; i += 1) {
      base64.writeByte(bytes[i]);
    }
    base64.flush();

    return 'data:image/gif;base64,' + base64;
  };

  //---------------------------------------------------------------------
  // returns qrcode function.

  return qrcode;
}();

// multibyte support
!function() {

  qrcode.stringToBytesFuncs['UTF-8'] = function(s) {
    // http://stackoverflow.com/questions/18729405/how-to-convert-utf8-string-to-byte-array
    function toUTF8Array(str) {
      var utf8 = [];
      for (var i=0; i < str.length; i++) {
        var charcode = str.charCodeAt(i);
        if (charcode < 0x80) utf8.push(charcode);
        else if (charcode < 0x800) {
          utf8.push(0xc0 | (charcode >> 6),
              0x80 | (charcode & 0x3f));
        }
        else if (charcode < 0xd800 || charcode >= 0xe000) {
          utf8.push(0xe0 | (charcode >> 12),
              0x80 | ((charcode>>6) & 0x3f),
              0x80 | (charcode & 0x3f));
        }
        // surrogate pair
        else {
          i++;
          // UTF-16 encodes 0x10000-0x10FFFF by
          // subtracting 0x10000 and splitting the
          // 20 bits of 0x0-0xFFFFF into two halves
          charcode = 0x10000 + (((charcode & 0x3ff)<<10)
            | (str.charCodeAt(i) & 0x3ff));
          utf8.push(0xf0 | (charcode >>18),
              0x80 | ((charcode>>12) & 0x3f),
              0x80 | ((charcode>>6) & 0x3f),
              0x80 | (charcode & 0x3f));
        }
      }
      return utf8;
    }
    return toUTF8Array(s);
  };

}();

// Challenge URLs are ASCII: the optional nickname is already percent-encoded.
// Never strip, shorten or substitute a fragment. A refused QR should fall back
// to the same exact, copyable URL alongside the card instead.
const MIN_MODULE=3,QUIET=4,LIMIT=2048;
function matrix(url,maxModules=69){
 if(typeof url!=='string'||url.length<1||url.length>LIMIT||/[^!-~]/.test(url))return null;
 let parsed;try{parsed=new URL(url);}catch{return null;}
 if((parsed.protocol!=='https:'&&!(parsed.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(parsed.hostname)))||
    parsed.username||parsed.password||!/^#seed=[^&]+&ghost=[A-Za-z0-9_-]+(?:&name=[^&]+)?$/.test(parsed.hash)||parsed.href!==url)return null;
 if(!Number.isInteger(maxModules)||maxModules<21||maxModules>177)return null;
 for(const ecc of ['M','L']){
  try{
   const qr=qrcode(0,ecc);qr.addData(url,'Byte');qr.make();
   const n=qr.getModuleCount();
   if(n<=maxModules)return Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>qr.isDark(i,j)));
  }catch{}
 }
 return null;
}
function draw(ctx,url,x,y,size){
 if(!ctx||typeof ctx.fillRect!=='function'||![x,y,size].every(Number.isFinite)||size<1)return false;
 const grid=matrix(url,Math.min(177,Math.floor(size/MIN_MODULE)-QUIET*2));
 if(!grid)return false;
 const n=grid.length,unit=Math.floor(size/(n+QUIET*2));
 const left=Math.round(x+(size-unit*n)/2),top=Math.round(y+(size-unit*n)/2);
 const previous=ctx.fillStyle;
 ctx.fillStyle='#fff';
 ctx.fillRect(left-QUIET*unit,top-QUIET*unit,(n+QUIET*2)*unit,(n+QUIET*2)*unit);
 ctx.fillStyle='#000';
 for(let i=0;i<n;i++)for(let j=0;j<n;j++)
  if(grid[i][j])ctx.fillRect(left+j*unit,top+i*unit,unit,unit);
 ctx.fillStyle=previous;
 return true;
}
const api=Object.freeze({matrix,draw,LIMIT,MIN_MODULE,QUIET});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueQR=api;
})(typeof globalThis==='undefined'?globalThis:this);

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
(function(root){
'use strict';
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const natural=n=>Number.isSafeInteger(n)&&n>=0;
const positive=n=>finite(n)&&n>0;
const safeId=n=>typeof n==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,80}$/.test(n)?n:null;
const exactText=n=>typeof n==='string'&&n.length<=12000?n:null;
const keys=['fixedTurnoverBps','squareRootImpactBps','borrowBps','fundingBps','hedgeBps'];
const n=x=>finite(x)?x:null;
const bps=x=>finite(x)&&finite(x*10000)?Number((x*10000).toFixed(8)):null;
const sum=(values)=>values.reduce((a,b)=>a+b,0);
const own=(x,k)=>x&&Object.hasOwn(x,k);
const read=(x,ids)=>{
 for(const id of ids)if(own(x,id)&&finite(x[id]))return x[id];
 return null;
};
function slice(x,max){return Array.isArray(x)?x.slice(0,max):[];}
function rule(cfg){
 if(cfg?.kind==='line')return {kind:'line',line:exactText(cfg.line)};
 if(cfg?.kind==='preset')return {kind:'preset',key:safeId(cfg.key)};
 if(cfg?.kind==='forge')return {kind:'forge',behavior:'first_matching_rule_per_sleeve',
  sleeves:slice(cfg.squad?.sleeves,3).map(s=>({weight:n(s?.weight),otherwise:s?.otherwise==='hold'?'hold':'cash',
   rules:slice(s?.rules,8).map(r=>({join:r?.join==='any'?'any':'all',target:n(r?.target),
    when:slice(r?.when,4).map(c=>({...{metric:safeId(c?.metric),op:['<','<=','>','>=','=='].includes(c?.op)?c.op:null,value:n(c?.value)},
     ...(natural(c?.window)?{window:c.window}:{})}))}))}))};
 return null;
}
function perAsset(report){
 const source=report.podOverrides??report.overrides;
 if(!source||typeof source!=='object')return [];
 const assets=report.gauntlet?.profile?.assets;
 if(!Array.isArray(assets)||assets.length<2)return [];
 return slice(assets,4).map(asset=>({asset:safeId(asset),line:exactText(own(source,asset)?source[asset]:null)}))
  .filter(x=>x.asset&&x.line?.trim());
}
function modeOf(report,tag){
 if(report.gauntlet||report.mode==='gauntlet'||/^G[1-3]I?-F\d+$/.test(tag))return 'gauntlet';
 if(report.mode==='arcade'||report.mode==='classic'||/^AD1(?:$|:)/.test(tag))return 'arcade';
 return report.exp===true||/:X$/.test(tag)?'expedition':'daily';
}
function cleanIds(xs){return [...new Set(slice(xs,100).map(safeId).filter(Boolean))];}
function observedEvents(report,ticks){
 const source=report.eventTimeline??report.player.events??[];
 const out=[];
 for(const raw of slice(source,100)){
  if(!safeId(raw?.id)||!Number.isInteger(raw?.tick)||raw.tick<1||raw.tick>ticks||
    raw.category!==undefined&&raw.category!=='one_off')continue;
  if(!out.some(x=>x.tick===raw.tick&&x.id===raw.id))out.push({id:raw.id,tick:raw.tick});
 }
 return out.sort((a,b)=>a.tick-b.tick||a.id.localeCompare(b.id,'en'));
}
function costParts(raw){
 return {fixedTurnoverBps:bps(read(raw,['commission','turnover'])),squareRootImpactBps:bps(read(raw,['impact'])),
  borrowBps:bps(read(raw,['borrow'])),fundingBps:bps(read(raw,['funding'])),hedgeBps:bps(read(raw,['hedge']))};
}
function receipt(raw,ticks){
 if(!raw||!natural(raw.tick)||raw.tick<1||raw.tick>ticks||!safeId(raw.asset)||!safeId(raw.room)||!positive(raw.executionPrice)||
   !positive(raw.turnover)||!['open','close'].includes(raw.phase)||
   !['rebalance','liquidation_exit','room_exit'].includes(raw.reason))return null;
 const decision=raw.reason==='rebalance';
 if(decision&&(raw.phase!=='open'||raw.ruleObservedThroughTick!==raw.tick-1)||!decision&&raw.ruleObservedThroughTick!==null)return null;
 return {tick:raw.tick,room:raw.room,asset:raw.asset,phase:raw.phase,reason:raw.reason,ruleObservedThroughTick:raw.ruleObservedThroughTick,
  executionPrice:raw.executionPrice,positionBefore:n(raw.positionBefore),target:n(raw.target),turnover:raw.turnover,
  orderNotionalBpsOfInitialNAV:bps(raw.orderInitialNAV),participation:n(raw.participation),
  observedDollarVolume:n(raw.observedDollarVolume),observedSigma:n(raw.observedSigma),
  fixedTurnoverBps:bps(raw.commission),squareRootImpactBps:bps(raw.impact),borrowChargedInSameCallBps:bps(raw.borrow)};
}
function metricStatus(value){
 return finite(value)?'finite':value===Infinity?'positive_infinity':value===-Infinity?'negative_infinity':'not_available';
}
function build(report,{tone,language}={}){
 if(!report?.player||typeof report.player!=='object')throw new TypeError('No completed simulation report.');
 const p=report.player,tag=safeId(report.tag),mode=modeOf(report,tag??'');
 const observedTicks=natural(p.completedTicks)?p.completedTicks:natural(p.ticks)?p.ticks:
  Array.isArray(p.equity)&&p.equity.length?p.equity.length-1:0;
 const completed=cleanIds(slice(report.rooms,Array.isArray(p.endpoints)?p.endpoints.length:0)
  .map(room=>typeof room==='string'?room:room?.id));
 const seed=report.gauntlet?.seed??report.seed??tag;
 const active=cleanIds(report.gauntlet?.active??report.activeRegimes);
 const units='basis_points_of_initial_nav';
 const cols=costParts(p.feeBreakdown),feeOnly=mode!=='gauntlet'&&!p.feeBreakdown;
 if(feeOnly)cols.fixedTurnoverBps=bps(p.costs);
 const detail=slice(p.executionByBar,observedTicks+1),byBar=slice(p.feesByBar,observedTicks+1),bars=[];
 for(let i=1;i<=observedTicks&&(i<detail.length||i<byBar.length);i++){
  const parts=costParts(detail[i]);
  if(feeOnly)parts.fixedTurnoverBps=bps(byBar[i]);
  if(!keys.some(k=>parts[k]!==null)&&!finite(byBar[i]))continue;
  if(byBar[i]===0&&keys.every(k=>parts[k]===null||parts[k]===0))continue;
  bars.push({tick:i,totalPaidBps:bps(byBar[i]),...parts});
 }
 const detailed=Array.isArray(p.executionReceipts),trades=slice(p.executionReceipts,100000).map(x=>receipt(x,observedTicks)).filter(Boolean);
 const tradesReported=natural(p.trades)?p.trades:null;
 let granularity='unavailable';
 if(detailed&&trades.length===p.executionReceipts.length&&trades.length===tradesReported)granularity='per_trade';
 else if(detailed&&trades.length)granularity='partial_trade_receipts';
 else if(detail.length>1)granularity='per_bar_cost_components';
 else if(byBar.length>1)granularity='per_bar_fees_only';
 const alpha=report.alpha?.result??{},finalAlpha=report.alpha?.metrics?.at?.(-1)??alpha,verdict=report.gauntlet?.verdict??{};
 const cagr=finalAlpha.cagr,sharpe=finalAlpha.sharpe??verdict.sharpe,profitFactor=finalAlpha.pf??verdict.profitFactor,
  drawdown20=finalAlpha.dd20;
 const paid=bps(p.costs),components=keys.map(k=>cols[k]).filter(x=>x!==null),barTotals=bars.map(x=>x.totalPaidBps);
 const gap=finite(p.feeDrag)?p.feeDrag:finite(p.grossReturn)&&finite(p.net)?p.grossReturn-p.net:null;
 return {schemaVersion:1,
  presentation:{tone:typeof tone==='string'&&/^[a-z][a-z0-9-]{0,23}$/.test(tone)?tone:'standard',language:language==='fr'?'fr':'en'},
  run:{mode,tag,seed:natural(seed)&&seed<=0xffffffff?seed:safeId(seed),classification:mode==='gauntlet'?null:safeId(report.mode),
   floor:natural(report.gauntlet?.profile?.level)?report.gauntlet.profile.level:null,
   attempt:natural(report.gauntlet?.attempt)?report.gauntlet.attempt:null,contract:safeId(report.gauntlet?.contract),
   ironman:/^G3I-F/.test(tag??''),regimes:completed,activeRegimes:active,observedOneOffs:observedEvents(report,observedTicks)},
  ...(report.marketTape?.kind==='historical_block_bootstrap'?{marketTape:{
   kind:report.marketTape.kind,version:safeId(report.marketTape.version),
   datasetSha256:/^[a-f0-9]{64}$/.test(report.marketTape.datasetSha256??'')?report.marketTape.datasetSha256:null,
   trainingBefore:safeId(report.marketTape.trainingBefore),quoteCurrency:safeId(report.marketTape.quoteCurrency),
   assets:cleanIds(report.marketTape.assets)}}:{}),
  ...(report.stability?{parameterStability:{status:safeId(report.stability.status),passed:report.stability.passed===true,
   baseSharpe:n(report.stability.baseSharpe),medianSharpe:n(report.stability.medianSharpe),retention:n(report.stability.retention),
   variants:slice(report.stability.variants,4).map(v=>({rule:exactText(v.rule),kind:safeId(v.kind),delta:n(v.delta),
    alternating:v.alternating===true,sharpe:n(v.sharpe)}))}}:{}),
  rules:{main:rule(report.config),perAsset:perAsset(report),executionPolicy:report.gauntlet?.pod?'equal_asset_allocation_with_weighted_forge_signals_netted_per_asset':'independent_weighted_sleeves'},
  summary:{netBps:bps(p.net),grossBps:bps(p.grossReturn),benchmarkNetBps:bps(report.reference?.net),
   maxDrawdownBpsOfPeak:bps(p.maxDD),trades:tradesReported,grade:n(report.grade?.score),
   alphaScore:n(alpha.score)??n(verdict.score),
   cagrBps:bps(cagr),sharpe:n(sharpe),profitFactor:n(profitFactor),maxDD20BpsOfPeak:bps(drawdown20),
   metricStatus:{cagr:metricStatus(cagr),sharpe:metricStatus(sharpe),profitFactor:metricStatus(profitFactor),maxDD20:metricStatus(drawdown20)},
   rank:natural(report.ranking?.rank)?report.ranking.rank:null,
   liquidated:p.liquidated===true||natural(p.liquidationTick),liquidationTick:natural(p.liquidationTick)?p.liquidationTick:null},
  costs:{unit:units,totalPaidBps:paid,...cols,grossMinusNetBps:bps(gap),
   configuredCommissionBpsOfTurnover:n(report.gauntlet?.profile?.commissionBps??p.feeBps??report.gauntlet?.profile?.bps),
   paidLessKnownComponentsBps:paid!==null&&components.length?Number((paid-sum(components)).toFixed(8)):null,
   paidLessObservedBarTotalsBps:paid!==null&&byBar.length===observedTicks+1&&barTotals.every(finite)?Number((paid-sum(barTotals)).toFixed(8)):null},
  execution:{unit:units,granularity,observedTicks,tradesReported,receiptsCount:trades.length,trades,bars}};
}
const api=Object.freeze({build});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueRunAudit=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const QR=typeof module!=='undefined'&&module.exports?require('./qr.cjs'):root.RogueQR;
const Tone=typeof module!=='undefined'&&module.exports?require('./tone.cjs'):root.RogueTone;
const Market=typeof module!=='undefined'&&module.exports?require('../data/market-events.cjs'):root.RogueMarketEvents;
const WIDTH=1200,HEIGHT=675,COAL='#111511',IVORY='#f5efe3',ORANGE='#ff684a',DIM='#cbc4b3';
const GAUNTLET_URL='https://eclin-hub.github.io/alpha-dungeon-play/?mode=gauntlet';
const EMERALD='#56e6a3',CRIMSON='#ff6c91',CYAN='#61e5ff';
const SANS='system-ui,-apple-system,"Segoe UI",sans-serif',MONO='ui-monospace,Menlo,Consolas,monospace';
const COPY={
 en:{mode:'DAILY',exp:'EXPEDITION',practice:'PRACTICE',scan:'SCAN TO RACE',noScan:'Exact ghost link in Share or Copy',net:'NET RETURN',risk:'MAX DRAWDOWN',fees:'FEES BURNED',feesBase:'of initial NAV',feeDrag:'FEE DRAG (30 BPS)',feeDragBase:'gross return − net return',beat:'Beat',reference:'BUY & HOLD',rank:'RIVAL RANK',presets:'RIVAL SQUADS',referenceOnly:'REFERENCE RIVALS',grade:'GRADE',mixedRoster:'MIXED ROSTER',tie:'TIED',play:'RACE THE GHOST',sim:'ticks · synthetic market',title:'ROGUE RUN',foil:'NET EQUITY',you:'YOU',ghost:'GHOST'},
 fr:{mode:'DAILY',exp:'EXPÉDITION',practice:'ENTRAÎNEMENT',scan:'SCANNE POUR JOUER',noScan:'Lien fantôme exact via Partager ou Copier',net:'RENDEMENT NET',risk:'BAISSE MAXIMALE',fees:'FRAIS PAYÉS',feesBase:'du capital initial',feeDrag:'COÛT DES FRAIS (30 PB)',feeDragBase:'rendement brut − rendement net',beat:'A battu',reference:'ACHAT-CONSERVATION',rank:'CLASSEMENT',presets:'RIVAUX',referenceOnly:'RIVAUX DE RÉF.',grade:'NOTE',mixedRoster:'CLASSEMENT MIXTE',tie:'EX ÆQUO',play:'DÉFIER LE FANTÔME',sim:'ticks · marché fictif',title:'PARTIE ROGUE',foil:'CAPITAL NET',you:'TOI',ghost:'FANTÔME'}
};
function integer(x,min,max,field){
 if(!Number.isSafeInteger(x)||x<min||x>max)throw new RangeError('Invalid '+field+'.');
 return Object.is(x,-0)?0:x;
}
function canonicalDay(value){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const d=new Date(value+'T00:00:00Z');
 return !Number.isNaN(d.valueOf())&&d.toISOString().slice(0,10)===value;
}
function tagValue(v){
 if(typeof v!=='string')throw new RangeError('Invalid challenge tag.');
 if(/^R[234]:/.test(v)){
  const m=/^R[234]:(\d{4}-\d{2}-\d{2})(?::X)?$/.exec(v);
  if(!m||m[0]!==v||!canonicalDay(m[1]))throw new RangeError('Invalid challenge day.');
 }else if(!/^[A-Za-z][A-Za-z0-9_-]{0,25}$/.test(v)||/[\p{C}]/u.test(v))throw new RangeError('Invalid room tag.');
 return v;
}
function bounded(v,max,otherwise){
 if(typeof v!=='string')return otherwise;
 const s=v.trim();
 return s.length&&s.length<=max&&!/[\p{C}]/u.test(s)?s:otherwise;
}
function cleanURL(raw,tag){
 if(raw==null||raw==='')return '';
 if(typeof raw!=='string')throw new RangeError('Invalid replay URL.');
 // Take only the site URL before validation, so even long opaque ghost data is never parsed or printed.
 const stop=raw.search(/[?#]/),site=stop<0?raw:raw.slice(0,stop);
 if(site.length>384||/[\x00-\x20\x7f]/.test(site))throw new RangeError('Invalid replay URL.');
 let url;try{url=new URL(site);}catch{throw new RangeError('Invalid replay URL.');}
 if(url.protocol==='file:')return ''; // No local filesystem paths on an exported image.
 if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(url.hostname)))throw new RangeError('Invalid replay URL.');
 if(url.username||url.password)throw new RangeError('Invalid replay URL.');
 // Do not share private queries, score fragments, session tokens or arbitrary anchors.
 url.search='';
 url.hash=/^R[234]:/.test(tag)?tag:''; // Keep exactly the validated day/mode, never the incoming score.
 return url.toString().replace(/^https?:\/\//,'').replace(/\/$/,'');
}
function challengeURL(raw,tag){
 if(typeof raw!=='string'||raw.length>8400)return '';
 try{
  const u=new URL(raw);
  if(u.origin!=='https://eclin-hub.github.io'||u.pathname!=='/alpha-dungeon-play/'||u.username||u.password||u.search)return '';
  const G=typeof module!=='undefined'&&module.exports?require('../engine/ghost.cjs'):root.RogueGhost;
  return G?.read(u.hash)?.seed===tag?u.href:'';
 }catch{return '';}
}
function equityCurve(raw,label,actualTicks){
 if(raw==null)return null;
 if(!Array.isArray(raw)||raw.length<(actualTicks===undefined?2:1)||raw.length>1009)throw new RangeError('Invalid '+label+'.');
 const copy=[];
 const end=actualTicks===undefined?raw.length:Math.min(raw.length,actualTicks+1);
 for(let i=0;i<end;i++){
  const n=raw[i];
  if(!Object.hasOwn(raw,i)||!Number.isFinite(n)||n<0)throw new RangeError('Invalid '+label+' value.');
  copy.push(n);
 }
 return copy;
}
function gauntletState(raw,tag,ticks){
 if(raw==null)return null;
 if(typeof raw!=='object'||Array.isArray(raw))throw new RangeError('Invalid gauntlet state.');
 const floor=integer(raw.floor,1,Number.MAX_SAFE_INTEGER,'gauntlet floor');
 const plannedTicks=integer(raw.plannedTicks,1,1008,'planned gauntlet ticks');
 const actual=integer(ticks,1,plannedTicks,'actual gauntlet ticks');
 if(!['G1','G2','G3','G3I','HB1'].some(kind=>tag===kind+'-F'+floor)||typeof raw.cleared!=='boolean')throw new RangeError('Invalid gauntlet tag or clearance.');
 const liquidationTick=raw.liquidationTick==null?null:integer(raw.liquidationTick,actual,actual,'gauntlet liquidation tick');
 if(raw.wiped!==undefined&&typeof raw.wiped!=='boolean')throw new RangeError('Invalid gauntlet wipe flag.');
 const wiped=raw.wiped===true;
 if(raw.cleared&&(liquidationTick!==null||wiped||actual!==plannedTicks))throw new RangeError('Invalid cleared gauntlet.');
 return Object.freeze({floor,plannedTicks,cleared:raw.cleared,liquidationTick,...(wiped?{wiped}:{})});
}
function floorStatus(g,lang,ticks){
 if(g.wiped)return lang==='fr'
  ?'ÉLIMINÉ AU NIVEAU '+g.floor+' · TICK '+ticks
  :'WIPED ON FLOOR '+g.floor+' · TICK '+ticks;
 if(g.liquidationTick!==null)return lang==='fr'
  ?'LIQUIDÉ AU NIVEAU '+g.floor+' · TICK '+g.liquidationTick
  :'LIQUIDATED ON FLOOR '+g.floor+' · TICK '+g.liquidationTick;
 if(g.floor>10)return lang==='fr'?(g.cleared?'FRANCHI':'NON FRANCHI'):(g.cleared?'CLEARED':'NOT CLEARED');
 const floor=(lang==='fr'?'NIVEAU ':'FLOOR ')+g.floor+(g.floor===10&&g.cleared?'':'/10');
 return floor+(lang==='fr'?(g.cleared?' FRANCHI':' NON FRANCHI'):(g.cleared?' CLEARED':' NOT CLEARED'));
}
function floorTitle(g,lang,ticks){
 if(g.floor>10)return (lang==='fr'?'NIVEAU SANS FIN ':'ENDLESS FLOOR ')+g.floor;
 return floorStatus(g,lang,ticks);
}
function alphaPayload(raw){
 if(raw==null)return null;
 if(typeof raw!=='object'||Array.isArray(raw))throw new RangeError('Invalid alpha score payload.');
 const score=integer(raw.score,0,Number.MAX_SAFE_INTEGER,'alpha score');
 const tier=bounded(raw.tier,54,'');
 if(!tier)throw new RangeError('Invalid alpha score tier.');
 const metric=(key,min,max)=>{
  const n=raw[key];
  if(n==null)return null;
  if(!Number.isFinite(n)||n<min||n>max)throw new RangeError('Invalid alpha score '+key+'.');
  return n===0?0:n;
 };
 const artwork=typeof raw.artwork==='string'&&raw.artwork.length<=65536&&/^data:image\/svg\+xml(?:;charset=utf-8)?(?:;base64)?,[^\r\n]+$/i.test(raw.artwork)?raw.artwork:'';
 return Object.freeze({score,tier,artwork,annualizedReturn:metric('annualizedReturn',-1,Infinity),sharpe:metric('sharpe',-Infinity,Infinity),
  profitFactor:metric('profitFactor',0,Infinity),maxDrawdown:metric('maxDrawdown',0,1),rollingDD20:metric('rollingDD20',0,1),feeDrag:metric('feeDrag',-Infinity,Infinity)});
}
function scoredEvents(raw,ticks,liquidationTick){
 if(!Array.isArray(raw))return [];
 const events=[];
 for(const event of raw.slice(0,128)){
  if(!event||!['shock','regime'].includes(event.category)||!Number.isSafeInteger(event.tick)||event.tick<1||event.tick>ticks)continue;
  if(event.category==='shock'&&liquidationTick!==null&&event.tick>=liquidationTick)continue;
  const title=bounded(event.title,120,bounded(event.badge,40,''));
  if(title)events.push({title,tick:event.tick,category:event.category,...(typeof event.id==='string'?{id:event.id}:{})});
 }
 return events.sort((a,b)=>a.tick-b.tick);
}
function gauntletLink(tag){
 if(tag.startsWith('HB1-'))return GAUNTLET_URL+'&tape=bootstrap';
 for(const [prefix,key] of [['G1-','G1'],['G2-','G2'],['G3I-','Ironman']]){
  if(tag.startsWith(prefix))return GAUNTLET_URL+'&rules='+key;
 }
 return GAUNTLET_URL;
}
function validate(input){
 if(!input||typeof input!=='object')throw new TypeError('Invalid Rogue score.');
 const lang=input.lang??'en';
 if(!Object.hasOwn(COPY,lang))throw new RangeError('Invalid language.');
 const tag=tagValue(input.tag);
 const gauntlet=gauntletState(input.gauntlet,tag,input.ticks);
 if(!gauntlet&&/^(?:G[123]|G3I|HB1)-F[0-9]+$/.test(tag))throw new RangeError('Missing gauntlet state.');
 const ticks=input.ticks===undefined?(tag.endsWith(':X')?1008:252):input.ticks;
 if(!gauntlet&&ticks!==252&&ticks!==1008)throw new RangeError('Invalid tick count.');
 const netBps=integer(input.netBps,-10000,Number.MAX_SAFE_INTEGER,'net bps');
 const drawdownBps=integer(input.drawdownBps,0,10000,'drawdown bps');
 const feeDragBps=input.feeDragBps==null?null:integer(input.feeDragBps,-Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER,'fee drag bps');
 const feeBps=input.feeBps==null&&feeDragBps!==null?null:integer(input.feeBps,0,Number.MAX_SAFE_INTEGER,'fee bps');
 const total=integer(input.total,2,99,'preset total');
 const rank=integer(input.rank,1,total,'preset rank');
 if(input.tied!==undefined&&typeof input.tied!=='boolean')throw new RangeError('Invalid tie flag.');
 const benchBps=input.benchBps==null?null:integer(input.benchBps,-10000,Number.MAX_SAFE_INTEGER,'benchmark bps');
 const beat=Array.isArray(input.beat)?input.beat.slice(0,2).map(x=>bounded(x,25,'')).filter(Boolean).join(' · '):bounded(input.beat,54,'');
 const gradeScore=input.gradeScore==null?null:input.gradeScore;
 if(gradeScore!==null&&(!Number.isFinite(gradeScore)||gradeScore<.1||gradeScore>100||Math.abs(gradeScore*10-Math.round(gradeScore*10))>1e-8))throw new RangeError('Invalid grade.');
 const gradeTier=bounded(input.gradeTier,26,'');
 const alpha=alphaPayload(input.alpha);
 return {lang,tag,ticks,...(input.tone==='institutional'?{tone:'institutional',execution:input.execution}:{}),...(gauntlet&&tag.startsWith('G3-')?{events:scoredEvents(input.events,ticks,gauntlet.liquidationTick)}:{}),...(gauntlet?{gauntlet}:{}),...(alpha?{alpha}:{}),netBps,drawdownBps,feeBps,feeDragBps,gradeScore,gradeTier,practice:input.practice===true,ghostUrl:gauntlet?'':challengeURL(input.ghostUrl,tag),referenceOnly:input.referenceOnly===true,mixedRoster:input.mixedRoster===true,beat,rank,total,tied:!!input.tied,benchBps,
  curve:equityCurve(input.curve,'net equity curve',gauntlet?ticks:undefined),ghostCurve:equityCurve(input.ghostCurve,'ghost equity curve',gauntlet?ticks:undefined),
  title:gauntlet?floorTitle(gauntlet,lang,ticks):bounded(input.title,42,COPY[lang].title),presetLabel:bounded(input.presetLabel,26,''),url:gauntlet?gauntletLink(tag):cleanURL(input.url,tag)};
}
function percent(value,signed,lang){
 const n=(Math.abs(value)/100).toFixed(2).replace('.',lang==='fr'?',':'.');
 return(value<0?'−':signed&&value>0?'+':'')+n+(lang==='fr'?' %':'%');
}
function type(c,v,x,y,w,font=MONO,px=28,ink=IVORY,weight=800,min=14){
 c.textAlign='left';c.textBaseline='alphabetic';c.fillStyle=ink;c.font=weight+' '+px+'px '+font;
 while(px>min&&c.measureText(v).width>w)c.font=weight+' '+(--px)+'px '+font;
 c.fillText(v,x,y,w);
}
function box(c,x,y,w,h,ink){c.fillStyle=ink;c.fillRect(x,y,w,h);}
function line(c,x,y,z,w,ink='#545547',thickness=1){
 c.beginPath();c.moveTo(x,y);c.lineTo(z,w);c.lineWidth=thickness;c.strokeStyle=ink;c.stroke();
}
function poly(c,p,ink){
 c.beginPath();c.moveTo(...p[0]);p.slice(1).forEach(pt=>c.lineTo(...pt));c.closePath();c.fillStyle=ink;c.fill();
}
function sigil(c,img,chart){
 box(c,0,0,WIDTH,HEIGHT,COAL);
 if(img){
  const h=536,w=h*img.naturalWidth/img.naturalHeight;
  c.save();c.globalAlpha=.78;c.drawImage(img,879-w*.64,0,w,h);c.restore();
 }
 const fade=c.createLinearGradient(0,0,WIDTH,0);
 fade.addColorStop(0,COAL);fade.addColorStop(.47,COAL);fade.addColorStop(.77,'rgba(17,21,17,.22)');fade.addColorStop(1,'rgba(17,21,17,.52)');
 box(c,0,0,WIDTH,HEIGHT,fade);
 if(chart)return;
 for(const [r,a,b,ink] of [[121,.2,2.1,'#716052'],[121,2.29,5.9,'#716052'],[102,-.5,.9,ORANGE],[102,2.2,4.7,ORANGE],[81,.15,6.1,'#6d6c57']]){
  c.beginPath();c.arc(835,250,r,a,b);c.lineWidth=r===102?3:1;c.strokeStyle=ink;c.stroke();
 }
 poly(c,[[835,160],[904,250],[835,338],[766,250]],'#a2795b');
 poly(c,[[835,166],[899,250],[835,332],[771,250]],COAL);
 poly(c,[[835,180],[888,250],[835,278],[781,250]],'#393a2d');
 poly(c,[[835,278],[888,250],[835,316],[781,250]],'#262d23');
 poly(c,[[835,228],[858,250],[835,274],[812,250]],ORANGE);
 poly(c,[[835,240],[846,250],[835,262],[823,250]],IVORY);
}
// Graph is confined to the otherwise decorative space between the net figure and AI rank.
function equityFoil(c,d,t,ink){
 const x=619,y=209,w=297,h=158;
 const panel=c.createLinearGradient(x,y,x+w,y+h);
 panel.addColorStop(0,'#2c3028');panel.addColorStop(.21,'#151c17');
 panel.addColorStop(.46,'#232e2e');panel.addColorStop(.67,'#181e18');panel.addColorStop(.86,'#302920');panel.addColorStop(1,'#181b17');
 box(c,x,y,w,h,panel);
 const l=x+12,r=x+w-12,top=y+40,bottom=y+h-37;
 for(let i=0;i<5;i++){
  const a=top+(bottom-top)*i/4;
  line(c,l,a,r,a,i%2===0?'#384137':'#2e382f',1);
 }
 for(let i=1;i<7;i++){
  const a=l+(r-l)*i/7;
  line(c,a,top,a,bottom,'#303a32',1);
 }
 line(c,x,y,x+w,y,'#80705e');
 line(c,x,y+h,x+w,y+h,'#494c40');
 const all=[d.curve,d.ghostCurve].filter(Boolean).flat();
 const hi=Math.max(...all)||1,lo=Math.min(...all)/hi,spread=1-lo;
 const timeline=Math.max(1,Math.max(d.curve?.length??0,d.ghostCurve?.length??0)-1);
 const each=(seq,color,width)=>{
  if(!seq)return;
  c.beginPath();
  for(let i=0;i<seq.length;i++){
   const xx=l+(r-l)*i/timeline;
   const yy=spread>0?bottom-(bottom-top)*(seq[i]/hi-lo)/spread:(bottom+top)/2;
   if(i===0){c.moveTo(xx,yy);if(seq.length===1)c.lineTo(xx+3,yy);}
   else c.lineTo(xx,yy);
  }
  c.save();c.strokeStyle=color;c.lineWidth=width;c.shadowColor=color;c.shadowBlur=10;c.stroke();c.restore();
 };
 each(d.ghostCurve,CYAN,2.4);each(d.curve,ink,3.8);
 type(c,t.foil,l,y+26,w-24,MONO,19,DIM,750);
 if(d.curve)type(c,t.you,l,y+h-11,90,MONO,17,ink,800);
 if(d.ghostCurve)type(c,t.ghost,l+101,y+h-11,w-115,MONO,17,CYAN,800);
}
function alphaNumber(v,lang,signed=false,asPercent=false){
 if(v===null)return '—';
 const mag=Math.abs(v),fr=lang==='fr';
 const units=asPercent?(fr?' %':'%'):'';
 const sign=v<0?'−':signed&&v>0?'+':'';
 let value;
 if(mag>=(asPercent?10000000:1000)){
  const [m,e]=mag.toExponential(2).split('e');
  value=m+(Number(e)+(asPercent?2:0)>=0?'e+':'e')+(Number(e)+(asPercent?2:0));
 }else value=(mag*(asPercent?100:1)).toFixed(2);
 return (value==='0.00'?'':sign)+(fr?value.replace('.',','):value)+units;
}
function alphaMetrics(c,d,qr){
 const a=d.alpha,fr=d.lang==='fr',t=COPY[d.lang];
 const percent=(n,signed=false)=>alphaNumber(n,d.lang,signed,true);
 const metrics=[
  [fr?'RENDEMENT ANNUALISÉ':'ANNUALIZED RETURN',percent(a.annualizedReturn,true)],
  ['SHARPE',alphaNumber(a.sharpe,d.lang)],
  [fr?'FACTEUR DE PROFIT':'PROFIT FACTOR',alphaNumber(a.profitFactor,d.lang)],
  [t.risk,percent(a.maxDrawdown)],
  [fr?'DRAWDOWN GLISSANT 20':'ROLLING DRAWDOWN 20',percent(a.rollingDD20)],
  [fr?'ÉCART BRUT − NET':'FEE DRAG · GROSS − NET',percent(a.feeDrag,true)],
  [t.fees,percent(d.feeBps===null?null:-d.feeBps/10000)],
  [t.reference,percent(d.benchBps===null?null:d.benchBps/10000,true)]
 ];
 const left=48,right=qr?934:1151,cell=(right-left)/4;
 line(c,left,489,right,489,'#656150');
 for(let i=1;i<4;i++)line(c,left+i*cell,430,left+i*cell,548,'#656150');
 for(const [i,[label,value]] of metrics.entries()){
  const x=left+(i%4)*cell+13, row=i>=4?1:0;
  type(c,label,x,445+row*68,cell-26,MONO,18,DIM,800);
  type(c,value,x,479+row*68,cell-26,SANS,31,IVORY,850);
 }
}
function alphaMedallion(c,badge,x,y,size){
 if(!badge)return;
 const scale=Math.min(size/badge.naturalWidth,size/badge.naturalHeight);
 const width=badge.naturalWidth*scale,height=badge.naturalHeight*scale;
 c.drawImage(badge,x+(size-width)/2,y+(size-height)/2,width,height);
}
function eventRibbon(c,d){
 const fr=d.lang==='fr';
 const blocks=[
  ['shock',fr?'CHOCS SURVÉCUS':'SURVIVED SHOCKS',EMERALD],
  ['regime',fr?'RÉGIMES ACTIFS':'ACTIVE REGIMES',CYAN]
 ].map(([kind,label,ink])=>[d.events.filter(e=>e.category===kind),label,ink]).filter(([events])=>events.length);
 const w=blocks.length===1?1103:546;
 blocks.forEach(([events,label,ink],i)=>{
  const x=48+i*(w+11), overflow=events.length>1?'  +'+(events.length-1):'';
  box(c,x,370,w,25,'#20271ce8');
  type(c,label,x+9,387,170,MONO,15,ink,850);
  type(c,events[0].title,x+183,387,w-259,MONO,16,IVORY,750,14);
  type(c,'#'+events[0].tick+overflow,x+w-73,387,69,MONO,14,DIM,750);
 });
}
function institutional(c,d){
 const fr=d.lang==='fr',L=(en,translated)=>fr?translated:en;
 const a=d.alpha,g=d.gauntlet,ink='#152a3a',dim='#486070',blue='#087c88';
 const whole=new Intl.NumberFormat(fr?'fr-FR':'en-US',{maximumFractionDigits:0});
 const money=v=>Number.isFinite(v)&&v>=0&&v<=Number.MAX_SAFE_INTEGER?percent(-v,true,d.lang):'—';
 box(c,0,0,WIDTH,HEIGHT,'#edf3f6');box(c,22,22,1156,631,'#fff');box(c,22,22,1156,10,blue);
 type(c,L('ALPHA DUNGEON   /   PERFORMANCE REVIEW','ALPHA DUNGEON   /   REVUE DE PERFORMANCE'),52,85,1090,SANS,32,ink);
 const mode=g?L('CAMPAIGN','CAMPAGNE')+' · '+d.tag:((d.tag.endsWith(':X')?L('EXPEDITION','EXPÉDITION'):L('DAILY SESSION','SESSION DU JOUR'))+' · '+d.tag);
 type(c,mode,52,119,535,MONO,20,dim);
 if(d.practice)type(c,L('PRACTICE','ENTRAÎNEMENT'),895,119,250,MONO,20,blue);
 if(g)type(c,(L('FLOOR','NIVEAU')+' '+g.floor+' · '+d.ticks+'/'+g.plannedTicks+' · '+(g.liquidationTick?L('LIQUIDATED','LIQUIDÉ'):g.cleared?L('COMPLETED','TERMINÉ'):L('NOT COMPLETED','NON TERMINÉ'))),610,119,537,MONO,19,dim);
 line(c,52,139,1148,139,'#9bafb9');
 type(c,'ALPHA SCORE',52,187,610,MONO,23,dim);type(c,a?whole.format(a.score):'—',49,270,640,SANS,82,ink,900);
 if(a&&Tone)type(c,Tone.rank(a.score,d.lang),52,291,620,MONO,17,blue);
 type(c,L('RIVAL RANK','CLASSEMENT'),830,187,314,MONO,23,dim);type(c,d.rank+' / '+d.total,826,264,314,SANS,66,ink);
 const labels=[
  [L('NET RETURN','RENDEMENT NET'),percent(d.netBps,true,d.lang)],
  [L('CAGR','TCAC'),alphaNumber(a?.annualizedReturn??null,d.lang,true,true)],
  ['SHARPE',alphaNumber(a?.sharpe??null,d.lang)],
  [L('PROFIT FACTOR','FACTEUR DE PROFIT'),alphaNumber(a?.profitFactor??null,d.lang)],
  [L('MAX DRAWDOWN','BAISSE MAXIMALE'),percent(d.drawdownBps,false,d.lang)],
  [L('FIXED FEES','FRAIS FIXES'),money(d.execution?.fixedFeeBps)],
  [L('VOLUME IMPACT · √ MODEL','IMPACT VOLUME · MODÈLE √'),money(d.execution?.impactBps)],
  [L('TOTAL PAID COSTS','COÛTS PAYÉS TOTAUX'),money(d.feeBps)]
 ];
 labels.forEach(([label,value],i)=>{
  const x=52+(i%4)*277,y=300+Math.floor(i/4)*94;
  box(c,x,y,265,80,'#eaf0f3');type(c,label,x+12,y+25,241,MONO,16,dim);type(c,value,x+12,y+63,241,SANS,32,ink);
 });
 if(d.events?.length){
  const groups=[['shock',L('SHOCKS SURVIVED','CHOCS SURVÉCUS')],['regime',L('ACTIVE REGIMES','RÉGIMES ACTIFS')]];
  groups.forEach(([kind,label],i)=>{
   const list=d.events.filter(e=>e.category===kind);
   const titles=list.map(e=>Market?.EVENTS.find(row=>row.id===e.id)).filter(Boolean).map(row=>Tone?.event(row,'institutional',d.lang).title).filter(Boolean);
   if(list.length)type(c,label+': '+list.length+(titles.length?' · '+titles.slice(0,2).join(' / ')+(titles.length>2?' +'+(titles.length-2):''):''),52,509+i*23,1096,MONO,17,blue);
  });
 }
 line(c,52,542,1148,542,'#9bafb9');
 type(c,L('SIMULATED RESULTS · NOT INVESTMENT ADVICE','RÉSULTATS SIMULÉS · NE CONSTITUE PAS UN CONSEIL EN INVESTISSEMENT'),52,577,900,MONO,17,dim);
 type(c,d.url||d.tag,52,618,900,MONO,20,ink);
 if(d.ghostUrl&&QR?.draw(c,d.ghostUrl,1025,548,104))type(c,L('REPLAY','REJOUER'),1025,539,104,MONO,14,dim);
}
function paint(c,d,img,badge){
 const t=COPY[d.lang],hasDrag=d.feeBps===null&&d.feeDragBps!==null,chart=!!(d.curve||d.ghostCurve);
 const chartInk=d.netBps<0?CRIMSON:EMERALD;
 const roster=d.referenceOnly?t.referenceOnly:d.mixedRoster?t.mixedRoster:t.presets;
 sigil(c,img,chart);
 if(chart)equityFoil(c,d,t,chartInk);
 c.strokeStyle='#7b6e59';c.lineWidth=1;c.strokeRect(21.5,21.5,1157,632);
 line(c,48,77,93,77,ORANGE,4);
 type(c,'ALPHA DUNGEON   /   '+(d.gauntlet?(d.tag.startsWith('HB1-')?'BLOCK BOOTSTRAP':d.tag.startsWith('G3I-')?'IRONMAN':d.tag.startsWith('G3-')?'GAUNTLET G3':'GAUNTLET'):d.tag.endsWith(':X')?t.exp:t.mode),107,88,740,MONO,30,IVORY,850);
 if(d.practice)type(c,t.practice,50,118,445,MONO,18,ORANGE,850);
 type(c,d.tag,871,88,282,MONO,30,DIM,800);
 if(d.gauntlet)type(c,d.ticks+'/'+d.gauntlet.plannedTicks+' TICKS',825,118,327,MONO,18,DIM,750);
 const floor=d.gauntlet;
 const floorInk=!floor?IVORY:(floor.wiped||floor.liquidationTick!==null)?CRIMSON:floor.floor>=10&&floor.cleared?'#ffb000':IVORY;
 type(c,d.title,47,181,floor?865:734,SANS,floor?52:70,floorInk,900);
 if(floor?.floor>10)type(c,floorStatus(floor,d.lang,d.ticks),49,211,556,MONO,20,floorInk,850);
 const alphaInk=d.alpha?.score<1000?'#ff8dac':d.alpha?.score<2500?'#ffc677':d.alpha?.score<15000?'#8fffc5':d.alpha?.score<40000?'#ca9eff':'#ffda8b';
 if(d.alpha){
  alphaMedallion(c,badge,475,219,129);
  type(c,'ALPHA SCORE',49,237,405,MONO,30,DIM,850);
  const number=new Intl.NumberFormat(d.lang==='fr'?'fr-FR':'en-US',{maximumFractionDigits:0}).format(d.alpha.score);
  type(c,number,41,326,badge?430:556,SANS,90,alphaInk,950);
  type(c,t.net+' · '+percent(d.netBps,true,d.lang),49,357,badge?419:544,MONO,29,IVORY,800);
 }else{
  type(c,t.net,49,236,630,MONO,31,DIM,800);
  type(c,percent(d.netBps,true,d.lang),41,361,chart?556:737,SANS,124,d.netBps<0?(chart?CRIMSON:ORANGE):IVORY,950);
 }
 box(c,936,161,217,190,'#20271ce8');
 line(c,936,161,1153,161,d.rank===1&&!d.tied?'#ffb000':ORANGE,2);
 type(c,t.rank,950,199,196,MONO,28,DIM,800);
 type(c,d.rank+'/'+d.total,946,269,199,SANS,73,IVORY,900);
 type(c,d.tied?t.tie:roster,951,303,192,MONO,25,ORANGE,850);
 type(c,d.presetLabel||(d.tied?roster:''),951,332,192,MONO,22,DIM,750);
 if(d.events?.length)eventRibbon(c,d);
 else if(d.beat){
  const prefix=d.beat.toLowerCase().startsWith(t.beat.toLowerCase()+' ')?'':t.beat+' ';
  type(c,prefix+d.beat,48,387,856,SANS,32,DIM,750,24);
 }
 line(c,48,397,1151,397,'#89836b');
 box(c,47,418,1106,141,'#1c221a');
 if(!d.alpha){line(c,423,431,423,547,'#656150');line(c,790,431,790,547,'#656150');}
 const qr=!!(d.ghostUrl&&QR?.draw(c,d.ghostUrl,949,410,193));
 if(d.alpha)alphaMetrics(c,d,qr);
 else{
  for(const [x,caption,value] of [
   [66,t.risk,percent(d.drawdownBps,false,d.lang)],[440,hasDrag?t.feeDrag:t.fees,percent(hasDrag?d.feeDragBps:-d.feeBps,true,d.lang)],...(!qr?[[808,t.reference,d.benchBps==null?'—':percent(d.benchBps,true,d.lang)]]:[])
  ]){
   type(c,caption,x,457,325,MONO,29,DIM,800);
   type(c,value,x,515,330,SANS,52,IVORY,900);
  }
  type(c,hasDrag?t.feeDragBase:t.feesBase,440,545,330,SANS,28,DIM,650);
 }
 type(c,d.gauntlet?(d.lang==='fr'?'JOUER AU GAUNTLET':'PLAY THE GAUNTLET'):t.play,48,599,d.alpha?324:380,MONO,31,ORANGE,900);
 if(d.alpha){
  const number=new Intl.NumberFormat(d.lang==='fr'?'fr-FR':'en-US',{maximumFractionDigits:0}).format(d.alpha.score);
  const x=379;
  type(c,'ALPHA SCORE '+number+' · '+d.alpha.tier,x,599,(qr?935:1151)-x,MONO,25,alphaInk,850);
 }else if(d.gradeScore!==null){
  const n=new Intl.NumberFormat(d.lang==='fr'?'fr-FR':'en-US',{style:'percent',maximumFractionDigits:1}).format(d.gradeScore/100);
  type(c,t.grade+' '+n+(d.gradeTier?' · '+d.gradeTier:''),445,599,qr?484:707,MONO,25,d.gradeScore>=80?'#ffb000':d.gradeScore>=60?EMERALD:DIM,800);
 }else type(c,d.ticks.toLocaleString(d.lang==='fr'?'fr-FR':'en-US')+' '+t.sim,462,599,689,SANS,27,DIM,650);
 if(qr){
  type(c,t.scan,950,632,193,MONO,16,IVORY,850);
  type(c,'eclin-hub.github.io/alpha-dungeon-play',48,640,875,MONO,30,IVORY,750,24);
 }else{
  if(d.ghostUrl)type(c,t.noScan,650,622,492,MONO,16,DIM,740);
  else if(d.gauntlet)type(c,d.lang==='fr'?'LIEN DU MODE · PAS DE FANTÔME':'CAMPAIGN ENTRY · NO GHOST',650,622,492,MONO,16,DIM,740);
  type(c,d.url||d.tag,48,640,1102,MONO,36,IVORY,750,24);
 }
}
function art(src='./ordeal-bg.svg'){
 return new Promise(resolve=>{
  if(typeof root.Image!=='function'){resolve(null);return;}
  const i=new root.Image();
  const finish=value=>{clearTimeout(timer);i.onload=null;i.onerror=null;resolve(value);};
  const timer=setTimeout(()=>finish(null),900);
  i.onload=()=>finish(i.naturalWidth>0&&i.naturalHeight>0?i:null);
  i.onerror=()=>finish(null);
  i.src=src;
 });
}
function render(score,img,badge){
 const canvas=root.document.createElement('canvas');
 canvas.width=WIDTH;canvas.height=HEIGHT;
 const c=canvas.getContext('2d',{alpha:false});
 if(!c||typeof canvas.toBlob!=='function')throw Error('PNG export unavailable.');
 if(score.tone==='institutional')institutional(c,score);
 else paint(c,score,img,badge);
 return new Promise((resolve,reject)=>{
  try{canvas.toBlob(blob=>blob?resolve(blob):reject(Error('PNG export failed.')),'image/png');}
  catch(e){reject(e);}
 });
}
// Keep the exact validated challenge even when it is too dense for a readable QR.
async function withGhostMetadata(blob,url){
 if(!url)return blob;
 const data=new Uint8Array(await blob.arrayBuffer());
 if(data.length<20||![137,80,78,71,13,10,26,10].every((v,i)=>data[i]===v))return blob;
 const end=data.length-12;
 if(![0,0,0,0,73,69,78,68].every((v,i)=>data[end+i]===v))return blob;
 const body=new TextEncoder().encode('GhostURL\0'+url),chunk=new Uint8Array(body.length+12),dv=new DataView(chunk.buffer);
 dv.setUint32(0,body.length);chunk.set([116,69,88,116],4);chunk.set(body,8); // tEXt
 let crc=0xffffffff;
 for(let i=4;i<chunk.length-4;i++){
  crc^=chunk[i];for(let b=0;b<8;b++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
 }
 dv.setUint32(chunk.length-4,(crc^0xffffffff)>>>0);
 return new Blob([data.subarray(0,end),chunk,data.subarray(end)],{type:'image/png'});
}
async function png(input){
 const score=validate(input);
 if(!root.document)throw Error('A browser is required to export the card.');
 if(score.tone==='institutional')return withGhostMetadata(await render(score,null,null),score.ghostUrl);
 const [bg,badge]=await Promise.all([art(),score.alpha?.artwork?art(score.alpha.artwork):null]);
 let blob;try{blob=await render(score,bg,badge);}catch(e){if(!bg&&!badge)throw e;blob=await render(score,null,null);}
 return withGhostMetadata(blob,score.ghostUrl);
}
const api={WIDTH,HEIGHT,validate,png,withGhostMetadata};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else root.RogueScore=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(){
'use strict';
const A=RogueAlphaScore,Art=RogueArt;
const E=RogueEngine,L=RogueLadder,F=RogueLoadout,P=RoguePolicy;
const params=new URLSearchParams(location.search),legacyCampaign=params.get('rules')==='G1';
const rules=params.get('rules'),bootstrap=params.get('tape')==='bootstrap'&&!legacyCampaign&&rules!=='G2',ironman=rules==='Ironman'||bootstrap;
let historicalPack=null,historicalHash=null,historicalError='',historicalLoading=false,historicalRequest=0;
const modernCampaign=!legacyCampaign&&rules!=='G2'&&typeof RogueG3!=='undefined'&&typeof RogueG3Campaign!=='undefined';
const G=legacyCampaign?RogueGauntlet:modernCampaign?RogueG3:RogueInstitutional;
const floorFor=(level,state)=>bootstrap?RogueG3Bootstrap.floor(level,historicalPack):modernCampaign?G.floor(level,{ironman,active:state?.active??[]}):G.floor(level);
const institutional=()=>!legacyCampaign&&inGauntlet();
const $=id=>document.getElementById(id);
const canon='https://eclin-hub.github.io/alpha-dungeon-play/';
const manifest=JSON.parse($('ai-benchmarks').textContent),benchmarkRecords=manifest.models;
const protocol=JSON.parse($('blind-prompt').textContent);
const referenceOnly=protocol.summary.verified===0,mixedRoster=protocol.summary.verified>0&&!protocol.summary.allVerified;
if(benchmarkRecords.length!==5)throw Error('Exactly five preset squads are required');
const words={
 blind:['BLIND SEED','GRAINE À L’AVEUGLE'],headline:['Outtrade the ghost.','Bats le fantôme.'],loadIntro:['Zero lookahead. 30 bps on turnover. Outtrade five rivals on today’s blind market.','Aucun prix futur. 30 pb sur la rotation. Bats cinq rivaux sur le marché du jour.'],mode:['Run mode','Mode de jeu'],presets:['Quick presets','Stratégies rapides'],daily:['Daily · 252 ticks','Daily · 252 ticks'],expedition:['Expedition · 1,008 ticks','Expédition · 1 008 ticks'],
 trend:['Trend Follower','Suivi de tendance'],trendTip:['Ride the tape','Suivre le mouvement'],revert:['Mean Reversion','Retour à la moyenne'],revertTip:['Fade the move','Jouer le retour'],breakout:['Vol Breakout','Cassure de volatilité'],breakoutTip:['Chase the break','Suivre la cassure'],
 oneLine:['YOUR RULE','TA RÈGLE'],run:['Run arena','Lancer le duel'],forge:['Open Forge','Ouvrir la Forge'],forgeHint:['Build a rule using market observations and position state. A cloned squad keeps every sleeve and rule.','Crée une règle à partir des observations de marché et de la position. Une escouade clonée conserve toutes ses règles.'],metric:['Metric','Indicateur'],window:['Window','Fenêtre'],compare:['Compare','Comparer'],threshold:['Threshold','Seuil'],exposure:['Target exposure','Exposition cible'],otherwise:['Otherwise','Sinon'],long:['+100% long','+100 % acheteur'],halfLong:['+50% long','+50 % acheteur'],cash:['0% cash','0 % liquide'],halfShort:['−50% short','−50 % vendeur'],short:['−100% short','−100 % vendeur'],cashOpt:['Cash','Liquidités'],hold:['Keep exposure','Maintenir la cible'],equip:['Equip rule','Équiper la règle'],
 disclaimer:['Five local reference squads · provider receipts pending. Same seed and fees for every contender.','Cinq escouades de référence · preuves fournisseurs en attente. Même graine et mêmes frais pour tous.'],classic:['Classic AD1 / D1','Classique AD1 / D1'],tick:['TICK','TICK'],net:['NET RETURN','RENDEMENT NET'],aiRank:['RIVAL RANK','RANG'],arenaTitle:['The arena','L’arène'],postTitle:['Post-Mortem','Débrief'],loadout:['Back to Loadout','Revenir à la préparation'],rankings:['Rival ladder','Classement des rivaux'],rankNote:['Same seed, same Forge schema and fees. Ties use net return rounded to 1 bp.','Même graine, même schéma Forge et mêmes frais. Les ex æquo sont calculés au point de base près.'],regimes:['Regimes revealed','Régimes révélés'],poster:['X score card','Carte de score pour X'],makeCard:['Create PNG','Créer le PNG'],download:['Download PNG','Télécharger le PNG'],copy:['Copy ghost link','Copier le lien fantôme'],inspectAi:['Inspect rival squads','Inspecter les rivaux'],close:['Close','Fermer'],playback:['Playback speed','Vitesse de lecture'],instant:['Instant','Instantané'],legendYou:['Your squad','Ton escouade'],legendBench:['Buy & Hold','Achat-conservation'],shareX:['Share on X','Partager sur X'],proposed:['Pinned system prompt for the one-shot protocol. See each slot for capture status.','Prompt système du protocole à un essai. Chaque escouade indique son statut.'],viewPrompt:['View the exact protocol prompt','Voir le prompt exact du protocole'],shareWarning:['The ghost link contains your strategy. Share it only if you want others to see it.','Le lien du fantôme contient ta stratégie. Partage-le seulement si tu veux la rendre lisible.'],
 riskDesk:['Risk desk · live','Bureau des risques · direct'],
 gradeTitle:['ALPHA SCORE','SCORE ALPHA'],gradeExplain:['What goes into this score?','Comment le score est calculé ?'],
 gradeMethod:['Simulated only. To unlock the exponential formula: positive net return, Sharpe ≥ 1, PF ≥ 1.50, max drawdown ≤ 8%, no liquidation. Heavy penalties beyond 3% max or 2.5% rolling drawdown; +12% multiplier per rival beaten. Annualization assumes 252 ticks per year. Rank names are parody, not affiliations.','Simulation uniquement. Pour débloquer la formule exponentielle : rendement net positif, Sharpe ≥ 1, PF ≥ 1,50, drawdown max ≤ 8 %, aucune liquidation. Forte pénalité au-delà de 3 % de baisse max ou 2,5 % sur 20 ticks ; +12 % par rival battu. Annualisation à 252 ticks par an. Les rangs sont parodiques, sans affiliation.'],
 chartReviewTitle:['Replay the tape','Revoir la partie'],chartHint:['Drag to inspect each tick. Lines show cumulative return after fees.','Déplace le curseur pour lire chaque tick. Les courbes montrent le rendement cumulé après frais.'],chartSlider:['Inspect tick','Inspecter le tick'],
 journalHistory:['Last 30 days','30 derniers jours'],revealRule:['Reveal challenger strategy','Voir la stratégie du fantôme'],
 nickname:['Public nickname (optional)','Pseudo public (facultatif)'],replyGhost:['Send your ghost back','Renvoie-lui ton fantôme'],
 historicalReplay:['Historical Replay','Replay historique'],podRules:['Independent asset rules','Règles indépendantes par actif'],autoDiversify:['Auto-Diversify Sleeves','Diversifier les poches'],ruleTokens:['Insert rule tokens','Insérer des éléments de règle'],volumeStarter:['Load a volume rule','Charger une règle de volume'],syntheticTape:['Synthetic OHLCV','Bougies OHLCV synthétiques'],podHelp:['Blank fields reuse the main rule. Capital is divided equally. Forge signals are combined into one target per asset.','Les champs vides reprennent la règle principale. Le capital est réparti à parts égales. Les signaux Forge sont combinés en une cible par actif.'],
 simTitle:['How the market is simulated','Comment le marché est simulé'],community:['Community ladder','Classement communautaire'],
 simBody:['Seeded synthetic prices combine drift, noise and regime shocks. The rule only sees past and current observations and position state through tick t; the order uses the next close at t+1. R3/R4 charges 30 bp on each sleeve’s absolute target change, including the exit. This is not a forecast or live trading.','Les prix synthétiques combinent tendance, bruit et chocs. La règle voit les observations et l’état de la position jusqu’au tick t ; l’ordre s’exécute à la clôture suivante t+1. En R3/R4, chaque variation absolue d’exposition coûte 30 pb, sortie comprise. Ce n’est ni une prévision ni du trading réel.'],
 gameModes:['Game mode','Mode de jeu'],gameDaily:['Daily Arena','Arène du jour'],gameGauntlet:['The Gauntlet · 10 floors','The Gauntlet · 10 étages'],
 floorSelect:['Floor select','Choix de l’étage'],floorClear:['Clear conditions','Conditions de réussite'],floorHazards:['Hazard modifiers','Dangers et paramètres'],
 gauntletBlind:['The Gauntlet · Blind campaign','The Gauntlet · Campagne à l’aveugle'],activeContract:['Active Contract','Contrat actif'],resumeDraft:['Your floor clear is saved. Draft a contract to continue.','Ton étage franchi est enregistré. Choisis un contrat pour continuer.'],
 brokerTitle:['Pick your Prime Broker contract','Choisis ton contrat de courtage'],resetCampaign:['Reset run','Réinitialiser la campagne'],
 resetGauntletInfo:['Start a fresh campaign seed at Floor 1. This clears Gauntlet progress on this device only. Daily streaks and history stay unchanged.','Repars de l’étage 1 sur une nouvelle graine. Seule la progression Gauntlet sur cet appareil est effacée. Le Daily reste intact.'],
 cancelReset:['Cancel','Annuler'],tweakGauntlet:['Tweak rule in Forge','Ajuster la règle en Forge']
};
const envLabels={
 historical:['Resampled historical OHLCV','Bougies historiques rééchantillonnées','Aligned 10–15-day blocks. No fixed sequence of market regimes.','Blocs alignés de 10 à 15 jours. Aucun enchaînement fixe de régimes.'],
 bull:['Steady Bull','Hausse régulière','An upward drift through shallow pullbacks.','Une hausse progressive avec de petits replis.'],
 crash:['Volatility Crash','Krach de volatilité','A sudden break followed by wider swings.','Un décrochage brutal suivi de variations plus fortes.'],
 range:['Choppy Range','Range haché','Direction keeps reversing inside a band.','Le prix inverse souvent sa direction dans une bande.'],
 rug:['Parabolic Rug-Pull','Hausse parabolique puis chute','A fast melt-up before an abrupt reversal.','Une envolée rapide, puis un retournement brutal.']
};
const metrics=[['sma','Moving average','Moyenne mobile'],['ema','Exponential moving average','Moyenne exponentielle'],['return','Return (decimal)','Rendement (décimal)'],['rsi','RSI (0–100)','RSI (0–100)'],['volatility','Volatility (decimal)','Volatilité (décimal)'],['breakoutGap','Breakout gap (decimal)','Écart de cassure (décimal)'],['close','Previous close','Clôture précédente'],['pos','Signed position','Position signée'],['bars_in_trade','Bars in trade','Barres dans le trade'],['trade_pnl','Trade P&L (decimal)','P&L du trade (décimal)'],['dd','Drawdown (decimal)','Drawdown (décimal)'],['peak_dd','Peak drawdown (decimal)','Drawdown depuis le pic (décimal)']];
const noWindow=new Set(['close','pos','bars_in_trade','trade_pnl','dd','peak_dd']);
const initialHash=()=>{try{return decodeURIComponent(location.hash.slice(1));}catch{return '';}};
if(/^(?:AD1|D1:)/.test(initialHash())){location.replace('classic.html'+location.hash);return;}
let language='en';try{if(localStorage.getItem('alpha.r2.lang')==='fr')language='fr';}catch{}
const tr=(a,b)=>language==='fr'?b:a;
const w=key=>words[key]?.[language==='fr'?1:0]||key;
const pct=(v,sign=true)=>new Intl.NumberFormat(language==='fr'?'fr-FR':'en-US',{style:'percent',minimumFractionDigits:2,maximumFractionDigits:2,signDisplay:sign?'exceptZero':'never'}).format(Math.abs(v)<.00005?0:v).replace(/^-/,'−');
const ni=x=>new Intl.NumberFormat(language==='fr'?'fr-FR':'en-US').format(x);
const elem=(tag,text,klass)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(klass)n.className=klass;return n;};
const selected=initialHash();
window.addEventListener("hashchange",()=>{if(initialHash()!==selected)location.reload();});
function parseChallenge(h){
 const m=/^(R[234]):(\d{4}-\d{2}-\d{2})(?::(X))?(?::(0|-?[1-9]\d{0,6}))?$/.exec(h);
 const day=m&&E.daily(m[2],m[1]);
 return day?{day,exp:!!m[3],target:m[4]===undefined?null:Number(m[4])}:null;
}
const inbound=RogueGhost.read(location.hash),ghostRequest=inbound&&parseChallenge(inbound.seed);
const requested=ghostRequest||parseChallenge(selected);
let day=requested?.day||E.daily(new Date(),'R4'),exp=!!requested?.exp,target=requested?.target??null,challengerPlan=ghostRequest?inbound.plan:null;
let challengerNickname=ghostRequest?inbound.nickname||'':'',challengeMemo=null;
let storage=null;try{storage=localStorage;}catch{}
const tone=typeof RogueTone!=='undefined'?RogueTone.create({storage,location,history}):{get:()=> 'fintwit',set:()=>{},isInstitutional:()=>false,href:x=>x};
const serious=()=>tone.isInstitutional();
const tonalURL=url=>tone.href(url);
const neutralLabels={
 headline:['Trading rule simulation','Simulation de règles de trading'],loadIntro:['Compare five reference strategies on the same simulated market.','Compare cinq stratégies de référence sur le même marché simulé.'],
 arenaTitle:['Live simulation','Simulation en direct'],postTitle:['Results and review','Résultats et analyse'],gauntletBlind:['Risk campaign · simulated markets','Campagne de risque · marchés simulés'],
 inspectAi:['Inspect reference strategies','Examiner les stratégies de référence'],legendYou:['Your strategy','Votre stratégie'],rankings:['Reference ranking','Classement de référence'],
 replyGhost:['Share your comparative run','Partager la comparaison'],copy:['Copy comparison link','Copier le lien de comparaison'],relics:['Run diagnostics','Diagnostics du test'],
 chartReviewTitle:['Review simulated performance','Revoir la performance simulée'],revealRule:['Reveal comparison strategy','Afficher la stratégie de comparaison'],gameGauntlet:['Risk campaign · 10 stages','Campagne de risque · 10 étapes'],gameDaily:['Daily simulation','Simulation quotidienne'],ghost:['Comparison strategy','Stratégie de comparaison']
};
function applyTone(){
 const button=$('toneToggle'),status=$('toneStatus');
 document.documentElement.dataset.tone=tone.get();delete document.documentElement.dataset.toneBoot;
 button.textContent=serious()?'🔒':'🔓';button.setAttribute('aria-pressed',String(serious()));
 button.setAttribute('aria-label',typeof RogueTone!=='undefined'?RogueTone.copy('toneToggle',language):tr('Institutional tone','Registre institutionnel'));button.title=button.getAttribute('aria-label');
 status.textContent=serious()?RogueTone.copy('toneStatus',language):'X Arena';
 document.querySelectorAll('a[href^="./"],a[data-tone-href]').forEach(a=>{const base=a.dataset.toneHref??a.getAttribute('href');a.dataset.toneHref=base;a.href=tonalURL(base);});
}

const g2key='alpha-dungeon.gauntlet.institutional.v1';
const campaignStorage=legacyCampaign||!storage?storage:{getItem:()=>storage.getItem(g2key),setItem:(_,v)=>storage.setItem(g2key,v)};
const journal=RogueJournal.create(storage),nicknameKey='alpha.r4.nickname';
let campaign=modernCampaign?RogueG3Campaign.create(bootstrap?null:storage,{ironman}):RogueGauntletProgress.create(campaignStorage);
function bootstrapSession(hash){
 const key='alpha-dungeon.gauntlet.hb1.'+hash;
 return RogueG3Campaign.create(storage?{getItem:()=>storage.getItem(key),setItem:(_,v)=>storage.setItem(key,v)}:null,{ironman:true});
}
let gameMode=params.get('mode')==='gauntlet'?'gauntlet':'daily';
const gauntletURL=canon+'?mode=gauntlet'+(legacyCampaign?'&rules=G1':modernCampaign?(bootstrap?'&tape=bootstrap':ironman?'&rules=Ironman':''):'&rules=G2');
const inGauntlet=()=>gameMode==='gauntlet';
try{$('ghostNickname').value=storage?.getItem(nicknameKey)||'';}catch{}
const isR4=()=>inGauntlet()||P.versionOf(day)==='R4';
const safeRelease=new URLSearchParams(location.search).get('release');
$('buildVersion').textContent='R4.7.0'+(safeRelease&&/^[a-zA-Z0-9._-]{1,28}$/.test(safeRelease)?' · '+safeRelease:'');
let phase='loadout',draftOnly=false,equipped=null,report=null,pngUrl=null,runId=0,pngRun=0,speed=1;
const examplePrices=Object.freeze(Array.from({length:201},(_,i)=>100+i*.2+Math.sin(i/6)*.14));
const sampleCtx=Object.freeze({close:examplePrices.at(-1),pos:.25,trade_pnl:.015,bars_in_trade:6,dd:.02,peak_dd:.02,
 metric:(name,n)=>E.metric(examplePrices,name,n)});
const proxySample=Object.freeze({...sampleCtx,...E.syntheticContext(examplePrices)});
const firstExample='return(10) > 0.01 ? 0.75 : 0';
const sampleBars=Object.freeze(examplePrices.map((close,i)=>Object.freeze({open:close,high:close,low:close,close,volume:100+i%7})));
const ruleSample=Object.freeze({...sampleCtx,...sampleBars.at(-1),metric:(name,n)=>RogueVolume.NAMES.includes(name)?RogueVolume.metric(sampleBars,name,n):E.metric(examplePrices,name,n)});
function showSleeveRule(input,out){
 const text=input.value.trim();
 input.removeAttribute('aria-invalid');
 if(!text){out.dataset.state='empty';out.textContent=tr('Uses the main rule.','Reprend la règle principale.');return;}
 try{
  const rule=RogueRule.compileReplay(text);
  try{
   const signal=rule.decide(ruleSample);
   out.dataset.state='valid';
   out.textContent=tr('VALID · Sample signal: ','VALIDE · Signal d’exemple : ')+new Intl.NumberFormat(language==='fr'?'fr-FR':'en-US',{minimumFractionDigits:2,maximumFractionDigits:2,signDisplay:'exceptZero'}).format(signal);
  }catch(e){out.dataset.state='sample-missing';out.textContent=tr('VALID SYNTAX · Sample unavailable: ','SYNTAXE VALIDE · Exemple indisponible : ')+e.message;}
 }catch(e){input.setAttribute('aria-invalid','true');out.dataset.state='invalid';out.textContent=tr('INVALID · ','INVALIDE · ')+e.message;}
}

let ruleError=null;
function showRule(){
 const input=$('expression'),v=input.value,out=$('ruleStatus'),hint=$('ruleExample');
 input.removeAttribute('aria-invalid');ruleError=null;
 if(!v.trim()){out.dataset.state='empty';out.textContent=equipped?tr('FORGE SQUAD EQUIPPED','ESCOUADE FORGE ÉQUIPÉE'):tr('NO RULE · Cash unless you enter a rule','AUCUNE RÈGLE · Liquidités par défaut');hint.textContent=tr('Example: ','Exemple : ')+firstExample;return true;}
 try{
  const result=institutional()?{value:RogueRule.compileReplay(v).decide(ruleSample)}:isR4()?RogueRule.preview(v,proxySample):RogueRule.previewLegacy(v,sampleCtx);
  if(result.value===null){out.dataset.state='sample-missing';
   const issues={'division-by-zero':tr('division by zero','division par zéro'),'non-finite':tr('non-finite value','valeur non finie'),missing:tr('missing input','donnée manquante')};
   out.textContent=tr('VALID SYNTAX · Sample unavailable: ','SYNTAXE VALIDE · Exemple indisponible : ')+(issues[result.issue]||result.issue);
  }else{
   out.dataset.state='valid';
   const value=new Intl.NumberFormat(language==='fr'?'fr-FR':'en-US',{minimumFractionDigits:2,maximumFractionDigits:2,signDisplay:'exceptZero'}).format(result.value);
   out.textContent=tr('VALID · Sample signal: ','VALIDE · Signal d’exemple : ')+value;
  }
  hint.textContent=tr('Fixed example, not a preview of the daily tape.','Exemple fixe, sans données du Daily.');
  return true;
 }catch(e){
  ruleError=e;out.dataset.state='invalid';out.textContent=tr('INVALID · ','INVALIDE · ')+e.message;
  hint.textContent=tr('Try: ','Essaie : ')+firstExample;input.setAttribute('aria-invalid','true');
  return false;
 }
}
const legacyCardText={
 trend:'return(12) > 0 ? 0.75 : return(12) < 0 ? -0.75 : 0',
 revert:'rsi(14) <= 30 ? 0.6 : rsi(14) >= 70 ? -0.6 : 0',
 breakout:'return(10) > 2 * vol(20) ? 0.65 : return(10) < -2 * vol(20) ? -0.65 : 0'
};
let activeCard=null;
function unselectCards(){activeCard=null;document.querySelectorAll('[data-quick]').forEach(x=>x.setAttribute('aria-pressed','false'));}
function pickCard(button){
 const key=button.dataset.quick,config=P.quickConfig(key,inGauntlet()?'R4':day);
 unselectCards();button.setAttribute('aria-pressed','true');equipped=null;activeCard=config;
 $('expression').value=config.line??legacyCardText[config.key];$('loadError').textContent='';
 drawLoad();RogueSynth.unlock('click');
}
function utcNow(){return new Date();}
function refreshDay(){
 if(!requested&&phase==='loadout'){
  const today=E.daily(utcNow(),'R4');if(today.id!==day.id){day=today;unselectCards();}
 }
}
function journalSnapshot(){return journal.snapshot(utcNow(),exp);}
function rankedEligible(){return isR4()&&!challengerPlan&&day.date===utcNow().toISOString().slice(0,10);}
let journalKey='';
function paintCountdown(t=utcNow()){
 const s=Math.ceil(RogueJournal.countdown(t)/1000),clock=[Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,'0')).join(':');
 $('seedCountdown').textContent=tr('Next UTC seed ','Prochaine graine UTC ')+clock;
}
function drawJournal(){
 const t=utcNow(),j=journalSnapshot(),eligible=rankedEligible();
 const mode=!eligible||j.hasToday?'practice':!j.available?'untracked':'ranked';
 const banner=$('runModeBanner');
 banner.dataset.mode=mode;banner.textContent=mode==='ranked'?tr('RANKED · first run today','CLASSÉ · première partie du jour'):mode==='practice'?tr('PRACTICE · unlimited runs','ENTRAÎNEMENT · parties illimitées'):tr('UNTRACKED · storage unavailable','NON CLASSÉ · stockage indisponible');
 paintCountdown(t);
 const key=[mode,exp,language,j.date,j.streak,j.bestRank,j.history.length].join(':');
 if(key+tone.get()===journalKey)return;journalKey=key+tone.get();
 $('journalStreak').textContent=(serious()?'':'🔥 ')+ni(j.streak)+' '+tr(j.streak===1?'day streak':'day streak',j.streak===1?'jour de suite':'jours de suite');
 $('journalBest').textContent=tr('Best rank ','Meilleur rang ')+(j.bestRank?'#'+j.bestRank:'—');
 $('journalHistory').replaceChildren(...(j.history.length?j.history.map(r=>elem('li',r.date+' · #'+r.rank+'/6 · '+pct(r.net))):[elem('li',tr('No recorded runs in this mode.','Aucune partie enregistrée dans ce mode.'))]));
}
function rivalEntries(){
 const rows=institutional()?P.institutionalRivals():P.rivalConfigs(inGauntlet()?'R4':day,benchmarkRecords),modern=P.rivalConfigs('R4',benchmarkRecords);
 return rows.map((row,i)=>{
  if(isR4()||benchmarkRecords[i].status==='verified')return row;
  return {...row,label:modern[i].label+' · '+tr('Legacy','Archive'),squad:{...row.squad,name:modern[i].label}};
 });
}
function scoreFor(curve,bench,others){return (isR4()?RogueGrade.grade:RogueGrade.legacy)({net:curve.net,benchmarkNet:bench.net,maxDD:curve.maxDD,costs:curve.costs,trades:curve.trades,rivals:others});}
function challengeLabel(){return challengerNickname||tr('A challenger','Un adversaire');}
function challengerStats(){
 if(!challengerPlan)return null;
 if(!challengeMemo||challengeMemo.plan!==challengerPlan||challengeMemo.day!==day.id||challengeMemo.exp!==exp){
  const rooms=P.markets(E,day,exp),opts=P.options(day),play=config=>L.replay(E,rooms,P.planFor(config,day),opts);
  const result=play(challengerPlan),reference=L.replay(E,rooms,[{weight:1,decide:()=>1}],opts);
  const rivalRuns=rivalEntries().map(play),rivals=rivalRuns.map(x=>x.net);
  challengeMemo={plan:challengerPlan,day:day.id,exp,result,ranking:L.rank(result.net,rivals),grade:scoreFor(result,reference,rivals),rivalRuns};
 }
 return challengeMemo;
}
function drawChallenge(){
 const panel=$('challengePreview');panel.hidden=!challengerPlan||inGauntlet();
 const h=$('loadTitle'),intro=$('loadIntro');
 if(inGauntlet()){if(serious()){h.textContent=tr('Risk campaign','Campagne de risque');intro.textContent=tr('Compare rule performance under escalating simulated execution and risk constraints.','Comparez les performances sous des contraintes simulées d’exécution et de risque croissantes.');return;}if(modernCampaign){h.textContent=tr('Survive the Gauntlet.','Survis au Gauntlet.');intro.textContent=ironman?tr('Ironman: baseline rules, no events or drafts.','Ironman : règles de base, sans événement ni choix.'):tr('Draft lasting effects between floors. Hidden events are revealed as you encounter them.','Choisis des effets durables entre les étages. Les événements cachés se révèlent en jeu.');return;}h.textContent=tr('Survive the Gauntlet.','Survis au Gauntlet.');intro.textContent=institutional()?tr('Zero lookahead. Real volume market impact. Outtrade five rivals across 10 escalating Gauntlet floors.','Aucun regard vers le futur. Impact calculé à partir du volume. Bats cinq rivaux sur dix étages de difficulté croissante.'):tr('10 escalating floors. Sudden-death liquidation. Dynamic slippage. Three margin calls and your campaign is wiped.','10 étages de plus en plus durs. Liquidation immédiate. Surcoût d’exécution variable. Trois appels de marge et la campagne repart de zéro.');return;}
 if(!challengerPlan){h.textContent=serious()?tr(...neutralLabels.headline):w('headline');intro.textContent=serious()?tr(...neutralLabels.loadIntro):w('loadIntro');return;}
 const q=challengerStats(),nav=q.result.equity,total=nav.length-1,axis=RogueScale.scale(Math.min(...nav)-1,Math.max(...nav)-1);
 const x=t=>8+624*t/total,y=n=>91-82*(n-1-axis.min)/(axis.max-axis.min);
 h.textContent=serious()?tr('Strategy comparison','Comparaison de stratégies'):tr('Beat the ghost.','Bats le fantôme.');
 intro.textContent=challengeLabel()+' '+tr('scored ','a fait ')+pct(q.result.net)+' ('+q.ranking.rank+'/6) '+tr('on this seed.','sur cette graine.');
 $('challengeHeadline').textContent=tr('CHALLENGER EQUITY','COURBE DU FANTÔME');
 const challengerGrade=isR4()?scoreLabel(alphaFor(q.result,q.rivalRuns).result.score):gradePercent(q.grade.score)+' · '+gradeLabel(q.grade);
 $('challengeMeta').textContent=challengerGrade+' · '+tr('Challenge practice. Strategy revealed after your run.','Défi non classé. Stratégie révélée après ta partie.');
 $('challengeChart').querySelector('.challenge-guide').setAttribute('d','M8 '+y(1)+'H632');
 $('challengeChart').querySelector('.challenge-path').setAttribute('d',RogueScale.path(nav,total,total,y,x,120));
}
const contractCopy={
 maker:['Zero Maker Rebate','Rebate maker zéro','0 bp increasing exposure; 70 bp on reductions and exits. A flip pays for its closing leg.','Entrées et hausses à 0 pb ; réductions et sorties à 70 pb. Un retournement paie sur la fermeture.'],
 cooldown:['Cooldown Lock','Verrou de détention','A new position is locked for 10 bars. Room exits and liquidation can still close it.','Une nouvelle position est verrouillée 10 barres. La fin de salle et la liquidation peuvent toujours la fermer.'],
 leverage:['Leveraged Mandate','Mandat à effet de levier','Targets ×1.5, capped at ±150%. Liquidation tightens by 3 percentage points.','Cible ×1,5, plafonnée à ±150 %. Le seuil de liquidation se resserre de 3 points.'],
 hedge:['Tail Hedge Rebate','Protection de queue','Rebates 20% of market losses on a tick worse than −3%. Costs 15 bp of current NAV every 25 ticks.','Rembourse 20 % de la perte de marché sur un tick pire que −3 %. Coûte 15 pb du capital courant tous les 25 ticks.']
};
const contractLabel=id=>contractCopy[id]?tr(contractCopy[id][0],contractCopy[id][1]):'';
const contractInfo=id=>institutional()&&id==='maker'?tr('Broker fee 0 bp on adds; base +2 bp on reductions, capped at 10 bp. Market impact still applies.','Commission : 0 pb à l’ajout ; base +2 pb à la réduction, plafonnée à 10 pb. L’impact de marché reste dû.'):contractCopy[id]?tr(contractCopy[id][2],contractCopy[id][3]):'';
const floorHeading=f=>serious()?tr('Risk stage ','Étape de risque ')+ni(f.level):tr(f.name,f.fr||f.name);
const isEndless=f=>f.level>10;
const floorNumber=f=>serious()?tr('RISK TEST ','TEST DE RISQUE ')+ni(f.level):isEndless(f)?tr('ENDLESS FLOOR ','ÉTAGE SANS FIN ')+ni(f.level):tr('FLOOR ','ÉTAGE ')+f.level+' / 10';
function paintLives(count){
 const bar=$('marginCalls');bar.hidden=!inGauntlet();if(bar.hidden)return;
 const lives=count??campaign.snapshot().lives;
 const label=tr('MARGIN CALLS LEFT','APPELS DE MARGE RESTANTS');
 bar.dataset.lives=String(lives);
 bar.replaceChildren(elem('span',label+':'),elem('strong',Array.from({length:3},(_,i)=>i<lives?'♥':'♡').join(' '),'hearts'));
 bar.lastChild.setAttribute('aria-hidden','true');
 bar.setAttribute('aria-label',label+': '+lives+'/3');
}
function ddLimit(f,contract){return f.limit-(contract==='leverage'?.03:0);}
function hurdleCopy(f){
 const h=f.hurdle,parts=[];
 if(modernCampaign)return tr('Positive net · full tape · Alpha Score ≥ ','Net positif · durée complète · Alpha Score ≥ ')+ni(h.score)+' · DD < '+metricPct(h.maxDD,false)+' · ×'+formatRatio(f.scoreMultiplier??1);
 if(institutional())return tr('Positive net · ','Rendement net positif · ')+'Sharpe > '+formatRatio(h.sharpeAbove)+' · DD < '+metricPct(h.maxDD,false)+(h.pfAbove?' · PF > '+formatRatio(h.pfAbove):'')+' · '+ni(f.ticks)+tr(' ticks',' ticks');
 if(h.netAbove!==undefined&&h.netAbove!==null)parts.push(tr('Net return > ','Rendement net > ')+pct(h.netAbove));
 if(h.buyHold)parts.push(tr('Beat buy & hold','Battre le buy & hold'));
 if(h.beats)parts.push(h.beats===5?tr('Rank #1 solo (beat 5/5 rivals)','1re place sans ex æquo (battre 5/5 rivaux)'):tr('Beat at least ','Battre au moins ')+h.beats+'/5 '+tr('rivals','rivaux'));
 if(h.calmarAbove!==undefined&&h.calmarAbove!==null)parts.push('Calmar > '+Number(h.calmarAbove).toLocaleString(language==='fr'?'fr-FR':'en-US',{minimumFractionDigits:1}));
 return parts.join(' + ')+'. '+tr('Finish all ','Terminer les ')+ni(f.ticks)+' ticks.';
}
function hazardCopy(f,contract){
 if(modernCampaign){
  const bp=n=>new Intl.NumberFormat(language==='fr'?'fr-FR':'en-US',{maximumFractionDigits:2}).format(n);
  return dollars(f.aum)+' · '+f.assets.map(assetLabel).join(' / ')+' · '+tr('Commission ','Commission ')+bp(f.baseCommissionBps)+' → '+bp(f.commissionBps)+' '+tr('bp','pb')+' · '+tr('Liquidation ','Liquidation ')+metricPct(f.baseLimit,false)+' → '+metricPct(f.limit,false)+' · '+tr('Score ×','Score ×')+formatRatio(f.scoreMultiplier??1);
 }
 if(institutional())return dollars(f.aum)+' · '+f.assets.map(assetLabel).join(' / ')+' · '+f.commissionBps+tr(' bp commission · ',' pb de commission · ')+
  tr('volume impact · borrow ','impact lié au volume · emprunt ')+metricPct(f.annualBorrowBps/10000,false)+tr('/yr · liquidation ','/an · liquidation ')+pct(-ddLimit(f,contract));
 const parts=[f.bps+' '+tr('bp base friction','pb de frais de base'),tr('liquidation at ','liquidation à ')+pct(-ddLimit(f,contract))+' DD'];
 if(f.slippage)parts.push(tr('high-volatility turnover rises to ','en forte volatilité, frais jusqu’à ')+f.slippage.peakBps+' '+tr('bp','pb'));
 if(f.funding)parts.push(f.funding+' '+tr('bp per tick on short notional','pb par tick sur le notionnel vendeur'));
 if(f.level===7)parts.push(tr('unannounced two-tick gaps (−12% to −18% combined)','sauts sans préavis sur deux ticks (−12 % à −18 % cumulés)'));
 if(isEndless(f))parts.push(tr('escalating two-tick gaps','sauts sur deux ticks plus violents'));
 if(f.level===8)parts.push(tr('high-noise mean reversion','retour à la moyenne très bruité'));
 return parts.join(' · ');
}
function paintMarketSource(){
 const show=inGauntlet()&&modernCampaign;
 $('marketSourcePanel').hidden=!show;
 $('bootstrapPackPanel').hidden=!show||!bootstrap;
 $('marketSourceTitle').textContent=tr('Market tape','Données de marché');
 $('syntheticMarket').textContent=tr('Synthetic Jump-Diffusion','Diffusion avec sauts synthétiques');
 $('bootstrapMarket').textContent=tr('Historical Block-Bootstrap','Bootstrap historique par blocs');
 $('syntheticMarket').setAttribute('aria-current',String(!bootstrap));
 $('bootstrapMarket').setAttribute('aria-current',String(bootstrap));
 $('bootstrapPackLabel').textContent=tr('Import a daily OHLCV training pack','Importer des bougies OHLCV journalières d’entraînement');
 $('bootstrapGuide').textContent=tr('Replay and validation guide','Guide Replay et validation');
 $('bootstrapDisclaimer').textContent=tr('Local file only. Samples 10–15 consecutive days per block; bars from 2026 onward are excluded. This is a stress test, not a held-out backtest or order-book replay.','Fichier local uniquement. Blocs de 10 à 15 jours consécutifs ; les bougies à partir de 2026 sont exclues. C’est un test de résistance, pas un backtest hors échantillon ni une reproduction du carnet d’ordres.');
 $('bootstrapStatus').textContent=historicalLoading?tr('Checking training data…','Vérification des données d’entraînement…'):historicalError?tr('Import refused: ','Import refusé : ')+historicalError:historicalPack?tr('Loaded: ','Importé : ')+historicalPack.assets.join(' / ')+' · '+historicalPack.quoteCurrency+' · SHA-256 '+historicalHash.slice(0,12):tr('No dataset loaded. Import a training pack to play.','Aucun jeu de données chargé. Importe un fichier pour jouer.');
 $('adaptiveZStarter').textContent=tr('Adaptive Z-Score','Z-score adaptatif');
 $('adaptiveZStarter').title=tr('Experimental and aggressive: targets +75% or −50%. Not a validated strategy.','Exemple agressif : cible +75 % ou −50 %. Ce n’est pas une stratégie validée.');
 $('adaptiveZStarter').hidden=!isR4();
}
function updateModeControls(){
 const g=inGauntlet();
 document.body.dataset.game=g?'gauntlet':'daily';paintMarketSource();
 $('gameDaily').setAttribute('aria-pressed',String(!g));$('gameGauntlet').setAttribute('aria-pressed',String(g));
 document.querySelectorAll('[data-daily-only]').forEach(n=>{n.hidden=g;});
 document.querySelectorAll('[data-ohlcv-chip]').forEach(n=>{n.hidden=!isR4();});
 $('gauntletPanel').hidden=!g;$('gauntletBlind').hidden=!g;$('volumeStarter').hidden=!isR4();$('syntheticTape').hidden=!institutional()||bootstrap;if(!g){$('portfolioPanel').hidden=true;$('g3Modes').hidden=true;}
}
function eventCopy(id){
 const e=RogueG3.getEvent(id),copy=typeof RogueTone!=='undefined'?RogueTone.event(e,tone.get(),language):{title:tr(e?.title_en,e?.title_fr),headline:tr(e?.headline_en,e?.headline_fr),badge:e?.badge},x=e?.effects??{},parts=[],rate=v=>pct(v);
 for(const [key,en,fr] of [['volMult','Volatility','Volatilité'],['volumeMult','Volume','Volume'],['driftScale','Drift','Dérive'],['scoreMult','Score','Score']])if(x[key]!==undefined)parts.push(tr(en,fr)+' ×'+formatRatio(x[key]));
 if(x.feeBps)parts.push(tr('Commission','Commission')+' '+(x.feeBps>0?'+':'')+ni(x.feeBps)+' '+tr('bp','pb'));
 if(x.ddTighten)parts.push(tr('Drawdown limit','Limite de drawdown')+' '+rate(-x.ddTighten));
 if(x.driftAdd)parts.push(tr('Drift per tick','Dérive par tick')+' '+rate(x.driftAdd));
 if(x.momentumAdd)parts.push(tr('Momentum','Momentum')+' '+rate(x.momentumAdd));
 if(x.pulse)parts.push(tr('Pulse every ','Impulsion tous les ')+ni(x.pulse.every)+' ticks · '+rate(x.pulse.jump)+(x.pulse.alternate?' '+tr('(alternates)','(alternée)'):'')+(x.pulse.volumeMult?' / '+tr('volume','volume')+' ×'+formatRatio(x.pulse.volumeMult):''));
 return {title:copy.title??tr('Market event','Événement de marché'),headline:copy.headline??tr('Market event','Événement de marché'),badge:copy.badge??'',description:parts.join(' · '),category:e?.category??'persistent'};
}
const localizedEvent=e=>{const copy=eventCopy(e.id),category=e.category??copy.category;return {id:e.id,title:copy.title,badge:copy.badge||copy.title,category:category==='shock'||category==='one_off'?'shock':'regime',tick:e.tick};};
function paintG3Badges(id,active){
 const box=$(id);box.hidden=!active?.length;
 box.replaceChildren(...(active??[]).map(key=>{const e=eventCopy(key);const n=elem('span',(e.badge?e.badge+' · ':'')+e.title,'g3-badge');n.title=e.description;return n;}));
}
function drawBroker(id,state,show){
 const panel=$(id);panel.hidden=!show;const deck=panel.querySelector('.broker-options');
 if(!show){deck.replaceChildren();return;}
 panel.querySelector('h2,h3').textContent=(modernCampaign?tr('Draft an event','Choisis un événement'):w('brokerTitle'))+' · '+tr('Floor ','Étage ')+state.pending;
 deck.replaceChildren(...state.offers.map((key,i)=>{
  const card=elem('button',undefined,'tarot broker-card');card.type='button';
  const event=modernCampaign?eventCopy(key):null;card.append(cardArt(key),elem('strong',event?(event.badge?event.badge+' · ':'')+event.title:contractLabel(key)),elem('small',event?.description??contractInfo(key)));tilt(card);
  card.onclick=()=>{
   campaign.choose(key);RogueSynth.unlock('click');leavePost();
  };
  return card;
 }));
}
const podOverrides=Object.create(null);
const assetLabels={EQ:['Equities','Actions'],RATES:['Rates','Taux'],GOLD:['Gold','Or'],CRYPTO:['Crypto','Crypto']};
const assetLabel=id=>assetLabels[id]?tr(...assetLabels[id]):id;
const dollars=x=>new Intl.NumberFormat(language==='fr'?'fr-FR':'en-US',{style:'currency',currency:'USD',maximumFractionDigits:0,notation:'compact'}).format(x);
const podTemplates=Object.freeze({
 EQ:['rel_volume(20) > .70 && close > vwap(25) && return(14) > 0 ? .25 : 0','Volume-filtered trend','Tendance filtrée par le volume'],
 RATES:['vol(20) < .008 && close > sma(35) ? .35 : 0','Low-vol defensive allocation','Allocation défensive à faible volatilité'],
 GOLD:['return(12) > 2.25 * vol(20) && rel_volume(20) > .75 ? .28 : 0','Volatility breakout','Cassure de volatilité'],
 CRYPTO:['vol(14) < .025 && rsi(10) < 27 && rel_volume(20) > .55 ? .18 : 0','Capped mean reversion','Retour à la moyenne, exposition plafonnée']
});
let activeRuleInput=null;
function ruleInput(){
 const n=activeRuleInput;
 return n?.isConnected&&(n.id==='expression'||institutional()&&$('portfolioPanel').open&&!$('portfolioPanel').hidden)?n:$('expression');
}
function paintChipTarget(){
 const q=ruleInput(),name=q.dataset.assetRule?assetLabel(q.dataset.assetRule):tr('main rule','règle principale');
 $('chipTarget').textContent=tr('Insert into: ','Insertion dans : ')+name;
}
function drawPod(profile){
 const panel=$('portfolioPanel');panel.hidden=bootstrap||!institutional()||profile.assets.length<2;
 const link=elem('a',institutional()?tr('Open archived arcade Gauntlet (G1)','Ouvrir l’ancien Gauntlet arcade (G1)'):tr('Open institutional Gauntlet (G2)','Ouvrir le Gauntlet institutionnel (G2)'));
 link.href=tonalURL(institutional()?'./?mode=gauntlet&rules=G1':'./?mode=gauntlet&rules=G2');$('ruleSetLink').replaceChildren(link);
 $('podFeedback').textContent='';
 if(panel.hidden){paintChipTarget();return;}
 $('portfolioInputs').replaceChildren(...profile.assets.map(asset=>{
  const label=elem('label',assetLabel(asset)),input=elem('input');
  input.type='text';input.dataset.assetRule=asset;input.maxLength=RogueRule.LIMIT;input.value=podOverrides[asset]||'';input.spellcheck=false;input.autocomplete='off';input.autocapitalize='off';input.placeholder=tr('Reuse main rule','Reprendre la règle principale');input.setAttribute('aria-describedby','chipTarget');
  const status=elem('small');status.className='rule-state';status.id='sleeve-status-'+asset;status.setAttribute('role','status');
  input.setAttribute('aria-describedby',status.id+' chipTarget');
  input.oninput=()=>{podOverrides[asset]=input.value;$('loadError').textContent='';showSleeveRule(input,status);};
  label.append(input,status);showSleeveRule(input,status);return label;
 }));
 paintChipTarget();
}
$('portfolioPanel').addEventListener('toggle',paintChipTarget);
$('autoDiversify').onclick=()=>{
 if(!institutional()||$('portfolioPanel').hidden)return;
 const used=[];
 for(const input of $('portfolioInputs').querySelectorAll('[data-asset-rule]')){
  const id=input.dataset.assetRule,template=podTemplates[id];if(!template)continue;
  input.value=template[0];input.dispatchEvent(new Event('input',{bubbles:true}));used.push(assetLabel(id)+' : '+tr(template[1],template[2]));
 }
 $('podFeedback').textContent=used.join(' · ')+'. '+tr('Different signals, not guaranteed decorrelation.','Signaux distincts, sans garantie de décorrélation.');
};
function drawFloor(){
 const state=campaign.snapshot(),f=floorFor(state.selected,state),pending=state.pending===state.selected;
 $('activeContractTitle').textContent=modernCampaign?tr('Active events','Événements actifs'):w('activeContract');
 $('floorCounter').textContent=floorNumber(f);$('floorTitle').textContent=floorHeading(f);
 $('floorHurdle').textContent=hurdleCopy(f)+(bootstrap&&f.level===10?tr(' · Parameter Stability must pass',' · Le test de stabilité doit réussir'):'');$('floorHazards').textContent=hazardCopy(f,state.contract);drawPod(f);
 const select=$('floorSelect');
 const levels=[...new Set([...(G.FLOORS??RogueInstitutional.FLOORS).slice(0,state.unlocked).map(p=>p.level),...Array.from({length:Math.min(12,Math.max(0,state.unlocked-10))},(_,i)=>Math.max(11,state.unlocked-11)+i),state.selected])].sort((a,b)=>a-b);
 select.replaceChildren(...levels.map(level=>{const p=floorFor(level,state);
  const option=elem('option',p.level+' · '+floorHeading(p)+(p.level<=state.clears?' ✓':''));
  option.value=String(p.level);return option;
 }));
 select.value=String(state.selected);
 const slot=$('floorContract');slot.replaceChildren();
 const modes=$('g3Modes');modes.hidden=!modernCampaign||bootstrap;
 if(modernCampaign){
  $('g3Events').textContent=tr('Events','Événements');$('g3Ironman').textContent=tr('Ironman · no events','Ironman · sans événements');
  $('g3Events').setAttribute('aria-current',String(!ironman));$('g3Ironman').setAttribute('aria-current',String(ironman));
  $('g3Archives').textContent=tr('Archive G2','Archive G2');$('g3ArchiveG1').textContent=tr('Archive G1','Archive G1');
  for(const key of state.active??[]){const e=eventCopy(key), n=elem('div',undefined,'tarot equipped-contract');n.append(elem('strong',e.title),elem('small',e.description));slot.append(n);}
 }
 if(state.contract){const card=elem('div',undefined,'tarot equipped-contract');card.append(cardArt(state.contract),elem('strong',contractLabel(state.contract)),elem('small',contractInfo(state.contract)));tilt(card);slot.append(card);}
 else if(!slot.childElementCount)slot.append(elem('p',modernCampaign?(ironman?tr('Baseline rules only.','Règles de base uniquement.'):tr('No active events. Clear the first floor to draft.','Aucun événement actif. Franchis le premier étage pour choisir.')):tr('None — Clear Floor 1 to draft','Aucun contrat : franchis l’étage 1 pour en choisir un.'),'note'));
 $('campaignStatus').textContent=tr('Campaign seed ','Graine de campagne ')+state.seed+' · '+(state.available?tr('saved on this device','enregistrée sur cet appareil'):tr('session only: storage unavailable','session seulement : stockage indisponible'))+
  (state.attempt?tr(' · Attempt ',' · Tentative ')+ni(state.attempt+1):'');
 const button=$('strategy').querySelector('.primary');button.disabled=pending||bootstrap&&(!historicalPack||historicalLoading);
 button.textContent=isEndless(f)?tr('Enter Endless floor ','Entrer à l’étage sans fin ')+ni(f.level):tr('Enter floor ','Entrer à l’étage ')+f.level;
}
function setGame(next){
 if(phase!=='loadout'||!['daily','gauntlet'].includes(next)||next===gameMode)return;
 const hadOhlcv=isR4();gameMode=next;unselectCards();if(hadOhlcv!==isR4())mountForge();
 const u=new URL(location.href);
 if(inGauntlet())u.searchParams.set('mode','gauntlet');else u.searchParams.delete('mode');
 history.replaceState(null,'',u.href);
 drawLoad();renderMap();applyTone();if(inGauntlet())resumeDraft();
}
$('bootstrapPack').onchange=async e=>{
 const file=e.target.files?.[0],ticket=++historicalRequest;if(!file)return;
 historicalLoading=true;historicalError='';paintMarketSource();drawFloor();
 try{
  if(file.size>6000000)throw Error('Choose a JSON pack of at most 6 MB.');
  const bytes=await file.arrayBuffer(),pack=RogueG3Bootstrap.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('');
  if(ticket!==historicalRequest)return;
  campaign=bootstrapSession(digest);historicalHash=digest;historicalPack=pack;
 }catch(error){if(ticket===historicalRequest)historicalError=error.message+(historicalPack?tr(' Previous training pack still active.',' Le fichier précédent reste actif.'):'');}
 finally{if(ticket===historicalRequest){historicalLoading=false;e.target.value='';paintMarketSource();if(inGauntlet()){drawFloor();renderMap();}}}
};
$('adaptiveZStarter').onclick=()=>{
 if(!isR4())return;
 unselectCards();equipped=null;$('loadError').textContent='';
 $('expression').value=RogueG3Bootstrap.ZSCORE;$('expression').focus();showRule();
};
$('gameDaily').onclick=()=>setGame('daily');$('gameGauntlet').onclick=()=>setGame('gauntlet');
$('floorSelect').onchange=()=>{campaign.selectFloor(Number($('floorSelect').value));drawFloor();renderMap();paintQueen(campaign.snapshot().selected);};
$('resetCampaign').onclick=()=>{$('resetGauntletDialog').returnValue='';$('resetGauntletDialog').showModal();};
$('resetGauntletDialog').addEventListener('close',()=>{
 if($('resetGauntletDialog').returnValue==='reset'){campaign.reset();drawFloor();renderMap();paintQueen(1);}
});
function setMode(mode){
 if(phase!=='loadout')return;
 if(exp!==mode){exp=mode;target=null;challengerPlan=null;challengerNickname='';challengeMemo=null;history.replaceState(null,'',location.href.split('#')[0]+(requested?'#'+day.id+(exp?':X':''):'') );}
 drawLoad();
}
function setPhase(next){
 phase=next;for(const k of ['loadout','arena','post'])$(k).hidden=k!==next;document.body.dataset.phase=next;
 $('phase').textContent={loadout:tr('01 / LOADOUT','01 / PRÉPARATION'),arena:tr('02 / ARENA','02 / ARÈNE'),post:tr('03 / POST-MORTEM','03 / DÉBRIEF')}[next];
 $('en').disabled=$('fr').disabled=$('toneToggle').disabled=next==='arena';
 try{window.scrollTo({top:0,behavior:'instant'});}catch{window.scrollTo(0,0);}
 const h=$({loadout:'loadTitle',arena:'arenaTitle',post:'postTitle'}[next]);h.tabIndex=-1;h.focus({preventScroll:true});
}
function labelize(){
 document.documentElement.lang=language;document.title=serious()?tr('Alpha Dungeon · Trading Simulation','Alpha Dungeon · Simulation de trading'):'Alpha Dungeon · Outtrade the Ghost';
 applyTone();
 document.querySelectorAll('[data-label]').forEach(n=>{n.textContent=serious()&&neutralLabels[n.dataset.label]?tr(...neutralLabels[n.dataset.label]):w(n.dataset.label);});
 document.querySelectorAll('[data-aria]').forEach(n=>n.setAttribute('aria-label',w(n.dataset.aria)));
 $('trace').setAttribute('aria-label',tr('Live net equity: your run and the leading preset','Capital net en direct : ta partie et le meilleur preset'));
 $('expression').setAttribute('aria-label',w('oneLine'));
 $('en').setAttribute('aria-pressed',String(language==='en'));$('fr').setAttribute('aria-pressed',String(language==='fr'));
 $('phase').textContent={loadout:tr('01 / LOADOUT','01 / PRÉPARATION'),arena:tr('02 / ARENA','02 / ARÈNE'),post:tr('03 / POST-MORTEM','03 / DÉBRIEF')}[phase];
 mountForge();drawLoad();renderMap();applyTone();
 $('sfx').textContent=RogueSynth.enabled()?'SFX ON':'SFX OFF';
 $('sfx').setAttribute('aria-pressed',String(RogueSynth.enabled()));
 if(draftOnly)renderDraft();else if(phase==='post'&&report){drawPost();renderCard();}
 if($('inspect').open)drawInspect();
}
function mountForge(){
 RogueForge.mount($('forgeEditor'),{lang:language,squad:equipped,ohlcv:isR4(),onSave:s=>{
  equipped=s;unselectCards();$('expression').value='';$('loadError').textContent='';drawLoad();$('forge').open=false;
  $('strategy').querySelector('.primary').focus();
 },onError:msg=>{$('loadError').textContent=msg;}});
}
function disclosureText(){
 if(isR4()||!protocol.summary.allVerified)return tr(
  'Five hand-authored reference rivals on the same synthetic market. No model claims.',
  'Cinq rivaux de référence écrits à la main sur le même marché synthétique. Pas de résultats attribués à des modèles.'
 );
 return tr('Archived, verified captures. See each receipt.','Captures historiques vérifiées : voir chaque reçu.');
}
function drawLoad(){
 if(!inGauntlet())refreshDay();updateModeControls();$('expression').placeholder=P.placeholder(inGauntlet()?'R4':day);
 if(inGauntlet()){drawFloor();}else{const run=$('strategy').querySelector('.primary');run.disabled=false;run.textContent=w('run');drawJournal();}
 drawChallenge();delete document.documentElement.dataset.gauntletBoot;delete document.documentElement.dataset.gauntletRules;showRule();paintChipTarget();paintQueen(inGauntlet()?campaign.snapshot().selected:0);
 $('loadout').querySelector('[data-label="disclaimer"]').textContent=disclosureText();
 $('loadout').querySelector('[data-label="simBody"]').textContent=institutional()?tr(
  (modernCampaign?'Gauntlet G3 uses synthetic OHLCV. Drafted modifiers affect subsequent floors, outside Ironman. ':'Gauntlet G2 uses synthetic OHLCV. ')+' Capital scales from $25k to '+(modernCampaign?'$300m':'$5B')+' over ten floors. Commission is 3–10 bp; square-root market impact uses the last known volume and volatility. Orders execute at the next open. Daily R3/R4 instead charges 30 bp on turnover. No live trading.',
  (modernCampaign?'Le Gauntlet G3 utilise des bougies OHLCV synthétiques. Les événements choisis affectent les étages suivants, hors Ironman. ':'Le Gauntlet G2 utilise des bougies OHLCV synthétiques. ')+' Le capital passe de 25 k$ à '+(modernCampaign?'300 M$':'5 Md$')+' sur dix étages. La commission est de 3 à 10 pb ; l’impact en racine carrée utilise le dernier volume et la dernière volatilité connus. Exécution à l’ouverture suivante. Le Daily R3/R4 coûte 30 pb sur la rotation. Aucun trading réel.'
 ):inGauntlet()?tr(
  'Gauntlet G1 uses synthetic prices and its original arcade execution assumptions. Each floor shows its costs and liquidation threshold. No live trading.',
  'Le Gauntlet G1 utilise des prix synthétiques et conserve les frais du mode arcade. Chaque étage affiche ses frais et son seuil de liquidation. Aucun trading réel.'
 ):w('simBody');
 if(isR4()&&!institutional())$('loadout').querySelector('[data-label=simBody]').textContent+=' '+tr(
  'Open, high, low and volume are synthetic proxies derived from known closes. They do not change the original price tape or execution costs.',
  'L’ouverture, le plus haut, le plus bas et le volume sont des approximations synthétiques dérivées des clôtures connues. Les prix et les coûts d’exécution d’origine restent inchangés.'
 );
 $('dayStamp').textContent=day.date+' UTC';
 $('modeDaily').setAttribute('aria-pressed',String(!exp));$('modeExp').setAttribute('aria-pressed',String(exp));
 $('activeBuild').textContent=equipped?tr('Equipped: ','Équipée : ')+equipped.name+tr(' · typing a rule overrides it.',' · une ligne saisie est prioritaire.'):tr('Paste a rule, choose a card, or leave blank for cash.','Colle une règle, choisis une carte ou laisse vide pour rester en liquidités.');
 if(!inGauntlet()&&target!==null)$('activeBuild').textContent+=' '+tr('Link target: ','Score du lien : ')+pct(target/10000)+'.';
 if(!inGauntlet()&&challengerPlan)$('activeBuild').textContent+=' '+(serious()?tr('Comparison rule loaded.','Règle de comparaison chargée.'):tr('Exact challenger ghost loaded.','Fantôme exact chargé.'));
 const box=$('equippedDeck');box.hidden=!equipped;box.replaceChildren();
 if(equipped)for(const [i,s] of equipped.sleeves.entries()){
  const card=elem('div',undefined,'tarot'),x=elem('b',tr('Sleeve ','Chevalier ')+(i+1)+' · '+pct(s.weight,false));card.append(sigil(JSON.stringify(s)),x);box.append(card);tilt(card);
 }
}
$('modeDaily').onclick=()=>{setMode(false);renderMap();};
$('modeExp').onclick=()=>{setMode(true);renderMap();};
$('en').onclick=()=>setLanguage('en');$('fr').onclick=()=>setLanguage('fr');
function setLanguage(l){
 if(phase==='arena')return;language=l;try{localStorage.setItem('alpha.r2.lang',l);}catch{}
 clearCard();labelize();
}
$('sfx').onclick=()=>{
 const enabled=!RogueSynth.enabled();RogueSynth.setEnabled(enabled);
 if(enabled)RogueSynth.unlock('click');
 $('sfx').textContent=enabled?'SFX ON':'SFX OFF';$('sfx').setAttribute('aria-pressed',String(enabled));
};
$('expression').maxLength=RogueRule.LIMIT;
$('expression').onpaste=e=>{
 const x=e.clipboardData?.getData('text')?.trim()||'';
 if(/[\r\n\u2028\u2029]/.test(x)||x.length>RogueRule.LIMIT){e.preventDefault();$('loadError').textContent=tr('Paste a single line of up to 480 characters.','Colle une ligne de 480 caractères maximum.');}
};
$('expression').oninput=()=>{unselectCards();$('loadError').textContent='';showRule();};
$('strategy').onsubmit=e=>{e.preventDefault();fire();};
$('volumeStarter').onclick=()=>{
 if(!isR4())return;
 unselectCards();equipped=null;$('loadError').textContent='';
 $('expression').value='return(8) < -0.025 || vol(10) > 0.032 ? 0 : (close > sma(25) * 1.01 && volume > volume_sma(20) * 0.9 ? 0.65 : (pos > 0 && close > sma(30) * 0.992 ? pos : 0))';
 $('expression').focus();showRule();
};
document.querySelectorAll('[data-quick]').forEach(b=>b.onclick=()=>pickCard(b));
$('strategy').addEventListener('focusin',e=>{
 if(e.target.matches('#expression,[data-asset-rule]')){activeRuleInput=e.target;paintChipTarget();}
});
document.querySelectorAll('[data-insert]').forEach(b=>{
 // Touch and keyboard preserve selection. Do not select or splice another field.
 b.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse')e.preventDefault();});
 b.onclick=()=>{
  const el=ruleInput(),token=b.dataset.insert;
  let start=el.selectionStart??el.value.length,end=el.selectionEnd??start;
  if(el.id==='expression'&&start===end&&ruleError?.code==='NAME'&&token[0]!==' '){
   const at=ruleError.index,m=/^[a-zA-Z_][a-zA-Z_0-9]*/.exec(el.value.slice(at));
   if(m&&start>=at&&start<=at+m[0].length){start=at;end=at+m[0].length;}
  }
  if(el.value.length-(end-start)+token.length>RogueRule.LIMIT)return;
  el.setRangeText(token,start,end,'end');el.focus({preventScroll:true});el.dispatchEvent(new Event('input',{bubbles:true}));
 };
});

function choose(){
 if(activeCard)return activeCard;
 const line=$('expression').value.trim();
 return line?{kind:'line',line}:equipped?{kind:'forge',squad:equipped}:{kind:'line',line:'0'};
}
function fire(){
 if(phase!=='loadout')return;
 if(inGauntlet()){fireGauntlet();return;}
 refreshDay();
 if(!showRule()){$('expression').focus();return;}
 RogueSynth.unlock('click');$('loadError').textContent='';
 try{
  const config=choose(),plan=P.planFor(config,day),rooms=P.markets(E,day,exp),opts=P.options(day);
  const player=L.replay(E,rooms,plan,opts);player.feeBps=30;
  const ais=rivalEntries().map(rival=>({s:rival.squad,label:rival.label,result:L.replay(E,rooms,P.planFor(rival,day),opts)}));
  const reference=L.replay(E,rooms,[{weight:1,decide:()=>1}],opts);
  const rivals=ais.map(x=>x.result.net),ranking=L.rank(player.net,rivals);
  const grade=scoreFor(player,reference,rivals);
  const top=ais.slice().sort((a,b)=>b.result.net-a.result.net)[0];
  const challenger=challengerStats(),ghost=challenger?{label:challengeLabel(),result:challenger.result}:top;
  let at6=null;
  if(player.net<0){at6=L.replay(E,rooms,plan,{...opts,feeBps:6});at6.feeBps=6;}
  const crashIndex=rooms.findIndex(r=>r.id==='crash');
  const crash=!exp||crashIndex<0?null:{occurred:true,survived:player.roomStats[crashIndex].survived,maxDD:player.roomStats[crashIndex].maxDD};
  const facts=RogueBadges.analyze({player,ais,at6,crash,comparison:reference});
  report={seed:day.seed,player,ais,reference,grade,rooms:rooms.map(x=>x.id),ranking,top,ghost,config,challenger:!!challengerPlan,
   badge:facts.primary||{id:'runner',name:'DUNGEON RUNNER',explain:'Completed the simulated run.'},badges:facts.badges,tag:day.id+(exp?':X':''),target};
  const now=utcNow();
  report.mode=journal.record({date:day.date,seed:report.tag,exp,config,rank:ranking.rank,net:player.net,maxDD:player.maxDD,fees:player.costs,grade},
    {now,eligible:rankedEligible()});
  report.streak=journal.snapshot(now,exp).streak;
  report.challengerPlan=challengerPlan;report.challengerNickname=challengerNickname;
  if(speed===0)speed=1;
  animate(report);
 }catch(e){$('loadError').textContent=tr(e.message,'Impossible de lancer : '+e.message);$('expression').focus();}
}
function padStopped(run,count){
 if(run.equity.length>=count)return run;
 const pad=(series,fill)=>[...series,...Array(count-series.length).fill(fill)];
 return {...run,equity:pad(run.equity,run.equity.at(-1)),gross:pad(run.gross,run.gross.at(-1)),feesByBar:pad(run.feesByBar,0)};
}
function fireGauntlet(){
 const state=campaign.snapshot(),profile=floorFor(state.selected,state);
 if(state.pending===state.selected)return;
 if(!showRule()){$('expression').focus();return;}
 RogueSynth.unlock('click');$('loadError').textContent='';
 try{
  if(bootstrap&&(!historicalPack||historicalLoading))throw Error(tr('Import an OHLCV training pack first.','Importe d’abord un fichier OHLCV d’entraînement.'));
  const config=choose(),pod=institutional(),generated=bootstrap?RogueG3Bootstrap.markets(profile,historicalPack,state.seed,state.attempt):pod?G.markets(profile.level,state.seed,state.attempt,modernCampaign?{ironman,active:state.active,shock:state.shock}:undefined):null;
  const rooms=pod?generated.rooms:G.markets(E,profile.level,state.seed,state.attempt);
  const opts={E,profile,rooms,...(pod?{barsPerYear:generated.barsPerYear}:{})};
  const policy='R4',play=(plan,contract=null,captureReceipts=false)=>(pod?RoguePodLedger:RogueGauntletLedger).run({...opts,plan,contract,captureReceipts});
  const playPlan=(cfg,edits)=>pod?RoguePodPolicy.plan(cfg,profile.assets,edits):P.planFor(cfg,policy);
  if(pod&&!bootstrap&&profile.assets.length>1)for(const asset of profile.assets){
   const line=podOverrides[asset];if(!line?.trim())continue;
   try{RogueRule.compileReplay(line.trim());}catch(e){const input=document.querySelector('[data-asset-rule="'+asset+'"]');input?.setAttribute('aria-invalid','true');throw Error(assetLabel(asset)+': '+e.message);}
  }
  const player=play(playPlan(config,pod&&!bootstrap&&profile.assets.length>1?podOverrides:undefined),state.contract,true);
  const reference=play(playPlan({kind:'line',line:'1'}));
  const ais=rivalEntries().map(r=>({label:r.label,s:r.squad,result:play(playPlan(r))}));
  const rivals=ais.map(x=>x.result.net),ranking=L.rank(player.net,rivals),top=ais.slice().sort((a,b)=>b.result.net-a.result.net)[0];
  const stats=modernCampaign?alphaFor(player,ais.map(x=>x.result),profile).result:pod?A.evaluate(player):null;
  let verdict=G.verdict(profile,{player:pod?{...player,stats:{sharpe:stats.sharpe,profitFactor:stats.pf,...(modernCampaign?{score:stats.score}:{})}}:player,benchmark:reference,rivals:ais.map(x=>x.result)});
  let stability=null;
  if(modernCampaign){
   if(config.kind!=='line'||!bootstrap&&profile.assets.some(asset=>podOverrides[asset]?.trim())){
    stability={status:'single-rule-required',passed:false};
   }else if(player.liquidationTick){
    stability={status:'base-liquidated',passed:false};
   }else{
    stability=RogueParameterStability.evaluate(config.line,{compile:RogueRule.compileReplay,baseSharpe:stats.sharpe,run:line=>{
     const neighbor=play(playPlan({kind:'line',line}),state.contract);
     if(neighbor.liquidationTick||neighbor.insolvent||neighbor.ticks!==profile.ticks)return Math.min(0,stats.sharpe);
     return A.evaluate(neighbor,[],{barsPerYear:profile.barsPerYear}).sharpe;
    }});
   }
   verdict=RogueG3Bootstrap.applyStability(verdict,profile,stability);
  }
  const grade=player.liquidationTick?{score:.1,tier:'larperking'}:RogueGrade.grade({net:player.net,benchmarkNet:reference.net,maxDD:player.maxDD,costs:player.costs,trades:player.trades,rivals});
  const count=player.equity.length;
  const eventTimeline=modernCampaign&&!ironman?(player.events??generated.events??(generated.event?[generated.event]:[])).filter(e=>e&&Number.isInteger(e.tick)&&e.tick>=1&&e.tick<count).sort((a,b)=>a.tick-b.tick):[];
  report={player,ais:ais.map(a=>({...a,result:padStopped(a.result,count)})),reference:padStopped(reference,count),grade,ranking,top,ghost:{label:top.label,result:padStopped(top.result,count)},config,
   podOverrides:bootstrap?{}:{...podOverrides},stability,marketTape:bootstrap?{kind:'historical_block_bootstrap',version:'HB1',datasetSha256:historicalHash,trainingBefore:historicalPack.trainingBefore,quoteCurrency:historicalPack.quoteCurrency,assets:[...profile.assets]}:null,eventTimeline,rooms:rooms.map(x=>x.id),mode:'gauntlet',tag:(bootstrap?'HB1-F':modernCampaign?(ironman?'G3I-F':'G3-F'):pod?'G2-F':'G1-F')+profile.level,gauntlet:{profile,verdict,pod,contract:state.contract,seed:state.seed,attempt:state.attempt,attemptId:state.attemptId,plannedTicks:profile.ticks,startLives:state.lives,g3:modernCampaign,active:state.active},
   badge:{id:'gauntlet',name:player.liquidationTick?tr('LIQUIDATED','LIQUIDÉ'):verdict.cleared?tr('FLOOR CLEARED','ÉTAGE FRANCHI'):tr('HURDLE MISSED','CONDITION NON ATTEINTE'),explain:''},badges:[]};
  if(speed===0)speed=1;
  animate(report);
 }catch(e){$('loadError').textContent=tr('Cannot start the floor: ','Impossible de lancer l’étage : ')+e.message;$('expression').focus();}
}
function hashText(value){let h=2166136261;for(const c of value)h=Math.imul(h^c.charCodeAt(0),16777619)>>>0;return h;}
const glyphs=[
 ['M7 25l9-10 9 10M7 18l9-10 9 10M10 28h12'],
 ['M7 6h18M7 26h18M9 6c0 12 14 8 14 20M23 6c0 12-14 8-14 20'],
 ['M18 3L7 18h8l-1 11 11-16h-9z'],
 ['M16 3l12 13-12 13L4 16zM16 8l7 8-7 8-7-8z'],
 ['M4 20h6l4-13 4 22 4-15h6']
];
function logicGlyph(value){
 const counts=[/return|sma|ema/g,/rsi|revert/g,/volatility|breakout/g,/peak_dd|trade_pnl|\bdd\b/g,/bars_in_trade|pos|cash/g]
   .map(expr=>(value.match(expr)||[]).length);
 const high=Math.max(...counts);return high?counts.indexOf(high):hashText(value)%glyphs.length;
}
function sigil(value,kind){
 const holder=elem('span',undefined,'sigil'),svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 32 32');svg.setAttribute('aria-hidden','true');
 const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',glyphs[kind??logicGlyph(value)][0]);path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','2');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');svg.append(path);
 const pip=document.createElementNS(svg.namespaceURI,'circle');pip.setAttribute('cx',String(5+11*(hashText(value)%3)));pip.setAttribute('cy','29');pip.setAttribute('r','1');pip.setAttribute('fill','currentColor');pip.setAttribute('opacity','.65');svg.append(pip);
 holder.append(svg);return holder;
}
function tilt(card){
 if(matchMedia('(prefers-reduced-motion: reduce)').matches||!matchMedia('(hover:hover) and (pointer:fine)').matches)return;
 card.onpointerenter=()=>RogueSynth.play('hover');
 card.onpointermove=e=>{const b=card.getBoundingClientRect(),x=Math.max(0,Math.min(1,(e.clientX-b.left)/b.width)),y=Math.max(0,Math.min(1,(e.clientY-b.top)/b.height));Object.entries({'--rx':(5-10*y)+'deg','--ry':(10*x-5)+'deg','--fx':100*x+'%','--fy':100*y+'%'}).forEach(([k,v])=>card.style.setProperty(k,v));};
 card.onpointerleave=()=>['--rx','--ry','--fx','--fy'].forEach(k=>card.style.removeProperty(k));
}
function cardArt(key){const node=elem('span',undefined,'engraving');node.setAttribute('aria-hidden','true');node.innerHTML=Art.card(key);return node;}
let queenFloor=null;
function paintQueen(floor){
 if(floor===queenFloor)return;queenFloor=floor;
 $('queenPortrait').innerHTML=serious()?'':Art.queen(floor);
 $('queenPortrait').parentElement.dataset.difficulty=floor>10?'endless':floor>=7?'high':floor>=4?'medium':'calm';
}
document.querySelectorAll('[data-quick]').forEach(el=>{el.prepend(cardArt(el.dataset.quick));tilt(el);});
const neutralScenarios={
 bull:['Upward trend','Tendance haussière'],crash:['Market stress','Stress de marché'],range:['Range-bound market','Marché en intervalle'],rug:['Liquidity shock','Choc de liquidité']
};
const riskCampaignLabel=()=>bootstrap?tr('HISTORICAL BLOCK-BOOTSTRAP','BOOTSTRAP HISTORIQUE'):serious()?tr('RISK CAMPAIGN','CAMPAGNE DE RISQUE'):'THE GAUNTLET';
const roomsTitle=[
 ['Whispering Bull','Taureau silencieux'],['Liquidity Abyss','Abysse de liquidité'],['The Chopping Block','Le Couperet'],['Final Rug Boss','Boss de la chute']
];
let reached=-1,completed=0;
function renderMap(){
 const map=$('dungeonMap');
 map.dataset.mode=gameMode;
 if(inGauntlet()){
  const snap=campaign.snapshot();
  map.setAttribute('aria-label',(serious()?tr('Risk stage progression','Progression des tests de risque'):tr('Gauntlet floor progression','Progression Gauntlet')));
  const g=phase==='loadout'?null:report?.gauntlet,level=g?.profile.level??(draftOnly?snap.pending:snap.selected);
  const wipe=g?.receipt?.wiped,failed=phase==='post'&&!!report?.player.liquidationTick;
  const maxLevel=wipe?level:snap.unlocked;
  paintLives(g?.receipt?.lives??g?.startLives??snap.lives);
  const begin=level>10?Math.max(1,level-7):1;
  map.replaceChildren(...Array.from({length:10},(_,i)=>{const f=floorFor(begin+i,snap);
   const clear=!wipe&&f.level<=snap.clears;
   const n=elem('div',undefined,'map-node');n.dataset.nodeState=f.level===level?(failed?'cracked':clear?'clear':'active'):
    clear?'clear':f.level>maxLevel?'fog':'archived';
   n.textContent=String(f.level).padStart(2,'0');n.title=floorHeading(f);n.setAttribute('aria-label',floorNumber(f)+' · '+floorHeading(f)+' · '+n.dataset.nodeState);
   return n;
  }));
  return;
 }
 paintLives();
 map.setAttribute('aria-label',(serious()?tr('Market scenarios','Scénarios de marché'):tr('Dungeon map','Carte du donjon')));
 const max=exp?4:1;
 map.replaceChildren(...roomsTitle.map(([en,fr],i)=>{
  if(serious())[en,fr]=Object.values(neutralScenarios)[i];
  let state='fog',label=i<max?tr('Shrouded','Voilé'):'—';
  if(i<max&&phase!=='loadout'&&i<=reached){
   state=i<completed?(report.player.roomStats[i].maxDD>.15||!report.player.roomStats[i].survived?'cracked':'clear'):'active';
   label=exp?(isR4()&&phase!=='post'?tr('Room ','Salle ')+(i+1):tr(en,fr)):tr('Daily','Daily');
  }
  const n=elem('div',undefined,'map-node');n.dataset.nodeState=state;
  n.append(elem('b',['I','II','III','IV'][i]),elem('span',label));
  n.setAttribute('aria-label',label+' · '+tr({fog:'hidden',active:'active',clear:'cleared',cracked:'drawdown hit'}[state],{fog:'masqué',active:'actif',clear:'terminé',cracked:'drawdown subi'}[state]));
  return n;
 }));
}
function paintSpeed(){document.querySelectorAll('[data-speed]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.speed)===speed)));}
document.querySelectorAll('[data-speed]').forEach(b=>b.onclick=()=>{speed=Number(b.dataset.speed);paintSpeed();RogueSynth.play('click');});
function makeRivals(ais){
 const deck=$('rivalDeck');deck.replaceChildren();
 const label=elem('h2',tr('Rival deck','Deck adverse'),'sr-only');deck.append(label);
 return ais.map(({s,label,result},i)=>{

  const card=elem('article',undefined,'rival-card tarot'),sig=sigil(JSON.stringify(s.sleeves)),name=elem('span',refName(label,i),'rival-name'),net=elem('strong',pct(0),'rival-value'),st=elem('span','','sr-only');
  card.append(sig,name,net,st);card.dataset.stamp='';card.style.setProperty('--foil',['#00e5ff','#bfa5ff','#ffb000','#ff6c91','#00ff9d'][i]);deck.append(card);tilt(card);
  return {card,net,st,result,peak:1,stamp:''};
 });
}
const tierText={
 larperking:['Larperking','Larperking'],benchwarmer:['Benchwarmer','Sur le banc'],rookie:['Desk Rookie','Apprenti du desk'],survivor:['Tape Survivor','Survivant du marché'],
 profitable:['Profitable','Rentable'],desk:['Desk Quant','Quant de desk'],jane:['Jane Street Quant','Jane Street Quant'],legend:['Dungeon Legend','Légende du donjon']
};
function gradeLabel(grade){return serious()?tr('Archived grade','Note historique'):tr(...tierText[grade.tier]);}
function gradePercent(score){
 return new Intl.NumberFormat(language==='fr'?'fr-FR':'en-US',{style:'percent',maximumFractionDigits:1}).format(score/100);
}
const formatScore=n=>new Intl.NumberFormat(language==='fr'?'fr-FR':'en-US',{maximumFractionDigits:0}).format(n);
const scoreLabel=n=>formatScore(n)+' '+tr('pts','pts');
const formatRatio=n=>Number.isFinite(n)?n.toLocaleString(language==='fr'?'fr-FR':'en-US',{maximumFractionDigits:2,minimumFractionDigits:2}):'—';
function metricPct(n,sign=true){
 if(!Number.isFinite(n))return '—';
 return Math.abs(n)>=100?new Intl.NumberFormat(language==='fr'?'fr-FR':'en-US',{style:'percent',notation:'compact',maximumFractionDigits:1,signDisplay:sign?'exceptZero':'never'}).format(n):pct(n,sign);
}
function riskValues(m){
 return [
  [tr('Annualized return','Rendement annualisé'),metricPct(m.cagr)],
  ['Sharpe',formatRatio(m.sharpe)],
  [tr('Profit factor','Facteur de profit'),formatRatio(m.pf)],
  [tr('Max DD','Drawdown max'),metricPct(m.dd,false)],
  [tr('20-bar DD','Drawdown 20 ticks'),metricPct(m.dd20,false)],
  [tr('Fee drag','Écart brut − net'),metricPct(m.feeDrag),tr('Gross minus net return; not cash fees.','Écart de rendement brut moins net ; pas les frais payés.')],
 ];
}
function initRisk(target,m){
 $(target).replaceChildren(...riskValues(m).map(([label,value,hint])=>{
  const box=elem('div',undefined,'risk-stat');box.append(elem('span',label),elem('strong',value));if(hint)box.title=hint;return box;
 }));
}
function paintRisk(m){
 const nodes=$('liveRisk').querySelectorAll('strong');
 riskValues(m).forEach(([,value],i)=>{if(nodes[i].textContent!==value)nodes[i].textContent=value;});
}
function displayAlpha(report){
 const a=report.alpha.result,m=report.alpha.metrics.at(-1),panel=$('gradePanel');
 panel.dataset.tier=a.tier.color;
 $('gradeValue').textContent=scoreLabel(a.score);
 $('gradeTier').textContent=toneTier(a.tier);
 $('alphaZone').textContent=String(a.tier.color).toUpperCase();
 $('alphaGate').textContent=!a.gates.length?tr('Risk gates passed','Seuils de risque franchis'):tr('RED ZONE · Risk gate failed','ZONE ROUGE · Seuil de risque non franchi');
 $('alphaRoast').textContent='Sharpe '+formatRatio(m.sharpe)+' · PF '+formatRatio(m.pf)+' · DD '+metricPct(m.dd,false)+' — '+(serious()?(RogueTone.diagnose(a,report.gauntlet?.pod?A.RISK_MODES[report.gauntlet.profile.assets.length>=3?'multi':'single']:A.RISK_MODES.legacy,language)):a.roast[language]);
 $('rankArt').innerHTML=serious()?'':Art.rank(rankIndex(a.tier.min));
 const method=panel.querySelector('[data-label="gradeMethod"]');
 if(report.gauntlet?.pod){
  const cfg=A.RISK_MODES[report.gauntlet.profile.assets.length>=3?'multi':'single'];
  method.textContent=tr('Institutional · positive net and no liquidation. Gates: ','Institutionnel · net positif, sans liquidation. Seuils : ')+
   'Sharpe ≥ '+formatRatio(cfg.minSharpe)+' · PF ≥ '+formatRatio(cfg.minPF)+' · DD ≤ '+metricPct(cfg.maxDD,false)+
   tr('. DD decay starts above ','. La pénalité de drawdown commence au-dessus de ')+metricPct(cfg.ddPenaltyStart,false)+'.'+(report.marketTape?tr(' Annualized at 365 daily observations.',' Annualisation sur 365 observations journalières.'):'');
 }else method.textContent=serious()?tr('Simulation only. Full scoring formula requires positive net return, Sharpe ≥ 1, profit factor ≥ 1.50, maximum drawdown ≤ 8% and no liquidation. Annualization: 252 observations per year.','Simulation uniquement. Le barème complet exige un rendement net positif, un Sharpe ≥ 1, un facteur de profit ≥ 1,50, une baisse maximale ≤ 8 % et une absence de liquidation. Annualisation : 252 observations par an.'):w('gradeMethod');
 const legacy=$('legacyGrade');legacy.hidden=!!report.gauntlet||isR4();
 if(!legacy.hidden)legacy.textContent=tr('Archived grade: ','Note historique : ')+gradePercent(report.grade.score)+' · '+gradeLabel(report.grade);
 initRisk('postRisk',m);
}
const rankIndex=min=>[0,100,300,600,1000,2500,6000,15000,40000,100000].indexOf(min);
const toneTier=tier=>serious()?RogueTone.rank(tier.min,language):tier.label;
const refName=(label,i)=>serious()?RogueTone.copy('reference',language)+(i>=0?' '+(i+1):''):label;
function alphaFor(player,rivals,profile){
 const risk=profile?{mode:profile.assets.length>=3?'multi':'single',...(profile.tape==='bootstrap'?{barsPerYear:365}:{})}:undefined;
 const count=player.equity.length;
 const aligned=rivals.map(r=>Array.from({length:count},(_,i)=>r.equity[Math.min(i,r.equity.length-1)]));
 const metrics=A.precompute(player,aligned,risk);
 if(profile&&player.maxDDByBar)for(let i=0;i<metrics.length;i++)metrics[i]={...metrics[i],dd:Math.max(metrics[i].dd,player.maxDDByBar[i])};
 const m=metrics.at(-1);
 const beaten=rivals.filter(r=>L.bps(r.net)<L.bps(player.net)).length;
 const result={...m,...A.score({...m,beaten,liquidated:m.liquidated||!!player.liquidationTick},risk),beaten};
 metrics[metrics.length-1]=result;
 return {metrics,result};
}

const axisInt={en:new Intl.NumberFormat('en-US'),fr:new Intl.NumberFormat('fr-FR')};
function axisPercent(n){
 const locale=language==='fr'?'fr-FR':'en-US';
 return Math.abs(n)>=10?new Intl.NumberFormat(locale,{notation:'compact',maximumFractionDigits:1,signDisplay:'exceptZero'}).format(n*100)+'%':
  new Intl.NumberFormat(locale,{style:'percent',maximumFractionDigits:2,signDisplay:'exceptZero'}).format(n);
}
const svgNS='http://www.w3.org/2000/svg';
function svgNode(tag,attrs,text){
 const node=document.createElementNS(svgNS,tag);
 for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
 if(text!==undefined)node.textContent=text;
 return node;
}
function makePlot(svg){
 const axis=svg.querySelector('.plot-axis'),p=svg.querySelector('.player'),g=svg.querySelector('.ghost'),b=svg.querySelector('.bench'),area=svg.querySelector('.equity-area');
 let key='';
 return {
  paint(curves,tick,total,min,max){
   const width=Math.max(200,svg.clientWidth),height=Math.max(150,svg.clientHeight);
   const domain=RogueScale.scale(min-1,max-1),left=width<420?55:65,right=width-13,top=13,bottom=height-25;
   const x=i=>left+(right-left)*i/total;
   const y=nav=>bottom-(bottom-top)*(nav-1-domain.min)/(domain.max-domain.min);
   const next=[width,height,total,domain.min,domain.max,domain.step,language].join(':');
   if(next!==key){
    key=next;svg.setAttribute('viewBox','0 0 '+width+' '+height);
    const nodes=[];
    for(const mark of domain.ticks){
     const py=y(1+mark),zero=mark===0;
     nodes.push(svgNode('line',{x1:left,y1:py,x2:right,y2:py,class:zero?'plot-zero':''}),
       svgNode('text',{x:left-6,y:py+3,'text-anchor':'end',class:zero?'plot-zero-text':''},axisPercent(mark)));
    }
    const marks=width<420?[0,.5,1]:[0,.25,.5,.75,1];
    marks.forEach((unit,i)=>{
     const n=Math.round(total*unit),px=x(n);
     nodes.push(svgNode('line',{x1:px,y1:top,x2:px,y2:bottom}),
       svgNode('text',{x:px,y:height-7,'text-anchor':i===0?'start':i===marks.length-1?'end':'middle'},axisInt[language].format(n)));
    });
    axis.replaceChildren(...nodes);
   }
   for(const [node,nav] of [[p,curves[0]],[b,curves[1]],[g,curves[2]]])node.setAttribute('d',RogueScale.path(nav,tick,total,y,x));
   area.setAttribute('d',tick?p.getAttribute('d')+'L'+x(tick)+' '+y(1)+'L'+x(0)+' '+y(1)+'Z':'');
   return {x,y,width,height,top,bottom};
  }
 };
}
const arenaPlot=makePlot($('trace')),postPlot=makePlot($('postChart'));
let chartReport=null,chartGeometry=null;
function chartCursor(){
 if(phase!=='post'||!chartGeometry||!chartReport)return;
 const i=Number($('chartRange').value),r=chartReport,nav=[r.player.equity[i],r.reference.equity[i],r.ghost.result.equity[i]];
 const {x,y,top,bottom}=chartGeometry;
 const bx=x(i),cursor=$('postChart').querySelector('.plot-cursor');
 for(const [k,v] of Object.entries({x1:bx,x2:bx,y1:top,y2:bottom}))cursor.setAttribute(k,v);
 for(const [j,key] of ['player','bench','ghost'].entries()){
  const dot=$('postChart').querySelector('.'+key+'-dot');dot.setAttribute('cx',bx);dot.setAttribute('cy',y(nav[j]));
 }
 $('chartTick').textContent=ni(i)+' / '+ni(r.player.equity.length-1);
 $('chartRange').setAttribute('aria-valuetext',tr('Tick ','Tick ')+ni(i));
 for(const [j,k] of ['chartPlayer','chartBench','chartGhost'].entries())$(k).textContent=pct(nav[j]-1);
}
function renderPostChart(r){
 if(phase!=='post')return;
 const curves=[r.player.equity,r.reference.equity,r.ghost.result.equity],total=curves[0].length-1;
 if(chartReport!==r){chartReport=r;$('chartRange').max=total;$('chartRange').value=total;}
 const min=Math.min(1,...curves[0],...curves[1],...curves[2]),max=Math.max(1,...curves[0],...curves[1],...curves[2]);
 chartGeometry=postPlot.paint(curves,total,total,min,max);
 $('chartGhostLabel').textContent=(serious()?tr('Comparison: ','Comparaison : '):tr('Ghost: ','Fantôme : '))+(r.challenger?tr('Challenger','Adversaire'):refName(r.ghost.label,r.ais.findIndex(a=>a.label===r.ghost.label)));
 const events=(r.eventTimeline??[]).map(localizedEvent);
 r.events=[...(r.gauntlet?.active??[]).map(id=>localizedEvent({id,tick:1,category:'regime'})),...events];
 const {x,y}=chartGeometry;
 $('g3ChartPins').replaceChildren(...events.map(e=>{
  const pin=svgNode('circle',{cx:x(e.tick),cy:y(curves[0][e.tick]),r:5,class:'g3-pin'});
  pin.append(svgNode('title',{},e.title+' · '+tr('Tick ','Tick ')+ni(e.tick)));return pin;
 }));
 const log=$('g3EventLog');log.hidden=!events.length;
 log.replaceChildren(...events.map(e=>{
  const li=elem('li'),button=elem('button',e.title+' · '+tr('Tick ','Tick ')+ni(e.tick),'ghost');button.type='button';
  button.onclick=()=>{$('chartRange').value=e.tick;chartCursor();};li.append(button);return li;
 }));
 chartCursor();
}
$('chartRange').oninput=chartCursor;
if(typeof ResizeObserver==='function')new ResizeObserver(()=>{if(phase==='post'&&report)renderPostChart(report);}).observe($('postChart'));
function animate(r){
 r.alpha=alphaFor(r.player,r.ais.map(a=>a.result),r.gauntlet?.pod?r.gauntlet.profile:null);
 if(r.gauntlet?.g3&&Number.isSafeInteger(r.gauntlet.verdict.score)){
  const score=r.gauntlet.verdict.score,final={...r.alpha.result,score,tier:A.tierFor(score)};
  r.alpha.result=final;r.alpha.metrics[r.alpha.metrics.length-1]=final;
 }
 initRisk('liveRisk',r.alpha.metrics[0]);
 const friction={commission:0,impact:0,borrow:0,hedge:0};paintFriction('liveFriction',frictionFor(r,0,friction),true);
 const id=++runId,total=r.player.equity.length-1,g=r.gauntlet,planned=g?.plannedTicks??total;
 const duration=g?Math.max(100,Math.round((planned<=252?5100:planned<=504?7400:planned<=756?9500:11500)*total/planned)):(exp?11000:4000);
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 let frameTime=performance.now(),virtual=0,last=0,peak=1,crossed10=false,crossed20=false,hideCue=0,scene=-1,paid=0,feeAnim=null,shake=null,above=false,low=1,high=1;
 const pl=r.player.equity,gh=r.ghost.result.equity,bh=r.reference.equity,ai=r.ais.map(x=>x.result.equity);
 const knight=$('sirAlpha');knight.innerHTML=serious()?'<svg viewBox="0 0 28 34"><circle cx="14" cy="17" r="4" fill="currentColor"/></svg>':Art.knight();knight.removeAttribute('data-fee');knight.removeAttribute('data-surge');knight.removeAttribute('data-cracked');knight.removeAttribute('data-shatter');
 const knightSvg=knight.querySelector('svg');
 for(const [k,v] of Object.entries({x:-14,y:-34,width:28,height:34}))knightSvg.setAttribute(k,v);
 knight.setAttribute('visibility','hidden');
 let lastRisk=-1,feeUntil=0,surgeUntil=0,nextEvent=0,eventUntil=0;
 const rival=makeRivals(r.ais),laser=$('liquidationLaser'),stamp=$('liquidationStamp');
 laser.setAttribute('visibility','hidden');stamp.hidden=true;$('combat').removeAttribute('data-liquidated');
 reached=0;completed=0;
 $('combatEvent').textContent='';$('progressBar').style.width='0%';
 for(const key of ['playerLine','ghostLine','benchLine'])$(key).setAttribute('d','');
 $('particles').replaceChildren();$('playerSpark').setAttribute('visibility','hidden');
 $('ghostName').textContent=(serious()?tr('Comparison: ','Comparaison : '):tr('Ghost: ','Fantôme : '))+refName(r.ghost.label,r.ais.findIndex(a=>a.label===r.ghost.label));
 setPhase('arena');paintSpeed();renderMap();paintG3Badges('g3LiveBadges',g?.active);$('g3LiveEvent').hidden=true;$('g3LiveEvent').textContent='';
 function hit(now){
  if(speed===0)return;
  RogueSynth.play('hit');if(reduced)return;
  const combat=$('combat');
  if(shake)shake.cancel();
  /* Movement on the arena body only, not the HUD or controls. */
  shake=combat.animate([{transform:'translateX(0)'},{transform:'translateX(-4px)'},{transform:'translateX(4px)'},{transform:'translateX(-2px)'},{transform:'translateX(0)'}],{duration:150,easing:'ease-out'});
  combat.dataset.impact='true';hideCue=now+310;
 }
 function particle(klass,text,x,y,i=0){
  if(reduced||speed===0)return;
  const deck=$('particles');if(deck.childElementCount>=144)deck.firstElementChild.remove();
  const el=elem('span',text,klass);el.setAttribute('aria-hidden','true');
  Object.entries({'--x':x+'%','--y':y+'%','--dx':(klass==='spark'?((i%7)-3)*8:((i%5)-2)*9)+'px','--dy':(-18-(i%4)*8)+'px','--spark-color':i%2?'#00ff9d':'#00e5ff'}).forEach(([k,v])=>el.style.setProperty(k,v));
  el.addEventListener('animationend',()=>el.remove(),{once:true});deck.append(el);
 }
 function frame(now){
  if(id!==runId)return;
  const near=L.closeRace(last,planned,pl[last],gh[last]);
  virtual+=Math.min(50,Math.max(0,now-frameTime))*Math.max(1,speed)*(near?.5:1);frameTime=now;
  const fraction=reduced||speed===0?1:Math.min(1,virtual/duration),tick=Math.min(total,Math.floor(total*fraction)),current=r.player.endpoints.findIndex(e=>tick<=e);
  if(current!==scene){
   const old=scene;scene=current;reached=current;completed=current;$('combat').dataset.scene=String(current);
   $('arenaRoom').textContent=g?floorNumber(g.profile)+' · '+tr('ROOM ','SALLE ')+(current+1)+'/'+r.rooms.length+' · '+tr('LIQUIDATION AT ','LIQUIDATION À ')+pct(-ddLimit(g.profile,g.contract)):
    tr('ROOM ','SALLE ')+(current+1)+' / '+r.rooms.length+' · '+(exp&&!isR4()?(serious()?tr(...neutralScenarios[r.rooms[current]]):tr(...roomsTitle[current])):tr('REGIME CLASSIFIED','RÉGIME MASQUÉ'));
   renderMap();if(speed!==0&&old>=0&&r.player.roomStats[old]?.survived)RogueSynth.play('clear');
  }
  const eventNode=$('g3LiveEvent'),encountered=[];
  while(nextEvent<(r.eventTimeline?.length??0)&&r.eventTimeline[nextEvent].tick<=tick)encountered.push(r.eventTimeline[nextEvent++]);
  if(encountered.length&&speed!==0){eventNode.textContent=encountered.map(e=>{const copy=eventCopy(e.id);return (serious()?tr('MARKET EVENT','ÉVÉNEMENT DE MARCHÉ'):tr('BREAKING NEWS','DERNIÈRE MINUTE'))+' · '+copy.badge+' · '+copy.headline+' · '+tr('Tick ','Tick ')+ni(e.tick);}).join(' / ');eventNode.hidden=false;eventUntil=now+1200;}
  if(speed===0||now>=eventUntil)eventNode.hidden=true;
  $('tick').textContent=ni(tick)+' / '+ni(planned);$('liveNet').textContent=pct(pl[tick]-1);
  const rk=L.rank(pl[tick]-1,ai.map(x=>x[tick]-1));$('liveRank').textContent=rk.rank+' / '+rk.total+(rk.tied?' ≈':'');
  for(let i=last+1;i<=tick;i++){low=Math.min(low,pl[i],gh[i],bh[i]);high=Math.max(high,pl[i],gh[i],bh[i]);}
  const stopNAV=g?r.player.laser[tick]:null;
  const geom=arenaPlot.paint([pl,bh,gh],tick,planned,stopNAV===null?low:Math.min(low,stopNAV),high),ox=geom.x,oy=geom.y;
  if(stopNAV!==null){
   const ly=oy(stopNAV);laser.setAttribute('visibility','visible');
   for(const [k,v] of Object.entries({x1:ox(0),x2:ox(planned),y1:ly,y2:ly}))laser.setAttribute(k,v);
  }
  $('combat').dataset.under=String(pl[tick]<gh[tick]);const spark=$('playerSpark');spark.removeAttribute('visibility');spark.setAttribute('cx',ox(tick));spark.setAttribute('cy',oy(pl[tick]));
  const kx=Math.max(15,Math.min(geom.width-15,ox(tick))),ky=Math.max(36,oy(pl[tick]));
  knight.setAttribute('transform','translate('+kx+' '+ky+')');knight.removeAttribute('visibility');
  if(tick!==lastRisk){paintRisk(r.alpha.metrics[tick]);lastRisk=tick;}
  let hits=false,feeEvents=0,overtakes=0;
  if(tick>last){
   const c=$('combat').getBoundingClientRect(),plot=$('trace').getBoundingClientRect();
   const coord=i=>[(plot.left-c.left+plot.width*ox(i)/geom.width)/c.width*100,(plot.top-c.top+plot.height*oy(pl[i])/geom.height)/c.height*100];
   for(let i=last+1;i<=tick;i++){
    peak=Math.max(peak,pl[i]);const d=1-pl[i]/peak,jump=pl[i-1]>0?1-pl[i]/pl[i-1]:0;
    if(jump>.025||!crossed10&&d>=.10||!crossed20&&d>=.20){hits=true;crossed10=d>=.10||crossed10;crossed20=d>=.20||crossed20;}
    if(pl[i-1]>0&&pl[i]/pl[i-1]-1>.0075)surgeUntil=now+310;
    if(g?.pod){const x=r.player.executionByBar[i];if(x)for(const k of Object.keys(friction))friction[k]+=x[k]||0;}
    const f=r.player.feesByBar[i]||0;paid+=f;
    if(f>0){feeEvents++;const [x,y]=coord(i),amt=f*10000;particle('fee-float',amt<.01?'−<0.01 bp':'−'+amt.toFixed(2)+' bp',x,y,i);}
    const nowAbove=pl[i]>gh[i]+1e-10;if(nowAbove&&!above){
     overtakes++;if(overtakes===1){const [x,y]=coord(i);for(let j=0;j<7;j++)particle('spark','',x,y,j);}
    }
    above=nowAbove;
    rival.forEach(entry=>{
     const x=entry.result.equity[i];entry.peak=Math.max(entry.peak,x);
     const stamp=entry.result.liquidationTick&&i>=entry.result.liquidationTick?'LIQUIDATED':L.rivalStamp(x,entry.peak,entry.result.gross[i],entry.stamp);
     if(stamp!==entry.stamp){entry.stamp=stamp;entry.card.dataset.stamp=serious()?'':stamp;entry.st.textContent=serious()?(stamp?tr('Risk or cost threshold exceeded','Seuil de risque ou de coûts dépassé'):''):stamp;}
    });
   }
   rival.forEach(entry=>{entry.net.textContent=pct(entry.result.equity[tick]-1);});
   if(hits&&speed!==0){$('combatEvent').textContent=(serious()?tr('DRAWDOWN ALERT','ALERTE DE BAISSE'):tr('DRAWDOWN HIT','CHOC DE DRAWDOWN'));hideCue=now+310;}
   else if(overtakes&&speed!==0){$('combatEvent').textContent=(serious()?tr('COMPARISON RETURN EXCEEDED','RENDEMENT DE COMPARAISON DÉPASSÉ'):tr('GHOST OVERTAKEN','FANTÔME DÉPASSÉ'));hideCue=now+390;RogueSynth.play('overtake');}
   else if(feeEvents&&speed!==0)RogueSynth.play('fee');
   if(hits)hit(now);
   if(feeEvents&&!reduced&&speed!==0){if(feeAnim)feeAnim.cancel();feeAnim=$('liveFee').animate([{opacity:1},{opacity:.57},{opacity:1}],{duration:190});}
  }
  if(feeEvents)feeUntil=now+240;
  knight.toggleAttribute('data-fee',now<feeUntil);
  knight.toggleAttribute('data-surge',now<surgeUntil);
  knight.toggleAttribute('data-cracked',r.alpha.metrics[tick].dd>.03);
  if(tick>last)paintFriction('liveFriction',frictionFor(r,paid,friction));
  const feeRule=g?.pod?tr('synthetic liquidity · ','liquidité synthétique · ')+dollars(g.profile.aum):g?(g.contract==='maker'?tr('Maker split 0/70 bp','Barème maker 0/70 pb'):
    g.profile.bps+' '+tr('bp base','pb de base')+(g.profile.slippage?tr(' · high-vol surcharge',' · surcoût en forte volatilité'):'')):
    tr('30 bps per unit of turnover','30 pb par unité de rotation');
  $('liveFee').textContent=tr('Fees ','Frais ')+pct(-paid)+' · '+feeRule+(near&&fraction<1?tr(' · CLOSE RACE',' · COUDE À COUDE'):'');
  if(now>hideCue){$('combatEvent').textContent='';$('combat').removeAttribute('data-impact');}
  $('progressBar').style.width=(tick/planned*100)+'%';last=tick;
  if(fraction<1){requestAnimationFrame(frame);return;}
  if(g&&r.player.liquidationTick){
   const recorded=campaign.record({level:g.profile.level,seed:g.seed,attemptId:g.attemptId,liquidated:true,liquidationTick:r.player.liquidationTick});
   if(recorded.receipt?.attemptId===g.attemptId)g.receipt=recorded.receipt;
   paintLives(g.receipt?.lives);
   const terminal=r.player.liquidationTick;
   $('combat').dataset.liquidated='true';knight.setAttribute('data-shatter','');
   $('combatEvent').textContent='';stamp.textContent=tr('LIQUIDATED AT TICK ','LIQUIDÉ AU TICK ')+ni(terminal);stamp.hidden=false;
   if(shake)shake.cancel();
   if(!reduced)$('combat').animate([{transform:'translateX(0)'},{transform:'translateX(-7px)'},{transform:'translateX(6px)'},{transform:'translateX(-4px)'},{transform:'translateX(0)'}],{duration:270,easing:'ease-out'});
   RogueSynth.play('liquidation');
   setTimeout(finish,reduced?200:650);
  }else finish();
 }
 function finish(){
  if(id!==runId||phase!=='arena')return;
  if(g&&!r.player.liquidationTick&&(g.verdict.cleared||g.g3))campaign.record({level:g.profile.level,cleared:g.verdict.cleared,completedTicks:r.player.equity.length-1,seed:g.seed,attemptId:g.attemptId});
  reached=r.rooms.length-1;completed=r.rooms.length;setPhase('post');renderMap();drawPost();renderCard();
  if(!r.player.liquidationTick)RogueSynth.play(g?(g.verdict.cleared?'win':'clear'):r.ranking.rank===1&&!r.ranking.tied?'win':'clear');
 }
 requestAnimationFrame(frame);
}
const frictionLabels={aggregate:['Recorded execution costs','Coûts d’exécution enregistrés'],commission:['Fixed Turnover Fees (bps)','Frais fixes de rotation (pb)'],impact:['Square-Root Volume Impact (σ√Q/V)','Impact de volume en racine carrée (σ√Q/V)'],borrow:['Borrow / funding','Emprunt / funding'],hedge:['Hedge premium','Prime de couverture']};
function frictionFor(report,paid,components){
 if(report.gauntlet?.pod)return components??report.player.feeBreakdown;
 const total=paid??report.player.costs;
 return report.gauntlet?{aggregate:total}:{commission:total,impact:0,notModeled:true};
}
function paintFriction(id,values,initialize=false){
 const box=$(id);box.hidden=!values;if(!values)return;
 const keys=Object.keys(frictionLabels).filter(key=>Object.hasOwn(values,key)&&(key!=='hedge'||id==='postFriction'&&values.hedge));
 if(initialize||box.childElementCount!==keys.length)box.replaceChildren(...keys.map(k=>{
  const card=elem('div',undefined,'risk-stat');card.append(elem('span',tr(...frictionLabels[k])),elem('strong'));return card;
 }));
 keys.forEach((key,i)=>{box.children[i].lastChild.textContent=formatRatio(values[key]*10000)+' '+tr('bp of NAV₀','pb du capital initial')+(key==='impact'&&values.notModeled?tr(' · not modeled',' · non modélisé'):key==='aggregate'?tr(' · components unavailable',' · détail indisponible'):'');});
}
function tile(title,value,sub){
 const el=elem('div',undefined,'metric');el.append(elem('span',title),elem('strong',value));if(sub)el.append(elem('small',sub));return el;
}
function drawInspect(){
 const proof=$('providerProof'),captures=benchmarkRecords.some(row=>row.status==='verified');
 if(proof){
  proof.hidden=!captures;
  $('prompt').textContent=captures?protocol.text:'';
  $('promptHash').textContent=captures?'SHA-256: '+protocol.sha256:'';
 }
 const note=$('inspectBenchmarkNote');
 note.textContent=protocol.summary.verified===0?tr(
  '0/5 provider runs verified. You compete with hand-authored references, not with these models.',
  '0/5 exécutions fournisseur vérifiées. Tes rivaux sont des stratégies de référence écrites à la main, pas ces modèles.'
 ):tr(
  protocol.summary.verified+'/5 provider runs verified. The active rival and each provider capture are shown separately.',
  protocol.summary.verified+'/5 exécutions fournisseur vérifiées. Le rival actif et la capture fournisseur sont affichés séparément.'
 );
 $('inspectSquads').replaceChildren(...rivalEntries().map((entry,i)=>{
  const panel=elem('article',undefined,'rank-row benchmark-entry'),detail=elem('details',undefined,'blueprint');
  const rec=benchmarkRecords[i],verified=rec.status==='verified';
  const status=verified?tr('Verified 1-shot','1-shot vérifié'):tr('Pending live 1-shot','1-shot fournisseur en attente');
  const badge=elem('span',status,'benchmark-status');badge.dataset.status=rec.status;
  const name=rec.requested_model_name??rec.display_name;
  const sampling=rec.sampling_applied?.replace(/^Not run; /,'')??'—';
  const model=elem('p',tr('Benchmark slot: ','Slot benchmark : ')+name+' · '+rec.provider,'benchmark-model');
  const settings=elem('p',verified?tr('Sampling applied: ','Paramètres appliqués : ')+sampling:
   tr('Sampling not applied: ','Aucun paramètre appliqué : ')+sampling,'benchmark-sampling');
  detail.append(elem('summary',tr('Active Forge rules (JSON)','Règles Forge actives (JSON)')),elem('pre',JSON.stringify(entry.squad,null,2)));
  panel.append(elem('strong',refName(entry.label,-1)),badge,model,settings,elem('p',entry.thesis||tr('Archived reference strategy.','Stratégie de référence archivée.')),detail);
  if(verified){
   const raw=elem('details',undefined,'blueprint');
   raw.append(elem('summary',tr('Provider response and receipt','Réponse fournisseur et reçu')),elem('p',rec.thesis),
    elem('pre',JSON.stringify({id:rec.id,when:rec.compiled_at,sampling:rec.sampling_applied,receipt:rec.receipt},null,2)),elem('pre',rec.raw_response));
   panel.append(raw);
   if(isR4()){
    const receiptClone=elem('button',tr('Clone verified capture into Forge','Cloner la capture vérifiée dans la Forge'),'ghost');
    receiptClone.type='button';receiptClone.onclick=()=>cloneSquad(rec.squad);panel.append(receiptClone);
   }
  }
  const clone=elem('button',tr('Clone into Forge','Cloner dans la Forge'),'ghost');clone.type='button';clone.onclick=()=>cloneSquad(entry.squad);
  panel.append(clone);return panel;
 }));
}
document.querySelectorAll('[data-inspect]').forEach(button=>button.onclick=()=>{
 drawInspect();$('inspect').showModal();$('closeInspect').focus();
});
$('closeInspect').onclick=()=>$('inspect').close();
function inspectRules(squad){
 const detail=elem('details',undefined,'blueprint');detail.append(elem('summary',tr('Inspect squad','Inspecter l’escouade')));
 for(const [i,s] of squad.sleeves.entries()){
  const body=elem('div');body.append(elem('strong',tr('Sleeve ','Chevalier ')+(i+1)+' · '+pct(s.weight,false)));
  const list=elem('ul');
  for(const r of s.rules)list.append(elem('li',r.when.map(c=>c.metric+(c.window?'('+c.window+')':'')+' '+c.op+' '+c.value) .join(r.join==='any'?' OR ':' AND ')+' → '+pct(r.target)));
  body.append(list,elem('p',tr('Otherwise: ','Sinon : ')+w(s.otherwise==='hold'?'hold':'cashOpt')));detail.append(body);
 }
 return detail;
}
function cloneSquad(s){
 if($('inspect').open)$('inspect').close();
 equipped=F.validate(s);unselectCards();$('expression').value='';$('loadError').textContent='';
 clearCard();setPhase('loadout');drawLoad();renderMap();mountForge();
 $('forge').open=true;$('forge').querySelector('summary').focus();
}
const badgeFR={
 overfit:['TOURISTE DE L’OVERFIT','Le même réglage gagne à 6 pb et perd à 30 pb. C’est une sensibilité aux frais, pas une preuve de surajustement.'],
 slayer:['CHASSEUR DE RIVAUX','Ton rendement net dépasse celui d’au moins quatre des cinq rivaux.'],
 fees:['DONNEUR DE FRAIS','Les frais payés dépassent la part positive du rendement brut.'],
 survivor:['SURVIVANT DU KRACH','Tu as traversé le krach avec un drawdown inférieur à 10 %.'],
 runner:['EXPLORATEUR','Épreuve simulée terminée.']
};
const neutralBadges={overfit:['Fee-sensitive result','Résultat sensible aux frais'],slayer:['High relative return','Rendement relatif élevé'],fees:['Fees exceeded positive gross results','Frais supérieurs au rendement brut positif'],survivor:['Contained drawdown','Baisse maximale contenue'],runner:['Simulation completed','Simulation terminée']};
const badgeName=b=>serious()&&neutralBadges[b.id]?tr(...neutralBadges[b.id]):tr(b.name,badgeFR[b.id]?.[0]||b.name);
function renderRelics(r){
 let tray=$('relics');
 if(!tray){tray=elem('div',undefined,'relic-deck');tray.id='relics';$('badgeReason').after(tray);}
 tray.setAttribute('aria-label',tr('Run relics','Reliques de la partie'));
 tray.replaceChildren(...r.badges.map(b=>{
  const card=elem('article',undefined,'tarot relic-card');
  card.append(sigil(b.id,({slayer:2,overfit:1,fees:4,survivor:3})[b.id]),elem('strong',badgeName(b)));
  card.title=serious()?badgeName(b):tr(b.explain,badgeFR[b.id]?.[1]||b.explain);tilt(card);return card;
 }));
}
function drawFloorOutcome(r){
 const g=r.gauntlet,section=$('floorOutcome');
 $('nicknameLabel').hidden=!!g;$('nicknameError').hidden=true;$('scoreShareWarning').hidden=false;
 $('scoreShareWarning').textContent=g?tr('This link opens the campaign, not this run. It does not include your rule, seed or progress.','Ce lien ouvre la campagne, pas cette partie. Ta règle, ta graine et ta progression ne sont pas incluses.'):w('shareWarning');
 if(g)$('nicknameError').hidden=true;
 $('copy').textContent=serious()?tr('Copy results link','Copier le lien du résultat'):g?tr('Copy Gauntlet link','Copier le lien Gauntlet'):w('copy');

 section.hidden=!g;
 if(!g){$('replay').hidden=false;$('replay').textContent=w('loadout');drawBroker('brokerPost',campaign.snapshot(),false);return;}
 const v=r.player,f=g.profile,result=g.verdict,wiped=g.receipt?.wiped;
 const state=campaign.snapshot(),draft=result.cleared&&state.pending===f.level+1&&state.offers.length===3;
 $('brokerResume').hidden=true;
 $('replay').hidden=draft;
 $('tweakGauntlet').hidden=!!wiped||draft;
 $('replay').textContent=wiped?tr('Start new campaign','Démarrer une nouvelle campagne'):result.cleared?w('loadout'):tr('Retry floor','Réessayer l’étage');
 section.dataset.outcome=wiped?'wiped':v.liquidationTick?'liquidated':result.cleared?'cleared':'failed';
 $('floorOutcomeTitle').textContent=wiped&&serious()?tr('CAMPAIGN RESET AFTER THREE RISK STOPS','CAMPAGNE RÉINITIALISÉE APRÈS TROIS ARRÊTS DE RISQUE'):wiped?tr('CAMPAIGN WIPED · 3 MARGIN CALLS','CAMPAGNE EFFACÉE · 3 APPELS DE MARGE'):v.liquidationTick?
  tr('LIQUIDATED ON FLOOR ','LIQUIDÉ À L’ÉTAGE ')+f.level+' · TICK '+ni(v.liquidationTick):
  result.cleared&&f.level===10&&!g.g3?tr('FLOOR 10 CLEARED · ENDLESS UNLOCKED','ÉTAGE 10 FRANCHI · MODE SANS FIN DÉBLOQUÉ'):
  floorNumber(f)+' · '+(result.cleared?tr('CLEARED','FRANCHI'):tr('NOT CLEARED','NON FRANCHI'));
 const capital=tr('Net asset value at the stop is retained for reporting. No trades after tick ','Le capital à l’arrêt reste affiché. Aucun trade après le tick ');
 $('floorOutcomeNote').textContent=wiped?tr('Wiped on floor ','Campagne perdue à l’étage ')+ni(f.level)+' · tick '+ni(v.liquidationTick)+'. '+tr('A new seed and three lives wait on Floor 1.','Une nouvelle graine et trois vies t’attendent à l’étage 1.'):v.liquidationTick?capital+ni(v.liquidationTick)+'. '+tr('Retry with a fresh tape.','Réessaie sur un nouveau marché.'):
   hurdleCopy(f)+' '+(g.g3?tr('Progression score: ','Score de progression : ')+ni(result.score):g.pod?tr('Observed Sharpe ','Sharpe observé ')+formatRatio(result.sharpe)+' · PF '+formatRatio(result.profitFactor)+' · DD '+metricPct(v.maxDD,false):
    tr('Run Calmar: ','Calmar du run : ')+(Number.isFinite(result.calmar)?result.calmar.toFixed(2):'—')+', '+result.beats+'/5 '+tr('rivals beaten.','rivaux battus.'));
 drawBroker('brokerPost',state,draft);
}
$('tweakGauntlet').onclick=()=>{
 if(!report?.gauntlet||report.gauntlet.receipt?.wiped||!$('brokerPost').hidden)return;
 clearCard();setPhase('loadout');drawLoad();renderMap();
 $('forge').open=true;$('forge').querySelector('summary').focus();
};
function paintStability(r){
 const box=$('parameterStability'),v=r.stability;
 box.hidden=!v;if(!v)return;
 $('parameterStabilityTitle').textContent=tr('Parameter Stability','Stabilité des paramètres');
 const evaluated=Number.isFinite(v.medianSharpe)&&Number.isFinite(v.retention);
 box.dataset.outcome=v.passed?'passed':evaluated?'fragile':'not-tested';
 const reason={
  'single-rule-required':tr('Not evaluated: enter one Forge expression without per-asset overrides.','Non évalué : utilise une seule expression Forge sans règle propre à un actif.'),
  'base-liquidated':tr('Not evaluated: the base run was liquidated.','Non évalué : le run de base a été liquidé.'),
  'nonpositive-base':tr('Not evaluated: base Sharpe must be positive.','Non évalué : le Sharpe de base doit être positif.'),
  'no-parameters':tr('Not evaluated: no eligible lookback or comparison threshold.','Non évalué : pas de fenêtre ni de seuil de comparaison admissible.'),
  'insufficient-neighbors':tr('Not evaluated: fewer than four distinct variants.','Non évalué : moins de quatre variantes distinctes.'),
 };
 $('parameterStabilitySummary').textContent=evaluated?(v.passed?tr('Pass','Réussi'):tr('Fragile','Fragile'))+' · Sharpe '+formatRatio(v.medianSharpe)+' · '+pct(v.retention,false)+tr(' of base Sharpe (70% required)',' du Sharpe de base (70 % requis)'):(reason[v.status]??tr('Not evaluated: a neighbor could not be replayed.','Non évalué : une variante n’a pas pu être rejouée.'));
 const variants=(v.variants??[]).map(x=>(x.kind==='lookback'?tr('lookback','fenêtre'):tr('threshold','seuil'))+' '+(x.alternating?'±':x.delta>0?'+':'−')+Math.round(Math.abs(x.delta)*100)+'%');
 $('parameterStabilityDetail').textContent=(variants.length?variants.join(' · ')+' · ':'')+tr('Same tape and fees; this is a sensitivity check, not an out-of-sample result.','Mêmes données et mêmes frais ; test de sensibilité, pas un résultat hors échantillon.');
}
function drawPost(){
 const {player:v,ais,reference:b,ranking:q}=report;
 $('exportAudit').hidden=typeof RogueRunAudit==='undefined';$('exportAudit').textContent=RogueTone.copy('runAudit',language);
 displayAlpha(report);renderPostChart(report);drawFloorOutcome(report);paintStability(report);paintFriction('postFriction',frictionFor(report),true);
 $('post').dataset.winner=String(q.rank===1&&!q.tied);renderRelics(report);
 let disclosure=$('postDisclosure');if(!disclosure){disclosure=elem('p',undefined,'note');disclosure.id='postDisclosure';$('mostFees').after(disclosure);}
 $('post').querySelector('[data-label="rankNote"]').textContent=report.gauntlet?.g3?tr('All strategies use the same simulated prices, execution and active modifiers. Ties use net return rounded to 1 bp.','Toutes les stratégies utilisent les mêmes prix simulés, règles d’exécution et paramètres actifs. Ex æquo au point de base près.'):report.gauntlet?tr('Same tape and floor hazards. The equipped contract applies only to you. Ties use net return rounded to 1 bp.','Même marché et mêmes dangers. Ton contrat ne s’applique qu’à toi. Ex æquo au point de base près.'):w('rankNote');
 disclosure.textContent=report.gauntlet?.g3?tr('Reference strategies share the same simulated market and regimes. Rankings use terminal stage results.','Les stratégies de référence partagent le même marché simulé et les mêmes régimes. Le classement utilise les résultats terminaux de l’étape.'):report.gauntlet?tr('Rivals face the same floor tape and hazards, without your broker contract. Their ranks use terminal floor results.','Les rivaux jouent le même marché et les mêmes dangers, sans ton contrat de courtage. Le classement utilise leurs résultats à l’arrêt ou à la fin de l’étage.'):disclosureText();
 $('postTag').textContent=report.gauntlet?riskCampaignLabel()+' · '+floorNumber(report.gauntlet.profile)+' · '+ni(v.equity.length-1)+'/'+ni(report.gauntlet.plannedTicks)+' TICKS':report.tag+' · '+ni(v.equity.length-1)+' TICKS · '+modeText(report.mode);
 const copy=badgeFR[report.badge.id];
 renderGhostVerdict(report);
 $('badge').textContent=report.gauntlet?.receipt?.wiped&&serious()?tr('CAMPAIGN RISK LIMIT REACHED','LIMITE DE RISQUE DE CAMPAGNE ATTEINTE'):report.gauntlet?.receipt?.wiped?tr('3 MARGIN CALLS','3 APPELS DE MARGE'):badgeName(report.badge);
 $('badgeReason').textContent=(serious()&&neutralBadges[report.badge.id]?badgeName(report.badge):tr(report.badge.explain,copy?.[1]||report.badge.explain));
 if(Number.isFinite(report.target))$('badgeReason').textContent+=' '+tr('Link target: ','Score du lien : ')+pct(report.target/10000)+' · '+(L.bps(v.net)>report.target?tr('beaten.','battu.'):L.bps(v.net)===report.target?tr('tied.','égalé.'):tr('not beaten.','non battu.'));
 $('metrics').replaceChildren(
  tile(tr('Net Return','Rendement net'),pct(v.net)),
  tile(tr('Buy & Hold','Achat-conservation'),pct(b.net)),
  tile(tr('Max Drawdown','Baisse maximale'),pct(v.maxDD,false)),
  feeTile(tr('Fees','Frais'),pct(-v.costs),tr('paid · % of starting NAV','payés · % du capital initial')),
  feeTile(tr('Gross − net gap','Écart brut − net'),pct(v.feeDrag),tr('a return gap, not cash paid','écart de rendement, pas un paiement')),
  tile(w('aiRank'),q.rank+' / '+q.total,q.tied?tr('Tied','Ex æquo'):tr('You + 5 presets','Toi + 5 presets'))
 );
 const individuals=[{name:tr('You','Toi'),result:v},...ais.map((x,i)=>({name:refName(x.label,i),result:x.result,s:x.s}))];
 const returns=individuals.map(x=>x.result.net);
 const rows=individuals.slice().sort((a,b)=>L.bps(b.result.net)-L.bps(a.result.net)).map(item=>{
  const row=elem('article',undefined,'rank-row'),head=elem('div');
  const own=individuals.indexOf(item);
  const r=L.rank(item.result.net,returns.filter((_,i)=>i!==own));
  head.append(elem('strong',r.rank+(r.tied?'=':'')+' · '+item.name),elem('p',pct(item.result.net)+' net · '+tr('Fees ','Frais ')+pct(-item.result.costs)));
  row.append(head);
  if(item.s){const action=elem('div',undefined,'rank-actions'),clone=elem('button',tr('Clone to Forge','Cloner en Forge'),'ghost');clone.type='button';clone.onclick=()=>cloneSquad(item.s);action.append(clone);row.append(action,inspectRules(item.s));}
  return row;
 });
 $('rankRows').replaceChildren(...rows);
 const burden=Math.max(...ais.map(x=>x.result.costs)),names=ais.filter(x=>Math.abs(x.result.costs-burden)<1e-10).map(x=>refName(x.label,ais.indexOf(x))).join(' / ');
 $('mostFees').textContent=tr('Largest fees among rivals: ','Plus de frais parmi les rivaux : ')+names+' · '+pct(-burden)+tr(' of initial NAV.',' du capital initial.');
 $('regimeRows').replaceChildren(...report.rooms.map((id,i)=>{
  const facts=serious()&&neutralScenarios[id]?[...neutralScenarios[id],...envLabels[id].slice(2)]:envLabels[id],item=elem('article',undefined,'rank-row'),head=elem('div');
  head.append(elem('strong',(i+1)+'. '+tr(facts[0],facts[1])),elem('p',tr(facts[2],facts[3])));item.append(head);return item;
 }));
}
function modeText(mode){return mode==='ranked'?tr('RANKED','CLASSÉ'):mode==='practice'?tr('PRACTICE','ENTRAÎNEMENT'):tr('PRACTICE · UNTRACKED','ENTRAÎNEMENT · NON ENREGISTRÉ');}
function feeTile(label,value,sub){
 const el=tile(label,value,sub);
 el.title=tr('Fees are the cash charges as a share of starting NAV. Gross minus net also includes how costs change compounding and later positions.','Les frais sont les prélèvements rapportés au capital initial. L’écart brut-net inclut aussi l’effet des frais sur le capital composé et les positions suivantes.');
 return el;
}
function ghostVerdict(r){
 const a=L.bps(r.player.net),b=L.bps(r.ghost.result.net);return a>b?'beat':a<b?'loss':'tie';
}
function renderGhostVerdict(r){
 $('ghostVerdict').hidden=!r.challenger;if(!r.challenger)return;
 const name=r.challengerNickname||tr('the challenger','l’adversaire'),verdict=ghostVerdict(r);
 const delta=new Intl.NumberFormat(language==='fr'?'fr-FR':'en-US',{maximumFractionDigits:2}).format(Math.abs(L.bps(r.player.net)-L.bps(r.ghost.result.net))/100);
 $('ghostVerdictText').textContent=verdict==='beat'?tr('You beat '+name+' by '+delta+' pts.','Tu as battu '+name+' de '+delta+' pts.'):
  verdict==='loss'?tr(name+' beat you by '+delta+' pts.',name+' t’a battu de '+delta+' pts.'):tr('You tied '+name+'.','Égalité avec '+name+'.');
 const p=r.challengerPlan;
 const revealed=p.kind==='line'?p.line:p.kind==='forge'?JSON.stringify(p.squad,null,2):legacyCardText[p.key]||p.key;
 $('revealedRule').textContent=revealed;
}
function clearCard(){
 ++pngRun;if(pngUrl)URL.revokeObjectURL(pngUrl);pngUrl=null;
 $('preview').hidden=true;$('preview').removeAttribute('src');$('download').hidden=true;$('download').removeAttribute('href');
 for(const k of ['shareX','replyGhost']){$(k).hidden=true;$(k).removeAttribute('href');}
 $('postStatus').textContent='';
}
function normalizedNickname(){
 const input=$('ghostNickname'),error=$('nicknameError');let name='';
 try{name=input.value.trim()?RogueGhost.nickname(input.value):'';error.hidden=true;}
 catch(e){error.hidden=false;error.textContent=tr('Nickname not included. Use up to 23 visible letters, digits, spaces, underscores or hyphens.','Pseudo ignoré. Utilise jusqu’à 23 lettres, chiffres, espaces, tirets ou underscores.');}
 if(error.hidden){try{storage?.setItem(nicknameKey,name);}catch{}}
 return name;
}
function ghostUrl(prev){if(prev.gauntlet)return tonalURL(gauntletURL);const nickname=normalizedNickname();return tonalURL(canon+RogueGhost.hash(prev.tag,prev.config,nickname?{nickname}:{}));}
function intentUrl(r,url,reply){
 const intent=new URL('https://x.com/intent/tweet'),v=r.player,a=r.alpha.result;
 const stats={lang:language,tag:r.tag,net:v.net,dd:v.maxDD,fees:v.costs,score:a.score,tier:toneTier(a.tier)};
 const g=r.gauntlet;
 const caption=serious()?tr('Alpha Dungeon · Simulation ','Alpha Dungeon · Simulation ')+r.tag+' · '+tr('Net return ','Rendement net ')+pct(v.net)+' · '+tr('Drawdown ','Baisse maximale ')+pct(v.maxDD,false)+' · Alpha Score '+formatScore(a.score)
  :g
  ?RogueShare.campaign({...stats,floor:g.profile.level,cleared:g.verdict.cleared,wiped:!!g.receipt?.wiped,liquidationTick:v.liquidationTick??null,ticks:v.equity.length-1})
  :RogueShare.text({...stats,rank:r.ranking.rank,total:r.ranking.total,practice:r.mode!=='ranked',streak:r.streak,
   playerNAV:v.equity,ghostNAV:r.ghost.result.equity,
   ...(reply&&r.challenger?{nickname:r.challengerNickname||undefined,verdict:ghostVerdict(r)}:{})});
 intent.searchParams.set('text',caption);intent.searchParams.set('url',url);return intent.href;
}
async function readyPng(blob){
 const url=URL.createObjectURL(blob),image=new Image();
 try{
  if(typeof image.decode==='function'){image.src=url;await image.decode();}
  else await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;image.src=url;});
  if(image.naturalWidth!==RogueScore.WIDTH||image.naturalHeight!==RogueScore.HEIGHT)throw Error('Incorrect score card size.');
  return url;
 }catch(error){URL.revokeObjectURL(url);throw error;}
}
async function renderCard(){
 if(!report||phase!=='post')return;
 clearCard();const sequence=pngRun,prev=report,l=language,{player:v,reference:b,ranking:q}=prev;
 const waiting=tr('Preparing score card…','Préparation de la carte…');$('postStatus').textContent=waiting;
 const beaten=prev.ais.filter(x=>L.bps(x.result.net)<L.bps(v.net)).length;
 let url;
 try{
  url=ghostUrl(prev);
  $('shareX').href=intentUrl(prev,url,false);$('shareX').hidden=false;
  if(prev.challenger){$('replyGhost').href=intentUrl(prev,url,true);$('replyGhost').hidden=false;}
 }catch(e){$('postStatus').textContent=tr('This strategy could not be encoded as a ghost.','Cette stratégie n’a pas pu être encodée en fantôme.');}
 try{
  const m=prev.alpha.metrics.at(-1),a=prev.alpha.result,paid=frictionFor(prev);
  const png=await RogueScore.png({tone:tone.get(),execution:{fixedFeeBps:paid?.commission!=null?paid.commission*10000:undefined,impactBps:paid?.impact!=null?paid.impact*10000:undefined},alpha:{score:a.score,tier:toneTier(a.tier),zone:a.tier.color,annualizedReturn:m.cagr,sharpe:m.sharpe,profitFactor:m.pf,maxDrawdown:m.dd,rollingDD20:m.dd20,feeDrag:m.feeDrag,artwork:serious()?undefined:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(Art.rank(rankIndex(a.tier.min)))},lang:l,tag:prev.tag,ticks:v.equity.length-1,netBps:L.bps(v.net),drawdownBps:L.bps(v.maxDD),feeBps:L.bps(v.costs),feeDragBps:L.bps(v.feeDrag),rank:q.rank,total:q.total,tied:q.tied,
    benchBps:L.bps(b.net),beat:tr(beaten+'/'+prev.ais.length+' rivals',beaten+'/'+prev.ais.length+' rivaux'),referenceOnly:true,practice:!prev.gauntlet&&prev.mode!=='ranked',
    gradeScore:prev.grade.score,gradeTier:prev.gauntlet&&v.liquidationTick?tr('Ruin','Ruine'):gradeLabel(prev.grade),title:badgeName(prev.badge),curve:v.equity,ghostCurve:prev.ghost.result.equity,...(prev.gauntlet?.g3?{events:prev.events??[]}:{}),url:tonalURL(prev.gauntlet?gauntletURL:canon+'#'+prev.tag),ghostUrl:prev.gauntlet?undefined:url,...(prev.gauntlet?{gauntlet:{floor:prev.gauntlet.profile.level,plannedTicks:prev.gauntlet.plannedTicks,cleared:prev.gauntlet.verdict.cleared,wiped:!!prev.gauntlet.receipt?.wiped,liquidationTick:v.liquidationTick??null}}:{})});
  if(sequence!==pngRun||phase!=='post')return;
  const decoded=await readyPng(png);
  if(sequence!==pngRun||phase!=='post'){URL.revokeObjectURL(decoded);return;}
  if($('postStatus').textContent===waiting)$('postStatus').textContent='';
  pngUrl=decoded;$('preview').src=pngUrl;$('preview').alt=tr('Alpha Dungeon score card','Carte de score Alpha Dungeon');$('preview').hidden=false;
  $('download').href=pngUrl;$('download').download='alpha-dungeon-'+prev.tag.replaceAll(':','-')+'.png';$('download').hidden=false;
 }catch(e){if(sequence===pngRun)$('postStatus').textContent=prev.gauntlet?tr('PNG unavailable in this browser. You can still copy the campaign link.','PNG indisponible ici. Tu peux toujours copier le lien de la campagne.'):tr('PNG unavailable in this browser. You can still copy the ghost link.','PNG indisponible ici. Tu peux toujours copier le lien fantôme.');}
}
let nicknameTimer;
$('ghostNickname').oninput=()=>{
 clearCard();$('postStatus').textContent=tr('Updating score card…','Mise à jour de la carte…');clearTimeout(nicknameTimer);nicknameTimer=setTimeout(()=>renderCard(),180);
};
$('ghostNickname').onchange=()=>{clearTimeout(nicknameTimer);renderCard();};
$('copy').onclick=async()=>{
 if(!report||phase!=='post')return;
 let url;try{url=ghostUrl(report);}catch(e){$('postStatus').textContent=(serious()?tr('Could not encode the strategy link.','Impossible d’encoder le lien de stratégie.'):tr('Ghost encoding failed.','Encodage du fantôme impossible.'));return;}
 try{await navigator.clipboard.writeText(url);$('postStatus').textContent=serious()?(report.gauntlet?tr('Campaign link copied.','Lien de campagne copié.'):tr('Comparison link copied. Includes your rule.','Lien de comparaison copié. Il contient votre règle.')):report.gauntlet?tr('Gauntlet link copied.','Lien Gauntlet copié.'):tr('Ghost link copied. It includes your strategy.','Lien du fantôme copié. Il contient ta stratégie.');}
 catch{
  const a=elem('a',serious()?tr('Open the link','Ouvrir le lien'):report.gauntlet?tr('Open the Gauntlet','Ouvrir le Gauntlet'):tr('Open ghost challenge','Ouvrir le défi fantôme'));a.href=url;
  $('postStatus').replaceChildren(a);
 }
};
function leavePost(){
 draftOnly=false;$('post').classList.remove('draft-only');$('brokerResume').hidden=true;
 $('replay').hidden=false;clearCard();report=null;setPhase('loadout');drawLoad();renderMap();
}
function resumeDraft(){
 if(!inGauntlet())return;
 const state=campaign.snapshot();
 if(state.pending===null||state.offers.length!==3)return;
 draftOnly=true;report=null;
 $('post').classList.add('draft-only');setPhase('post');renderDraft(state);renderMap();
}
function renderDraft(state=campaign.snapshot()){
 if(state.pending===null){leavePost();return;}
 $('postTag').textContent=riskCampaignLabel()+' · '+floorNumber(floorFor(state.pending-1,state));
 $('badge').textContent=tr('FLOOR CLEARED','ÉTAGE FRANCHI');$('replay').hidden=true;
 $('brokerResume').hidden=false;if(modernCampaign)$('brokerResume').textContent=tr('Your clear is saved. Draft an event to continue.','Ton étage franchi est enregistré. Choisis un événement pour continuer.');drawBroker('brokerPost',state,true);
}
$('replay').onclick=leavePost;
setInterval(()=>{if(phase==='loadout'&&!inGauntlet()){const k=day.id;refreshDay();if(day.id!==k){drawLoad();renderMap();}else paintCountdown();}},1000);
window.addEventListener('storage',()=>{
 if(draftOnly){campaign.snapshot().pending===null?leavePost():renderDraft();return;}
 if(phase==='loadout'){if(inGauntlet()){drawFloor();renderMap();paintQueen(campaign.snapshot().selected);resumeDraft();}else drawJournal();}
});
$('exportAudit').onclick=()=>{
 if(!report||typeof RogueRunAudit==='undefined')return;
 try{
  const audit=RogueRunAudit.build(report,{tone:tone.get(),language});
  const url=URL.createObjectURL(new Blob([JSON.stringify(audit,null,2)],{type:'application/json'}));
  const link=elem('a');link.href=url;link.download='alpha-dungeon-audit-'+report.tag.replace(/[^A-Za-z0-9._-]/g,'-')+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
 }catch(e){$('postStatus').textContent=tr('Audit export unavailable: ','Export d’audit indisponible : ')+e.message;}
};
$('toneToggle').onclick=()=>{if(phase==='arena')return;tone.set(serious()?'fintwit':'institutional');labelize();};
labelize();resumeDraft();
})();
