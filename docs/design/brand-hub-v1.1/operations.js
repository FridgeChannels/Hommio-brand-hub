(() => {
  'use strict';
  const H=window.Hub;
  const {h}=H;
  const setupPath='/brand/setup-status';
  const liveSetup=new URL(document.baseURI).pathname==='/brand-ui-assets/';
  if(!liveSetup){
    const paths={
      'settings-connections':'settings/integrations', 'product-add':'resources/products', quikr:'resources/quikr',
      toki:'settings/integrations/toki', discounts:'resources/rewards', batches:'magnets/batches', 'preview-publish':'magnets/publications',
    };
    function catalogFact(type) {
      const rows=H.resources(type);
      if(!rows.length)return 'empty';
      const uploaded=rows.some(row=>(row.source==='Excel'||(row.source==='Amazon'&&row.sourceFile)) &&
        !H.resourceMockScope?.(type,row,['name','code']));
      return uploaded?'available':'sample';
    }
    H.page(setupPath,()=>{
      const channel=H.channel(),amazon=channel==='amazon',summary=H.magnetSummary();
      const facts={store:H.connected(amazon?'amazon':'shopify'),loyalty:H.connected('toki'),
        products:catalogFact('products'),rewards:amazon?null:catalogFact('rewards'),batches:summary.batches.length>0,
        published:summary.campaigns.some(c=>['Scheduled','Active','Paused'].includes(c.status))};
      const tasks=window.BrandHubSetup.setupTasks(channel,facts);
      const next=tasks.find(task=>!task.ready&&!['quikr','toki'].includes(task.section));
      return H.head({title:'Setup Status',desc:(amazon?'Amazon':'DTC')+' connections, resources and publication status.',
        actions:H.button('Refresh','ops-refresh')})+
        (next?'<div class="setup-reminder"><strong>Next step</strong>'+H.link(next.label,'/brand/'+paths[next.section],{variant:'ghost'})+'</div>':'')+
        '<section class="panel ops-block"><div class="panel-head"><h2>Configuration tasks</h2>'+H.mockTag('Local workspace status and sample data sources')+
        '</div><div class="table-scroll" role="region" tabindex="0" aria-label="Setup configuration tasks"><table class="data-table">'+
        '<thead><tr>'+H.columnHeaders([
          ['Task','The setup step to complete.'],
          ['Status','Whether this setup step is complete or needs attention.'],
          ['Impact','The feature or outcome that depends on this setup step.']
        ])+'</tr></thead><tbody>'+
        tasks.map(task=>'<tr data-setup-task><th scope="row"><a class="order-link" href="'+H.href('/brand/'+paths[task.section])+'">'+h(task.label)+
          '</a></th><td>'+H.badge(task.status,task.ready?'green':'neutral')+'</td><td>'+h(task.impact)+'</td></tr>').join('')+'</tbody></table></div></section>';
    });
    H.action('ops-refresh',()=>{H.render();H.toast('Setup status refreshed');});
  }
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
      if(!response.ok)throw new Error(H.loadError('registered batches'));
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
  const publicationTabs=[['campaigns','Banners'],['batches','Batch experiences']];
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
      const path=selected==='batches'?H.batchConfigurationPath(item.id):'/brand/magnets/campaigns/'+encodeURIComponent(item.id);
      return '<a class="live-row" data-list-item href="'+h(H.href(path))+'"><div class="live-name"><strong>'+h(item.name)+'</strong><small>'+h(item.id)+'</small></div>'+H.badge(item.status)+'</a>';
    }).join('');
    const empty=selected==='batches'?(liveSetup?'No registered batches in this channel.':'No batch experiences yet.'):liveSetup?'No banners in this channel.':'No banners yet.';
    const panels=publicationTabs.map(([key])=>{
      const active=key===selected;
      const footer=selected==='batches'?H.listFooter(entries?.length||0,'batch',{plural:'batches'}):H.listFooter(entries?.length||0,'banner');
      const content=active ? status||(rows||'<p class="muted">'+empty+'</p>')+footer : '';
      return '<div class="live-list" role="tabpanel" id="publication-list-'+key+'" aria-labelledby="publication-tab-'+key+'"'+(active?'':' hidden')+'>'+content+'</div>';
    }).join('');
    return H.head({title:'Preview & publish',desc:'Open a banner to review its audience or a batch to edit its configuration.'})+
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
