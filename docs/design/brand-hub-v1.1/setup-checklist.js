(() => {
  'use strict';
  const H=window.Hub, {h,button,link,badge}=H;
  if(new URL(document.baseURI).pathname!=='/brand-ui-assets/')return;
  const path='/brand/setup-status';
  const endpoint=()=>'/api/admin/setup-status?view=checklist&channel='+H.channel();
  const validToken=value=>typeof value==='string'&&/^[0-9a-f-]{36}$/.test(value);
  const integrations='/brand/settings/integrations';
  const analytics='/brand/analytics';
  const tasks={
    shopify:['Shopify Connection','Connect your store','Authorizes product imports','Shopify connected!','Sync your products','Your store authorized Brand Hub to read its catalog.'],
    products:['Product Sync','Import your product catalog','Enables product recommendations','Products synced!','Check your purchase links','Your product catalog is ready for recommendations.'],
    coupons:['Coupons Import','Import your coupon inventory','Enables coupon rewards','Coupons imported!','Continue with your setup','Your coupon inventory is ready to use with banners.'],
    subscription:['Subscription Portal Link','Configure subscription management','Enables subscription management','Subscription link configured!','Continue with your setup','Your saved portal link is available to subscription experiences.'],
    loyalty:['Loyalty Integration','Connect your membership program','Enables membership tiers','Loyalty connected!','Continue with your setup','Your Shopify store and Toki program are connected.'],
    batch:['Batch Configuration','Configure card distribution','Defines eligible households','Batch configured!','Continue to banner setup','Your registered household cards are ready for batch-based distribution.'],
    publish:['Preview & Publish','Review and publish your banner','Activates the banner experience','Your banner is live!','Go to Dashboard','Your published experience is available to matching households in its scheduled window.'],
  };
  const questions={
    subscription:['Does your brand offer subscriptions?','Let us know if customers can subscribe to recurring deliveries.','Add a portal link in Quikr','No for subscriptions'],
    loyalty:['Does your brand use a tier-based loyalty program?','Connect your membership provider to enable tier-based membership experiences.','Connect Loyalty','No for loyalty'],
  };
  const coreTasks=['shopify','products','coupons'];
  const groups=[
    ['01','Connect & Prepare Resources','Required','setup-required',coreTasks],
    ['02','Additional Integrations','Conditional','warning',['subscription','loyalty']],
    ['03','Launch','Launch','info',['batch','publish']],
  ];
  const taskRoots={
    shopify:[integrations+'/shopify',integrations+'/amazon'],
    products:['/brand/resources/products'],
    coupons:['/brand/resources/rewards'],
    subscription:['/brand/resources/quikr'],
    loyalty:[integrations+'/toki'],
    batch:['/brand/magnets/batches'],
    publish:['/brand/magnets/campaigns','/brand/magnets/publications','/brand/magnets/preview','/brand/settings/preview'],
  };
  let view,error='',loading=false,scope='',poll,expanded,modalTask,attempting=false,preferences,workingChoice=false;
  const label=id=>id==='shopify'&&H.channel()==='amazon'?'Amazon Connection':tasks[id][0];
  const tokenHere=()=>H.ctx.query.get('setup_context');
  const matches=(task,destination)=>taskRoots[task]?.some(root=>destination===root||destination.startsWith(root+'/'));
  function taskContext(task) {
    const token=tokenHere();
    return H.allowed(path)&&H.ctx.query.get('source')==='setup_checklist'&&H.ctx.query.get('task_id')===task&&matches(task,H.ctx.path)&&validToken(token)?token:null;
  }
  async function request(payload, suffix='', signal) {
    const readiness=suffix!=='&scope=preferences';
    const progressive=readiness&&!payload&&signal;
    const url=endpoint()+(readiness?'&readiness=1':'')+(progressive?'&progressive=1':'')+suffix;
    const early=!payload&&(!suffix||suffix==='&scope=dashboard')?window.takeInitialBrandRead?.(url):null;
    const response=(early&&await early)||await fetch(url,{
      credentials:'same-origin',cache:'no-store',signal,
      ...(payload?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}:{}),
    });
    if(progressive&&response.ok&&response.headers.get('content-type')?.includes('application/x-ndjson')){
      const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
      const partial={};
      let buffer='';
      while(!signal.aborted){
        const {value,done}=await reader.read();
        if(done)break;
        const lines=(buffer+value).split('\n');
        buffer=lines.pop();
        for(const line of lines){
          const data=JSON.parse(line);
          if(data.tasks)return data;
          if(data.error)throw Error(data.error);
          if(suffix==='&scope=dashboard'){
            if(signal===dashboardController?.signal&&(data.klaviyo||data.shopifyState)){
              dashboardConnections={...dashboardConnections,...data};
              paintDashboard();
            }
            continue;
          }
          const saved=document.querySelector('[data-setup-saved]');
          if(!signal.aborted&&saved&&controller?.signal===signal){
            Object.assign(partial,data);
            const connection=partial.klaviyo;
            saved.innerHTML='<div class="panel setup-summary"><h2>'+h(partial.brand||'Store setup')+'</h2>'+
              (partial.customerSignIn?'<p>'+h(partial.customerSignIn.label)+' '+badge(partial.customerSignIn.status,partial.customerSignIn.complete?'green':'amber')+'</p>':'')+
              (connection?'<p>Klaviyo connection '+badge(connection.status,connection.complete?'green':'amber')+'</p>':'')+
              '<p role="status">Checking purchase links and registered cards…</p></div>';
          }
        }
      }
      throw Error(H.loadError('setup status'));
    }
    const data=await response.json();
    if(!response.ok)throw Object.assign(new Error(response.status===401?'Sign in to view your setup status.':
      payload?data.error||'Could not update your setup.':H.loadError(suffix==='&scope=preferences'?'integration settings':'setup status')),{status:response.status});
    return data;
  }
  H.setup={
    headers(task){const token=taskContext(task);return token?{'X-Setup-Context':token}:{};},
    carry(url){
      const task=H.ctx.query.get('task_id'),token=taskContext(task);
      if(token&&matches(task,url.pathname)&&!url.searchParams.has('setup_context')){
        url.searchParams.set('source','setup_checklist');
        url.searchParams.set('task_id',task);
        url.searchParams.set('setup_context',token);
      }
    },
    shopifyReturn(){
      const token=taskContext('shopify');
      return token?path+'?'+new URLSearchParams({channel:'dtc',source:'setup_checklist',task_id:'shopify',setup_context:token}):null;
    },
    capture(task){return taskContext(task);},
    async complete(task,subject,expected=taskContext(task)){
      if(!expected)return false;
      try {
        await request({action:'return',token:expected,subject});
        if(taskContext(task)===expected)H.go(path+'?'+new URLSearchParams({setup_context:expected}),true);
        return true;
      } catch {
        if(taskContext(task)===expected)H.toast('Saved configuration. Open Setup Status to review it.');
        return false;
      }
    },
    confirmBatch(batchId){return request({action:'confirm-batch',batchId});},
    dashboard(){return H.allowed(path)?'<div data-setup-dashboard hidden></div>':'';},
    paintDashboard,
    showIntegrationPreferences(data,problem){
      if(preferenceRead)return;
      preferences=data;
      preferenceError=problem||(!data?.tasks?{message:H.loadError('integration settings')}:null);
      paintPreferences();
    },
  };
  function taskProvider(id) {
    if(id==='shopify')return H.channel()==='amazon'?'amazon':'shopify';
    if(id==='loyalty')return 'toki';
    return '';
  }
  function taskLink(task,text,variant='secondary',provider='') {
    return link(text,task.destination,{variant,provider,attrs:view?.canWrite!==false?{'data-do':'setup-start','data-task':task.id,'data-destination':task.destination}:{}});
  }
  function nextStep(step) {
    if(step.id==='additional')return link(step.label,path+'#setup-additional',{variant:'primary',attrs:{'data-do':'setup-additional'}});
    if(step.id==='complete')return link('Go to Dashboard',analytics,{variant:'primary'});
    return taskLink(step,step.label,'primary',taskProvider(step.id));
  }
  function statusCell(task) {
    return badge(task.status,task.complete?'success':'neutral')+(task.pending?' '+badge('Pending'):'')+
      (task.unavailable?'<small>Could not verify this status.</small>':'');
  }
  function rowHtml(task) {
    const name=label(task.id), content=tasks[task.id];
    const enabled=task.applicable!==false;
    if(task.id==='coupons'&&!enabled)return '<tr data-setup-task="coupons"><th scope="row">'+
      link(name,'/brand/resources/rewards',{variant:'ghost'})+'<small>View existing Shopify coupons</small></th>'+
      '<td class="setup-task-status">'+statusCell(task)+'</td><td>New rewards are managed in Toki</td><td>—</td></tr>';
    const providerName=task.id==='loyalty'?'Toki':'';
    const provider=providerName?'':taskProvider(task.id);
    const nameLink=enabled?taskLink(task,name,'ghost',provider):link(name,integrations,{variant:'ghost',provider});
    return '<tr data-setup-task="'+task.id+'"'+(enabled?' data-do="setup-start" data-task="'+task.id+'" data-destination="'+h(task.destination)+'"':' data-do="setup-review-integration"')+'>'+
      '<th scope="row">'+nameLink+
      '<small>'+(providerName?H.providerText(providerName)+' · ':'')+h(content[1])+'</small></th><td class="setup-task-status">'+statusCell(task)+'</td>'+
      '<td>'+h(content[2])+'</td><td>'+(enabled?taskLink(task,task.action||'Configure','ghost'):'<span aria-label="Not applicable">—</span>')+'</td></tr>';
  }
  function choices(id,question=questions[id]) {
    const [title,description,positive,noName]=question;
    const snippet='<fieldset class="setup-question"><legend>'+h(title)+'</legend><p>'+h(description)+'</p>'+
      '<div class="setup-choice">'+button('Yes','setup-choice',{variant:'secondary',attrs:{'data-task':id,'data-value':'true','aria-label':'Yes for '+(id==='loyalty'?'loyalty':'subscriptions')}})+'<span>'+H.providerText(positive)+'</span></div>'+
      '<div class="setup-choice">'+button('No','setup-choice',{variant:'ghost',attrs:{'data-task':id,'data-value':'false','aria-label':noName}})+'<span>Skip this setup</span></div></fieldset>';
    return snippet;
  }
  function groupContent([number,title,type,tone,ids]) {
    const items=view.tasks.filter(task=>ids.includes(task.id));
    if(!items.length)return '';
    const conditional=type==='Conditional';
    const options=conditional && view.canWrite!==false?items.filter(task=>task.applicable===null).map(task=>choices(task.id)).join(''):'';
    const subtitle=conditional?(view.additional.reviewed?'Reviewed':view.additional.completed+' / '+view.additional.total):
      type==='Required'?'Required resources':'';
    return '<section class="panel setup-group"'+(conditional?' id="setup-additional" tabindex="-1"':'')+'>'+
      '<div class="panel-head setup-group-head"><div><h2>'+number+' · '+h(title)+'</h2>'+
      (subtitle?'<small>'+h(subtitle)+'</small>':'')+'</div>'+badge(type,tone)+'</div>'+
      (options?'<div class="setup-questions">'+options+'</div>':'')+
      '<div class="table-scroll" role="region" tabindex="0" aria-label="'+h(title)+'"><table class="data-table setup-table"><thead>'+
      '<tr>'+H.columnHeaders([
        ['Task','The setup step to review or complete.'],
        ['Status','Whether this setup step is complete, pending, or needs attention.'],
        ['Why it matters','The capability this setup step enables for the brand.'],
        ['Action','The available link or command to review or complete this step.']
      ])+'</tr></thead>'+
      '<tbody>'+items.map(rowHtml).join('')+'</tbody></table></div></section>';
  }
  function prettyLaunch(launch) {
    return launch==='Published'?'Launch Complete':launch;
  }
  const optionalFeatures=[
    ['Coupons','/brand/resources/rewards'],['Points','/brand/resources/points'],
    ['Surveys','/brand/resources/surveys'],['Recipes','/brand/resources/recipes'],
    ['Community','/brand/resources/community'],['Subscription portal','/brand/resources/quikr?edit=subscription'],
    ['Toki',integrations+'/toki'],
  ];
  function repurchaseChecklist(){
    const {core,experienceReady,complete,next,canWrite}=view;
    const repair=view.tasks.find(t=>t.id==='domain'&&!t.complete);
    const klaviyo=view.tasks.find(t=>t.id==='klaviyo');
    const login=view.tasks.find(t=>t.id==='customer-account');
    const item=t=>{
      const connectKlaviyo=t===klaviyo&&canWrite&&!t.complete&&(t.action==='Connect'||t.status==='Not connected');
      const open=canWrite&&t.action?t.action:'Review';
      let action='';
      if(t.destination){
        if(connectKlaviyo)action=link('Connect Klaviyo',t.destination,{provider:'klaviyo'});
        else if(['shopify','products'].includes(t.id))action=taskLink(t,open);
        else action=link(open,t.destination,{attrs:{'aria-label':t===klaviyo?open+' Klaviyo':open+' · '+t.label}});
      }
      const retry=canWrite&&repair===t&&!view.tasks.some(task=>task.id==='shopify'&&!task.complete)?button('Retry automatic setup','setup-repair'):'';
      const guidance=(t===klaviyo||t===login)&&!t.complete&&!canWrite?' Ask your brand administrator to check the connection.':
        t.verifiedAt?' Verified '+window.WorkspaceTime.formatDisplay(new Date(t.verifiedAt))+'.':'';
      return '<li data-setup-task="'+h(t.id)+'"><div><strong>'+h(t.label)+'</strong><p>'+h(t.detail+guidance)+'</p></div>'+
        badge(t.status,t.complete?'green':'amber')+
        '<div class="setup-check-actions">'+action+retry+'</div></li>';
    };
    const group=(id,title)=>{
      const list=view.tasks.filter(t=>t.group===id);
      return '<section class="panel setup-group"><div class="panel-head setup-group-head"><h2>'+title+'</h2>'+
        '<small>'+(id==='store'&&klaviyo?'Required · ':'')+list.filter(t=>t.complete).length+' / '+list.length+'</small></div>'+
        '<ul class="setup-check-list">'+list.map(item).join('')+'</ul></section>';
    };
    const summary=complete?'All required checks passed. Your cards are ready for customers.':
      login&&!login.complete&&experienceReady?'Customers can reorder as guests. Set up customer sign-in to unlock membership benefits.':
      klaviyo&&!klaviyo.complete&&view.tasks.every(t=>t===klaviyo||t.complete)?
        'Customers can reorder now. Connect Klaviyo to publish campaigns and complete setup.':
      experienceReady?'Your purchase links are ready. Card registration still needs attention.':'Check the store and consumer experience before distributing cards.';
    return '<div class="stack setup-sections"><section class="panel setup-summary setup-readiness">'+
      '<h2>'+(complete?'Setup complete':'Setup Checklist')+'</h2><p>'+h(summary)+'</p>'+
      '<progress aria-label="Setup progress" value="'+core.completed+'" max="'+core.total+'"></progress>'+
      '<div class="setup-check-actions"><b data-setup-progress>'+core.completed+' / '+core.total+' checks complete</b>'+
      (login&&next?.id===login.id&&canWrite?link('Set up customer sign-in',login.destination,{variant:'primary'}):
        next?button('Next step · '+next.label,'setup-jump',{variant:'ghost',attrs:{'data-task':next.id}}):link('Go to Analytics',analytics))+
      '</div></section>'+group('store','Store setup')+group('experience','Customer experience')+
      (H.channel()==='amazon'?'<section class="panel setup-summary"><h2>Banner</h2><div class="setup-check-actions">'+
        link('Create or publish a banner','/brand/magnets/campaigns')+link('Preview','/brand/settings/preview')+'</div></section>':'')+
      '<section class="panel setup-summary"><h2>Optional features</h2><p>Choose the features your brand uses. These do not affect setup progress.</p>'+
      '<div class="setup-check-actions">'+optionalFeatures.filter(([name])=>H.channel()==='dtc'||['Surveys','Community'].includes(name)).map(([name,url])=>link(name,url)).join('')+'</div></section></div>';
  }
  H.action('setup-jump',el=>{
    const row=document.querySelector('[data-setup-task="'+CSS.escape(el.dataset.task)+'"]');
    row?.scrollIntoView({block:'center'});
    row?.querySelector('a,button:not(:disabled)')?.focus({preventScroll:true});
  });
  async function updateCheck(el,save){
    const current=scope;
    el.disabled=true;
    try{
      await save();
      if(current===scope)await refresh();
    }catch(problem){
      if(current!==scope)return;
      error=problem.message;
      H.render();
      document.querySelector('.setup-error')?.scrollIntoView({block:'nearest'});
    }finally{el.disabled=false;}
  }
  H.action('setup-repair',el=>updateCheck(el,async()=>{
    const response=await fetch('/api/admin/storefront',{method:'POST',credentials:'same-origin',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'reverify'})});
    if(!response.ok)throw Error((await response.json()).error||'HOMMIO could not verify your Shopify store. Please try again.');
  }));
  function checklist() {
    const header=H.head({title:'Brand Hub Setup',desc:'Complete your setup and get your brand ready to launch.',
      actions:button('Refresh','setup-refresh',{attrs:{disabled:loading}})});
    const failure=error?'<p role="alert" class="setup-error">'+h(error)+(error.startsWith('Sign in')?' '+link('Sign in','/login'):'')+'</p>':'';
    if(!view)return header+(failure||'<div data-setup-saved><p role="status">Checking setup status…</p></div>');
    if(view.revision)return header+failure+repurchaseChecklist();
    const core=view.core, launch=prettyLaunch(view.launch);
    const summary='<div class="setup-overview"><section class="panel setup-summary"><h2>Core Setup</h2>'+
      '<strong class="setup-progress-value" data-setup-progress>'+core.completed+' / '+core.total+'</strong><span>Required resources</span>'+
      '<progress value="'+core.completed+'" max="'+core.total+'" aria-label="Core Setup progress"></progress>'+
      (core.complete?badge('Core Setup Complete','green'):'')+'</section>'+
      '<section class="panel setup-summary"><h2>Launch Readiness</h2>'+badge(launch)+
      (view.campaign?'<p>'+h(view.campaign.name)+'</p>':'')+(view.needsAttention?badge('Needs Attention','amber'):'')+'</section>'+
      '<section class="panel setup-summary setup-next"><h2>Next Step</h2>'+
      (view.complete?'<strong>Setup Complete</strong>':'<p>'+h(tasks[view.next.id]?.[1]||'Review subscriptions and membership to plan your launch.')+'</p>')+
      nextStep(view.next)+'</section></div>';
    const finish=view.complete?'<section class="panel setup-finish"><h2>You&#39;re all set!</h2><p>Your brand setup is complete. You&#39;re ready to manage your Hommio experience.</p>'+
      '<dl><div><dt>Core Setup</dt><dd>Complete</dd></div><div><dt>Additional Integrations</dt><dd>Reviewed</dd></div><div><dt>Banner Launch</dt><dd>Published</dd></div></dl>'+
      link('Go to Dashboard',analytics,{variant:'primary'})+'</section>':'';
    return header+failure+summary+finish+'<details class="setup-checklist"'+((expanded??!view.complete)?' open':'')+'><summary>Setup Checklist</summary>'+
      '<div class="stack">'+groups.map(groupContent).join('')+'</div></details>';
  }
  H.page(path,checklist);
  H.action('setup-review-integration',()=>H.go(integrations));
  H.action('setup-additional',()=>{
    const details=document.querySelector('.setup-checklist');
    if(details){details.open=true;expanded=true;}
    document.getElementById('setup-additional')?.focus();
  });
  H.action('setup-start',async (el,event)=>{
    if(event?.metaKey||event?.ctrlKey||event?.shiftKey||event?.altKey)return;
    if(attempting)return;
    const destination=el.dataset.destination,task=el.dataset.task;
    if(!destination||!tasks[task]||!matches(task,new URL(destination,location.origin).pathname))return;
    if(view?.canWrite===false){H.go(destination);return;}
    const page=H.ctx.path, channel=H.channel();
    attempting=true;
    try {
      const {token}=await request({action:'start',task_id:task});
      if(!validToken(token))throw Error('Could not start guided setup.');
      const url=new URL(destination,location.origin);
      url.searchParams.set('source','setup_checklist');url.searchParams.set('task_id',task);url.searchParams.set('setup_context',token);
      if(H.ctx.path===page&&H.channel()===channel)H.go(url.pathname+url.search);
    } catch (problem) {H.toast(problem.message);}
    finally{attempting=false;}
  });
  H.action('setup-choice',async el=>{
    if(workingChoice)return;
    const onChecklist=H.ctx.path===path;
    const card=el.closest('[data-conditional-integration]');
    const button=card?.querySelector('.in-provider-buttons button')||el;
    if(card&&preferenceRead)return;
    const notice=card?.querySelector('[data-conditional-error]');
    if(notice){notice.hidden=true;notice.textContent='';}
    workingChoice=true;
    button.disabled=true;
    button.setAttribute('aria-busy','true');
    try {
      await request({action:'choose',task_id:el.dataset.task,applicable:el.dataset.value==='true'});
      if(onChecklist&&H.ctx.path===path)await refresh();
      else if(card?.isConnected)await loadPreferences(card);
    } catch(problem) {
      if(notice){notice.textContent=problem.message;notice.hidden=false;}
      else H.toast(problem.message);
    } finally {
      workingChoice=false;
      if(button.isConnected){
        button.disabled=false;button.removeAttribute('aria-busy');
        if(card&&document.activeElement===document.body)button.focus({preventScroll:true});
      }
    }
  });
  function feedback(current,token) {
    const task=current.feedback;
    const overlay=document.getElementById('overlay');
    if(!tasks[task]||!validToken(token)||modalTask||overlay.open)return;
    const content=tasks[task], next=current.next;
    modalTask=task;
    const scheduled=task==='publish'&&current.feedbackScheduled===true;
    const title=scheduled?'Banner scheduled':task==='shopify'&&H.channel()==='amazon'?'Amazon connected!':content[3];
    const message=scheduled?'Your banner will be available to matching households when its scheduled window begins.':content[5];
    H.dialog(title,'<div class="stack setup-success"><p>'+h(message)+'</p><div class="setup-success-row"><strong>'+h(label(task))+'</strong>'+badge('Completed','green')+'</div>'+
      (task==='shopify'&&H.channel()==='dtc'&&current.canWrite?'<div data-shopify-quikr></div>':'')+
      (task==='loyalty'?H.tokiCouponHistory('Previous Shopify coupons',true):'')+
      '<h3>Up next</h3><strong>'+h(task==='publish'?'Dashboard':next?.label||content[4])+'</strong>'+
      '<p>'+h(scheduled?'Manage your scheduled banner and brand setup.':
        task==='publish'?'Manage your live banner and brand setup.':tasks[next?.id]?.[1]||content[4])+'</p></div>',
      button('Close','shell-close')+button(task==='publish'?'Go to Dashboard':'Continue','setup-feedback-next',{variant:'primary',attrs:{'data-task':task}}));
    if(task==='shopify')void H.showShopifyQuikr?.(overlay);
    overlay.addEventListener('close',()=>{
      modalTask=null;
      void request({action:'seen',token,task_id:task}).then(()=>{if(H.ctx.path===path)void refresh();}).catch(()=>{});
    },{once:true});
  }
  H.action('setup-feedback-next',el=>{
    const next=view?.next;
    H.close();
    if(el.dataset.task==='publish'||next?.id==='complete'){H.go(analytics,true);return;}
    if(next?.id==='additional'){document.getElementById('setup-additional')?.focus();return;}
    if(next?.id)document.querySelector('.setup-next [data-do="setup-start"]')?.click();
  });
  let controller;
  async function refresh() {
    if(loading||H.ctx.path!==path)return;
    const token=tokenHere(), key=scope, nextRequest=new AbortController();
    controller=nextRequest;
    if(H.channel()==='amazon'&&!view){
      H.readBrandIdentity().then(({brand})=>{
        const slot=document.querySelector('[data-setup-saved]');
        if(slot && brand?.brandName && controller===nextRequest && !nextRequest.signal.aborted){
          slot.innerHTML='<section class="panel setup-summary"><h2>'+h(brand.brandName)+'</h2>'+
            '<p role="status">Checking Amazon connection, products and registered cards…</p></section>';
        }
      }).catch(()=>{}); // The checklist can still supply the brand if the shell request fails.
    }
    const previous=document.querySelector('.setup-checklist');
    if(previous)expanded=previous.open;
    clearTimeout(poll);
    loading=true;
    try{
      const data=await request(null,validToken(token)?'&setup_context='+encodeURIComponent(token):'',nextRequest.signal);
      if(scope!==key||controller!==nextRequest)return;
      if(!Array.isArray(data.tasks))throw Error(H.loadError('setup status'));
      if(!view?.complete&&data.complete)expanded=false;
      view=data;error='';
    }catch(problem){if(scope===key&&controller===nextRequest){error=problem.status===401?problem.message:H.loadError('setup status');
      if(error.startsWith('Sign in'))view=null;
    }}
    finally{
      if(scope===key&&controller===nextRequest){
        loading=false;
        if(H.ctx.path===path){
          H.render();
          if(view&&!error)feedback(view,token||view.context?.token);
          if(view?.tasks.some(task=>task.waiting))poll=setTimeout(refresh,1800);
        }
      }
    }
  }
  H.action('setup-refresh',()=>void refresh());
  let dashboard, dashboardRead, dashboardChannel, dashboardError, preferenceRead, preferenceError;
  let dashboardConnections, dashboardController;
  function clearDashboard(){
    dashboardController?.abort();
    dashboard=dashboardRead=dashboardError=dashboardConnections=dashboardController=null;
  }
  function dashboardSetup(data,pending){
    const {core,canWrite,shopifyState}=data;
    const connections=[];
    let retry=false, reconnect=false;
    for(const id of ['shopify','klaviyo']){
      const task=pending.find(t=>t.id===id);
      if(!task)continue;
      const shopify=id==='shopify';
      const name=shopify?'Shopify':'Klaviyo';
      const unknown=task.unavailable||task.status==='Could not verify'||(shopify&&shopifyState==='unknown');
      const expired=!unknown&&(shopify?shopifyState==='attention':task.status==='Refresh needed');
      retry ||= unknown;
      reconnect ||= expired;
      const status=unknown?'Could not verify':expired?'Reconnect required':'Not connected';
      const action=canWrite&&!unknown?link((expired?'Reconnect ':'Connect ')+name,integrations+'/'+id,
        {variant:'primary',provider:id}):'';
      const detail=shopify?'Sync your products so customers can reorder from their cards.':
        'Sync settings, customer profiles and segments for campaigns. Sending customer activity to Klaviyo requires write access.';
      connections.push('<li><div><div class="analytics-setup-label"><strong>'+name+'</strong>'+badge(status,'warning')+
        '</div><p>'+h(detail)+'</p></div>'+action+'</li>');
    }
    const login=pending.find(t=>t.id==='customer-account');
    if(login&&!pending.some(t=>t.id==='shopify')){
      connections.push('<li><div><div class="analytics-setup-label"><strong>'+h(login.label)+'</strong>'+badge(login.status,'warning')+
        '</div><p>'+h(login.detail)+'</p></div>'+(canWrite?link('Set up customer sign-in',login.destination,{variant:'primary'}):'')+'</li>');
    }
    const onlyKlaviyo=pending.length===1&&pending[0].id==='klaviyo'&&data.experienceReady;
    const summary=login&&data.experienceReady?'Customers can reorder as guests. Verify customer sign-in for membership benefits.':onlyKlaviyo?'Customers can reorder now. Klaviyo is required to publish campaigns.':
      core&&connections.length?'Complete your setup to enable reorders and publish campaigns.':'';
    const list=connections.length?'<ul class="analytics-setup-connections">'+connections.join('')+'</ul>':
      '<ul class="setup-health-tasks">'+pending.slice(0,3).map(t=>'<li>'+H.providerText(t.label)+' · '+h(t.status)+'</li>').join('')+'</ul>';
    return '<section class="analytics-setup'+(retry||reconnect?' attention':'')+'" aria-label="Brand setup">'+
      '<div class="analytics-setup-head"><div class="analytics-setup-label"><h2>Brand Hub Setup</h2>'+
      (reconnect?badge('Needs Attention','warning'):'')+'</div>'+link('Open Checklist',path)+'</div>'+
      (summary?'<p>'+h(summary)+'</p>':'')+
      (core?'<div class="analytics-setup-progress"><progress aria-label="Setup progress" max="'+core.total+'" value="'+core.completed+'"></progress>'+
      '<strong>'+core.completed+' / '+core.total+' checks complete</strong></div>':'<p role="status">Checking setup progress…</p>')+list+
      (connections.length&&!canWrite?'<p>Ask your brand administrator to manage these connections.</p>':'')+
      (retry?button('Retry','setup-dashboard-retry'):'')+'</section>';
  }
  H.action('setup-dashboard-retry',()=>{
    clearDashboard();
    paintDashboard();
  });
  function paintDashboard(){
    const node=document.querySelector('[data-setup-dashboard]');
    if(!node)return;
    const dtc=H.channel()==='dtc';
    const suggestions=document.querySelector('[data-analytics-suggestions]');
    const core=dashboard?.core;
    if(dtc&&suggestions)suggestions.hidden=!core||core.completed!==core.total||dashboard.complete===false;
    if(dtc&&dashboardError){
      node.hidden=false;
      node.innerHTML='<section class="analytics-setup setup-error" aria-label="Brand setup">'+
        '<div role="alert">'+h(H.loadError('setup status'))+'</div><div class="setup-check-actions">'+
        button('Retry','setup-dashboard-retry')+link('Open Checklist',path)+'</div></section>';
      return;
    }
    const pending=core&&core.completed<core.total
      ? dashboard.tasks.filter(task=>(dashboard.revision||coreTasks.includes(task.id))&&task.applicable!==false&&!task.complete):[];
    const focused=node.querySelector('a:focus')?.href;
    node.hidden=!pending.length;
    if(dtc&&!dashboard){
      node.hidden=false;
      const partial=dashboardConnections;
      const outstanding=[];
      if(partial?.shopifyState&&partial.shopifyState!=='connected')outstanding.push({id:'shopify'});
      if(partial?.customerSignIn&&!partial.customerSignIn.complete)outstanding.push(partial.customerSignIn);
      if(partial?.klaviyo&&!partial.klaviyo.complete)outstanding.push({id:'klaviyo',...partial.klaviyo});
      node.innerHTML=outstanding.length?dashboardSetup(partial,outstanding):
        '<div class="analytics-setup" role="status">Checking brand setup…</div>';
    }else if(node.hidden)node.replaceChildren();
    else if(dtc&&dashboard.revision)node.innerHTML=dashboardSetup(dashboard,pending);
    else {
      const attention=pending.some(task=>task.unavailable||['Failed','Needs Attention'].includes(task.status));
      const items=pending.slice(0,3).map(task=>'<li>'+H.providerText(task.label||label(task.id))+' · '+h(task.unavailable?'Could not verify':task.status)+'</li>').join('');
      node.innerHTML='<section class="setup-health" aria-label="Brand setup"><div><strong>'+(attention?'Needs Attention':'Brand Hub Setup')+'</strong>'+
        '<span>'+core.completed+' / '+core.total+(dashboard.revision?' checks complete':' core resources')+'</span><ul class="setup-health-tasks">'+items+'</ul></div>'+
        link('Open Checklist',path,{variant:'ghost'})+'</section>';
    }
    if(focused)Array.from(node.querySelectorAll('a')).find(a=>a.href===focused)?.focus({preventScroll:true});
    if(!dashboard&& !dashboardRead){
      dashboardController=dtc?new AbortController():null;
      const pending=dashboardRead=request(null,'&scope=dashboard',dashboardController?.signal);
      pending.then(data=>{
        if(dashboardRead!==pending)return;
        if(!Number.isInteger(data.core?.completed)||!Number.isInteger(data.core.total)||!Array.isArray(data.tasks)||
          (data.channel&&data.channel!==H.channel()))throw Error(H.loadError('setup status'));
        dashboard=data;
        paintDashboard();
      }).catch(()=>{
        if(dtc&&dashboardRead===pending){dashboardError=true;paintDashboard();}
      });
    }
  }
  H.action('setup-retry-preferences',el=>{
    if(preferenceRead)return;
    const card=el.closest('[data-conditional-integration]');
    const trigger=card.querySelector('.in-provider-buttons button');
    trigger.disabled=true;trigger.setAttribute('aria-busy','true');
    return loadPreferences(card);
  });
  async function loadPreferences(focusCard){
    if(preferenceRead)return;
    const pending=request(null,'&scope=preferences');
    preferenceRead=pending;
    try{
      const data=await pending;
      if(preferenceRead===pending){preferences=data;preferenceError=data.tasks?null:{message:H.loadError('integration settings')};}
    }catch(problem){
      if(preferenceRead===pending)preferenceError=problem;
    }finally{
      if(preferenceRead===pending){
        preferenceRead=null;
        const restore=focusCard?.isConnected&&(focusCard.contains(document.activeElement)||document.activeElement===document.body);
        paintPreferences();
        if(restore)(focusCard.querySelector('.in-provider-buttons :is(button,a)')||focusCard.querySelector('h2 a')).focus({preventScroll:true});
      }
    }
  }
  function paintPreferences(){
    if(!preferences&&!preferenceError)return;
    for(const card of document.querySelectorAll('[data-conditional-integration]')){
      const id=card.dataset.conditionalIntegration;
      const task=preferences?.tasks?.[id];
      const status=card.querySelector('[data-integration-status]');
      const error=card.querySelector('[data-conditional-error]');
      const hint=card.querySelector('[data-conditional-hint]');
      const retry=button('Try again','setup-retry-preferences');
      const unavailable=Boolean(preferenceError||!task||task.unavailable);
      const configured=task?.configured??task?.complete;
      const skipped=task?.applicable===false;
      const needsShopify=id==='loyalty'&&!configured&&preferences?.store&&preferences.store!=='connected';
      error.textContent=preferenceError?.message||(unavailable?'Could not verify this integration.':'');
      error.hidden=!error.textContent;
      hint.innerHTML=H.providerText([skipped?'Skipped in setup.':'',needsShopify?'Connect Shopify to verify your Toki program.':''].filter(Boolean).join(' '));
      hint.hidden=!hint.textContent;
      if(preferenceError||!task){
        status.innerHTML=badge('Could not verify');
        H.setIntegrationCardActions(card,preferenceError?.status===401?H.settingsSignIn():retry);
        continue;
      }
      const health=preferences.providers?.toki;
      H.showSyncTime(card,health?.syncedAt);
      const reconnect=health?.status==='refresh_required';
      const state=reconnect?'Needs attention':configured?'Connected':'Not connected';
      status.innerHTML=badge(unavailable?'Could not verify':state);
      if(!preferences.canWrite){H.setIntegrationCardActions(card,unavailable?retry:'');continue;}
      const choice=(name,value)=>button(name,'setup-choice',{attrs:{'data-task':id,'data-value':String(value),'aria-label':name+' '+label(id)}});
      const path=card.querySelector('.in-provider-title').getAttribute('href');
      const setupLabel=reconnect?'Reconnect Toki':configured?'Loyalty settings':'Connect Toki';
      H.setIntegrationCardActions(card,H.actionMenu(label(id),link(setupLabel,path),
        needsShopify?link('Shopify settings',integrations+'/shopify',{provider:'shopify'}):'',
        id==='loyalty'&&configured?H.button('Disconnect','native-setting-disconnect',{variant:'danger',attrs:{'data-provider':'toki'}}):'',
        unavailable?retry:'',skipped?choice('Resume setup',true):choice('Skip in setup',false)));
    }
  }
  H.afterRender(({path:current})=>{
    if(current===path){
      const key=H.channel()+'/'+(tokenHere()||'');
      if(scope!==key){controller?.abort();clearTimeout(poll);scope=key;view=null;error='';loading=false;expanded=undefined;}
      if(!view&&!loading&&!error)void refresh();
    }else if(scope){
      controller?.abort();clearTimeout(poll);scope='';view=null;error='';loading=false;expanded=undefined;dashboard=dashboardRead=null;
    }
    if(current!==analytics||dashboardChannel!==H.channel()){
      clearDashboard();
      dashboardChannel=H.channel();
    }
    if(current===analytics&&H.channel()==='dtc')paintDashboard();
    if(current===integrations&&H.channel()==='dtc'){
      paintPreferences();
    }
    else {preferences=preferenceRead=null;preferenceError=null;}
  });
})();
