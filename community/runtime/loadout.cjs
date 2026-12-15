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
