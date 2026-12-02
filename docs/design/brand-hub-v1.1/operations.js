(() => {
  'use strict';
  const H=window.Hub;
  const {h}=H;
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
    const amazon=H.channel()==='amazon',summary=H.magnetSummary();
    const facts={store:H.connected(amazon?'amazon':'shopify'),loyalty:H.connected('toki'),
      products:catalogFact('products'),rewards:catalogFact('rewards'),batches:summary.batches.length>0,
      published:summary.campaigns.some(c=>['Scheduled','Active','Paused'].includes(c.status))};
    const tasks=window.BrandHubSetup.setupTasks(H.channel(),facts);
    const next=tasks.find(t=>!t.ready && !['quikr','toki'].includes(t.section));
    return H.head({title:'Setup Status',desc:(amazon?'Amazon':'DTC')+' connections, resources and publication status.',actions:H.button('Refresh','ops-refresh')})+
      (next?'<div class="setup-reminder"><strong>Next step</strong>'+H.link(next.label,'/brand/'+tasksToPaths[next.section],{variant:'ghost'})+'</div>':'')+
      '<section class="panel ops-block"><div class="panel-head"><h2>Configuration tasks</h2>'+H.mockTag('Local workspace status and sample data sources')+'</div><div class="table-scroll"><table class="data-table"><thead><tr><th>Task</th><th>Status</th><th>Impact</th></tr></thead><tbody>'+
      tasks.map(t=>'<tr data-setup-task><th scope="row"><a class="order-link" href="'+H.href('/brand/'+tasksToPaths[t.section])+'">'+h(t.label)+'</a></th><td>'+H.badge(t.status,t.ready?'green':'neutral')+'</td><td>'+h(t.impact)+'</td></tr>').join('')+'</tbody></table></div></section>';
  }
  H.page('/brand/setup-status',statusScreen);
  H.action('ops-refresh',()=>{H.render();H.toast('Setup status refreshed');});
  H.page('/brand/magnets/publications',()=>{
    const data=H.magnetSummary();
    const entries=(title,items,scope,key)=>'<section class="panel"><div class="panel-head"><h2>'+title+'</h2>'+H.mockTag('Sample publication records')+'</div><div class="live-list">'+items.map(item=>'<a class="live-row" href="'+H.href('/brand/magnets/'+scope+'/'+encodeURIComponent(item.id)+(scope==='batches'?'?tab=Experience':''))+'"><div class="live-name"><strong>'+h(item[key])+'</strong><small>'+h(item.id)+'</small></div>'+H.badge(item.status)+'</a>').join('')+'</div></section>';
    return H.head({title:'Preview & publish',desc:'Open a campaign to review its audience, or a batch to review its default experience.'})+
      '<div class="grid-2">'+entries('Campaigns',data.campaigns,'campaigns','name')+entries('Batch experiences',data.batches,'batches','name')+'</div>';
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
    account:[['Account and sign out','/brand-config?section=account']],tracking:[['Channel tracking','/tracking']],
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
    const html=entries.map(([label,original])=>H.classicLink(label,original,{variant:'ghost'})).join('');
    const scope='Admin uses its own sign-in and selected channel.'+(entries.some(([,url])=>url.startsWith('/reorder/'))?' Reorder opens the local demo.':'');
    document.getElementById('content').insertAdjacentHTML('beforeend','<details class="ops-original"><summary>Open original workspace</summary><p>'+scope+'</p><div>'+html+'</div></details>');
  });
})();
