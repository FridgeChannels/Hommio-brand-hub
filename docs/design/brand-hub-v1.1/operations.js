(() => {
  'use strict';
  const H=window.Hub;
  const {h}=H;
  const setupPath='/brand/setup-status';
  const liveSetup=new URL(document.baseURI).pathname==='/brand-ui-assets/';
  let setupFacts=null, setupError='', setupRequest=null, refreshing=false;
  const tasksToPaths={
    'settings-connections':'settings/integrations', 'product-add':'resources/products', quikr:'resources/quikr',
    toki:'settings/integrations/toki', discounts:'resources/rewards', batches:'magnets/batches', 'preview-publish':'magnets/publications'
  };
  function catalogFact(type) {
    const rows=H.resources(type);
    if(!rows.length)return 'empty';
    const uploaded=rows.some(r=>(r.source==='Excel'||(r.source==='Amazon' && r.sourceFile)) &&
      !H.resourceMockScope?.(type,r,['name','code']));
    return uploaded?'available':'sample';
  }
  function statusScreen(){
    const amazon=H.channel()==='amazon';
    const heading=H.head({title:'Setup Status',desc:(amazon?'Amazon':'DTC')+' connections, resources and publication status.',
      actions:H.button('Refresh','ops-refresh',{attrs:{disabled:liveSetup && !setupFacts && !setupError}})});
    if(liveSetup && !setupFacts && !setupError)return heading+'<p role="status">Checking setup status…</p>';
    let facts=setupFacts || {};
    if(!liveSetup){
      const summary=H.magnetSummary();
      facts={store:H.connected(amazon?'amazon':'shopify'),loyalty:H.connected('toki'),
        products:catalogFact('products'),rewards:catalogFact('rewards'),batches:summary.batches.length>0,
        published:summary.campaigns.some(c=>['Scheduled','Active','Paused'].includes(c.status))};
    }
    const tasks=window.BrandHubSetup.setupTasks(H.channel(),facts);
    const next=tasks.find(t=>!t.ready && !['quikr','toki'].includes(t.section) && (!liveSetup || t.status!=='Unknown'));
    const message=setupError==='signin' ? '<p role="alert">Sign in to view your setup status. '+H.link('Sign in','/login')+'</p>'
      : setupError ? '<p role="alert">Could not check setup status. Use Refresh to try again.</p>' : '';
    return heading+message+
      (next?'<div class="setup-reminder"><strong>Next step</strong>'+H.link(next.label,'/brand/'+tasksToPaths[next.section],{variant:'ghost'})+'</div>':'')+
      '<section class="panel ops-block"><div class="panel-head"><h2>Configuration tasks</h2>'+(liveSetup?'':H.mockTag('Local workspace status and sample data sources'))+'</div><div class="table-scroll"><table class="data-table"><thead><tr><th>Task</th><th>Status</th><th>Impact</th></tr></thead><tbody>'+
      tasks.map(t=>'<tr data-setup-task><th scope="row"><a class="order-link" href="'+H.href('/brand/'+tasksToPaths[t.section])+'">'+h(t.label)+'</a></th><td>'+H.badge(t.status,t.ready?'green':'neutral')+'</td><td>'+h(t.impact)+'</td></tr>').join('')+'</tbody></table></div></section>';
  }
  H.page(setupPath,statusScreen);
  H.action('ops-refresh',()=>{
    if(liveSetup){
      setupFacts=null;setupError='';refreshing=true;
      H.render();
    }else{H.render();H.toast('Setup status refreshed');}
  });
  H.afterRender(({path})=>{
    if(!liveSetup)return;
    if(path!==setupPath){
      setupRequest?.abort();
      setupRequest=setupFacts=null;setupError='';refreshing=false;
      return;
    }
    if(setupRequest || setupFacts || setupError)return;
    const request=setupRequest=new AbortController();
    fetch('/api/admin/setup-status?view=live&channel='+encodeURIComponent(H.channel()),{
      credentials:'same-origin',cache:'no-store',signal:request.signal
    }).then(async response=>{
      if(response.status===401)return {error:'signin'};
      if(!response.ok)return {error:'unavailable'};
      const facts=await response.json();
      return facts && typeof facts==='object' && !Array.isArray(facts) ? {facts} : {error:'unavailable'};
    }).catch(()=>({error:'unavailable'})).then(result=>{
      if(setupRequest!==request)return;
      setupRequest=null;
      setupFacts=result.facts || null;
      setupError=result.error || '';
      H.render();
      if(refreshing && !setupError)H.toast('Setup status refreshed');
      refreshing=false;
    });
  });
  const publicationsPath='/brand/magnets/publications';
  const publicationTabs=[['campaigns','Campaigns'],['batches','Batch experiences']];
  H.page(publicationsPath,(_path,query)=>{
    const selected=query.get('tab')==='batches'?'batches':'campaigns';
    const tabs=publicationTabs.map(([key,label])=>
      '<button type="button" role="tab" id="publication-tab-'+key+'" aria-controls="publication-list-'+key+'" aria-selected="'+(key===selected)+'" tabindex="'+(key===selected?'0':'-1')+'" class="tab'+(key===selected?' active':'')+'" data-do="ops-publication-tab" data-tab="'+key+'">'+label+'</button>'
    ).join('');
    const rows=H.publicationEntries(selected).map(item=>{
      const path='/brand/magnets/'+selected+'/'+encodeURIComponent(item.id)+(selected==='batches'?'?tab=Experience':'');
      return '<a class="live-row" href="'+h(H.href(path))+'"><div class="live-name"><strong>'+h(item.name)+'</strong><small>'+h(item.id)+'</small></div>'+H.badge(item.status)+'</a>';
    }).join('');
    const empty=selected==='batches'?'No batch experiences yet.':'No campaigns yet.';
    const panels=publicationTabs.map(([key])=>{
      const active=key===selected;
      const content=active ? rows||'<p class="muted">'+empty+'</p>' : '';
      return '<div class="live-list" role="tabpanel" id="publication-list-'+key+'" aria-labelledby="publication-tab-'+key+'"'+(active?'':' hidden')+'>'+content+'</div>';
    }).join('');
    return H.head({title:'Preview & publish',desc:'Open a campaign to review its audience, or a batch to review its default experience.'})+
      '<section class="panel"><div class="ops-publication-head"><div class="tabs" role="tablist" aria-label="Preview &amp; publish">'+tabs+'</div>'+H.mockTag('Sample publication records')+'</div>'+panels+'</section>';
  });
  H.action('ops-publication-tab',tab=>{
    if(tab.getAttribute('aria-selected')==='true')return;
    H.go(publicationsPath+(tab.dataset.tab==='batches'?'?tab=batches':''));
    document.getElementById(tab.id).focus({preventScroll:true});
  });
  H.afterRender(({path})=>{
    if(path!==publicationsPath)return;
    const tablist=document.querySelector('.ops-publication-head [role="tablist"]');
    tablist.addEventListener('keydown',event=>{
      const tabs=Array.from(tablist.querySelectorAll('[role="tab"]'));
      const index=tabs.indexOf(event.target);
      const destinations={ArrowRight:(index+1)%tabs.length,ArrowLeft:(index-1+tabs.length)%tabs.length,Home:0,End:tabs.length-1};
      if(index<0 || !Object.hasOwn(destinations,event.key))return;
      event.preventDefault();
      tabs[destinations[event.key]].click();
    });
  });

  // Local Admin and Reorder keep their own routing and session behavior.
  const originalTools={
    dashboard:[['Channel dashboard','/'],['Workspace onboarding','/onboarding'],['Setup Status','/setup-status']],
    orders:[['Order fulfilment','/orders-delivery'],['Reorder orders & batches','/reorder/orders']],
    batches:[['Batch and SN inventory','/batches'],['Reorder orders & batches','/reorder/orders']],
    campaigns:[['Campaigns','/campaigns'],['Campaign editor','/campaign-editor'],['Preview & Publish','/preview-publish']],
    publications:[['Preview & Publish','/preview-publish']],preview:[['Preview & Publish','/preview-publish']],
    products:[['Channel catalog','/product-add'],['Amazon catalog','/reorder/products']],
    rewards:[['Channel coupons','/discounts'],['Amazon discounts & promotions','/reorder/discounts'],['Segment coupon assignment','/segment-config']],
    segments:[['Segment coupon assignment','/segment-config']],surveys:[['Survey audience and results','/survey-campaigns'],['Reorder surveys','/reorder/surveys']],
    community:[['Community access and collection','/community']],recipes:[['Shopping list recipes','/recipes']],
    points:[['Loyalty action rules','/points']],membership:[['Membership and card identity','/membership']],
    identity:[['Brand profiles and identity','/brand-collect']],integrations:[['Provider authorizations','/brand-config?section=settings-connections'],['Workspace onboarding','/onboarding']],
    account:[['Account and sign out','/brand-config?section=account']],
    'setup-status':[['Setup Status','/setup-status'],['Workspace onboarding','/onboarding']],
  };
  H.afterRender(({path})=>{
    const [, ,group,section]=path.split('/');
    const key=group==='orders'?group:section||group;
    const links=group==='analytics'?
      [['Channel report',section==='overview'?'/':'/analytics?board='+encodeURIComponent(section)],['Reorder analytics','/reorder/analytics']]:
      originalTools[key];
    if(!links?.length)return;
    const entries=links.filter(([,original])=>original!=='/segment-config'||H.channel()==='dtc');
    if(path==='/brand/settings/integrations/amazon' && H.channel()==='amazon')entries.push(['Channel tracking','/tracking']);
    const html=entries.map(([label,original])=>H.classicLink(label,original,{variant:'ghost'})).join('');
    const scope='Admin uses its own sign-in and selected channel.'+(entries.some(([,url])=>url.startsWith('/reorder/'))?' Reorder opens the local demo.':'');
    document.getElementById('content').insertAdjacentHTML('beforeend','<details class="ops-original"><summary>Open original workspace</summary><p>'+scope+'</p><div>'+html+'</div></details>');
  });
})();
