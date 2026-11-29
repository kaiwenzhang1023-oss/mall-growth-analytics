'use strict';

// 支付明细按日筛选。未支付访问只有月汇总，按日等比例拆分并用累计取整守恒。
function selectedPeriod() {
  return state.campaign || [$('start').value+'-01', new Date(monthEnd($('end').value)*86400000).toISOString().slice(0,10)];
}
function selectScope(months=currentMonths(),dims=dimensions()) {
  if(!state.campaign) return select(months,dims);
  const [start,end]=state.campaign;
  const orders=[],unpaid=[];
  for(const key of months) {
    const source=data.get(key);
    const first=day(key+'-01'),last=monthEnd(key),days=last-first+1;
    const lo=Math.max(0,day(start)-first),hi=Math.min(days,day(end)-first+1);
    if(lo>=hi) continue;
    orders.push(...source.orders.filter(o=>o[1]>=start&&o[1]<=end&&matches(o,2,dims)));
    for(const bucket of source.unpaid) {
      if(!matches(bucket,0,dims))continue;
      const part=n=>Math.floor(n*hi/days)-Math.floor(n*lo/days);
      const direct=bucket[6]||0;
      unpaid.push([...bucket.slice(0,4),part(bucket[4]-direct)+part(direct),part(bucket[5]),part(direct)]);
    }
  }
  return {orders,unpaid,...stats(orders,unpaid)};
}

