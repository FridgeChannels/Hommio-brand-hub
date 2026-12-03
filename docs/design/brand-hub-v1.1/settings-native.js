(function () {
  'use strict';
  const H=window.Hub, h=H.h;
  const integrationPath='/brand/settings/integrations/';
  const cfg='/api/brand-config';
  const providerConfig=cfg+'?view=brand-hub-integrations';
  const amazonApi='/api/reorder/amazon-setup';
  const tokiApi='/api/admin/connections';
  const disconnectNames={shopify:'Shopify',klaviyo:'Klaviyo',toki:'Toki'};
  const defaultSeller={label:'',marketplaceCode:'US',marketplaceDomain:'amazon.com',marketplaceId:'ATVPDKIKX0DER',sellerId:'',storefrontUrl:'',status:'active'};
  const settingsState=new WeakMap();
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
    if(result.startsWith('invalid_'))return 'The authorization session expired or could not be verified. Start authorization again.';
    return 'Authorization could not be completed. Check the provider setup and try again.';
  }
  function shopifyControls(config){
    const shop=config.shopify;
    const connected=Boolean(shop?.hasAccessToken&&shop?.status==='active');
    const available=config.shopifyOAuthAppConfigured===true;
    const tools=field('Shopify URL','shopDomain',shop?.shopDomain,'placeholder="your-store.myshopify.com" required'+(connected?' readonly':''))+
      (connected?button('Disconnect Shopify','disconnect',{variant:'danger',attrs:{'data-provider':'shopify'}}):
        button('Connect Shopify','shopify-connect',{variant:'primary',attrs:{disabled:!available}}))+
      (!available&&!connected?'<p class="muted">The Shopify OAuth app is unavailable. Ask your administrator to configure it.</p>':'');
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
    root.innerHTML=controls(connected?button('Disconnect Toki','disconnect',{variant:'danger',attrs:{'data-provider':'toki'}}):
      field('Toki API key','apiKey','','type="password" autocomplete="new-password" required')+
      button('Check connection','toki-connect',{variant:'primary'}),notice);
  }
  function sellerRow(account,index){
    return '<fieldset class="panel stack panel-body" data-selling-account data-account-id="'+h(account.id||'')+'"><legend>Selling account '+index+'</legend>'+
      field('Label','label',account.label,'required')+field('Marketplace code','marketplaceCode',account.marketplaceCode,'required')+
      field('Marketplace domain','marketplaceDomain',account.marketplaceDomain,'required')+field('Marketplace ID','marketplaceId',account.marketplaceId)+
      field('Seller ID','sellerId',account.sellerId,'required')+field('Storefront URL','storefrontUrl',account.storefrontUrl,'type="url" required')+
      check('Account active','active',account.status==='active')+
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
  const shopDomain=root=>value(root,'shopDomain').replace(/^https?:\/\//i,'').replace(/\/$/,'').toLowerCase();
  function shopifyPayload(config,shop,clientId=config.shopify?.shopifyCustomerAccountClientId||null,secret=''){
    const existing=config.shopify;
    return {shopify:{shopDomain:shop,shopifyCustomerAccountClientId:clientId,
      ...(secret?{shopifyCustomerAccountClientSecret:secret}:{}),
      apiVersion:existing?.apiVersion||'2025-04',scopes:existing?.scopes||['write_discounts','read_discounts','read_orders','read_customers'],
      status:existing?.status||'active'}};
  }
  function validShop(shop){
    if(!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop))throw new Error('Enter the store’s myshopify.com URL.');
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
  function authorize(provider,destination,shop){
    const target=new URL(destination);
    const host=provider==='shopify'?shop:'www.klaviyo.com';
    const path=provider==='shopify'?'/admin/oauth/authorize':'/oauth/authorize';
    if(target.protocol!=='https:'||target.host!==host||target.pathname!==path||target.username||target.password)throw new Error('The provider authorization URL was invalid.');
    location.assign(target.href);
  }
  H.action('native-setting-shopify-connect',el=>work(el,async root=>{
    shopifyDisconnect=undefined;
    const shop=shopDomain(root),config=settingsState.get(root);
    validShop(shop);
    if(!config.shopify)await request(cfg,'PUT',shopifyPayload(config,shop));
    const data=await request('/api/shopify/oauth/start','POST',{shop,returnTo:integrationPath+'shopify'});
    authorize('shopify',data.authorizeUrl,shop);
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
    const data=await request('/api/klaviyo/oauth/start','POST',{returnTo:integrationPath+'klaviyo'});
    authorize('klaviyo',data.authorizeUrl);
  }));
  H.action('native-setting-toki-connect',el=>work(el,async root=>{
    const apiKey=value(root,'apiKey');
    if(!apiKey)throw new Error('Enter a Toki API key.');
    const data=await request(tokiApi,'POST',{action:'connect-toki',apiKey});
    if(!root.isConnected)return;
    if(!data.toki?.connected)throw new Error(data.toki?.error||'Toki did not accept this API key.');
    H.render();H.toast('Toki connection verified.');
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
