// Presentation regression: evidence precedes conclusions; no calculation changes.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const payload=JSON.parse(fs.readFileSync('mall-data.json','utf8'));
const values={start:{value:'2024-06'},end:{value:'2024-07'},scene:{value:''},car:{value:''},cat:{value:''}};
const c=vm.createContext({console,document:{getElementById:id=>values[id]},localStorage:{getItem:()=>null},metricDefinitions:new Map(),biDelta:(n,s)=>s,biKpi:s=>s});
vm.runInContext(fs.readFileSync('growth.js','utf8').replace(/init\(\)\.catch\([\s\S]*$/,''),c);vm.runInContext(fs.readFileSync('bi-analysis.js','utf8'),c);c.payload=payload;
const run=s=>vm.runInContext(s,c);
run(`meta=payload.metadata;data=new Map(Object.entries(payload.months));firstOrder=new Map();for(const x of data.values())for(const o of x.orders)if(!firstOrder.has(o[0])||o[1]<firstOrder.get(o[0])[1])firstOrder.set(o[0],o);`);
for(const basis of ['month','year']){
 run(`state.diagnosticBasis='${basis}'`);const html=run('anomalies(selectScope())');
 const terms=['<h2>诊断范围与经营信号','<h2>月份信号清单','<h2>GMV 变化诊断','class="gmv-conclusion"','<h2>退款风险诊断','退款风险维度下钻','aria-label="补充核验明细"','class="refund-conclusion"','带退款证据记录行动'];
 const indices=terms.map(t=>html.indexOf(t));assert.ok(indices.every(i=>i>=0),indices);for(let i=1;i<indices.length;i++)assert.ok(indices[i]>indices[i-1],terms[i]);
 const evidence=html.slice(indices[6],indices[7]);assert.equal((evidence.match(/<details class="aftersales-detail/g)||[]).length,3);assert.doesNotMatch(evidence,/<details[^>]*\sopen(?:\s|>)/);assert.doesNotMatch(evidence,/<details[^>]*\sname=/);
 assert.match(evidence,/当前诊断月份为/);assert.match(evidence,/下列明细沿用全局日期筛选/);assert.match(evidence,/6 月发货、7 月完成退货退款/);assert.match(evidence,/不能用 7 月退款笔数直接除以 7 月发货订单数/);
 assert.ok(evidence.indexOf('支付订单队列')<evidence.indexOf('退款发生情况'));assert.ok(evidence.indexOf('退款发生情况')<evidence.indexOf('发货订单售后表现'));
}
values.start.value='2022-10';values.end.value='2022-10';assert.doesNotMatch(run('anomalies(selectScope())'),/NaN|Infinity/);
console.log('PASS diagnostic section order, independent closed details, fixed date-basis notice and missing-baseline rendering.');
