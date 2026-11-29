// Run: node tests/refund-attribution.test.cjs (Node built-ins only).
// Independent order aggregation checks, without altering the simulation dataset.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const payload=JSON.parse(fs.readFileSync('mall-data.json','utf8'));
const values={start:{value:'2022-10'},end:{value:'2024-09'},scene:{value:''},car:{value:''},cat:{value:''}};
const context=vm.createContext({console,document:{getElementById:id=>values[id]},localStorage:{getItem:()=>null},matchMedia:()=>({matches:false}),metricDefinitions:new Map(),biDelta:(n,s)=>s,biKpi:s=>s});
vm.runInContext(fs.readFileSync('growth.js','utf8').replace(/init\(\)\.catch\([\s\S]*$/, ''),context);
vm.runInContext(fs.readFileSync('bi-analysis.js','utf8'),context);
context.payload=payload;
vm.runInContext(`meta=payload.metadata;data=new Map(Object.entries(payload.months));firstOrder=new Map(meta.history.map(([u,d])=>[u,[u,d,-1,-1,-1]]));for(const x of data.values())for(const o of x.orders)if(!firstOrder.has(o[0])||o[1]<firstOrder.get(o[0])[1])firstOrder.set(o[0],o);`,context);
const run=s=>vm.runInContext(s,context);
const approx=(a,b)=>assert.ok(Math.abs(a-b)<Math.max(1e-8,Math.abs(b)*Number.EPSILON*8),`${a} != ${b}`);
let comparisons=0;
// Validate each facet independently against raw fields; never sum facets together.
for(const filter of [{},...payload.metadata.scenes.map((_,i)=>({scene:String(i)})),...payload.metadata.categories.map((_,i)=>({cat:String(i)})),...payload.metadata.cars.map((_,i)=>({car:String(i)})),{scene:'1',car:'0',cat:'2'}]){
 for(const id of ['scene','cat','car'])values[id].value=filter[id]??'';
 const cases=run('refundComparisons()');
 for(const c of cases){
  comparisons++;
  for(const [side,dateA,dateB] of [['a',c.previousFrom,c.previousTo],['b',c.from,c.to]]){
   const raw=Object.values(payload.months).flatMap(m=>m.orders).filter(o=>dateA&&o[1]>=dateA&&o[1]<=dateB&&[['scene',2],['car',3],['cat',4]].every(([key,i])=>!filter[key]||o[i]===Number(filter[key])));
   assert.equal(c[side].paid,raw.length);assert.equal(c[side].refunds,raw.filter(o=>o[7]>0).length);
   assert.equal(c[side].refundRate,raw.length?raw.filter(o=>o[7]>0).length/raw.length:null);
   for(const f of c.facets){
    assert.equal(f.rows.reduce((n,r)=>n+r[side].paid,0),raw.length);
    assert.equal(f.rows.reduce((n,r)=>n+r[side].refunds,0),c[side].refunds);
    for(const r of f.rows){
     const selected=raw.filter(o=>f.key==='scene'?o[2]===r.index:f.key==='category'?o[4]===r.index:(run(`firstOrder.get('${o[0]}')` )===o?0:1)===r.index);
     // firstOrder identity is separately checked below inside VM; raw JS objects share context payload.
     assert.equal(r[side].paid,selected.length);assert.equal(r[side].refunds,selected.filter(o=>o[7]>0).length);
    }
   }
  }
  for(const x of [c,...c.facets.flatMap(f=>f.rows)]){
   if(x.delta==null){assert.equal(x.volume,null);assert.equal(x.risk,null);}
   else {approx(x.delta,x.b.refundRate-x.a.refundRate);approx(x.volume+x.risk,x.change);}
  }
 }
}
for(const id of ['scene','cat','car'])values[id].value='';
// User's counterexample: refunds rise with volume while refund rate improves.
const makeOrders=(n,r)=>({orders:Array.from({length:n},(_,i)=>['u','2024-01-01',0,0,0,0,100,i<r?1:0])});
context.testA=makeOrders(300,30);context.testB=makeOrders(600,46);
const b=run('refundBridge(testA,testB)');assert.equal(b.change,16);assert.ok(b.delta<0);approx(b.volume+b.risk,16);
context.mockCase={m:'2024-02',available:true,...b,facets:[{key:'buyer',label:'买家类型',rows:[]}]};assert.match(run('refundDiagnosis(mockCase).summary'),/不能据此判断售后风险恶化/);
// Date presets: same-day prior-month comparison, leap day clipping, one month and first sample month.
for(const range of [['2023-10-20','2023-11-12'],['2024-02-29','2024-02-29'],['2024-03-31','2024-03-31'],['2024-06-01','2024-06-18']]){
 values.start.value=range[0].slice(0,7);values.end.value=range[1].slice(0,7);context.range=range;run('state.campaign=range');
 for(const c of run('refundComparisons()')){assert.ok(c.from>=range[0]&&c.to<=range[1]);assert.ok(c.previousFrom<=c.previousTo);if(c.delta!=null)approx(c.volume+c.risk,c.change);}
}
values.start.value='2024-05';values.end.value='2024-06';run("state.campaign=['2024-06-01','2024-06-18']");assert.equal(run('refundComparisons().length'),1);assert.equal(run('refundComparisons()[0].m'),'2024-06');
run('state.campaign=null');values.start.value='2022-10';values.end.value='2022-10';
assert.equal(run('refundComparisons()[0].available'),false);assert.match(run('refundWorkspace(refundComparisons())'),/无上月数据/);
// Attribution: every order splits at integer-cent precision; same results as original production algorithm.
let paths=0;
for(const [month,m] of Object.entries(payload.months)){
 context.period={months:[month]};const got=run('touchAttributionTotals(period)');
 const last=Array(6).fill(0),shared=Array(6).fill(0);let total=0;
 for(const o of m.orders){
  total+=o[6];last[o[2]]+=o[6];
  const allocations=o[11].map((t,i)=>Math.floor(o[6]/o[11].length)+Number(i<o[6]%o[11].length));
  assert.equal(allocations.reduce((n,x)=>n+x,0),o[6]);
  o[11].forEach((t,i)=>shared[t]+=allocations[i]);paths++;
 }
 assert.deepEqual(Array.from(got.last),last);assert.deepEqual(Array.from(got.shared),shared);
 assert.equal(got.total,total);assert.equal(got.last.reduce((n,x)=>n+x,0),total);assert.equal(got.shared.reduce((n,x)=>n+x,0),total);assert.equal(got.pathMismatch,0);
}
// Missing/invalid paths do not invent touchpoints, duplicate touches remain weighted as before.
context.synthetic=[['u','2024-01-01',2,0,0,0,100000,0,0,0,0,[0,1,2]],['v','2024-01-01',2,0,0,0,101,0,0,0,0,[0,0,2]],['w','2024-01-01',0,0,0,0,100,0,0,0,0,[]],['x','2024-01-01',-1,0,0,0,200,0,0,0,0,[-1]]];
run(`data.set('test',{orders:synthetic,unpaid:[]})`);context.period={months:['test']};const q=run('touchAttributionTotals(period)');assert.equal(q.unassignedLinear,300);assert.equal(q.unassignedLast,200);assert.equal(q.missingPaths,2);assert.equal(q.shared[0],33334+68);assert.equal(q.shared.reduce((n,x)=>n+x,0)+q.unassignedLinear,q.total);
run("data.delete('test')");
values.start.value='2023-01';values.end.value='2024-09';
const evidence=run("refundHandoff('2024-09','category',1)");assert.equal(evidence.refundContext.category,'骑行服');assert.match(evidence.evidence,/支付订单/);assert.match(evidence.evidence,/退款率影响/);assert.match(evidence.evidence,/分类诊断结论：退款成功订单 减少 5 笔/);assert.match(evidence.evidence,/以下三维度结论基于当前整体筛选/);
for(const season of ['warm','cold','full']){context.season=season;run('state.season=season');const html=run('touchAttribution(seasonPair(true))');assert.match(html,/末次触点归因 GMV/);assert.match(html,/线性归因 GMV/);assert.match(html,/金额一致/);assert.doesNotMatch(html,/金额不一致，暂停解读/);}

// Year-on-year comparisons use the actual same month a year earlier, never invented first-year data.
let yearComparisons=0;
for(const filter of [{},...payload.metadata.scenes.map((_,i)=>({scene:String(i)})),...payload.metadata.categories.map((_,i)=>({cat:String(i)})),...payload.metadata.cars.map((_,i)=>({car:String(i)}))]){
 for(const id of ['scene','cat','car'])values[id].value=filter[id]??'';
 values.start.value='2022-10';values.end.value='2024-09';
 for(const c of run("refundComparisons('year')")){
  yearComparisons++;
  const key=String(Number(c.m.slice(0,4))-1)+c.m.slice(4),month=payload.months[key];
  assert.equal(c.available,Boolean(month));assert.equal(c.comparisonName,'同比');assert.equal(c.beforeLabel,'上年同期');
  const raw=(month?.orders||[]).filter(o=>[['scene',2],['car',3],['cat',4]].every(([key,i])=>!filter[key]||o[i]===Number(filter[key])));
  assert.equal(c.a.paid,raw.length);assert.equal(c.a.refunds,raw.filter(o=>o[7]>0).length);assert.equal(c.a.gmv,raw.reduce((n,o)=>n+o[6],0));
  if(c.delta!=null)approx(c.volume+c.risk,c.change);
  for(const f of c.facets){assert.equal(f.rows.reduce((n,x)=>n+x.a.paid,0),c.a.paid);assert.equal(f.rows.reduce((n,x)=>n+x.a.refunds,0),c.a.refunds);}
  context.currentCase=c;const factors=run("salesBridge(currentCase.a,currentCase.b)");
  if(factors.length)approx(factors.reduce((n,x)=>n+x[1],0),c.b.gmv-c.a.gmv);
 }
}
for(const id of ['scene','cat','car'])values[id].value='';
for(const range of [['2024-02-29','2024-02-29'],['2023-10-20','2023-11-12'],['2024-06-01','2024-06-18']]){
 values.start.value=range[0].slice(0,7);values.end.value=range[1].slice(0,7);context.range=range;run('state.campaign=range');
 for(const c of run("refundComparisons('year')")){
  assert.equal(c.after.visits,run(`selectScope(['${c.m}']).visits`));assert.equal(c.b.gmv,c.after.gmv);
  if(c.available){assert.ok(c.previousFrom<=c.previousTo);assert.equal(c.a.paid,c.before.orders.length);}
 }
}
values.start.value='2023-01';values.end.value='2023-01';run("state.campaign=null;state.diagnosticBasis='year'");
assert.equal(run("refundComparisons('year')[0].available"),false);assert.match(run('anomalies(selectScope())'),/无基线/);assert.match(run('anomalies(selectScope())'),/缺少 2022-01 基线/);assert.equal(run("refundHandoff('2023-01').refundContext.before.paid"),null);assert.equal(run("refundHandoff('2023-01').refundContext.refundChange"),null);
values.start.value='2024-09';values.end.value='2024-09';
const handoffYear=run("refundHandoff('2024-09','category',1)");assert.equal(handoffYear.refundContext.comparisonBasis,'year');assert.equal(handoffYear.refundContext.beforePeriod[0],'2023-09-01');assert.match(handoffYear.evidence,/上年同期比较期（同比）/);
const pageHtml=run('anomalies(selectScope())');assert.equal((pageHtml.match(/GMV 变化诊断/g)||[]).length,1);assert.match(pageHtml,/GMV 同比/);assert.match(pageHtml,/事件月份与订单队列/);assert.doesNotMatch(pageHtml,/NaN|Infinity/);
console.log(`PASS ${comparisons} MoM and ${yearComparisons} YoY filtered month comparisons; ${paths} per-order attribution conservation checks; zero denominators, dates, category evidence, repeated/missing paths and seasonal renders.`);

// 发货队列：逐月逐维度对照原始发货日期，分母排除未发货仅退款。
const allOrders=Object.values(payload.months).flatMap(m=>m.orders);
values.start.value='2022-10';values.end.value='2024-09';run('state.campaign=null');
let shippingChecks=0;
for(const filter of [{},...payload.metadata.categories.map((_,i)=>({cat:String(i)})),...payload.metadata.scenes.map((_,i)=>({scene:String(i)})),...payload.metadata.cars.map((_,i)=>({car:String(i)}))]){
 for(const id of ['scene','cat','car'])values[id].value=filter[id]??'';
 const matching=allOrders.filter(o=>[['scene',2],['car',3],['cat',4]].every(([id,i])=>filter[id]==null||o[i]===+filter[id]));
 const raw=m=>matching.filter(o=>o[8]&&o[8].startsWith(m));
 for(const r of run('shippingCohortRows()')){
  const orders=raw(r.month),only=orders.filter(o=>o[7]===2).length,returns=orders.filter(o=>o[7]===3).length;
  assert.equal(r.shipped,orders.length);assert.equal(r.shippedOnly,only);assert.equal(r.returns,returns);
  assert.equal(r.refundRate,orders.length?(only+returns)/orders.length:null);assert.equal(r.returnRate,orders.length?returns/orders.length:null);
  const d=new Date(r.month+'-01T00:00:00Z');
  for(const [key,m] of [['mom',new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()-1,1)).toISOString().slice(0,7)],['yoy',String(d.getUTCFullYear()-1)+r.month.slice(4)]]){
   const base=raw(m),rate=base.length?base.filter(o=>o[7]===3).length/base.length:null;
   assert.equal(r[key],rate==null||r.returnRate==null?null:r.returnRate-rate);
  }
  shippingChecks++;
 }
 const calendar=run('aftersalesMonthRows(9)');
 for(const [month,orders] of calendar){assert.equal(orders.length,matching.filter(o=>o[9]&&o[9].startsWith(month)).length);}
}
for(const id of ['scene','cat','car'])values[id].value='';
const cross=allOrders.find(o=>o[7]===3&&o[8].slice(0,7)!==o[9].slice(0,7));assert.ok(cross);
assert.ok(run('aftersalesMonthRows(8)').get(cross[8].slice(0,7)).includes(cross));assert.ok(run('aftersalesMonthRows(9)').get(cross[9].slice(0,7)).includes(cross));
assert.match(run("diagnosticBadge(.1)"),/is-good/);assert.match(run("diagnosticBadge(.1,'refund',true)"),/is-bad/);assert.match(run("diagnosticBadge(-.1,'refund',true)"),/is-good/);assert.match(run('diagnosticBadge(null)'),/is-neutral/);
console.log(`PASS ${shippingChecks} shipping cohort comparisons; refund event grouping, cross-month order, business-aware colors.`);

values.cat.value='999';
for(const r of run('shippingCohortRows()')){assert.equal(r.shipped,0);assert.equal(r.refundRate,null);assert.equal(r.returnRate,null);assert.equal(r.mom,null);assert.equal(r.yoy,null);}
assert.doesNotMatch(run('shippingCohort()'),/NaN|Infinity/);values.cat.value='';
console.log('PASS empty shipment cohort and zero denominator rendering.');
