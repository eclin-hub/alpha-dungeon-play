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
