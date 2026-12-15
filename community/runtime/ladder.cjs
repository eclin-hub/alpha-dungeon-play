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
