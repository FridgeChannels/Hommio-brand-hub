(() => {
  const H=window.Hub, h=H.h, path='/brand/settings/preview', api='/api/admin/profile-preview';
  const allCards='All registered cards in this channel';
  const operators={is:'Is',is_not:'Is not',any:'Is any of',all:'Is all of',none:'Is none of',
    contains:'Contains',not_contains:'Does not contain'};
  const negative=op=>['is_not','none','not_contains'].includes(op);
  let handoff, active;
  H.openProfilePreview=values=>{handoff={...values,channel:H.channel()}; H.go(path);};
  const field=(name,input)=>'<label class="field"><span>'+h(name)+'</span>'+input.replace(/^<(select|input)\b/,'<$1 aria-label="'+h(name)+'"')+'</label>';
  const option=(id,label,selected)=>'<option value="'+h(id)+'"'+(id===selected?' selected':'')+'>'+h(label)+'</option>';
  const button=(name,action,{attrs,...options}={})=>H.button(name,'',{...options,attrs:{'data-pp':action,...attrs}});
  const spinner='<span class="ui-spinner" aria-hidden="true"></span>';
  const disclosure=(label,content)=>'<details class="pp-disclosure"><summary><span>'+h(label)+'</span>'+H.icon('chevron-down',16)+
    '</summary><div class="pp-disclosure-body">'+content+'</div></details>';
  H.page(path,()=>H.head({crumb:'Settings',title:'Preview',desc:'See For You through the eyes of a cardholder.'})+
    '<div class="pp-workspace"><div class="pp-layout" data-preview-root><section class="panel pp-profile" aria-labelledby="pp-profile-title">'+
    '<header class="panel-head"><h2 id="pp-profile-title">Cardholder profile</h2></header><div class="panel-body stack">'+
    '<div data-pp-audiences></div><div data-pp-drafts></div><div data-pp-options-error class="ui-notice error" role="status" hidden></div></div></section>'+
    '<section class="panel pp-result" aria-labelledby="pp-result-title"><header class="panel-head"><h2 id="pp-result-title">Consumer For You</h2></header>'+
    '<div class="pp-result-body"><div class="pp-stage"><div class="pp-phone"><iframe title="Consumer For You" sandbox="allow-scripts allow-same-origin allow-forms" referrerpolicy="origin"></iframe>'+
    '<div class="pp-cover" role="status" data-preview-status>'+spinner+'<span>Loading For You…</span></div></div></div>'+
    '<aside class="pp-delivery" aria-label="Preview details" data-pp-delivery></aside></div></section></div></div>');
  async function read(url,body,signal) {
    if(!body&&window.initialProfileScene&&url===api+'?view=published&channel='+window.initialProfileChannel){
      const pending=window.initialProfileScene;delete window.initialProfileScene;
      const scene=await pending;
      if(scene?.expiresAt>Date.now())return scene;
    }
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
    const state={previous:null,draft:incoming?.draft||null,audience:incoming?.draft?'0':'',publishedAudience:'',
      appearance:incoming?.appearance||null,catalog:null,scene:null,ready:false,index:0,serial:0};
    const placeholder=root.querySelector('iframe'), cover=root.querySelector('[data-preview-status]');
    const preloaded=document.getElementById('preloaded-for-you');
    const frame=preloaded||placeholder;
    if(preloaded){
      if(placeholder.parentNode.moveBefore)placeholder.parentNode.moveBefore(frame,placeholder);
      else placeholder.parentNode.insertBefore(frame,placeholder);
      placeholder.remove();frame.removeAttribute('id');frame.hidden=false;
    }
    const get=attr=>root.querySelector('[data-pp-'+attr+']');
    const origin=document.querySelector('meta[name="hommio-consumer-origin"]')?.content;
    let controller, expiry, handshake, currentSession, catalogPending=false, displayRevision=0;
    const sectionReads=new Map();
    const lifetime=new AbortController();
    const live=()=>root.isConnected&&!lifetime.signal.aborted;
    active={root,dispose(){controller?.abort();lifetime.abort();clearTimeout(expiry);clearTimeout(handshake);}};
    let focusMore=H.ctx.query.get('section')==='more';
    function showCover(message,{retry=false,loading=false}={}){
      frame.inert=true;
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
      return Object.entries(state.catalog?.publishedGroups||{}).flatMap(([id,groups])=>groups.map((group,index)=>
        ({group,value:id+'/'+index,campaign:state.catalog.publishedNames?.[id]})));
    }
    function catalogControls() {
      const {catalog,draft}=state;
      const selected=draft?.snapshot?'editor':draft?.id||'';
      get('drafts').innerHTML=field('Campaign draft','<select data-pp="draft"'+(!catalog?' disabled':'')+'>'+
        option('',catalog&&!catalog.drafts.length&&!incoming?.draft?'No saved drafts':'Select a draft',selected)+
        (incoming?.draft?option('editor',(incoming.name||'Campaign')+' · Editor snapshot',selected):'')+
        (catalog?.drafts||[]).map(d=>option(d.id,d.name,selected)).join('')+'</select>');
      audienceControls();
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
        campaign&&names.indexOf(group.name)!==names.lastIndexOf(group.name)?group.name+' · '+campaign:group.name,state.audience));
      get('audiences').innerHTML=field('Audience','<select data-pp="audience"'+(!state.catalog?' disabled':'')+'>'+
        (state.draft?'':option('',allCards,state.audience))+options.join('')+'</select>')+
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
    function matchBasis(row) {
      const group=(row.draft?draftGroups(draftRecord()):state.catalog?.publishedGroups?.[row.campaignId])?.find(g=>g.id===row.groupId);
      return group?[group.cardScope==='batches'?'Batches · '+(group.batchIds||[]).map(batchLabel).join(', '):allCards,
        rulesText(group.filters),group.exclusions?.length?'Exclude '+rulesText(group.exclusions):''].filter(Boolean).join(' · '):'';
    }
    function delivery(view) {
      const rows=view?.placements||[],sections=[];
      if(state.draft&&state.scene.draftIssue)sections.push('<p class="ui-notice error" role="alert">'+h(state.scene.draftIssue)+'</p>');
      if(state.draft&&view){
        const groupId=audiences().find(a=>a.value===state.audience)?.group.id;
        const selected=rows.find(r=>r.draft&&(r.groupId||null)===(groupId||null));
        if(selected?.reason||selected?.position>5)sections.push('<p role="status">'+h(selected.reason||'Draft Banner is beyond the first five positions.')+'</p>');
      }
      if(view){
        sections.push('<section class="pp-delivery-section" aria-labelledby="pp-banner-order"><h3 id="pp-banner-order">Banner order</h3>');
        const visible=rows.filter(r=>r.position&&r.position<=5);
        if(!visible.length)sections.push('<p class="small muted">'+h(view.home.banners.length?'Showing channel defaults.':'No matching or default banners for this profile.')+'</p>');
        else sections.push('<div class="pp-placements">'+visible.map(r=>{
          const basis=matchBasis(r),index=r.position-1;
          return '<button type="button" class="pp-placement" data-pp="position" data-index="'+index+'" aria-pressed="'+(index===state.index)+'">'+
            '<span class="pp-rank">'+r.position+'</span><span class="pp-placement-text"><strong>'+h(r.campaign)+'</strong><small>'+h(r.audience||'Banner audience')+
            ' · Priority '+h(r.priority)+'</small>'+(basis?'<small>'+h(basis)+'</small>':'')+'</span></button>';
        }).join('')+'</div>');
        for(const [label,items] of [['Beyond the first five',rows.filter(r=>r.position>5)],['Not shown',rows.filter(r=>r.reason)]]){
          if(items.length)sections.push(disclosure(label+' ('+items.length+')',items.map(r=>'<p class="small"><strong>'+h(r.campaign)+'</strong><br>'+
            h([r.audience,r.reason||'Position '+r.position].filter(Boolean).join(' · '))+'</p>').join('')));
        }
        sections.push('</section>');
      }
      if(channel==='dtc'&&Array.isArray(state.scene.surveys)){
        sections.push('<section class="pp-delivery-section" aria-labelledby="pp-earn-surveys"><h3 id="pp-earn-surveys">Earn surveys</h3>');
        const available=state.scene.surveys.filter(s=>!s.reason);
        sections.push(available.length?'<ul class="pp-survey-list">'+available.map(s=>'<li>'+h(s.title)+'</li>').join('')+'</ul>':'<p class="small muted">No eligible surveys.</p>');
        const hidden=state.scene.surveys.filter(s=>s.reason);
        if(hidden.length)sections.push(disclosure('Surveys not shown ('+hidden.length+')',hidden.map(s=>'<p class="small">'+h(s.title)+' · '+h(s.reason)+'</p>').join('')));
        if(state.scene.surveys.length){
          const previous=state.previous,chosen=previous?.surveyId||state.scene.surveys[0].id;
          const value=previous?new Date(Date.parse(previous.at)-new Date(previous.at).getTimezoneOffset()*60000).toISOString().slice(0,16):'';
          sections.push(disclosure('Simulate a previous card submission',field('Survey','<select data-history-survey>'+
            state.scene.surveys.map(s=>option(s.id,s.title,chosen)).join('')+'</select>')+
            field('Previously submitted at','<input type="datetime-local" data-history-at value="'+h(value)+'">')+
            '<div class="pp-inline-actions">'+button('Apply submission time','history',{size:'sm'})+
            (previous?button('Clear submission','clear-history',{variant:'ghost',size:'sm'}):'')+'</div>'));
        }
        sections.push('</section>');
      }
      get('delivery').innerHTML=sections.join('')+'<footer class="pp-delivery-meta small muted"><p>Simulated profile · No personal coupons</p><time datetime="'+
        h(state.scene.at)+'">'+h(new Date(state.scene.at).toLocaleString())+'</time></footer>';
    }
    function paint(){
      if(!live()||!state.scene)return;
      const view=state.draft?state.scene.projected:state.scene.published;
      delivery(view);
      if(!view){showCover(state.scene.draftIssue||'Draft unavailable.');return;}
      if(!state.ready)return;
      currentSession=state.scene.session+'/'+(++displayRevision);
      frame.contentWindow.postMessage({type:'hommio-for-you-show',session:currentSession,cardId:state.scene.session,expiresAt:state.scene.expiresAt,
        ...(focusMore?{section:'more'}:{}),
        home:view.home,index:state.index,appearance:state.appearance?{name:state.appearance.name,logoUrl:state.appearance.logo,wordmarkUrl:state.appearance.wordmark,websiteUrl:state.appearance.website,primaryColor:state.appearance.primaryColor,secondaryColor:state.appearance.secondaryColor}:undefined},origin);
    }
    async function refresh(){
      const serial=++state.serial;
      controller?.abort();controller=new AbortController();clearTimeout(expiry);
      sectionReads.clear();
      state.scene=null;state.index=0;currentSession=null;delete root.dataset.readyChannel;
      get('delivery').textContent='';
      if(!origin){showCover('Set the consumer application origin to open For You.');return;}
      showCover('Loading For You…',{loading:true});
      if(state.draft&&!state.catalog){options();return;}
      const group=audiences().find(a=>a.value===state.audience)?.group;
      const {box,facts,issue}=exampleProfile(group);
      get('scope').querySelector('[data-pp-profile-issue]')?.remove();
      if(issue)get('scope').insertAdjacentHTML('beforeend','<p data-pp-profile-issue role="status">'+h(issue)+'</p>');
      const at=evaluationTime(draftRecord());
      if(state.previous&&Date.parse(state.previous.at)>(at?Date.parse(at):Date.now()))state.previous=null;
      try{
        const simple=!state.audience&&!state.draft&&!state.previous;
        const result=simple?await read(api+'?view=published&channel='+channel,null,controller.signal):
          await read(api,{channel,box,facts,at,draft:state.draft,...(state.previous&&{previous:state.previous})},controller.signal);
        if(serial!==state.serial||!live())return;
        state.scene=result;
        const position=result.projected?.placements.find(r=>r.draft&&(r.groupId||null)===(group?.id||null)&&r.position<=5)?.position;
        if(position)state.index=position-1;
        paint();if(!state.ready||result.draftIssue)options();
        expiry=setTimeout(()=>{if(live()){state.scene=null;currentSession=null;get('delivery').textContent='';showCover('Preview expired.',{retry:true});}},Math.max(0,result.expiresAt-Date.now()));
      }catch(e){if(serial===state.serial&&live()){showCover(e.message,{retry:true});options();}}
    }
    async function options(){
      if(catalogPending||state.catalog||!live())return;
      catalogPending=true;
      try{state.catalog=await read(api+'/options?channel='+channel,null,lifetime.signal);
        if(live()){
          get('options-error').hidden=true;catalogControls();
          if(state.draft&&!state.scene)refresh();
          else if(state.scene)delivery(state.draft?state.scene.projected:state.scene.published);
        }}
      catch(e){if(live()){
        get('options-error').hidden=false;get('options-error').innerHTML=h(e.message)+' '+button('Retry options','options');
        if(state.draft&&!state.scene)showCover(e.message,{retry:true});
      }}
      finally{catalogPending=false;}
    }
    window.addEventListener('message',e=>{
      if(!live()||e.source!==frame.contentWindow||e.origin!==origin)return;
      if(e.data?.type==='hommio-for-you-ready'){state.ready=true;clearTimeout(handshake);paint();}
      if(e.data?.type==='hommio-for-you-painted'&&currentSession&&e.data.session===currentSession){focusMore=false;frame.inert=false;cover.hidden=true;root.dataset.readyChannel=channel;options();}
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
    function loadFrame(alreadyLoading=false){
      if(!origin)return;
      state.ready=false;
      if(alreadyLoading)frame.contentWindow.postMessage({type:'hommio-for-you-hello'},origin);
      else frame.src=origin+'/for-you-preview.html';
      clearTimeout(handshake);
      handshake=setTimeout(()=>{if(live()&&!state.ready)showCover('The consumer application could not connect.',{retry:true});},10000);
    }
    root.addEventListener('change',e=>{
      const input=e.target;
      if(input.dataset.pp==='audience'){
        state.audience=input.value;
        if(!state.draft)state.publishedAudience=input.value;
        audienceScope(audiences().find(a=>a.value===state.audience)?.group);
      }else if(input.dataset.pp==='draft'){
        state.draft=input.value==='editor'?incoming.draft:input.value?{id:input.value}:null;
        state.audience=state.draft?'0':state.publishedAudience;
        audienceControls();
      }else return;
      refresh();
    });
    root.addEventListener('click',e=>{
      const el=e.target.closest('button[data-pp]');if(!el)return;
      switch(el.dataset.pp){
        case 'history':{
          const raw=root.querySelector('[data-history-at]'),when=raw.value&&new Date(raw.value);
          raw.setCustomValidity(!when||!Number.isFinite(when.getTime())||when.getTime()>(Date.parse(evaluationTime(draftRecord()))||Date.now())?'Choose a valid previous submission time.':'');
          if(!raw.reportValidity())return;
          state.previous={surveyId:root.querySelector('[data-history-survey]').value,at:when.toISOString()};refresh();return;
        }
        case 'clear-history':state.previous=null;refresh();return;
        case 'options':options();return;
        case 'retry':if(!state.ready)loadFrame();refresh();return;
        case 'position':
          state.index=Number(el.dataset.index);
          paint();
          root.querySelector('[data-pp="position"][data-index="'+state.index+'"]')?.focus({preventScroll:true});return;
      }
    });
    catalogControls();loadFrame(Boolean(preloaded));refresh();
  }
  H.afterRender(()=>{const root=document.querySelector('[data-preview-root]');if(active?.root===root)return;active?.dispose();active=null;if(root)mount(root);});
})();
