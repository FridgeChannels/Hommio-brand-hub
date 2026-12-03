(() => {
  'use strict';
  const H=window.Hub;
  const dashboard='/brand/dashboard', analytics='/brand/analytics';
  const liveFulfillment=new URL(document.baseURI).pathname==='/brand-ui-assets/';
  const dateEnd='2026-12-02', number=n=>n.toLocaleString('en-US');
  const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(n);
  const dateLabel=s=>new Date(s+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
  const amazon=H.channel?.()==='amazon';
  const steps=[
    {key:'products',name:'Products',action:amazon?'Review Amazon catalog':'Import products',desc:amazon?'Review the products in your Amazon selling accounts.':'Import your catalog so products can be used in magnet experiences.',icon:'product',path:'/brand/resources/products'},
    {key:'rewards',name:'Coupons',action:'Import coupons',desc:'Add your coupons so households can unlock rewards.',icon:'ticket',path:'/brand/resources/rewards'},
    {key:'identity',name:'Brand identity',action:'Set brand identity',desc:'Choose the logo, color and type your households will see.',icon:'identity',path:'/brand/settings/identity'}
  ];
  const metrics=[
    ['households','Total households','households'],['active','Active households','activity'],
    ['revenueHouseholds','Revenue households (estimated)','revenueHouseholds'],['revenue','Verified attributed revenue','revenue']
  ];
  let expanded=!H.get('dashboard-seen',false);
  let selectedMetric='active';
  let fulfillment;
  const done=s=>H.get('setup-'+s.key,false);
  const range=()=>[7,30,90].includes(Number(H.ctx.query.get('days')))?Number(H.ctx.query.get('days')):30;
  H.action('dash-setup',()=>{expanded=!expanded;H.render();});
  H.action('dash-range',el=>H.go(dashboard+'?days='+el.value));
  H.action('dash-metric',el=>{selectedMetric=el.value;H.render();document.getElementById('dashboard-series')?.focus({preventScroll:true});});
  function setupPanel(){
    const count=steps.filter(done).length,next=steps.find(s=>!done(s));
    if(!next)return '';
    if(!expanded)return '<div class="setup-reminder">'+H.icon('layers',17)+'<strong>Workspace setup</strong><span>'+count+' of 3 complete</span>'+H.button('View checklist','dash-setup',{variant:'ghost'})+'</div>';
    const check=steps.map(s=>'<a class="setup-step" href="'+H.href(s.path+'?setup=1')+'"><span class="step-glyph">'+H.icon(done(s)?'check':s.icon,16)+'</span><span><strong>'+s.name+'</strong><small>'+(done(s)?'Complete':s.key===next.key?'Up next':'To do')+'</small></span>'+H.icon('chevron-right',14)+'</a>').join('');
    return '<section class="setup-panel"><div class="setup-banner"><div class="setup-copy"><div class="setup-label"><span>'+H.icon('layers',15)+'Workspace setup</span><span class="setup-count">'+count+' of 3 complete</span></div><h2>Welcome to Brand Hub.</h2><p>'+next.desc+'</p><a class="btn primary hero-btn" href="'+H.href(next.path+'?setup=1')+'">'+next.action+H.icon('arrow-right',15)+'</a></div><figure class="setup-photo"><img src="./fieldwork-cards.webp" alt="Printed Fieldwork Coffee magnet cards">'+H.mockTag('Illustrative magnet design for the sample brand')+'</figure></div><div class="setup-steps">'+check+'</div></section>';
  }
  function metricCards(stats,previous,days){
    return '<div class="kpi-grid">'+metrics.map(([key,label,ico])=>{
      const diff=previous&&previous[key]?(stats[key]-previous[key])/previous[key]*100:null;
      const delta=diff===null?'':'<span class="delta '+(diff<0?'lower':'higher')+'">'+H.icon(diff<0?'arrow-down':'arrow-up',10)+Math.abs(diff).toFixed(1)+'%</span><span class="delta-context">vs prior '+days+'d</span>';
      return '<article class="kpi" data-metric="'+key+'"><div class="kpi-label"><span class="metric-icon">'+H.icon(ico,15)+'</span><h3>'+label+'</h3></div><strong>'+(key==='revenue'?money(stats[key]):number(stats[key]))+'</strong><div class="kpi-foot">'+(delta||'<span class="delta-context">Selected period</span>')+'</div></article>';
    }).join('')+'</div>';
  }
  function chart(series,key){
    const width=600,height=138,left=38,right=12,top=12,bottom=24;
    const vals=series.map(s=>s[key]),peak=Math.max(...vals,1);
    const increment=Math.pow(10,Math.floor(Math.log10(peak)))/2;
    const max=Math.ceil(peak/(3*increment))*3*increment;
    const px=i=>left+i*(width-left-right)/Math.max(series.length-1,1);
    const py=v=>height-bottom-v/max*(height-bottom-top);
    const pts=vals.map((v,i)=>[px(i).toFixed(1),py(v).toFixed(1)]);
    const path='M'+pts.map(p=>p.join(' ')).join(' L');
    const axis=[0,1,2,3].map(i=>{
      const val=i*max/3,y=py(val);
      return '<line x1="'+left+'" x2="'+(width-right)+'" y1="'+y+'" y2="'+y+'" class="guide"/><text x="'+(left-10)+'" y="'+(y+4)+'" text-anchor="end">'+number(val)+'</text>';
    }).join('');
    const stamps=[0,.25,.5,.75,1].map((f,i)=>{const j=Math.round((series.length-1)*f);return '<text x="'+px(j)+'" y="'+(height-3)+'" text-anchor="'+(i===0?'start':i===4?'end':'middle')+'">'+dateLabel(series[j].date)+'</text>';}).join('');
    const marks=pts.map(([x,y],i)=>'<circle cx="'+x+'" cy="'+y+'" r="6"><title>'+dateLabel(series[i].date)+' · '+number(vals[i])+'</title></circle>').join('');
    return '<svg viewBox="0 0 '+width+' '+height+'" class="household-chart" role="img" aria-label="'+H.h(metrics.find(m=>m[0]===key)[1])+' per day from '+dateLabel(series[0].date)+' through '+dateLabel(series.at(-1).date)+'">'+axis+'<path class="chart-area" d="'+path+' L '+pts.at(-1)[0]+' '+py(0)+' L '+pts[0][0]+' '+py(0)+' Z"/><path class="chart-line" d="'+path+'"/>'+marks+stamps+'</svg>';
  }
  function trendPanel(series){
    const options=metrics.filter(m=>m[0]!=='revenue').map(([key,label])=>'<option '+(key===selectedMetric?'selected ':'')+'value="'+key+'">'+label+'</option>').join('');
    return '<section class="panel trend-panel"><div class="panel-head"><div class="mock-heading"><h2>Household activity</h2>'+H.mockTag('Daily counts come from simulated household activity.')+'</div><select id="dashboard-series" aria-label="Chart metric" data-change="dash-metric">'+options+'</select></div>'+chart(series,selectedMetric)+'<div class="trend-foot"><span><i></i>Daily households</span><a href="'+H.href(analytics)+'">View analytics '+H.icon('arrow-right',13)+'</a></div></section>';
  }
  function textLink(label,path){return '<a class="text-link" href="'+H.href(path)+'">'+label+H.icon('arrow-right',14)+'</a>';}
  function campaignsPanel(data){
    return '<section class="panel live-panel"><div class="panel-head"><div class="mock-heading"><h2>Campaign overview</h2>'+H.mockTag('Audience counts and campaign delivery states are simulated.')+'</div>'+textLink('View campaigns','/brand/magnets/campaigns')+'</div><div class="live-list">'+data.slice(0,3).map(c=>'<a href="'+H.href('/brand/magnets/campaigns/'+c.id)+'" class="live-row"><span class="live-glyph">'+H.icon('flag',16)+'</span><span class="live-name"><strong>'+H.h(c.name)+'</strong><small>'+number(c.matched)+' matched households</small></span>'+H.badge(c.status,c.status==='Active'?'green':c.status==='Scheduled'?'amber':'neutral')+'</a>').join('')+'</div></section>';
  }
  function fulfillmentMessage(key){
    const source=fulfillment?.[key];
    if(!source)return '<p role="status">Loading '+key+'…</p>';
    if(source.error)return '<p role="alert">Could not load '+key+'.</p>'+(source.error===401?H.link('Sign in','/login'):'');
    return '<p role="status">No '+key+' for this channel.</p>';
  }
  const stageLabel=stage=>String(stage||'').replaceAll('_',' ').replace(/\b\w/g,letter=>letter.toUpperCase());
  function orderPanel(data){
    const rows=data.slice(0,3).map(o=>'<tr><td><a class="order-link" href="'+H.href('/brand/orders/'+encodeURIComponent(o.id))+'">'+H.h(o.id)+H.icon('arrow-up-right',12)+'</a></td><td>'+number(o.quantity)+'</td><td>'+(o.date?dateLabel(o.date):'—')+'</td><td>'+(o.status?H.badge(o.status,['Delivered','Completed'].includes(o.status)?'green':'amber'):'—')+'</td></tr>').join('');
    const table='<div class="table-scroll"><table class="data-table"><thead><tr><th>Order</th><th>Quantity</th><th>Order date</th><th>Status</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
    return '<section class="panel"><div class="panel-head"><div class="mock-heading"><h2>Recent orders</h2>'+(liveFulfillment?'':H.mockTag('Example orders, purchase quantities, dates and delivery states.'))+'</div>'+textLink('View orders','/brand/orders')+'</div>'+(rows||!liveFulfillment?table:fulfillmentMessage('orders'))+'</section>';
  }
  function batchPanel(data){
    const rows=data.slice(0,3).map(b=>{
      const count=number(b.quantity)+(b.quantity===1?' card':' cards');
      return '<a class="live-row" href="'+H.href('/brand/magnets/batches/'+encodeURIComponent(b.id))+'"><span class="live-glyph">'+H.icon('layers',16)+'</span><span class="live-name"><strong>'+H.h(b.id)+'</strong><small>'+H.h(b.name)+' · '+count+'</small></span>'+(b.status?H.badge(b.status,['Published','Delivered','Completed'].includes(b.status)?'green':'amber'):'')+'</a>';
    }).join('');
    return '<section class="panel"><div class="panel-head"><div class="mock-heading"><h2>Batch overview</h2>'+(liveFulfillment?'':H.mockTag('Sample batch records, card quantities and publication states.'))+'</div>'+textLink('View batches','/brand/magnets/batches')+'</div><div class="live-list">'+(rows||(liveFulfillment?fulfillmentMessage('batches'):''))+'</div></section>';
  }
  function dashboardFulfillment(){
    const orders=(fulfillment?.orders?.data||[]).map(order=>({
      ...order,date:order.createdAt?.slice(0,10),status:stageLabel(order.stage)
    }));
    const byId=new Map(orders.map(order=>[order.id,order]));
    const batches=(fulfillment?.batches?.data||[]).flatMap(order=>order.boxes.map(box=>({
      id:box.id,name:byId.get(order.id)?.template||'Order '+order.id,
      quantity:box.sns.length,status:byId.get(order.id)?.status
    })));
    return {orders,batches};
  }
  async function readDashboardFulfillment(session,key){
    try{
      const response=await fetch('/api/admin/'+key+'?channel='+encodeURIComponent(session.channel),{
        credentials:'same-origin',cache:'no-store',signal:session.controller.signal
      });
      if(!response.ok){
        session[key]={error:response.status};
      }else{
        const result=await response.json();
        if(result.channel!==session.channel||!Array.isArray(result.orders))throw new Error('Invalid fulfillment response');
        session[key]={data:result.orders};
      }
    }catch{
      session[key]={error:true};
    }
    if(fulfillment===session)H.render();
  }
  H.afterRender(({path})=>{
    if(!liveFulfillment)return;
    if(path!==dashboard){
      fulfillment?.controller.abort();
      fulfillment=undefined;
      return;
    }
    if(fulfillment)return;
    fulfillment={channel:H.channel(),controller:new AbortController()};
    void readDashboardFulfillment(fulfillment,'orders');
    void readDashboardFulfillment(fulfillment,'batches');
  });
  H.page(dashboard,()=>{
    const days=range(),summary=H.magnetSummary(),series=H.insightSeries(days);
    const {orders,batches}=liveFulfillment?dashboardFulfillment():summary;
    H.set('dashboard-seen',true);
    const date='<label class="period">'+H.icon('calendar',15)+'<select aria-label="Dashboard reporting period" data-change="dash-range">'+[7,30,90].map(n=>'<option value="'+n+'" '+(days===n?'selected':'')+'>Last '+n+' days</option>').join('')+'</select></label>';
    const metricsHeader='<div class="overview-heading"><div class="mock-heading"><h2>Performance overview</h2>'+H.mockTag('All four metrics, their changes and the reporting dates use simulated activity.')+'</div><span>'+dateLabel(series[0].date)+' – '+dateLabel(dateEnd)+', 2026</span></div>';
    return H.head({title:'Brand overview',desc:'Households, magnet experiences and verified revenue for '+(H.get('identity',{}).name||'Fieldwork Coffee')+'.',actions:date})+setupPanel()+metricsHeader+metricCards(H.insightTotals(days),days<=30?H.insightTotals(days,days):null,days)+'<div class="home-grid">'+trendPanel(series)+campaignsPanel(summary.campaigns)+orderPanel(orders)+batchPanel(batches)+'</div>';
  });
  H.render();
})();