// 模拟财务字段随订单确定。全额退款；退回商品恢复成本，其余发货退款保留成本。
function orderEconomics(o) {
  const units=1+(o[5]%5===0?1:0);
  // SKU 的模拟供货条件固定，避免同一品类所有商品落在一条毛利带。
  const skuCostOffset=(((Math.imul(o[5]+1,2654435761)>>>0)%101)/100-.5)*.24;
  const cost=Math.round(o[6]*([.64,.71,.57,.69,.76,.82,.62][o[4]]+skuCostOffset));
  const net=o[7]?0:o[6];
  return {units,net,profit:net-(o[7]===1||o[7]===3?0:cost)};
}
function finance(orders) {
  return orders.reduce((a,o)=>{
    const x=orderEconomics(o);
    return {units:a.units+x.units,net:a.net+x.net,profit:a.profit+x.profit};
  },{units:0,net:0,profit:0});
}
function lifecycle(orders,scopeOrders) {
  const end=day(selectedPeriod()[1]), buyers=new Map();
  for(const o of orders) buyers.set(o[0],(buyers.get(o[0])||0)+o[6]);
  const segments=[
    ['核心客（SVIP）','新品优先购与专享券'],
    ['高潜新客','首购后 14 日发配件搭配券'],
    ['流失预警客','低频短信召回并保留对照组'],
    ['其他活跃客','按购买品类推送相关商品']
  ].map(([name,action])=>({name,action,n:0,gmv:0}));
  const historical=new Map();
  for(const o of scopeOrders) {
    const u=historical.get(o[0])||{n:0,gmv:0,last:0};
    u.n++;u.gmv+=o[6];u.last=Math.max(u.last,day(o[1]));historical.set(o[0],u);
  }
  for(const [id,gmv] of buyers) {
    const u=historical.get(id);
    const idx=end-u.last>=60?2:u.n>=3&&u.gmv>=100000?0:end-day(firstOrder.get(id)[1])<=30?1:3;
    segments[idx].n++;segments[idx].gmv+=gmv;
  }
  const total=sum(segments,x=>x.gmv);
  return table(['人群','买家 UV','人数占比','成交额贡献','建议动作'],segments.map(x=>[x.name,fmt(x.n),pct(ratio(x.n,buyers.size)),pct(ratio(x.gmv,total)),x.action]))+
    '<p class="growth-note">按筛选期末评估。优先识别距上次支付 ≥60 天的买家，其次识别期内 ≥3 单且支付 ≥¥1,000 的核心客，再识别样本首购距今 ≤30 天的新客。金额为支付 GMV。</p>';
}
function productQuadrants(orders) {
  const bySku=new Map();
  for(const o of orders) {
    const item=bySku.get(o[5])||{gmv:0,profit:0,net:0};
    const x=orderEconomics(o);
    item.gmv+=o[6];
    item.profit+=x.profit;
    item.net+=x.net;
    bySku.set(o[5],item);
  }
  const items=[...bySku].filter(([,v])=>v.net>0).map(([id,v])=>({id,...v,margin:v.profit/v.net}));
  if(!items.length)return '<div class="product-quadrants"><p role="status">当前筛选没有实付净销售额大于 0 的 SKU，请调整日期或筛选条件。</p></div>';

  const [from,to]=selectedPeriod();
  const selectedDays=day(to)-day(from)+1;
  const monthlyTarget=750000;
  const gmvTarget=monthlyTarget*selectedDays/30.4375;
  const marginTarget=.35;
  const groups=[
    {name:'明星爆品',short:'明星爆品',color:'#315d8a',items:[]},
    {name:'高销售低毛利品',short:'高销低毛利',color:'#b77932',items:[]},
    {name:'高毛利潜力品',short:'高毛利潜力',color:'#087767',items:[]},
    {name:'低销售低毛利待评估商品',short:'低销低毛利',color:'#7b8795',items:[]}
  ];
  for(const item of items) {
    const index=(item.gmv<gmvTarget?2:0)+(item.margin<marginTarget?1:0);
    groups[index].items.push(item);
  }

  const moneyInteger=cents=>'¥'+new Intl.NumberFormat('zh-CN',{maximumFractionDigits:0}).format(Math.round(cents/100));
  const compactMoney=cents=>{
    const yuan=Math.round(cents/100);
    if(yuan>=100000000)return '¥'+(yuan/100000000).toFixed(1)+'亿';
    if(yuan>=10000)return '¥'+new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2}).format(yuan/10000)+'万';
    return '¥'+new Intl.NumberFormat('zh-CN',{maximumFractionDigits:0}).format(yuan);
  };
  const niceStep=raw=>{
    const power=Math.pow(10,Math.floor(Math.log10(Math.max(raw,1e-8))));
    const normalized=raw/power;
    return (normalized<=1?1:normalized<=2?2:normalized<=5?5:10)*power;
  };
  const totalGmv=items.reduce((n,x)=>n+x.gmv,0);
  const totalSku=items.length;
  groups.forEach(group=>{
    group.gmv=group.items.reduce((n,x)=>n+x.gmv,0);
    group.net=group.items.reduce((n,x)=>n+x.net,0);
    group.profit=group.items.reduce((n,x)=>n+x.profit,0);
    group.count=group.items.length;
    group.skuShare=ratio(group.count,totalSku)||0;
    group.gmvShare=ratio(group.gmv,totalGmv)||0;
    group.margin=ratio(group.profit,group.net);
  });

  const maxItemGmv=Math.max(...items.map(x=>x.gmv));
  const xMaxRaw=Math.max(gmvTarget*1.12,maxItemGmv*1.04);
  const xStep=niceStep(xMaxRaw/5);
  const xMax=Math.ceil(xMaxRaw/xStep)*xStep;
  const xTicks=Array.from({length:Math.round(xMax/xStep)+1},(_,i)=>i*xStep);
  const minMargin=Math.min(...items.map(x=>x.margin),marginTarget-.05,0);
  const maxMargin=Math.max(...items.map(x=>x.margin),marginTarget+.05);
  const yStep=niceStep(Math.max(maxMargin-minMargin,.1)/5);
  const yMin=Math.floor(minMargin/yStep)*yStep;
  let yMax=Math.ceil(maxMargin/yStep)*yStep;
  if(yMax<=yMin)yMax=yMin+yStep;
  const yTicks=Array.from({length:Math.round((yMax-yMin)/yStep)+1},(_,i)=>yMin+i*yStep);

  const width=820,height=520;
  const plotLeft=92,plotRight=790,plotTop=54,plotBottom=412;
  const plotWidth=plotRight-plotLeft,plotHeight=plotBottom-plotTop;
  const x=value=>plotLeft+plotWidth*value/xMax;
  const y=value=>plotBottom-plotHeight*(value-yMin)/(yMax-yMin);
  const xCut=x(gmvTarget),yCut=y(marginTarget);
  const xGrid=xTicks.map(value=>{
    const px=x(value);
    return '<line x1="'+px+'" y1="'+plotTop+'" x2="'+px+'" y2="'+plotBottom+'" stroke="#e4ebf2"/>'+
      '<text x="'+px+'" y="'+(plotBottom+23)+'" text-anchor="middle">'+compactMoney(value)+'</text>';
  }).join('');
  const yGrid=yTicks.map(value=>{
    const py=y(value);
    return '<line x1="'+plotLeft+'" y1="'+py+'" x2="'+plotRight+'" y2="'+py+'" stroke="#e4ebf2"/>'+
      '<text x="'+(plotLeft-12)+'" y="'+(py+4)+'" text-anchor="end">'+Math.round(value*100)+'%</text>';
  }).join('');

  const quadrantBackgrounds=[
    '<rect x="'+plotLeft+'" y="'+plotTop+'" width="'+(xCut-plotLeft)+'" height="'+(yCut-plotTop)+'" fill="#eaf4f1"/>',
    '<rect x="'+xCut+'" y="'+plotTop+'" width="'+(plotRight-xCut)+'" height="'+(yCut-plotTop)+'" fill="#edf3f9"/>',
    '<rect x="'+plotLeft+'" y="'+yCut+'" width="'+(xCut-plotLeft)+'" height="'+(plotBottom-yCut)+'" fill="#f1f3f5"/>',
    '<rect x="'+xCut+'" y="'+yCut+'" width="'+(plotRight-xCut)+'" height="'+(plotBottom-yCut)+'" fill="#fbf3e9"/>'
  ].join('');

  const labelFor=(group,cx,cy)=>{
    const labelWidth=group.short.length*14+18;
    const labelX=Math.max(plotLeft+4,Math.min(plotRight-labelWidth-4,cx-labelWidth/2));
    return '<g class="sku-quadrant-label"><rect x="'+labelX+'" y="'+(cy-17)+'" width="'+labelWidth+'" height="24" rx="6" fill="#ffffff" fill-opacity=".88" stroke="'+group.color+'" stroke-opacity=".35"/>'+
      '<text x="'+(labelX+labelWidth/2)+'" y="'+(cy-1)+'" text-anchor="middle" fill="'+group.color+'">'+group.short+'</text></g>';
  };
  const quadrantLabels=[
    labelFor(groups[2],(plotLeft+xCut)/2,plotTop+28),
    labelFor(groups[0],(xCut+plotRight)/2,plotTop+28),
    labelFor(groups[3],(plotLeft+xCut)/2,plotBottom-8),
    labelFor(groups[1],(xCut+plotRight)/2,plotBottom-8)
  ].join('');

  const pointMarkup=items.map(item=>{
    const index=(item.gmv<gmvTarget?2:0)+(item.margin<marginTarget?1:0);
    const group=groups[index];
    const px=x(item.gmv),py=y(item.margin);
    const tooltip='SKU '+item.id+'｜GMV '+money(item.gmv)+'｜模拟净毛利 '+money(item.profit)+'｜模拟净毛利率 '+pct(item.margin)+'｜'+group.name;
    const tooltipWidth=260,tooltipHeight=108;
    const tooltipX=Math.max(plotLeft,Math.min(plotRight-tooltipWidth,px+10));
    const tooltipY=Math.max(plotTop,Math.min(plotBottom-tooltipHeight,py-tooltipHeight-10));
    const lines=['SKU '+item.id+' · '+group.name,'GMV '+money(item.gmv),'模拟净毛利 '+money(item.profit),'模拟净毛利率 '+pct(item.margin)];
    return `<g class="sku-point-group" tabindex="0" role="img" aria-label="${escapeHtml(tooltip)}" data-sku="${item.id}" data-group="${index}" data-gmv="${item.gmv}" data-profit="${item.profit}" data-net="${item.net}">
      <circle class="sku-point" cx="${px}" cy="${py}" r="5" fill="${group.color}"/>
      <g class="sku-point-tooltip" aria-hidden="true" transform="translate(${tooltipX} ${tooltipY})">
        <rect width="${tooltipWidth}" height="${tooltipHeight}" rx="6"/>
        ${lines.map((line,i)=>`<text x="10" y="${22+i*24}">${escapeHtml(line)}</text>`).join('')}
      </g>
    </g>`;
  }).join('');

  const scatter='<div class="sku-chart-wrap"><svg class="sku-scatter" viewBox="0 0 '+width+' '+height+'" data-gmv-target="'+gmvTarget+'" data-margin-target="'+marginTarget+'" role="group" aria-label="SKU 商品四象限散点图。横轴为 GMV，纵轴为模拟净毛利率。竖线为动态 GMV 目标，横线为 35% 毛利率目标。">'+
    quadrantBackgrounds+xGrid+yGrid+
    '<path d="M'+plotLeft+' '+plotTop+'V'+plotBottom+'H'+plotRight+'" fill="none" stroke="#71849a" stroke-width="1.5"/>'+
    '<path class="sku-gmv-target" d="M'+xCut+' '+plotTop+'V'+plotBottom+'" fill="none" stroke="#536f8d" stroke-width="2" stroke-dasharray="7 5"/>'+
    '<path class="sku-margin-target" d="M'+plotLeft+' '+yCut+'H'+plotRight+'" fill="none" stroke="#087767" stroke-width="2"/>'+
    quadrantLabels+pointMarkup+
    '<text class="sku-axis-title" x="'+((plotLeft+plotRight)/2)+'" y="495" text-anchor="middle">GMV（元）</text>'+
    '<text class="sku-axis-title" transform="translate(23 '+((plotTop+plotBottom)/2)+') rotate(-90)" text-anchor="middle">模拟净毛利率（%）</text>'+
    '</svg></div>';

  const displayGroups=[groups[2],groups[0],groups[3],groups[1]];
  const groupCards=displayGroups.map(group=>{
    const top=group.items.slice().sort((a,b)=>b.gmv-a.gmv||a.id-b.id).slice(0,3);
    const topHtml=top.length?top.map(item=>'<span class="sku-top-item" data-sku="'+item.id+'" data-gmv="'+item.gmv+'"><span>SKU '+item.id+'</span><strong>'+moneyInteger(item.gmv)+'</strong></span>').join(''):'<span class="sku-top-empty">当前筛选下暂无商品</span>';
    return '<section class="quadrant-card" data-group="'+groups.indexOf(group)+'" data-count="'+group.count+'" data-gmv="'+group.gmv+'" style="--quadrant-color:'+group.color+'">'+
      '<div class="quadrant-card-head"><strong>'+group.name+'</strong><span>'+fmt(group.count)+' 款 · '+pct(group.skuShare)+'</span></div>'+
      '<div class="quadrant-card-meta">GMV 合计 <strong>'+moneyInteger(group.gmv)+'</strong> · GMV 贡献 '+pct(group.gmvShare)+'</div>'+
      '<div class="sku-top-list"><span class="sku-top-label">TOP 3 GMV SKU</span>'+topHtml+'</div></section>';
  }).join('');

  const maxCount=Math.max(...groups.map(group=>group.count));
  const largestGroups=groups.filter(group=>group.count===maxCount);
  const largest=largestGroups[0];
  const potential=groups[2],lowMargin=groups[1],lowLow=groups[3],stars=groups[0];
  const structure=largestGroups.map(group=>group.name+' '+fmt(group.count)+' 款、GMV 贡献 '+pct(group.gmvShare)).join('；');
  const insightCards=[
    ['商品结构',(largestGroups.length>1?'数量最多的象限并列为':'数量最多的象限为')+structure+'。占可比较 SKU 的 '+pct(largest.skuShare)+(largestGroups.length>1?'（每个象限）。':'。')],
    ['增长机会',potential.count?'高毛利潜力品共 '+fmt(potential.count)+' 款，GMV '+moneyInteger(potential.gmv)+'，贡献 '+pct(potential.gmvShare)+'。可测试增加曝光、优化推荐排序和车型匹配，再复查支付转化与模拟净毛利。':'当前没有高毛利潜力品。可在其他象限逐 SKU 评估增长机会。'],
    ['利润质量',lowMargin.count?'高销售低毛利品共 '+fmt(lowMargin.count)+' 款，GMV 贡献 '+pct(lowMargin.gmvShare)+'。建议核查采购成本、促销折扣及其他可归集成本。当前模拟净毛利仅包含现有成本与退款规则。':'当前没有高销售低毛利品。继续关注销售增长过程中的模拟净毛利率变化。'],
    ['库存风险',lowLow.count?'低销售低毛利待评估商品共 '+fmt(lowLow.count)+' 款，占可比较 SKU 的 '+pct(lowLow.skuShare)+'。需结合库存周转、库龄和季节性需求进一步核查后再确定动作。':'当前没有低销售低毛利待评估商品。库存风险仍需结合周转、库龄和季节性需求核查。'],
    ['核心商品',stars.count?'明星爆品共 '+fmt(stars.count)+' 款，GMV 贡献 '+pct(stars.gmvShare)+'。建议优先保障库存与履约，持续监控缺货、退款和模拟净毛利率。':'当前没有达到双目标的明星爆品。可对接近目标的 SKU 核查经营瓶颈。']
  ].map(([title,text])=>'<section class="quadrant-insight"><strong>'+title+'</strong><p>'+text+'</p></section>').join('');

  return '<div class="product-quadrants"><div class="quadrant-intro"><p>当前范围：'+from+' 至 '+to+' · 可比较商品 '+fmt(totalSku)+' 款。每个圆点代表一个 SKU；向右表示 GMV 越高，向上表示模拟净毛利率越高。</p>'+
    '<div class="quadrant-targets"><span><i class="target-line target-line-x"></i>GMV 目标：'+moneyInteger(gmvTarget)+'</span><span><i class="target-line target-line-y"></i>模拟净毛利率目标：35%</span></div></div>'+
    '<p class="quadrant-chart-hint">左右滑动图表可查看全部坐标，轻触圆点查看 SKU 指标。</p>'+scatter+
    '<div class="quadrant-legend">'+displayGroups.map(group=>'<span><i style="background:'+group.color+'"></i>'+group.name+'</span>').join('')+'</div>'+
    '<div class="quadrant-grid">'+groupCards+'</div>'+
    '<section class="quadrant-conclusions"><h3>经营分析结论与建议</h3><div class="quadrant-insight-grid">'+insightCards+'</div></section>'+
    '<p class="growth-note quadrant-method-note">口径说明：GMV 目标按月均 ¥7,500 × 所选日期天数 ÷ 30.4375 自动折算；车型、品类和入口筛选会改变参与统计的 SKU 及结论，不改变月均基准。模拟净毛利率 = 模拟净毛利 ÷ 实付净销售额，沿用项目现有模拟成本与退款处理逻辑。GMV 贡献占比的分母为实付净销售额大于 0 的可比较 SKU GMV 合计。TOP 3 按各象限内 SKU GMV 降序排列，金额四舍五入至元。四象限用于经营分层，清仓与调价需结合库存和成本证据评估。模拟净毛利不代表真实财务利润。</p></div>';
}
function salesBridge(a,b) {
  if(!a.paid||!b.paid||!a.visits||!b.visits)return [];
  return [
    ['流量',(b.visits-a.visits)*a.conversion*a.aov],
    ['转化',b.visits*(b.conversion-a.conversion)*a.aov],
    ['客单价',b.visits*b.conversion*(b.aov-a.aov)]
  ];
}
function waterfall(a,b,labels=['上月','本月']) {
  const factors=salesBridge(a,b);
  if(!factors.length)return '<p>两期均需要有访问和支付订单。</p>';
  let running=a.gmv;
  const rows=[[labels[0],0,a.gmv],...factors.map(([name,change])=>{
    const from=running;running+=change;return [name,from,running];
  }),[labels[1],0,b.gmv]];
  const max=Math.max(1,...rows.flatMap(x=>x.slice(1)));
  return '<div class="waterfall">'+rows.map(([name,from,to])=>'<div class="bar-row"><strong>'+name+'</strong><div class="metric-track" aria-hidden="true"><i style="margin-left:'+100*Math.min(from,to)/max+'%;width:'+100*Math.abs(to-from)/max+'%;background:'+(to<from?'#a94646':'#315d8a')+'"></i></div><span>'+money(to-from)+'</span></div>').join('')+'</div>'+
    table(['驱动因素','GMV 影响','对净变化的贡献'],factors.map(([name,value])=>[name,money(value),pct(ratio(value,b.gmv-a.gmv))]))+
    '<p class="growth-note">贡献比例 = 因素影响 ÷ GMV 净变化。反向影响为负，表示抵消部分涨跌；有抵消时单项可超过 100%，净变化为 0 时不计算比例。按流量 → 转化率 → 客单价依次替换。三项合计 '+money(b.gmv-a.gmv)+'，分解结果用于定位，因果判断需另行验证。</p>';
}
// 按同一维度计算前后期可加总的变化，避免把份额排名误当成异常贡献。
function anomalySlices(before,after,metric,labels=['上月','本月'],compact=false) {
  const facets=[
    ['渠道',meta.scenes,o=>o[2]],
    ['品类',meta.categories,o=>o[4]],
    ['买家类型',['样本内首购订单','其他订单'],o=>firstOrder.get(o[0])===o?0:1]
  ];
  return facets.map(([label,names,category])=>{
    const aggregate=orders=>{
      const result=names.map(()=>0);
      for(const o of orders) result[category(o)]+=metric==='refund'?Number(o[7]>0):o[6];
      return result;
    };
    const a=aggregate(before.orders),b=aggregate(after.orders);
    const body=table([label,labels[0],labels[1],'变化'],names.map((name,i)=>[name,a[i],b[i],b[i]-a[i]])
      .sort((x,y)=>Math.abs(y[3])-Math.abs(x[3])).map(([name,...values])=>[name,...values.map(metric==='refund'?fmt:money)]));
    return compact?'<details class="diagnostic-facet"><summary>按'+label+'查看成交额变化</summary>'+body+'</details>':'<h3>'+label+'</h3>'+body;
  }).join('')+'<p class="growth-note">各维度独立拆分，同一订单会同时落在一个渠道、品类和买家类型。变化用于定位排查范围，不能证明根因。</p>';
}
// 05：同一批支付订单的退款成功状态，与 stats()/经营总览保持同一口径。
// 先替换订单规模，再替换退款率；不跨渠道/品类/买家类型累加。
function refundBridge(before,after) {
  const a=stats(before.orders||[],before.unpaid||[]),b=stats(after.orders||[],after.unpaid||[]);
  const delta=a.refundRate==null||b.refundRate==null?null:b.refundRate-a.refundRate;
  const volume=delta==null?null:(b.paid-a.paid)*a.refundRate;
  const risk=delta==null?null:b.paid*delta;
  return {a,b,delta,volume,risk,change:b.refunds-a.refunds};
}
function refundFacets(before,after) {
  return [
    ['scene','渠道',meta.scenes,o=>o[2]],
    ['category','品类',meta.categories,o=>o[4]],
    ['buyer','买家类型',['样本内首购订单','其他订单'],o=>firstOrder.get(o[0])===o?0:1]
  ].map(([key,label,names,classify])=>{
    const buckets=orders=>{
      const groups=Array.from({length:names.length+1},()=>[]);
      for(const o of orders) {const i=classify(o);groups[Number.isInteger(i)&&i>=0&&i<names.length?i:names.length].push(o);}
      return groups;
    };
    const a=buckets(before.orders),b=buckets(after.orders);
    const labels=[...names,'未识别'];
    return {key,label,rows:labels.flatMap((name,index)=>a[index].length||b[index].length?[{
      name,index,...refundBridge({orders:a[index]},{orders:b[index]})
    }]:[])};
  });
}
// 05 专用日期快照：沿用未支付 PV 按日累计取整的现有拆分口径。
// 日期范围外的比较基线仍使用相同渠道/车型/品类；不修改全局筛选器。
function diagnosticSelect(key,from,to) {
  if(!key)return {orders:[],unpaid:[],...stats([],[])};
  const source=select([key]);
  const first=day(key+'-01'),last=monthEnd(key),days=last-first+1;
  const lo=Math.max(0,day(from)-first),hi=Math.min(days,day(to)-first+1);
  if(lo===0&&hi===days)return source;
  const orders=source.orders.filter(o=>o[1]>=from&&o[1]<=to);
  const unpaid=source.unpaid.map(bucket=>{
    const part=n=>Math.floor(n*hi/days)-Math.floor(n*lo/days),direct=bucket[6]||0;
    return [...bucket.slice(0,4),part(bucket[4]-direct)+part(direct),part(bucket[5]),part(direct)];
  });
  return {orders,unpaid,...stats(orders,unpaid)};
}
function refundComparisons(basis='month') {
  const [start,end]=selectedPeriod();
  return currentMonths().filter(m=>m>=start.slice(0,7)&&m<=end.slice(0,7)).map(m=>{
    const comparisonMonth=basis==='year'?String(Number(m.slice(0,4))-1)+m.slice(4):
      new Date(Date.UTC(Number(m.slice(0,4)),Number(m.slice(5))-2,1)).toISOString().slice(0,7);
    const prior=data.has(comparisonMonth)?comparisonMonth:null;
    const from=start>m+'-01'?start:m+'-01';
    const last=new Date(monthEnd(m)*86400000).toISOString().slice(0,10),to=end<last?end:last;
    const full=from===m+'-01'&&to===last;
    const previousEnd=prior?new Date(monthEnd(prior)*86400000).toISOString().slice(0,10):null;
    const previousFrom=prior?(full?prior+'-01':prior+'-'+String(Math.min(Number(from.slice(-2)),Number(previousEnd.slice(-2)))).padStart(2,'0')):null;
    const previousTo=prior?(full?previousEnd:prior+'-'+String(Math.min(Number(to.slice(-2)),Number(previousEnd.slice(-2)))).padStart(2,'0')):null;
    const before=diagnosticSelect(prior,previousFrom,previousTo),after=diagnosticSelect(m,from,to);
    return {m,prior,comparisonMonth,basis,beforeLabel:basis==='year'?'上年同期':'上月',comparisonName:basis==='year'?'同比':'环比',
      from,to,previousFrom,previousTo,full,available:Boolean(prior),before,after,
      ...refundBridge(before,after),facets:refundFacets(before,after)};
  });
}
const diagnosticPct=n=>n==null?'—':(n>0?'+':'')+pct(n);
// 颜色表达业务方向：退款/退货率下降为改善，GMV 上升为改善。
function diagnosticBadge(value,kind='gmv',points=false) {
  const missing=value==null||!Number.isFinite(value),flat=missing||value===0;
  const good=!flat&&(kind==='gmv'?value>0:value<0);
  return `<span class="diagnostic-change ${flat?'is-neutral':good?'is-good':'is-bad'}">${missing?'—':value>0?'▲ ':value<0?'▼ ':'• '}${missing?'无可比基线':points?refundPp(value):diagnosticPct(value)}</span>`;
}

