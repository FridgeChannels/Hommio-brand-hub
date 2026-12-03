/* V1.1 design prototype. All reporting events and authorizations are local samples. */
(() => {
  'use strict';
  const H = window.Hub;
  const mockTag = scope => H.mockTag?.(scope) || '';
  const base = '/brand';
  const channel = () => H.channel?.() === 'amazon' ? 'amazon' : 'dtc';
  const channelName = () => channel()==='amazon' ? 'Amazon' : 'DTC';
  const sampleVersion = () => Number(H.get('report-sample-version',0)) || 0;
  const endDate = Date.UTC(2026, 11, 2);
  const dayMs = 86400000;
  const number = new Intl.NumberFormat('en-US');
  const usd = new Intl.NumberFormat('en-US', {style:'currency',currency:'USD',maximumFractionDigits:0});
  const dateFmt = new Intl.DateTimeFormat('en-US', {month:'short',day:'numeric',timeZone:'UTC'});
  const sampleDays=90;
  const isoDay = time => new Date(time).toISOString().slice(0,10);
  const firstReportDay=isoDay(endDate-(sampleDays-1)*dayMs), lastReportDay=isoDay(endDate);
  const money = x => usd.format(x);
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
  function totals(rows) {
    const claimed=new Set(), repeatHouseholds=new Set();
    for(const row of rows){
      if(row.claim)claimed.add(row.household);
      if((row.use || row.redirect || row.searchRedirect) && claimed.has(row.household))repeatHouseholds.add(row.household);
    }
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
  function householdChart(points, key, label) {
    const xStart = 36, xEnd = 506, yStart = 16, yEnd = 105;
    const maximum = Math.max(1, ...points.map(point=>point[key]));
    const x = index => points.length===1?(xStart+xEnd)/2:xStart+(xEnd-xStart)*index/(points.length-1);
    const y = value => yEnd-(yEnd-yStart)*value/maximum;
    const line = points.map((point,index)=>(index?'L':'M')+x(index)+' '+y(point[key])).join(' ');
    const area = line+' L'+x(points.length-1)+' '+yEnd+' L'+xStart+' '+yEnd+' Z';
    const ticks = [0,maximum].map(value=>'<line class="in-guide" x1="'+xStart+'" x2="'+xEnd+'" y1="'+y(value)+'" y2="'+y(value)+'"/><text x="'+(xStart-6)+'" y="'+(y(value)+4)+'" text-anchor="end">'+count(value)+'</text>').join('');
    const tickCount=Math.min(points.length,4);
    const labels=Array.from({length:tickCount},(_,i)=>{
      const index=Math.round(i*(points.length-1)/Math.max(1,tickCount-1));
      return '<text x="'+x(index)+'" y="125" text-anchor="middle">'+h(dateFmt.format(new Date(points[index].date)))+'</text>';
    }).join('');
    const point=points.length===1?'<circle cx="'+x(0)+'" cy="'+y(points[0][key])+'" r="3" fill="var(--in-accent)"/>':'';
    return '<svg class="in-household-trend" viewBox="0 0 530 134" role="img" aria-label="'+h(label)+' trend">'+
      ticks+'<path class="in-area" d="'+area+'"/><path class="in-line" d="'+line+'"/>'+point+labels+'</svg>';
  }
  const library=window.MetricLibrary;
  const classic=(label,path,options={})=>H.classicLink?.(label,path,{variant:'secondary',...options}) ||
    '<a class="btn '+h(options.variant||'secondary')+'" target="_blank" rel="noopener" href="http://localhost:8080'+h(path)+'">'+h(label)+'</a>';
  const rawDescription={
    revenue_household:'Estimate from households that claimed a coupon and then visited the store.',
    repurchase_rate:'Estimated returning households as a share of active households.',
    cumulative_revenue:'Revenue from the channel attribution report for the selected dates.',
    verified_attributed_sales:'Attributed sales amount reported by the channel platform.',
    revenue_report:'Attributed revenue and orders reported by the channel platform.'
  };
  const removedCommunityMetrics = new Set(['related_product_clicks', 'synced_posts']);
  function reportCatalog() {
    return library.catalogFor(channel()).filter(metric => !removedCommunityMetrics.has(metric.key));
  }
  let libraryDraft=[];
  function selectedMetrics(){
    if(!library)return [];
    const catalog=reportCatalog(),allowed=new Set(catalog.map(m=>m.key));
    return H.get('overview-metric-layout',library.defaultLayout(channel())).filter(key=>allowed.has(key));
  }
  function renderLibrary(focusKey){
    const catalog=reportCatalog();
    const groups=by(catalog,metric=>metric.board);
    const allSelected=catalog.length>0 && libraryDraft.length===catalog.length;
    const content='<div class="in-library"><div class="in-library-toolbar"><p>Choose the metrics and display order for '+channelName()+'.</p>'+
      '<label><input id="in-library-all" type="checkbox" data-change="in-library-all" '+(allSelected?'checked ':'')+(catalog.length?'':'disabled')+'> Select all</label></div>'+groups.map(([board,entries])=>{
      const selected=libraryDraft.filter(key=>entries.some(metric=>metric.key===key));
      const ordered=[...selected.map(key=>entries.find(item=>item.key===key)),...entries.filter(item=>!selected.includes(item.key))];
      return '<fieldset><legend>'+h(board)+'</legend>'+ordered.map(metric=>{
        const order=selected.indexOf(metric.key),checked=order>=0;
        const movement=checked?['earlier','later'].map(direction=>{
          const disabled=direction==='earlier'?order===0:order===selected.length-1;
          const label='Move '+metric.label+' '+direction;
          return '<button type="button" class="in-move" data-do="in-library-move" data-key="'+metric.key+'" data-direction="'+direction+'" aria-label="'+h(label)+'" title="'+h(label)+'" '+(disabled?'disabled':'')+'>'+H.icon(direction==='earlier'?'arrow-up':'arrow-down',14)+'</button>';
        }).join(''):'';
        return '<div class="in-metric-choice"><label><input type="checkbox" data-change="in-library-toggle" data-key="'+metric.key+'" aria-label="'+h(metric.label)+'" '+(checked?'checked':'')+'><span><b>'+h(metric.label)+'</b><small>'+h(rawDescription[metric.key]||metric.description)+'</small></span></label><span>'+movement+'</span></div>';
      }).join('')+'</fieldset>';
    }).join('')+'</div>';
    H.dialog('Dashboard metric library',content,H.button('Cancel','in-close')+H.button('Save metrics','in-library-save',{variant:'primary'}));
    document.getElementById('in-library-all').indeterminate=libraryDraft.length>0 && !allSelected;
    if(focusKey)document.querySelector('dialog input[data-key="'+focusKey+'"]')?.focus({preventScroll:true});
  }
  H.action('in-library',()=>{
    if(!library)return;
    libraryDraft=[...new Set(selectedMetrics())];
    renderLibrary();
  });
  H.action('in-library-all',el=>{
    const available=reportCatalog().map(metric=>metric.key);
    libraryDraft=el.checked?[...new Set([...libraryDraft,...available])]:[];
    renderLibrary();
    document.getElementById('in-library-all').focus({preventScroll:true});
  });
  H.action('in-library-toggle',el=>{
    libraryDraft=library.toggleMetric(libraryDraft,el.dataset.key);
    renderLibrary(el.dataset.key);
  });
  H.action('in-library-move',el=>{
    libraryDraft=library.moveMetric(libraryDraft,el.dataset.key,el.dataset.direction,reportCatalog());
    renderLibrary(el.dataset.key);
  });
  H.action('in-library-save',()=>{
    H.set('overview-metric-layout',libraryDraft.slice());
    H.close();H.render();H.toast(channelName()+' metric layout saved.');
  });
  H.action('in-refresh-sample',()=>{
    const version=sampleVersion()===1?2:1;
    H.set('report-sample-version',version);
    H.render();H.toast(channelName()+' sample activity and channel report updated.');
  });
  const countMetrics = {
    active_household:'active', revenue_household:'revenueHouseholds', product_impressions:'impressions',
    recommendation_clicks:'clicks', dtc_jump:'redirects', amazon_jump:'redirects', search_volume:'searches',
    no_result_searches:'misses', survey_completion:'completions', synced_posts:'posts',
    related_product_clicks:'postClicks', points_issued:'points', points_action_completion:'actions', tool_usage:'tools'
  };
  const rates = {search_hit_rate:'matchRate', search_jump_rate:'redirectRate', repurchase_rate:'repeatRate'};
  function metricReadout(key, result, rows) {
    if(key==='points_issued' && H.connected('toki')) return 'Awaiting Toki ledger';
    if(Object.hasOwn(countMetrics,key)) return count(result[countMetrics[key]]);
    if(Object.hasOwn(rates,key)){
      const value=result[rates[key]];
      return value==null?'No activity yet':percent(value);
    }
    switch(key){
      case 'cumulative_revenue':
      case 'verified_attributed_sales': return money(result.revenue);
      case 'product_ranking': return count(unique(rows.filter(r=>r.impression),'productIndex'))+' products';
      case 'top_search_terms': return by(rows.filter(r=>r.search),r=>r.term).sort((a,b)=>b[1].length-a[1].length)[0]?.[0]||'No searches';
      case 'survey_results': return count(result.completions)+' responses';
      case 'coupon_funnel': return count(result.unlocks)+' unlocks · '+count(result.claims)+' claims · '+count(result.uses)+' uses';
      case 'revenue_report': return money(result.revenue)+' · '+count(result.orders)+' orders';
      default: return 'Unavailable';
    }
  }
  const dateRanges = new Map([
    ['month','This month'],['7','Last 7 days'],['30','Last 30 days'],['90','Last 90 days'],['custom','Custom dates']
  ]);
  const channelMetrics = new Set(['cumulative_revenue','verified_attributed_sales','revenue_report']);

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
      '<label class="in-field"><span>Batch</span><select name="batch" aria-label="Batch">'+option('','All batches',batch)+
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

  function analytics(path,query=new URLSearchParams()) {
    const filters=reportFilters(query);
    const catalog=reportCatalog();
    const boards=library.layoutBoards(selectedMetrics(),catalog);
    const actions=H.button('Metric library','in-library')+
      H.button(sampleVersion()?'Run scheduled update':'Load sample data','in-refresh-sample');
    const intro=H.head({title:'Analytics',actions});
    const controls=filterBar(filters);
    if(!filters.valid)return intro+'<div class="stack in-report">'+controls+
      '<p role="alert">Choose a start and end date between '+firstReportDay+' and '+lastReportDay+', with the start on or before the end.</p></div>';

    const offset=(endDate-Date.parse(filters.end))/dayMs;
    const days=1+(Date.parse(filters.end)-Date.parse(filters.start))/dayMs;
    const periodRows=inRange(events(),days,offset);
    const rows=filters.batch?periodRows.filter(row=>row.batchId===filters.batch):periodRows;
    const result={...totals(rows),...attributed(days,offset)};
    const period=filters.range==='month'?'this month':filters.start===filters.end?filters.start:filters.start+' – '+filters.end;
    const source='<p class="in-attribution">'+channelName()+' metrics for '+h(period)+'. '+
      (filters.batch?'Card activity for '+h(filters.batch)+'. ':'')+'Revenue is the channel total for the selected dates. '+
      mockTag('Sample household activity and channel attribution reports.')+'</p>';
    const householdKeys=['active_household','revenue_household'];
    const points=rows.length?series(rows,days,offset):[];
    function card(metric, type) {
      const isChannel=channelMetrics.has(metric.key);
      const chart=type==='household' && points.length>0;
      const note=isChannel && filters.batch?'Channel total for the selected dates.':
        metric.key==='active_household'?'Each card counts once in the selected period. The trend shows daily opens.':rawDescription[metric.key]||metric.description;
      const reading=rows.length || isChannel || metric.key==='points_issued' && H.connected('toki')
        ? metricReadout(metric.key,result,rows) : 'No activity';
      return '<article class="panel in-metric-card in-metric-'+type+'" data-analyse-metric="'+metric.key+'">'+
        '<div class="in-metric-heading"><div><h3>'+h(metric.label)+'</h3><p>'+h(note)+'</p></div>'+
        '<strong>'+h(reading)+'</strong></div>'+
        (chart?householdChart(points,countMetrics[metric.key],metric.label):'')+'</article>';
    }
    const communityReport=H.communityAnalytics?.()||'';
    if(communityReport && !boards.some(section=>section.board==='Belonging')) {
      boards.push({board:'Belonging',numbers:[],panels:[]});
    }
    const sections=boards.map(({board,numbers,panels})=>{
      const households=numbers.filter(metric=>householdKeys.includes(metric.key));
      const summary=numbers.find(metric=>metric.key==='cumulative_revenue');
      const figures=numbers.filter(metric=>!householdKeys.includes(metric.key)&&metric!==summary);
      return '<section class="in-metric-board"'+(board==='Belonging'?' id="analytics-belonging"':'')+' aria-label="'+h(board)+'"><h2>'+h(board)+'</h2>'+
        (households.length?'<div class="in-household-grid">'+households.map(metric=>card(metric,'household')).join('')+'</div>':'')+
        (summary?card(summary,'summary'):'')+
        (figures.length?'<div class="in-metric-grid">'+figures.map(metric=>card(metric,'number')).join('')+'</div>':'')+
        panels.map(metric=>card(metric,'detail')).join('')+(board==='Belonging'?communityReport:'')+'</section>';
    });
    return intro+'<div class="stack in-report">'+controls+source+(sections.join('')||'<p>Choose metrics from the library to add them here.</p>')+'</div>';
  }
  H.page(base+'/analytics',analytics);
  const providers = [
    {id:'amazon',name:'Amazon',mark:'a',connected:true,capabilities:['Selling accounts','Marketplace catalog','Amazon coupons','Amazon Attribution']},
    {id:'shopify',name:'Shopify',mark:'S',connected:true,capabilities:['Products sync','Coupons / discounts sync']},
    {id:'toki',name:'Toki / Loyalty',mark:'T',connected:false,capabilities:['Membership levels','Points ledger','Loyalty attributes']},
    {id:'recharge',name:'Recharge',mark:'R',connected:false,capabilities:['Subscription profile attributes']},
    {id:'klaviyo',name:'Klaviyo',mark:'K',connected:true,capabilities:['Audience attributes','Profile tags']},
    {id:'instagram',name:'Instagram',mark:'◎',connected:true,communityAccount:true,sampleHandle:'@fieldwork.coffee',capabilities:['Official account posts','Community content']},
    {id:'x',name:'X',mark:'𝕏',connected:false,communityAccount:true,capabilities:['Official account posts','Community content']},
    {id:'tiktok',name:'TikTok',mark:'♪',connected:false,communityAccount:true,capabilities:['Official account posts','Community content']},
    {id:'other',name:'Other supported integrations',mark:'···',connected:false,capabilities:['Authorized profile attributes']}
  ];
  const providerFor=id=>providers.find(p=>p.id===id);
  const inChannel=p=>Boolean(p && (channel()==='amazon'?p.id==='amazon':p.id!=='amazon'));
  H.communityAccountProviders=()=>providers.filter(p=>p.communityAccount&&inChannel(p));
  H.connected=id=>inChannel(providerFor(id)) && Boolean(H.get('integration-'+id,providerFor(id)?.connected||false));
  H.setConnection=(id,value)=>{
    if(!inChannel(providerFor(id))) return;
    H.set('integration-'+id,Boolean(value));
    if(value) H.set('integration-last-'+id,new Date().toISOString());
  };
  H.connectionTime=id=>H.get('integration-last-'+id,providerFor(id)?.connected?'2026-12-02T07:30:00Z':'');
  const dateTime=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'UTC'});
  function syncLabel(id) {
    const last=H.connectionTime(id);
    return last?dateTime.format(new Date(last))+' UTC':'No sync yet';
  }
  function returnUrl(q) {
    const target=q.get('returnTo')||q.get('return')||'';
    return /^\/brand\/(dashboard|resources|magnets)(\/|\?|$)/.test(target)?target:'';
  }
  function integrationCard(p,selected) {
    const yes=H.connected(p.id), muted=H.badge(yes?'Connected':'Disconnected',yes?'green':'neutral');
    const attr='data-provider="'+p.id+'"';
    const action=yes?'':H.button('Connect','in-authorize',{variant:'primary',attrs:attr});
    const disconnect=yes?H.button('Disconnect','in-disconnect',{variant:'ghost',attrs:attr}):'';
    const showSettings=p.id==='toki'?yes:['shopify','klaviyo','amazon'].includes(p.id);
    const settings=showSettings?H.link(p.name+' settings',base+'/settings/integrations/'+p.id+(H.ctx?.query?.size?'?'+H.ctx.query:''),{variant:'secondary'}):'';
    const logo=p.id==='shopify'?'<img class="in-logo-image" src="./shopify-logo.png" alt="">':'<span class="in-logo in-logo-'+p.id+'" aria-hidden="true">'+p.mark+'</span>';
    return '<article class="panel in-provider'+(selected?' in-requested':'')+'"><div class="in-provider-top">'+logo+'<span>'+muted+' '+mockTag(p.name+' connection status is simulated in this workspace.')+'</span></div><h2>'+h(p.name)+'</h2><ul>'+
      p.capabilities.map(c=>'<li>'+h(c)+'</li>').join('')+'</ul><div class="in-sync"><span>Last sync '+mockTag('This is the simulated sync history for '+p.name+'.')+'</span><strong>'+h(syncLabel(p.id))+'</strong></div><div class="in-provider-buttons">'+settings+action+disconnect+'</div></article>';
  }
  function settingsFact(label,value){
    return '<div><dt>'+h(label)+'</dt><dd>'+h(value)+'</dd></div>';
  }
  function trackingPanel(){
    const amazon=channel()==='amazon';
    return '<section class="panel"><div class="panel-head"><h2>'+channelName()+' tracking</h2>'+mockTag('Example tracking parameters.')+'</div><div class="panel-body stack">'+
      '<p>Hommio manages the tracking parameters for this channel.</p><dl class="in-facts"><div><dt>'+(amazon?'Attribution tag':'UTM')+'</dt><dd data-tracking-value>'+(amazon?'tag=hommio-20':'utm_source=hommio')+'</dd></div>'+
      settingsFact('Channel',channelName())+settingsFact('Access','Read only')+'</dl></div></section>';
  }
  function providerSettings(p,q){
    const yes=H.connected(p.id),attr='data-provider="'+p.id+'"',state=yes?'Connected':'Disconnected';
    const actions=H.link('Integrations',base+'/settings/integrations',{icon:'arrow-left'});
    let sections='';
    const section=(title,body,action='')=>'<section class="panel"><div class="panel-head"><h2>'+h(title)+'</h2></div><div class="panel-body stack">'+body+(action?'<div class="in-provider-buttons">'+action+'</div>':'')+'</div></section>';
    switch(p.id){
      case 'shopify':
        sections=section('Merchant Admin OAuth','<p>Authorize the store to sync its catalog, discounts and orders.</p><dl class="in-facts">'+settingsFact('Shop',yes?'fieldwork-coffee.myshopify.com':'Disconnected')+settingsFact('Authorization',state)+'</dl>'+mockTag('Sample shop and merchant authorization.'),classic('Manage merchant authorization','/brand-config?section=shopify'))+
        trackingPanel()+section('Customer Account API','<p>Consumer sign-in on a magnet uses the Customer Account API. In Shopify Headless, register the callback URL for this brand. Then save the Customer Account client ID and client secret in Admin.</p>',
          classic('Configure consumer sign-in','/brand-config?section=shopify#:~:text=Customer%20Account%20API'));
        break;
      case 'klaviyo':
        sections=section('Klaviyo OAuth','<p>Authorize the account for profile attributes, segments and audience events.</p><dl class="in-facts">'+settingsFact('Authorization',state)+settingsFact('Account',yes?'Fieldwork Coffee':'—')+'</dl>'+mockTag('Sample Klaviyo connection and account.'),
          classic('Manage Klaviyo authorization','/brand-config?section=klaviyo')+classic('Configure segment coupons','/segment-config'));
        break;
      case 'toki':
        sections=section('Loyalty API key','<p>Check the provider key in Admin to connect the loyalty ledger, coupon source and membership levels. The saved live key stays in the signed-in workspace.</p><dl class="in-facts">'+settingsFact('Connection',state)+'</dl>'+mockTag('Sample loyalty connection.'),classic('Check Toki connection','/brand-config?section=toki'));
        break;
      case 'amazon':
        sections=section('Selling accounts and marketplaces','<p>Manage seller IDs, marketplace codes, storefronts and Amazon Attribution readiness for this channel.</p><dl class="in-facts">'+settingsFact('Channel','Amazon')+settingsFact('Connection',state)+'</dl>'+mockTag('Sample Amazon connection.'),classic('Open Amazon setup','/reorder/settings/amazon'))+trackingPanel();
        break;
      default:return '';
    }
    const action=(yes?'':H.button('Connect','in-authorize',{variant:'primary',attrs:attr}))+(yes?H.button('Disconnect','in-disconnect',{variant:'ghost',attrs:attr}):'');
    return H.head({crumb:'Settings / Integrations',title:p.name+' settings',desc:'Manage this provider’s connection and capabilities.',actions})+
      '<div class="stack in-settings-detail">'+sections+section('Sample workspace connection',mockTag('This state applies only to the local design sample.')+'<p>Use the sample connection to review downstream configuration changes.</p>',action)+'</div>';
  }
  H.page(base+'/settings/account',()=>{
    return H.head({crumb:'Settings',title:'Account',desc:'View your workspace identity and manage the signed-in Admin session.'})+
      '<section class="panel"><div class="panel-head"><h2>Workspace account</h2>'+mockTag('Example workspace identity.')+'</div><div class="panel-body stack"><dl class="in-facts">'+settingsFact('Name','Jamie Moore')+settingsFact('Email','jamie@fieldwork.example')+settingsFact('Role','Brand administrator')+'</dl>'+
      '<div><p class="muted">Open your authenticated account to view the signed-in email or select Log out.</p>'+classic('Log out','/brand-config?section=account',{variant:'danger',externalIcon:false})+'</div></div></section>';
  });
  H.page(base+'/settings/integrations',(path,q)=>{
    const detailId=path.slice((base+'/settings/integrations').length+1),detail=providerFor(detailId);
    if(detailId){
      if(!inChannel(detail))return H.empty('Provider unavailable in this channel','Review the available connections.',H.link('Integrations',base+'/settings/integrations'));
      const view=providerSettings(detail,q);
      if(view)return view;
    }
    const requested=q.get('provider'), back=returnUrl(q);
    const cards=providers.filter(inChannel).sort((a,b)=>Number(b.id===requested)-Number(a.id===requested));
    const ret=back?H.link(back.includes('/resources/')?'Back to resource':'Return to previous page',back,{variant:'secondary',icon:'arrow-left'}):'';
    return H.head({crumb:'Settings',title:'Integrations',desc:'Manage data sources and the capabilities each provider makes available.',actions:ret})+
      '<div class="in-providers">'+cards.map(p=>integrationCard(p,p.id===requested)).join('')+'</div>';
  });
  function confirmConnection(el,connect) {
    const id=el.dataset.provider,p=providerFor(id);
    if(!p || connect && H.connected(id))return;
    const action=connect?'Connect':'Disconnect';
    const detail=connect?'Allow this sample workspace to use the following capabilities.':'These capabilities will be unavailable for new configurations after disconnecting.';
    H.dialog(action+' '+p.name,'<div class="in-confirm"><p>'+mockTag('This action changes a simulated provider connection.')+' '+detail+'</p><ul>'+p.capabilities.map(item=>'<li>'+h(item)+'</li>').join('')+'</ul><p class="muted small">Prototype authorization is saved in this browser.</p></div>',
      H.button('Cancel','in-close',{variant:'secondary'})+H.button(action,'in-connection-confirm',{variant:'primary',attrs:'data-provider="'+id+'" data-enable="'+connect+'"'}));
  }
  H.action('in-close',()=>H.close());
  H.action('in-authorize',el=>confirmConnection(el,true));
  H.action('in-disconnect',el=>confirmConnection(el,false));
  H.action('in-connection-confirm',el=>{
    const id=el.dataset.provider,yes=el.dataset.enable==='true',back=returnUrl(H.ctx.query);
    H.setConnection(id,yes);
    H.close();
    if(yes&&back) H.go(back); else H.render();
    H.toast(providerFor(id).name+(yes?' connected in this prototype.':' disconnected.'));
  });
  const defaultIdentity={
    name:'Fieldwork Coffee',website:'https://fieldwork.example',logo:'',
    primaryColor:'#B850D1',secondaryColor:'#EADBF3'
  };
  const brandFieldExamples={
    name:'Example brand name supplied by the workspace.',
    website:'Example website supplied by the workspace.',
    logo:'Initials generated from the example brand name.',
    primaryColor:'Example primary color supplied by the workspace.',
    secondaryColor:'Example secondary color supplied by the workspace.'
  };
  function savedColor(value,fallback) {
    return typeof value==='string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toUpperCase() : fallback;
  }
  function identity() {
    const saved=H.get('identity',{}), d={...defaultIdentity,...saved};
    d.primaryColor=savedColor(saved.primaryColor,savedColor(saved.color,defaultIdentity.primaryColor));
    d.secondaryColor=savedColor(saved.secondaryColor,defaultIdentity.secondaryColor);
    if(Array.isArray(saved.mockFields)){
      d.mockFields=saved.mockFields.filter(key=>Object.hasOwn(brandFieldExamples,key));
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
  H.isMockIdentityField=key=>usesExample(identity(),key);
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
    return {name:d.name,color:d.primaryColor,primaryColor:d.primaryColor,secondaryColor:d.secondaryColor,
      ink:previewInk(d.primaryColor),font:'system-ui, sans-serif',logo:safeLogo(d.logo)};
  };
  function wordmark(name) {
    return String(name).trim().split(/\s+/).map(s=>s[0]).slice(0,2).join('').toUpperCase()||'FC';
  }
  function logoTag(d) {
    return safeLogo(d.logo)?'<img src="'+h(d.logo)+'" alt="'+h(d.name)+' logo">':h(wordmark(d.name));
  }
  function identityPreview(d) {return H.consumerPreview(d);}
  function field(label,html,hint='') {return '<label class="field in-field"><span>'+label+'</span>'+html+(hint?'<small class="muted">'+h(hint)+'</small>':'')+'</label>';}
  let identityDraft;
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
  H.page(base+'/settings/identity',(_path,q)=>{
    identityDraft=identity();
    const d=identityDraft,fromSetup=q.get('setup')==='1',saved=Boolean(H.get('identity',null)||H.get('setup-identity',false));
    const back=fromSetup?H.link('Back to dashboard',base+'/dashboard',{variant:'ghost',icon:'arrow-left'}):'';
    const photo='<div class="in-logo-upload"><div id="in-current-logo">'+logoTag(d)+'</div>'+
      '<label class="in-upload">Choose image<input type="file" accept="image/png,image/jpeg,image/webp" data-change="in-upload" aria-label="Upload brand logo"></label>'+
      H.button('Use initials','in-initials',{variant:'ghost'})+'</div>';
    return H.head({crumb:'Settings',title:'Brand identity',desc:'Set how your brand appears when a household taps a card.',actions:back})+
      '<div class="in-identity"><section class="panel"><div class="panel-head"><h2>Brand appearance</h2>'+H.badge(saved?'Saved':'Sample settings',saved?'green':'neutral')+'</div><div class="panel-body stack">'+
      brandField('logo','<div class="field in-field"><span>Brand logo</span>'+photo+'<small class="muted">PNG, JPEG or WebP. Up to 800 KB.</small></div>')+
      brandField('name',field('Brand name','<input id="in-name" maxlength="60" required value="'+h(d.name)+'" data-input="in-preview">'))+
      brandField('primaryColor',H.colorField('primary','Primary color',d.primaryColor,'Colors the pack-size badge and the selected item in the bottom navigation.'))+
      brandField('secondaryColor',H.colorField('secondary','Secondary color',d.secondaryColor,'Colors the background of the Use Coupons strip below the product poster.'))+
      brandField('website',field('Website URL','<input id="in-site" type="url" required value="'+h(d.website)+'" data-input="in-preview">'))+
      '<div class="in-form-actions">'+classic('Extract website colors in Admin','/brand-collect#:~:text=Extract%20colors')+H.button('Save brand identity','in-save-identity',{variant:'primary'})+'</div></div></section>'+identityPreview(d)+'</div>';
  });
  const element=id=>document.getElementById(id);
  H.identityLogo=()=>identityDraft?.logo || '';
  function updatePreview(input) {
    if(!element('in-name'))return;
    const d=identityDraft;
    d.name=element('in-name').value.trim();
    d.website=element('in-site').value.trim();
    if(input?.id==='in-name'){
      userEdited('name');
      if(!d.logo)element('in-current-logo').textContent=wordmark(d.name);
    }
    if(input?.id==='in-site')userEdited('website');
    H.updateConsumerFrame(d);
  }
  function changeLogo(logo) {
    identityDraft.logo=logo;
    userEdited('logo');
    element('in-current-logo').innerHTML=logoTag(identityDraft);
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
  H.action('in-initials',()=>changeLogo(''));
  H.action('in-upload',el=>{
    const file=el.files?.[0]; if(!file) return;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>800*1024) {
      el.value=''; H.toast('Choose a PNG, JPEG or WebP file under 800 KB.'); return;
    }
    const reader=new FileReader();
    const current=identityDraft;
    reader.onload=()=>{if(current!==identityDraft||!element('in-name'))return;changeLogo(safeLogo(reader.result));};
    reader.onerror=()=>H.toast('The image could not be read. Choose another file.');
    reader.readAsDataURL(file);
  });
  H.action('in-save-identity',()=>{
    updatePreview();
    for (const id of ['in-name','in-site']) {
      const input=element(id);
      input.setCustomValidity('');
      if(id==='in-name' && !input.value.trim()) input.setCustomValidity('Enter a brand name.');
      if(id==='in-site' && !/^https?:\/\//i.test(input.value.trim())) input.setCustomValidity('Enter a website address starting with https:// or http://.');
      if(!input.reportValidity())return;
    }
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
    // Keep the legacy single-color field readable by existing prototype views.
    H.set('identity',{...identityDraft,color:identityDraft.primaryColor});
    H.set('setup-identity',true);
    if(H.ctx.query.get('setup')==='1')H.go(base+'/dashboard');else H.render();
    H.toast('Brand identity saved.');
  });
})();
