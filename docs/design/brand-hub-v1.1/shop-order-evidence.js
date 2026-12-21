(() => {
  const H = window.Hub;
  const path = '/brand/analytics/shop-orders';
  const states = {
    paid:'Paid', partially_paid:'Partially paid', partially_refunded:'Partially refunded', refunded:'Fully refunded',
    authorized:'Authorized', pending:'Pending', voided:'Voided', expired:'Expired', unknown:'Status unknown', conflict:'Conflicting updates'
  };
  let request, timer;
  H.page(path, (_path, query) => {
    if (H.channel() !== 'dtc') return H.empty('Order report unavailable', 'Select the DTC channel.');
    return H.head({title:'Observed Shopify orders',back:H.backLink('Analytics','/brand/analytics')})+
      '<section class="panel"><form id="shop-order-form" class="toolbar"><label>Shopify store domain '+
      '<input name="shop" required maxlength="80" placeholder="store.myshopify.com" value="'+H.h(query.get('shop') || '')+'"></label> '+
      '<label>HOMMIO profile ID (optional) <input name="subjectRef" maxlength="36" value="'+H.h(query.get('subjectRef') || '')+'"></label> '+
      '<label>Shopify order ID (optional) <input name="orderRef" maxlength="20" value="'+H.h(query.get('orderRef') || '')+'"></label> '+
      '<button class="btn primary" type="submit">View orders</button></form><div id="shop-order-result" aria-live="polite"></div></section>';
  });
  H.afterRender(({path:active, query}) => {
    request?.abort(); clearTimeout(timer);
    if (H.channel() !== 'dtc') return;
    if (active === '/brand/analytics') {
      document.querySelector('#content h1')?.insertAdjacentHTML('afterend',H.link('Observed Shopify orders',path));
      return;
    }
    if (active !== path) return;
    const form=document.querySelector('#shop-order-form'), output=document.querySelector('#shop-order-result');
    form.addEventListener('submit',event=>{
      event.preventDefault();
      const next=new URLSearchParams({shop:form.elements.shop.value.trim().toLowerCase()});
      if(form.elements.subjectRef.value.trim()) next.set('subjectRef',form.elements.subjectRef.value.trim());
      if(form.elements.orderRef.value.trim()) next.set('orderRef',form.elements.orderRef.value.trim());
      H.go(path+'?'+next);
    });
    const shop=query.get('shop'), person=query.get('subjectRef'), order=query.get('orderRef');
    if (!shop) return;
    const controller=new AbortController(); request=controller;
    async function refresh() {
      try {
        const url='/api/admin/intelligence/evidence?'+new URLSearchParams({view:'orders',channel:'dtc',shop,...(order?{orderRef:order}:{}),...(person?{subjectRef:person}:{})});
        const response=await fetch(url,{signal:controller.signal,cache:'no-store'});
        if (!response.ok) throw new Error();
        const report=await response.json();
        if (controller.signal.aborted || !output.isConnected) return;
        if (report.coverage!=='observed') {
          output.textContent=order?'No verified order available.':person?'No verified orders available for this profile.':report.coverage==='awaiting_observations'?'Awaiting the first verified order update.':'Order reporting coverage is unknown.';
          return;
        }
        if(order){
          const field=(label,value)=>'<dt>'+label+'</dt><dd>'+H.h(value)+'</dd>';
          const unavailable=key=>report.conflictingFields?.includes(key)?'Conflicting source amounts':'Unknown';
          const total=report.total?report.total.currency+' '+report.total.amount:unavailable('total');
          const refunded=report.successfulRefunds?Object.entries(report.successfulRefunds).map(([c,a])=>c+' '+a).join(', '):unavailable('transactions');
          const items=report.refundLines?.map(item=>'Line '+item.line+' · Product '+(item.product || 'unknown')+
            ' · Quantity '+item.quantity).join(' / ') ?? unavailable('refundLines');
          const detail='<h2>Order '+H.h(report.order)+'</h2><dl>'+field('Financial status',states[report.state] || 'Unknown')+
            field('Order total',total)+field('Successful refunds',refunded)+field('Refund line items',items || 'None reported')+'</dl>';
          if(output.innerHTML!==detail) output.innerHTML=detail;
          return;
        }
        const rows=Object.entries(states).filter(([key])=>report.states[key]>0)
          .map(([key,label])=>'<dt>'+label+'</dt><dd data-state="'+key+'">'+H.h(String(report.states[key]))+'</dd>').join('');
        const html='<h2>'+(person?'Observed orders for this profile':'Current status of observed orders')+'</h2><p>'+H.h(shop)+' · '+H.h(String(report.observedOrders))+
          ' observed. Each order appears once at its latest verified update.</p><dl>'+rows+'</dl>'+
          (report.observedCancelled>0?'<p>Also marked cancelled: '+H.h(String(report.observedCancelled))+'</p>':'');
        if (output.innerHTML!==html) output.innerHTML=html;
      } catch {
        if (!controller.signal.aborted && output.isConnected) output.textContent='Order report unavailable.';
      } finally {
        if (!controller.signal.aborted && output.isConnected) timer=setTimeout(refresh,5000);
      }
    }
    refresh();
  });
})();