function diagnosticOverview(monthly,yearly) {
  const c=monthly.find(x=>x.m===state.refundMonth)||monthly.at(-1);
  if(!c)return '';
  const y=yearly.find(x=>x.m===c.m),basis=state.diagnosticBasis||'month';
  const change=x=>diagnosticBadge(x.available?ratio(x.b.gmv-x.a.gmv,x.a.gmv):null);
  return panel('诊断范围与经营信号',`<div class="diagnostic-overview"><div class="refund-toolbar"><label><strong>诊断月份</strong><select id="refund-month" class="inputbox">${monthly.map(x=>`<option value="${x.m}"${x.m===c.m?' selected':''}>${x.m}</option>`).join('')}</select></label><div class="growth-switch" aria-label="诊断比较基准"><button type="button" class="btn" data-diagnostic-basis="month" aria-pressed="${basis==='month'}">环比 · 对比上月</button><button type="button" class="btn" data-diagnostic-basis="year" aria-pressed="${basis==='year'}">同比 · 对比上年同期</button></div></div><p class="growth-note">月份和比较基准同步作用于下方 GMV 与退款诊断。当前日期段 ${c.from} 至 ${c.to}；比较期沿用相同维度。首年没有上年同期样本时显示“无基线”，不填 0。</p>
    <div class="diagnostic-signals"><section><h3>GMV · 当前月份</h3><strong>${money(c.b.gmv)}</strong><p>环比 ${change(c)}<br>同比 ${change(y)}</p></section><section><h3>支付订单 · 当前月份</h3><strong>${fmt(c.b.paid)} 笔</strong><p>上月 ${c.available?fmt(c.a.paid):'—'} 笔<br>上年同期 ${y.available?fmt(y.a.paid):'—'} 笔</p></section><section><h3>支付订单退款率</h3><strong>${pct(c.b.refundRate)}</strong><p>环比 ${diagnosticBadge(c.available?c.delta:null,'refund',true)}<br>同比 ${diagnosticBadge(y.available?y.delta:null,'refund',true)}</p></section></div>
    <p class="diagnostic-reading"><strong>阅读顺序：</strong>先结合环比与同比识别变化，再看 GMV 驱动因素和退款结构，最后核查订单与记录行动。两种基准各有用途，不把节后回落直接判成经营恶化。</p></div>`);
}
// GMV 与退款共用比较期间快照，但分别形成诊断及行动证据。
function gmvFindings(c) {
  const factors=c.available?salesBridge(c.a,c.b):[];
  const delta=c.available?c.b.gmv-c.a.gmv:null;
  const driver=[...factors].sort((a,b)=>a[1]-b[1]).find(x=>x[1]<0)||null;
  const findings=c.facets.map(f=>{
    if(!c.available)return `${f.label}：缺少${c.beforeLabel}基线，暂不判断变化。`;
    if(!f.rows.length)return `${f.label}：两期均无支付订单，没有可比较分类。`;
    const rows=f.rows.map(r=>({name:r.name,before:r.a.gmv,after:r.b.gmv,change:r.b.gmv-r.a.gmv}));
    const lower=rows.filter(r=>r.change<0).sort((a,b)=>a.change-b.change)[0];
    if(lower)return `${f.label}：「${lower.name}」下降金额最大，${money(lower.before)} → ${money(lower.after)}，减少 ${money(-lower.change)}。这是该维度内的金额变化，不代表已确认根因。`;
    return `${f.label}：当前可见分类没有成交额下降，继续关注增长质量与样本变化。`;
  });
  const actionsByDriver={
    '流量':'优先核查下降入口的曝光访问 PV、活动投放及导流记录；日期快捷预设内的未支付 PV 为按月拆估，需用日级日志复核。',
    '转化':'优先对照 02 漏斗核查购买选择、提交订单与支付环节，再验证库存、运费、评价、车型适配和支付通道记录。',
    '客单价':'优先核查成交 SKU、价格带、购买件数与优惠折扣结构；需用商品与促销明细验证，不能直接建议涨价。'
  };
  const summary=!c.available?`缺少${c.beforeLabel}比较样本，只保留本期 GMV ${money(c.b.gmv)}，暂不判断增减。`:
    `本期支付 GMV ${money(c.b.gmv)}，${c.beforeLabel} ${money(c.a.gmv)}，${c.comparisonName}${delta>0?'增加':delta<0?'减少':'持平'} ${money(Math.abs(delta))}（${diagnosticPct(ratio(delta,c.a.gmv))}）。`+
    (driver?`按流量 → 转化 → 客单价依次替换，最大负向因素为${driver[0]}，对应 ${money(driver[1])}。`:factors.length?'当前三个拆解因素均未拖累 GMV，继续核查增长质量。':'至少一期缺少访问或支付订单，不能完成三因素拆解。');
  const recommendation=!c.available?'先补齐可比期间，或切换到有基线的环比/同比；可记录数据核验任务，不生成虚假的改善目标。':
    driver?actionsByDriver[driver[0]]:'先核对数据完整性与比较期可比性，再检查退款、履约和商品结构；增长或持平不等于经营质量已达标。';
  return {summary,findings,recommendation,factors,delta,driver:driver?.[0]||null};
}
function gmvHandoff(month) {
  const c=refundComparisons(state.diagnosticBasis||'month').find(x=>x.m===month);
  if(!c)return null;
  const d=gmvFindings(c),scope=dimensions().map((v,i)=>v==null?'全部':[meta.scenes,meta.cars,meta.categories][i][v]).join(' / ');
  const cash=value=>value==null?'—':money(value);
  const snapshot=(metrics,available)=>available?{gmv:metrics.gmv,visits:metrics.visits,paid:metrics.paid,conversion:metrics.conversion,aov:metrics.aov}:null;
  return {source:'05 · GMV 诊断',period:month,scope:[$('scene').value,$('car').value,$('cat').value],
    evidence:[`GMV 观察月份 ${month}，${c.comparisonName}基准`,`${c.beforeLabel} ${c.previousFrom||'无数据'} 至 ${c.previousTo||'无数据'}；本期 ${c.from} 至 ${c.to}`,
      '当前筛选（渠道 / 车型 / 品类）：'+scope,d.summary,
      c.available?`曝光访问 PV ${fmt(c.a.visits)} → ${fmt(c.b.visits)}；支付订单 ${fmt(c.a.paid)} → ${fmt(c.b.paid)}；成单率 ${pct(c.a.conversion)} → ${pct(c.b.conversion)}；客单价 ${cash(c.a.aov)} → ${cash(c.b.aov)}`:'缺少基线，不填充为 0',
      d.factors.length?'三因素 GMV 影响：'+d.factors.map(([name,value])=>name+' '+money(value)).join('；'):'三因素拆解不可用',
      ...d.findings,'排查建议：'+d.recommendation,'边界：GMV 为支付金额，成功退款单列；统计分解与维度相关性不证明因果，影响金额不是可直接挽回的收益。'].join('；'),
    gmvContext:{month,comparisonBasis:c.basis,displayMonths:[$('start').value,$('end').value],scopePeriod:state.campaign?[...state.campaign]:null,
      beforePeriod:[c.previousFrom,c.previousTo],afterPeriod:[c.from,c.to],before:snapshot(c.a,c.available),after:snapshot(c.b,true),
      change:d.delta,factors:d.factors.map(([name,amount])=>({name,amount})),facets:c.facets.map(f=>({key:f.key,label:f.label,rows:f.rows.map(r=>({name:r.name,before:c.available?r.a.gmv:null,after:r.b.gmv,change:c.available?r.b.gmv-r.a.gmv:null}))})),
      conclusion:d.summary,recommendation:d.recommendation}};
}
function gmvConclusion(c) {
  const d=gmvFindings(c);
  return `<section class="gmv-conclusion" aria-label="自动 GMV 诊断结论"><h3>自动诊断与排查建议</h3><p><strong>${escapeHtml(d.summary)}</strong></p><ul>${d.findings.map(x=>`<li>${escapeHtml(x)}</li>`).join('')}</ul><p><strong>建议动作：</strong>${escapeHtml(d.recommendation)}</p><p class="growth-note">三个维度独立观察同一批支付订单，下降金额不能跨维度相加。GMV 按支付金额统计、退款单列；退款增加不会直接扣减本图 GMV。库存、活动、运费及支付故障等原因仍需补充业务日志验证。三因素为顺序替换分解，金额不代表行动后必然挽回的收益。</p></section><button type="button" class="btn" data-gmv-signal="${c.m}">带 GMV 证据记录行动 →</button>`;
}
function gmvDiagnosis(c,monthly,yearly) {
  const m=monthly.find(x=>x.m===c.m),y=yearly.find(x=>x.m===c.m);
  const mom=m.available?ratio(m.b.gmv-m.a.gmv,m.a.gmv):null;
  const yoy=y.available?ratio(y.b.gmv-y.a.gmv,y.a.gmv):null;
  const interpretation=mom!=null&&mom<0&&yoy!=null&&yoy>0?
    `环比 ${diagnosticBadge(mom)}，同比 ${diagnosticBadge(yoy)}：较上月回落，但高于上年同期。需结合活动节奏和订单结构核查，不能直接判定持续恶化。`:
    mom!=null&&mom<0&&yoy!=null&&yoy<0?`环比 ${diagnosticBadge(mom)}，同比 ${diagnosticBadge(yoy)}：两个基准均回落，优先排查流量、转化和客单价。`:
    yoy==null?`环比 ${diagnosticBadge(mom)}；上年同期 ${y.comparisonMonth} 不在案例范围内，无法核验同比。当前只能提供短期变化线索。`:
    `环比 ${diagnosticBadge(mom)}，同比 ${diagnosticBadge(yoy)}。结合当前比较基准拆解变化；增长也需同时核查退款与履约。`;
  const calendarHint={'06':'本月包含 618，需检查促销流量、折扣和售后观察期。','07':'上月包含 618，环比回落可能受活动高基数影响，需用同比和商品结构核查，不能直接判为正常。','11':'本月包含双 11，检查预热、正式活动和支付结构；两年的活动节奏未必完全一致。','12':'上月包含双 11，本月仍有双 12，不能只用单月环比推断经营能力。','01':'对比年末活动高基数时，需另行核查春节日期错位和活动收尾的影响。'}[c.m.slice(-2)]||'结合骑行淡旺季、活动节奏与当前商品结构复查，不将季节标签当作根因。';
  return panel('GMV 变化诊断 · '+c.m,`<div class="diagnostic-gmv"><p><strong>${interpretation}</strong></p><p>${calendarHint}</p><p class="growth-note">GMV = 曝光访问 PV × 商城整体成单率（支付订单 ÷ 曝光访问 PV）× 客单价（支付 GMV ÷ 支付订单）。这里的流量按 PV 计，不是去重 UV。</p><p class="growth-note">${c.beforeLabel} ${c.previousFrom||c.comparisonMonth+'（无数据）'} 至 ${c.previousTo||'—'}；本期 ${c.from} 至 ${c.to}。自然月/同日段不等于对齐春节或大促节奏。</p>`+
    (c.available?`${waterfall(c.a,c.b,[c.beforeLabel,'本期'])}<div class="diagnostic-gmv-slices">${anomalySlices(c.before,c.after,'gmv',[c.beforeLabel,'本期'],true)}</div>`:
    `<p>缺少 ${c.comparisonMonth} 基线，暂不生成${c.comparisonName}分解；可切换环比查看短期变化。保留本期数据，不补造比较值。</p>`)+
    gmvConclusion(c)+'</div>');
}
const refundPp=n=>n!=null&&n!==0&&Math.abs(n)<.00005?(n>0?'上升':'下降')+'不足 0.01 个百分点':pp(n);
const refundSigned=n=>n==null?'—':(n>0?'+':'')+n.toFixed(2);
function refundDiagnosis(c) {
  const summary=!c.available?`${c.beforeLabel||'上月'}不在案例数据范围内，不能判断${c.comparisonName||'环比'}。`:c.delta==null?
    '至少一期没有支付订单，退款率变化及数量影响不计算。':
    `退款成功订单 ${c.change>0?'增加':c.change<0?'减少':'持平'} ${fmt(Math.abs(c.change))} 笔；支付订单 ${fmt(c.a.paid)} → ${fmt(c.b.paid)}，退款率 ${pct(c.a.refundRate)} → ${pct(c.b.refundRate)}（${refundPp(c.delta)}）。`+
    (c.change>0&&c.delta<=0?'退款笔数增加，但退款率未升高，不能据此判断售后风险恶化。':c.delta>0?'退款率上升是排查线索，需结合样本量、季节和退款原因验证。':'退款率未升高，继续监控售后结构。');
  const findings=c.facets.map(f=>{
    const comparable=f.rows.filter(x=>x.delta!=null);
    const rises=comparable.filter(x=>x.delta>0).sort((x,y)=>y.delta-x.delta||y.b.paid-x.b.paid);
    const top=rises[0];
    if(!c.available)return `${f.label}：缺少${c.beforeLabel||'上月'}样本。`;
    if(!top)return `${f.label}：${comparable.length?'可比较分类没有退款率上升':'没有可比较的分类'}；单期无支付订单的分类不能判断变化。`;
    const low=Math.min(top.a.paid,top.b.paid)<30;
    return `${f.label}：${top.name}退款率上升最明显，${pct(top.a.refundRate)} → ${pct(top.b.refundRate)}（${refundPp(top.delta)}），支付订单 ${fmt(top.a.paid)} → ${fmt(top.b.paid)}。${low?'至少一期不足 30 笔，比例易波动，先逐单核验。':'可优先核查对应订单的退款类型与原因。'}`;
  });
  const buyer=c.facets.find(x=>x.key==='buyer').rows.filter(x=>x.b.paid);
  const buyerDiff=buyer.length>1?`买家类型本期退款率相差 ${refundPp(Math.abs(buyer[0].b.refundRate-buyer[1].b.refundRate)).replace('+','')}，这是描述性差异，未经显著性检验。`:'买家类型样本不足，暂不能进行组间比较。';
  const priority=c.facets.flatMap(f=>f.rows.filter(x=>x.delta>0&&x.a.paid>=30&&x.b.paid>=30).map(x=>({facet:f.label,...x})))
    .sort((a,b)=>b.risk-a.risk||b.delta-a.delta).slice(0,3);
  return {summary,findings,buyerDiff,priority:priority.length?
    '优先排查：'+priority.map(x=>`${x.facet}「${x.name}」（退款率影响 ${refundSigned(x.risk)} 笔）`).join('；')+'。同一订单可能出现在多项中，不合并这些影响。':
    '暂无两期各至少 30 笔且退款率上升的分类；先检查缺失样本和小样本订单，勿据此断言没有风险。'};
}
function refundEvidence(c,row=null,facet=null) {
  const x=row||c,d=refundDiagnosis(row?{...c,...row}:c);
  const previousCount=n=>c.available?fmt(n):'—（无基线）';
  const actualChange=c.available?(x.change>0?'+':'')+x.change:'—（无基线）';
  return [`异常/观察月份 ${c.m}${facet?' · '+facet.label+'：'+row.name:''}`,
    `${c.beforeLabel||'上月'}比较期（${c.comparisonName||'环比'}）${c.previousFrom||'无数据'} 至 ${c.previousTo||'无数据'}；本期 ${c.from} 至 ${c.to}`,
    `支付订单 ${previousCount(x.a.paid)} → ${fmt(x.b.paid)} 笔；退款成功订单 ${previousCount(x.a.refunds)} → ${fmt(x.b.refunds)} 笔（变化 ${actualChange} 笔）`,
    `支付订单退款率 ${pct(x.a.refundRate)} → ${pct(x.b.refundRate)}；变化 ${refundPp(x.delta)}`,
    `订单量影响 ${refundSigned(x.volume)} 笔；退款率影响 ${refundSigned(x.risk)} 笔${x.delta==null?'（基线缺失或零分母，不拆解）':'，未四舍五入的两项之和等于退款笔数变化'}`,
    (row?'分类诊断结论：':'诊断结论：')+d.summary,
    ...(row?['以下三维度结论基于当前整体筛选，非仅所选分类：']:[]),...d.findings,d.buyerDiff,d.priority,
    '边界：按支付日期归集订单，以该订单现有退款成功状态统计；不能由相关性确认根因，需补退款原因、库存/履约记录和观察窗核验。'].join('；');
}
function refundHandoff(month,facetKey,index) {
  const c=refundComparisons(state.diagnosticBasis||'month').find(x=>x.m===month);
  if(!c)return null;
  const facet=c.facets.find(f=>f.key===facetKey),row=facet?.rows.find(r=>r.index===Number(index));
  const scope=dimensions().map((v,i)=>v==null?'全部':[meta.scenes,meta.cars,meta.categories][i][v]).join(' / ');
  const x=row||c;
  return {source:'05 · 退款诊断',period:month,scope:[$('scene').value,$('car').value,$('cat').value],
    evidence:refundEvidence(c,row,row?facet:null)+'；当前筛选（渠道 / 车型 / 品类）：'+scope,
    refundContext:{month,comparisonBasis:c.basis,facet:facet?.key||null,category:row?.name||null,scopePeriod:state.campaign||null,
      beforePeriod:[c.previousFrom,c.previousTo],afterPeriod:[c.from,c.to],
      before:{paid:c.available?x.a.paid:null,refunds:c.available?x.a.refunds:null,rate:x.a.refundRate},after:{paid:x.b.paid,refunds:x.b.refunds,rate:x.b.refundRate},
      rateChange:x.delta,volumeImpact:x.volume,rateImpact:x.risk,refundChange:c.available?x.change:null}};
}
function refundWorkspace(changes,embedded=false,evidenceMarkup='') {
  if(!changes.length)return panel('退款风险诊断','<p>当前日期范围没有支付月份。</p>');
  const c=changes.find(x=>x.m===state.refundMonth)||changes.at(-1),d=refundDiagnosis(c);
  const beforeCount=n=>c.available?fmt(n):'—';
  const countChange=c.available?(c.change>0?'+':'')+fmt(c.change)+' 笔':`—（无${c.beforeLabel||'上月'}数据）`;
  const rateDelta=delta=>diagnosticBadge(delta,'refund',true);
  const cells=c.facets.map(f=>`<section class="refund-facet"><h3>按${f.label}</h3><div class="refund-table-scroll" role="region" tabindex="0" aria-label="按${f.label}退款比较"><table class="refund-table"><thead><tr><th scope="col">${f.label}</th><th scope="col">支付订单<br>${c.beforeLabel||'上月'} → 本期</th><th scope="col">退款成功订单<br>${c.beforeLabel||'上月'} → 本期</th><th scope="col">退款率<br>${c.beforeLabel||'上月'} → 本期</th><th scope="col">退款率变化<br>百分点</th></tr></thead><tbody>${f.rows.length?[...f.rows].sort((a,b)=>(b.delta??-Infinity)-(a.delta??-Infinity)||b.b.paid-a.b.paid).map(r=>`<tr><th scope="row"><button type="button" class="linkbtn" data-signal="${c.m}" data-refund-facet="${f.key}" data-refund-index="${r.index}" aria-label="带入${r.name}的退款诊断证据">${escapeHtml(r.name)} ↗</button></th><td>${beforeCount(r.a.paid)} → <strong>${fmt(r.b.paid)}</strong></td><td>${beforeCount(r.a.refunds)} → <strong>${fmt(r.b.refunds)}</strong></td><td>${pct(r.a.refundRate)} → <strong>${pct(r.b.refundRate)}</strong></td><td>${rateDelta(r.delta)}</td></tr>`).join(''):'<tr><td colspan="5">两期均无支付订单。</td></tr>'}</tbody></table></div></section>`).join('');
  return panel('退款风险诊断 · 先看比例，再查订单',`<div class="refund-diagnostic">${embedded?'':`<div class="refund-toolbar"><label><strong>诊断月份</strong><select id="refund-month" class="inputbox">${changes.map(x=>`<option value="${x.m}"${x.m===c.m?' selected':''}>${x.m}</option>`).join('')}</select></label><p>${c.beforeLabel||'上月'} ${c.previousFrom||'无数据'} — ${c.previousTo||'无数据'}<br>本期 ${c.from} — ${c.to}</p></div>`}
    <p class="growth-note">${c.full?'按完整支付月份比较。':'按当前日期范围比较同日段；基期无该日时截到月末，请同时核对天数。'}${c.beforeLabel||'上月'}基线可取自日期筛选之外，渠道、车型、品类采用当前筛选。退款率 = 退款成功订单 ÷ 同期全部支付订单；包括未发货仅退款，以订单现有售后状态跟踪，不按退款完成月混算。</p>
    <h3>退款风险概览 · ${c.comparisonName||'环比'}</h3><div class="refund-kpis"><div><span>支付订单 · ${c.beforeLabel||'上月'} → 本期</span><strong>${beforeCount(c.a.paid)} → ${fmt(c.b.paid)}<small> 笔</small></strong></div><div><span>退款成功订单 · ${c.beforeLabel||'上月'} → 本期</span><strong>${beforeCount(c.a.refunds)} → ${fmt(c.b.refunds)}<small> 笔</small></strong><small>数量变化 ${countChange}</small></div><div><span>支付订单退款率 · ${c.beforeLabel||'上月'} → 本期</span><strong>${pct(c.a.refundRate)} → ${pct(c.b.refundRate)}</strong>${rateDelta(c.delta)}</div></div>
    <h3>退款数量变化拆解</h3><div class="refund-bridge"><div><span>订单量变化影响</span><strong>${refundSigned(c.volume)} 笔</strong></div><b aria-hidden="true">＋</b><div><span>退款率变化影响</span><strong>${refundSigned(c.risk)} 笔</strong></div><b aria-hidden="true">＝</b><div><span>退款订单实际变化</span><strong>${countChange}</strong></div></div>
    <details class="refund-formula"><summary>查看拆解公式与限制</summary><p>订单量影响 =（本期支付订单 − 基期支付订单）× 基期退款率。退款率影响 = 本期支付订单 ×（本期退款率 − 基期退款率）。先替换订单量，再替换退款率；未舍入结果相加严格还原退款订单变化。页面保留 2 位小数，分项显示之和最多产生 0.01 笔尾差；这是统计分解，不是逐单因果归属。一期支付订单为 0 时不拆解，不把缺失退款率当成 0。</p></details>
    <h3>退款风险维度下钻</h3><p class="growth-note">三个维度分别覆盖同一批订单，不互相相加。点分类名称可带该分类证据到行动记录。买家类型沿用样本内首购订单 / 其他订单，不等同于完整企业新老客身份。</p><p class="refund-mobile-hint">左右滑动表格，可查看退款订单、退款率及变化。</p>${cells}
    ${evidenceMarkup}
    <section class="refund-conclusion" aria-label="自动退款诊断结论"><h3>自动诊断与排查建议</h3><p><strong>${escapeHtml(d.summary)}</strong></p><ul>${d.findings.map(x=>`<li>${escapeHtml(x)}</li>`).join('')}<li>${escapeHtml(d.buyerDiff)}</li></ul><p>${escapeHtml(d.priority)}</p><p class="growth-note">至少 30 笔仅是小样本提示门槛，不是显著性检验。先逐单查退款类型、原因，再查尺码/适配、发货时效、库存和活动折扣；当前字段不足以确认根因。订单月份越接近样本末尾，越要核查售后观察期是否一致。</p></section>
    <button type="button" class="btn" data-signal="${c.m}">带退款证据记录行动 →</button></div>`);
}

