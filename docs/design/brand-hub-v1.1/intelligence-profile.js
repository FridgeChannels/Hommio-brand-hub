(() => {
  const H=window.Hub, route='/brand/analytics/profiles', endpoint='/api/admin/intelligence/profile';
  const escape=value=>H.h(String(value??'')), date=value=>escape(window.WorkspaceTime.formatDisplay(value));
  const labels={surface_open:'Page opened',product_impression:'Product viewed',recommendation_click:'Product clicked',cart_add:'Added to cart',
    checkout_started:'Went to checkout',order_paid:'Paid order',survey_start:'Survey started',survey_exit:'Exited survey',coupon_copy:'Coupon copied'};
  const name=k=>escape(labels[k]||k.replaceAll('_',' '));
  H.page(route,()=>H.head({title:'Profiles',back:H.backLink('Analytics','/brand/analytics')})+
    '<section class="panel"><form id="profile-find" class="toolbar"><label>Store <select name="store" required></select></label> '+
    '<label>Profile <select name="kind"><option value="card">Shared card</option><option value="person">Person</option><option value="product">Product</option></select></label> '+
    '<label>Card number, person ID or product ID <input name="ref" maxlength="80" required></label> <button class="btn primary">Open profile</button></form>'+
    '<div id="profile-detail" aria-live="polite"></div></section>');
  H.afterRender(async({path,query})=>{
    if(H.channel()!=='dtc')return;
    if(path!==route)return;
    const form=document.querySelector('#profile-find'),out=document.querySelector('#profile-detail');
    async function read(params){
      const response=await fetch(endpoint+'?'+new URLSearchParams(params),{cache:'no-store'});
      if(!response.ok)throw Error(response.status===404?'No matching profile in this store.':'Could not load profile.');
      return response.json();
    }
    function list(items,format,empty){return items?.length?'<ul>'+items.map(x=>'<li>'+format(x)+'</li>').join('')+'</ul>':'<p>'+empty+'</p>';}
    const rows=items=>list(items,e=>date(e.time)+' · '+name(e.name)+' · '+escape(e.source||e.basis)+(e.ref?' · '+escape(e.ref):'')+
       ['operation','intent','intentDetail','handler','branch','campaign','placement','variant','quantity','turn'].filter(k=>e.details?.[k]!=null).map(k=>' · '+escape(k)+' '+escape(e.details[k])).join('')+
       ' <small>Event '+escape(e.id)+'</small>','No verified activity.');
    try{
      const target={store:query.get('store'),kind:query.get('kind'),ref:query.get('ref')};
      const storesPromise=read({view:'stores'});
      const profilePromise=target.store&&target.kind&&target.ref?read(target):null;
      const [stores,profileResult]=await Promise.all([storesPromise,Promise.allSettled([profilePromise])]);if(!out.isConnected)return;
      form.elements.store.innerHTML=stores.map(s=>'<option value="'+escape(s.id)+'">'+escape(s.name)+'</option>').join('');
      if(target.store)form.elements.store.value=target.store;
      if(target.kind)form.elements.kind.value=target.kind;
      form.elements.ref.value=target.ref||'';
      if(!stores.length)out.textContent='No enabled store.';
      if(profileResult[0].status==='rejected')throw profileResult[0].reason;
      const profile=profileResult[0].value;
      if(!profile)return;
      if(profile.kind==='product'){
        const p=profile.product,c=p.catalog||{};
        const values=items=>Array.isArray(items)?items.filter(x=>typeof x==='string').join(', '):'';
        const fields=[['Vendor',c.vendor],['Product type',c.productType||values(c.productTypes)],['Catalog SKU',c.catalogSku],
          ['Pack size',c.packSize],['Store tags',values(c.tags)],['Categories',values(c.classifications)]];
        out.innerHTML='<h2>'+escape(c.title||'Product '+target.ref)+'</h2><p>Catalog revision '+escape(p.catalogRevision)+
          ' · '+escape(profile.shop)+' · '+escape(target.ref)+'</p><dl style="overflow-wrap:anywhere">'+
          fields.filter(([,value])=>value!=null&&value!=='').map(([key,value])=>'<dt>'+key+'</dt><dd>'+escape(value)+'</dd>').join('')+
          '</dl><h3>Variants</h3>'+list(p.variants,v=>escape(v.sku||v.reference)+' · '+
          escape(Object.entries(v.options||{}).map(([k,v])=>k+' '+v).join(', ')),'No verified variants.')+'<h3>Reviewed attributes</h3>'+
          list(p.attributes,a=>escape(a.key)+' · '+escape(a.value),'No verified attributes.')+'<h3>Market availability</h3>'+
          list(p.offers,o=>escape(o.market)+' · '+escape(o.availability)+(o.amount==null?'':' · '+escape(o.currency)+' '+escape(o.amount)),'Unknown. No current offer.');return;
      }
      out.innerHTML='<h2>'+escape(profile.kind==='card'?'Shared card':'Person')+' '+escape(profile.reference)+'</h2><p>'+escape(profile.shop)+
        ' · '+escape(profile.environment)+' · Updated '+date(profile.asOf)+'</p><h3>Observed in the last 30 days</h3>'+
        list(profile.features,f=>name(f.name)+' · '+Number(f.count)+' · Last observed '+date(f.latest),'No verified observations.')+
        (profile.shoppingList?.result!=null?'<p>Pending list items · '+Number(profile.shoppingList.result)+'</p>':'')+
        (profile.conversations?.length?'<h3>Quikr sessions</h3>'+list(profile.conversations,c=>date(c.lastTurn)+' · '+escape(c.need||'Current need unknown'),''):'')+
        '<h3>Activity timeline</h3><div data-events>'+rows(profile.timeline)+'</div><button type="button" data-more>Earlier activity</button>';
      const more=out.querySelector('[data-more]');let cursor=profile.next;more.hidden=!cursor;
      more.onclick=async()=>{more.disabled=true;try{const page=await read({...target,before:cursor.time,beforeId:cursor.id});
        if(!more.isConnected)return;out.querySelector('[data-events]').insertAdjacentHTML('beforeend',rows(page.timeline));cursor=page.next;more.hidden=!cursor;
      }catch(e){more.textContent='Retry earlier activity';}finally{more.disabled=false;}};
    }catch(e){if(out.isConnected)out.textContent=e.message;}
    finally{form.onsubmit=e=>{e.preventDefault();H.go(route+'?'+new URLSearchParams(new FormData(form)));};}
  });
})();
