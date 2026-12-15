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
   const ctx=Object.freeze({priorPrices,close:last,lastClose:last,bar:tick,tick,
    state,...state,metric:(name,n)=>metric(priorPrices,name,n)});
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
 if(!['R2','R3'].includes(version))return null;
 if(date instanceof Date)date=Number.isFinite(date.getTime())?date.toISOString().slice(0,10):'';
 if(typeof date!=='string'||!(/^[1-9]\d{3}-\d\d-\d\d$/).test(date)||date.length!==10)return null;
 const t=new Date(date+'T00:00:00.000Z');
 if(!Number.isFinite(t.getTime())||t.toISOString().slice(0,10)!==date)return null;
 let seed=2166136261;for(const ch of version+':'+date)seed=Math.imul(seed^ch.charCodeAt(0),16777619)>>>0;
 return Object.freeze({id:version+':'+date,date,seed,roomId:REGIMES[seed%4].id});
}
const api=Object.freeze({TICKS,WARMUP,DEFAULT_FEE,REGIMES,room,replay,baseline,daily,metric});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueEngine=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const fields=new Set(['close','pos','bars_in_trade','trade_pnl','dd','peak_dd']);
const indicator=new Set(['sma','ema','return','rsi','volatility','breakoutGap']);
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
function validate(x){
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
    if(indicator.has(metric)){
     if(!Number.isInteger(window)||window<2||window>20)throw Error('Indicator window must be 2–20.');
     return Object.freeze({metric,window,op,value});
    }
    if(!fields.has(metric)||window!==undefined)throw Error('Unknown field or unexpected window.');
    return Object.freeze({metric,op,value});
   });
   return Object.freeze({when:Object.freeze(when),target:r.target,join});
  });
  return Object.freeze({weight:s.weight,otherwise:s.otherwise,rules:Object.freeze(rules)});
 });
 if(Math.abs(sleeves.reduce((n,s)=>n+s.weight,0)-1)>1e-10)throw Error('Weights must sum to 1.');
 return Object.freeze({name:x.name.trim(),sleeves:Object.freeze(sleeves),...(x.provenance===undefined?{}:{provenance:x.provenance})});
}
function compileSleeves(x){
 return Object.freeze(validate(x).sleeves.map(s=>Object.freeze({weight:s.weight,decide(ctx){
  for(const r of s.rules)if(r.when[r.join==='any'?'some':'every'](c=>{
   const value=c.metric==='peak_dd'?(ctx?.peak_dd??ctx?.dd):c.window===undefined?ctx?.[c.metric]:ctx?.metric?.(c.metric,c.window);
   return Number.isFinite(value)&&ops[c.op](value,c.value);
  }))return r.target;
  return s.otherwise==='hold'&&validNumber(ctx?.pos,-1,1)?ctx.pos:0;
 }})));
}
function compile(x){const sleeves=compileSleeves(x);return ctx=>Math.max(-1,Math.min(1,sleeves.reduce((n,s)=>n+s.weight*s.decide(ctx),0)));}
function validateCommunity(entry){
 exact(entry,['handle','squad'],'Community entry');
 if(typeof entry.handle!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,38}$/.test(entry.handle))throw Error('Invalid community handle.');
 return Object.freeze({handle:entry.handle,squad:validate(entry.squad)});
}
const api=Object.freeze({validate,compile,compileSleeves,validateCommunity});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueLoadout=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const base=['close','pos','bars_in_trade','trade_pnl','dd','peak_dd'];
const indicators=['sma','ema','return','rsi','volatility','breakoutGap'];
const metricNames={
 close:['Prix connu','Last close'],pos:['Position','Position'],bars_in_trade:['Barres en position','Bars in position'],
 trade_pnl:['P&L du trade','Trade P&L'],dd:['Drawdown','Drawdown'],peak_dd:['Baisse depuis le pic','Drawdown from peak'],
 sma:['Moyenne simple','Simple moving average'],ema:['Moyenne exponentielle','Exponential moving average'],
 return:['Rendement','Return'],rsi:['RSI','RSI'],volatility:['Volatilité','Volatility'],breakoutGap:['Distance au plus haut','Gap to high']
};
function mount(container,{lang='en',squad=null,onSave=()=>{},onError=()=>{}}={}){
 const F=typeof module!=='undefined'&&module.exports?require('../engine/loadout.cjs'):root.RogueLoadout;
 const doc=container.ownerDocument,t=(fr,en)=>lang==='fr'?fr:en;
 const first=()=>({metric:'return',window:8,op:'>',value:.01});
 const blankRule=()=>({when:[first()],join:'all',target:.5});
 const blankSleeve=()=>({weight:1,rules:[blankRule()],otherwise:'cash'});
 let draft;
 try{
  draft=squad?JSON.parse(JSON.stringify(F.validate(squad))):{name:t('Ma stratégie','My strategy'),sleeves:[blankSleeve()]};
 }catch(e){onError(e.message);return;}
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
     const options=[...base,...indicators].map(m=>[m,t(...metricNames[m])]);
     row.append(field(t('Mesure','Metric'),select(options,c.metric,v=>{c.metric=v;if(indicators.includes(v)){c.window=c.window??8;}else delete c.window;draw();})));
     if(indicators.includes(c.metric))row.append(field(t('Fenêtre','Window'),number(c.window,2,20,1,v=>c.window=v)));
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
   try{safe=F.validate(draft);}catch(e){status.textContent=e.message;onError(e.message);return;}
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
const LIMIT=8192, PAYLOAD=6144, LINE_LIMIT=160, VERSION=1;
const PRESETS=Object.freeze(['trend','revert','breakout']);
const METRICS=['sma','ema','return','rsi','volatility','breakoutGap','close','pos','bars_in_trade','trade_pnl','dd','peak_dd'];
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
function line(x){
 if(typeof x!=='string'||x.length>LINE_LIMIT||/[\r\n\u2028\u2029]/.test(x))invalid();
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
 return result.length<=LINE_LIMIT?result:a+m[2]+b+(m[4]===undefined?'':'?'+yes+':'+no);
}
function compact(plan){
 if(!plan||typeof plan!=='object')invalid();
 if(plan.kind==='preset'){
  const key=PRESETS.indexOf(plan.key);if(key<0)invalid();return [0,key];
 }
 if(plan.kind==='line')return [1,line(plan.line)];
 if(plan.kind!=='forge')invalid();
 const squad=loadout.validate(plan.squad);
 return [2,squad.sleeves.map(s=>[s.weight,s.otherwise==='hold'?1:0,s.rules.map(r=>[r.target,r.when.map(c=>[METRICS.indexOf(c.metric),c.window??0,OPS.indexOf(c.op),c.value]),...(r.join==='any'?[1]:[])])])];
}
function expand(x){
 if(!tuple(x,2))invalid();
 if(x[0]===0&&PRESETS[x[1]]&&Number.isInteger(x[1]))return {kind:'preset',key:PRESETS[x[1]]};
 if(x[0]===1)return {kind:'line',line:line(x[1])};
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
 const m=/^R[23]:([1-9]\d{3}-\d\d-\d\d)(?::X)?$/.exec(value);
 if(!m||m[0]!==value)return null;
 const t=new Date(m[1]+'T00:00:00.000Z');
 return Number.isFinite(t.getTime())&&t.toISOString().slice(0,10)===m[1]?value:null;
}
function hash(seed,plan){
 const key=parseSeed(seed);if(key===null)invalid();
 return '#seed='+key+'&ghost='+encode(plan);
}
function read(fragment){
 if(typeof fragment!=='string'||fragment.length>LIMIT+40)return null;
 const m=/^#?seed=([^&]+)&ghost=([A-Za-z0-9_-]+)$/.exec(fragment);
 if(!m||m[0]!==fragment)return null;
 const seed=parseSeed(m[1]),plan=decode(m[2]);
 return seed!==null&&plan?{seed,plan}:null;
}
const api=Object.freeze({encode,decode,hash,read,parseSeed,LIMIT,LINE_LIMIT,PRESETS});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueGhost=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(root){
'use strict';
const PRECEDENCE=Object.freeze(['survivor','slayer','overfit','fees']);
const definitions={
 survivor:['TAIL RISK SURVIVOR','The validated crash occurred; the position survived and maximum drawdown was strictly below 10%.'],
 slayer:['AI SLAYER','Strictly beat at least four of the five rivals after rounding the net return to the nearest basis point.'],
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
function grade(input){
 if(!input||typeof input!=='object')throw new TypeError('Expected an arena result');
 const {net,benchmarkNet,maxDD,costs,trades,rivals}=input;
 fraction(net,-1,maxReturn,'net return');
 fraction(benchmarkNet,-1,maxReturn,'benchmark return');
 fraction(maxDD,0,1,'maximum drawdown');
 fraction(costs,0,Infinity,'fees paid');
 if(!Number.isSafeInteger(trades)||trades<0)throw new RangeError('Invalid trade count');
 if(!Array.isArray(rivals)||rivals.length!==5)throw new RangeError('Expected five rival returns');
 for(let i=0;i<5;i++)fraction(rivals[i],-1,maxReturn,'rival return');
 if(trades===0||net===-1)return {score:0.1,tier:'larperking'};
 const player=bps(net);
 const beaten=rivals.reduce((n,rival)=>n+(bps(rival)<player?1:0),0);
 const points=net>0
  ? 60+14*clip((net-benchmarkNet)/.15)+12*beaten/5+10*(1-clip(maxDD/.25))+4*(1-clip(costs/.05))
  : 59.9-34*clip(-net/.5)-16*clip(maxDD/.5)-9.8*clip(costs/.1);
 const score=Math.round(Math.max(.1,Math.min(100,points))*10)/10;
 return {score,tier:getTier(score)};
}
const api=Object.freeze({grade});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RogueGrade=api;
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
const last=Object.create(null), intervals=Object.freeze({hover:.075,click:.07,fee:.12,hit:.18,overtake:.33,clear:.4,win:.9});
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
 if(voices>=6||now-lastAny<.040||now-(last[kind]??-Infinity)<intervals[kind])return false;
 lastAny=now;last[kind]=now;
 const t=now+.004;
 try{switch(kind){
  case 'hover':grit(t,.022,.04,3800);tone(t,.035,.036,770,485);break;
  case 'click':grit(t,.043,.125,2700);tone(t,.057,.12,245,102,'triangle');break;
  case 'fee':grit(t,.054,.086,3900);tone(t+.006,.085,.141,1330,820,'triangle');break;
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
(function(root){
'use strict';
const WIDTH=1200,HEIGHT=675,COAL='#111511',IVORY='#f5efe3',ORANGE='#ff684a',DIM='#cbc4b3';
const EMERALD='#56e6a3',CRIMSON='#ff6c91',CYAN='#61e5ff';
const SANS='system-ui,-apple-system,"Segoe UI",sans-serif',MONO='ui-monospace,Menlo,Consolas,monospace';
const COPY={
 en:{mode:'ROGUE EXAM',net:'NET RETURN',risk:'MAX DRAWDOWN',fees:'FEES BURNED',feesBase:'of initial NAV',feeDrag:'FEE DRAG (30 BPS)',feeDragBase:'gross return − net return',beat:'Beat',reference:'BUY & HOLD',rank:'AI LADDER RANK',presets:'AI PRESETS',referenceOnly:'REFERENCE PRESETS',grade:'GRADE',mixedRoster:'MIXED ROSTER',tie:'TIED',play:'REPLAY THE EXAM',sim:'ticks · synthetic market',title:'ROGUE RUN',foil:'NET EQUITY',you:'YOU',ghost:'GHOST'},
 fr:{mode:'ÉPREUVE ROGUE',net:'RENDEMENT NET',risk:'BAISSE MAXIMALE',fees:'FRAIS PAYÉS',feesBase:'du capital initial',feeDrag:'COÛT DES FRAIS (30 PB)',feeDragBase:'rendement brut − rendement net',beat:'A battu',reference:'ACHAT-CONSERVATION',rank:'CLASSEMENT IA',presets:'BOTS IA',referenceOnly:'PRESETS DE RÉF.',grade:'NOTE',mixedRoster:'CLASSEMENT MIXTE',tie:'EX ÆQUO',play:'REJOUER L’ÉPREUVE',sim:'ticks · marché fictif',title:'PARTIE ROGUE',foil:'CAPITAL NET',you:'TOI',ghost:'FANTÔME'}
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
 if(/^R[23]:/.test(v)){
  const m=/^R[23]:(\d{4}-\d{2}-\d{2})(?::X)?$/.exec(v);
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
 url.hash=/^R[23]:/.test(tag)?tag:''; // Keep exactly the validated day/mode, never the incoming score.
 return url.toString().replace(/^https?:\/\//,'').replace(/\/$/,'');
}
function equityCurve(raw,label){
 if(raw==null)return null;
 if(!Array.isArray(raw)||raw.length<2||raw.length>1009)throw new RangeError('Invalid '+label+'.');
 const copy=[];
 for(let i=0;i<raw.length;i++){
  const n=raw[i];
  if(!Object.hasOwn(raw,i)||!Number.isFinite(n)||n<0)throw new RangeError('Invalid '+label+' value.');
  copy.push(n);
 }
 return copy;
}
function validate(input){
 if(!input||typeof input!=='object')throw new TypeError('Invalid Rogue score.');
 const lang=input.lang??'en';
 if(!Object.hasOwn(COPY,lang))throw new RangeError('Invalid language.');
 const tag=tagValue(input.tag);
 const ticks=input.ticks===undefined?(tag.endsWith(':X')?1008:252):input.ticks;
 if(ticks!==252&&ticks!==1008)throw new RangeError('Invalid tick count.');
 const netBps=integer(input.netBps,-10000,999999,'net bps');
 const drawdownBps=integer(input.drawdownBps,0,10000,'drawdown bps');
 const feeDragBps=input.feeDragBps==null?null:integer(input.feeDragBps,-999999,999999,'fee drag bps');
 const feeBps=input.feeBps==null&&feeDragBps!==null?null:integer(input.feeBps,0,999999,'fee bps');
 const total=integer(input.total,2,99,'preset total');
 const rank=integer(input.rank,1,total,'preset rank');
 if(input.tied!==undefined&&typeof input.tied!=='boolean')throw new RangeError('Invalid tie flag.');
 const benchBps=input.benchBps==null?null:integer(input.benchBps,-10000,999999,'benchmark bps');
 const beat=Array.isArray(input.beat)?input.beat.slice(0,2).map(x=>bounded(x,25,'')).filter(Boolean).join(' · '):bounded(input.beat,54,'');
 const gradeScore=input.gradeScore==null?null:input.gradeScore;
 if(gradeScore!==null&&(!Number.isFinite(gradeScore)||gradeScore<.1||gradeScore>100||Math.abs(gradeScore*10-Math.round(gradeScore*10))>1e-8))throw new RangeError('Invalid grade.');
 const gradeTier=bounded(input.gradeTier,26,'');
 return {lang,tag,ticks,netBps,drawdownBps,feeBps,feeDragBps,gradeScore,gradeTier,referenceOnly:input.referenceOnly===true,mixedRoster:input.mixedRoster===true,beat,rank,total,tied:!!input.tied,benchBps,
  curve:equityCurve(input.curve,'net equity curve'),ghostCurve:equityCurve(input.ghostCurve,'ghost equity curve'),
  title:bounded(input.title,42,COPY[lang].title),presetLabel:bounded(input.presetLabel,26,''),url:cleanURL(input.url,tag)};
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
 const timeline=Math.max(d.curve?.length??0,d.ghostCurve?.length??0)-1;
 const each=(seq,color,width)=>{
  if(!seq)return;
  c.beginPath();
  for(let i=0;i<seq.length;i++){
   const xx=l+(r-l)*i/timeline;
   const yy=spread>0?bottom-(bottom-top)*(seq[i]/hi-lo)/spread:(bottom+top)/2;
   if(i===0)c.moveTo(xx,yy);else c.lineTo(xx,yy);
  }
  c.save();c.strokeStyle=color;c.lineWidth=width;c.shadowColor=color;c.shadowBlur=10;c.stroke();c.restore();
 };
 each(d.ghostCurve,CYAN,2.4);each(d.curve,ink,3.8);
 type(c,t.foil,l,y+26,w-24,MONO,19,DIM,750);
 if(d.curve)type(c,t.you,l,y+h-11,90,MONO,17,ink,800);
 if(d.ghostCurve)type(c,t.ghost,l+101,y+h-11,w-115,MONO,17,CYAN,800);
}
function paint(c,d,img){
 const t=COPY[d.lang],hasDrag=d.feeBps===null&&d.feeDragBps!==null,chart=!!(d.curve||d.ghostCurve);
 const chartInk=d.netBps<0?CRIMSON:EMERALD;
 const roster=d.referenceOnly?t.referenceOnly:d.mixedRoster?t.mixedRoster:t.presets;
 sigil(c,img,chart);
 if(chart)equityFoil(c,d,t,chartInk);
 c.strokeStyle='#7b6e59';c.lineWidth=1;c.strokeRect(21.5,21.5,1157,632);
 line(c,48,77,93,77,ORANGE,4);
 type(c,'ALPHA DUNGEON   /   '+t.mode,107,88,740,MONO,30,IVORY,850);
 type(c,d.tag,871,88,282,MONO,30,DIM,800);
 type(c,d.title,47,181,734,SANS,70,IVORY,900);
 type(c,t.net,49,236,630,MONO,31,DIM,800);
 type(c,percent(d.netBps,true,d.lang),41,361,chart?556:737,SANS,124,d.netBps<0?(chart?CRIMSON:ORANGE):IVORY,950);
 box(c,936,161,217,190,'#20271ce8');
 line(c,936,161,1153,161,d.rank===1&&!d.tied?'#ffb000':ORANGE,2);
 type(c,t.rank,950,199,196,MONO,28,DIM,800);
 type(c,d.rank+'/'+d.total,946,269,199,SANS,73,IVORY,900);
 type(c,d.tied?t.tie:roster,951,303,192,MONO,25,ORANGE,850);
 type(c,d.presetLabel||(d.tied?roster:''),951,332,192,MONO,22,DIM,750);
 if(d.beat){
  const prefix=d.beat.toLowerCase().startsWith(t.beat.toLowerCase()+' ')?'':t.beat+' ';
  type(c,prefix+d.beat,48,387,856,SANS,32,DIM,750,24);
 }
 line(c,48,397,1151,397,'#89836b');
 box(c,47,418,1106,141,'#1c221a');
 line(c,423,431,423,547,'#656150');line(c,790,431,790,547,'#656150');
 for(const [x,caption,value] of [
  [66,t.risk,percent(d.drawdownBps,false,d.lang)],[440,hasDrag?t.feeDrag:t.fees,percent(hasDrag?d.feeDragBps:d.feeBps,hasDrag,d.lang)],[808,t.reference,d.benchBps==null?'—':percent(d.benchBps,true,d.lang)]
 ]){
  type(c,caption,x,457,325,MONO,29,DIM,800);
  type(c,value,x,515,330,SANS,52,IVORY,900);
 }
 type(c,hasDrag?t.feeDragBase:t.feesBase,440,545,330,SANS,28,DIM,650);
 type(c,t.play,48,599,380,MONO,31,ORANGE,900);
 if(d.gradeScore!==null){
  const n=new Intl.NumberFormat(d.lang==='fr'?'fr-FR':'en-US',{style:'percent',maximumFractionDigits:1}).format(d.gradeScore/100);
  type(c,t.grade+' '+n+(d.gradeTier?' · '+d.gradeTier:''),445,599,707,MONO,25,d.gradeScore>=80?'#ffb000':d.gradeScore>=60?EMERALD:DIM,800);
 }else type(c,d.ticks.toLocaleString(d.lang==='fr'?'fr-FR':'en-US')+' '+t.sim,462,599,689,SANS,27,DIM,650);
 type(c,d.url||d.tag,48,640,1102,MONO,36,IVORY,750,24);
}
function art(){
 return new Promise(resolve=>{
  if(typeof root.Image!=='function'){resolve(null);return;}
  const i=new root.Image();
  const finish=value=>{clearTimeout(timer);i.onload=null;i.onerror=null;resolve(value);};
  const timer=setTimeout(()=>finish(null),900);
  i.onload=()=>finish(i.naturalWidth>0&&i.naturalHeight>0?i:null);
  i.onerror=()=>finish(null);
  i.src='./ordeal-bg.svg';
 });
}
function render(score,img){
 const canvas=root.document.createElement('canvas');
 canvas.width=WIDTH;canvas.height=HEIGHT;
 const c=canvas.getContext('2d',{alpha:false});
 if(!c||typeof canvas.toBlob!=='function')throw Error('PNG export unavailable.');
 paint(c,score,img);
 return new Promise((resolve,reject)=>{
  try{canvas.toBlob(blob=>blob?resolve(blob):reject(Error('PNG export failed.')),'image/png');}
  catch(e){reject(e);}
 });
}
async function png(input){
 const score=validate(input);
 if(!root.document)throw Error('A browser is required to export the card.');
 const bg=await art();
 try{return await render(score,bg);}catch(e){if(!bg)throw e;return render(score,null);}
}
const api={WIDTH,HEIGHT,validate,png};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else root.RogueScore=api;
})(typeof globalThis==='undefined'?this:globalThis);

;
(function(){
'use strict';
const E=RogueEngine,L=RogueLadder,F=RogueLoadout;
const $=id=>document.getElementById(id);
const canon='https://eclin-hub.github.io/alpha-dungeon-play/';
const manifest=JSON.parse($('ai-benchmarks').textContent),benchmarkRecords=manifest.models;
const squads=benchmarkRecords.map(row=>F.validate(row.squad));
const protocol=JSON.parse($('blind-prompt').textContent);
const referenceOnly=protocol.summary.verified===0,mixedRoster=protocol.summary.verified>0&&!protocol.summary.allVerified;
if(squads.length!==5)throw Error('Exactly five preset squads are required');
const words={
 blind:['BLIND SEED','GRAINE À L’AVEUGLE'],headline:['Outtrade the ghost.','Bats le fantôme.'],loadIntro:['Zero lookahead. 30 bps on turnover. Outtrade five rivals on today’s blind market.','Aucun prix futur. 30 pb sur la rotation. Bats cinq rivaux sur le marché du jour.'],mode:['Run mode','Mode de jeu'],presets:['Quick presets','Stratégies rapides'],daily:['Daily · 252 ticks','Daily · 252 ticks'],expedition:['Expedition · 1,008 ticks','Expédition · 1 008 ticks'],
 trend:['Trend Follower','Suivi de tendance'],trendTip:['Ride the tape','Suivre le mouvement'],revert:['Mean Reversion','Retour à la moyenne'],revertTip:['Fade the move','Jouer le retour'],breakout:['Vol Breakout','Cassure de volatilité'],breakoutTip:['Chase the break','Suivre la cassure'],
 oneLine:['YOUR RULE','TA RÈGLE'],run:['Run arena','Lancer le duel'],forge:['Open Forge','Ouvrir la Forge'],forgeHint:['Build a rule using past prices and position state. A cloned squad keeps every sleeve and rule.','Crée une règle à partir des prix passés et de la position. Une escouade clonée conserve toutes ses règles.'],metric:['Metric','Indicateur'],window:['Window','Fenêtre'],compare:['Compare','Comparer'],threshold:['Threshold','Seuil'],exposure:['Target exposure','Exposition cible'],otherwise:['Otherwise','Sinon'],long:['+100% long','+100 % acheteur'],halfLong:['+50% long','+50 % acheteur'],cash:['0% cash','0 % liquide'],halfShort:['−50% short','−50 % vendeur'],short:['−100% short','−100 % vendeur'],cashOpt:['Cash','Liquidités'],hold:['Keep exposure','Maintenir la cible'],equip:['Equip rule','Équiper la règle'],
 disclaimer:['Five local reference squads · provider receipts pending. Same seed and fees for every contender.','Cinq escouades de référence · preuves fournisseurs en attente. Même graine et mêmes frais pour tous.'],classic:['Classic AD1 / D1','Classique AD1 / D1'],tick:['TICK','TICK'],net:['NET RETURN','RENDEMENT NET'],aiRank:['AI RANK','RANG IA'],arenaTitle:['The arena','L’arène'],postTitle:['Post-Mortem','Débrief'],loadout:['Back to Loadout','Revenir à la préparation'],rankings:['AI preset ladder','Classement des escouades IA'],rankNote:['Same seed, same Forge schema and fees. Ties use net return rounded to 1 bp.','Même graine, même schéma Forge et mêmes frais. Les ex æquo sont calculés au point de base près.'],regimes:['Regimes revealed','Régimes révélés'],poster:['X score card','Carte de score pour X'],makeCard:['Create PNG','Créer le PNG'],download:['Download PNG','Télécharger le PNG'],copy:['Copy ghost link','Copier le lien fantôme'],inspectAi:['Inspect AI Squads','Inspecter les escouades IA'],close:['Close','Fermer'],playback:['Playback speed','Vitesse de lecture'],instant:['Instant','Instantané'],legendYou:['Your squad','Ton escouade'],legendBench:['Buy & Hold','Achat-conservation'],shareX:['Share on X','Partager sur X'],proposed:['Pinned system prompt for the one-shot protocol. See each slot for capture status.','Prompt système du protocole à un essai. Chaque escouade indique son statut.'],viewPrompt:['View the exact protocol prompt','Voir le prompt exact du protocole'],shareWarning:['The ghost link contains your strategy. Share it only if you want others to see it.','Le lien du fantôme contient ta stratégie. Partage-le seulement si tu veux la rendre lisible.'],
 gradeTitle:['DUNGEON GRADE','NOTE DU DONJON'],gradeExplain:['What goes into this grade?','Comment la note est calculée ?'],
 gradeMethod:['A game score, not a return or an affiliation. Positive after-fee results start at 60%; the score also considers buy & hold, rival rank, drawdown and fees. No-trade or bankrupt runs score 0.1%.','Une note de jeu, pas un rendement ni une affiliation. Un résultat positif après frais vaut au moins 60 %. La note tient aussi compte du buy & hold, du classement, du drawdown et des frais. Sans trade ou en faillite : 0,1 %.'],
 chartReviewTitle:['Replay the tape','Revoir la partie'],chartHint:['Drag to inspect each tick. Lines show cumulative return after fees.','Déplace le curseur pour lire chaque tick. Les courbes montrent le rendement cumulé après frais.'],chartSlider:['Inspect tick','Inspecter le tick']
};
const envLabels={
 bull:['Steady Bull','Hausse régulière','An upward drift through shallow pullbacks.','Une hausse progressive avec de petits replis.'],
 crash:['Volatility Crash','Krach de volatilité','A sudden break followed by wider swings.','Un décrochage brutal suivi de variations plus fortes.'],
 range:['Choppy Range','Range haché','Direction keeps reversing inside a band.','Le prix inverse souvent sa direction dans une bande.'],
 rug:['Parabolic Rug-Pull','Hausse parabolique puis chute','A fast melt-up before an abrupt reversal.','Une envolée rapide, puis un retournement brutal.']
};
const metrics=[['sma','Moving average','Moyenne mobile'],['ema','Exponential moving average','Moyenne exponentielle'],['return','Return (decimal)','Rendement (décimal)'],['rsi','RSI (0–100)','RSI (0–100)'],['volatility','Volatility (decimal)','Volatilité (décimal)'],['breakoutGap','Breakout gap (decimal)','Écart de cassure (décimal)'],['close','Previous close','Clôture précédente'],['pos','Signed position','Position signée'],['bars_in_trade','Bars in trade','Barres dans le trade'],['trade_pnl','Trade P&L (decimal)','P&L du trade (décimal)'],['dd','Drawdown (decimal)','Drawdown (décimal)'],['peak_dd','Peak drawdown (decimal)','Drawdown depuis le pic (décimal)']];
const noWindow=new Set(['close','pos','bars_in_trade','trade_pnl','dd','peak_dd']);
const num='[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
const unit='(?:'+num+'|close|pos|bars_in_trade|trade_pnl|peak_dd|dd|(?:sma|ema|return|rsi|volatility|breakoutGap)\\(\\s*\\d{1,3}\\s*\\))';
const condition=new RegExp('^\\s*('+unit+')\\s*(>=|<=|==|>|<)\\s*('+unit+')\\s*(?:\\?\\s*('+num+')\\s*:\\s*('+num+')\\s*)?$');
const scalar=new RegExp('^'+num+'$');
const operators={'>':(a,b)=>a>b,'<':(a,b)=>a<b,'>=':(a,b)=>a>=b,'<=':(a,b)=>a<=b,'==':(a,b)=>a===b};
const initialHash=()=>{try{return decodeURIComponent(location.hash.slice(1));}catch{return '';}};
if(/^(?:AD1|D1:)/.test(initialHash())){location.replace('classic.html'+location.hash);return;}
let language='en';try{if(localStorage.getItem('alpha.r2.lang')==='fr')language='fr';}catch{}
const tr=(a,b)=>language==='fr'?b:a;
const w=key=>words[key]?.[language==='fr'?1:0]||key;
const pct=(v,sign=true)=>new Intl.NumberFormat(language==='fr'?'fr-FR':'en-US',{style:'percent',minimumFractionDigits:2,maximumFractionDigits:2,signDisplay:sign?'exceptZero':'never'}).format(Math.abs(v)<.00005?0:v);
const ni=x=>new Intl.NumberFormat(language==='fr'?'fr-FR':'en-US').format(x);
const elem=(tag,text,klass)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(klass)n.className=klass;return n;};
const selected=initialHash();
window.addEventListener("hashchange",()=>{if(initialHash()!==selected)location.reload();});
function parseChallenge(h){
 const m=/^(R[23]):(\d{4}-\d{2}-\d{2})(?::(X))?(?::(0|-?[1-9]\d{0,6}))?$/.exec(h);
 const day=m&&E.daily(m[2],m[1]);
 return day?{day,exp:!!m[3],target:m[4]===undefined?null:Number(m[4])}:null;
}
const inbound=RogueGhost.read(selected),ghostRequest=inbound&&parseChallenge(inbound.seed);
const requested=ghostRequest||parseChallenge(selected);
let day=requested?.day||E.daily(new Date(),'R3'),exp=!!requested?.exp,target=requested?.target??null,challengerPlan=ghostRequest?inbound.plan:null;
let phase='loadout',equipped=null,report=null,pngUrl=null,runId=0,pngRun=0,speed=1;
const norm=x=>{const n=Number(x);if(!Number.isFinite(n)||Math.abs(n)>1)throw Error(tr('Exposure must be between −1 and +1.','L’exposition doit être comprise entre −1 et +1.'));return n;};
function compileLine(input){
 const text=input.trim();
 if(scalar.test(text)){const exposure=norm(text);return ()=>exposure;}
 const m=condition.exec(text);
 if(!m)throw Error(tr('Try close > sma(20), return(10) < -0.02 ? -1 : 0, or a target from -1 to 1.','Essaie close > sma(20), return(10) < -0.02 ? -1 : 0, ou une cible de −1 à +1.'));
 const signal=x=>{
  if(scalar.test(x)){const v=Number(x);if(!Number.isFinite(v)||Math.abs(v)>1e9)throw Error(tr('Threshold is too large.','Le seuil est trop grand.'));return ()=>v;}
  const token=/^([A-Za-z]+)\(\s*(\d+)\s*\)$/.exec(x);
  if(!token)return ctx=>x==='peak_dd'?(ctx.peak_dd??ctx.dd):ctx[x];
  const n=+token[2];if(n<2||n>200)throw Error(tr('Window must be between 2 and 200.','La fenêtre doit être comprise entre 2 et 200.'));
  return ctx=>ctx.metric(token[1],n);
 };
 const a=signal(m[1]),b=signal(m[3]),yes=m[4]===undefined?1:norm(m[4]),no=m[5]===undefined?0:norm(m[5]),cmp=operators[m[2]];
 return ctx=>{const x=a(ctx),y=b(ctx);return Number.isFinite(x)&&Number.isFinite(y)&&cmp(x,y)?yes:no;};
}
function quick(k){
 if(k==='trend')return ctx=>Math.sign(ctx.metric('return',12)||0)*.75;
 if(k==='revert')return ctx=>{const v=ctx.metric('rsi',14);return (day.id.startsWith('R2:')||Number.isFinite(v))&&v<=30?.6:v>=70?-.6:0;};
 return ctx=>{const v=ctx.metric('volatility',20),r=ctx.metric('return',10);return Number.isFinite(v)&&Number.isFinite(r)&&Math.abs(r)>v*2?Math.sign(r)*.65:0;};
}
function setMode(mode){
 if(phase!=='loadout')return;
 if(exp!==mode){exp=mode;target=null;challengerPlan=null;history.replaceState(null,'',location.href.split('#')[0]+(requested?'#'+day.id+(exp?':X':''):'') );}
 drawLoad();
}
function setPhase(next){
 phase=next;for(const k of ['loadout','arena','post'])$(k).hidden=k!==next;document.body.dataset.phase=next;
 $('phase').textContent={loadout:tr('01 / LOADOUT','01 / PRÉPARATION'),arena:tr('02 / ARENA','02 / ARÈNE'),post:tr('03 / POST-MORTEM','03 / DÉBRIEF')}[next];
 $('en').disabled=$('fr').disabled=next==='arena';
 try{window.scrollTo({top:0,behavior:'instant'});}catch{window.scrollTo(0,0);}
 const h=$({loadout:'loadTitle',arena:'arenaTitle',post:'postTitle'}[next]);h.tabIndex=-1;h.focus({preventScroll:true});
}
function labelize(){
 document.documentElement.lang=language;document.title=tr('Alpha Dungeon · Daily Arena','Alpha Dungeon · Arène du jour');
 document.querySelectorAll('[data-label]').forEach(n=>{n.textContent=w(n.dataset.label);});
 document.querySelectorAll('[data-aria]').forEach(n=>n.setAttribute('aria-label',w(n.dataset.aria)));
 $('trace').setAttribute('aria-label',tr('Live net equity: your run and the leading preset','Capital net en direct : ta partie et le meilleur preset'));
 $('expression').setAttribute('aria-label',w('oneLine'));
 $('en').setAttribute('aria-pressed',String(language==='en'));$('fr').setAttribute('aria-pressed',String(language==='fr'));
 $('phase').textContent={loadout:tr('01 / LOADOUT','01 / PRÉPARATION'),arena:tr('02 / ARENA','02 / ARÈNE'),post:tr('03 / POST-MORTEM','03 / DÉBRIEF')}[phase];
 mountForge();drawLoad();renderMap();
 $('sfx').textContent=RogueSynth.enabled()?'SFX ON':'SFX OFF';
 $('sfx').setAttribute('aria-pressed',String(RogueSynth.enabled()));
 if(phase==='post'&&report){drawPost();renderCard();}
 if($('inspect').open)drawInspect();
}
function mountForge(){
 RogueForge.mount($('forgeEditor'),{lang:language,squad:equipped,onSave:s=>{
  equipped=s;$('expression').value='';$('loadError').textContent='';drawLoad();$('forge').open=false;
  $('strategy').querySelector('button').focus();
 },onError:msg=>{$('loadError').textContent=msg;}});
}
function disclosureText(){
 const {allVerified,verified,total}=protocol.summary;
 const legacy=day.id.startsWith('R2:');
 if(allVerified&&!legacy)return tr(
  'Verified one-shot runs compiled blind by each model using the exact same Forge schema. Executed deterministically on '+
   (day.date===new Date().toISOString().slice(0,10)?"today's seed":"this run's seed")+' at 30 bps turnover friction.',
  'Un essai à l’aveugle vérifié par modèle, avec le même schéma Forge. Rejeu déterministe à 30 pb sur la rotation.'
 );
 const origin=verified===0?tr('Five local reference squads · no model output captured.','Cinq escouades de référence · aucune sortie de modèle capturée.'):
  tr(verified+' verified model captures · '+(total-verified)+' slots use reference presets.',verified+' sorties vérifiées · '+(total-verified)+' presets de référence.');
 return origin+' '+(legacy?tr('Legacy R2 notional friction.','Friction notionnelle historique R2.'):tr('Same seed and 30 bps turnover friction for everyone.','Même graine et 30 pb sur la rotation pour tous.'));
}
function drawLoad(){
 $('loadout').querySelector('[data-label="disclaimer"]').textContent=disclosureText();
 $('dayStamp').textContent=day.date+' UTC';
 $('modeDaily').setAttribute('aria-pressed',String(!exp));$('modeExp').setAttribute('aria-pressed',String(exp));
 $('activeBuild').textContent=equipped?tr('Equipped: ','Équipée : ')+equipped.name+tr(' · typing a rule overrides it.',' · une ligne saisie est prioritaire.'):tr('Paste a rule, choose a card, or leave blank for cash.','Colle une règle, choisis une carte ou laisse vide pour rester en liquidités.');
 if(target!==null)$('activeBuild').textContent+=' '+tr('Link target: ','Score du lien : ')+pct(target/10000)+'.';
 if(challengerPlan)$('activeBuild').textContent+=' '+tr('Exact challenger ghost loaded.','Fantôme exact chargé.');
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
$('expression').onpaste=e=>{
 const x=e.clipboardData?.getData('text')?.trim()||'';
 if(/[\r\n\u2028\u2029]/.test(x)||x.length>160){e.preventDefault();$('loadError').textContent=tr('Paste one line, up to 160 characters.','Colle une seule ligne, jusqu’à 160 caractères.');}
};
$('expression').oninput=()=>$('loadError').textContent='';
$('strategy').onsubmit=e=>{e.preventDefault();fire();};
document.querySelectorAll('[data-quick]').forEach(b=>b.onclick=()=>fire(b.dataset.quick));
function markets(seed,mode){
 const ids=mode?['bull','crash','range','rug']: [day.roomId];
 if(mode&&day.id.startsWith('R2:')){const k=day.seed%4;ids.push(...ids.splice(0,k));}
 return ids.map((id,i)=>E.room((seed+Math.imul(i,0x6d2b79f5))>>>0,id));
}
function choose(kind){
 if(kind)return {kind:'preset',key:kind==='break'?'breakout':kind};
 const line=$('expression').value.trim();
 return line?{kind:'line',line}:equipped?{kind:'forge',squad:equipped}:{kind:'line',line:'0'};
}
function planFor(config){
 if(config.kind==='preset')return [{weight:1,decide:quick(config.key)}];
 if(config.kind==='line')return [{weight:1,decide:compileLine(config.line)}];
 return F.compileSleeves(config.squad);
}
function fire(kind){
 if(phase!=='loadout')return;
 RogueSynth.unlock('click');$('loadError').textContent='';
 try{
  const config=choose(kind),plan=planFor(config),rooms=markets(day.seed,exp);
  const opts={turnover:day.id.startsWith('R3:')?'target':'notional',feeBps:30};
  const player=L.replay(E,rooms,plan,opts);player.feeBps=30;
  const ais=squads.map((s,i)=>({s,label:benchmarkRecords[i].display_name,result:L.replay(E,rooms,F.compileSleeves(s),opts)}));
  const reference=L.replay(E,rooms,[{weight:1,decide:()=>1}],opts);
  const rivals=ais.map(x=>x.result.net),ranking=L.rank(player.net,rivals);
  const grade=RogueGrade.grade({net:player.net,benchmarkNet:reference.net,maxDD:player.maxDD,costs:player.costs,trades:player.trades,rivals});
  const top=ais.slice().sort((a,b)=>b.result.net-a.result.net)[0];
  const ghost=challengerPlan?{label:tr('Challenger','Adversaire'),result:L.replay(E,rooms,planFor(challengerPlan),opts)}:top;
  let at6=null;
  if(player.net<0){at6=L.replay(E,rooms,plan,{...opts,feeBps:6});at6.feeBps=6;}
  const crashIndex=rooms.findIndex(r=>r.id==='crash');
  const crash=!exp||crashIndex<0?null:{occurred:true,survived:player.roomStats[crashIndex].survived,maxDD:player.roomStats[crashIndex].maxDD};
  const facts=RogueBadges.analyze({player,ais,at6,crash,comparison:reference});
  report={player,ais,reference,grade,rooms:rooms.map(x=>x.id),ranking,top,ghost,config,challenger:!!challengerPlan,
   badge:facts.primary||{id:'runner',name:'DUNGEON RUNNER',explain:'Completed the simulated run.'},badges:facts.badges,tag:day.id+(exp?':X':''),target};
  animate(report);
 }catch(e){$('loadError').textContent=tr(e.message,'Impossible de lancer : '+e.message);$('expression').focus();}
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
document.querySelectorAll('[data-quick]').forEach((el,i)=>{el.prepend(sigil(el.dataset.quick,i));tilt(el);});
const roomsTitle=[
 ['Whispering Bull','Taureau silencieux'],['Liquidity Abyss','Abysse de liquidité'],['The Chopping Block','Le Couperet'],['Final Rug Boss','Boss de la chute']
];
let reached=-1,completed=0;
function renderMap(){
 const map=$('dungeonMap');
 map.setAttribute('aria-label',tr('Dungeon map','Carte du donjon'));
 const max=exp?4:1;
 map.replaceChildren(...roomsTitle.map(([en,fr],i)=>{
  let state='fog',label=i<max?tr('Shrouded','Voilé'):'—';
  if(i<max&&phase!=='loadout'&&i<=reached){
   state=i<completed?(report.player.roomStats[i].maxDD>.15||!report.player.roomStats[i].survived?'cracked':'clear'):'active';
   label=exp?tr(en,fr):tr('Daily','Daily');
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

  const card=elem('article',undefined,'rival-card tarot'),sig=sigil(JSON.stringify(s.sleeves)),name=elem('span',label,'rival-name'),net=elem('strong',pct(0),'rival-value'),st=elem('span','','sr-only');
  card.append(sig,name,net,st);card.dataset.stamp='';card.style.setProperty('--foil',['#00e5ff','#bfa5ff','#ffb000','#ff6c91','#00ff9d'][i]);deck.append(card);tilt(card);
  return {card,net,st,result,peak:1,stamp:''};
 });
}
const tierText={
 larperking:['Larperking','Larperking'],rookie:['Desk Rookie','Apprenti du desk'],survivor:['Tape Survivor','Survivant du marché'],
 profitable:['Profitable','Rentable'],desk:['Desk Quant','Quant de desk'],jane:['Jane Street Quant','Jane Street Quant'],legend:['Dungeon Legend','Légende du donjon']
};
function gradeLabel(grade){return tr(...tierText[grade.tier]);}
function gradePercent(score){
 return new Intl.NumberFormat(language==='fr'?'fr-FR':'en-US',{style:'percent',maximumFractionDigits:1}).format(score/100);
}
function displayGrade(grade){
 const panel=$('gradePanel'),meter=$('gradeMeter');
 panel.dataset.tier=grade.tier;
 $('gradeTier').textContent=gradeLabel(grade);
 $('gradeValue').textContent=gradePercent(grade.score);
 $('grade60').textContent=gradePercent(60)+' · '+tr(...tierText.profitable);
 $('grade60').previousElementSibling.textContent=gradePercent(.1)+' · Larperking';
 $('grade60').nextElementSibling.textContent=gradePercent(80)+' · Jane Street Quant';
 meter.value=grade.score;meter.setAttribute('aria-valuetext',gradePercent(grade.score)+' · '+gradeLabel(grade));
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
 $('chartGhostLabel').textContent=tr('Ghost: ','Fantôme : ')+(r.challenger?tr('Challenger','Adversaire'):r.ghost.label);
 chartCursor();
}
$('chartRange').oninput=chartCursor;
if(typeof ResizeObserver==='function')new ResizeObserver(()=>{if(phase==='post'&&report)renderPostChart(report);}).observe($('postChart'));
function animate(r){
 const id=++runId,total=r.player.equity.length-1,duration=exp?11000:4000;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 let frameTime=performance.now(),virtual=0,last=0,peak=1,crossed10=false,crossed20=false,hideCue=0,scene=-1,paid=0,feeAnim=null,shake=null,above=false,low=1,high=1;
 const pl=r.player.equity,gh=r.ghost.result.equity,bh=r.reference.equity,ai=r.ais.map(x=>x.result.equity);
 const rival=makeRivals(r.ais);
 reached=0;completed=0;
 $('combatEvent').textContent='';$('progressBar').style.width='0%';
 for(const key of ['playerLine','ghostLine','benchLine'])$(key).setAttribute('d','');
 $('particles').replaceChildren();$('playerSpark').setAttribute('visibility','hidden');
 $('ghostName').textContent=tr('Ghost: ','Fantôme : ')+r.ghost.label;
 setPhase('arena');paintSpeed();renderMap();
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
  const near=L.closeRace(last,total,pl[last],gh[last]);
  virtual+=Math.min(50,Math.max(0,now-frameTime))*Math.max(1,speed)*(near?.5:1);frameTime=now;
  const fraction=reduced||speed===0?1:Math.min(1,virtual/duration),tick=Math.min(total,Math.floor(total*fraction)),current=r.player.endpoints.findIndex(e=>tick<=e);
  if(current!==scene){
   const old=scene;scene=current;reached=current;completed=current;$('combat').dataset.scene=String(current);
   $('arenaRoom').textContent=tr('ROOM ','SALLE ')+(current+1)+' / '+r.rooms.length+' · '+(exp?tr(...roomsTitle[current]):tr('REGIME CLASSIFIED','RÉGIME MASQUÉ'));
   renderMap();if(speed!==0&&old>=0&&r.player.roomStats[old]?.survived)RogueSynth.play('clear');
  }
  $('tick').textContent=ni(tick)+' / '+ni(total);$('liveNet').textContent=pct(pl[tick]-1);
  const rk=L.rank(pl[tick]-1,ai.map(x=>x[tick]-1));$('liveRank').textContent=rk.rank+' / '+rk.total+(rk.tied?' ≈':'');
  for(let i=last+1;i<=tick;i++){low=Math.min(low,pl[i],gh[i],bh[i]);high=Math.max(high,pl[i],gh[i],bh[i]);}
  const geom=arenaPlot.paint([pl,bh,gh],tick,total,low,high),ox=geom.x,oy=geom.y;
  $('combat').dataset.under=String(pl[tick]<gh[tick]);const spark=$('playerSpark');spark.removeAttribute('visibility');spark.setAttribute('cx',ox(tick));spark.setAttribute('cy',oy(pl[tick]));
  let hits=false,feeEvents=0,overtakes=0;
  if(tick>last){
   const c=$('combat').getBoundingClientRect(),plot=$('trace').getBoundingClientRect();
   const coord=i=>[(plot.left-c.left+plot.width*ox(i)/geom.width)/c.width*100,(plot.top-c.top+plot.height*oy(pl[i])/geom.height)/c.height*100];
   for(let i=last+1;i<=tick;i++){
    peak=Math.max(peak,pl[i]);const d=1-pl[i]/peak,jump=pl[i-1]>0?1-pl[i]/pl[i-1]:0;
    if(jump>.025||!crossed10&&d>=.10||!crossed20&&d>=.20){hits=true;crossed10=d>=.10||crossed10;crossed20=d>=.20||crossed20;}
    const f=r.player.feesByBar[i]||0;paid+=f;
    if(f>0){feeEvents++;const [x,y]=coord(i),amt=f*10000;particle('fee-float',amt<.01?'−<0.01 bp':'−'+amt.toFixed(2)+' bp',x,y,i);}
    const nowAbove=pl[i]>gh[i]+1e-10;if(nowAbove&&!above){
     overtakes++;if(overtakes===1){const [x,y]=coord(i);for(let j=0;j<7;j++)particle('spark','',x,y,j);}
    }
    above=nowAbove;
    rival.forEach(entry=>{
     const x=entry.result.equity[i];entry.peak=Math.max(entry.peak,x);
     const stamp=L.rivalStamp(x,entry.peak,entry.result.gross[i],entry.stamp);
     if(stamp!==entry.stamp){entry.stamp=stamp;entry.card.dataset.stamp=stamp;entry.st.textContent=stamp;}
    });
   }
   rival.forEach(entry=>{entry.net.textContent=pct(entry.result.equity[tick]-1);});
   if(hits&&speed!==0){$('combatEvent').textContent=tr('DRAWDOWN HIT','CHOC DE DRAWDOWN');hideCue=now+310;}
   else if(overtakes&&speed!==0){$('combatEvent').textContent=tr('GHOST OVERTAKEN','FANTÔME DÉPASSÉ');hideCue=now+390;RogueSynth.play('overtake');}
   else if(feeEvents&&speed!==0)RogueSynth.play('fee');
   if(hits)hit(now);
   if(feeEvents&&!reduced&&speed!==0){if(feeAnim)feeAnim.cancel();feeAnim=$('liveFee').animate([{opacity:1},{opacity:.57},{opacity:1}],{duration:190});}
  }
  const drag=r.player.gross[tick]-pl[tick];
  $('liveFee').textContent=tr('Fee Drag ','Écart brut/net ')+pct(drag)+' · '+tr('Paid ','Payé ')+pct(paid,false)+' · '+tr('30 bps','30 pb')+(near&&fraction<1?tr(' · CLOSE RACE',' · COUDE À COUDE'):'');
  if(now>hideCue){$('combatEvent').textContent='';$('combat').removeAttribute('data-impact');}
  $('progressBar').style.width=(fraction*100)+'%';last=tick;
  if(fraction<1){requestAnimationFrame(frame);return;}
  reached=r.rooms.length-1;completed=r.rooms.length;setPhase('post');renderMap();drawPost();renderCard();
  RogueSynth.play(r.ranking.rank===1&&!r.ranking.tied?'win':'clear');
 }
 requestAnimationFrame(frame);
}
function tile(title,value,sub){
 const el=elem('div',undefined,'metric');el.append(elem('span',title),elem('strong',value));if(sub)el.append(elem('small',sub));return el;
}
function drawInspect(){
 $('prompt').textContent=protocol.text;
 $('promptHash').textContent='SHA-256: '+protocol.sha256;
 $('inspectSquads').replaceChildren(...benchmarkRecords.map((record,i)=>{
  const panel=elem('article',undefined,'rank-row benchmark-entry'),name=elem('strong',record.display_name),detail=elem('details',undefined,'blueprint');
  const verified=record.status==='verified';
  const status=verified?tr('VERIFIED CAPTURE','CAPTURE VÉRIFIÉE'):tr('REFERENCE PRESET','PRESET DE RÉFÉRENCE');
  const badge=elem('span',status,'benchmark-status');badge.dataset.status=record.status;
  detail.append(elem('summary',tr('Parsed Forge rules & receipt','Règles Forge et reçu')),elem('pre',JSON.stringify({squad:record.squad,receipt:record.receipt,compiled_at:record.compiled_at},null,2)));
  if(verified){
   const raw=elem('details',undefined,'blueprint');
   raw.append(elem('summary',tr('Exact raw model response','Réponse brute du modèle')),elem('pre',record.raw_response));
   panel.append(name,badge,elem('p',record.thesis),elem('p',record.sampling_applied,'muted'),detail,raw);
  }else panel.append(name,badge,elem('p',record.thesis),elem('p',record.sampling_applied,'muted'),detail);
  const clone=elem('button',tr('Clone into Forge','Cloner dans la Forge'),'ghost');clone.type='button';clone.onclick=()=>cloneSquad(squads[i]);
  panel.append(clone);
  return panel;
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
 equipped=F.validate(s);$('expression').value='';$('loadError').textContent='';
 clearCard();setPhase('loadout');drawLoad();renderMap();mountForge();
 $('forge').open=true;$('forge').querySelector('summary').focus();
}
const badgeFR={
 overfit:['TOURISTE DE L’OVERFIT','Le même réglage gagne à 6 pb et perd à 30 pb. C’est une sensibilité aux frais, pas une preuve de surajustement.'],
 slayer:['TUEUR D’IA','Ton rendement net dépasse celui d’au moins quatre des cinq rivaux.'],
 fees:['DONNEUR DE FRAIS','Les frais payés dépassent la part positive du rendement brut.'],
 survivor:['SURVIVANT DU KRACH','Tu as traversé le krach avec un drawdown inférieur à 10 %.'],
 runner:['EXPLORATEUR','Épreuve simulée terminée.']
};
function renderRelics(r){
 let tray=$('relics');
 if(!tray){tray=elem('div',undefined,'relic-deck');tray.id='relics';$('badgeReason').after(tray);}
 tray.setAttribute('aria-label',tr('Run relics','Reliques de la partie'));
 tray.replaceChildren(...r.badges.map(b=>{
  const card=elem('article',undefined,'tarot relic-card');
  card.append(sigil(b.id,({slayer:2,overfit:1,fees:4,survivor:3})[b.id]),elem('strong',tr(b.name,badgeFR[b.id]?.[0]||b.name)));
  card.title=tr(b.explain,badgeFR[b.id]?.[1]||b.explain);tilt(card);return card;
 }));
}
function drawPost(){
 const {player:v,ais,reference:b,ranking:q}=report;
 displayGrade(report.grade);renderPostChart(report);
 $('post').dataset.winner=String(q.rank===1&&!q.tied);renderRelics(report);
 let disclosure=$('postDisclosure');if(!disclosure){disclosure=elem('p',undefined,'note');disclosure.id='postDisclosure';$('mostFees').after(disclosure);}
 disclosure.textContent=disclosureText();
 $('postTag').textContent=report.tag+' · '+ni(v.equity.length-1)+' TICKS';
 const copy=badgeFR[report.badge.id];
 $('badge').textContent=tr(report.badge.name,copy?.[0]||report.badge.name);
 $('badgeReason').textContent=tr(report.badge.explain,copy?.[1]||report.badge.explain);
 if(report.target!==null)$('badgeReason').textContent+=' '+tr('Link target: ','Score du lien : ')+pct(report.target/10000)+' · '+(L.bps(v.net)>report.target?tr('beaten.','battu.'):L.bps(v.net)===report.target?tr('tied.','égalé.'):tr('not beaten.','non battu.'));
 $('metrics').replaceChildren(
  tile(tr('Net Return','Rendement net'),pct(v.net)),
  tile(tr('Buy & Hold','Achat-conservation'),pct(b.net)),
  tile(tr('Max Drawdown','Baisse maximale'),pct(v.maxDD,false)),
  tile(tr('Fees Burned','Frais payés'),pct(v.costs,false),tr('of initial NAV','du capital initial')),
  tile(tr('Fee Drag','Écart brut/net'),pct(v.feeDrag),tr('gross − net','brut − net')),
  tile(w('aiRank'),q.rank+' / '+q.total,q.tied?tr('Tied','Ex æquo'):tr('You + 5 presets','Toi + 5 presets'))
 );
 const individuals=[{name:tr('You','Toi'),result:v},...ais.map(x=>({name:x.label,result:x.result,s:x.s}))];
 const returns=individuals.map(x=>x.result.net);
 const rows=individuals.slice().sort((a,b)=>L.bps(b.result.net)-L.bps(a.result.net)).map(item=>{
  const row=elem('article',undefined,'rank-row'),head=elem('div');
  const own=individuals.indexOf(item);
  const r=L.rank(item.result.net,returns.filter((_,i)=>i!==own));
  head.append(elem('strong',r.rank+(r.tied?'=':'')+' · '+item.name),elem('p',pct(item.result.net)+' net · '+tr('Fees ','Frais ')+pct(item.result.costs,false)));
  row.append(head);
  if(item.s){const action=elem('div',undefined,'rank-actions'),clone=elem('button',tr('Clone to Forge','Cloner en Forge'),'ghost');clone.type='button';clone.onclick=()=>cloneSquad(item.s);action.append(clone);row.append(action,inspectRules(item.s));}
  return row;
 });
 $('rankRows').replaceChildren(...rows);
 const burden=Math.max(...ais.map(x=>x.result.costs)),names=ais.filter(x=>Math.abs(x.result.costs-burden)<1e-10).map(x=>x.label).join(' / ');
 $('mostFees').textContent=tr('Most fees among AI presets: ','Plus de frais parmi les presets IA : ')+names+' · '+pct(burden,false)+tr(' of initial NAV.',' du capital initial.');
 $('regimeRows').replaceChildren(...report.rooms.map((id,i)=>{
  const facts=envLabels[id],item=elem('article',undefined,'rank-row'),head=elem('div');
  head.append(elem('strong',(i+1)+'. '+tr(facts[0],facts[1])),elem('p',tr(facts[2],facts[3])));item.append(head);return item;
 }));
}
function clearCard(){
 ++pngRun;if(pngUrl)URL.revokeObjectURL(pngUrl);pngUrl=null;
 $('preview').hidden=true;$('preview').removeAttribute('src');$('download').hidden=true;$('download').removeAttribute('href');
 $('shareX').hidden=true;$('shareX').removeAttribute('href');$('postStatus').textContent='';
}
function ghostUrl(prev){return canon+RogueGhost.hash(prev.tag,prev.config);}
async function renderCard(){
 if(!report||phase!=='post')return;
 clearCard();const sequence=pngRun,prev=report,l=language,{player:v,reference:b,ranking:q}=prev;
 const beaten=prev.ais.filter(x=>L.bps(x.result.net)<L.bps(v.net)).sort((a,b)=>L.bps(b.result.net)-L.bps(a.result.net)).map(x=>x.label);
 try{
  const url=ghostUrl(prev);
  const caption='Alpha Dungeon #'+q.rank+'/'+q.total+' · '+tr('Net ','Net ')+pct(v.net)+' · '+tr('Grade ','Note ')+gradePercent(prev.grade.score)+' · '+tr('fee drag ','écart brut/net ')+pct(v.feeDrag)+'. '+tr('Same tape. Same fees. Race my ghost:','Même marché, mêmes frais. Défie mon fantôme :');
  const intent=new URL('https://x.com/intent/tweet');intent.searchParams.set('text',caption);intent.searchParams.set('url',url);
  $('shareX').href=intent.href;$('shareX').hidden=false;
 }catch(e){$('postStatus').textContent=tr('This strategy could not be encoded as a ghost.','Cette stratégie n’a pas pu être encodée en fantôme.');}
 try{
  const png=await RogueScore.png({lang:l,tag:prev.tag,ticks:v.equity.length-1,netBps:L.bps(v.net),drawdownBps:L.bps(v.maxDD),feeBps:L.bps(v.costs),feeDragBps:L.bps(v.feeDrag),rank:q.rank,total:q.total,tied:q.tied,benchBps:L.bps(b.net),beat:beaten,referenceOnly,mixedRoster,gradeScore:prev.grade.score,gradeTier:gradeLabel(prev.grade),title:tr(prev.badge.name,badgeFR[prev.badge.id]?.[0]||prev.badge.name),curve:v.equity,ghostCurve:prev.ghost.result.equity,url:canon+'#'+prev.tag});
  if(sequence!==pngRun||phase!=='post')return;
  pngUrl=URL.createObjectURL(png);$('preview').src=pngUrl;$('preview').alt=tr('Score card with net return, rank and simulated fees','Carte avec rendement net, rang et frais simulés');$('preview').hidden=false;
  $('download').href=pngUrl;$('download').download='alpha-dungeon-'+prev.tag.replaceAll(':','-')+'.png';$('download').hidden=false;
 }catch(e){if(sequence===pngRun)$('postStatus').textContent=tr('PNG unavailable in this browser. You can still copy the ghost link.','PNG indisponible ici. Tu peux toujours copier le lien fantôme.');}
}
$('copy').onclick=async()=>{
 if(!report||phase!=='post')return;
 let url;try{url=ghostUrl(report);}catch(e){$('postStatus').textContent=tr('Ghost encoding failed.','Encodage du fantôme impossible.');return;}
 try{await navigator.clipboard.writeText(url);$('postStatus').textContent=tr('Ghost link copied. It includes your strategy.','Lien du fantôme copié. Il contient ta stratégie.');}
 catch{
  const a=elem('a',tr('Open ghost challenge','Ouvrir le défi fantôme'));a.href=url;
  $('postStatus').replaceChildren(a);
 }
};
$('replay').onclick=()=>{clearCard();setPhase('loadout');drawLoad();renderMap();};
labelize();
})();