// 06：复用既有末次入口及逐触点线性算法，不对重复出现的入口去重。
function touchAttributionTotals(period) {
  const rows=meta.scenes.map((_,i)=>select(period.months,[i,null,null]));
  const last=rows.map(r=>r.gmv),shared=last.map(()=>0);
  const orders=select(period.months,[null,null,null]).orders;
  let unassignedLast=0,unassignedLinear=0,missingPaths=0,pathMismatch=0;
  for(const order of orders) {
    if(!Number.isInteger(order[2])||order[2]<0||order[2]>=last.length)unassignedLast+=order[6];
    const path=order[11];
    if(!Array.isArray(path)||!path.length||path.some(t=>!Number.isInteger(t)||t<0||t>=shared.length)) {
      // 既有数据没有缺失路径；防御性展示为未归因，不将缺失触点随意补成已知入口。
      unassignedLinear+=order[6];missingPaths++;continue;
    }
    if(path.at(-1)!==order[2])pathMismatch++;
    const whole=Math.floor(order[6]/path.length),remainder=order[6]%path.length;
    path.forEach((touch,i)=>{shared[touch]+=whole+Number(i<remainder);});
  }
  return {rows,last,shared,total:sum(orders,o=>o[6]),unassignedLast,unassignedLinear,missingPaths,pathMismatch};
}

