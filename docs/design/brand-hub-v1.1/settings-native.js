(function () {
  'use strict';
  const H=window.Hub, h=H.h;
  const cfg='/api/brand-config';
  const providerConfig=cfg+'?view=brand-hub-integrations';
  const amazonApi='/api/reorder/amazon-setup';
  const amazonSources='/api/admin/products?view=amazon-sources&channel=amazon';
  const amazonCatalog='/api/admin/products?view=catalog&channel=amazon';
  const tokiApi='/api/admin/connections';
  const disconnectNames={shopify:'Shopify',klaviyo:'Klaviyo',toki:'Toki'};
  const defaultSeller={label:'',marketplaceCode:'US',marketplaceDomain:'amazon.com',marketplaceId:'ATVPDKIKX0DER',sellerId:'',storefrontUrl:'',status:'active'};
  const settingsState=new WeakMap();
  const amazonAccounts=new WeakMap();
  let shopifyDisconnect;
  const hosted=()=>new URL(document.baseURI).pathname==='/brand-ui-assets/';
  const field=(label,name,value='',attrs='')=>'<label class="field in-field"><span>'+h(label)+'</span><input name="'+name+'" value="'+h(value??'')+'" '+attrs+'></label>';
  const check=(label,name,value)=>'<label><input type="checkbox" name="'+name+'"'+(value?' checked':'')+'> '+h(label)+'</label>';
  const button=(label,name,options={})=>H.button(label,'native-setting-'+name,options);
  const message=(root,value)=>{ const target=root.querySelector('[data-setting-message]'); if(target)target.textContent=value; };
  const controls=(markup,notice='')=>markup+'<p class="muted" role="status" data-setting-message>'+h(notice)+'</p>';
  const currentUrl=()=>location.pathname+location.search;
  H.settingsSignIn=()=>'<a class="btn secondary" href="/login?next='+encodeURIComponent(currentUrl())+'">Sign in</a>';

  async function request(path,method='GET',data) {
    const response=await fetch(path,{method,credentials:'same-origin',cache:'no-store',...(data===undefined?{}:{
      headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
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

  function oauthNotice(provider){
    const result=H.ctx.query.get(provider+'_oauth');
    if(!result)return '';
    if(result==='success')return provider==='shopify'?'Shopify authorized.':'Klaviyo authorized.';
    if(result==='denied')return 'Authorization was declined. You can try again.';
    if(result==='store_in_use')return 'Disconnect the current Shopify store before connecting another store.';
    if(result==='in_progress')return 'Another Shopify authorization is in progress for this brand. Try again after it finishes.';
    if(result.startsWith('invalid_'))return 'The authorization session expired or could not be verified. Start authorization again.';
    return 'Authorization could not be completed. Check the provider setup and try again.';
  }
  function shopifyControls(config){
    const shop=config.shopify;
    const connected=Boolean(shop?.hasAccessToken&&shop?.status==='active');
    const appReady=config.shopifyOAuthAppConfigured===true;
    const available=appReady&&(config.shopifyStoreSelectionConfigured===true||Boolean(shop?.shopDomain));
    const tools=(shop?.shopDomain?field('Shopify store','shopDomain',shop.shopDomain,'readonly'):'')+
      (connected?button('Disconnect Shopify','disconnect',{variant:'danger',attrs:{'data-provider':'shopify'}}):
        button('Connect Shopify','shopify-connect',{variant:'primary',attrs:{disabled:!available}}))+
      (!available&&!connected?'<p class="muted">'+(appReady?'Shopify store selection has not been configured.':'Shopify authorization has not been configured for this site.')+'</p>':'');
    const notice=shopifyDisconnect;
    if(!notice)return controls(tools,oauthNotice('shopify'));
    const shopAdmin=/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(notice.shop)?'https://'+notice.shop+'/admin':'',
      apps=shopAdmin?'<a href="'+h(shopAdmin+'/settings/apps')+'" target="_blank" rel="noopener noreferrer">Open Shopify apps</a>':'',
      customer=shopAdmin?'<a href="'+h(shopAdmin+'/settings/customer_accounts')+'" target="_blank" rel="noopener noreferrer">Open Shopify customer accounts</a>':'';
    return controls(tools+'<div class="stack"><p>Shopify was disconnected from Brand Hub. To remove Shopify access, uninstall the app in Shopify.</p>'+apps+
      (notice.customer?'<p>Remove the old callback URL and JavaScript origin in Shopify if consumers no longer sign in there.</p>'+customer:'')+'</div>');
  }
  function customerControls(config){
    const shop=config.shopify;
    const callback=(label,name,url)=>field(label,name,url,'readonly')+button('Copy '+label,'copy-callback',{attrs:{'data-field':name}});
    const legacy=config.legacyCustomerCallbackUrl||(config.webhookPublicBaseUrl?config.webhookPublicBaseUrl+'/shopify/customer/callback':'');
    return controls((legacy?callback('older card callback URL','legacyCallback',legacy):'')+
      (config.consumerCustomerCallbackUrl?callback('registered magnet callback URL','registeredCallback',config.consumerCustomerCallbackUrl):
      '<p class="muted">Set the public consumer site origin to enable sign-in from registered cards.</p>')+
      field('Customer Account Client ID','clientId',shop?.shopifyCustomerAccountClientId,'autocomplete="off"')+
      field('Customer Account Client Secret','clientSecret','','type="password" autocomplete="new-password" placeholder="'+(shop?.hasShopifyCustomerAccountClientSecret?'Configured. Leave blank to keep it.':'')+'"')+
      button('Save Customer Account credentials','shopify-save',{variant:'primary'}));
  }
  function klaviyoControls(config){
    const klaviyo=config.klaviyo;
    const connected=Boolean(klaviyo?.hasOAuthToken), available=klaviyo?.oauthAppConfigured===true;
    const action=connected?button('Disconnect Klaviyo','disconnect',{variant:'danger',attrs:{'data-provider':'klaviyo'}}):
      button('Connect Klaviyo','klaviyo-connect',{variant:'primary',attrs:{disabled:!available}});
    return controls(action+(!available&&!connected?'<p class="muted">The Klaviyo OAuth app is unavailable. Ask your administrator to configure it.</p>':''),oauthNotice('klaviyo'));
  }
  function showToki(root,connected,notice=''){
    root.innerHTML=controls(field(connected?'Replacement Toki API key':'Toki API key','apiKey','','type="password" autocomplete="new-password" required')+
      button(connected?'Update key':'Activate Toki points','toki-connect',{variant:'primary'})+
      (connected?button('Check saved key','toki-check'):''),
      notice || (connected?'After rotating a key in Toki, update it here for the same loyalty program. Points requests during an outage are not replayed.':'Activation selects Toki as the permanent points provider for this brand.'));
  }
  function sellerRow(account,index){
    return '<fieldset class="panel stack panel-body" data-selling-account data-account-id="'+h(account.id||'')+'"><legend>Selling account '+index+'</legend>'+
      field('Label','label',account.label,'required')+field('Marketplace code','marketplaceCode',account.marketplaceCode,'required')+
      field('Marketplace domain','marketplaceDomain',account.marketplaceDomain,'required')+field('Marketplace ID','marketplaceId',account.marketplaceId)+
      field('Seller ID','sellerId',account.sellerId,'required')+field('Storefront URL','storefrontUrl',account.storefrontUrl,'type="url" required')+
      check('Account active','active',account.status==='active')+
      (account.id&&account.status==='active'?'<div class="in-provider-buttons" data-sp-api-connection></div>':'')+
      (!account.id?button('Remove unsaved account','amazon-remove'):'')+'</fieldset>';
  }
  function showAmazon(root,data){
    const settings=data.settings;
    const accounts=data.sellingAccounts||[];
    const mapped=accounts.map(account=>({id:account.id,label:account.label,marketplaceCode:account.marketplace_code,
      marketplaceDomain:account.marketplace_domain,marketplaceId:account.marketplace_id,sellerId:account.seller_id,
      storefrontUrl:account.storefront_url,status:account.status}));
    const disconnect=H.ctx.query.get('disconnect')==='1'?
      '<p>Turn off Account active for the selling accounts you want to disconnect, then save.</p>':'';
    root.innerHTML=controls(disconnect+field('Brand display name','brandDisplayName',settings?.brand_display_name,'required')+
      field('Brand logo URL','brandLogoUrl',settings?.brand_logo_url,'type="url" required')+
      '<label class="field in-field"><span>Upload brand logo</span><input type="file" accept="image/png,image/jpeg,image/webp" data-change="native-setting-amazon-logo"></label>'+
      check('Amazon Attribution ready','attributionReady',settings?.attribution_ready)+check('Brand referral bonus ready','brbReady',settings?.brb_ready)+
      '<div class="stack" data-selling-accounts>'+ (mapped.length?mapped:[defaultSeller]).map((account,index)=>sellerRow(account,index+1)).join('')+'</div>'+
      '<div class="in-provider-buttons">'+button('Add selling account','amazon-add')+button('Save Amazon setup','amazon-save',{variant:'primary'})+'</div>');
    if(mapped.some(account=>account.status==='active'))void readAmazonConnections(root);
  }

  async function readAmazonConnections(root){
    try {
      const data=await request(amazonSources);
      if(!root.isConnected)return;
      amazonAccounts.set(root,new Map(data.accounts.map(account=>[account.id,account])));
      for(const row of root.querySelectorAll('[data-selling-account]')){
        const area=row.querySelector('[data-sp-api-connection]');
        const account=amazonAccounts.get(root).get(row.dataset.accountId);
        if(!area||!account)continue;
        area.innerHTML=account.eligible
          ? '<span class="muted" role="status">'+(account.connected?'SP-API credentials saved':'SP-API authorization required')+'</span>'+
            button(account.connected?'Replace SP-API credentials':'Connect SP-API','amazon-connect')
          : '<span class="muted">Save a supported Amazon marketplace and matching Marketplace ID to connect.</span>';
      }
    }catch(error){
      if(root.isConnected)for(const area of root.querySelectorAll('[data-sp-api-connection]')){
        area.innerHTML=button('Retry SP-API status','amazon-status-retry');
      }
    }
  }

  async function startEditors(roots){
    const account=await H.readWorkspaceAccount().catch(()=>null);
    if(!account?.access?.canWriteConfig){
      for(const root of roots)if(root.isConnected){
        root.innerHTML=account?'<p>Configuration is read only for this account.</p>':H.settingsSignIn();
        if(account&&root.dataset.nativeSetting==='shopify')H.readShopifyAuthorization?.(root);
      }
      return;
    }
    const provider=roots[0].dataset.nativeSetting;
    try {
      if(provider==='amazon'){
        const data=await request(amazonApi);
        if(roots[0].isConnected)showAmazon(roots[0],data);
      }else if(provider==='toki'){
        const data=await request(tokiApi);
        if(roots[0].isConnected)showToki(roots[0],data.toki?.connected);
      }else{
        const data=await request(providerConfig);
        for(const root of roots)if(root.isConnected){
          settingsState.set(root,data);
          root.innerHTML=({shopify:shopifyControls,customer:customerControls,klaviyo:klaviyoControls})[root.dataset.nativeSetting](data);
          if(root.dataset.nativeSetting==='shopify'){
            const shop=data.shopify;
            H.updateShopifyAuthorization?.(root,shop?.status==='active'&&shop?.shopDomain&&shop?.hasAccessToken?'connected':'disconnected');
          }
        }
      }
    } catch(error){
      for(const root of roots)if(root.isConnected){
        root.replaceChildren();
        if(root.dataset.nativeSetting==='shopify')H.updateShopifyAuthorization?.(root,'unknown');
        const alert=document.createElement('p');alert.setAttribute('role','alert');alert.textContent=error.message;root.append(alert);
        if(error.status===401)root.insertAdjacentHTML('beforeend',H.settingsSignIn());
      }
    }
  }
  H.afterRender(()=>{
    const roots=[...document.querySelectorAll('[data-native-setting]')];
    if(roots.length)startEditors(roots);
  });

  const value=(root,name)=>root.querySelector('[name="'+name+'"]')?.value.trim()||'';
  const checked=(root,name)=>Boolean(root.querySelector('[name="'+name+'"]')?.checked);
  function shopifyPayload(config,shop,clientId=config.shopify?.shopifyCustomerAccountClientId||null,secret=''){
    const existing=config.shopify;
    return {shopify:{shopDomain:shop,shopifyCustomerAccountClientId:clientId,
      ...(secret?{shopifyCustomerAccountClientSecret:secret}:{}),
      apiVersion:existing?.apiVersion||'2025-04',scopes:existing?.scopes||['write_discounts','read_discounts','read_orders','read_customers'],
      status:existing?.status||'active'}};
  }
  async function work(button,fn,root=button.closest('[data-native-setting]')){
    if(!root||button.disabled||root.getAttribute('aria-busy')==='true')return;
    root.setAttribute('aria-busy','true');
    button.disabled=true;
    button.setAttribute('aria-busy','true');
    message(root,'');
    try { await fn(root); }
    catch(error){if(root.isConnected)message(root,error.message);}
    finally{if(root.isConnected){root.removeAttribute('aria-busy');button.disabled=false;button.removeAttribute('aria-busy');}}
  }
  function authorize(provider,destination,mode){
    const target=new URL(destination);
    const allowed=provider==='klaviyo' ? target.hostname==='www.klaviyo.com'&&target.pathname==='/oauth/authorize' :
      mode==='choose_shop' ? (target.hostname==='apps.shopify.com'&&/^\/[a-z0-9-]+\/?$/.test(target.pathname)) ||
        (target.hostname==='admin.shopify.com'&&target.pathname==='/oauth/install_custom_app') :
        /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(target.hostname)&&target.pathname==='/admin/oauth/authorize';
    if(target.protocol!=='https:'||!allowed||target.port||target.username||target.password)throw new Error('The provider authorization URL was invalid.');
    location.assign(target.href);
  }
  async function startProviderAuthorization(provider,returnTo){
    const data=await request('/api/'+provider+'/oauth/start','POST',{returnTo});
    authorize(provider,data.authorizeUrl,data.mode);
  }
  H.action('integration-oauth-start',el=>work(el,async()=>{
    const account=await H.readWorkspaceAccount();
    if(!account?.access?.canWriteConfig)throw new Error('A workspace administrator is required to connect this provider.');
    await startProviderAuthorization(el.dataset.provider,el.dataset.returnTo);
  },el.closest('[data-integration-actions]')));
  H.action('native-setting-shopify-connect',el=>work(el,async()=>{
    shopifyDisconnect=undefined;
    await startProviderAuthorization('shopify',currentUrl());
  }));
  H.action('native-setting-copy-callback',el=>work(el,async root=>{
    const input=root.querySelector('[name="'+el.dataset.field+'"]');
    try { await navigator.clipboard.writeText(input.value); message(root,'Callback copied.'); }
    catch { input.focus();input.select();message(root,'Callback selected. Use your device’s copy command.'); }
  }));
  H.action('native-setting-shopify-save',el=>work(el,async root=>{
    const id=value(root,'clientId');
    if(id&&!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id))throw new Error('Enter the UUID from Shopify Customer Account API settings.');
    const secret=value(root,'clientSecret');
    if(secret&&!id)throw new Error('Enter the Customer Account Client ID before saving a secret.');
    const config=await request(providerConfig);
    const shop=config.shopify?.shopDomain;
    if(!shop)throw new Error('Save a Shopify store in Merchant Admin OAuth before saving customer credentials.');
    const before=settingsState.get(root)?.shopify;
    if(before&&(before.shopDomain!==shop||before.shopifyCustomerAccountClientId!==config.shopify.shopifyCustomerAccountClientId)){
      throw new Error('The saved Shopify settings changed. Reopen this page before saving customer credentials.');
    }
    if(!root.isConnected)return;
    const saved=await request(cfg,'PUT',shopifyPayload(config,shop,id||null,secret));
    if(!root.isConnected)return;
    settingsState.set(root,saved);root.innerHTML=customerControls(saved);message(root,'Customer Account credentials saved.');
  }));
  H.action('native-setting-klaviyo-connect',el=>work(el,async()=>{
    await startProviderAuthorization('klaviyo',currentUrl());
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
    })[data.health]);
  }));
  H.action('native-setting-toki-connect',el=>work(el,async root=>{
    const apiKey=value(root,'apiKey');
    if(!apiKey)throw new Error('Enter a Toki API key.');
    const data=await request(tokiApi,'POST',{action:'connect-toki',apiKey});
    if(!root.isConnected)return;
    if(!data.toki?.connected)throw new Error(data.toki?.error||'Toki did not accept this API key.');
    H.render();H.toast(data.walletPublished===false?'Toki connected. Publish your store’s Wallet to enable redemption.':'Toki connected and redemption options synced.');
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
    H.dialog('Disconnect '+name,'<p>Disconnect this provider from this Brand Hub workspace?</p><p role="alert" data-setting-message></p>',
      button('Cancel','close')+button('Disconnect '+name,'confirm-disconnect',{variant:'danger',attrs:{'data-provider':provider}}));
  });
  H.action('native-setting-close',()=>H.close());
  H.action('native-setting-confirm-disconnect',el=>{
    const provider=el.dataset.provider;
    if(!Object.hasOwn(disconnectNames,provider))return;
    const root=el.closest('dialog');
    work(el,async()=>{
      if(provider==='toki')await request(tokiApi,'POST',{action:'disconnect-toki'});
      else {
        const result=await request('/api/'+provider+'/oauth/disconnect','POST');
        if(provider==='shopify'){
          const editor=document.querySelector('[data-native-setting="shopify"]');
          const shop=result.shopify||settingsState.get(editor)?.shopify;
          shopifyDisconnect={shop:shop?.shopDomain||'',customer:Boolean(shop?.shopifyCustomerAccountClientId||shop?.hasShopifyCustomerAccountClientSecret)};
        }
      }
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
  H.action('native-setting-amazon-status-retry',el=>readAmazonConnections(el.closest('[data-native-setting]')));
  document.getElementById('overlay')?.addEventListener('close',event=>{
    if(!event.currentTarget.open)event.currentTarget.querySelector('[data-sp-api-form]')?.remove();
  });
  H.action('native-setting-amazon-connect',el=>{
    const root=el.closest('[data-native-setting]');
    const account=amazonAccounts.get(root)?.get(el.closest('[data-selling-account]').dataset.accountId);
    if(!account?.eligible)return;
    const password='type="password" autocomplete="new-password" required';
    H.drawer('Amazon SP-API authorization', '<div class="res-form" data-sp-api-form data-account-id="'+h(account.id)+'">'+
      '<p>'+h(account.label)+' · '+h(account.marketplace)+' · '+h(account.sellerId)+'</p>'+
      field('Amazon catalog brand','brand','','required')+
      field('LWA Client ID','clientId','','autocomplete="off" required')+
      field('LWA Client Secret','clientSecret','',password)+field('LWA Refresh Token','refreshToken','',password)+
      '<p data-setting-message role="status"></p></div>',
      H.button('Cancel','shell-close')+button('Verify and save','amazon-credentials-save',{variant:'primary'}));
  });
  H.action('native-setting-amazon-credentials-save',el=>work(el,async form=>{
    const invalid=[...form.querySelectorAll('input')].find(input=>!input.checkValidity());
    if(invalid){invalid.reportValidity();return;}
    message(form,'Verifying seller and marketplace with Amazon…');
    await request(amazonCatalog,'POST',{
      action:'amazon-connect',accountId:form.dataset.accountId,
      brand:value(form,'brand'),clientId:value(form,'clientId'),
      clientSecret:value(form,'clientSecret'),refreshToken:value(form,'refreshToken'),
    });
    if(form.closest('dialog')?.open){
      form.remove();
      H.close();H.toast('Amazon SP-API credentials saved.');
      const root=document.querySelector('[data-native-setting="amazon"]');
      if(root)void readAmazonConnections(root);
    }
  },document.querySelector('[data-sp-api-form]')));
  H.action('native-setting-amazon-save',el=>work(el,async root=>{
    const invalid=[...root.querySelectorAll('input')].find(input=>!input.checkValidity());
    if(invalid){invalid.reportValidity();return;}
    const sellingAccounts=[...root.querySelectorAll('[data-selling-account]')].map(row=>({
      ...(row.dataset.accountId?{id:row.dataset.accountId}:{}),label:value(row,'label'),marketplaceCode:value(row,'marketplaceCode'),
      marketplaceDomain:value(row,'marketplaceDomain'),marketplaceId:value(row,'marketplaceId'),sellerId:value(row,'sellerId'),
      storefrontUrl:value(row,'storefrontUrl'),status:checked(row,'active')?'active':'inactive'
    }));
    await request(amazonApi,'PUT',{brandDisplayName:value(root,'brandDisplayName'),brandLogoUrl:value(root,'brandLogoUrl'),
      attributionReady:checked(root,'attributionReady'),brbReady:checked(root,'brbReady'),sellingAccounts});
    if(root.isConnected){H.render();H.toast('Amazon setup saved.');}
  }));
  H.action('native-setting-amazon-logo',el=>work(el,async root=>{
    const file=el.files?.[0];
    if(!file)return;
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>800*1024)throw new Error('Choose a PNG, JPEG or WebP file under 800 KB.');
    const image=await new Promise((resolve,reject)=>{
      const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('Could not read the logo file.'));reader.readAsDataURL(file);
    });
    const data=await request('/api/upload-image','POST',{image,folder:'brand-logos'});
    if(root.isConnected){root.querySelector('[name="brandLogoUrl"]').value=data.url;message(root,'Logo uploaded. Save Amazon setup to use it.');}
  }));
})();
