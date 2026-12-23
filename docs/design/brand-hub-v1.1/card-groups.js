(() => {
  const H=window.Hub, route='/brand/analytics/card-groups', endpoint='/api/admin/intelligence/card-groups';
  const labels={pending:'Items currently on list',product_impression:'Product impressions',recommendation_click:'Product clicks',
    cart_add:'Adds to cart',cart_remove:'Removals from cart',purchase_cta_click:'Purchase link clicks'};
  const option=(value,label)=>'<option value="'+H.h(value)+'">'+H.h(label)+'</option>';
  H.page(route,()=>H.head({title:'Card groups',back:H.backLink('Analytics','/brand/analytics')})+
    '<section class="panel" id="card-groups"><label>Store <select name="store"></select></label> <label>Card group <select name="group"></select></label>'+
    '<form><label>Name <input name="label" required maxlength="100"></label>'+
    ['include','exclude'].map((key,i)=>'<fieldset data-kind="'+key+'"><legend>'+(i?'Exclude if any match':'Include if all match')+
      '</legend><div></div><button type="button" data-add="'+key+'">Add condition</button></fieldset>').join('')+
    '<button class="btn primary" type="submit">Save version</button> <button type="button" data-refresh>Recalculate membership</button></form>'+
    '<p role="status"></p><div data-report></div><details data-changes><summary>Membership history</summary><ul></ul></details><details><summary>Rule history</summary><ol></ol></details></section>');
  H.afterRender(async({path})=>{
    if(H.channel()!=='dtc') return;
    const root=document.querySelector('#card-groups');if(path!==route||!root)return;
    const q=s=>root.querySelector(s), store=q('[name=store]'), groups=q('[name=group]'), name=q('[name=label]'),
      status=q('[role=status]'), report=q('[data-report]'), history=q('ol');
    let rows=[], generation=0, busy=false, draftId=crypto.randomUUID();
    async function api(op,args={},write=false){
      const input={op,...(op!=='stores' && {store:store.value}),...args};
      const response=await fetch(write?endpoint:endpoint+'?'+new URLSearchParams(input),
        write?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input),cache:'no-store'}:{cache:'no-store'});
      if(!response.ok) throw Error(response.status===409?'Another edit was saved. Reopen the group.':'Could not '+op+' card groups.');
      return response.json();
    }
    function condition(key,c={metric:'pending',min:1}){
      const block=document.createElement('p');block.innerHTML='<select aria-label="Metric">'+Object.entries(labels).map(([k,l])=>option(k,l)).join('')+
        '</select> <label>At least <input type="number" min="1" max="99999" required></label> <button type="button">Remove</button>';
      block.querySelector('select').value=c.metric;block.querySelector('input').value=c.min;const filters=document.createElement('span');
      filters.innerHTML=' <label>Window <select name="days">'+[1,7,30,90].map(n=>option(String(n),n+' days')).join('')+
        '</select></label> <label>Source <select name="placement">'+option('','Any')+option('banner','Banner')+option('product_list','Product list')+
        '</select></label> <label>Product ID <input name="product" maxlength="36"></label>';
      block.insertBefore(filters,block.querySelector('button'));filters.querySelector('[name=days]').value=String(c.days||30);
      filters.querySelector('[name=placement]').value=c.placement||'';filters.querySelector('[name=product]').value=c.product||'';
      const toggle=()=>{filters.hidden=block.querySelector('select').value==='pending';};toggle();block.querySelector('select').onchange=toggle;
      block.querySelector('button').onclick=()=>block.remove();
      q('[data-kind='+key+'] div').append(block);
    }
    function display(r){
      report.innerHTML='<h2>Membership</h2><p>'+Number(r.included)+' included · '+Number(r.excluded)+' excluded · '+Number(r.unknown)+' unknown · '+Number(r.total)+' cards</p>'+
        '<h3>Cards with an observed add to cart in the last 30 days</h3><ul>'+r.comparison.map(x=>'<li>'+H.h(x.state)+': '+Number(x.observed_cart_add)+' / '+Number(x.cards)+' cards</li>').join('')+
        '</ul><p>Cards without an observed add may have missing activity.</p>'+
        '<details><summary>Card matches and evidence (first 100)</summary><ul>'+r.members.map(m=>'<li>'+H.h(m.sn)+' · '+H.h(m.state)+'<ul>'+
          m.conditions.map(c=>'<li>'+H.h(labels[c.condition.metric])+' ≥ '+Number(c.condition.min)+' · '+
          (c.observed==null?'Unknown':Number(c.observed)+' observed')+'</li>').join('')+'</ul></li>').join('')+'</ul></details>'+
        (Object.entries(r.transitions).length?'<p>'+Object.entries(r.transitions).map(([k,n])=>H.h(k.replaceAll('_',' '))+': '+Number(n)).join(' · ')+'</p>':'');
    }
    async function select(){
      const seq=++generation;const row=rows.find(x=>x.id===groups.value);
      draftId=crypto.randomUUID();name.value=row?.name||'';report.replaceChildren();history.replaceChildren();q('[data-changes] ul').replaceChildren();status.textContent='';
      q('[data-refresh]').disabled=!row;
      for(const key of ['include','exclude']){
        q('[data-kind='+key+'] div').replaceChildren();
        for(const c of row?.rule[key]||(key==='include'?[{metric:'pending',min:1}]:[])) condition(key,c);
      }
      if(!row)return;
      const [r,versions,changes]=await Promise.all([api('preview',{id:row.id,version:row.version}),api('versions',{id:row.id}),api('history',{id:row.id})]);
      if(seq!==generation)return;display(r);q('[data-changes] ul').innerHTML=changes.map(c=>'<li>v'+Number(c.version)+' · '+H.h(c.reason.replaceAll('_',' '))+
        ' · '+Number(c.observations)+' · '+H.h(window.WorkspaceTime.formatDisplay(c.observed_at))+'</li>').join('');history.innerHTML=versions.map(v=>'<li>Version '+Number(v.version)+' · '+H.h(v.name)+' · '+
        H.h(['include','exclude'].map(key=>key+' '+v.rule[key].map(c=>labels[c.metric]+' ≥ '+c.min).join(', ')).join(' / '))+'</li>').join('');
    }
    async function load(id=''){
      const seq=++generation;const next=await api('list');if(seq!==generation)return;rows=next;
      groups.innerHTML=option('','New group')+rows.map(x=>option(x.id,x.name+' · v'+x.version)).join('');groups.value=id;await select();
    }
    function run(fn){return async()=>{try{await fn();}catch(e){status.textContent=e.message;}};}
    async function write(save){
      if(busy)return;busy=true;const row=rows.find(x=>x.id===groups.value),id=row?.id||draftId;
      const params={id,version:row?.version||0};
      try {
        if(save){
          const rule={};for(const key of ['include','exclude']) rule[key]=Array.from(q('[data-kind='+key+'] div').children,p=>{const metric=p.querySelector('select').value, placement=p.querySelector('[name=placement]').value, product=p.querySelector('[name=product]').value.trim();
            return {metric,min:Number(p.querySelector('input').value),...(metric!=='pending' && {days:Number(p.querySelector('[name=days]').value),...(placement && {placement}),...(product && {product})})};});
          if(!rule.include.length)throw Error('Add an inclusion condition.');
          const result=await api('save',{...params,name:name.value,rule},true);params.version=result.version;
        }
        const r=await api('refresh',params,true);await load(id);display(r);status.textContent=(save?'Version saved. ':'')+r.changes+' membership observations recorded.';
      }finally{busy=false;}
    }
    q('form').onsubmit=e=>{e.preventDefault();run(()=>write(true))();};
    q('[data-refresh]').onclick=run(()=>write(false));
    root.querySelectorAll('[data-add]').forEach(b=>b.onclick=()=>condition(b.dataset.add));
    groups.onchange=run(select);store.onchange=run(()=>load());
    await run(async()=>{const stores=await api('stores');store.innerHTML=stores.map(x=>option(x.id,x.name)).join('');
      if(stores.length)await load();else{q('form').hidden=true;status.textContent='No available DTC store.';}})();
  });
})();
