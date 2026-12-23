(() => {
  const H=window.Hub, route='/brand/analytics/list-demand';
  let controller;
  H.page(route,(_path,query)=>{
    if(H.channel()!=='dtc') return H.empty('List demand unavailable','Select the DTC channel.');
    return H.head({title:'Shopping list demand',back:H.backLink('Analytics','/brand/analytics')})+
      '<section class="panel"><form id="demand-target" class="toolbar"><label>Shopify store domain '+
      '<input name="shop" required value="'+H.h(query.get('shop')||'')+'"></label> <label>Catalog product ID '+
      '<input name="product" required value="'+H.h(query.get('product')||'')+'"></label> '+
      '<button type="submit" class="btn primary">View demand</button></form><div id="demand-result" aria-live="polite"></div></section>';
  });
  H.afterRender(({path,query})=>{
    controller?.abort();
    if(H.channel()!=='dtc')return;
    if(path==='/brand/analytics'){
      document.querySelector('#content h1')?.insertAdjacentHTML('afterend',H.link('Shopping list demand',route));
      return;
    }
    if(path!==route)return;
    const form=document.querySelector('#demand-target'),output=document.querySelector('#demand-result');
    form.onsubmit=e=>{
      e.preventDefault();H.go(route+'?'+new URLSearchParams({shop:form.elements.shop.value.trim().toLowerCase(),product:form.elements.product.value.trim()}));
    };
    const shop=query.get('shop'),product=query.get('product');
    if(!shop || !product)return;
    const local=new AbortController();controller=local;
    const url='/api/admin/intelligence/list-demand?'+new URLSearchParams({shop,product});
    const title={product_name:'Product name',ingredient_need:'Ingredient need'};
    let readVersion=0;
    async function read(message=''){
      const version=++readVersion;
      try{
        const response=await fetch(url,{cache:'no-store',signal:local.signal});
        if(!response.ok) throw new Error(response.status===404?'Product unavailable.':'Could not read list demand.');
        const d=await response.json();
        if(local.signal.aborted || !output.isConnected || version!==readVersion)return;
        const count=(key,label)=>'<dt>'+label+'</dt><dd data-count="'+key+'">'+(d[key]===null?'Unknown':H.h(String(d[key])))+'</dd>';
        output.innerHTML='<h2>'+H.h(d.title || product)+'</h2><details data-product-profile><summary>Product profile and availability</summary><div></div></details><dl>'+count('productCards','Cards with a reviewed product name')+
          count('productItems','Open items with that name')+count('ingredientCards','Cards with a matching ingredient need')+
          count('verifiedCards','Cards with verified lists')+count('waitingCards','Cards awaiting verification')+
          count('unresolvedCards','Verified cards with unresolved items')+'</dl><button class="btn" id="demand-refresh">Refresh counts</button>'+
          '<h3>Published card history</h3><form id="demand-history"><label>Card number <input required name="cardSn"></label> '+
          H.scheduleField('As of','<input type="datetime-local" step="1" required name="asOf">')+
          '<button class="btn">View published state</button></form><p id="demand-history-result" role="status"></p>'+
          '<h3>Reviewed list names</h3><ul>'+d.reviews.map((r,i)=>'<li>'+H.h(r.label)+' · '+title[r.relation]+' · '+
          H.h(r.state)+(r.current?'':' · Catalog review required')+(r.state==='approved'?' <button class="btn" data-withdraw="'+i+'">Withdraw</button>':'')+'</li>').join('')+'</ul>'+
          '<form id="demand-review" class="toolbar"><label>List name <input name="label" required maxlength="160"></label> '+
          '<label>Meaning <select name="relation"><option value="product_name">Product name</option><option value="ingredient_need">Ingredient this product can supply</option></select></label> '+
          '<button type="submit" class="btn">Approve name</button></form><p role="status">'+H.h(message)+'</p>';
        const detail=output.querySelector('[data-product-profile]');
        detail.ontoggle=async()=>{
          if(!detail.open)return;
          const field=detail.querySelector('div');
          try{
            const response=await fetch(url+'&view=product',{signal:local.signal,cache:'no-store'});
            if(!response.ok)throw Error();
            const p=await response.json();if(!detail.isConnected)return;
            field.innerHTML='<h3>Variants</h3><ul>'+p.variants.map(v=>'<li>'+H.h(v.sku||v.reference)+' · '+
              H.h(Object.entries(v.options||{}).map(([k,v])=>k+': '+v).join(', '))+'</li>').join('')+'</ul><h3>Reviewed attributes</h3>'+
              (p.attributes.length?'<ul>'+p.attributes.map(a=>'<li>'+H.h(a.key)+' · '+H.h(String(a.value))+'</li>').join('')+'</ul>':'<p>No verified attributes.</p>')+
              '<h3>Market availability</h3>'+(p.offers.length?'<ul>'+p.offers.map(o=>'<li>'+H.h(o.market)+' · '+H.h(o.availability)+
                (o.amount!=null?' · '+H.h(o.currency)+' '+H.h(String(o.amount)):'')+'</li>').join('')+'</ul>':'<p>Unknown · no current market offer.</p>');
          }catch{if(field.isConnected)field.textContent='Product profile unavailable.';}
        };
        output.querySelector('#demand-refresh').onclick=()=>read();
        const history=output.querySelector('#demand-history'),historyResult=output.querySelector('#demand-history-result');
        let historyRequest=0;
        history.onsubmit=async e=>{
          e.preventDefault();
          const request=++historyRequest;
          historyResult.textContent='Loading published state…';
          try{
            const values=new FormData(history);
            const instant=window.WorkspaceTime.displayInstant(values.get('asOf'));
            if(!instant){historyResult.textContent='Choose a valid local time.';return;}
            values.set('asOf',instant);
            const endpoint=url+'&'+new URLSearchParams(values);
            const reply=await fetch(endpoint,{cache:'no-store',signal:local.signal});
            if(!reply.ok)throw new Error();
            const v=await reply.json();
            if(request!==historyRequest || !historyResult.isConnected)return;
            historyResult.textContent=v.watermark==null?'No verified published state.':
              'Published sequence '+v.watermark+' · Confirmed product items: '+(v.productItems??'Unknown')+
              ' · Confirmed ingredient items: '+(v.ingredientItems??'Unknown')+' · Items with ambiguous names: '+v.ambiguousItems+
              ' · Items missing a name key: '+v.missingNameKeys;
          }catch{if(request===historyRequest && !local.signal.aborted)historyResult.textContent='History unavailable. Check the card and time.';}
        };
        const review=output.querySelector('#demand-review');
        async function save(label,relation,state,expected){
          try{
            const r=await fetch(url,{method:'POST',signal:local.signal,headers:{'content-type':'application/json'},
              body:JSON.stringify({label,relation,state,expected,catalogRevision:d.catalogRevision})});
            if(r.status===409)return read('The data changed. Review the current version.');
            if(!r.ok)throw new Error();
            await read('Review saved.');
          }catch{if(!local.signal.aborted)output.querySelector('[role=status]').textContent='Review unavailable.';}
        }
        review.onsubmit=e=>{
          e.preventDefault();const label=review.elements.label.value,relation=review.elements.relation.value;
          const old=d.reviews.find(r=>r.key===label.trim().replace(/\s+/g,' ').toLowerCase() && r.relation===relation);
          save(label,relation,'approved',old?.revision || 0);
        };
        for(const button of output.querySelectorAll('[data-withdraw]')){
          const r=d.reviews[Number(button.dataset.withdraw)];button.onclick=()=>save(r.label,r.relation,'rejected',r.revision);
        }
      }catch(error){if(!local.signal.aborted && output.isConnected && version===readVersion)output.textContent=error.message;}
    }
    read();
  });
})();
