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
