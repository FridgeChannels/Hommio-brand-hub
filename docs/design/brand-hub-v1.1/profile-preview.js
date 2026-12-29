(() => {
  const H=window.Hub, h=H.h, path='/brand/settings/preview', api='/api/admin/profile-preview';
  const allCards='All registered cards in this channel';
  const operators={is:'Is',is_not:'Is not',any:'Is any of',all:'Is all of',none:'Is none of',
    contains:'Contains',not_contains:'Does not contain'};
  const negative=op=>['is_not','none','not_contains'].includes(op);
  let handoff, active;
  H.openProfilePreview=values=>{handoff={...values,channel:H.channel()}; H.go(path);};
  const customerId=()=>window.brandAccount?.customer?.id;
  H.openRecipePreview=(id,from)=>H.go(path,false,{recipePreview:{id,from,channel:H.channel(),customerId:customerId()}});
  H.selectedRecipePreview=()=>{
    const selection=history.state?.pageState?.recipePreview;
    return selection?.channel===H.channel()&&selection.customerId===customerId()?selection:null;
  };
  H.startPreviewDocument=async()=>{
    if(H.selectedRecipePreview()){
      document.head.insertAdjacentHTML('beforeend','<link rel="stylesheet" href="./insights.css"><link rel="stylesheet" href="./engagement-preview.css">');
      try{await Promise.all([import('./consumer-preview.js'),import('./engagement-preview.js')]);}
      catch(error){console.error('Could not load recipe preview',error);}
    }
    H.render();
  };
  const field=(name,input)=>'<label class="field"><span>'+h(name)+'</span>'+input.replace(/^<(select|input)\b/,'<$1 aria-label="'+h(name)+'"')+'</label>';
  const option=(id,label,selected)=>'<option value="'+h(id)+'"'+(id===selected?' selected':'')+'>'+h(label)+'</option>';
  const button=(name,action,{attrs,...options}={})=>H.button(name,'',{...options,attrs:{'data-pp':action,...attrs}});
  const spinner='<span class="ui-spinner" aria-hidden="true"></span>';
  H.page(path,()=>H.ctx.query.get('mode')==='recipe'||H.selectedRecipePreview()
    ?H.recipePreviewPage?.()??(H.head({title:'Preview'})+'<p role="alert">Could not open the recipe preview. Reload to try again.</p>')
    :H.head({crumb:'Settings',title:'Preview',desc:'Explore the consumer experience for this channel.'})+
    '<div class="pp-workspace"><div class="pp-layout" data-preview-root><section class="panel pp-profile" aria-labelledby="pp-profile-title">'+
    '<header class="panel-head"><h2 id="pp-profile-title">Cardholder profile</h2></header><div class="panel-body stack">'+
    '<div data-pp-audiences></div>'+
    '<div data-pp-wallet hidden>'+field('Wallet scenario','<select data-pp="wallet-example">'+
      option('guest','Guest')+(H.channel()==='amazon'?'':option('coupon','Sample available coupon')+option('earn','Sample earn points'))+'</select>')+'</div>'+
    '<p data-pp-quikr-note class="small muted" hidden>Use Type to try search in this preview.</p>'+
    '<div data-pp-options-error class="ui-notice error" role="status" hidden></div></div></section>'+
    '<section class="panel pp-result" aria-labelledby="pp-result-title"><header class="panel-head"><h2 id="pp-result-title">Consumer’s View</h2></header>'+
    '<div class="pp-result-body"><p class="ui-notice" role="status" data-pp-draft-notice hidden></p><div class="pp-stage"><div class="pp-phone"><iframe title="Consumer For You" sandbox="allow-scripts allow-same-origin allow-forms" referrerpolicy="origin"></iframe>'+
    '<div class="pp-cover" role="status" data-preview-status>'+spinner+'<span>Loading For You…</span></div></div></div>'+
    '</div></section></div></div>');
  async function read(url,body,signal) {
    const errorMessage=H.loadError(url.startsWith(api+'/options')?'preview options':'the preview');
    const opts={credentials:'same-origin',cache:'no-store',signal};
    if(body)Object.assign(opts,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const response=await ((!body&&window.takeInitialBrandRead?.(url))||fetch(url,opts));
    if(!response)throw new Error(errorMessage);
    const data=await response.json();
    if(!response.ok)throw new Error(response.status>=500||!data.error&&!data.message
      ?errorMessage:data.error||data.message);
    return data;
  }
  function mount(root) {
    const channel=H.channel(), incoming=handoff?.channel===channel?handoff:null;
    handoff=null;
    const state={draft:incoming?.draft||null,audience:incoming?.draft?'0':'',
      appearance:incoming?.appearance||null,catalog:null,scene:null,ready:false,index:0,serial:0};
    const frame=root.querySelector('iframe'), cover=root.querySelector('[data-preview-status]');
    const get=attr=>root.querySelector('[data-pp-'+attr+']');
    const origin=document.querySelector('meta[name="hommio-consumer-origin"]')?.content;
    let cardMode=false, controller, expiry, handshake, currentSession, catalogPending=false, displayRevision=0;
    const sectionReads=new Map();
    const lifetime=new AbortController();
    const live=()=>root.isConnected&&!lifetime.signal.aborted;
    active={root,dispose(){controller?.abort();lifetime.abort();clearTimeout(expiry);clearTimeout(handshake);}};
    const moreProducts=H.moreDraftProducts?.();
    let focusMore=H.ctx.query.get('section')==='more';
    function showCover(message,{retry=false,loading=false}={}){
      frame.inert=true;
      get('wallet').hidden=true;
      get('quikr-note').hidden=true;
      cover.hidden=false;
      cover.innerHTML=(loading?spinner:'')+'<span>'+h(message)+'</span>'+(retry?button('Retry','retry',{size:'sm'}):'');
    }
    function draftRecord(){return state.draft?.snapshot||state.catalog?.drafts.find(d=>d.id===state.draft?.id);}
    function draftGroups(record) {
      const groups=record?.audienceGroups||record?.groups;
      if(groups?.length)return groups;
      const rules=record?.audience||[];
      const batchIds=rules.filter(r=>r.kind==='batch'&&r.boxId).map(r=>r.boxId);
      const filters=rules.filter(r=>r.kind==='dimension'&&typeof r.value==='string').map(r=>{
        const legacy={membership_tier:'toki_tier',shopping_ingredient:'shopping_list_interest'};
        const filter=legacy[r.dimensionKey]||r.dimensionKey;
        let value=r.value;
        if(r.dimensionKey==='shopping_ingredient')value='item:'+value.toLowerCase();
        if(r.dimensionKey==='membership_tier')value=filterOptions(filter).find(o=>o.label.toLowerCase()===value.toLowerCase())?.value||value;
        return {filter,operator:'is',values:[value]};
      });
      return [{name:'Campaign audience',type:'custom',cardScope:batchIds.length?'batches':'all',batchIds,filters:filters.length?[filters]:[]}];
    }
    function audiences() {
      if(state.draft)return draftGroups(draftRecord()).map((group,index)=>({group,value:String(index)}));
      const shared=(state.catalog?.sharedAudiences||[]).map(item=>({value:item.id,
        group:{...item.rules,id:item.id,name:item.name,type:'custom'}}));
      const ids=new Set(shared.map(item=>item.value));
      const published=Object.entries(state.catalog?.publishedGroups||{}).flatMap(([id,groups])=>groups.map((group,index)=>
        ({group,value:id+'/'+index,campaign:state.catalog.publishedNames?.[id]})));
      return shared.concat(published.filter(item=>!ids.has(item.group.audienceId)));
    }
    function catalogFieldAttributes() {
      if(state.catalog)return '';
      return get('options-error').hidden?' aria-busy="true"':' disabled';
    }
    function catalogControls() {
      const focused=document.activeElement;
      audienceControls();
      if(focused?.matches('select[data-pp]')&&!focused.isConnected){
        const control=root.querySelector('select[data-pp="'+focused.dataset.pp+'"]');
        (control?.disabled?get('options-error').querySelector('button'):control)?.focus({preventScroll:true});
      }
    }
    const batchLabel=id=>state.catalog?.batches.find(b=>b.id===id)?.label||id;
    const filterDef=key=>state.catalog?.filters.find(f=>f.key===key);
    const filterOptions=key=>filterDef(key)?.options||[];
    const ruleValue=(rule,value)=>filterOptions(rule.filter).find(o=>o.value===value)?.label||value;
    const ruleText=rule=>[filterDef(rule.filter)?.label||rule.filter,operators[rule.operator]||rule.operator,
      (rule.values||[]).map(value=>ruleValue(rule,value)).join(', ')].filter(Boolean).join(' ');
    const rulesText=rules=>(rules||[]).map(clause=>clause.filter(r=>r.filter).map(ruleText).join(' AND ')).filter(Boolean).join(' OR ');
    function audienceControls() {
      const choices=audiences();
      const selected=choices.find(a=>a.value===state.audience);
      const names=choices.map(a=>a.group.name);
      const options=choices.map(({group,value,campaign})=>option(value,
        names.indexOf(group.name)!==names.lastIndexOf(group.name)?group.name+' · '+(campaign||group.id?.slice(0,8)||value):group.name,state.audience));
      get('audiences').innerHTML=field('Audience','<select data-pp="audience"'+catalogFieldAttributes()+'>'+
        (state.draft?'':option('','All',state.audience))+options.join('')+'</select>')+
        '<section class="pp-scope" aria-label="Audience scope"'+(!state.catalog?' hidden':'')+' data-pp-scope></section>';
      audienceScope(selected?.group);
    }
    function audienceScope(group) {
      const batches=group?.cardScope==='batches';
      const criteria=group?.type==='remaining'?'All other eligible households':group?.type==='recommended'?group.criteria||'Saved recommendation':rulesText(group?.filters);
      const excludes=rulesText(group?.exclusions);
      get('scope').innerHTML='<dl><dt>Card range</dt><dd>'+h(batches?'Selected batches':allCards)+'</dd>'+
        (batches?'<dt>Batches</dt><dd>'+((group.batchIds||[]).map(id=>h(batchLabel(id))).join(', ')||'No batches selected')+'</dd>':'')+
        '<dt>Filters</dt><dd>'+h(criteria||'No filters')+'</dd>'+
        (excludes?'<dt>Exclusions</dt><dd>'+h(excludes)+'</dd>':'')+'</dl>';
    }
    function matchesRule(values,rule) {
      if(!values||!rule.values?.length)return false;
      if(rule.operator==='all')return rule.values.every(v=>values.includes(v));
      const overlap=rule.values.some(v=>values.includes(v));
      return negative(rule.operator)?!overlap:overlap;
    }
    function exampleFacts(clause,exclusions) {
      const facts={};
      const excludedRules=exclusions.flat();
      const keys=new Set([...clause,...excludedRules].map(r=>r.filter));
      for(const key of keys) {
        const field=filterDef(key), rules=clause.filter(r=>r.filter===key);
        const options=filterOptions(key).map(o=>o.value);
        if(!field||rules.some(r=>!operators[r.operator]||!r.values?.length||r.values.some(v=>!options.includes(v))))return null;
        const values=options.filter(v=>rules.every(r=>!negative(r.operator)||!r.values.includes(v)));
        // Prefer values that keep the example outside saved exclusions.
        const preferred=values.filter(v=>!excludedRules.some(r=>r.filter===key&&!negative(r.operator)&&r.values.includes(v)));
        const candidates=[...preferred,...values.filter(v=>!preferred.includes(v))];
        let chosen;
        if(!field.multiple) {
          const value=candidates.find(v=>rules.every(r=>matchesRule([v],r)));
          if(value)chosen=[value];
        } else {
          chosen=[...new Set(rules.filter(r=>r.operator==='all').flatMap(r=>r.values))];
          for(const rule of rules.filter(r=>!negative(r.operator)&&r.operator!=='all')) {
            if(!matchesRule(chosen,rule)){
              const value=candidates.find(v=>rule.values.includes(v));
              if(value)chosen.push(value);
            }
          }
          if(!chosen.length&&key!=='klaviyo_segment'&&candidates.length)chosen.push(candidates[0]);
        }
        if(!chosen||chosen.some(v=>!values.includes(v))||!rules.every(r=>matchesRule(chosen,r)))return null;
        facts[key]=chosen;
      }
      return exclusions.some(c=>c.length&&c.every(r=>matchesRule(facts[r.filter],r)))?null:facts;
    }
    function exampleProfile(group) {
      if(!group)return {box:null,facts:{}};
      const box=group.cardScope==='batches'?group.batchIds?.find(id=>state.catalog.batches.some(b=>b.id===id)):null;
      const clauses=group.filters?.length?group.filters:[[]];
      const facts=group.type==='custom'&&clauses.map(c=>exampleFacts(c,group.exclusions||[])).find(Boolean);
      const issue=(!facts||(group.cardScope==='batches'&&!box))?'No matching profile could be simulated from the available audience values.':'';
      return {box:box||null,facts:facts||{},issue};
    }
    function evaluationTime(record) {
      const start=Date.parse(record?.startsAt),end=Date.parse(record?.endsAt),now=Date.now();
      return start<end&&(now<start||now>end)?new Date(start).toISOString():null;
    }
    function paint(){
      if(!live()||!state.scene)return;
      const view=state.draft?state.scene.projected:state.scene.published;
      if(!view){showCover(state.scene.draftIssue||'Draft unavailable.');return;}
      const notice=get('draft-notice');
      const groupId=audiences().find(a=>a.value===state.audience)?.group.id;
      const selected=state.draft&&view.placements?.find(row=>row.draft&&(row.groupId||null)===(groupId||null));
      notice.textContent=moreProducts?'Unsaved product list. Return to More to save your changes.':state.draft?(state.scene.draftIssue||selected?.reason||
        (selected?.position>5?'Draft Banner is beyond the first five positions.':'')):'';
      notice.hidden=!notice.textContent;
      if(!state.ready)return;
      currentSession=state.scene.session+'/'+(++displayRevision);
      frame.contentWindow.postMessage({type:'hommio-for-you-show',session:currentSession,cardId:state.scene.session,expiresAt:state.scene.expiresAt,
        ...(focusMore?{section:'more'}:{}),
        home:moreProducts?{...view.home,products:moreProducts}:view.home,index:state.index,appearance:state.appearance?{name:state.appearance.name,logoUrl:state.appearance.logo,wordmarkUrl:state.appearance.wordmark,primaryColor:state.appearance.primaryColor,secondaryColor:state.appearance.secondaryColor}:undefined},origin);
    }
    let dimensionRead;
    async function loadDimensions(){
      if(!state.catalog?.needsDimensions)return;
      dimensionRead??=read(api+'/options?channel='+channel+'&scope=dimensions',null,lifetime.signal)
        .then(data=>{if(live())Object.assign(state.catalog,data,{needsDimensions:false});})
        .finally(()=>{dimensionRead=null;});
      await dimensionRead;
    }
    async function refresh(){
      const serial=++state.serial;
      controller?.abort();controller=new AbortController();clearTimeout(expiry);
      sectionReads.clear();
      state.scene=null;state.index=0;currentSession=null;delete root.dataset.readyChannel;
      get('wallet').querySelector('select').value='guest';
      get('draft-notice').hidden=true;
      if(!origin){showCover('Set the consumer application origin to open For You.');return;}
      showCover('Loading For You…',{loading:true});
      if(state.draft&&!state.catalog){options();return;}
      const useCard=!state.audience&&!state.draft&&!state.appearance&&H.ctx.query.get('section')!=='more';
      cardMode=useCard;
      if(useCard){
        clearTimeout(handshake);
        state.ready=false;
        try{
          const {sn}=await read('/api/admin/component-preview/quikr-card?channel='+channel,{},controller.signal);
          if(serial!==state.serial||!live())return;
          if(typeof sn!=='string'||!sn.trim())throw new Error(H.loadError('the preview'));
          const url=new URL('/p/'+encodeURIComponent(sn),origin);
          frame.allow="microphone 'src'";
          frame.sandbox.add('allow-popups','allow-popups-to-escape-sandbox','allow-top-navigation-by-user-activation');
          frame.src=url.href;
          frame.inert=false;
          cover.hidden=true;
          root.dataset.readyChannel=channel;
        }catch(error){if(serial===state.serial&&live())showCover(error.message,{retry:true});}
        if(serial===state.serial&&live())options();
        return;
      }
      if(!state.ready){
        frame.removeAttribute('allow');
        frame.sandbox.remove('allow-popups','allow-popups-to-escape-sandbox','allow-top-navigation-by-user-activation');
        loadFrame();
      }
      const group=audiences().find(a=>a.value===state.audience)?.group;
      if(group&&state.catalog?.needsDimensions){
        get('scope').textContent='Loading audience details…';
        try{await loadDimensions();}
        catch(error){if(serial===state.serial&&live())showCover(error.message,{retry:true});return;}
        if(serial!==state.serial||!live())return;
        audienceScope(group);
      }
      const {box,facts,issue}=exampleProfile(group);
      get('scope').querySelector('[data-pp-profile-issue]')?.remove();
      if(issue)get('scope').insertAdjacentHTML('beforeend','<p data-pp-profile-issue role="status">'+h(issue)+'</p>');
      const at=evaluationTime(draftRecord());
      try{
        const simple=!state.audience&&!state.draft;
        const result=simple?await read(api+'?view=published&channel='+channel,null,controller.signal):
          await read(api,{channel,box,facts,at,draft:state.draft},controller.signal);
        if(serial!==state.serial||!live())return;
        state.scene=result;
        const position=result.projected?.placements.find(r=>r.draft&&(r.groupId||null)===(group?.id||null)&&r.position<=5)?.position;
        if(position)state.index=position-1;
        paint();if(!state.ready||result.draftIssue)options();
        expiry=setTimeout(()=>{if(live()){state.scene=null;currentSession=null;get('draft-notice').hidden=true;showCover('Preview expired.',{retry:true});}},Math.max(0,result.expiresAt-Date.now()));
      }catch(e){if(serial===state.serial&&live()){showCover(e.message,{retry:true});options();}}
    }
    async function options(){
      if(catalogPending||state.catalog||!live())return;
      catalogPending=true;
      try{state.catalog=await read(api+'/options?channel='+channel+(state.draft?'':'&scope=picker'),null,lifetime.signal);
        if(live()){
          get('options-error').hidden=true;catalogControls();
          if(state.draft&&!state.scene)refresh();
        }}
      catch(e){if(live()){
        get('options-error').hidden=false;get('options-error').innerHTML=h(e.message)+' '+button('Retry options','options');
        catalogControls();
        if(state.draft&&!state.scene)showCover(e.message,{retry:true});
      }}
      finally{catalogPending=false;}
    }
    window.addEventListener('message',e=>{
      if(cardMode||!live()||e.source!==frame.contentWindow||e.origin!==origin)return;
      if(e.data?.type==='hommio-for-you-ready'){state.ready=true;clearTimeout(handshake);paint();}
      if(e.data?.type==='hommio-for-you-painted'&&currentSession&&e.data.session===currentSession){focusMore=false;frame.inert=false;cover.hidden=true;root.dataset.readyChannel=channel;options();}
      if(e.data?.type==='hommio-for-you-page'&&currentSession&&e.data.session===currentSession&&state.scene?.expiresAt>Date.now()){
        get('wallet').hidden=channel!=='dtc'||e.data.section!=='coupons';
        get('quikr-note').hidden=e.data.section!=='quikr';
      }
      if(e.data?.type==='hommio-for-you-section'&&currentSession&&e.data.session===currentSession&&state.scene?.expiresAt>Date.now()){
        const {page,session,request,question}=e.data;
        if(!['shopping','community','quikr','quikr-search','surveys'].includes(page)||!Number.isSafeInteger(request))return;
        const search=page==='quikr-search';
        if(search&&(typeof question!=='string'||!question.trim()||question.length>500))return;
        const fetchSection=()=>read(api+'/section?'+new URLSearchParams({channel,page,preview:state.scene.session}),
          search?{question}:null,controller.signal);
        if(!search&&!sectionReads.has(page)){
          const pending=fetchSection();
          sectionReads.set(page,pending);
          pending.catch(()=>{if(sectionReads.get(page)===pending)sectionReads.delete(page);});
        }
        const send=result=>{
          if(live()&&currentSession===session&&state.scene?.expiresAt>Date.now())frame.contentWindow.postMessage(
            {type:'hommio-for-you-section-result',session,request,page,...result},origin);
        };
        (search?fetchSection():sectionReads.get(page)).then(data=>send({data}),()=>send({error:true}));
      }
    },{signal:lifetime.signal});
    function loadFrame(){
      if(!origin)return;
      state.ready=false;
      frame.src=origin+'/for-you-preview.html';
      clearTimeout(handshake);
      handshake=setTimeout(()=>{if(live()&&!state.ready)showCover('The consumer application could not connect.',{retry:true});},10000);
    }
    root.addEventListener('change',e=>{
      const input=e.target;
      if(input.dataset.pp==='wallet-example'){
        if(!get('wallet').hidden&&currentSession&&state.scene?.expiresAt>Date.now())frame.contentWindow.postMessage(
          {type:'hommio-for-you-wallet-example',session:currentSession,example:input.value},origin);
        return;
      }
      if(input.dataset.pp!=='audience')return;
      state.audience=input.value;
      audienceScope(audiences().find(a=>a.value===state.audience)?.group);
      refresh();
    });
    root.addEventListener('click',e=>{
      const el=e.target.closest('button[data-pp]');if(!el)return;
      switch(el.dataset.pp){
        case 'options':options();return;
        case 'retry':refresh();return;

      }
    });
    catalogControls();void options();refresh();
  }
  H.afterRender(()=>{const root=document.querySelector('[data-preview-root]');if(active?.root===root)return;active?.dispose();active=null;if(root)mount(root);});
})();
