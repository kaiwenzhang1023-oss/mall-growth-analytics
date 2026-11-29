// Run: node tests/gmv-actions.test.cjs. Read the production snapshot; no synthetic-data changes.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const payload=JSON.parse(fs.readFileSync('mall-data.json','utf8'));
const values={start:{value:'2022-10'},end:{value:'2024-09'},scene:{value:''},car:{value:''},cat:{value:''}};
const context=vm.createContext({console,document:{getElementById:id=>values[id]},localStorage:{getItem:()=>null},matchMedia:()=>({matches:false}),metricDefinitions:new Map(),biDelta:(n,s)=>s,biKpi:s=>s});
vm.runInContext(fs.readFileSync('growth.js','utf8').replace(/init\(\)\.catch\([\s\S]*$/, ''),context);
vm.runInContext(fs.readFileSync('bi-analysis.js','utf8'),context);context.payload=payload;
vm.runInContext(`meta=payload.metadata;data=new Map(Object.entries(payload.months));firstOrder=new Map(meta.history.map(([u,d])=>[u,[u,d,-1,-1,-1]]));for(const x of data.values())for(const o of x.orders)if(!firstOrder.has(o[0])||o[1]<firstOrder.get(o[0])[1])firstOrder.set(o[0],o);`,context);
const run=s=>vm.runInContext(s,context),all=Object.values(payload.months).flatMap(m=>m.orders);
const approx=(a,b)=>assert.ok(Math.abs(a-b)<Math.max(1e-6,Math.abs(b)*Number.EPSILON*8),`${a} != ${b}`);
let checks=0;
for(const filter of [{},...payload.metadata.categories.map((_,i)=>({cat:String(i)})),...payload.metadata.scenes.map((_,i)=>({scene:String(i)})),...payload.metadata.cars.map((_,i)=>({car:String(i)})),{cat:'999'}]){
 for(const id of ['scene','cat','car'])values[id].value=filter[id]??'';
 for(const basis of ['month','year']){
  run(`state.diagnosticBasis='${basis}'`);
  for(const c of run(`refundComparisons('${basis}')`)){
   context.current=c;const d=run('gmvFindings(current)'),h=run(`gmvHandoff('${c.m}')`),g=h.gmvContext;
   assert.equal(h.source,'05 · GMV 诊断');assert.equal(g.comparisonBasis,basis);assert.equal(g.after.gmv,c.b.gmv);assert.equal(g.before?.gmv??null,c.available?c.a.gmv:null);
   const raw=all.filter(o=>o[1]>=c.from&&o[1]<=c.to&&[['scene',2],['car',3],['cat',4]].every(([id,i])=>filter[id]==null||o[i]===+filter[id]));
   assert.equal(g.after.gmv,raw.reduce((n,o)=>n+o[6],0));assert.equal(g.after.paid,raw.length);
   if(c.available){assert.equal(g.change,c.b.gmv-c.a.gmv);for(const f of g.facets){assert.equal(f.rows.reduce((n,r)=>n+r.change,0),g.change);}}
   else{assert.equal(g.before,null);assert.equal(g.change,null);assert.equal(g.factors.length,0);assert.match(d.summary,/缺少/);}
   if(d.factors.length){approx(d.factors.reduce((n,x)=>n+x[1],0),g.change);const min=Math.min(...d.factors.map(x=>x[1]));assert.equal(d.driver,min<0?d.factors.find(x=>x[1]===min)[0]:null);}
   assert.doesNotMatch(h.evidence,/NaN|Infinity|undefined/);assert.match(h.evidence,/不是可直接挽回的收益/);checks++;
  }
 }
}
for(const id of ['scene','cat','car'])values[id].value='';
for(const range of [['2023-10-20','2023-11-12'],['2024-02-29','2024-02-29']]){
 values.start.value=range[0].slice(0,7);values.end.value=range[1].slice(0,7);context.range=range;run("state.campaign=range;state.diagnosticBasis='year'");
 for(const c of run("refundComparisons('year')")){const h=run(`gmvHandoff('${c.m}')`);assert.deepEqual(Array.from(h.gmvContext.scopePeriod),range);assert.equal(h.gmvContext.afterPeriod[0],c.from);assert.equal(h.gmvContext.afterPeriod[1],c.to);}
}
// Decision routing is independent: a GMV draft never appears in refund/experiment input.
run("state.campaign=null;state.signal={gmvContext:{comparisonBasis:'month',afterPeriod:['2024-09-01','2024-09-30']},period:'2024-09',scope:['','','']};currentRecordDraft().action='GMV draft'");assert.equal(run('currentRecordDraft().action'),'GMV draft');
run("state.signal={source:'05 · 退款诊断'}");assert.equal(run('currentRecordDraft().action'),undefined);
run("state.signal={source:'04 · 策略实验'}");assert.equal(run('currentRecordDraft().action'),undefined);
console.log(`PASS ${checks} GMV diagnosis/handoff cases; raw GMV, independent facets, factor conservation, missing baseline, zero denominator, partial dates and draft isolation.`);
