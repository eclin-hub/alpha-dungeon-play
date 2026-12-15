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
