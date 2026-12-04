(() => {
  const H=window.Hub, h=H.h, path='/brand/settings/preview', api='/api/admin/profile-preview';
  const sectionKeys={
    'Product Preferences':['flavor_preference','consumption_occasion'],
    'Shopping Behavior':['shopping_list_interest','purchase_intent','replenishment_cycle'],
    'Household Profile':['household_size','active_time','engagement_level'],
    'Content Interests':['content_interest','recipe_interest'],
  };
  let handoff, active;
  H.openProfilePreview=values=>{handoff={...values,channel:H.channel()}; H.go(path);};
  const field=(name,input)=>'<label class="pp-field"><span>'+h(name)+'</span>'+input+'</label>';
  const option=(id,label,selected)=>'<option value="'+h(id)+'"'+(id===selected?' selected':'')+'>'+h(label)+'</option>';
  const button=(name,action,extra='')=>'<button type="button" class="btn" data-pp="'+action+'" '+extra+'>'+h(name)+'</button>';
  H.page(path,()=>H.head({crumb:'Settings',title:'Preview',desc:'See For You through the eyes of a cardholder.'})+
    '<div class="pp-layout" data-preview-root><section class="panel pp-profile"><header class="panel-head"><h2>Cardholder profile</h2></header><div class="panel-body stack">'+
    field('Preview channel','<select data-pp="channel">'+option('dtc','DTC',H.channel())+option('amazon','Amazon',H.channel())+'</select>')+
    '<div data-pp-box></div><div><h3>Profile tags</h3><p class="muted">Unspecified facts are unknown.</p><div data-pp-tags></div></div>'+
    field('Preview time','<input type="datetime-local" data-pp="at">')+
    '<small class="muted">Local time · '+h(Intl.DateTimeFormat().resolvedOptions().timeZone)+' · Leave blank for now.</small>'+
    '<div data-pp-drafts></div><div data-pp-options-error role="status"></div></div></section>'+
    '<section class="panel pp-result"><header class="panel-head"><h2>Consumer For You</h2><div data-pp-modes></div></header>'+
    '<div class="pp-stage"><div class="pp-phone"><iframe title="Consumer For You" sandbox="allow-scripts allow-same-origin" referrerpolicy="origin"></iframe><div class="pp-cover" role="status" data-preview-status>Loading For You…</div></div>'+
    '<div class="pp-delivery" data-pp-delivery></div></div></section></div>');
  async function read(url,body,signal) {
    const opts={credentials:'same-origin',cache:'no-store',signal};
    if(body)Object.assign(opts,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const response=await ((!body&&window.takeInitialBrandRead?.(url))||fetch(url,opts));
    if(!response)throw new Error('Preview could not connect.');
    const data=await response.json();
    if(!response.ok)throw new Error(data.error||data.message||'Preview could not load.');
    return data;
  }
  function mount(root) {
    const channel=H.channel(), incoming=handoff?.channel===channel?handoff:null;
    handoff=null;
    const state={channel,box:'',facts:{},tags:[],adding:false,at:'',draft:incoming?.draft||null,
      appearance:incoming?.appearance,mode:incoming?'draft':'published',catalog:null,scene:null,ready:false,index:0,serial:0};
    const frame=root.querySelector('iframe'), cover=root.querySelector('[data-preview-status]');
    const get=attr=>root.querySelector('[data-pp-'+attr+']');
    const origin=document.querySelector('meta[name="hommio-consumer-origin"]')?.content;
    let controller, expiry, handshake, currentSession;
    const lifetime=new AbortController();
    const live=()=>root.isConnected&&!lifetime.signal.aborted;
    active={root,dispose(){controller?.abort();lifetime.abort();clearTimeout(expiry);clearTimeout(handshake);}};
    function showCover(message,retry=false){cover.hidden=false;cover.textContent=message;if(retry)cover.insertAdjacentHTML('beforeend',button('Retry','retry'));}
    function catalogControls() {
      const {catalog,box,draft}=state;
      get('box').innerHTML=field('Batch','<select data-pp="box"'+(!catalog?' disabled':'')+'>'+option('','Unspecified',box)+
        (catalog?.batches||[]).map(b=>option(b.id,b.label,box)).join('')+'</select>');
      const selected=draft?.snapshot?'editor':draft?.id||'';
      get('drafts').innerHTML=field('Campaign draft','<select data-pp="draft"'+(!catalog||incoming?.appearance?' disabled':'')+'>'+option('','Select a draft',selected)+
        (incoming?.draft?option('editor',(incoming.name||'Campaign')+' · Editor snapshot',selected):'')+
        (catalog?.drafts||[]).map(d=>option(d.id,d.name,selected)).join('')+'</select>')+
        (incoming?.appearance?'<small>Brand identity · Editor snapshot</small>':'');
      tags();
    }
    function tags(){
      const filters=state.catalog?.filters||[];
      const rows=state.tags.map(key=>{
        const f=filters.find(f=>f.key===key);if(!f)return '';
        const values=state.facts[key]||[];
        const picker=f.multiple?'<fieldset class="pp-checks"><legend>'+h(f.label)+'</legend>'+
          f.options.map(o=>'<label><input type="checkbox" data-fact="'+h(key)+'" value="'+h(o.value)+'"'+(values.includes(o.value)?' checked':'')+'>'+h(o.label)+'</label>').join('')+'</fieldset>':
          field(f.label,'<select data-fact="'+h(key)+'">'+option('','Unknown',values[0])+f.options.map(o=>option(o.value,o.label,values[0])).join('')+'</select>');
        return '<div class="pp-tag">'+picker+button('Remove','remove','data-key="'+h(key)+'" aria-label="Remove '+h(f.label)+'"')+'</div>';
      });
      const available=filters.filter(f=>!state.tags.includes(f.key));
      if(state.adding){
        const groups=new Map();
        for(const f of available){
          const category=f.category||Object.keys(sectionKeys).find(k=>sectionKeys[k].includes(f.key))||'Product Preferences';
          if(!groups.has(category))groups.set(category,[]);
          groups.get(category).push(option(f.key,f.label));
        }
        rows.push(field('Profile tag','<select data-pp="add-key">'+option('','Choose a tag','')+
          [...groups].map(([k,opts])=>'<optgroup label="'+h(k)+'">'+opts.join('')+'</optgroup>').join('')+'</select>'));
      }else rows.push(button('Add profile tag','add',!available.length?'disabled':''));
      get('tags').innerHTML=rows.join('');
    }
    function modes(){
      const draftAllowed=Boolean(state.draft||state.appearance);
      get('modes').innerHTML=button('Published','published','aria-pressed="'+(state.mode==='published')+'"')+
        button('With draft','with-draft',(draftAllowed?'':'disabled ')+'aria-pressed="'+(state.mode==='draft')+'"');
    }
    const key=r=>r.campaignId+'/'+(r.groupId||'');
    function delivery(view) {
      const rows=view?.placements||[],sections=[];
      if(state.mode==='draft'&&state.scene.draftIssue)sections.push('<p role="alert">'+h(state.scene.draftIssue)+'</p>');
      if(state.mode==='draft'&&state.scene.projected){
        const base=state.scene.published, before=base.placements.filter(r=>r.position<=5), after=rows.filter(r=>r.position<=5);
        const changes=[];
        for(const r of after){const prev=before.find(x=>key(x)===key(r));
          if(!prev)changes.push('Added · '+(r.audience||r.campaign));
          else if(prev.position!==r.position)changes.push('Moved '+prev.position+' → '+r.position+' · '+(r.audience||r.campaign));
          if(prev&&JSON.stringify(base.home.banners[prev.position-1])!==JSON.stringify(view.home.banners[r.position-1]))changes.push('Content changed · '+(r.audience||r.campaign));}
        for(const r of before)if(!after.some(x=>key(x)===key(r)))changes.push('Removed · '+(r.audience||r.campaign));
        sections.push('<h3>Draft comparison</h3><p>'+h(changes.join(' · ')||'The first five positions are unchanged.')+'</p>');
      }
      if(view){
        sections.push('<h3>Banner order</h3>');
        const visible=rows.filter(r=>r.position&&r.position<=5);
        if(!visible.length)sections.push('<p>'+h(view.home.banners.length?'Showing channel defaults.':'No campaign or default Banner for this profile.')+'</p>');
        for(const r of visible)sections.push('<button type="button" class="pp-placement" data-pp="position" data-index="'+(r.position-1)+'"><b>'+r.position+'</b><span><strong>'+h(r.campaign)+'</strong><small>'+h(r.audience||'Campaign audience')+' · Priority '+h(r.priority)+'</small></span></button>');
        for(const [label,items] of [['Beyond the first five',rows.filter(r=>r.position>5)],['Not shown',rows.filter(r=>r.reason)]])if(items.length)sections.push('<details><summary>'+label+' ('+items.length+')</summary>'+items.map(r=>'<p><strong>'+h(r.campaign)+'</strong><br>'+h([r.audience,r.reason||'Position '+r.position].filter(Boolean).join(' · '))+'</p>').join('')+'</details>');
      }
      get('delivery').innerHTML=sections.join('')+'<small class="muted">Guest cardholder · No personal coupons</small>';
    }
    function paint(){
      if(!live()||!state.scene)return;
      const draft=state.mode==='draft', view=draft&&state.draft?state.scene.projected:state.scene.published;
      modes();delivery(view);
      if(!view){showCover(state.scene.draftIssue||'Draft unavailable.');return;}
      if(!state.ready)return;
      currentSession=state.scene.session+'/'+state.mode+'/'+state.index;
      frame.contentWindow.postMessage({type:'hommio-for-you-show',session:currentSession,expiresAt:state.scene.expiresAt,
        home:view.home,index:state.index,appearance:draft?state.appearance:undefined},origin);
    }
    async function refresh(){
      const serial=++state.serial;
      controller?.abort();controller=new AbortController();clearTimeout(expiry);
      state.scene=null;state.index=0;currentSession=null;delete root.dataset.readyChannel;
      modes();get('delivery').textContent='';
      if(!origin){showCover('Set the consumer application origin to open For You.');return;}
      showCover('Loading For You…');
      try{
        const simple=!state.box&&!state.draft&&!Object.keys(state.facts).length&&!state.at;
        const result=simple?await read(api+'?view=published&channel='+channel,null,controller.signal):
          await read(api,{channel,box:state.box||null,facts:state.facts,at:state.at?new Date(state.at).toISOString():null,draft:state.draft},controller.signal);
        if(serial!==state.serial||!live())return;
        state.scene=result;paint();
        expiry=setTimeout(()=>{if(live()){state.scene=null;currentSession=null;get('delivery').textContent='';showCover('Preview expired.',true);}},Math.max(0,result.expiresAt-Date.now()));
      }catch(e){if(serial===state.serial&&live())showCover(e.message,true);}
    }
    async function options(){
      try{state.catalog=await read(api+'/options?channel='+channel,null,lifetime.signal);
        if(live()){get('options-error').textContent='';catalogControls();}}
      catch(e){if(live())get('options-error').innerHTML=h(e.message)+' '+button('Retry options','options');}
    }
    window.addEventListener('message',e=>{
      if(!live()||e.source!==frame.contentWindow||e.origin!==origin)return;
      if(e.data?.type==='hommio-for-you-ready'){state.ready=true;clearTimeout(handshake);paint();}
      if(e.data?.type==='hommio-for-you-painted'&&currentSession&&e.data.session===currentSession){cover.hidden=true;root.dataset.readyChannel=channel;}
    },{signal:lifetime.signal});
    function loadFrame(){
      if(!origin)return;
      state.ready=false;
      frame.src=origin+'/for-you-preview.html';
      clearTimeout(handshake);
      handshake=setTimeout(()=>{if(live()&&!state.ready)showCover('The consumer application could not connect.',true);},10000);
    }
    root.addEventListener('change',e=>{
      const input=e.target,action=input.dataset.pp,fact=input.dataset.fact;
      if(action==='channel'){H.switchChannel(input.value);return;}
      if(action==='add-key'){if(input.value)state.tags.push(input.value);state.adding=false;tags();return;}
      if(action==='box')state.box=input.value;
      else if(action==='draft'){state.draft=input.value==='editor'?incoming.draft:input.value?{id:input.value}:null;state.mode=state.draft?'draft':'published';}
      else if(action==='at')state.at=input.value;
      else if(fact){
        const values=input.type==='checkbox'?[...root.querySelectorAll('input[data-fact]:checked')].filter(i=>i.dataset.fact===fact).map(i=>i.value):[input.value].filter(Boolean);
        if(values.length)state.facts[fact]=values;else delete state.facts[fact];
      }else return;
      refresh();
    });
    root.addEventListener('click',e=>{
      const el=e.target.closest('button[data-pp]');if(!el)return;
      switch(el.dataset.pp){
        case 'add':state.adding=true;tags();get('tags').querySelector('[data-pp="add-key"]').focus();return;
        case 'remove':state.tags=state.tags.filter(k=>k!==el.dataset.key);delete state.facts[el.dataset.key];tags();refresh();return;
        case 'options':options();return;
        case 'retry':if(!state.ready)loadFrame();refresh();return;
        case 'published':case 'with-draft':state.mode=el.dataset.pp==='published'?'published':'draft';state.index=0;paint();return;
        case 'position':state.index=Number(el.dataset.index);paint();return;
      }
    });
    catalogControls();loadFrame();refresh();options();
  }
  H.afterRender(()=>{const root=document.querySelector('[data-preview-root]');if(active?.root===root)return;active?.dispose();active=null;if(root)mount(root);});
})();
