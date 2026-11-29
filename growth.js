'use strict';
const $ = id => document.getElementById(id);
const pages = ['经营总览','交易漏斗','用户经营与商品分析','策略实验与效果验证','经营异常诊断','推荐增长案例复盘','经营行动记录'];
const options = ['gmv','conversion','refundRate'];
const metricNames = {gmv:'GMV', conversion:'商城整体成单率', refundRate:'支付订单退款率'};
const abcNames = {A:'A · 核心贡献',B:'B · 次级贡献',C:'C · 长尾贡献'};
const spans = [7,30,60,90];
const blue = '#315d8a', teal = '#087767';
const state = {tab:-1,season:'warm',metric:'gmv',point:0,signal:null};
let meta, data, userOrders, firstOrder;
const number = new Intl.NumberFormat('zh-CN');
const currency = new Intl.NumberFormat('zh-CN',{style:'currency',currency:'CNY'});
const fmt = n => number.format(n);
const money = cents => currency.format(cents/100);
const ratio = (a,b) => b ? a/b : null;
const pct = n => n == null ? '—' : (100*n).toFixed(2)+'%';
const pp = n => n == null ? '—' : (n>0?'+':'')+(100*n).toFixed(2)+' 个百分点';
const sum = (rows, fn) => rows.reduce((total,row)=>total+fn(row),0);
const day = value => Date.parse(value)/86400000;
const card = (label,value,detail='') => {
  const help=metricDefinitions.has(label)?`<button type="button" class="bi-help" data-bi-metric="${label}" aria-label="查看${label}口径" aria-expanded="false">ⓘ</button>`:'';
  const unit=['支付订单','退款成功订单'].includes(label)?'单':['支付买家 UV','窗口内多次支付买家'].includes(label)?'人':'';
  return `<div class="card"><div class="k">${label}${help}</div><div class="v">${biKpi(value,unit)}</div>${detail?`<p class="growth-note">${detail}</p>`:''}</div>`;
};
let closeMetricHelp=()=>{};
const panel = (title,content) => `<section class="panel"><h2>${title}</h2>${content}</section>`;
function table(columns,rows) {
  return `<div class="growth-tables"><table class="tbl"><thead><tr>${columns.map(x=>`<th scope="col">${x}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(x=>`<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function stats(orders, unpaid) {
  const visits = orders.length + sum(unpaid,b=>b[4]);
  const paid = orders.length;
  const refunds = sum(orders,o=>Number(o[7]>0));
  const shipped = sum(orders,o=>Number(Boolean(o[8])));
  const returns = sum(orders,o=>Number(o[7]===3));
  const gmv = sum(orders,o=>o[6]);
  return {visits,paid,refunds,shipped,returns,gmv,
    buyers:new Set(orders.map(o=>o[0])).size,
    exposures:paid*4+sum(unpaid,b=>b[5]),
    clicks:paid+sum(unpaid,b=>b[3]>=1?b[4]:0),
    carts:paid+sum(unpaid,b=>b[3]>=2?b[4]:0),
    placed:paid+sum(unpaid,b=>b[3]>=3?b[4]:0),
    conversion:ratio(paid,visits), refundRate:ratio(refunds,paid),
    returnRate:ratio(returns,shipped),aov:ratio(gmv,paid)};
}
function dimensions() {
  return [$('scene').value,$('car').value,$('cat').value].map(x=>x===''?null:Number(x));
}
function matches(row,offset, dims) {
  return dims.every((value,i)=>value===null || row[offset+i]===value);
}
function select(months,dims=dimensions()) {
  const rows=months.map(m=>data.get(m));
  const orders=rows.flatMap(m=>m.orders.filter(o=>matches(o,2,dims)));
  const unpaid=rows.flatMap(m=>m.unpaid.filter(b=>matches(b,0,dims)));
  return {orders,unpaid,...stats(orders,unpaid)};
}
function currentMonths() {
  return [...data.keys()].filter(m=>m >= $('start').value && m <= $('end').value);
}
function seasonPair(includeFull=false) {
  const [coldEarly,warmEarly,coldLate,warmLate]=meta.seasons;
  if(includeFull && state.season==='full') {
    return [[coldEarly,warmEarly],[coldLate,warmLate]].map(([cold,warm])=>({
      months:[...cold.months,...warm.months]
    }));
  }
  return state.season==='cold'?[coldEarly,coldLate]:[warmEarly,warmLate];
}
function cohort(season,dims=[null,null,null]) {
  const anchors=Object.entries(meta.cohorts[season.start]).filter(([u])=>matches(firstOrder.get(u),2,dims));
  return {n:anchors.length,counts:spans.map(n=>anchors.filter(([u,d])=>userOrders.get(u).some(o=>{
    const gap=day(o[1])-day(d);
    return gap>=1 && gap<=n;
  })).length)};
}
function plot(labels,series,format,interactive=false,shading=false) {
  const narrow=matchMedia('(max-width:640px)').matches;
  const width=narrow?390:760, height=narrow?225:270, left=narrow?69:78, right=narrow?20:25, top=22, bottom=42;
  const max=Math.max(1e-8,...series.flatMap(s=>s.values).filter(Number.isFinite))*1.12;
  const step=(width-left-right)/Math.max(1,labels.length-1);
  const x=i=>left+step*i;
  const y=v=>height-bottom-(height-bottom-top)*v/max;
  const grids=Array.from({length:5},(_,i)=>{
    const v=max*i/4;
    return `<line x1="${left}" x2="${width-right}" y1="${y(v)}" y2="${y(v)}" stroke="#dce5ee"/><text x="${left-7}" y="${y(v)+4}" text-anchor="end">${format(v)}</text>`;
  }).join('');
  const events=shading?labels.map((label,i)=>{
    const name={'06':'618','10':'预热','11':'双11','12':'双12'}[label.slice(-2)];
    if(!name || (narrow && name!=='618' && name!=='双11')) return '';
    return `<g><title>${label} ${name} · ${campaignNotes[Number(label.slice(-2))]||''}，结合流量、成单率和客单价拆解核查</title><line x1="${x(i)}" x2="${x(i)}" y1="${top}" y2="${height-bottom}" stroke="#8196af" stroke-dasharray="3 4"/><circle cx="${x(i)}" cy="${top}" r="5" fill="#8196af"/><text x="${x(i)}" y="${top-6}" text-anchor="middle">${name}</text></g>`;
  }).join(''):'';
  const backgrounds=shading?[[0,5],[12,17]].map(([a,b])=>`<rect x="${a===0?left:x(a)-step/2}" y="${top}" width="${x(b)+step/2-(a===0?left:x(a)-step/2)}" height="${height-top-bottom}" fill="#e8eff8"/>`).join(''):'';
  const markers=shading?actions.filter(r=>r.mark&&labels.includes(r.month?.slice(2))).map(r=>{
    const px=x(labels.indexOf(r.month.slice(2)));
    return `<g><title>${escapeHtml(r.action)} · ${escapeHtml(r.month)}（行动记录）</title><line x1="${px}" x2="${px}" y1="${top}" y2="${height-bottom}" stroke="#087767" stroke-width="2"/><circle cx="${px}" cy="${top}" r="4" fill="#087767"/></g>`;
  }).join(''):'';
  const lines=series.map(s=>{
    const path=s.values.map((v,i)=>v==null?'':`${i===0||s.values[i-1]==null?'M':'L'}${x(i)},${y(v)}`).join(' ');
    const points=s.values.map((v,i)=>v==null?'':`<circle cx="${x(i)}" cy="${y(v)}" r="4" fill="${s.color}"><title>${s.name} ${labels[i]} ${format(v)}</title></circle>`).join('');
    return `<path d="${path}" fill="none" stroke="${s.color}" stroke-width="3"/>${points}`;
  }).join('');
  const ticks=labels.map((label,i)=>(labels.length>12&&i%3!==0&&i!==labels.length-1||narrow&&labels.length===12&&i%2===0&&i!==0)?'':`<text x="${x(i)}" y="${height-17}" text-anchor="middle">${label}</text>`).join('');
  const buttons=interactive?`<div class="growth-switch" aria-label="选择图表观察点">${labels.map((label,i)=>`<button class="btn" data-point="${i}" aria-pressed="${state.point===i}">${label}</button>`).join('')}</div>`:'';
  const hits=interactive?labels.map((label,i)=>`<rect class="growth-point" data-point="${i}" x="${Math.max(left-step/2,x(i)-step/2)}" y="${top}" width="${step}" height="${height-top-bottom}" fill="transparent"><title>${label}</title></rect>`).join(''):'';
  return `<div class="growth-legend">${series.map(s=>`<span style="color:${s.color}">● ${s.name}</span>`).join('')}</div><svg class="growth-plot" viewBox="0 0 ${width} ${height}" role="img" aria-label="月度或队列趋势图">${backgrounds}${grids}${events}${markers}${lines}${ticks}${hits}</svg>${buttons}`;
}
function switches(includeFull=false) {
  const periods=[['warm','旺季'],['cold','淡季']];
  if(includeFull) periods.push(['full','完整经营年']);
  const selected=!includeFull&&state.season==='full'?'warm':state.season;
  return `<div class="growth-switch" aria-label="同比周期">${periods.map(([key,label])=>`<button class="btn" data-season="${key}" aria-pressed="${selected===key}">${label}</button>`).join('')}</div>`;
}
const campaignNotes={
  6:'618 活动月',
  7:'618 后回落',
  10:'双 11 预热与部分活动成交',
  11:'双 11 活动月',
  12:'双 12 活动月'
};
function seasonChart() {
  const full=state.season==='full';
  const pair=seasonPair(true);
  const series=pair.map((s,i)=>({name:s.months[0]+' 至 '+s.months.at(-1),color:i?teal:blue,values:s.months.map(m=>select([m])[state.metric])}));
  const labels=pair[0].months.map(m=>Number(m.slice(5))+' 月');
  const formatter=state.metric==='gmv'?v=>(v/1e6).toFixed(1)+' 万':pct;
  const i=Math.min(state.point,labels.length-1);
  const [a,b]=pair.map(s=>select([s.months[i]]));
  const delta=state.metric==='gmv'?ratio(b.gmv-a.gmv,a.gmv):a[state.metric]==null||b[state.metric]==null?null:b[state.metric]-a[state.metric];
  const diff=state.metric==='gmv'?`差额 ${money(b.gmv-a.gmv)} · 同比 ${biDelta(delta,pct(delta))}`:`同比 ${biDelta(delta,pp(delta))}`;
  const detail=state.metric==='gmv'?x=>`支付订单 ${fmt(x.paid)} · 客单价 ${x.aov==null?'—':money(x.aov)}`:state.metric==='conversion'?x=>`${fmt(x.paid)} / ${fmt(x.visits)} 曝光访问 PV`:x=>`${fmt(x.refunds)} / ${fmt(x.paid)} 笔支付订单`;
  const event=campaignNotes[Number(pair[0].months[i].slice(5))];
  const scope=full?'完整经营年按 10 月至次年 9 月对齐，包含淡季和旺季。':'比较两个完整同季周期。';
  return panel((full?'经营年同比 · ':'同一季节，前后两年对比 · ')+metricNames[state.metric],switches(true)+`<div class="growth-switch">${options.map(key=>`<button class="btn" data-metric="${key}" aria-pressed="${state.metric===key}">${metricNames[key]}</button>`).join('')}</div>`+
    plot(labels,series,formatter,true)+`<div class="growth-caption" role="status">${pair[0].months[i]} ${formatter(a[state.metric])}（${detail(a)}）<br>${pair[1].months[i]} ${formatter(b[state.metric])}（${detail(b)}）<br>${diff}${event?`<br>模拟活动节点 · ${event}`:''}</div><p class="growth-note">${scope}响应入口、车型和品类筛选。</p>`);
}
function simulatedSeasonSummary() {

  const [coldA,warmA,coldB,warmB]=meta.seasons.map(season=>season.months);
  const cohortPairs=[[[0,1],[2,3]],[[1],[3]],[[0],[2]]];
  const periods=[
    ['完整经营年',[...coldA,...warmA],[...coldB,...warmB]],
    ['旺季',warmA,warmB],['淡季',coldA,coldB]
  ];
  const summary=periods.map(([name,...months],i)=>{
    const [a,b]=months.map(m=>select(m,[null,null,null]));
    const avg=(x,m)=>(x.gmv/m.length/1e6).toFixed(2)+' 万';
    const repeat=cohortPairs[i].map(indices=>{
      const groups=indices.map(index=>cohort(meta.seasons[index]));
      return pct(ratio(sum(groups,g=>g.counts[3]),sum(groups,g=>g.n)));
    });
    return [name,avg(a,months[0])+' → '+avg(b,months[1]),pct(a.conversion)+' → '+pct(b.conversion),
      pct(a.refundRate)+' → '+pct(b.refundRate),repeat.join(' → ')];
  });
  return `<details class="panel"><summary>查看模拟经营周期对照</summary>
    ${table(['周期','月均成交额','成单率','支付订单退款率','首购后 90 日复购率'],summary)}
    <p class="growth-note">按演示数据计算。淡季取 10–12 月首购买家，旺季取 4–6 月首购买家，均跟踪满 90 日。完整经营年合并当年两组样本后按人数计算。</p>
  </details>`;
}
function moduleHash(index) {
  return index<0?'#project-intro':'#module-'+String(index+1).padStart(2,'0');
}
function moduleFromHash() {
  const match=location.hash.match(/^#module-0([1-7])$/);
  return match?Number(match[1])-1:-1;
}
function historicalResults() {
  // 作者确认的脱敏历史展示值，与演示订单和筛选状态独立。
  const groups=[
    ['完整经营年',[[71.65,161.74],[1.87,2.33],[9.98,9.52],[20.70,25.86]]],
    ['旺季',[[94.70,232.40],[2.03,2.57],[9.84,9.42],[22.25,28.29]]],
    ['淡季',[[48.60,91.08],[1.60,1.90],[10.28,9.77],[18.71,21.99]]]
  ];
  const labels=['月均成交额','成单率','支付订单退款率','首购后 90 日复购率'];
  const measures=groups.map(([name,values])=>[name,values.map(([before,after],i)=>[
    labels[i],before,after,i===0?'amount':'rate',i===2
  ])]);
  measures.push(['推荐贡献（完整经营年）',[
    ['推荐场景 GMV 月占比均值',18,35,'share',false],
    ['推荐流成单率',0.8,1.9,'recommendation',false]
  ]]);
  const resultTable=([group,values])=>`<div class="growth-tables result-scroll"><table class="tbl result-table" aria-label="${group}"><thead><tr><th scope="col">指标</th><th scope="col">优化前</th><th scope="col">优化后</th><th scope="col">变化</th></tr></thead><tbody>${values.map(([label,before,after,kind,lowerIsBetter])=>{
    const change=after-before;
    const formatted=kind==='amount'?`+${change.toFixed(2)} 万元（+${pct(ratio(change,before))}）`:pp(change/100);
    const format=n=>kind==='amount'?n.toFixed(2)+' 万元':n.toFixed(kind==='share'?0:kind==='recommendation'?1:2)+'%';
    const favorable=lowerIsBetter?change<0:change>0;
    return `<tr><th scope="row"><button type="button" class="result-metric" data-bi-metric="历史 · ${label}" aria-expanded="false">${label} <span aria-hidden="true">ⓘ</span></button></th><td class="result-before">${format(before)}</td><td><strong>${format(after)}</strong></td><td><span class="result-delta" data-favorable="${favorable}">${formatted}</span></td></tr>`;
  }).join('')}</tbody></table></div>`;
  const [,peakMeasures]=measures.find(([period])=>period==='旺季');
  const peakSummary=[0,1,3,2].map(i=>{
    const [label,before,after,kind]=peakMeasures[i];
    const isAmount=kind==='amount';
    const change=after-before;
    const delta=isAmount?'+'+pct(ratio(change,before)):(change>0?'+':'')+change.toFixed(2);
    const range=isAmount?`${before.toFixed(2)} → ${after.toFixed(2)} 万元`:`${before.toFixed(2)}% → ${after.toFixed(2)}%`;
    return `<li><span>${label}</span><strong>${delta}${isAmount?'':' <small>个百分点</small>'}</strong><span class="result-before">${range}</span></li>`;
  }).join('');
  return panel('历史项目成果',`<p class="result-context"><b>真实业务脱敏 · 旺季对比</b><span>2023.04–2023.09 → 2024.04–2024.09</span></p>
    <ul class="result-highlights" aria-label="旺季成果摘要">${peakSummary}</ul>
    <p class="result-insight"><strong>核心洞察：通过推荐体系重构、用户分层与召回策略组合优化，实现 GMV、转化、复购同步抬升，同时持续控制退款率下行。</strong></p>
    <section class="result-section"><h3>大盘经营提升</h3>
    <p class="growth-note">经营年：优化前 2022.10–2023.09｜优化后 2023.10–2024.09。旺季为 4–9 月，淡季为 10 月至次年 3 月。</p>
    ${measures.slice(0,3).map((measure,i)=>`<details class="result-period"${i===0?' open':''}><summary>${measure[0]}</summary>${resultTable(measure)}</details>`).join('')}
    </section>
    <section class="result-section"><h3>推荐策略专项贡献（完整经营年）</h3>
    <p class="growth-note">本部分展示推荐链路对大盘增长的专项拉动效果。</p>${resultTable(measures[3])}</section>
    <p class="growth-note">注：所有指标基于历史业务脱敏核算，与交互看板模拟数据集独立展示。</p>
    <div class="growth-switch"><a class="result-link" href="#module-03" data-tab="2">查看模拟复购分段 →</a><a class="result-link" href="#module-06" data-tab="5" data-case-year>查看模拟触点对比 →</a></div>
    <p class="growth-note">跳转页面为仿真演示数据。</p>`);
}
function home() {
  const questions=[
    'GMV、订单和售后怎么变？先看规模、趋势及增长来源。',
    '流量在哪里流失？比较曝光到支付的各环节和入口表现。',
    '谁在复购，什么在卖？对比复购队列、车型和品类。',
    '新推荐排序值得验证吗？检查转化结果和退款护栏。',
    '退款变多是订单放量还是售后变差？按品类和退款类型核查。',
    '一次推荐增长分析如何展开？从漏斗定位走到实验与复查。',
    '下一步做什么、如何验收？将诊断证据整理为行动记录。'
  ];
  return `<section class="portfolio-hero"><div class="portfolio-eyebrow">MALL / INSIGHTS · 数据分析作品集</div>
    <h2>商城经营分析与增长决策工作台</h2>
    <p class="portfolio-capabilities">面向摩托装备商城运营与数据分析，回答增长来自哪里、交易在哪一步流失、策略效果如何验证。</p>
    <p class="portfolio-role">项目经历 2022.03–2024.12 · 交互演示使用 2022.10–2024.09 模拟数据</p>
    <div class="portfolio-entry-grid" role="group" aria-label="作品在线演示">
      <section class="portfolio-entry">
        <h3>Web 经营决策工作台</h3>
        <p>七个业务模块，覆盖经营监控、增长实验、异常诊断与经营行动。</p>
        <a class="btn hero-primary entry-action" href="${moduleHash(0)}" data-tab="0">进入 Web 工作台 <span aria-hidden="true">→</span></a>
      </section>
      <section class="portfolio-entry">
        <h3>Power BI 交互分析看板</h3>
        <p>六个主题报表，支持商品 ABC、交易漏斗、Cohort、RFM、多触点归因与经营诊断。</p>
        <a class="btn hero-primary entry-action" href="https://app.powerbi.com/view?r=eyJrIjoiZjQ4NTU1YzMtYjRmNC00MDAxLThiMTUtZTMwMDNkYWFlMmU2IiwidCI6IjE2ZGVlZGU4LTc5ZTktNGUzMy05OWU2LTlkOGQzOTQyZDc5NiIsImMiOjEwfQ%3D%3D&amp;pageName=d61f12aa1c3d199239d5" target="_blank" rel="noopener noreferrer">打开 Power BI 看板（新标签页） <span aria-hidden="true">↗</span></a>
      </section>
    </div>
    <p class="portfolio-disclaimer">两种交互演示均使用模拟数据。</p>
    <div class="hero-actions"><button class="btn" data-tab="5" data-case-year>查看推荐增长案例</button></div>
  </section>
  ${panel('项目概述与交付范围',`<div class="project-overview">
    <section><h3>业务背景</h3><p>面向摩托装备商城，为运营、类目操盘手、分析师提供一站式经营决策看板，定位流失、验证增长策略，支撑大促复盘与异常处置。</p></section>
    <section><h3>我的职责</h3><p>独立完成数据集仿真、指标体系设计、互斥转化漏斗建模、实验方案设计与复盘闭环，把经营问题量化，输出可落地、可验收的经营动作。</p></section>
    <section class="project-skills"><h3>业务建模能力</h3><ul class="skill-links">${[['指标体系构建',0],['互斥漏斗建模',1],['A/B 统计检验',3],['RFM 用户分群',2],['异常归因',4]].map(([label,i])=>`<li><a href="${moduleHash(i)}" data-tab="${i}">${label}<span aria-hidden="true">↗</span></a></li>`).join('')}</ul></section>
    <section class="project-pipeline"><h3>数据加工链路</h3><ol class="data-flow">${['原始日志','Pandas 清洗聚合','业务指标层','决策看板'].map((name,i)=>`<li><span class="pipeline-index" aria-hidden="true">0${i+1}</span><span>${name}</span></li>`).join('')}</ol></section>
    </div>`)}
  ${historicalResults()}
  ${panel('从看经营到做决策',`<div class="portfolio-stages">${[['看经营',0,3],['验证与诊断',3,5],['复盘与行动',5,7]].map(([label,start,end])=>`<section><h3>${label}</h3><ul>${pages.slice(start,end).map((name,index)=>{
    const i=start+index;
    return `<li><a class="module-card" href="${moduleHash(i)}" data-tab="${i}"><strong>${String(i+1).padStart(2,'0')} · ${name} <span class="module-arrow" aria-hidden="true">→</span></strong><span>${questions[i]}</span></a></li>`;
  }).join('')}</ul></section>`).join('')}</div>`)}
  ${methodHub(['rfm','kmeans','abc','attr','ab'],'以下为独立方法样本。')}`;
}
function overview(s) {
  const months=[...data.keys()];
  const monthly=months.map(m=>select([m]));
  const inRange=currentMonths();
  const last=inRange.at(-1);
  const endIndex=months.indexOf(last);
  const previous=months[endIndex-1];
  const current=monthly[endIndex];
  const prior=monthly[endIndex-1];
  const trend=plot(months.map(m=>m.slice(2)),[{name:'模拟月度 GMV',color:blue,values:monthly.map(m=>m.gmv)}],v=>(v/1e6).toFixed(1)+' 万',false,true);
  const delta=prior&&ratio(current.gmv-prior.gmv,prior.gmv);
  const refundChange=prior?.refundRate!=null&&current.refundRate!=null?current.refundRate-prior.refundRate:null;
  const entrySales=Array(meta.scenes.length).fill(0);
  for(const order of s.orders) entrySales[order[2]]+=order[6];
  const entry=entrySales.indexOf(Math.max(...entrySales));
  const factor=prior?salesBridge(prior,current).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]))[0]:null;
  const lead=panel('这个月发生了什么？',`<p><strong>${last}</strong> GMV ${money(current.gmv)}${prior?`，较 ${previous} ${biDelta(delta,pct(delta))}`:'，暂无上月样本'}。
    支付订单退款率 ${pct(current.refundRate)}${refundChange==null?'':`，较上月 ${biDelta(refundChange,pp(refundChange))}`}。</p>
    <p>${factor?`按完整自然月，GMV 变动中，${factor[0]}的拆解贡献最大（${money(factor[1])}）。`:''} ${s.gmv?`当前筛选内 GMV 最高入口为 <strong>${meta.scenes[entry]}</strong>，占 ${pct(ratio(entrySales[entry],s.gmv))}。`:'当前筛选无成交。'}</p>
    <div class="growth-switch"><button class="btn" data-tab="1">查入口与漏斗</button><button class="btn" data-tab="2">查复购、车型与品类</button><button class="btn" data-tab="4">查退款变化</button></div>`);
  const f=finance(s.orders);
  const amount=n=>n==null?'—':money(n);
  const groups=[
    ['流量规模',[card('商品曝光访问 PV',fmt(s.visits)),card('详情页访问 PV',fmt(s.clicks))]],
    ['交易转化',[card('支付订单',fmt(s.paid)),card('支付买家 UV',fmt(s.buyers)),card('商城整体成单率',pct(s.conversion))]],
    ['营收质量',[card('模拟 GMV',money(s.gmv)),card('实付净销售额',money(f.net)),card('客单价',amount(s.aov)),card('件单价',amount(ratio(s.gmv,f.units))),card('模拟净毛利率',pct(ratio(f.profit,f.net)))]],
    ['经营风险',[card('支付订单退款率',pct(s.refundRate)),card('退款成功订单',fmt(s.refunds))]]
  ];
  return panel('这段时间经营得怎么样',`<p class="growth-note">${selectedPeriod().join(' 至 ')}。当前期指标随日期筛选；月度趋势使用完整自然月并响应入口、车型和品类。</p>`+
    groups.map(([label,kpis])=>`<h3 class="kpi-group-label">${label}</h3><div class="cards snapshot-grid">${kpis.join('')}</div>`).join(''))+
    lead+simulatedSeasonSummary()+seasonChart()+panel('24 个月经营全景',trend+'<p class="growth-note">淡蓝底为淡季。此图固定展示完整区间。</p>')+
    panel((state.season==='full'?'经营年':'同季')+' 成交额变化来自哪里？',attribution(seasonPair(true)));
}
function funnel(s) {
  const directPaid=sum(s.orders,o=>o[12]||0);
  const directPlaced=directPaid+sum(s.unpaid,b=>b[3]===3?(b[6]||0):0);
  const directIntent=directPaid+sum(s.unpaid,b=>b[6]||0);
  const routes=[
    ['加入购物车',s.carts-directIntent,s.placed-directPlaced,s.paid-directPaid],
    ['立即购买',directIntent,directPlaced,directPaid]
  ];
  const pv=n=>'PV '+fmt(n);
  const rates=(n,base)=>`<div class="funnel-rates">
    <span class="rate-step">上一层转化率：<b>${pct(ratio(n,base))}</b>（${fmt(n)} ÷ ${fmt(base)}）</span>
    <span class="rate-total">占初始曝光：<b>${pct(ratio(n,s.visits))}</b>（${fmt(n)} ÷ ${fmt(s.visits)}）</span></div>`;
  const stage=(label,n,base)=>`<li><div class="funnel-shape" aria-hidden="true" style="--stage-width:${100*(ratio(n,s.visits)||0)}%"></div>
    <div class="funnel-label"><strong>${label}</strong><span>${pv(n)}</span></div>
    ${base==null?`<div class="funnel-rates"><span class="rate-total">漏斗起点 · 占初始曝光：${pct(ratio(n,s.visits))}</span></div>`:rates(n,base)}</li>`;
  const graphic=`<ol class="funnel-steps pyramid">
    ${stage('商品曝光',s.visits,null)}
    ${stage('进入商品详情页',s.clicks,s.visits)}
    ${stage('选择购买方式（两条路径合计）',s.carts,s.clicks)}
    <li class="purchase-branches">${routes.map(([label,n])=>`<div><strong>${label}</strong><span>${pv(n)} · 占两条路径 ${pct(ratio(n,s.carts))}</span>${rates(n,s.clicks)}</div>`).join('')}</li>
    <li class="growth-note">详情页未进入购买选择 · PV ${fmt(s.clicks-s.carts)} · 占详情页访问 ${pct(ratio(s.clicks-s.carts,s.clicks))}。模拟中按该访问的最深行为分类。</li>
    ${stage('提交订单',s.placed,s.carts)}
    ${stage('完成支付',s.paid,s.placed)}
  </ol>`;
  return `<div class="cards">${card('曝光到详情页转化率',pct(ratio(s.clicks,s.visits)),'每 100 次商品曝光访问，有多少次进入详情页')}${card('详情页到购买选择转化率',pct(ratio(s.carts,s.clicks)),'每 100 次详情页访问，有多少次加购或点击立即购买')}${card('提交订单后支付率',pct(ratio(s.paid,s.placed)),'每 100 笔提交订单，有多少笔完成支付')}</div>`+
    panel('从商品曝光到完成支付',`<p class="funnel-key"><strong>漏斗双口径说明</strong><span class="rate-step">上一层转化率：对比上游紧邻节点的转化比例</span><span class="rate-total">占初始曝光：对比漏斗起点（商品曝光）的全局占比</span></p>`+graphic+
    table(['路径','购买选择 PV','路径占比','提交订单（笔）','选择后下单率','支付订单（笔）','下单后支付率'],routes.map(([label,n,p,q])=>[label,fmt(n),pct(ratio(n,s.carts)),fmt(p),pct(ratio(p,n)),fmt(q),pct(ratio(q,p))]))+
    '<p class="growth-note">漏斗 PV 按访问内的阶段事件计数，同一次访问在每一步最多计一次，同一人多次访问可以重复计。两条路径互斥，购买选择在模拟样本中按约 7:3 分配。订单表以笔计，模拟中每次下单访问对应一笔订单。</p>')+
    panel('入口表现',table(['访问入口','曝光访问 PV','支付订单（笔）','成单率','GMV'],meta.scenes.map((name,i)=>{
      const dims=dimensions();
      if(dims[0]!=null&&dims[0]!==i)return null;
      const m=selectScope(currentMonths(),[i,dims[1],dims[2]]);
      return [name,fmt(m.visits),fmt(m.paid),pct(m.conversion),money(m.gmv)];
    }).filter(Boolean)));
}
function repurchase() {
  const pair=seasonPair();
  const cohorts=pair.map(s=>cohort(s,dimensions()));
  const series=cohorts.map((c,i)=>({name:pair[i].months[0]+' 至 '+pair[i].months[2]+' 首购买家',color:i?teal:blue,values:c.counts.map(n=>ratio(n,c.n))}));
  const i=Math.min(state.point,3);
  const [a,b]=series.map(s=>s.values[i]);
  const rows=spans.map((n,j)=>[n+' 日',...cohorts.map(c=>`${pct(ratio(c.counts[j],c.n))}（${fmt(c.counts[j])} / ${fmt(c.n)}）`)]);
  const windows=['1–7 日','8–30 日','31–60 日','61–90 日'];
  const additions=windows.map((_,j)=>cohorts.map(c=>ratio(c.counts[j]-(c.counts[j-1]||0),c.n)));
  const max=Math.max(0.01,...additions.flat().filter(Number.isFinite));
  const bars=`<h3>买家在什么时候回来？</h3><p class="growth-note">各区间首次复购人数占首购买家比例 · 上方蓝条为前期，下方绿条为后期。</p>
    <div class="repurchase-bars">${windows.map((label,j)=>`<div><strong>${label}</strong>${additions[j].map((v,k)=>`<div class="bar-row"><span>${k?'后期':'前期'} ${pct(v)}</span><div class="metric-track" aria-hidden="true"><i style="width:${100*(v||0)/max}%;background:${series[k].color}"></i></div></div>`).join('')}</div>`).join('')}</div>`;
  return panel('首购之后，有多少买家再次下单？',switches()+plot(spans.map(n=>n+' 日'),series,pct,true)+
    `<div class="growth-caption" role="status">${spans[i]} 日 · ${rows[i][1]} → ${rows[i][2]} · ${biDelta(a==null||b==null?null:b-a,pp(a==null||b==null?null:b-a))}</div>`+
    bars+table(['首购后','前期累计','后期累计','前期区间首次复购','后期区间首次复购'],rows.map((row,j)=>[
      ...row,...cohorts.map(c=>pct(ratio(c.counts[j]-(c.counts[j-1]||0),c.n)))
    ]))+
    '<p class="growth-note">淡季取 10–12 月，旺季取 4–6 月。四档均使用满 90 天的同一批用户。区间新增分别为 1–7、8–30、31–60、61–90 日内首次复购人数除以首购人数。入口、车型和品类只用于筛选首次购买，复购在全商城跟踪。</p>');
}
const repurchaseWatch = { minBuyers: 100, absoluteDropPercent: 2, relativeDropPercent: 20 };

function monthEnd(month) {
  const [year, number] = month.split('-').map(Number);
  return Date.UTC(year,number,0)/86400000;
}
function repurchaseAlert(current, baseline, matured) {
  if (!matured) return '整月未满 30 日';
  if (!baseline) return '暂无上年同月';
  if (Math.min(current.n,baseline.n)<repurchaseWatch.minBuyers) return '样本不足';
  const dropNumerator=baseline.rep*current.n-current.rep*baseline.n;
  return 100*dropNumerator>=repurchaseWatch.absoluteDropPercent*baseline.n*current.n
    && 100*dropNumerator>=repurchaseWatch.relativeDropPercent*baseline.rep*current.n
    ? '预警 · 建议下钻' : '未触发预警';
}
function rolling() {
  const dims=dimensions();
  const months=currentMonths();
  const asOf=monthEnd($('end').value);
  const byMonth=new Map([...data.keys()].map(m=>[m,{n:0,rep:0}]));
  for (const [u,o] of firstOrder) {
    const x=byMonth.get(o[1].slice(0,7));
    if (!x || asOf-day(o[1])<30 || !matches(o,2,dims)) continue;
    x.n++;
    if(userOrders.get(u).some(r=>{
      const gap=day(r[1])-day(o[1]);
      return gap>=1 && gap<=30;
    })) x.rep++;
  }
  const entries=months.map(month=>{
    const current=byMonth.get(month);
    const priorMonth=(Number(month.slice(0,4))-1)+month.slice(4);
    const baseline=byMonth.get(priorMonth);
    const mature=asOf-monthEnd(month)>=30;
    const status=repurchaseAlert(current,baseline,mature);
    const rate=ratio(current.rep,current.n);
    const priorRate=baseline?ratio(baseline.rep,baseline.n):null;
    return [month,fmt(current.n),fmt(current.rep),pct(rate),
      baseline?`${pct(priorRate)}（${fmt(baseline.rep)} / ${fmt(baseline.n)}）`:'—',
      mature&&rate!=null&&priorRate!=null?biDelta(rate-priorRate,pp(rate-priorRate)):'—',
      status.startsWith('预警')?`<strong class="warn">${status}</strong>`:status];
  });
  return panel('每月首购买家的 30 日复购',
    table(['首购月','已满 30 日买家 UV','复购买家 UV','30 日复购率','上年同月（复购 / 队列）','同比差','复购提示'],entries)+
    `<p class="growth-note">观察截止 ${new Date(asOf*86400000).toISOString().slice(0,10)}。以同一筛选口径对比上年同月，基线可取自当前日期筛选范围之外。整月成熟且两期各至少 ${repurchaseWatch.minBuyers} 位首购买家时，若同比下降至少 2 个百分点、相对降幅同时达到 20%，则提示下钻。未成熟月份只展示已满 30 日的部分队列。这是模拟经营预警规则，阈值可随实际业务调整。</p>`);
}
function dormant() {
  const dims=dimensions();
  const rows=[meta.seasons[0],meta.seasons[2]].map(s=>{
    const start=day(s.start+'-01');
    const prior=new Map(meta.history.filter(([,d])=>day(d)<start));
    for(const [month,x] of data) {
      if (month>=s.start) break;
      for(const o of x.orders) if(!prior.has(o[0])||prior.get(o[0])<o[1]) prior.set(o[0],o[1]);
    }
    const eligible=new Set([...prior].filter(([,d])=>start-day(d)>=90).map(([u])=>u));
    const buyerSet=new Set(select(s.months,dims).orders.map(o=>o[0]));
    const returned=[...buyerSet].filter(u=>eligible.has(u)).length;
    return [s.months[0]+' 至 '+s.months.at(-1),fmt(eligible.size),fmt(returned),pct(ratio(returned,eligible.size))];
  });
  return panel('长时间未买的买家，淡季有多少人回来？',table(['淡季','季初较久未买的买家 UV','淡季再次支付买家 UV','再购买率'],rows)+
    '<p class="growth-note">季初已有支付历史且连续 90 日未支付。分母锁定为全商城季初人群，入口、车型和品类筛选作用于回流订单。</p>');
}
function merchandise(s) {
  const [scene,car,cat]=dimensions();
  const months=currentMonths();
  const categories=meta.categories.map((name,i)=>[name,i]).filter(([,i])=>cat==null||cat===i);
  const cars=meta.cars.map((name,i)=>[name,i]).filter(([,i])=>car==null||car===i);
  const categoryRows=categories.map(([name,i])=>[name,selectScope(months,[scene,car,i])]).sort((a,b)=>b[1].gmv-a[1].gmv);
  const chart=`<div class="category-bars">${categoryRows.map(([name,m])=>`<div class="bar-row"><strong>${name}</strong><div class="metric-track" aria-hidden="true"><i style="width:${100*(ratio(m.gmv,s.gmv)||0)}%"></i></div><span>${pct(ratio(m.gmv,s.gmv))}</span></div>`).join('')}</div>`;
  const matrix=cars.map(([name,i])=>[name,categories.map(([,j])=>meta.assortment[i][j]?selectScope(months,[scene,i,j]):null)]);
  const max=Math.max(1,...matrix.flatMap(([,values])=>values.map(m=>m?.gmv||0)));
  const heat=matrix.map(([name,values])=>[name,...values.map(m=>m==null?'未覆盖':!m.visits?'无访问':!m.paid?'有访问，未成交':
    `<span class="matrix-value" style="--heat:${.08+.24*m.gmv/max}">${(m.gmv/1e6).toFixed(2)} 万</span>`)]);
  const detail=matrix.flatMap(([name,values])=>values.flatMap((m,j)=>m?.visits?[[name,categories[j][0],fmt(m.visits),pct(m.conversion),money(m.gmv)]]:[]));
  return panel('哪些商品品类贡献了成交额？','<p class="growth-note">电子设备包含行车记录仪、蓝牙耳机等。</p>'+chart+
    table(['品类','成交额','成交额占比','支付订单','退款率'],categoryRows.map(([name,m])=>[name,money(m.gmv),pct(ratio(m.gmv,s.gmv)),fmt(m.paid),pct(m.refundRate)])))+
    panel('不同车型都买哪些商品？','<p class="growth-note">色块越深，成交额越高。未覆盖表示模拟经营范围中没有这组记录。无访问表示有经营覆盖，但当前筛选没有访问记录。</p>'+
    table(['车型',...categories.map(([name])=>name)],heat)+
    `<details class="matrix-detail"><summary>查看有访问记录的组合明细</summary>${detail.length?table(['车型','品类','曝光访问 PV','成单率','成交额'],detail):'<p>当前筛选没有组合访问记录。</p>'}</details>`);

}
function buyerGoods(s) {
  const goods=state.goodsTab==='goods';
  const tabs=`<section class="panel analysis-views" aria-labelledby="analysis-view-title">
    <h2 id="analysis-view-title">分析视角</h2>
    <div class="analysis-view-options" role="group" aria-labelledby="analysis-view-title">
      <button type="button" data-goods-tab="users" aria-pressed="${!goods}"><strong>用户经营</strong><span>用户分层 · 生命周期 · 复购</span><small>识别值得留存、促复购或召回的人群</small></button>
      <button type="button" data-goods-tab="goods" aria-pressed="${goods}"><strong>商品分析</strong><span>商品动销 · 品类矩阵</span><small>识别值得重点运营的商品和品类</small></button>
    </div>
  </section>`;
  if(!goods)return tabs+panel('用户生命周期与运营建议','<p class="growth-note analysis-mobile-note">按用户分层识别留存、促复购和召回机会。</p>'+lifecycle(s.orders,s.orders))+repurchase()+rolling()+dormant()+methodHub(['rfm','kmeans'],'规则分层及聚类使用独立方法样本。');
  const buyerIds=new Set(s.orders.map(o=>o[0]));
  const [from,to]=selectedPeriod();
  const first=[...buyerIds].filter(u=>{
    const o=firstOrder.get(u);
    return o[1]>=from&&o[1]<=to&&matches(o,2,dimensions());
  }).length;
  const bySku=new Map();
  const byBuyer=new Map();
  for(const o of s.orders) {
    bySku.set(o[5],(bySku.get(o[5])||0)+o[6]);
    const b=byBuyer.get(o[0])||{count:0,amount:0,last:''};
    b.count++;
    b.amount+=o[6];
    if(o[1]>b.last) b.last=o[1];
    byBuyer.set(o[0],b);
  }
  const groups={A:[0,0],B:[0,0],C:[0,0]};
  let total=0;
  for(const v of [...bySku.values()].sort((a,b)=>b-a)) {
    total+=v;
    const k=total<=s.gmv*.7?'A':total<=s.gmv*.9?'B':'C';
    groups[k][0]++;
    groups[k][1]+=v;
  }
  const repeatBuyers=[...byBuyer.values()].filter(b=>b.count>=2);
  return tabs+`<p class="growth-note analysis-mobile-note">按商品动销与品类表现识别经营重点。</p><div class="cards">${card('支付买家 UV',fmt(s.buyers))}${card('首购买家占比',pct(ratio(first,s.buyers)),fmt(first)+' 名样本内首购买家')}${card('窗口内多次支付买家',fmt(repeatBuyers.length))}</div>`+
    merchandise(s)+panel('销售额 × 毛利率四象限',productQuadrants(s.orders))+
    panel('购买该品类的用户分层',`<label class="segment-picker"><strong>商品品类</strong><select id="segment-category" class="inputbox"><option value="">全部</option>${meta.categories.map((name,i)=>`<option value="${i}"${String(i)===state.segmentCategory?' selected':''}>${name}</option>`).join('')}</select></label>`+
      lifecycle(state.segmentCategory? s.orders.filter(o=>o[4]===Number(state.segmentCategory)):s.orders,s.orders))+panel('商品 ABC · 哪些商品贡献了成交额？',table(['贡献分组','成交商品规格数','成交额','成交额占比'],Object.entries(groups).map(([k,[n,v]])=>[abcNames[k],fmt(n),money(v),pct(ratio(v,s.gmv))])))+
    methodHub(['rfm','kmeans','abc'],'以下分层和聚类是独立方法样本。');
}
function attribution(pair,dims=dimensions()) {
  const [a,b]=pair.map(x=>select(x.months,dims));
  if(!a.visits||!b.visits||!a.paid||!b.paid)return '<p class="growth-note">选定维度的样本不足以完成增长拆解。</p>';
  const [[,visits],[,conversion],[,aov]]=salesBridge(a,b);
  return table(['依次比较的因素','模拟 GMV 变动'],[['曝光访问 PV',money(visits)],['成单率',money(conversion)],['客单价',money(aov)],['总变动',money(b.gmv-a.gmv)]])+
    '<p class="growth-note">按访问量、成单率、客单价依次替换。结果用于经营分解，因果判断需独立验证。</p>';
}
function comparisons() {
  return experimentPanel()+methodHub(['ab'],'可核验分流、检验与护栏的脚本实现。');
}
function afterSales(s) {
  const rows=meta.categories.map((name,i)=>{
    const orders=s.orders.filter(o=>o[4]===i);
    const m=stats(orders,[]);
    const split=[1,2,3].map(t=>sum(orders,o=>Number(o[7]===t)));
    return [name,fmt(m.paid),...split.map(fmt),pct(m.refundRate),fmt(m.shipped),pct(m.returnRate)];
  });
  return panel('售后分析 · 按品类',`<div class="cards">${card('退款成功订单',fmt(s.refunds))}${card('支付订单退款率',pct(s.refundRate))}${card('所选订单退货率',pct(s.returnRate))}</div>`+
    table(['品类','支付订单','未发货仅退款','发货后仅退款','退货退款','退款率','已发货订单','退货率'],rows)+
    '<p class="growth-note">退款率从已付款订单计算，退货率从已发货订单计算。上表为按付款月份统计这批订单的售后，另有按发货月份统计的退货表。模拟售后跟踪每笔订单支付后 30 天。</p>');
}
// 售后日期视角只改变归集日期，不改变订单售后状态或分母。
function aftersalesMonthRows(dateIndex) {
  const groups=new Map(),dims=dimensions();
  for(const month of data.values()) for(const o of month.orders) {
    if(!o[dateIndex]||!matches(o,2,dims))continue;
    const key=o[dateIndex].slice(0,7);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(o);
  }
  return groups;
}
function shippingCohortRows() {
  const groups=aftersalesMonthRows(8);
  const metrics=m=>{
    const orders=groups.get(m)||[],shipped=orders.length;
    const shippedOnly=sum(orders,o=>Number(o[7]===2)),returns=sum(orders,o=>Number(o[7]===3));
    return {shipped,shippedOnly,returns,refundRate:ratio(shippedOnly+returns,shipped),returnRate:ratio(returns,shipped)};
  };
  return currentMonths().map(month=>{
    const current=metrics(month),dt=new Date(month+'-01T00:00:00Z');
    const previousMonth=new Date(Date.UTC(dt.getUTCFullYear(),dt.getUTCMonth()-1,1)).toISOString().slice(0,7);
    const previousYear=String(dt.getUTCFullYear()-1)+month.slice(4);
    const change=key=>{
      const baseline=metrics(key);
      return current.returnRate==null||baseline.returnRate==null?null:current.returnRate-baseline.returnRate;
    };
    return {month,...current,mom:change(previousMonth),yoy:change(previousYear)};
  });
}
function shippingCohort() {
  const rows=shippingCohortRows().map(r=>[r.month,fmt(r.shipped),fmt(r.shippedOnly),fmt(r.returns),pct(r.refundRate),pct(r.returnRate),diagnosticBadge(r.mom,'refund',true),diagnosticBadge(r.yoy,'refund',true)]);
  return table(['发货月份','已发货订单数','发货后仅退款','退货退款','发货队列退款率','退货率','退货率环比（百分点）','退货率同比（百分点）'],rows)+
    '<div class="aftersales-definition"><p><strong>同一批发货订单：</strong>发货队列退款率 =（发货后仅退款订单数 + 退货退款订单数）÷ 已发货订单数；退货率 = 退货退款订单数 ÷ 已发货订单数。未发货仅退款不属于发货队列。</p><p>环比对比上个发货月，同比对比上年同一发货月；沿用相同渠道、品类与车型筛选，基线可在所选展示月份之外。任一期无发货订单则不计算变化。</p><p>按发货日期归集这批订单后续的售后成功状态，并非退款完成当月的退款率。模拟售后观察范围为支付后 30 天，不是发货后 30 天；不据此宣称队列已满统一的发货后观察窗。订单来源限于 2022.10–2024.09 支付样本，未包含区间前支付订单。</p></div>';
}
function refundCalendar() {
  const groups=aftersalesMonthRows(9);
  return table(['退款完成月份','未发货仅退款','发货后仅退款','退货退款','完成退款总笔数'],currentMonths().map(m=>{
    const orders=groups.get(m)||[],counts=[1,2,3].map(t=>sum(orders,o=>Number(o[7]===t)));
    return [m,...counts.map(fmt),fmt(sum(counts,n=>n))];
  }))+'<p class="growth-note">按退款完成日期统计成功退款事件，含前月支付、本月完成退款的订单；不以本月支付或本月发货订单作分母，因此本表只展示笔数。仅包含案例支付样本，不包含样本区间前的订单。</p>';
}
// 核验明细属于退款诊断的证据层：保留日期边界提示，三份明细独立折叠。
function aftersalesEvidence(s,c) {
  return `<section class="aftersales-workspace" aria-label="补充核验明细"><h3>补充核验明细 · 事件月份与订单队列</h3><p class="growth-note">当前诊断月份为 ${c.m}；下列明细沿用全局日期筛选 ${selectedPeriod()[0]} 至 ${selectedPeriod()[1]} 及维度筛选。明细可能涵盖多个月，不是上方单月的直接加总。退款完成月与发货月明细按所选月份展示完整自然月；支付队列明细仍按所选支付日段筛选。可同时展开多份明细对照。</p>
    <div class="aftersales-basis"><strong>三种归集日期不同，不能混用数量与分母</strong><p>例如：同一笔订单 6 月发货、7 月完成退货退款。在“退款完成月份”表计入 7 月退款笔数；在“发货月份队列”表计入 6 月已发货订单及其后续退货退款；在“支付订单队列”表按原支付日期归集。三张表可能重复观察同一订单，数量不能相加，也不能用 7 月退款笔数直接除以 7 月发货订单数。</p></div>
    <details class="aftersales-detail aftersales-payment"><summary>支付订单队列 · 核对退款类型与品类结构</summary><div class="aftersales-detail-body"><p class="growth-note">回答：所选支付日期内的这批订单，后来发生了哪些退款？支付订单退款率的分母为同批全部支付订单，与发货队列分母不同。</p>${afterSales(s)}</div></details>
    <details class="aftersales-detail"><summary>退款发生情况 · 按退款完成月份</summary><div class="aftersales-detail-body"><p class="growth-note">回答：这个月实际完成了多少笔退款？</p>${refundCalendar()}</div></details>
    <details class="aftersales-detail"><summary>发货订单售后表现 · 按发货月份队列</summary><div class="aftersales-detail-body"><p class="growth-note">回答：这个月发货的这批订单，后来有多少发生退款或退货？</p>${shippingCohort()}</div></details></section>`;
}
function anomalies(s) {
  const monthly=refundComparisons('month'),yearly=refundComparisons('year');
  const changes=state.diagnosticBasis==='year'?yearly:monthly;
  const c=changes.find(x=>x.m===state.refundMonth)||changes.at(-1);
  if(!c)return panel('经营异常诊断','当前日期范围没有数据。');
  const rows=monthly.map((m,i)=>{
    const y=yearly[i];
    const gm=x=>x.available?ratio(x.b.gmv-x.a.gmv,x.a.gmv):null;
    const clues=[gm(m)!=null&&gm(m)<-.1?'GMV 环比跌幅超 10%':'',m.delta>=.015?'退款率环比升 ≥1.50 个百分点':''].filter(Boolean);
    return [m.m,money(m.b.gmv),diagnosticBadge(gm(m)),diagnosticBadge(gm(y)),pct(m.b.refundRate),diagnosticBadge(m.delta,'refund',true),diagnosticBadge(y.delta,'refund',true),
      clues.join('；')||'未触发演示阈值',`<button class="linkbtn" data-refund-month="${m.m}">查看诊断</button>`];
  });
  return diagnosticOverview(monthly,yearly)+
    panel('月份信号清单 · 环比与同比并看',table(['月份','支付 GMV','GMV 环比','GMV 同比','退款率','退款率环比（百分点）','退款率同比（百分点）','排查线索','下一步'],rows)+
      '<p class="growth-note">绿色表示改善（GMV 上升、退款率下降），红色表示承压（GMV 下降、退款率上升）；箭头表示数值方向，灰色表示持平或无法比较。环比 GMV 下跌超过 10%、退款率上升至少 1.50 个百分点为既有演示排查阈值，不是已确认的业务故障。同比作为背景核验，不套用新的告警阈值。— 表示基线缺失或分母为 0。</p>')+
    gmvDiagnosis(c,monthly,yearly)+refundWorkspace(changes,true,aftersalesEvidence(s,c));
}
function touchAttribution(pair) {
  const periods=pair.map(touchAttributionTotals);
  const graphic=`<div class="touch-chart">${meta.scenes.map((name,i)=>`<div><strong>${name}</strong>${periods.map((p,j)=>{
    const share=ratio(p.last[i],p.total);
    return `<div class="bar-row"><span>${j?'后期':'前期'} ${pct(share)}</span><div class="metric-track" aria-hidden="true"><i style="width:${(share||0)*100}%;background:${j?teal:blue}"></i></div></div>`;
  }).join('')}</div>`).join('')}</div>`;
  const paired=values=>`<span class="attribution-pair"><span><small>前期</small>${values[0]}</span><strong><small>后期</small>${values[1]}</strong></span>`;
  const unknown=periods.some(p=>p.unassignedLast||p.unassignedLinear);
  const attributionRows=meta.scenes.map((name,i)=>[
    name,...['exposures','clicks'].map(key=>paired(periods.map(p=>fmt(p.rows[i][key])))),
    paired(periods.map(p=>money(p.last[i]))),paired(periods.map(p=>money(p.shared[i])))
  ]);
  if(unknown)attributionRows.push(['未归因（缺失或无效触点）','—','—',paired(periods.map(p=>money(p.unassignedLast))),paired(periods.map(p=>money(p.unassignedLinear)))]);
  const audit=periods.map((p,i)=>({label:i?'后期':'前期',p,lastTotal:sum(p.last,x=>x)+p.unassignedLast,linearTotal:sum(p.shared,x=>x)+p.unassignedLinear}));
  return panel('末次触点归因：各入口成交额贡献占比',`<div class="attribution-readout"><p>蓝色代表前期，绿色代表后期。按照订单支付前最后一个有效访问入口归属全部成交 GMV，横条展示各入口的成交额贡献占比。</p><p class="growth-note">${pair.map(p=>p.months[0]+' 至 '+p.months.at(-1)).join(' 对比 ')}。固定使用全车型、全品类和全入口，按本页周期切换；不受其他模块全局筛选影响。</p>`+graphic+
    `<h3>两种归因方法 · 同一批支付订单，分别核算</h3>`+
    table(['访问入口','商品展示次数<br>前期 → 后期','详情页 PV<br>前期 → 后期','末次触点归因 GMV<br>前期 → 后期','线性归因 GMV<br>前期 → 后期'],attributionRows)+
    `<div class="attribution-definitions"><section><h3>末次触点归因 · Last-touch</h3><p>订单全部 GMV 归属支付前最后一个有效触点，用于分析最终成交入口。本模型直接读取订单的最终入口字段 scene，正常数据与 touch_path 的最后一项一致。</p></section><section><h3>线性归因 · Linear</h3><p>订单 GMV 按路径内的触点出现次数平均分配，用于分析各入口在购买路径中的参与贡献。重复出现的同一入口保留多次，既有算法不去重。</p></section></div>
    <details class="attribution-rules"><summary>查看有效触点、归因窗口与金额尾差规则</summary><ul><li>有效触点为订单 touch_path 中指向现有 6 个商城入口的索引；路径按发生先后排列，最后一项为最终入口。</li><li>归因边界是单笔订单内已生成的支付前路径。数据没有逐触点时间戳、跨会话标识，不能核验或宣称 7 天 / 30 天回溯窗口；统计期按订单支付日期归集，前后期使用同一规则。</li><li>全部金额用整数分计算：先每触点分配 floor(GMV ÷ 触点数)，余下的分按路径从前向后逐个补 1 分。例如 ¥1,000 / 3 个触点为 ¥333.34、¥333.33、¥333.33，逐单金额守恒。</li><li>现有样本没有空路径。遇到缺失 / 无效路径时不猜测线性贡献，单列“未归因”；最终入口无效时同样单列。若最终入口和路径末项不一致，保留既有计算并报告不一致笔数，需先修复源数据再解释。</li></ul></details>
    <section class="attribution-audit"><h3>归因金额核验</h3>${audit.map(({label,p,lastTotal,linearTotal})=>`<p><strong>${label}支付 GMV ${money(p.total)}</strong> · 末次归因合计 ${money(lastTotal)} · 线性归因合计 ${money(linearTotal)} · ${lastTotal===p.total&&linearTotal===p.total?'金额一致':'金额不一致，暂停解读'}${p.missingPaths||p.pathMismatch?`；缺失/无效路径 ${fmt(p.missingPaths)} 笔，入口不一致 ${fmt(p.pathMismatch)} 笔`:''}${p.unassignedLast||p.unassignedLinear?'（合计包含未归因金额；已知入口之和未覆盖全部 GMV）':''}</p>`).join('')}<p class="growth-note">两种归因结果分别汇总，不能相加。线性归因不代表各入口创造了相同增量价值，末次归因也不代表最终入口独立创造了全部成交。此处为模拟订单归因；历史成果中的 18% → 35% 是完整经营年推荐成交额月占比均值。</p></section></div>`);
}
function casePage() {
  const dims=[null,null,null];
  const pair=seasonPair(true);
  const rows=pair.map(s=>{
    const m=select(s.months,dims);
    const r=select(s.months,[0,null,null]);
    const monthShares=s.months.map(x=>{
      const total=select([x],dims).gmv;
      return ratio(select([x],[0,null,null]).gmv,total);
    }).filter(x=>x!=null);
    return [s.months[0]+' 至 '+s.months.at(-1),money(m.gmv),money(r.gmv),money(m.gmv-r.gmv),pct(r.conversion),pct(ratio(sum(monthShares,x=>x),monthShares.length)),pct(ratio(r.gmv,m.gmv))];
  });
  return caseReview()+panel('推荐增长复盘 · 从点击后流失到策略验证','<ol><li>先看推荐入口访问到支付的落差。 <button class="linkbtn" data-tab="1">查交易漏斗</button></li><li>将车型适配不足作为待验证假设，检查不同车型与品类的访问和成单。 <button class="linkbtn" data-tab="2">查车型与品类</button></li><li>用用户级对照样本演示新排序的转化和退款护栏。 <button class="linkbtn" data-tab="3">查实验结果</button></li><li>上线后同步观察售后及 30／90 日复购。 <button class="linkbtn" data-tab="4">查退款变化</button></li></ol>')+panel('推荐场景成交贡献 · 模拟案例',switches(true)+table(['周期','整体 GMV','推荐流 GMV','其他场景 GMV','推荐流成单率','推荐 GMV 月占比均值','周期 GMV 占比'],rows)+
    '<p class="growth-note">按模拟订单入口归集。比较前先查流量占比，再看推荐流成单率和商品贡献。对照实验另行验证策略效果。</p>')+
    touchAttribution(pair)+methodHub(['attr'],'以下为独立归因样本。');
}
const recordFields=['evidence','action','kpi','benefit','owner','due'];
const defaultRecordDraft={};
const experimentRecordDraft={};
const gmvRecordDrafts=new Map();
const isExperimentRecord=()=>state.signal?.source==='04 · 策略实验';
function currentRecordDraft() {
  if(isExperimentRecord())return experimentRecordDraft;
  if(state.signal?.gmvContext) {
    const key=JSON.stringify([state.signal.period,state.signal.scope,state.signal.gmvContext.comparisonBasis,state.signal.gmvContext.afterPeriod]);
    if(!gmvRecordDrafts.has(key))gmvRecordDrafts.set(key,{});
    return gmvRecordDrafts.get(key);
  }
  return defaultRecordDraft;
}
function decision() {
  const signal=state.signal?.evidence||'从经营异常诊断选择一个月，或记录主动分析。';
  return actionLedger()+panel('从经营证据到复查计划',`<div class="bi-decision"><p><strong>来源：${escapeHtml(state.signal?.source||'主动分析')}</strong></p><p>${escapeHtml(signal)}</p><p class="growth-note">证据归属：${state.signal?.period||state.signal?.source||'主动分析'}。请填写落地动作、验收指标和预期收益。</p><label>补充证据与待验证判断<textarea id="record-evidence" class="inputbox" rows="3"></textarea></label><label>后续动作<textarea id="record-action" class="inputbox" rows="3"></textarea></label><label>复查指标与标准<input id="record-kpi" class="inputbox" placeholder="${state.signal?.gmvContext?'例如核查下降环节的转化率，并监控支付 GMV 与退款率':'例如退款率回到同品类基准以内'}"></label><label>预期收益<input id="record-benefit" class="inputbox" placeholder="${state.signal?.gmvContext?'收益待验证，不直接以因素拆解金额代替':'例如减少约 20 笔退款，待复查验证'}"></label><div class="record-responsibility"><label>负责人<input id="record-owner" class="inputbox" placeholder="团队或角色"></label><label>复查日期<input id="record-due" class="inputbox" type="date"></label></div>${isExperimentRecord()?'<p class="growth-note">离线实验无实际投放日期，计划归入实验台账。</p>':'<label><input type="checkbox" id="record-mark"> 在经营趋势图标记这条行动</label>'}<button class="btn" id="save-action">加入行动台账</button> <button class="btn" id="copy-decision">生成决策记录</button> <button class="btn" id="copy-output" hidden>复制记录</button><p id="record-error" role="status"></p><pre id="record-output" style="white-space:pre-wrap" aria-live="polite"></pre></div>`);
}
function update() {
  closeMetricHelp();
  const names=['项目介绍',...pages];
  const tabs=[-1,...pages.map((_,i)=>i)];
  $('nav').innerHTML=tabs.map((i,j)=>`<button data-tab="${i}" class="${i===state.tab?'active':''}" ${i===state.tab?'aria-current="page"':''}>${i<0?'⌂':String(i+1).padStart(2,'0')} · ${names[j]}</button>`).join('');
  $('title').textContent=names[state.tab+1];
  $('content').closest('main').id=moduleHash(state.tab).slice(1);
  $('subtitle').textContent='24 个月模拟经营案例 · 2022.10–2024.09';
  const scoped=[0,1,2,4].includes(state.tab);
  $('start').closest('.filters').hidden=!scoped;
  const s=scoped?selectScope():null;
  $('filter-info').textContent=scoped&&state.campaign?selectedPeriod().join(' 至 ')+'（未支付 PV 按月拆估）':'';
  $('content').innerHTML=state.tab<0?home():[overview,funnel,buyerGoods,comparisons,anomalies,casePage,decision][state.tab](s);
  const recordDraft=currentRecordDraft();
  if(state.tab===6) for(const key of recordFields) {
    const field=$('record-'+key);
    field.value=recordDraft[key]||'';
    field.oninput=()=>{recordDraft[key]=field.value;};
  }
  biFormatTables($('content'));
  biObservePlots($('content'));
}
function activate(target) {
  const d=target.dataset;
  const previousTab=state.tab;
  if(d.tab!==undefined) {
    state.tab=Number(d.tab);state.point=0;
    if(d.caseYear!==undefined) state.season='full';
    if(state.tab<0) {
      for(const id of ['car','cat','scene']) $(id).value='';
      state.season='warm';state.metric='gmv';
    }
  }
  else if(d.copyMethod!==undefined) {copyMethodCode(target);return;}
  else if(d.goodsTab) {state.goodsTab=d.goodsTab;state.point=0;}
  else if(d.actionSource!==undefined) {
    const record=actions[Number(d.actionSource)];
    if(!record)return;
    state.tab={'04':3,'05':4,'06':5}[record.source.slice(0,2)]??6;
    if(state.tab===4&&record.scope&&data.has(record.month)) {
      const months=[...data.keys()];
      const diagnosticContext=record.gmvContext||record.refundContext;
      const savedPeriod=diagnosticContext?.scopePeriod;
      $('start').value=diagnosticContext?.displayMonths?.[0]||(savedPeriod?savedPeriod[0].slice(0,7):months[Math.max(0,months.indexOf(record.month)-1)]);
      $('end').value=diagnosticContext?.displayMonths?.[1]||(savedPeriod?savedPeriod[1].slice(0,7):record.month);
      ['scene','car','cat'].forEach((id,i)=>{$(id).value=record.scope[i];});
      state.campaign=null;
      state.refundMonth=record.month;
      state.diagnosticBasis=diagnosticContext?.comparisonBasis||'month';
      history.pushState(null,'',moduleHash(state.tab));
      $('end').dispatchEvent(new Event('change'));
      if(savedPeriod) {state.campaign=savedPeriod;update();}
      document.querySelector(record.gmvContext?'.gmv-conclusion':'.refund-conclusion')?.scrollIntoView({block:'center'});
      return;
    }
  }
  else if(d.caseAction!==undefined) {
    state.signal={source:'06 · 推荐复盘',evidence:'车型适配推荐：转化上升后，继续核验退款、净毛利与投入产出。'};
    state.tab=6;
  }
  else if(d.experimentAction!==undefined) {
    const {draft,...signal}=experimentHandoff();
    state.signal=signal;
    for(const [key,value] of Object.entries(draft)) {
      if(!(key in experimentRecordDraft))experimentRecordDraft[key]=value;
    }
    state.tab=6;
  }
  else if(d.season) {state.season=d.season;state.point=0;}
  else if(d.metric) state.metric=d.metric;
  else if(d.point!==undefined) state.point=Number(d.point);
  else if(d.diagnosticBasis) {state.diagnosticBasis=d.diagnosticBasis;}
  else if(d.refundMonth) {state.refundMonth=d.refundMonth;state.tab=4;}
  else if(d.gmvSignal) {
    const handoff=gmvHandoff(d.gmvSignal);
    if(!handoff)return;
    state.signal=handoff;state.tab=6;
  }
  else if(d.signal) {
    const handoff=refundHandoff(d.signal,d.refundFacet,d.refundIndex);
    if(!handoff)return;
    state.signal=handoff;
    state.tab=6;
  }
  else if(target.id==='open-method-drawer') {
    const drawer=$('method-drawer');
    drawer.querySelector('pre').textContent=METHOD_LIBRARY.attr.snippet;
    drawer.showModal();
    return;
  }
  else if(target.id==='copy-decision'||target.id==='save-action') {
    const recordDraft=currentRecordDraft();
    if(!recordDraft.action?.trim()||!recordDraft.kpi?.trim()) {
      $('record-error').textContent='请填写后续动作与复查标准。';
      $('record-output').textContent='';
      $('copy-output').hidden=true;
      return;
    }
    $('record-error').textContent='';
    if(target.id==='save-action') {
      actions.unshift({action:recordDraft.action,kpi:recordDraft.kpi,owner:recordDraft.owner||'待分配',due:recordDraft.due||'待定',
        source:state.signal?.source||'主动分析',evidence:[state.signal?.evidence,recordDraft.evidence].filter(Boolean).join(' · '),benefit:recordDraft.benefit,scope:state.signal?.scope,month:isExperimentRecord()?null:state.signal?.period||$('end').value,
        ...(state.signal?.refundContext?{refundContext:state.signal.refundContext}:{}),
        ...(state.signal?.gmvContext?{gmvContext:state.signal.gmvContext}:{}),
        mark:Boolean($('record-mark')?.checked),status:actionStates[0]});
      saveActions();
      update();
      return;
    }
    $('record-output').textContent=['经营决策记录 · 模拟案例',
      `证据期间 ${isExperimentRecord()?'独立离线模拟样本':state.signal?.period||$('start').value+' 至 '+$('end').value}`,
      `观察 ${state.signal?.evidence||'主动分析'} ${recordDraft.evidence||''}`,
      `动作 ${recordDraft.action}`,`复查标准 ${recordDraft.kpi}`,`预期收益 ${recordDraft.benefit||'待量化'}`,
      `负责人 ${recordDraft.owner||'待分配'} · 复查日期 ${recordDraft.due||'待定'}`].join('\n');
    $('copy-output').hidden=false;
    return;
  } else if(target.id==='copy-output') {
    if(navigator.clipboard) navigator.clipboard.writeText($('record-output').textContent)
      .then(()=>{target.textContent='已复制';})
      .catch(()=>{target.textContent='请选中文字复制';});
    else target.textContent='请选中文字复制';
    return;
  } else return;
  if((state.tab!==previousTab||d.tab!==undefined)&&location.hash!==moduleHash(state.tab)) {
    history.pushState(null,'',moduleHash(state.tab));
  }
  update();
  if(d.tab!==undefined)focusModule();
  if(d.diagnosticBasis)document.querySelector(`[data-diagnostic-basis="${d.diagnosticBasis}"]`)?.focus({preventScroll:true});
  if(d.refundMonth)$('refund-month')?.scrollIntoView({block:'start',behavior:'smooth'});
  if(d.goodsTab)document.querySelector('.analysis-view-options [aria-pressed="true"]').focus({preventScroll:true});
  if(d.experimentAction!==undefined||d.gmvSignal||d.signal) $('record-action').focus();
  if(target.matches('button')&&(d.point!==undefined||d.metric||d.season)) {
    const key=d.point!==undefined?'point':d.metric?'metric':'season';
    document.querySelector(`button[data-${key}="${d[key]}"]`)?.focus({preventScroll:true});
  }
}
function focusModule() {
  const title=$('title');
  title.tabIndex=-1;
  title.focus({preventScroll:true});
  title.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});
}
function fillOptions(id,values,all=false) {
  $(id).replaceChildren(...(all?[new Option('全部','')]:[]),...values.map((x,i)=>new Option(x,all?i:x)));
}
async function get(url) {
  const response=await fetch(url);
  if(!response.ok)throw Error('数据请求失败');
  return response.json();
}
async function init() {
  $('content').textContent='正在加载模拟经营明细…';
  const payload=await get('mall-data.json');
  meta=payload.metadata;
  const months=meta.seasons.flatMap(s=>s.months);
  data=new Map(months.map(month=>[month,payload.months[month]]));
  userOrders=new Map();
  firstOrder=new Map(meta.history.map(([u,d])=>[u,[u,d,-1,-1,-1]]));
  for(const x of data.values()) for(const o of x.orders) {
    const orders=userOrders.get(o[0])||[];
    orders.push(o);
    userOrders.set(o[0],orders);
    if(!firstOrder.has(o[0])||o[1]<firstOrder.get(o[0])[1])firstOrder.set(o[0],o);
  }
  fillOptions('start',months);fillOptions('end',months);
  fillOptions('car',meta.cars,true);fillOptions('cat',meta.categories,true);fillOptions('scene',meta.scenes,true);
  $('end').value=months.at(-1);
  const syncDates=biDateControls(months,period=>{state.campaign=period;update();});
  closeMetricHelp=biMetricHelp();
  for(const id of ['start','end','car','cat','scene']) $(id).addEventListener('change',()=>{
    if(id==='start'||id==='end') state.campaign=null;
    syncDates(id);
    update();
  });
  $('reset').onclick=()=>{
    $('start').value=months[0];$('end').value=months.at(-1);
    for(const id of ['car','cat','scene'])$(id).value='';
    state.campaign=null;
    syncDates();
    update();
  };
  document.addEventListener('change',event=>{
    const target=event.target;
    if(target.id==='refund-month') {state.refundMonth=target.value;update();$('refund-month').focus({preventScroll:true});}
    if(target.id==='segment-category') {state.segmentCategory=target.value;update();$('segment-category').focus();}
    if(target.dataset.experimentSlice) {
      const key=target.dataset.experimentSlice;
      experimentScope[key]=target.value;
      update();
      document.querySelector(`[data-experiment-slice="${key}"]`).focus({preventScroll:true});
    }
    if(target.dataset.ledgerFilter) {
      ledgerFilters[target.dataset.ledgerFilter]=target.value;
      update();
      document.querySelector(`[data-ledger-filter="${target.dataset.ledgerFilter}"]`).focus();
    }
    if(target.dataset.actionStatus!==undefined) {
      actions[Number(target.dataset.actionStatus)].status=target.value;
      saveActions();
      if(ledgerFilters.status)update();
    }
  });
  document.addEventListener('pointerover',event=>{
    const target=event.target.closest('rect[data-point]');
    if(!target || event.pointerType==='touch' || Number(target.dataset.point)===state.point) return;
    state.point=Number(target.dataset.point);
    const temp=document.createElement('div');
    temp.innerHTML=state.tab===2?repurchase():seasonChart();
    const source=temp.querySelector('.growth-caption');
    const destination=$('content').querySelector('.growth-caption');
    if(source&&destination)destination.innerHTML=source.innerHTML;
    $('content').querySelectorAll('button[data-point]').forEach(button=>{
      button.setAttribute('aria-pressed',String(Number(button.dataset.point)===state.point));
    });
  });
  document.addEventListener('click',event=>{
    const target=event.target.closest('button,a[data-tab],[data-point]');
    if(!target)return;
    if(target.matches('a[data-tab]')) {
      if(event.button||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
      event.preventDefault();
    }
    activate(target);
  });
  window.addEventListener('hashchange',()=>{
    state.tab=moduleFromHash();
    state.point=0;
    update();
    focusModule();
  });
  state.tab=moduleFromHash();
  update();
  if(state.tab>=0)focusModule();
}
init().catch(()=>{$('content').textContent='模拟数据加载失败，请刷新页面后重试。';});
