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
