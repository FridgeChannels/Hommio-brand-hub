(function segmentCoupons() {
  'use strict';
  const H = window.Hub, {h} = H;
  const route = '/brand/resources/segments';
  const hosted=new URL(document.baseURI).pathname==='/brand-ui-assets/';
  let actual, pending, failure;
  async function readActual() {
    pending=true;failure='';H.render();
    try{
      const url='/api/segment-coupon-config?view=live&channel=dtc';
      const initial=window.takeInitialBrandRead?.(url);
      const response=(initial&&await initial)||await fetch(url,{credentials:'same-origin',cache:'no-store'});
      const data=await response.json().catch(()=>({}));
      if(!response.ok)throw Error(response.status===401?'Sign in to view allocations.':data.error||'Could not load allocations.');
      actual=data;
    }catch(error){failure=error.message;}
    finally{pending=false;if(H.ctx.path===route)H.render();}
  }
  const sampleSegments = [
    {id:'new',name:'New subscribers',status:'Active'},
    {id:'repeat',name:'Repeat buyers',status:'Active'},
    {id:'club',name:'Coffee club members',status:'Processing'},
    {id:'former',name:'Former subscribers',status:'Inactive'}
  ];
  const all = {id:'fc:all',name:'All shoppers',status:'Active'};
  const drafts = new Map();
  const mode = () => hosted?(actual?.segmentMode==='all_only'?'all':'klaviyo'):H.get('segment-sample-package','klaviyo') === 'all' ? 'all' : 'klaviyo';
  const readOnly = () => hosted || H.ctx.query.get('access') === 'view';
  const scope = () => H.channel() === 'dtc' && H.ctx.path === route;
  const mock = value => H.mockTag(value);
  const audiences = () => hosted ? (actual?.items??[]).map(row=>({
    id:row.segmentId,name:row.segmentId===all.id?all.name:row.name||row.segmentId,status:row.isProcessing?'Processing':row.segmentActive?'Active':'Inactive',config:row.config
  })) : mode() === 'all' ? [all] : H.get('segment-synced-audiences',H.connected('klaviyo') ? sampleSegments : []);
  function couponOptions() {
    if(hosted)return actual?.campaigns||[];
    // The original picker reads active DTC coupon campaigns independently of the loyalty provider.
    return H.get('resource-rewards',H.rewardTools.seed()).filter(row =>
      ['Shopify','Excel'].includes(row.source) && row.enabled !== false &&
      ['active','available'].includes(String(row.status || 'active').toLowerCase())
    );
  }
  function selection(segment, coupons) {
    if(hosted)return segment.config.campaignIds.filter(id=>coupons.some(row=>row.id===id));
    const records = H.get('segment-bindings-'+mode(),{});
    const fallback = [all.id,'repeat'].includes(segment.id) ? ['RWD-001'] : [];
    const ids = drafts.get(segment.id) ?? records[segment.id] ?? fallback;
    return ids.filter(id=>coupons.some(coupon=>coupon.id===id));
  }
  function summary(ids,coupons) {
    if (!ids.length) return hosted?'No saved coupons':'Select coupons';
    if (ids.length===1) return coupons.find(coupon=>coupon.id===ids[0]).name;
    return ids.length+' coupons selected';
  }
  function row(segment,coupons,defaultId) {
    const ids=selection(segment,coupons), disabled=readOnly()?' disabled':'';
    const radio = mode()==='all' ? '' : '<label class="seg-default"><input type="radio" name="segment-default" data-change="seg-default" aria-label="Make '+h(segment.name)+' the default audience" '+(segment.id===defaultId?'checked ':'')+disabled+'>Default</label>';
    const choices=coupons.map(coupon=>'<label class="cp-tick seg-choice" data-seg-choice><input type="checkbox" value="'+h(coupon.id)+'" data-change="seg-choice" '+(ids.includes(coupon.id)?'checked ':'')+disabled+'><span>'+h(coupon.name)+'</span><small>'+h(coupon.code||'')+'</small></label>').join('');
    const picker = !choices ? H.link('Create or import coupons','/brand/resources/rewards') :
      '<details class="seg-picker"><summary>'+h(summary(ids,coupons))+'</summary><div class="seg-options">'+
      '<input type="search" aria-label="Find coupons" placeholder="Find coupons" data-input="seg-find-coupon">'+choices+
      '<small data-seg-empty-choice hidden>No matching coupons.</small>'+H.button('Clear selection','seg-clear',{variant:'ghost',attrs:{disabled:readOnly()}})+'</div></details>';
    return '<article class="seg-row" data-seg-row="'+h(segment.id)+'"><div class="seg-label"><strong>'+h(segment.name)+'</strong>'+
      H.badge(segment.status,segment.status==='Active'?'green':segment.status==='Processing'?'amber':'neutral')+'</div>'+radio+picker+'</article>';
  }
  function page() {
    if (H.channel()!=='dtc') return H.empty('DTC channel','Audience coupon allocation is available in the DTC workspace.');
    const currentMode=mode(), segments=audiences(), coupons=couponOptions();
    const defaultId=hosted?segments.find(row=>row.config.isDefault)?.id:H.get('segment-default',segments[0]?.id);
    const sections=H.head({title:'Segment coupons',desc:'Choose the coupons each audience can receive.',
      actions:H.link('Coupon inventory','/brand/resources/rewards')});
    if(hosted&&!actual)return sections+'<div data-segment-catalog>'+(
      failure?'<p role="alert">'+h(failure)+'</p>'+H.button('Try again','seg-refresh'):'<p role="status">Loading audience allocations…</p>')+'</div>';
    const packageSelect=hosted?'':'<label class="field"><span>Sample package '+mock('Switch between examples of the original package-based audience modes.')+'</span><select aria-label="Sample package" data-change="seg-package">'+
      '<option value="klaviyo" '+(currentMode==='klaviyo'?'selected':'')+'>IHRA / PPM · Klaviyo segments</option><option value="all" '+(currentMode==='all'?'selected':'')+'>Presence · All shoppers</option></select></label>';
    const search=segments.length>1?'<label class="field"><span>Find an audience</span><input type="search" data-input="seg-find-audience" aria-label="Find an audience" placeholder="Search audiences"></label>':'';
    const info=hosted?'<p class="callout">Saved allocations are available to review.</p>':readOnly()?'<p class="callout">View-only access. Saved allocations are available to review.</p>':'';
    const table=segments.map(segment=>row(segment,coupons,defaultId)).join('');
    const connect=H.link('Connect Klaviyo','/brand/settings/integrations?provider=klaviyo&return='+encodeURIComponent(route));
    const empty=segments.length?'':hosted?'<p>No synced segments are available for this account.</p>'+connect:H.connected('klaviyo')?'<p>No segments synced yet.</p>':'<p>Connect Klaviyo to load segments.</p>'+connect;
    const actions=H.button('Refresh','seg-refresh')+(segments.length&&!hosted?H.button('Save allocation','seg-save',{variant:'primary',attrs:{disabled:readOnly()}}):'');
    return sections+info+'<section class="panel"><header class="panel-head"><h2>Audience allocation</h2>'+(hosted?'':mock('Sample audience names, statuses and initial coupon assignments. Saves apply to this browser.'))+'</header><div class="panel-body stack">'+
      '<div class="seg-toolbar">'+packageSelect+search+'</div><div class="seg-rows">'+table+'</div>'+empty+'<p data-seg-no-results hidden>No matching audiences.</p>'+
      '<div class="seg-footer"><span class="small muted" role="status" data-seg-message></span><div>'+actions+'</div></div></div></section>';
  }
  H.segmentCoupons=page;
  H.page(route,page);
  H.afterRender(ctx=>{
    if(ctx.path!==route){drafts.clear();return;}
    if(hosted&&!actual&&!pending&&!failure)void readActual();
  });
  const note = text => {const node=document.querySelector('[data-seg-message]');if(node) node.textContent=text;};
  function syncRow(article, ids) {
    const coupons=couponOptions();
    drafts.set(article.dataset.segRow,ids);
    article.querySelector('summary').textContent=summary(ids,coupons);
    note('Unsaved allocation changes');
  }
  H.action('seg-package',el=>{
    if(!scope()||!['all','klaviyo'].includes(el.value))return;
    H.set('segment-sample-package',el.value);H.render();
  });
  H.action('seg-find-audience',el=>{
    const term=el.value.trim().toLowerCase(), rows=[...document.querySelectorAll('[data-seg-row]')];
    rows.forEach(node=>{node.hidden=!node.querySelector('strong').textContent.toLowerCase().includes(term);});
    document.querySelector('[data-seg-no-results]').hidden=rows.some(node=>!node.hidden);
  });
  H.action('seg-find-coupon',el=>{
    const menu=el.closest('.seg-options'), term=el.value.trim().toLowerCase(), rows=[...menu.querySelectorAll('[data-seg-choice]')];
    rows.forEach(node=>{node.hidden=!node.textContent.toLowerCase().includes(term);});
    menu.querySelector('[data-seg-empty-choice]').hidden=rows.some(node=>!node.hidden);
  });
  H.action('seg-choice',el=>{
    if(!scope()||readOnly())return;
    const article=el.closest('[data-seg-row]'),segment=audiences().find(row=>row.id===article.dataset.segRow);
    if(!segment)return;
    const coupons=couponOptions();
    if(!coupons.some(coupon=>coupon.id===el.value))return;
    const ids=selection(segment,coupons).filter(id=>id!==el.value);
    if(el.checked)ids.push(el.value);
    syncRow(article,ids);
  });
  H.action('seg-clear',el=>{
    if(!scope()||readOnly())return;
    const article=el.closest('[data-seg-row]');
    article.querySelectorAll('[data-seg-choice] input').forEach(input=>{input.checked=false;});
    syncRow(article,[]);
  });
  H.action('seg-default',el=>{
    if(!scope()||mode()==='all'||readOnly())return;
    const id=el.closest('[data-seg-row]').dataset.segRow;
    if(audiences().some(segment=>segment.id===id)){H.set('segment-default',id);note('Default audience saved');}
  });
  H.action('seg-refresh',()=>{
    if(!scope())return;
    if(hosted){actual=null;return readActual();}
    audiences().forEach(segment=>drafts.delete(segment.id));
    if(mode()==='klaviyo'&&H.connected('klaviyo'))H.set('segment-synced-audiences',sampleSegments);
    H.render();note('Sample allocation refreshed');
  });
  H.action('seg-save',()=>{
    if(!scope()||readOnly())return;
    const segments=audiences(), coupons=couponOptions(), saved=H.get('segment-bindings-'+mode(),{});
    const savable=segments.filter(segment=>drafts.has(segment.id)||selection(segment,coupons).length);
    if(!savable.length){note('Choose coupons for at least one audience.');return;}
    for(const segment of savable){saved[segment.id]=selection(segment,coupons);drafts.delete(segment.id);}
    H.set('segment-bindings-'+mode(),saved);H.render();note('Allocation saved in this browser');
  });
})();