function escapeHtml(value) {
  return String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}

// 个人浏览器台账。存储不可用时仍可在当前页面使用。
const actionStates=['待上线','实验中','验证通过','验证失败','归档'];
const ledgerFilters={status:'',source:''};
const legacyStatuses={'推进中':'实验中','已达标':'验证通过','未达标归档':'归档'};
function readActions() {
  try {
    const rows=JSON.parse(localStorage.getItem('mall-action-ledger-v1')||'[]');
    return Array.isArray(rows)?rows.filter(x=>x&&typeof x.action==='string').map(x=>({...x,source:String(x.source||'主动分析'),status:legacyStatuses[x.status]||x.status||actionStates[0]})):[];
  } catch {return [];}
}
let actions=readActions();
function saveActions() {
  try {localStorage.setItem('mall-action-ledger-v1',JSON.stringify(actions));}
  catch {$('record-error').textContent='浏览器存储不可用，本次打开期间仍可查看。';}
}

// 两比例 z 检验（合并方差）和对数风险比区间。仅用于当前独立模拟实验。
function experimentReadout(control,test,n) {
  const p=(control+test)/(2*n);
  const z=Math.abs(test-control)/n/Math.sqrt(p*(1-p)*2/n);
  const t=1/(1+.2316419*z);
  const pValue=2*Math.exp(-z*z/2)/Math.sqrt(2*Math.PI)*t*(.31938153+t*(-.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));
  const logRR=Math.log(test/control);
  const span=1.96*Math.sqrt(1/test+1/control-2/n);
  return {pValue,lift:test/control-1,lo:Math.exp(logRR-span)-1,hi:Math.exp(logRR+span)-1};
}
// 04 与 07 共用这组全样本结果，避免交接文案与实验指标脱节。
const recommendationExperiment={
  name:'首页推荐改版',usersPerGroup:8000,controlPaid:55,testPaid:148,
  controlRefunded:1,testRefunded:4,refundLimit:.015
};
function recommendationMetrics() {
  const x=recommendationExperiment;
  const control=x.controlPaid/x.usersPerGroup,test=x.testPaid/x.usersPerGroup;
  const refundControl=x.controlRefunded/x.controlPaid,refundTest=x.testRefunded/x.testPaid;
  return {control,test,change:test-control,refundControl,refundTest,refundChange:refundTest-refundControl,
    refundEvents:x.controlRefunded+x.testRefunded,...experimentReadout(x.controlPaid,x.testPaid,x.usersPerGroup)};
}
// 合成明细按固定类目顺序排列，每类依次为直达、站内进入；单元格为每组人数、对照支付、实验支付。
const experimentCategories=['头盔','骑行服','骑行靴','手套','护具','电子设备','配件耗材','未识别'];
const experimentChannels=['打开 App 直达首页','从 App 内其他页面进入首页'];
const experimentWeeks=[
  ['05.06–05.12',[[317,2,3],[130,0,1],[227,1,4],[122,1,2],[136,1,4],[61,0,2],[121,1,1],[78,1,0],[106,0,3],[78,0,2],[91,1,0],[87,0,0],[166,1,3],[113,1,2],[106,1,4],[61,1,2]]],
  ['05.13–05.19',[[264,2,5],[128,1,2],[204,2,5],[128,1,3],[144,1,1],[80,1,0],[144,1,3],[104,0,2],[84,0,4],[72,0,2],[84,1,1],[88,1,1],[156,2,4],[120,1,3],[120,0,0],[80,0,0]]],
  ['05.20–05.26',[[271,2,5],[137,1,2],[224,2,6],[145,1,3],[118,0,1],[64,0,1],[130,1,4],[96,1,2],[82,1,0],[72,0,0],[94,1,2],[96,1,2],[177,1,5],[136,1,3],[94,0,1],[64,0,1]]],
  ['05.27–06.02',[[280,3,7],[143,1,3],[187,1,2],[119,1,1],[151,1,4],[88,0,2],[117,1,5],[87,1,3],[82,1,1],[72,1,1],[105,1,3],[103,0,2],[140,1,1],[111,1,1],[128,1,3],[87,1,2]]]
];
const experimentScope={week:'',category:'',channel:''};
function experimentBreakdown() {
  const weeks=experimentWeeks.flatMap(([label,cells],index)=>{
    if(experimentScope.week!==''&&Number(experimentScope.week)!==index)return [];
    const [users,control,test]=cells.reduce((totals,cell,i)=>{
      if((experimentScope.category!==''&&Number(experimentScope.category)!==Math.floor(i/2))||
         (experimentScope.channel!==''&&Number(experimentScope.channel)!==i%2))return totals;
      return totals.map((n,j)=>n+cell[j]);
    },[0,0,0]);
    return {label,users,control,test};
  });
  const picker=(key,label,options)=>`<label><strong>${label}</strong><select class="inputbox" data-experiment-slice="${key}"><option value="">全部</option>${options.map((name,i)=>`<option value="${i}"${String(i)===experimentScope[key]?' selected':''}>${name}</option>`).join('')}</select></label>`;
  const rate=(paid,users)=>pct(ratio(paid,users));
  const row=({label,users,control,test})=>[label,fmt(users),`${fmt(control)} 人（${rate(control,users)}）`,`${fmt(test)} 人（${rate(test,users)}）`,pp(ratio(test-control,users))];
  const total=weeks.reduce((acc,w)=>({label:'所选切片合计',users:acc.users+w.users,control:acc.control+w.control,test:acc.test+w.test}),{users:0,control:0,test:0});
  const scopeLabel=(key,options)=>experimentScope[key]===''?'全部':options[Number(experimentScope[key])];
  const weekLabels=experimentWeeks.map(([label])=>label);
  const small=total.users<200||Math.min(total.control,total.test)<10;
  return panel('入组周趋势与切片',`<p class="growth-note">品类按入组前可观测偏好归类，取最强偏好对应的一个一级类目；信号不足归为「未识别」。分组后的购买行为不参与归类。</p>
    <div class="experiment-slices">${picker('week','入组周',weekLabels)}${picker('category','入组前偏好品类',experimentCategories)}${picker('channel','来源渠道',experimentChannels)}</div>
    <p class="growth-note">渠道按首次入组路径归类。「打开 App 直达首页」指打开后直接到首页；「从 App 内其他页面进入首页」指先浏览其他站内页面，再进入首页推荐。</p>
    <div class="experiment-slice-summary" role="status">
      <strong>当前范围：入组周 ${scopeLabel('week',weekLabels)} · 品类 ${scopeLabel('category',experimentCategories)} · 渠道 ${scopeLabel('channel',experimentChannels)}</strong>
      <p>对照组：${fmt(total.control)} / ${fmt(total.users)} 人（${rate(total.control,total.users)}） · 实验组：${fmt(total.test)} / ${fmt(total.users)} 人（${rate(total.test,total.users)}） · 绝对差值 ${pp(ratio(total.test-total.control,total.users))}</p>
      ${small?'<p class="experiment-caution">小样本提示：每组入组少于 200 人，或任一组支付少于 10 人，比例容易波动。</p>':''}
      <p class="growth-note">切片用于描述性观察；正式检验与放量判断基于全样本。小样本阈值仅用于阅读提示。</p>
    </div>`+
    plot(weeks.map(w=>w.label.split('–')[0]),[
      {name:'对照组',color:blue,values:weeks.map(w=>ratio(w.control,w.users))},
      {name:'实验组',color:teal,values:weeks.map(w=>ratio(w.test,w.users))}
    ],pct)+table(['模拟入组周','每组入组人数','对照组支付人数（率）','实验组支付人数（率）','绝对变化'],[...weeks.map(row),row(total)])+
    '<p class="growth-note">横轴为用户入组周。支付按入组后 7 日内至少支付一次计数，每个用户只进入一周。周度与切片明细均为合成数据，按原实验全样本总量校准。</p>');
}
function experimentReleaseChecks(limit) {
  return [
    `退款：两组使用同一售后观察窗，扩大样本后复查退款率增幅是否 ≤${pp(limit)}。`,
    '净毛利：补齐分组商品成本、退款金额和优惠补贴，按同一口径与预先约定的阈值比较。',
    '客诉：补齐同一观察窗的客诉事件及分母，按预先约定的阈值比较客诉率。'
  ];
}
function experimentPanel() {
  const x=recommendationExperiment,r=recommendationMetrics();
  const paidCell=(paid,rate)=>`${fmt(paid)} / ${fmt(x.usersPerGroup)}（${pct(rate)}）`;
  const refundCell=(count,paid,rate)=>`${fmt(count)} / ${fmt(paid)}（${pct(rate)}）`;
  const max=Math.max(1,r.hi*1.08);
  return panel('首页推荐改版 · A/B 实验评审',`<div class="experiment-summary">
    <span class="growth-note">独立离线模拟样本 · 模拟入组 2024.05.06–2024.06.02 · 全样本口径</span>
    <h3>支付用户率显著提升，建议继续小流量验证</h3>
    <p>对照组 <strong>${pct(r.control)}</strong> → 实验组 <strong>${pct(r.test)}</strong>，绝对提升 <strong>${pp(r.change)}</strong>。</p>
    <div class="experiment-release-checks">
      <strong>放量前的复查条件</strong>
      <p>全样本仅观察到 ${r.refundEvents} 个退款事件，净毛利和客诉待核验。现阶段继续小流量验证。</p>
      <ul>${experimentReleaseChecks(x.refundLimit).map(item=>`<li>${item}</li>`).join('')}</ul>
    </div>
    <button class="btn hero-primary" data-experiment-action>记录下一轮验证计划</button>
  </div>`)+
  panel('实验设计',table(['设计项','当前方案'],[
    ['实验假设','按车型适配调整首页推荐排序，提高支付用户率'],
    ['对照组','沿用原排序'],
    ['实验组','使用按车型适配调整后的排序'],
    ['分流机制',`按用户 1:1 分流，每组 ${fmt(x.usersPerGroup)} 人`],
    ['模拟入组周期','2024.05.06–2024.06.02（4 周）'],
    ['支付观察窗','入组后 7 日，末批观察截至 2024.06.09'],
    ['核心指标','至少支付一次的用户数 ÷ 分组用户数']
  ])+'<p class="growth-note">本页按实验分组用户统计。首页历史成果中的推荐流成单率按推荐入口曝光访问 PV 统计。</p>')+
  panel('实验结果',table(['核心指标','对照组','实验组','绝对变化'],[
    ['支付用户率',paidCell(x.controlPaid,r.control),paidCell(x.testPaid,r.test),pp(r.change)]
  ])+`<details class="matrix-detail"><summary>查看统计检验与置信区间</summary>
    <p>相对提升 +${pct(r.lift)} · <abbr title="假设两组真实支付率相同，观察到当前或更极端差异的概率">p-value</abbr> ≈ ${r.pValue.toExponential(2)} · ${r.pValue<.05?'差异达到统计显著':'差异无统计学意义'}</p>
    <p><abbr title="按对数风险比计算，用于量化相对提升估计的不确定性">95% 相对提升区间</abbr> +${pct(r.lo)} 至 +${pct(r.hi)}</p>
    <div class="metric-track" aria-hidden="true"><i style="margin-left:${100*r.lo/max}%;width:${100*(r.hi-r.lo)/max}%"></i></div>
    <p class="growth-note">双侧两比例 z 检验，显著性阈值 0.05；相对提升区间使用对数风险比近似。</p>
  </details>`)+
  experimentBreakdown()+
  panel('护栏与放量判断',table(['护栏','对照组','实验组','状态','复查要求'],[
    ['支付用户退款率',refundCell(x.controlRefunded,x.controlPaid,r.refundControl),refundCell(x.testRefunded,x.testPaid,r.refundTest),
      '<strong class="experiment-caution">证据不足，继续观察</strong>',`点估计上升 ${pp(r.refundChange)}，两组合计仅 ${r.refundEvents} 个退款事件。用相同售后观察窗复查退款增幅是否在 ${pp(x.refundLimit)} 的演示容忍线内。`],
    ['净毛利','待补','待补','待核验','补齐分组订单成本、退款金额及优惠补贴，按同一口径比较。'],
    ['客诉','待补','待补','待核验','补齐同一观察窗的分组客诉事件及分母，比较客诉率。']
  ])+'<p class="growth-note">支付用户退款率 = 发生退款的支付用户数 ÷ 支付用户数。退款点估计处于演示容忍线内，仍需扩大样本验证。</p>');
}
function experimentHandoff() {
  const x=recommendationExperiment,r=recommendationMetrics();
  return {
    source:'04 · 策略实验',
    evidence:`${x.name}：支付用户率 ${pct(r.control)} → ${pct(r.test)}（${pp(r.change)}，差异显著）；退款率点估计 ${pp(r.refundChange)}，合计 ${r.refundEvents} 个退款事件。净毛利与客诉待核验。`,
    draft:{
      action:'保持小流量验证，扩大退款观察样本，补齐两组净毛利与客诉数据后复评放量。',
      kpi:['复查全样本支付用户率与显著性。',...experimentReleaseChecks(x.refundLimit)].join(' ')
    }
  };
}
function caseReview() {
  return panel('推荐复盘 · 正向案例与止损情景',table(['复盘步骤','正向案例 · 车型适配推荐','止损案例 · 退款风险情景'],[
    ['业务痛点','推荐曝光后支付转化弱','转化上升，但售后可能抵消收益'],
    ['诊断假设','车型适配不足可能影响下单','退款集中于部分品类，需核对订单量和退款率'],
    ['实施方案','按车型适配召回并重排商品','保留原排序对照，检查高退款品类'],
    ['预期目标','提高支付用户率，退款增幅不超过 1.50 个百分点','退款或净毛利护栏未通过时暂停放量'],
    ['执行验证','对照组与实验组按用户分流，各 8,000 人','将退款和履约损失纳入复核'],
    ['数据结果','模拟支付用户率 0.69% → 1.85%，退款事件仅 5 个','假设净毛利增量低于新增投入，触发止损复查'],
    ['ROI 与收益','增量净毛利扣除新增投入后 ÷ 新增投入','对比退款损失、履约成本与转化增量'],
    ['反思','识别收益集中在哪些车型与入口','优先核验退款原因和观察窗，再决定是否重试']
  ])+'<p class="growth-note">右列为假设止损情景。ROI 需要实测增量净毛利和新增投入，当前案例不具备实测 ROI。演算示例：若新增净毛利 ¥12,000、投入 ¥8,000，则 ROI 为 50%；若净毛利仅 ¥6,000，同样投入下 ROI 为 −25%。</p>'+
  '<button class="btn" data-case-action>将复盘结论加入行动台账</button> <button class="btn" id="open-method-drawer">查看底层 Pandas / 算法逻辑</button><dialog class="method-drawer" id="method-drawer" aria-labelledby="method-drawer-title"><form method="dialog"><button class="btn">关闭</button></form><h3 id="method-drawer-title">成交归因 · Pandas 参考实现</h3><pre></pre></dialog>');
}
function actionLedger() {
  const sources=[...new Set(actions.map(r=>r.source))];
  const options=(values,current)=>values.map(x=>`<option${x===current?' selected':''}>${escapeHtml(x)}</option>`).join('');
  const rows=actions.flatMap((r,i)=>{
    if((ledgerFilters.status&&r.status!==ledgerFilters.status)||(ledgerFilters.source&&r.source!==ledgerFilters.source))return [];
    const source=/^0[456]/.test(r.source)?`<button class="linkbtn" data-action-source="${i}">${escapeHtml(r.source)} →</button>`:escapeHtml(r.source);
    return [[escapeHtml(r.action),source,escapeHtml(r.evidence||'—'),escapeHtml(r.owner),escapeHtml(r.kpi),escapeHtml(r.benefit||'待量化'),escapeHtml(r.due),
      `<select data-action-status="${i}" aria-label="行动 ${i+1} 推进状态">${options(actionStates,r.status)}</select>`]];
  });
  return panel('经营行动台账',`<div class="ledger-filters"><label>推进状态<select class="inputbox" data-ledger-filter="status"><option value="">全部</option>${options(actionStates,ledgerFilters.status)}</select></label>
    <label>来源模块<select class="inputbox" data-ledger-filter="source"><option value="">全部</option>${options(sources,ledgerFilters.source)}</select></label></div>`+
    (rows.length?table(['行动动作','问题来源','问题简述','责任类目／角色','验收指标','预期收益','复查日','推进状态'],rows):'<p>当前没有匹配的行动记录。可从 04 实验、05 诊断或 06 复盘带入证据。</p>')+
    '<p class="growth-note">台账保存在当前浏览器。点击问题来源可回看原分析；勾选趋势标记的行动按关联月份定位。</p>');
}
