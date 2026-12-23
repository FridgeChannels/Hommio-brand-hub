(() => {
  'use strict';
  const H=window.Hub, {h}=H, R=H.rewardTools;
  const route='/brand/resources/rewards';
  const channel=()=>H.channel?.()||'dtc';
  const day='2026-12-02';
  const element=id=>document.getElementById(id);
  const value=id=>element(id)?.value.trim()??'';
  const check=id=>Boolean(element(id)?.checked);
  const msg=s=>{const node=element('cp-error');if(node){node.hidden=false;node.textContent=s;node.focus();}};
  const errors='<p id="cp-error" class="res-error" role="alert" tabindex="-1" hidden></p>';
  const btn=(text,action,attrs={},variant='secondary')=>H.button(text,action,{attrs,variant});
  const field=(label,control)=>'<label class="field res-field"><span>'+h(label)+'</span>'+control.replace(/^<(input|select|textarea)\b/,start=>start+' aria-label="'+h(label)+'"')+'</label>';
  const tick=(id,label,yes=false,extra='')=>'<label class="cp-tick"><input type="checkbox" id="'+h(id)+'" aria-label="'+h(label)+'" '+(yes?'checked ':'')+extra+'><span>'+h(label)+'</span></label>';
  const input=(id,v,type='text',more='')=>'<input id="'+h(id)+'" type="'+type+'" value="'+h(v??'')+'" '+more+'>';
  const kv=(label,content)=>'<div class="res-kv"><span>'+H.providerText(label)+'</span><strong>'+(label==='Source'?H.providerText(content):h(content??'—'))+'</strong></div>';
  const mock=label=>H.mockTag?.(label)||'';
  const urlLink=(label,url)=>{try{const u=new URL(url);return ['http:','https:'].includes(u.protocol)?'<a class="btn secondary" target="_blank" rel="noopener noreferrer" href="'+h(u.href)+'">'+h(label)+'</a>':'';}catch{return '';}};
  let formalCatalog, formalError='', formalRead, formalImport, enteredCouponPage=false;
  let openingImport=false;
  const hosted = new URL(document.baseURI).pathname === '/brand-ui-assets/';
  const shopifyImportPageSize=25;
  const shopifyImportBatchSize=100;
  const shopifyImportStatuses={'':'All import statuses','imported':'Already imported','not-imported':'Not imported',unavailable:'Unavailable'};
  const discountStatuses={active:'Active','':'All Shopify statuses',expired:'Expired',scheduled:'Scheduled',inactive:'Inactive',draft:'Draft',unknown:'Unknown'};
  const providers = {shopify:'Shopify',toki:'Toki',amazon:'Amazon'};
  const shopifyConnectPath='/brand/settings/integrations/shopify?from=coupon-import';
  const couponSourceLabel=H.providerText;
  const formalUrl=(suffix='')=>'/api/admin/coupons'+suffix+'?view=live&channel='+channel();
  const catalogDemoAvailable = hosted && ['localhost','127.0.0.1'].includes(location.hostname);
  const catalogDemo = () => catalogDemoAvailable && channel()==='dtc' && H.ctx.query.get('mode')==='toki-test';
  let demoCatalog, demoRead, syncMessage = '', syncing = false;

  async function requestDemo(action) {
    const response = await fetch('/api/consumer/toki-coupon-test', {
      cache:'no-store', ...(action ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action})} : {}),
    });
    const data = await response.json();
    if(!response.ok) throw Error(data.error || 'Could not open the sample directory.');
    return data;
  }
  function catalogTable(catalog) {
    if(!catalog) return '<p role="status">Loading redemption options…</p>';
    if(!catalog.entries.length) return catalog.syncedAt?'<p>No redemption options in this store.</p>':
      '<p>Sync the directory to see redemption options.</p>';
    const cell = value => '<td>'+h(value)+'</td>';
    return '<div class="table-scroll"><table class="data-table" aria-label="Toki redemption directory"><thead><tr>'+
      H.columnHeaders([
        ['Coupon','The name of this reward in the Toki redemption directory.'],
        ['Source','The provider that supplies the reward.'],
        ['Points','The number of points needed to redeem this reward in Toki.'],
        ['Audience','The members eligible to redeem the reward.'],
        ['Availability','The recorded channels and dates for which this reward is available.']
      ])+
      '</tr></thead><tbody>'+catalog.entries.map(row=>'<tr data-list-item>'+
        cell(row.title)+'<td>'+couponSourceLabel('Toki')+'</td>'+(row.points==null?'<td>'+H.providerText('View in Toki')+'</td>':cell(row.points+' pts'))+
        cell(row.segment||'All members')+
        cell([...(row.channels??[]),...(row.markets??[]),window.WorkspaceTime.displayDay(row.startsAt),window.WorkspaceTime.displayDay(row.endsAt)].filter(Boolean).join(' · ')||'No channel or date restrictions')+
        '</tr>').join('')+'</tbody></table></div>';
  }
  function tokiSamplePage() {
    const catalog=demoCatalog;
    const controls='<div class="toolbar">'+btn('Sync sample directory','cp-toki-sync',{disabled:syncing},'primary')+
      H.link('Open sample wallet','http://'+location.hostname+':5173/p/TOKI-REWARDS-QA/coupons')+
      btn('Reset sample test','cp-toki-reset',{disabled:syncing})+'</div>';
    return H.head({title:'Toki coupon test',back:H.backLink('Back to Coupons',route)})+
      '<p class="setup-reminder">Sample data for this browser. Sync the directory, then choose a member in the consumer wallet.</p>'+
      '<section class="panel"><div class="panel-body stack">'+controls+
      '<p role="status">'+h(syncMessage || (catalog?.syncedAt ? 'Last synced '+window.WorkspaceTime.formatDisplay(catalog.syncedAt) : ''))+'</p>'+
      catalogTable(catalog)+'</div>'+(catalog?H.listFooter(catalog.entries.length,'reward'):'')+'</section>';
  }
  async function changeTokiCatalog(action) {
    if(syncing||!catalogDemo())return;
    syncing=true;syncMessage=action==='reset'?'Resetting sample data…':'Syncing redemption options…';H.render();
    try {
      demoCatalog=await requestDemo(action);
      syncMessage=action==='reset'?'Sample data reset.':demoCatalog.entries.length+' redemption options synced.';
    }catch(error){syncMessage=error.message;}
    finally{syncing=false;if(H.ctx.path===route&&catalogDemo())H.render();}
  }
  H.action('cp-toki-sync',()=>changeTokiCatalog('sync'));
  H.action('cp-toki-reset',()=>changeTokiCatalog('reset'));
  async function formalRequest(suffix='', payload, query='') {
    const url=formalUrl(suffix)+query;
    const initial=!payload&&(!suffix||suffix==='/imports')?window.takeInitialBrandRead?.(url):null;
    const response=!payload&&suffix==='/imports'?await H.readWithRetry(url,initial):(initial&&await initial)||await fetch(url,{
      credentials:'same-origin',cache:'no-store',
      ...(payload?{method:'POST',headers:{'Content-Type':'application/json',...H.setup?.headers('coupons')},body:JSON.stringify(payload)}:{})
    });
    const data=await response.json().catch(()=>({}));
    if(!response.ok){
      const error=Error(response.status===401?'Sign in to view coupons.':data.error||'Could not complete the coupon request.');
      error.code=data.code;
      error.canReconnect=data.canReconnect===true;
      throw error;
    }
    return data;
  }
  async function refreshFormalCatalog() {
    if(formalRead)return formalRead;
    const pending=formalRequest().then(data=>{
      if(formalRead!==pending)return;
      formalCatalog=data;formalError='';
      if(H.ctx.path===route)H.render();
      if(data.needsShopifyCodes)void loadMissingShopifyCodes(data);
      if(data.source==='shopify'&&data.coupons.length)void loadCouponUsage(data);
    }).catch(error=>{
      if(formalRead!==pending)return;
      formalError=error.message.startsWith('Sign in')?error.message:H.loadError('coupons');if(H.ctx.path===route)H.render();
    }).finally(()=>{if(formalRead===pending)formalRead=null;});
    formalRead=pending;
    return pending;
  }
  H.invalidateCouponCatalog=()=>{
    formalCatalog=null;formalError='';formalRead=null;
    if(H.ctx.path===route)H.render();
  };
  function usageLabel(usage) {
    return Number.isSafeInteger(usage?.issued)&&Number.isSafeInteger(usage?.used)?usage.issued+' / '+usage.used:'—';
  }
  const pointThreshold=row=>row.unlocks?.find(rule=>rule.conditionKey==='points'&&rule.audience==='everyone');
  function claimMode(row){
    if(row.claimMode)return row.claimMode;
    const points=pointThreshold(row)?.points;
    if(typeof points==='number')return points>0?'points':'direct';
    return row.enabled===true?'campaign':null;
  }
  const claimModeLabels={direct:'No points required',points:'Points required'};
  function claimEligible(row,now=Date.now()){
    const {status='active',startsAt,endsAt}=row;
    return row.enabled===true&&row.claimLimit!==0&&shopifyDiscountStatus({status,startsAt,endsAt},now)==='Active';
  }
  function redemptionEligible(row,now=Date.now()){
    return !row.archivedAt&&(claimEligible(row,now)||row.enabled===false&&row.publishedOnce)&&
      claimMode(row)==='points'&&pointThreshold(row)?.points>0;
  }
  const claimIssues={
    missing:['No codes','Hommio has no codes on file for this coupon.','Check that the discount has a code in Shopify, then select Sync coupons in Coupons. If it is still missing, contact Hommio support.'],
    expired:['Codes expired','All codes in Hommio have expired.','Check the code expiry dates with Hommio support. Extending the Shopify discount may leave its codes expired.'],
    spent:['Codes used up','All codes have already been issued or used.','Ask Hommio support to arrange more codes before promoting this offer.'],
    disabled:['Codes disabled','All codes in Hommio are disabled.','Ask Hommio support to check why these codes were disabled.'],
    mode:['Code type mismatch','The codes do not match the way this offer issues shared or single-use codes.','Ask Hommio support to check the code type for this offer.'],
    unavailable:['No codes','None of the codes in Hommio can be issued.','Ask Hommio support to check the remaining codes and their expiry dates.'],
    unlinked:['Not linked','Hommio could not match this coupon to a code supply.','Check that you imported the intended discount. Ask Hommio support to verify the link.'],
    inactive:['Claims paused','The issuing period in Hommio is closed or paused.','Check the discount dates and status in Shopify, then sync coupons. If it stays closed, contact Hommio support.'],
    limit:['Claim limit reached','This coupon has reached its claim limit.','Choose another offer or ask Hommio support to review the limit.'],
    shopify_limit:['Shopify limit reached','Hommio has issued as many coupons as the Shopify limit allows.','To offer more, increase the usage limit in Shopify, then select Sync coupons in Coupons.'],
    unknown:['Stock unknown','Hommio could not verify whether any more codes can be issued.','Recheck codes before promoting this coupon. If the check keeps failing, contact Hommio support.'],
  };
  const stockProblems=new Set(['missing','expired','spent','disabled','mode','unavailable']);
  let claimCheck;
  function issueFor(row,result){
    if(!result||!claimEligible(row))return '';
    const reason=result.issues?.[row.id];
    if(reason)return Object.hasOwn(claimIssues,reason)?reason:'unknown';
    const count=result.counts?.[row.campaignId];
    if(count===0)return 'unavailable';
    return Number.isSafeInteger(count)&&count>0?'':'unknown';
  }
  function claimNotice(check,blocked,unknown){
    const {source,points,rows}=check;
    const messages=[],actions=[];
    if(!points&&!source.coupons.length)return source.canWrite?H.guide('Import a discount from Shopify and choose how customers can claim it.'):
      H.guide('Ask your brand administrator to import coupons from Shopify.');
    if(!points&&!rows.length)return source.canWrite?H.guide('Choose a claim rule and publish an active coupon to make it available.'):'';
    if(blocked.length){
      const count=blocked.length;
      const stock=blocked.filter(reason=>stockProblems.has(reason)).length;
      messages.push('Customers can’t claim '+count+(count===1?' coupon.':' coupons.'));
      if(blocked.every(reason=>reason==='missing'))messages.push('Hommio has no codes on file. Sync coupons to import the codes from Shopify.');
      else if(stock===count)messages.push('Hommio has no usable codes. Check inventory for the reason and next steps.');
      else messages.push('Check the reason beside each affected coupon.');
      messages.push(points?'Your saved points values don’t need to change.':'Your saved claim rules don’t need to change.');
      actions.push(btn('Check inventory','cp-check-inventory'));
      if(blocked.some(reason=>reason==='missing'||reason==='shopify_limit')){
        if(points)actions.push(H.link('Open Coupons','/brand/resources/rewards'));
        else if(source.canWrite)actions.push(btn('Sync coupons','cp-shopify-open',{'aria-haspopup':'dialog'},'primary'));
        else messages.push('Ask a store administrator to sync the codes.');
      }
    }
    if(unknown)messages.push('We couldn’t verify availability for '+unknown+(unknown===1?' coupon.':' coupons.')+
      (check.retried?' If this keeps happening, contact Hommio support with the coupon name.':' Recheck before promoting '+(unknown===1?'it.':'them.')));
    if(check.pending&&check.retried)messages.push('Rechecking coupon codes…');
    if(!check.pending&&(unknown||blocked.length))actions.push(btn('Recheck codes','cp-recheck'));
    if(!messages.length&&check.retried)return H.guide('Codes available. Customers still need to meet the coupon requirements.','','success');
    return messages.length?H.guide(messages.join(' '),actions.join(''),'warning'):'';
  }
  function paintClaimCheck(check){
    if(claimCheck!==check||channel()!=='dtc')return;
    const slot=element(check.points?'points-claim-guidance':'cp-guidance');
    if(!slot)return;
    const states=new Map(),blocked=[];
    let unknown=0;
    for(const row of check.rows){
      const reason=issueFor(row,check.result);
      if(reason==='unknown')unknown++;
      else if(reason)blocked.push(reason);
      states.set(row.id,{row,reason});
    }
    const focus=slot.contains(document.activeElement)?document.activeElement:null;
    const message=claimNotice(check,blocked,unknown);
    if(message!==check.previous||slot!==check.slot){
      slot.innerHTML=message;
      check.previous=message;
      check.slot=slot;
      if(focus){
        const target=focus.tagName==='A'?slot.querySelector('a'):slot.querySelector('[data-do="'+focus.dataset.do+'"]');
        (target||slot).focus({preventScroll:true});
      }
    }
    for(const cell of document.querySelectorAll('[data-claim-status]')){
      const entry=states.get(cell.dataset.claimStatus);
      if(!entry)continue;
      const {row,reason}=entry;
      const label=reason?H.badge(claimIssues[reason][0],'warning'):'';
      const pending=check.pending&&row.campaignId?'<span class="muted">Checking codes…</span>':'';
      const activeCampaigns=check.result?.campaignCounts;
      const count=activeCampaigns ? activeCampaigns[row.id]??0 : undefined;
      cell.dataset.issue=reason;
      cell.innerHTML=(label||issueStatus(row,false,count))+pending;
      const note=cell.closest('tr')?.querySelector('[data-campaign-count]');
      if(note)note.textContent=Number.isInteger(count)?count+' active campaign'+(count===1?'':'s'):
        check.pending?'Checking campaigns…':'Campaign count unavailable';
    }
    if(!check.points)groupCouponRows();
  }
  function groupCouponRows(){
    const root=element('res-list-rewards');
    const body=root?.querySelector('tbody');
    if(!body||channel()!=='dtc')return;
    const rows=[...body.querySelectorAll('[data-list-item]')];
    const unavailable=rows.filter(row=>{
      const cell=row.querySelector('[data-claim-status]');
      if(!cell)return false;
      const coupon=formalCatalog?.coupons.find(item=>item.id===cell.dataset.claimStatus);
      if(coupon?.archivedAt||!coupon?.enabled||claimMode(coupon)==='campaign'||cell.dataset.issue==='shopify_limit'||
          formalCatalog.tokiBound||formalCatalog.shopifyClaimsClosed)return false;
      return cell.querySelector('.badge')?.textContent.trim()!=='Active';
    });
    let toggle=body.querySelector('[data-list-disclosure]');
    if(!toggle&&!unavailable.length)return;
    if(!toggle){
      const divider=body.insertRow();
      const cell=divider.insertCell();
      cell.colSpan=root.querySelectorAll('th').length;
      cell.innerHTML=btn('Unavailable coupons','cp-toggle-unavailable',{'data-list-disclosure':'','aria-expanded':'false'});
      toggle=cell.querySelector('button');
    }
    const collapsed=new Set(unavailable);
    for(const row of rows){
      const grouped=collapsed.has(row);
      if(row.hasAttribute('data-list-collapsible')===grouped)continue;
      row.toggleAttribute('data-list-collapsible',grouped);
      if(grouped)body.append(row);
      else body.insertBefore(row,toggle.closest('tr'));
    }
    toggle.textContent='Unavailable coupons ('+unavailable.length+')';
    const footer=root.querySelector('[data-list-size]');
    H.filterList(root,footer.dataset.listTerm||'',Number(footer.dataset.listPage)||0);
  }
  H.action('cp-toggle-unavailable',el=>{
    el.setAttribute('aria-expanded',el.getAttribute('aria-expanded')==='false'?'true':'false');
    const root=element('res-list-rewards');
    H.filterList(root,root.querySelector('[data-list-size]').dataset.listTerm||'');
  });
  async function checkInventory(check){
    check.pending=true;
    paintClaimCheck(check);
    let result;
    try{result=await formalRequest('/inventory',null,check.rows.some(row=>claimMode(row)==='campaign')?'&campaigns=1':'')??{};}
    catch{result={};}
    if(claimCheck!==check)return;
    check.result=result;
    check.pending=false;
    paintClaimCheck(check);
  }
  function watchClaims(source,points=false){
    if(!source||channel()!=='dtc'||source.tokiBound||source.shopifyClaimsClosed||source.balanceSource==='toki'||
       (!points&&(source.source!=='shopify'||source.shop===null)))return;
    if(claimCheck?.source===source){paintClaimCheck(claimCheck);return;}
    const rows=source.coupons.filter(row=>points?redemptionEligible(row):claimEligible(row));
    const check=claimCheck={source,points,rows};
    if(rows.some(row=>row.campaignId!==undefined))void checkInventory(check);
    else paintClaimCheck(check);
  }
  H.action('cp-recheck',()=>{
    if(!claimCheck||claimCheck.pending)return;
    claimCheck.retried=true;
    void checkInventory(claimCheck);
  });
  H.action('cp-check-inventory',()=>{
    if(!claimCheck)return;
    const {rows,result}=claimCheck;
    const groups=new Map();
    for(const row of rows){
      const reason=issueFor(row,result);
      if(!reason)continue;
      if(!groups.has(reason))groups.set(reason,[]);
      const points=pointThreshold(row)?.points;
      const code=row.shopifyDisplay?.codes?.[0];
      const mode=claimMode(row);
      groups.get(reason).push('<li><strong>'+h(row.title)+'</strong>'+
        (code&&code!==row.title?' · '+h(code):'')+'<span class="small">'+
        h(mode==='points'?points+' points':mode==='campaign'?'Restricted audience':claimModeLabels[mode]||'Not configured')+'</span></li>');
    }
    const details=[...groups].map(([reason,items])=>{
      const [label,why,next]=claimIssues[reason];
      return '<section><h3>'+h(label)+(stockProblems.has(reason)?' · 0 codes available':'')+'</h3>'+
        '<ul>'+items.join('')+'</ul><p>'+h(why)+'</p><p>'+h(next)+'</p></section>';
    }).join('');
    H.dialog('Coupon inventory','<div class="stack cp-claim-details"><p>An active Shopify discount can still be unavailable in Hommio. Customers need a valid code to claim it.</p>'+
      details+'<p>When contacting Hommio support, include the coupon name and the reason above. After the issue is fixed, select Recheck codes.</p></div>',btn('Done','cp-close'));
    const panel=element('overlay').querySelector('.cp-claim-details');
    element('overlay').addEventListener('close',()=>panel.remove(),{once:true});
  });
  async function loadCouponUsage(catalog) {
    try {
      const {usage}=await formalRequest('/usage');
      if(formalCatalog!==catalog)return;
      catalog.usage=usage;
      for(const cell of document.querySelectorAll('[data-coupon-usage]')){
        cell.textContent=usageLabel(usage?.[cell.dataset.couponUsage]);
      }
    }catch{}
  }
  async function loadMissingShopifyCodes(catalog) {
    try {
      const {displays}=await formalRequest('/shopify-codes');
      catalog.coupons=catalog.coupons.map(row=>Object.hasOwn(displays,row.id)?{...row,shopifyDisplay:displays[row.id]}:row);
    }catch(error){
      catalog.shopifyCodeNotice=error.code==='shopify_reauthorization_required'?
        'Shopify authorization must be renewed to load missing coupon codes.':H.loadError('coupon codes from Shopify');
    }
    catalog.needsShopifyCodes=false;
    if(formalCatalog!==catalog||H.ctx.path!==route||catalogDemo())return;
    const searchSelector='input[aria-controls="res-list-rewards"]';
    const before=document.querySelector(searchSelector);
    const focused=before&&document.activeElement===before;
    const page=Number(element('res-list-rewards')?.querySelector('[data-list-size]')?.dataset.listPage)||0;
    H.render();
    const search=document.querySelector(searchSelector);
    if(search&&before){
      search.value=before.value;
      H.filterList(element('res-list-rewards'),search.value,page);
      if(focused){
        search.focus({preventScroll:true});
        search.setSelectionRange(before.selectionStart,before.selectionEnd);
      }
    }
  }
  H.action('cp-formal-retry',()=>{formalError='';H.render();});
  function formalStatus(row) {
    const now=Date.now();
    if(row.enabled===false||row.claimLimit===0)return 'Unavailable';
    if(Date.parse(row.endsAt)<now)return 'Expired';
    if(Date.parse(row.startsAt)>now)return 'Scheduled';
    if(row.source==='shopify'&&!row.shopifyLinked&&row.importSource!=='excel')return 'Shopify discount not linked';
    if(row.source==='shopify'&&row.campaignStatus!=='active')return 'Unavailable';
    return row.source==='shopify'?'Available':row.status||'—';
  }
  function formalDay(value) {return window.WorkspaceTime.displayDay(value)||'—';}
  function issueStatus(row,closed=false,campaignCount){
    if(row.archivedAt)return H.badge('Archived');
    if(closed)return H.badge('Closed to new claims');
    if(row.enabled===false)return H.badge(row.publishedOnce?'Claims paused':'Not published')+
      (pointThreshold(row)?'<small class="cp-claim-note">New claims are off</small>':'');
    const state=shopifyDiscountStatus({...row,status:row.status||row.campaignStatus||'active'},Date.now());
    if(state!=='Active')return H.badge(state==='Expired'?'Expired':state==='Scheduled'?'Scheduled':'Unavailable');
    if(row.claimLimit===0)return H.badge('Claim limit is 0','warning');
    if(claimMode(row)==='campaign'){
      if(campaignCount===0)return H.badge('No active campaign','warning');
      return H.badge('Restricted audience');
    }
    return H.badge('Active');
  }
  let archivedView=false;
  function shopifyShortcut(row){
    const store=/^([a-z0-9][a-z0-9-]*)[.]myshopify[.]com$/i.exec(formalCatalog?.shop||'')?.[1];
    const discount=/^gid:\/\/shopify\/Discount(?:Code)?Node\/(\d+)$/.exec(row?.externalId||'')?.[1];
    if(!store||row&&(!discount||!row.shopifyLinked))return '';
    return urlLink(row?'Edit in Shopify':'Create in Shopify','https://admin.shopify.com/store/'+store+'/discounts'+(discount?'/'+discount:''));
  }
  function shopifyStateCell(row){
    if(row.importSource==='excel')return '—';
    const state=shopifyDiscountStatus(row,Date.now());
    return '<div class="cp-coupon-status">'+H.badge('Shopify · '+state)+
      (row.endsAt&&state!=='Expired'?'<small class="muted">Ends '+h(window.WorkspaceTime.displayDay(row.endsAt))+'</small>':'')+'</div>';
  }
  function couponActions(row,closed){
    if(closed||formalCatalog.canWrite===false||row.unlocks?.some(rule=>rule.writable===false))return '—';
    return '<div class="cp-management">'+(row.archivedAt?'':shopifyShortcut(row))+
      btn(row.archivedAt?'Restore':'Archive','cp-archive',{'data-id':row.id})+'</div>';
  }
  H.action('cp-archive-view',()=>{archivedView=!archivedView;H.render();});
  H.action('cp-archive',el=>{
    const row=formalCatalog?.coupons.find(item=>item.id===el.dataset.id);
    if(!row||!formalCatalog.canWrite||channel()!=='dtc')return;
    if(row.archivedAt)return updateArchive(el,false);
    H.dialog('Archive coupon?','<p>Stop new claims for <strong>'+h(row.title)+'</strong>? Existing coupons and their history will be kept. You can restore this coupon later.</p>'+errors,
      btn('Cancel','cp-close')+btn('Archive','cp-confirm-archive',{'data-id':row.id},'primary'));
  });
  H.action('cp-confirm-archive',el=>updateArchive(el,true));
  async function updateArchive(el,archived){
    if(el.disabled)return;
    el.disabled=true;
    try{
      await formalRequest('/archive',{id:el.dataset.id,archived});
      if(archived&&el.isConnected)H.close();
      archivedView=false;H.invalidateCouponCatalog();
      H.toast(archived?'Coupon archived.':'Coupon restored. Enable new claims in Claim rule.');
    }catch(error){
      el.disabled=false;
      if(archived&&el.isConnected)msg(error.message);else H.toast(error.message);
    }
  }

  const displayList=(items,className='cp-display-rules')=>items?.length?
    '<ul class="'+className+'">'+items.map(item=>'<li>'+h(item)+'</li>').join('')+'</ul>':'—';
  function displayCodes(display) {
    const codes=display?.codes||[];
    return codes.length?'<div class="cp-display-codes">'+codes.map(code=>'<code>'+h(code)+'</code>').join('')+
      (display.hasMoreCodes?'<span class="muted">Additional codes in Shopify</span>':'')+'</div>':'—';
  }
  function displayType(display) {
    return display?.type?'<strong>'+h(display.type)+'</strong>'+ (display.classes?.length?
      '<span class="muted cp-display-class">'+h(display.classes.join(', '))+'</span>':''):'—';
  }
  const unlockConditions=row=>(row.unlocks||[]).map(rule=>{
    const condition=rule.conditionKey==='points'?rule.points+' points':rule.conditionKey+' · '+rule.points+' points';
    return rule.audience==='everyone'?condition:condition+' · '+rule.audience;
  });
  const amazonCouponHeaders=[
    ['Coupon','The name of the Amazon coupon or promotion.'],
    ['Promotion ID','The saved Amazon promotion reference.'],
    ['Status','The recorded state of the promotion or an issue that needs attention.'],
    ['Schedule','The period when the promotion is scheduled to run on Amazon.'],
    ['Eligible ASINs','The Amazon product identifiers included in the promotion.'],
    ['FC display','Whether the promotion is shown or hidden in the consumer experience.']
  ];
  const couponCode=['Code','The discount code or codes shoppers use to redeem this offer.'];
  const couponType=['Type','The type of discount, such as money off, a percentage discount, or free shipping.'];
  const couponDetails=['Details','The offer value and eligibility terms supplied by Shopify.'];
  const couponSource=['Source','The provider or import method that supplied the coupon.'];
  const couponUnlocks=['Claim rule','Choose how eligible customers can claim this coupon.'];
  const couponStatus=['Hommio status','Whether the coupon accepts new claims and its last known availability.'];
  const couponUsage=['Issued / Used','Hommio assignments and the number of those assignments with a recorded redemption. A dash means the counts could not be verified.'];
  function formalPage(q) {
    if(catalogDemo())return tokiSamplePage();
    const amazon=channel()==='amazon';
    const amazonResources=H.amazonResources;
    const tokiBound=formalCatalog?.tokiBound===true;
    const claimsClosed=tokiBound||formalCatalog?.shopifyClaimsClosed===true;
    const needsStore=!amazon&&formalCatalog?.shop===null&&!claimsClosed;
    const actions=amazon?(amazonResources?.couponActions()||''):!formalCatalog?'':tokiBound?
      H.link('View membership','/brand/resources/membership'):
      needsStore||formalCatalog.canWrite===false||claimsClosed?'':
        shopifyShortcut()+H.link('Import from Shopify',shopifySyncPath(),{variant:'primary',provider:'shopify',
          attrs:{'data-do':'cp-shopify-open','aria-haspopup':'dialog'}});
    const title=amazon?'Amazon coupon inventory':'Coupon inventory';
    const search=formalCatalog&&!formalError?R.catalogSearch('rewards',title):'';
    const {back,notice}=R.catalogSetup('rewards');
    const desc=tokiBound?'Review your previously imported Shopify coupons.':'Manage the coupons and store promotions available on this channel.';
    const intro=H.head({title:'Coupons',desc,back,actions,search});
    if(formalError)return intro+'<div role="alert"><p>'+h(formalError)+'</p>'+btn('Try again','cp-formal-retry')+
      (formalError.startsWith('Sign in')?H.link('Sign in','/login'):'')+'</div>';
    if(!formalCatalog)return intro+'<p role="status" data-real-coupons>Loading coupons…</p>';
    const detail=q.get('detail');
    if(amazon&&detail&&(formalCatalog.coupons.some(row=>row.id===detail)||amazonResources?.discount(detail)))
      queueMicrotask(()=>{if(H.ctx.path===route&&H.ctx.query.get('detail')===detail&&!element('overlay').open)formalDetail(detail);});
    const archivedCount=formalCatalog.coupons.filter(row=>row.archivedAt).length;
    const archiveToggle=!amazon&&archivedCount?btn(archivedView?'Back to current coupons':'Archived ('+archivedCount+')','cp-archive-view'):'';
    const cols=amazon?amazonCouponHeaders:[couponCode,couponType,couponDetails,couponSource,couponUnlocks,
      ...(tokiBound?[['Status','New claims are closed while Toki manages rewards.'],couponUsage]:
        [['Shopify status','Last synced discount status in Shopify.'],couponStatus,couponUsage,['Actions','Manage the discount or archive it in Hommio.']])];
    const amazonDiscounts=amazon?(amazonResources?.couponRows()||[]):[];
    const rows=formalCatalog.coupons.filter(row=>amazon||Boolean(row.archivedAt)===Boolean(archivedCount&&archivedView)).filter(row=>!amazonDiscounts.some(discount=>discount.id===row.externalId||discount.id===row.id)).map(row=>{
      const header='<strong>'+h(row.title)+'</strong>';
      const display=row.shopifyDisplay;
      const cells=amazon?[header,h(row.externalId),H.badge(formalStatus(row)),h(row.schedule||'—'),h(row.asins.join(', ')||'—'),'—']:
        [displayCodes(display),displayType(display),displayList(display?.details),
          couponSourceLabel(row.importSource==='excel'?'Excel':'Shopify'),claimRuleCell(row,!row.archivedAt&&formalCatalog.canWrite!==false&&!claimsClosed),
          ...(tokiBound?[]:[shopifyStateCell(row)]),
          '<div class="cp-claim-state" data-claim-status="'+h(row.id)+'">'+issueStatus(row,claimsClosed)+'</div>',
          '<span data-coupon-usage="'+h(row.id)+'">'+h(usageLabel(formalCatalog.usage?.[row.id]))+'</span>',...(tokiBound?[]:[couponActions(row,claimsClosed)])];
      return {...row,name:row.title,mockFields:[],cells};
    });
    for(const discount of amazonDiscounts){
      const allow=discount.is_visible_on_fc===true;
      const cells=['<strong>'+h(discount.title)+'</strong>',h(discount.amazon_reference||discount.id),
        H.badge(discount.issue?.label||'Recorded'),h(discount.amazon_period||'—'),h(discount.eligible_asins.join(', ')||'—'),
        H.badge(allow?'Shown':'Hidden')];
      rows.push({id:discount.id,title:discount.title,name:discount.title,externalId:discount.amazon_reference||discount.id,
        asins:discount.eligible_asins,mockFields:[],cells});
    }
    const source=amazon?'<div class="cp-source">Current source <strong>'+couponSourceLabel('Amazon')+'</strong></div>':
      tokiBound?'<p class="setup-reminder">Toki manages new rewards. Previously issued Shopify coupons keep their original terms.</p>':
      claimsClosed?'<p class="setup-reminder">Toki is disconnected. Customers can’t claim new Shopify coupons. Previously issued coupons keep their original terms.</p>':'';
    const setup=needsStore?H.connectionGuide('shopify','import coupons',{
      canWrite:formalCatalog.canWrite!==false,path:shopifyConnectPath}):'';
    const codeNotice=formalCatalog.shopifyCodeNotice||(formalCatalog.needsShopifyCodes?'Loading missing Shopify coupon codes…':'');
    return intro+notice+setup+archiveToggle+(amazon?amazonResources?.status(route)||'':'<div id="cp-guidance" tabindex="-1"></div>')+(codeNotice?'<p class="small muted" role="status">'+h(codeNotice)+'</p>':'')+
      R.table('rewards',title,cols,rows,row=>row.cells,
      row=>[row.title,row.externalId,...row.asins,...(row.shopifyDisplay?.codes||[]),row.shopifyDisplay?.type,
        ...(row.shopifyDisplay?.details||[])].join(' '),source,{rowDetails:amazon,emptyMessage:amazon?undefined:'No coupons imported yet.'});
  }
  function claimRuleCell(row,canWrite){
    const mode=claimMode(row);
    const label=mode==='points'?'Points required · <strong>'+h(pointThreshold(row)?.points)+' pts</strong>':mode==='campaign'?'—':h(claimModeLabels[mode]||'Not configured');
    const other=(row.unlocks||[]).filter(rule=>rule!==pointThreshold(row));
    return '<div class="cp-display-unlocks"><span>'+label+'</span>'+
      (mode==='campaign'&&claimEligible(row)&&!formalCatalog.shopifyClaimsClosed&&!formalCatalog.tokiBound&&formalCatalog.shop!==null&&row.campaignId?'<small class="muted" data-campaign-count>Checking campaigns…</small>':'')+
      (other.length?displayList(unlockConditions({...row,unlocks:other})):'')+
      (canWrite&&pointThreshold(row)?.writable!==false?btn('Edit','cp-edit-claim-rule',{'data-id':row.id,'aria-label':'Edit claim rule'}):'')+'</div>';
  }
  let claimRuleEdit;
  H.action('cp-edit-claim-rule',el=>{
    const row=formalCatalog?.coupons.find(item=>item.id===el.dataset.id);
    if(!row||formalCatalog.canWrite===false||formalCatalog.shopifyClaimsClosed||formalCatalog.tokiBound||pointThreshold(row)?.writable===false)return;
    openClaimRule(row);
  });
  function openClaimRule(row,onSaved){
    if(row.archivedAt||pointThreshold(row)?.writable===false)return;
    const mode=claimMode(row)||'direct';
    claimRuleEdit={id:row.id,onSaved,expected:{mode:row.claimMode??null,points:pointThreshold(row)?.points??null,enabled:row.enabled??null}};
    const radios=Object.entries(claimModeLabels).map(([key,label])=>'<label class="cp-tick"><input type="radio" name="cp-claim-mode" value="'+key+'" data-change="cp-claim-mode" '+(key===mode?'checked':'')+'><span>'+h(label)+'</span></label>').join('');
    const notice=mode==='campaign'
      ?'<p class="muted">This coupon has a restricted audience. Saving a new rule replaces that restriction. Cancel to keep it.</p>':'';
    H.dialog('Claim rule','<div class="res-form"><strong>'+h(row.title)+'</strong>'+notice+radios+
      '<div id="cp-rule-points" '+(mode==='points'?'':'hidden')+'>'+field('Required points',input('cp-claim-points',pointThreshold(row)?.points||100,'number','min="1" max="2147483647" step="1"'))+'</div>'+
      tick('cp-claim-enabled','Accept new claims',row.enabled===true||!claimMode(row))+errors+'</div>',
      btn('Cancel','cp-close')+btn('Save','cp-save-claim-rule',{},'primary'));
  }
  H.action('cp-claim-mode',el=>{element('cp-rule-points').hidden=el.value!=='points';});
  H.action('cp-save-claim-rule',async el=>{
    const edit=claimRuleEdit;
    if(!edit||edit.saving||channel()!=='dtc')return;
    const mode=document.querySelector('input[name="cp-claim-mode"]:checked')?.value;
    const points=mode==='points'?Number(value('cp-claim-points')):null;
    if(mode!=='direct'&&mode!=='points')return msg('Choose a claim rule.');
    if(mode==='points'&&(!Number.isSafeInteger(points)||points<1||points>2147483647))return msg('Enter a positive whole number of points.');
    edit.saving=true;
    const enabled=check('cp-claim-enabled');
    const controls=[...element('overlay').querySelectorAll('button,input')];
    for(const control of controls)control.disabled=true;
    try{
      await formalRequest('/claim-rule',{id:edit.id,mode,points,enabled,expected:edit.expected});
      if(claimRuleEdit===edit&&element('overlay').open&&element('cp-claim-enabled'))H.close();
      H.invalidateCouponCatalog();edit.onSaved?.();H.toast('Claim rule saved.');
    }catch(error){if(claimRuleEdit===edit&&element('cp-claim-enabled'))msg(error.message);}
    finally{edit.saving=false;for(const control of controls)if(control.isConnected)control.disabled=false;}
  });
  function formalDetail(id) {
    if(channel()!=='amazon')return;
    if(H.amazonResources?.discount(id)){
      void H.amazonResources.showOffer(id).catch(error=>H.dialog('Coupon unavailable','<p>'+h(error.message)+'</p>',btn('Close','cp-close')));
      return;
    }
    const row=formalCatalog?.coupons.find(item=>item.id===id);
    if(!row){H.dialog('Coupon unavailable','<p>Check the active channel and coupon source.</p>',btn('Back to list','cp-close'));return;}
    const body=kv('Source',providers[row.source])+kv('Starts',formalDay(row.startsAt))+kv('Valid through',formalDay(row.endsAt))+
      kv('Eligible ASINs',row.asins.join(', ')||'—')+kv('Schedule',row.schedule||'—');
    H.drawer(row.title,'<div class="res-form">'+body+'</div>',btn('Close','cp-close'));
  }
  H.afterRender(({path})=>{
    if(!hosted)return;
    if(element('cp-guidance')){watchClaims(formalCatalog);groupCouponRows();}
    else if(!element('points-claim-guidance'))claimCheck=undefined;
    const isCouponPage=path===route;
    const navigation=isCouponPage&&!enteredCouponPage;
    enteredCouponPage=isCouponPage;
    if(!isCouponPage)archivedView=false;
    if(isCouponPage&&catalogDemo()){
      if(!demoCatalog&&!demoRead){
        demoRead=requestDemo().then(data=>{demoCatalog=data;},error=>{syncMessage=error.message;demoCatalog={entries:[]};})
          .finally(()=>{demoRead=null;if(H.ctx.path===route&&catalogDemo())H.render();});
      }
      return;
    }
    if(isCouponPage&&!openingImport&&!formalImport&&!formalError&&!formalRead&&(navigation||!formalCatalog))void refreshFormalCatalog();
    if(formalImport&&!importDialogOpen(formalImport))finishFormalImport(formalImport);
    if(path===importRoot+'/shopify'&&channel()==='dtc'){
      const query=new URLSearchParams(H.ctx.query);
      queueMicrotask(()=>{
        if(H.ctx.path!==path)return;
        const authorization=query.get('shopify_oauth');
        const sync=query.get('sync')==='1'||authorization==='success';
        query.delete('shopify_oauth');
        query.delete('sync');
        history.replaceState(history.state,'',H.href(route+(query.size?'?'+query:'')));
        // The direct link opens a modal. Load the underlying inventory only after the candidates.
        openingImport=true;
        try{H.render();}finally{openingImport=false;}
        void enterFormalImport(sync,authorization);
      });
    }
  });
  const importDialogOpen=state=>formalImport===state&&H.ctx.path===route&&channel()==='dtc'&&
    element('overlay').open&&element('overlay').classList.contains('cp-shopify-dialog');
  function finishFormalImport(state){
    if(formalImport!==state)return;
    formalImport=null;
    if(state.catalogChanged||(!formalCatalog&&!formalRead&&H.ctx.path===route))H.invalidateCouponCatalog();
  }
  element('overlay').addEventListener('close',()=>{
    if(formalImport&&!importDialogOpen(formalImport))finishFormalImport(formalImport);
  });
  element('overlay').addEventListener('cancel',event=>{
    if(formalImport?.submitting&&importDialogOpen(formalImport)||claimRuleEdit?.saving&&element('cp-claim-enabled'))event.preventDefault();
  });
  element('overlay').addEventListener('click',event=>{
    if((formalImport?.submitting&&importDialogOpen(formalImport)||claimRuleEdit?.saving&&element('cp-claim-enabled'))&&event.target===element('overlay')){
      event.stopImmediatePropagation();
    }
  },true);
  H.beforeNavigate(()=>Boolean(formalImport?.submitting&&importDialogOpen(formalImport)||claimRuleEdit?.saving&&element('cp-claim-enabled')));
  H.action('cp-shopify-open',()=>{if(H.ctx.path===route&&channel()==='dtc')void enterFormalImport(true);});
  async function enterFormalImport(syncOnEntry=false,authorization=null){
    if(formalImport&&!importDialogOpen(formalImport))finishFormalImport(formalImport);
    if(formalImport)return;
    const state=await loadFormalImport(false,authorization==='success',syncOnEntry);
    if(!authorization||!importDialogOpen(state)||!state.loaded||!state.canWrite)return;
    if(authorization==='success'&&state.shopifyBound)return;
    const messages={denied:'Shopify authorization was declined.',missing_discount_scope:'Shopify did not grant access to discounts.'};
    state.authorization={message:messages[authorization]||'Shopify authorization could not be completed.',canReconnect:state.shopifyBound===true};
    renderFormalImport();
  }
  async function loadFormalImport(refresh=false,afterReconnect=false,syncOnEntry=false) {
    const state=formalImport??={
      submitting:false,rows:[],canWrite:false,selected:new Set(),search:'',statusFilter:'',shopifyFilter:'active',
      syncOnEntry,afterReconnect,requireFresh:syncOnEntry,publish:true,
    };
    if(state.loading||state.submitting||state.authorizing||state.authorization)return state;
    state.loading=true;state.syncing=refresh||state.syncOnEntry;state.error='';state.syncError='';
    renderFormalImport();
    const showCandidates=payload=>{
      state.rows=payload.campaigns;
      state.canWrite=payload.canWrite??formalCatalog?.canWrite??true;
      state.shopifyBound=payload.shopifyBound;
      state.loaded=true;
    };
    try {
      if(!refresh){
        showCandidates(await formalRequest('/imports'));
        refresh=state.syncOnEntry&&state.shopifyBound===true&&state.canWrite&&
          importDialogOpen(state);
        afterReconnect=state.afterReconnect;
        state.syncOnEntry=false;
        state.afterReconnect=false;
        if(refresh)renderFormalImport();
      }
      if(refresh){
        showCandidates(await formalRequest('/imports',{action:'refresh',...(afterReconnect?{afterReconnect:true}:{})}));
        state.requireFresh=false;
        pruneShopifySelection(state);
        if(importDialogOpen(state))state.catalogChanged=true;
        else H.invalidateCouponCatalog();
      }
    }catch(error){
      if(error.code==='shopify_reauthorization_required')state.authorization=error;
      else if(refresh)state.syncError=error.message;
      else state.error=error.message.startsWith('Sign in')?error.message:H.loadError('Shopify discounts');
    }
    finally{
      state.loading=false;state.syncing=false;
      if(importDialogOpen(state)){
        renderFormalImport();
        if(!formalCatalog&&!formalRead&&!formalError&&!state.catalogChanged)void refreshFormalCatalog();
      }
    }
    return state;
  }
  function hostedImport(path) {
    const suffix=path.split('/').at(-1);
    const provider=importSources.find(source=>source.toLowerCase()===suffix);
    const header=H.head({title:'Import from '+(provider||'Shopify'),actions:H.link('Cancel',route)});
    if(channel()!=='dtc')return header+'<p>Open coupon inventory for Amazon imports.</p>'+H.link('Coupon inventory',route);
    if(path===importRoot)return H.head({title:'Import coupons',actions:H.link('Cancel',route)})+
      '<section class="panel"><div class="panel-body">'+H.link('Import from Shopify',shopifySyncPath(),{provider:'shopify',variant:'primary'})+'</div></section>';
    if(suffix==='toki')return H.head({title:'Toki membership',back:H.backLink('Back to Coupons',route)})+
      '<p>Toki manages membership levels and benefits.</p>'+H.link('View membership','/brand/resources/membership',{provider:'toki'});
    return formalPage(H.ctx.query);
  }
  function shopifyImportDisplay(row) {
    if(row.shopifyDisplay)return row.shopifyDisplay;
    const {discountType,value,currencyCode,startsAt,endsAt}=row;
    const type={free_shipping:'Free shipping',buy_x_get_y:'Buy X get Y',
      percentage:'Percentage discount',fixed_amount:'Fixed amount discount'}[discountType];
    const details=[];
    if(discountType==='percentage'&&Number.isFinite(value))details.push(value+'% off');
    if(discountType==='fixed_amount'&&Number.isFinite(value)){
      const money=/^[A-Z]{3}$/.test(currencyCode||'')?
        value.toLocaleString('en-US',{style:'currency',currency:currencyCode,currencyDisplay:'code'}):
        value.toLocaleString('en-US');
      details.push(money+' off');
    }
    const start=window.WorkspaceTime.displayDay(startsAt),end=window.WorkspaceTime.displayDay(endsAt);
    if(start)details.push('Active from '+start+(end?' to '+end:''));
    else if(end)details.push('Active through '+end);
    return {type,details};
  }
  function shopifyDiscountStatus({status,startsAt,endsAt},now) {
    const state=status?.toLowerCase();
    if(state==='expired'||Date.parse(endsAt)<=now)return 'Expired';
    if(state==='scheduled'||Date.parse(startsAt)>now)return 'Scheduled';
    if(['disabled','inactive','archived','paused'].includes(state))return 'Inactive';
    return state==='active'?'Active':state==='draft'?'Draft':'—';
  }
  function importCandidate(row,now) {
    const invalidDates=[row.startsAt,row.endsAt].some(date=>date!=null&&!Number.isFinite(Date.parse(date)));
    const status=invalidDates?'—':shopifyDiscountStatus(row,now);
    const active=status==='Active'&&!row.noAvailableCodes;
    const importKey=row.imported?'imported':active?'not-imported':'unavailable';
    return {row,status:status==='—'?'Unknown':status,active,importKey};
  }
  function pruneShopifySelection(state) {
    const now=Date.now(),before=state.selected.size;
    if(!before)return false;
    state.selected=new Set(state.rows.filter(row=>state.selected.has(row.id)&&
      importCandidate(row,now).importKey==='not-imported').map(row=>row.id));
    return before!==state.selected.size;
  }
  function verifyShopifySelection(state) {
    if(!pruneShopifySelection(state))return true;
    renderFormalImport(0);
    msg('Some selected discounts are no longer available. Review your selection before importing.');
    return false;
  }
  function shopifyDiscountTable(state, rows) {
    if(!state.rows.length)return '<p class="res-table-empty muted">'+H.providerText('No synced Shopify discounts are available.')+'</p>';
    const header=H.columnHeaders([
      ['Selection','Selects eligible coupons matching the current search and filters.',{
        class:'cp-discount-select',
        content:'<input type="checkbox" aria-label="Select all matching coupons" title="Select all matching coupons" data-change="cp-formal-select-all" disabled>'
      }],
      couponCode,couponType,couponDetails,
      ['Shopify status','The synced Shopify status and current start and end dates.'],
      ['Import status','Only active discounts with available codes can be imported. Already imported discounts cannot be selected again.']
    ]);
    const body=rows.map(({row,status,importKey},index)=>{
      const display=shopifyImportDisplay(row);
      const reference=row.id.split('/').at(-1);
      const importStatus=shopifyImportStatuses[importKey];
      const search=[row.title,reference,row.startsAt,row.endsAt,status,importStatus,display.type,
        ...(display?.codes||[]),...(display?.details||[])].join(' ').toLowerCase();
      return '<tr data-list-item="'+h(search)+'"'+(index>=shopifyImportPageSize?' hidden':'')+'><td class="cp-discount-select">'+
        '<input type="checkbox" aria-label="Select '+h(row.title||display.codes?.[0]||reference)+'" data-change="cp-formal-select" data-id="'+h(row.id)+'"'+
        (importKey==='not-imported'?'':' disabled')+'></td><td>'+displayCodes(display)+'</td><td>'+displayType(display)+'</td><td>'+displayList(display.details)+'</td>'+
        '<td>'+H.badge(status)+'</td><td>'+H.badge(importStatus)+
        (row.noAvailableCodes?'<small class="cp-display-class muted">No available codes</small>':'')+'</td></tr>';
    }).join('');
    return '<div class="table-scroll" role="region" tabindex="0" aria-label="Shopify discount list">'+
      '<table class="data-table cp-discount-table" id="cp-formal-import-discounts" aria-label="Shopify discounts">'+
      '<thead><tr>'+header+'</tr></thead><tbody>'+body+'</tbody></table></div>'+
      '<p class="res-table-empty muted" data-list-empty hidden>'+H.providerText(!rows.length&&state.shopifyFilter==='active'&&!state.statusFilter?
        'No active discounts available. Select All Shopify statuses to see past and upcoming discounts.':'No matching Shopify discounts.')+'</p>';
  }
  function renderFormalImport(page) {
    const state=formalImport;
    if(!state||H.ctx.path!==route||channel()!=='dtc')return;
    const overlay=element('overlay');
    const open=importDialogOpen(state);
    const scroll=open?overlay.querySelector('.overlay-body').scrollTop:0;
    const currentPage=open?Number(element('cp-formal-import')?.querySelector('[data-list-size]')?.dataset.listPage)||0:0;
    const focused=open&&overlay.contains(document.activeElement)?document.activeElement.id:'';
    const ready=Boolean(state?.loaded);
    const now=Date.now();
    const rows=ready?state.rows.map(row=>importCandidate(row,now)).filter(({status,active,importKey})=>
      (!state.shopifyFilter||(state.shopifyFilter==='active'?active:status===discountStatuses[state.shopifyFilter]))&&
      (!state.statusFilter||importKey===state.statusFilter)):[];
    const canImport=ready&&state.canWrite;
    const integration=ready&&state.shopifyBound===false&&canImport?
      H.link('Connect Shopify',shopifyConnectPath,{variant:'primary',provider:'shopify'}):'';
    const refresh=canImport&&state.shopifyBound===true?btn('Sync coupons','cp-formal-import-refresh',{
      disabled:state.loading||state.submitting||Boolean(state.authorization),'aria-busy':state.loading?'true':null,
    }):'';
    const search=ready?H.pageSearch('Search coupons','cp-formal-import-search',{value:state.search,attrs:{'aria-controls':'cp-formal-import-discounts'}}):'';
    const filter=(id,label,options,current)=>'<select id="'+id+'" aria-label="'+label+'" aria-controls="cp-formal-import-discounts" data-change="'+id+'">'+
      Object.entries(options).map(([value,name])=>'<option value="'+value+'"'+(current===value?' selected':'')+'>'+name+'</option>').join('')+'</select>';
    const filters=ready?filter('cp-formal-shopify-status','Shopify status',discountStatuses,state.shopifyFilter)+
      filter('cp-formal-import-status','Import status',shopifyImportStatuses,state.statusFilter):'';
    const loading='<p role="status">'+H.providerText(state?.syncing?'Syncing Shopify discounts…':'Loading Shopify discounts…')+'</p>';
    const notice=state?.authorization||state?.syncError?'<div class="panel-body stack"><p role="alert">'+
      h(state.authorization?.message||state.syncError)+'</p>'+
      (state.requireFresh?'<p class="muted">Showing saved discounts. Sync successfully before selecting coupons.</p>':'')+
      (state.authorization?.canReconnect&&canImport?
        '<div class="toolbar">'+btn('Reconnect Shopify','cp-formal-import-reconnect')+'</div>':'')+'</div>':'';
    const content=ready?(state.loading&&state.syncing?'<div class="panel-body">'+loading+'</div>':'')+notice+shopifyDiscountTable(state,rows):'<div class="panel-body stack">'+(state?.error?
      '<p role="alert">'+H.providerText(state.error)+'</p><div class="toolbar">'+btn('Try again','cp-formal-import-retry')+'</div>':loading)+'</div>';
    const confirm=canImport?btn('Confirm import','cp-formal-import',{disabled:state.loading||state.requireFresh||Boolean(state.authorization)||!state.selected.size},'primary'):'';
    const controls=ready?'<div class="cp-shopify-import-controls">'+filters+search+integration+refresh+'</div>':'';
    const body='<div class="cp-shopify-import">'+controls+'<section id="cp-formal-import">'+
      (state?.catalogChanged&&!state.loading&&!notice?H.guide('Discounts and coupon codes synced. Close this window to check availability in Coupons.','','success'):'')+
      content+(ready?errors+H.listFooter(rows.length,'coupon',{size:shopifyImportPageSize}):'')+'</section></div>';
    const publish=ready&&canImport?tick('cp-import-publish','Publish without points',state.publish,'data-change="cp-import-publish" '+(state.submitting?'disabled':'')):'';
    H.dialog('Import from Shopify',body,publish+btn('Cancel','cp-close',{disabled:state.submitting})+confirm);
    overlay.classList.add('cp-shopify-dialog');
    if(ready)H.filterList(element('cp-formal-import'),state.search,page??currentPage);
    updateShopifyImportControls();
    if(focused)element(focused)?.focus({preventScroll:true});
    overlay.querySelector('.overlay-body').scrollTop=scroll;
  }
  function updateShopifyImportControls() {
    const state=formalImport,root=element('cp-formal-import');
    const all=root?.querySelector('[data-change="cp-formal-select-all"]');
    if(!state||!all)return [];
    const unavailable=state.submitting||state.loading||Boolean(state.authorization);
    const selectionUnavailable=unavailable||state.requireFresh;
    const term=root.querySelector('[data-list-size]')?.dataset.listTerm??'';
    const rows=new Map(state.rows.map(row=>[row.id,row])),now=Date.now();
    const matching=[];
    for(const input of root.querySelectorAll('[data-change="cp-formal-select"]')){
      const row=rows.get(input.dataset.id);
      const {importKey}=importCandidate(row,now);
      const available=state.canWrite&&importKey==='not-imported';
      input.disabled=!available||selectionUnavailable;
      input.checked=state.selected.has(row.id);
      input.closest('td').title=available?'':shopifyImportStatuses[importKey];
      if(available&&input.closest('tr').dataset.listItem.includes(term))matching.push(input);
    }
    const selected=matching.filter(input=>input.checked).length;
    all.disabled=selectionUnavailable||!matching.length;
    all.checked=matching.length>0&&selected===matching.length;
    all.indeterminate=selected>0&&selected<matching.length;
    const confirm=document.querySelector('[data-do="cp-formal-import"]');
    if(confirm){
      confirm.disabled=selectionUnavailable||!state.selected.size;
      if(state.submitting)confirm.setAttribute('aria-busy','true');
      else confirm.removeAttribute('aria-busy');
    }
    const refresh=document.querySelector('[data-do="cp-formal-import-refresh"]');
    if(refresh)refresh.disabled=unavailable;
    const publish=element('cp-import-publish');
    if(publish)publish.disabled=state.submitting;
    for(const control of element('overlay').querySelectorAll('[data-do="shell-close"], [data-do="cp-close"]'))
      control.disabled=state.submitting;
    return matching;
  }
  H.action('cp-formal-import-retry',()=>loadFormalImport());
  H.action('cp-import-publish',el=>{if(formalImport)formalImport.publish=el.checked;});
  H.action('cp-formal-import-refresh',()=>loadFormalImport(true));
  H.action('cp-formal-import-reconnect',async button=>{
    const state=formalImport;
    if(!state?.authorization?.canReconnect||state.authorizing)return;
    state.authorizing=true;button.disabled=true;button.setAttribute('aria-busy','true');
    element('cp-error').hidden=true;
    try{await H.startShopifyCouponReconnect();}
    catch(error){
      state.authorizing=false;button.disabled=false;button.removeAttribute('aria-busy');
      if(formalImport===state)msg(error.message);
    }
  });
  H.action('cp-formal-import-search',el=>{
    formalImport.search=el.value;
    H.filterList(element('cp-formal-import'),formalImport.search);
    updateShopifyImportControls();
  });
  H.action('cp-formal-import-status',el=>{
    formalImport.statusFilter=el.value;
    renderFormalImport(0);
    element(el.id)?.focus({preventScroll:true});
  });
  H.action('cp-formal-shopify-status',el=>{
    formalImport.shopifyFilter=el.value;
    renderFormalImport(0);
    element(el.id)?.focus({preventScroll:true});
  });
  H.action('cp-formal-select',el=>{
    if(el.checked)formalImport.selected.add(el.dataset.id);else formalImport.selected.delete(el.dataset.id);
    if(verifyShopifySelection(formalImport))updateShopifyImportControls();
  });
  H.action('cp-formal-select-all',el=>{
    const checked=el.checked;
    for(const input of updateShopifyImportControls()){
      if(checked)formalImport.selected.add(input.dataset.id);else formalImport.selected.delete(input.dataset.id);
    }
    updateShopifyImportControls();
  });
  H.action('cp-formal-import',async()=>{
    const state=formalImport;
    if(!state||!state.canWrite||!importDialogOpen(state)||state.submitting||state.loading||state.requireFresh||state.authorization)return;
    if(!verifyShopifySelection(state)||!state.selected.size)return;
    const selected=[...state.selected];
    state.submitting=true;
    updateShopifyImportControls();
    element('cp-error').hidden=true;
    let imported=0;
    try{
      const setup=H.setup?.capture('coupons');
      for(let start=0;start<selected.length;start+=shopifyImportBatchSize){
        const ids=selected.slice(start,start+shopifyImportBatchSize);
        const batch=await formalRequest('/imports',{action:'import',ids,publish:state.publish});
        imported+=batch.imported;
        state.catalogChanged=true;
        if(!importDialogOpen(state)){H.invalidateCouponCatalog();return;}
        const completed=new Set(ids);
        for(const row of state.rows){
          if(completed.has(row.id)){row.imported=true;state.selected.delete(row.id);}
        }
      }
      if(imported>0&&await H.setup?.complete('coupons',undefined,setup))return;
      H.close();finishFormalImport(state);H.toast(imported+' coupons imported.');
    }catch(error){
      if(importDialogOpen(state)){
        if(error.code==='shopify_reauthorization_required'){
          state.authorization=error;
        }
        renderFormalImport();
        if(state.authorization){
          if(imported)msg(imported+' coupons imported before authorization failed.');
        }else msg((imported?imported+' coupons imported. ':'')+error.message);
      }
    }finally{
      state.submitting=false;
      if(importDialogOpen(state))updateShopifyImportControls();
    }
  });
  const accounts=[{id:'US',name:'Fieldwork US',marketplace:'US',domain:'www.amazon.com'},{id:'CA',name:'Fieldwork Canada',marketplace:'CA',domain:'www.amazon.ca'}];
  const sampleCatalog=[
    ['AMZ-US-1','Daybreak blend','B0DH4T156M','US'],['AMZ-US-2','La Mesa single origin','B012345678','US'],
    ['AMZ-CA-1','Daybreak blend','B0DH4T156M','CA']].map(([id,name,asin,accountId])=>({id,name,asin,accountId,marketplace:accountId,url:'https://'+accounts.find(a=>a.id===accountId).domain+'/dp/'+asin}));
  H.amazonAccounts=()=>H.get('amazon-accounts',accounts);
  H.amazonCatalog=()=>H.get('amazon-catalog',sampleCatalog);
  const account=id=>H.amazonAccounts().find(a=>a.id===id);
  const asinUrl=(accountId,asin)=>'https://'+(account(accountId)?.domain||'www.amazon.com')+'/dp/'+encodeURIComponent(asin);
  const seedAmazon={id:'AMZ-COUPON-01',name:'Daybreak refill coupon',source:'Amazon',starts:'2026-11-01',expires:'2027-03-31',status:'Active',enabled:true,accountId:'US',asins:['B0DH4T156M'],productIds:['AMZ-US-1'],visible:true,benefitSummary:'10% off',url:asinUrl('US','B0DH4T156M'),sample:true};
  const seedToki={id:'TOKI-01',name:'Coffee club member reward',source:'Toki',starts:'2026-11-01',expires:'2027-03-31',status:'Active',enabled:true,url:'https://fieldwork.example/toki/rewards/coffee-club',sample:true};
  const seedPromo=()=>channel()==='amazon'
    ?{id:'AMZ-PROMO-01',name:'Winter coffee refill',source:'Amazon',accountId:'US',productIds:['AMZ-US-1'],mode:'single_use',enabled:true,visible:true,starts:'2026-11-01',expires:'2027-03-31',benefitSummary:'15% off',url:asinUrl('US','B0DH4T156M'),codes:[{code:'CUP-001',status:'available'},{code:'CUP-002',status:'claimed'}],sample:true}
    :{id:'DTC-PROMO-01',name:'Roastery bundle offer',source:'Store promotion',enabled:true,visible:true,starts:'2026-11-01',expires:'2027-03-31',url:'https://fieldwork.example/collections/coffee',benefitSummary:'Save 10% on a bundle',sample:true};
  H.couponSource=()=>channel()==='amazon'?'Amazon':H.connected?.('toki')?'Toki':'Shopify';
  const alternate=source=>H.get('coupon-library-'+source,[source==='Toki'?seedToki:seedAmazon]);
  const promotions=()=>H.get('coupon-promotions',[seedPromo()]);
  H.couponRows=(type,saved)=>{
    if(hosted)return type==='rewards'?(formalCatalog?.coupons||[]).map(row=>({...row,name:row.title,source:providers[row.source],expires:row.endsAt,mockFields:[]})):[];
    if(type==='promotions')return promotions();
    const source=H.couponSource();
    if(source!=='Shopify')return alternate(source);
    return saved.filter(r=>r.source==='Shopify'||r.source==='Excel');
  };
  const live=(r,onDay=day)=>r.enabled!==false && r.visible!==false && (r.inventory==null||Number(r.inventory)>0) &&
    (!r.starts||window.WorkspaceTime.day(r.starts)<=onDay)&&(!r.expires||window.WorkspaceTime.day(r.expires)>=onDay) &&
    (r.mode!=='single_use'||r.codes?.some(item=>item.status==='available'));
  H.campaignOffers=(kind,onDay=day)=>H.resources(kind==='store_promotion'?'promotions':'rewards').filter(row=>live(row,onDay));
  const find=id=>H.resources('rewards').find(r=>r.id===id);
  const sourceStatus=(r,onDay=day)=>r.enabled===false?'Unavailable':r.expires && window.WorkspaceTime.day(r.expires)<onDay?'Expired':
    r.starts && window.WorkspaceTime.day(r.starts)>onDay?'Scheduled':r.inventory!=null && Number(r.inventory)<=0?'Out of stock':r.status||'Available';
  const close=()=>R.closeDetail();
  H.action('cp-close',close);
  function refreshProvider(){
    const source=H.couponSource();
    if(source==='Shopify'){H.go(importDestination('Shopify'));return;}
    const seed=source==='Toki'?seedToki:seedAmazon,list=alternate(source);
    const next=[...list];const i=next.findIndex(r=>r.id===seed.id);
    if(i>=0) next[i]={...next[i],name:seed.name,starts:seed.starts,expires:seed.expires,status:seed.status};
    else next.push({...seed});
    H.set('coupon-library-'+source,next);H.set('setup-rewards',true);H.render();H.toast(source+' coupon list refreshed.');
  }
  H.action('cp-sync',refreshProvider);
  const importSources = ['Shopify', 'Excel', 'Toki'];
  const visibleImportSources = hosted ? importSources.filter(source=>source!=='Excel') : importSources;
  const importRoot = route + '/import';
  const setupQuery = () => H.ctx.query.get('setup') === '1' ? '?setup=1' : '';
  const importPath = source => importRoot + '/' + source.toLowerCase() + setupQuery();
  const shopifySyncPath = () => importPath('Shopify')+(setupQuery()?'&':'?')+'sync=1';
  function importDestination(source) {
    const path = importPath(source);
    if (hosted || source === 'Excel' || H.connected(source.toLowerCase())) return path;
    return '/brand/settings/integrations/' + source.toLowerCase() + '?returnTo=' + encodeURIComponent(path);
  }
  function importMenu() {
    const links = visibleImportSources.map(source=>'<a href="'+h(H.href(importDestination(source)))+'">'+H.providerLogo(source)+h(source)+'</a>').join('');
    return '<details class="cp-import-menu"><summary role="button" class="btn primary">Import coupons' + H.icon('chevron-down', 14) +
      '</summary><nav aria-label="Coupon import sources">' + links + '</nav></details>';
  }
  document.addEventListener('click', event => {
    const menu = document.querySelector('.cp-import-menu[open]');
    if (menu && !menu.contains(event.target)) menu.open = false;
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const menu = document.querySelector('.cp-import-menu[open]');
    if (menu) { menu.open = false; menu.querySelector('summary').focus(); }
  });

  const tokiFeed = [seedToki, {...seedToki, id:'TOKI-02', name:'Weekend member reward', url:'https://fieldwork.example/toki/rewards/weekend'}];
  const importPageSize = 25;
  let selection;
  const couponKey = row => row.code ? row.code.toUpperCase() : row.id;
  const savedCoupons = source => source === 'Toki' ? alternate(source) : H.get('resource-rewards', R.seed());
  H.pointsCoupons = () => savedCoupons('Shopify').filter(row=>row.source==='Shopify'||row.source==='Excel');
  H.pointsCouponAvailability = row => {
    const today = window.WorkspaceTime.day(Date.now()), status = sourceStatus(row,today);
    if(!['Available','Active'].includes(status)) return status;
    return live(row,today) ? 'Available' : 'Unavailable';
  };
  const unlockSummary = (row,rule) => rule?.requiredPoints!=null
    ? rule.requiredPoints+' points'+(rule.enabled?'':' · Inactive')
    : row.source==='Excel' && !/^\d+\s+points?$/i.test(row.condition?.trim()||'') && row.condition || 'Set in Points';
  function selectionPage(path) {
    if(hosted&&path!==importRoot+'/excel')return hostedImport(path);
    if(hosted&&channel()!=='dtc')return hostedImport(path);
    const source = importSources.find(name => path === importRoot + '/' + name.toLowerCase());
    const back = route + setupQuery();
    const destination = channel() !== 'dtc' || !source ? back : importDestination(source);
    if (!source || destination !== importPath(source)) {
      queueMicrotask(() => {
        if (H.ctx.path !== path) return;
        history.replaceState(history.state, '', H.href(destination));
        H.render();
      });
      return '';
    }
    if (!selection || selection.source !== source) {
      const rows = source === 'Shopify' ? R.shopifyCoupons() : source === 'Toki' ? tokiFeed : [];
      selection = {source, rows, selected:new Set(), imported:new Set(savedCoupons(source).map(couponKey)), term:'', page:0};
    }
    const upload = source === 'Excel' ? '<section class="panel cp-import-upload">' +
      field('Excel workbook','<input type="file" id="res-workbook" accept=".xlsx" data-change="cp-import-file" aria-describedby="cp-file-guide">') +
      '<p id="cp-file-guide" class="small muted">Choose an .xlsx file up to 4 MB with Name, Code, Inventory and Validity columns.</p>' +
      (hosted?'':btn('Use example rows','cp-import-example',{},'ghost')) + '</section>' : '';
    return H.head({title:'Import from ' + source, actions:H.link('Cancel',back) +
      btn('Confirm import','cp-import-confirm',{disabled:!selection.selected.size},'primary')}) + upload +
      '<div id="cp-import-message" role="status"></div>' + errors +
      '<section id="cp-import-list" class="panel cp-import-list"' + (selection.rows.length ? '' : ' hidden') + '>' +
      '<div class="panel-head"><label class="cp-import-search">' + H.icon('search',16) +
      '<input type="search" aria-label="Search coupons" placeholder="Search coupons" data-input="cp-import-search" value="' + h(selection.term) + '"></label>' +
      '<span id="cp-import-origin">' + (source === 'Excel' ? '' : mock('Sample '+source+' coupons in this workspace.')) +
      '</span></div><div id="cp-import-results"></div></section>';
  }
  H.page(importRoot, selectionPage);
  H.afterRender(({path}) => {
    if (selection && element('cp-import-results') && path.startsWith(importRoot + '/')) renderCandidates();
    else { selection = null; proposedWorkbook = null; }
  });
  function visibleCandidates() {
    const d = selection, search = d.term.trim().toLowerCase();
    const rows = search ? d.rows.filter(r => (r.name+' '+couponKey(r)).toLowerCase().includes(search)) : d.rows;
    const start = d.page * importPageSize;
    return {total:rows.length, rows:rows.slice(start,start + importPageSize), start};
  }
  function renderCandidates() {
    const d = selection, {rows,total,start} = visibleCandidates();
    element('cp-import-list').hidden = !d.rows.length;
    if (!d.rows.length) { updateSelection(); return; }
    const toki = d.source === 'Toki';
    const table = rows.length ? '<div class="table-scroll cp-import-scroll" role="region" tabindex="0" aria-label="Coupon import candidates"><table class="data-table"><thead><tr>'+
      H.columnHeaders([
        ['Selection','Selects the coupons displayed on this page.',{content:'<input type="checkbox" aria-label="Select this page" data-change="cp-import-all">'}],
        ['Coupon','The name of the coupon or reward available to import.'],
        toki?['Reward ID','The unique ID of the reward in Toki.']:couponCode,
        toki?['Status','The current availability state recorded for the reward.']:
          ['Inventory','The number of redemptions available to import.'],
        ['Valid through','The recorded expiry date of the coupon or reward.'],
        ['Import action','Whether import will create a new coupon or update an existing one.']
      ])+
      '</tr></thead><tbody>' + rows.map(row => {
        const key = couponKey(row);
        return '<tr><td><input type="checkbox" aria-label="' + h('Select '+row.name) + '" data-change="cp-import-row" data-key="' + h(key) +
          '" ' + (d.selected.has(key)?'checked':'') + '></td><th scope="row">' + h(row.name) + '</th><td><code>' + h(row.code || row.id) + '</code></td><td' + (toki?' class="table-status"':'') + '>' +
          h(toki ? row.status : row.inventory.toLocaleString('en-US')) + '</td><td>' + h(row.expires) + '</td><td>' +
          (d.imported.has(key)?'Update existing':'Add to library') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="panel-body">No matching coupons.</p>';
    const paging = total > importPageSize ? '<div class="cp-import-pages">' +
      btn('Previous','cp-import-page',{'data-step':-1,disabled:start===0}) + '<span>' + (start+1)+'–'+(start+rows.length)+' of '+total+' coupons</span>' +
      btn('Next','cp-import-page',{'data-step':1,disabled:start+rows.length>=total}) + '</div>' : H.listFooter(total,'coupon',{size:null});
    element('cp-import-results').innerHTML = table + '<div class="cp-import-footer"><span role="status" id="cp-selection-count"></span>' + paging + '</div>';
    updateSelection();
  }
  function updateSelection() {
    const d = selection;
    const counter = element('cp-selection-count');
    if (counter) counter.textContent = d.selected.size + ' selected';
    const submit = document.querySelector('[data-do="cp-import-confirm"]');
    if (submit) submit.disabled = !d.selected.size;
    const boxes = [...document.querySelectorAll('[data-change="cp-import-row"]')];
    const all = document.querySelector('[data-change="cp-import-all"]');
    if (all) {
      const checked = boxes.filter(box => box.checked).length;
      all.checked = checked > 0 && checked === boxes.length;
      all.indeterminate = checked > 0 && checked < boxes.length;
    }
  }
  H.action('cp-import-search', el => { selection.term = el.value; selection.page = 0; renderCandidates(); });
  H.action('cp-import-page', el => { selection.page += Number(el.dataset.step); renderCandidates(); });
  H.action('cp-import-row', el => {
    if (el.checked) selection.selected.add(el.dataset.key);
    else selection.selected.delete(el.dataset.key);
    updateSelection();
  });
  H.action('cp-import-all', el => {
    document.querySelectorAll('[data-change="cp-import-row"]').forEach(box => {
      box.checked = el.checked;
      if (el.checked) selection.selected.add(box.dataset.key);
      else selection.selected.delete(box.dataset.key);
    });
    updateSelection();
  });
  function replaceWorksheet(rows) {
    const d = selection;
    d.rows = rows;
    d.page = 0;
    d.term = '';
    d.selected.clear();
    document.querySelector('[data-input="cp-import-search"]').value = '';
    element('cp-error').hidden = true;
    element('cp-import-message').replaceChildren();
    element('cp-import-origin').replaceChildren();
    proposedWorkbook = null;
    renderCandidates();
  }
  H.action('cp-import-example', () => {
    selection.file = null;
    element('res-workbook').value = '';
    replaceWorksheet([R.exampleCoupon()]);
    element('cp-import-origin').innerHTML = mock('Example workbook rows.');
  });
  H.action('cp-import-file', async el => {
    const d = selection, file = el.files[0];
    d.file = file;
    replaceWorksheet([]);
    if (!file) return;
    const current = () => selection === d && d.file === file && el.isConnected;
    element('cp-import-message').textContent = 'Reading workbook…';
    try {
      const rows = await R.readWorkbook(file);
      if (current()) replaceWorksheet(rows);
    } catch (error) {
      if (!current()) return;
      let amazon;
      try { amazon = await parseFile(file, 'parseAmazonCouponWorkbook'); } catch { /* Use the DTC worksheet error below. */ }
      if (!current()) return;
      const message = element('cp-import-message');
      if (amazon) {
        const {fileBase64,...parsed} = amazon;
        proposedWorkbook = parsed;
        message.innerHTML = '<div class="callout">Amazon Coupon workbook detected · '+h(parsed.rows.length)+' coupons. '+
          btn('Review in Amazon channel','cp-transfer')+'</div>';
      } else { message.replaceChildren(); msg(error.message || 'Could not read the workbook.'); }
    }
  });
  H.action('cp-import-confirm', async el => {
    const d = selection;
    if (!d || !d.selected.size) return;
    const dest = importDestination(d.source);
    if (dest !== importPath(d.source)) { H.go(dest); return; }
    const items = d.rows.filter(row => d.selected.has(couponKey(row)));
    if(hosted&&d.source==='Excel'){
      el.disabled=true;
      try {
        const setup=H.setup?.capture('coupons');
        const rows=items.map(({name,code,inventory,expires})=>({name,code,inventory,expires}));
        const {imported}=await formalRequest('/imports/excel',{rows});
        formalCatalog=null;
        if(imported>0&&await H.setup?.complete('coupons',undefined,setup))return;
        H.go(route);H.toast(imported+' coupons imported.');
      } catch(problem){msg(problem.message);}
      finally{if(el.isConnected)el.disabled=false;}
      return;
    }
    try {
      if (d.source === 'Toki') {
        const next = new Map(savedCoupons('Toki').map(row => [row.id,row]));
        for (const row of items) next.set(row.id,{...next.get(row.id),...row});
        H.set('coupon-library-Toki',[...next.values()],{requirePersistence:true});
      } else R.importCoupons(items,d.source);
    } catch (error) {
      const hint = error.name === 'QuotaExceededError' ? 'Try selecting fewer coupons or freeing up browser storage.' : 'Check browser storage permissions and try again.';
      msg('Could not save these coupons. '+hint);
      return;
    }
    H.set('setup-rewards',true);
    H.go(route + setupQuery());
    const otherLibrary = d.source !== 'Toki' && H.couponSource() === 'Toki';
    H.toast(items.length + (items.length === 1 ? ' coupon imported' : ' coupons imported') +
      (otherLibrary ? ' into the Shopify library. Inventory is showing Toki.' : '.'));
  });

  function page(q){
    if(hosted)return formalPage(q);
    const src=H.couponSource();
    if(src==='Amazon')resumeAmazonReview();
    const title=src==='Amazon'?'Amazon coupon inventory':'Coupon inventory';
    const {back,notice}=R.catalogSetup('rewards');
    const intro=H.head({title:'Coupons',desc:'Manage the coupons and store promotions available on this channel.',back,
      search:R.catalogSearch('rewards',title),
      actions:(src==='Amazon'?H.button('Import Amazon Coupon','cp-amazon-start',{variant:'primary',provider:'amazon'}):importMenu())+
      (src!=='Shopify'?btn('Sync '+src+' coupons','cp-sync'):'')+(channel()==='amazon'?btn('Manage promotions','cp-promotions'):'')});
    const detail=q.get('detail');
    if(detail)queueMicrotask(()=>{if(H.ctx.path===route&&H.ctx.query.get('detail')===detail)showDetail(detail);});
    if(q.get('offer')==='promotions')queueMicrotask(()=>{if(H.ctx.path===route&&H.ctx.query.get('offer')==='promotions')showPromotions();});
    const couponTitle=['Coupon','The name of the coupon in this inventory.'];
    const validity=['Validity','The recorded date through which the coupon remains valid.'];
    const status=['Status','Whether the coupon is currently available to redeem.'];
    const columns=src==='Amazon'?amazonCouponHeaders:src==='Toki'?[couponTitle,couponSource,status,validity]:[
      couponTitle,couponCode,couponSource,['Inventory','The number of available redemptions recorded for this coupon.'],
      validity,couponUnlocks,status
    ];
    const scope=mock('Source records and provider sync use the local sample workspace.');
    const toolbar='<div class="cp-source">Current source <strong>'+couponSourceLabel(src)+'</strong> '+scope+'</div>';
    const list=H.resources('rewards');
    const rules=src==='Shopify'?new Map(H.pointsCouponRules().map(rule=>[rule.couponId,rule])):null;
    const displayed=r=>{
      const first='<strong>'+h(r.name)+'</strong> '+(r.sample?scope:'');
      if(src==='Amazon')return [first,h(r.id),H.badge(sourceStatus(r)),h(r.starts+' – '+r.expires),h(r.asins.join(', ')),H.badge(r.visible?'Shown':'Hidden')];
      if(src==='Toki')return [first,couponSourceLabel(src),H.badge(sourceStatus(r)),h(r.expires)];
      return [first,'<code>'+h(r.code)+'</code>',couponSourceLabel(r.source),h(r.inventory),h(r.expires),h(unlockSummary(r,rules.get(r.id))),H.badge(sourceStatus(r))];
    };
    return intro+notice+R.table('rewards',title,columns,list,displayed,r=>[r.name,r.code,r.id,r.asins?.join(' ')].join(' '),toolbar);
  }
  function showDetail(id){
    if(hosted){formalDetail(id);return;}
    const row=find(id);
    if(!row){H.dialog('Coupon unavailable','<p>Check the active channel and coupon source.</p>',btn('Back to list','cp-close'));return;}
    const src=H.couponSource();
    const foot=btn('Cancel','cp-close');
    let content='',actions='';
    if(src==='Amazon'){
      content=kv('Selling account',account(row.accountId)?.name)+kv('Promotion ID',row.id)+kv('Status',sourceStatus(row))+kv('Schedule',row.starts+' – '+row.expires)+kv('Discount',row.benefitSummary)+kv('FC display',row.visible?'Shown':'Hidden')+
        (row.budget!=null?kv('Budget',row.budget):'')+(row.couponType?kv('Coupon type',row.couponType):'')+
        (row.onePerCustomer!=null?kv('One per buyer',row.onePerCustomer?'Yes':'No'):'')+(row.targetedSegment?kv('Target buyers',row.targetedSegment):'')+
        (row.stackingConfiguration?kv('Stacked promotions',row.stackingConfiguration):'')+
        kv('Eligible ASINs',row.asins.join(', '))+row.asins.map(asin=>urlLink('Open ASIN '+asin,asinUrl(row.accountId,asin))).join('')+
        (row.unmapped?.length?kv('Unmapped columns',row.unmapped.join(', ')):'');
      actions=btn('FC display & matching','cp-amazon-edit',{'data-id':id})+btn('Close','cp-close');
    }else if(src==='Toki'){
      content=kv('Source','Toki')+kv('Status',row.status)+kv('Validity',row.starts+' – '+row.expires)+urlLink('Use in Toki',row.url);
      actions=btn('Close','cp-close');
    }else{
      const rule=H.pointsCouponRule(id);
      const condition=row.source==='Excel' && !rule
        ? field('Unlock conditions',input('cp-condition',row.condition))
        : kv('Unlock threshold',unlockSummary(row,rule))+H.link('Manage in Points','/brand/resources/points');
      content='<div class="res-ticket"><strong>'+h(row.code)+'</strong>'+H.badge(row.source)+'</div>'+kv('Starts',row.starts||'2026-11-01')+kv('Valid through',row.expires)+
        tick('cp-enabled','Available for redeem',row.enabled!==false)+field('Stock',input('cp-stock',row.inventory,'number','min="0" step="1" required'))+
        condition+
        field('Redirect URL',input('cp-url',row.url,'url'));
      actions=foot+H.actionMenu(row.name,row.source==='Shopify'?btn('Sync codes','cp-codes',{'data-id':id}):'',
        btn('Save changes','cp-save',{'data-id':id},'primary'));
    }
    const tag=row.sample?mock('Example provider record.'):mock(H.resourceMockScope?.('rewards',row));
    H.drawer(row.name,'<div class="res-form">'+tag+content+R.refs('rewards',id)+errors+'</div>',actions);
  }
  H.couponUI={openClaimRule,issueStatus,formalRequest,issueFor,claimMode,page,detail:showDetail,redemptionEligible,pointThreshold,watchClaims};
  H.action('cp-detail',el=>showDetail(el.dataset.id));
  H.action('cp-save',el=>{
    const row=find(el.dataset.id);if(!row||H.couponSource()!=='Shopify')return;
    const stock=value('cp-stock'),condition=value('cp-condition');
    if(!/^\d+$/.test(stock)||!Number.isSafeInteger(+stock))return msg('Stock must be a non-negative whole number.');
    if(element('cp-condition')&&!condition)return msg('Enter an unlock condition.');
    if(element('cp-condition')&&/^\d+\s+points?$/i.test(condition))return msg('Set points thresholds in Points.');
    try{if(!['https:','http:'].includes(new URL(value('cp-url')).protocol))throw Error();}catch{return msg('Enter a valid http or https destination URL.');}
    const changes={enabled:check('cp-enabled'),inventory:+stock,url:value('cp-url'),...(element('cp-condition')?{condition}:{})};
    const updated={...row,...changes,mockFields:R.mockFields(row).filter(key=>!(key in changes)||row[key]===changes[key])};
    H.set('resource-rewards',H.resources('rewards').map(r=>r.id===row.id?updated:r));close();H.toast('Coupon saved.');
  });

  // A promotion and its code pool are different objects. Shopify coupon keys stay
  // namespaced by coupon, so importing the coupon never silently imports its codes.
  let codeDraft;
  const seedCodes=row=>(row.id==='RWD-002'?[row.code]:[1,2,3,4].map(i=>row.code+'-'+String(i).padStart(3,'0'))).map((code,i)=>({code,synced:i<2,status:i===0?'redeemed':i===1?'assigned':null,sample:true}));
  const syncLocked=c=>c.synced&&!['assigned','available'].includes(c.status);
  const codePageSize=25;
  const filteredCodes=d=>d.rows.filter(c=>d.filter==='all'||!c.synced);
  const pageCodes=d=>filteredCodes(d).slice(d.page*codePageSize,(d.page+1)*codePageSize);
  function showCodes(id,reset=true){
    const row=find(id);if(!row||row.source!=='Shopify'||H.couponSource()!=='Shopify')return;
    if(reset){const codes=H.get('coupon-codes-'+id,seedCodes(row));codeDraft={id,rows:codes,selected:new Set(codes.filter(c=>c.synced).map(c=>c.code)),filter:'all',page:0,feedback:''};}
    const d=codeDraft,pages=Math.max(1,Math.ceil(filteredCodes(d).length/codePageSize));d.page=Math.min(d.page,pages-1);
    const visible=pageCodes(d),connected=Boolean(H.connected?.('shopify'));
    const list=visible.map(c=>{
      const checked=d.selected.has(c.code),status=checked===c.synced?(c.synced?'Synced':'Not synced'):checked?'Pending sync':'Pending remove';
      return '<label class="cp-code-row"><input type="checkbox" aria-label="'+h(c.code)+'" data-change="cp-code-toggle" data-code="'+h(c.code)+'" '+(checked?'checked ':'')+(syncLocked(c)||!connected?'disabled':'')+'><code>'+h(c.code)+'</code>'+H.badge(status)+(c.status?' <small>FC · '+H.badge(c.status)+'</small>':'')+(c.sample?mock('Sample Shopify code and FC status.'):'')+'</label>';
    }).join('');
    const generation=row.id==='RWD-002'||row.usageLimit>1&&!row.fcCreated?'':'<details class="cp-generate"><summary>Generate unique codes</summary>'+field('Quantity',input('cp-quantity',1,'number','min="1" max="500"'))+btn('Generate codes','cp-generate',connected?{}:{disabled:true})+'</details>';
    H.drawer('Sync codes · '+row.name,'<div class="res-form">'+kv('Coupon',row.code)+kv('FC inventory',d.rows.filter(c=>c.synced).length+' synchronized codes')+
      (!connected?'<div class="callout">Connect Shopify to sync codes.</div>':'')+
      '<div class="res-segment">'+['all','pending'].map(key=>btn(key==='all'?'All codes':'Not synced','cp-code-filter',{'data-filter':key,'aria-pressed':String(d.filter===key)})).join('')+'</div>'+
      (visible.length?btn('Select editable codes on this page','cp-code-all',connected?{}:{disabled:true}):'')+'<div class="cp-code-list">'+(list||'<p>All Shopify codes are synchronized.</p>')+'</div>'+
      (pages>1?'<div class="toolbar">'+btn('Previous codes','cp-code-page',{'data-delta':-1,disabled:d.page===0})+'Page '+(d.page+1)+' of '+pages+btn('Next codes','cp-code-page',{'data-delta':1,disabled:d.page>=pages-1})+'</div>':'')+generation+
      (d.feedback?'<p role="status" class="callout">'+h(d.feedback)+'</p>':'')+errors+'</div>',
      btn('Back to coupon','cp-detail',{'data-id':id})+btn('Refresh codes','cp-codes',{'data-id':id})+btn('Apply code changes','cp-code-apply',connected?{}:{disabled:true},'primary'));
  }
  H.action('cp-codes',el=>showCodes(el.dataset.id));
  H.action('cp-code-filter',el=>{codeDraft.filter=el.dataset.filter;codeDraft.page=0;showCodes(codeDraft.id,false);});
  H.action('cp-code-page',el=>{codeDraft.page=Math.max(0,codeDraft.page+Number(el.dataset.delta));showCodes(codeDraft.id,false);});
  H.action('cp-code-toggle',el=>{if(el.checked)codeDraft.selected.add(el.dataset.code);else codeDraft.selected.delete(el.dataset.code);showCodes(codeDraft.id,false);});
  H.action('cp-code-all',()=>{
    const editable=pageCodes(codeDraft).filter(c=>!syncLocked(c));
    const on=editable.some(c=>!codeDraft.selected.has(c.code));
    editable.forEach(c=>on?codeDraft.selected.add(c.code):codeDraft.selected.delete(c.code));showCodes(codeDraft.id,false);
  });
  H.action('cp-code-apply',()=>{
    if(!codeDraft||!H.connected?.('shopify')||!find(codeDraft.id))return;
    let added=0,removed=0;
    codeDraft.rows=codeDraft.rows.map(c=>{
      const yes=codeDraft.selected.has(c.code);
      if(yes===c.synced||syncLocked(c))return c;
      if(yes)added++;else removed++;
      return {...c,synced:yes,status:yes?'available':null};
    });
    H.set('coupon-codes-'+codeDraft.id,codeDraft.rows);
    codeDraft.feedback=added+' imported · '+removed+' removed · '+(codeDraft.rows.length-added-removed)+' unchanged · 0 failed';showCodes(codeDraft.id,false);
  });
  H.action('cp-generate',()=>{
    const row=find(codeDraft.id);if(!row||!H.connected?.('shopify')||row.id==='RWD-002'||row.usageLimit>1&&!row.fcCreated)return;
    const raw=value('cp-quantity');if(!/^\d+$/.test(raw)||+raw<1||+raw>500)return msg('Choose between 1 and 500 codes.');
    const generated=Array.from({length:+raw},()=>({code:'FC-'+crypto.randomUUID().slice(0,10).replace('-','').toUpperCase(),synced:true,status:'available',sample:true}));
    const persisted=H.get('coupon-codes-'+row.id,codeDraft.rows);
    H.set('coupon-codes-'+row.id,[...persisted,...generated]);codeDraft.rows=[...codeDraft.rows,...generated];generated.forEach(c=>codeDraft.selected.add(c.code));
    codeDraft.feedback=generated.length+' local sample codes generated.';showCodes(row.id,false);
  });

  let workbookLoader, amazonDraft, promotionDraft, codeReport;
  async function parseFile(file,parser){
    if(!file||!file.size||file.size>5*1024*1024)throw Error('Choose a file between 1 byte and 5 MB.');
    if(!window.HommioCouponWorkbook){
      if(!workbookLoader) workbookLoader=new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.src=new URL('./coupon-workbook.js',document.baseURI).href;
        script.onload=resolve;script.onerror=()=>{workbookLoader=null;reject(Error('Could not load the local workbook reader. Select the file to retry.'));};
        document.head.appendChild(script);
      });
      await workbookLoader;
    }
    const fileBase64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Could not read the file.'));reader.readAsDataURL(file);});
    return window.HommioCouponWorkbook[parser]({fileName:file.name,fileBase64});
  }
  const blankAmazon=()=>({accountId:H.get('coupon-last-account',H.amazonAccounts()[0]?.id||''),parsed:null,selected:new Map(),ack:false,visible:false});
  const candidates=(r,id)=>H.amazonCatalog().filter(item=>item.accountId===id&&r.eligibleAsins.includes(item.asin));
  const matched=(r,d)=>r.eligibleAsins.every(asin=>candidates(r,d.accountId).some(p=>p.asin===asin&&d.selected.get(r.rowNumber)?.has(p.id)));
  const importable=d=>d.parsed?.rows.filter(r=>!r.errors.length)||[];
  const ready=d=>Boolean(account(d.accountId)&&d.parsed&&importable(d).length&&importable(d).every(r=>matched(r,d))&&(!d.parsed.unmappedColumns.length||d.ack));
  const transferKey='hommio.v11.amazon-coupon-review';
  let proposedWorkbook;
  H.action('cp-transfer',()=>{
    if(!proposedWorkbook)return;
    try{sessionStorage.setItem(transferKey,JSON.stringify(proposedWorkbook));}
    catch{return msg('This browser cannot carry the file across channels. Switch to Amazon and select the same workbook.');}
    proposedWorkbook=null;H.switchChannel('amazon');
  });
  function selectAccount(d,id){
    d.accountId=id;d.selected.clear();
    for(const r of d.parsed?.rows||[])d.selected.set(r.rowNumber,new Set(candidates(r,id).map(p=>p.id)));
  }
  function resumeAmazonReview(){
    let parsed;
    try{const raw=sessionStorage.getItem(transferKey);if(!raw)return;sessionStorage.removeItem(transferKey);parsed=JSON.parse(raw);}catch{return;}
    if(!parsed?.rows?.length)return;
    amazonDraft=blankAmazon();amazonDraft.parsed=parsed;selectAccount(amazonDraft,amazonDraft.accountId);
    queueMicrotask(()=>{if(H.ctx.path===route)drawAmazon();});
  }
  function drawAmazon(){
    if(channel()!=='amazon')return;
    const d=amazonDraft,available=H.amazonAccounts();
    const select='<select id="cp-account" data-change="cp-account">'+options(available.map(a=>[a.id,a.name+' · '+a.marketplace]),d.accountId)+'</select>';
    let body=field('Selling Account / Marketplace',select)+mock('Example selling account and marketplace.')+
      field('Amazon Coupon file','<input id="cp-amazon-file" type="file" accept=".xlsx" data-change="cp-workbook" '+(!d.accountId?'disabled':'')+'>');
    if(d.parsed){
      const p=d.parsed, bad=p.rows.length-importable(d).length;
      body+='<div class="callout">'+h(p.fileName)+' · '+p.rows.length+' detected · '+bad+' with parsing issues</div>'+
        p.rows.map(r=>{
          const products=candidates(r,d.accountId),chosen=d.selected.get(r.rowNumber)||new Set();
          const options=products.map(item=>tick('cp-'+r.rowNumber+'-'+item.id,item.asin+' · '+item.name,chosen.has(item.id),'data-change="cp-asin" data-row="'+r.rowNumber+'" data-id="'+h(item.id)+'"')).join('');
          const missing=r.eligibleAsins.filter(asin=>!products.some(item=>item.asin===asin));
          return '<section class="cp-review"><h3>Row '+r.rowNumber+' · '+h(r.title||'Untitled coupon')+'</h3><dl class="cp-facts">'+
            [['Discount',r.benefitSummary],['Eligible ASINs',r.eligibleAsins.join(', ')],['Budget',r.couponBudget],['Period',[window.WorkspaceTime.displayDay(r.startAt),window.WorkspaceTime.displayDay(r.endAt)].filter(Boolean).join(' – ')],['Coupon type',r.couponType],['One per buyer',r.onePerCustomer==null?'—':r.onePerCustomer?'Yes':'No'],['Target buyers',r.targetedSegment],['Stacked promotions',r.stackingConfiguration]].map(([k,v])=>'<div><dt>'+h(k)+'</dt><dd>'+h(v??'—')+'</dd></div>').join('')+'</dl>'+
            (r.errors.length?'<p class="res-error">Skipped · '+h(r.errors.join(' · '))+'</p>':'<fieldset><legend>Match Amazon Catalog Items</legend>'+options+(missing.length?'<p class="res-error">No catalog match on this selling account for '+h(missing.join(', '))+'.</p>'+H.link('Open product catalog','/brand/resources/products'):'')+'</fieldset>')+'</section>';
        }).join('')+
        (p.unmappedColumns.length?'<div class="callout">'+kv('Unmapped Amazon columns',p.unmappedColumns.join(', '))+tick('cp-ack','Import recognized fields and keep the unmapped column names',d.ack,'data-change="cp-gate"')+'</div>':'')+
        tick('cp-visible','Show on FC',d.visible,'data-change="cp-gate"');
    }else body+='<p class="muted">Upload the Seller Central Coupon workbook. The review includes each source row, matching catalog items and any unrecognized columns.</p>';
    H.dialog('Import Amazon Coupon','<div class="res-form">'+body+errors+'</div>',btn('Cancel','cp-amazon-cancel')+(d.parsed?btn('Import valid coupons','cp-amazon-commit',{id:'cp-import-valid',disabled:!ready(d)},'primary'):''));
  }
  H.action('cp-amazon-start',()=>{if(!amazonDraft)amazonDraft=blankAmazon();drawAmazon();});
  H.action('cp-amazon-cancel',()=>{amazonDraft=null;close();});
  H.action('cp-account',el=>{selectAccount(amazonDraft,el.value);amazonDraft.ack=false;amazonDraft.visible=false;drawAmazon();});
  H.action('cp-workbook',async el=>{
    const d=amazonDraft;d.parsed=null;d.ack=false;d.selected.clear();element('cp-import-valid')?.setAttribute('disabled','');
    if(!el.files[0])return;
    try{
      const parsed=await parseFile(el.files[0],'parseAmazonCouponWorkbook');
      if(amazonDraft!==d||!el.isConnected||channel()!=='amazon')return;
      d.parsed=parsed;
      for(const row of parsed.rows)d.selected.set(row.rowNumber,new Set(candidates(row,d.accountId).map(p=>p.id)));
      drawAmazon();
    }catch(e){if(el.isConnected&&amazonDraft===d){drawAmazon();msg(e.message);}}
  });
  H.action('cp-asin',el=>{
    const selected=amazonDraft.selected.get(+el.dataset.row);
    if(el.checked)selected.add(el.dataset.id);else selected.delete(el.dataset.id);
    element('cp-import-valid').disabled=!ready(amazonDraft);
  });
  H.action('cp-gate',()=>{amazonDraft.ack=check('cp-ack');amazonDraft.visible=check('cp-visible');element('cp-import-valid').disabled=!ready(amazonDraft);});
  H.action('cp-amazon-commit',()=>{
    const d=amazonDraft;if(channel()!=='amazon'||!d||!ready(d))return msg('Resolve every eligible ASIN and review all unrecognized columns.');
    const list=alternate('Amazon');
    for(const r of importable(d)){
      const id='AMZ-'+d.accountId+'-'+d.parsed.sha256.slice(0,12)+'-'+r.rowNumber;
      const row={id,name:r.title,source:'Amazon',enabled:true,status:'Available',accountId:d.accountId,
        asins:r.eligibleAsins,productIds:[...d.selected.get(r.rowNumber)],starts:window.WorkspaceTime.day(r.startAt),expires:window.WorkspaceTime.day(r.endAt),
        budget:r.couponBudget,benefitSummary:r.benefitSummary,couponType:r.couponType,onePerCustomer:r.onePerCustomer,
        targetedSegment:r.targetedSegment,stackingConfiguration:r.stackingConfiguration,visible:d.visible,unmapped:d.parsed.unmappedColumns,
        sourceFile:d.parsed.fileName,rowNumber:r.rowNumber,url:asinUrl(d.accountId,r.eligibleAsins[0]),mockFields:[]};
      const index=list.findIndex(c=>c.id===id);
      if(index<0)list.push(row);else list[index]=row;
    }
    H.set('coupon-library-Amazon',list);H.set('coupon-last-account',d.accountId);H.set('setup-rewards',true);
    H.toast(importable(d).length+' imported · '+(d.parsed.rows.length-importable(d).length)+' invalid rows skipped.');amazonDraft=null;close();
  });
  H.action('cp-amazon-edit',el=>{
    const r=find(el.dataset.id);if(!r||!r.asins)return;
    const options=candidates({eligibleAsins:r.asins},r.accountId).map(p=>tick('cp-map-'+p.id,p.asin+' · '+p.name,r.productIds.includes(p.id),'data-map-product="'+h(p.id)+'"')).join('');
    H.drawer('FC display & matching','<div class="res-form">'+kv('Coupon',r.name)+kv('Selling account',r.accountId)+options+tick('cp-edit-visible','Show on FC',r.visible)+errors+'</div>',
      btn('Back to coupon','cp-detail',{'data-id':r.id})+btn('Save display settings','cp-amazon-save',{'data-id':r.id},'primary'));
  });
  H.action('cp-amazon-save',el=>{
    const r=find(el.dataset.id);if(!r||channel()!=='amazon')return;
    const selected=[...document.querySelectorAll('[data-map-product]:checked')].map(x=>x.dataset.mapProduct);
    if(!r.asins.every(a=>H.amazonCatalog().some(p=>p.asin===a&&p.accountId===r.accountId&&selected.includes(p.id))))return msg('Match every eligible ASIN before saving.');
    H.set('coupon-library-Amazon',alternate('Amazon').map(c=>c.id===r.id?{...r,productIds:selected,visible:check('cp-edit-visible')}:c));H.close();H.render();showDetail(r.id);
  });

  // Amazon promotions can reuse a shared code or consume one code per claim.
  // The recorded pool is kept separate from the cashier's coupon workbook.
  function savePromo(p){const list=promotions(),index=list.findIndex(r=>r.id===p.id);if(index===-1)list.push(p);else list[index]=p;H.set('coupon-promotions',list);}
  function showPromotions(){
    const amazon=channel()==='amazon',list=promotions();
    const rows=list.map(p=>'<button class="res-choice" aria-label="Open '+h(p.name)+'" data-do="cp-promo" data-id="'+h(p.id)+'"><strong>'+h(p.name)+' '+(p.sample?mock('Sample store promotion.'):'')+'</strong><span>'+h(p.benefitSummary)+' · '+(p.visible?'Shown':'Hidden')+'</span></button>').join('');
    H.drawer('Store promotions','<div class="res-form">'+rows+'</div>',btn('Close','cp-close')+btn(amazon?'Record Amazon promotion':'Add store promotion','cp-promo-new',{},'primary'));
  }
  H.action('cp-promotions',showPromotions);
  const modeLabels={none:'None',group:'Shared group code',single_use:'Single-use codes'};
  const options=(pairs,v)=>(pairs.some(([key])=>key===v)?'':H.emptySelectOption())+
    pairs.map(([key,label])=>'<option value="'+h(key)+'" '+(key===v?'selected':'')+'>'+h(label)+'</option>').join('');
  function editPromotion(){
    const d=promotionDraft,amazon=channel()==='amazon';
    const scope=amazon?field('Selling Account / Marketplace','<select id="cp-pro-account" data-change="cp-pro-switch">'+options(H.amazonAccounts().map(a=>[a.id,a.name+' · '+a.marketplace]),d.accountId)+'</select>')+
      field('Amazon Catalog Item','<select id="cp-pro-product">'+options(H.amazonCatalog().filter(p=>p.accountId===d.accountId).map(p=>[p.id,p.name+' · '+p.asin]),d.productIds[0])+'</select>'):'';
    const codeMode=amazon?field('Claim code mode','<select id="cp-mode" data-change="cp-pro-switch">'+options(Object.entries(modeLabels),d.mode)+'</select>'):'';
    const group=d.mode==='group'?field('Group claim code',input('cp-group',d.group)):'';
    const pool=d.mode==='single_use'?field('Import single-use code file','<input id="cp-new-codes" type="file" accept=".txt,.csv,.xlsx" data-change="cp-new-pool">')+(d.newReport?'<p role="status" class="callout">'+reportLabel(d.newReport)+'</p>':''):'';
    const starts=d.starts?.length===10?d.starts+'T00:00':d.starts;
    const ends=d.expires?.length===10?d.expires+'T23:59':d.expires;
    const scheduleField=(label,id,value)=>H.scheduleField(label,input(id,value,'datetime-local'),{value,className:'field res-field'});
    H.drawer(d.id?'Edit promotion':'Record promotion','<div class="res-form">'+scope+field('Promotion title',input('cp-title',d.name))+
      field('Buyer purchases / qualifying condition',input('cp-qual',d.qualifyingCondition))+field('Buyer gets / benefit',input('cp-benefit',d.benefitSummary))+
      field('Benefit type','<select id="cp-kind">'+options([['other','Other'],['percentage_off','Percentage off'],['money_off','Money off'],['free_shipping','Free shipping']],d.benefitKind||'other')+'</select>')+
      scheduleField('Start','cp-from',starts)+scheduleField('End','cp-until',ends)+
      (amazon?'':field('Promotion destination URL',input('cp-pro-url',d.url,'url')))+codeMode+group+pool+tick('cp-pro-visible','Show on FC',d.visible)+errors+'</div>',
      btn('Cancel','cp-promotions')+btn('Save promotion','cp-pro-save',{},'primary'));
  }
  function keepForm(){
    const d=promotionDraft;
    Object.assign(d,{name:value('cp-title'),qualifyingCondition:value('cp-qual'),benefitSummary:value('cp-benefit'),benefitKind:value('cp-kind'),
      starts:value('cp-from'),expires:value('cp-until'),visible:check('cp-pro-visible')});
    if(element('cp-pro-account')){const id=value('cp-pro-account');d.productIds=id===d.accountId?[value('cp-pro-product')].filter(Boolean):[];d.accountId=id;}
    if(element('cp-pro-url'))d.url=value('cp-pro-url');
    if(element('cp-group'))d.group=value('cp-group').toUpperCase();
    if(element('cp-mode'))d.mode=value('cp-mode');
  }
  H.action('cp-pro-switch',()=>{keepForm();editPromotion();});
  H.action('cp-promo-new',()=>{promotionDraft={accountId:H.amazonAccounts()[0]?.id||'',productIds:[],name:'',starts:'',expires:'',mode:'none',codes:[],visible:false};editPromotion();});
  H.action('cp-pro-edit',el=>{const p=promotions().find(r=>r.id===el.dataset.id);if(p){promotionDraft=structuredClone(p);editPromotion();}});
  function partition(parsed,existing){
    const seen=new Set(existing.map(c=>c.code));
    return {...parsed,accepted:parsed.accepted.filter(code=>!seen.has(code)),duplicates:[...parsed.duplicates,...parsed.accepted.filter(code=>seen.has(code)).map(value=>({rowNumber:null,value}))]};
  }
  function reportLabel(r){return r.accepted.length+' accepted · '+r.duplicates.length+' duplicate · '+r.rejected.length+' rejected';}
  H.action('cp-new-pool',async el=>{
    if(!el.files[0])return;
    const draft=promotionDraft;
    try{const parsed=await parseFile(el.files[0],'parseSingleUseClaimCodeFile');if(!el.isConnected||draft!==promotionDraft)return;keepForm();draft.newReport=partition(parsed,draft.codes);editPromotion();}
    catch(e){if(el.isConnected)msg(e.message);}
  });
  H.action('cp-pro-save',()=>{
    const d=promotionDraft;keepForm();
    if(!d.name||!d.qualifyingCondition||!d.benefitSummary)return msg('Enter a promotion title, qualifying condition and benefit.');
    if(!window.WorkspaceTime.displayInstant(d.starts)||!window.WorkspaceTime.displayInstant(d.expires)||d.expires<=d.starts)return msg('Choose valid local times with end after start.');
    const amazon=channel()==='amazon';
    if(amazon){
      const p=H.amazonCatalog().find(x=>x.id===d.productIds[0]&&x.accountId===d.accountId);
      if(!p)return msg('Select a catalog item on this selling account.');
      d.url=asinUrl(d.accountId,p.asin);
      if(d.mode==='group'&&!/^[A-Z0-9_-]{4,64}$/.test(d.group||''))return msg('Enter a 4–64 character group claim code.');
      if(d.mode==='single_use'&&d.visible&&!(d.codes.some(c=>c.status==='available')||d.newReport?.accepted.length))return msg('Import available single-use codes before showing this promotion.');
    }else{try{if(!['http:','https:'].includes(new URL(d.url).protocol))throw Error();}catch{return msg('Enter a valid promotion URL.');}}
    const {newReport,...saved}=d;
    if(d.mode==='single_use'&&newReport){saved.codes=[...d.codes,...newReport.accepted.map(code=>({code,status:'available'}))];saved.lastReport=newReport;}
    Object.assign(saved,{id:d.id||'PROMO-'+crypto.randomUUID().slice(0,8),source:amazon?'Amazon':'Store promotion',enabled:d.visible});
    savePromo(saved);promotionDraft=null;H.toast('Promotion saved.');showPromotion(saved.id);
  });
  function showPromotion(id){
    const p=promotions().find(r=>r.id===id);if(!p)return showPromotions();
    const inventory=p.codes||[], ar=channel()==='amazon';
    const stats=p.mode==='single_use'?'<section class="cp-review"><h3>Code inventory</h3><dl class="cp-facts">'+
      [['Imported',inventory.length],['Available',inventory.filter(c=>c.status==='available').length],['Claimed',inventory.filter(c=>c.status==='claimed').length],['Shown',p.shown||0],['Copied',p.copied||0],['Redeemed',inventory.filter(c=>c.status==='redeemed').length]].map(([k,v])=>'<div><dt>'+h(k)+'</dt><dd>'+h(v)+'</dd></div>').join('')+'</dl>'+
      '<details '+(p.lastReport?'open':'')+'><summary>View imported codes</summary><div class="cp-code-list">'+inventory.map(c=>'<div class="cp-code-row"><code>'+h(c.code)+'</code>'+H.badge(c.status)+'</div>').join('')+'</div></details>'+
      field('Import more single-use codes','<input type="file" accept=".xlsx,.csv,.txt" data-change="cp-replenish" data-id="'+h(id)+'">')+
      (p.lastReport?'<p role="status">'+reportLabel(p.lastReport)+'</p>'+((p.lastReport.duplicates.length||p.lastReport.rejected.length)?btn('Download duplicate / rejected rows','cp-report',{'data-id':id}):''):'')+'</section>':'';
    H.drawer(p.name,'<div class="res-form">'+(p.sample?mock('Sample sales promotion and existing pool totals.'):'')+kv('Benefit',p.benefitSummary)+
      kv('Qualifying condition',p.qualifyingCondition)+kv('Validity',p.starts+' – '+p.expires)+kv('FC display',p.visible?'Shown':'Hidden')+
      (ar?kv('Selling account',p.accountId)+kv('Catalog items',H.amazonCatalog().filter(item=>p.productIds.includes(item.id)).map(item=>item.name+' · '+item.asin).join(', '))+kv('Claim code mode',modeLabels[p.mode]):'')+
      (p.mode==='group'?kv('Group code',p.group):'')+stats+errors+'</div>',
      btn('Back to promotions','cp-promotions')+btn('Edit promotion','cp-pro-edit',{'data-id':id})+btn('Close','cp-close'));
  }
  H.action('cp-promo',el=>showPromotion(el.dataset.id));
  H.action('cp-replenish',async el=>{
    if(!el.files[0])return;
    const p=promotions().find(x=>x.id===el.dataset.id);
    if(!p||p.mode!=='single_use')return;
    try{
      const parsed=await parseFile(el.files[0],'parseSingleUseClaimCodeFile');
      if(!el.isConnected||channel()!=='amazon')return;
      codeReport={id:p.id,parsed};
      const r=partition(parsed,p.codes);
      H.dialog('Review single-use codes','<div class="res-form">'+kv('Promotion',p.name)+kv('File',parsed.fileName)+'<p>'+reportLabel(r)+'</p></div>',
        btn('Back to promotion','cp-promo',{'data-id':p.id})+btn('Confirm code import','cp-code-commit',{},'primary'));
    }catch(e){if(el.isConnected)msg(e.message);}
  });
  H.action('cp-code-commit',()=>{
    if(!codeReport||channel()!=='amazon')return;
    const p=promotions().find(x=>x.id===codeReport.id);
    if(!p||p.mode!=='single_use')return;
    const report=partition(codeReport.parsed,p.codes);
    savePromo({...p,codes:[...p.codes,...report.accepted.map(code=>({code,status:'available'}))],lastReport:report});
    codeReport=null;showPromotion(p.id);
  });
  H.action('cp-report',el=>{
    const report=promotions().find(x=>x.id===el.dataset.id)?.lastReport;if(!report)return;
    const lines=[['Issue','Row','Code','Reason'],...report.duplicates.map(d=>['Duplicate',d.rowNumber||'Previously imported',d.value,'Duplicate code']),...report.rejected.map(d=>['Rejected',d.rowNumber,d.value,d.reason])];
    const csv=lines.map(line=>line.map(cell=>{const text=String(cell);return '"'+(/^[=+@-]/.test(text)?"'":'')+text.replaceAll('"','""')+'"';}).join(',')).join('\r\n');
    const href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');link.href=href;link.download='claim-code-import-issues.csv';link.click();setTimeout(()=>URL.revokeObjectURL(href),1000);
  });
})();
