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
  let publicationBatches=null, publicationBatchError='', publicationRead=null;
  H.action('ops-retry-publication-batches',()=>{publicationBatchError='';H.render();});
  H.afterRender(({path})=>{
    if(!liveSetup)return;
    if(path!==publicationsPath){
      publicationRead?.abort();
      publicationRead=publicationBatches=null;
      publicationBatchError='';
      return;
    }
    if(publicationBatches||publicationRead||publicationBatchError)return;
    const pending=publicationRead=new AbortController();
    void fetch('/api/admin/batches?channel='+encodeURIComponent(H.channel()),{
      signal:pending.signal,credentials:'same-origin',cache:'no-store'
    }).then(async response=>{
      if(response.status===401)throw new Error('Sign in to view registered batches.');
      if(!response.ok)throw new Error('Could not load registered batches.');
      const data=await response.json();
      if(publicationRead===pending){
        publicationBatches=data.orders.flatMap(order=>order.boxes.map(box=>({
          id:box.id,name:'Order '+order.id,status:box.sns.length?'Registered':'No cards registered'
        })));
      }
    }).catch(error=>{
      if(publicationRead===pending)publicationBatchError=error.message;
    }).finally(()=>{
      if(publicationRead!==pending)return;
      publicationRead=null;H.render();
    });
  });
  const publicationTabs=[['campaigns','Campaigns'],['batches','Batch experiences']];
  H.page(publicationsPath,(_path,query)=>{
    const selected=query.get('tab')==='batches'?'batches':'campaigns';
    const tabs=publicationTabs.map(([key,label])=>
      '<button type="button" role="tab" id="publication-tab-'+key+'" aria-controls="publication-list-'+key+'" aria-selected="'+(key===selected)+'" tabindex="'+(key===selected?'0':'-1')+'" class="tab'+(key===selected?' active':'')+'" data-do="ops-publication-tab" data-tab="'+key+'">'+label+'</button>'
    ).join('');
    let entries, status='';
    if(!liveSetup)entries=H.publicationEntries(selected);
    else if(selected==='campaigns'){
      const campaigns=H.publicationCampaigns();
      entries=campaigns.rows;
      if(campaigns.error||!entries)status=campaigns.status;
    }else{
      entries=publicationBatches;
      status=publicationBatchError?'<div class="panel-body"><p role="alert">'+h(publicationBatchError)+'</p>'+
        H.button('Try again','ops-retry-publication-batches')+'</div>':!entries?'<p class="panel-body" role="status">Loading registered batches…</p>':'';
    }
    const rows=(entries||[]).map(item=>{
      const path='/brand/magnets/'+selected+'/'+encodeURIComponent(item.id)+(selected==='batches'?'?tab=Experience':'');
      return '<a class="live-row" href="'+h(H.href(path))+'"><div class="live-name"><strong>'+h(item.name)+'</strong><small>'+h(item.id)+'</small></div>'+H.badge(item.status)+'</a>';
    }).join('');
    const empty=selected==='batches'?(liveSetup?'No registered batches in this channel.':'No batch experiences yet.'):liveSetup?'No campaigns in this channel.':'No campaigns yet.';
    const panels=publicationTabs.map(([key])=>{
      const active=key===selected;
      const content=active ? status||rows||'<p class="muted">'+empty+'</p>' : '';
      return '<div class="live-list" role="tabpanel" id="publication-list-'+key+'" aria-labelledby="publication-tab-'+key+'"'+(active?'':' hidden')+'>'+content+'</div>';
    }).join('');
    return H.head({title:'Preview & publish',desc:liveSetup?'Open a campaign to review its audience or open a registered batch.':'Open a campaign to review its audience, or a batch to review its default experience.'})+
      '<section class="panel"><div class="ops-publication-head"><div class="tabs" role="tablist" aria-label="Preview &amp; publish">'+tabs+'</div>'+(liveSetup?'':H.mockTag('Sample publication records'))+'</div>'+panels+'</section>';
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

})();
