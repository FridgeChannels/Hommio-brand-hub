/* V1.1 Analytics and Settings. The standalone design uses local samples. */
(() => {
  'use strict';
  const H = window.Hub;
  const mockTag = scope => H.mockTag?.(scope) || '';
  const base = '/brand';
  const channel = () => H.channel?.() === 'amazon' ? 'amazon' : 'dtc';
  const channelName = () => channel()==='amazon' ? 'Amazon' : 'DTC';
  const liveSettings = () => typeof document!=='undefined' && new URL(document.baseURI).pathname==='/brand-ui-assets/';
  const sampleVersion = () => Number(H.get('report-sample-version',0)) || 0;
  const endDate = Date.UTC(2026, 11, 2);
  const dayMs = 86400000;
  const number = new Intl.NumberFormat('en-US');
  const dateFmt = new Intl.DateTimeFormat('en-US', {month:'short',day:'numeric',timeZone:'UTC'});
  const sampleDays=90;
  const isoDay = time => new Date(time).toISOString().slice(0,10);
  const firstReportDay=isoDay(endDate-(sampleDays-1)*dayMs), lastReportDay=isoDay(endDate);
  const count = x => number.format(x);
  const percent = v => (Math.round(v * 1000) / 10).toLocaleString('en-US') + '%';
  const ratio = (a,b) => b ? a / b : 0;
  const unique = (rows,key) => new Set(rows.map(row => row[key])).size;
  const sum = (rows,key) => rows.reduce((n,row) => n + row[key], 0);
  const h = s => H.h(String(s ?? ''));
  const by = (rows, fn) => {
    const map = new Map();
    for (const row of rows) {
      const key = fn(row);
      if (!map.has(key)) map.set(key,[]);
      map.get(key).push(row);
    }
    return Array.from(map.entries());
  };
  const terms = ['morning blend','whole beans','cold brew','espresso beans','decaf roast','gift subscription'];
  const missingTerms = new Set(['cold brew','gift subscription']);
  const answers = ['Pour-over','Espresso','French press'];
  function generator(seed) {
    let n = seed >>> 0;
    return () => ((n = (Math.imul(n,1664525) + 1013904223) >>> 0) / 4294967296);
  }
  // Stable household and order identifiers make every aggregation reproducible.
  // Attributes belong to the observation, while a household's physical batch stays fixed.
  let eventCache;
  let eventCacheKey='';
  function events() {
    const key=channel()+'/'+sampleVersion();
    if (eventCacheKey===key && eventCache) return eventCache;
    eventCacheKey=key;
    const amazon=channel()==='amazon';
    const random = generator((amazon?142:88)+sampleVersion()*39);
    const rows = [];
    for (let day = amazon ? 1 : sampleDays-1; day >= 0; day--) {
      const daily = Math.round(120 + (90-day)*0.7 + Math.cos(day * .7)*22 + random()*35);
      for (let i = 0; i < daily; i++) {
        // BAT-021 shipped in August. Later deliveries become visible on their actual dates.
        const cohortRoll = random();
        const batchIndex = amazon ? 0 : day <= 1 && cohortRoll < .34 ? 0 : day <= 25 && cohortRoll < .45 ? 2 : 3;
        const [firstHousehold,quantity] = amazon ? [1,1500] : {0:[1,2400],2:[3601,600],3:[4201,4000]}[batchIndex];
        const household = firstHousehold + Math.floor(random() * quantity);
        const morningBrewer = (household-firstHousehold+batchIndex)%3===0;
        const active = random() < .65;
        const productIndex = Math.floor(random() * 3);
        const campaignIndex = day <= 12 && morningBrewer ? 0 : -1;
        // Preserve the household event sequence that earlier saved sample reports
        // used. The two draws formerly attached a sale to a household; monetary
        // data now comes only from the channel report.
        const skipLegacySale=active && random()<(.085-productIndex*.012);
        if(skipLegacySale)random();
        const search = active && random() < .38;
        const term = terms[Math.floor(random() * terms.length)];
        const matched = search && !missingTerms.has(term);
        const impression = active ? 1 + Math.floor(random()*3) : 0;
        const click = impression && random() < (.53 - productIndex*.12) ? 1 : 0;
        const tool = active && random()<.45;
        const survey = tool && random()<.63;
        const completion = survey && random()<.82;
        const post = active && random()<.35;
        const actions = active && random()<.43 ? 1 : 0;
        const unlock = actions && random()<.36;
        const claim = unlock && random()<.7;
        if(skipLegacySale)random();
        const sn=(amazon?'AMZ-SN-':'SN-')+String(household).padStart(5,'0');
        rows.push({day,household,batchId:H.magnetBatchForSerial?.(sn),campaignIndex,productIndex,
          rewardIndex:amazon?0:household % 2,postIndex:amazon?0:household % 2,surveyIndex:0,
          active: +active,
          impression, click,redirect:click && random()<.84 ? 1 : 0,
          search:+search,term,matched:+matched,searchRedirect:matched && random()<.79 ? 1 : 0,
          tool:+tool,survey:+survey,completion:+completion,answer:answers[household%3],
          post:+post,postClick:post && random()<.37 ? 1 : 0,interaction:post ? 1+Math.floor(random()*3) : 0,
          actions,points:actions * 10,unlock:+unlock,claim:+claim,use:claim && random()<.51 ? 1 : 0});
      }
    }
    return eventCache = rows;
  }
  function firstCouponStoreVisits(rows) {
    const claimed=new Set(), visits=new Map();
    for(const row of rows){
      if(row.claim)claimed.add(row.household);
      if((row.use || row.redirect) && claimed.has(row.household) && !visits.has(row.household))visits.set(row.household,row.day);
    }
    return visits;
  }
  function totals(rows) {
    const repeatHouseholds=firstCouponStoreVisits(rows);
    const activeCount=unique(rows.filter(r=>r.active),'household');
    const impressions = sum(rows,'impression'), clicks = sum(rows,'click'), searches = sum(rows,'search');
    const starts = sum(rows,'survey'), completions = sum(rows,'completion');
    return {
      households:unique(rows,'household'), active:activeCount,revenueHouseholds:repeatHouseholds.size,
      impressions,clicks,redirects:sum(rows,'redirect'),clickRate:ratio(clicks,impressions),
      searches,matchRate:ratio(sum(rows,'matched'),searches),redirectRate:ratio(sum(rows,'searchRedirect'),searches),misses:searches-sum(rows,'matched'),
      tools:sum(rows,'tool'),starts,completions,completionRate:ratio(completions,starts),
      posts:unique(rows.filter(r=>r.post),'postIndex'),interactions:sum(rows,'interaction'),postClicks:sum(rows,'postClick'),
      points:sum(rows,'points'),actions:sum(rows,'actions'),unlocks:sum(rows,'unlock'),claims:sum(rows,'claim'),uses:sum(rows,'use'),
      repeatRate:activeCount?repeatHouseholds.size/activeCount:null
    };
  }
  function inRange(rows, days,offset) {return rows.filter(r=>r.day >= offset && r.day < offset + days);}
  // A report belongs to a platform, channel and date. There are deliberately no
  // card, batch, campaign, customer or product identifiers on these records.
  function channelReport(day){
    const seed=(channel()==='amazon'?271:193)+sampleVersion()*11;
    const orders=3+(day*29+seed)%12;
    return {orders, revenue:orders*(24+(day*7+seed)%15)};
  }
  function attributed(days,offset=0){
    const result={orders:0,revenue:0};
    for(let day=offset;day<offset+days;day++){
      const row=channelReport(day);result.orders+=row.orders;result.revenue+=row.revenue;
    }
    return result;
  }
  H.insightTotals = (days=30,offset=0) => ({...totals(inRange(events(), days,offset)),...attributed(days,offset)});
  function series(rows,days,offset=0) {
    const daysMap = new Map(by(rows,r=>r.day));
    return Array.from({length:days},(_,i)=>{
      const day=offset + days-i-1, date = new Date(endDate-day*dayMs).toISOString().slice(0,10);
      return {date,...totals(daysMap.get(day)||[]),...channelReport(day)};
    });
  }
  H.insightSeries = (days=30,offset=0) => series(inRange(events(),days,offset),days,offset);
  const fullDate = new Intl.DateTimeFormat('en-US', {month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
  const amount = new Intl.NumberFormat('en-US', {minimumFractionDigits:2, maximumFractionDigits:2});
  const formatDate = date => fullDate.format(new Date(date));
  const currencyAmount = (value,currency) => currency+' '+amount.format(value);
  const dateSpan = (start,end) => start===end ? formatDate(start) : formatDate(start)+' – '+formatDate(end);

  function trendChart(points, label, {kind='line', caption=label, format=count, formatAxis=format}={}) {
    if(!points?.length) return '';
    const width=520, top=4, bottom=68;
    const maximum=Math.max(0,...points.map(point=>point.value));
    const y=value=>bottom-(bottom-top)*value/(maximum||1);
    const span=width/points.length;
    const x=index=>span*(index+.5);
    const barWidth=Math.min(24,span*.67);
    const shape=kind==='bar' ? points.map((point,index)=>
      '<rect class="in-trend-bar" x="'+(x(index)-barWidth/2)+'" y="'+y(point.value)+'" width="'+barWidth+'" height="'+(bottom-y(point.value))+'"/>').join('') :
      (points.length===1 ? '<line class="in-line" x1="'+(x(0)-2)+'" x2="'+(x(0)+2)+'" y1="'+y(points[0].value)+'" y2="'+y(points[0].value)+'"/>' :
        '<polyline class="in-line" points="'+points.map((point,index)=>x(index)+','+y(point.value)).join(' ')+'"/>');
    const pointLabel=point=>formatDate(point.date)+' · '+format(point.value);
    const latest=points.at(-1);
    const dates=[...new Set([0,Math.floor((points.length-1)/2),points.length-1])];
    return '<figure class="in-chart" data-chart-kind="'+kind+'"><figcaption>'+h(caption)+'</figcaption>'+
      '<div class="in-chart-grid"><div class="in-chart-axis" aria-hidden="true"><span>'+h(formatAxis(maximum))+'</span><span>0</span></div>'+
      '<div class="in-chart-plot"><svg viewBox="0 0 '+width+' 72" preserveAspectRatio="none" role="img" aria-label="'+h(label)+' trend">'+
      '<path class="in-guide" d="M0 '+top+'H'+width+' M0 '+bottom+'H'+width+'"/>'+shape+'</svg>'+
      '<div class="in-chart-targets" role="group" aria-label="'+h(caption)+' data points">'+points.map((point,index)=>
        '<button type="button" tabindex="'+(index===points.length-1?'0':'-1')+'" aria-label="'+h(pointLabel(point))+
        '" style="--chart-y:'+(y(point.value)/72*100)+'%"></button>').join('')+'</div></div>'+
      '<div class="in-chart-dates" aria-hidden="true" style="--date-columns:'+points.length+'">'+dates.map(index=>
        '<span style="grid-column:'+(index+1)+'">'+h(dateFmt.format(new Date(points[index].date)))+'</span>').join('')+'</div></div>'+
      '<output aria-live="off">'+h(pointLabel(latest))+'</output></figure>';
  }

  H.afterRender?.(()=>{
    document.querySelectorAll('.in-chart').forEach(chart=>{
      const targets=[...chart.querySelectorAll('button')];
      const output=chart.querySelector('output');
      let selected=targets.findIndex(target=>target.tabIndex===0);
      const show=target=>{
        chart.querySelector('[data-chart-current]')?.removeAttribute('data-chart-current');
        target.setAttribute('data-chart-current','');
        output.value=target.getAttribute('aria-label');
      };
      show(targets[selected]);
      targets.forEach((target,index)=>{
        target.addEventListener('pointerenter',()=>show(target));
        target.addEventListener('focus',()=>{
          targets[selected].tabIndex=-1;
          selected=index;
          target.tabIndex=0;
          show(target);
        });
        target.addEventListener('keydown',event=>{
          const next={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:targets.length-1}[event.key];
          if(next===undefined)return;
          event.preventDefault();
          targets[Math.max(0,Math.min(targets.length-1,next))].focus();
        });
      });
      chart.addEventListener('pointerleave',()=>show(targets[selected]));
    });
  });

  H.action('in-sort-analytics',button=>sortAnalytics(button));
  function sortAnalytics(button,restore){
    const header=button.closest('th');
    const index=header.cellIndex;
    const direction=restore||(header.getAttribute('aria-sort')==='descending'?'ascending':'descending');
    const table=button.closest('table');
    table.querySelector('th[aria-sort]')?.removeAttribute('aria-sort');
    header.setAttribute('aria-sort',direction);
    const value=row=>row.cells[index].dataset.sortValue;
    const numeric=header.dataset.numeric!==undefined;
    const rows=[...table.tBodies[0].rows];
    rows.sort((a,b)=>{
      const first=value(a),second=value(b);
      if(first==null||second==null)return Number(first==null)-Number(second==null);
      const order=numeric?Number(first)-Number(second):first.localeCompare(second);
      return direction==='ascending'?order:-order;
    });
    table.tBodies[0].append(...rows);
    report?.sorts.set(table.getAttribute('aria-label'),{index,direction});
  }

  H.analyticsTable=(label,columns,rows,sortIndex)=>'<div class="table-scroll in-analytics-table" role="region" tabindex="0" aria-label="'+h(label)+'">'+
    '<table class="data-table" aria-label="'+h(label)+'"><thead><tr>'+columns.map(([title,description,numeric,sortable=true],index)=>
      H.columnHeader(title,description,{
        'data-numeric':Boolean(numeric),'aria-sort':index===sortIndex?'descending':undefined,
        content:sortable?'<button type="button" class="in-sort-trigger" data-do="in-sort-analytics">'+h(title)+'<span aria-hidden="true"></span></button>':h(title)
      })).join('')+
    '</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map((cell,index)=>{
      const tag=index===0?'th':'td';
      const value=cell?.value ?? cell;
      const key=cell?.sort ?? value;
      return '<'+tag+(index===0?' scope="row"':'')+(columns[index][2]?' data-numeric':'')+
        (key==null||typeof key==='object'?'':' data-sort-value="'+h(key)+'"')+'>'+
        (cell?.html ?? (value==null?'—':h(typeof value==='number'?count(value):value)))+'</'+tag+'>';
    }).join('')+'</tr>').join('')+'</tbody></table></div>';

  function barList(items,format=count) {
    const max=Math.max(1,...items.map(item=>item.value));
    return '<ul class="in-rank-bars">'+items.map(item=>'<li><span>'+h(item.label)+'</span>'+
      '<meter aria-hidden="true" min="0" max="'+max+'" value="'+item.value+'"></meter>'+
      '<span class="in-bar-value">'+h(format(item.value,item))+'</span></li>').join('')+'</ul>';
  }
  const library=window.MetricLibrary;
  const metricTitles={
    revenue_household:'Coupon-to-store households',
    cumulative_revenue:'Attributed revenue',
    coupon_funnel:'Coupon activity'
  };
  const metricNotes={
    repeat_visit_rate:'Visiting cards with two or more Amazon visits in this period.',
    amazon_jump:'Outbound clicks to Amazon, including repeat visits.',
    active_household:'One count per card in the period.',
    revenue_household:'Cards that claimed a coupon and then visited the store.',
    cumulative_revenue:'Channel attribution report.',
    survey_completion:'Completed submissions across all surveys.',
    points_issued:'Points issued from Hommio actions.'
  };
  const removedCommunityMetrics = new Set(['related_product_clicks', 'synced_posts']);
  function reportBoards() {
    const live=liveSettings();
    const catalog=library.catalogFor(channel()).filter(metric=>
      metric.board!=='Business' && (live||!removedCommunityMetrics.has(metric.key)));
    return library.layoutBoards(catalog.map(metric=>metric.key),catalog);
  }
  H.action('in-refresh-sample',()=>{
    if(liveSettings())return;
    const version=sampleVersion()===1?2:1;
    H.set('report-sample-version',version);
    H.render();H.toast(channelName()+' sample activity and channel report updated.');
  });
  const providerName=source=>({shopify:'Shopify',amazon_attribution:'Amazon Attribution'})[source]||source;
  const ratioText=(numerator,denominator)=>denominator>0?percent(numerator/denominator):'—';
  const sortedBy=(rows,field)=>[...rows].sort((a,b)=>b[field]-a[field] || a.label.localeCompare(b.label));
  const percentCell=(numerator,denominator)=>denominator>0?
    {value:ratioText(numerator,denominator),sort:numerator/denominator}:null;

  function reportSummary(reports) {
    if(!reports.length)return {
      status:'No report yet',note:providerName(channel()==='dtc'?'shopify':'amazon_attribution')
    };
    const ordered=[...reports].sort((a,b)=>a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
    const currency=ordered[0].currency;
    const sources=[...new Set(ordered.map(row=>providerName(row.source)))].join(' · ');
    const mixed=ordered.some(row=>row.currency!==currency);
    const overlap=ordered.some((row,index)=>index>0 && row.start<=ordered[index-1].end);
    const contiguous=ordered.every((row,index)=>index===0 || Date.parse(row.start)-Date.parse(ordered[index-1].end)===dayMs);
    const format=value=>currencyAmount(value,currency);
    let cents=0;
    const cumulative=ordered.map(row=>{
      cents+=Math.round(row.revenue*100);
      return {date:row.end,value:cents/100};
    });
    const coverage=contiguous?dateSpan(ordered[0].start,ordered.at(-1).end):count(ordered.length)+' report periods';
    return mixed||overlap ? {status:mixed?'Multiple report currencies':'Overlapping report periods',note:sources} :
      {value:format(cents/100),note:sources+' · '+coverage,
        content:contiguous&&ordered.length>1?trendChart(cumulative,'Attributed revenue',{caption:'Cumulative by report period',format,formatAxis:count}):''};
  }

  function searchViews({searches,hits,misses,series,terms,jumps,jumpRate}) {
    const ranked=sortedBy(terms,'searches');
    const missed=sortedBy(terms.filter(term=>term.misses>0),'misses');
    const fraction=(num)=>({value:ratioText(num,searches),note:searches?
      count(num)+' / '+count(searches)+' searches':'No searches in this period'});
    const searchTerm=['Search term','The query submitted by a shopper in the selected period.'];
    const searchCount=['Searches','The number of times shoppers submitted this query in the selected period.',true];
    const fullList=ranked.length>1?'<details class="in-full-list"><summary>All search terms</summary>'+
      H.analyticsTable('All search terms',[searchTerm,searchCount],ranked.map(term=>[term.label,term.searches]),1)+'</details>':'';
    return {
      search_volume:{value:count(searches),content:searches?trendChart(series,'Search volume',{kind:'bar',caption:'Searches by day'}):''},
      search_hit_rate:fraction(hits),
      ...(jumpRate?{search_jump_rate:{
        value:ratioText(jumpRate.numerator,jumpRate.denominator),
        note:count(jumpRate.numerator)+' / '+count(jumpRate.denominator)+' tracked searches'
      }}:jumps==null?{}:{search_jump_rate:fraction(jumps)}),
      top_search_terms:ranked.length ? {content:barList(ranked.slice(0,8).map(term=>({label:term.label,value:term.searches})))+fullList} :
        {status:searches?'No search terms available':'No searches in this period'},
      no_result_searches:{value:count(misses),unit:'searches',
        content:missed.length?H.analyticsTable('No-result search terms',[
          searchTerm,['No results','The number of times this query returned no results.',true],searchCount,
          ['No-result rate','The percentage of searches for this query that returned no results.',true]
        ],
          missed.map(term=>[term.label,term.misses,term.searches,percentCell(term.misses,term.searches)]),1):''}
    };
  }

  function surveyResults(questions) {
    return questions.map(question=>{
      const responses=count(question.total)+' responses';
      const detail=question.kind==='text' ?
        '<ul class="in-survey-answers">'+question.answers.map(answer=>'<li>'+h(answer)+'</li>').join('')+'</ul>' :
        question.kind==='rating' ? '<div class="in-rating-chart" data-chart-kind="bar">'+question.answers.map(answer=>
          '<div><span>'+h(count(answer.value))+'</span><meter aria-hidden="true" min="0" max="'+Math.max(1,question.total)+'" value="'+answer.value+
          '"></meter><span>'+h(answer.label)+'</span></div>').join('')+'</div>' :
          barList(sortedBy(question.answers,'value'),value=>count(value)+' · '+ratioText(value,question.total));
      return '<section class="in-survey-question"><h4>'+h(question.label)+'</h4><p>'+h(responses)+'</p>'+detail+'</section>';
    }).join('');
  }

  function productRanking(products) {
    const ranked=sortedBy(products||[],'clicks');
    const sortable=ranked.length>0;
    const hasImpressions=ranked.some(product=>product.impressions!=null);
    const columns=[
      ['Product','A product in the current channel catalog.',false,sortable],
      ['Impression','The number of times this product was shown in the report period.',true,hasImpressions],
      ['Click','The number of clicks on this product in the report period.',true,sortable],
      ['Jump','The number of recorded visits to the product destination in the report period.',true,sortable],
      [channel()==='amazon'?'Jump rate':'Conversion rate','The number of jumps divided by product clicks. It is unavailable when there are no clicks.',true,sortable]
    ];
    const table=H.analyticsTable('Product ranking',columns,
      ranked.map(({label,impressions,clicks,visits})=>[label,impressions,clicks,visits,percentCell(visits,clicks)]),sortable?2:undefined);
    if(products===null)return {status:H.loadError('the product catalog'),
      content:table+'<div class="in-full-list">'+H.button('Retry product ranking','in-retry-analytics')+'</div>'};
    if(!sortable)return {status:'No products in this channel.',content:table};
    const rate=channel()==='amazon'?'Jump rate is Amazon visits divided by product clicks.':'Conversion rate is Jump ÷ Click and is unavailable when a product has no clicks.';
    return {content:table,note:(hasImpressions?'':'No impression data is available for this period. ')+rate};
  }

  function couponStages(coupon) {
    const stages=[['Unlocked',coupon.unlocks],['Claimed',coupon.claims],['Store visits with a coupon',coupon.storeVisits]];
    const linked=coupon.linked===true;
    return '<dl class="in-coupon-stages"'+(linked?' data-chart-kind="funnel"':'')+'>'+stages.map(([label,value],index)=>{
      const previous=stages[index-1]?.[1];
      return '<div><dt>'+label+'</dt><dd>'+h(value==null?'Awaiting data source':count(value))+'</dd>'+
        (linked?'<meter aria-hidden="true" min="0" max="'+Math.max(1,stages[0][1])+'" value="'+value+'"></meter>':'')+
        (linked&&index>0?'<dd class="in-stage-rate">'+h(ratioText(value,previous))+' of previous stage</dd>':'')+'</div>';
    }).join('')+'</dl>';
  }

  function metricViews({readings=[],productTracking,reports,search,survey,coupon,products,tools,points,actions}={}) {
    const values=Object.fromEntries(readings.map(reading=>[reading.key,reading.display!=null
      ? {value:/^\d+$/.test(reading.display)?count(Number(reading.display)):reading.display}
      : reading.state==='no_activity'?{value:'0'}:{status:reading.note}]));
    const active=readings.find(reading=>reading.key==='active_household');
    const store=readings.find(reading=>reading.key==='revenue_household');
    const exposure=readings.find(reading=>reading.key==='product_impressions');
    const actionItems=actions ?? readings.find(reading=>reading.key==='points_action_completion')?.items;
    const views={
      ...values,
      ...(store?{revenue_household:{...values.revenue_household,estimate:true,
        content:trendChart(store.series,'Coupon-to-store households',{kind:'bar',caption:'First store visits after claiming, by day'})}}:{}),
      ...(active?{active_household:{...values.active_household,
        content:trendChart(active.series,channel()==='amazon'?'Active cards':'Active Household',{caption:'Daily active cards'})}}:{}),
      ...(exposure?{product_impressions:{...values.product_impressions,unit:'impressions',
        content:trendChart(exposure.series,'Product impressions',{caption:'Impressions by day'})}}:{}),
      ...(reports?{cumulative_revenue:reportSummary(reports)}:{}),
      ...(search?searchViews(search):{}),
      ...(survey?.unavailable?{
        survey_completion:{status:'Survey data unavailable. Refresh to retry.'},
        survey_results:{status:'Survey data unavailable. Refresh to retry.'}
      }:survey?{survey_completion:{value:count(survey.completed),unit:'submissions',
        content:survey.completed?trendChart(survey.series,'Survey submissions',{kind:'bar',caption:'Submissions by day'}):''}}:{}),
      ...(survey?.questions && !survey.unavailable?{survey_results:survey.questions.length?{content:surveyResults(survey.questions)}:
        {status:'No survey results in this period'}}:{}),
      ...(coupon?{coupon_funnel:{content:couponStages(coupon)}}:{}),
      ...(products!==undefined?{product_ranking:productRanking(products)}:{}),
      ...(tools?{tool_usage:tools.length?{content:barList(sortedBy(tools,'value'))}:{status:'No tool activity in this period'}}:{}),
      ...(points?{points_issued:points.status?{status:points.status}:{value:count(points.total),unit:'pts',
        content:points.total?trendChart(points.series,'Points issued',{kind:'bar',caption:'Points issued by day'}):''}}:{}),
      ...(actionItems?{points_action_completion:actionItems.length?{content:barList(sortedBy(actionItems,'value'))}:{status:'No completed actions in this period'}}:{})
    };
    if(channel()==='amazon' && reports){
      const complete=reports.length && reports.every(row=>Number.isFinite(row.orders)) && !reports.some((row,i)=>
        reports.some((other,j)=>j<i && row.start<=other.end && other.start<=row.end));
      views.amazon_orders=complete?{value:count(reports.reduce((sum,row)=>sum+row.orders,0)),note:'Amazon Attribution · reported days only'}:
        {status:'No purchase report'};
    }
    const issued=readings.find(reading=>reading.key==='points_issued');
    if(issued?.state==='no_report')views.points_issued.note='';
    else if(issued?.display!=null && issued.note!=='Counted from Hommio activity.') {
      views.points_issued.unit='pts';
      views.points_issued.note=issued.note;
    }
    const impressions=Number(exposure?.display);
    const clicks=Number(readings.find(reading=>reading.key==='recommendation_clicks')?.display);
    const reliable=!productTracking || productTracking.coverage==='active';
    if(exposure && !reliable && !(impressions>0))views.product_impressions={value:'—'};
    if(views.recommendation_clicks){
      if(reliable && impressions>0 && Number.isFinite(clicks))views.recommendation_clicks.note=ratioText(clicks,impressions)+' recommendation CTR';
      else if(productTracking)views.recommendation_clicks.note='CTR —';
    }
    return views;
  }

  function analyticsBoards(metrics,community,{pending=false,error=false}={}) {
    function card(metric,type) {
      const key=metric.key;
      const {value,unit,status,note,content,estimate}=metrics[key]||{};
      const fallback=pending?'':error?H.loadError('this metric'):'Awaiting data source';
      const message=status||(value==null&&!content?fallback:'');
      const detail=note??metricNotes[key]??(message?metric.description:'');
      const title=channel()==='amazon'&&({active_household:'Active cards',amazon_orders:'Attributed purchases',cumulative_revenue:'Amazon attributed sales'})[key]||metricTitles[key]||metric.label;
      return '<article class="panel in-metric-card in-metric-'+type+'" data-analyse-metric="'+key+'">'+
        '<div class="in-metric-heading"><h3>'+h(title)+'</h3>'+(adsSandbox()&&['amazon_orders','cumulative_revenue'].includes(key)?H.amazonEnvironment.badge:'')+(estimate?'<span class="in-estimate">Estimated</span>':'')+'</div>'+
        (pending?'<span class="in-value-skeleton" aria-hidden="true"></span>':
          value!=null?'<div class="in-metric-value"><strong>'+h(value)+'</strong>'+(unit?'<span>'+h(unit)+'</span>':'')+'</div>':'')+
        (message?'<p class="in-metric-status">'+H.providerText(message)+'</p>':'')+
        (detail?'<p class="in-metric-note">'+H.providerText(detail)+'</p>':'')+(content||'')+'</article>';
    }
    const boards=reportBoards();
    if(community&&!boards.some(section=>section.board==='Belonging'))boards.push({board:'Belonging',numbers:[],panels:[]});
    return boards.map(({board,numbers,panels})=>{
      if(board==='Belonging'){
        const label=h(H.communityLabel);
        return '<section class="in-metric-board" id="analytics-belonging" aria-label="'+label+'"><h2>'+label+'</h2>'+community+'</section>';
      }
      const titles='<h2>'+h(board)+'</h2>';
      const lead=board==='Overview';
      return '<section class="in-metric-board" aria-label="'+h(board)+'">'+titles+
        (numbers.length?'<div class="in-metric-grid'+(lead?' in-overview-grid':'')+'">'+numbers.map(metric=>card(metric,lead?'overview':'number')).join('')+'</div>':'')+
        (panels.length?'<div class="in-analytics-panels">'+panels.map(metric=>card(metric,'detail')).join('')+'</div>':'')+'</section>';
    }).join('');
  }
  const analyticsPath=base+'/analytics';
  const liveRanges=new Map([
    ['month','This month'],['today','Today'],['yesterday','Yesterday'],['7','Last 7 days'],
    ['30','Last 30 days'],['90','Last 90 days'],['last-month','Last month'],['custom','Custom dates']
  ]);
  let report;
  function currentReport(){
    const filters=new URLSearchParams();
    for(const key of ['range','from','to'])for(const value of H.ctx.query.getAll(key))filters.append(key,value);
    const url='/api/admin/dashboard-metrics?view=live-overview&channel='+channel()+(filters.size?'&'+filters:'');
    const owner=window.brandAccount?.customer?.id;
    if(report?.url!==url||report.owner!==owner){
      report={url,owner,filters,range:filters.get('range')??'month',sorts:new Map()};
    }
    return report;
  }
  async function readAnalytics(url){
    const early=window.takeInitialBrandRead?.(url);
    const response=(early&&await early)||await fetch(url,{credentials:'same-origin',cache:'no-store'});
    if(response.status===401)throw new Error('Sign in to view Analytics.');
    if(response.status===400)throw new Error('Choose valid dates, up to 366 days through today.');
    if(!response.ok)throw new Error(H.loadError('analytics'));
    return response.json();
  }
  async function loadReport(state){
    if(state.busy)return;
    state.busy=true;
    try{
      let first;
      if(!state.data){
        first=await readAnalytics(state.url+'&scope=active-households');
        if(state!==report)return;
        if(first?.channel===channel()){
          for(const [key,value] of [['active_household',first.activeHouseholds],['total_card_opens',first.totalCardOpens]]){
            if(!Number.isSafeInteger(value)||value<0)continue;
            const placeholder=document.querySelector('[data-analyse-metric="'+key+'"] .in-value-skeleton');
            if(placeholder)placeholder.outerHTML='<div class="in-metric-value"><strong>'+h(count(value))+'</strong></div>';
          }
        }
      }
      // Some servers return a full report even for the opening count.
      const data=Array.isArray(first?.readings)?first:await readAnalytics(state.url);
      if(state!==report)return;
      if(!Array.isArray(data.readings)||(data.channel&&data.channel!==channel()))throw new Error();
      if(state.data)H.toast('Analytics refreshed.',channelName()+' · '+liveRanges.get(state.range));
      if(adsSandbox()){
        const local=await H.settingsRequest(adsUrl());
        if(state!==report)return;
        const firstDay=data.from.slice(0,10);
        const lastDay=window.WorkspaceTime?.day(data.to)||data.to.slice(0,10);
        data.reports=local.reports.filter(r=>r.start>=firstDay&&r.end<=lastDay);
        data.partialReports=0;
        data.readings=data.readings.filter(r=>!['cumulative_revenue','revenue_report','amazon_orders'].includes(r.key));
      }
      state.data=data;
      state.refreshed=new Date();
    }catch(err){
      state.error=/^(Sign in|Choose valid)/.test(err.message)?err.message:
        state.data?'Couldn’t refresh Analytics. Showing the last successful report.':H.loadError('analytics');
    }finally{
      state.busy=false;
      if(state===report)H.render();
    }
  }
  function refreshReport(){
    if(!report||report.busy)return;
    report.error='';
    loadReport(report);
    H.render();
  }
  H.action('in-refresh-analytics',refreshReport);
  H.action('in-retry-analytics',refreshReport);

  function applyRange(range,from,to){
    const query=new URLSearchParams(H.ctx.query);
    for(const key of ['range','from','to'])query.delete(key);
    if(range!=='month')query.set('range',range);
    if(range==='custom'){query.set('from',from);query.set('to',to);}
    report.draft=null;
    H.go(H.ctx.path+(query.size?'?'+query:''));
  }
  H.action('in-live-range',select=>{
    if(select.value!=='custom')return applyRange(select.value);
    report.draft={from:'',to:''};
    H.render();
    document.querySelector('#in-live-filters [name="from"]').focus({preventScroll:true});
  });
  H.afterRender(()=>{
    const form=document.getElementById('in-live-filters');
    if(!form){report=undefined;return;}
    const {from,to}=form.elements;
    const validate=()=>{
      to.min=from.value;
      const limit=from.value&&window.WorkspaceTime.addDays(from.value,365);
      to.setCustomValidity(limit&&to.value>limit?'Choose up to 366 days.':'');
    };
    validate();
    form.addEventListener('input',event=>{
      if(event.target.type!=='date')return;
      validate();
      report.draft={from:from.value,to:to.value};
      form.querySelectorAll('[data-do]').forEach(button=>button.disabled=true);
    });
    form.addEventListener('submit',event=>{
      event.preventDefault();
      applyRange('custom',from.value,to.value);
    });
    for(const table of document.querySelectorAll('.in-analytics-table table')){
      const sort=report.sorts.get(table.getAttribute('aria-label'));
      const button=sort&&table.tHead.rows[0].cells[sort.index]?.querySelector('.in-sort-trigger');
      if(button)sortAnalytics(button,sort.direction);
    }
    if(!report.data&&!report.error)loadReport(report);
  });

  function csvCell(value){
    const text=String(value??'');
    const safe=typeof value==='string'&&/^\s*[=+@-]/.test(text)?"'"+text:text;
    return '"'+safe.replaceAll('"','""')+'"';
  }
  function analyticsCsv(data,context){
    const rows=[['Brand','Channel','From','To','Last refreshed (your time)','Section','Date','Item','Metric','Value','Note']];
    const add=(section,item,metric,value,note='',date='')=>rows.push([...context,section,date,item,metric,value,note]);
    const numeric=text=>/^[\d,]+$/.test(text)?text.replaceAll(',',''):text;
    const series=new Map(data.readings.map(reading=>[reading.key,reading.series]));
    if(data.search)series.set('search_volume',data.search.series);
    if(data.survey && !data.survey.unavailable)series.set('survey_completion',data.survey.series);
    if(data.points)series.set('points_issued',data.points.series);
    // Use the rendered metric set and table order. Daily values come from the same unrounded response.
    const root=document.querySelector('.in-report');
    for(const card of root.querySelectorAll('[data-analyse-metric]')){
      const section=card.closest('.in-metric-board').getAttribute('aria-label');
      const metric=card.querySelector('h3').textContent;
      const value=card.querySelector('.in-metric-value strong')?.textContent;
      const status=card.querySelector('.in-metric-status')?.textContent;
      const note=card.querySelector('.in-metric-note')?.textContent;
      if(value!=null||status)add(section,'',metric,numeric(value),status||note);
      for(const point of series.get(card.dataset.analyseMetric)||[]){
        add('Daily trends','',metric,point.value,'',point.date);
      }
      if(!card.querySelector('.in-full-list table')){
        for(const bar of card.querySelectorAll('.in-rank-bars li')){
          add(section,bar.firstElementChild.textContent,metric,bar.querySelector('meter').value);
        }
      }
      for(const stage of card.querySelectorAll('.in-coupon-stages div')){
        add(section,metric,stage.querySelector('dt').textContent,numeric(stage.querySelector('dd').textContent));
      }
    }
    if(data.partialReports)add('Overview','','Excluded partial reports',data.partialReports,'Outside selected dates');
    for(const row of data.reports||[]){
      add('Attribution',row.source,'Revenue',row.revenue,row.currency+' · '+row.start+' – '+row.end);
    }
    for(const table of root.querySelectorAll('.in-analytics-table table')){
      const section=table.getAttribute('aria-label');
      const labels=Array.from(table.tHead.rows[0].cells,cell=>cell.getAttribute('aria-label'));
      for(const row of table.tBodies[0].rows){
        const [name,...cells]=row.cells;
        cells.forEach((cell,index)=>{
          const text=cell.textContent;
          const value=cell.hasAttribute('data-numeric')?numeric(text):text;
          add(section,name.textContent,labels[index+1],value==='—'?'':value,value==='—'?'Unavailable':'');
        });
      }
    }
    for(const card of root.querySelectorAll('[data-community-metric]')){
      add('Community','',card.querySelector('span').textContent,numeric(card.querySelector('strong').textContent));
    }
    for(const bar of root.querySelectorAll('.community-product-bar')){
      add('Community',bar.querySelector('span').textContent,'Product clicks',bar.querySelector('meter').value);
    }
    if(!data.community?.enabled)add('Community','','Status','',data.community?'Community is off':'Unavailable');
    return '\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n');
  }
  H.action('in-export-csv',async()=>{
    if(!report?.data||report.busy||report.draft)return;
    const {data,refreshed}=report;
    const exportChannel=channel(), exportChannelName=channelName();
    const identity=await H.readBrandIdentity().catch(()=>null);
    const brand=identity?.brand?.brandName?.trim()||'Brand';
    const time=window.WorkspaceTime;
    const from=time.day(data.from),to=time.day(data.to);
    const csv=analyticsCsv(data,[brand,exportChannelName,from,to,time.formatDisplay(refreshed)]);
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');
    link.href=url;
    link.download=brand.replace(/[\\/:*?"<>|]/g,'_')+'_Analytics_'+exportChannel.toUpperCase()+'_'+from+'_'+to+'.csv';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  });

  function liveToolbar(state,pending){
    const {range,filters,draft,busy,refreshed,data}=state;
    const selected=draft?'custom':range;
    const time=window.WorkspaceTime;
    const today=time.day(Date.now());
    const dateInput=(name,label)=>'<label class="in-field"><span>'+label+'</span><input type="date" name="'+name+
      '" required max="'+today+'" value="'+h(draft?.[name]??filters.get(name)??'')+'"></label>';
    const disabled=!!(draft||busy||pending);
    const period=data?.from&&data?.to ? ' · '+dateSpan(time.day(data.from),time.day(data.to)):'';
    return '<div class="in-live-controls"><form id="in-live-filters" class="in-report-filters" aria-label="Analytics filters">'+
      '<label class="in-field"><span>Date range</span><select data-change="in-live-range">'+
      [...liveRanges].map(([value,label])=>'<option value="'+value+'"'+(value===selected?' selected':'')+'>'+label+'</option>').join('')+'</select></label>'+
      '<fieldset aria-label="Custom dates"'+(selected==='custom'?'':' hidden disabled')+'>'+
      dateInput('from','Start date')+dateInput('to','End date')+'<button class="btn primary" type="submit">Apply</button></fieldset>'+
      '<div class="in-filter-actions">'+H.button(busy&&data?'Refreshing…':'Refresh','in-refresh-analytics',{variant:'secondary',attrs:{disabled}})+
      H.button('Export CSV','in-export-csv',{variant:'secondary',attrs:{disabled:disabled||!data?.from||!data?.to}})+'</div></form>'+
      '<div class="in-live-meta"><p class="in-attribution">'+channelName()+' · '+(liveRanges.get(range)||'Invalid range')+h(period)+
      (selected==='custom'?' · Up to 366 days':'')+'</p>'+
      '<span role="status">'+(refreshed?'Last refreshed '+h(time.formatDisplay(refreshed)):'')+'</span></div></div>';
  }
  const accountGuidance='<div data-account-guidance hidden></div>';
  function recipePanel(data) {
    if(channel()!=='dtc' || data===undefined)return '';
    const start='<section class="in-metric-board" aria-label="Recipe engagement"><h2>Recipe engagement</h2>';
    if(!Array.isArray(data?.rows))return start+'<div class="in-load-error" role="alert">Couldn’t load recipe engagement. '+
      H.button('Try again','in-retry-analytics')+'</div></section>';
    const {rows,tracking}=data;
    const total=field=>rows.reduce((sum,row)=>sum+(row[field]??0),0);
    const percent=(reads,views)=>views?count(Math.round(1000*reads/views)/10)+'%':'—';
    const summary=[['Recipe views',tracking?count(total('views')):'—'],
      ['Qualified reads',tracking?count(total('reads')):'—'],
      ['Read rate',tracking?percent(total('reads'),total('views')):'—'],
      ['Add to list',count(total('adds'))]];
    const grid='<div class="in-metric-grid">'+summary.map(([label,value])=>
      '<article class="panel in-metric-card"><div class="in-metric-heading"><h3>'+label+'</h3></div>'+
      '<div class="in-metric-value"><strong>'+value+'</strong></div></article>').join('')+'</div>';
    const columns=[
      ['Recipe','Published recipe title.',false],['Views','Number of times a recipe was opened.',true],
      ['5s reads','Views with five consecutive seconds in the foreground.',true],
      ['Read rate','Qualified reads divided by views.',true],['Add to list','Saved batches with new ingredients from this recipe.',true],
      ['Rewards','Confirmed reading rewards, excluding shopping list points.',true],
      ['Points issued','Verified points for reading this recipe.',true]];
    const table=H.analyticsTable('Recipe performance',columns,rows.map(r=>[
      r.title,tracking?r.views:null,tracking?r.reads:null,
      tracking&&r.views?{value:percent(r.reads,r.views),sort:r.reads/r.views}:null,
      r.adds,r.rewards,r.missing?{value:r.points==null?'Pending':count(r.points)+' verified',sort:r.points}:r.points]));
    const guidance=tracking?'<p class="in-report-info">Read rate counts views lasting at least 5 seconds. Repeat reads count even when no points are earned.</p>':'';
    return start+grid+guidance+
      (rows.length?table:'<p>No recipes in this period.</p>')+'</section>';
  }

  function liveAnalyticsPage() {
    const state=currentReport();
    const {data,error,range}=state;
    const period=range==='month'?'this month':'in the selected period';
    const pending=!data&&!error;
    const status=pending?'<span id="in-analytics-pending" role="status">Loading Analytics…</span>':
      error?'<div class="in-load-error" role="alert"><span>'+h(error)+'</span> '+H.button('Try again','in-retry-analytics')+'</div>':'';
    const sections=analyticsBoards(metricViews(data),data?H.renderLiveCommunityAnalytics(data.community,period):'',{pending,error:error&&!data});
    const active=data?.readings.find(reading=>reading.key==='active_household');
    const guidance=active&&String(active.display)==='0'?
      H.guide('No cards opened '+period+'. Preview what customers will see on their cards.',H.link('Preview','/brand/settings/preview')):'';
    const canSetup=H.allowed('/brand/setup-status');
    return H.head({title:'Analytics'})+(channel()==='dtc'||!canSetup?'':accountGuidance)+'<div class="stack in-report">'+(H.setup?.dashboard()||'')+
      liveToolbar(state,pending)+status+(data?.partialReports?'<p class="in-report-info">Attributed revenue excludes partial reports that extend beyond these dates.</p>':'')+
      (guidance?'<div data-analytics-suggestions'+(canSetup?' hidden':'')+'>'+guidance+'</div>' :'')+sections+recipePanel(data?.recipeEngagement)+'</div>';
  }

  const dateRanges = new Map([
    ['month','This month'],['7','Last 7 days'],['30','Last 30 days'],['90','Last 90 days'],['custom','Custom dates']
  ]);
  function reportFilters(query) {
    const range = dateRanges.has(query.get('days')) ? query.get('days') : 'month';
    const custom = range==='custom';
    const presetDays = range==='month' ? new Date(endDate).getUTCDate() : Number(range);
    const start = custom ? query.get('from')||'' : isoDay(endDate-(presetDays-1)*dayMs);
    const end = custom ? query.get('to')||'' : lastReportDay;
    const validDate = value => {
      const time = Date.parse(value);
      return value>=firstReportDay && value<=lastReportDay && Number.isFinite(time) && isoDay(time)===value;
    };
    return {range,start,end,batch:query.get('batch')||'',valid:validDate(start) && validDate(end) && start<=end};
  }

  function filterBar(filters) {
    const {range,start,end,batch} = filters;
    const batches = H.magnetBatchOptions?.() || [];
    const option = (value,label,selected)=>'<option value="'+h(value)+'" '+(value===selected?'selected':'')+'>'+h(label)+'</option>';
    const missing = batch && !batches.some(item=>item.id===batch);
    const dateInput = (name,label,value,min)=>'<label class="in-field"><span>'+label+'</span><input type="date" name="'+name+
      '" required min="'+h(min)+'" max="'+lastReportDay+'" value="'+h(value)+'"></label>';
    return '<form id="in-report-filters" class="in-report-filters" aria-label="Analytics filters">'+
      '<label class="in-field"><span>Date range</span><select name="days" aria-label="Date range" data-change="in-date-range">'+
      [...dateRanges].map(([value,label])=>option(value,label,range)).join('')+'</select></label>'+
      '<fieldset aria-label="Custom dates" '+(range==='custom'?'':'hidden disabled')+'>'+
      dateInput('from','Start date',start,firstReportDay)+dateInput('to','End date',end,filters.valid?start:firstReportDay)+'</fieldset>'+
      '<label class="in-field"><span>Batch</span><select name="batch" aria-label="Batch">'+option('','All',batch)+
      (missing?option(batch,batch+' · Unavailable',batch):'')+batches.map(b=>option(b.id,b.id+' · '+b.name,batch)).join('')+'</select></label>'+
      '<div class="in-filter-actions"><button type="submit" class="btn primary">Apply filters</button>'+
      (range!=='month'||batch?H.button('Reset filters','in-reset-filters',{variant:'ghost'}):'')+'</div></form>';
  }
  function navigateFilters(values) {
    const query = new URLSearchParams(H.ctx.query);
    for(const key of ['days','from','to','batch'])query.delete(key);
    for(const [key,value] of values)if(value && !(key==='days' && value==='month'))query.set(key,value);
    H.go(H.ctx.path+(query.size?'?'+query:''));
    document.querySelector('#in-report-filters select')?.focus({preventScroll:true});
  }
  H.action('in-date-range',el=>{
    const dates=el.form.querySelector('fieldset');
    dates.hidden=dates.disabled=el.value!=='custom';
  });
  H.action('in-reset-filters',()=>navigateFilters([]));
  H.afterRender?.(({path})=>{
    if(!path.startsWith(base+'/analytics'))return;
    const form=document.getElementById('in-report-filters');
    if(!form)return;
    form.elements.from.addEventListener('input',()=>{form.elements.to.min=form.elements.from.value||firstReportDay;});
    form.addEventListener('submit',event=>{
      event.preventDefault();
      navigateFilters(new FormData(form));
    });
  });

  function previewMetricData(rows,days,offset) {
    const result=totals(rows);
    const points=series(rows,days,offset);
    const daily=key=>points.map(point=>({date:point.date,value:point[key]}));
    const visitsByDay=new Map();
    for(const day of firstCouponStoreVisits(rows).values())visitsByDay.set(day,(visitsByDay.get(day)||0)+1);
    const reportSource=channel()==='amazon'?'amazon_attribution':'shopify';
    const catalog=H.resources?.('products')||[];
    const completions=rows.filter(row=>row.completion);
    const couponCount=key=>new Set(rows.filter(row=>row[key]).map(row=>row.household+'/'+row.rewardIndex)).size;
    return {
      readings:[
        {key:'active_household',display:String(result.active),series:result.active?daily('active'):null},
        {key:'total_card_opens',display:String(sum(rows,'active'))},
        {key:'revenue_household',display:String(result.revenueHouseholds),
          series:result.active?points.map(point=>({date:point.date,value:visitsByDay.get((endDate-Date.parse(point.date))/dayMs)||0})):null},
        {key:'product_impressions',display:String(result.impressions),series:daily('impressions')},
        {key:'recommendation_clicks',display:String(result.clicks)},
        {key:channel()+'_jump',display:String(result.redirects)}
      ],
      reports:points.map(point=>({start:point.date,end:point.date,source:reportSource,currency:'USD',revenue:point.revenue,orders:point.orders})),
      search:{searches:result.searches,hits:sum(rows,'matched'),misses:result.misses,jumps:sum(rows,'searchRedirect'),series:daily('searches'),
        terms:by(rows.filter(row=>row.search),row=>row.term).map(([label,searches])=>
          ({label,searches:searches.length,misses:searches.length-sum(searches,'matched')}))},
      survey:{completed:result.completions,series:daily('completions'),questions:completions.length?[{
        kind:'choice',label:'How do you brew your coffee?',total:completions.length,
        answers:by(completions,row=>row.answer).map(([label,answers])=>({label,value:answers.length}))
      }]:[]},
      products:by(rows.filter(row=>row.impression),row=>row.productIndex).map(([index,productRows])=>
        ({label:catalog[index]?.name||'Product '+(index+1),impressions:sum(productRows,'impression'),clicks:sum(productRows,'click'),visits:sum(productRows,'redirect')})),
      tools:by(rows.filter(row=>row.tool),row=>['Shopping list','Recipes','Survey'][row.productIndex])
        .map(([label,uses])=>({label,value:uses.length})),
      points:H.connected('toki')?{status:'Awaiting Toki ledger'}:{total:result.points,series:daily('points')},
      actions:result.actions?[{label:'Point-earning actions',value:result.actions}]:[],
      coupon:{unlocks:couponCount('unlock'),claims:couponCount('claim'),storeVisits:couponCount('use'),linked:true}
    };
  }

  function analytics(path,query=new URLSearchParams()) {
    const filters=reportFilters(query);
    const actions=H.button(sampleVersion()?'Run scheduled update':'Load sample data','in-refresh-sample');
    const intro=H.head({title:'Analytics',actions});
    const controls=filterBar(filters);
    if(!filters.valid)return intro+'<div class="stack in-report">'+controls+
      '<p role="alert">Choose a start and end date between '+firstReportDay+' and '+lastReportDay+', with the start on or before the end.</p></div>';

    const offset=(endDate-Date.parse(filters.end))/dayMs;
    const days=1+(Date.parse(filters.end)-Date.parse(filters.start))/dayMs;
    const periodRows=inRange(events(),days,offset);
    const rows=filters.batch?periodRows.filter(row=>row.batchId===filters.batch):periodRows;
    const period=filters.range==='month'?'this month':filters.start===filters.end?filters.start:filters.start+' – '+filters.end;
    const source='<p class="in-attribution">'+channelName()+' metrics for '+h(period)+'. '+
      (filters.batch?'Card activity for '+h(filters.batch)+'. ':'')+'Revenue is the channel total for the selected dates. '+
      mockTag('Sample household activity and channel attribution reports.')+'</p>';
    const metrics=metricViews(previewMetricData(rows,days,offset));
    if(filters.batch)metrics.cumulative_revenue.note+=' · Channel total for the selected dates';
    const sections=analyticsBoards(metrics,H.communityAnalytics?.()||'');
    return intro+'<div class="stack in-report">'+controls+source+sections+'</div>';
  }
  H.page(base+'/analytics',(path,query)=>liveSettings()?liveAnalyticsPage():analytics(path,query));
  const providers = [
    {id:'amazon',name:'Amazon',mark:'a',connected:true,capabilities:['Selling accounts','Marketplace catalog','Amazon Attribution']},
    {id:'shopify',name:'Shopify',mark:'S',connected:true,capabilities:['Products sync','Coupons / discounts sync']},
    {id:'toki',name:'Toki / Loyalty',mark:'T',connected:false,capabilities:['Membership levels','Points ledger','Loyalty attributes']},
    {id:'klaviyo',name:'Klaviyo',mark:'K',connected:true,capabilities:['Audience attributes','Profile tags']},
    {id:'instagram',name:'Instagram',mark:'◎',connected:true,communityAccount:true,sampleHandle:'@fieldwork.coffee',capabilities:['Official account posts','Community content']},
    {id:'x',name:'X',mark:'𝕏',connected:false,communityAccount:true,capabilities:['Official account posts','Community content']},
    {id:'tiktok',name:'TikTok',mark:'♪',connected:false,communityAccount:true,capabilities:['Official account posts','Community content']},
    {id:'other',name:'Other supported integrations',mark:'···',connected:false,capabilities:['Authorized profile attributes']}
  ];
  const providerFor=id=>providers.find(p=>p.id===id);
  const providerAssets = {
    amazon:'./platform-icons/amazon.svg',
    hommio:'./hommio.png',
    shopify:'./shopify-logo.png',
    klaviyo:'./platform-icons/klaviyo.png'
  };
  H.providerLogo=(id,{card=false}={})=>{
    const key=String(id??'').trim().toLowerCase();
    const size=card?'':' in-logo-inline';
    const attrs=' data-provider-logo="'+h(key)+'" aria-hidden="true"';
    if(Object.hasOwn(providerAssets,key)){
      return '<img class="in-logo-image'+size+'" src="'+providerAssets[key]+'" alt=""'+attrs+'>';
    }
    const provider=providerFor(key);
    if(!provider&&key!=='excel')return '';
    let mark='';
    if(key==='excel')mark=H.icon('grid',16);
    else if(key!=='toki')mark=h(provider.mark);
    return '<span class="in-logo in-logo-'+key+size+'"'+attrs+'>'+mark+'</span>';
  };
  const inChannel=p=>Boolean(p && (channel()==='amazon'?p.id==='amazon':p.id!=='amazon'));
  H.communityAccountProviders=()=>providers.filter(p=>p.communityAccount&&inChannel(p));
  const integrationProviders=['shopify','klaviyo','toki','amazon'];
  const oauthProviders=['shopify','klaviyo'];
  const connectionLabels={connected:'Connected',disconnected:'Not connected',refresh_required:'Token refresh required',unknown:'Unknown',unavailable:'Unavailable'};
  H.connected=id=>inChannel(providerFor(id)) && Boolean(H.get('integration-'+id,providerFor(id)?.connected||false));
  H.setConnection=(id,value)=>{
    if(liveSettings() || !inChannel(providerFor(id))) return;
    H.set('integration-'+id,Boolean(value));
    if(value) H.set('integration-last-'+id,new Date().toISOString());
  };
  H.connectionTime=id=>H.get('integration-last-'+id,providerFor(id)?.connected?'2026-12-02T07:30:00Z':'');
  function syncLabel(id) {
    const last=H.connectionTime(id);
    return last?window.WorkspaceTime.formatDisplay(last):'No sync yet';
  }
  function returnUrl(q) {
    const target=q.get('returnTo')||q.get('return')||'';
    return /^\/brand\/(dashboard|resources|magnets)(\/|\?|$)/.test(target)?target:'';
  }
  function integrationSettingsPath(provider,query) {
    return base+'/settings/integrations/'+provider+(query.size?'?'+query:'');
  }
  function canManageIntegration(provider,fact) {
    return fact.status==='connected'||fact.status==='refresh_required'||
      (provider.id==='amazon'&&fact.status!=='disconnected'&&fact.configured===true);
  }
  H.setIntegrationCardActions=(card,markup)=>{
    card.querySelector('[data-integration-actions]').innerHTML=markup;
  };
  function integrationProviderStatus(status,actions='') {
    return '<div class="in-provider-status">'+status+
      '<div class="in-provider-buttons" data-integration-actions>'+actions+'</div></div>';
  }
  function liveIntegrationActions(provider,fact) {
    const query=new URLSearchParams(H.ctx.query);
    const path=integrationSettingsPath(provider.id,query);
    if(fact.status==='disconnected')return fact.canConnect===true&&oauthProviders.includes(provider.id)
      ? H.button('Connect','integration-oauth-start',{variant:'primary',attrs:{'data-provider':provider.id,'data-return-to':path}})
      : H.link('Connect',path,{variant:'primary'});
    if(!canManageIntegration(provider,fact))return '';
    const settings=H.link('Settings',path,{attrs:{'aria-label':provider.name+' settings'}});
    if(provider.id==='toki')return settings;
    if(provider.id==='amazon'){
      query.set('disconnect','1');
      return H.actionMenu(provider.name,settings,H.link('Disconnect',integrationSettingsPath(provider.id,query),{variant:'danger'}));
    }
    return H.actionMenu(provider.name,settings,H.button('Disconnect','native-setting-disconnect',{variant:'danger',attrs:{'data-provider':provider.id}}));
  }
  function integrationCard(p,selected) {
    const live=liveSettings(), yes=!live&&H.connected(p.id);
    const logo=H.providerLogo(p.id,{card:true});
    const names={shopify:'Shopify',toki:'Toki',klaviyo:'Klaviyo'};
    const name=names[p.id];
    const identity=content=>'<div class="in-provider-identity">'+logo+content+'</div>';
    const local=p.id==='amazon'&&H.amazonEnvironment?.active();
    if(live&&p.id==='toki'){
      const destination=integrationSettingsPath(p.id,H.ctx.query);
      return '<article class="panel in-provider'+(selected?' in-requested':'')+'" data-provider-card="toki" data-conditional-integration="loyalty">'+
        '<div class="in-provider-top">'+identity('<div class="in-provider-name"><strong>'+h(name)+'</strong><small class="in-provider-last-sync">Last membership sync <span data-integration-sync>—</span></small></div>')+
        integrationProviderStatus('<span data-integration-status role="status">'+connectionBadge('loading')+'</span>')+'</div>'+
        '<h2><a class="in-provider-title" href="'+h(H.href(destination))+'">Loyalty Integration</a></h2>'+
        '<p class="muted in-provider-description">Connect your loyalty program for membership tiers, points and loyalty attributes.</p>'+
        '<p class="muted small" data-conditional-hint hidden></p><p class="res-error" role="alert" data-conditional-error hidden></p></article>';
    }
    const muted=live?'<span data-integration-status aria-live="polite">'+connectionBadge('loading')+'</span>':
      H.badge(yes?'Connected':'Disconnected',yes?'green':'neutral')+' '+mockTag(p.name+' connection status is simulated in this workspace.');
    const attr='data-provider="'+p.id+'"';
    const action=live||yes?'':H.button('Connect','in-authorize',{variant:'primary',attrs:attr});
    const disconnect=!live&&yes?H.button('Disconnect','in-disconnect',{variant:'ghost',attrs:attr}):'';
    const showSettings=!live&&(p.id==='toki'?yes:['shopify','klaviyo','amazon'].includes(p.id));
    const settings=showSettings?H.link(p.name+' settings',base+'/settings/integrations/'+p.id+(H.ctx?.query?.size?'?'+H.ctx.query:''),{variant:'secondary'}):'';
    const actions=live?'':H.actionMenu(p.name,settings,action,disconnect);
    const scope=local?' data-local-amazon':live?' data-integration-id="'+p.id+'"':'';
    const catalog=live&&p.id==='amazon'?'<div class="in-sync"><span>Selling account setup</span><strong data-integration-config="amazon">—</strong></div>':'';
    const heading='<h2>'+h(p.name)+'</h2>';
    const inlineHeading=live||Boolean(name);
    const title=live?'<div class="in-provider-name">'+heading+'<small class="in-provider-last-sync"><span data-sync-label>Last sync</span> <span data-integration-sync>—</span></small></div>':heading;
    const health=live&&channel()==='dtc'?'<p class="small muted" data-sync-health hidden></p>':'';
    const cardIdentity=inlineHeading?identity(title):logo;
    const status=live?integrationProviderStatus(muted,actions):'<span>'+muted+'</span>';
    const feedback=live&&oauthProviders.includes(p.id)
      ? '<span role="status" data-setting-message></span><span class="res-error" role="alert" data-setting-error></span>' : '';
    const sampleSync=live?'':'<div class="in-sync"><span>Last sync '+mockTag('This is the simulated sync history for '+p.name+'.')+'</span><strong data-integration-sync>'+h(syncLabel(p.id))+'</strong></div>';
    const sampleActions=live?'':'<div class="in-provider-buttons">'+actions+'</div>';
    return '<article class="panel in-provider'+(selected?' in-requested':'')+'" data-provider-card="'+p.id+'"'+scope+'><div class="in-provider-top">'+cardIdentity+status+'</div>'+health+(inlineHeading?'':heading)+'<ul>'+
      p.capabilities.map(c=>'<li>'+h(c)+'</li>').join('')+'</ul>'+catalog+feedback+sampleSync+sampleActions+'</article>';
  }
  function settingsFact(label,value,attrs=''){
    return '<div><dt>'+H.providerText(label)+'</dt><dd'+attrs+'>'+h(value)+'</dd></div>';
  }
  H.showSyncTime=(root,value)=>{
    const field=root.querySelector('[data-integration-sync]');
    if(!field)return;
    const known=value&&Number.isFinite(Date.parse(value));
    field.textContent=known?window.WorkspaceTime.formatDisplay(new Date(value)):'—';
    const label=root.querySelector('[data-sync-label]');
    if(label&&root.dataset.integrationId==='shopify')label.textContent=known?'Last product sync':'Last sync';
  };
  H.showProductSync=async root=>{
    const field=root.querySelector('[data-integration-sync]');
    if(!field||channel()!=='dtc')return;
    try{
      const response=await fetch('/api/admin/products?view=daily-sync&channel=dtc',{credentials:'same-origin',cache:'no-store'});
      if(!response.ok)throw Error();
      const {dailySyncNotice}=await response.json();
      if(field.isConnected)H.showSyncTime(root,dailySyncNotice?.finishedAt);
    }catch{
      if(field.isConnected)field.title='Could not read the last product sync. Reload to try again.';
    }
  };
  const segmentHealth={
    pending:'Waiting for first segment sync',running:'Syncing segments',ready:'Segments synced',
    authorization:'Reconnect Klaviyo to resume segment sync',retry:'Segment sync will retry automatically',
    shop_mismatch:'Verify the Klaviyo website and Shopify store'
  };
  function connectionBadge(status) {
    return H.badge(status==='loading'?'Checking…':connectionLabels[status]||connectionLabels.unknown);
  }
  function integrationReadError(text,action){
    return '<span class="in-read-error"><span class="res-error" role="alert">'+h(text)+'</span>'+H.button('Try again',action)+'</span>';
  }
  H.afterRender(()=>{
    const card=document.querySelector('[data-local-amazon]');
    if(card){
      const local=H.amazonEnvironment;
      const update=()=>{
        if(!card.isConnected)return;
        const {accounts}=local.connections();
        card.querySelector('[data-integration-status]').innerHTML=connectionBadge(accounts.some(a=>a.connected)?'connected':'disconnected')+' '+local.badge;
        card.querySelector('[data-integration-config]').textContent=accounts.length?'Configured':'Not configured';
        H.showSyncTime(card,accounts[0]?.syncedAt);
        H.setIntegrationCardActions(card,H.link('Settings',integrationSettingsPath('amazon',H.ctx.query)));
      };
      update();
      void local.load().then(update);
    }
    const targets=[...document.querySelectorAll('[data-integration-id]:not([data-config-status-fallback])')];
    if(targets.length)readIntegrationStatus(targets);
  });
  H.action('in-retry-connection',async el=>{
    const target=el.closest('[data-integration-id]');
    el.setAttribute('aria-busy','true');
    el.disabled=true;
    await readIntegrationStatus([target],{fullShopify:true,individual:true});
    if(target.isConnected&&(document.activeElement===document.body||document.activeElement===el)){
      const status=target.querySelector('[data-integration-status]');
      const retry=status.querySelector('button');
      if(retry)retry.focus();
      else {status.tabIndex=-1;status.focus();}
    }
  });
  async function readIntegrationStatus(targets,{fullShopify=false,individual=false}={}){
    const selected=channel(), params=new URLSearchParams();
    const detail=targets.find(target=>target.hasAttribute('data-integration-detail'));
    const overview=selected==='dtc'&&!detail&&!individual&&H.ctx.path===base+'/settings/integrations';
    const shopOnly=detail?.dataset.integrationId==='shopify'&&!fullShopify;
    if(detail||individual)params.set('provider',(detail||targets[0]).dataset.integrationId);
    if(shopOnly)params.set('view','shop');
    params.set('channel',selected);
    let facts={}, signIn=false, overviewResult, overviewError;
    try {
      const url=overview?'/api/admin/setup-status?view=checklist&channel=dtc&scope=preferences':'/api/admin/integration-status?'+params;
      const response=await window.takeInitialBrandRead?.(url) || await fetch(url,{credentials:'same-origin',cache:'no-store'});
      if(response.status===401)signIn=true;
      if(response.ok||overview){
        const result=await response.json().catch(()=>({}));
        if(response.ok&&result.channel===selected){
          facts=result.providers||{};
          if(overview)overviewResult=result;
        }else if(overview)overviewError={status:response.status,message:response.status===401?result.error||'Sign in to view integration settings.':H.loadError('integration settings')};
      }
    } catch {
      // Request failures leave the status unknown.
    }
    if(overview&&targets.some(target=>target.isConnected))H.setup?.showIntegrationPreferences(overviewResult,overviewError);
    for(const target of targets){
      if(!target.isConnected)continue;
      const id=target.dataset.integrationId, fact=facts[id]||{};
      const status=target.querySelector('[data-integration-status]');
      if(!shopOnly||!status.hasAttribute('data-status-verified')){
        const checkingShop=shopOnly&&fact.status==='unknown'&&fact.shop;
        const needsRetry=!fact.status||(fact.status==='unknown'&&!checkingShop&&!fact.configured);
        const feedback=signIn?' '+(H.settingsSignIn?.()||H.link('Sign in','/login')):
          needsRetry?integrationReadError(H.loadError('connection status'),'in-retry-connection'):'';
        const attention=['authorization','shop_mismatch','retry'].includes(fact.syncStatus);
        status.innerHTML=(attention?H.badge('Needs attention'):connectionBadge(checkingShop?'loading':fact.status))+feedback;
        H.showSyncTime(target,fact.syncedAt);
        if(id==='shopify'&&fact.status==='connected'&&!fact.syncedAt)void H.showProductSync(target);
        const health=target.querySelector('[data-sync-health]');
        if(health){
          health.textContent=id==='klaviyo'?segmentHealth[fact.syncStatus]||'':
            id==='shopify'&&fact.status==='connected'?fact.shop||'':'';
          health.hidden=!health.textContent;
        }
        if(fullShopify)status.setAttribute('data-status-verified','');
      }
      const config=target.querySelector('[data-integration-config]');
      if(config&&fact.status){
        const value=id==='amazon'?(fact.configured===true?'Configured':fact.configured===false?'Not configured':''):
          id==='shopify'?fact.shop:fact.account;
        config.textContent=typeof value==='string'&&value?value:'—';
      }
      if(target.hasAttribute('data-provider-card')){
        const provider=providerFor(id);
        H.setIntegrationCardActions(target,liveIntegrationActions(provider,fact));
      }
    }
  }
  H.readConfigStatusFallback=(target,options)=>{
    const section=target.closest('[data-config-status-fallback]');
    if(!section)return;
    section.querySelector('[data-config-status]').hidden=false;
    readIntegrationStatus([section],options);
  };
  const adsSandbox=()=>channel()==='amazon'&&H.amazonEnvironment?.active();
  const adsUrl=()=>adsSandbox()?'/dev/amazon-sandbox/attribution':'/api/admin/amazon-attribution';
  const adsSources=new WeakMap();
  const adsTarget=()=>document.querySelector('[data-ads-sources]');
  const adsLabel=row=>(row.seller_id?'Seller '+row.seller_id:'Campaign '+row.campaign)+' · '+row.market;
  const expiredAds=message=>/^Amazon Ads authorization expired\b/i.test(message||'');
  function adsRow(kind,title,body,action,badges='',feedback=''){
    const art={
      connection:'<path d="M14 4l-1-1 1-1m5 6 3-3M3 21l4-4m1-9 8 8-2 2a5.65 5.65 0 0 1-8-8l2-2Zm3-3 8 8m0 0 1-1a5.65 5.65 0 0 0-8-8l-1 1Z"/>',
      sync:'<path d="M3 11a9 9 0 0 1 15-6l3 3M21 3v5h-5m5 5a9 9 0 0 1-15 6l-3-3m0 5v-5h5"/>',
      import:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6ZM14 2v6h6m-8 10v-7m-3 3 3-3 3 3"/>'
    };
    return '<div class="ads-row" data-ads-row="'+kind+'"><span class="ads-icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+art[kind]+'</svg></span>'+
      '<div class="ads-copy"><div class="ads-title"><h3>'+title+'</h3>'+badges+'</div>'+body+'</div>'+action+feedback+'</div>';
  }
  function attributionPanel(){
    if(!liveSettings()||!window.brandAccount?.access?.canWriteConfig||window.brandAccount?.access?.role==='Member')return '';
    return '<section class="panel in-ads" aria-label="Amazon Ads"><header class="panel-head"><h2>Amazon Ads</h2>'+
      '<a href="'+h(H.href('/brand/analytics'))+'">View Analytics '+H.icon('arrow-right',15)+'</a></header>'+
      '<div class="ads-body"><div data-ads-sources><p class="ui-notice" role="status">Loading Ads connections…</p></div>'+
      '<div role="status" class="ui-notice" data-ads-result hidden></div>'+
      adsRow('import','Manual import','<p>CSV or Excel (.xlsx) · Up to 2 MB</p>',H.button('Import report','ads-import'),'',
        '<div role="status" class="ui-notice" data-ads-import-result hidden></div>')+'</div></section>';
  }
  function renderAdsSource(target){
    const {sources,row}=adsSources.get(target);
    const active=Boolean(row?.next_poll);
    const expired=active&&expiredAds(row.last_error);
    const label=expired?'Expired':active?'Connected':'Not connected';
    const badges=H.badge(label,expired?'error':active?'success':'neutral')+(adsSandbox()?H.amazonEnvironment.badge:'');
    const identity=row?'<div class="ads-identity"><select data-change="ads-source" aria-label="Ads source">'+
      sources.map(item=>'<option value="'+h(item.id)+'"'+(item===row?' selected':'')+'>'+h(adsLabel(item))+'</option>').join('')+
      '<option value="">Add another source</option></select><span>Profile '+h(row.profile)+'</span></div>':'';
    const detail=!row?'Connect an Ads account to sync attribution reports.':!active?'Disconnected. Previous reports are retained.':
      expired?'Authorization expired. Reconnect to resume report sync.':!row.seller_id?'Reports only. Automatic tagging is off.':
      row.matched?'Automatic tagging is on.':'Waiting for a matching active selling account in this marketplace.';
    const action=active&&!expired?H.button('Disconnect','ads-stop',{attrs:{'aria-expanded':'false','aria-controls':'ads-disconnect'}}):
      H.button(row?'Reconnect':'Connect Amazon Ads','ads-connect',{variant:'primary'});
    const confirm=active&&!expired?'<div class="ads-disconnect" id="ads-disconnect" hidden><strong>Disconnect '+h(adsLabel(row).replace(/^./,c=>c.toLowerCase()))+'?</strong>'+
      '<p>'+(row.seller_id?'Automatic tagging and report sync':'Report sync')+' will stop for this source. Saved reports will remain in Analytics.</p>'+
      '<div class="in-provider-buttons">'+H.button('Cancel','ads-keep')+H.button('Confirm disconnect','ads-stop-confirm',{variant:'danger'})+'</div></div>':'';
    const time=row?.last_success?window.WorkspaceTime.formatDisplay(new Date(row.last_success)):'';
    const interval=expired?'Paused':adsSandbox()?'Every 6 hours (simulated)':'Every 6 hours';
    const retry=active&&!expired&&row.last_error;
    target.innerHTML=adsRow('connection','Ads connection',identity+'<p>'+h(detail)+'</p>',action,badges,confirm)+
      (active?adsRow('sync','Report sync','<p>'+interval+' · '+(time?'Last synced '+h(time):'No successful sync yet')+'</p>',
        expired?'':H.button(retry?'Retry sync':'Sync now','ads-sync',{variant:'primary'}),'',
        retry?'<div class="ui-notice error" role="alert">'+h(row.last_error)+'</div>':''):'');
  }
  async function loadSources(target=adsTarget(),selection){
    if(!target?.isConnected)return;
    const prior=adsSources.get(target);
    const read={};
    adsSources.set(target,read);
    try{
      const {sources=[],oauth}=await H.settingsRequest(adsUrl());
      if(!target.isConnected||adsSources.get(target)!==read)return;
      target.dataset.oauth=String(Boolean(oauth));
      const added=selection?.profile&&sources.find(item=>item.next_poll&&item.profile===selection.profile&&
        (selection.campaign?item.campaign===selection.campaign:Boolean(item.seller_id)));
      const row=added||sources.find(item=>item.id===prior?.row?.id)||sources.find(item=>item.next_poll)||sources[0];
      adsSources.set(target,{sources,row});
      renderAdsSource(target);
    }catch{
      if(target.isConnected&&adsSources.get(target)===read)target.innerHTML='<div class="ui-notice error" role="alert">Could not read Ads connections. '+H.button('Retry','ads-retry')+'</div>';
    }
  }
  H.action('ads-source',el=>{
    const target=el.closest('[data-ads-sources]'),state=adsSources.get(target);
    if(!state?.row)return;
    if(!el.value){el.value=state.row.id;return connectAds();}
    state.row=state.sources.find(item=>item.id===el.value);
    target.closest('.in-ads').querySelectorAll('[data-ads-result],[data-ads-import-result]').forEach(notice=>{
      notice.hidden=true;
      notice.textContent='';
    });
    renderAdsSource(target);
    target.querySelector('select')?.focus({preventScroll:true});
  });
  // Only the selected source ID crosses the OAuth redirect, never credentials.
  const adsReturnKey=()=>['ads-return',window.brandAccount?.customer?.id,window.brandAccount?.authUser?.id].join(':');
  H.afterRender(()=>{
    const target=adsTarget();
    if(!target)return;
    const ready=loadSources(target);
    if(adsSandbox())return;
    const url=new URL(location.href),status=url.searchParams.get('ads');
    if(!status)return;
    url.searchParams.delete('ads');
    history.replaceState(history.state,'',url);
    const out=document.querySelector('[data-ads-result]');
    out.closest('section').scrollIntoView({block:'center'});
    const sourceId=sessionStorage.getItem(adsReturnKey());
    sessionStorage.removeItem(adsReturnKey());
    if(status==='choose')void ready.then(()=>{
      if(!target.isConnected)return;
      const source=adsSources.get(target)?.sources?.find(row=>row.id===sourceId);
      if(sourceId&&!source){
        out.hidden=false;out.className='ui-notice error';out.textContent='Unable to verify the selected source. Reconnect from your Ads account.';
        return;
      }
      void showAdsProfiles(undefined,source);
    });
    else{
      out.hidden=false;
      out.className=status==='cancelled'?'ui-notice':'ui-notice error';
      out.textContent=status==='cancelled'?'Authorization cancelled. Existing connections are unchanged.':'Authorization expired or failed. Connect Amazon Ads again.';
    }
  });
  H.action('ads-retry',()=>loadSources());
  function adsMarket(){
    return document.querySelector('[data-selling-account] [name="marketplaceCode"]')?.value.trim().toUpperCase()||'US';
  }
  function adsForm(kind,source){
    const connect=kind==='connect';
    const field=(label,key,value='',type='text')=>'<label class="field in-field"><span>'+label+'</span><input required autocomplete="off" type="'+type+'" name="'+key+'" value="'+h(value)+'"></label>';
    const header='Date,Campaign ID,Ad Group ID,Currency,14-Day Product Sales,14-Day Purchases';
    H.drawer(connect?'Connect Amazon Ads':'Import Amazon Attribution',
      '<form class="res-form stack" data-ads-form="'+kind+'" onsubmit="return false">'+(adsSandbox()?'<div>'+H.amazonEnvironment.badge+'</div>':'')+
      field('Marketplace code','market',source?.market||adsMarket())+(connect?'':field('Campaign ID','campaign',source?.campaign||'HOMMIO'))+
      (connect?'<p>Use an Amazon Ads authorization for your region. We’ll find your accounts and campaigns.</p>'+
        field('LWA client ID','clientId')+
        field('LWA client secret','clientSecret','','password')+field('Ads refresh token','refreshToken','','password')+
        '<label class="field in-field"><span>Ads profile ID (optional)</span><input name="profile" data-input="ads-profile-id" autocomplete="off" placeholder="Leave blank to find accounts"></label>'+
        '<div data-ads-direct hidden>'+field('Campaign ID','campaign',source?.campaign||'HOMMIO')+'</div>':
        '<label class="field in-field"><span>Daily report · UTF-8 CSV or Excel (.xlsx) · 2 MB max</span><input data-ads-file data-change="ads-file" required type="file" accept=".csv,.xlsx"></label>'+
        '<p class="ui-notice warning">Include every ad group for each day. Importing replaces those days for this campaign and marketplace.</p>'+
        '<p class="muted">Use YYYY-MM-DD dates, three-letter currency codes and numeric amounts. Required columns are listed in the template.</p>'+
        '<a download="Hommio-Attribution.csv" href="data:text/csv;charset=utf-8,'+encodeURIComponent(header+'\r\n')+'">Download CSV template</a>')+
      '<p data-ads-error role="alert" class="ui-notice error" hidden></p></form>',
      H.button('Cancel','shell-close')+(connect?H.button('Verify and sync','ads-submit',{attrs:{hidden:true}})+H.button('Find accounts','ads-find',{variant:'primary'}):
        H.button('Import report','ads-submit',{variant:'primary',attrs:{disabled:true}})));
  }
  H.action('ads-profile-id',el=>{
    const direct=Boolean(el.value.trim()),root=el.closest('dialog');
    root.querySelector('[data-ads-direct]').hidden=!direct;
    root.querySelector('[data-do="ads-submit"]').hidden=!direct;
    root.querySelector('[data-do="ads-find"]').hidden=direct;
  });
  function reportFileError(file){
    if(!file||!file.size||!/[.](csv|xlsx)$/i.test(file.name))return 'Choose a nonempty CSV or XLSX file.';
    return file.size>2000000?'Choose a file up to 2 MB.':'';
  }
  H.action('ads-file',el=>{
    const dialog=el.closest('dialog'),error=dialog.querySelector('[data-ads-error]');
    const message=reportFileError(el.files[0]);
    error.textContent=message;
    error.hidden=!message;
    dialog.querySelector('[data-do="ads-submit"]').disabled=Boolean(message);
  });
  H.action('ads-import',()=>adsForm('import',adsSources.get(adsTarget())?.row));
  const adsError='<p data-ads-error class="ui-notice error" role="alert" hidden></p>';
  function showAdsError(target,e){
    if(!target)return;
    target.hidden=false;
    target.textContent=e.message;
  }
  H.action('ads-own',()=>adsForm('connect',adsSources.get(adsTarget())?.reconnect));
  H.action('ads-connect',()=>connectAds(adsSources.get(adsTarget())?.row));
  async function connectAds(source){
    const target=adsTarget();
    if(!target)return;
    adsSources.get(target).reconnect=source;
    if(adsSandbox())return showAdsProfiles(undefined,source);
    if(target.dataset.oauth!=='true')return adsForm('connect',source);
    H.drawer('Connect Amazon Ads','<div class="stack"><p>Sign in with an Amazon account that has access to your brand’s ads. After sign-in, choose the account and campaign to sync.</p>'+
      '<label class="field in-field"><span>Advertising region</span><select data-ads-region><option value="NA">North America</option><option value="EU">Europe</option><option value="FE">Far East</option></select></label>'+
      '<p class="muted">Amazon requests campaign management access. Hommio uses it to read profiles and attribution reports.</p>'+
      H.button('Use my own credentials','ads-own',{variant:'ghost'})+adsError+'</div>',
      H.button('Cancel','shell-close')+H.button('Sign in with Amazon','ads-start',{variant:'primary'}));
    const market=source?.market||adsMarket();
    document.querySelector('[data-ads-region]').value=['US','CA','MX','BR'].includes(market)?'NA':
      ['AU','JP','SG'].includes(market)?'FE':'EU';
  }
  H.action('ads-start',async el=>{
    const region=document.querySelector('[data-ads-region]').value;
    el.disabled=true;
    try{
      const {authorizeUrl}=await H.settingsRequest(adsUrl(),'POST',{action:'authorize',region});
      if(el.closest('dialog[open]')){
        const source=adsSources.get(adsTarget())?.reconnect;
        if(source)sessionStorage.setItem(adsReturnKey(),source.id);
        else sessionStorage.removeItem(adsReturnKey());
        location.assign(authorizeUrl);
      }
    }catch(e){showAdsError(document.querySelector('[data-ads-error]'),e);el.disabled=false;}
  });
  async function discoverAds(el){
    const form=document.querySelector('[data-ads-form]');
    for(const name of ['market','clientId','clientSecret','refreshToken'])if(!form.elements[name].reportValidity())return;
    el.disabled=true;
    try{
      const {profiles}=await H.settingsRequest(adsUrl(),'POST',{...Object.fromEntries(new FormData(form)),action:'discover'});
      if(!profiles.length)throw Error('No Ads accounts found. Check the marketplace and permissions.');
      if(el.closest('dialog[open]'))void showAdsProfiles(profiles,adsSources.get(adsTarget())?.reconnect);
    }catch(e){showAdsError(form.querySelector('[data-ads-error]'),e);}
    finally{el.disabled=false;}
  }
  H.action('ads-find',discoverAds);
  async function showAdsProfiles(accounts,source){
    H.drawer('Choose an Ads account','<div class="stack" data-ads-choice><div data-profile-list role="status">Finding advertising accounts…</div>'+adsError+'</div>',
      H.button('Cancel','ads-cancel')+H.button('Connect and sync','ads-confirm',{variant:'primary',attrs:{disabled:true}}));
    const root=document.querySelector('[data-ads-choice]');
    const list=root.querySelector('[data-profile-list]');
    try{
      const available=accounts||(await H.settingsRequest(adsUrl(),'POST',{action:'profiles'})).profiles;
      const profiles=source?available.filter(p=>p.id===source.profile&&p.market===source.market):available;
      if(!root.closest('dialog[open]'))return;
      if(!profiles.length){list.textContent='No supported accounts found. Check the advertising region and try again.';return;}
      list.innerHTML=(adsSandbox()?'<p>'+H.amazonEnvironment.badge+' No live advertising account will be linked.</p>':'')+'<label class="field in-field"><span>Ads account</span><select aria-label="Ads account" required data-change="ads-profile">'+
        (profiles.length>1?'<option value="">Choose an account</option>':'')+
        profiles.map(p=>'<option value="'+h(p.id)+'">'+h(p.name)+' · '+h(p.market)+' · '+h(p.id)+'</option>').join('')+
        '</select></label><div data-campaign-list class="stack"></div>';
      if(profiles.length===1)await chooseAdsAccount(list.querySelector('select'),source);
    }catch(e){list.textContent='';showAdsError(root.querySelector('[data-ads-error]'),e);}
  }
  async function chooseAdsAccount(el,source){
    const group=el.closest('[data-ads-choice]');
    const panel=group.querySelector('[data-campaign-list]');
    const submit=group.closest('dialog').querySelector('[data-do="ads-confirm"]');
    const profile=el.value;
    const error=group.querySelector('[data-ads-error]');
    error.hidden=true;
    submit.disabled=true;
    panel.replaceChildren();
    if(!profile)return;
    panel.innerHTML=(adsSandbox()?'<p>Automatic tagging will use sample links and reports.</p>':'<p>Hommio will get a tracking tag from Amazon, apply it to eligible links for this seller and sync results every 6 hours.</p>')+
      '<label class="field in-field"><span>Attribution campaign</span><select aria-label="Attribution campaign" required data-change="ads-campaign">'+
      '<option value="auto">Automatic · Hommio</option><option value="manual">Import an existing campaign by ID</option></select></label>'+
      '<label class="field in-field" data-ads-custom hidden><span>Campaign ID</span><input maxlength="200" required></label>'+
      '<p class="muted" data-ads-mode>Keep Automatic selected to set up new tracking.</p>';
    const picker=panel.querySelector('select');
    if(source&&!source.seller_id){
      picker.value='manual';
      panel.querySelector('[data-ads-custom] input').value=source.campaign;
      changeAdsCampaign(picker);
    }
    submit.disabled=false;
    // Existing report imports are optional. They must never delay or replace automatic activation.
    try{
      const {campaigns}=await H.settingsRequest(adsUrl(),'POST',{action:'campaigns',profile});
      if(!picker.isConnected||el.value!==profile)return;
      campaigns.forEach((id,i)=>picker.add(new Option(id,String(i+1)),picker.options.length-1));
    }catch{
      if(picker.isConnected&&picker.value==='auto')panel.querySelector('[data-ads-mode]').textContent='Recent campaigns unavailable. Automatic setup is still selected.';
    }
  }
  function changeAdsCampaign(el){
    const panel=el.closest('[data-campaign-list]');
    panel.querySelector('[data-ads-custom]').hidden=el.value!=='manual';
    panel.querySelector('[data-ads-mode]').textContent=el.value==='auto'?'Keep Automatic selected to set up new tracking.':
      'Import existing reports only. This selection does not set up automatic tagging.';
  }
  H.action('ads-profile',el=>chooseAdsAccount(el));
  H.action('ads-campaign',changeAdsCampaign);
  H.action('ads-cancel',()=>{H.close();void H.settingsRequest(adsUrl(),'POST',{action:'cancel'}).catch(()=>{});});
  H.action('ads-confirm',el=>{
    const root=document.querySelector('[data-ads-choice]');
    const profile=root.querySelector('[data-change="ads-profile"]');
    const picker=root.querySelector('[data-change="ads-campaign"]');
    const input=root.querySelector('[data-ads-custom] input');
    if(!profile.reportValidity()||!picker.reportValidity()||(picker.value==='manual'&&!input.reportValidity()))return;
    if(picker.value==='auto')return runAds(el,{action:'confirm',profile:profile.value},root);
    const campaign=picker.value==='manual'?input.value.trim():picker.selectedOptions[0].textContent;
    return runAds(el,{action:'confirm',profile:profile.value,campaign},root);
  });
  async function runAds(el,body,form){
    const panel=document.querySelector('.in-ads');
    if(!panel||el.disabled||panel.hasAttribute('aria-busy'))return;
    const target=panel.querySelector('[data-ads-sources]');
    const importing=body.action==='import';
    const output=panel.querySelector(importing?'[data-ads-import-result]':'[data-ads-result]');
    const controls=[...panel.querySelectorAll('select:enabled,button:enabled')];
    const original=el.textContent;
    panel.setAttribute('aria-busy','true');
    controls.forEach(control=>control.disabled=true);
    el.disabled=true;
    el.textContent=importing?'Importing…':body.action==='stop'?'Disconnecting…':'Syncing…';
    output.hidden=true;
    try{
      if(form?.matches('form')){
        if(!form.reportValidity())return;
        Object.assign(body,Object.fromEntries(new FormData(form)));
        const file=form.querySelector('[data-ads-file]')?.files[0];
        if(importing){
          const message=reportFileError(file);
          if(message)throw Error(message);
          if(/[.]xlsx$/i.test(file.name)){
            body.xlsx=await new Promise((resolve,reject)=>{
              const reader=new FileReader();
              reader.onload=()=>resolve(reader.result.split(',')[1]);
              reader.onerror=()=>reject(Error('Cannot read this file.'));
              reader.readAsDataURL(file);
            });
          }else body.csv=await file.text();
        }
      }
      if(!panel.isConnected||form&&!form.closest('dialog[open]'))return;
      const result=await H.settingsRequest(adsUrl(),'POST',body);
      report=undefined;
      if(!panel.isConnected)return;
      if(form?.isConnected)H.close();
      if(!importing)await loadSources(target,body);
      output.hidden=false;
      output.setAttribute('role','status');
      output.className='ui-notice success';
      const selected=adsSources.get(target)?.row;
      if(result.automatic&&!selected?.seller_id){
        output.textContent=result.matched?'Automatic tagging is on. '+(result.rows?'Your reports are synced.':'Waiting for Amazon to report activity.'):
          'Amazon Ads connected. Tagging will start when the matching selling account is active.';
      }else if(result.clicks){
        output.textContent=result.clicks+' simulated clicks · '+result.rows+' ad groups synced.';
      }else output.textContent=result.stopped?'Disconnected. Previous reports are retained.':result.rows?
        result.rows+' row'+(result.rows===1?'':'s')+' saved for '+result.days+' day'+(result.days===1?'':'s')+'.':
        result.automatic?'Waiting for Amazon to report activity.':'No matching rows returned. Previous reports are retained.';
      if(result.stopped&&selected&&!selected.next_poll){output.hidden=true;output.textContent='';}
      if(!output.hidden)output.scrollIntoView({block:'nearest'});
      if(!form)target.querySelector('[data-do="ads-sync"],[data-do="ads-connect"]')?.focus({preventScroll:true});
    }catch(e){
      if(!panel.isConnected)return;
      const current=adsSources.get(target);
      if(body.action==='sync'&&current?.row?.id===body.id){
        current.row.last_error=e.message;
        renderAdsSource(target);
        target.querySelector('[data-do="ads-sync"],[data-do="ads-connect"]')?.focus({preventScroll:true});
      }else{
        const notice=form?.isConnected&&form.querySelector('[data-ads-error]')||output;
        notice.hidden=false;notice.className='ui-notice error';notice.setAttribute('role','alert');notice.textContent=e.message;
      }
    }finally{
      panel.removeAttribute('aria-busy');
      controls.forEach(control=>control.disabled=false);
      el.disabled=false;
      el.textContent=original;
    }
  }
  H.action('ads-submit',el=>{
    const form=document.querySelector('[data-ads-form]');
    if(form?.dataset.adsForm==='connect'&&!form.elements.profile.value)return discoverAds(el);
    if(form)return runAds(el,{action:form.dataset.adsForm==='connect'?'connect':'import'},form);
  });
  function selectedAdsAction(el,action){
    const row=adsSources.get(el.closest('[data-ads-sources]'))?.row;
    if(row?.next_poll)return runAds(el,{action,id:row.id});
  }
  H.action('ads-sync',el=>selectedAdsAction(el,'sync'));
  H.action('ads-stop-confirm',el=>selectedAdsAction(el,'stop'));
  function confirmDisconnect(open){
    const target=adsTarget(),box=target?.querySelector('#ads-disconnect');
    if(!box||target.closest('.in-ads').hasAttribute('aria-busy'))return;
    const control=target.querySelector('[data-do="ads-stop"]');
    box.hidden=!open;
    control.setAttribute('aria-expanded',String(open));
    target.querySelector('select').disabled=open;
    target.querySelector('[data-do="ads-sync"]').disabled=open;
    (open?box.querySelector('[data-do="ads-keep"]'):control).focus();
    box.onkeydown=event=>{if(event.key==='Escape')confirmDisconnect(false);};
  }
  H.action('ads-stop',el=>confirmDisconnect(el.getAttribute('aria-expanded')!=='true'));
  H.action('ads-keep',()=>confirmDisconnect(false));
  function trackingPanel(sandbox=false){
    const selected=channel(),amazon=selected==='amazon';
    const live=liveSettings();
    const source=live?'':'Example tracking parameters.';
    const value=sandbox?(H.amazonEnvironment.setup().settings.attribution_ready?'tag=demo-us-20':'Not configured'):live?'Loading tracking settings…':amazon?'tag=hommio-20':'utm_source=hommio';
    return '<section class="panel"><div class="panel-head"><h2>'+channelName()+' tracking</h2>'+(source?mockTag(source):'')+'</div><div class="panel-body stack">'+
      '<p>Hommio manages the tracking parameters for this channel.</p><dl class="in-facts"><div><dt>'+(amazon?'Attribution tag':'UTM')+
      '</dt><dd data-tracking-value'+(live&&!sandbox?' data-live-tracking="'+selected+'" aria-live="polite"':'')+'>'+value+(sandbox?' '+H.amazonEnvironment.badge:'')+'</dd></div>'+
      settingsFact('Channel',channelName())+settingsFact('Access','Read only')+'</dl></div></section>';
  }
  let trackingObserver;
  H.afterRender(()=>{
    trackingObserver?.disconnect();
    const target=document.querySelector('[data-live-tracking]');
    if(!target)return;
    if(!target.closest('.in-provider-config')){
      readTracking(target);
      return;
    }
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)){
        observer.disconnect();
        readTracking(target);
      }
    },{rootMargin:'160px'});
    trackingObserver=observer;
    observer.observe(target);
  });
  H.action('in-retry-tracking',el=>readTracking(el.closest('[data-live-tracking]')));
  async function readTracking(target){
    if(!target)return;
    const selected=target.dataset.liveTracking;
    target.textContent='Loading tracking settings…';
    try {
      const response=await fetch('/api/admin/tracking?view=configuration&channel='+encodeURIComponent(selected),{
        credentials:'same-origin',cache:'no-store'
      });
      if(!target.isConnected)return;
      if(response.status===401){
        target.innerHTML='Sign in to view tracking settings. '+(H.settingsSignIn?.()||H.link('Sign in','/login'));
        return;
      }
      if(!response.ok)throw Error(H.loadError('tracking settings'));
      const result=await response.json();
      if(!target.isConnected)return;
      if(result.channel!==selected||typeof result.value!=='string')throw Error(H.loadError('tracking settings'));
      target.textContent=result.value||'Not configured';
    } catch {
      if(target.isConnected)target.innerHTML=integrationReadError(H.loadError('tracking settings'),'in-retry-tracking');
    }
  }
  function providerSettings(p,q){
    const live=liveSettings(),yes=!live&&H.connected(p.id),attr='data-provider="'+p.id+'"',state=yes?'Connected':'Disconnected';
    const fromCommunity=live&&p.id==='amazon'&&returnUrl(q)==='/brand/resources/community';
    const fromQuikr=live&&p.id==='shopify'&&returnUrl(q)==='/brand/resources/quikr';
    const backPath=fromCommunity||fromQuikr?returnUrl(q):base+'/settings/integrations';
    const backLabel=fromQuikr?'Back to Quikr':fromCommunity?'Back to '+H.communityLabel:'Integrations';
    const back=H.backLink(backLabel,backPath);
    let sections='';
    const section=(title,body,action='',attrs='')=>'<section class="panel"'+attrs+'><div class="panel-head"><h2>'+H.providerText(title)+'</h2></div><div class="panel-body stack">'+body+(action?'<div class="in-provider-buttons">'+action+'</div>':'')+'</div></section>';
    const providerAttrs=live?' data-integration-id="'+p.id+'" data-integration-detail':'';
    const editor=provider=>H.settingsEditor?.(provider)||'';
    const statusFact=label=>settingsFact(label,live?'Checking…':state,live?' data-integration-status aria-live="polite"':'');
    const configFact=(label,example)=>settingsFact(label,live?'—':example,live?' data-integration-config="'+p.id+'"':'');
    const facts=(body,example)=>'<dl class="in-facts">'+body+(live?settingsFact('Last sync','—',' data-integration-sync'):'')+'</dl>'+(live?'':mockTag(example));
    if(live&&['shopify','klaviyo'].includes(p.id)){
      const configSection=(title,desc,body,attrs='')=>'<section class="in-config-section"'+attrs+'><header><h2>'+H.providerText(title)+'</h2><div class="in-config-desc">'+desc+'</div></header>'+body+'</section>';
      const fallback=(label)=>'<dl class="in-facts" data-config-status hidden>'+statusFact('Authorization')+configFact(label)+(p.id==='shopify'?settingsFact('Last product sync','—',' data-integration-sync'):'')+'</dl>';
      const attrs=providerAttrs+' data-config-status-fallback';
      if(p.id==='shopify'){
        sections=configSection('Step 1 Authorization','Connect your store via Admin OAuth. Hommio uses this to manage coupons.',
          fallback('Shop')+editor('shopify'),attrs+(fromQuikr?' data-domain-entry':''))+
          configSection('Step 2 Customer Account API',H.providerText('Required for cardholder sign-in. Enable customer accounts in Shopify, then open Sales channels → Headless → your storefront → Customer Account API. Register the callback URL, save the credentials here and test sign-in.'),editor('customer'))+
          trackingPanel();
      }else{
        sections=configSection('Klaviyo OAuth','Connect your account to sync segments and audience attributes.',
          fallback('Account')+editor('klaviyo'),attrs);
      }
      return H.head({crumb:'Settings / Integrations',title:p.name+' settings',desc:p.id==='amazon'?'Manage your product catalog and sales attribution.':'Manage this provider’s connection and capabilities.',back})+
        '<div class="in-settings-detail in-provider-config">'+sections+'</div>';
    }
    switch(p.id){
      case 'shopify':
        sections=section('Merchant Admin OAuth','<p>Authorize the store to sync its catalog, discounts and orders.</p>'+facts(configFact('Shop',yes?'fieldwork-coffee.myshopify.com':'Disconnected')+statusFact('Authorization'),'Sample shop and merchant authorization.')+editor('shopify'),'',providerAttrs)+
        trackingPanel()+section('Customer Account API','<p>Consumer sign-in on a magnet uses the Customer Account API. In Shopify Headless, register the callback URL and copy the Customer Account credentials.</p>'+editor('customer'));
        break;
      case 'klaviyo':
        sections=section('Klaviyo OAuth','<p>Authorize the account for profile attributes, segments and audience events.</p>'+facts(statusFact('Authorization')+configFact('Account',yes?'Fieldwork Coffee':'—'),'Sample Klaviyo connection and account.')+editor('klaviyo'),'',providerAttrs);
        break;
      case 'toki': {
        const shopifySettings=h(H.href(integrationSettingsPath('shopify',new URLSearchParams({channel:'dtc'}))));
        const credentialsGuide=live?`<section class="in-toki-credentials" aria-label="Connect your Toki store">
          <h3>Connect your Toki store</h3>
          <ol>
            <li>Connect the Shopify store where Toki is installed in <a href="${shopifySettings}">Shopify settings</a>.</li>
            <li>Select <strong>Open Toki in Shopify</strong>. In Toki, go to <strong>Integrations → External API integrations → Manage integrations</strong> and select <strong>Create integration</strong>.</li>
            <li>Copy the callback URL below into Toki. Review <strong>Permissions</strong> using the checklist below, then select <strong>Save settings</strong>.</li>
            <li>Paste the Client ID and Client Secret from Toki here, then select <strong>Connect Toki</strong> or <strong>Reconnect Toki</strong>. Approve access in Toki and check the connection status here.</li>
          </ol>
          <section aria-label="Toki permissions">
            <h4>Toki permissions to check</h4>
            <p>Use the resource names and access levels shown in Toki. Hommio verifies the store, membership levels and benefits before connecting. The minimum permission set is still being verified.</p>
            <ul>
              <li><strong>Rewards program</strong> — Read and Write. Read rewards and points rules, and create or update earning activities from Brand Hub.</li>
              <li><strong>Members</strong> — Read. Match the signed-in Shopify customer and read their points, primary tier and benefits.</li>
              <li><strong>Approvals</strong> — Read and Write. Send eligible activity completions and read back their status and rewards.</li>
              <li><strong>Paid memberships</strong> — Read. Check this for the membership directory, which includes all tiers Toki returns.</li>
              <li><strong>Merchant settings</strong> — Read. Check this first if Hommio cannot verify your store. The exact permission for the store lookup is still being verified.</li>
            </ul>
            <details class="in-toki-permission-reference">
              <summary>Verified test configuration (32 of 33 permissions)</summary>
              <p>This configuration connected successfully in our test store. It grants broad Read and Write access, including team and billing settings. Review the access with your store administrator before using it.</p>
              <p><strong>Read and Write (both checked)</strong></p>
              <ul>
                <li>Rewards program</li><li>Referrals</li><li>Wallet passes</li><li>Approvals</li>
                <li>Alliances</li><li>Exclusive products</li><li>Campaigns</li><li>Integrations</li>
                <li>Design</li><li>Community</li><li>Members</li><li>Paid memberships</li>
                <li>Team settings</li><li>Social settings</li><li>Billing settings</li><li>Merchant settings</li>
              </ul>
              <p>Dashboard — Read was unchecked.</p>
            </details>
            <p>The Toki consent screen requests <code>api:read</code> and <code>api:write</code>. Changing the resource permissions in Toki invalidates the existing tokens. Save settings in Toki and authorize again here.</p>
          </section>
        </section>`:'';
        sections=live?'<div data-toki-return hidden></div>'+H.tokiConnectionCard(credentialsGuide):section('Loyalty API key',
          '<p>Hommio uses the merchant key to look up signed-in customers’ tiers and balances, award eligible points, and sync redemption options and their points costs.</p>'+
          facts(statusFact('Connection'),'Sample loyalty connection.')+credentialsGuide+editor('toki'),'',providerAttrs);
        break;
      }
      case 'amazon':
        sections=section('Amazon Seller Central',
          (live?'':facts(settingsFact('Channel','Amazon')+statusFact('Connection'),'Sample Amazon connection.'))+
          editor('amazon')+(adsSandbox()?'<div id="sb-content" aria-live="polite"></div>':''))+
          attributionPanel()+trackingPanel(adsSandbox())+(live?'':H.amazonCommunity?.settings()||'')+
          (H.amazonEnvironment?.settings()||'');
        break;
      default:return '';
    }
    if(!live){
      const action=yes?H.button('Disconnect','in-disconnect',{variant:'ghost',attrs:attr}):H.button('Connect','in-authorize',{variant:'primary',attrs:attr});
      sections+=section('Sample workspace connection',mockTag('This state applies only to the local design sample.')+'<p>Use the sample connection to review downstream configuration changes.</p>',action);
    }
    return H.head({crumb:'Settings / Integrations',title:p.name+' settings',desc:p.id==='amazon'?'Manage your product catalog and sales attribution.':'Manage this provider’s connection and capabilities.',back})+
      '<div class="stack in-settings-detail">'+sections+'</div>';
  }
  let logoutState='idle';
  function updateAccountLogout(state){
    logoutState=state;
    const account=document.getElementById('in-live-account');
    const control=account?.querySelector('[data-do="in-logout"]');
    if(control){
      control.disabled=state==='pending';
      control.setAttribute('aria-busy',String(state==='pending'));
    }
    const error=account?.querySelector('[data-logout-error]');
    if(error)error.hidden=state!=='failed';
  }
  function accountTimeZone(){
    const time=window.WorkspaceTime;
    const selected=H.timePreference();
    const option=(value,label)=>'<option value="'+h(value)+'"'+(value===selected?' selected':'')+'>'+h(label)+'</option>';
    const zones=time.availableZones();
    if(selected!=='auto'&&!zones.includes(selected))zones.unshift(selected);
    return '<section class="in-time-preference" aria-label="Time zone"><h3>Time zone</h3>'+
      '<div class="grid-2"><label class="field"><span>Display time zone</span><select data-change="in-time-zone">'+
      option('auto','Auto (device time zone)')+zones.map(zone=>option(zone,zone.replaceAll('_',' '))).join('')+'</select></label>'+
      '<dl class="in-facts"><div><dt>Your time</dt><dd data-current-display-zone>'+h(time.displayZone())+'</dd></div></dl></div>'+
      '<p class="muted small">Your time zone is saved for this account in this browser.</p>'+
      '<p class="ui-notice error" role="alert" data-time-zone-error hidden>Could not save your time zone. Try again.</p></section>';
  }
  H.action('in-time-zone',select=>{
    const section=select.closest('.in-time-preference');
    const error=section.querySelector('[data-time-zone-error]');
    try{
      H.setTimePreference(select.value);
      section.querySelector('[data-current-display-zone]').textContent=window.WorkspaceTime.displayZone();
      error.hidden=true;
      H.toast('Time zone saved.');
    }catch{
      select.value=H.timePreference();
      error.hidden=false;
    }
  });
  function accountFacts(name,email,role){
    return '<dl class="in-facts">'+settingsFact('Name',name)+settingsFact('Email',email)+settingsFact('Role',role)+'</dl>'+
      (liveSettings()?accountTimeZone()+'<div>'+H.button('Log out','in-logout',{variant:'danger',busy:logoutState==='pending'})+
        '<p class="res-error" role="alert" data-logout-error'+(logoutState==='failed'?'':' hidden')+'>Could not sign out. Try again.</p></div>':'');
  }
  H.page(base+'/settings/account',()=>{
    const live=liveSettings();
    return H.head({crumb:'Settings',title:'Account',desc:'View your login and workspace access.'})+
      '<section class="panel"><div class="panel-head"><h2>Workspace account</h2>'+(live?'':mockTag('Example workspace identity.'))+
      '</div><div class="panel-body stack" '+(live?'id="in-live-account" aria-live="polite"':'')+'>'+
      (live?'<p>Loading account…</p>':accountFacts('Jamie Moore','jamie@fieldwork.example','Brand administrator'))+'</div></section>';
  });
  H.afterRender(()=>{
    const target=document.getElementById('in-live-account');
    if(!target)return;
    H.readWorkspaceAccount().then(result=>{
      if(!target.isConnected)return;
      if(!result){target.innerHTML='<p>Sign in to view your workspace account.</p>'+(H.settingsSignIn?.()||H.link('Sign in','/login'));return;}
      const {customer,authUser,access}=result;
      if(!target.isConnected)return;
      target.innerHTML=accountFacts(customer.nickname||'—',authUser.email||customer.email||'—',
        access.role || (access.canWriteConfig?'Brand administrator':'Restricted access'));
      if(access.role==='Admin' || access.role==='Member'){
        const team=document.createElement('div');
        team.className='stack in-team';
        if(access.sharedOnly){
          target.querySelector('.in-facts').after(team);
          void teamRequest(team);
          return;
        }
        target.closest('section').after(team);
        if(access.role==='Member'){
          team.innerHTML='<div>'+H.button('Return to my workspace','team-home')+'</div>';
        }else{
          team.innerHTML='<p class="ui-notice info" role="status">Loading members…</p>';
          void teamRequest(team);
        }
      }
    }).catch(err=>{if(target.isConnected)target.innerHTML='<p role="alert">'+h(err.message)+'</p>';});
  });
  function renderTeam(team,{members=[],workspaces,invitations,sharedOnly}){
    if(sharedOnly){
      team.replaceChildren();
      if(workspaces.length<2)return;
      team.innerHTML='<form class="in-member-row"><label class="field"><span>Switch workspace</span>'+
        '<select name="workspace" required><option value="">Choose a workspace</option>'+
        workspaces.map(w=>'<option value="'+h(w.id)+'">'+h(w.name)+'</option>').join('')+
        '</select></label><button class="btn secondary" type="submit">Switch</button></form>';
      team.querySelector('form').onsubmit=event=>{
        event.preventDefault();
        void teamRequest(team,{action:'open',id:event.target.elements.workspace.value});
      };
      return;
    }
    const row=(text,label,action,id)=>'<div class="in-member-row"><span>'+h(text)+'</span>'+
      H.button(label,action,{attrs:{'data-id':id}})+'</div>';
    const panel=(name,body)=>'<section class="panel"><div class="panel-head"><h2>'+name+
      '</h2></div><div class="panel-body stack">'+body+'</div></section>';
    const shared=workspaces.map(w=>row(w.name,'Open workspace','team-open',w.id)).join('');
    team.innerHTML=shared?panel('Shared workspaces',shared):'';
    const invites=Array.isArray(invitations);
    const people=members.map(m=>row(m.email,'Remove','team-remove',m.id)).join('');
    const pending=(invitations||[]).map(item=>{
      const attrs={'data-id':item.id};
      return '<div class="in-member-row"><span>'+h(item.email)+'</span><small class="team-status">'+
        (item.status==='expired'?'Expired':'Pending')+'</small>'+H.button('Resend','team-resend',{attrs})+
        H.button('Cancel invitation','team-cancel',{attrs,variant:'danger'})+'</div>';
    }).join('');
    team.innerHTML+=panel('Members',
      '<p class="muted">Members can manage '+(channel()==='amazon'?'products and campaigns':'products, campaigns and coupons')+'. Only admins can change brand details, integrations and team access.</p>'+
      '<form class="in-member-row"><label class="field"><span>Member email</span>'+
      '<input name="email" type="email" placeholder="'+(invites?'name@company.com':'Existing Brand Hub email')+'" required maxlength="254"></label>'+
      '<button class="btn primary" type="submit">'+(invites?'Invite member':'Add member')+'</button></form>'+
      (invites?'<p class="muted">Invitations expire in 24 hours. Access starts when the invitation is accepted.</p>':'')+
      (pending?'<h3>Invitations</h3>'+pending:'')+(invites&&people?'<h3>Active members</h3>':'')+people);
    team.querySelector('form').onsubmit=event=>{
      event.preventDefault();
      void teamRequest(team,{action:invites?'invite':'add',email:event.target.elements.email.value.trim()});
    };
  }
  async function teamRequest(team,input){
    if(!team || team.inert)return;
    team.inert=true;
    team.querySelector('[data-team-error]')?.remove();
    try{
      const result=await H.settingsRequest('/api/brand/members',input?'POST':'GET',input);
      if(input?.action==='open'||input?.action==='home'){
        window.notifyBrandTabs?.('workspace');
        location.replace('/brand/settings/account');
        return;
      }
      if(!team.isConnected)return;
      renderTeam(team,result);
      if(input)H.toast(({invite:'Invitation sent',resend:'Invitation resent',cancel:'Invitation cancelled',add:'Member access granted',remove:'Member removed'})[input.action]);
    }catch(error){
      if(!input)team.innerHTML='<div>'+H.button('Try again','team-retry')+'</div>';
      const message=document.createElement('p');
      message.className='ui-notice error';
      message.dataset.teamError='';
      message.setAttribute('role','alert');
      message.textContent=error.message;
      const form=team.querySelector('form');
      if(form)form.after(message);
      else team.prepend(message);
    }finally{team.inert=false;}
  }
  for(const action of ['resend','cancel']){
    H.action('team-'+action,el=>teamRequest(el.closest('.in-team'),{action,id:el.dataset.id}));
  }
  H.action('team-retry',el=>teamRequest(el.closest('.in-team')));
  H.action('team-open',el=>teamRequest(el.closest('.in-team'),{action:'open',id:el.dataset.id}));
  H.action('team-home',el=>teamRequest(el.closest('.in-team'),{action:'home'}));
  H.action('team-remove',el=>{
    const email=el.closest('.in-member-row').querySelector('span').textContent;
    H.dialog('Remove member?', '<p>'+h(email)+' will lose access to this workspace.</p>',
      H.button('Cancel','shell-close')+H.button('Remove member','team-confirm',{variant:'danger',attrs:{'data-id':el.dataset.id}}));
  });
  H.action('team-confirm',el=>{
    H.close();
    return teamRequest(document.querySelector('.in-team'),{action:'remove',id:el.dataset.id});
  });
  H.action('in-logout',async ()=>{
    if(logoutState==='pending')return;
    updateAccountLogout('pending');
    try {
      await H.settingsRequest('/api/auth/logout','POST');
      window.notifyBrandTabs?.('logout');
      location.replace('/login?next='+encodeURIComponent(location.pathname+location.search));
    } catch {
      updateAccountLogout('failed');
    }
  });
  H.page(base+'/settings/integrations',(path,q)=>{
    const detailId=path.slice((base+'/settings/integrations').length+1),detail=providerFor(detailId);
    if(detailId){
      if(!inChannel(detail))return H.empty('Provider unavailable in this channel','Review the available connections.',H.link('Integrations',base+'/settings/integrations'));
      const view=providerSettings(detail,q);
      if(view)return view;
    }
    const requested=q.get('provider'), back=returnUrl(q);
    const live=liveSettings();
    const cards=providers.filter(p=>inChannel(p)&&integrationProviders.includes(p.id)).sort((a,b)=>Number(b.id===requested)-Number(a.id===requested));
    const ret=back?H.backLink(back.includes('/resources/')?'Back to resource':'Return to previous page',back):'';
    return H.head({crumb:'Settings',title:'Integrations',desc:'Manage data sources and the capabilities each provider makes available.',back:ret})+
      '<div class="in-providers'+(live&&channel()==='dtc'?' in-providers-dtc':'')+'">'+cards.map(p=>integrationCard(p,p.id===requested)).join('')+'</div>';
  });
  function confirmConnection(el,connect) {
    const id=el.dataset.provider,p=providerFor(id);
    if(liveSettings() || !p || connect && H.connected(id))return;
    const action=connect?'Connect':'Disconnect';
    const detail=connect?'Allow this sample workspace to use the following capabilities.':'These capabilities will be unavailable for new configurations after disconnecting.';
    H.dialog(action+' '+p.name,'<div class="in-confirm"><p>'+mockTag('This action changes a simulated provider connection.')+' '+detail+'</p><ul>'+p.capabilities.map(item=>'<li>'+h(item)+'</li>').join('')+'</ul><p class="muted small">Prototype authorization is saved in this browser.</p></div>',
      H.button('Cancel','in-close',{variant:'secondary'})+H.button(action,'in-connection-confirm',{variant:'primary',attrs:'data-provider="'+id+'" data-enable="'+connect+'"'}));
  }
  H.action('in-close',()=>H.close());
  H.action('in-authorize',el=>confirmConnection(el,true));
  H.action('in-disconnect',el=>confirmConnection(el,false));
  H.action('in-connection-confirm',el=>{
    if(liveSettings())return;
    const id=el.dataset.provider,yes=el.dataset.enable==='true',back=returnUrl(H.ctx.query);
    H.setConnection(id,yes);
    H.close();
    if(yes&&back) H.go(back); else H.render();
    H.toast(providerFor(id).name+(yes?' connected in this prototype.':' disconnected.'));
  });
  const defaultIdentity={
    name:'Fieldwork Coffee',logo:'',wordmark:'',
    ...H.defaultPreviewColors
  };
  const brandFieldExamples={
    name:'Example brand name supplied by the workspace.',
    logo:'Initials generated from the example brand name.',
    primaryColor:'Example primary color supplied by the workspace.',
    secondaryColor:'Example secondary color supplied by the workspace.'
  };
  function savedColor(value,fallback) {
    return typeof value==='string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toUpperCase() : fallback;
  }
  function identity() {
    const saved=H.get('identity',{}), d={...defaultIdentity,...saved};
    delete d.website;
    d.primaryColor=savedColor(saved.primaryColor,savedColor(saved.color,defaultIdentity.primaryColor));
    d.secondaryColor=savedColor(saved.secondaryColor,defaultIdentity.secondaryColor);
    if(Array.isArray(saved.mockFields)){
      d.mockFields=saved.mockFields.filter(key=>Object.hasOwn(brandFieldExamples,key));
      for(const key of ['primaryColor','secondaryColor'])if(d.mockFields.includes(key))d[key]=defaultIdentity[key];
    }else{
      // Earlier saves copied untouched defaults along with any fields the operator changed.
      d.mockFields=Object.keys(brandFieldExamples).filter(key=>d[key]===defaultIdentity[key]);
      if(!saved.primaryColor && d.primaryColor==='#29473B')d.mockFields.push('primaryColor');
    }
    return d;
  }
  function usesExample(d,key) {
    return d.mockFields.includes(key) && (key!=='logo'||(!d.logo && d.mockFields.includes('name')));
  }
  function previewInk(color) {
    const channels = color.slice(1).match(/../g).map(pair=>{
      const value=parseInt(pair,16)/255;
      return value <= .04045 ? value/12.92 : Math.pow((value+.055)/1.055,2.4);
    });
    const luminance=.2126*channels[0]+.7152*channels[1]+.0722*channels[2];
    return luminance>.179?'#101010':'#ffffff';
  }
  function safeLogo(logo) {return /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(logo||'')?logo:'';}
  H.previewBrand=()=>{
    const d=identity();
    return {name:liveSettings()?H.savedBrandName():d.name,color:d.primaryColor,primaryColor:d.primaryColor,secondaryColor:d.secondaryColor,
      ink:previewInk(d.primaryColor),font:'system-ui, sans-serif',logo:safeLogo(d.logo)};
  };
  function logoInitials(name) {
    return String(name).trim().split(/\s+/).map(s=>s[0]).slice(0,2).join('').toUpperCase()||'FC';
  }
  function logoTag(d) {
    const source=H.brandLogoSource(d.logo);
    return source?'<img src="'+h(source)+'" alt="'+h(d.name)+' logo">':h(logoInitials(d.name));
  }
  function field(label,html,hint='') {return '<label class="field in-field"><span>'+label+'</span>'+html+(hint?'<small class="muted">'+h(hint)+'</small>':'')+'</label>';}
  let identityDraft;
  let logoRead=0;
  let canSaveLiveIdentity=false;
  function brandField(key,control) {
    const visible=usesExample(identityDraft,key);
    return '<div class="field in-field">'+control+'<span id="in-example-'+key+'"'+(visible?'':' hidden')+'>'+mockTag(brandFieldExamples[key])+'</span></div>';
  }
  function userEdited(key) {
    identityDraft.mockFields=identityDraft.mockFields.filter(field=>field!==key);
    const marker=element('in-example-'+key);
    if(marker)marker.hidden=true;
    if(key==='name'){
      const initials=element('in-example-logo');
      if(initials)initials.hidden=!usesExample(identityDraft,'logo');
    }
  }
  function identitySaveButton(canSave){
    return H.button('Save brand identity','in-save-identity',{variant:'primary',
      attrs:canSave?{}:{disabled:true,'aria-describedby':'in-save-unavailable'}});
  }
  const logoButtonLabel=logo=>logo?'Replace logo':'Upload logo';
  function identityLogoField(d){
    const choose=H.button(logoButtonLabel(d.logo),'in-choose-logo',{size:'sm',
      attrs:{id:'in-logo-choose','aria-describedby':'in-logo-hint'}});
    return '<div class="field in-field" role="group" aria-labelledby="in-logo-title"><span id="in-logo-title">Brand logo</span>'+
      '<div class="in-logo-upload"><div id="in-current-logo" aria-live="polite">'+logoTag(d)+'</div>'+
      '<div class="in-image-controls">'+choose+
      '<small id="in-logo-hint" class="muted">PNG, JPEG or WebP. Up to 800 KB.</small></div>'+
      '<input hidden type="file" accept="image/png,image/jpeg,image/webp" data-change="in-upload" aria-label="Upload brand logo" id="in-logo-file">'+
      '</div></div>';
  }
  function identityAppearance(d,{saved,label='Sample settings',note='',logoDefaults=d.mockFields}){
    return '<div class="in-identity"><section class="panel"><div class="panel-head"><h2>Brand appearance</h2>'+H.badge(saved?'Saved':label,saved?'green':'neutral')+'</div><div class="panel-body in-identity-fields">'+
      (note?'<p class="muted in-identity-note">'+h(note)+'</p>':'')+
      brandField('logo',identityLogoField(d))+
      brandField('name',field('Brand name','<input id="in-name" maxlength="60" required value="'+h(d.name)+'" data-input="in-preview">'))+
      brandField('primaryColor',H.colorField('primary','Primary color',d.primaryColor,
        'Colors primary actions in Brand Hub and the pack-size badge and selected bottom navigation item on the consumer screen.',logoDefaults.includes('primaryColor')))+
      brandField('secondaryColor',H.colorField('secondary','Secondary color',d.secondaryColor,
        'Colors supporting surfaces and selections in Brand Hub and the Use Coupons strip on the consumer screen.',logoDefaults.includes('secondaryColor')))+'</div></section></div>';
  }
  H.page(base+'/settings/identity',(_path,q)=>{
    const back=q.get('setup')==='1'?H.backLink('Back to dashboard',base+'/dashboard'):'';
    const live=liveSettings();
    const save=live?'<span data-identity-save hidden></span>':identitySaveButton(true);
    const header=H.head({crumb:'Settings',title:'Brand identity',desc:'Set how your brand appears when a household taps a card.',back,actions:save});
    canSaveLiveIdentity=false;
    if(live)return header+accountGuidance+'<div class="stack" data-live-identity><p role="status">Loading brand identity…</p></div>';
    identityDraft=identity();
    return header+identityAppearance(identityDraft,{saved:Boolean(H.get('identity',null)||H.get('setup-identity',false))});
  });
  H.afterRender(()=>{
    const target=document.querySelector('[data-live-identity]');
    if(target)readLiveIdentity(target);
  });
  async function readLiveIdentity(target){
    try {
      const [session,config]=await Promise.allSettled([
        H.readWorkspaceAccount(),H.readBrandIdentity()
      ]);
      if(!target.isConnected)return;
      if(session.status==='rejected')throw session.reason;
      const account=session.value;
      if(!account){target.innerHTML=H.settingsSignIn();return;}
      if(!account.access.canWriteBrandInfo){target.innerHTML='<p>Brand identity is read only for this account.</p>';return;}
      if(config.status==='rejected')throw config.reason;
      const {brand}=config.value;
      canSaveLiveIdentity=config.value.canSave!==false;
      const logoDefaults=['primaryColor','secondaryColor'].filter(key=>!savedColor(brand?.[key]));
      identityDraft={name:brand?.brandName||'',logo:brand?.brandLogo||'',wordmark:brand?.brandWordmarkUrl||'',
        primaryColor:savedColor(brand?.primaryColor,defaultIdentity.primaryColor),
        secondaryColor:savedColor(brand?.secondaryColor,defaultIdentity.secondaryColor),mockFields:[]};
      target.innerHTML=(canSaveLiveIdentity?'':'<p id="in-save-unavailable">Saving brand settings is temporarily unavailable.</p>')+
        identityAppearance(identityDraft,{saved:Boolean(brand?.brandName),label:'Not saved',logoDefaults});
      H.refreshIdentitySwatches?.();
      const save=target.parentElement.querySelector('[data-identity-save]');
      save.innerHTML=identitySaveButton(canSaveLiveIdentity);
      save.hidden=false;
    } catch(error){if(target.isConnected)target.innerHTML='<p role="alert">'+h(error.message)+'</p>';}
  }
  const element=id=>document.getElementById(id);
  H.identityLogo=()=>identityDraft?.logo || '';
  function updatePreview(input) {
    if(!element('in-name'))return;
    const d=identityDraft;
    d.name=element('in-name').value.trim();
    if(input?.id==='in-name'){
      userEdited('name');
      if(!d.logo)element('in-current-logo').textContent=logoInitials(d.name);
    }
  }
  function changeLogo(logo) {
    logoRead++;
    identityDraft.logo=logo;
    userEdited('logo');
    element('in-current-logo').innerHTML=logoTag(identityDraft);
    element('in-logo-choose').textContent=logoButtonLabel(logo);
    H.refreshIdentitySwatches?.();
    updatePreview();
  }
  H.onIdentityColorChange=(key,hex)=>{
    if(!element('in-name') || !['primary','secondary'].includes(key))return;
    userEdited(key+'Color');
    if(!hex)return;
    identityDraft[key+'Color']=hex;
    updatePreview();
  };
  H.action('in-preview',updatePreview);
  H.action('in-choose-logo',()=>document.getElementById('in-logo-file')?.click());
  H.action('in-upload',el=>{
    const file=el.files?.[0]; if(!file) return;
    el.value='';
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>800*1024) {
      H.toast('Choose a PNG, JPEG or WebP file under 800 KB.'); return;
    }
    const reader=new FileReader();
    const current=identityDraft,revision=++logoRead;
    reader.onload=()=>{if(revision!==logoRead||current!==identityDraft||!el.isConnected)return;changeLogo(safeLogo(reader.result));};
    reader.onerror=()=>H.toast('The image could not be read. Choose another file.');
    reader.readAsDataURL(file);
  });
  H.action('in-save-identity',async el=>{
    const live=liveSettings();
    if(el.disabled || (live&&!canSaveLiveIdentity))return;
    const d=identityDraft;
    const logo=d.logo;
    if(logo&&document.querySelector('[data-logo-default]')){
      el.disabled=true;
      try {await H.refreshIdentitySwatches();}
      finally {if(el.isConnected)el.disabled=false;}
      if(!el.isConnected||identityDraft!==d||d.logo!==logo)return;
    }
    updatePreview();
    const nameInput=element('in-name');
    nameInput.setCustomValidity(nameInput.value.trim()?'':'Enter a brand name.');
    if(!nameInput.reportValidity())return;
    for(const key of ['primary','secondary']){
      const hex=H.colorValue(key);
      if(!hex){
        const input=element('identity-hex-'+key);
        input?.focus();
        input?.reportValidity();
        return;
      }
      identityDraft[key+'Color']=hex;
    }
    if(live){
      const label=el.textContent;
      el.disabled=true;
      el.setAttribute('aria-busy','true');
      el.textContent='Saving…';
      try {
        await H.settingsRequest('/api/brand/identity','POST',{brandName:d.name,brandLogo:d.logo,brandWordmarkUrl:d.wordmark,
          primaryColor:d.primaryColor,secondaryColor:d.secondaryColor});
        H.refreshBrandIdentity();
        const brandId=window.brandAccount?.customer?.id;
        if(brandId!=null)window.notifyBrandTabs?.({brandIdentity:brandId});
        if(!el.isConnected)return;
        if(H.ctx.query.get('setup')==='1')H.go(base+'/dashboard');else H.render();
        H.toast('Brand identity saved.');
      } catch(error){if(el.isConnected)H.toast(error.message);}
      finally{
        if(el.isConnected){
          el.disabled=false;
          el.removeAttribute('aria-busy');
          el.textContent=label;
        }
      }
      return;
    }
    // Keep the single-color field readable in the standalone preview.
    H.set('identity',{...identityDraft,color:identityDraft.primaryColor});
    H.set('setup-identity',true);
    if(H.ctx.query.get('setup')==='1')H.go(base+'/dashboard');else H.render();
    H.toast('Brand identity saved.');
  });
})();
