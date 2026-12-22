(() => {
  'use strict';
  const H=window.Hub;
  if(new URL(document.baseURI).pathname!=='/brand-ui-assets/')return;
  const paths={banner:'/brand/magnets/campaigns',survey:'/brand/resources/surveys'};
  const settings='/brand/settings/integrations/klaviyo';
  const key='hommio.campaign.klaviyo.return';
  const api='/api/admin/integration-status?channel=dtc&provider=klaviyo&view=publishing';
  const identity=account=>JSON.stringify([account?.authUser?.id,account?.customer?.id,H.channel()]);
  const labels={
    disconnected:'Connect Klaviyo',refresh_required:'Reconnect Klaviyo',
    permissions_required:'Update permissions',unknown:'Retry connection check',
  };
  const messages={
    disconnected:'Connect Klaviyo to publish campaigns',
    refresh_required:'Reconnect Klaviyo to publish campaigns',
    permissions_required:'Klaviyo needs permission to update profiles and record events.',
    unknown:'Could not verify your Klaviyo connection.',
  };
  const explanation='Hommio needs permission to share campaign activity with Klaviyo, even for All customers.';
  const enabled=()=>H.channel()==='dtc';
  const handlers={};
  let active, pending, busy=false;
  const validId=id=>typeof id==='string'&&/^[0-9a-f-]{36}$/i.test(id);
  function pathFor(intent){
    const root=paths[intent.type];
    if(intent.list)return root;
    if(!validId(intent.id))throw Error('Save your draft before connecting Klaviyo.');
    if(intent.type==='survey'&&intent.step===1)return root+'/'+intent.id;
    const step=intent.type==='banner'?(intent.step==='audience'?'audience':'review'):(intent.step===2?'2':'3');
    return root+'/'+intent.id+'?step='+step+(intent.ended?'&edit=1':'');
  }
  // Only resume this tab's own workspace. Never follow a return URL supplied by the provider.
  function takeReturn(){
    const result=new URLSearchParams(location.search).get('klaviyo_oauth');
    if(!enabled()||location.pathname!==settings||!result||new URLSearchParams(location.search).has('setup'))return;
    try{
      const value=sessionStorage.getItem(key);
      sessionStorage.removeItem(key);
      if(!value)return;
      const saved=JSON.parse(value);
      if(saved.identity!==identity(window.brandAccount)||Date.now()>saved.until||
        !Object.hasOwn(paths,saved.type)||!window.brandAccount?.access?.canWriteConfig)return;
      const path=pathFor(saved);
      history.replaceState({hubChannel:'dtc'},'',path);
      return {...saved,path,result};
    }catch{return;}
  }
  let returned=takeReturn();
  async function readStatus(){
    try{
      const res=await fetch(api,{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(10000)});
      const status=res.ok?(await res.json()).status:'unknown';
      return status==='connected'||Object.hasOwn(labels,status)?status:'unknown';
    }catch{return 'unknown';}
  }
  const action=(status,variant='primary')=>H.button(labels[status],'campaign-connect',
    {variant,provider:status==='disconnected'||status==='refresh_required'?'klaviyo':undefined,attrs:{disabled:busy}});
  const countLabel=(count,label)=>count+' '+label+(count===1?'':'s');
  function listHint(slot){
    const scheduled=Number(slot.dataset.scheduled),paused=Number(slot.dataset.paused);
    const lines=['Create, preview and save drafts anytime. Scheduling and resuming also require Klaviyo.'];
    if(scheduled)lines.push(countLabel(scheduled,'scheduled '+slot.dataset.campaignAccess)+' will be paused if access is missing before launch.');
    if(paused)lines.push('After connecting, resume paused campaigns manually.');
    return lines.join(' ');
  }
  function paint(){
    if(!active?.slot.isConnected)return;
    const {slot,status,canWrite,view,feedback}=active;
    const editor=view==='editor',scheduled=view==='scheduled';
    const primary=document.querySelector('#content [data-do="mx-publish"],#content [data-do="survey-publish"]');
    if(editor&&primary){
      primary.dataset.publishLabel??=primary.textContent;
      const label=!status?'Checking Klaviyo…':canWrite&&labels[status]?labels[status]:primary.dataset.publishLabel;
      primary.innerHTML=H.providerText(label);
      primary.setAttribute('aria-busy',String(!status||busy));
      if(status&&!canWrite)primary.disabled=true;
    }
    const blocked=status&&status!=='connected';
    const loginNeeded=status==='disconnected'||status==='refresh_required';
    document.querySelectorAll('#content option[value="klaviyo_segment"]').forEach(option=>{
      if(loginNeeded&&!option.disabled){option.disabled=true;option.dataset.connectionLocked='';}
      else if(!loginNeeded&&option.hasAttribute('data-connection-locked')){option.disabled=false;delete option.dataset.connectionLocked;}
    });
    const tip=view==='list'?listHint(slot):
      scheduled?'To save changes without Klaviyo, withdraw the schedule from the survey list before editing.':
      view==='audience'&&loginNeeded?'You can continue with All customers. Connect Klaviyo to use your segments and publish.':explanation;
    const copy=feedback||(!canWrite?'Ask your brand administrator to connect Klaviyo.':tip);
    slot.hidden=!feedback&&!blocked;
    const offerConnection=blocked&&canWrite&&!editor&&(!scheduled||status==='unknown');
    slot.innerHTML=slot.hidden?'':H.guide(copy,offerConnection?action(status,'secondary'):'',
      blocked?'info':'success',blocked?messages[status]:'');
  }
  async function refresh(state){
    const [status,account]=await Promise.all([readStatus(),H.readWorkspaceAccount().catch(()=>null)]);
    if(active!==state||!state.slot.isConnected)return;
    state.canWrite=account?.access?.canWriteConfig===true;
    state.status=status;
    if(returned&&returned.path.split('?')[0]===H.ctx.path){
      const intent=returned;
      returned=null;
      const ok=intent.result==='success'&&status==='connected';
      state.feedback=ok?(intent.action==='resume'||Number(state.slot.dataset.paused)>0?
        'Klaviyo connected. Resume paused campaigns manually.':'Klaviyo connected. Review your campaign before publishing.'):
        intent.result==='denied'?'Klaviyo connection cancelled. Your saved work is unchanged.':
        intent.result==='success'&&status==='unknown'?'We could not verify the new connection. Check again before publishing.':
        intent.result==='success'?'Klaviyo is still missing the required access. Ask your administrator to check the app permissions.':
        'Klaviyo could not connect. Your saved work is unchanged.';
      if(ok&&intent.id&&intent.list&&state.canWrite)handlers[intent.type]?.resume(intent);
    }
    paint();
  }
  function slot(type,view,phases=[]){
    if(!enabled())return '';
    const scheduled=phases.filter(phase=>phase==='Scheduled'||phase==='Upcoming').length;
    const paused=phases.filter(phase=>phase==='Paused').length;
    return '<div hidden data-campaign-access="'+type+'" data-publish-view="'+view+'" data-scheduled="'+scheduled+'" data-paused="'+paused+'"></div>';
  }
  H.afterRender(()=>{
    const node=document.querySelector('[data-campaign-access]');
    if(!node||!enabled()){active=null;return;}
    const type=node.dataset.campaignAccess,view=node.dataset.publishView;
    const route=identity(window.brandAccount)+H.ctx.path;
    if(active?.route===route){
      active.slot=node;active.view=view;paint();return;
    }
    active={slot:node,view,type,route};
    paint();
    active.ready=refresh(active);
  });
  async function connect(state,intent){
    if(busy||active!==state||!state.canWrite)return;
    if(state.status==='unknown'){
      state.feedback='';state.ready=refresh(state);await state.ready;
      if(state===active&&state.status==='connected')H.toast('Klaviyo connected. Review your campaign to publish.');
      return;
    }
    busy=true;
    paint();
    const account=await H.readWorkspaceAccount().catch(()=>null);
    try{
      if(active!==state||!account?.access?.canWriteConfig||!account.authUser?.id||!account.customer?.id)throw Error('Sign in as a brand administrator to connect Klaviyo.');
      const scope=identity(account);
      const context={type:state.type,list:state.view==='list'};
      if(intent?.id)Object.assign(context,{id:intent.id,revision:intent.revision,action:intent.action});
      if(!context.list){
        H.toast('Saving draft…');
        const saved=await handlers[state.type].save();
        if(!saved)return;
        Object.assign(context,saved);
      }
      if(!enabled()||identity(await H.readWorkspaceAccount())!==scope||
        (active!==state&&H.ctx.path!==paths[state.type]+'/'+context.id))return;
      pathFor(context);
      sessionStorage.setItem(key,JSON.stringify({...context,identity:scope,until:Date.now()+600000}));
      await H.startKlaviyoCampaignAuthorization();
    }catch(err){
      try{sessionStorage.removeItem(key);}catch{}
      if(active?.type===state.type){active.feedback=err.message||'Could not start Klaviyo authorization.';paint();}
      else H.toast(err.message||'Could not start Klaviyo authorization.');
    }finally{busy=false;paint();}
  }
  H.action('campaign-connect',()=>{
    const state=active;
    if(!state)return;
    const intent=document.getElementById('overlay')?.open?pending:undefined;
    if(intent){H.close();pending=null;}
    void connect(state,intent);
  });
  function prompt(state,intent){
    pending=intent;
    H.dialog(messages[state.status],'<p><strong>'+H.h(intent.name)+'</strong></p><p>'+H.h(explanation)+'</p>'+
      '<p>Your saved campaign will stay unchanged.</p>',
      H.button('Cancel','shell-close')+action(state.status));
  }
  async function before(intent){
    if(!enabled())return true;
    const state=active;
    if(!state||busy)return false;
    const checking=!state.status;
    await state.ready;
    if(active!==state)return false;
    if(!state.canWrite){
      H.toast('Ask a brand administrator to manage campaigns.');
      return false;
    }
    if(checking&&!intent&&state.status!=='connected')return false;
    if(state.status==='connected')return true;
    if(intent)prompt(state,intent);
    else await connect(state,{});
    return false;
  }
  H.campaignGate={
    slot,before,
    segmentsLocked:()=>enabled()&&['disconnected','refresh_required'].includes(active?.status),
    register(type,callbacks){handlers[type]=callbacks;},
    rejected(error){
      if(error.code!=='klaviyo_required'||!active)return false;
      active.status=Object.hasOwn(labels,error.status)?error.status:'unknown';
      active.feedback='';paint();return true;
    },
    async disconnectNotice(){
      let scheduled;
      try{
        const response=await fetch(api+'&include=scheduled',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(5000)});
        if(response.ok)scheduled=(await response.json()).scheduled;
      }catch{}

      const count=Number.isSafeInteger(scheduled?.banners)&&Number.isSafeInteger(scheduled?.surveys)?scheduled.banners+scheduled.surveys:null;
      return 'Disconnecting stops activity syncing and prevents publishing or resuming DTC campaigns. Live campaigns and purchase links continue to work. '+
        (count===null?'The number of scheduled campaigns could not be verified.':
          countLabel(count,'scheduled campaign')+' ('+countLabel(scheduled.banners,'banner')+', '+countLabel(scheduled.surveys,'survey')+').')+
        (count===0?'':' Scheduled campaigns will be paused if Klaviyo is unavailable before they start.');
    }
  };
})();
