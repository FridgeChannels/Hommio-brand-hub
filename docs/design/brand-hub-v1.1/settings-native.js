(function () {
  'use strict';
  const H=window.Hub, h=H.h;
  const cfg='/api/brand-config';
  const providerConfig=cfg+'?view=brand-hub-integrations';
  const storeDomainsApi='/api/admin/storefront?view=verified-domains';
  const amazonApi='/api/reorder/amazon-setup';
  const amazonSources='/api/admin/products?view=amazon-sources&channel=amazon';
  const amazonCatalog='/api/admin/products?view=catalog&channel=amazon';
  const tokiApi='/api/admin/connections';
  const tokiStatusApi='/api/admin/integration-status?provider=toki&channel=dtc&view=settings';
  const tokiRewardsApi='/api/toki/settings?view=rewards';
  const disconnectNames={shopify:'Shopify',klaviyo:'Klaviyo',toki:'Toki'};
  const defaultSeller={label:'',marketplaceCode:'US',marketplaceDomain:'amazon.com',marketplaceId:'ATVPDKIKX0DER',sellerId:'',storefrontUrl:'',status:'active'};
  const settingsState=new WeakMap();
  const amazonAccounts=new WeakMap();
  let shopifyDisconnect;
  const hosted=()=>new URL(document.baseURI).pathname==='/brand-ui-assets/';
  const field=(label,name,value='',attrs='',withError=false)=>{
    const id='setting-error-'+name;
    return '<label class="field in-field"><span>'+H.providerText(label)+'</span><input name="'+name+'" value="'+h(value??'')+'" '+attrs+
      (withError?' aria-describedby="'+id+'"':'')+'></label>'+
      (withError?'<p class="res-error" role="alert" data-setting-field-error id="'+id+'"></p>':'');
  };
  const check=(label,name,value)=>'<label><input type="checkbox" name="'+name+'"'+(value?' checked':'')+'> '+h(label)+'</label>';
  const button=(label,name,options={})=>H.button(label,'native-setting-'+name,options);
  function message(root,value='',failed=false){
    const status=root.querySelector('[data-setting-message]');
    const error=root.querySelector('[data-setting-error]');
    if(status)status.innerHTML=failed?'':H.providerText(value);
    if(error)error.innerHTML=failed?H.providerText(value):'';
  }
  const controls=(markup,notice='',failed=false)=>markup+
    '<p class="muted" role="status" data-setting-message>'+H.providerText(failed?'':notice)+'</p>'+
    '<p class="res-error" role="alert" data-setting-error>'+H.providerText(failed?notice:'')+'</p>';
  const fieldValidation=(name,detail)=>Object.assign(new Error(detail),{field:name});
  function showFieldError(input,detail){
    document.getElementById(input.getAttribute('aria-describedby')).textContent=detail;
    if(detail){input.setAttribute('aria-invalid','true');input.focus();}
    else input.removeAttribute('aria-invalid');
  }
  document.addEventListener('input',event=>{
    if(event.target.matches('[data-native-setting] input[aria-invalid="true"]'))showFieldError(event.target,'');
  });
  const currentUrl=()=>location.pathname+location.search;
  H.settingsSignIn=()=>'<a class="btn secondary" href="/login?next='+encodeURIComponent(currentUrl())+'">Sign in</a>';

  async function request(path,method='GET',data,extraHeaders) {
    const initial=method==='GET'&&[providerConfig,storeDomainsApi,'/api/toki/settings',tokiRewardsApi].includes(path)?window.takeInitialBrandRead?.(path):null;
    const response=(initial&&await initial)||await fetch(path,{method,credentials:'same-origin',cache:'no-store',...(data===undefined?{}:{
      headers:{'Content-Type':'application/json',...extraHeaders},body:JSON.stringify(data)
    })});
    const result=await response.json().catch(()=>({}));
    if(!response.ok){
      const error=new Error(response.status===401?'Sign in to continue.':result.message||result.error||'The request failed. Try again.');
      error.status=response.status;
      throw error;
    }
    return result;
  }
  H.settingsRequest=request;
  H.settingsEditor=(provider)=>hosted()?'<div class="stack" data-native-setting="'+provider+'"><p role="status">Loading settings…</p></div>':'';
  H.tokiConnectionCard=(guide='')=>'<section class="panel" data-toki-connection-card>'+
    '<div class="panel-head"><h2>Toki authorization</h2></div><div class="panel-body stack">'+
    '<p>'+H.providerText('Connect your store to show its membership benefits and sync earning activities.')+'</p>'+
    '<dl class="in-facts"><div><dt>Connection</dt><dd data-integration-status aria-live="polite">'+H.badge('Checking…')+'</dd></div>'+
    '<div><dt>Last membership sync</dt><dd data-integration-sync>—</dd></div></dl>'+guide+H.settingsEditor('toki')+'</div></section>';

  function oauthNotice(provider,result=H.ctx.query.get(provider+'_oauth')){
    if(!result)return '';
    if(result==='success')return provider==='shopify'?'Shopify authorized.':provider==='toki'?'Toki authorized for this store.':'Klaviyo authorized.';
    if(result==='denied')return 'Authorization was declined. You can try again.';
    if(provider==='toki'){
      const messages={
        shop_mismatch:'The Toki store does not match the Shopify store connected to this workspace. Connect the matching Shopify store before trying again.',
        token_rejected:'Toki did not confirm the access token. Check the Client ID, Client Secret and exact callback URL in Toki.',
        membership_unavailable:'Toki authorized the integration, but Hommio could not read the store and membership directory. In Toki, check Read access for Rewards program, Members, Paid memberships and Merchant settings. Confirm the Shopify store, select Save settings in Toki and authorize again here. If the issue persists, ask Toki to verify access to the store and membership directory.',
        connection_changed:'Hommio could not save the authorization. Check the connected Shopify store and the selected points provider.',
        incomplete:'The previous authorization did not finish connecting Toki. Check that the Shopify stores match before trying again.'
      };
      if(Object.hasOwn(messages,result))return messages[result];
    }
    if(result==='store_in_use')return 'This store or workspace already has a Shopify connection. Disconnect it in the original workspace first.';
    if(result==='in_progress')return 'Another Shopify authorization is in progress for this brand. Try again after it finishes.';
    if(result.startsWith('invalid_'))return 'The authorization session expired or could not be verified. Start authorization again.';
    return 'Authorization could not be completed. Check the provider setup and try again.';
  }
  const configActions=markup=>'<div class="in-config-actions">'+markup+'</div>';
  function authorizationStatus(connected,expired=false,store=''){
    const state=!connected?'Not connected':expired?'Token expired':'Authorized';
    return '<div class="in-config-status" role="status">'+H.badge(state)+
      (connected&&store?'<span class="in-config-store">'+h(store)+'</span>':'')+'</div>';
  }
  function accountDetails(nameLabel,name,emailLabel,email){
    return name||email?'<dl class="in-config-account">'+
      (name?'<div><dt>'+h(nameLabel)+'</dt><dd>'+h(name)+'</dd></div>':'')+
      (email?'<div><dt>'+h(emailLabel)+'</dt><dd>'+h(email)+'</dd></div>':'')+'</dl>':'';
  }
  function connectionAction(provider,connected,available){
    const name=disconnectNames[provider];
    return connected?button('Disconnect','disconnect',{attrs:{'data-provider':provider,'data-provider-icon':provider,'aria-label':'Disconnect '+name}}):
      button('Connect '+name,provider+'-connect',{variant:'primary',attrs:{disabled:!available,'data-provider-icon':provider}});
  }
  const storeDomainsGroup=()=>'<div class="in-store-domains" role="group" aria-labelledby="store-domains-title" tabindex="-1" data-store-domains>'+
    '<span id="store-domains-title">Verified domains for store links</span>'+
    '<p>Hommio uses these domains to verify where customers can go when they click store links.</p>'+
    '<div role="status" data-store-domain-tags>Loading…</div><div data-domain-refresh></div></div>';
  async function showStoreDomains(root,pending,remaining=8){
    const group=root.querySelector('[data-store-domains]');
    if(!group||!pending)return;
    const focused=document.activeElement;
    if(remaining===8&&root.closest('[data-domain-entry]')&&(focused===document.body||focused===root.closest('main'))){
      group.focus({preventScroll:group.getBoundingClientRect().bottom<=window.innerHeight});
    }
    const revision=group.domainRevision=Symbol();
    const result=await pending;
    if(!group.isConnected||revision!==group.domainRevision)return;
    const field=root.querySelector('[data-store-url]');
    const shop=root.querySelector('[data-shop-domain]')?.textContent;
    const current=result?.connected&&result.domains?.includes(shop);
    if(field){
      if(current&&result.primary?.startsWith('https://')){
        const url=h(result.primary);
        field.innerHTML='<a href="'+url+'" target="_blank" rel="noopener noreferrer">'+url+H.icon('arrow-up-right',16)+'</a>';
      }else field.textContent=!result?'Unavailable':current&&result.pending?(remaining?'Verifying…':'Verification pending'):'Not verified';
    }
    const action=group.querySelector('[data-domain-refresh]');
    action.innerHTML=(result?.connected&&result.primary&&(!shop||current)?'<span>Automatically synced from Shopify.</span>':'')+
      (field&&current&&result.canVerify?button('Refresh from Shopify','refresh-domains',{variant:'secondary'}):'');
    if(field&&current&&result.pending&&remaining>0){
      setTimeout(()=>{
        if(group.isConnected&&revision===group.domainRevision)
          showStoreDomains(root,request(storeDomainsApi).catch(()=>null),remaining-1);
      },3500);
    }
    const tags=group.querySelector('[data-store-domain-tags]');
    if(!Array.isArray(result?.domains)||(shop&&result.connected&&!current))tags.textContent=H.loadError('store domains');
    else if(!result.domains.length)tags.textContent='No verified domains.';
    else tags.innerHTML='<ul class="in-store-domain-tags" role="list">'+result.domains.map(domain=>'<li>'+H.icon('check',16)+h(domain)+'</li>').join('')+'</ul>';
  }
  let shopifyNotified=false;
  H.showShopifyQuikr=async root=>{
    const slot=root.querySelector('[data-shopify-quikr]');
    if(!slot || H.channel()!=='dtc')return;
    if(!shopifyNotified){
      window.notifyBrandTabs?.({shopifyQuikr:window.brandAccount?.customer?.id});
      shopifyNotified=true;
    }
    const action=H.link('Open Quikr','/brand/resources/quikr');
    const services={subscription:'subscription management',tracking:'order tracking',support:'order support'};
    const list=new Intl.ListFormat('en');
    try{
      const {shortcuts}=await request('/api/admin/quikr?view=shortcuts&delivery=1&channel=dtc');
      const ready=[],missing=[],review=[];
      for(const [id,label] of Object.entries(services)){
        const row=shortcuts.find(item=>item.id===id);
        if(!row)throw Error();
        if(!row.url)missing.push(label);
        else if(!row.cardUrl || row.linkIssue)review.push(label);
        else ready.push(label);
      }
      const message=[
        ready.length?'Quikr links are ready for '+list.format(ready)+'.':'',
        missing.length?'Add '+list.format(missing)+' manually.':'',
        review.length?'Review the saved links for '+list.format(review)+'.':'',
      ].filter(Boolean).join(' ');
      slot.innerHTML=H.guide(message,action,missing.length||review.length?'info':'success','Quikr service links');
    }catch{
      slot.innerHTML=H.guide('Could not load the saved service links. Check them in Quikr.',action);
    }
  };
  function shopifyControls(config){
    const shop=config.shopify;
    const connected=Boolean(shop?.hasAccessToken&&shop?.status==='active');
    const appReady=config.shopifyOAuthAppConfigured===true;
    const available=appReady&&(config.shopifyStoreSelectionConfigured===true||Boolean(shop?.shopDomain));
    const dtc=H.channel()==='dtc';
    const addresses=connected?'<dl class="in-shop-addresses">'+
      '<div><dt>Online store URL</dt><dd data-store-url>Loading…</dd></div>'+
      (shop?.shopDomain?'<div><dt>Shopify system domain</dt><dd data-shop-domain>'+h(shop.shopDomain)+'</dd></div>':'')+
      '</dl>':'';
    const storeDetails=dtc?'<div class="in-shop-url-domains">'+addresses+storeDomainsGroup()+'</div>':
      connected&&shop?.shopDomain?field('Shopify Domain','shopDomain',shop.shopDomain,'readonly'):'';
    const tools=authorizationStatus(connected,false,dtc?'':shop?.shopDomain)+
      (connected?accountDetails('Shop name',shop.shopName,'Shop account',shop.maskedShopEmail):'')+
      (connected&&dtc?'<p class="small muted">Last product sync <span data-integration-sync>—</span></p>':'')+
      storeDetails+
      (!connected&&config.shopifyOpenInstalledApp&&!shop?.shopDomain?
        '<p class="muted">In Shopify, select your store, then go to Apps and open Hommio Brand Hub in this browser. This requires the app to be installed.</p>':'')+
      (!available&&!connected?H.guide(appReady?
        'No Shopify store is set up for this brand. Contact Hommio support with your store’s myshopify.com address, then return here to connect.':
        'Shopify authorization is unavailable. Ask Hommio support to enable it for your store, then return here to connect.'):'')+
      configActions(connectionAction('shopify',connected,available));
    const notice=shopifyDisconnect;
    if(!notice){
      const authorized=H.ctx.query.get('shopify_oauth')==='success';
      const next=authorized&&connected&&!H.ctx.query.has('setup_context')?
        H.guide('Your store is connected. Choose the products you want to import.',H.link('Open Products','/brand/resources/products'),'success'):'';
      const services=authorized&&connected&&dtc?'<div data-shopify-quikr></div>':'';
      return controls(tools,oauthNotice('shopify'),!authorized)+services+next;
    }
    const shopAdmin=/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(notice.shop)?'https://'+notice.shop+'/admin':'',
      apps=shopAdmin?'<a href="'+h(shopAdmin+'/settings/apps')+'" target="_blank" rel="noopener noreferrer">'+H.providerText('Open Shopify apps')+'</a>':'',
      customer=shopAdmin?'<a href="'+h(shopAdmin+'/settings/customer_accounts')+'" target="_blank" rel="noopener noreferrer">'+H.providerText('Open Shopify customer accounts')+'</a>':'';
    return controls(tools+'<div class="stack"><p>'+H.providerText('This store is available to connect to another workspace. To also remove the app’s access in Shopify, uninstall it there.')+'</p>'+apps+
      (notice.customer?'<p>'+H.providerText('Remove the old callback URL and JavaScript origin in Shopify if consumers no longer sign in there.')+'</p>'+customer:'')+'</div>');
  }
  function customerControls(config){
    const shop=config.shopify;
    const hint=copy=>'<small class="in-config-hint">'+h(copy)+'</small>';
    const callback=(label,name,url,help)=>'<div class="in-config-field"><label for="'+name+'">'+h(label)+'</label>'+
      '<div class="in-config-copy"><input id="'+name+'" name="'+name+'" value="'+h(url)+'" readonly>'+
      button('Copy','copy-callback',{attrs:{'data-field':name,'aria-label':'Copy '+(name==='javascriptOrigin'?label:label[0].toLowerCase()+label.slice(1))}})+'</div>'+hint(help)+'</div>';
    const legacy=config.legacyCustomerCallbackUrl||(config.webhookPublicBaseUrl?config.webhookPublicBaseUrl+'/shopify/customer/callback':'');
    const signIn=shop?.customerSignIn;
    const ready=shop?.status==='active'&&shop.hasAccessToken;
    const status=signIn?.status||(ready?'Not configured':'Connect Shopify first');
    const confidential=signIn?.clientType==='confidential'||(!signIn&&shop?.hasShopifyCustomerAccountClientSecret);
    const registered=config.consumerCustomerCallbackUrl;
    const admin=shop?.shopDomain?.match(/^([a-z0-9-]+)\.myshopify\.com$/i)?.[1];
    const summary='<div class="in-config-status">'+H.badge(status,status==='Verified'?'green':'amber')+
      (signIn?.verifiedAt?'<span>'+h(window.WorkspaceTime.formatDisplay(new Date(signIn.verifiedAt)))+'</span>':'')+
      H.link('Open Checklist','/brand/setup-status',{variant:'ghost'})+'</div>';
    if(config.readOnlyCustomer)return summary+'<p>Ask your brand administrator to configure or test customer sign-in.</p>';
    const guidance=!ready?'Complete Step 1 before saving customer credentials.':
      status==='Needs attention'?'Check the client type, credentials and callback URL, then test again.':
      status==='Verification required'?'Sign in with a Shopify customer account in the new tab to verify these credentials.':'';
    return controls(summary+(guidance?'<p class="in-config-status-warning">'+h(guidance)+'</p>':'')+
      (admin?'<a target="_blank" rel="noopener noreferrer" href="https://admin.shopify.com/store/'+admin+'">Open Shopify Admin ↗</a>':'')+
      (registered?callback('Registered magnet callback URL','registeredCallback',registered,'Add this exact URL to the allowed callbacks in Shopify.')+
        callback('JavaScript origin','javascriptOrigin',new URL(registered).origin,'For a public client, add this origin in Shopify.') :
      '<p class="in-config-status-warning">Set the public consumer site origin to enable sign-in from registered cards.</p>')+
      (legacy?callback('Older card callback URL','legacyCallback',legacy,'Add this callback if you also support older cards.'):'')+
      '<label class="field in-field"><span>Client type</span><select name="clientType"><option value="public">Public (PKCE)</option>'+
      '<option value="confidential"'+(confidential?' selected':'')+'>Confidential</option></select></label>'+
      '<div class="in-config-field">'+field('Customer Account Client ID','clientId',shop?.shopifyCustomerAccountClientId,
        'autocomplete="off" required placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"',true)+hint('Use the UUID from Customer Account API settings.')+'</div>'+
      '<div class="in-config-field" data-client-secret'+(confidential?'':' hidden')+'>'+field('Customer Account Client Secret','clientSecret','',
        'type="password" autocomplete="new-password"',true)+hint(shop?.hasShopifyCustomerAccountClientSecret?
        'Configured · leave blank to keep the secret for the same Client ID.':'Required for a confidential client.')+'</div>'+
      configActions(button('Save Customer Account credentials','shopify-save',{variant:'primary',attrs:ready?{}:{disabled:'disabled'}})+
        (ready&&registered&&shop.shopifyCustomerAccountClientId&&signIn?.revision?
          button(status==='Verified'?'Test again':'Test sign-in','shopify-test'):'')));
  }
  function segmentDirectoryStatus(directory){
    if(!directory)return '';
    const messages={
      pending:'Waiting for the first segment sync.',
      running:'Syncing segments.',
      retry:'Segment sync will retry automatically.',
      authorization:'Reconnect Klaviyo to resume segment sync.',
      shop_mismatch:'Verify that the Klaviyo account website matches your connected Shopify store.'
    };
    const count=Number.isInteger(directory.count)&&directory.count>=0?directory.count:null;
    const summary=directory.status==='ready'&&count!==null?count+' segment'+(count===1?'':'s')+' synced.':messages[directory.status];
    if(!summary)return '';
    const time=directory.syncedAt?new Date(directory.syncedAt):null;
    const last=time&&Number.isFinite(time.getTime())?' Last synced '+window.WorkspaceTime.formatDisplay(time)+'.':'';
    return '<p class="muted" data-klaviyo-directory role="status">'+h(summary+last)+'</p>';
  }
  function grantedScopes(klaviyo){
    const scopes=Array.isArray(klaviyo.scopes)?klaviyo.scopes:[];
    return '<div><strong>Granted permissions</strong>'+
      (scopes.length?'<p style="overflow-wrap:anywhere;line-height:1.8">'+scopes.map(scope=>'<code>'+h(scope)+'</code>').join(' · ')+'</p>':
      '<p class="muted">Permission details unavailable.</p>')+'</div>';
  }
  H.action('native-setting-klaviyo-sync',el=>work(el,async root=>{
    const config=settingsState.get(root);
    let {segmentDirectory}=await request('/api/klaviyo/segments/sync','POST',{});
    // A scheduled worker may have acquired the lease. Only read its progress.
    for(let attempt=0;root.isConnected&&settingsState.get(root)===config;attempt++){
      if(!segmentDirectory?.status)throw Error('Could not verify segment sync.');
      config.klaviyo.segmentDirectory=segmentDirectory;
      if(segmentDirectory.status!=='running'){
        root.innerHTML=klaviyoControls(config);
        if(segmentDirectory.status==='ready')H.toast('Klaviyo segments synced.');
        return;
      }
      const status=root.querySelector('[data-klaviyo-directory]');
      if(status)status.outerHTML=segmentDirectoryStatus(segmentDirectory);
      if(attempt===6){
        message(root,'Sync is still running. Reload this page later to check the result.');
        return;
      }
      await new Promise(resolve=>setTimeout(resolve,Math.min(1000*2**attempt,5000)));
      if(!root.isConnected||settingsState.get(root)!==config)return;
      segmentDirectory=(await request(providerConfig)).klaviyo?.segmentDirectory;
    }
  }));
  function klaviyoControls(config){
    const klaviyo=config.klaviyo;
    const connected=Boolean(klaviyo?.hasOAuthToken), available=klaviyo?.oauthAppConfigured===true;
    const reconnect=connected&&klaviyo.segmentDirectory?.status==='authorization';
    const authorization=reconnect?'<div class="in-config-status" role="status">'+H.badge('Needs attention')+'</div>':
      authorizationStatus(connected,klaviyo?.tokenExpired);
    const recover=reconnect&&available?button('Reconnect Klaviyo','klaviyo-connect',{variant:'primary'}):'';
    return controls(authorization+
      (connected?accountDetails('Account name',klaviyo.accountName,'Account email',klaviyo.maskedAccountEmail):'')+
      (connected?grantedScopes(klaviyo)+segmentDirectoryStatus(klaviyo.segmentDirectory):'')+
      (klaviyo?.needsReconnectForAccountProfile?'<p class="in-config-status in-config-status-warning">'+H.providerText('Account details are unavailable. Disconnect, then use Connect Klaviyo to authorize again and load account name and email.')+'</p>':'')+
      (!available&&!connected?'<p class="muted">'+H.providerText('The Klaviyo OAuth app is unavailable. Ask your administrator to configure it.')+'</p>':'')+
      configActions(recover+(connected&&!reconnect&&config.allowSegmentSync?
        button('Sync now','klaviyo-sync',{variant:'primary'}):'')+connectionAction('klaviyo',connected,available)),
      oauthNotice('klaviyo'),H.ctx.query.get('klaviyo_oauth')!=='success');
  }
  const rewardsField=settings=>field('Customer rewards page','redemptionUrl',settings.redemptionUrl||'',
    'type="url" placeholder="https://store.example/rewards"',true);
  const notifyTokiChange=()=>window.notifyBrandTabs?.({tokiSettings:window.brandAccount?.customer?.id});
  function updateRewardsField(root,settings){
    const input=root.querySelector('[name=redemptionUrl]');
    const edited=input.value!==input.defaultValue;
    input.defaultValue=settings.redemptionUrl||'';
    if(!edited)input.value=input.defaultValue;
    updateTokiGuide(root);
    message(root,edited?'Toki settings changed in another tab. Your edits are still here.':'Rewards page updated.');
  }
  function updateTokiGuide(root,completed){
    const slot=root.closest('.in-settings-detail')?.querySelector('[data-toki-guide]');
    if(!slot)return;
    const savedUrl=root.querySelector('[name=redemptionUrl]')?.defaultValue.trim();
    if(completed==='sync'){
      slot.innerHTML=H.guide('Review the membership levels and benefits imported from Toki.',H.link('Review levels','/brand/resources/membership'),'success');
    }else if(!savedUrl){
      const prompt=completed==='connected'
        ? 'We couldn’t verify a public rewards page. Enter the link manually so customers can redeem points in Quikr.'
        : 'Add the page where members redeem points. Quikr will use the same link.';
      slot.innerHTML=H.guide(prompt,button('Set rewards page','focus-rewards'));
    }else{
      slot.innerHTML=H.guide(savedUrl,H.link('Open Quikr','/brand/resources/quikr'),'success','Rewards page linked in Quikr');
    }
  }
  H.action('native-setting-focus-rewards',el=>el.closest('.in-settings-detail').querySelector('[name=redemptionUrl]')?.focus());
  window.addEventListener('toki-settings-change',async()=>{
    const root=document.querySelector('[data-native-setting="toki"]');
    if(!root?.querySelector('[data-do="native-setting-toki-url"]'))return;
    try{
      const settings=await request(tokiRewardsApi);
      if(!root.isConnected)return;
      if(settings.connected && settings.shop===settingsState.get(root)?.shop)updateRewardsField(root,settings);
      else await startEditors([root]);
    }catch{if(root.isConnected)message(root,H.loadError('Toki settings'),true);}
  });
  H.readTokiRewards=async()=>{
    const settings=await request(tokiRewardsApi);
    if(typeof settings.connected!=='boolean')throw new Error(H.loadError('Toki settings'));
    return settings;
  };
  H.saveTokiRewards=async redemptionUrl=>{
    const result=await request('/api/toki/settings','POST',{redemptionUrl});
    notifyTokiChange();
    return result.redemptionUrl||'';
  };
  function showTokiReturn(root,settings,confirmed){
    const slot=root.closest('.in-settings-detail')?.querySelector('[data-toki-return]');
    if(!slot)return false;
    slot.hidden=!confirmed;
    slot.innerHTML=confirmed?H.tokiCouponHistory('Toki connected',true):'';
    if(!confirmed)return false;
    const title=slot.querySelector('strong');
    // Keep the history links usable even if the membership directory is unavailable.
    request('/api/admin/integration-status?view=membership&channel=dtc').then(({providers,membershipLevels})=>{
      if(!title?.isConnected||providers?.toki?.status!=='connected'||providers.shopify?.status!=='connected'||
        !settings.shop||providers.shopify.shop?.toLowerCase()!==settings.shop.toLowerCase()||!Array.isArray(membershipLevels))return;
      const count=membershipLevels.length;
      title.textContent='Toki connected · '+count+(count===1?' membership level synced':' membership levels synced');
    }).catch(()=>{});
    return true;
  }
  function showToki(root,connected,settings){
    settingsState.set(root,settings);
    const legacy=!settings.usesOAuth?'<details'+(connected?' open':'')+'><summary>Existing merchant key</summary>'+
      field(connected?'Replacement Toki API key':'Toki API key','apiKey','','type="password" autocomplete="new-password"',true)+
      button(connected?'Update key':'Activate Toki points','toki-connect')+(connected?button('Check saved key','toki-check'):'')+'</details>':'';
    const returned=H.ctx.query.get('toki_oauth');
    if(connected && returned==='success')notifyTokiChange();
    const confirmed=showTokiReturn(root,settings,connected&&returned==='success');
    const outcome=returned==='success'?(connected?'success':'incomplete'):returned||settings.authorizationResult;
    const store=/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(settings.shop||'')?settings.shop:null;
    const setup=store?'<a class="btn secondary" href="https://'+h(store)+'/admin/apps/toki-loyalty-rewards" target="_blank" rel="noopener noreferrer">Open Toki in Shopify</a>'
      :H.link('Connect Shopify','/brand/settings/integrations/shopify',{provider:'shopify'});
    root.innerHTML=controls((store?'<p>Connected Shopify store: <strong>'+h(store)+'</strong></p>':'')+
      (connected&&!confirmed?H.tokiCouponHistory('Previous Shopify coupons')+
        H.link('View membership levels','/brand/resources/membership'):'')+setup+
      field('OAuth callback URL','callbackUrl',settings.callbackUrl,'readonly')+
      field('Client ID','clientId','','autocomplete="off"',true)+
      field('Client Secret','clientSecret','','type="password" autocomplete="new-password" aria-describedby="toki-secret-note"',true)+
      '<p id="toki-secret-note" class="muted">Use the secret saved for this integration. Regenerating it immediately invalidates the previous secret. Check with the integration owner first.</p>'+
      (connected||settings.needsReconnect?rewardsField(settings):'')+
      '<div class="in-form-actions">'+button(connected||settings.needsReconnect?'Reconnect Toki':'Connect Toki','toki-oauth',{variant:'primary',attrs:{disabled:!store}})+
      (connected?button('Save rewards page','toki-url')+button('Sync membership levels','toki-sync'):'')+
      (connected||settings.needsReconnect||settings.storeChanged?button('Disconnect Toki','disconnect',{variant:'danger',attrs:{'data-provider':'toki'}}):'')+'</div>'+legacy,
      oauthNotice('toki',outcome)||(settings.storeChanged?'This loyalty program belongs to a different connected Shopify store.':settings.needsReconnect?'Reconnect Toki to resume membership updates and points.':settings.oauthAvailable===false?'OAuth setup will be available after the database update.':
        (connected?'Toki connected.':'Connecting selects Toki as the points provider for this brand.')),Boolean(outcome&&outcome!=='success'));
    if(connected&&!settings.needsReconnect&&!settings.storeChanged&&settings.oauthAvailable!==false&&(!outcome||outcome==='success')){
      root.closest('.in-settings-detail')?.querySelector('[data-toki-return]')?.insertAdjacentHTML('beforebegin','<div data-toki-guide></div>');
      updateTokiGuide(root,outcome==='success'?'connected':'');
    }
    if(settings.oauthAvailable===false)for(const control of root.querySelectorAll('[data-do="native-setting-toki-oauth"],[data-do="native-setting-toki-url"],[data-do="native-setting-toki-sync"]'))control.disabled=true;
  }
  function showTokiConnection(root,connected,canWrite,settings={}){
    const card=root.closest('[data-toki-connection-card]');
    card.querySelector('[data-integration-status]').innerHTML=H.badge(
      settings.needsReconnect?'Reconnect to continue':connected===undefined?'Unknown':connected?'Connected':'Not connected');
    H.showSyncTime(card,settings.syncedAt);
    root.closest('.in-settings-detail')?.querySelector('[data-toki-guide]')?.remove();
    if(canWrite)showToki(root,connected,settings);
    else root.innerHTML='<p>Configuration is read only for this account.</p>';
  }
  function sellerRow(account,index){
    const saved=account.id&&account.status==='active';
    return '<fieldset class="amz-account stack" data-selling-account data-account-id="'+h(account.id||'')+'"><legend>Selling account '+index+'</legend>'+
      (saved?'<div class="amz-connection" data-sp-api-connection><span role="status">Checking connection…</span></div>':'')+
      '<div class="amz-fields">'+field('Label','label',account.label,'required')+field('Seller ID','sellerId',account.sellerId,'required')+
      field('Marketplace code','marketplaceCode',account.marketplaceCode,'required')+
      field('Marketplace domain','marketplaceDomain',account.marketplaceDomain,'required')+field('Marketplace ID','marketplaceId',account.marketplaceId)+
      field('Storefront URL','storefrontUrl',account.storefrontUrl,'type="url" required')+'</div>'+
      check('Account active','active',account.status==='active')+
      (!account.id?button('Remove unsaved account','amazon-remove'):'')+'</fieldset>';
  }
  const sandbox=()=>H.amazonEnvironment?.active()?H.amazonEnvironment:null;
  function showAmazon(root,data){
    const settings=data.settings;
    const accounts=data.sellingAccounts||[];
    const mapped=accounts.map(account=>({id:account.id,label:account.label,marketplaceCode:account.marketplace_code,
      marketplaceDomain:account.marketplace_domain,marketplaceId:account.marketplace_id,sellerId:account.seller_id,
      storefrontUrl:account.storefront_url,status:account.status}));
    const disconnect=H.ctx.query.get('disconnect')==='1'?
      '<p>Turn off Account active for the selling accounts you want to disconnect, then save.</p>':'';
    root.innerHTML=controls(disconnect+
      '<div class="stack" data-selling-accounts>'+ (mapped.length?mapped:[defaultSeller]).map((account,index)=>sellerRow(account,index+1)).join('')+'</div>'+
      '<div class="amz-fields amz-brand">'+field('Brand display name','brandDisplayName',data.brandName||H.savedBrandName(),'readonly')+
      field('Brand logo URL','brandLogoUrl',settings?.brand_logo_url,'type="url" required')+
      '<label class="field in-field"><span>Upload brand logo</span><input type="file" accept="image/png,image/jpeg,image/webp" data-change="native-setting-amazon-logo"></label></div>'+
      (sandbox()?'':H.link('Edit brand name in Brand identity','/brand/settings/identity'))+
      '<div class="in-provider-buttons">'+check('Amazon Attribution ready','attributionReady',settings?.attribution_ready)+check('Brand referral bonus ready','brbReady',settings?.brb_ready)+'</div>'+
      '<div class="in-provider-buttons">'+button('Add selling account','amazon-add')+button('Save Amazon setup','amazon-save')+'</div>');
    if(sandbox())sandbox().refreshStatus();
    else if(mapped.some(account=>account.status==='active'))void readAmazonConnections(root);
  }

  function connectionMarkup(account){
    const badge=sandbox()?.badge||'';
    if(!account?.eligible)return badge+'<span class="muted">'+(sandbox()?'Use the sample seller and US marketplace to connect.':'Save a supported Amazon marketplace and matching Marketplace ID to connect.')+'</span>';
    const status=account.connected?(sandbox()?'Connected':'SP-API credentials saved'):'Not connected';
    const count=account.count;
    const label=count+' active product'+(count===1?'':'s');
    const total=Number.isInteger(count)?'<span>'+label+'</span>':'';
    const time=account.syncedAt?'<small class="muted">Last sync '+h(window.WorkspaceTime.formatDisplay(new Date(account.syncedAt)))+'</small>':'';
    const actions=account.connected?
      H.actionMenu('Selling account',button('Replace SP-API credentials','amazon-connect'),
        sandbox()?.source==='official'?H.button('Disconnect','sb-disconnect'):''):
      button('Connect Amazon','amazon-connect',{variant:'primary',provider:'amazon'});
    return '<div class="amz-status"><span role="status">'+H.badge(status,account.connected?'success':'neutral')+'</span>'+badge+total+time+'</div>'+
      '<div class="in-provider-buttons">'+actions+'</div>';
  }
  H.refreshSandboxConnections=readAmazonConnections;
  async function readAmazonConnections(root){
    const areas=[...root.querySelectorAll('[data-sp-api-connection]')];
    try {
      const data=sandbox()?.connections()||await request(amazonSources);
      if(!root.isConnected)return;
      amazonAccounts.set(root,new Map(data.accounts.map(account=>[account.id,account])));
      for(const row of root.querySelectorAll('[data-selling-account]')){
        const area=row.querySelector('[data-sp-api-connection]');
        const account=amazonAccounts.get(root).get(row.dataset.accountId);
        if(!area)continue;
        const focused=area.contains(document.activeElement);
        area.innerHTML=connectionMarkup(account);
        if(focused)(area.querySelector('button')||row.querySelector('input')).focus();
      }
    }catch{
      if(root.isConnected)for(const area of areas){
        const focused=area.contains(document.activeElement);
        area.innerHTML='<p class="res-error" role="alert">'+H.loadError('SP-API status')+'</p>'+button('Retry SP-API status','amazon-status-retry');
        if(focused)area.querySelector('button').focus();
      }
    }
  }

  async function readTokiConnection(root){
    // A successful redirect can arrive before the settings read reflects the new grant.
    const delays=H.ctx.query.get('toki_oauth')==='success'?[0,150,350,700,1400]:[0];
    for(const [index,delay] of delays.entries()){
      if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
      if(!root.isConnected)return;
      const last=index===delays.length-1;
      const data=await request('/api/toki/settings').catch(error=>{
        if(last||(error.status&&error.status<500))throw error;
        return null;
      });
      if(!root.isConnected)return;
      if(last||data?.connected===true||data?.storeChanged){
        if(typeof data?.connected!=='boolean')throw new Error(H.loadError('the Toki connection'));
        showTokiConnection(root,data.connected,true,data);
        return;
      }
      if(index===0)root.innerHTML='<p role="status">Confirming your Toki connection…</p>';
    }
  }

  async function startEditors(roots){
    const provider=roots[0].dataset.nativeSetting;
    if(provider==='amazon'&&sandbox()&&window.brandAccount?.access?.canWriteConfig){
      showAmazon(roots[0],sandbox().setup());
      return;
    }
    const domainsRead=provider==='shopify'&&H.channel()==='dtc'?
      request(storeDomainsApi).catch(()=>null):null;
    const account=await H.readWorkspaceAccount().catch(()=>null);
    try {
      if(provider==='toki'){
        const root=roots[0];
        if(!root.isConnected)return;
        if(!account){root.innerHTML=H.settingsSignIn();return;}
        if(!account.access?.canWriteConfig){
          const data=await request(tokiStatusApi);
          const status=data.providers?.toki?.status;
          const connected=status==='connected'?true:status==='disconnected'?false:undefined;
          if(root.isConnected)showTokiConnection(root,connected,false,{needsReconnect:status==='refresh_required',syncedAt:data.providers?.toki?.syncedAt});
          return;
        }
        await readTokiConnection(root);
        return;
      }
      if(!account?.access?.canWriteConfig){
        for(const root of roots)if(root.isConnected){
          const domains=domainsRead&&root.dataset.nativeSetting==='shopify'?storeDomainsGroup():'';
          root.innerHTML=account?'<p>Configuration is read only for this account.</p>'+domains:H.settingsSignIn();
          H.readConfigStatusFallback?.(root,{fullShopify:Boolean(account)&&root.dataset.nativeSetting==='shopify'});
          showStoreDomains(root,domainsRead);
        }
        return;
      }
      if(provider==='amazon'){
        const data=await request(amazonApi);
        if(roots[0].isConnected)showAmazon(roots[0],data);
      }else{
        const data=await request(providerConfig);
        data.allowSegmentSync=account.access.role==='Admin';
        for(const root of roots)if(root.isConnected){
          data.readOnlyCustomer=account.access.role==='Member';
          settingsState.set(root,data);
          root.innerHTML=({shopify:shopifyControls,customer:customerControls,klaviyo:klaviyoControls})[root.dataset.nativeSetting](data);
          if(root.dataset.nativeSetting==='shopify')void H.showShopifyQuikr(root);
          if(root.dataset.nativeSetting==='shopify'&&root.querySelector('[data-integration-sync]'))H.showProductSync(root);
          if(root.dataset.nativeSetting==='customer'&&H.ctx.query.get('section')==='customer-account'){
            const section=root.closest('section');
            section.tabIndex=-1;
            section.focus({preventScroll:true});
            section.scrollIntoView({block:'start'});
          }
          showStoreDomains(root,domainsRead);
        }
      }
    } catch(error){
      for(const root of roots)if(root.isConnected){
        const status=root.closest('[data-toki-connection-card]')?.querySelector('[data-integration-status]');
        if(status){
          status.innerHTML=H.badge('Unknown');
          root.closest('.in-settings-detail')?.querySelector('[data-toki-guide]')?.remove();
        }
        root.setAttribute('data-settings-read-failed','');
        const object={amazon:'Amazon settings',shopify:'Shopify settings',customer:'Shopify customer settings',klaviyo:'Klaviyo settings',toki:'the Toki connection'}[root.dataset.nativeSetting];
        root.innerHTML='<p class="res-error" role="alert">'+h(error.status===401?error.message:H.loadError(object))+'</p>'+
          (error.status===401?H.settingsSignIn():button('Try again','read-retry'));
      }
    }
  }
  H.afterRender(()=>{
    const roots=[...document.querySelectorAll('[data-native-setting]')];
    if(roots.length)startEditors(roots);
  });
  H.action('native-setting-read-retry',async el=>{
    const roots=[...document.querySelectorAll('[data-native-setting][data-settings-read-failed]')];
    if(el.disabled||!roots.length)return;
    const origin=el.closest('[data-native-setting]');
    for(const root of roots){
      root.removeAttribute('data-settings-read-failed');
      const retry=root.querySelector('button');
      if(retry){retry.disabled=true;retry.setAttribute('aria-busy','true');}
    }
    await startEditors(roots);
    if(origin.isConnected&&(document.activeElement===document.body||document.activeElement===el)){
      origin.querySelector('input:not([readonly]), button:not(:disabled), a')?.focus();
    }
  });

  const value=(root,name)=>root.querySelector('[name="'+name+'"]')?.value.trim()||'';
  const checked=(root,name)=>Boolean(root.querySelector('[name="'+name+'"]')?.checked);
  const signInApi=cfg+'/customer-sign-in';
  function changed(root){
    const shop=settingsState.get(root)?.shopify;
    return value(root,'clientId')!==(shop?.shopifyCustomerAccountClientId||'')||
      value(root,'clientType')!==shop?.customerSignIn?.clientType||Boolean(value(root,'clientSecret'));
  }
  document.addEventListener('input',event=>{
    const root=event.target.closest('[data-native-setting="customer"]');
    if(!root)return;
    if(event.target.name==='clientType'){
      const hidden=event.target.value==='public';
      root.querySelector('[data-client-secret]').hidden=hidden;
      if(hidden)root.querySelector('[name=clientSecret]').value='';
    }
    const test=root.querySelector('[data-do="native-setting-shopify-test"]');
    if(test)test.disabled=changed(root);
  });
  async function reloadSignIn(root,previous,keepDraft=false){
    const saved=await request(providerConfig);
    if(!root.isConnected||settingsState.get(root)!==previous||(keepDraft&&changed(root)))return;
    settingsState.set(root,saved);
    root.innerHTML=customerControls(saved);
  }
  async function work(button,fn,root=button.closest('[data-native-setting]')){
    if(!root||button.disabled||root.getAttribute('aria-busy')==='true')return;
    root.setAttribute('aria-busy','true');
    button.disabled=true;
    button.setAttribute('aria-busy','true');
    message(root);
    try { await fn(root); }
    catch(error){if(root.isConnected){
      if(error.field)showFieldError(root.querySelector('[name="'+error.field+'"]'),error.message);
      else message(root,error.message,true);
    }}
    finally{if(root.isConnected){root.removeAttribute('aria-busy');button.disabled=false;button.removeAttribute('aria-busy');}}
  }
  function authorize(provider,destination,mode){
    const target=new URL(destination);
    const allowed=provider==='klaviyo' ? target.hostname==='www.klaviyo.com'&&target.pathname==='/oauth/authorize' :
      mode==='choose_shop' ? (target.hostname==='apps.shopify.com'&&/^\/[a-z0-9-]+\/?$/.test(target.pathname)) ||
        (target.href==='https://admin.shopify.com/'||(target.hostname==='admin.shopify.com'&&target.pathname==='/oauth/install_custom_app')) :
        /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(target.hostname)&&target.pathname==='/admin/oauth/authorize';
    if(target.protocol!=='https:'||!allowed||target.port||target.username||target.password)throw new Error('The provider authorization URL was invalid.');
    location.assign(target.href);
  }
  async function startProviderAuthorization(provider,returnTo){
    const data=await request('/api/'+provider+'/oauth/start','POST',{returnTo});
    authorize(provider,data.authorizeUrl,data.mode);
  }
  H.startKlaviyoCampaignAuthorization=()=>startProviderAuthorization('klaviyo','/brand/settings/integrations/klaviyo');
  H.startShopifyCouponReconnect=()=>startProviderAuthorization('shopify','/brand/resources/rewards/import/shopify');
  H.action('integration-oauth-start',el=>work(el,async()=>{
    const account=await H.readWorkspaceAccount();
    if(!account?.access?.canWriteConfig)throw new Error('A workspace administrator is required to connect this provider.');
    await startProviderAuthorization(el.dataset.provider,el.dataset.returnTo);
  },el.closest('[data-provider-card]')));
  H.action('native-setting-shopify-connect',el=>work(el,async()=>{
    shopifyDisconnect=undefined;
    const couponImport=H.ctx.query.get('from')==='coupon-import'?
      '/brand/resources/rewards/import/shopify?connect=1':null;
    await startProviderAuthorization('shopify',H.setup?.shopifyReturn()||couponImport||currentUrl());
  }));
  H.action('native-setting-copy-callback',el=>work(el,async root=>{
    const input=root.querySelector('[name="'+el.dataset.field+'"]');
    try { await navigator.clipboard.writeText(input.value); message(root,el.dataset.field==='javascriptOrigin'?'Origin copied.':'Callback copied.'); }
    catch { input.focus();input.select();message(root,'Callback selected. Use your device’s copy command.'); }
  }));
  H.action('native-setting-shopify-save',el=>work(el,async root=>{
    const clientId=value(root,'clientId'),clientType=value(root,'clientType');
    const clientSecret=value(root,'clientSecret');
    const config=settingsState.get(root),shop=config.shopify;
    if(!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(clientId))
      throw fieldValidation('clientId','Enter the UUID from Shopify Customer Account API settings.');
    if(clientType==='confidential'&&!clientSecret&&(!shop?.hasShopifyCustomerAccountClientSecret||shop.shopifyCustomerAccountClientId!==clientId))
      throw fieldValidation('clientSecret','Enter the secret for this confidential client.');
    if(!shop?.customerSignIn?.revision)throw new Error('Refresh Shopify settings before saving.');
    await request(signInApi,'PUT',{clientType,clientId,...(clientSecret?{clientSecret}:{}),
      shopDomain:shop.shopDomain,revision:shop.customerSignIn.revision});
    await reloadSignIn(root,config);
    message(root,'Customer Account credentials saved.');
  }));
  H.action('native-setting-shopify-test',el=>work(el,async root=>{
    const config=settingsState.get(root),shop=config.shopify;
    if(changed(root))throw new Error('Save your changes before testing.');
    const tab=window.open('about:blank','_blank');
    if(!tab)throw new Error('Allow pop-ups to test sign-in.');
    tab.opener=null;
    try{
      const data=await request(signInApi,'POST',{shopDomain:shop.shopDomain,revision:shop.customerSignIn.revision});
      const url=new URL(data.url);
      if(url.origin!==new URL(config.consumerCustomerCallbackUrl).origin||url.protocol!=='https:'||url.username||url.password||
        !/^\/api\/consumer\/cards\/QTEST-[A-F0-9-]{36}\/connect$/.test(url.pathname)||!/^[A-Za-z0-9_-]{43}$/.test(url.searchParams.get('setup')))
        throw new Error('Invalid test URL.');
      tab.location.replace(url.href);
    }catch(error){tab.close();throw error;}
    message(root,'Finish signing in in the new tab, then return here to see the result.');
    const end=Date.now()+600000;
    let left=!document.hasFocus();
    const refresh=async()=>{
      if(!root.isConnected||settingsState.get(root)!==config||Date.now()>end||changed(root)){
        clearInterval(timer);
        return;
      }
      if(!document.hasFocus())left=true;
      if(!tab.closed&&(!left||!document.hasFocus()))return;
      clearInterval(timer);
      try{await reloadSignIn(root,config,true);}
      catch{message(root,'Could not refresh the result. Reload the settings to check.',true);}
    };
    const timer=setInterval(refresh,500);
  }));
  H.action('native-setting-klaviyo-connect',el=>work(el,async()=>{
    await startProviderAuthorization('klaviyo',currentUrl());
  }));
  H.action('native-setting-toki-oauth',el=>work(el,async root=>{
    const clientId=root.querySelector('[name=clientId]').value.trim();
    const secretInput=root.querySelector('[name=clientSecret]');
    if(!clientId)throw fieldValidation('clientId','Enter the Client ID from your Toki integration.');
    if(!secretInput.value.trim())throw fieldValidation('clientSecret','Enter the Client Secret from your Toki integration.');
    const result=await request('/api/toki/oauth/start','POST',{clientId,clientSecret:secretInput.value,redemptionUrl:root.querySelector('[name=redemptionUrl]')?.value.trim()??''});
    secretInput.value='';
    location.assign(result.authorizeUrl);
  }));
  H.action('native-setting-toki-url',el=>work(el,async root=>{
    const input=root.querySelector('[name=redemptionUrl]');
    input.readOnly=true;
    try{
      input.value=input.defaultValue=await H.saveTokiRewards(input.value.trim());
      updateTokiGuide(root,'link');
      message(root,'Rewards page saved.');
      if(input.value)await H.setup?.complete('loyalty');
    }finally{input.readOnly=false;}
  }));
  H.action('native-setting-toki-sync',el=>work(el,async root=>{
    const result=await request('/api/toki/settings','POST',{action:'sync-memberships'});
    if(root.isConnected){
      if(result.syncedAt)H.showSyncTime(root.closest('[data-toki-connection-card]'),result.syncedAt);
      message(root,'Membership levels synced: '+result.count+'.');
      updateTokiGuide(root,result.count>0?'sync':'');
    }
  }));
  H.action('native-setting-toki-check',el=>work(el,async root=>{
    const data=await request(tokiApi,'POST',{action:'check-toki'});
    if(root.isConnected)message(root,({
      available:data.walletPublished===false
        ? 'Toki verified this shop and its rewards. Publish the store’s Wallet before customers redeem.'
        : 'Toki verified this shop and found '+data.rewardCount+' redemption options.',
      catalog_denied:'The saved key can reach Toki REST. Ask Toki to enable Manage API read access for this shop.',
      shop_mismatch:'The saved key did not resolve to the connected Shopify store.',
      key_missing:'The saved key is missing. Enter the active API key from Toki Integrations.',
      key_rejected:'Toki rejected the saved key. Copy the active key from Toki Integrations and update it here.',
      unavailable:'Toki did not confirm access. Check provider availability and try the connection check again.'
    })[data.health],data.health!=='available');
  }));
  H.action('native-setting-toki-connect',el=>work(el,async root=>{
    const apiKey=value(root,'apiKey');
    if(!apiKey)throw fieldValidation('apiKey','Enter a Toki API key.');
    const setup=H.setup?.capture('loyalty');
    const data=await request(tokiApi,'POST',{action:'connect-toki',apiKey});
    if(!data.toki?.connected)throw new Error(data.toki?.error||'Toki did not accept this API key.');
    notifyTokiChange();
    H.setTokiBinding(true);
    H.invalidateCouponCatalog?.();
    if(!root.isConnected)return;
    root.querySelector('[name="apiKey"]').value='';
    const settings=await request('/api/toki/settings');
    if(settings.redemptionUrl&&await H.setup?.complete('loyalty',undefined,setup))return;
    if(!root.isConnected)return;
    showTokiConnection(root,settings.connected,true,settings);
    if(!settings.connected)return;
    updateTokiGuide(root,'connected');
    const guide=root.closest('.in-settings-detail')?.querySelector('[data-toki-guide]');
    guide?.scrollIntoView({block:'center',behavior:'instant'});
    guide?.querySelector('button, a')?.focus({preventScroll:true});
    H.toast(data.walletPublished===false?'Toki connected. Publish your store’s Wallet to enable redemption.':'Toki connected and redemption options synced.');
  }));
  H.action('native-setting-disconnect',async el=>{
    const provider=el.dataset.provider;
    if(!Object.hasOwn(disconnectNames,provider))return;
    const name=disconnectNames[provider];
    const account=await H.readWorkspaceAccount().catch(()=>null);
    if(!el.isConnected)return;
    if(!account?.access?.canWriteConfig){
      H.dialog('Disconnect '+name,account?'<p>Configuration is read only for this account.</p>':H.settingsSignIn());
      return;
    }
    const notice=provider==='toki'
      ? 'Customers will return to Hommio points and Shopify coupons. Membership will be hidden. Toki points stay in Toki. Existing coupons keep their original terms.'
      : provider==='shopify'
        ? 'Sync will stop and another workspace can connect this store. Your products, coupons, campaigns, orders and cards will stay in this workspace.'
        : provider==='klaviyo'&&H.campaignGate?await H.campaignGate.disconnectNotice()
        : 'Disconnect this provider from this Brand Hub workspace?';
    if(!el.isConnected)return;
    H.dialog('Disconnect '+name,controls('<p>'+notice+'</p>'),
      button('Cancel','close')+button('Disconnect '+name,'confirm-disconnect',{variant:'danger',attrs:{'data-provider':provider}}));
  });
  H.action('native-setting-refresh-domains',el=>work(el,async root=>{
    const group=el.closest('[data-store-domains]');
    group.domainRevision=Symbol();
    const result=await request('/api/admin/storefront','POST',{action:'reverify'});
    if(!group.isConnected)return;
    await showStoreDomains(root,Promise.resolve(result));
    if(group.isConnected)message(root,'Store domains refreshed.');
  }));
  H.action('native-setting-close',()=>H.close());
  H.action('native-setting-confirm-disconnect',el=>{
    const provider=el.dataset.provider;
    if(!Object.hasOwn(disconnectNames,provider))return;
    const root=el.closest('dialog');
    work(el,async()=>{
      if(provider==='toki'){
        const result=await request(tokiApi,'POST',{action:'disconnect-toki'});
        if(result.toki?.connected!==false)throw new Error('Could not disconnect Toki. Try again.');
        H.setTokiBinding(false);
        H.invalidateCouponCatalog?.();
      }
      else {
        const result=await request('/api/'+provider+'/oauth/disconnect','POST');
        if(provider==='shopify'){
          const editor=document.querySelector('[data-native-setting="shopify"]');
          const shop=result.shopify||settingsState.get(editor)?.shopify;
          shopifyDisconnect={shop:shop?.shopDomain||'',customer:Boolean(shop?.shopifyCustomerAccountClientId||shop?.hasShopifyCustomerAccountClientSecret)};
        }
      }
      if(provider==='toki'||provider==='shopify')notifyTokiChange();
      H.close();H.render();H.toast('Provider disconnected from Brand Hub.');
    },root);
  });
  H.action('native-setting-amazon-add',el=>{
    const accounts=el.closest('[data-native-setting]').querySelector('[data-selling-accounts]');
    accounts.insertAdjacentHTML('beforeend',sellerRow(defaultSeller,accounts.children.length+1));
  });
  H.action('native-setting-amazon-remove',el=>{
    const row=el.closest('[data-selling-account]'),list=row.parentElement;
    if(list.children.length===1)return;
    row.remove();
    [...list.children].forEach((child,index)=>{child.querySelector('legend').textContent='Selling account '+(index+1);});
  });
  H.action('native-setting-amazon-status-retry',el=>{
    const root=el.closest('[data-native-setting]');
    for(const retry of root.querySelectorAll('[data-do="native-setting-amazon-status-retry"]')){
      retry.disabled=true;retry.setAttribute('aria-busy','true');
    }
    return readAmazonConnections(root);
  });
  document.getElementById('overlay')?.addEventListener('close',event=>{
    if(!event.currentTarget.open)event.currentTarget.querySelector('[data-sp-api-form]')?.remove();
  });
  H.action('native-setting-amazon-connect',el=>{
    const root=el.closest('[data-native-setting]');
    const account=amazonAccounts.get(root)?.get(el.closest('[data-selling-account]').dataset.accountId);
    if(!account?.eligible)return;
    const password='type="password" autocomplete="new-password" required';
    const seed=sandbox()?.credentials||{};
    const note=!sandbox()?'':sandbox().source==='official'?
      '<p>Use only Amazon sandbox credentials. Stored in server memory for up to one hour.</p>':
      '<p>Use the prefilled demo credentials. Verification runs locally.</p>';
    H.drawer('Amazon SP-API authorization', '<div class="res-form" data-sp-api-form data-account-id="'+h(account.id)+'">'+controls(
      '<p>'+(sandbox()?.badge||'')+' '+h(account.label)+' · '+h(account.marketplace)+' · '+h(account.sellerId)+'</p>'+
      note+field('Amazon catalog brand','brand',seed.brand||value(root,'brandDisplayName'),'required')+
      field('LWA Client ID','clientId',seed.clientId,'autocomplete="off" required')+
      field('LWA Client Secret','clientSecret',seed.clientSecret,password)+field('LWA Refresh Token','refreshToken',seed.refreshToken,password))+'</div>',
      H.button('Cancel','shell-close')+button('Verify and save','amazon-credentials-save',{variant:'primary'}));
  });
  H.action('native-setting-amazon-credentials-save',el=>work(el,async form=>{
    const invalid=[...form.querySelectorAll('input')].find(input=>!input.checkValidity());
    if(invalid){invalid.reportValidity();return;}
    const credentials={accountId:form.dataset.accountId,brand:value(form,'brand'),clientId:value(form,'clientId'),
      clientSecret:value(form,'clientSecret'),refreshToken:value(form,'refreshToken')};
    const root=document.querySelector('[data-native-setting="amazon"]');
    const setup=sandbox()?null:H.setup?.capture('shopify');
    message(form,'Verifying seller and marketplace…');
    if(sandbox())await sandbox().authorize(credentials);
    else await request(amazonCatalog,'POST',{action:'amazon-connect',...credentials});
    if(form.closest('dialog')?.open){form.remove();H.close();}
    if(root?.isConnected)await readAmazonConnections(root);
    if(setup&&root?.isConnected)await H.setup?.complete('shopify',undefined,setup);
  },document.querySelector('[data-sp-api-form]')));
  H.action('native-setting-amazon-save',el=>work(el,async root=>{
    const invalid=[...root.querySelectorAll('input')].find(input=>!input.checkValidity());
    if(invalid){invalid.reportValidity();return;}
    const sellingAccounts=[...root.querySelectorAll('[data-selling-account]')].map(row=>({
      ...(row.dataset.accountId?{id:row.dataset.accountId}:{}),label:value(row,'label'),marketplaceCode:value(row,'marketplaceCode'),
      marketplaceDomain:value(row,'marketplaceDomain'),marketplaceId:value(row,'marketplaceId'),sellerId:value(row,'sellerId'),
      storefrontUrl:value(row,'storefrontUrl'),status:checked(row,'active')?'active':'inactive'
    }));
    const payload={brandLogoUrl:value(root,'brandLogoUrl'),
      attributionReady:checked(root,'attributionReady'),brbReady:checked(root,'brbReady'),sellingAccounts};
    if(sandbox())sandbox().saveSetup(payload);
    else await request(amazonApi,'PUT',payload);
    if(root.isConnected){H.render();H.toast('Amazon setup saved.');}
  }));
  H.action('native-setting-amazon-logo',el=>work(el,async root=>{
    const file=el.files?.[0];
    if(!file)return;
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>800*1024)throw new Error('Choose a PNG, JPEG or WebP file under 800 KB.');
    const image=await new Promise((resolve,reject)=>{
      const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('Could not read the logo file.'));reader.readAsDataURL(file);
    });
    const data=sandbox()?{url:image}:await request('/api/upload-image','POST',{image,folder:'brand-logos'});
    if(root.isConnected){root.querySelector('[name="brandLogoUrl"]').value=data.url;message(root,'Logo uploaded. Save Amazon setup to use it.');}
  }));
})();
